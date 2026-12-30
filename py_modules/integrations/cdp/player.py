"""CDP playback state, speed, queue, radio URI, and Spotify Jam helpers."""

import json

from py_modules.core.config import ALLOWED_PLAYBACK_SPEEDS, SPOTIFY_CDP_PORT
from py_modules.integrations.cdp.client import (
    DEFAULT_CDP_TIMEOUT,
    _strip_html,
    evaluate_with_registry,
)
from py_modules.integrations.cdp.jam import _EXTRACT_JAM_JOIN_URL_JS as _EXTRACT_JAM_JOIN_URL_JS
from py_modules.integrations.cdp.jam import _normalize_jam_guests as _normalize_jam_guests
from py_modules.integrations.cdp.jam import _normalize_jam_response as _normalize_jam_response
from py_modules.integrations.cdp.jam import _validate_jam_join_url as _validate_jam_join_url
from py_modules.integrations.cdp.jam import end_spotify_jam as _end_spotify_jam
from py_modules.integrations.cdp.jam import get_jam_status as _get_jam_status
from py_modules.integrations.cdp.jam import start_spotify_jam as _start_spotify_jam


def cdp_set_playback_speed(
    speed: float,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 5.0,
    eval_fn=None,
) -> dict:
    """Set playback speed via Official Spotify Client CDP PlayerAPI.setSpeed."""
    if isinstance(speed, bool):
        return {"ok": False, "error": "Unsupported playback speed"}
    try:
        safe_speed = float(speed)
    except (TypeError, ValueError):
        return {"ok": False, "error": "Unsupported playback speed"}
    if safe_speed not in ALLOWED_PLAYBACK_SPEEDS:
        return {"ok": False, "error": "Unsupported playback speed"}

    body_js = f"""
    const playerApi = getService('PlayerAPI');
    if (!playerApi || typeof playerApi.setSpeed !== 'function') {{
      return {{ ok: false, error: 'PlayerAPI.setSpeed unavailable' }};
    }}
    await playerApi.setSpeed({safe_speed});
    return {{ ok: true, speed: {safe_speed} }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return res
    return {"ok": False, "error": res.get("error") or "CDP PlayerAPI.setSpeed failed"}


def cdp_get_player_state(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 3.0,
    eval_fn=None,
) -> dict:
    """Query Official Spotify Client CDP PlayerAPI.getState() for AI DJ interlude detection."""
    body_js = """
    const playerApi = getService('PlayerAPI');
    if (!playerApi || typeof playerApi.getState !== 'function') {
      return { ok: false, error: 'PlayerAPI.getState unavailable' };
    }
    const state = await playerApi.getState();
    if (!state || typeof state !== 'object') {
      return { ok: false, error: 'PlayerAPI.getState returned empty state' };
    }
    const ctxUri = String(state.context?.uri || '');
    const trackUri = String(state.item?.uri || '');
    const trackName = String(state.item?.name || '');
    const mediaType = String(state.item?.type || '');
    const isPlaying = !state.isPaused;
    const isDjContext = ctxUri.includes('37i9dQZF1EYkqdzj48dyYq') || ctxUri.startsWith('spotify:dj:');
    const itemMeta = state.item?.metadata || {};
    const ctxMeta = state.context?.metadata || {};
    const isRealTrack = Boolean(
      trackUri.startsWith('spotify:track:') &&
      (mediaType === 'track' || !mediaType) &&
      !['dj', 'dj x', 'spotify ai dj'].includes(trackName.trim().toLowerCase()) &&
      !itemMeta.is_dj_interlude
    );
    const isDjInterlude = Boolean(
      isDjContext &&
      isPlaying &&
      !isRealTrack &&
      (
        mediaType === 'unknown' ||
        !trackUri ||
        trackUri.startsWith('spotify:narration:') ||
        Boolean(itemMeta.is_dj_interlude) ||
        String(ctxMeta.is_context_loading || '') === 'true' ||
        ['dj', 'dj x', 'spotify ai dj'].includes(trackName.trim().toLowerCase()) ||
        Boolean(itemMeta.narration_title || itemMeta.dj_vibe || itemMeta.vibe_name)
      )
    );
    let durationMs = Math.max(
      0,
      Math.round(
        Number(
          state.duration ??
          state.item?.duration?.milliseconds ??
          state.item?.duration_ms ??
          itemMeta.duration ??
          0
        ) || 0
      )
    );
    let rawPositionMs = Number(state.positionAsOfTimestamp ?? state.position ?? 0) || 0;
    if (!state.isPaused && typeof state.timestamp === 'number' && state.timestamp > 0) {
      rawPositionMs += Math.max(0, Date.now() - Number(state.timestamp));
    }
    let positionMs = durationMs > 0
      ? Math.max(0, Math.min(durationMs, Math.round(rawPositionMs)))
      : Math.max(0, Math.round(rawPositionMs));
    const parseClockMs = (raw) => {
      const s = String(raw || '').trim();
      if (!s || !/^\\d{1,2}(:\\d{2}){1,2}$/.test(s)) return 0;
      const parts = s.split(':').map((p) => Number(p));
      if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
      let totalSec = 0;
      if (parts.length === 2) {
        totalSec = parts[0] * 60 + parts[1];
      } else if (parts.length === 3) {
        totalSec = parts[0] * 3600 + parts[1] * 60 + parts[2];
      }
      return Math.max(0, Math.round(totalSec * 1000));
    };
    if (durationMs <= 0) {
      try {
        const domDurEl = document.querySelector('[data-testid="playback-duration"]');
        const domPosEl = document.querySelector('[data-testid="playback-position"]');
        let domDurMs = parseClockMs(domDurEl?.textContent);
        let domPosMs = parseClockMs(domPosEl?.textContent);
        if (domDurMs <= 0) {
          const rangeEl = document.querySelector('[data-testid="playback-progressbar"] input[type="range"]');
          if (rangeEl) {
            const maxNum = Number(rangeEl.getAttribute('max') || rangeEl.max || 0);
            const valNum = Number(rangeEl.getAttribute('value') || rangeEl.value || 0);
            if (Number.isFinite(maxNum) && maxNum > 0) {
              domDurMs = Math.max(0, Math.round(maxNum));
            }
            if (domPosMs <= 0 && Number.isFinite(valNum) && valNum > 0) {
              domPosMs = Math.max(0, Math.round(valNum));
            }
          }
        }
        if (domDurMs > 0) {
          durationMs = domDurMs;
        }
        if (positionMs <= 0 && domPosMs > 0) {
          positionMs = durationMs > 0 ? Math.min(durationMs, domPosMs) : domPosMs;
        }
      } catch (e) {}
    }
    const rawImg =
      state.item?.images ||
      state.item?.album?.images ||
      itemMeta.image_url ||
      itemMeta.image_xlarge_url ||
      itemMeta.image_large_url ||
      ctxMeta.image_url ||
      ctxMeta.image_xlarge_url ||
      ctxMeta.image_large_url;
    const imageUrl = String((typeof rawImg === 'string' ? parseImg([rawImg]) : parseImg(rawImg)) || '');

    const nextEntry = (
      (Array.isArray(state.nextItems) && state.nextItems[0])
      || (Array.isArray(state.future) && state.future[0])
      || null
    );
    const nextName = String(nextEntry?.name || nextEntry?.metadata?.title || '').trim();
    const nextArtist = String(
      (Array.isArray(nextEntry?.artists) ? nextEntry.artists.map((a) => a?.name).filter(Boolean).join(', ') : '') ||
      nextEntry?.metadata?.subtitle ||
      ''
    ).trim();
    const upNextText = nextName ? ('Up next: ' + nextName + (nextArtist ? ' — ' + nextArtist : '')) : '';

    let title = String(
      itemMeta.title ||
      itemMeta.narration_title ||
      itemMeta.dj_vibe ||
      itemMeta.vibe_name ||
      ctxMeta.title ||
      state.item?.name ||
      ''
    ).trim();
    let subtitle = String(
      itemMeta.subtitle ||
      itemMeta.context_description ||
      ctxMeta.context_description ||
      ctxMeta.subtitle ||
      (Array.isArray(state.item?.artists) ? state.item.artists.map((a) => a?.name).filter(Boolean).join(', ') : '') ||
      upNextText ||
      ''
    ).trim();

    const hasExplicitItemTitle = Boolean(
      String(itemMeta.title || itemMeta.narration_title || itemMeta.dj_vibe || itemMeta.vibe_name || '').trim()
    );
    const hasExplicitItemSub = Boolean(
      String(itemMeta.subtitle || itemMeta.context_description || '').trim()
    );

    if (isDjContext && (isDjInterlude || !trackUri || !title || !subtitle)) {
      try {
        const widget = document.querySelector('[data-testid="now-playing-widget"]');
        if (widget) {
          const trackEl = widget.querySelector(
            '[data-testid="context-item-info-title"], a[href*="/track/"], [data-testid="now-playing-track-name"]'
          );
          const artistEl = widget.querySelector(
            '[data-testid="context-item-info-subtitles"], a[href*="/artist/"], [data-testid="now-playing-artist"]'
          );
          const domTitle = String(trackEl?.textContent || '').trim();
          const domSub = String(artistEl?.textContent || '').trim();
          if (domTitle && (!title || (isDjInterlude && !hasExplicitItemTitle))) {
            title = domTitle;
          }
          if (domSub && (!subtitle || (isDjInterlude && !hasExplicitItemSub))) {
            subtitle = domSub;
          }
          if (!title) {
            const aria = String(widget.getAttribute('aria-label') || '').trim();
            if (aria) title = aria;
          }
        }
        if (!title && typeof document.title === 'string') {
          const docTitle = document.title.trim();
          if (docTitle && docTitle !== 'Spotify' && docTitle !== 'Spotify Premium') {
            title = docTitle;
          }
        }
      } catch (e) {}
    }

    if (isDjInterlude || (isDjContext && !trackUri)) {
      if (!title) title = 'DJ X';
      if (!subtitle) subtitle = upNextText || 'Spotify AI DJ';
    }

    return {
      ok: true,
      is_playing: isPlaying,
      context_uri: ctxUri,
      track_uri: trackUri,
      track_name: trackName,
      media_type: mediaType,
      is_dj_interlude: isDjInterlude,
      duration_ms: durationMs,
      position_ms: positionMs,
      image_url: imageUrl,
      title,
      subtitle
    };
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return {
            "ok": True,
            "is_playing": bool(res.get("is_playing", False)),
            "context_uri": str(res.get("context_uri") or ""),
            "track_uri": str(res.get("track_uri") or ""),
            "track_name": str(res.get("track_name") or ""),
            "media_type": str(res.get("media_type") or ""),
            "is_dj_interlude": bool(res.get("is_dj_interlude", False)),
            "duration_ms": max(0, int(res.get("duration_ms") or 0)),
            "position_ms": max(0, int(res.get("position_ms") or 0)),
            "image_url": str(res.get("image_url") or ""),
            "title": _strip_html(res.get("title") or ""),
            "subtitle": _strip_html(res.get("subtitle") or ""),
        }
    return {"ok": False, "error": res.get("error") or "CDP PlayerAPI.getState failed"}


