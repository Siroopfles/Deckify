import base64
import contextlib
import hashlib
import http.client
import ipaddress
import os
import re
import socket
import sys
import urllib.parse
import urllib.request
from typing import Any

from py_modules.core.atomic_io import atomic_write_bytes
from py_modules.core.config import _API_SSL_CTX, CACHE_DIR, MAX_IMAGE_BYTES
from py_modules.core.decky_shim import decky
from py_modules.core.paths import resolve_safe_cache_path
from py_modules.core.storage import (
    DEFAULT_CACHE_TTL_SECONDS,
    StorageService,
    get_active_storage,
)

IMAGE_CACHE_DIR = os.path.join(CACHE_DIR, "images")
MAX_IMAGE_CACHE_BYTES = 50 * 1024 * 1024
MAX_LOCAL_COVER_BYTES = 2 * 1024 * 1024
LOCAL_COVER_PREFIX = "local-cover://"
_HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
_ALLOWED_IMAGE_TYPES = ("image/jpeg", "image/png", "image/webp", "image/gif", "image/avif")

# Exact image CDN hostnames only (INT-16): no suffix matching, so a
# lookalike subdomain can never ride along. Steam hosts stay allowlisted
# exactly because game covers are served through this same proxy
# (zero feature loss).
ALLOWED_IMAGE_HOSTS = frozenset({
    # Spotify CDN (47-02 plan list + observed cover hosts)
    "i.scdn.co",
    "mosaic.scdn.co",
    "image-cdn-ak.spotifycdn.com",
    "image-cdn-fa.spotifycdn.com",
    "image-cdn-ak.spotifycdn.net",
    "image-cdn-fa.spotifycdn.net",
    "wrapped-images.spotifycdn.com",
    "seed-mix-image.spotifycdn.com",
    "seeded-session-images.scdn.co",
    "pickasso.spotifycdn.com",
    "charts-images.scdn.co",
    "lineup-images.scdn.co",
    "newjams-images.scdn.co",
    "thisis-images.spotifycdn.com",
    "lexicon-assets.spotifycdn.com",
    "daily-mix.scdn.co",
    "t.scdn.co",
    "canvaz.scdn.co",
    # Steam cover CDN (exact hosts only)
    "cdn.cloudflare.steamstatic.com",
    "shared.fastly.steamstatic.com",
    "shared.akamai.steamstatic.com",
    "steamcdn-a.akamaihd.net",
    "store.steampowered.com",
    "cdn.steampowered.com",
})
# Backwards-compatible name; semantics are now exact hosts, not domains.
ALLOWED_SPOTIFY_DOMAINS = tuple(sorted(ALLOWED_IMAGE_HOSTS))


def _is_allowed_spotify_host(host: str) -> bool:
    return bool(host) and host.lower() in ALLOWED_IMAGE_HOSTS


def _resolve_public_addresses(host: str, port: int = 443) -> list[str]:
    """Resolve ``host`` once and return only globally routable IP literals.

    Every address in the answer must be global (INT-17/INT-18): a mixed
    public+private answer is rejected whole, so loopback/private/
    link-local (incl. cloud metadata)/multicast/reserved targets are
    blocked even when an allowlisted hostname is rebound to them.
    Resolution failures propagate; callers that only pre-check may
    swallow them (see ``_assert_public_host``), the pinned connection
    must not. Zone-scoped addresses are refused: the scope cannot be
    carried through an IP-literal connect, and a global CDN address
    never needs one.
    """
    infos = socket.getaddrinfo(host, port, proto=socket.IPPROTO_TCP)
    addresses: list[str] = []
    for info in infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        raw_ip = sockaddr[0]
        if "%" in raw_ip:
            raise ValueError("Image host resolved to an invalid address")
        try:
            ip = ipaddress.ip_address(raw_ip)
        except ValueError:
            raise ValueError("Image host resolved to an invalid address") from None
        if not ip.is_global:
            raise ValueError("Image host resolved to a non-public address")
        if raw_ip not in addresses:
            addresses.append(raw_ip)
    if not addresses:
        raise OSError(f"Image host {host!r} resolved to no addresses")
    return addresses


