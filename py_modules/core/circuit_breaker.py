"""Pure-stdlib CircuitBreaker, @rpc_safe envelope wrapper, and secret redaction (RESIL-01)."""

from __future__ import annotations

import asyncio
import functools
import inspect
import logging
import random
import re
import sys
import threading
import time
from collections.abc import Callable
from typing import Any

_FALLBACK_LOGGER = logging.getLogger("deckify.resilience")

_BEARER_RE = re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]+")
_AUTH_HEADER_RE = re.compile(r"(?i)\bAuthorization\s*[:=]\s*[^\s,;\"']+(?:\s+[^\s,;\"']+)?")
_TOKEN_KV_RE = re.compile(
    r"(?i)(\b(?:access_token|refresh_token|client_secret)\b\s*[:=]\s*[\"']?)([^\"'\s&,;\}]+)"
)


def redact_secrets(text: str) -> str:
    """Strip Bearer tokens, access_token, refresh_token, and Authorization headers from text."""
    if not text:
        return ""
    cleaned = _BEARER_RE.sub("Bearer [REDACTED]", str(text))
    cleaned = _AUTH_HEADER_RE.sub("Authorization: [REDACTED]", cleaned)
    cleaned = _TOKEN_KV_RE.sub(r"\1[REDACTED]", cleaned)
    return cleaned


def _get_logger() -> Any:
    decky_mod = sys.modules.get("decky")
    if decky_mod is not None and getattr(decky_mod, "logger", None) is not None:
        return decky_mod.logger
    return _FALLBACK_LOGGER


class CircuitBreaker:
    """Thread-safe 3-state circuit breaker with jittered exponential backoff and Retry-After."""

    def __init__(
        self,
        name: str,
        *,
        failure_threshold: int = 3,
        base_cooldown_s: float = 5.0,
        max_cooldown_s: float = 60.0,
    ) -> None:
        self.name = name
        self.failure_threshold = max(1, int(failure_threshold))
        self.base_cooldown_s = max(0.0, float(base_cooldown_s))
        self.max_cooldown_s = max(self.base_cooldown_s, float(max_cooldown_s))
        self._lock = threading.Lock()
        self._state: str = "closed"
        self._failures: int = 0
        self._open_until: float = 0.0
        self._half_open_in_flight: bool = False

    @property
    def state(self) -> str:
        with self._lock:
            return self._state

    @property
    def failures(self) -> int:
        with self._lock:
            return self._failures

    def allow_request(self) -> bool:
        with self._lock:
            if self._state == "closed":
                return True
            if self._state == "open":
                if time.monotonic() >= self._open_until:
                    self._state = "half_open"
                    self._half_open_in_flight = True
                    return True
                return False
            # half_open
            if not self._half_open_in_flight:
                self._half_open_in_flight = True
                return True
            return False

    def is_open(self) -> bool:
        with self._lock:
            return self._state == "open" and time.monotonic() < self._open_until

    def remaining_cooldown_s(self) -> float:
        with self._lock:
            if self._state != "open":
                return 0.0
            return max(0.0, self._open_until - time.monotonic())

    def record_success(self) -> None:
        with self._lock:
            # Do not let an already in-flight 200 OK prematurely close an actively open breaker.
            if self._state == "open" and time.monotonic() < self._open_until:
                return
            self._failures = 0
            self._open_until = 0.0
            self._state = "closed"
            self._half_open_in_flight = False

    def record_failure(self, retry_after_s: float | None = None) -> float:
        with self._lock:
            self._failures += 1
            self._half_open_in_flight = False
            if retry_after_s is not None:
                cooldown = max(0.0, float(retry_after_s))
                self._state = "open"
                self._open_until = time.monotonic() + cooldown
                return cooldown
            if self._state == "half_open" or self._failures >= self.failure_threshold:
                if self.base_cooldown_s <= 0.0:
                    raw = 0.0
                else:
                    exponent = min(max(0, self._failures - 1), 60)
                    raw = min(self.max_cooldown_s, self.base_cooldown_s * (2.0 ** exponent))
                jittered = raw * random.uniform(0.8, 1.2)  # nosec B311 - non-cryptographic backoff jitter
                cooldown = min(self.max_cooldown_s, float(jittered))
                self._state = "open"
                self._open_until = time.monotonic() + cooldown
                return cooldown
            return 0.0

    def open_for(self, seconds: float) -> float:
        with self._lock:
            cooldown = max(0.0, float(seconds))
            self._state = "open"
            self._open_until = time.monotonic() + cooldown
            self._half_open_in_flight = False
            return cooldown

    def release_probe(self) -> None:
        """Release an in-flight half-open probe slot without altering state or failure count."""
        with self._lock:
            if self._state == "half_open" and self._half_open_in_flight:
                self._half_open_in_flight = False

    def reset(self) -> None:
        with self._lock:
            self._state = "closed"
            self._failures = 0
            self._open_until = 0.0
            self._half_open_in_flight = False

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            now = time.monotonic()
            state = self._state
            remaining = 0.0
            if state == "open":
                remaining = max(0.0, self._open_until - now)
                if remaining <= 0.0:
                    state = "half_open"
            return {
                "name": self.name,
                "state": state,
                "failures": self._failures,
                "remaining_cooldown_s": round(remaining, 3),
            }


