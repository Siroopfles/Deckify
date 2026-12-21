"""Playlist CRUD, folder hierarchy, mix toggles, and track mutation handlers."""

import secrets
import sys
import urllib.error

from py_modules.core.config import SPOTIFY_CDP_PORT
from py_modules.core.config import _save_settings as _default_save_settings
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec as _default_exec
from py_modules.core.storage import get_active_storage as _default_get_active_storage
from py_modules.domains.audio.engine import _fetch_spotify_cdp_folder_tree as _default_fetch_spotify_cdp_folder_tree
from py_modules.domains.library.offline import (
    enqueue_offline_mutation,
    is_offline_or_travel_mode,
)
from py_modules.integrations.cdp import client as cdp_client
from py_modules.integrations.cdp import library as cdp_library
from py_modules.integrations.cdp.client import is_spotify_client_running as _default_is_spotify_client_running
from py_modules.integrations.cdp.player import cdp_set_playlist_mix as _default_cdp_set_playlist_mix
from py_modules.integrations.images.proxy import _image_url
from py_modules.integrations.images.proxy import _proxy_folder_tree_images as _default_proxy_folder_tree_images
from py_modules.integrations.spotify.client import _parse_spotify_error
from py_modules.integrations.spotify.client import _spotify_api_request as _default_spotify_api_request


def _parent_attr(name: str, default):
    mod = sys.modules.get("py_modules.domains.library.playlists")
    return getattr(mod, name, default) if mod is not None else default


def _exec(fn, *args, **kwargs):
    fn_map = {
        _spotify_api_request: ("_spotify_api_request", _default_spotify_api_request),
        _fetch_spotify_cdp_folder_tree: ("_fetch_spotify_cdp_folder_tree", _default_fetch_spotify_cdp_folder_tree),
        _proxy_folder_tree_images: ("_proxy_folder_tree_images", _default_proxy_folder_tree_images),
        cdp_set_playlist_mix: ("cdp_set_playlist_mix", _default_cdp_set_playlist_mix),
    }
    if fn in fn_map:
        attr_name, default_fn = fn_map[fn]
        fn = _parent_attr(attr_name, default_fn)
    return _parent_attr("_exec", _default_exec)(fn, *args, **kwargs)


def cdp_set_playlist_mix(*args, **kwargs):
    return _parent_attr("cdp_set_playlist_mix", _default_cdp_set_playlist_mix)(*args, **kwargs)


def _save_settings(*args, **kwargs):
    return _parent_attr("_save_settings", _default_save_settings)(*args, **kwargs)


def _fetch_spotify_cdp_folder_tree(*args, **kwargs):
    return _parent_attr("_fetch_spotify_cdp_folder_tree", _default_fetch_spotify_cdp_folder_tree)(*args, **kwargs)


def _proxy_folder_tree_images(*args, **kwargs):
    return _parent_attr("_proxy_folder_tree_images", _default_proxy_folder_tree_images)(*args, **kwargs)


def is_spotify_client_running(*args, **kwargs):
    return _parent_attr("is_spotify_client_running", _default_is_spotify_client_running)(*args, **kwargs)


def _spotify_api_request(*args, **kwargs):
    return _parent_attr("_spotify_api_request", _default_spotify_api_request)(*args, **kwargs)


def get_active_storage(*args, **kwargs):
    return _parent_attr("get_active_storage", _default_get_active_storage)(*args, **kwargs)


def _validate_playlist_id(playlist_id: str) -> str:
    from py_modules.domains.library.playlists import _validate_playlist_id as _fn
    return _fn(playlist_id)


async def _get_current_user_id(plugin, token: str) -> str:
    from py_modules.domains.library.playlists import _get_current_user_id as _fn
    return await _fn(plugin, token)


