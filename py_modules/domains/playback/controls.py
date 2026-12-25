"""Playback controls, transfer, device discovery, speed, and track likes."""

import asyncio
import json
import os
import socket
import time
import urllib.error
import urllib.parse
from collections import OrderedDict

from py_modules.core.config import ALLOWED_PLAYBACK_SPEEDS, _save_settings
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.storage import get_active_storage
from py_modules.domains.audio.engine import _cdp_set_playback_speed, _cdp_toggle_like_track
from py_modules.domains.playback.fsm import get_playback_fsm
from py_modules.domains.playback.queue import _invalidate_optimistic_queue
from py_modules.features.eco import read_power_supply_state
from py_modules.integrations.cdp import (
    cdp_play_context,
    is_spotify_client_running,
    load_discovery_mixes_cache,
)
from py_modules.integrations.cdp import (
    client as cdp_client,
)
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _parse_spotify_error,
    _spotify_api_request,
)


async def auto_transfer_and_play(plugin, token: str, device_id: str = "", play: bool = True) -> dict:
    """Attempt automatic playback transfer to available Spotify device."""
    if not device_id:
        try:
            data = await _exec(_spotify_api_request, "me/player/devices", token)
            devices = data.get("devices", []) if data else []
            if devices:
                settings = getattr(plugin, "_settings", {}) or {}
                local_name = ""
                get_dev_name = getattr(plugin, "get_device_name", None)
                if callable(get_dev_name):
                    try:
                        local_name = get_dev_name() or ""
                    except Exception:
                        local_name = ""
                if not local_name:
                    local_name = settings.get("device_name") or socket.gethostname()
                preferred = _match_local_device(devices, local_name)
                if not preferred:
                    preferred = next(
                        (d for d in devices if isinstance(d, dict) and d.get("is_active") and d.get("id")),
                        None,
                    )
                if not preferred:
                    preferred = next(
                        (d for d in devices if isinstance(d, dict) and d.get("id")),
                        devices[0],
                    )
                device_id = preferred.get("id", "") if isinstance(preferred, dict) else ""
                decky.logger.info(
                    "No device_id provided, picked %s (%s)",
                    preferred.get("name") if isinstance(preferred, dict) else None,
                    device_id,
                )
        except Exception as e:
            decky.logger.error("Failed to fetch devices for auto-transfer: %s", e)
    if not device_id:
        return {"ok": False, "error": "No active device — connect via Spotify app first"}
    try:
        decky.logger.info("Auto-transferring playback to %s (play=%s)", device_id, bool(play))
        await _exec(
            _spotify_api_request,
            "me/player",
            token,
            "PUT",
            None,
            {"device_ids": [device_id], "play": bool(play)},
        )
        if play:
            plugin._poll_play_state = "playing"
        return {"ok": True, "device_id": device_id}
    except Exception as e:
        decky.logger.error("Auto-transfer failed: %s", e)
        return {"ok": False, "error": "No active device — connect via Spotify app first"}


async def _maybe_wake_for_playback(plugin, *, check_running: bool = True) -> bool:
    """Wake the power governor engine if sleeping (or optionally stopped). Returns True if woken."""
    power_gov = getattr(plugin, "_power_governor", None)
    if power_gov is None:
        return False
    is_sleeping = bool(getattr(power_gov, "engine_sleeping", False))
    if check_running:
        is_running = plugin._is_engine_running() if hasattr(plugin, "_is_engine_running") else True
        if is_sleeping or not is_running:
            await power_gov.wake_for_playback()
            return True
    elif is_sleeping:
        await power_gov.wake_for_playback()
        return True
    return False


