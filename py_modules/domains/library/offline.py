"""Offline downloads, travel mode, disk guardrail, and offline metadata annotation."""

import asyncio
import contextlib
import re
import time
import urllib.error
import urllib.parse
from typing import Any

from py_modules.core import config as common
from py_modules.core.app_context import is_feature_enabled, resolve_plugin_ctx
from py_modules.core.config import (
    SPOTIFY_CLIENT_CACHE_DIR,
    _save_settings,
    check_disk_guardrail,
    clamp_offline_min_free_gb,
)
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.storage import StorageService, get_active_storage
from py_modules.domains.audio import engine
from py_modules.integrations.cdp import (
    cache as cdp_cache,
)
from py_modules.integrations.cdp import (
    client as cdp_client,
)
from py_modules.integrations.cdp import (
    offline as cdp_offline,
)
from py_modules.integrations.spotify.client import _spotify_api_request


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
    if not path:
        return SPOTIFY_CLIENT_CACHE_DIR
    # DOM-03/D-07: a stored path outside /home/deck + /run/media/deck
    # (legacy value, restored backup, symlink escape) is never used for
    # downloads/disk checks; fall back to the default cache dir.
    try:
        from py_modules.core.paths import resolve_allowed_user_dir

        return str(resolve_allowed_user_dir(path, must_exist=False))
    except ValueError:
        decky.logger.warning("Ignoring offline_storage_path outside allowed roots")
        return SPOTIFY_CLIENT_CACHE_DIR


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
        downloading_entries = [
            (k, str(entry.get("uri") or k))
            for k, entry in items.items()
            if isinstance(entry, dict) and entry.get("offline_state") == "downloading"
        ]
        if downloading_entries:
            for item_key, dl_uri in downloading_entries:
                try:
                    await _exec(cdp_offline.cdp_set_offline_download, dl_uri, False)
                    if item_key in items and isinstance(items[item_key], dict):
                        items[item_key]["offline_state"] = "paused_low_space"
                    elif dl_uri in items and isinstance(items[dl_uri], dict):  # pragma: no cover -- item_key already ma
                        items[dl_uri]["offline_state"] = "paused_low_space"
                except Exception as pause_exc:
                    decky.logger.warning(
                        "Failed to pause download %s on low disk space: %s", dl_uri, pause_exc
                    )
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
    """Update offline storage path and persist setting (D-07 canonical guard)."""
    plugin, _ = resolve_plugin_ctx(plugin_or_ctx)
    try:
        from py_modules.core.paths import resolve_allowed_user_dir

        resolve_allowed_user_dir(str(path or "").strip(), must_exist=False)
    except ValueError:
        return {
            "success": False,
            "ok": False,
            "error": "Offline storage path must be inside /home/deck or /run/media/deck",
        }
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
    if prev_state.get("travel_mode_enabled") and not state.get("travel_mode_enabled"):
        await notify_outbox_ready_if_pending()
    return {"ok": True, "success": True, **state}


# ------------------------------------------------------------------
# Offline Mutation Outbox Coordinator (DATA-01, D-01..D-04)
# ------------------------------------------------------------------

PERMANENT_OUTBOX_HTTP_CODES = frozenset({403, 404, 410})
KNOWN_OUTBOX_MUTATION_TYPES = frozenset(
    {"like_track", "unlike_track", "playlist_add", "playlist_remove", "lyrics_offset"}
)
_SPOTIFY_ID_RE = re.compile(r"^[A-Za-z0-9]{1,64}$")
_SPOTIFY_URI_RE = re.compile(r"^spotify:(?:track|episode):[A-Za-z0-9]{1,64}$")


def _validated_spotify_id(value) -> str | None:
    """DOM-04: strict Spotify ID, percent-encoded for API path interpolation."""
    val = str(value or "").strip()
    if not _SPOTIFY_ID_RE.fullmatch(val):
        return None
    return urllib.parse.quote(val, safe="")


def _validated_spotify_uri(value) -> str | None:
    val = str(value or "").strip()
    return val if _SPOTIFY_URI_RE.fullmatch(val) else None


def is_offline_or_travel_mode(plugin_or_ctx) -> bool:
    """Return True if Travel Mode is active or network session is currently lost."""
    if plugin_or_ctx is None:
        return False
    plugin, _ = resolve_plugin_ctx(plugin_or_ctx)
    settings = getattr(plugin, "_settings", None)
    if isinstance(settings, dict) and settings.get("travel_mode_enabled"):
        return True
    bm = getattr(plugin, "_bookmark_manager", None)
    if bm is not None:
        if getattr(bm, "travel_mode_enabled", False):
            return True
        if getattr(bm, "_network_lost_session", False):
            return True
    return False


