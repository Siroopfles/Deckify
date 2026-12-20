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


class SettingsRpcMixin:
    """RPC mixin for settings domain."""

    @rpc_safe
    async def get_status(self) -> dict:
        return await settings_rpc.get_status(self)

    @rpc_safe
    async def set_tv_mode_active(self, active: bool) -> dict:
        self._tv_mode_active = bool(active)
        dock_switcher = getattr(self, "_dock_switcher", None)
        if dock_switcher is not None and callable(getattr(dock_switcher, "on_tv_mode_changed", None)):
            try:
                await dock_switcher.on_tv_mode_changed(self._tv_mode_active)
            except Exception as err:
                decky.logger.warning("Dock TV mode hook failed: %s", err)
        if getattr(self, "_spectrum_analyzer", None) is not None:
            await self._spectrum_analyzer.set_tv_open(self._tv_mode_active)
        return {"ok": True, "active": self._tv_mode_active}

    @rpc_safe
    async def get_tv_context(self) -> dict:
        ctx = await dock.get_tv_hardware_context(self)
        return {"ok": True, **ctx}

    @rpc_safe
    async def get_steamos_mode(self) -> dict:
        detector = steamos_mode.SteamOSModeDetector()
        snap = detector.snapshot()
        return {
            "ok": True,
            "mode": snap.mode,
            "drm_connected": snap.drm_connected,
            "has_battery": snap.has_battery,
            "overlay_active": snap.overlay_active,
            "cdp_polling_active": snap.cdp_polling_active,
            "chords_default_active": snap.chords_default_active,
            "audio_daemon_active": snap.audio_daemon_active,
            "desktop_chords_opt_in": bool(self._settings.get("desktop_chords_opt_in", False)),
        }

    @rpc_safe
    async def get_settings(self) -> dict:
        return await settings_rpc.get_settings(self)

    def _public_settings_payload(self) -> dict:
        return settings_rpc._public_settings_payload(self)

    @rpc_safe
    async def set_setting(self, key: str, value) -> dict:
        return await settings_rpc.set_setting(self, key, value)

    @rpc_safe
    async def get_deprecation_warnings(self) -> dict:
        return await settings_rpc.get_deprecation_warnings(self)

    @rpc_safe
    async def get_feature_statuses(self) -> dict:
        """Return runtime kill-switch and quarantine statuses for all 12 optional subsystems."""
        self._init_app_context()
        return self._feature_registry.get_statuses()

    @rpc_safe
    async def set_feature_enabled(self, feature_id: str, enabled: bool) -> dict:
        """Toggle an optional subsystem kill-switch live at runtime."""
        self._init_app_context()
        return await self._feature_registry.set_enabled(feature_id, enabled)

    @rpc_safe
    async def get_spotify_client_auth_status(self) -> dict:
        return await system.get_client_auth_status()

    @rpc_safe
    async def get_resilience_status(self) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        return self._bookmark_manager.get_status_dict(self)

    @rpc_safe
    async def restore_bookmark(self) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        return await self._bookmark_manager.restore_held_bookmark()

    @rpc_safe
    async def dismiss_bookmark(self) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        return await self._bookmark_manager.dismiss_held_bookmark()

    @rpc_safe
    async def get_mpris_status(self) -> dict:
        if not getattr(self, "_mpris_bridge", None):
            self._mpris_bridge = mpris.MprisBridge(self)
        return self._mpris_bridge.get_status_dict()

    @rpc_safe
    async def get_listening_stats(self, time_range: str = "all_time") -> dict:
        return await settings_rpc.get_listening_stats(self, time_range=time_range)

    @rpc_safe
    async def reset_listening_stats(self) -> dict:
        return await settings_rpc.reset_listening_stats(self)

    @rpc_safe
    async def create_profile_backup(
        self,
        source: str = "backups",
        scope: str = "full",
        ui_state: dict[str, Any] | None = None,
    ) -> dict:
        return await settings_rpc.create_profile_backup(
            self, source=source, scope=scope, ui_state=ui_state
        )

    @rpc_safe
    async def run_safe_mode_diagnostics(self) -> dict:
        return await settings_rpc.run_safe_mode_diagnostics(self)

    @rpc_safe
    async def activate_safe_mode(
        self,
        feature_ids: list[str],
        allow_override: bool = False,
    ) -> dict:
        return await settings_rpc.activate_safe_mode(
            self, feature_ids, allow_override=allow_override
        )

    @rpc_safe
    async def restore_safe_mode_snapshot(self) -> dict:
        return await settings_rpc.restore_safe_mode_snapshot(self)

    @rpc_safe
    async def get_safe_mode_status(self) -> dict:
        return await settings_rpc.get_safe_mode_status(self)

    @rpc_safe
    async def list_profile_backups(self, source: str = "backups") -> dict:
        return await settings_rpc.list_profile_backups(self, source=source)

    @rpc_safe
    async def preview_profile_backup(self, filename: str, source: str = "backups") -> dict:
        return await settings_rpc.preview_profile_backup(self, filename, source=source)

    @rpc_safe
    async def restore_profile_backup(
        self,
        filename: str,
        mode: str = "merge",
        source: str = "backups",
        allow_unverified: bool = False,
    ) -> dict:
        return await settings_rpc.restore_profile_backup(
            self, filename, mode=mode, source=source, allow_unverified=allow_unverified
        )

    @rpc_safe
    async def delete_profile_backup(self, filename: str, source: str = "backups") -> dict:
        return await settings_rpc.delete_profile_backup(self, filename, source=source)

    @rpc_safe
    async def get_cache_usage(self) -> dict:
        quota_mb = int(self._settings.get("cache_quota_mb", 500) or 500)
        storage = getattr(self, "_storage", None)
        if storage is None:
            return {
                "ok": False,
                "error": "Storage not initialized",
                "used_bytes": 0,
                "used_mb": 0.0,
                "quota_mb": quota_mb,
                "entry_count": 0,
            }
        usage = storage.get_cache_usage(quota_mb=quota_mb)
        return {"ok": True, **usage}

    @rpc_safe
    async def clear_all_cache(self) -> dict:
        storage = getattr(self, "_storage", None)
        if storage is None:
            return {"ok": False, "error": "Storage not initialized", "cleared_entries": 0, "freed_bytes": 0}
        res = storage.clear_all_cache()
        return {"ok": True, **res}

    @rpc_safe
    async def get_storage_usage(self) -> dict:
        return await settings_rpc.get_storage_usage(self)

    @rpc_safe
    async def clear_image_cache(self) -> dict:
        return await settings_rpc.clear_image_cache(self)

    @rpc_safe
    async def clear_spotify_cache(self) -> dict:
        return await settings_rpc.clear_spotify_cache(self)

    @rpc_safe
    async def get_decky_health(self) -> dict:
        return await settings_rpc.get_decky_health(self)

    @rpc_safe
    async def factory_reset(self, preserve_backups: bool = True) -> dict:
        return await settings_rpc.factory_reset(self, preserve_backups=preserve_backups)

    @rpc_safe
    async def export_diagnostics_zip(self) -> dict:
        return await settings_rpc.export_diagnostics_zip(self)

    def _get_profiles_manager(self) -> ProfileManager:
        pm = getattr(self, "_profiles_manager", None)
        if pm is None:
            settings_dir = os.path.dirname(os.path.abspath(SETTINGS_FILE))
            pm = ProfileManager(settings_dir)
            pm.load_or_migrate(legacy_settings=self._settings)
            self._profiles_manager = pm
        return pm

    @staticmethod
    def _strip_profile_secrets(profiles: list[dict]) -> list[dict]:
        sanitized: list[dict] = []
        for entry in profiles:
            if not isinstance(entry, dict):
                continue
            sanitized.append(
                {k: v for k, v in entry.items() if k not in ("access_token", "refresh_token", "token_expires_at")}
            )
        return sanitized

    @rpc_safe
    async def get_profiles(self) -> dict:
        pm = self._get_profiles_manager()
        profiles = self._strip_profile_secrets(pm.list_profiles())
        return {
            "ok": True,
            "active_profile_id": pm.get_active_profile_id(),
            "profiles": profiles,
            "max_profiles": MAX_PROFILES,
        }

    @rpc_safe
    async def switch_profile(self, profile_id: str) -> dict:
        try:
            pid = sanitize_profile_id(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        return await oauth_server.switch_active_profile(self, pid)

    @rpc_safe
    async def remove_profile(self, profile_id: str) -> dict:
        try:
            pid = sanitize_profile_id(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        pm = self._get_profiles_manager()
        prev_active = pm.get_active_profile_id()
        res = pm.remove_profile(pid)
        if not res.get("ok"):
            return res
        storage = getattr(self, "_storage", None)
        if storage is not None and hasattr(storage, "delete_profile_data"):
            with contextlib.suppress(Exception):
                storage.delete_profile_data(pid)
        new_active = res.get("active_profile_id")
        if prev_active == pid:
            if new_active:
                await oauth_server.switch_active_profile(self, new_active)
            else:
                self._access_token = None
                self._refresh_token = None
                self._token_expires_at = 0
                if storage is not None and hasattr(storage, "set_active_profile_id"):
                    with contextlib.suppress(Exception):
                        storage.set_active_profile_id("default")
        profiles = self._strip_profile_secrets(pm.list_profiles())
        with contextlib.suppress(Exception):
            await decky.emit(
                "profiles_changed",
                {
                    "active_profile_id": new_active,
                    "profiles": profiles,
                    "removed_profile_id": pid,
                },
            )
        return {**res, "profiles": profiles}

    @rpc_safe
    async def rename_profile(self, profile_id: str, nickname: str) -> dict:
        try:
            pid = sanitize_profile_id(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        pm = self._get_profiles_manager()
        res = pm.rename_profile(pid, str(nickname or ""))
        if res.get("ok"):
            profiles = self._strip_profile_secrets(pm.list_profiles())
            with contextlib.suppress(Exception):
                await decky.emit(
                    "profiles_changed",
                    {
                        "active_profile_id": pm.get_active_profile_id(),
                        "profiles": profiles,
                    },
                )
        return res

    @rpc_safe
    async def get_steam_users(self) -> dict:
        pm = self._get_profiles_manager()
        users = await _exec(pm.discover_steam_users)
        return {"ok": True, "users": users}

    @rpc_safe
    async def link_profile_to_steam_user(self, profile_id: str, steam_id64: str | None = None) -> dict:
        try:
            pid = sanitize_profile_id(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        pm = self._get_profiles_manager()
        steam_name = None
        if isinstance(steam_id64, str) and steam_id64.strip():
            clean_id = steam_id64.strip()
            users = await _exec(pm.discover_steam_users)
            match = next((u for u in users if u.get("steam_id64") == clean_id), None)
            if isinstance(match, dict):
                steam_name = match.get("display_name") or match.get("persona_name") or match.get("account_name")
        res = pm.link_steam_user(pid, steam_id64, steam_name=steam_name)
        if res.get("ok"):
            profiles = self._strip_profile_secrets(pm.list_profiles())
            with contextlib.suppress(Exception):
                await decky.emit(
                    "profiles_changed",
                    {
                        "active_profile_id": pm.get_active_profile_id(),
                        "profiles": profiles,
                    },
                )
        return res

    @rpc_safe
    async def notify_active_steam_user(self, steam_id64: str) -> dict:
        if not isinstance(steam_id64, str) or not steam_id64.strip():
            return {"ok": False, "error": "Invalid steam_id64"}
        self._get_profiles_manager()
        return await oauth_server.handle_active_steam_user(self, steam_id64.strip())

    @rpc_safe
    async def start_oauth(self, mode: str = "local", purpose: str = "login") -> dict:
        if purpose == "login":
            return await oauth_server.start_oauth(self, mode=mode)
        return await oauth_server.start_oauth(self, mode=mode, purpose=purpose)

    @rpc_safe
    async def get_auth_status(self) -> dict:
        return await oauth_server.get_auth_status(self)

    @rpc_safe
    async def get_pending_client_id(self) -> dict:
        return await oauth_server.get_pending_client_id(self)

    @rpc_safe
    async def confirm_pending_client_id(self) -> dict:
        return await oauth_server.confirm_pending_client_id(self)

    @rpc_safe
    async def reject_pending_client_id(self) -> dict:
        return await oauth_server.reject_pending_client_id(self)

    @rpc_safe
    async def logout_spotify(self) -> dict:
        return await oauth_server.logout_spotify(self)

    async def _handle_oauth_connection(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        await oauth_server._handle_oauth_connection(self, reader, writer)

    async def _handle_oauth_callback(self, query: str, writer: asyncio.StreamWriter):
        await oauth_server._handle_oauth_callback(self, query, writer)

    async def _send_landing_page(self, writer: asyncio.StreamWriter, nonce: str = ""):
        await oauth_server._send_landing_page(self, writer, nonce)

    async def _handle_auth_redirect(self, query: str, writer: asyncio.StreamWriter):
        await oauth_server._handle_auth_redirect(self, query, writer)

    async def _redirect_to_spotify(self, client_id: str, writer: asyncio.StreamWriter):
        await oauth_server._redirect_to_spotify(self, client_id, writer)

    async def _send_html(self, writer: asyncio.StreamWriter, status: int, html: str):
        await oauth_server._send_html(self, writer, status, html)

    async def _send_http_response(self, writer: asyncio.StreamWriter, status: int, body: str):
        await oauth_server._send_http_response(self, writer, status, body)

    async def _auto_shutdown_after_timeout(self):
        await oauth_server._auto_shutdown_after_timeout(self)

    async def _stop_oauth_server(self):
        await oauth_server._stop_oauth_server(self)

    async def _ensure_token(self) -> str | None:
        return await oauth_server._ensure_token(self)

    @rpc_safe
    async def get_locale(self, code: str) -> dict[str, Any]:
        """Return a bundled locale dictionary by strict allowlist code."""
        import json as _json

        if not isinstance(code, str) or code not in self._ALLOWED_LOCALES:
            return {"ok": False, "success": False, "error": "unsupported_locale"}

        base_dir = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "locales"
        )
        target_path = os.path.realpath(os.path.join(base_dir, f"{code}.json"))
        base_real = os.path.realpath(base_dir)
        if os.path.commonpath([base_real, target_path]) != base_real:
            return {"ok": False, "success": False, "error": "unsupported_locale"}

        if not os.path.isfile(target_path):
            return {"ok": False, "success": False, "error": "locale_not_found"}

        try:
            with open(target_path, encoding="utf-8") as fh:
                dictionary = _json.load(fh)
        except Exception as exc:
            decky.logger.error(f"Failed to read locale '{code}': {exc}")
            return {"ok": False, "success": False, "error": "locale_read_failed"}

        return {"ok": True, "code": code, "dictionary": dictionary}

    _ALLOWED_LOCALES: frozenset[str] = frozenset({"en", "de", "es", "fr", "ja", "ko", "nl", "pt-BR", "zh-CN"})