async def control_playback(plugin, action: str, device_id: str = "") -> dict:
    """Control playback actions (play, pause, play_pause, next, previous)."""
    decky.logger.info("control_playback: action=%s device_id=%s", action, device_id)
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    if action == "play_pause":
        action = "pause" if plugin._poll_play_state == "playing" else "play"

    action_map = {
        "play": ("PUT", "me/player/play"),
        "pause": ("PUT", "me/player/pause"),
        "next": ("POST", "me/player/next"),
        "previous": ("POST", "me/player/previous"),
    }
    if action not in action_map:
        return {"ok": False, "error": f"Unknown action: {action}"}

    method, endpoint = action_map[action]
    params = {"device_id": device_id} if device_id else None
    if action == "play":
        from py_modules.domains.playback.local_player import get_local_player

        local_player = get_local_player(plugin)
        if local_player is not None:
            await local_player.pause_if_active()
    if action == "play":
        await _maybe_wake_for_playback(plugin, check_running=True)
    try:
        fsm = get_playback_fsm(plugin)
        if fsm is not None:
            fsm.record_user_intent(action, ttl_s=1.8)
        await _exec(_spotify_api_request, endpoint, token, method, params)
        if action == "play":
            plugin._poll_play_state = "playing"
        elif action == "pause":
            plugin._poll_play_state = "paused"
            storage = getattr(plugin, "_storage", None) or get_active_storage()
            if storage is not None and hasattr(storage, "flush_all_coalesced"):
                try:
                    storage.flush_all_coalesced(reason="pause")
                except Exception as exc:
                    decky.logger.debug("Pause coalesced flush failed: %s", exc)
            stats_tracker = getattr(plugin, "_stats_tracker", None)
            if stats_tracker is not None and hasattr(stats_tracker, "flush"):
                try:
                    stats_tracker.flush(reason="pause")
                except Exception as exc:
                    decky.logger.debug("Pause stats flush failed: %s", exc)
        elif action in ("next", "previous"):
            _invalidate_optimistic_queue(plugin)
        mpris_bridge = getattr(plugin, "_mpris_bridge", None)
        if mpris_bridge is not None and hasattr(mpris_bridge, "sync_from_plugin"):
            await mpris_bridge.sync_from_plugin()
        return {"ok": True}
    except urllib.error.HTTPError as e:
        if e.code == 404 and action == "play":
            return await plugin._auto_transfer_and_play(token, device_id)
        if e.code == 404:
            if fsm is not None and hasattr(fsm, "clear_user_intent"):
                fsm.clear_user_intent()
            return {"ok": False, "error": "No active device — connect via Spotify app first"}
        if fsm is not None and hasattr(fsm, "clear_user_intent"):
            fsm.clear_user_intent()
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        if fsm is not None and hasattr(fsm, "clear_user_intent"):
            fsm.clear_user_intent()
        decky.logger.error("control_playback(%s) failed: %s", action, e)
        return {"ok": False, "error": str(e)}


async def seek_playback(plugin, position_ms: int, device_id: str = "") -> dict:
    """Seek to a target position in ms."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    if isinstance(position_ms, bool):
        return {"ok": False, "error": "Invalid position_ms"}
    try:
        position_ms = max(0, int(position_ms))
    except (TypeError, ValueError, OverflowError):
        return {"ok": False, "error": "Invalid position_ms"}
    params: dict = {"position_ms": position_ms}
    if device_id:
        params["device_id"] = device_id
    fsm = get_playback_fsm(plugin)
    try:
        if fsm is not None:
            fsm.record_user_intent("seek", target_position_ms=position_ms, ttl_s=1.8)
        await _exec(_spotify_api_request, "me/player/seek", token, "PUT", params)
        if plugin._last_event:
            plugin._last_event["position_ms"] = position_ms
        mpris_bridge = getattr(plugin, "_mpris_bridge", None)
        if mpris_bridge is not None and hasattr(mpris_bridge, "notify_seeked"):
            await mpris_bridge.notify_seeked(position_ms)
        return {"ok": True, "position_ms": position_ms}
    except urllib.error.HTTPError as e:
        if fsm is not None and hasattr(fsm, "clear_user_intent"):
            fsm.clear_user_intent()
        if e.code == 404:
            return {"ok": False, "error": "No active device found"}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        if fsm is not None and hasattr(fsm, "clear_user_intent"):
            fsm.clear_user_intent()
        decky.logger.error("seek_playback(%d) failed: %s", position_ms, e)
        return {"ok": False, "error": str(e)}


async def set_shuffle(plugin, state: bool, device_id: str = "") -> dict:
    """Toggle shuffle state."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    state_bool = bool(state)
    params: dict = {"state": "true" if state_bool else "false"}
    if device_id:
        params["device_id"] = device_id
    try:
        await _exec(_spotify_api_request, "me/player/shuffle", token, "PUT", params)
        plugin._shuffle_state = state_bool
        _invalidate_optimistic_queue(plugin)
        await decky.emit(
            "playback_modes",
            {
                "shuffle_state": plugin._shuffle_state,
                "repeat_state": plugin._repeat_state,
            },
        )
        mpris_bridge = getattr(plugin, "_mpris_bridge", None)
        if mpris_bridge is not None and hasattr(mpris_bridge, "sync_from_plugin"):
            await mpris_bridge.sync_from_plugin()
        return {"ok": True, "shuffle_state": plugin._shuffle_state}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {"ok": False, "error": "No active device found"}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except SpotifyRateLimitError as e:
        decky.logger.debug("set_shuffle(%s) skipped due to rate limit: %s", state, e)
        return {"ok": False, "error": str(e)}
    except Exception as e:
        decky.logger.error("set_shuffle(%s) failed: %s", state, e)
        return {"ok": False, "error": str(e)}


