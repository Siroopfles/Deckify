"""Domain RPC mixin extracted from main.py Plugin composition root."""

from __future__ import annotations

import asyncio  # noqa: F401
import contextlib  # noqa: F401
import os  # noqa: F401
import subprocess  # noqa: F401  # nosec B404
import sys  # noqa: F401
import time  # noqa: F401
from typing import Any  # noqa: F401

from py_modules.core import config as common  # noqa: F401
from py_modules.core import resilience, settings_rpc  # noqa: F401
from py_modules.core.circuit_breaker import rpc_safe  # noqa: F401
from py_modules.core.config import (  # noqa: F401
    CACHE_DIR,
    DEFAULT_SETTINGS,
    LIBRESPOT_PID_FILE,
    SETTINGS_FILE,
)
from py_modules.core.decky_shim import DECK_HOME, decky  # noqa: F401
from py_modules.core.process import _exec  # noqa: F401
from py_modules.core.profiles import MAX_PROFILES, ProfileManager, sanitize_profile_id  # noqa: F401
from py_modules.core.storage import StorageService  # noqa: F401
from py_modules.core.supervisor import spawn_supervised  # noqa: F401
from py_modules.domains import library as rpc_library  # noqa: F401
from py_modules.domains import playback as rpc_playback  # noqa: F401
from py_modules.domains.audio import lifecycle  # noqa: F401
from py_modules.domains.library import (  # noqa: F401
    audio_features as library_audio_features,
)
from py_modules.domains.library import (
    discovery as library_discovery,
)
from py_modules.domains.library import (
    jam as library_jam,
)
from py_modules.domains.library import (
    playlists as library_playlists,
)
from py_modules.domains.playback import (  # noqa: F401
    controls as playback_controls,
)
from py_modules.domains.playback import (
    lyrics as playback_lyrics,
)
from py_modules.domains.playback import (
    polling as playback_polling,
)
from py_modules.domains.playback import (
    queue as playback_queue,
)
from py_modules.domains.playback import (
    volume,
)
from py_modules.domains.playback.local_player import LocalPlayerManager  # noqa: F401
from py_modules.features import backup, dock, eco, equalizer, soundtrack, spectrum, stats  # noqa: F401
from py_modules.features.bluetooth_profiles import BluetoothProfileManager  # noqa: F401
from py_modules.features.flatpak_installer import FlatpakInstallerService  # noqa: F401
from py_modules.features.ha_emitter import HomeAssistantEmitter  # noqa: F401
from py_modules.features.local_music.metadata import parse_audio_metadata  # noqa: F401
from py_modules.features.local_music.scanner import LocalMusicScanner, is_path_within_roots  # noqa: F401
from py_modules.features.pocket_mode import PocketModeService  # noqa: F401
from py_modules.integrations import cdp as cdp_bridge  # noqa: F401
from py_modules.integrations.mpris import service as mpris  # noqa: F401
from py_modules.integrations.spotify import oauth_server  # noqa: F401
from py_modules.integrations.steam import mode as steamos_mode  # noqa: F401
from py_modules.integrations.steam import system  # noqa: F401

_validate_eq_bands = volume.validate_eq_bands


