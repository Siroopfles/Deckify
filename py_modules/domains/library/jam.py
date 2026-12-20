"""Spotify Jam session RPC handlers."""

from py_modules.core.app_context import is_feature_enabled, resolve_plugin_ctx
from py_modules.core.process import _exec
from py_modules.domains.library.offline import _is_cdp_not_ready_error
from py_modules.integrations.cdp import client as cdp_client
from py_modules.integrations.cdp import player as cdp_player


async def start_spotify_jam(plugin_or_ctx) -> dict:
    """Start a Spotify Jam session via CDP."""
    plugin, ctx = resolve_plugin_ctx(plugin_or_ctx)
    if not is_feature_enabled(ctx, "cdp_bridge"):
        return {"success": False, "ok": False, "error": "Steam CEF CDP Bridge is disabled"}

    res = await _exec(cdp_player.cdp_start_spotify_jam)
    settings = getattr(plugin, "_settings", {}) or {}
    if settings.get("audio_backend") == "spotify_client" and _is_cdp_not_ready_error(res):
        await _exec(cdp_client.wait_for_cdp_ready, timeout=6.0)
        res = await _exec(cdp_player.cdp_start_spotify_jam)
    if not isinstance(res, dict):
        return {"success": False, "ok": False, "error": "Invalid Jam response"}
    if res.get("ok") and plugin is not None:
        plugin._jam_session = {k: v for k, v in res.items() if k != "ok"}
    return {**res, "success": bool(res.get("ok", False))}


async def get_jam_status(plugin_or_ctx) -> dict:
    """Fetch current Spotify Jam session status via CDP."""
    plugin, ctx = resolve_plugin_ctx(plugin_or_ctx)
    if not is_feature_enabled(ctx, "cdp_bridge"):
        return {"success": False, "ok": False, "active": False, "error": "Steam CEF CDP Bridge is disabled"}

    res = await _exec(cdp_player.cdp_get_jam_status)
    settings = getattr(plugin, "_settings", {}) or {}
    if settings.get("audio_backend") == "spotify_client" and _is_cdp_not_ready_error(res):
        await _exec(cdp_client.wait_for_cdp_ready, timeout=6.0)
        res = await _exec(cdp_player.cdp_get_jam_status)
    if not isinstance(res, dict):
        return {"success": False, "ok": False, "error": "Invalid Jam status response"}
    ok = bool(res.get("ok", False))
    if ok and plugin is not None:
        plugin._jam_session = {k: v for k, v in res.items() if k != "ok"}
    return {**res, "ok": ok, "success": ok}


async def end_spotify_jam(plugin_or_ctx) -> dict:
    """End active Spotify Jam session via CDP."""
    plugin, ctx = resolve_plugin_ctx(plugin_or_ctx)
    if not is_feature_enabled(ctx, "cdp_bridge"):
        return {"success": False, "ok": False, "error": "Steam CEF CDP Bridge is disabled"}

    res = await _exec(cdp_player.cdp_end_spotify_jam)
    settings = getattr(plugin, "_settings", {}) or {}
    if settings.get("audio_backend") == "spotify_client" and _is_cdp_not_ready_error(res):
        await _exec(cdp_client.wait_for_cdp_ready, timeout=6.0)
        res = await _exec(cdp_player.cdp_end_spotify_jam)
    if not isinstance(res, dict):
        return {"success": False, "ok": False, "error": "Invalid Jam end response"}
    ok = bool(res.get("ok", False))
    if ok and plugin is not None:
        plugin._jam_session = {"active": False}
    return {**res, "ok": ok, "success": ok}
