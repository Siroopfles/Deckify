"""Offline downloads, travel mode, disk guardrail, and offline metadata annotation."""

import asyncio

from py_modules.core.app_context import is_feature_enabled, resolve_plugin_ctx
from py_modules.core import config as common
from py_modules.core.config import (
    SPOTIFY_CLIENT_CACHE_DIR,
    _save_settings,
    clamp_offline_min_free_gb,
)
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.domains.audio import engine
from py_modules.integrations.cdp import (
    cache as cdp_cache,
    client as cdp_client,
    offline as cdp_offline,
)


def annotate_offline_metadata(items: list[dict], cache: dict | None = None) -> list[dict]:
    """Attach offline_state, offline_progress, and offline_size_bytes from offline_downloads.json."""
    if not isinstance(items, list):
        return items
    cache_map = cache if isinstance(cache, dict) else cdp_cache.load_offline_downloads_cache()
    if not isinstance(cache_map, dict):
        cache_map = {}
    for item in items:
        if not isinstance(item, dict):
            continue
        uri = str(item.get("uri") or "").strip()
        entry = cache_map.get(uri) if uri else None
        if isinstance(entry, dict):
            item["offline_state"] = str(entry.get("offline_state") or "not_downloaded")
            try:
                prog = int(round(float(entry.get("progress", entry.get("offline_progress", 0)) or 0)))
            except (TypeError, ValueError):
                prog = 0
            item["offline_progress"] = max(0, min(100, prog))
            try:
                size_bytes = int(entry.get("size_bytes", entry.get("offline_size_bytes", 0)) or 0)
            except (TypeError, ValueError):
                size_bytes = 0
            item["offline_size_bytes"] = max(0, size_bytes)
        else:
            item.setdefault("offline_state", "not_downloaded")
            item.setdefault("offline_progress", 0)
            item.setdefault("offline_size_bytes", 0)
    return items


def _get_offline_storage_path(plugin) -> str:
    settings = getattr(plugin, "_settings", {}) or {}
    path = str(settings.get("offline_storage_path") or "").strip()
    return path or SPOTIFY_CLIENT_CACHE_DIR


def _get_offline_min_free_gb(plugin) -> float:
    settings = getattr(plugin, "_settings", {}) or {}
    return clamp_offline_min_free_gb(settings.get("offline_min_free_gb", 3.0))


def _is_cdp_not_ready_error(res: dict | None) -> bool:
    if not isinstance(res, dict):
        return True
    if res.get("ok"):
        return False
    err = str(res.get("error") or "").lower()
    return any(
        tok in err
        for tok in (
            "connect",
            "not ready",
            "registry",
            "no result",
            "refused",
            "timed out",
            "timeout",
            "socket",
            "websocket",
            "urlopen",
            "target",
        )
    )


async def toggle_offline_download(
    plugin_or_ctx, uri: str, download: bool = True, item_meta: dict | None = None
) -> dict:
    """Toggle offline download for a Spotify URI with disk guardrail and CDP retry."""
    plugin, ctx = resolve_plugin_ctx(plugin_or_ctx)
    if not is_feature_enabled(ctx, "cdp_bridge"):
        return {"success": False, "ok": False, "error": "Steam CEF CDP Bridge is disabled"}

    storage_path = _get_offline_storage_path(plugin)
    min_free_gb = _get_offline_min_free_gb(plugin)
    if download:
        guard = await _exec(common.check_disk_guardrail, storage_path, min_free_gb)
        if not guard.get("allowed", False):
            return {
                "success": False,
                "ok": False,
                "low_disk_space": True,
                **guard,
                "error": (
                    f"Low disk space ({guard.get('free_gb')} GB free < "
                    f"{guard.get('min_free_gb')} GB minimum)"
                ),
            }
    res = await _exec(
        cdp_offline.cdp_set_offline_download,
        uri,
        bool(download),
        item_meta,
        storage_path=storage_path,
        min_free_gb=min_free_gb,
    )
    settings = getattr(plugin, "_settings", {}) or {}
    if settings.get("audio_backend") == "spotify_client" and _is_cdp_not_ready_error(res):
        await _exec(cdp_client.wait_for_cdp_ready, timeout=6.0)
        res = await _exec(
            cdp_offline.cdp_set_offline_download,
            uri,
            bool(download),
            item_meta,
            storage_path=storage_path,
            min_free_gb=min_free_gb,
        )
    if not isinstance(res, dict):
        return {"success": False, "ok": False, "error": "Invalid offline download response"}
    return {**res, "success": bool(res.get("ok", False))}


