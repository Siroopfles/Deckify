"""Discovery feed, browse categories, mixes, recommendations, and search handlers."""

import calendar
import html
import re
import time
import urllib.error
import urllib.parse
from datetime import date, timedelta

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.storage import get_active_storage
from py_modules.integrations.cdp import client as cdp_client
from py_modules.integrations.cdp.cache import (
    load_discovery_mixes_cache,
    save_discovery_mixes_cache,
)
from py_modules.integrations.cdp.client import is_spotify_client_running
from py_modules.integrations.cdp.discovery import (
    _classify_discovery_kind,
    cdp_fetch_browse_categories,
    cdp_fetch_category_playlists,
    cdp_fetch_discovery_mixes,
    cdp_search,
)
from py_modules.integrations.cdp.library import cdp_get_playlist_tracks
from py_modules.integrations.images.proxy import _image_url
from py_modules.integrations.spotify.client import (
    PRIORITY_BACKGROUND,
    SpotifyRateLimitError,
    _spotify_api_request,
    is_rate_limit_breaker_open,
)


def _get_discovery_profile_key(plugin) -> str:
    """Return active account/profile key for isolating discovery mixes cache (DOM-15)."""
    uid = str(getattr(plugin, "_current_user_id", "") or "").strip()
    if uid:
        return uid
    settings = getattr(plugin, "_settings", None)
    if isinstance(settings, dict):
        acct = str(settings.get("active_account_id") or settings.get("spotify_user_id") or "").strip()
        if acct:
            return acct
    return "default"


def _read_profile_discovery_cache(disk_cache: dict, profile_key: str) -> dict:
    """Extract only the active profile's discovery cache entry (prevents cross-profile leaks)."""
    if not isinstance(disk_cache, dict):
        return {}
    profiles = disk_cache.get("profiles")
    if isinstance(profiles, dict):
        entry = profiles.get(profile_key)
        return entry if isinstance(entry, dict) else {}
    cached_pid = str(disk_cache.get("profile_id") or "default").strip()
    if cached_pid == profile_key:
        return disk_cache
    return {}


async def _load_profile_discovery_mixes_cache(plugin) -> dict:
    profile_key = _get_discovery_profile_key(plugin)
    disk_cache = await _exec(load_discovery_mixes_cache)
    return _read_profile_discovery_cache(disk_cache if isinstance(disk_cache, dict) else {}, profile_key)


async def _save_profile_discovery_mixes_cache(plugin, entry: dict) -> None:
    profile_key = _get_discovery_profile_key(plugin)

    def _update_disk() -> None:
        existing = load_discovery_mixes_cache()
        profiles = (
            existing.get("profiles")
            if isinstance(existing, dict) and isinstance(existing.get("profiles"), dict)
            else {}
        )
        profiles = dict(profiles)
        profiles[profile_key] = dict(entry, profile_id=profile_key)
        save_discovery_mixes_cache(
            {
                "version": 2,
                "updated_at": int(time.time()),
                "profiles": profiles,
            }
        )

    await _exec(_update_disk)


