import asyncio
import base64
import hashlib
import json
import secrets
import urllib.parse
import urllib.request

from py_modules.core.config import _API_SSL_CTX, SPOTIFY_TOKEN_URL


class TokenLifecycleLock:
    """Reentrant async lock serializing the Spotify token lifecycle (INT-03).

    Token refresh, profile switch, logout and the OAuth callback exchange all
    mutate the same token state, so they must never interleave across
    accounts. Reentrancy (same task) is required because profile switch
    pauses playback while holding the lock, and pausing may itself trigger a
    token refresh in the same task; a plain asyncio.Lock would deadlock.
    """

    def __init__(self, inner: asyncio.Lock | None = None):
        self._inner = inner if isinstance(inner, asyncio.Lock) else asyncio.Lock()
        self._owner: asyncio.Task | None = None
        self._depth = 0

    async def acquire(self) -> bool:
        task = asyncio.current_task()
        if task is not None and self._owner is task:
            self._depth += 1
            return True
        await self._inner.acquire()
        self._owner = task
        self._depth = 1
        return True

    def release(self) -> None:
        task = asyncio.current_task()
        if task is None or self._owner is not task:
            raise RuntimeError("TokenLifecycleLock released by a task that does not own it")
        self._depth -= 1
        if self._depth <= 0:
            self._owner = None
            self._depth = 0
            self._inner.release()

    def locked(self) -> bool:
        return self._inner.locked()

    async def __aenter__(self) -> "TokenLifecycleLock":
        await self.acquire()
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        self.release()


_global_token_lifecycle_lock: TokenLifecycleLock | None = None


def _get_token_lifecycle_lock(plugin=None) -> TokenLifecycleLock:
    """Return the single shared token lifecycle lock for a plugin (INT-03).

    Reuses an existing ``_token_refresh_lock``/``_profile_switch_lock`` as the
    inner lock so every historical entry point serializes on the same object.
    """
    global _global_token_lifecycle_lock
    if plugin is None:
        if _global_token_lifecycle_lock is None:
            _global_token_lifecycle_lock = TokenLifecycleLock()
        return _global_token_lifecycle_lock
    lock = getattr(plugin, "_token_lifecycle_lock", None)
    if not isinstance(lock, TokenLifecycleLock):
        inner = getattr(plugin, "_token_refresh_lock", None)
        if not isinstance(inner, asyncio.Lock):
            inner = getattr(plugin, "_profile_switch_lock", None)
        lock = TokenLifecycleLock(inner if isinstance(inner, asyncio.Lock) else None)
        plugin._token_lifecycle_lock = lock
    # Keep the historical attributes pointing at the same lock object.
    plugin._token_refresh_lock = lock
    plugin._profile_switch_lock = lock
    return lock


def _generate_pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


class _TokenNoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _spotify_token_request(params: dict) -> dict:
    data = urllib.parse.urlencode(params).encode("utf-8")
    req = urllib.request.Request(
        SPOTIFY_TOKEN_URL,
        data=data,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    # No redirects: the form body carries the auth code / PKCE verifier and
    # must never be forwarded to a redirect target (INT-14). Bounded read.
    opener = urllib.request.build_opener(
        _TokenNoRedirectHandler(), urllib.request.HTTPSHandler(context=_API_SSL_CTX)
    )
    with opener.open(req, timeout=10) as resp:  # nosec B310 - constant HTTPS SPOTIFY_TOKEN_URL
        data = resp.read(1024 * 1024 + 1)
        if len(data) > 1024 * 1024:
            raise ValueError("Spotify token response exceeds size limit")
        return json.loads(data)
