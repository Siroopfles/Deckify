"""Playback queue CRUD and optimistic queue snapshot handlers."""

import time
import urllib.error
from functools import partial

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.supervisor import spawn_supervised
from py_modules.integrations.cdp import client as cdp_client
from py_modules.integrations.cdp import player as cdp_player
from py_modules.integrations.images.proxy import _image_url
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _parse_spotify_error,
    _spotify_api_request,
)


def _schedule_prefetch(plugin, queue_items: list[dict]) -> None:
    if plugin is None or not queue_items:
        return
    try:
        from py_modules.domains.library.offline import is_offline_or_travel_mode
        from py_modules.domains.playback.prefetch import PrefetchCoordinator

        coord = getattr(plugin, "_prefetch_coordinator", None)
        if coord is None:
            coord = PrefetchCoordinator()
            plugin._prefetch_coordinator = coord
        settings = getattr(plugin, "_settings", {}) or {}
        eco_active = bool(getattr(getattr(plugin, "_power_governor", None), "is_eco_active", False)) or bool(
            settings.get("eco_mode_enabled", False)
            and getattr(getattr(plugin, "_power_governor", None), "_on_battery", False)
        )
        is_offline = is_offline_or_travel_mode(plugin)
        fn = partial(
            coord.prefetch_upcoming,
            list(queue_items),
            eco_active=eco_active,
            is_offline=is_offline,
        )

        async def _run_prefetch() -> None:
            try:
                await _exec(fn)
            except TimeoutError:
                decky.logger.debug("Queue prefetch timed out")
            except Exception as exc:
                decky.logger.debug("Queue prefetch failed: %s", exc)

        spawn_supervised(plugin, "queue_prefetch", _run_prefetch)
    except Exception as _exc:
        decky.logger.debug(f'[queue:52] suppressed error: {_exc}')


def _invalidate_optimistic_queue(plugin) -> None:
    """Clear any cached optimistic queue snapshot and deferred override."""
    if plugin is not None:
        plugin._optimistic_queue_snapshot = None
        plugin._queue_cleared_for_track_id = None
        plugin._pending_queue_override = None


def _get_valid_optimistic_queue(plugin) -> list[dict] | None:
    """Return cached optimistic queue items if within TTL (or active deferred override) and track/shuffle match."""
    if plugin is None:
        return None
    snap = getattr(plugin, "_optimistic_queue_snapshot", None)
    if not isinstance(snap, dict):
        return None
    curr_track_id = getattr(plugin, "_poll_track_id", None)
    pending = getattr(plugin, "_pending_queue_override", None)
    has_active_override = (
        isinstance(pending, dict) and bool(curr_track_id) and pending.get("for_track_id") == curr_track_id
    )
    if not has_active_override and time.monotonic() >= float(snap.get("expires_at", 0.0)):
        plugin._optimistic_queue_snapshot = None
        return None
    if snap.get("track_id") != curr_track_id:
        plugin._optimistic_queue_snapshot = None
        return None
    if snap.get("shuffle") != getattr(plugin, "_shuffle_state", None):
        plugin._optimistic_queue_snapshot = None
        return None
    return [dict(item) for item in (snap.get("queue") or []) if isinstance(item, dict)]


def _set_optimistic_queue_snapshot(
    plugin,
    queue_items: list[dict],
    ttl_s: float = 15.0,
) -> None:
    """Store an optimistic queue snapshot with a short TTL."""
    if plugin is None:
        return
    plugin._optimistic_queue_snapshot = {
        "queue": [dict(item) for item in (queue_items or []) if isinstance(item, dict)],
        "expires_at": time.monotonic() + float(ttl_s),
        "track_id": getattr(plugin, "_poll_track_id", None),
        "shuffle": getattr(plugin, "_shuffle_state", None),
    }