async def search_spotify(
    plugin,
    query: str,
    types: str = "track,artist,album,playlist",
    limit: int = 10,
    offset: int = 0,
) -> dict:
    """Multi-entity search across tracks, artists, albums, playlists, shows, and episodes."""
    if not query or not str(query).strip():
        return {
            "ok": True,
            "tracks": [],
            "artists": [],
            "albums": [],
            "playlists": [],
            "shows": [],
            "episodes": [],
        }
    final_limit = 10 if limit <= 0 else max(1, min(int(limit), 10))
    final_offset = max(0, int(offset))

    if cdp_client.is_spotify_client_running(plugin):
        try:
            cdp_res = await _exec(cdp_search, query, types, final_limit, final_offset)
            if (
                isinstance(cdp_res, dict)
                and cdp_res.get("ok")
                and any(cdp_res.get(k) for k in ("tracks", "artists", "albums", "playlists", "shows", "episodes"))
            ):
                liked_cache = getattr(plugin, "_liked_cache", None)
                for t in cdp_res.get("tracks") or []:
                    if isinstance(t, dict) and "is_liked" not in t:
                        tid = t.get("id")
                        if isinstance(liked_cache, dict) and tid in liked_cache:
                            t["is_liked"] = bool(liked_cache[tid])
                        elif isinstance(liked_cache, (set, frozenset)) and tid in liked_cache:
                            t["is_liked"] = True
                        else:
                            t["is_liked"] = False
                return cdp_res
        except Exception as cdp_err:
            decky.logger.debug("cdp_search failed, falling back to Web API: %s", cdp_err)

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        try:
            data = await _exec(
                _spotify_api_request,
                "search",
                token,
                "GET",
                {
                    "q": query,
                    "type": types,
                    "limit": final_limit,
                    "offset": final_offset,
                },
            )
        except Exception as e:
            if "Invalid limit" in str(e) or "400" in str(e) or "403" in str(e):
                data = await _exec(
                    _spotify_api_request,
                    "search",
                    token,
                    "GET",
                    {
                        "q": query,
                        "type": types,
                        "limit": min(final_limit, 10),
                        "offset": final_offset,
                    },
                )
            else:
                raise
        if not data:
            return {
                "ok": True,
                "tracks": [],
                "artists": [],
                "albums": [],
                "playlists": [],
                "shows": [],
                "episodes": [],
            }
        tracks = []
        for t in (data.get("tracks") or {}).get("items") or []:
            if not t or not isinstance(t, dict):
                continue
            artists = ", ".join(a["name"] for a in t.get("artists", []) if isinstance(a, dict) and a.get("name"))
            images = (t.get("album") or {}).get("images") or []
            artist_id = ((t.get("artists") or [{}])[0] or {}).get("id", "")
            album_id = (t.get("album") or {}).get("id", "")
            tracks.append(
                {
                    "id": t.get("id"),
                    "name": t.get("name", ""),
                    "artist": artists,
                    "album": (t.get("album") or {}).get("name", ""),
                    "artist_id": artist_id,
                    "album_id": album_id,
                    "uri": t.get("uri", ""),
                    "duration_ms": t.get("duration_ms", 0),
                    "image_url": _image_url(images),
                    "artwork_url": _image_url(images),
                }
            )
        await plugin._annotate_tracks_liked(token, tracks)
        artists_out = []
        for a in (data.get("artists") or {}).get("items") or []:
            if not a or not isinstance(a, dict):
                continue
            images = a.get("images") or []
            raw_img = (
                images[0].get("url") if images and isinstance(images, list) and isinstance(images[0], dict) else None
            )
            a_id = a.get("id", "")
            artists_out.append(
                {
                    "id": a_id,
                    "name": a.get("name", ""),
                    "uri": a.get("uri", f"spotify:artist:{a_id}"),
                    "image_url": _image_url(images) or raw_img,
                }
            )
        albums_out = []
        for a in (data.get("albums") or {}).get("items") or []:
            if not a or not isinstance(a, dict):
                continue
            images = a.get("images") or []
            ar = ", ".join(x["name"] for x in a.get("artists", []) if isinstance(x, dict) and x.get("name"))
            albums_out.append(
                {
                    "id": a.get("id"),
                    "name": a.get("name", ""),
                    "artist": ar,
                    "image_url": _image_url(images),
                    "artwork_url": _image_url(images),
                    "track_count": a.get("total_tracks", 0),
                    "uri": a.get("uri", ""),
                }
            )
        playlists_out = []
        for p in (data.get("playlists") or {}).get("items") or []:
            if not p or not isinstance(p, dict):
                continue
            images = p.get("images") or []
            p_id = p.get("id", "")
            playlists_out.append(
                {
                    "id": p_id,
                    "name": p.get("name", ""),
                    "uri": p.get("uri") or f"spotify:playlist:{p_id}",
                    "image_url": _image_url(images),
                    "artwork_url": _image_url(images),
                    "track_count": (p.get("items") or p.get("tracks") or {}).get("total", 0),
                    "owner_id": (p.get("owner") or {}).get("id", ""),
                }
            )
        shows_out = []
        for s in (data.get("shows") or {}).get("items") or []:
            if not s or not isinstance(s, dict):
                continue
            images = s.get("images") or []
            s_id = s.get("id", "")
            shows_out.append(
                {
                    "id": s_id,
                    "name": s.get("name", ""),
                    "publisher": s.get("publisher", ""),
                    "image_url": _image_url(images),
                    "total_episodes": int(s.get("total_episodes") or 0),
                    "uri": s.get("uri") or (f"spotify:show:{s_id}" if s_id else ""),
                }
            )
        episodes_out = []
        for ep in (data.get("episodes") or {}).get("items") or []:
            if not ep or not isinstance(ep, dict):
                continue
            resume_point = ep.get("resume_point") or {}
            if not isinstance(resume_point, dict):
                resume_point = {}
            show_obj = ep.get("show") or {}
            if not isinstance(show_obj, dict):
                show_obj = {}
            images = ep.get("images") or show_obj.get("images") or []
            img_url = _image_url(images)
            episodes_out.append(
                {
                    "id": ep.get("id"),
                    "name": ep.get("name", ""),
                    "show_name": show_obj.get("name", ""),
                    "uri": ep.get("uri", ""),
                    "duration_ms": int(ep.get("duration_ms") or 0),
                    "release_date": ep.get("release_date", ""),
                    "image_url": img_url,
                    "artwork_url": img_url,
                    "resume_position_ms": int(resume_point.get("resume_position_ms") or 0),
                    "fully_played": bool(resume_point.get("fully_played", False)),
                }
            )
        return {
            "ok": True,
            "tracks": tracks,
            "artists": artists_out,
            "albums": albums_out,
            "playlists": playlists_out,
            "shows": shows_out,
            "episodes": episodes_out,
        }
    except SpotifyRateLimitError as e:
        decky.logger.debug("search_spotify skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("search_spotify failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_track_recommendations(plugin, seed_track_id: str, limit: int = 25) -> dict:
    """Fetch track recommendations based on a seed track."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    clean_seed = (seed_track_id or "").strip()
    if clean_seed.startswith("spotify:track:"):
        clean_seed = clean_seed.split(":")[-1]
    try:
        data = await _exec(
            _spotify_api_request,
            "recommendations",
            token,
            "GET",
            {"seed_tracks": clean_seed, "limit": min(100, max(1, limit))},
        )
        items = data.get("tracks", []) if data else []
        tracks = []
        for t in items:
            artists = ", ".join(a["name"] for a in t.get("artists", []))
            images = t.get("album", {}).get("images") or []
            img_url = _image_url(images)
            tracks.append(
                {
                    "id": t.get("id"),
                    "name": t.get("name", ""),
                    "artist": artists,
                    "album": t.get("album", {}).get("name", ""),
                    "uri": t.get("uri", ""),
                    "duration_ms": t.get("duration_ms", 0),
                    "image_url": img_url,
                    "artwork_url": img_url,
                }
            )
        await plugin._annotate_tracks_liked(token, tracks)
        return {"ok": True, "tracks": tracks}
    except Exception as e:
        decky.logger.error("get_track_recommendations failed: %s", e)
        return {"ok": False, "error": str(e)}


from py_modules.domains.library.discovery_mixes import (
    _DISCOVERY_CACHE,
    _STATIC_TTL_SECONDS,
    _TOP_TTL_SECONDS,
    _VALID_DISCOVERY_RANGES,
    _clear_discovery_cache,
    _fetch_made_for_you_section,
    _format_discovery_album,
    _format_discovery_artist,
    _format_discovery_playlist,
    _format_discovery_track,
    _mix_sort_key,
    _partition_discovery_mixes,
    _search_missing_core_mixes,
    _sort_algorithmic_mixes,
    _strip_html,
)
from py_modules.domains.library.discovery_releases import (
    _BROWSE_CAT_ID_RE,
    _BROWSE_JUNK_IDS,
    _NEW_DROPS_DEFAULT_TTL_S,
    _NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN,
    _fetch_new_releases_section,
    _fetch_top_artists_section,
    _fetch_top_tracks_section,
    _is_within_last_n_days,
    get_browse_category_playlists,
    get_discovery_feed,
    get_new_drops,
    get_new_drops_status,
    get_search_browse_categories,
    refresh_new_drops,
)

__all__ = [
    "_BROWSE_CAT_ID_RE",
    "_BROWSE_JUNK_IDS",
    "_DISCOVERY_CACHE",
    "_NEW_DROPS_DEFAULT_TTL_S",
    "_NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN",
    "_STATIC_TTL_SECONDS",
    "_TOP_TTL_SECONDS",
    "_VALID_DISCOVERY_RANGES",
    "_clear_discovery_cache",
    "_fetch_made_for_you_section",
    "_fetch_new_releases_section",
    "_fetch_top_artists_section",
    "_fetch_top_tracks_section",
    "_format_discovery_album",
    "_format_discovery_artist",
    "_format_discovery_playlist",
    "_format_discovery_track",
    "_get_discovery_profile_key",
    "_is_within_last_n_days",
    "_load_profile_discovery_mixes_cache",
    "_mix_sort_key",
    "_partition_discovery_mixes",
    "_read_profile_discovery_cache",
    "_save_profile_discovery_mixes_cache",
    "_search_missing_core_mixes",
    "_sort_algorithmic_mixes",
    "_strip_html",
    "get_browse_category_playlists",
    "get_discovery_feed",
    "get_new_drops",
    "get_new_drops_status",
    "get_search_browse_categories",
    "get_track_recommendations",
    "refresh_new_drops",
    "search_spotify",
]