def _assert_public_host(host: str) -> None:
    """Pre-fetch DNS check (defense in depth; pinning re-checks at connect).

    A resolution failure is left to the subsequent pinned connection
    attempt, which fails closed on its own; every address that does
    resolve must be global.
    """
    try:
        _resolve_public_addresses(host)
    except (OSError, UnicodeError):
        return


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    """HTTPS connection pinned to a validated IP (DNS-rebinding TOCTOU fix).

    ``connect()`` resolves the hostname exactly once, requires every
    answer to be globally routable, and opens the TCP socket to one of
    those IP literals -- there is no second, unchecked resolution for
    urllib/http.client to rebind between check and connect. TLS is
    unaffected: the socket is wrapped with
    ``server_hostname=self.host``, so SNI and certificate hostname
    verification still run against the allowlisted hostname, and
    ``http.client`` still derives the ``Host`` header from
    ``self.host``. Redirect hops get a fresh connection through the
    same handler, so each hop is resolved, validated and pinned
    independently. Proxy tunnels are refused: a CONNECT proxy would
    resolve the hostname itself and silently defeat the pinning (the
    opener also passes ``ProxyHandler({})``, like ha_emitter/voice).
    """

    def connect(self) -> None:
        if self._tunnel_host:
            raise ValueError("Image fetch refuses proxy tunnels (would defeat DNS pinning)")
        if not _is_allowed_spotify_host(self.host):
            raise ValueError("Only Spotify HTTPS image URLs are supported")
        sys.audit("http.client.connect", self, self.host, self.port)
        addresses = _resolve_public_addresses(self.host, self.port)
        last_error: OSError | None = None
        sock = None
        for address in addresses:
            try:
                # IP literal: create_connection's internal getaddrinfo
                # cannot rebind, it returns the literal itself.
                sock = socket.create_connection(
                    (address, self.port), self.timeout, self.source_address,
                )
                break
            except OSError as exc:
                last_error = exc
        if sock is None:
            # addresses is non-empty, so every attempt failed with OSError.
            raise last_error if last_error is not None else OSError("Image host connect failed")
        try:
            # Might fail in OSs that don't implement TCP_NODELAY
            # (mirrors http.client.HTTPConnection.connect).
            with contextlib.suppress(OSError):
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
        except Exception:
            sock.close()
            raise


class _PinnedHTTPSHandler(urllib.request.HTTPSHandler):
    """HTTPS handler that opens pinned connections (see above)."""

    def https_open(self, req):
        kwargs: dict[str, Any] = {"context": self._context}
        # Python 3.11's HTTPSConnection still accepts check_hostname;
        # 3.12 dropped the parameter (the context governs it). Pass it
        # through only where the handler recorded one.
        check_hostname = getattr(self, "_check_hostname", None)
        if check_hostname is not None:
            kwargs["check_hostname"] = check_hostname
        return self.do_open(_PinnedHTTPSConnection, req, **kwargs)


def _validate_image_url(url: str) -> None:
    if not isinstance(url, str) or "\\" in url or any(ord(c) < 0x20 or ord(c) == 0x7F for c in url):
        raise ValueError("Only Spotify HTTPS image URLs are supported")
    parsed = urllib.parse.urlsplit(url)
    host = parsed.hostname or ""
    if (
        parsed.scheme != "https"
        or parsed.port not in (None, 443)
        or parsed.username is not None
        or parsed.password is not None
        or not _is_allowed_spotify_host(host)
    ):
        raise ValueError("Only Spotify HTTPS image URLs are supported")


class _ImageRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        _validate_image_url(newurl)
        _assert_public_host(urllib.parse.urlsplit(newurl).hostname or "")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _get_max_image_bytes() -> int:
    return MAX_IMAGE_BYTES