async def get_queue(plugin) -> dict:
    """Fetch current user queue and currently playing item."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    optimistic = _get_valid_optimistic_queue(plugin)
    if optimistic is not None:
        if optimistic and hasattr(plugin, "_annotate_tracks_liked"):
            await plugin._annotate_tracks_liked(token, optimistic)
        return {
            "ok": True,
            "currently_playing": getattr(plugin, "_last_queue_currently_playing", None),
            "queue": optimistic,
            "optimistic": True,
        }
    cleared_for = getattr(plugin, "_queue_cleared_for_track_id", None)
    if cleared_for is not None:
        if cleared_for == getattr(plugin, "_poll_track_id", None):
            return {
                "ok": True,
                "currently_playing": getattr(plugin, "_last_queue_currently_playing", None),
                "queue": [],
                "cleared": True,
            }
        plugin._queue_cleared_for_track_id = None
    try:
        data = await _exec(_spotify_api_request, "me/player/queue", token, "GET")
        if not data:
            return {"ok": True, "currently_playing": None, "queue": []}

        def _fmt(item: dict | None) -> dict | None:
            if not item:
                return None
            if item.get("type") == "episode":
                show = item.get("show") or {}
                artists = show.get("name", "Podcast")
                album = ""
                images = item.get("images") or show.get("images") or []
                artist_id = ""
                album_id = ""
            else:
                artists = ", ".join(a["name"] for a in item.get("artists", []))
                album = item.get("album", {}).get("name", "")
                images = item.get("album", {}).get("images") or []
                artist_id = (item.get("artists") or [{}])[0].get("id", "")
                album_id = item.get("album", {}).get("id", "")
            return {
                "id": item.get("id"),
                "uid": str(item.get("uid") or ""),
                "name": item.get("name", ""),
                "artist": artists,
                "album": album,
                "artist_id": artist_id,
                "album_id": album_id,
                "uri": item.get("uri", ""),
                "duration_ms": item.get("duration_ms", 0),
                "image_url": _image_url(images),
                "artwork_url": _image_url(images),
            }

        queue_items = []
        for q in (data.get("queue") or [])[:30]:
            formatted = _fmt(q)
            if formatted:
                queue_items.append(formatted)
        curr = _fmt(data.get("currently_playing"))
        plugin._last_queue_currently_playing = curr
        plugin._last_queue_items = list(queue_items)
        all_to_check = ([curr] if curr else []) + queue_items
        await plugin._annotate_tracks_liked(token, all_to_check)
        _schedule_prefetch(plugin, queue_items)
        return {
            "ok": True,
            "currently_playing": curr,
            "queue": queue_items,
        }
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_queue skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("get_queue failed: %s", e)
        return {"ok": False, "error": str(e)}


async def add_to_queue(plugin, uri: str, device_id: str = "") -> dict:
    """Add a track to the end of user's active playback queue."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    if not uri:
        return {"ok": False, "error": "Missing track URI"}
    params: dict = {"uri": uri}
    if device_id:
        params["device_id"] = device_id
    try:
        await _exec(_spotify_api_request, "me/player/queue", token, "POST", params)
        _invalidate_optimistic_queue(plugin)
        return {"ok": True}
    except SpotifyRateLimitError as e:
        decky.logger.debug("add_to_queue(%s) skipped due to rate limit: %s", uri, e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {"ok": False, "error": "No active device found"}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("add_to_queue(%s) failed: %s", uri, e)
        return {"ok": False, "error": str(e)}


async def _mutate_queue_via_uri_slice(
    plugin,
    token: str,
    mutated_upcoming: list[dict],
) -> dict:
    """Rebuild active queue via PUT /v1/me/player/play while preserving current track, position, and paused state."""
    player_data = None
    try:
        player_data = await _exec(_spotify_api_request, "me/player", token, "GET")
    except SpotifyRateLimitError as e:
        return {"ok": False, "error": str(e), "rate_limited": True}
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.warning("_mutate_queue_via_uri_slice GET me/player failed: %s", e)

    if isinstance(player_data, dict):
        item = player_data.get("item") or {}
        current_track_uri = str(item.get("uri") or getattr(plugin, "_poll_track_uri", "") or "").strip()
        try:
            current_position_ms = max(0, int(player_data.get("progress_ms") or 0))
        except (TypeError, ValueError):
            current_position_ms = 0
        was_paused = not bool(player_data.get("is_playing", False))
    else:
        current_track_uri = str(getattr(plugin, "_poll_track_uri", "") or "").strip()
        current_position_ms = 0
        was_paused = getattr(plugin, "_poll_play_state", "") != "playing"

    if not current_track_uri:
        return {"ok": False, "error": "No active track to preserve during queue update"}

    upcoming_uris = [
        str(t.get("uri") or "").strip()
        for t in (mutated_upcoming or [])
        if isinstance(t, dict) and str(t.get("uri") or "").strip()
    ][:99]

    body = {
        "uris": [current_track_uri, *upcoming_uris],
        "position_ms": current_position_ms,
    }
    try:
        await _exec(_spotify_api_request, "me/player/play", token, "PUT", None, body)
        if was_paused:
            await _exec(_spotify_api_request, "me/player/pause", token, "PUT")
        return {"ok": True}
    except SpotifyRateLimitError as e:
        return {"ok": False, "error": str(e), "rate_limited": True}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {"ok": False, "error": "No active device found"}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("_mutate_queue_via_uri_slice failed: %s", e)
        return {"ok": False, "error": str(e)}


def _schedule_deferred_queue_override(
    plugin,
    upcoming_tracks: list[dict],
    cleared: bool = False,
) -> None:
    """Record a deferred queue mutation to be applied at the next natural track transition."""
    if plugin is None:
        return
    upcoming_uris = [
        str(t.get("uri") or "").strip()
        for t in (upcoming_tracks or [])
        if isinstance(t, dict) and str(t.get("uri") or "").strip()
    ][:100]
    plugin._pending_queue_override = {
        "for_track_id": getattr(plugin, "_poll_track_id", None),
        "upcoming_uris": upcoming_uris,
        "cleared": bool(cleared),
    }


async def flush_pending_queue_override(plugin, prev_track_id: str | None) -> dict:
    """Apply a deferred queue mutation cleanly when playback naturally transitions from prev_track_id."""
    if plugin is None:
        return {"ok": False, "skipped": True}
    pending = getattr(plugin, "_pending_queue_override", None)
    if not isinstance(pending, dict):
        return {"ok": True, "skipped": True}
    for_track_id = pending.get("for_track_id")
    if not prev_track_id or for_track_id != prev_track_id:
        return {"ok": True, "skipped": True}
    plugin._pending_queue_override = None
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        if pending.get("cleared"):
            await _exec(_spotify_api_request, "me/player/pause", token, "PUT")
            return {"ok": True, "action": "paused"}
        upcoming_uris = [str(u).strip() for u in (pending.get("upcoming_uris") or []) if str(u).strip()][:100]
        if upcoming_uris:
            await _exec(
                _spotify_api_request,
                "me/player/play",
                token,
                "PUT",
                None,
                {"uris": upcoming_uris},
            )
            return {"ok": True, "action": "play_uris", "count": len(upcoming_uris)}
        return {"ok": True, "skipped": True}
    except SpotifyRateLimitError as e:
        decky.logger.debug("flush_pending_queue_override skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except urllib.error.HTTPError as e:
        err_msg = _parse_spotify_error(e)
        decky.logger.warning("flush_pending_queue_override HTTP error: %s", err_msg)
        return {"ok": False, "error": err_msg}
    except Exception as e:
        decky.logger.warning("flush_pending_queue_override failed: %s", e)
        return {"ok": False, "error": str(e)}


async def reorder_queue_track(
    plugin,
    from_index: int,
    to_index: int,
    upcoming_tracks: list[dict] | None = None,
) -> dict:
    """Reorder an upcoming queue track via CDP PlayerAPI first, deferring fallback until track transition."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        src_idx = int(from_index)
        dst_idx = int(to_index)
    except (TypeError, ValueError):
        return {"ok": False, "error": "Invalid queue indices"}

    if upcoming_tracks is None:
        q_res = await get_queue(plugin)
        if not q_res.get("ok"):
            return q_res
        items = [dict(t) for t in (q_res.get("queue") or []) if isinstance(t, dict)]
    else:
        items = [dict(t) for t in upcoming_tracks if isinstance(t, dict)]

    if not items or src_idx < 0 or src_idx >= len(items) or dst_idx < 0 or dst_idx >= len(items):
        return {"ok": False, "error": "Queue index out of bounds"}

    if src_idx == dst_idx:
        return {"ok": True, "queue": items}

    mutated = [dict(t) for t in items]
    moved = mutated.pop(src_idx)
    mutated.insert(dst_idx, moved)

    used_cdp = False
    if cdp_client.is_spotify_client_running(plugin):
        uid = str(moved.get("uid") or "").strip()
        target_uid = str(items[dst_idx].get("uid") or "").strip()
        try:
            cdp_res = await _exec(cdp_player.cdp_reorder_queue, src_idx, dst_idx, uid, target_uid)
            used_cdp = bool(isinstance(cdp_res, dict) and cdp_res.get("ok"))
        except Exception as exc:
            decky.logger.warning("reorder_queue_track CDP failed, falling back: %s", exc)

    if not used_cdp:
        if getattr(plugin, "_poll_track_id", None):
            _schedule_deferred_queue_override(plugin, mutated, cleared=False)
        else:
            fallback_res = await _mutate_queue_via_uri_slice(plugin, token, mutated)
            if not fallback_res.get("ok"):
                return fallback_res

    _set_optimistic_queue_snapshot(plugin, mutated)
    return {"ok": True, "queue": mutated}


async def remove_queue_track(
    plugin,
    index: int,
    track_uri: str = "",
    uid: str = "",
    upcoming_tracks: list[dict] | None = None,
) -> dict:
    """Remove a single upcoming queue track via CDP PlayerAPI first, deferring fallback until track transition."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        idx = int(index)
    except (TypeError, ValueError):
        return {"ok": False, "error": "Invalid queue index"}

    if upcoming_tracks is None:
        q_res = await get_queue(plugin)
        if not q_res.get("ok"):
            return q_res
        items = [dict(t) for t in (q_res.get("queue") or []) if isinstance(t, dict)]
    else:
        items = [dict(t) for t in upcoming_tracks if isinstance(t, dict)]

    if not items or idx < 0 or idx >= len(items):
        return {"ok": False, "error": "Queue index out of bounds"}

    mutated = [dict(t) for t in items]
    removed = mutated.pop(idx)
    target_uri = str(track_uri or removed.get("uri") or "").strip()
    target_uid = str(uid or removed.get("uid") or "").strip()

    used_cdp = False
    if cdp_client.is_spotify_client_running(plugin) and target_uri:
        try:
            cdp_res = await _exec(cdp_player.cdp_remove_from_queue, target_uri, target_uid)
            used_cdp = bool(isinstance(cdp_res, dict) and cdp_res.get("ok"))
        except Exception as exc:
            decky.logger.warning("remove_queue_track CDP failed, falling back: %s", exc)

    if not used_cdp:
        if getattr(plugin, "_poll_track_id", None):
            _schedule_deferred_queue_override(plugin, mutated, cleared=False)
        else:
            fallback_res = await _mutate_queue_via_uri_slice(plugin, token, mutated)
            if not fallback_res.get("ok"):
                return fallback_res

    _set_optimistic_queue_snapshot(plugin, mutated)
    return {"ok": True, "queue": mutated}


async def clear_queue(plugin) -> dict:
    """Clear all upcoming tracks without interrupting the currently playing track."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    used_cdp = False
    has_context = False
    if cdp_client.is_spotify_client_running(plugin):
        try:
            cdp_res = await _exec(cdp_player.cdp_clear_queue)
            used_cdp = bool(isinstance(cdp_res, dict) and cdp_res.get("ok"))
            has_context = bool(isinstance(cdp_res, dict) and cdp_res.get("has_context_tracks"))
        except Exception as exc:
            decky.logger.warning("clear_queue CDP failed, falling back: %s", exc)

    if used_cdp and not has_context:
        try:
            player_data = await _exec(_spotify_api_request, "me/player", token, "GET")
            if isinstance(player_data, dict) and player_data.get("context"):
                has_context = True
        except Exception as e:
            decky.logger.warning("clear_queue me/player context check failed: %s", e)

    if not used_cdp or has_context:
        if not used_cdp:
            q_res = await get_queue(plugin)
            if q_res.get("ok") and not (q_res.get("queue") or []):
                plugin._queue_cleared_for_track_id = getattr(plugin, "_poll_track_id", None)
                _set_optimistic_queue_snapshot(plugin, [])
                return {"ok": True, "queue": []}
        if getattr(plugin, "_poll_track_id", None):
            _schedule_deferred_queue_override(plugin, [], cleared=True)
        else:
            fallback_res = await _mutate_queue_via_uri_slice(plugin, token, [])
            if not fallback_res.get("ok"):
                err_msg = str(fallback_res.get("error") or "")
                if not (used_cdp and "No active track" in err_msg):
                    return fallback_res

    plugin._queue_cleared_for_track_id = getattr(plugin, "_poll_track_id", None)
    _set_optimistic_queue_snapshot(plugin, [])
    return {"ok": True, "queue": []}
