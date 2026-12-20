import contextlib
import copy
import hashlib
import heapq
import itertools
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import OrderedDict
from pathlib import Path

from py_modules.core.circuit_breaker import get_breaker
from py_modules.core.config import _API_SSL_CTX, DECK_HOME, SPOTIFY_API_BASE, SPOTIFY_CDP_PORT
from py_modules.core.decky_shim import decky
from py_modules.core.paths import resolve_safe_cache_path
from py_modules.features.romanize import enrich_lyrics_lines

LYRICS_CACHE_DIR = os.path.join(DECK_HOME, ".cache", "deckify", "lyrics")

# INT-14/INT-15: bounded HTTP reads and no redirect following, so an
# Authorization header (or token request body) can never be forwarded to a
# redirect target and a hostile/oversized body cannot exhaust memory.
MAX_SPOTIFY_API_BYTES = 10 * 1024 * 1024
MAX_LYRICS_BYTES = 2 * 1024 * 1024
MAX_ERROR_BYTES = 64 * 1024


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Refuse all redirects instead of forwarding headers/body cross-host."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _urlopen_no_redirect(req, timeout: float):
    opener = urllib.request.build_opener(
        _NoRedirectHandler(), urllib.request.HTTPSHandler(context=_API_SSL_CTX)
    )
    return opener.open(req, timeout=timeout)


def _read_bounded(resp, max_bytes: int) -> bytes:
    data = resp.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError(f"HTTP response exceeds {max_bytes} byte limit")
    return data

PRIORITY_USER = 0
PRIORITY_POLL = 1
PRIORITY_BACKGROUND = 2


class SpotifyRateLimitError(RuntimeError):
    """Raised when Spotify API returns HTTP 429 or the rate-limit circuit breaker is open."""

    def __init__(self, message: str, retry_after: float = 5.0):
        super().__init__(message)
        self.retry_after = float(retry_after)


_BREAKER_LOCK = threading.Lock()
_BREAKER_FAILURES: int = 0
_BREAKER_BASE_SECONDS: float = 5.0
_BREAKER_MAX_SECONDS: float = 60.0

_API_CACHE_LOCK = threading.Lock()
_GET_CACHE_MAX_SIZE: int = 128
_GET_CACHE: OrderedDict[tuple, tuple[float, dict | None]] = OrderedDict()
_INFLIGHT_GETS: dict[tuple, dict] = {}
_CACHE_EPOCH: int = 0


def _clone_inflight_error(err: BaseException) -> Exception:
    """Return a fresh Exception instance so tracebacks/notes are never shared across threads."""
    if isinstance(err, SpotifyRateLimitError):
        return SpotifyRateLimitError(str(err), retry_after=err.retry_after)
    if isinstance(err, urllib.error.HTTPError):
        return urllib.error.HTTPError(
            err.url, err.code, str(err.msg), err.hdrs, None
        )
    if isinstance(err, TimeoutError):
        return TimeoutError(str(err))
    if isinstance(err, ValueError):
        return ValueError(str(err))
    return RuntimeError(f"{type(err).__name__}: {err}")


class TokenBucketScheduler:
    """Thread-safe priority-aware token bucket pacer for outgoing Spotify API calls."""

    def __init__(
        self,
        capacity: float = 15.0,
        refill_rate: float = 2.5,
        reserved_user_tokens: float = 3.0,
        max_wait_s: float = 0.5,
    ) -> None:
        self.capacity = float(capacity)
        self.refill_rate = float(refill_rate)
        self.reserved_user_tokens = max(0.0, float(reserved_user_tokens))
        self.max_wait_s = max(0.0, float(max_wait_s))
        self._cond = threading.Condition()
        self._tokens = float(capacity)
        self._last_refill = time.monotonic()
        self._waiters: list[list] = []  # min-heap of [priority, seq, cancelled]
        self._seq = itertools.count()

    def _refill_locked(self, now: float) -> None:
        elapsed = max(0.0, now - self._last_refill)
        if elapsed > 0.0:
            self._tokens = min(self.capacity, self._tokens + elapsed * self.refill_rate)
            self._last_refill = now

    def _can_acquire_locked(self, priority: int) -> bool:
        if priority <= PRIORITY_USER:
            return self._tokens >= 1.0
        return self._tokens >= (1.0 + self.reserved_user_tokens)

    def _prune_cancelled_locked(self) -> None:
        while self._waiters and self._waiters[0][2]:
            heapq.heappop(self._waiters)

    def _has_higher_priority_waiter_locked(self, priority: int, seq: int) -> bool:
        self._prune_cancelled_locked()
        if not self._waiters:
            return False
        head_prio, head_seq, _ = self._waiters[0]
        return (head_prio, head_seq) < (priority, seq)

    def acquire(self, priority: int = PRIORITY_BACKGROUND, timeout: float | None = None) -> bool:
        """Acquire one request token, giving strict priority to PRIORITY_USER callers."""
        wait_limit = self.max_wait_s if timeout is None else max(0.0, float(timeout))
        with self._cond:
            now = time.monotonic()
            self._refill_locked(now)
            self._prune_cancelled_locked()
            if not self._waiters and self._can_acquire_locked(priority):
                self._tokens -= 1.0
                return True
            if wait_limit <= 0.0:
                if not any(not w[2] and w[0] < priority for w in self._waiters) and self._can_acquire_locked(priority):
                    self._tokens -= 1.0
                    return True
                return False

            seq = next(self._seq)
            entry = [int(priority), seq, False]
            heapq.heappush(self._waiters, entry)
            deadline = now + wait_limit
            try:
                while True:
                    now = time.monotonic()
                    self._refill_locked(now)
                    if not self._has_higher_priority_waiter_locked(int(priority), seq) and self._can_acquire_locked(
                        priority
                    ):
                        self._tokens -= 1.0
                        entry[2] = True
                        self._prune_cancelled_locked()
                        self._cond.notify_all()
                        return True
                    remaining = deadline - now
                    if remaining <= 0.0:
                        entry[2] = True
                        self._prune_cancelled_locked()
                        self._cond.notify_all()
                        return False
                    needed = 1.0 if priority <= PRIORITY_USER else (1.0 + self.reserved_user_tokens)
                    deficit = max(0.0, needed - self._tokens)
                    refill_wait = (deficit / self.refill_rate) if self.refill_rate > 0.0 else remaining
                    sleep_for = min(remaining, max(0.005, refill_wait))
                    self._cond.wait(timeout=sleep_for)
            finally:
                if not entry[2]:
                    entry[2] = True
                    self._prune_cancelled_locked()
                    self._cond.notify_all()

    def reset(self) -> None:
        """Reset token bucket to full capacity and clear any pending waiters."""
        with self._cond:
            self._tokens = self.capacity
            self._last_refill = time.monotonic()
            for w in self._waiters:
                w[2] = True
            self._waiters.clear()
            self._cond.notify_all()


