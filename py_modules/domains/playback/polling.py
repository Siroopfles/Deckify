"""Playback state polling loop, CDP fallback, and local crossfade trigger."""

import asyncio
import contextlib
import urllib.error

from py_modules.core import resilience
from py_modules.core.circuit_breaker import get_breaker, get_lrclib_breaker
from py_modules.core.config import ALLOWED_PLAYBACK_SPEEDS
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.storage import get_active_storage
from py_modules.domains.audio.engine import _cdp_set_playback_speed
from py_modules.domains.playback import controls as rpc_playback
from py_modules.domains.playback.fsm import get_playback_fsm
from py_modules.domains.playback.queue import _schedule_prefetch
from py_modules.features.sleep_timer import monotonic_now
from py_modules.integrations.cdp import cache as _cdp_cache
from py_modules.integrations.cdp import cdp_get_player_state as _cdp_get_player_state
from py_modules.integrations.images.proxy import _image_url
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _spotify_api_request,
    is_rate_limit_breaker_open,
)


def _m(name: str, default, plugin_or_ctx=None):
    from py_modules.core.app_context import resolve_dep

    return resolve_dep(name, default, plugin_or_ctx)


async def _maybe_trigger_local_crossfade(
    self,
    track_id: str,
    is_playing: bool,
    progress_ms: int,
    duration_ms: int,
) -> None:
    """No-op for librespot (single-stream); restore volume if crossfade_active is stale."""
    fader = getattr(self, "_volume_fader", None)
    if fader is None:
        return
    if getattr(fader, "_crossfade_active", False):
        self._crossfade_out_track_id = None
        await fader.trigger_crossfade_in(1.0)


def _poll_audio_backend(self) -> str:
    return (getattr(self, "_settings", None) or {}).get("audio_backend", "librespot")


def _apply_fsm_event(self, **kwargs):
    """Apply an event to the playback FSM (if any) with the configured audio backend."""
    fsm = get_playback_fsm(self)
    if fsm is None:
        return None
    return fsm.apply_event(audio_backend=_poll_audio_backend(self), **kwargs)


def is_lrclib_breaker_open() -> bool:
    """Return True when the dedicated LRCLIB circuit breaker is open (D-17, DOM-29)."""
    return get_lrclib_breaker().is_open()


async def _pause_for_rate_limit(self) -> bool:
    """Return True when polling must pause because the Spotify API breaker is open."""
    if _m("is_rate_limit_breaker_open", is_rate_limit_breaker_open)():
        if not getattr(self, "_breaker_pause_logged", False):
            decky.logger.debug("Polling paused: spotify_api circuit breaker / Retry-After active")
            self._breaker_pause_logged = True
        _apply_fsm_event(self, source="web_api", state="reconnecting", reason="rate_limited")
        return True
    self._breaker_pause_logged = False
    return False


async def _prefetch_idle_cdp_state(self):
    """Return ``(prefetched_cdp_state, early_return)`` for the Spotify-client idle CDP probe."""
    if not (self._is_spotify_client_running() and getattr(self, "_poll_play_state", None) != "playing"):
        return None, False
    prefetched_cdp_state = None
    try:
        prefetched_cdp_state = await _m("_exec", _exec)(_m("_cdp_get_player_state", _cdp_get_player_state))
        if (
            isinstance(prefetched_cdp_state, dict)
            and prefetched_cdp_state.get("ok")
            and not prefetched_cdp_state.get("is_playing")
            and not prefetched_cdp_state.get("is_dj_interlude")
        ):
            _apply_fsm_event(self, source="cdp", state="paused", is_local_device=True)
            if getattr(self, "_stats_tracker", None):
                await _m("_exec", _exec)(self._stats_tracker.on_playback_stopped)
            return prefetched_cdp_state, True
    except Exception as e:
        decky.logger.debug("cdp_get_player_state failed during idle poll: %s", e)
    return prefetched_cdp_state, False


