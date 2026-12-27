"""Spotify Jam session CDP helpers (one-way leaf module; no imports from cdp SCC)."""

import contextlib
import urllib.parse
from collections.abc import Callable
from typing import Any

from py_modules.core.config import SPOTIFY_CDP_PORT

DEFAULT_JAM_TIMEOUT = 4.0


def _normalize_jam_guests(raw_guests, session_owner_id: str | None = None) -> list[dict]:
    if not isinstance(raw_guests, list):
        return []
    owner_id = str(session_owner_id).strip() if session_owner_id else ""
    normalized: list[dict] = []
    for g in raw_guests:
        if not isinstance(g, dict):
            continue
        member_id = g.get("id")
        username = g.get("username")
        display_name = g.get("displayName") or g.get("name") or username or None
        name = g.get("name") or g.get("displayName") or username or None
        image_url = g.get("image_url") or g.get("imageUrl") or g.get("largeImageUrl") or None
        if "is_host" in g:
            is_host = bool(g.get("is_host"))
        elif "isHost" in g:
            is_host = bool(g.get("isHost"))
        else:
            is_host = bool(owner_id and member_id is not None and str(member_id) == owner_id)
        normalized.append(
            {
                "id": member_id,
                "username": username,
                "name": name,
                "displayName": display_name,
                "image_url": image_url,
                "is_host": is_host,
            }
        )
    return sorted(
        normalized,
        key=lambda item: (
            not item["is_host"],
            str(item.get("name") or item.get("username") or item.get("id") or "").lower(),
            str(item.get("id") or ""),
        ),
    )


def _normalize_jam_response(res: dict, default_error: str) -> dict:
    if not isinstance(res, dict) or not res.get("ok"):
        return {
            "ok": False,
            "active": False,
            "join_url": None,
            "guest_count": 0,
            "is_host": False,
            "guests": [],
            "error": (res.get("error") if isinstance(res, dict) else None) or default_error,
        }
    session_owner_id = res.get("session_owner_id") or res.get("sessionOwnerId")
    raw_guests = res.get("guests")
    if raw_guests is None:
        raw_guests = res.get("sessionMembers")
    if raw_guests is None:
        raw_guests = res.get("participants")
    guests = _normalize_jam_guests(raw_guests, session_owner_id=session_owner_id)
    guest_count = res.get("guest_count")
    if not isinstance(guest_count, int) or guest_count < 0:
        guest_count = len(guests)
    join_url = res.get("join_url") or None
    join_url = join_url.strip() or None if isinstance(join_url, str) else None
    return {
        "ok": True,
        "active": bool(join_url and res.get("active", True)),
        "join_url": join_url,
        "guest_count": guest_count,
        "is_host": bool(res.get("is_host", False)),
        "guests": guests,
        "error": None,
    }


