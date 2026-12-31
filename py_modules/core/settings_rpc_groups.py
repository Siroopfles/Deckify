"""SettingsV2 validation, normalization, side-effects, and safe-mode RPC helpers."""

import math
import sys
from typing import Any

from py_modules.core import settings_rpc_validators as _validators
from py_modules.core.config import (
    VALID_AUDIO_BACKENDS,
    VALID_LIBRESPOT_QUALITIES,
    VALID_SPOTIFY_CLIENT_QUALITIES,
)
from py_modules.core.decky_shim import decky
from py_modules.core.paths import resolve_allowed_user_dir
from py_modules.core.process import _exec
from py_modules.core.settings_rpc_validators import (
    _BOOL_SETTING_KEYS,
    _CLIENT_ID_RE,
    _CORNER_POSITIONS,
    _FLOAT_DURATION_KEYS,
    _FLOAT_RANGE_SETTINGS,
    _HOSTNAME_RE,
    _INT_CLAMP_SETTINGS,
    _MAC_ADDRESS_RE,
    _SPOTIFY_URI_OR_ID_RE,
    _STRICT_BOOL_SETTING_KEYS,
    _STRICT_ENUM_SETTINGS,
    _VOICE_LANG_RE,
    _clean_text_list,
    _err,
    _has_control_chars,
    _is_valid_host_or_ip,
    _normalize_eco_timeout,
    _normalize_toggle_setting,
    _Normalized,
    _SettingFlags,
    _validate_setting_key,
)
from py_modules.core.supervisor import spawn_supervised
from py_modules.features import equalizer, safe_mode

__all__ = [
    "_BOOL_SETTING_KEYS",
    "_CLIENT_ID_RE",
    "_CORNER_POSITIONS",
    "_DOCK_SETTING_KEYS",
    "_FLOAT_DURATION_KEYS",
    "_FLOAT_RANGE_SETTINGS",
    "_HOSTNAME_RE",
    "_INT_CLAMP_SETTINGS",
    "_MAC_ADDRESS_RE",
    "_SPOTIFY_URI_OR_ID_RE",
    "_STRICT_BOOL_SETTING_KEYS",
    "_STRICT_ENUM_SETTINGS",
    "_VOICE_LANG_RE",
    "_Normalized",
    "_SettingFlags",
    "_apply_setting_side_effects",
    "_clean_text_list",
    "_err",
    "_has_control_chars",
    "_is_valid_host_or_ip",
    "_m",
    "_normalize_audio_and_engine_setting",
    "_normalize_audio_quality",
    "_normalize_cache_quota",
    "_normalize_collection_setting",
    "_normalize_eco_timeout",
    "_normalize_enum_and_collection_setting",
    "_normalize_numeric_and_duration_setting",
    "_normalize_setting",
    "_normalize_string_and_path_setting",
    "_normalize_toggle_setting",
    "_validate_setting_key",
    "activate_safe_mode",
    "get_safe_mode_status",
    "restore_safe_mode_snapshot",
    "run_safe_mode_diagnostics",
]


def _m(name: str, default: Any, plugin_or_ctx: Any = None) -> Any:
    mod = sys.modules.get("py_modules.core.settings_rpc")
    parent_m = getattr(mod, "_m", None) if mod is not None else None
    if callable(parent_m) and parent_m is not _m:
        return parent_m(name, default, plugin_or_ctx)
    from py_modules.core.app_context import resolve_dep

    return resolve_dep(name, default, plugin_or_ctx)


def _normalize_audio_quality(self: Any, value: Any, flags: _SettingFlags) -> _Normalized:
    value = str(value).strip().lower()
    if self._settings.get("audio_backend", "librespot") == "librespot":
        if value == "lossless":
            return _err("Lossless audio requires the Official Spotify Client backend")
        if value not in VALID_LIBRESPOT_QUALITIES:
            return _err(f"Invalid audio_quality for librespot: {value}")
        self._settings["bitrate"] = int(value)
    else:
        if value not in VALID_SPOTIFY_CLIENT_QUALITIES:
            return _err(f"Invalid audio_quality: {value}")
        self._settings["bitrate"] = 320 if value == "lossless" else int(value)
    flags.quality_changed = True
    return value, None


