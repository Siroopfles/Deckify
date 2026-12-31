"""Library catalog handlers: liked tracks, albums, artists, recently played, and images."""

import asyncio
import base64
import re
import urllib.error
import urllib.parse

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.domains.audio.engine import _cdp_get_liked_tracks
from py_modules.domains.library.offline import annotate_offline_metadata
from py_modules.integrations.images.proxy import _fetch_spotify_image, _image_url
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _parse_spotify_error,
    _spotify_api_request,
)

_SPOTIFY_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _validate_spotify_id(raw_id: object) -> str | None:
    """Validate a Spotify resource ID strictly to prevent URL path injection (DOM-14)."""
    if not isinstance(raw_id, str):
        return None
    cleaned = raw_id.strip()
    if not cleaned or ".." in cleaned or not _SPOTIFY_ID_RE.match(cleaned):
        return None
    return cleaned


async def get_liked_tracks(plugin, offset: int = 0, fetch_all: bool = True) -> dict:
    """Fetch saved tracks (Liked Songs)."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        tracks = []
        cur_offset = offset
        total = 0
        while True:
            data = await _exec(
                _spotify_api_request, "me/tracks", token, "GET",
                {"limit": 50, "offset": cur_offset},
            )
            items = data.get("items", []) if data else []
            total = data.get("total", 0) if data else 0
            for item in items:
                t = item.get("track")
                if t is None:
                    continue
                artists = ", ".join(a["name"] for a in t.get("artists", []))
                images = t.get("album", {}).get("images") or []
                img_url = _image_url(images)
                artist_id = (t.get("artists") or [{}])[0].get("id", "")
                album_id = t.get("album", {}).get("id", "")
                tracks.append({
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
                    "is_liked": True,
                })
            cur_offset += len(items)
            if not fetch_all or not items or len(tracks) >= total or len(tracks) >= 1000:
                break
        return {"ok": True, "tracks": tracks, "total": total, "offset": offset}
    except urllib.error.HTTPError as e:
        if getattr(e, "code", None) == 403:
            is_spotify_client = (
                plugin._settings.get("audio_backend") == "spotify_client"
                and bool(
                    getattr(plugin, "_spotify_client_process", None)
                    and plugin._spotify_client_process.poll() is None
                )
            )
            if is_spotify_client:
                try:
                    cdp_res = await _exec(_cdp_get_liked_tracks, offset, fetch_all)
                    if isinstance(cdp_res, dict) and cdp_res.get("ok"):
                        return cdp_res
                except Exception as cdp_err:
                    decky.logger.warning("get_liked_tracks CDP fallback failed: %s", cdp_err)
        return {"ok": False, "error": _parse_spotify_error(e)}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_liked_tracks skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_liked_tracks failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_saved_albums(plugin, offset: int = 0) -> dict:
    """Fetch saved albums from user library."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        data = await _exec(
            _spotify_api_request, "me/albums", token, "GET",
            {"limit": 50, "offset": offset},
        )
        items = data.get("items", []) if data else []
        albums = []
        for item in items:
            a = item.get("album")
            if a is None:
                continue
            images = a.get("images") or []
            artists = ", ".join(ar["name"] for ar in a.get("artists", []))
            albums.append({
                "id": a["id"],
                "name": a.get("name", ""),
                "artist": artists,
                "image_url": _image_url(images),
                "artwork_url": _image_url(images),
                "track_count": a.get("total_tracks", 0),
                "uri": a.get("uri", ""),
            })
        annotate_offline_metadata(albums)
        total = data.get("total", 0) if data else 0
        return {"ok": True, "albums": albums, "total": total, "offset": offset}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_saved_albums skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_saved_albums failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_album_tracks(plugin, album_id: str, offset: int = 0) -> dict:
    """Fetch tracks for a specified album ID."""
    safe_album_id = _validate_spotify_id(album_id)
    if not safe_album_id:
        return {"ok": False, "error": "Invalid album_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        album_img = None
        album_name = ""
        safe_offset = max(0, int(offset))
        alb_data, data = await asyncio.gather(
            _exec(_spotify_api_request, f"albums/{safe_album_id}", token, "GET"),
            _exec(
                _spotify_api_request,
                f"albums/{safe_album_id}/tracks",
                token,
                "GET",
                {"limit": 50, "offset": safe_offset},
            ),
            return_exceptions=True,
        )
        if isinstance(data, BaseException):
            raise data
        if isinstance(alb_data, dict):
            album_img = _image_url(alb_data.get("images") or [])
            album_name = alb_data.get("name", "")
        elif isinstance(alb_data, BaseException):
            decky.logger.debug(f"[catalog:130] suppressed error: {alb_data}")
        items = data.get("items", []) if isinstance(data, dict) else []
        tracks = []
        for t in items:
            if not isinstance(t, dict):
                continue
            artists = ", ".join(a["name"] for a in (t.get("artists") or []) if isinstance(a, dict) and a.get("name"))
            artist_id = ((t.get("artists") or [{}])[0] or {}).get("id", "")
            tracks.append({
                "id": t.get("id"),
                "name": t.get("name", ""),
                "artist": artists,
                "album": album_name,
                "artist_id": artist_id,
                "album_id": safe_album_id,
                "uri": t.get("uri", ""),
                "duration_ms": t.get("duration_ms", 0),
                "image_url": album_img,
                "artwork_url": album_img,
            })
        await plugin._annotate_tracks_liked(token, tracks)
        total = data.get("total", 0) if isinstance(data, dict) else 0
        return {"ok": True, "tracks": tracks, "total": total, "offset": safe_offset}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_album_tracks skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_album_tracks failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_followed_artists(plugin) -> dict:
    """Fetch followed artists from user library (paginated via cursor)."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        artists: list[dict] = []
        seen_ids: set[str] = set()
        after_cursor: str | None = None
        for _ in range(20):
            params: dict = {"type": "artist", "limit": 50}
            if after_cursor:
                params["after"] = after_cursor
            data = await _exec(_spotify_api_request, "me/following", token, "GET", params)
            artists_data = data.get("artists", {}) if isinstance(data, dict) else {}
            items = artists_data.get("items") or []
            if not items:
                break
            for a in items:
                if not isinstance(a, dict) or not a.get("id"):
                    continue
                aid = str(a["id"])
                if aid in seen_ids:
                    continue
                seen_ids.add(aid)
                images = a.get("images") or []
                img = _image_url(images)
                artists.append({
                    "id": aid,
                    "name": a.get("name", ""),
                    "image_url": img,
                    "artwork_url": img,
                })
            cursors = artists_data.get("cursors") if isinstance(artists_data, dict) else None
            next_after = cursors.get("after") if isinstance(cursors, dict) else None
            if not next_after or next_after == after_cursor or len(items) < 50:
                break
            after_cursor = str(next_after)
        return {"ok": True, "artists": artists}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_followed_artists skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_followed_artists failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_artist_albums(plugin, artist_id: str, offset: int = 0) -> dict:
    """Fetch releases for an artist."""
    safe_artist_id = _validate_spotify_id(artist_id)
    if not safe_artist_id:
        return {"ok": False, "error": "Invalid artist_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        safe_offset = max(0, int(offset))
        data = await _exec(
            _spotify_api_request,
            f"artists/{safe_artist_id}/albums", token, "GET",
            {"limit": 10, "offset": safe_offset, "include_groups": "album,single"},
        )
        items = data.get("items", []) if isinstance(data, dict) else []
        albums = []
        for a in items:
            if not isinstance(a, dict) or not a.get("id"):
                continue
            images = a.get("images") or []
            ar = ", ".join(x["name"] for x in (a.get("artists") or []) if isinstance(x, dict) and x.get("name"))
            albums.append({
                "id": a["id"],
                "name": a.get("name", ""),
                "artist": ar,
                "image_url": _image_url(images),
                "artwork_url": _image_url(images),
                "track_count": a.get("total_tracks", 0),
                "uri": a.get("uri", ""),
            })
        annotate_offline_metadata(albums)
        total = data.get("total", 0) if isinstance(data, dict) else 0
        return {"ok": True, "albums": albums, "total": total, "offset": safe_offset}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_artist_albums skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_artist_albums failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_artist_top_tracks(plugin, artist_id: str) -> dict:
    """Fetch top tracks for a specified artist."""
    safe_artist_id = _validate_spotify_id(artist_id)
    if not safe_artist_id:
        return {"ok": False, "error": "Invalid artist_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        items = []
        try:
            data = await _exec(
                _spotify_api_request,
                f"artists/{safe_artist_id}/top-tracks", token, "GET",
            )
            items = data.get("tracks", []) if isinstance(data, dict) else []
        except urllib.error.HTTPError as e:
            if e.code == 403:
                artist_info = await _exec(
                    _spotify_api_request, f"artists/{safe_artist_id}", token, "GET",
                )
                artist_name = (artist_info or {}).get("name", "")
                if artist_name:
                    search_data = await _exec(
                        _spotify_api_request, "search", token, "GET",
                        {"q": f"artist:{artist_name}", "type": "track", "limit": 10},
                    )
                    items = (search_data or {}).get("tracks", {}).get("items", [])
            else:
                raise
        tracks = []
        for t in items:
            artists = ", ".join(a["name"] for a in t.get("artists", []))
            images = t.get("album", {}).get("images") or []
            track_artist_id = (t.get("artists") or [{}])[0].get("id", "")
            album_id = t.get("album", {}).get("id", "")
            tracks.append({
                "id": t.get("id"),
                "name": t.get("name", ""),
                "artist": artists,
                "album": t.get("album", {}).get("name", ""),
                "artist_id": track_artist_id,
                "album_id": album_id,
                "uri": t.get("uri", ""),
                "duration_ms": t.get("duration_ms", 0),
                "image_url": _image_url(images),
                "artwork_url": _image_url(images),
            })
        await plugin._annotate_tracks_liked(token, tracks)
        return {"ok": True, "tracks": tracks}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_artist_top_tracks skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_artist_top_tracks failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_artist_info(plugin, artist_id: str) -> dict:
    """Fetch metadata for a single artist."""
    safe_id = _validate_spotify_id(artist_id)
    if not safe_id:
        return {"ok": False, "error": "Invalid artist_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        data = await _exec(_spotify_api_request, f"artists/{safe_id}", token, "GET")
        if not isinstance(data, dict):
            return {"ok": False, "error": "Artist not found"}
        images = data.get("images") or []
        return {
            "ok": True,
            "artist": {
                "id": data.get("id") or safe_id,
                "name": data.get("name", ""),
                "uri": data.get("uri", f"spotify:artist:{safe_id}"),
                "image_url": _image_url(images),
            },
        }
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_artist_info skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_artist_info failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_artist_all_tracks(
    plugin,
    artist_id: str,
    album_offset: int = 0,
    album_limit: int = 3,
) -> dict:
    """Fetch full artist discography tracks paginated across albums."""
    safe_id = _validate_spotify_id(artist_id)
    if not safe_id:
        return {"ok": False, "error": "Invalid artist_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        clamped_limit = max(1, min(int(album_limit), 5))
    except (TypeError, ValueError):
        clamped_limit = 3
    try:
        clamped_offset = max(0, int(album_offset))
    except (TypeError, ValueError):
        clamped_offset = 0

    try:
        albums_data = await _exec(
            _spotify_api_request,
            f"artists/{safe_id}/albums",
            token,
            "GET",
            {
                "limit": clamped_limit,
                "offset": clamped_offset,
                "include_groups": "album,single",
            },
        )
        album_items = (albums_data or {}).get("items") or []
        sem = asyncio.Semaphore(3)

        async def _fetch_album_tracks_all(alb: dict) -> list[dict]:
            if not alb or not isinstance(alb, dict):
                return []
            safe_alb_id = _validate_spotify_id(alb.get("id"))
            if not safe_alb_id:
                return []
            alb_name = alb.get("name", "")
            img_url = _image_url(alb.get("images") or [])
            alb_tracks: list[dict] = []
            async with sem:
                offset = 0
                for _ in range(10):
                    alb_tracks_data = await _exec(
                        _spotify_api_request,
                        f"albums/{safe_alb_id}/tracks",
                        token,
                        "GET",
                        {"limit": 50, "offset": offset},
                    )
                    page_items = (alb_tracks_data or {}).get("items") or []
                    for t in page_items:
                        if not t or not isinstance(t, dict):
                            continue
                        t_artists = [a for a in (t.get("artists") or []) if isinstance(a, dict)]
                        artists_str = ", ".join(a.get("name", "") for a in t_artists if a.get("name"))
                        first_artist_id = t_artists[0].get("id", "") if t_artists else safe_id
                        alb_tracks.append({
                            "id": t.get("id"),
                            "name": t.get("name", ""),
                            "artist": artists_str,
                            "artist_id": first_artist_id,
                            "album": alb_name,
                            "album_id": safe_alb_id,
                            "uri": t.get("uri", ""),
                            "duration_ms": int(t.get("duration_ms") or 0),
                            "image_url": img_url,
                            "artwork_url": img_url,
                        })
                    total = int((alb_tracks_data or {}).get("total") or 0)
                    offset += len(page_items)
                    if not page_items or len(page_items) < 50 or (total and offset >= total):
                        break
            return alb_tracks

        results = await asyncio.gather(
            *(_fetch_album_tracks_all(alb) for alb in album_items),
            return_exceptions=True,
        )
        tracks: list[dict] = []
        rate_limited = False
        for res in results:
            if isinstance(res, list):
                tracks.extend(res)
            elif isinstance(res, SpotifyRateLimitError):
                rate_limited = True
                decky.logger.debug("get_artist_all_tracks album fetch rate limited: %s", res)
            elif isinstance(res, BaseException):
                decky.logger.debug("get_artist_all_tracks album fetch error: %s", res)
        await plugin._annotate_tracks_liked(token, tracks)
        total_albums = int((albums_data or {}).get("total") or 0)
        next_offset = clamped_offset + len(album_items)
        has_more = next_offset < total_albums and len(album_items) > 0
        resp = {
            "ok": True,
            "tracks": tracks,
            "next_album_offset": next_offset,
            "has_more": has_more,
            "total_albums": total_albums,
        }
        if rate_limited:
            resp["rate_limited"] = True
        return resp
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_artist_all_tracks skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_artist_all_tracks failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_recently_played(plugin, limit: int = 30) -> dict:
    """Fetch user's recently played track list."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        data = await _exec(
            _spotify_api_request,
            "me/player/recently-played", token, "GET",
            {"limit": max(1, min(50, int(limit)))},
        )
        items = data.get("items", []) if data else []
        tracks = []
        seen_uris: set[str] = set()
        for item in items:
            t = item.get("track")
            if not t:
                continue
            uri = t.get("uri", "")
            if uri in seen_uris:
                continue
            seen_uris.add(uri)
            artists = ", ".join(a["name"] for a in t.get("artists", []))
            images = t.get("album", {}).get("images") or []
            img_url = _image_url(images)
            artist_id = (t.get("artists") or [{}])[0].get("id", "")
            album_id = t.get("album", {}).get("id", "")
            tracks.append({
                "id": t.get("id"),
                "name": t.get("name", ""),
                "artist": artists,
                "album": t.get("album", {}).get("name", ""),
                "artist_id": artist_id,
                "album_id": album_id,
                "uri": uri,
                "duration_ms": t.get("duration_ms", 0),
                "image_url": img_url,
                "artwork_url": img_url,
            })
        await plugin._annotate_tracks_liked(token, tracks)
        return {"ok": True, "tracks": tracks}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_recently_played skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_recently_played failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_image(url: str) -> dict:
    """Fetch and return base64 Data URI for external image, bypassing CEF CSP restrictions."""
    if not url or not isinstance(url, str):
        return {"ok": False, "error": "No URL provided"}
    try:
        content_type, body = await _exec(_fetch_spotify_image, url, timeout=10)
        b64 = base64.b64encode(body).decode("ascii")
        return {"ok": True, "data_url": f"data:{content_type};base64,{b64}"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