async def add_track_to_playlist(plugin, playlist_id: str, track_uri: str) -> dict:
    """Add a track URI to a playlist via Spotify's /playlists/{id}/items endpoint with CDP fallback."""
    pid = _validate_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Invalid playlist_id"}
    uri = (track_uri or "").strip()
    if uri and not uri.startswith("spotify:"):
        uri = f"spotify:track:{uri}"
    if not uri:
        return {"ok": False, "error": "Missing playlist_id or track_uri"}
    if is_offline_or_travel_mode(plugin) and get_active_storage() is not None:
        enqueue_offline_mutation(
            "playlist_add",
            f"playlist:{pid}:track:{uri}",
            {"playlist_id": pid, "track_uri": uri},
        )
        return {"ok": True, "queued": True, "playlist_id": pid, "track_uri": uri}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        try:
            await _exec(
                _spotify_api_request,
                f"playlists/{pid}/items",
                token,
                "POST",
                None,
                {"uris": [uri]},
            )
            return {"ok": True, "playlist_id": pid, "track_uri": uri}
        except urllib.error.HTTPError as e:
            if e.code not in (400, 403, 404):
                raise
            try:
                await _exec(
                    _spotify_api_request,
                    f"playlists/{pid}/tracks",
                    token,
                    "POST",
                    None,
                    {"uris": [uri]},
                )
                return {"ok": True, "playlist_id": pid, "track_uri": uri}
            except urllib.error.HTTPError as e2:
                if e2.code in (400, 403, 404) and cdp_client.is_spotify_client_running(plugin):
                    cdp_res = await _exec(
                        cdp_library.cdp_add_to_playlist,
                        f"spotify:playlist:{pid}",
                        [uri],
                    )
                    if cdp_res.get("ok"):
                        return {"ok": True, "playlist_id": pid, "track_uri": uri, "source": "cdp"}
                    return {"ok": False, "error": cdp_res.get("error") or _parse_spotify_error(e2)}
                raise
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("add_track_to_playlist(%s, %s) failed: %s", pid, uri, e)
        return {"ok": False, "error": str(e)}


async def sync_native_spotify_folders(plugin) -> list[dict]:
    """Extract recursive playlist folders from Official Spotify Client CDP RootlistAPI (cached across backends) and merge custom folders."""  # noqa: E501
    custom_folders = [
        dict(f)
        for f in (plugin._settings.get("playlist_folders") or [])
        if isinstance(f, dict) and f.get("id") and f.get("source") not in ("spotify", "spotify_client")
    ]
    cached_tree = plugin._settings.get("spotify_folder_tree")
    if not isinstance(cached_tree, list):
        cached_tree = []

    try:
        cdp_tree = await _exec(_fetch_spotify_cdp_folder_tree, SPOTIFY_CDP_PORT, timeout=6)
        if isinstance(cdp_tree, list) and len(cdp_tree) > 0:
            proxied_tree = _proxy_folder_tree_images(cdp_tree)
            if proxied_tree != cached_tree:
                plugin._settings["spotify_folder_tree"] = proxied_tree
                _save_settings(plugin._settings)
            cached_tree = proxied_tree
    except Exception as e:
        decky.logger.debug("Live CDP folder sync skipped: %s", e)

    return _proxy_folder_tree_images(cached_tree) + custom_folders


async def get_playlist_folders(plugin) -> dict:
    """Fetch all native and custom playlist folders."""
    folders = await sync_native_spotify_folders(plugin)
    return {"ok": True, "folders": folders}


