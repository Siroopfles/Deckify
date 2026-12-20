"""Spotify Canvas CDP lookup helper with strict URL validation and Eco-Mode gate."""

from __future__ import annotations

import json
import re
from collections import OrderedDict
from typing import Any
from urllib.parse import urlparse

from py_modules.core.config import SPOTIFY_CDP_PORT
from py_modules.integrations.cdp.client import DEFAULT_CDP_TIMEOUT, evaluate_with_registry

CANVAS_ALLOWED_HOSTS: tuple[str, ...] = (
    "canvaz.scdn.co",
    "video-fa.scdn.co",
    "image-cdn-ak.spotifycdn.com",
    "image-cdn-fa.spotifycdn.com",
)
_CANVAS_ALLOWED_SUFFIXES: tuple[str, ...] = (
    ".scdn.co",
    ".spotifycdn.com",
)
MAX_CANVAS_CACHE_ENTRIES = 64
_NEGATIVE_CACHE_SENTINEL = ""

_TRACK_URI_RE = re.compile(r"^spotify:track:[A-Za-z0-9]{1,64}$")
_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")

_canvas_cache: OrderedDict[str, str] = OrderedDict()


def validate_canvas_url(url: str | None) -> str:
    """Return normalized https:// Spotify CDN URL if valid and allowlisted, else ''."""
    if not isinstance(url, str):
        return ""
    raw = url.strip()
    # Backslashes are a URL-parser confusion / SSRF bypass vector
    # (e.g. https://evil.com\@canvaz.scdn.co/x.mp4) (INT-24).
    if not raw or "\\" in raw or _CONTROL_CHAR_RE.search(raw):
        return ""
    if any(ch.isspace() for ch in raw):
        return ""

    try:
        parsed = urlparse(raw)
    except ValueError:
        return ""

    if parsed.scheme.lower() != "https":
        return ""
    if parsed.username is not None or parsed.password is not None:
        return ""
    try:
        if parsed.port not in (None, 443):
            return ""
    except ValueError:
        return ""

    hostname = (parsed.hostname or "").lower()
    if not hostname or hostname.endswith("."):
        return ""

    is_allowed = hostname in CANVAS_ALLOWED_HOSTS or any(
        hostname.endswith(suffix) and len(hostname) > len(suffix)
        for suffix in _CANVAS_ALLOWED_SUFFIXES
    )
    if not is_allowed:
        return ""

    return raw


def is_eco_suppressing_canvas(eco_status: dict[str, Any] | None) -> bool:
    """Return True when handheld Eco-Mode should suppress Canvas video playback."""
    if not isinstance(eco_status, dict):
        return False
    return bool(
        eco_status.get("animations_suspended")
        or eco_status.get("status") == "on_battery_active"
    )


def clear_canvas_cache() -> None:
    """Clear the bounded in-memory Canvas URL cache."""
    _canvas_cache.clear()


def _cache_get(track_uri: str) -> str | None:
    val = _canvas_cache.get(track_uri)
    if val is None:
        return None
    _canvas_cache.move_to_end(track_uri)
    return val


def _cache_set(track_uri: str, canvas_url: str) -> None:
    _canvas_cache[track_uri] = canvas_url
    _canvas_cache.move_to_end(track_uri)
    while len(_canvas_cache) > MAX_CANVAS_CACHE_ENTRIES:
        _canvas_cache.popitem(last=False)


def _build_canvas_lookup_js(track_uri: str) -> str:
    uri_literal = json.dumps(track_uri)
    return f"""
    const targetUri = {uri_literal};
    const pickUrl = (val) => {{
      if (!val) return '';
      if (typeof val === 'string') return val;
      if (typeof val === 'object') {{
        return String(val.canvasUrl || val.canvas_url || val.url || val.videoUrl || '');
      }}
      return '';
    }};
    try {{
      const canvasApi = getService('CanvasAPI');
      if (canvasApi && typeof canvasApi.getCanvas === 'function') {{
        const c = await canvasApi.getCanvas(targetUri);
        const u = pickUrl(c);
        if (u) return {{ ok: true, canvas_url: u }};
      }}
    }} catch (_e) {{}}
    try {{
      const playerApi = getService('PlayerAPI');
      const state = playerApi?.getState?.() || playerApi?._state || null;
      const item = state?.item || state?.track || null;
      if (item && (!item.uri || item.uri === targetUri)) {{
        const meta = item.metadata || {{}};
        const u = pickUrl(
          item.canvas ||
          item.canvasUrl ||
          meta['canvas.url'] ||
          meta.canvas_url ||
          state?.canvas
        );
        if (u) return {{ ok: true, canvas_url: u }};
      }}
    }} catch (_e) {{}}
    try {{
      const platform = window?.Spicetify?.Platform || null;
      const canvas = platform?.CanvasAPI || null;
      if (canvas && typeof canvas.getCanvas === 'function') {{
        const c = await canvas.getCanvas(targetUri);
        const u = pickUrl(c);
        if (u) return {{ ok: true, canvas_url: u }};
      }}
    }} catch (_e) {{}}
    return {{ ok: true, canvas_url: '' }};
    """


def get_track_canvas_url(
    track_uri: str,
    *,
    enabled: bool = False,
    eco_status: dict[str, Any] | None = None,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict[str, Any]:
    """Resolve a validated Spotify Canvas video URL via CDP, with safe static-art fallback."""
    if not enabled:
        return {"ok": True, "canvas_url": "", "fallback": True, "reason": "disabled"}

    if is_eco_suppressing_canvas(eco_status):
        return {"ok": True, "canvas_url": "", "fallback": True, "reason": "eco_mode"}

    if not isinstance(track_uri, str) or not _TRACK_URI_RE.fullmatch(track_uri):
        return {"ok": True, "canvas_url": "", "fallback": True, "reason": "invalid_track_uri"}

    cached = _cache_get(track_uri)
    if cached is not None:
        if cached == _NEGATIVE_CACHE_SENTINEL:
            return {"ok": True, "canvas_url": "", "fallback": True, "reason": "unavailable"}
        return {"ok": True, "canvas_url": cached, "fallback": False, "reason": ""}

    body_js = _build_canvas_lookup_js(track_uri)
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if not isinstance(res, dict) or not res.get("ok"):
        return {"ok": True, "canvas_url": "", "fallback": True, "reason": "unavailable"}

    raw_url = res.get("canvas_url")
    if raw_url is None:
        raw_url = res.get("url")
    if not raw_url:
        _cache_set(track_uri, _NEGATIVE_CACHE_SENTINEL)
        return {"ok": True, "canvas_url": "", "fallback": True, "reason": "unavailable"}

    valid_url = validate_canvas_url(raw_url if isinstance(raw_url, str) else str(raw_url))
    if not valid_url:
        _cache_set(track_uri, _NEGATIVE_CACHE_SENTINEL)
        return {"ok": True, "canvas_url": "", "fallback": True, "reason": "invalid_url"}

    _cache_set(track_uri, valid_url)
    return {"ok": True, "canvas_url": valid_url, "fallback": False, "reason": ""}