_REGISTRY_LOCK = threading.Lock()
_BREAKERS: dict[str, CircuitBreaker] = {
    "spotify_api": CircuitBreaker("spotify_api"),
    "lrclib": CircuitBreaker("lrclib"),
    "netease_api": CircuitBreaker("netease_api"),
    "steam_cdp": CircuitBreaker("steam_cdp"),
}


def get_breaker(name: str) -> CircuitBreaker:
    """Return the singleton CircuitBreaker for the given domain name."""
    with _REGISTRY_LOCK:
        breaker = _BREAKERS.get(name)
        if breaker is None:
            breaker = CircuitBreaker(name)
            _BREAKERS[name] = breaker
        return breaker


def get_lrclib_breaker() -> CircuitBreaker:
    """Return the dedicated LRCLIB CircuitBreaker isolated from Spotify Web API (D-17)."""
    return get_breaker("lrclib")


def get_netease_breaker() -> CircuitBreaker:
    """Return the dedicated NetEase CircuitBreaker isolated from Spotify Web API (D-13)."""
    return get_breaker("netease_api")


def all_breaker_snapshots() -> dict[str, dict[str, Any]]:
    """Return diagnostic snapshots for all registered circuit breakers."""
    with _REGISTRY_LOCK:
        items = list(_BREAKERS.items())
    return {name: breaker.snapshot() for name, breaker in items}


def rpc_envelope(
    ok: bool,
    data: Any = None,
    *,
    code: str = "RPC_ERROR",
    message: str = "",
    retryable: bool = False,
) -> dict[str, Any]:
    """Construct a uniform { ok, data, error: { code, message, retryable } } RPC envelope."""
    if ok:
        return {"ok": True, "data": data, "error": None}
    return {
        "ok": False,
        "data": None,
        "error": {
            "code": str(code or "RPC_ERROR"),
            "message": redact_secrets(message),
            "retryable": bool(retryable),
        },
    }


def _classify_exception(exc: Exception) -> tuple[str, str, bool]:
    safe_msg = redact_secrets(str(exc) or exc.__class__.__name__)
    explicit_code = getattr(exc, "code", None)
    if isinstance(exc, TimeoutError):
        return (str(explicit_code or "TIMEOUT"), safe_msg, True)
    if isinstance(exc, (ConnectionError, OSError)):
        return (str(explicit_code or "NETWORK_ERROR"), safe_msg, True)
    if hasattr(exc, "retry_after") or "RateLimit" in exc.__class__.__name__ or "Circuit" in exc.__class__.__name__:
        return (str(explicit_code or "RATE_LIMITED"), safe_msg, True)
    retryable = bool(getattr(exc, "retryable", False))
    return (str(explicit_code or "RPC_ERROR"), safe_msg, retryable)


def rpc_safe(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Wrap sync or async RPC handlers so unhandled exceptions return a redacted RpcEnvelope."""
    if inspect.iscoroutinefunction(fn):

        @functools.wraps(fn)
        async def async_wrapper(*args: Any, **kwargs: Any) -> Any:
            try:
                return await fn(*args, **kwargs)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                code, safe_msg, retryable = _classify_exception(exc)
                _get_logger().error(f"RPC {fn.__name__} failed [{code}]: {safe_msg}")
                return rpc_envelope(False, code=code, message=safe_msg, retryable=retryable)

        return async_wrapper

    @functools.wraps(fn)
    def sync_wrapper(*args: Any, **kwargs: Any) -> Any:
        try:
            return fn(*args, **kwargs)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            code, safe_msg, retryable = _classify_exception(exc)
            _get_logger().error(f"RPC {fn.__name__} failed [{code}]: {safe_msg}")
            return rpc_envelope(False, code=code, message=safe_msg, retryable=retryable)

    return sync_wrapper