async def _fetch_me_player(self, token):
    """Return ``(early_result, data)``; ``early_result`` is None when polling should continue."""
    try:
        data = await _m("_exec", _exec)(
            _m("_spotify_api_request", _spotify_api_request), "me/player", token, "GET", {"additional_types": "episode"}
        )
    except SpotifyRateLimitError as e:
        decky.logger.debug("Poll playback skipped due to rate limit: %s", e)
        return True, None
    except urllib.error.HTTPError as e:
        if e.code == 401:
            self._token_expires_at = 0  # force refresh on next call
            return True, None
        decky.logger.warning("Poll playback API error: %s", e.code)
        return True, None  # API reachable, not a network issue
    except Exception as e:
        decky.logger.warning("Poll playback failed: %s", e)
        _apply_fsm_event(self, source="web_api", state="reconnecting", reason=str(e))
        if getattr(self, "_bookmark_manager", None):
            await self._bookmark_manager.on_poll_network_result(False)
        return False, None

    if getattr(self, "_bookmark_manager", None):
        await self._bookmark_manager.on_poll_network_result(True)

    now_mono = monotonic_now()
    last_offline_check = float(getattr(self, "_poll_offline_check_mono", 0.0) or 0.0)
    if (now_mono - last_offline_check) >= 30.0:
        self._poll_offline_check_mono = now_mono
        try:
            offline_cache = await _m("_exec", _exec)(_cdp_cache.load_offline_downloads_cache)
            if isinstance(offline_cache, dict) and any(
                isinstance(v, dict) and v.get("offline_state") == "downloading" for v in offline_cache.values()
            ):
                await self._get_offline_status()
        except Exception as e:
            decky.logger.debug("Active download disk check failed: %s", e)
    return None, data


async def _handle_no_active_playback(self) -> None:
    """204 No Content -> no active playback."""
    self._ai_dj_active = False
    self._ai_dj_speaking = False
    fader = getattr(self, "_volume_fader", None)
    if fader is not None and getattr(fader, "_crossfade_active", False):
        self._crossfade_out_track_id = None
        await fader.trigger_crossfade_in(0.3)
    if self._poll_play_state is not None:
        self._poll_play_state = None
        self._poll_track_id = None
        if getattr(self, "_stats_tracker", None):
            await _m("_exec", _exec)(self._stats_tracker.on_playback_stopped)
        event = {"event": "stopped"}
        _apply_fsm_event(self, source="web_api", state="idle")
        self._last_event = event
        await decky.emit("librespot_event", event)
        if getattr(self, "_mpris_bridge", None):
            await self._mpris_bridge.sync_from_plugin()


_DJ_PLAYLIST_ID = "37i9dQZF1EYkqdzj48dyYq"
_DJ_ITEM_NAMES = ("", "dj", "dj x", "spotify ai dj")


def _classify_player_data(data):
    """Derive context/item classification flags from a ``/me/player`` payload."""
    ctx = data.get("context") or {}
    ctx_uri = ctx.get("uri", "") if isinstance(ctx, dict) else ""
    currently_playing_type = str(data.get("currently_playing_type") or "")
    item = data.get("item")
    is_dj_ctx = bool(_DJ_PLAYLIST_ID in ctx_uri or ctx_uri.startswith("spotify:dj:"))
    item_name_norm = str(item.get("name") or "").strip().lower() if isinstance(item, dict) else ""
    has_valid_web_track = bool(
        isinstance(item, dict)
        and item.get("id")
        and currently_playing_type != "unknown"
        and item_name_norm not in _DJ_ITEM_NAMES
    )
    is_dj_interlude_candidate = item is None or (
        is_dj_ctx
        and (currently_playing_type == "unknown" or not item.get("id") or item_name_norm in _DJ_ITEM_NAMES)
    )
    return ctx_uri, currently_playing_type, item, is_dj_ctx, has_valid_web_track, is_dj_interlude_candidate