def _clean_image_cache_lru(storage: StorageService | None = None) -> None:
    """Enforce 50 MB LRU limit on disk image cache (via StorageService if attached, else filesystem)."""
    active_storage = storage if storage is not None else get_active_storage()
    if active_storage is not None:
        try:
            active_storage.evict_cache(
                max_bytes=MAX_IMAGE_CACHE_BYTES,
                category="images",
                ttl_seconds=DEFAULT_CACHE_TTL_SECONDS,
            )
            return
        except Exception as _exc:
            decky.logger.debug(f'[proxy:78] suppressed error: {_exc}')
    if not os.path.isdir(IMAGE_CACHE_DIR):
        return
    try:
        entries = []
        total_size = 0
        for entry in os.scandir(IMAGE_CACHE_DIR):
            if entry.is_file(follow_symlinks=False):
                stat = entry.stat(follow_symlinks=False)
                total_size += stat.st_size
                entries.append((stat.st_atime, stat.st_size, entry.path))
        if total_size <= MAX_IMAGE_CACHE_BYTES:
            return
        # Sort oldest accessed first
        entries.sort(key=lambda x: x[0])
        for _, size, path in entries:
            try:
                os.remove(path)
                total_size -= size
                if total_size <= MAX_IMAGE_CACHE_BYTES * 0.8:
                    break
            except OSError:
                pass
    except Exception as _exc:
        decky.logger.debug(f'[proxy:102] suppressed error: {_exc}')


def store_local_cover(
    cache_key_seed: str,
    content_type: str,
    body: bytes,
    storage: Any = None,
) -> str:
    """Persist extracted local cover art into IMAGE_CACHE_DIR keyed by SHA-256."""
    if not isinstance(content_type, str) or content_type not in _ALLOWED_IMAGE_TYPES:
        raise ValueError("Unsupported local cover image format")
    if not isinstance(body, (bytes, bytearray)) or not body:
        raise ValueError("Local cover payload must be non-empty bytes")
    if len(body) > MAX_LOCAL_COVER_BYTES:
        raise ValueError("Local cover exceeds 2 MB limit")

    raw_body = bytes(body)
    digest = hashlib.sha256(cache_key_seed.encode("utf-8")).hexdigest()
    bin_path = resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{digest}.bin")
    meta_path = resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{digest}.meta")

    atomic_write_bytes(str(meta_path), content_type.encode("utf-8"), mode=0o600)
    atomic_write_bytes(str(bin_path), raw_body, mode=0o600)

    active_storage = storage if storage is not None else get_active_storage()
    if active_storage is not None and hasattr(active_storage, "touch_cache_entry"):
        with contextlib.suppress(Exception):
            active_storage.touch_cache_entry(
                digest,
                "images",
                str(bin_path),
                len(raw_body),
                ttl_seconds=DEFAULT_CACHE_TTL_SECONDS,
            )
    _clean_image_cache_lru(storage=active_storage)
    return digest