async def set_repeat(plugin, state: str, device_id: str = "") -> dict:
    """Set repeat mode (off, context, track)."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    if state not in ("off", "context", "track"):
        return {"ok": False, "error": f"Invalid repeat state: {state}"}
    params: dict = {"state": state}
    if device_id:
        params["device_id"] = device_id
    try:
        await _exec(_spotify_api_request, "me/player/repeat", token, "PUT", params)
        plugin._repeat_state = state
        await decky.emit(
            "playback_modes",
            {
                "shuffle_state": plugin._shuffle_state,
                "repeat_state": plugin._repeat_state,
            },
        )
        mpris_bridge = getattr(plugin, "_mpris_bridge", None)
        if mpris_bridge is not None and hasattr(mpris_bridge, "sync_from_plugin"):
            await mpris_bridge.sync_from_plugin()
        return {"ok": True, "repeat_state": plugin._repeat_state}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {"ok": False, "error": "No active device found"}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("set_repeat(%s) failed: %s", state, e)
        return {"ok": False, "error": str(e)}


_LIKED_CACHE_MAX_ENTRIES = 500
_LIKED_CACHE_TTL_S = 300


def _set_liked_cache_entry(plugin, track_id: str, liked: bool, now: float | None = None) -> None:
    """Write liked status via plugin._set_cached_liked or a bounded OrderedDict LRU fallback."""
    current = time.time() if now is None else now
    set_liked = getattr(plugin, "_set_cached_liked", None)
    if callable(set_liked):
        set_liked(track_id, liked, current)
        return
    cache = getattr(plugin, "_liked_cache", None)
    if not isinstance(cache, OrderedDict):
        cache = OrderedDict(cache.items()) if isinstance(cache, dict) else OrderedDict()
        plugin._liked_cache = cache
    expired = [k for k, (ts, _) in list(cache.items()) if (current - ts) >= _LIKED_CACHE_TTL_S]
    for k in expired:
        cache.pop(k, None)
    cache[track_id] = (current, bool(liked))
    cache.move_to_end(track_id)
    while len(cache) > _LIKED_CACHE_MAX_ENTRIES:
        cache.popitem(last=False)


async def check_tracks_liked(plugin, token: str, track_ids: list[str]) -> dict[str, bool]:
    """Batch-check saved status via Spotify's /me/library/contains endpoint with cache."""
    raw_ids = [str(tid).strip().split(":")[-1] for tid in track_ids if tid and str(tid).strip()]
    clean_ids = [tid for tid in dict.fromkeys(raw_ids) if tid]
    if not clean_ids:
        return {}
    result: dict[str, bool] = {}
    missing_ids: list[str] = []
    now = time.time()
    get_liked = getattr(plugin, "_get_cached_liked", None)
    for tid in clean_ids:
        if callable(get_liked):
            cached_flag = get_liked(tid, now)
            if cached_flag is not None:
                result[tid] = cached_flag
                continue
        elif tid in plugin._liked_cache and (now - plugin._liked_cache[tid][0]) < 300:
            result[tid] = plugin._liked_cache[tid][1]
            continue
        missing_ids.append(tid)

    if not missing_ids:
        return result

    for i in range(0, len(missing_ids), 40):
        chunk = missing_ids[i : i + 40]
        uris_str = ",".join(f"spotify:track:{tid}" for tid in chunk)
        try:
            res = await _exec(
                _spotify_api_request,
                "me/library/contains",
                token,
                "GET",
                {"uris": uris_str},
            )
            if isinstance(res, list):
                for tid, flag in zip(chunk, res, strict=False):
                    b_flag = bool(flag)
                    result[tid] = b_flag
                    _set_liked_cache_entry(plugin, tid, b_flag, now)
        except Exception as e:
            decky.logger.warning("me/library/contains check failed: %s", e)
    return result


async def annotate_tracks_liked(plugin, token: str, tracks: list[dict]) -> None:
    """Enrich a track collection with is_liked flags."""
    ids = [t.get("id") for t in tracks if t.get("id")]
    liked_map = await plugin._check_tracks_liked(token, ids)
    for t in tracks:
        tid = t.get("id")
        t["is_liked"] = bool(liked_map.get(tid, False)) if tid else False


