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


def _resolve_discovery_profile_key(plugin=None) -> str:
    """Resolve active profile key for discovery_mixes.json v2 isolation."""
    if plugin is not None:
        from py_modules.domains.library.discovery import _get_discovery_profile_key

        return _get_discovery_profile_key(plugin)
    return "default"


def _read_profile_mixes(disk_cache: dict, profile_key: str) -> list:
    """Extract profile-scoped mixes list from v2 (or matching v1) discovery_mixes.json."""
    from py_modules.domains.library.discovery import _read_profile_discovery_cache

    entry = _read_profile_discovery_cache(disk_cache if isinstance(disk_cache, dict) else {}, profile_key)
    mixes = entry.get("mixes")
    return mixes if isinstance(mixes, list) else []


def _refresh_cached_mix_tracks(
    pid: str,
    tracks: list[dict],
    total: int | None = None,
    playlist_name: str | None = None,
    playlist_description: str | None = None,
    playlist_owner: str | None = None,
    plugin=None,
) -> None:
    """Refresh or upsert cached core mix tracks (up to 100) and URIs in discovery_mixes.json (v2 per-profile)."""
    if not pid or not tracks:
        return
    try:
        from py_modules.domains.library.discovery import (
            _DISCOVERY_CACHE_IO_LOCK,
            _read_profile_discovery_cache,
        )

        profile_key = _resolve_discovery_profile_key(plugin)
        with _DISCOVERY_CACHE_IO_LOCK:
            disk_cache = load_discovery_mixes_cache()
            if not isinstance(disk_cache, dict):
                disk_cache = {}
            profiles = (
                dict(disk_cache["profiles"])
                if isinstance(disk_cache.get("profiles"), dict)
                else {}
            )
            profile_entry = dict(_read_profile_discovery_cache(disk_cache, profile_key))
            raw_mixes = profile_entry.get("mixes")
            mixes = [dict(m) for m in raw_mixes if isinstance(m, dict)] if isinstance(raw_mixes, list) else []
            capped = [dict(t) for t in tracks[:100] if isinstance(t, dict)]
            uris = [t["uri"] for t in capped if t.get("uri")]
            clean_name = _strip_html(playlist_name or "")
            clean_desc = _strip_html(playlist_description or "")
            owner_id = str(playlist_owner or "").strip()
            updated = False
            for m in mixes:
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
                profile_entry["mixes"] = mixes
                profile_entry["profile_id"] = profile_key
                profiles[profile_key] = profile_entry
                save_discovery_mixes_cache(
                    {
                        "version": 2,
                        "updated_at": int(time.time()),
                        "profiles": profiles,
                    }
                )
    except Exception as e:
        decky.logger.debug("_refresh_cached_mix_tracks failed for %s: %s", pid, e)


def _get_cached_mix_tracks(pid: str, plugin=None) -> list[dict]:
    """Return cached tracks for an algorithmic mix from discovery_mixes.json (v2 per-profile), or []."""
    if not pid:
        return []
    profile_key = _resolve_discovery_profile_key(plugin)
    disk_cache = load_discovery_mixes_cache()
    mixes = _read_profile_mixes(disk_cache, profile_key)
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


def _get_cached_mix_meta(pid: str, plugin=None) -> tuple[str, str]:
    """Return (name, description) for a cached algorithmic mix matching pid, or ('', '')."""
    if not pid:
        return "", ""
    profile_key = _resolve_discovery_profile_key(plugin)
    disk_cache = load_discovery_mixes_cache()
    mixes = _read_profile_mixes(disk_cache, profile_key)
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
                        _refresh_cached_mix_tracks(pid, tracks, total, plugin=plugin)
                except Exception as cdp_err:
                    decky.logger.warning("get_playlist_tracks CDP fallback failed: %s", cdp_err)
            if not tracks:
                cached_tracks = _get_cached_mix_tracks(pid, plugin=plugin)
                if cached_tracks:
                    try:
                        await plugin._annotate_tracks_liked(token, cached_tracks)
                    except Exception as ex:
                        decky.logger.warning("Failed to annotate cached mix tracks liked: %s", ex)
                    cached_name, cached_desc = _get_cached_mix_meta(pid, plugin=plugin)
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
                plugin=plugin,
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
                            _refresh_cached_mix_tracks(
                                pid,
                                cdp_tracks,
                                cdp_res.get("total", len(cdp_tracks)),
                                plugin=plugin,
                            )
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
            cached_tracks = _get_cached_mix_tracks(pid, plugin=plugin)
            if cached_tracks:
                try:
                    await plugin._annotate_tracks_liked(token, cached_tracks)
                except Exception as ex:
                    decky.logger.warning("Failed to annotate cached mix tracks liked: %s", ex)
                cached_name, cached_desc = _get_cached_mix_meta(pid, plugin=plugin)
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


from py_modules.domains.library.playlists_cleaner import (
    _CLEANER_BATCH_LIMIT,
    _FUZZY_DURATION_TOLERANCE_MS,
    _UNDO_ID_RE,
    _normalize_fuzzy_text,
    _resolve_storage,
    clean_playlist_tracks,
    scan_playlist_issues,
    smart_shuffle_playlist,
    undo_playlist_clean,
)
from py_modules.domains.library.playlists_crud import (
    _cleanup_deleted_playlist_refs,
    _normalize_playlist_id,
    add_track_to_playlist,
    create_playlist,
    delete_playlist,
    get_playlist_folders,
    manage_playlist_folder,
    remove_track_from_playlist,
    reorder_playlist_tracks,
    set_native_playlist_mix,
    sync_native_spotify_folders,
    update_playlist_details,
)

__all__ = [
    "_CLEANER_BATCH_LIMIT",
    "_FUZZY_DURATION_TOLERANCE_MS",
    "_PLAYLIST_ID_RE",
    "_UNDO_ID_RE",
    "_cleanup_deleted_playlist_refs",
    "_get_cached_mix_meta",
    "_get_cached_mix_tracks",
    "_get_current_user_id",
    "_normalize_fuzzy_text",
    "_normalize_playlist_id",
    "_refresh_cached_mix_tracks",
    "_resolve_storage",
    "_validate_playlist_id",
    "add_track_to_playlist",
    "clean_playlist_tracks",
    "create_playlist",
    "delete_playlist",
    "get_playlist_folders",
    "get_playlist_tracks",
    "get_playlists",
    "manage_playlist_folder",
    "remove_track_from_playlist",
    "reorder_playlist_tracks",
    "scan_playlist_issues",
    "set_native_playlist_mix",
    "smart_shuffle_playlist",
    "sync_native_spotify_folders",
    "undo_playlist_clean",
    "update_playlist_details",
]