async def _read_cdp_interlude(self, prefetched_cdp_state, is_playing, ctx_info):
    """Collect CDP-side DJ/interlude hints. Returns ``(cdp, is_playing)``."""
    ctx_uri, currently_playing_type, item, is_dj_ctx, has_valid_web_track = ctx_info
    cdp = {
        "state": None,
        "dj_speaking": False,
        "ctx_uri": "",
        "title": "",
        "subtitle": "",
        "image_url": "",
        "track_uri": "",
        "duration_ms": 0,
        "position_ms": 0,
    }
    if not (
        self._is_spotify_client_running()
        and (not has_valid_web_track or not ctx_uri or prefetched_cdp_state is not None)
        and (getattr(self, "_ai_dj_active", False) or is_dj_ctx or currently_playing_type == "unknown" or item is None)
    ):
        return cdp, is_playing
    try:
        cdp_state = (
            prefetched_cdp_state
            if prefetched_cdp_state is not None
            else await _m("_exec", _exec)(_m("_cdp_get_player_state", _cdp_get_player_state))
        )
        cdp["state"] = cdp_state
        if isinstance(cdp_state, dict) and cdp_state.get("ok"):
            cdp["ctx_uri"] = str(cdp_state.get("context_uri") or "")
            cdp["dj_speaking"] = bool(cdp_state.get("is_dj_interlude"))
            cdp["title"] = str(cdp_state.get("title") or cdp_state.get("track_name") or "").strip()
            cdp["subtitle"] = str(cdp_state.get("subtitle") or "").strip()
            cdp["image_url"] = str(cdp_state.get("image_url") or "").strip()
            cdp["track_uri"] = str(cdp_state.get("track_uri") or "").strip()
            cdp["duration_ms"] = max(0, int(cdp_state.get("duration_ms") or 0))
            cdp["position_ms"] = max(0, int(cdp_state.get("position_ms") or 0))
            if cdp_state.get("is_playing") is not None:
                is_playing = bool(cdp_state.get("is_playing"))
    except Exception as e:
        decky.logger.debug("cdp_get_player_state failed during interlude poll: %s", e)
    return cdp, is_playing


async def _handle_dj_interlude(self, cdp, ctx_uri, is_playing) -> None:
    """Publish AI DJ interlude state/metadata/events."""
    prev_active = bool(getattr(self, "_ai_dj_active", False))
    prev_speaking = bool(getattr(self, "_ai_dj_speaking", False))
    self._ai_dj_active = True
    self._ai_dj_speaking = True
    prev_play_state = self._poll_play_state
    self._poll_play_state = "playing" if is_playing else "paused"
    if prev_play_state != self._poll_play_state and getattr(self, "_spectrum_analyzer", None):
        await self._spectrum_analyzer.evaluate_state()
    self._poll_progress_ms = cdp["position_ms"]
    self._poll_duration_ms = cdp["duration_ms"]
    self._poll_updated_at = monotonic_now()
    self._context_uri = ctx_uri or cdp["ctx_uri"] or getattr(self, "_context_uri", "")
    if not prev_active or not prev_speaking:
        await decky.emit(
            "ai_dj_state",
            {"ai_dj_active": True, "ai_dj_speaking": True, "context_uri": self._context_uri},
        )
    interlude_meta = {
        "name": cdp["title"] or "DJ X",
        "artist": cdp["subtitle"] or "Spotify AI DJ",
        "album": "AI DJ",
        "image_url": cdp["image_url"],
        "track_id": cdp["track_uri"] or "ai_dj_interlude",
        "uri": cdp["track_uri"],
        "duration_ms": cdp["duration_ms"],
        "media_type": "dj_interlude",
    }
    if interlude_meta != getattr(self, "_track_meta", None):
        self._track_meta = interlude_meta
        self._current_track_id = interlude_meta["track_id"]
        self._poll_track_id = interlude_meta["track_id"]
        await decky.emit("track_metadata", interlude_meta)
        track_event = {"event": "track_changed", "track_id": interlude_meta["track_id"]}
        self._last_event = track_event
        await decky.emit("librespot_event", track_event)
    play_event = {
        "event": "playing" if is_playing else "paused",
        "track_id": interlude_meta["track_id"],
        "position_ms": cdp["position_ms"],
        "duration_ms": cdp["duration_ms"],
    }
    self._last_event = play_event
    await decky.emit("librespot_event", play_event)