_SCHEDULER = TokenBucketScheduler()


def is_rate_limit_breaker_open() -> bool:
    """Return True if the global HTTP 429 circuit breaker is currently open."""
    return get_breaker("spotify_api").is_open()


def _get_cache_ttl(endpoint: str) -> float:
    """Return short GET cache TTL in seconds for the given Spotify API endpoint."""
    if endpoint == "me/player" or endpoint.startswith("me/player/"):
        return 2.0
    if endpoint == "search" or endpoint.startswith(("artists/", "albums/", "tracks/", "playlists/")):
        return 15.0
    return 5.0


def _make_get_cache_key(endpoint: str, token: str, params: dict | None) -> tuple:
    token_hash = hashlib.sha256((token or "").encode("utf-8")).hexdigest()[:16]
    sorted_params = tuple(sorted((str(k), str(v)) for k, v in (params or {}).items()))
    return (endpoint, sorted_params, token_hash)


def _reset_rate_limit_breaker() -> None:
    """Reset the global HTTP 429 circuit breaker, GET cache, and rate-limiter state."""
    global _BREAKER_FAILURES, _CACHE_EPOCH
    with _BREAKER_LOCK:
        _BREAKER_FAILURES = 0
    get_breaker("spotify_api").reset()
    get_breaker("lrclib").reset()
    with _API_CACHE_LOCK:
        _CACHE_EPOCH += 1
        _GET_CACHE.clear()
        _INFLIGHT_GETS.clear()
    _SCHEDULER.reset()


def _infer_request_priority(endpoint: str, method: str = "GET") -> int:
    """Infer scheduling priority from Spotify Web API endpoint and HTTP method."""
    ep = (endpoint or "").lstrip("/").split("?", 1)[0]
    norm_method = (method or "GET").upper()
    if ep in (
        "me/player/play",
        "me/player/pause",
        "me/player/seek",
        "me/player/next",
        "me/player/previous",
        "me/player/volume",
        "me/player/repeat",
        "me/player/shuffle",
    ):
        return PRIORITY_USER
    if ep == "me/player" and norm_method == "PUT":
        return PRIORITY_USER
    if ep == "me/player" and norm_method == "GET":
        return PRIORITY_POLL
    return PRIORITY_BACKGROUND


def _pace_outgoing_request(priority: int = PRIORITY_BACKGROUND) -> bool:
    """Priority-aware token-bucket pacer for outgoing Spotify API requests."""
    timeout = _SCHEDULER.max_wait_s if priority <= PRIORITY_USER else 2.0
    return bool(_SCHEDULER.acquire(priority=priority, timeout=timeout))


