"""Lyrics fetching, romanization kill-switch guard, and per-track sync offset handlers."""

import contextlib

from py_modules.core.app_context import is_feature_enabled, resolve_plugin_ctx
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.domains.playback import lyrics_offsets
from py_modules.integrations.spotify.client import (
    _clear_lyrics_cache,
    _fetch_lyrics_sync,
)


async def get_lyrics(
    plugin_or_ctx,
    track_name: str,
    artist_name: str,
    duration_sec: int = 0,
    provider_offset: int = 0,
    track_id: str = "",
    force_refresh: bool = False,
) -> dict:
    """Fetch synchronized or plain lyrics using 5-tier waterfall with provider offset."""
    from py_modules.domains.library.offline import is_offline_or_travel_mode

    plugin, ctx = resolve_plugin_ctx(plugin_or_ctx)
    settings = getattr(ctx, "settings", None)
    if not isinstance(settings, dict):
        settings = getattr(plugin, "_settings", None)
    enrichment_enabled = (
        bool(settings.get("netease_enrichment_enabled", False)) if isinstance(settings, dict) else False
    )
    travel_mode = is_offline_or_travel_mode(plugin_or_ctx)
    try:
        res = await _exec(
            lambda: _fetch_lyrics_sync(
                track_name,
                artist_name,
                duration_sec,
                provider_offset,
                track_id,
                bool(force_refresh),
                netease_enrichment_enabled=enrichment_enabled,
                travel_mode=travel_mode,
            ),
            timeout=12,
        )
        if isinstance(res, dict) and not is_feature_enabled(ctx, "romanize"):
            res = dict(res)
            res.pop("romanized_lines", None)
            res.pop("romanized_plain", None)
        return res
    except Exception as e:
        decky.logger.warning("get_lyrics failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_track_lyrics_offset(track_id: str) -> dict:
    """Return persisted per-track lyric sync offset in ms."""
    if not isinstance(track_id, str) or not track_id.strip():
        return {"ok": False, "error": "track_id is required", "offset_ms": 0}
    tid = track_id.strip()
    try:
        offset_ms = await _exec(lyrics_offsets.get_track_offset, tid)
        return {"ok": True, "track_id": tid, "offset_ms": offset_ms}
    except Exception as e:
        decky.logger.warning("get_track_lyrics_offset failed: %s", e)
        return {"ok": False, "error": str(e), "offset_ms": 0}


async def set_track_lyrics_offset(
    track_id: str,
    offset_ms: int,
    plugin_or_ctx=None,
) -> dict:
    """Persist clamped per-track lyric sync offset in ms and emit change event."""
    if not isinstance(track_id, str) or not track_id.strip():
        return {"ok": False, "error": "track_id is required"}
    if isinstance(offset_ms, bool):
        return {"ok": False, "error": "offset_ms must be an integer"}
    from py_modules.domains.library.offline import is_offline_or_travel_mode

    tid = track_id.strip()
    offline = is_offline_or_travel_mode(plugin_or_ctx)
    try:
        clamped = await _exec(
            lambda: lyrics_offsets.set_track_offset(
                tid,
                int(offset_ms),
                queue_offline=offline,
            )
        )
        with contextlib.suppress(Exception):
            await decky.emit("lyrics_offset_changed", {"track_id": tid, "offset_ms": clamped})
        result = {"ok": True, "track_id": tid, "offset_ms": clamped}
        if offline:
            result["queued"] = True
        return result
    except Exception as e:
        decky.logger.warning("set_track_lyrics_offset failed: %s", e)
        return {"ok": False, "error": str(e)}


async def clear_lyrics_cache() -> dict:
    """Clear in-memory and disk lyrics cache."""
    try:
        await _exec(_clear_lyrics_cache)
        return {"ok": True}
    except Exception as e:
        decky.logger.warning("clear_lyrics_cache failed: %s", e)
        return {"ok": False, "error": str(e)}