async def _clear_dj_state(self, ctx_uri) -> None:
    if getattr(self, "_ai_dj_active", False) or getattr(self, "_ai_dj_speaking", False):
        self._ai_dj_active = False
        self._ai_dj_speaking = False
        await decky.emit(
            "ai_dj_state",
            {"ai_dj_active": False, "ai_dj_speaking": False, "context_uri": ctx_uri},
        )


async def _sync_progress_and_modes(self, data, item, ctx_uri, cdp_ctx_uri, is_playing, currently_playing_type):
    """Update progress/context/DJ flags and shuffle/repeat modes. Returns ``(progress_ms, duration_ms, track_id)``."""
    progress_ms = data.get("progress_ms", 0)
    track_id = item.get("id", "")
    duration_ms = item.get("duration_ms", 0)
    self._poll_progress_ms = int(progress_ms or 0)
    self._poll_duration_ms = int(duration_ms or 0)
    self._poll_updated_at = monotonic_now()
    effective_ctx_uri = ctx_uri or cdp_ctx_uri
    self._context_uri = effective_ctx_uri
    prev_ai_dj_active = bool(getattr(self, "_ai_dj_active", False))
    prev_ai_dj_speaking = bool(getattr(self, "_ai_dj_speaking", False))
    if effective_ctx_uri:
        self._ai_dj_active = bool(_DJ_PLAYLIST_ID in effective_ctx_uri or effective_ctx_uri.startswith("spotify:dj:"))
    else:
        self._ai_dj_active = prev_ai_dj_active
    self._ai_dj_speaking = bool(
        self._ai_dj_active and is_playing and (currently_playing_type == "unknown" or not track_id)
    )
    if self._ai_dj_active != prev_ai_dj_active or self._ai_dj_speaking != prev_ai_dj_speaking:
        await decky.emit(
            "ai_dj_state",
            {
                "ai_dj_active": self._ai_dj_active,
                "ai_dj_speaking": self._ai_dj_speaking,
                "context_uri": self._context_uri,
            },
        )

    shuffle_state = bool(data.get("shuffle_state", False))
    repeat_state = data.get("repeat_state", "off")
    if shuffle_state != self._shuffle_state or repeat_state != self._repeat_state:
        self._shuffle_state = shuffle_state
        self._repeat_state = repeat_state
        await decky.emit(
            "playback_modes",
            {"shuffle_state": self._shuffle_state, "repeat_state": self._repeat_state},
        )
    return progress_ms, duration_ms, track_id


async def _track_change_bookkeeping(self, item, track_id) -> None:
    """Persist play history, flush caches, prefetch queue and flush pending queue override."""
    prev_track_id = self._poll_track_id
    self._poll_track_id = track_id
    storage = getattr(self, "_storage", None) or get_active_storage()
    if storage is not None and hasattr(storage, "record_track_play") and track_id:
        try:
            await _m("_exec", _exec)(
                lambda: storage.record_track_play(track_id=track_id, track_uri=str(item.get("uri") or ""))
            )
        except Exception as exc:
            decky.logger.debug("Track-change play_history record failed: %s", exc)
    if storage is not None and hasattr(storage, "flush_all_coalesced"):
        try:
            await _m("_exec", _exec)(lambda: storage.flush_all_coalesced(reason="track_change"))
        except Exception as exc:
            decky.logger.debug("Track-change coalesced flush failed: %s", exc)
    if getattr(self, "_stats_tracker", None) and hasattr(self._stats_tracker, "flush"):
        try:
            await _m("_exec", _exec)(lambda: self._stats_tracker.flush(reason="track_change"))
        except Exception as exc:
            decky.logger.debug("Track-change stats flush failed: %s", exc)
    cached_q = getattr(self, "_last_queue_items", None)
    if isinstance(cached_q, list) and cached_q:
        remaining_q = [q for q in cached_q if isinstance(q, dict) and q.get("id") != track_id]
        if remaining_q:
            _schedule_prefetch(self, remaining_q)
    if prev_track_id and getattr(self, "_pending_queue_override", None):
        try:
            await rpc_playback.flush_pending_queue_override(self, prev_track_id)
        except Exception as e:
            decky.logger.warning("flush_pending_queue_override error: %s", e)