def _spotify_api_request(
    endpoint: str,
    token: str,
    method: str = "GET",
    params: dict | None = None,
    body: dict | None = None,
    priority: int | None = None,
) -> dict | None:
    global _BREAKER_FAILURES, _CACHE_EPOCH
    norm_method = (method or "GET").upper()
    breaker = get_breaker("spotify_api")
    if not breaker.allow_request():
        remaining = max(0.1, breaker.remaining_cooldown_s())
        raise SpotifyRateLimitError(
            f"Rate limit circuit breaker open ({remaining:.1f}s remaining)",
            retry_after=remaining,
        )

    if norm_method in ("PUT", "POST", "DELETE"):
        with _API_CACHE_LOCK:
            _CACHE_EPOCH += 1
            _GET_CACHE.clear()

    cache_key = None
    inflight_entry = None
    is_leader = False
    req_epoch = 0
    if norm_method == "GET":
        cache_key = _make_get_cache_key(endpoint, token, params)
        with _API_CACHE_LOCK:
            cached = _GET_CACHE.get(cache_key)
            if cached is not None:
                expires_at, cached_payload = cached
                if time.monotonic() < expires_at:
                    _GET_CACHE.move_to_end(cache_key)
                    return copy.deepcopy(cached_payload)
                del _GET_CACHE[cache_key]
            existing = _INFLIGHT_GETS.get(cache_key)
            if existing is not None:
                inflight_entry = existing
            else:
                req_epoch = _CACHE_EPOCH
                inflight_entry = {"event": threading.Event(), "result": None, "error": None, "epoch": req_epoch}
                _INFLIGHT_GETS[cache_key] = inflight_entry
                is_leader = True

        if not is_leader and inflight_entry is not None:
            wait_timeout = 15.0
            if not inflight_entry["event"].wait(timeout=wait_timeout):
                raise TimeoutError(f"Timed out waiting for inflight GET {endpoint} ({wait_timeout:.1f}s)")
            if inflight_entry["error"] is not None:
                raise _clone_inflight_error(inflight_entry["error"])
            return copy.deepcopy(inflight_entry["result"])

    url = f"{SPOTIFY_API_BASE}/{endpoint}"
    if params:
        url = f"{url}?{urllib.parse.urlencode(params)}"
    headers = {"Authorization": f"Bearer {token}"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=norm_method)
    effective_priority = _infer_request_priority(endpoint, norm_method) if priority is None else int(priority)
    try:
        if not _pace_outgoing_request(priority=effective_priority):
            raise SpotifyRateLimitError(
                "Spotify API request scheduler timed out waiting for rate-limit slot",
                retry_after=1.0,
            )
        if not req.full_url.startswith("https://"):
            raise ValueError(f"Refusing non-HTTPS Spotify API URL: {req.full_url}")
        with _urlopen_no_redirect(req, timeout=10) as resp:  # nosec B310 - validated https:// scheme, no redirects
            prev_failures = 0
            if not breaker.is_open():
                with _BREAKER_LOCK:
                    prev_failures = _BREAKER_FAILURES
                    _BREAKER_FAILURES = 0
                breaker.record_success()
            if prev_failures > 0:
                decky.logger.info(
                    "Spotify API circuit breaker closed after %s %s (previous_failures=%d)",
                    norm_method,
                    endpoint,
                    prev_failures,
                )
            result: dict | None = None
            if resp.status != 204:
                raw = _read_bounded(resp, MAX_SPOTIFY_API_BYTES)
                if raw and raw.strip():
                    try:
                        result = json.loads(raw)
                    except json.JSONDecodeError:
                        result = None
            if norm_method == "GET" and cache_key is not None:
                ttl = _get_cache_ttl(endpoint)
                if ttl > 0.0:
                    with _API_CACHE_LOCK:
                        if _CACHE_EPOCH == req_epoch:
                            _GET_CACHE[cache_key] = (time.monotonic() + ttl, copy.deepcopy(result))
                            _GET_CACHE.move_to_end(cache_key)
                            while len(_GET_CACHE) > _GET_CACHE_MAX_SIZE:
                                _GET_CACHE.popitem(last=False)
                if is_leader and inflight_entry is not None:
                    inflight_entry["result"] = copy.deepcopy(result)
            return result
    except urllib.error.HTTPError as e:
        err_to_raise: Exception = e
        if e.code == 429:
            raw_retry = e.headers.get("Retry-After", 1) if e.headers else 1
            try:
                retry_after = max(0.0, float(raw_retry))
            except (TypeError, ValueError):
                retry_after = 1.0
            with _BREAKER_LOCK:
                _BREAKER_FAILURES += 1
                failures = _BREAKER_FAILURES
                exp_backoff = _BREAKER_BASE_SECONDS * (2 ** min(_BREAKER_FAILURES - 1, 6))
                cooldown = min(_BREAKER_MAX_SECONDS, max(retry_after, exp_backoff))
            breaker.open_for(cooldown)
            decky.logger.warning(
                "Spotify API 429 rate limit on %s %s (retry_after=%.1fs, cooldown=%.1fs, failures=%d) — circuit breaker opened",
                norm_method,
                endpoint,
                retry_after,
                cooldown,
                failures,
            )
            err_to_raise = SpotifyRateLimitError(
                f"Spotify API rate limited (retry after {cooldown:.1f}s)",
                retry_after=cooldown,
            )
            if is_leader and inflight_entry is not None:
                inflight_entry["error"] = err_to_raise
            raise err_to_raise from e
        if e.code >= 500:
            breaker.record_failure()
        if is_leader and inflight_entry is not None:
            inflight_entry["error"] = err_to_raise
        raise
    except Exception as e:
        breaker.record_failure()
        if is_leader and inflight_entry is not None:
            inflight_entry["error"] = e
        raise
    finally:
        if norm_method == "GET" and is_leader and cache_key is not None and inflight_entry is not None:
            with _API_CACHE_LOCK:
                if _INFLIGHT_GETS.get(cache_key) is inflight_entry:
                    del _INFLIGHT_GETS[cache_key]
            inflight_entry["event"].set()


def _parse_spotify_error(e: urllib.error.HTTPError) -> str:
    """Extract human-readable message from Spotify API error response."""
    try:
        body = json.loads(_read_bounded(e, MAX_ERROR_BYTES))
        return body.get("error", {}).get("message", f"Spotify API error: {e.code}")
    except Exception:
        return f"Spotify API error: {e.code}"


def _parse_spotify_rootlist_folders(raw_bytes: bytes) -> list[dict]:
    """Extract Spotify playlist folder hierarchy (start-group / end-group) from binary/text rootlist cache."""
    if not raw_bytes:
        return []
    text = raw_bytes.decode("utf-8", errors="ignore")
    token_re = re.compile(
        r"spotify:(?:start-group:([A-Za-z0-9]+):([^\s\"'\\:\x00-\x1f]+)"
        r"|end-group:([A-Za-z0-9]+)"
        r"|playlist:([A-Za-z0-9]{22}))"
    )
    folders_by_id: dict[str, dict] = {}
    stack: list[dict] = []
    for m in token_re.finditer(text):
        start_id, encoded_name, end_id, playlist_id = m.groups()
        if start_id and encoded_name:
            name = urllib.parse.unquote_plus(encoded_name).strip() or "Folder"
            folder = folders_by_id.get(start_id)
            if not folder:
                folder = {"id": f"sp-{start_id}", "name": name, "playlist_ids": [], "source": "spotify"}
                folders_by_id[start_id] = folder
            stack.append(folder)
        elif end_id:
            if stack:
                stack.pop()
        elif playlist_id and stack:
            curr = stack[-1]
            if playlist_id not in curr["playlist_ids"]:
                curr["playlist_ids"].append(playlist_id)
    return [f for f in folders_by_id.values() if f["playlist_ids"]]