class OfflineOutboxManager:
    """Coordinates SQLite offline_mutation_outbox enqueue, LWW compaction, and state queries."""

    def __init__(self, storage: StorageService | None = None) -> None:
        self._storage = storage

    def _resolve_storage(self) -> StorageService:
        st = self._storage if self._storage is not None else get_active_storage()
        if st is None:
            raise RuntimeError("Active StorageService is not initialized")
        return st

    def enqueue(
        self,
        mutation_type: str,
        resource_key: str,
        payload: dict[str, Any] | None = None,
        created_at: float | None = None,
    ) -> int:
        st = self._resolve_storage()
        return st.enqueue_outbox_mutation(
            mutation_type=mutation_type,
            resource_key=resource_key,
            payload=payload,
            created_at=created_at if created_at is not None else time.time(),
        )

    def compact(self) -> dict[str, int]:
        st = self._resolve_storage()
        return st.compact_outbox_mutations()

    def get_state(self, limit: int = 200) -> dict[str, Any]:
        st = self._storage if self._storage is not None else get_active_storage()
        if st is None:
            return {
                "ok": True,
                "pending_count": 0,
                "failed_count": 0,
                "pending_items": [],
                "failed_items": [],
            }
        summary = st.get_outbox_summary(limit=limit)
        return {"ok": True, **summary}

    def clear(self, status: str | None = None) -> dict[str, Any]:
        st = self._resolve_storage()
        removed = st.clear_outbox_mutations(status=status)
        return {"ok": True, "removed": removed}

    def dismiss_failed(self) -> dict[str, Any]:
        return self.clear(status="failed")


def enqueue_offline_mutation(
    mutation_type: str,
    resource_key: str,
    payload: dict[str, Any] | None = None,
    created_at: float | None = None,
    storage: StorageService | None = None,
) -> int:
    """Enqueue an offline mutation into the active StorageService outbox."""
    return OfflineOutboxManager(storage=storage).enqueue(
        mutation_type=mutation_type,
        resource_key=resource_key,
        payload=payload,
        created_at=created_at,
    )


def compact_pending_mutations(storage: StorageService | None = None) -> dict[str, int]:
    """Compact redundant pending outbox mutations using Last-Write-Wins rules."""
    return OfflineOutboxManager(storage=storage).compact()


def get_offline_outbox_state(
    storage: StorageService | None = None,
    limit: int = 200,
) -> dict[str, Any]:
    """Return pending/failed counts and items for QAM/Settings outbox management."""
    return OfflineOutboxManager(storage=storage).get_state(limit=limit)


def clear_offline_outbox(
    status: str | None = None,
    storage: StorageService | None = None,
) -> dict[str, Any]:
    """Clear outbox mutations (all, or filtered by 'pending' / 'failed')."""
    return OfflineOutboxManager(storage=storage).clear(status=status)


def dismiss_failed_outbox_items(storage: StorageService | None = None) -> dict[str, Any]:
    """Clear permanently failed outbox items after user acknowledgment."""
    return OfflineOutboxManager(storage=storage).dismiss_failed()


async def notify_outbox_ready_if_pending(storage: StorageService | None = None) -> int:
    """Compact pending outbox mutations and emit offline_outbox_ready if any remain (D-02)."""
    st = storage if storage is not None else get_active_storage()
    if st is None:
        return 0
    st.compact_outbox_mutations()
    summary = st.get_outbox_summary()
    pending_count = int(summary.get("pending_count", 0))
    if pending_count > 0:
        try:
            await decky.emit(
                "offline_outbox_ready",
                {
                    "pending_count": pending_count,
                    "failed_count": int(summary.get("failed_count", 0)),
                },
            )
        except Exception as exc:
            decky.logger.debug("offline_outbox_ready emit failed: %s", exc)
    return pending_count