async def toggle_like_track(plugin, track_id: str = "", liked: bool | None = None) -> dict:
    """Save or remove track from user's Liked Songs library."""
    target_id = (track_id or plugin._poll_track_id or "").strip()
    track_meta = getattr(plugin, "_track_meta", None) or {}
    from py_modules.domains.playback.local_player import get_local_player

    local_player = get_local_player(plugin)
    if target_id.startswith("local:") or (
        not track_id and (track_meta.get("is_local") or (local_player is not None and local_player.is_active))
    ):
        return {"ok": False, "error": "Not available for local files", "local": True}
    if target_id.startswith("spotify:track:"):
        target_id = target_id.split(":")[-1]
    if not target_id:
        return {"ok": False, "error": "No active track"}

    from py_modules.domains.library.offline import (
        enqueue_offline_mutation,
        is_offline_or_travel_mode,
    )

    offline = is_offline_or_travel_mode(plugin)
    token = None if offline else await plugin._ensure_token()
    if not offline and not token:
        return {"ok": False, "error": "Not authenticated"}

    if liked is None:
        if target_id == plugin._poll_track_id:
            target_liked = not plugin._is_liked
        elif offline:
            get_cached = getattr(plugin, "_get_cached_liked", None)
            cached_val = get_cached(target_id) if callable(get_cached) else None
            target_liked = not bool(cached_val)
        else:
            checked = await plugin._check_tracks_liked(token, [target_id])
            target_liked = not checked.get(target_id, False)
    else:
        target_liked = bool(liked)

    if offline and get_active_storage() is not None:
        mutation_type = "like_track" if target_liked else "unlike_track"
        enqueue_offline_mutation(
            mutation_type,
            f"track:{target_id}",
            {"track_id": target_id, "liked": target_liked},
        )
        now = time.time()
        _set_liked_cache_entry(plugin, target_id, target_liked, now)
        if target_id == plugin._poll_track_id:
            plugin._is_liked = target_liked
            if plugin._track_meta:
                plugin._track_meta["is_liked"] = target_liked
                await decky.emit("track_metadata", plugin._track_meta)
        return {"ok": True, "queued": True, "track_id": target_id, "is_liked": target_liked}

    if not token:
        return {
            "ok": False,
            "error": "Offline mode: local storage unavailable" if offline else "Not authenticated",
            "offline": bool(offline),
        }

    method = "PUT" if target_liked else "DELETE"
    try:
        await _exec(
            _spotify_api_request,
            "me/library",
            token,
            method,
            {"uris": f"spotify:track:{target_id}"},
        )
        now = time.time()
        _set_liked_cache_entry(plugin, target_id, target_liked, now)
        if target_id == plugin._poll_track_id:
            plugin._is_liked = target_liked
            if plugin._track_meta:
                plugin._track_meta["is_liked"] = target_liked
                await decky.emit("track_metadata", plugin._track_meta)
        return {"ok": True, "track_id": target_id, "is_liked": target_liked}
    except urllib.error.HTTPError as e:
        if getattr(e, "code", None) == 403:
            is_spotify_client = plugin._settings.get("audio_backend") == "spotify_client" and bool(
                getattr(plugin, "_spotify_client_process", None) and plugin._spotify_client_process.poll() is None
            )
            if is_spotify_client:
                try:
                    cdp_res = await _exec(
                        _cdp_toggle_like_track,
                        f"spotify:track:{target_id}",
                        target_liked,
                    )
                    if isinstance(cdp_res, dict) and cdp_res.get("ok"):
                        _set_liked_cache_entry(plugin, target_id, target_liked)
                        if target_id == plugin._poll_track_id:
                            plugin._is_liked = target_liked
                            if plugin._track_meta:
                                plugin._track_meta["is_liked"] = target_liked
                                await decky.emit("track_metadata", plugin._track_meta)
                        return {"ok": True, "track_id": target_id, "is_liked": target_liked}
                except Exception as cdp_err:
                    decky.logger.warning(
                        "toggle_like_track(%s) CDP fallback failed: %s",
                        target_id,
                        cdp_err,
                    )
            decky.logger.warning("toggle_like_track(%s) 403 Forbidden: %s", target_id, e)
            return {
                "ok": False,
                "error": "Spotify rejected library access (403 Forbidden). Re-authenticate in Settings or check Spotify Developer Mode allowlist.",  # noqa: E501
            }
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("toggle_like_track(%s) failed: %s", target_id, e)
        return {"ok": False, "error": str(e)}


def _resolve_cached_mix_uris(context_uri: str) -> list[str]:
    """Return cached track URIs for an algorithmic mix from discovery_mixes.json, or []."""
    if not context_uri or not isinstance(context_uri, str):
        return []
    target = context_uri.strip()
    if not target:
        return []
    pid = target.split(":")[-1] if ":" in target else target
    disk_cache = load_discovery_mixes_cache()
    mixes = disk_cache.get("mixes") if isinstance(disk_cache, dict) else None
    if not isinstance(mixes, list):
        return []
    for m in mixes:
        if not isinstance(m, dict):
            continue
        m_uri = str(m.get("uri") or "").strip()
        m_id = str(m.get("id") or "").strip()
        if (
            (m_uri and m_uri == target)
            or (m_id and pid and m_id == pid)
            or (m_uri and pid and m_uri.endswith(f":{pid}"))
        ):
            raw_uris = m.get("uris")
            if not (isinstance(raw_uris, list) and raw_uris) and isinstance(m.get("tracks"), list):
                raw_uris = [t.get("uri") for t in m["tracks"] if isinstance(t, dict) and t.get("uri")]
            clean = [u for u in (raw_uris or []) if isinstance(u, str) and u.strip()]
            if clean:
                return clean
    return []