async def get_offline_status(plugin_or_ctx, uris: list[str] | None = None) -> dict:
    """Query offline download status and pause downloads if disk space is below guardrail."""
    plugin, ctx = resolve_plugin_ctx(plugin_or_ctx)
    storage_path = _get_offline_storage_path(plugin)
    min_free_gb = _get_offline_min_free_gb(plugin)
    if not is_feature_enabled(ctx, "cdp_bridge"):
        guard = await _exec(common.check_disk_guardrail, storage_path, min_free_gb)
        return {"ok": True, "items": {}, "disk": guard, "low_disk_space": not guard.get("allowed", True)}

    status_res = await _exec(cdp_offline.cdp_get_offline_status, uris)
    guard = await _exec(common.check_disk_guardrail, storage_path, min_free_gb)
    items = status_res.get("items") if isinstance(status_res, dict) else {}
    if not isinstance(items, dict):
        items = {}
    low_space = not guard.get("allowed", True)
    if low_space:
        downloading_uris = [
            str(entry.get("uri") or k)
            for k, entry in items.items()
            if isinstance(entry, dict) and entry.get("offline_state") == "downloading"
        ]
        if downloading_uris:
            for dl_uri in downloading_uris:
                await _exec(cdp_offline.cdp_set_offline_download, dl_uri, False)
                if dl_uri in items and isinstance(items[dl_uri], dict):
                    items[dl_uri]["offline_state"] = "paused_low_space"
            await decky.emit("low_disk_space", guard)
    return {
        **(status_res if isinstance(status_res, dict) else {"ok": True}),
        "items": items,
        "disk": guard,
        "low_disk_space": low_space,
    }


async def get_offline_downloads_list(plugin_or_ctx) -> dict:
    """Return list of all offline-cached items alongside disk guardrail status."""
    plugin, ctx = resolve_plugin_ctx(plugin_or_ctx)
    storage_path = _get_offline_storage_path(plugin)
    min_free_gb = _get_offline_min_free_gb(plugin)
    if not is_feature_enabled(ctx, "cdp_bridge"):
        disk = await _exec(common.check_disk_guardrail, storage_path, min_free_gb)
        return {"ok": True, "items": [], "disk": disk}
    items = await _exec(cdp_offline.cdp_get_offline_downloads_list)
    disk = await _exec(common.check_disk_guardrail, storage_path, min_free_gb)
    return {"ok": True, "items": items if isinstance(items, list) else [], "disk": disk}


async def remove_all_offline_downloads(plugin_or_ctx) -> dict:
    """Clear all offline downloads via CDP."""
    _, ctx = resolve_plugin_ctx(plugin_or_ctx)
    if not is_feature_enabled(ctx, "cdp_bridge"):
        return {"success": False, "ok": False, "error": "Steam CEF CDP Bridge is disabled"}
    res = await _exec(cdp_offline.cdp_remove_all_offline_downloads)
    if not isinstance(res, dict):
        return {"success": False, "ok": False, "error": "Invalid response"}
    return {**res, "success": bool(res.get("ok", False))}


async def set_offline_storage_path(plugin_or_ctx, path: str) -> dict:
    """Update offline storage path and persist setting."""
    plugin, _ = resolve_plugin_ctx(plugin_or_ctx)
    res = await _exec(engine.configure_offline_storage_path, path)
    if not isinstance(res, dict):
        return {"success": False, "ok": False, "error": "Invalid storage path response"}
    if res.get("success"):
        resolved = str(res.get("path") or path)
        plugin._settings["offline_storage_path"] = resolved
        _save_settings(plugin._settings)
        disk = await _exec(
            check_disk_guardrail, resolved, _get_offline_min_free_gb(plugin)
        )
        return {**res, "ok": True, "disk": disk}
    return {**res, "ok": False}


async def set_travel_mode(
    plugin_or_ctx, enabled: bool, manual: bool = True, auto_enabled: bool | None = None
) -> dict:
    """Toggle manual or automatic travel mode and persist state."""
    plugin, _ = resolve_plugin_ctx(plugin_or_ctx)
    if not getattr(plugin, "_bookmark_manager", None):
        plugin._bookmark_manager = plugin._create_bookmark_manager()
    prev_state = plugin._bookmark_manager.get_travel_mode_state()
    manual_notified = False
    if auto_enabled is not None:
        plugin._bookmark_manager.set_auto_travel_mode_enabled(bool(auto_enabled))
    if manual:
        manual_notified = (
            prev_state.get("travel_mode_enabled"),
            prev_state.get("travel_mode_manual"),
        ) != (bool(enabled), bool(enabled))
        plugin._bookmark_manager.set_manual_travel_mode(bool(enabled))
    else:
        plugin._bookmark_manager.travel_mode_enabled = bool(enabled)
        plugin._bookmark_manager.travel_mode_manual = False
    state = plugin._bookmark_manager.get_travel_mode_state()
    plugin._settings["travel_mode_enabled"] = bool(state.get("travel_mode_enabled", False))
    plugin._settings["travel_mode_manual"] = bool(state.get("travel_mode_manual", False))
    plugin._settings["travel_mode_auto_enabled"] = bool(
        state.get("travel_mode_auto_enabled", True)
    )
    _save_settings(plugin._settings)
    if manual_notified:
        await asyncio.sleep(0)
    elif state != prev_state:
        await decky.emit("travel_mode_changed", state)
    return {"ok": True, "success": True, **state}