def cdp_set_playlist_mix(
    playlist_id: str,
    enabled: bool = True,
    play_now: bool = True,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 6.0,
    eval_fn=None,
) -> dict:
    """Toggle native Spotify playlist mixing via Official Spotify Client CDP PlaylistMixingAPI."""
    pid = str(playlist_id or "").strip()
    if pid.startswith("spotify:playlist:"):
        pid = pid.split(":")[-1]
    if not pid:
        return {"ok": False, "error": "Missing playlist_id"}
    uri = f"spotify:playlist:{pid}"
    enabled_js = "true" if enabled else "false"
    play_js = "true" if play_now else "false"

    body_js = f"""
    const mixApi = getService('PlaylistMixingAPI');
    const playerApi = getService('PlayerAPI');
    if (!mixApi) return {{ ok: false, error: 'PlaylistMixingAPI unavailable' }};
    const uri = {json.dumps(uri)};
    const enable = {enabled_js};
    let applied = false;
    let lastError = null;
    try {{
      if (typeof mixApi.setAutoMix === 'function') {{
        await mixApi.setAutoMix(uri, enable);
        applied = true;
      }}
    }} catch (e) {{
      lastError = e?.message || String(e);
    }}
    try {{
      if (typeof mixApi.setMixState === 'function') {{
        await mixApi.setMixState(uri, enable);
        applied = true;
      }}
    }} catch (e) {{
      lastError = e?.message || String(e);
    }}
    if (!applied) {{
      return {{ ok: false, error: lastError || 'PlaylistMixingAPI setAutoMix/setMixState unavailable or failed' }};
    }}
    if ({play_js} && playerApi && typeof playerApi.play === 'function') {{
      try {{
        await playerApi.play({{ uri }}, {{}}, {{}});
      }} catch (e) {{}}
    }}
    return {{ ok: true, playlist_id: {json.dumps(pid)}, uri, is_mixed: enable }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return res
    return {"ok": False, "error": res.get("error") or "Official Spotify Client did not respond over CDP"}


def cdp_play_context(
    uri: str,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Start playback of a Spotify playlist/context URI via CDP PlayerAPI.play."""
    clean_uri = str(uri or "").strip()
    if not clean_uri.startswith("spotify:playlist:"):
        return {"ok": False, "error": "Invalid playlist URI"}

    body_js = f"""
    const uri = {json.dumps(clean_uri)};
    const playerApi = getService('PlayerAPI');
    if (!playerApi || typeof playerApi.play !== 'function') {{
      return {{ ok: false, error: 'PlayerAPI.play unavailable' }};
    }}
    try {{
      await playerApi.play({{ uri }}, {{}}, {{}});
      return {{ ok: true, uri }};
    }} catch (e) {{
      return {{ ok: false, error: e?.message || String(e) }};
    }}
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return res
    return {"ok": False, "error": res.get("error") or "CDP PlayerAPI.play failed"}


def cdp_fetch_station_radio_uris(
    seed_type: str,
    seed_id: str,
    seed_uri: str = "",
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> list[str]:
    """Resolve up to 30 unique spotify:track: URIs for a native Spotify station radio seed."""
    clean_type = str(seed_type or "track").strip()
    clean_id = str(seed_id or "").strip()
    clean_uri = str(seed_uri or (f"spotify:{clean_type}:{clean_id}" if clean_id else "")).strip()
    if not clean_id and not clean_uri:
        return []

    station_uri = f"spotify:station:{clean_type}:{clean_id}" if clean_id else clean_uri
    body_js = f"""
    const seedType = {json.dumps(clean_type)};
    const seedId = {json.dumps(clean_id)};
    const seedUri = {json.dumps(clean_uri)};
    const stationUri = {json.dumps(station_uri)};
    const uris = [];
    const seen = new Set();
    const pushTrack = (u) => {{
      if (typeof u === 'string' && u.startsWith('spotify:track:') && !seen.has(u)) {{
        seen.add(u);
        uris.push(u);
      }}
    }};
    const extractFromPage = (page) => {{
      const items = page?.items || page?.tracks || page?.contents?.items || [];
      for (const entry of (Array.isArray(items) ? items : [])) {{
        const t = entry?.item || entry?.track || entry;
        pushTrack(t?.uri || entry?.uri || '');
      }}
    }};

    const radioApi = getService('RadioAPI');
    if (radioApi) {{
      try {{
        let page = null;
        if (typeof radioApi.getStation === 'function') page = await radioApi.getStation(seedUri);
        else if (typeof radioApi.getPlaylistForSeed === 'function') page = await radioApi.getPlaylistForSeed(seedUri);
        extractFromPage(page);
      }} catch (e) {{}}
    }}

    if (uris.length === 0) {{
      const playlistApi = getService('PlaylistAPI');
      if (playlistApi && typeof playlistApi.getContents === 'function') {{
        try {{
          const page = await playlistApi.getContents(stationUri, {{ offset: 0, limit: 50 }});
          extractFromPage(page);
        }} catch (e) {{}}
      }}
    }}

    if (uris.length === 0) {{
      const gql = getService('GraphQL');
      if (gql && typeof gql.query === 'function') {{
        try {{
          const res = await gql.query({{ name: 'seedToPlaylist', variables: {{ uri: seedUri, seedType, seedId }} }});
          const items = res?.data?.seedToPlaylist?.playlist?.content?.items || [];
          for (const entry of (Array.isArray(items) ? items : [])) {{
            pushTrack(entry?.itemV2?.data?.uri || entry?.uri || '');
          }}
        }} catch (e) {{}}
      }}
    }}

    return {{ ok: true, uris: uris.slice(0, 30) }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if not res.get("ok"):
        return []
    raw_uris = res.get("uris") or []
    out: list[str] = []
    seen: set[str] = set()
    for u in raw_uris:
        if isinstance(u, str) and u.startswith("spotify:track:") and u not in seen:
            seen.add(u)
            out.append(u)
            if len(out) >= 30:
                break
    return out


def cdp_remove_from_queue(
    uri: str,
    uid: str = "",
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Remove a single upcoming track from the Spotify client queue via CDP PlayerAPI."""
    target_uri = str(uri or "").strip()
    if not target_uri:
        return {"ok": False, "error": "Missing track URI"}
    target_uri_js = json.dumps(target_uri)
    target_uid_js = json.dumps(str(uid or "").strip())
    body_js = f"""
    const targetUri = {target_uri_js};
    const targetUid = {target_uid_js};
    const playerApi = getService('PlayerAPI');
    if (!playerApi) return {{ ok: false, error: 'PlayerAPI not found' }};
    if (typeof playerApi.removeFromQueue !== 'function') {{
      return {{ ok: false, error: 'removeFromQueue not supported' }};
    }}
    const splitUpcoming = (obj) => {{
      if (!obj || typeof obj !== 'object') return null;
      const next = Array.isArray(obj.nextTracks) ? obj.nextTracks : [];
      const future = Array.isArray(obj.futureTracks)
        ? obj.futureTracks
        : (Array.isArray(obj.future) ? obj.future : []);
      return {{ next, future, all: next.concat(future) }};
    }};
    const readUpcomingParts = async () => {{
      if (typeof playerApi.getQueue === 'function') {{
        try {{
          const q = await playerApi.getQueue();
          const parts = splitUpcoming(q);
          if (parts !== null) return parts;
        }} catch (e) {{}}
      }}
      if (typeof playerApi.getState === 'function') {{
        try {{
          const st = await playerApi.getState();
          const parts = splitUpcoming(st);
          if (parts !== null) return parts;
        }} catch (e) {{}}
      }}
      return null;
    }};
    const matchTrack = (t) => {{
      if (!t) return false;
      if (targetUid) return String(t.uid || '') === targetUid;
      return String(t.uri || t.contextTrack?.uri || '') === targetUri;
    }};
    const matchAfter = (t) => {{
      if (!t) return false;
      if (matchedUid) return String(t.uid || '') === matchedUid;
      return String(t.uri || t.contextTrack?.uri || '') === targetUri;
    }};
    const beforeParts = await readUpcomingParts();
    const beforeUpcoming = beforeParts ? beforeParts.all : null;
    let matchedUid = targetUid;
    let isContextTrack = false;
    let beforeMatchCount = 0;
    if (beforeParts !== null) {{
      const nextMatch = beforeParts.next.find(matchTrack);
      const futureMatch = nextMatch ? null : beforeParts.future.find(matchTrack);
      const match = nextMatch || futureMatch;
      if (!match) {{
        return {{ ok: false, error: 'Track not in next_tracks' }};
      }}
      isContextTrack = Boolean(!nextMatch && futureMatch);
      if (!matchedUid && match.uid) {{
        matchedUid = String(match.uid);
      }}
      beforeMatchCount = beforeUpcoming.filter(matchAfter).length;
    }}
    const item = matchedUid ? {{ uri: targetUri, uid: matchedUid }} : {{ uri: targetUri }};
    await playerApi.removeFromQueue([item]);
    if (beforeUpcoming !== null) {{
      const afterParts = await readUpcomingParts();
      const afterUpcoming = afterParts ? afterParts.all : null;
      if (afterUpcoming !== null) {{
        const afterMatchCount = afterUpcoming.filter(matchAfter).length;
        const shrunk = afterUpcoming.length < beforeUpcoming.length || afterMatchCount < beforeMatchCount;
        if (!shrunk) {{
          if (isContextTrack) {{
            return {{ ok: false, isContextTrack: true, error: 'Context track removal deferred' }};
          }}
          return {{ ok: false, error: 'removeFromQueue did not remove track from queue' }};
        }}
      }}
    }}
    return {{ ok: true }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return {"ok": True}
    out = {"ok": False, "error": res.get("error") or "CDP PlayerAPI removeFromQueue failed"}
    if res.get("isContextTrack") or res.get("is_context_track"):
        out["is_context_track"] = True
    return out


def cdp_clear_queue(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Clear all upcoming tracks from the Spotify client queue via CDP PlayerAPI."""
    body_js = """
    const playerApi = getService('PlayerAPI');
    if (!playerApi) return { ok: false, error: 'PlayerAPI not found' };
    if (typeof playerApi.clearQueue !== 'function') {
      return { ok: false, error: 'clearQueue not supported' };
    }
    await playerApi.clearQueue();
    let hasContextTracks = false;
    if (typeof playerApi.getQueue === 'function') {
      try {
        const q = await playerApi.getQueue();
        const next = Array.isArray(q?.nextTracks) ? q.nextTracks : [];
        const future = Array.isArray(q?.futureTracks) ? q.futureTracks : [];
        if (future.length > 0 || next.length > 0) {
          hasContextTracks = true;
        }
      } catch (e) {}
    }
    if (!hasContextTracks && typeof playerApi.getState === 'function') {
      try {
        const st = await playerApi.getState();
        const next = Array.isArray(st?.nextTracks) ? st.nextTracks : [];
        const future = Array.isArray(st?.future) ? st.future : (Array.isArray(st?.futureTracks) ? st.futureTracks : []);
        if (future.length > 0 || next.length > 0 || Boolean(st?.context?.uri)) {
          hasContextTracks = true;
        }
      } catch (e) {}
    }
    return { ok: true, hasContextTracks };
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return {"ok": True, "has_context_tracks": bool(res.get("hasContextTracks"))}
    return {"ok": False, "error": res.get("error") or "CDP PlayerAPI clearQueue failed"}


def cdp_reorder_queue(
    from_index: int,
    to_index: int,
    uid: str = "",
    target_uid: str = "",
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Reorder an upcoming track in the Spotify client queue via CDP PlayerAPI."""
    try:
        safe_from = int(from_index)
        safe_to = int(to_index)
    except (TypeError, ValueError):
        return {"ok": False, "error": "Invalid queue indices"}
    if safe_from < 0 or safe_to < 0:
        return {"ok": False, "error": "Queue indices must be non-negative"}
    uid_js = json.dumps(str(uid or "").strip())
    target_uid_js = json.dumps(str(target_uid or "").strip())
    body_js = f"""
    const fromIdx = {safe_from};
    const toIdx = {safe_to};
    let itemUid = {uid_js};
    let targetUid = {target_uid_js};
    const playerApi = getService('PlayerAPI');
    if (!playerApi) return {{ ok: false, error: 'PlayerAPI not found' }};
    let nextLen = 0;
    let upcoming = [];
    const readUpcoming = async () => {{
      const extract = (obj) => {{
        if (!obj || typeof obj !== 'object') return null;
        const next = Array.isArray(obj.nextTracks) ? obj.nextTracks : [];
        const future = Array.isArray(obj.futureTracks)
          ? obj.futureTracks
          : (Array.isArray(obj.future) ? obj.future : []);
        return {{ nextLen: next.length, upcoming: next.concat(future) }};
      }};
      if (typeof playerApi.getQueue === 'function') {{
        try {{
          const res = extract(await playerApi.getQueue());
          if (res) return res;
        }} catch (e) {{}}
      }}
      if (typeof playerApi.getState === 'function') {{
        try {{
          const res = extract(await playerApi.getState());
          if (res) return res;
        }} catch (e) {{}}
      }}
      return null;
    }};
    const qInfo = await readUpcoming();
    if (qInfo) {{
      nextLen = qInfo.nextLen;
      upcoming = qInfo.upcoming;
      if (!itemUid && upcoming[fromIdx]?.uid) {{
        itemUid = String(upcoming[fromIdx].uid);
      }}
      if (!targetUid && upcoming[toIdx]?.uid) {{
        targetUid = String(upcoming[toIdx].uid);
      }}
    }}
    const isContextTrack = upcoming.length > 0 && (fromIdx >= nextLen || toIdx >= nextLen);
    if (typeof playerApi.reorderQueue === 'function') {{
      try {{
        if (itemUid && targetUid) {{
          await playerApi.reorderQueue({{ uid: itemUid }}, {{ uid: targetUid }}, fromIdx, toIdx);
        }} else {{
          await playerApi.reorderQueue(fromIdx, toIdx);
        }}
        return {{ ok: true }};
      }} catch (e) {{
        return {{
          ok: false,
          isContextTrack,
          error: String((e && e.message) || e || 'reorderQueue failed'),
        }};
      }}
    }}
    if (playerApi._queue && typeof playerApi._queue.reorder === 'function') {{
      try {{
        await playerApi._queue.reorder(fromIdx, toIdx);
        return {{ ok: true }};
      }} catch (e) {{
        return {{
          ok: false,
          isContextTrack,
          error: String((e && e.message) || e || '_queue.reorder failed'),
        }};
      }}
    }}
    return {{ ok: false, isContextTrack, error: 'reorderQueue not supported' }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return {"ok": True}
    out = {"ok": False, "error": res.get("error") or "CDP PlayerAPI reorderQueue failed"}
    if res.get("isContextTrack") or res.get("is_context_track"):
        out["is_context_track"] = True
    return out


def cdp_start_spotify_jam(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Start or resume a Spotify Jam session via CDP SocialConnectAPI / JamDevicesAPI."""
    return _start_spotify_jam(
        eval_registry_fn=evaluate_with_registry,
        port=port,
        timeout=timeout,
        eval_fn=eval_fn,
    )


def cdp_get_jam_status(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Query current Spotify Jam session state via CDP SocialConnectAPI / JamDevicesAPI."""
    return _get_jam_status(
        eval_registry_fn=evaluate_with_registry,
        port=port,
        timeout=timeout,
        eval_fn=eval_fn,
    )


def cdp_end_spotify_jam(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """End or leave an active Spotify Jam session via CDP SocialConnectAPI / JamDevicesAPI."""
    return _end_spotify_jam(
        eval_registry_fn=evaluate_with_registry,
        port=port,
        timeout=timeout,
        eval_fn=eval_fn,
    )