_LYRICS_CACHE: OrderedDict[str, dict] = OrderedDict()
_LYRICS_CACHE_LOCK = threading.Lock()
_CACHE_LOCK = _LYRICS_CACHE_LOCK  # Backwards-compatible alias for legacy callers/tests
_CACHE_MAX_ENTRIES = 100
_LYRICS_CACHE_TTL_S = 3600.0
_LRCLIB_USER_AGENT = "Deckify/0.3.0 (https://github.com/Siroopfles/Deckify)"
_LRC_TIMESTAMP_LINE_RE = re.compile(r"^\s*(?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+")
_LRC_META_TAG_RE = re.compile(r"^\[([a-zA-Z0-9_-]+):(.*)\]$")


def _sanitize_lrc_segment(value: str, max_len: int = 60) -> str:
    """Sanitize artist/title segment for safe cross-platform .lrc filenames."""
    if not value or not isinstance(value, str):
        return "Unknown"
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', " ", value)
    cleaned = re.sub(r"\s+", " ", cleaned).strip().strip(".")
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].strip().strip(".")
    return cleaned or "Unknown"


def _sanitize_track_id(track_id: str, artist: str, clean_title: str) -> str:
    """Restrict track_id to [A-Za-z0-9_-] or fall back to deterministic sha256 prefix."""
    raw = str(track_id or "").strip()
    safe = re.sub(r"[^A-Za-z0-9_-]", "", raw)
    if safe:
        return safe[:64]
    digest_input = f"{(artist or '').strip().lower()}::{(clean_title or '').strip().lower()}"
    return hashlib.sha256(digest_input.encode("utf-8")).hexdigest()[:16]


def _is_safe_lrc_path(target: str) -> bool:
    """Ensure target path resolves strictly inside LYRICS_CACHE_DIR."""
    try:
        target_path = Path(target)
        if target_path.parent.resolve() != Path(LYRICS_CACHE_DIR).resolve():
            return False
        resolve_safe_cache_path(LYRICS_CACHE_DIR, target_path.name)
        return True
    except (OSError, ValueError):
        return False


def _find_lrc_by_track_id(safe_id: str) -> str | None:
    """Locate an existing [{safe_id}].lrc file inside LYRICS_CACHE_DIR."""
    if not safe_id or not os.path.isdir(LYRICS_CACHE_DIR):
        return None
    suffix = f"[{safe_id}].lrc"
    try:
        with os.scandir(LYRICS_CACHE_DIR) as entries:
            for entry in entries:
                if entry.is_file(follow_symlinks=False) and entry.name.endswith(suffix):
                    try:
                        return str(resolve_safe_cache_path(LYRICS_CACHE_DIR, entry.name))
                    except ValueError:
                        continue
    except Exception:
        return None
    return None


def _format_lrc_content(
    title: str,
    artist: str,
    source: str,
    synced_lyrics: str | None,
    plain_lyrics: str | None,
    romalrc: str = "",
    klyric: str = "",
    tlyric: str = "",
) -> str:
    """Serialize lyrics payload into human-readable .lrc format with metadata tags."""
    safe_ti = re.sub(r"[\r\n\[\]]", " ", title or "").strip()
    safe_ar = re.sub(r"[\r\n\[\]]", " ", artist or "").strip()
    safe_src = re.sub(r"[\r\n\[\]]", " ", source or "Unknown").strip()
    is_synced = bool(synced_lyrics and synced_lyrics.strip())
    body = (synced_lyrics if is_synced else plain_lyrics) or ""
    lines = [
        f"[ti:{safe_ti}]",
        f"[ar:{safe_ar}]",
        f"[deckify-source:{safe_src}]",
        f"[deckify-synced:{1 if is_synced else 0}]",
    ]
    if romalrc and isinstance(romalrc, str) and romalrc.strip():
        lines.append(f"[deckify-romalrc:{json.dumps(romalrc)}]")
    if klyric and isinstance(klyric, str) and klyric.strip():
        lines.append(f"[deckify-klyric:{json.dumps(klyric)}]")
    if tlyric and isinstance(tlyric, str) and tlyric.strip():
        lines.append(f"[deckify-tlyric:{json.dumps(tlyric)}]")
    lines.extend(
        [
            "",
            body.rstrip("\r\n"),
            "",
        ]
    )
    return "\n".join(lines)


