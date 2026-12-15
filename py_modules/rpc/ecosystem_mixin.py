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
from py_modules.features.cutscene import CutsceneDetector  # noqa: F401
from py_modules.features.flatpak_installer import FlatpakInstallerService  # noqa: F401
from py_modules.features.ha_emitter import HomeAssistantEmitter  # noqa: F401
from py_modules.features.local_music.metadata import parse_audio_metadata  # noqa: F401
from py_modules.features.local_music.scanner import LocalMusicScanner, is_path_within_roots  # noqa: F401
from py_modules.features.pocket_mode import PocketModeService  # noqa: F401
from py_modules.integrations import cdp as cdp_bridge  # noqa: F401
from py_modules.integrations.mpris import service as mpris  # noqa: F401
from py_modules.integrations.spotify import oauth_server  # noqa: F401
from py_modules.integrations.steam import mode as steamos_mode  # noqa: F401
from py_modules.integrations.steam import system, vdf_parser  # noqa: F401

_validate_eq_bands = volume.validate_eq_bands


class EcosystemRpcMixin:
    """RPC mixin for ecosystem domain."""

    def _get_soundtrack_manager(self) -> soundtrack.SoundtrackManager:
        if not getattr(self, "_soundtrack_manager", None):
            self._soundtrack_manager = soundtrack.SoundtrackManager(self)
        if getattr(self, "_bt_profile_manager", None) is None:
            self._bt_profile_manager = BluetoothProfileManager(self)
        if getattr(self, "_cutscene_detector", None) is None:
            self._cutscene_detector = CutsceneDetector(self)
        return self._soundtrack_manager

    @rpc_safe
    async def get_installed_games(self, force_refresh: bool = False) -> list:
        try:
            return await asyncio.get_running_loop().run_in_executor(
                None, vdf_parser.get_installed_games, bool(force_refresh)
            )
        except Exception as e:
            decky.logger.error("get_installed_games failed: %s", e)
            return []

    @rpc_safe
    async def get_game_soundtrack_profiles(self) -> dict:
        return dict(self._get_soundtrack_manager().get_profiles())

    @rpc_safe
    async def save_game_soundtrack_profile(self, app_id: int, profile: dict) -> dict:
        return await soundtrack.save_game_soundtrack_profile_rpc(self, app_id, profile)

    @rpc_safe
    async def delete_game_soundtrack_profile(self, app_id: int) -> dict:
        return await soundtrack.delete_game_soundtrack_profile_rpc(self, app_id)

    @rpc_safe
    async def bind_current_music_to_game(self, app_id: int, app_name: str = "") -> dict:
        return await soundtrack.bind_current_music_to_game_rpc(self, app_id, app_name)

    @rpc_safe
    async def handle_app_lifetime_event(self, app_id: int, running: bool) -> dict:
        return await soundtrack.handle_app_lifetime_event_rpc(self, app_id, running)

    def _get_voice_search_service(self):
        svc = getattr(self, "_voice_search_service", None)
        if svc is None:
            from py_modules.features.voice.service import VoiceSearchService

            svc = VoiceSearchService(self)
            self._voice_search_service = svc
        return svc

    @rpc_safe
    async def get_voice_search_status(self) -> dict:
        """Return offline voice search capability and current state snapshot."""
        try:
            status = await self._get_voice_search_service().get_status()
            return {"ok": True, **status}
        except Exception as e:
            decky.logger.error("get_voice_search_status failed: %s", e)
            return {"ok": False, "error": "Failed to read voice search status"}

    @rpc_safe
    async def list_voice_sources(self) -> dict:
        """Enumerate available PipeWire microphone sources (excluding .monitor sinks)."""
        try:
            from py_modules.features.voice.engine import list_mic_sources

            sources = await list_mic_sources()
            return {"ok": True, "sources": sources}
        except Exception as e:
            decky.logger.error("list_voice_sources failed: %s", e)
            return {"ok": False, "error": "Failed to list microphone sources"}

    @rpc_safe
    async def start_voice_search(self, trigger_source: str = "ui") -> dict:
        """Start offline voice capture or toggle-stop if already listening."""
        try:
            return await self._get_voice_search_service().start(source=str(trigger_source or "ui"))
        except Exception as e:
            decky.logger.error("start_voice_search failed: %s", e)
            return {"ok": False, "error": "Failed to start voice search"}

    @rpc_safe
    async def stop_voice_search(self) -> dict:
        """Request immediate stop of any active offline voice capture."""
        try:
            return self._get_voice_search_service().stop()
        except Exception as e:
            decky.logger.error("stop_voice_search failed: %s", e)
            return {"ok": False, "error": "Failed to stop voice search"}

    @rpc_safe
    async def download_voice_model(self, model_id: str) -> dict:
        """Validate model_id and download a SHA256-verified Whisper GGML model."""
        try:
            from py_modules.features.voice.models import download_model, validate_model_id

            valid_id = validate_model_id(model_id)
            return await _exec(download_model, valid_id)
        except Exception as e:
            decky.logger.error("download_voice_model failed: %s", e)
            return {"ok": False, "error": "Failed to download voice model"}

    @rpc_safe
    async def delete_voice_model(self, model_id: str) -> dict:
        """Validate model_id and safely remove an installed Whisper GGML model."""
        try:
            from py_modules.features.voice.models import delete_voice_model, validate_model_id

            valid_id = validate_model_id(model_id)
            return await _exec(delete_voice_model, valid_id)
        except Exception as e:
            decky.logger.error("delete_voice_model failed: %s", e)
            return {"ok": False, "error": "Failed to delete voice model"}

    @rpc_safe
    async def install_voice_binary(self, url: str, sha256: str) -> dict:
        """Download and SHA256-verify an external STT binary into CACHE_DIR/voice_bin."""
        try:
            from py_modules.features.voice.models import install_binary

            dest_path = os.path.join(str(CACHE_DIR), "voice_bin", "whisper-cli")
            return await _exec(install_binary, url, sha256, dest_path)
        except Exception as e:
            decky.logger.error("install_voice_binary failed: %s", e)
            return {"ok": False, "error": "Failed to install voice binary"}

    def _get_pocket_mode(self) -> PocketModeService:
        svc = getattr(self, "_pocket_mode", None)
        if svc is None:
            svc = PocketModeService()
            self._pocket_mode = svc
        return svc

    def _get_ha_emitter(self) -> HomeAssistantEmitter:
        svc = getattr(self, "_ha_emitter", None)
        if svc is None:
            svc = HomeAssistantEmitter()
            self._ha_emitter = svc
        return svc

    def _get_flatpak_installer(self) -> FlatpakInstallerService:
        svc = getattr(self, "_flatpak_installer", None)
        if svc is None:
            svc = FlatpakInstallerService(emit_fn=lambda ev, data: decky.emit(ev, data))
            self._flatpak_installer = svc
        return svc

    @rpc_safe
    async def enter_pocket_mode(self, auto_triggered: bool = False) -> dict:
        """Activate OLED Pocket Mode and dim system backlight with crash-safe snapshot."""
        try:
            sm = getattr(self, "_soundtrack_manager", None)
            is_game_running = bool(getattr(sm, "_active_app_id", None))
            ds = getattr(self, "_dock_switcher", None)
            is_docked = bool(getattr(self, "_tv_mode_active", False) or getattr(ds, "is_docked", False))
            res = await _exec(
                self._get_pocket_mode().enter,
                is_game_running=is_game_running,
                is_docked=is_docked,
                auto_triggered=bool(auto_triggered),
            )
            if res.get("ok"):
                with contextlib.suppress(Exception):
                    await decky.emit("pocket_mode_changed", res)
            return res
        except Exception as e:
            decky.logger.error("pocket_mode transition failed: %s", e)
            return {"ok": False, "error": "Failed to update Pocket Mode"}

    @rpc_safe
    async def exit_pocket_mode(self) -> dict:
        """Deactivate Pocket Mode and restore previous backlight brightness."""
        try:
            res = await _exec(self._get_pocket_mode().exit)
            if res.get("ok"):
                with contextlib.suppress(Exception):
                    await decky.emit("pocket_mode_changed", res)
            return res
        except Exception as e:
            decky.logger.error("pocket_mode transition failed: %s", e)
            return {"ok": False, "error": "Failed to update Pocket Mode"}

    @rpc_safe
    async def get_pocket_mode_status(self) -> dict:
        """Return current Pocket Mode backlight state."""
        try:
            return await _exec(self._get_pocket_mode().get_status)
        except Exception as e:
            decky.logger.error("get_pocket_mode_status failed: %s", e)
            return {"ok": False, "error": "Failed to read Pocket Mode status"}

    @rpc_safe
    async def send_wol_packet(
        self,
        mac: str,
        broadcast_ip: str = "255.255.255.255",
        port: int = 9,
    ) -> dict:
        """Send a pure-stdlib 102-byte Wake-on-LAN UDP magic packet."""
        try:
            from py_modules.features.wol import send_magic_packet

            return await _exec(send_magic_packet, mac, broadcast_ip, int(port))
        except Exception as e:
            decky.logger.error("send_wol_packet failed: %s", e)
            return {"ok": False, "error": "Failed to send Wake-on-LAN packet"}

    @rpc_safe
    async def check_wol_host_status(self, host: str, check_port: int = 22) -> dict:
        """Check whether a Wake-on-LAN host is reachable via TCP or ping."""
        try:
            from py_modules.features.wol import check_host_reachable

            return await _exec(check_host_reachable, host, int(check_port))
        except Exception as e:
            decky.logger.error("check_wol_host_status failed: %s", e)
            return {"ok": False, "error": "Failed to check Wake-on-LAN host status"}

    @rpc_safe
    async def save_ha_secrets(
        self,
        webhook_token: str | None = None,
        mqtt_username: str | None = None,
        mqtt_password: str | None = None,
    ) -> dict:
        """Persist Home Assistant credentials into 0o600 ha_secrets.json (never logged)."""
        try:
            saved = await _exec(
                self._get_ha_emitter().save_secrets,
                webhook_token=webhook_token,
                mqtt_username=mqtt_username,
                mqtt_password=mqtt_password,
            )
            return {
                "ok": True,
                "has_webhook_token": bool(saved.get("webhook_token")),
                "has_mqtt_credentials": bool(saved.get("mqtt_username") or saved.get("mqtt_password")),
            }
        except Exception as e:
            decky.logger.error("save_ha_secrets failed: %s", e)
            return {"ok": False, "error": "Failed to save Home Assistant credentials"}

    @rpc_safe
    async def clear_ha_secrets(self) -> dict:
        """Remove persisted Home Assistant credentials file."""
        try:
            await _exec(self._get_ha_emitter().clear_secrets)
            return {"ok": True, "has_webhook_token": False, "has_mqtt_credentials": False}
        except Exception as e:
            decky.logger.error("clear_ha_secrets failed: %s", e)
            return {"ok": False, "error": "Failed to clear Home Assistant credentials"}

    @rpc_safe
    async def get_ha_status(self) -> dict:
        """Return Home Assistant emitter configuration flags without exposing secret values."""
        try:
            secrets = await _exec(self._get_ha_emitter().load_secrets)
            settings = getattr(self, "_settings", {}) or {}
            return {
                "ok": True,
                "enabled": bool(settings.get("ha_enabled", False)),
                "has_webhook_token": bool(secrets.get("webhook_token")),
                "has_mqtt_credentials": bool(secrets.get("mqtt_username") or secrets.get("mqtt_password")),
                "webhook_configured": bool(str(settings.get("ha_webhook_url") or "").strip()),
                "mqtt_configured": bool(str(settings.get("ha_mqtt_host") or "").strip()),
                "allow_non_local": bool(settings.get("ha_allow_non_local", False)),
                "privacy_redact": bool(settings.get("ha_privacy_redact", False)),
            }
        except Exception as e:
            decky.logger.error("get_ha_status failed: %s", e)
            return {"ok": False, "error": "Failed to read Home Assistant status"}

    @rpc_safe
    async def test_ha_emit(self) -> dict:
        """Send an immediate test event through configured HA Webhook/MQTT channels."""
        try:
            settings = getattr(self, "_settings", {}) or {}
            return await self._get_ha_emitter().emit_test(settings)
        except Exception as e:
            decky.logger.error("test_ha_emit failed: %s", e)
            return {"ok": False, "error": "Failed to send Home Assistant test event"}

    @rpc_safe
    async def get_spotify_flatpak_status(self, refresh: bool = False) -> dict:
        """Return Spotify Flatpak detection and installer state."""
        try:
            status = await _exec(self._get_flatpak_installer().get_status, refresh=bool(refresh))
            return {"ok": True, **status}
        except Exception as e:
            decky.logger.error("get_spotify_flatpak_status failed: %s", e)
            return {"ok": False, "error": "Failed to read Spotify Flatpak status"}

    @rpc_safe
    async def start_spotify_flatpak_install(self) -> dict:
        """Start a UID 1000 user-scope Spotify Flatpak installation."""
        try:
            return await self._get_flatpak_installer().start_install()
        except Exception as e:
            decky.logger.error("start_spotify_flatpak_install failed: %s", e)
            return {"ok": False, "error": "Failed to start Spotify Flatpak installation"}

    @rpc_safe
    async def cancel_spotify_flatpak_install(self) -> dict:
        """Cancel an in-progress Spotify Flatpak installation."""
        try:
            return await self._get_flatpak_installer().cancel_install()
        except Exception as e:
            decky.logger.error("cancel_spotify_flatpak_install failed: %s", e)
            return {"ok": False, "error": "Failed to cancel Spotify Flatpak installation"}