async def manage_playlist_folder(
    plugin,
    action: str,
    folder_id: str = "",
    name: str = "",
    playlist_id: str = "",
    folders: list | None = None,
) -> dict:
    """Create, rename, delete, or assign playlists to custom folders in Deckify."""
    current: list[dict] = [
        dict(f)
        for f in (plugin._settings.get("playlist_folders") or [])
        if isinstance(f, dict) and f.get("id") and f.get("source") not in ("spotify", "spotify_client")
    ]
    act = (action or "").strip().lower()
    if act == "save" and isinstance(folders, list):
        current = [
            {
                "id": str(f.get("id")),
                "name": str(f.get("name", "Folder")).strip() or "Folder",
                "playlist_ids": [str(x) for x in (f.get("playlist_ids") or []) if x],
            }
            for f in folders
            if isinstance(f, dict) and f.get("id") and f.get("source") not in ("spotify", "spotify_client")
        ]
    elif act == "create":
        clean_name = (name or "").strip()
        if not clean_name:
            return {"ok": False, "error": "Folder name cannot be empty"}
        new_id = f"folder-{secrets.token_hex(4)}"
        current.append(
            {
                "id": new_id,
                "name": clean_name,
                "playlist_ids": [playlist_id] if playlist_id else [],
            }
        )
    elif act == "rename":
        clean_name = (name or "").strip()
        if not clean_name:
            return {"ok": False, "error": "Folder name cannot be empty"}
        for f in current:
            if f["id"] == folder_id:
                f["name"] = clean_name
                break
        else:
            return {"ok": False, "error": "Folder not found"}
    elif act == "delete":
        current = [f for f in current if f["id"] != folder_id]
    elif act == "add_playlist":
        if not folder_id or not playlist_id:
            return {"ok": False, "error": "Missing folder_id or playlist_id"}
        for f in current:
            if f["id"] == folder_id:
                pids = list(f.get("playlist_ids") or [])
                if playlist_id not in pids:
                    pids.append(playlist_id)
                f["playlist_ids"] = pids
                break
        else:
            return {"ok": False, "error": "Folder not found"}
    elif act == "remove_playlist":
        if not folder_id or not playlist_id:
            return {"ok": False, "error": "Missing folder_id or playlist_id"}
        for f in current:
            if f["id"] == folder_id:
                f["playlist_ids"] = [x for x in (f.get("playlist_ids") or []) if x != playlist_id]
                break
    else:
        return {"ok": False, "error": f"Unknown folder action: {action}"}

    plugin._settings["playlist_folders"] = current
    _save_settings(plugin._settings)
    native_tree = _proxy_folder_tree_images(plugin._settings.get("spotify_folder_tree") or [])
    return {"ok": True, "folders": native_tree + current}


async def set_native_playlist_mix(plugin, playlist_id: str, enabled: bool = True, play_now: bool = True) -> dict:
    """Toggle native Spotify playlist mixing via Official Spotify Client CDP PlaylistMixingAPI."""
    pid = _validate_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Invalid playlist_id"}
    uri = f"spotify:playlist:{pid}"

    is_librespot_running = bool(plugin._process and plugin._process.poll() is None)
    active_type = (
        (plugin._active_device.get("type") or "").lower()
        if hasattr(plugin, "_active_device") and plugin._active_device
        else ""
    )
    is_web_player = active_type in ("webplayer", "web_player")

    if plugin._settings.get("audio_backend") != "spotify_client" or is_librespot_running or is_web_player:
        if play_now:
            try:
                await plugin.play_tracks(context_uri=uri)
            except Exception as ex:
                decky.logger.warning("Playback fallback for playlist mix failed: %s", ex)
        return {"ok": False, "error": "Native Spotify Mix requires the Official Spotify Client backend"}

    try:
        res = await _exec(cdp_set_playlist_mix, pid, enabled, play_now, SPOTIFY_CDP_PORT, 6.0, timeout=7)
        if isinstance(res, dict) and res.get("ok"):

            def _update_mixed(nodes: list[dict]) -> None:
                for folder in nodes:
                    for pl in folder.get("playlists") or []:
                        if pl.get("id") == pid:
                            pl["is_mixed"] = bool(enabled)
                    if folder.get("subfolders"):
                        _update_mixed(folder["subfolders"])

            tree = plugin._settings.get("spotify_folder_tree")
            if isinstance(tree, list):
                _update_mixed(tree)
                _save_settings(plugin._settings)
            return res
        if isinstance(res, dict):
            return res
        return {"ok": False, "error": "Official Spotify Client did not respond over CDP"}
    except Exception as e:
        decky.logger.warning("set_native_playlist_mix failed: %s", e)
        return {"ok": False, "error": str(e)}


