"""Playlist CRUD, track management, mixes, and folder hierarchy handlers."""

import contextlib
import random
import re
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
    SpotifyRateLimitError,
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


_PLAYLIST_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _validate_playlist_id(raw_id: object) -> str | None:
    """Extract and strictly validate a Spotify playlist ID (DOM-14)."""
    if not isinstance(raw_id, str):
        return None
    pid = raw_id.strip()
    if pid.startswith("spotify:playlist:"):
        pid = pid.split(":", 2)[2].strip()
    if not pid or ".." in pid or not _PLAYLIST_ID_RE.match(pid):
        return None
    return pid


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
    pid = _validate_playlist_id(playlist_id)
    if not pid:
        return {"ok": False, "error": "Invalid playlist_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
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
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_playlist_tracks skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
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
            nested = folder.get("subfolders")
            if isinstance(nested, list):
                _clean_folders(nested)
            legacy_nested = folder.get("folders")
            if isinstance(legacy_nested, list):
                _clean_folders(legacy_nested)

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


# ---------------------------------------------------------------------------
# Phase 41: Playlist Cleaner (LIB-01) & Smart Shuffle (LIB-04)
# ---------------------------------------------------------------------------

_PLAYLIST_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_UNDO_ID_RE = re.compile(r"^[A-Fa-f0-9]{8,32}$")
_CLEANER_BATCH_LIMIT = 100
_FUZZY_DURATION_TOLERANCE_MS = 2000


def _normalize_fuzzy_text(value: str) -> str:
    """Lowercase and strip punctuation/extra whitespace for fuzzy duplicate matching."""
    return re.sub(r"[^a-z0-9]+", " ", str(value or "").lower()).strip()


def _resolve_storage(plugin):
    return get_active_storage() or getattr(plugin, "_storage", None)


async def scan_playlist_issues(
    plugin,
    playlist_id: str,
    fuzzy: bool = False,
    keep_policy: str = "oldest",
) -> dict:
    """Scan a playlist for exact/fuzzy duplicates and dead/unplayable/local tracks."""
    pid = _normalize_playlist_id(playlist_id)
    if not _PLAYLIST_ID_RE.match(pid):
        return {"ok": False, "error": "Invalid playlist_id"}
    policy = str(keep_policy or "oldest").strip().lower()
    if policy not in ("oldest", "newest"):
        policy = "oldest"

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    try:
        cur_offset = 0
        req_limit = _CLEANER_BATCH_LIMIT
        snapshot_id = ""
        try:
            meta = await _exec(
                _spotify_api_request,
                f"playlists/{pid}",
                token,
                "GET",
                {"fields": "snapshot_id"},
            )
            if isinstance(meta, dict) and meta.get("snapshot_id"):
                snapshot_id = str(meta["snapshot_id"])
        except Exception as meta_exc:
            decky.logger.warning("scan_playlist_issues(%s): snapshot_id fetch failed: %s", pid, meta_exc)
        total_scanned = 0
        dead_tracks: list[dict] = []
        playable_entries: list[dict] = []
        use_legacy_tracks = False

        while True:
            endpoint = f"playlists/{pid}/tracks" if use_legacy_tracks else f"playlists/{pid}/items"
            try:
                data = await _exec(
                    _spotify_api_request,
                    endpoint,
                    token,
                    "GET",
                    {"limit": req_limit, "offset": cur_offset, "market": "from_token"},
                )
            except urllib.error.HTTPError as e:
                if not use_legacy_tracks and e.code in (400, 403, 404):
                    use_legacy_tracks = True
                    data = await _exec(
                        _spotify_api_request,
                        f"playlists/{pid}/tracks",
                        token,
                        "GET",
                        {"limit": req_limit, "offset": cur_offset, "market": "from_token"},
                    )
                else:
                    raise

            if not isinstance(data, dict):
                break
            if not snapshot_id and data.get("snapshot_id"):
                snapshot_id = str(data.get("snapshot_id") or "")

            items_obj = data.get("items") if "items" in data else data.get("tracks")
            if isinstance(items_obj, dict):
                raw_items = items_obj.get("items") or []
                total = int(items_obj.get("total", len(raw_items)) or 0)
            elif isinstance(items_obj, list):
                raw_items = items_obj
                total = int(data.get("total", len(raw_items)) or 0)
            else:
                raw_items = []
                total = 0

            for idx, item in enumerate(raw_items):
                position = cur_offset + idx
                total_scanned += 1
                if not isinstance(item, dict):
                    dead_tracks.append(
                        {
                            "id": None,
                            "uri": "",
                            "name": "Unavailable track",
                            "artist": "",
                            "duration_ms": 0,
                            "position": position,
                            "reason": "missing",
                            "is_local": False,
                            "is_playable": False,
                            "selected": False,
                        }
                    )
                    continue

                t = item.get("item") if item.get("item") is not None else item.get("track")
                item_is_local = bool(item.get("is_local", False))
                if not isinstance(t, dict):
                    dead_tracks.append(
                        {
                            "id": None,
                            "uri": "",
                            "name": "Unavailable track",
                            "artist": "",
                            "duration_ms": 0,
                            "position": position,
                            "reason": "missing",
                            "is_local": item_is_local,
                            "is_playable": False,
                            "selected": False,
                        }
                    )
                    continue

                uri = str(t.get("uri") or "")
                tid = t.get("id")
                name = str(t.get("name") or "")
                artists = ", ".join(a.get("name", "") for a in (t.get("artists") or []) if isinstance(a, dict))
                duration_ms = int(t.get("duration_ms") or 0)
                is_local = item_is_local or bool(t.get("is_local", False)) or uri.startswith("spotify:local:")
                is_playable = t.get("is_playable")
                restrictions = t.get("restrictions") if isinstance(t.get("restrictions"), dict) else {}
                restriction_reason = str(restrictions.get("reason") or "").lower()

                entry = {
                    "id": tid,
                    "uri": uri,
                    "name": name,
                    "artist": artists,
                    "duration_ms": duration_ms,
                    "position": position,
                    "is_local": is_local,
                    "is_playable": is_playable,
                }

                if is_local:
                    dead_tracks.append({**entry, "reason": "local", "selected": False})
                elif restriction_reason == "market" or (is_playable is False and restriction_reason == "region"):
                    dead_tracks.append({**entry, "reason": "region_locked", "selected": False})
                elif is_playable is False:
                    dead_tracks.append({**entry, "reason": "unplayable", "selected": False})
                else:
                    playable_entries.append(entry)

            cur_offset += len(raw_items)
            if not raw_items or cur_offset >= total:
                break

        # Detect exact URI/ID duplicates
        flagged_positions: dict[int, dict] = {}
        exact_groups: dict[str, list[dict]] = {}
        for entry in playable_entries:
            exact_key = entry["uri"] or (f"id:{entry['id']}" if entry["id"] else "")
            if not exact_key:
                continue
            exact_groups.setdefault(exact_key, []).append(entry)

        kept_entries: list[dict] = []
        for group in exact_groups.values():
            ordered = sorted(group, key=lambda e: e["position"])
            keeper = ordered[-1] if policy == "newest" else ordered[0]
            kept_entries.append(keeper)
            for item in ordered:
                if item["position"] != keeper["position"]:
                    flagged_positions[item["position"]] = {
                        **item,
                        "keep_position": keeper["position"],
                        "match_type": "exact",
                        "selected": True,
                    }

        # Optional fuzzy duplicate matching (same normalized title + artist + duration ±2s)
        if fuzzy:
            fuzzy_buckets: dict[tuple[str, str], list[dict]] = {}
            for entry in kept_entries:
                n_title = _normalize_fuzzy_text(entry["name"])
                n_artist = _normalize_fuzzy_text(entry["artist"])
                if not n_title or not n_artist:
                    continue
                fuzzy_buckets.setdefault((n_title, n_artist), []).append(entry)

            for bucket in fuzzy_buckets.values():
                if len(bucket) < 2:
                    continue
                ordered = sorted(bucket, key=lambda e: e["position"])
                if policy == "newest":
                    ordered = list(reversed(ordered))
                clusters: list[list[dict]] = []
                for entry in ordered:
                    placed = False
                    for cluster in clusters:
                        rep = cluster[0]
                        if abs(entry["duration_ms"] - rep["duration_ms"]) <= _FUZZY_DURATION_TOLERANCE_MS:
                            cluster.append(entry)
                            placed = True
                            break
                    if not placed:
                        clusters.append([entry])
                for cluster in clusters:
                    if len(cluster) < 2:
                        continue
                    keeper = cluster[0]
                    for dup in cluster[1:]:
                        flagged_positions[dup["position"]] = {
                            **dup,
                            "keep_position": keeper["position"],
                            "match_type": "fuzzy",
                            "selected": True,
                        }

        duplicates = sorted(flagged_positions.values(), key=lambda e: e["position"])
        return {
            "ok": True,
            "playlist_id": pid,
            "snapshot_id": snapshot_id,
            "duplicates": duplicates,
            "dead_tracks": dead_tracks,
            "total_scanned": total_scanned,
        }
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("scan_playlist_issues(%s) failed: %s", pid, e)
        return {"ok": False, "error": str(e)}


async def clean_playlist_tracks(
    plugin,
    playlist_id: str,
    items_to_remove: list[dict],
    snapshot_id: str = "",
) -> dict:
    """Batch-remove selected duplicate/dead items from a playlist (<=100/req) with SQLite undo snapshot."""
    pid = _normalize_playlist_id(playlist_id)
    if not _PLAYLIST_ID_RE.match(pid):
        return {"ok": False, "error": "Invalid playlist_id"}

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    removable: list[dict] = []
    seen_keys: set[tuple[str, int]] = set()
    for raw in items_to_remove or []:
        if not isinstance(raw, dict):
            continue
        uri = str(raw.get("uri") or "").strip()
        if not uri or raw.get("is_local") or uri.startswith("spotify:local:"):
            continue
        pos_val = raw.get("position")
        # Spotify deletes every occurrence of a URI when positions is omitted: require a valid position.
        if isinstance(pos_val, bool) or not isinstance(pos_val, int) or pos_val < 0:
            continue
        key = (uri, pos_val)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        removable.append({"uri": uri, "position": pos_val})

    current_snapshot_id = str(snapshot_id or "")
    if not removable:
        return {
            "ok": True,
            "undo_id": "",
            "removed_count": 0,
            "snapshot_id": current_snapshot_id,
        }

    # Sort descending by position so earlier deletions do not shift later indices.
    removable.sort(key=lambda item: item["position"], reverse=True)

    # Persist the undo snapshot BEFORE any destructive DELETE so it survives mid-batch failures.
    undo_id = ""
    storage = _resolve_storage(plugin)
    if storage is not None and hasattr(storage, "save_cleaner_snapshot"):
        try:
            undo_id = storage.save_cleaner_snapshot(
                pid,
                removable,
                snapshot_id=current_snapshot_id,
            )
        except Exception as snap_exc:
            decky.logger.error("clean_playlist_tracks(%s): snapshot save failed: %s", pid, snap_exc)
            return {"ok": False, "error": "Could not save undo snapshot; nothing was removed"}

    removed_so_far = 0
    try:
        use_legacy_tracks = False
        for idx in range(0, len(removable), _CLEANER_BATCH_LIMIT):
            batch = removable[idx : idx + _CLEANER_BATCH_LIMIT]
            payload_items = []
            for entry in batch:
                item_obj: dict = {"uri": entry["uri"]}
                if "position" in entry:
                    item_obj["positions"] = [entry["position"]]
                payload_items.append(item_obj)

            body: dict = {"tracks" if use_legacy_tracks else "items": payload_items}
            if current_snapshot_id:
                body["snapshot_id"] = current_snapshot_id

            try:
                res = await _exec(
                    _spotify_api_request,
                    f"playlists/{pid}/{'tracks' if use_legacy_tracks else 'items'}",
                    token,
                    "DELETE",
                    None,
                    body,
                )
            except urllib.error.HTTPError as e:
                if not use_legacy_tracks and e.code in (400, 403, 404):
                    use_legacy_tracks = True
                    fallback_body: dict = {"tracks": payload_items}
                    if current_snapshot_id:
                        fallback_body["snapshot_id"] = current_snapshot_id
                    res = await _exec(
                        _spotify_api_request,
                        f"playlists/{pid}/tracks",
                        token,
                        "DELETE",
                        None,
                        fallback_body,
                    )
                else:
                    raise

            if isinstance(res, dict) and res.get("snapshot_id"):
                current_snapshot_id = str(res["snapshot_id"])
            removed_so_far += len(batch)

        return {
            "ok": True,
            "undo_id": undo_id,
            "removed_count": len(removable),
            "snapshot_id": current_snapshot_id,
        }
    except urllib.error.HTTPError as e:
        if (
            undo_id
            and removed_so_far > 0
            and storage is not None
            and hasattr(storage, "update_cleaner_snapshot_items")
        ):
            try:
                storage.update_cleaner_snapshot_items(
                    undo_id,
                    removable[:removed_so_far],
                    snapshot_id=current_snapshot_id,
                )
            except Exception as trim_exc:
                decky.logger.warning(
                    "clean_playlist_tracks(%s): failed to trim undo snapshot %s: %s",
                    pid,
                    undo_id,
                    trim_exc,
                )
        return {
            "ok": False,
            "error": _parse_spotify_error(e),
            "undo_id": undo_id,
            "partial": removed_so_far > 0,
            "removed_count": removed_so_far,
        }
    except Exception as e:
        if (
            undo_id
            and removed_so_far > 0
            and storage is not None
            and hasattr(storage, "update_cleaner_snapshot_items")
        ):
            try:
                storage.update_cleaner_snapshot_items(
                    undo_id,
                    removable[:removed_so_far],
                    snapshot_id=current_snapshot_id,
                )
            except Exception as trim_exc:
                decky.logger.warning(
                    "clean_playlist_tracks(%s): failed to trim undo snapshot %s: %s",
                    pid,
                    undo_id,
                    trim_exc,
                )
        decky.logger.error("clean_playlist_tracks(%s) failed: %s", pid, e)
        return {
            "ok": False,
            "error": str(e),
            "undo_id": undo_id,
            "partial": removed_so_far > 0,
            "removed_count": removed_so_far,
        }


async def undo_playlist_clean(plugin, undo_id: str) -> dict:
    """Restore items removed by clean_playlist_tracks exactly once using its SQLite snapshot."""
    clean_undo_id = str(undo_id or "").strip()
    if not _UNDO_ID_RE.match(clean_undo_id):
        return {"ok": False, "error": "Invalid undo_id"}

    storage = _resolve_storage(plugin)
    if storage is None:
        return {"ok": False, "error": "Storage unavailable"}

    snapshot = storage.get_cleaner_snapshot(clean_undo_id)
    if not snapshot:
        return {"ok": False, "error": "Undo snapshot not found"}
    if snapshot.get("restored"):
        return {"ok": False, "error": "Undo snapshot already restored"}

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    pid = _normalize_playlist_id(snapshot.get("playlist_id", ""))
    # Snapshot was saved in descending position order; restore in ascending order.
    restorable = [
        item
        for item in (snapshot.get("removed_items") or [])
        if isinstance(item, dict) and str(item.get("uri") or "").strip()
    ]
    restorable.sort(
        key=lambda item: item.get("position")
        if isinstance(item.get("position"), int) and not isinstance(item.get("position"), bool)
        else 1 << 60
    )
    uris = [str(item.get("uri") or "").strip() for item in restorable]
    if not pid or not uris:
        storage.mark_cleaner_snapshot_restored(clean_undo_id)
        return {"ok": True, "restored_count": 0, "playlist_id": pid, "snapshot_id": ""}

    try:
        use_legacy_tracks = False
        current_snapshot_id = ""
        for idx in range(0, len(uris), _CLEANER_BATCH_LIMIT):
            chunk = uris[idx : idx + _CLEANER_BATCH_LIMIT]
            endpoint = f"playlists/{pid}/{'tracks' if use_legacy_tracks else 'items'}"
            try:
                res = await _exec(
                    _spotify_api_request,
                    endpoint,
                    token,
                    "POST",
                    None,
                    {"uris": chunk},
                )
            except urllib.error.HTTPError as e:
                if not use_legacy_tracks and e.code in (400, 403, 404):
                    use_legacy_tracks = True
                    res = await _exec(
                        _spotify_api_request,
                        f"playlists/{pid}/tracks",
                        token,
                        "POST",
                        None,
                        {"uris": chunk},
                    )
                else:
                    raise
            if isinstance(res, dict) and res.get("snapshot_id"):
                current_snapshot_id = str(res["snapshot_id"])

        # Only mark restored after every POST succeeded so failures stay retryable.
        if not storage.mark_cleaner_snapshot_restored(clean_undo_id):
            return {"ok": False, "error": "Undo snapshot already restored"}

        return {
            "ok": True,
            "restored_count": len(uris),
            "playlist_id": pid,
            "snapshot_id": current_snapshot_id,
        }
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("undo_playlist_clean(%s) failed: %s", clean_undo_id, e)
        return {"ok": False, "error": str(e)}


async def smart_shuffle_playlist(
    plugin,
    playlist_id: str,
    track_uris: list[str] | None = None,
    window_s: int = 86400,
    play: bool = False,
) -> dict:
    """Shuffle playlist tracks excluding tracks played by the active profile within window_s."""
    pid = _normalize_playlist_id(playlist_id)
    if track_uris is None:
        if not pid:
            return {"ok": False, "error": "Missing playlist_id"}
        res = await get_playlist_tracks(plugin, pid, offset=0, fetch_all=True)
        if not res.get("ok"):
            return {"ok": False, "error": res.get("error") or "Failed to load playlist tracks"}
        uris = [
            str(t.get("uri") or "").strip()
            for t in (res.get("tracks") or [])
            if isinstance(t, dict) and str(t.get("uri") or "").strip()
        ]
    else:
        uris = [str(u).strip() for u in track_uris if str(u or "").strip()]

    # Skip local URIs that Spotify Connect cannot queue via Web API
    uris = [u for u in uris if not u.startswith("spotify:local:")]
    if not uris:
        return {
            "ok": True,
            "uris": [],
            "total_count": 0,
            "fresh_count": 0,
            "replayed_count": 0,
            "used_fallback": False,
        }

    recent_map: dict[str, float] = {}
    storage = _resolve_storage(plugin)
    if storage is not None and hasattr(storage, "get_recent_play_history"):
        recent_map = storage.get_recent_play_history(uris, window_s=window_s)

    fresh: list[str] = []
    recent: list[tuple[float, str]] = []
    for uri in uris:
        if uri in recent_map:
            recent.append((float(recent_map[uri]), uri))
        else:
            fresh.append(uri)

    random.shuffle(fresh)  # nosec B311 - non-cryptographic playlist shuffle
    recent.sort(key=lambda pair: pair[0])
    recent_uris = [uri for _, uri in recent]
    ordered = fresh + recent_uris

    if play and ordered:
        token = await plugin._ensure_token()
        if not token:
            return {"ok": False, "error": "Not authenticated"}
        try:
            await _exec(
                _spotify_api_request,
                "me/player/play",
                token,
                "PUT",
                None,
                {"uris": ordered[:100]},
            )
        except urllib.error.HTTPError as e:
            return {"ok": False, "error": _parse_spotify_error(e)}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    return {
        "ok": True,
        "uris": ordered[:100],
        "total_count": len(ordered),
        "fresh_count": len(fresh),
        "replayed_count": len(recent_uris),
        "used_fallback": len(fresh) == 0,
    }