_EXTRACT_JAM_JOIN_URL_JS = """
const extractJoinUrl = (sess) => {
  const val = (
    sess?.joinSessionShortLinkQR ||
    sess?.joinSessionShortLink ||
    sess?.joinUrl ||
    sess?.shareUrl ||
    sess?.shortLink ||
    sess?.joinLink ||
    sess?.url ||
    sess?.join_url ||
    sess?.inviteUrl ||
    sess?.invite_url ||
    sess?.link ||
    sess?.joinSessionUri ||
    sess?.session?.joinSessionShortLinkQR ||
    sess?.session?.joinSessionShortLink ||
    sess?.session?.joinUrl ||
    sess?.session?.shareUrl ||
    sess?.session?.shortLink ||
    sess?.session?.joinLink ||
    sess?.session?.url ||
    sess?.session?.inviteUrl ||
    sess?.session?.joinSessionUri ||
    sess?.data?.joinSessionShortLinkQR ||
    sess?.data?.joinSessionShortLink ||
    sess?.data?.joinUrl ||
    sess?.data?.shareUrl ||
    sess?.data?.shortLink ||
    sess?.data?.joinLink ||
    sess?.data?.joinSessionUri ||
    null
  );
  return (typeof val === 'string' && val.trim()) ? val.trim() : null;
};
const resolveSocialJoinUrl = async (social, jamDevices, sess) => {
  let url = extractJoinUrl(sess);
  if (url) return url;
  const sid = sess?.sessionId || sess?.session?.sessionId || sess?.token || undefined;
  const juri = sess?.joinSessionUri || sess?.session?.joinSessionUri || undefined;
  const tryFn = async (fn, ...args) => {
    if (typeof fn !== 'function') return null;
    try {
      const res = await fn(...args);
      if (typeof res === 'string' && res.trim()) return res.trim();
      if (Array.isArray(res)) {
        for (const item of res) {
          const u = (typeof item === 'string' && item.trim()) ? item.trim() : extractJoinUrl(item);
          if (u) return u;
        }
      }
      return extractJoinUrl(res);
    } catch (_e) {
      return null;
    }
  };
  if (social) {
    url = (
      await tryFn(social.getShortInviteLink?.bind(social), sid, juri) ||
      await tryFn(social.getShortInviteLink?.bind(social), juri || sid) ||
      await tryFn(social.getCachedShortInviteLink?.bind(social), sid, juri) ||
      await tryFn(social.getCachedShortInviteLink?.bind(social), juri || sid) ||
      await tryFn(social.getShortInviteLinks?.bind(social), sid) ||
      await tryFn(social.getShareUrl?.bind(social)) ||
      await tryFn(social.getJoinUrl?.bind(social))
    );
    if (url) return url;
  }
  if (jamDevices) {
    url = await tryFn(jamDevices.getShareUrl?.bind(jamDevices));
    if (url) return url;
  }
  return null;
};
const fetchCurrentJamSession = async (social, jamDevices) => {
  if (social) {
    if (typeof social.getSession === 'function') {
      try { const s = await social.getSession(); if (s) return s; } catch (_e) {}
    }
    if (typeof social.getCurrentSession === 'function') {
      try { const s = await social.getCurrentSession(); if (s) return s; } catch (_e) {}
    }
    if (typeof social.fetchCurrentSession === 'function') {
      try { const s = await social.fetchCurrentSession(); if (s) return s; } catch (_e) {}
    }
    if (social.currentSession && typeof social.currentSession === 'object') {
      return social.currentSession;
    }
  }
  if (jamDevices && typeof jamDevices.getSession === 'function') {
    try { const s = await jamDevices.getSession(); if (s) return s; } catch (_e) {}
  }
  return null;
};
const extractJamMembers = (sess) => {
  const raw = (
    (Array.isArray(sess?.sessionMembers) && sess.sessionMembers) ||
    (Array.isArray(sess?.session?.sessionMembers) && sess.session.sessionMembers) ||
    (Array.isArray(sess?.guests) && sess.guests) ||
    (Array.isArray(sess?.participants) && sess.participants) ||
    []
  );
  return raw;
};
const extractJamOwnerId = (sess) => (
  sess?.sessionOwnerId ?? sess?.session?.sessionOwnerId ?? sess?.session_owner_id ?? null
);
const extractJamIsHost = (sess, defaultHost) => Boolean(
  sess?.isSessionOwner ?? sess?.session?.isSessionOwner ?? sess?.isHost ?? sess?.is_host ?? defaultHost
);
"""


def _validate_jam_join_url(url: object) -> str | None:
    """Validate Spotify Jam invite URL to allow only clean https:// Spotify URLs (INT-35, T-49-15)."""
    if not isinstance(url, str):
        return None
    cleaned = url.strip()
    if not cleaned:
        return None
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        return None
    try:
        parsed = urllib.parse.urlsplit(cleaned)
    except ValueError:
        return None
    if parsed.scheme.lower() != "https" or parsed.username or parsed.password:
        return None
    host = (parsed.hostname or "").lower().rstrip(".")
    if host not in ("open.spotify.com", "spotify.link") and not host.endswith(".spotify.com"):
        return None
    return cleaned