def _normalize_playlist_id(playlist_id: str) -> str:
    pid = (playlist_id or "").strip()
    if pid.startswith("spotify:playlist:"):
        return pid.split(":")[-1]
    return pid


def _cleanup_deleted_playlist_refs(plugin, pid: str) -> tuple[list, list]:
    """Remove deleted playlist ID/URI from pinned_playlists and playlist_folders on disk."""
    settings = getattr(plugin, "_settings", None)
    if not isinstance(settings, dict):
        return ([], [])
    target_uri = f"spotify:playlist:{pid}"
    targets = {pid, target_uri}

    pinned = settings.get("pinned_playlists")
    if isinstance(pinned, list):
        cleaned_pinned = []
        for entry in pinned:
            if isinstance(entry, str):
                if entry not in targets:
                    cleaned_pinned.append(entry)
            elif isinstance(entry, dict):
                if entry.get("id") not in targets and entry.get("uri") not in targets:
                    cleaned_pinned.append(entry)
            else:
                cleaned_pinned.append(entry)
        settings["pinned_playlists"] = cleaned_pinned

    def _clean_folders(folder_list: list) -> None:
        for folder in folder_list:
            if not isinstance(folder, dict):
                continue
            pids = folder.get("playlist_ids")
            if isinstance(pids, list):
                folder["playlist_ids"] = [x for x in pids if x not in targets]
            pls = folder.get("playlists")
            if isinstance(pls, list):
                folder["playlists"] = [
                    p
                    for p in pls
                    if not (
                        isinstance(p, dict)
                        and (p.get("id") in targets or p.get("uri") in targets)
                    )
                ]
            nested = folder.get("subfolders")
            if isinstance(nested, list):
                _clean_folders(nested)
            legacy_nested = folder.get("folders")
            if isinstance(legacy_nested, list):
                _clean_folders(legacy_nested)

    folders = settings.get("playlist_folders")
    if isinstance(folders, list):
        _clean_folders(folders)

    folder_tree = settings.get("spotify_folder_tree")
    if isinstance(folder_tree, list):
        _clean_folders(folder_tree)

    _save_settings(settings)
    return (
        list(settings.get("pinned_playlists") or []),
        list(settings.get("playlist_folders") or []),
    )