def _build_uris_body(
    uris: list[str],
    offset_uri: str | None = None,
    position: int = 0,
    position_ms: int | None = None,
) -> dict:
    """Build a PUT /v1/me/player/play body using uris[] without context_uri."""
    body: dict = {}
    if offset_uri and offset_uri in uris:
        idx = uris.index(offset_uri)
        body["uris"] = uris[idx:]
        body["offset"] = {"position": 0}
    else:
        body["uris"] = list(uris)
        if position > 0:
            body["offset"] = {"position": position}
    if position_ms is not None and int(position_ms) > 0:
        body["position_ms"] = int(position_ms)
    return body


async def _try_cdp_play_fallback(plugin, body: dict) -> dict | None:
    """Attempt local CDP PlayerAPI.play fallback when spotify_client is running."""
    if not body or not is_spotify_client_running(plugin):
        return None
    ctx_uri = str(body.get("context_uri") or "").strip()
    uris = [str(u).strip() for u in (body.get("uris") or []) if str(u).strip()]
    try:
        if ctx_uri.startswith("spotify:playlist:"):
            res = await _exec(cdp_play_context, ctx_uri)
            if isinstance(res, dict) and res.get("ok"):
                return {"ok": True}
        elif ctx_uri:
            body_js = f"""
            const uri = {json.dumps(ctx_uri)};
            const playerApi = getService('PlayerAPI');
            if (!playerApi || typeof playerApi.play !== 'function') {{
              return {{ ok: false, error: 'PlayerAPI.play unavailable' }};
            }}
            try {{
              await playerApi.play({{ uri }}, {{}}, {{}});
              return {{ ok: true, uri }};
            }} catch (e) {{
              return {{ ok: false, error: e?.message || String(e) }};
            }}
            """
            res = await _exec(cdp_client.evaluate_with_registry, body_js)
            if isinstance(res, dict) and res.get("ok"):
                return {"ok": True}
        elif uris:
            body_js = f"""
            const uris = {json.dumps(uris)};
            const playerApi = getService('PlayerAPI');
            if (!playerApi || typeof playerApi.play !== 'function') {{
              return {{ ok: false, error: 'PlayerAPI.play unavailable' }};
            }}
            try {{
              await playerApi.play({{ uri: uris[0] }}, {{}}, {{}});
              if (uris.length > 1 && typeof playerApi.addToQueue === 'function') {{
                await playerApi.addToQueue(uris.slice(1).map((u) => ({{ uri: u }})));
              }}
              return {{ ok: true, count: uris.length }};
            }} catch (e) {{
              return {{ ok: false, error: e?.message || String(e) }};
            }}
            """
            res = await _exec(cdp_client.evaluate_with_registry, body_js)
            if isinstance(res, dict) and res.get("ok"):
                return {"ok": True}
    except Exception as e:
        decky.logger.warning("CDP playback fallback failed: %s", e)
    return None


