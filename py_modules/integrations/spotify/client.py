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
    opener = urllib.request.build_opener(_NoRedirectHandler(), urllib.request.HTTPSHandler(context=_API_SSL_CTX))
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
        return urllib.error.HTTPError(err.url, err.code, str(err.msg), err.hdrs, None)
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

    probe_settled = False
    cache_key = None
    inflight_entry = None
    is_leader = False
    req_epoch = 0
    try:
        if norm_method in ("PUT", "POST", "DELETE"):
            with _API_CACHE_LOCK:
                _CACHE_EPOCH += 1
                _GET_CACHE.clear()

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
        if not _pace_outgoing_request(priority=effective_priority):
            err_rl = SpotifyRateLimitError(
                "Spotify API request scheduler timed out waiting for rate-limit slot",
                retry_after=1.0,
            )
            if is_leader and inflight_entry is not None:
                inflight_entry["error"] = err_rl
            raise err_rl
        if not req.full_url.startswith("https://"):
            raise ValueError(f"Refusing non-HTTPS Spotify API URL: {req.full_url}")
        with _urlopen_no_redirect(req, timeout=10) as resp:  # nosec B310 - validated https:// scheme, no redirects
            prev_failures = 0
            with _BREAKER_LOCK:
                if not breaker.is_open():
                    prev_failures = _BREAKER_FAILURES
                    _BREAKER_FAILURES = 0
                    breaker.record_success()
                    probe_settled = True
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
                        if req_epoch == _CACHE_EPOCH:
                            _GET_CACHE[cache_key] = (time.monotonic() + ttl, copy.deepcopy(result))
                            _GET_CACHE.move_to_end(cache_key)
                            while len(_GET_CACHE) > _GET_CACHE_MAX_SIZE:
                                _GET_CACHE.popitem(last=False)
                if is_leader and inflight_entry is not None:  # pragma: no branch -- followers return early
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
                exp_backoff = min(_BREAKER_MAX_SECONDS, _BREAKER_BASE_SECONDS * (2 ** min(_BREAKER_FAILURES - 1, 6)))
                cooldown = max(retry_after, exp_backoff)
                breaker.open_for(cooldown)
                probe_settled = True
            decky.logger.warning(
                "Spotify API 429 rate limit on %s %s (retry_after=%.1fs, cooldown=%.1fs, failures=%d)"
                " — circuit breaker opened",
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
            probe_settled = True
        else:
            # Non-429, non-5xx HTTP errors (400/401/403/404) confirm upstream is reachable.
            with _BREAKER_LOCK:
                if not breaker.is_open():
                    _BREAKER_FAILURES = 0
                    breaker.record_success()
                    probe_settled = True
        if is_leader and inflight_entry is not None:
            inflight_entry["error"] = err_to_raise
        raise
    except SpotifyRateLimitError as e:
        if is_leader and inflight_entry is not None:
            inflight_entry["error"] = e
        raise
    except Exception as e:
        breaker.record_failure()
        probe_settled = True
        if is_leader and inflight_entry is not None:
            inflight_entry["error"] = e
        raise
    finally:
        if not probe_settled:
            breaker.release_probe()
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


from py_modules.integrations.spotify.lyrics_client import (
    _CACHE_LOCK,
    _CACHE_MAX_ENTRIES,
    _LRC_META_TAG_RE,
    _LRC_TIMESTAMP_LINE_RE,
    _LRCLIB_USER_AGENT,
    _LYRICS_CACHE,
    _LYRICS_CACHE_TTL_S,
    _clear_lyrics_cache,
    _fetch_lyrics_sync,
    _fetch_musixmatch_lyrics,
    _fetch_netease_lyrics,
    _fetch_plain_lyrics_fallback,
    _fetch_spotify_cdp_lyrics,
    _find_lrc_by_track_id,
    _format_lrc_content,
    _get_cached_lyrics,
    _http_lrclib_request,
    _is_safe_lrc_path,
    _parse_lrc_content,
    _put_cached_lyrics,
    _rank_candidate,
    _sanitize_lrc_segment,
    _sanitize_track_id,
    _sanitize_track_title,
)
from py_modules.integrations.spotify.lyrics_client import _LYRICS_CACHE_LOCK as _IMPORTED_LYRICS_CACHE_LOCK

_LYRICS_CACHE_LOCK = _IMPORTED_LYRICS_CACHE_LOCK