async def replay_offline_mutations(
    plugin_or_ctx,
    storage: StorageService | None = None,
) -> dict[str, Any]:
    """Compact and replay pending offline mutations on explicit user confirmation (D-02, D-04)."""
    plugin, _ = resolve_plugin_ctx(plugin_or_ctx) if plugin_or_ctx is not None else (None, None)
    st = storage if storage is not None else get_active_storage()
    if st is None:
        return {
            "ok": False,
            "error": "StorageService not initialized",
            "replayed": 0,
            "failed": 0,
            "pending": 0,
            "failed_items": [],
        }

    st.compact_outbox_mutations()
    pending_items = st.list_outbox_mutations(status="pending", limit=1000)
    if not pending_items:
        summary = st.get_outbox_summary()
        return {
            "ok": True,
            "replayed": 0,
            "failed": int(summary.get("failed_count", 0)),
            "pending": 0,
            "transient_errors": 0,
            "failed_items": summary.get("failed_items", []),
        }

    needs_token = any(
        item["mutation_type"] in KNOWN_OUTBOX_MUTATION_TYPES
        and item["mutation_type"] != "lyrics_offset"
        for item in pending_items
    )
    token = None
    if needs_token:
        if plugin is None or not hasattr(plugin, "_ensure_token"):
            return {
                "ok": False,
                "error": "Not authenticated",
                "replayed": 0,
                "failed": 0,
                "pending": len(pending_items),
                "failed_items": [],
            }
        token = await plugin._ensure_token()
        if not token:
            summary = st.get_outbox_summary()
            return {
                "ok": False,
                "error": "Not authenticated",
                "replayed": 0,
                "failed": int(summary.get("failed_count", 0)),
                "pending": int(summary.get("pending_count", 0)),
                "failed_items": summary.get("failed_items", []),
            }

    replayed = 0
    transient_errors = 0
    for item in pending_items:
        mid = int(item["id"])
        mtype = str(item["mutation_type"])
        payload = item.get("payload") or {}
        # DOM-04: unknown mutation types (e.g. written by a newer Deckify)
        # are preserved as failed/dead-letter for manual inspection --
        # never silently deleted, never replayed blindly.
        if mtype not in KNOWN_OUTBOX_MUTATION_TYPES:
            st.mark_outbox_failed(mid, None, f"Unknown outbox mutation type preserved: {mtype!r}")
            continue
        try:
            if mtype in ("like_track", "unlike_track"):
                tid = _validated_spotify_id(payload.get("track_id"))
                if tid is None:
                    st.mark_outbox_failed(mid, None, "Invalid Spotify track ID in outbox payload")
                    continue
                method = "PUT" if mtype == "like_track" else "DELETE"
                await _exec(
                    _spotify_api_request,
                    "me/library",
                    token,
                    method,
                    {"uris": f"spotify:track:{tid}"},
                )
            elif mtype in ("playlist_add", "playlist_remove"):
                pid = _validated_spotify_id(payload.get("playlist_id"))
                uri = _validated_spotify_uri(payload.get("track_uri"))
                if pid is None or uri is None:
                    st.mark_outbox_failed(
                        mid, None, "Invalid Spotify playlist ID or track URI in outbox payload"
                    )
                    continue
                if mtype == "playlist_add":
                    await _exec(
                        _spotify_api_request,
                        f"playlists/{pid}/items",
                        token,
                        "POST",
                        None,
                        {"uris": [uri]},
                    )
                else:
                    item_obj: dict[str, Any] = {"uri": uri}
                    if payload.get("position") is not None:
                        item_obj["positions"] = [int(payload["position"])]
                    await _exec(
                        _spotify_api_request,
                        f"playlists/{pid}/items",
                        token,
                        "DELETE",
                        None,
                        {"items": [item_obj]},
                    )
            elif mtype == "lyrics_offset":  # pragma: no branch -- exhaustive KNOWN_OUTBOX_MUTATION_TYPES
                tid = _validated_spotify_id(payload.get("track_id"))
                if tid is None:
                    st.mark_outbox_failed(mid, None, "Invalid Spotify track ID in outbox payload")
                    continue
                offset_ms = int(payload.get("offset_ms", 0))
                st.set_lyrics_offset(tid, offset_ms)
            st.delete_outbox_mutation(mid)
            replayed += 1
        except urllib.error.HTTPError as exc:
            code = getattr(exc, "code", None)
            if code in PERMANENT_OUTBOX_HTTP_CODES:
                st.mark_outbox_failed(mid, code, str(exc))
            else:
                st.increment_outbox_attempt(mid, str(exc), code)
                transient_errors += 1
        except Exception as exc:
            st.increment_outbox_attempt(mid, str(exc), None)
            transient_errors += 1

    summary = st.get_outbox_summary()
    with contextlib.suppress(Exception):
        await decky.emit("offline_outbox_updated", summary)
    return {
        "ok": True,
        "replayed": replayed,
        "failed": int(summary.get("failed_count", 0)),
        "pending": int(summary.get("pending_count", 0)),
        "transient_errors": transient_errors,
        "failed_items": summary.get("failed_items", []),
    }