async def play_tracks(
    plugin,
    context_uri: str | None = None,
    offset_uri: str | None = None,
    uris: list | None = None,
    position: int = 0,
    position_ms: int | None = None,
) -> dict:
    """Start playback of a context, URI list, or single track."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    # Handle flexible argument ordering if uris passed in place of offset_uri
    if isinstance(offset_uri, list):
        uris, offset_uri = offset_uri, None

    body = {}
    tried_cached_mix = False
    if context_uri:
        settings = getattr(plugin, "_settings", {}) or {}
        use_cached_mix = settings.get("audio_backend", "librespot") == "librespot" or not is_spotify_client_running(
            plugin
        )
        cached_uris = _resolve_cached_mix_uris(context_uri) if (use_cached_mix and not uris) else []
        if cached_uris:
            tried_cached_mix = True
            body = _build_uris_body(cached_uris, offset_uri, position, position_ms)
        else:
            body["context_uri"] = context_uri
            if offset_uri:
                body["offset"] = {"uri": offset_uri}
            elif position > 0:
                body["offset"] = {"position": position}
        plugin._context_uri = context_uri
    elif uris:
        body = _build_uris_body(uris, offset_uri, position, position_ms)
    elif offset_uri and str(offset_uri).strip():
        body["uris"] = [str(offset_uri).strip()]
    if body and position_ms is not None and int(position_ms) > 0:
        body["position_ms"] = int(position_ms)
    from py_modules.domains.playback.local_player import get_local_player

    local_player = get_local_player(plugin)
    if local_player is not None:
        await local_player.pause_if_active()
    await _maybe_wake_for_playback(plugin, check_running=False)

    async def _try_transfer(play_flag: bool) -> dict:
        try:
            return await plugin._auto_transfer_and_play(token, play=play_flag)
        except TypeError:
            return await plugin._auto_transfer_and_play(token)

    async def _resolve_fallback_uris(target_ctx: str) -> list[str]:
        resolved = _resolve_cached_mix_uris(target_ctx)
        if resolved:
            return resolved
        if target_ctx.startswith("spotify:playlist:"):
            pid = target_ctx.split(":")[-1]
            if pid:
                try:
                    from py_modules.domains.library.playlists import get_playlist_tracks

                    res = await get_playlist_tracks(plugin, pid, offset=0, fetch_all=False)
                    if isinstance(res, dict):
                        return [t["uri"] for t in (res.get("tracks") or []) if isinstance(t, dict) and t.get("uri")]
                except Exception as exc:
                    decky.logger.debug("play_tracks live playlist fallback failed for %s: %s", pid, exc)
        return []

    try:
        await _exec(
            _spotify_api_request,
            "me/player/play",
            token,
            "PUT",
            None,
            body,
        )
        _invalidate_optimistic_queue(plugin)
        return {"ok": True}
    except urllib.error.HTTPError as e:
        if e.code in (403, 404) and body.get("context_uri") and not tried_cached_mix:
            tried_cached_mix = True
            cached_uris = await _resolve_fallback_uris(context_uri or body["context_uri"])
            if cached_uris:
                body = _build_uris_body(cached_uris, offset_uri, position, position_ms)
                try:
                    await _exec(_spotify_api_request, "me/player/play", token, "PUT", None, body)
                    _invalidate_optimistic_queue(plugin)
                    return {"ok": True}
                except urllib.error.HTTPError as retry_err:
                    e = retry_err
                except Exception as retry_exc:
                    decky.logger.error("play_tracks cached mix retry failed: %s", retry_exc)
                    return {"ok": False, "error": str(retry_exc)}
        if e.code == 404:
            transfer_play = not bool(body)
            transfer_res = await _try_transfer(transfer_play)
            power_gov = getattr(plugin, "_power_governor", None)
            if (
                not transfer_res.get("ok")
                and power_gov is not None
                and (
                    getattr(power_gov, "engine_sleeping", False)
                    or (hasattr(plugin, "_is_engine_running") and not plugin._is_engine_running())
                )
            ):
                await power_gov.wake_for_playback()
                transfer_res = await _try_transfer(transfer_play)
            elif (
                not transfer_res.get("ok")
                and hasattr(plugin, "_is_engine_running")
                and not plugin._is_engine_running()
                and getattr(plugin, "_settings", {}).get("audio_backend", "librespot") == "librespot"
                and hasattr(plugin, "start_librespot")
            ):
                start_res = await plugin.start_librespot()
                if isinstance(start_res, dict) and start_res.get("ok"):
                    for _ in range(4):
                        await asyncio.sleep(0.3)
                        dev_res = await get_devices(plugin)
                        if dev_res.get("devices"):
                            transfer_res = await _try_transfer(transfer_play)
                            break
            if transfer_res.get("ok") and body:
                await asyncio.sleep(0.5)
                target_dev = transfer_res.get("device_id") or ""
                retry_params = {"device_id": target_dev} if target_dev else None
                try:
                    await _exec(
                        _spotify_api_request,
                        "me/player/play",
                        token,
                        "PUT",
                        retry_params,
                        body,
                    )
                    _invalidate_optimistic_queue(plugin)
                    return {"ok": True}
                except urllib.error.HTTPError as retry_err:
                    if (  # pragma: no cover -- tried_cached_mix already set in outer 404
                        retry_err.code in (403, 404) and body.get("context_uri") and not tried_cached_mix
                    ):
                        tried_cached_mix = True
                        cached_uris = await _resolve_fallback_uris(context_uri or body["context_uri"])
                        if cached_uris:
                            body = _build_uris_body(cached_uris, offset_uri, position, position_ms)
                            try:
                                await _exec(
                                    _spotify_api_request,
                                    "me/player/play",
                                    token,
                                    "PUT",
                                    retry_params,
                                    body,
                                )
                                _invalidate_optimistic_queue(plugin)
                                return {"ok": True}
                            except urllib.error.HTTPError as mix_err:
                                retry_err = mix_err
                            except Exception as mix_exc:
                                decky.logger.error("play_tracks retry cached mix failed: %s", mix_exc)
                                return {"ok": False, "error": str(mix_exc)}
                    cdp_res = await _try_cdp_play_fallback(plugin, body)
                    if cdp_res and cdp_res.get("ok"):
                        _invalidate_optimistic_queue(plugin)
                        return {"ok": True}
                    return {"ok": False, "error": _parse_spotify_error(retry_err)}
                except Exception as retry_exc:
                    decky.logger.error("play_tracks retry after transfer failed: %s", retry_exc)
                    return {"ok": False, "error": str(retry_exc)}
            if not transfer_res.get("ok") and body:
                cdp_res = await _try_cdp_play_fallback(plugin, body)
                if cdp_res and cdp_res.get("ok"):
                    _invalidate_optimistic_queue(plugin)
                    return {"ok": True}
            return transfer_res
        if e.code == 403 and body:
            cdp_res = await _try_cdp_play_fallback(plugin, body)
            if cdp_res and cdp_res.get("ok"):
                _invalidate_optimistic_queue(plugin)
                return {"ok": True}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except SpotifyRateLimitError as e:
        decky.logger.debug("play_tracks skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("play_tracks failed: %s", e)
        return {"ok": False, "error": str(e)}


def _read_dmi_attr(dmi_root: str, attr: str) -> str:
    """Safely read a DMI sysfs attribute, returning empty string on OSError."""
    try:
        with open(os.path.join(dmi_root, attr), encoding="utf-8") as f:
            return f.read().strip().lower()
    except OSError:
        return ""


def detect_host_hardware_label(
    dmi_root: str = "/sys/devices/virtual/dmi/id",
    sysfs_root: str = "/sys/class/power_supply",
) -> str:
    """Detect user-facing hardware label ('Steam Deck', 'Steam Machine', or 'Local Device')."""
    product_name = _read_dmi_attr(dmi_root, "product_name")
    board_name = _read_dmi_attr(dmi_root, "board_name")
    dmi_values = (product_name, board_name)

    if any(token in val for val in dmi_values for token in ("jupiter", "galileo", "steam deck")):
        return "Steam Deck"
    if any(token in val for val in dmi_values for token in ("steam machine", "fremont")):
        return "Steam Machine"

    try:
        has_battery, _ = read_power_supply_state(sysfs_root)
    except OSError:
        return "Local Device"

    return "Steam Machine" if not has_battery else "Local Device"


async def get_devices(plugin) -> dict:
    """Retrieve list of available Spotify Connect devices enriched with local engine metadata."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        data = await _exec(_spotify_api_request, "me/player/devices", token)
        devices = data.get("devices", []) if data else []
        settings = getattr(plugin, "_settings", {}) or {}
        local_hostname = socket.gethostname()
        local_device_name = settings.get("device_name") or local_hostname
        audio_backend = settings.get("audio_backend", "librespot")
        engine_running = plugin._is_engine_running() if hasattr(plugin, "_is_engine_running") else False
        power_gov = getattr(plugin, "_power_governor", None)
        engine_sleeping = bool(getattr(power_gov, "engine_sleeping", False))
        return {
            "ok": True,
            "devices": devices,
            "local_device_name": local_device_name,
            "local_hostname": local_hostname,
            "local_hardware_label": detect_host_hardware_label(),
            "audio_backend": audio_backend,
            "engine_running": engine_running,
            "engine_sleeping": engine_sleeping,
        }
    except SpotifyRateLimitError as e:
        decky.logger.debug("get_devices skipped due to rate limit: %s", e)
        return {"ok": False, "error": str(e)}
    except Exception as e:
        decky.logger.error("get_devices failed: %s", e)
        return {"ok": False, "error": str(e)}