def _read_local_cover(url: str, storage: Any = None) -> tuple[str, bytes]:
    """Read a cached local cover strictly from IMAGE_CACHE_DIR using a 64-hex SHA-256 key."""
    digest = url[len(LOCAL_COVER_PREFIX) :]
    if not _HEX64_RE.fullmatch(digest):
        raise ValueError("Invalid local-cover digest")

    cache_path = resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{digest}.bin")
    meta_path = resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{digest}.meta")
    if (
        not cache_path.is_file()
        or not meta_path.is_file()
        or cache_path.is_symlink()
        or meta_path.is_symlink()
    ):
        raise FileNotFoundError("Local cover not found in cache")

    with open(meta_path, encoding="utf-8") as f:
        content_type = f.read(128).strip()
    if content_type not in _ALLOWED_IMAGE_TYPES:
        raise ValueError("Unsupported cached local cover format")

    size = cache_path.stat().st_size
    if size <= 0 or size > MAX_LOCAL_COVER_BYTES:
        raise ValueError("Cached local cover exceeds size limit")

    with open(cache_path, "rb") as f:
        body = f.read(MAX_LOCAL_COVER_BYTES + 1)
    if not body or len(body) > MAX_LOCAL_COVER_BYTES:
        raise ValueError("Cached local cover exceeds size limit")
    with contextlib.suppress(OSError):
        os.utime(cache_path, None)

    active_storage = storage if storage is not None else get_active_storage()
    if active_storage is not None and hasattr(active_storage, "touch_cache_entry"):
        with contextlib.suppress(Exception):
            active_storage.touch_cache_entry(
                digest,
                "images",
                str(cache_path),
                len(body),
                ttl_seconds=DEFAULT_CACHE_TTL_SECONDS,
            )
    return content_type, body


def get_image(url: str, storage: Any = None) -> str | None:
    """Resolve a local-cover:// or Spotify HTTPS image URL to a Base64 data URI."""
    if not url or not isinstance(url, str):
        return None
    if url.startswith(LOCAL_COVER_PREFIX):
        try:
            content_type, body = _read_local_cover(url, storage=storage)
            b64 = base64.b64encode(body).decode("ascii")
            return f"data:{content_type};base64,{b64}"
        except (OSError, ValueError):
            return None
    content_type, body = _fetch_spotify_image(url, storage=storage)
    b64 = base64.b64encode(body).decode("ascii")
    return f"data:{content_type};base64,{b64}"