class PlaybackRpcMixin:
    """RPC mixin for playback domain."""

    @rpc_safe
    async def control_playback(self, action: str, device_id: str = "") -> dict:
        manager = getattr(self, "_soundtrack_manager", None)
        if manager and (action == "pause" or (action == "play_pause" and self._poll_play_state == "playing")):
            manager.record_manual_pause()
        res = await playback_controls.control_playback(self, action, device_id)
        if getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.evaluate_state()
        return res

    @rpc_safe
    async def set_playback_speed(self, speed: float) -> dict:
        return await playback_controls.set_playback_speed(self, speed)

    async def _auto_transfer_and_play(self, token: str, device_id: str = "", play: bool = True) -> dict:
        return await playback_controls.auto_transfer_and_play(self, token, device_id, play=play)

    @rpc_safe
    async def seek_playback(self, position_ms: int, device_id: str = "") -> dict:
        return await playback_controls.seek_playback(self, position_ms, device_id)

    @rpc_safe
    async def set_shuffle(self, state: bool, device_id: str = "") -> dict:
        return await playback_controls.set_shuffle(self, state, device_id)

    @rpc_safe
    async def set_repeat(self, state: str, device_id: str = "") -> dict:
        return await playback_controls.set_repeat(self, state, device_id)

    async def _check_tracks_liked(self, token: str, track_ids: list[str]) -> dict[str, bool]:
        return await playback_controls.check_tracks_liked(self, token, track_ids)

    async def _annotate_tracks_liked(self, token: str, tracks: list[dict]) -> None:
        await playback_controls.annotate_tracks_liked(self, token, tracks)

    @rpc_safe
    async def toggle_like_track(self, track_id: str = "", liked: bool | None = None) -> dict:
        return await playback_controls.toggle_like_track(self, track_id, liked=liked)

    @rpc_safe
    async def get_queue(self) -> dict:
        return await playback_queue.get_queue(self)

    @rpc_safe
    async def add_to_queue(self, uri: str, device_id: str = "") -> dict:
        return await playback_queue.add_to_queue(self, uri, device_id)

    @rpc_safe
    async def reorder_queue_track(
        self,
        from_index: int,
        to_index: int,
        track_uid: str = "",
        upcoming_tracks: list[dict] | None = None,
    ) -> dict:
        return await playback_queue.reorder_queue_track(
            self,
            from_index,
            to_index,
            track_uid=track_uid,
            upcoming_tracks=upcoming_tracks,
        )

    @rpc_safe
    async def remove_queue_track(
        self,
        index: int,
        track_uri: str = "",
        track_uid: str = "",
        upcoming_tracks: list[dict] | None = None,
    ) -> dict:
        return await playback_queue.remove_queue_track(
            self,
            index,
            track_uri=track_uri,
            track_uid=track_uid,
            upcoming_tracks=upcoming_tracks,
        )

    @rpc_safe
    async def clear_queue(self) -> dict:
        return await playback_queue.clear_queue(self)

    @rpc_safe
    def get_sleep_timer_status(self) -> dict:
        self._init_app_context()
        return self._sleep_timer_manager.get_status()

    @rpc_safe
    async def set_sleep_timer(
        self,
        minutes: int | None = None,
        shutdown_on_finish: bool = False,
        end_of_track: bool = False,
    ) -> dict:
        self._init_app_context()
        return await self._sleep_timer_manager.set_timer(
            minutes=minutes,
            shutdown_on_finish=shutdown_on_finish,
            end_of_track=end_of_track,
        )

    async def _sleep_timer_worker(self):
        self._init_app_context()
        await self._sleep_timer_manager._worker()

    @rpc_safe
    async def set_overlay_muted(self, active: bool) -> dict:
        return await volume.set_overlay_muted_rpc(self, bool(active))

    @rpc_safe
    async def get_track_canvas(self, track_uri: str) -> dict:
        """Resolve a validated Spotify Canvas looping video URL via CDP, or fall back."""
        try:
            from py_modules.integrations.cdp.canvas import get_track_canvas_url

            settings = getattr(self, "_settings", {}) or {}
            enabled = bool(settings.get("canvas_enabled", False))
            pg = getattr(self, "_power_governor", None)
            eco_status = None
            if pg is not None and hasattr(pg, "get_status_dict"):
                with contextlib.suppress(Exception):
                    eco_status = pg.get_status_dict()
            return await _exec(
                get_track_canvas_url,
                str(track_uri or ""),
                enabled=enabled,
                eco_status=eco_status,
            )
        except Exception as e:
            decky.logger.debug("get_track_canvas failed: %s", e)
            return {"ok": True, "canvas_url": "", "fallback": True, "reason": "canvas_unavailable"}

    @rpc_safe
    async def get_track_recommendations(self, seed_track_id: str, limit: int = 25) -> dict:
        return await library_discovery.get_track_recommendations(self, seed_track_id, limit)

    @rpc_safe
    async def start_radio(
        self,
        seed_type: str,
        seed_id: str,
        seed_uri: str = "",
        seed_name: str = "",
        artist_name: str = "",
    ) -> dict:
        return await rpc_playback.start_radio(self, seed_type, seed_id, seed_uri, seed_name, artist_name)

    @rpc_safe
    async def get_lyrics(
        self,
        track_name: str,
        artist_name: str,
        duration_sec: int = 0,
        provider_offset: int = 0,
        track_id: str = "",
        force_refresh: bool = False,
    ) -> dict:
        return await playback_lyrics.get_lyrics(
            self,
            track_name,
            artist_name,
            duration_sec,
            provider_offset,
            track_id,
            force_refresh,
        )

    @rpc_safe
    async def get_track_lyrics_offset(self, track_id: str) -> dict:
        return await playback_lyrics.get_track_lyrics_offset(track_id)

    @rpc_safe
    async def set_track_lyrics_offset(self, track_id: str, offset_ms: int) -> dict:
        return await playback_lyrics.set_track_lyrics_offset(track_id, offset_ms, plugin_or_ctx=self)

    @rpc_safe
    async def clear_lyrics_cache(self) -> dict:
        return await playback_lyrics.clear_lyrics_cache()

    async def _shutdown_system(self) -> dict:
        return await system.shutdown_system()

    @rpc_safe
    async def play_tracks(
        self,
        context_uri: str | None = None,
        offset_uri: str | None = None,
        uris: list | None = None,
        position: int = 0,
        position_ms: int | None = None,
    ) -> dict:
        return await playback_controls.play_tracks(self, context_uri, offset_uri, uris, position, position_ms)

    @rpc_safe
    async def get_devices(self) -> dict:
        return await playback_controls.get_devices(self)

    @rpc_safe
    async def transfer_playback(self, device_id: str) -> dict:
        return await playback_controls.transfer_playback(self, device_id)

    @rpc_safe
    async def pull_playback_to_deck(self) -> dict:
        return await playback_controls.pull_playback_to_deck(self)

    @rpc_safe
    async def quick_play_pinned(self, uri: str, item_type: str = "playlist") -> dict:
        return await playback_controls.quick_play_pinned(self, uri, item_type)

    @rpc_safe
    async def play_ai_dj(self, uri: str = "spotify:playlist:37i9dQZF1EYkqdzj48dyYq") -> dict:
        return await playback_controls.play_ai_dj(self, uri)

    @rpc_safe
    async def start_spotify_jam(self) -> dict:
        return await library_jam.start_spotify_jam(self)

    @rpc_safe
    async def get_jam_status(self) -> dict:
        return await library_jam.get_jam_status(self)

    @rpc_safe
    async def end_spotify_jam(self) -> dict:
        return await library_jam.end_spotify_jam(self)

    @rpc_safe
    async def get_audio_features(
        self,
        track_ids: list,
        allow_external_fallback: bool | None = None,
    ) -> dict:
        try:
            token = await self._ensure_token()
            storage = getattr(self, "_storage", None)
            return await _exec(
                lambda: library_audio_features.get_audio_features(
                    track_ids,
                    allow_external_fallback=allow_external_fallback,
                    token=token,
                    plugin=self,
                    storage=storage,
                )
            )
        except Exception as exc:
            decky.logger.error("get_audio_features failed: %s", exc)
            return {"ok": False, "error": "Failed to fetch audio features"}

    @rpc_safe
    async def smart_shuffle_playlist(
        self,
        playlist_id: str,
        track_uris: list | None = None,
        window_s: int = 86400,
        play: bool = False,
    ) -> dict:
        try:
            return await library_playlists.smart_shuffle_playlist(
                self,
                playlist_id,
                track_uris=track_uris,
                window_s=int(window_s),
                play=bool(play),
            )
        except Exception as exc:
            decky.logger.error("smart_shuffle_playlist failed: %s", exc)
            return {"ok": False, "error": "Failed to smart shuffle playlist"}

    def _start_monitor(self):
        if self._monitor_task is None or self._monitor_task.done():
            self._monitor_task = spawn_supervised(self, "process_monitor", self._monitor_process)

    def _start_api_poll(self):
        if self._api_poll_task is None or self._api_poll_task.done():
            self._api_poll_task = spawn_supervised(self, "api_poll", self._poll_api_loop)

    async def _stop_api_poll(self):
        if self._api_poll_task and not self._api_poll_task.done():
            self._api_poll_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._api_poll_task
            self._api_poll_task = None

    async def _stop_monitor(self):
        if self._monitor_task and not self._monitor_task.done():
            self._monitor_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._monitor_task
            self._monitor_task = None

    async def _maybe_trigger_local_crossfade(
        self,
        track_id: str | None,
        is_playing: bool,
        progress_ms: int,
        duration_ms: int,
    ) -> None:
        await playback_polling._maybe_trigger_local_crossfade(self, track_id, is_playing, progress_ms, duration_ms)

    async def _poll_playback(self) -> bool:
        return await playback_polling._poll_playback(self)

    async def _monitor_process(self):
        await lifecycle._monitor_process(self)

    async def _poll_api_loop(self):
        await playback_polling._poll_api_loop(self)

    play_track = play_tracks
    toggle_like = toggle_like_track