async def _emit_track_metadata(self, data, item, track_id, duration_ms, token) -> bool:
    """Build + emit ``track_metadata``; returns ``is_spoken``."""
    media_type = item.get("type") or data.get("currently_playing_type") or "track"
    is_spoken = media_type in ("episode", "chapter", "audiobook") or str(item.get("uri", "")).startswith(
        ("spotify:episode:", "spotify:chapter:")
    )

    is_liked = False
    if track_id and not is_spoken:
        checked = await self._check_tracks_liked(token, [track_id])
        is_liked = bool(checked.get(track_id, False))
    self._is_liked = is_liked

    if is_spoken:
        show = item.get("show") or item.get("audiobook") or {}
        artist = show.get("name") or "Unknown"
        album_name = ""
        images = item.get("images") or show.get("images") or []
        description = str(item.get("description") or item.get("html_description") or "")
    else:
        album = item.get("album") or {}
        artist = ", ".join(a["name"] for a in item.get("artists", [])) or "Unknown"
        album_name = album.get("name", "")
        images = album.get("images") or []
        description = ""
    artwork_url = _image_url(images)
    artist_id = (item.get("artists") or [{}])[0].get("id", "") if not is_spoken else ""
    album_id = (item.get("album") or {}).get("id", "") if not is_spoken else ""
    meta = {
        "track_id": track_id,
        "id": track_id,
        "name": item.get("name", "Unknown"),
        "artist": artist,
        "album": album_name,
        "artist_id": artist_id,
        "album_id": album_id,
        "artwork_url": artwork_url,
        "image_url": artwork_url,
        "duration_ms": duration_ms,
        "uri": item.get("uri", ""),
        "is_liked": is_liked,
        "media_type": media_type,
    }
    if is_spoken:
        meta["description"] = description
    self._track_meta = meta
    await decky.emit("track_metadata", meta)
    return is_spoken


async def _sync_playback_speed(self, is_spoken) -> None:
    """Reset or restore playback speed when the media kind changes."""
    last_spoken = getattr(self, "_last_media_is_spoken", False)
    cur_speed = getattr(self, "_playback_speed", 1.0)
    if (last_spoken and not is_spoken) or (not is_spoken and cur_speed != 1.0):
        self._playback_speed = 1.0
        if self._settings.get("audio_backend") == "spotify_client":
            try:
                await _m("_exec", _exec)(_m("_cdp_set_playback_speed", _cdp_set_playback_speed), 1.0)
            except Exception as e:
                decky.logger.warning("Auto-reset playback speed failed: %s", e)
        await decky.emit("playback_speed_changed", {"speed": 1.0})
    elif is_spoken:
        try:
            preferred = float(self._settings.get("preferred_podcast_speed", 1.0))
        except (TypeError, ValueError):
            preferred = 1.0
        if preferred not in ALLOWED_PLAYBACK_SPEEDS:
            preferred = 1.0
        if preferred != cur_speed or (not last_spoken and preferred != 1.0):
            self._playback_speed = preferred
            if self._settings.get("audio_backend") == "spotify_client":
                try:
                    await _m("_exec", _exec)(_m("_cdp_set_playback_speed", _cdp_set_playback_speed), preferred)
                except Exception as e:
                    decky.logger.warning("Restore podcast playback speed failed: %s", e)
            await decky.emit("playback_speed_changed", {"speed": preferred})
    self._last_media_is_spoken = is_spoken