async def create_playlist(plugin, name: str, public: bool = False, description: str = "") -> dict:
    """Create a new playlist in user library with optional description and CDP fallback."""
    clean_name = (name or "").strip()
    if not clean_name:
        return {"ok": False, "error": "Playlist name cannot be empty"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    clean_desc = (description or "").strip()
    try:
        res = await _exec(
            _spotify_api_request,
            "me/playlists",
            token,
            "POST",
            None,
            {"name": clean_name, "public": bool(public), "description": clean_desc},
        )
        res = res or {}
        pid = str(res.get("id") or "")
        uri = str(res.get("uri") or (f"spotify:playlist:{pid}" if pid else ""))
        owner_id = str((res.get("owner") or {}).get("id") or getattr(plugin, "_current_user_id", "") or "")
        images = res.get("images") or []
        playlist_obj = {
            "id": pid,
            "uri": uri,
            "name": res.get("name") or clean_name,
            "description": res.get("description") if res.get("description") is not None else clean_desc,
            "owner_id": owner_id,
            "collaborative": bool(res.get("collaborative", False)),
            "is_editable": True,
            "track_count": ((res.get("items") or res.get("tracks") or {}).get("total", 0)),
            "image_url": _image_url(images) if images else None,
        }
        return {"ok": True, "playlist": playlist_obj}
    except urllib.error.HTTPError as e:
        if e.code in (400, 403, 404) and cdp_client.is_spotify_client_running(plugin):
            cdp_res = await _exec(cdp_library.cdp_create_playlist, clean_name, clean_desc)
            if cdp_res.get("ok"):
                pid = str(cdp_res.get("id") or "")
                uri = str(cdp_res.get("uri") or (f"spotify:playlist:{pid}" if pid else ""))
                playlist_obj = {
                    "id": pid,
                    "uri": uri,
                    "name": cdp_res.get("name") or clean_name,
                    "description": cdp_res.get("description") if cdp_res.get("description") is not None else clean_desc,
                    "owner_id": str(getattr(plugin, "_current_user_id", "") or ""),
                    "collaborative": False,
                    "is_editable": True,
                    "track_count": 0,
                    "image_url": None,
                }
                return {"ok": True, "playlist": playlist_obj, "source": "cdp"}
            return {"ok": False, "error": cdp_res.get("error") or _parse_spotify_error(e)}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        return {"ok": False, "error": str(e)}


async def update_playlist_details(plugin, playlist_id: str, name: str, description: str = "") -> dict:
    """Update playlist name and description via Web API with CDP fallback."""
    clean_name = (name or "").strip()
    if not clean_name:
        return {"ok": False, "error": "Playlist name cannot be empty"}
    pid = _validate_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Invalid playlist_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    clean_desc = (description or "").strip()
    try:
        await _exec(
            _spotify_api_request,
            f"playlists/{pid}",
            token,
            "PUT",
            None,
            {"name": clean_name, "description": clean_desc},
        )
        return {"ok": True, "playlist_id": pid, "name": clean_name, "description": clean_desc}
    except urllib.error.HTTPError as e:
        if e.code in (400, 403, 404) and cdp_client.is_spotify_client_running(plugin):
            cdp_res = await _exec(
                cdp_library.cdp_update_playlist_details,
                f"spotify:playlist:{pid}",
                clean_name,
                clean_desc,
            )
            if cdp_res.get("ok"):
                return {
                    "ok": True,
                    "playlist_id": pid,
                    "name": clean_name,
                    "description": clean_desc,
                    "source": "cdp",
                }
            return {"ok": False, "error": cdp_res.get("error") or _parse_spotify_error(e)}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        return {"ok": False, "error": str(e)}


async def delete_playlist(plugin, playlist_id: str) -> dict:
    """Delete/unfollow a playlist and clean up pinned_playlists and playlist_folders."""
    pid = _validate_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Invalid playlist_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    source = "web_api"
    try:
        await _exec(_spotify_api_request, f"playlists/{pid}/followers", token, "DELETE")
    except urllib.error.HTTPError as e:
        if e.code in (400, 403, 404) and cdp_client.is_spotify_client_running(plugin):
            cdp_res = await _exec(cdp_library.cdp_delete_playlist, f"spotify:playlist:{pid}")
            if not cdp_res.get("ok"):
                return {"ok": False, "error": cdp_res.get("error") or _parse_spotify_error(e)}
            source = "cdp"
        else:
            return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        return {"ok": False, "error": str(e)}

    pinned, folders = _cleanup_deleted_playlist_refs(plugin, pid)
    return {
        "ok": True,
        "playlist_id": pid,
        "pinned_playlists": pinned,
        "folders": folders,
        "source": source,
    }


async def reorder_playlist_tracks(
    plugin,
    playlist_id: str,
    from_index: int,
    to_index: int,
    range_length: int = 1,
    snapshot_id: str = "",
    uid: str = "",
    target_uid: str = "",
) -> dict:
    """Reorder tracks in a playlist via Web API (/items then /tracks) with CDP fallback."""
    pid = _validate_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Invalid playlist_id"}
    try:
        src = int(from_index)
        dst = int(to_index)
        length = max(1, int(range_length))
    except (TypeError, ValueError):
        return {"ok": False, "error": "Invalid playlist indices"}
    if src < 0 or dst < 0:
        return {"ok": False, "error": "Playlist indices must be non-negative"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    insert_before = dst + 1 if dst > src else dst
    payload: dict = {
        "range_start": src,
        "insert_before": insert_before,
        "range_length": length,
    }
    if snapshot_id:
        payload["snapshot_id"] = str(snapshot_id)

    try:
        try:
            res = await _exec(
                _spotify_api_request,
                f"playlists/{pid}/items",
                token,
                "PUT",
                None,
                payload,
            )
            return {"ok": True, "snapshot_id": (res or {}).get("snapshot_id", ""), "insert_before": insert_before}
        except urllib.error.HTTPError as e:
            if e.code not in (400, 403, 404):
                raise
            try:
                res = await _exec(
                    _spotify_api_request,
                    f"playlists/{pid}/tracks",
                    token,
                    "PUT",
                    None,
                    payload,
                )
                return {"ok": True, "snapshot_id": (res or {}).get("snapshot_id", ""), "insert_before": insert_before}
            except urllib.error.HTTPError as e2:
                if e2.code in (400, 403, 404) and cdp_client.is_spotify_client_running(plugin) and uid and target_uid:
                    cdp_res = await _exec(
                        cdp_library.cdp_reorder_playlist_track,
                        f"spotify:playlist:{pid}",
                        str(uid),
                        str(target_uid),
                        dst > src,
                    )
                    if cdp_res.get("ok"):
                        return {"ok": True, "insert_before": insert_before, "source": "cdp"}
                    return {"ok": False, "error": cdp_res.get("error") or _parse_spotify_error(e2)}
                raise
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        return {"ok": False, "error": str(e)}


async def remove_track_from_playlist(
    plugin,
    playlist_id: str,
    track_uri: str,
    position: int | None = None,
    uid: str = "",
) -> dict:
    """Remove a track URI (or single instance by position/uid) from a playlist."""
    pid = _validate_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Invalid playlist_id"}
    uri = (track_uri or "").strip()
    if uri and not uri.startswith("spotify:"):
        uri = f"spotify:track:{uri}"
    if not uri:
        return {"ok": False, "error": "Missing playlist_id or track_uri"}
    if is_offline_or_travel_mode(plugin) and get_active_storage() is not None:
        dedupe_key = f"playlist:{pid}:track:{uri}"
        if position is not None or uid:
            dedupe_key = f"{dedupe_key}:pos:{position}:uid:{uid}"
        enqueue_offline_mutation(
            "playlist_remove",
            dedupe_key,
            {
                "playlist_id": pid,
                "track_uri": uri,
                "position": position,
                "uid": uid,
            },
        )
        return {"ok": True, "queued": True, "playlist_id": pid, "track_uri": uri}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    item_obj: dict = {"uri": uri}
    if position is not None:
        if isinstance(position, bool):
            return {"ok": False, "error": "Invalid position"}
        try:
            pos_int = int(position)
        except (TypeError, ValueError):
            return {"ok": False, "error": "Invalid position"}
        if pos_int < 0:
            return {"ok": False, "error": "Invalid position"}
        item_obj["positions"] = [pos_int]

    try:
        try:
            await _exec(
                _spotify_api_request,
                f"playlists/{pid}/items",
                token,
                "DELETE",
                None,
                {"items": [item_obj]},
            )
            return {"ok": True}
        except urllib.error.HTTPError as e:
            if e.code not in (400, 403, 404):
                raise
            try:
                await _exec(
                    _spotify_api_request,
                    f"playlists/{pid}/tracks",
                    token,
                    "DELETE",
                    None,
                    {"tracks": [item_obj]},
                )
                return {"ok": True}
            except urllib.error.HTTPError as e2:
                if e2.code in (400, 403, 404) and cdp_client.is_spotify_client_running(plugin):
                    cdp_res = await _exec(
                        cdp_library.cdp_remove_from_playlist,
                        f"spotify:playlist:{pid}",
                        uri,
                        str(uid or ""),
                    )
                    if isinstance(cdp_res, dict) and cdp_res.get("ok"):
                        return {"ok": True, "source": "cdp"}
                    err_msg = (
                        cdp_res.get("error")
                        if isinstance(cdp_res, dict)
                        else None
                    ) or _parse_spotify_error(e2)
                    return {"ok": False, "error": err_msg}
                raise
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        return {"ok": False, "error": str(e)}