def _fetch_spotify_image(url: str, storage: StorageService | None = None) -> tuple[str, bytes]:
    if isinstance(url, str) and url.startswith(LOCAL_COVER_PREFIX):
        return _read_local_cover(url, storage=storage)
    _validate_image_url(url)
    active_storage = storage if storage is not None else get_active_storage()
    # Check disk cache
    url_hash = hashlib.sha256(url.encode("utf-8")).hexdigest()
    cache_path = str(resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{url_hash}.bin"))
    meta_path = str(resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{url_hash}.meta"))
    if (
        os.path.isfile(cache_path)
        and os.path.isfile(meta_path)
        and not os.path.islink(cache_path)
        and not os.path.islink(meta_path)
    ):
        try:
            with open(meta_path, encoding="utf-8") as f:
                content_type = f.read(128).strip()
            if content_type not in _ALLOWED_IMAGE_TYPES:
                raise ValueError("Cached image has unsupported content type")
            max_bytes = _get_max_image_bytes()
            if not 0 < os.path.getsize(cache_path) <= max_bytes:
                raise ValueError("Cached image exceeds size limit")
            with open(cache_path, "rb") as f:
                body = f.read(max_bytes + 1)
            if not body or len(body) > max_bytes:
                raise ValueError("Cached image exceeds size limit")
            # Update atime
            os.utime(cache_path, None)
            if active_storage is not None:
                with contextlib.suppress(Exception):
                    active_storage.touch_cache_entry(
                        url_hash,
                        "images",
                        cache_path,
                        len(body),
                        ttl_seconds=DEFAULT_CACHE_TTL_SECONDS,
                    )
            return content_type, body
        except Exception as _exc:
            decky.logger.debug(f'[proxy:221] suppressed error: {_exc}')

    _assert_public_host(urllib.parse.urlsplit(url).hostname or "")
    # ProxyHandler({}): env proxies must not resolve the hostname for us
    # (that would defeat the pinned connection); same posture as
    # ha_emitter and voice model downloads.
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        _ImageRedirectHandler(),
        _PinnedHTTPSHandler(context=_API_SSL_CTX),
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Deckify/1.0"})
    with opener.open(req, timeout=10) as response:
        content_type = response.headers.get_content_type()
        if content_type not in _ALLOWED_IMAGE_TYPES:
            raise RuntimeError("Spotify returned an unsupported image format")
        max_bytes = _get_max_image_bytes()
        body = response.read(max_bytes + 1)
        if len(body) > max_bytes:
            raise RuntimeError("Spotify image exceeds the size limit")

        try:
            os.makedirs(IMAGE_CACHE_DIR, exist_ok=True)
            atomic_write_bytes(meta_path, content_type.encode("utf-8"), mode=0o600)
            atomic_write_bytes(cache_path, body, mode=0o600)
            if active_storage is not None:
                with contextlib.suppress(Exception):
                    active_storage.touch_cache_entry(
                        url_hash,
                        "images",
                        cache_path,
                        len(body),
                        ttl_seconds=DEFAULT_CACHE_TTL_SECONDS,
                    )
            _clean_image_cache_lru(storage=active_storage)
        except Exception as _exc:
            decky.logger.debug(f'[proxy:253] suppressed error: {_exc}')

        return content_type, body


def get_cached_image_file_uri(url: str | None) -> str:
    """Resolve a validated image URL to a cached file:// URI, else the validated HTTPS URL."""
    if not url or not isinstance(url, str):
        return ""
    cleaned = _proxy_spotify_image_url(url) or ""
    if not cleaned:
        return ""
    url_hash = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()
    try:
        cache_path_obj = resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{url_hash}.bin")
        if (
            cache_path_obj.is_file()
            and not cache_path_obj.is_symlink()
            and 0 < cache_path_obj.stat().st_size <= _get_max_image_bytes()
        ):
            return cache_path_obj.as_uri()
    except (OSError, ValueError):
        pass
    return cleaned


def _proxy_spotify_image_url(raw_url: str | None) -> str | None:
    if not raw_url or not isinstance(raw_url, str):
        return None
    raw = raw_url.strip()
    if not raw:
        return None
    if raw.startswith("spotify:image:mosaic:") or raw.startswith("spotify:mosaic:"):
        rest = raw.split("mosaic:", 1)[1]
        parts = [p for p in rest.split(":") if p]
        if not parts or not all(re.fullmatch(r"[A-Za-z0-9]+", p) for p in parts[:4]):
            return None
        raw = f"https://mosaic.scdn.co/300/{''.join(parts[:4])}"
    elif raw.startswith("spotify:image:"):
        img_id = raw.split("spotify:image:", 1)[1].strip()
        if not re.fullmatch(r"[A-Za-z0-9]+", img_id):
            return None
        raw = f"https://i.scdn.co/image/{img_id}"
    try:
        _validate_image_url(raw)
        return raw
    except ValueError:
        return None


def _image_url(images: list) -> str | None:
    if not images:
        return None
    candidates = [img for img in images if isinstance(img, dict) and img.get("url")]
    if not candidates:
        return None
    medium = next((img for img in candidates if img.get("height") in (300, 240, 320)), None)
    selected = medium or candidates[0]
    raw = selected.get("url")
    return _proxy_spotify_image_url(raw)


def _proxy_folder_tree_images(folders: list[dict]) -> list[dict]:
    """Recursively ensure all playlist image_urls in a folder tree use direct valid HTTPS image URLs."""
    out: list[dict] = []
    for folder in folders or []:
        if not isinstance(folder, dict):
            continue
        f_copy = dict(folder)
        if isinstance(f_copy.get("playlists"), list):
            new_pls = []
            for pl in f_copy["playlists"]:
                if isinstance(pl, dict):
                    pl_copy = dict(pl)
                    pl_copy["image_url"] = _proxy_spotify_image_url(pl_copy.get("image_url"))
                    new_pls.append(pl_copy)
            f_copy["playlists"] = new_pls
        if isinstance(f_copy.get("subfolders"), list):
            f_copy["subfolders"] = _proxy_folder_tree_images(f_copy["subfolders"])
        out.append(f_copy)
    return out