def _match_local_device(devices: list, local_device_name: str) -> dict | None:
    """Find the local Steam Deck device in a Spotify Connect device list."""
    candidates = {
        c.strip().lower()
        for c in (local_device_name, "deckify", socket.gethostname())
        if isinstance(c, str) and c.strip()
    }
    for dev in devices:
        if not isinstance(dev, dict):
            continue
        name = (dev.get("name") or "").strip().lower()
        if name and name in candidates and dev.get("id"):
            return dev
    return None


async def pull_playback_to_deck(plugin) -> dict:
    """Wake local engine if needed, wait for Spotify Connect registration, and transfer playback."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    settings = getattr(plugin, "_settings", {}) or {}
    local_name = settings.get("device_name") or socket.gethostname()
    power_gov = getattr(plugin, "_power_governor", None)
    is_running = plugin._is_engine_running() if hasattr(plugin, "_is_engine_running") else False

    if power_gov is not None and (getattr(power_gov, "engine_sleeping", False) or not is_running):
        await power_gov.wake_for_playback()
    elif not is_running:
        if settings.get("audio_backend", "librespot") == "spotify_client" and hasattr(plugin, "start_spotify_client"):
            await plugin.start_spotify_client()
        else:
            await plugin.start_librespot()

    matched = None
    for attempt in range(10):
        if attempt > 0:
            await asyncio.sleep(0.4)
        dev_res = await get_devices(plugin)
        if not dev_res.get("ok"):
            continue
        matched = _match_local_device(dev_res.get("devices") or [], local_name)
        if matched is not None:
            break

    if matched is None:
        return {"ok": False, "error": "Local Steam Deck device did not register on Spotify Connect"}

    try:
        await _exec(
            _spotify_api_request,
            "me/player",
            token,
            "PUT",
            None,
            {"device_ids": [matched["id"]], "play": True},
        )
        return {"ok": True, "device": matched}
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("pull_playback_to_deck failed: %s", e)
        return {"ok": False, "error": str(e)}


async def transfer_playback(plugin, device_id: str) -> dict:
    """Transfer active playback to designated device ID."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        await _exec(
            _spotify_api_request,
            "me/player",
            token,
            "PUT",
            None,
            {"device_ids": [device_id]},
        )
        return {"ok": True}
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("transfer_playback failed: %s", e)
        return {"ok": False, "error": str(e)}