async def _normalize_audio_and_engine_setting(
    self: Any, key: str, value: Any, flags: _SettingFlags
) -> _Normalized | None:
    """Device name, backend, quality, bitrate, ducking toggle, EQ preset, pregain and sink settings."""
    if key == "device_name":
        if not isinstance(value, str) or _has_control_chars(value):
            return _err("Device name must be text without control characters")
        self._settings["device_name_customized"] = True
        return value.strip(), None
    if key == "audio_backend":
        value = str(value).strip().lower()
        if value not in VALID_AUDIO_BACKENDS:
            return _err(f"Invalid audio_backend: {value}")
        flags.backend_changed = value != self._settings.get("audio_backend", "librespot")
        if value == "librespot" and self._settings.get("audio_quality") == "lossless":
            self._settings["audio_quality"] = "320"
            self._settings["bitrate"] = 320
        return value, None
    if key == "audio_quality":
        return _normalize_audio_quality(self, value, flags)
    if key == "bitrate":
        if isinstance(value, bool):
            return _err("bitrate must be 96, 160, or 320")
        try:
            bval_f = float(value)
        except (TypeError, ValueError):
            return _err("bitrate must be 96, 160, or 320")
        if not math.isfinite(bval_f) or int(bval_f) != bval_f:
            return _err("bitrate must be 96, 160, or 320")
        bval = int(bval_f)
        if bval not in (96, 160, 320):
            return _err("bitrate must be 96, 160, or 320")
        self._settings["audio_quality"] = str(bval)
        flags.quality_changed = True
        return bval, None
    if key == "auto_ducking":
        value = bool(value)
        if not value and hasattr(self, "_volume_fader") and self._volume_fader:
            spawn_supervised(
                self,
                "auto_ducking_reset",
                lambda: self._volume_fader.set_ducking(False, reason="game"),
            )
        return value, None
    if key == "eq_preset":
        val = str(value).strip().lower()
        if val not in equalizer.EQ_PRESETS:
            return _err(f"Invalid eq_preset: {value}")
        res = await self._apply_equalizer_preset(val)
        if isinstance(res, dict) and res.get("ok") is False:
            return None, res
        return val, None
    if key == "normalisation_pregain":
        if isinstance(value, bool):
            return _err("normalisation_pregain must be a finite number")
        try:
            fval = float(value)
        except (TypeError, ValueError):
            return _err("normalisation_pregain must be a number")
        if not math.isfinite(fval):
            return _err("normalisation_pregain must be a finite number")
        return max(-10.0, min(10.0, fval)), None
    if key == "dock_target_sink":
        if not isinstance(value, str) or _has_control_chars(value):
            return _err("Invalid dock_target_sink")
        cleaned = value.strip()
        if cleaned.startswith("-"):
            return _err("Invalid dock_target_sink")
        return cleaned or "auto", None
    return None


def _normalize_cache_quota(self: Any, value: Any) -> _Normalized:
    message = "cache_quota_mb must be an integer between 250 and 1024"
    if isinstance(value, bool):
        return _err(message)
    try:
        raw_int = int(value)
    except (TypeError, ValueError, OverflowError):
        return _err(message)
    value = max(250, min(1024, raw_int))
    storage = getattr(self, "_storage", None)
    if storage is not None:
        try:
            storage.set_cache_quota_mb(value)
            storage.evict_cache(cache_quota_mb=value)
        except Exception as exc:
            decky.logger.debug("cache_quota_mb update error: %s", exc)
    return value, None


def _normalize_numeric_and_duration_setting(self: Any, key: str, value: Any) -> _Normalized | None:
    """Clamped integer/float settings (cache quota, timeouts, durations, ducking levels, offsets)."""
    return _validators._normalize_numeric_and_duration_setting(
        self,
        key,
        value,
        cache_quota_fn=_normalize_cache_quota,
    )


def _normalize_collection_setting(self: Any, key: str, value: Any) -> _Normalized | None:
    return _validators._normalize_collection_setting(
        self,
        key,
        value,
        resolve_dir=resolve_allowed_user_dir,
    )


def _normalize_string_and_path_setting(key: str, value: Any) -> _Normalized | None:
    """Validate string, URL, host, topic, and filesystem path settings."""
    return _validators._normalize_string_and_path_setting(
        key,
        value,
        resolve_dir=resolve_allowed_user_dir,
    )


def _normalize_enum_and_collection_setting(self: Any, key: str, value: Any) -> _Normalized | None:
    """Enumerated choices, screen positions and list/dict collection settings."""
    return _validators._normalize_enum_and_collection_setting(
        self,
        key,
        value,
        resolve_dir=resolve_allowed_user_dir,
    )


