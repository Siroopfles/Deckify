"""Podcast shows and episodes RPC handlers."""

import urllib.error
import urllib.parse

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.domains.audio.engine import _cdp_get_saved_episodes
from py_modules.domains.library.offline import annotate_offline_metadata
from py_modules.integrations.images.proxy import _image_url
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _spotify_api_request,
)


async def get_saved_episodes(plugin, offset: int = 0) -> dict:
    """Fetch saved podcast episodes."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        episodes = []
        data = await _exec(
            _spotify_api_request,
            "me/episodes",
            token,
            "GET",
            {"limit": 50, "offset": offset, "market": "from_token"},
        )
        items = data.get("items", []) if data else []
        missing_duration_ids: list[str] = []
        for item in items:
            if not isinstance(item, dict):
                continue
            ep = item.get("episode") if "episode" in item else item
            if not isinstance(ep, dict):
                continue
            ep_id = ep.get("id")
            ep_name = ep.get("name") or ""
            if not ep_id and not ep_name:
                continue
            show = ep.get("show") or {}
            if not isinstance(show, dict):
                show = {}
            images = ep.get("images") or []
            resume_point = ep.get("resume_point") or {}
            dur_ms = int(ep.get("duration_ms") or 0)
            if dur_ms <= 0 and ep_id:
                missing_duration_ids.append(ep_id)
            episodes.append(
                {
                    "id": ep_id,
                    "name": ep_name,
                    "show_name": show.get("name", ""),
                    "uri": ep.get("uri", ""),
                    "duration_ms": dur_ms,
                    "image_url": _image_url(images),
                    "artwork_url": _image_url(images),
                    "resume_position_ms": int(resume_point.get("resume_position_ms") or 0),
                    "fully_played": bool(resume_point.get("fully_played", False)),
                }
            )
        if len(episodes) < len(items):
            is_spotify_client = plugin._settings.get("audio_backend") == "spotify_client" and bool(
                getattr(plugin, "_spotify_client_process", None) and plugin._spotify_client_process.poll() is None
            )
            if is_spotify_client:
                try:
                    cdp_res = await _exec(_cdp_get_saved_episodes, offset)
                    if isinstance(cdp_res, dict) and cdp_res.get("ok") and cdp_res.get("episodes"):
                        return cdp_res
                except Exception as cdp_err:
                    decky.logger.warning("get_saved_episodes CDP fallback failed: %s", cdp_err)
        if missing_duration_ids:
            try:
                ep_batch = await _exec(
                    _spotify_api_request,
                    "episodes",
                    token,
                    "GET",
                    {"ids": ",".join(missing_duration_ids[:50]), "market": "from_token"},
                )
                dur_map = {}
                for full_ep in (ep_batch or {}).get("episodes") or []:
                    if isinstance(full_ep, dict) and full_ep.get("id"):
                        dur_map[full_ep["id"]] = (
                            int(full_ep.get("duration_ms") or 0),
                            (full_ep.get("show") or {}).get("name", "")
                            if isinstance(full_ep.get("show"), dict)
                            else "",
                        )
                for row in episodes:
                    if row.get("duration_ms", 0) <= 0 and row.get("id") in dur_map:
                        d_ms, s_name = dur_map[row["id"]]
                        if d_ms > 0:
                            row["duration_ms"] = d_ms
                        if not row.get("show_name") and s_name:
                            row["show_name"] = s_name
            except Exception as ex:
                decky.logger.warning("get_saved_episodes duration backfill failed: %s", ex)
        total = data.get("total", 0) if data else 0
        return {"ok": True, "episodes": episodes, "total": total, "offset": offset}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_saved_episodes skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_saved_episodes failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_saved_shows(plugin, offset: int = 0) -> dict:
    """Fetch followed podcast shows."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        shows = []
        data = await _exec(
            _spotify_api_request,
            "me/shows",
            token,
            "GET",
            {"limit": 50, "offset": offset},
        )
        items = data.get("items", []) if data else []
        for item in items:
            show = item.get("show") or item
            if not show:
                continue
            images = show.get("images") or []
            shows.append(
                {
                    "id": show.get("id"),
                    "name": show.get("name", ""),
                    "publisher": show.get("publisher", ""),
                    "uri": show.get("uri", ""),
                    "total_episodes": show.get("total_episodes", 0),
                    "image_url": _image_url(images),
                    "artwork_url": _image_url(images),
                }
            )
        annotate_offline_metadata(shows)
        total = data.get("total", 0) if data else 0
        return {"ok": True, "shows": shows, "total": total, "offset": offset}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_saved_shows skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_saved_shows failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_show_episodes(plugin, show_id: str, offset: int = 0) -> dict:
    """Fetch episodes for a specified podcast show ID with resume metadata."""
    if not isinstance(show_id, str) or not show_id.strip():
        return {"ok": False, "error": "Invalid show_id"}
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    safe_id = urllib.parse.quote(show_id.strip(), safe="")
    try:
        safe_offset = max(0, int(offset))
    except (TypeError, ValueError):
        safe_offset = 0
    try:
        show_name = ""
        show_images: list = []
        try:
            show_data = await _exec(_spotify_api_request, f"shows/{safe_id}", token, "GET", {"market": "from_token"})
            if isinstance(show_data, dict):
                show_name = show_data.get("name", "") or ""
                show_images = show_data.get("images") or []
        except Exception as _exc:
            decky.logger.debug(f'[podcasts:167] suppressed error: {_exc}')

        data = await _exec(
            _spotify_api_request,
            f"shows/{safe_id}/episodes",
            token,
            "GET",
            {"limit": 50, "offset": safe_offset, "market": "from_token"},
        )
        items = data.get("items", []) if isinstance(data, dict) else []
        episodes = []
        for ep in items:
            if not isinstance(ep, dict):
                continue
            ep_id = ep.get("id")
            ep_name = ep.get("name") or ""
            if not ep_id and not ep_name:
                continue
            images = ep.get("images") or show_images
            img_url = _image_url(images)
            resume_point = ep.get("resume_point") or {}
            if not isinstance(resume_point, dict):
                resume_point = {}
            episodes.append(
                {
                    "id": ep_id,
                    "name": ep_name,
                    "show_name": show_name or (ep.get("show") or {}).get("name", ""),
                    "uri": ep.get("uri", ""),
                    "duration_ms": int(ep.get("duration_ms") or 0),
                    "release_date": ep.get("release_date", ""),
                    "image_url": img_url,
                    "artwork_url": img_url,
                    "resume_position_ms": int(resume_point.get("resume_position_ms") or 0),
                    "fully_played": bool(resume_point.get("fully_played", False)),
                }
            )
        annotate_offline_metadata(episodes)
        total = data.get("total", len(episodes)) if isinstance(data, dict) else len(episodes)
        return {"ok": True, "episodes": episodes, "total": total, "offset": safe_offset}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_show_episodes skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_show_episodes failed: %s", e)
        return {"ok": False, "error": str(e)}