async def quick_play_pinned(plugin, uri: str, item_type: str = "playlist") -> dict:
    """Auto-wake engine if needed and start playback of a pinned playlist, album, or liked songs."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    if not isinstance(uri, str) or not uri.strip():
        return {"ok": False, "error": "Invalid playlist URI"}
    uri = uri.strip()

    power_gov = getattr(plugin, "_power_governor", None)
    is_running = plugin._is_engine_running() if hasattr(plugin, "_is_engine_running") else True
    if power_gov is not None and (getattr(power_gov, "engine_sleeping", False) or not is_running):
        await power_gov.wake_for_playback()
    elif not is_running:
        start_res = await plugin.start_librespot()
        if isinstance(start_res, dict) and start_res.get("ok"):
            for _ in range(4):
                await asyncio.sleep(0.3)
                dev_res = await get_devices(plugin)
                if dev_res.get("devices"):
                    break

    if item_type == "liked_songs" or uri in ("spotify:collection:tracks", "deckify:liked_songs"):
        try:
            data = await _exec(_spotify_api_request, "me/tracks", token, "GET", {"limit": 50})
        except urllib.error.HTTPError as e:
            return {"ok": False, "error": _parse_spotify_error(e)}
        except Exception as e:
            decky.logger.error("quick_play_pinned liked_songs fetch failed: %s", e)
            return {"ok": False, "error": str(e)}
        track_uris = [
            item["track"]["uri"]
            for item in (data.get("items") or [])
            if isinstance(item, dict) and isinstance(item.get("track"), dict) and item["track"].get("uri")
        ]
        if not track_uris:
            return {"ok": False, "error": "No liked songs found"}
        res = await play_tracks(plugin, uris=track_uris)
    else:
        res = await play_tracks(plugin, context_uri=uri)

    if res.get("ok"):
        plugin._poll_play_state = "playing"
        plugin._context_uri = uri
    return res


async def set_playback_speed(plugin, speed: float) -> dict:
    """Validate and apply podcast/audiobook playback speed via Official Spotify Client CDP."""
    if isinstance(speed, bool):
        return {"ok": False, "error": "Unsupported playback speed"}
    try:
        target_speed = float(speed)
    except (TypeError, ValueError):
        return {"ok": False, "error": "Unsupported playback speed"}
    if target_speed not in ALLOWED_PLAYBACK_SPEEDS:
        return {"ok": False, "error": "Unsupported playback speed"}

    if plugin._settings.get("audio_backend") != "spotify_client":
        return {
            "ok": False,
            "unsupported_backend": True,
            "error": "Playback speed requires the Official Spotify Client engine.",
        }

    try:
        res = await _exec(_cdp_set_playback_speed, target_speed)
    except Exception as e:
        decky.logger.error("set_playback_speed(%s) failed: %s", target_speed, e)
        return {"ok": False, "error": str(e)}

    if not isinstance(res, dict) or not res.get("ok"):
        return res if isinstance(res, dict) else {"ok": False, "error": "CDP setSpeed failed"}

    plugin._playback_speed = target_speed
    plugin._settings["preferred_podcast_speed"] = target_speed
    _save_settings(plugin._settings)
    await decky.emit("playback_speed_changed", {"speed": target_speed})
    return {"ok": True, "speed": target_speed}


async def play_ai_dj(
    plugin,
    uri: str = "spotify:playlist:37i9dQZF1EYkqdzj48dyYq",
) -> dict:
    """Start Spotify AI DJ playback via Official Spotify Client CDP PlayerAPI.play."""
    if not is_spotify_client_running(plugin):
        return {
            "ok": False,
            "requires_spotify_client": True,
            "error": "Spotify AI DJ requires the Official Spotify Client engine.",
        }
    clean_uri = str(uri or "spotify:playlist:37i9dQZF1EYkqdzj48dyYq").strip()
    if not clean_uri.startswith("spotify:playlist:"):
        return {"ok": False, "error": "Invalid AI DJ playlist URI"}
    try:
        res = await _exec(cdp_play_context, clean_uri)
    except Exception as e:
        decky.logger.error("play_ai_dj failed: %s", e)
        return {"ok": False, "error": str(e)}
    if isinstance(res, dict) and res.get("ok"):
        return {"ok": True, "uri": clean_uri}
    return res if isinstance(res, dict) else {"ok": False, "error": "Failed to start AI DJ"}
