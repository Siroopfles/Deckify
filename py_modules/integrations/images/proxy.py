from py_modules.core.decky_shim import decky
import base64
import contextlib
import hashlib
import os
import re
import urllib.parse
import urllib.request
from typing import Any

from py_modules.core.atomic_io import atomic_write_bytes
from py_modules.core.config import _API_SSL_CTX, CACHE_DIR, MAX_IMAGE_BYTES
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

ALLOWED_SPOTIFY_DOMAINS = (
    "scdn.co",
    "spotifycdn.com",
    "spotifycdn.net",
    "spotify.com",
    "steamstatic.com",
    "steamcdn-a.akamaihd.net",
    "steampowered.com",
)


def _is_allowed_spotify_host(host: str) -> bool:
    if not host:
        return False
    host = host.lower()
    return any(host == domain or host.endswith("." + domain) for domain in ALLOWED_SPOTIFY_DOMAINS)


def _validate_image_url(url: str) -> None:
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
    if not cache_path.is_file() or not meta_path.is_file():
        raise FileNotFoundError("Local cover not found in cache")

    content_type = meta_path.read_text(encoding="utf-8").strip()
    if content_type not in _ALLOWED_IMAGE_TYPES:
        raise ValueError("Unsupported cached local cover format")

    size = cache_path.stat().st_size
    if size <= 0 or size > MAX_LOCAL_COVER_BYTES:
        raise ValueError("Cached local cover exceeds size limit")

    body = cache_path.read_bytes()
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
    if os.path.isfile(cache_path) and os.path.isfile(meta_path):
        try:
            with open(meta_path, encoding="utf-8") as f:
                content_type = f.read().strip()
            with open(cache_path, "rb") as f:
                body = f.read()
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

    opener = urllib.request.build_opener(
        _ImageRedirectHandler(), urllib.request.HTTPSHandler(context=_API_SSL_CTX),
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
            with open(meta_path, "w", encoding="utf-8") as f:
                f.write(content_type)
            with open(cache_path, "wb") as f:
                f.write(body)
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
    """Resolve a Spotify image URL to a local file:// URI if cached on disk, else HTTPS fallback."""
    if not url or not isinstance(url, str):
        return ""
    cleaned = _proxy_spotify_image_url(url) or url.strip()
    if not cleaned:
        return ""
    url_hash = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()
    try:
        cache_path_obj = resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{url_hash}.bin")
        if cache_path_obj.is_file() and cache_path_obj.stat().st_size > 0:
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
    if raw.startswith("spotify:image:mosaic:"):
        parts = [p for p in raw.split("spotify:image:mosaic:")[1].split(":") if p]
        if parts:
            raw = f"https://mosaic.scdn.co/300/{''.join(parts[:4])}"
    elif raw.startswith("spotify:mosaic:"):
        parts = [p for p in raw.split("spotify:mosaic:")[1].split(":") if p]
        if parts:
            raw = f"https://mosaic.scdn.co/300/{''.join(parts[:4])}"
    elif raw.startswith("spotify:image:"):
        img_id = raw.split("spotify:image:", 1)[1].strip()
        if img_id:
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
    return _proxy_spotify_image_url(raw) or raw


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
