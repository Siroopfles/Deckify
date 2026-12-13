"""Playlist CRUD, track management, mixes, and folder hierarchy handlers."""

import contextlib
import secrets
import time
import urllib.error
import urllib.parse

from py_modules.core.config import SPOTIFY_CDP_PORT, _save_settings
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.storage import get_active_storage
from py_modules.domains.audio.engine import _cdp_get_playlist_tracks, _fetch_spotify_cdp_folder_tree
from py_modules.domains.library.offline import (
    annotate_offline_metadata,
    enqueue_offline_mutation,
    is_offline_or_travel_mode,
)
from py_modules.integrations.cdp import (
    client as cdp_client,
)
from py_modules.integrations.cdp import (
    library as cdp_library,
)
from py_modules.integrations.cdp.cache import (
    load_discovery_mixes_cache,
    save_discovery_mixes_cache,
)
from py_modules.integrations.cdp.client import _strip_html, is_spotify_client_running
from py_modules.integrations.cdp.discovery import _classify_discovery_kind
from py_modules.integrations.cdp.player import cdp_set_playlist_mix
from py_modules.integrations.images.proxy import _image_url, _proxy_folder_tree_images
from py_modules.integrations.spotify.client import (
    _parse_spotify_error,
    _spotify_api_request,
)


async def _get_current_user_id(plugin, token: str) -> str:
    """Return cached Spotify user ID, fetching /v1/me once per plugin session."""
    cached = getattr(plugin, "_current_user_id", "")
    if isinstance(cached, str) and cached.strip():
        return cached.strip()
    try:
        me = await _exec(_spotify_api_request, "me", token, "GET")
        uid = str((me or {}).get("id") or "").strip()
        if uid:
            plugin._current_user_id = uid
        return uid
    except Exception:
        return ""