async def _normalize_setting(self: Any, key: str, value: Any, flags: _SettingFlags) -> _Normalized:
    """Validate/clamp ``value`` for ``key``; returns ``(value, error_payload_or_None)``."""
    result = await _normalize_audio_and_engine_setting(self, key, value, flags)
    if result is None:
        result = _normalize_numeric_and_duration_setting(self, key, value)
    if result is None:
        result = _normalize_enum_and_collection_setting(self, key, value)
    if result is None:
        result = _normalize_string_and_path_setting(key, value)
    if result is None:
        result = _normalize_toggle_setting(self, key, value)
    if result is not None:
        return result
    return _err(f"Unsupported or unvalidated setting: {key}")


_DOCK_SETTING_KEYS = (
    "dock_auto_switch_enabled",
    "dock_target_sink",
    "dock_respect_bluetooth",
    "dock_pause_on_undock",
    "dock_toast_enabled",
    "bit_perfect_clock",
)


async def _apply_setting_side_effects(self: Any, key: str, value: Any, flags: _SettingFlags) -> None:
    """Propagate a persisted setting change to the affected runtime subsystems."""
    if key in _DOCK_SETTING_KEYS and getattr(self, "_dock_switcher", None):
        await self._dock_switcher.on_settings_changed(key, value)

    if key in ("mpris_enabled", "mpris_auto_proxy") and getattr(self, "_mpris_bridge", None):
        await self._mpris_bridge.on_settings_changed(key, value)

    if key.startswith("eco_") and getattr(self, "_power_governor", None):
        spawn_supervised(self, "eco_evaluate_now", self._power_governor.evaluate_now)

    if key == "tv_visualizer_enabled" and getattr(self, "_spectrum_analyzer", None):
        await self._spectrum_analyzer.evaluate_state()

    if key == "cutscene_auto_pause_enabled":
        detector = getattr(self, "_cutscene_detector", None)
        if detector is not None:
            if not value:
                await detector.stop()
            elif getattr(getattr(self, "_soundtrack_manager", None), "_active_game_app_id", None) is not None:
                await detector.start(game_running=True)

    if flags.backend_changed:
        if getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.stop(reason="closed")
        if getattr(self, "_poll_wake_event", None):
            self._poll_wake_event.set()
        # Cleanly stop the old backend and start the new one
        if value == "spotify_client":
            await self.start_spotify_client()
        else:
            await self.start_librespot()
    elif flags.quality_changed and self._settings.get("audio_backend") == "spotify_client":
        self._write_spotify_client_prefs()
        await self._sync_spotify_client_quality_cdp(str(self._settings.get("audio_quality", "320")))
        await self._configure_pipewire_clock(
            self._settings.get("audio_quality") == "lossless" and bool(self._settings.get("bit_perfect_clock", True))
        )
    elif key == "crossfade_seconds" and self._settings.get("audio_backend") == "spotify_client":
        self._write_spotify_client_prefs()
        await self._sync_spotify_client_crossfade_cdp(int(value))


async def run_safe_mode_diagnostics(self: Any) -> dict[str, Any]:
    """Run read-only Safe Mode diagnostic checks across subsystems."""
    try:
        res: dict[str, Any] = await _m("_exec", _exec)(lambda: safe_mode.run_diagnostics(self))
        return res
    except Exception as e:
        decky.logger.error("run_safe_mode_diagnostics failed: %s", e)
        return {"ok": False, "error": "Failed to run safe mode diagnostics"}


async def activate_safe_mode(
    self: Any,
    feature_ids: list[str],
    allow_override: bool = False,
) -> dict[str, Any]:
    """Disable confirmed optional subsystems while preserving pre-Safe-Mode snapshot."""
    try:
        return await safe_mode.activate_safe_mode(
            self,
            feature_ids,
            allow_override=bool(allow_override),
        )
    except Exception as e:
        decky.logger.error("activate_safe_mode failed: %s", e)
        return {"ok": False, "error": "Failed to activate safe mode"}


async def restore_safe_mode_snapshot(self: Any) -> dict[str, Any]:
    """Restore feature_kill_switches from saved pre-Safe-Mode snapshot and exit Safe Mode."""
    try:
        return await safe_mode.restore_safe_mode_snapshot(self)
    except Exception as e:
        decky.logger.error("restore_safe_mode_snapshot failed: %s", e)
        return {"ok": False, "error": "Failed to restore safe mode snapshot"}


async def get_safe_mode_status(self: Any) -> dict[str, Any]:
    """Return lightweight read-only Safe Mode status."""
    try:
        return safe_mode.get_safe_mode_status(self)
    except Exception as e:
        decky.logger.error("get_safe_mode_status failed: %s", e)
        return {"ok": False, "error": "Failed to read safe mode status"}