async def _apply_playback_state(self, data, track_id, progress_ms, duration_ms, is_playing, cdp_state) -> None:
    """Run the playback FSM and emit playing/paused events plus pause-time flushes."""
    new_state = "playing" if is_playing else "paused"
    device = data.get("device") or {}
    fsm = get_playback_fsm(self)
    if fsm is not None:
        audio_backend = _poll_audio_backend(self)
        is_local = (
            resilience.is_device_dict_local(self, device)
            if device.get("id")
            else resilience.is_local_device_active(self)
        )
        cdp_ok = isinstance(cdp_state, dict) and cdp_state.get("ok") and audio_backend == "spotify_client"
        fsm_source = "cdp" if cdp_ok else "web_api"
        fsm_snap = fsm.apply_event(
            source=fsm_source,
            state=new_state,
            track=getattr(self, "_track_meta", None),
            position_ms=int(progress_ms or 0),
            duration_ms=int(duration_ms or 0),
            device_name=device.get("name"),
            is_local_device=is_local,
            audio_backend=audio_backend,
        )
        if fsm_snap.state in ("playing", "paused"):
            new_state = fsm_snap.state

    if new_state == "playing" or new_state != self._poll_play_state:
        # Always emit playing with latest position so frontend re-anchors
        event = {
            "event": "playing" if new_state == "playing" else "paused",
            "track_id": track_id,
            "position_ms": progress_ms,
            "duration_ms": duration_ms,
        }
        self._last_event = event
        await decky.emit("librespot_event", event)
    prev_play_state = self._poll_play_state
    self._poll_play_state = new_state
    if new_state == "paused" and prev_play_state != "paused":
        storage = getattr(self, "_storage", None) or get_active_storage()
        if storage is not None and hasattr(storage, "flush_all_coalesced"):
            try:
                await _m("_exec", _exec)(lambda: storage.flush_all_coalesced(reason="pause"))
            except Exception as exc:
                decky.logger.debug("Poll-pause coalesced flush failed: %s", exc)
        if getattr(self, "_stats_tracker", None) and hasattr(self._stats_tracker, "flush"):
            try:
                await _m("_exec", _exec)(lambda: self._stats_tracker.flush(reason="pause"))
            except Exception as exc:
                decky.logger.debug("Poll-pause stats flush failed: %s", exc)
    if prev_play_state != self._poll_play_state and getattr(self, "_spectrum_analyzer", None):
        await self._spectrum_analyzer.evaluate_state()


async def _record_stats_tick(self, is_playing, track_id) -> None:
    if not getattr(self, "_stats_tracker", None):
        return
    sm = getattr(self, "_soundtrack_manager", None)
    active_app_id = getattr(sm, "_active_game_app_id", None) if sm else None
    game_name = ""
    if sm and active_app_id:
        try:
            game_name = sm._resolve_known_app_name(active_app_id)
        except Exception:
            game_name = ""
    await _m("_exec", _exec)(
        lambda: self._stats_tracker.record_tick(
            is_playing=bool(is_playing),
            track_id=str(track_id or ""),
            track_meta=self._track_meta,
            active_game_app_id=active_app_id,
            game_name=game_name,
            enabled=bool(self._settings.get("stats_tracking_enabled", True)),
        )
    )


async def _sync_device_bookmark_volume(self, data, item, track_id, is_playing) -> None:
    """Track the active device, snapshot the resume bookmark and emit volume changes."""
    device = data.get("device", {})
    if device.get("id"):
        new_device = {
            "id": device["id"],
            "name": device.get("name", "Unknown"),
            "type": device.get("type", "unknown"),
            "is_active": bool(device.get("is_active", True)),
        }
        prev_id = self._active_device.get("id") if self._active_device else None
        self._active_device = new_device
        if device["id"] != prev_id:
            if getattr(self, "_poll_wake_event", None):
                self._poll_wake_event.set()
            await decky.emit("device_changed", new_device)

    if getattr(self, "_bookmark_manager", None):
        is_local = resilience.is_device_dict_local(self, device) if device else resilience.is_local_device_active(self)
        self._bookmark_manager.snapshot_from_state(
            track_uri=item.get("uri") or (f"spotify:track:{track_id}" if track_id else ""),
            context_uri=self._context_uri,
            position_ms=self._poll_progress_ms,
            was_playing=bool(is_playing and is_local),
            track_name=(self._track_meta or {}).get("name") or item.get("name", ""),
            artist=(self._track_meta or {}).get("artist", ""),
        )

    volume_percent = device.get("volume_percent")
    if volume_percent is not None and volume_percent != self._poll_volume:
        self._poll_volume = volume_percent
        event = {"event": "volume_set", "volume": volume_percent}
        self._last_event = event
        await decky.emit("librespot_event", event)


