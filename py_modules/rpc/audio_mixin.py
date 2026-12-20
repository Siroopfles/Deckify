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
from py_modules.domains.playback import (  # noqa: F401
    controls as playback_controls,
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


def _save_settings(settings: dict[str, Any], settings_file: str | None = None) -> None:
    common._save_settings(settings, settings_file or SETTINGS_FILE)


class AudioRpcMixin:
    """RPC mixin for audio domain."""

    def _is_librespot_running(self) -> bool:
        return self._process is not None and self._process.poll() is None

    def _is_spotify_client_running(self) -> bool:
        return cdp_bridge.is_spotify_client_running(self)

    def _is_engine_running(self) -> bool:
        if self._settings.get("audio_backend") == "spotify_client":
            return self._is_spotify_client_running()
        return self._is_librespot_running()

    async def _configure_pipewire_clock(self, unlock_lossless: bool) -> None:
        await volume.configure_pipewire_clock(unlock_lossless)

    def _write_spotify_client_prefs(self) -> None:
        lifecycle._write_spotify_client_prefs(self)

    async def _sync_spotify_client_quality_cdp(self, quality: str) -> None:
        await lifecycle._sync_spotify_client_quality_cdp(self, quality)

    async def _sync_spotify_client_crossfade_cdp(self, crossfade_seconds: int) -> None:
        await lifecycle._sync_spotify_client_crossfade_cdp(self, crossfade_seconds)

    @rpc_safe
    async def start_spotify_client(self) -> dict:
        return await lifecycle.start_spotify_client(self)

    @rpc_safe
    async def stop_spotify_client(self) -> dict:
        return await lifecycle.stop_spotify_client(self)

    @rpc_safe
    async def start_librespot(self) -> dict:
        return await lifecycle.start_librespot(self)

    @rpc_safe
    async def stop_librespot(self) -> dict:
        return await lifecycle.stop_librespot(self)

    @rpc_safe
    async def switch_audio_backend(self, backend: str) -> dict:
        return await self.set_setting("audio_backend", backend)

    async def _clear_active_eq_preview(self) -> None:
        await soundtrack.clear_active_eq_preview_rpc(self)

    @rpc_safe
    async def set_volume(self, volume_percent: int) -> dict:
        return await volume.set_volume(self, volume_percent)

    @rpc_safe
    async def trigger_ducking(self, active: bool, reason: str = "game", app_id: int | None = None) -> dict:
        return await volume.trigger_ducking_rpc(self, active, reason=reason, app_id=app_id)

    @rpc_safe
    async def get_ducking_state(self) -> dict:
        return await volume.get_ducking_state_rpc(self)

    async def _apply_equalizer_preset(self, preset: str) -> dict:
        return await volume.apply_equalizer_preset(self, preset)

    @rpc_safe
    async def set_eq_bands(self, bands: list[float]) -> dict:
        return await volume.set_eq_bands_rpc(self, bands)

    @rpc_safe
    async def preview_eq_bands(self, bands: list[float]) -> dict:
        return await volume.preview_eq_bands_rpc(self, bands)

    @rpc_safe
    async def clear_eq_preview(self) -> dict:
        return await volume.clear_eq_preview_rpc(self)

    @rpc_safe
    async def set_eq_preamp(self, mode: str, preamp_db: float) -> dict:
        """Configure global EQ preamp mode ('auto' | 'manual') and manual dB override (DSP-01)."""
        norm_mode = "manual" if str(mode).lower() == "manual" else "auto"
        clamped_db = equalizer.clamp_preamp_db(preamp_db)
        settings = getattr(self, "_settings", None)
        if not isinstance(settings, dict):
            self._settings = {}
            settings = self._settings
        settings["eq_preamp_mode"] = norm_mode
        settings["eq_preamp_db"] = clamped_db
        _save_settings(settings)
        eq_mgr = getattr(self, "_equalizer_manager", None)
        if eq_mgr is not None and eq_mgr.is_active:
            preset = str(settings.get("eq_preset", "flat") or "flat")
            custom_bands = settings.get("eq_custom_bands")
            bands = eq_mgr._resolve_preset_bands(preset, custom_bands)
            await eq_mgr._apply_pw_cli_params(bands)
        return {
            "ok": True,
            "eq_preamp_mode": norm_mode,
            "eq_preamp_db": clamped_db,
        }

    def _get_bt_profile_manager(self) -> BluetoothProfileManager:
        mgr = getattr(self, "_bt_profile_manager", None)
        if mgr is None:
            mgr = BluetoothProfileManager(self)
            self._bt_profile_manager = mgr
        return mgr

    @rpc_safe
    async def get_bt_audio_profiles(self) -> dict:
        mgr = self._get_bt_profile_manager()
        profiles = mgr.get_profiles()
        return {
            "ok": True,
            "profiles": profiles,
            "active_bt_prefix": getattr(mgr, "_active_bt_prefix", None),
        }

    @rpc_safe
    async def save_bt_audio_profile(self, sink_or_prefix: str, profile: dict) -> dict:
        mgr = self._get_bt_profile_manager()
        try:
            saved = mgr.save_profile(sink_or_prefix, profile if isinstance(profile, dict) else {})
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        return {"ok": True, "profile": saved, "profiles": mgr.get_profiles()}

    @rpc_safe
    async def delete_bt_audio_profile(self, prefix: str) -> dict:
        mgr = self._get_bt_profile_manager()
        return mgr.delete_profile(prefix)

    @rpc_safe
    async def save_current_bt_device_profile(self, sink_name: str, display_name: str = "") -> dict:
        mgr = self._get_bt_profile_manager()
        try:
            saved = mgr.save_current_device_as_profile(sink_name, display_name=display_name)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        return {"ok": True, "profile": saved, "profiles": mgr.get_profiles()}

    @rpc_safe
    async def set_sink_latency_offset(self, sink_key: str, offset_ms: int) -> dict:
        """Persist clamped AV latency offset (-500..+500 ms) for a sink key or global fallback (DSP-05)."""
        key = str(sink_key or "").strip()
        try:
            raw_int = int(round(float(offset_ms)))
        except (TypeError, ValueError):
            raw_int = 0
        clamped = max(-500, min(500, raw_int))
        settings = getattr(self, "_settings", None)
        if not isinstance(settings, dict):
            self._settings = {}
            settings = self._settings
        if not key or key.lower() == "global":
            settings["audio_latency_offset_ms"] = clamped
        else:
            sink_map = settings.get("sink_latency_offsets")
            if not isinstance(sink_map, dict):
                sink_map = {}
            sink_map[key] = clamped
            settings["sink_latency_offsets"] = sink_map
        _save_settings(settings)
        mgr = self._get_bt_profile_manager()
        return {
            "ok": True,
            "sink_key": key or "global",
            "offset_ms": clamped,
            "effective_latency_offset_ms": mgr.resolve_effective_latency_offset_ms(
                None if (not key or key.lower() == "global") else key
            ),
        }

    @rpc_safe
    async def get_effective_latency_offset(self, sink_name: str | None = None) -> dict:
        mgr = self._get_bt_profile_manager()
        offset_ms = mgr.resolve_effective_latency_offset_ms(sink_name)
        return {
            "ok": True,
            "sink_name": sink_name,
            "offset_ms": offset_ms,
        }

    @rpc_safe
    async def get_audio_sinks(self) -> dict:
        return await volume.get_audio_sinks(self)

    @rpc_safe
    async def set_audio_sink(self, sink_name: str) -> dict:
        return await volume.set_audio_sink(sink_name, plugin=self)

    @rpc_safe
    async def set_device_volume(self, device_id: str, volume_percent: int) -> dict:
        return await volume.set_device_volume(self, device_id, volume_percent)

    async def _kill_spotify_client(self):
        await lifecycle._kill_spotify_client(self)

    async def _kill_librespot(self):
        await lifecycle._kill_librespot(self)

    def _kill_stale_librespot(self):
        lifecycle._kill_stale_librespot(self)

    @staticmethod
    def _write_pid(pid: int):
        lifecycle._write_pid(pid)

    @staticmethod
    def _clear_pid():
        lifecycle._clear_pid()

    async def _refresh_audio_stream_info(self) -> None:
        await volume.refresh_audio_stream_info(self)

    async def _set_pa_volume_percent(self, percent: int) -> bool:
        return await volume.set_pa_volume_percent(self, percent)

    async def _boost_pa_volume(self):
        await volume.boost_pa_volume(self)