def start_spotify_jam(
    *,
    eval_registry_fn: Callable[..., Any],
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_JAM_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Start or resume a Spotify Jam session via CDP SocialConnectAPI / JamDevicesAPI."""
    body_js = f"""
    {_EXTRACT_JAM_JOIN_URL_JS}
    const social = getService('SocialConnectAPI');
    const jamDevices = getService('JamDevicesAPI');
    const sessionSvc = getService('Session');
    let sess = null;
    if (social && typeof social.createSession === 'function') {{
      sess = await social.createSession();
    }} else if (social && typeof social.startJam === 'function') {{
      sess = await social.startJam();
    }} else if (jamDevices && typeof jamDevices.startSession === 'function') {{
      sess = await jamDevices.startSession();
    }} else if (sessionSvc && typeof sessionSvc.createSession === 'function') {{
      sess = await sessionSvc.createSession();
    }} else {{
      return {{ ok: false, error: 'SocialConnectAPI Jam start method not found' }};
    }}
    let joinUrl = await resolveSocialJoinUrl(social, jamDevices, sess);
    const deadline = Date.now() + 2000;
    for (let attempt = 0; !joinUrl && attempt < 3 && Date.now() < deadline; attempt++) {{
      await new Promise((r) => setTimeout(r, 350));
      const polled = await fetchCurrentJamSession(social, jamDevices);
      if (polled) {{
        sess = polled;
        joinUrl = await resolveSocialJoinUrl(social, jamDevices, sess);
      }}
    }}
    const guests = extractJamMembers(sess);
    return {{
      ok: true,
      active: Boolean(joinUrl && (sess?.active ?? true)),
      join_url: joinUrl,
      guest_count: typeof sess?.guestCount === 'number' ? sess.guestCount : guests.length,
      is_host: extractJamIsHost(sess, true),
      session_owner_id: extractJamOwnerId(sess),
      guests,
    }};
    """
    res = eval_registry_fn(body_js, port=port, timeout=max(float(timeout), 6.0), eval_fn=eval_fn)
    norm = _normalize_jam_response(res, "CDP SocialConnectAPI start failed")
    if norm.get("ok"):
        safe_url = _validate_jam_join_url(norm.get("join_url"))
        if not safe_url:
            # Best-effort cleanup so a timed-out/invalid Jam session is not left dangling (INT-35).
            with contextlib.suppress(Exception):
                end_spotify_jam(eval_registry_fn=eval_registry_fn, port=port, timeout=2.0, eval_fn=eval_fn)
            return {
                "ok": False,
                "active": False,
                "join_url": None,
                "guest_count": 0,
                "is_host": False,
                "guests": [],
                "error": "Spotify Jam started but no valid invite URL was returned",
            }
        norm["join_url"] = safe_url
    elif "timeout" in str(norm.get("error") or "").lower():
        with contextlib.suppress(Exception):
            end_spotify_jam(eval_registry_fn=eval_registry_fn, port=port, timeout=2.0, eval_fn=eval_fn)
    return norm


def get_jam_status(
    *,
    eval_registry_fn: Callable[..., Any],
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_JAM_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Query current Spotify Jam session state via CDP SocialConnectAPI / JamDevicesAPI."""
    body_js = f"""
    {_EXTRACT_JAM_JOIN_URL_JS}
    const social = getService('SocialConnectAPI');
    const jamDevices = getService('JamDevicesAPI');
    const hasStatusApi = Boolean(
      (social && (
        typeof social.getSession === 'function' ||
        typeof social.getCurrentSession === 'function' ||
        typeof social.fetchCurrentSession === 'function' ||
        'currentSession' in social
      )) ||
      (jamDevices && typeof jamDevices.getSession === 'function')
    );
    if (!hasStatusApi) {{
      return {{ ok: false, error: 'SocialConnectAPI Jam status method not found' }};
    }}
    const sess = await fetchCurrentJamSession(social, jamDevices);
    if (!sess) {{
      return {{ ok: true, active: false, join_url: null, guest_count: 0, is_host: false, guests: [] }};
    }}
    const joinUrl = await resolveSocialJoinUrl(social, jamDevices, sess);
    const guests = extractJamMembers(sess);
    return {{
      ok: true,
      active: Boolean(joinUrl && (sess?.active ?? true)),
      join_url: joinUrl,
      guest_count: typeof sess?.guestCount === 'number' ? sess.guestCount : guests.length,
      is_host: extractJamIsHost(sess, false),
      session_owner_id: extractJamOwnerId(sess),
      guests,
    }};
    """
    res = eval_registry_fn(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    return _normalize_jam_response(res, "CDP SocialConnectAPI status failed")


def end_spotify_jam(
    *,
    eval_registry_fn: Callable[..., Any],
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_JAM_TIMEOUT,
    eval_fn=None,
) -> dict:
    """End or leave an active Spotify Jam session via CDP SocialConnectAPI / JamDevicesAPI."""
    body_js = """
    const social = getService('SocialConnectAPI');
    const jamDevices = getService('JamDevicesAPI');
    if (social && typeof social.endSession === 'function') {
      await social.endSession();
      return { ok: true, active: false };
    }
    if (social && typeof social.leaveSession === 'function') {
      await social.leaveSession();
      return { ok: true, active: false };
    }
    if (jamDevices && typeof jamDevices.endSession === 'function') {
      await jamDevices.endSession();
      return { ok: true, active: false };
    }
    return { ok: false, error: 'SocialConnectAPI Jam end method not found' };
    """
    res = eval_registry_fn(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if isinstance(res, dict) and res.get("ok"):
        return {"ok": True, "active": False, "error": None}
    return {
        "ok": False,
        "active": False,
        "error": (res.get("error") if isinstance(res, dict) else None) or "CDP SocialConnectAPI end failed",
    }