async def get_playlists(plugin, offset: int = 0) -> dict:
    """Fetch current user's playlists."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        data = await _exec(_spotify_api_request, "me/playlists", token, "GET", {"limit": 50, "offset": offset})
        items = data.get("items", []) if data else []
        needs_uid = any(
            not p.get("collaborative") and str((p.get("owner") or {}).get("id") or "") not in ("", "spotify")
            for p in items
            if p
        )
        current_user_id = await _get_current_user_id(plugin, token) if needs_uid else ""
        playlists = []
        for p in items:
            if not p:
                continue
            images = p.get("images") or []
            owner_id = str((p.get("owner") or {}).get("id") or "")
            collaborative = bool(p.get("collaborative", False))
            if owner_id == "spotify":
                is_editable = False
            else:
                is_editable = bool(collaborative or (owner_id and current_user_id and owner_id == current_user_id))
            playlists.append(
                {
                    "id": p["id"],
                    "uri": p.get("uri") or f"spotify:playlist:{p['id']}",
                    "name": p.get("name", ""),
                    "description": p.get("description") or "",
                    "collaborative": collaborative,
                    "owner_id": owner_id,
                    "is_editable": is_editable,
                    "image_url": _image_url(images),
                    "artwork_url": _image_url(images),
                    "track_count": (p.get("items") or p.get("tracks") or {}).get("total", 0),
                }
            )
        annotate_offline_metadata(playlists)
        total = data.get("total", 0) if data else 0
        return {"ok": True, "playlists": playlists, "total": total, "offset": offset}
    except Exception as e:
        decky.logger.error("get_playlists failed: %s", e)
        return {"ok": False, "error": str(e)}


def _refresh_cached_mix_tracks(
    pid: str,
    tracks: list[dict],
    total: int | None = None,
    playlist_name: str | None = None,
    playlist_description: str | None = None,
    playlist_owner: str | None = None,
) -> None:
    """Refresh or upsert cached core mix tracks (up to 100) and URIs in discovery_mixes.json."""
    if not pid or not tracks:
        return
    try:
        disk_cache = load_discovery_mixes_cache()
        mixes = disk_cache.get("mixes")
        if not isinstance(mixes, list):
            mixes = []
            disk_cache["mixes"] = mixes
        capped = [dict(t) for t in tracks[:100] if isinstance(t, dict)]
        uris = [t["uri"] for t in capped if t.get("uri")]
        clean_name = _strip_html(playlist_name or "")
        clean_desc = _strip_html(playlist_description or "")
        owner_id = str(playlist_owner or "").strip()
        updated = False
        for m in mixes:
            if not isinstance(m, dict):
                continue
            if m.get("id") == pid or str(m.get("uri") or "").endswith(f":{pid}"):
                m["tracks"] = capped
                m["uris"] = uris
                if total:
                    m["track_count"] = total
                if clean_name:
                    m["name"] = clean_name
                if clean_desc:
                    m["subtitle"] = clean_desc
                updated = True
                break
        if not updated:
            norm_uri = f"spotify:playlist:{pid}"
            is_core = pid == "37i9dQZF1EP6YuccBxUcC1" or (
                owner_id.lower() == "spotify"
                and _classify_discovery_kind(pid, norm_uri, clean_name, owner_id, clean_desc) == "core"
            )
            if is_core:
                mixes.append(
                    {
                        "id": pid,
                        "name": clean_name or ("daylist" if pid == "37i9dQZF1EP6YuccBxUcC1" else pid),
                        "uri": norm_uri,
                        "image_url": next((t.get("image_url") for t in capped if t.get("image_url")), None),
                        "subtitle": clean_desc or "Made for you",
                        "type": "playlist",
                        "owner": "Spotify",
                        "kind": "core",
                        "tracks": capped,
                        "uris": uris,
                        "track_count": total or len(capped),
                    }
                )
                updated = True
        if updated:
            disk_cache["version"] = disk_cache.get("version") or 1
            disk_cache["updated_at"] = int(time.time())
            save_discovery_mixes_cache(disk_cache)
    except Exception as e:
        decky.logger.debug("_refresh_cached_mix_tracks failed for %s: %s", pid, e)


def _get_cached_mix_tracks(pid: str) -> list[dict]:
    """Return cached tracks for an algorithmic mix from discovery_mixes.json, or []."""
    if not pid:
        return []
    disk_cache = load_discovery_mixes_cache()
    mixes = disk_cache.get("mixes")
    if not isinstance(mixes, list):
        return []
    for m in mixes:
        if not isinstance(m, dict):
            continue
        if m.get("id") == pid or str(m.get("uri") or "").endswith(f":{pid}"):
            tracks = m.get("tracks")
            if isinstance(tracks, list) and tracks:
                return [dict(t) for t in tracks if isinstance(t, dict)]
    return []


def _get_cached_mix_meta(pid: str) -> tuple[str, str]:
    """Return (name, description) for a cached algorithmic mix matching pid, or ('', '')."""
    if not pid:
        return "", ""
    disk_cache = load_discovery_mixes_cache()
    mixes = disk_cache.get("mixes")
    if not isinstance(mixes, list):
        return "", ""
    for m in mixes:
        if not isinstance(m, dict):
            continue
        if m.get("id") == pid or str(m.get("uri") or "").endswith(f":{pid}"):
            name = str(m.get("name") or "").strip()
            desc = str(m.get("description") or m.get("subtitle") or "").strip()
            return name, desc
    return "", ""


async def get_playlist_tracks(
    plugin,
    playlist_id: str,
    offset: int = 0,
    fetch_all: bool = False,
    limit: int = 50,
) -> dict:
    """Fetch tracks belonging to a playlist."""
    if not playlist_id or not str(playlist_id).strip():
        return {"ok": False, "error": "Missing playlist_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    pid = (playlist_id or "").strip()
    if pid.startswith("spotify:playlist:"):
        pid = pid.split(":")[-1]
    try:
        tracks = []
        cur_offset = max(0, int(offset))
        req_limit = 100 if fetch_all else max(1, min(int(limit), 100))
        total = 0
        playlist_name = ""
        playlist_description = ""
        playlist_owner = ""

        while True:
            data = None
            try:
                data = await _exec(
                    _spotify_api_request,
                    f"playlists/{pid}/items",
                    token,
                    "GET",
                    {"limit": req_limit, "offset": cur_offset},
                )
            except urllib.error.HTTPError as e:
                if e.code in (400, 403, 404):
                    try:
                        data = await _exec(
                            _spotify_api_request,
                            f"playlists/{pid}/tracks",
                            token,
                            "GET",
                            {"limit": req_limit, "offset": cur_offset},
                        )
                    except Exception:
                        if cur_offset == 0:
                            data = await _exec(_spotify_api_request, f"playlists/{pid}", token, "GET")
                else:
                    raise
            except Exception:
                raise

            if not data:
                break
            if isinstance(data, dict):
                if not playlist_name and isinstance(data.get("name"), str) and data["name"].strip():
                    playlist_name = data["name"].strip()
                if (
                    not playlist_description
                    and isinstance(data.get("description"), str)
                    and data["description"].strip()
                ):
                    playlist_description = _strip_html(data["description"])
                if not playlist_owner and isinstance(data.get("owner"), dict):
                    playlist_owner = str(data["owner"].get("id") or data["owner"].get("username") or "").strip()
            items_obj = (data.get("items") if "items" in data else data.get("tracks")) if isinstance(data, dict) else []
            if isinstance(items_obj, dict):
                raw_items = items_obj.get("items", [])
                total = items_obj.get("total", len(raw_items))
            elif isinstance(items_obj, list):
                raw_items = items_obj
                total = data.get("total", len(raw_items))
            else:
                raw_items = []
                total = 0

            for item in raw_items:
                t = item.get("item") or item.get("track")
                if t is None:
                    continue
                artists = ", ".join(a["name"] for a in t.get("artists", []))
                images = t.get("album", {}).get("images") or []
                img_url = _image_url(images)
                artist_id = (t.get("artists") or [{}])[0].get("id", "")
                album_id = t.get("album", {}).get("id", "")
                added_at = str(item.get("added_at") or "")
                tracks.append(
                    {
                        "id": t.get("id"),
                        "name": t.get("name", ""),
                        "artist": artists,
                        "album": t.get("album", {}).get("name", ""),
                        "artist_id": artist_id,
                        "album_id": album_id,
                        "uri": t.get("uri", ""),
                        "duration_ms": t.get("duration_ms", 0),
                        "image_url": img_url,
                        "artwork_url": img_url,
                        "added_at": added_at,
                    }
                )
            cur_offset += len(raw_items)
            if not fetch_all or not raw_items or cur_offset >= total or len(tracks) >= 1000:
                break

        if not tracks and cur_offset == 0:
            if is_spotify_client_running(plugin):
                try:
                    cdp_res = await _exec(_cdp_get_playlist_tracks, pid, offset, fetch_all)
                    if isinstance(cdp_res, dict) and cdp_res.get("ok") and cdp_res.get("tracks"):
                        tracks = cdp_res["tracks"]
                        for ct in tracks:
                            if isinstance(ct, dict) and "added_at" not in ct:
                                ct["added_at"] = str(ct.get("addedAt") or "")
                        total = cdp_res.get("total", len(tracks))
                        if (
                            not playlist_name
                            and isinstance(cdp_res.get("playlist_name"), str)
                            and cdp_res["playlist_name"].strip()
                        ):
                            playlist_name = cdp_res["playlist_name"].strip()
                        if (
                            not playlist_description
                            and isinstance(cdp_res.get("playlist_description"), str)
                            and cdp_res["playlist_description"].strip()
                        ):
                            playlist_description = _strip_html(cdp_res["playlist_description"])
                        _refresh_cached_mix_tracks(pid, tracks, total)
                except Exception as cdp_err:
                    decky.logger.warning("get_playlist_tracks CDP fallback failed: %s", cdp_err)
            if not tracks:
                cached_tracks = _get_cached_mix_tracks(pid)
                if cached_tracks:
                    try:
                        await plugin._annotate_tracks_liked(token, cached_tracks)
                    except Exception as ex:
                        decky.logger.warning("Failed to annotate cached mix tracks liked: %s", ex)
                    cached_name, cached_desc = _get_cached_mix_meta(pid)
                    if not playlist_name and cached_name:
                        playlist_name = cached_name
                    if not playlist_description and cached_desc:
                        playlist_description = _strip_html(cached_desc)
                    resp = {
                        "ok": True,
                        "tracks": cached_tracks,
                        "total": len(cached_tracks),
                        "has_more": False,
                        "cached": True,
                    }
                    if playlist_name:
                        resp["playlist_name"] = playlist_name
                    if playlist_description:
                        resp["playlist_description"] = playlist_description
                    return resp

        try:
            await plugin._annotate_tracks_liked(token, tracks)
        except Exception as ex:
            decky.logger.warning("Failed to annotate tracks liked: %s", ex)
        if int(offset) == 0 and tracks:
            _refresh_cached_mix_tracks(
                pid,
                tracks,
                total or len(tracks),
                playlist_name=playlist_name,
                playlist_description=playlist_description,
                playlist_owner=playlist_owner,
            )
        resp = {"ok": True, "tracks": tracks, "total": total or len(tracks), "offset": offset}
        if playlist_name:
            resp["playlist_name"] = playlist_name
        if playlist_description:
            resp["playlist_description"] = playlist_description
        return resp
    except urllib.error.HTTPError as e:
        if getattr(e, "code", None) in (403, 404) and int(offset) == 0:
            if is_spotify_client_running(plugin):
                try:
                    cdp_res = await _exec(_cdp_get_playlist_tracks, pid, offset, fetch_all)
                    if isinstance(cdp_res, dict) and cdp_res.get("ok"):
                        cdp_tracks = cdp_res.get("tracks") or []
                        for ct in cdp_tracks:
                            if isinstance(ct, dict) and "added_at" not in ct:
                                ct["added_at"] = str(ct.get("addedAt") or "")
                        if cdp_tracks:
                            _refresh_cached_mix_tracks(pid, cdp_tracks, cdp_res.get("total", len(cdp_tracks)))
                        with contextlib.suppress(Exception):
                            await plugin._annotate_tracks_liked(token, cdp_tracks)
                        resp = {
                            "ok": True,
                            "tracks": cdp_tracks,
                            "total": cdp_res.get("total", len(cdp_tracks)),
                            "offset": offset,
                        }
                        cdp_name = str(cdp_res.get("playlist_name") or "").strip()
                        cdp_desc = _strip_html(cdp_res.get("playlist_description") or "")
                        if cdp_name:
                            resp["playlist_name"] = cdp_name
                        if cdp_desc:
                            resp["playlist_description"] = cdp_desc
                        return resp
                except Exception as cdp_err:
                    decky.logger.warning("get_playlist_tracks CDP %s fallback failed: %s", e.code, cdp_err)
            cached_tracks = _get_cached_mix_tracks(pid)
            if cached_tracks:
                try:
                    await plugin._annotate_tracks_liked(token, cached_tracks)
                except Exception as ex:
                    decky.logger.warning("Failed to annotate cached mix tracks liked: %s", ex)
                cached_name, cached_desc = _get_cached_mix_meta(pid)
                resp = {
                    "ok": True,
                    "tracks": cached_tracks,
                    "total": len(cached_tracks),
                    "has_more": False,
                    "cached": True,
                }
                if cached_name:
                    resp["playlist_name"] = cached_name
                if cached_desc:
                    resp["playlist_description"] = _strip_html(cached_desc)
                return resp
        decky.logger.error("get_playlist_tracks failed: %s", e)
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("get_playlist_tracks failed: %s", e)
        return {"ok": False, "error": str(e)}


async def add_track_to_playlist(plugin, playlist_id: str, track_uri: str) -> dict:
    """Add a track URI to a playlist via Spotify's /playlists/{id}/items endpoint with CDP fallback."""
    pid = (playlist_id or "").strip()
    if pid.startswith("spotify:playlist:"):
        pid = pid.split(":")[-1]
    uri = (track_uri or "").strip()
    if uri and not uri.startswith("spotify:"):
        uri = f"spotify:track:{uri}"
    if not pid or not uri:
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
    pid = (playlist_id or "").strip()
    if pid.startswith("spotify:playlist:"):
        pid = pid.split(":")[-1]
    if not pid:
        return {"ok": False, "error": "Missing playlist_id"}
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
            nested = folder.get("folders")
            if isinstance(nested, list):
                _clean_folders(nested)

    folders = settings.get("playlist_folders")
    if isinstance(folders, list):
        _clean_folders(folders)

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
    pid = _normalize_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Missing playlist_id"}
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
    pid = _normalize_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Missing playlist_id"}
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
    pid = _normalize_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Missing playlist_id"}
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
    pid = _normalize_playlist_id(playlist_id)
    uri = (track_uri or "").strip()
    if uri and not uri.startswith("spotify:"):
        uri = f"spotify:track:{uri}"
    if not pid or not uri:
        return {"ok": False, "error": "Missing playlist_id or track_uri"}
    if is_offline_or_travel_mode(plugin) and get_active_storage() is not None:
        enqueue_offline_mutation(
            "playlist_remove",
            f"playlist:{pid}:track:{uri}",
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
        item_obj["positions"] = [int(position)]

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
                    if cdp_res.get("ok"):
                        return {"ok": True, "source": "cdp"}
                    return {"ok": False, "error": cdp_res.get("error") or _parse_spotify_error(e2)}
                raise
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        return {"ok": False, "error": str(e)}