def _parse_lrc_content(raw_text: str) -> dict | None:
    """Parse an .lrc file back into a Deckify lyrics response dictionary."""
    if not raw_text or not isinstance(raw_text, str):
        return None
    source = "Cached"
    synced_flag: bool | None = None
    romalrc = ""
    klyric = ""
    tlyric = ""
    body_lines: list[str] = []

    for line in raw_text.splitlines():
        stripped = line.strip()
        if not body_lines and not stripped:
            continue
        meta_match = _LRC_META_TAG_RE.match(stripped)
        if meta_match and not _LRC_TIMESTAMP_LINE_RE.match(stripped):
            tag_key = meta_match.group(1).lower()
            tag_val = meta_match.group(2).strip()
            if tag_key == "deckify-source" and tag_val:
                source = tag_val
            elif tag_key == "deckify-synced":
                synced_flag = tag_val == "1"
            elif tag_key == "deckify-romalrc" and tag_val:
                try:
                    decoded = json.loads(tag_val)
                    if isinstance(decoded, str):
                        romalrc = decoded
                except Exception as _exc:
                    decky.logger.debug(f'[client:503] suppressed error: {_exc}')
            elif tag_key == "deckify-klyric" and tag_val:
                try:
                    decoded = json.loads(tag_val)
                    if isinstance(decoded, str):
                        klyric = decoded
                except Exception as _exc:
                    decky.logger.debug(f'[client:510] suppressed error: {_exc}')
            elif tag_key == "deckify-tlyric" and tag_val:
                try:
                    decoded = json.loads(tag_val)
                    if isinstance(decoded, str):
                        tlyric = decoded
                except Exception as _exc:
                    decky.logger.debug(f'[client:517] suppressed error: {_exc}')
            continue
        body_lines.append(line)

    body = "\n".join(body_lines).strip()
    if not body:
        return None

    has_timestamps = any(_LRC_TIMESTAMP_LINE_RE.match(ln) for ln in body_lines)
    is_synced = synced_flag if synced_flag is not None else has_timestamps

    if is_synced:
        plain_lines = [_LRC_TIMESTAMP_LINE_RE.sub("", ln).strip() for ln in body_lines]
        plain_text = "\n".join(ln for ln in plain_lines if ln) or None
        return {
            "ok": True,
            "synced_lyrics": body,
            "plain_lyrics": plain_text,
            "source": source,
            "romalrc": romalrc,
            "klyric": klyric,
            "tlyric": tlyric,
            "cached": True,
        }
    return {
        "ok": True,
        "synced_lyrics": None,
        "plain_lyrics": body,
        "source": source,
        "romalrc": romalrc,
        "klyric": klyric,
        "tlyric": tlyric,
        "cached": True,
    }


def _clear_lyrics_cache() -> None:
    """Clear in-memory and on-disk (.lrc and legacy .json) lyrics cache."""
    with _LYRICS_CACHE_LOCK:
        _LYRICS_CACHE.clear()
        if os.path.isdir(LYRICS_CACHE_DIR):
            try:
                with os.scandir(LYRICS_CACHE_DIR) as entries:
                    for f in entries:
                        if f.is_file() and (f.name.endswith(".lrc") or f.name.endswith(".json")):
                            with contextlib.suppress(OSError):
                                os.remove(f.path)
            except Exception as _exc:
                decky.logger.debug(f'[client:565] suppressed error: {_exc}')


def _get_cached_lyrics(key: str) -> dict | None:
    now = time.time()
    with _LYRICS_CACHE_LOCK:
        if key in _LYRICS_CACHE:
            entry = _LYRICS_CACHE[key]
            cached_at = entry.get("_cached_at", now)
            if (now - cached_at) >= _LYRICS_CACHE_TTL_S:
                del _LYRICS_CACHE[key]
            else:
                _LYRICS_CACHE.move_to_end(key)
                hit = {k: v for k, v in entry.items() if k != "_cached_at"}
                hit["cached"] = True
                return hit

        disk_file = _find_lrc_by_track_id(key)
        if disk_file:
            try:
                with open(disk_file, encoding="utf-8") as f:
                    parsed = _parse_lrc_content(f.read())
                if parsed:
                    stored = dict(parsed)
                    stored["_cached_at"] = now
                    _LYRICS_CACHE[key] = stored
                    _LYRICS_CACHE.move_to_end(key)
                    while len(_LYRICS_CACHE) > _CACHE_MAX_ENTRIES:
                        _LYRICS_CACHE.popitem(last=False)
                    return dict(parsed)
            except Exception as _exc:
                decky.logger.debug(f'[client:596] suppressed error: {_exc}')
    return None


def _put_cached_lyrics(
    key: str,
    data: dict,
    artist: str = "",
    title: str = "",
) -> None:
    if not isinstance(data, dict) or not data.get("ok"):
        return
    if not data.get("synced_lyrics") and not data.get("plain_lyrics"):
        return

    with _LYRICS_CACHE_LOCK:
        stored = dict(data)
        stored["cached"] = False
        stored["_cached_at"] = time.time()
        _LYRICS_CACHE[key] = stored
        _LYRICS_CACHE.move_to_end(key)
        while len(_LYRICS_CACHE) > _CACHE_MAX_ENTRIES:
            _LYRICS_CACHE.popitem(last=False)

        try:
            os.makedirs(LYRICS_CACHE_DIR, exist_ok=True)
            safe_artist = _sanitize_lrc_segment(artist)
            safe_title = _sanitize_lrc_segment(title)
            filename = f"{safe_artist} - {safe_title} [{key}].lrc"
            try:
                target = str(resolve_safe_cache_path(LYRICS_CACHE_DIR, filename))
            except ValueError:
                return

            suffix = f"[{key}].lrc"
            with os.scandir(LYRICS_CACHE_DIR) as entries:
                for entry in entries:
                    if entry.is_file(follow_symlinks=False) and entry.name.endswith(suffix):
                        try:
                            entry_target = str(resolve_safe_cache_path(LYRICS_CACHE_DIR, entry.name))
                        except ValueError:
                            continue
                        if entry_target != target:
                            with contextlib.suppress(OSError):
                                os.remove(entry_target)

            lrc_text = _format_lrc_content(
                title=title,
                artist=artist,
                source=str(data.get("source") or "Unknown"),
                synced_lyrics=data.get("synced_lyrics"),
                plain_lyrics=data.get("plain_lyrics"),
                romalrc=str(data.get("romalrc") or ""),
                klyric=str(data.get("klyric") or ""),
                tlyric=str(data.get("tlyric") or ""),
            )
            tmp_path = f"{target}.{os.getpid()}.tmp"
            with open(tmp_path, "w", encoding="utf-8") as f:
                f.write(lrc_text)
            os.replace(tmp_path, target)
        except Exception as _exc:
            decky.logger.debug(f'[client:657] suppressed error: {_exc}')