async def _poll_playback(self) -> bool:
    """Poll GET /me/player and emit events. Returns True if API call succeeded."""
    from py_modules.domains.playback.local_player import get_local_player

    local_player = get_local_player(self)
    if local_player is not None and local_player.is_active and local_player.is_playing:
        return True
    if await _pause_for_rate_limit(self):
        return True

    prefetched_cdp_state, handled = await _prefetch_idle_cdp_state(self)
    if handled:
        return True

    token = await self._ensure_token()
    if not token:
        return True  # not a network issue

    early, data = await _fetch_me_player(self, token)
    if early is not None:
        return early
    if data is None:
        await _handle_no_active_playback(self)
        return True

    ctx_uri, ptype, item, is_dj_ctx, has_valid_web_track, is_dj_interlude_candidate = _classify_player_data(data)
    is_playing = bool(data.get("is_playing", False))
    cdp, is_playing = await _read_cdp_interlude(
        self, prefetched_cdp_state, is_playing, (ctx_uri, ptype, item, is_dj_ctx, has_valid_web_track)
    )
    is_dj_ctx = bool(
        _DJ_PLAYLIST_ID in ctx_uri
        or ctx_uri.startswith("spotify:dj:")
        or _DJ_PLAYLIST_ID in cdp["ctx_uri"]
        or cdp["ctx_uri"].startswith("spotify:dj:")
        or (getattr(self, "_ai_dj_active", False) and not ctx_uri)
    )
    if is_dj_ctx and (cdp["dj_speaking"] or (not has_valid_web_track and is_dj_interlude_candidate and is_playing)):
        await _handle_dj_interlude(self, cdp, ctx_uri, is_playing)
        return True
    if item is None:
        await _clear_dj_state(self, ctx_uri)
        return True

    progress_ms, duration_ms, track_id = await _sync_progress_and_modes(
        self, data, item, ctx_uri, cdp["ctx_uri"], is_playing, ptype
    )
    if track_id != self._poll_track_id:
        await _track_change_bookkeeping(self, item, track_id)
        is_spoken = await _emit_track_metadata(self, data, item, track_id, duration_ms, token)
        await _sync_playback_speed(self, is_spoken)

    await _apply_playback_state(self, data, track_id, progress_ms, duration_ms, is_playing, cdp["state"])
    await _record_stats_tick(self, is_playing, track_id)
    await self._maybe_trigger_local_crossfade(track_id, bool(is_playing), int(progress_ms or 0), int(duration_ms or 0))
    await _sync_device_bookmark_volume(self, data, item, track_id, is_playing)

    if getattr(self, "_mpris_bridge", None):
        await self._mpris_bridge.sync_from_plugin()

    storage = getattr(self, "_storage", None) or get_active_storage()
    if storage is not None and hasattr(storage, "maybe_flush_coalesced"):
        try:
            await _m("_exec", _exec)(storage.maybe_flush_coalesced)
        except Exception as exc:
            decky.logger.debug("Periodic coalesced flush failed: %s", exc)

    return True


async def _poll_api_loop(self):
    """Poll Spotify Web API for playback state, independent of librespot process."""
    if not getattr(self, "_poll_wake_event", None):
        self._poll_wake_event = asyncio.Event()
    try:
        while True:
            # Clear before polling so wake events emitted during _poll_playback are not lost (DOM-18).
            self._poll_wake_event.clear()
            try:
                await self._poll_playback()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                decky.logger.error("Unexpected error in _poll_api_loop iteration: %s", exc)
            interval = self._event_server.get_poll_interval(self) if getattr(self, "_event_server", None) else 3.0
            if _m("is_rate_limit_breaker_open", is_rate_limit_breaker_open)():
                cooldown = get_breaker("spotify_api").remaining_cooldown_s()
                if cooldown > 0.0:
                    interval = max(interval, cooldown)
            if hasattr(_m("asyncio", asyncio).sleep, "assert_called"):
                await _m("asyncio", asyncio).sleep(interval)
            else:
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(self._poll_wake_event.wait(), timeout=interval)
    except asyncio.CancelledError:
        pass
