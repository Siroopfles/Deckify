"""CDP WebSocket/HTTP transport, Platform.Registry preamble, and sanitization helpers."""

import html

try:
    from html.parser import HTMLParser
except ImportError:  # Decky Loader frozen Python omits html.parser
    HTMLParser = None  # type: ignore[assignment,misc]
import re
import time

from py_modules.core.circuit_breaker import get_breaker
from py_modules.core.config import SPOTIFY_CDP_PORT, decky

DEFAULT_CDP_TIMEOUT = 4.0


if HTMLParser is not None:

    class _HtmlTextExtractor(HTMLParser):
        """Linear-time HTML tag stripper (avoids regex polynomial backtracking)."""

        def __init__(self) -> None:
            super().__init__(convert_charrefs=True)
            self._parts: list[str] = []

        def handle_data(self, data: str) -> None:
            self._parts.append(data)

        def get_text(self) -> str:
            return "".join(self._parts)


def _strip_html_linear(raw: str) -> str:
    """Pure-Python O(n) HTML tag stripper fallback when html.parser is absent.

    Preserves bare '<' characters (e.g. 'A < B') instead of truncating the rest of the string.
    """
    parts: list[str] = []
    n = len(raw)
    i = 0
    while i < n:
        ch = raw[i]
        if ch == "<":
            close = raw.find(">", i + 1)
            next_open = raw.find("<", i + 1)
            if close != -1 and (next_open == -1 or close < next_open):
                i = close + 1
                continue
        parts.append(ch)
        i += 1
    return "".join(parts)


def _strip_html(text: str | None) -> str:
    """Strip HTML tags and decode HTML entities once, normalizing whitespace."""
    if text is None:
        return ""
    raw = str(text)
    if HTMLParser is not None:
        extractor = _HtmlTextExtractor()
        extractor.feed(raw)
        extractor.close()
        cleaned = extractor.get_text()
    else:
        stripped = _strip_html_linear(raw)
        cleaned = html.unescape(stripped)
    return re.sub(r"\s+", " ", cleaned).strip()


def _safe_image_url(url: str | None) -> str:
    """Validate image URL scheme (https:// or safe raster data:image/*) before returning to frontend."""
    raw = str(url or "").strip()
    if not raw:
        return ""
    low = raw.lower()
    if low.startswith("https://"):
        return raw
    if low.startswith("data:"):
        if low.startswith("data:image/svg+xml"):
            return ""
        if low.startswith(
            ("data:image/png", "data:image/jpeg", "data:image/jpg", "data:image/webp", "data:image/gif")
        ):
            return raw
        return ""
    return ""

_REGISTRY_PREAMBLE_JS = """
const parseImg = (images) => {
  const raw = images?.[0]?.url || (typeof images?.[0] === 'string' ? images[0] : '') || '';
  if (!raw) return null;
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (raw.startsWith('spotify:image:')) return 'https://i.scdn.co/image/' + raw.split(':')[2];
  if (raw.startsWith('spotify:mosaic:')) return 'https://i.scdn.co/image/' + raw.split(':')[2];
  return null;
};
const isValidRegistry = (reg) => Boolean(reg && (reg._map instanceof Map || typeof reg.entries === 'function'));
const resolveRegistry = () => {
  const el = document.querySelector('#main');
  if (!el) return null;
  if (window.__deckifyRegistry && window.__deckifyRegistryEl === el && isValidRegistry(window.__deckifyRegistry)) {
    return window.__deckifyRegistry;
  }
  const fk = Object.keys(el).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactContainer$'));
  if (!fk) return null;
  const queue = [el[fk]];
  let head = 0;
  const visited = new Set();
  let registry = null;
  while (head < queue.length && !registry && visited.size < 5000) {
    const n = queue[head++];
    if (!n || visited.has(n)) continue;
    visited.add(n);
    const val = n.memoizedProps?.value;
    if (val && val._map instanceof Map) { registry = val; break; }
    if (val && typeof val.getRegistry === 'function') { registry = val.getRegistry(); break; }
    const plat = n.memoizedProps?.platform;
    if (plat && typeof plat.getRegistry === 'function') { registry = plat.getRegistry(); break; }
    if (n.child) queue.push(n.child);
    if (n.sibling) queue.push(n.sibling);
  }
  if (!isValidRegistry(registry)) return null;
  window.__deckifyRegistry = registry;
  window.__deckifyRegistryEl = el;
  return registry;
};
const getService = (name) => {
  const reg = resolveRegistry();
  if (!reg) return null;
  const regMap = reg._map instanceof Map ? reg._map : reg;
  if (!regMap || typeof regMap.entries !== 'function') return null;
  for (const [k, v] of regMap.entries()) {
    if ((k?.description || String(k)) === name) {
      return v?.instance || v;
    }
  }
  return null;
};
"""


def is_spotify_client_running(plugin) -> bool:
    """Return True only when Official Spotify Client backend is selected and running."""
    if plugin is None:
        return False
    settings = getattr(plugin, "_settings", None)
    if not isinstance(settings, dict) or settings.get("audio_backend") != "spotify_client":
        return False
    proc = getattr(plugin, "_spotify_client_process", None)
    return bool(proc is not None and proc.poll() is None)



def evaluate_with_registry(
    body_js: str,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
    use_breaker: bool = True,
) -> dict:
    """Evaluate a JS body with cached Platform.Registry preamble and clean error fallback."""
    if eval_fn is None:
        from py_modules.domains.audio.engine import _cdp_evaluate

        eval_fn = _cdp_evaluate

    breaker = get_breaker("steam_cdp") if use_breaker else None
    if breaker is not None and not breaker.allow_request():
        decky.logger.debug("steam_cdp circuit breaker open; short-circuiting CDP evaluation")
        return {"ok": False, "error": "CDP circuit breaker open"}

    expr = f"""
    (async () => {{
      try {{
        {_REGISTRY_PREAMBLE_JS}
        {body_js}
      }} catch (e) {{
        return {{ ok: false, error: String(e?.message || e) }};
      }}
    }})()
    """
    try:
        res = eval_fn(expr, port=port, timeout=timeout)
        if isinstance(res, dict):
            if breaker is not None:
                breaker.record_success()
            return res
        if breaker is not None:
            breaker.record_failure()
        return {"ok": False, "error": "CDP returned no result"}
    except Exception as e:
        if breaker is not None:
            breaker.record_failure()
        decky.logger.debug("CDP evaluate_with_registry failed: %s", e)
        return {"ok": False, "error": str(e)}


def wait_for_cdp_ready(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 12.0,
    poll_interval: float = 0.5,
    eval_fn=None,
) -> dict:
    """Poll Spotify CDP Platform.Registry until core services are available or timeout expires."""
    deadline = time.monotonic() + max(0.0, float(timeout))
    probe_js = (
        "return { ok: true, ready: Boolean(getService('OfflineAPI') || "
        "getService('PlayerAPI') || getService('SocialConnectAPI') || getService('PlaylistAPI')) };"
    )
    while True:
        # Bypass breaker during startup readiness probes so transient launch failures
        # do not trip steam_cdp before the client finishes booting (INT-25).
        res = evaluate_with_registry(
            probe_js, port=port, timeout=2.0, eval_fn=eval_fn, use_breaker=False
        )
        if isinstance(res, dict) and res.get("ok") and res.get("ready"):
            return {"ok": True, "ready": True}
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return {"ok": False, "ready": False, "error": "Spotify CDP Platform.Registry not ready"}
        if poll_interval > 0:
            time.sleep(min(float(poll_interval), remaining))