def _sanitize_track_title(title: str) -> str:
    """Sanitize track title by stripping remaster, feat, edition, live, and version descriptors."""
    if not title:
        return ""
    cleaned = title
    # 1. Strip parenthesized or bracketed feat/ft/featuring/with
    cleaned = re.sub(
        r"\s*[\(\[](?:feat\.?|ft\.?|featuring|with)\b[^\)\]]*[\)\]]",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    # 2. Strip parenthesized or bracketed descriptors
    cleaned = re.sub(
        r"\s*[\(\[](?:(?:(?:\d{4}(?:\s*-\s*\d{4})?\s+)?remaster(?:ed)?(?:\s+version)?|remastered(?:\s+\d{4})?)|deluxe(?: edition)?|anniversary(?: edition)?|\d+(?:th|st|nd|rd)\s+anniversary(?: edition)?|bonus(?: track)?|live\b[^\)\]]*|radio edit|edit|single|version|mix|original mix|mono|stereo|re-recorded|expanded|acoustic|instrumental|explicit|clean|\d{4}\s+mix)[^\)\]]*[\)\]]",  # noqa: E501
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    # 3. Strip trailing ' - feat / ft / featuring / with ...' or inline ' feat. / ft. ...'
    cleaned = re.sub(
        r"\s*-\s*(?:feat\.?|ft\.?|featuring|with)\b.*$",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r"\s+(?:feat\.?|ft\.?)\s+.+$",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    # 4. Strip trailing hyphen descriptors
    cleaned = re.sub(
        r"\s*-\s*(?:(?:\d{4}(?:\s*-\s*\d{4})?\s+)?remaster(?:ed)?(?:\s+version)?|remastered(?:\s+\d{4})?|deluxe(?: edition)?|anniversary(?: edition)?|\d+(?:th|st|nd|rd)\s+anniversary(?: edition)?|bonus(?: track)?|live\b.*|radio edit|single(?: version)?|album version|original mix|\d{4}\s+mix|mono\b.*|stereo\b.*|re-recorded|acoustic|instrumental).*$",  # noqa: E501
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned if cleaned else title


def _rank_candidate(item: dict, clean_title: str, artist: str, target_duration: int) -> int:
    """Score search candidate based on lyrics presence, title/artist match, and duration proximity."""
    synced = item.get("syncedLyrics")
    plain = item.get("plainLyrics")
    inst = item.get("instrumental", False)
    if not synced and not plain and not inst:
        return -1
    score = 0
    if synced:
        score += 1000
    elif plain:
        score += 500
    elif inst:
        score += 200

    c_title = (item.get("trackName") or item.get("name") or "").lower().strip()
    c_artist = (item.get("artistName") or "").lower().strip()
    t_clean = clean_title.lower().strip()
    a_clean = artist.lower().strip()

    if c_title == t_clean:
        score += 300
    elif t_clean in c_title or c_title in t_clean:
        score += 100

    if a_clean in c_artist or c_artist in a_clean:
        score += 200

    dur = item.get("duration") or 0
    if target_duration > 0 and dur > 0:
        diff = abs(dur - target_duration)
        score -= min(int(diff), 200)

    return score


def _http_lrclib_request(endpoint: str, params: dict, timeout: float = 3.5):
    """Execute HTTP GET to LRCLIB API with CircuitBreaker and error handling."""
    breaker = get_breaker("lrclib")
    if not breaker.allow_request():
        return None
    qs = urllib.parse.urlencode(params)
    url = f"https://lrclib.net{endpoint}?{qs}"
    req = urllib.request.Request(url, headers={"User-Agent": _LRCLIB_USER_AGENT})
    try:
        with _urlopen_no_redirect(req, timeout=timeout) as resp:  # nosec B310 - constant https://lrclib.net URL
            raw = _read_bounded(resp, MAX_LYRICS_BYTES).decode("utf-8")
            data = json.loads(raw)
            breaker.record_success()
            return data
    except urllib.error.HTTPError as e:
        if e.code == 404:
            breaker.record_success()
            return None
        if e.code == 429:
            raw_retry = e.headers.get("Retry-After", 5) if e.headers else 5
            try:
                retry_after = max(1.0, float(raw_retry))
            except (TypeError, ValueError):
                retry_after = 5.0
            breaker.record_failure(retry_after_s=min(60.0, retry_after))
            decky.logger.warning("LRCLIB rate limit exceeded (429); backing off %.1fs", min(60.0, retry_after))
            return None
        if e.code >= 500:
            breaker.record_failure()
        return None
    except Exception:
        breaker.record_failure()
        return None


# 1. Spotify CDP Native Lyrics
def _fetch_spotify_cdp_lyrics() -> dict | None:
    try:
        from py_modules.domains.audio.engine import _cdp_evaluate

        expr = """
        (async () => {
          try {
            const lines = Array.from(
              document.querySelectorAll('[data-testid="lyrics-line"], .lyrics-lyricsContent-lyric')
            );
            if (!lines || lines.length === 0) return null;
            const text = lines.map(el => el.textContent.trim()).filter(Boolean).join('\\n');
            if (text) {
              return { plainLyrics: text, syncedLyrics: null };
            }
          } catch {}
          return null;
        })()
        """
        val = _cdp_evaluate(expr, port=SPOTIFY_CDP_PORT, timeout=2.5)
        if isinstance(val, dict) and (val.get("syncedLyrics") or val.get("plainLyrics")):
            return val
    except Exception as _exc:
        decky.logger.debug(f'[client:797] suppressed error: {_exc}')
    return None


# 3. NetEase Cloud Music API
def _fetch_netease_lyrics(clean_title: str, artist: str) -> dict | None:
    try:
        query = urllib.parse.quote(f"{clean_title} {artist}".strip(), safe="")
        search_url = f"https://music.163.com/api/search/get/web?s={query}&type=1&offset=0&total=true&limit=5"
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",  # noqa: E501
            "Referer": "https://music.163.com",
        }
        req = urllib.request.Request(search_url, headers=headers)
        with _urlopen_no_redirect(req, timeout=3.5) as resp:  # nosec B310 - constant https://music.163.com URL, context=_API_SSL_CTX
            data = json.loads(_read_bounded(resp, MAX_LYRICS_BYTES).decode("utf-8", errors="ignore"))

        songs = data.get("result", {}).get("songs", [])
        if not songs:
            return None
        song_id = songs[0].get("id")
        if not song_id:
            return None

        lyric_url = f"https://music.163.com/api/song/lyric?os=pc&id={song_id}&lv=-1&kv=-1&tv=-1&rv=-1"
        l_req = urllib.request.Request(lyric_url, headers=headers)
        with _urlopen_no_redirect(l_req, timeout=3.5) as l_resp:  # nosec B310 - constant https://music.163.com URL, context=_API_SSL_CTX
            l_data = json.loads(_read_bounded(l_resp, MAX_LYRICS_BYTES).decode("utf-8", errors="ignore"))

        lrc_text = (l_data.get("lrc") or {}).get("lyric", "")
        if not lrc_text:
            return None
        romalrc = (l_data.get("romalrc") or {}).get("lyric", "")
        klyric = (l_data.get("klyric") or {}).get("lyric", "")
        tlyric = (l_data.get("tlyric") or {}).get("lyric", "")

        # Check if synced LRC format [mm:ss.xx]
        if re.search(r"\[\d{2}:\d{2}\.\d{2,3}\]", lrc_text):
            return {
                "syncedLyrics": lrc_text,
                "plainLyrics": None,
                "romalrc": romalrc,
                "klyric": klyric,
                "tlyric": tlyric,
            }
        return {
            "syncedLyrics": None,
            "plainLyrics": lrc_text,
            "romalrc": romalrc,
            "klyric": klyric,
            "tlyric": tlyric,
        }
    except Exception:
        return None


# 4. Musixmatch LRC fallback
def _fetch_musixmatch_lyrics(clean_title: str, artist: str) -> dict | None:
    try:
        # Query public lyrics proxy
        q = urllib.parse.urlencode({"track_name": clean_title, "artist_name": artist})
        url = f"https://api.textyl.co/api/lyrics?{q}"
        req = urllib.request.Request(url, headers={"User-Agent": _LRCLIB_USER_AGENT})
        with _urlopen_no_redirect(req, timeout=3.5) as resp:  # nosec B310 - constant https://api.textyl.co URL
            data = json.loads(_read_bounded(resp, MAX_LYRICS_BYTES).decode("utf-8", errors="ignore"))
        if isinstance(data, list) and data:
            # Array of {time: seconds, text: string}
            lines = []
            for item in data:
                t = float(item.get("time", 0))
                m = int(t // 60)
                s = int(t % 60)
                ms = int((t - int(t)) * 100)
                lines.append(f"[{m:02d}:{s:02d}.{ms:02d}]{item.get('text', '')}")
            if lines:
                return {"syncedLyrics": "\n".join(lines), "plainLyrics": None}
    except Exception as _exc:
        decky.logger.debug(f'[client:874] suppressed error: {_exc}')
    return None


# 5. Plain-text fallback (lyrics.ovh)
def _fetch_plain_lyrics_fallback(clean_title: str, artist: str) -> dict | None:
    try:
        a_enc = urllib.parse.quote(artist, safe="")
        t_enc = urllib.parse.quote(clean_title, safe="")
        url = f"https://api.lyrics.ovh/v1/{a_enc}/{t_enc}"
        req = urllib.request.Request(url, headers={"User-Agent": _LRCLIB_USER_AGENT})
        with _urlopen_no_redirect(req, timeout=3.5) as resp:  # nosec B310 - constant https://api.lyrics.ovh URL
            data = json.loads(_read_bounded(resp, MAX_LYRICS_BYTES).decode("utf-8", errors="ignore"))
        lyrics = data.get("lyrics")
        if lyrics and lyrics.strip():
            return {"syncedLyrics": None, "plainLyrics": lyrics.strip()}
    except Exception as _exc:
        decky.logger.debug(f'[client:891] suppressed error: {_exc}')
    return None


def _fetch_lyrics_sync(
    track_name: str,
    artist_name: str,
    duration_sec: int = 0,
    provider_offset: int = 0,
    track_id: str = "",
    force_refresh: bool = False,
    *args,
    **kwargs,
) -> dict:
    """Multi-source lyrics waterfall with 5 tiers, provider offset, and .lrc disk caching."""
    t_name = (track_name or "").strip()
    a_name = (artist_name or "").strip()
    if not t_name or not a_name:
        return {"ok": False, "error": "Missing query"}

    try:
        dur_sec = int(float(duration_sec or 0))
    except (ValueError, TypeError):
        dur_sec = 0

    clean_title = _sanitize_track_title(t_name)
    primary_artist = a_name.split(",")[0].strip() if "," in a_name else a_name
    safe_id = _sanitize_track_id(track_id, a_name, clean_title)

    def _attach_romanization(payload: dict) -> dict:
        enriched = enrich_lyrics_lines(
            payload.get("synced_lyrics"),
            payload.get("plain_lyrics"),
            str(payload.get("romalrc") or ""),
        )
        payload["romanized_lines"] = enriched["romanized_lines"]
        payload["romanized_plain"] = enriched["romanized_plain"]
        return payload

    if provider_offset == 0 and not force_refresh:
        cached = _get_cached_lyrics(safe_id)
        if cached is not None:
            return _attach_romanization(cached)

    def _cache_and_return(payload: dict) -> dict:
        payload["cached"] = False
        _put_cached_lyrics(safe_id, payload, artist=a_name, title=clean_title)
        return _attach_romanization(payload)

    # Waterfall Providers
    # 0: Spotify CDP
    # 1: LRCLIB
    # 2: NetEase
    # 3: Musixmatch
    # 4: Lyrics.ovh

    # Step 1: Spotify Native CDP
    if provider_offset <= 0:
        cdp_res = _fetch_spotify_cdp_lyrics()
        if cdp_res and (cdp_res.get("syncedLyrics") or cdp_res.get("plainLyrics")):
            return _cache_and_return(
                {
                    "ok": True,
                    "synced_lyrics": cdp_res.get("syncedLyrics"),
                    "plain_lyrics": cdp_res.get("plainLyrics"),
                    "source": "Spotify",
                }
            )

    # Step 2: LRCLIB
    if provider_offset <= 1:

        def _try_get_lrclib(title: str, artist: str, dur: int) -> dict | None:
            p = {"track_name": title, "artist_name": artist}
            if dur > 0:
                p["duration"] = dur
            data = _http_lrclib_request("/api/get", p)
            if isinstance(data, dict) and (
                data.get("syncedLyrics") or data.get("plainLyrics") or data.get("instrumental")
            ):
                return data
            return None

        def _try_search_lrclib(query_params: dict) -> dict | None:
            data = _http_lrclib_request("/api/search", query_params)
            if isinstance(data, list) and data:
                best = None
                best_score = -1
                for item in data:
                    score = _rank_candidate(item, clean_title, a_name, dur_sec)
                    if score > best_score:
                        best_score = score
                        best = item
                if best and best_score >= 0:
                    return best
            return None

        lrclib_item = None
        if dur_sec > 0:
            lrclib_item = _try_get_lrclib(clean_title, a_name, dur_sec)
            if not lrclib_item and primary_artist != a_name:
                lrclib_item = _try_get_lrclib(clean_title, primary_artist, dur_sec)

        if not lrclib_item:
            lrclib_item = _try_get_lrclib(clean_title, a_name, 0)
            if not lrclib_item and primary_artist != a_name:
                lrclib_item = _try_get_lrclib(clean_title, primary_artist, 0)

        if not lrclib_item:
            lrclib_item = _try_search_lrclib({"q": f"{clean_title} {a_name}".strip()})

        if not lrclib_item and clean_title != t_name:
            lrclib_item = _try_get_lrclib(t_name, a_name, 0) or _try_search_lrclib({"q": f"{t_name} {a_name}".strip()})

        if lrclib_item and (
            lrclib_item.get("syncedLyrics") or lrclib_item.get("plainLyrics") or lrclib_item.get("instrumental")
        ):
            synced = lrclib_item.get("syncedLyrics")
            plain = lrclib_item.get("plainLyrics")
            if not synced and not plain and lrclib_item.get("instrumental"):
                plain = "♪ Instrumental ♪"
            return _cache_and_return(
                {
                    "ok": True,
                    "synced_lyrics": synced,
                    "plain_lyrics": plain,
                    "source": "LRCLIB",
                }
            )

    # Step 3: NetEase Cloud Music
    if provider_offset <= 2:
        ne_res = _fetch_netease_lyrics(clean_title, a_name)
        if not ne_res and primary_artist != a_name:
            ne_res = _fetch_netease_lyrics(clean_title, primary_artist)
        if ne_res and (ne_res.get("syncedLyrics") or ne_res.get("plainLyrics")):
            return _cache_and_return(
                {
                    "ok": True,
                    "synced_lyrics": ne_res.get("syncedLyrics"),
                    "plain_lyrics": ne_res.get("plainLyrics"),
                    "source": "NetEase",
                    "romalrc": ne_res.get("romalrc", ""),
                    "klyric": ne_res.get("klyric", ""),
                    "tlyric": ne_res.get("tlyric", ""),
                }
            )

    # Step 4: Musixmatch fallback
    if provider_offset <= 3:
        mm_res = _fetch_musixmatch_lyrics(clean_title, a_name)
        if not mm_res and primary_artist != a_name:
            mm_res = _fetch_musixmatch_lyrics(clean_title, primary_artist)
        if mm_res and (mm_res.get("syncedLyrics") or mm_res.get("plainLyrics")):
            return _cache_and_return(
                {
                    "ok": True,
                    "synced_lyrics": mm_res.get("syncedLyrics"),
                    "plain_lyrics": mm_res.get("plainLyrics"),
                    "source": "Musixmatch",
                }
            )

    # Step 5: Plain-text fallback (Lyrics.ovh)
    ovh_res = _fetch_plain_lyrics_fallback(clean_title, primary_artist)
    if ovh_res and ovh_res.get("plainLyrics"):
        return _cache_and_return(
            {
                "ok": True,
                "synced_lyrics": None,
                "plain_lyrics": ovh_res.get("plainLyrics"),
                "source": "Lyrics.ovh",
            }
        )

    return {"ok": False, "error": "Lyrics not found"}
