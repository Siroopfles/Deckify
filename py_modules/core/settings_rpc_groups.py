"""SettingsV2 validation, normalization, side-effects, and safe-mode RPC helpers."""

import contextlib
import ipaddress
import math
import os
import re
import sys
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

from py_modules.contracts.features import OPTIONAL_FEATURE_IDS
from py_modules.core import config as common
from py_modules.core.config import (
    ALLOWED_PLAYBACK_SPEEDS,
    DEFAULT_SETTINGS,
    MAX_PINNED_PLAYLISTS,
    VALID_AUDIO_BACKENDS,
    VALID_LIBRESPOT_QUALITIES,
    VALID_SPOTIFY_CLIENT_QUALITIES,
    _sanitize_pinned_playlists,
    _validate_chord_bindings,
)
from py_modules.core.decky_shim import decky
from py_modules.core.paths import resolve_allowed_user_dir
from py_modules.core.process import _exec
from py_modules.core.supervisor import spawn_supervised


def _m(name: str, default: Any, plugin_or_ctx: Any = None) -> Any:
    mod = sys.modules.get("py_modules.core.settings_rpc")
    parent_m = getattr(mod, "_m", None) if mod is not None else None
    if callable(parent_m) and parent_m is not _m:
        return parent_m(name, default, plugin_or_ctx)
    from py_modules.core.app_context import resolve_dep

    return resolve_dep(name, default, plugin_or_ctx)
from py_modules.features import dock, equalizer, safe_mode
from py_modules.integrations.mpris import service as mpris

@dataclass
class _SettingFlags:
    """Change markers collected while normalizing a setting; consumed by the side-effect stage."""

    backend_changed: bool = False
    quality_changed: bool = False


_Normalized = tuple[Any, dict[str, Any] | None]

_BOOL_SETTING_KEYS = frozenset(
    {
        "normalisation",
        "gapless",
        "autoplay",
        "bit_perfect_clock",
        "overlay_enabled",
        "toast_enabled",
        "toast_sound_enabled",
        "gamepad_chords_enabled",
        "desktop_chords_opt_in",
        "silent_banner_enabled",
        "overlay_autohide",
        "overlay_show_progress",
        "overlay_lyrics_enabled",
        "romanize_lyrics_enabled",
        "romanize_overlay_enabled",
        "voice_ducking_enabled",
        "sleep_timer_fade_enabled",
        "dock_auto_switch_enabled",
        "dock_respect_bluetooth",
        "dock_pause_on_undock",
        "dock_toast_enabled",
        "resilience_auto_resume",
        "resilience_bookmark_never_expires",
        "resilience_toast_enabled",
        "resilience_prompt_held_enabled",
        "mpris_enabled",
        "mpris_auto_proxy",
        "eco_mode_enabled",
        "eco_sleep_spotify_client",
        "tv_visualizer_enabled",
        "tv_burnin_guard_enabled",
        "stats_tracking_enabled",
    }
)

_STRICT_BOOL_SETTING_KEYS = frozenset(
    {
        "canvas_enabled",
        "canvas_overlay_enabled",
        "ha_allow_non_local",
        "ha_enabled",
        "ha_privacy_redact",
        "safe_mode_active",
        "show_controller_hints",
        "travel_mode_enabled",
        "travel_mode_manual",
        "trigger_nav_enabled",
        "tv_mini_hud_always_visible",
        "voice_search_enabled",
    }
)

# key -> (min, max, reject_bool, error message)
_INT_CLAMP_SETTINGS: dict[str, tuple[int, int, bool, str]] = {
    "crossfade_seconds": (0, 12, True, "crossfade_seconds must be an integer between 0 and 12"),
    "resilience_bookmark_expiry_hours": (
        1,
        24,
        True,
        "resilience_bookmark_expiry_hours must be an integer between 1 and 24",
    ),
    "sleep_timer_fade_duration": (5, 120, True, "sleep_timer_fade_duration must be an integer between 5 and 120"),
    "overlay_lyrics_offset_ms": (
        -2000,
        2000,
        True,
        "overlay_lyrics_offset_ms must be an integer between -2000 and 2000",
    ),
    "overlay_autohide_duration_s": (3, 15, True, "overlay_autohide_duration_s must be an integer between 3 and 15"),
    "ducking_proportional_pct": (10, 90, True, "ducking_proportional_pct must be an integer between 10 and 90"),
    "voice_ducking_volume": (10, 50, True, "voice_ducking_volume must be an integer between 10 and 50"),
    "auto_ducking_volume": (0, 100, True, "auto_ducking_volume must be an integer (0-100)"),
    "trigger_page_size": (5, 50, True, "trigger_page_size must be an integer between 5 and 50"),
    "trigger_seek_seconds": (5, 60, True, "trigger_seek_seconds must be an integer between 5 and 60"),
}

_FLOAT_DURATION_KEYS = ("duck_fade_down_duration", "duck_fade_up_duration", "voice_ducking_hold_delay")
_FLOAT_RANGE_SETTINGS: dict[str, tuple[float, float]] = {
    "soundtrack_launch_debounce": (0.5, 10.0),
    "soundtrack_exit_debounce": (0.5, 10.0),
}

# key -> (allowed values, require str input, error template with {value})
_STRICT_ENUM_SETTINGS: dict[str, tuple[tuple[str, ...], bool, str]] = {
    "romanize_display_style": (
        ("dual", "romanized_only"),
        True,
        "romanize_display_style must be 'dual' or 'romanized_only'",
    ),
    "accent_theme": (("spotify_green", "dynamic_album", "steamos_blue"), True, "Invalid accent_theme: {value}"),
    "tv_auto_activate_mode": (("off", "on_open", "live_hotplug"), True, "Invalid tv_auto_activate_mode: {value}"),
    "tv_layout_override": (("auto", "tv", "handheld"), True, "Invalid tv_layout_override: {value}"),
    "tv_visualizer_style": (
        ("left_bars", "bottom_strip", "mirrored_bars"),
        True,
        "Invalid tv_visualizer_style: {value}",
    ),
    "tv_mini_hud_mode": (("auto", "on", "off"), True, "Invalid tv_mini_hud_mode: {value}"),
    "voice_search_model": (("tiny", "base", "small"), True, "Invalid voice_search_model: {value}"),
    "soundtrack_default_mode": (
        ("remember_position", "fresh_start"),
        True,
        "Invalid soundtrack_default_mode: {value}",
    ),
    "soundtrack_unbound_policy": (
        ("keep_playing", "pause"),
        True,
        "Invalid soundtrack_unbound_policy: {value}",
    ),
    "ducking_mode": (("proportional", "fixed"), False, "ducking_mode must be 'proportional' or 'fixed'"),
}

_CORNER_POSITIONS = frozenset({"top-left", "top-right", "bottom-left", "bottom-right"})
_MAC_ADDRESS_RE = re.compile(r"^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$")
_CLIENT_ID_RE = re.compile(r"^[A-Za-z0-9]{1,64}$")
_SPOTIFY_URI_OR_ID_RE = re.compile(r"^[A-Za-z0-9:_-]{1,256}$")
_VOICE_LANG_RE = re.compile(r"^(?:auto|[a-z]{2}(?:-[a-z]{2})?)$")
_HOSTNAME_RE = re.compile(
    r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$"
)


def _is_valid_host_or_ip(host: str) -> bool:
    if not host or len(host) > 253 or _has_control_chars(host) or any(ch.isspace() for ch in host):
        return False
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return bool(_HOSTNAME_RE.fullmatch(host))


def _has_control_chars(text: str) -> bool:
    return any(ord(char) < 32 or ord(char) == 127 for char in text)


def _err(message: str) -> _Normalized:
    return None, {"ok": False, "error": message}


def _validate_setting_key(key: str) -> dict[str, Any] | None:
    if key == "active_game_override_snapshot":
        return {"ok": False, "error": "active_game_override_snapshot is managed internally"}
    if key not in DEFAULT_SETTINGS:
        return {"ok": False, "error": f"unknown setting: {key}"}
    return None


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


def _normalize_eco_timeout(value: Any) -> _Normalized:
    message = "eco_timeout_minutes must be an integer between 5 and 30"
    if isinstance(value, bool):
        return _err(message)
    try:
        raw_int = int(value)
    except (TypeError, ValueError, OverflowError):
        return _err(message)
    clamped = max(5, min(30, raw_int))
    return int(round(clamped / 5.0) * 5), None


def _normalize_numeric_and_duration_setting(self: Any, key: str, value: Any) -> _Normalized | None:
    """Clamped integer/float settings (cache quota, timeouts, durations, ducking levels, offsets)."""
    if key == "cache_quota_mb":
        return _normalize_cache_quota(self, value)
    if key == "eco_timeout_minutes":
        return _normalize_eco_timeout(value)
    if key == "ha_mqtt_port":
        if isinstance(value, bool):
            return _err("ha_mqtt_port must be an integer between 1 and 65535")
        try:
            port_f = float(value)
        except (TypeError, ValueError):
            return _err("ha_mqtt_port must be an integer between 1 and 65535")
        if not math.isfinite(port_f) or int(port_f) != port_f:
            return _err("ha_mqtt_port must be an integer between 1 and 65535")
        port = int(port_f)
        if not (1 <= port <= 65535):
            return _err("ha_mqtt_port must be an integer between 1 and 65535")
        return port, None
    spec = _INT_CLAMP_SETTINGS.get(key)
    if spec is not None:
        lo, hi, reject_bool, message = spec
        if reject_bool and isinstance(value, bool):
            return _err(message)
        try:
            raw_f = float(value)
        except (TypeError, ValueError):
            return _err(message)
        if not math.isfinite(raw_f):
            return _err(message)
        return max(lo, min(hi, int(raw_f))), None
    if key in _FLOAT_DURATION_KEYS:
        if isinstance(value, bool):
            return _err(f"{key} must be a number between 0.5 and 3.0")
        try:
            raw_f = float(value)
        except (TypeError, ValueError):
            return _err(f"{key} must be a number between 0.5 and 3.0")
        if not math.isfinite(raw_f):
            return _err(f"{key} must be a finite number between 0.5 and 3.0")
        return max(0.5, min(3.0, raw_f)), None
    float_spec = _FLOAT_RANGE_SETTINGS.get(key)
    if float_spec is not None:
        lo_f, hi_f = float_spec
        if isinstance(value, bool):
            return _err(f"{key} must be a number between {lo_f} and {hi_f}")
        try:
            raw_f = float(value)
        except (TypeError, ValueError):
            return _err(f"{key} must be a number between {lo_f} and {hi_f}")
        if not math.isfinite(raw_f):
            return _err(f"{key} must be a finite number between {lo_f} and {hi_f}")
        return max(lo_f, min(hi_f, raw_f)), None
    if key == "preferred_podcast_speed":
        if isinstance(value, bool):
            return _err("preferred_podcast_speed must be a valid playback speed")
        try:
            spd = float(value)
        except (TypeError, ValueError):
            return _err("preferred_podcast_speed must be a valid playback speed")
        if not math.isfinite(spd) or spd not in ALLOWED_PLAYBACK_SPEEDS:
            return _err(f"preferred_podcast_speed must be one of {ALLOWED_PLAYBACK_SPEEDS}")
        return spd, None
    if key == "offline_min_free_gb":
        if isinstance(value, bool):
            return _err("offline_min_free_gb must be a finite number")
        try:
            free_f = float(value)
        except (TypeError, ValueError):
            return _err("offline_min_free_gb must be a finite number")
        if not math.isfinite(free_f):
            return _err("offline_min_free_gb must be a finite number")
        return common.clamp_offline_min_free_gb(free_f), None
    return None


def _clean_text_list(value: list[Any], *, max_len: int | None, limit: int | None) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in value:
        if not isinstance(item, str) or _has_control_chars(item):
            continue
        trimmed = item.strip()[:max_len] if max_len else item.strip()
        if not trimmed or trimmed in seen:
            continue
        seen.add(trimmed)
        cleaned.append(trimmed)
        if limit is not None and len(cleaned) >= limit:
            break
    return cleaned


def _normalize_collection_setting(self: Any, key: str, value: Any) -> _Normalized | None:
    if key == "search_history":
        if not isinstance(value, list):
            return _err("search_history must be a list")
        return _clean_text_list(value, max_len=200, limit=10), None
    if key == "gamepad_chord_bindings":
        validated, err = _validate_chord_bindings(value, self._settings.get("gamepad_chord_bindings"))
        if err:
            return _err(err)
        return validated, None
    if key == "playlist_folders":
        return (value, None) if isinstance(value, list) else _err("playlist_folders must be a list")
    if key == "local_music_dirs":
        if not isinstance(value, list):
            return _err("local_music_dirs must be a list")
        cleaned_dirs: list[str] = []
        for entry in value:
            if not isinstance(entry, str) or _has_control_chars(entry):
                return _err("local_music_dirs entries must be directory paths inside allowed user folders")
            try:
                # D-07 containment, same as add_local_music_folder; must_exist=False
                # so an unmounted SD card does not wipe the configured folder.
                cleaned_dirs.append(str(resolve_allowed_user_dir(os.path.expanduser(entry.strip()), must_exist=False)))
            except ValueError:
                return _err("local_music_dirs entries must be directory paths inside allowed user folders")
        return cleaned_dirs, None
    if key == "game_audio_profiles":
        return (value, None) if isinstance(value, dict) else _err("game_audio_profiles must be a dict")
    if key == "pinned_playlists":
        if not isinstance(value, list):
            return _err("pinned_playlists must be a list")
        if len(value) > MAX_PINNED_PLAYLISTS:
            return _err("Max 4 pinned items — unpin one first")
        return _sanitize_pinned_playlists(value), None
    if key == "eq_custom_bands":
        if not isinstance(value, list) or len(value) != 10:
            return _err("eq_custom_bands must be a list of 10 finite numbers")
        clamped: list[float] = []
        for item in value:
            if isinstance(item, bool):
                return _err("eq_custom_bands values must be finite numbers")
            try:
                band_f = float(item)
            except (TypeError, ValueError):
                return _err("eq_custom_bands values must be finite numbers")
            if not math.isfinite(band_f):
                return _err("eq_custom_bands values must be finite numbers")
            clamped.append(round(max(-12.0, min(12.0, band_f)), 2))
        return clamped, None
    if key == "feature_kill_switches":
        if not isinstance(value, dict):
            return _err("feature_kill_switches must be a dict")
        validated_ks: dict[str, bool] = {}
        for fid, enabled in value.items():
            if fid not in OPTIONAL_FEATURE_IDS or not isinstance(enabled, bool):
                return _err(f"Invalid feature_kill_switches entry: {fid}")
            validated_ks[fid] = enabled
        return validated_ks, None
    if key == "safe_mode_snapshot":
        if value is None:
            return None, None
        if not isinstance(value, dict):
            return _err("safe_mode_snapshot must be a dict or null")
        validated_snap: dict[str, bool] = {}
        for fid, enabled in value.items():
            if fid not in OPTIONAL_FEATURE_IDS or not isinstance(enabled, bool):
                return _err(f"Invalid safe_mode_snapshot entry: {fid}")
            validated_snap[fid] = enabled
        return validated_snap, None
    if key == "spotify_folder_tree":
        if not isinstance(value, list) or len(value) > 500:
            return _err("spotify_folder_tree must be a list (max 500 entries)")
        if not all(isinstance(item, dict) for item in value):
            return _err("spotify_folder_tree entries must be dicts")
        return value, None
    if key == "wol_hosts":
        if not isinstance(value, list) or len(value) > 32:
            return _err("wol_hosts must be a list (max 32 hosts)")
        cleaned_hosts: list[dict[str, Any]] = []
        for entry in value:
            if not isinstance(entry, dict):
                return _err("wol_hosts entries must be dicts")
            mac = entry.get("mac", "")
            if not isinstance(mac, str) or not _MAC_ADDRESS_RE.fullmatch(mac.strip()):
                return _err("Invalid MAC address in wol_hosts")
            cleaned_entry: dict[str, Any] = {"mac": mac.strip()}
            name = entry.get("name")
            if name is not None:
                if not isinstance(name, str) or _has_control_chars(name) or len(name.strip()) > 64:
                    return _err("Invalid host name in wol_hosts")
                cleaned_entry["name"] = name.strip()
            for host_field in ("host", "broadcast_ip"):
                hval = entry.get(host_field)
                if hval is not None and hval != "":
                    if not isinstance(hval, str) or not _is_valid_host_or_ip(hval.strip()):
                        return _err(f"Invalid {host_field} in wol_hosts")
                    cleaned_entry[host_field] = hval.strip()
            port = entry.get("port")
            if port is not None:
                if isinstance(port, bool) or not isinstance(port, int) or not (1 <= port <= 65535):
                    return _err("Invalid port in wol_hosts")
                cleaned_entry["port"] = port
            cleaned_hosts.append(cleaned_entry)
        return cleaned_hosts, None
    return None


def _normalize_string_and_path_setting(key: str, value: Any) -> _Normalized | None:
    """Validate string, URL, host, topic, and filesystem path settings."""
    if key == "spotify_client_id":
        if not isinstance(value, str) or _has_control_chars(value):
            return _err("spotify_client_id must be a string")
        cleaned = value.strip()
        if cleaned and not _CLIENT_ID_RE.fullmatch(cleaned):
            return _err("Invalid spotify_client_id format")
        return cleaned, None
    if key == "soundtrack_default_playlist":
        if not isinstance(value, str) or _has_control_chars(value):
            return _err("soundtrack_default_playlist must be a string")
        cleaned = value.strip()
        if cleaned and not _SPOTIFY_URI_OR_ID_RE.fullmatch(cleaned):
            return _err("Invalid soundtrack_default_playlist format")
        return cleaned, None
    if key == "voice_search_language":
        if not isinstance(value, str) or _has_control_chars(value):
            return _err("voice_search_language must be a string")
        cleaned = value.strip().lower()
        if not _VOICE_LANG_RE.fullmatch(cleaned):
            return _err("Invalid voice_search_language")
        return cleaned, None
    if key == "voice_search_mic_source":
        if not isinstance(value, str) or _has_control_chars(value):
            return _err("voice_search_mic_source must be a string")
        cleaned = value.strip()
        if len(cleaned) > 256 or cleaned.startswith("-"):
            return _err("Invalid voice_search_mic_source")
        return cleaned, None
    if key == "voice_search_binary_path":
        if not isinstance(value, str) or _has_control_chars(value) or "\x00" in value:
            return _err("voice_search_binary_path must be a valid path string")
        cleaned = value.strip()
        if not cleaned:
            return "", None
        parent = os.path.dirname(cleaned)
        if not parent:
            return _err("voice_search_binary_path must be an absolute path")
        try:
            safe_parent = resolve_allowed_user_dir(parent, must_exist=False)
        except ValueError:
            return _err("voice_search_binary_path is outside allowed directories")
        leaf = os.path.basename(cleaned)
        if not leaf or leaf in (".", "..") or "/" in leaf or "\\" in leaf:
            return _err("Invalid voice_search_binary_path filename")
        return str(safe_parent / leaf), None
    if key == "offline_storage_path":
        if not isinstance(value, str) or _has_control_chars(value) or "\x00" in value:
            return _err("offline_storage_path must be a valid path string")
        cleaned = value.strip()
        if not cleaned:
            return "", None
        try:
            return str(resolve_allowed_user_dir(cleaned, must_exist=False)), None
        except ValueError:
            return _err("offline_storage_path is outside allowed directories")
    if key == "ha_webhook_url":
        if not isinstance(value, str) or _has_control_chars(value):
            return _err("ha_webhook_url must be a string")
        cleaned = value.strip()
        if not cleaned:
            return "", None
        if any(ch.isspace() for ch in cleaned):
            return _err("ha_webhook_url must not contain whitespace")
        parsed = urlsplit(cleaned)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            return _err("ha_webhook_url must be a valid http(s) URL")
        return cleaned, None
    if key == "ha_mqtt_host":
        if not isinstance(value, str) or _has_control_chars(value):
            return _err("ha_mqtt_host must be a string")
        cleaned = value.strip()
        if cleaned and not _is_valid_host_or_ip(cleaned):
            return _err("Invalid ha_mqtt_host")
        return cleaned, None
    if key == "ha_mqtt_topic":
        if not isinstance(value, str) or _has_control_chars(value):
            return _err("ha_mqtt_topic must be a string")
        cleaned = value.strip()
        if (
            not cleaned
            or len(cleaned) > 256
            or any(ch in cleaned for ch in ("#", "+", "\x00"))
            or any(ch.isspace() for ch in cleaned)
        ):
            return _err("Invalid ha_mqtt_topic")
        return cleaned, None
    return None


def _normalize_enum_and_collection_setting(self: Any, key: str, value: Any) -> _Normalized | None:
    """Enumerated choices, screen positions and list/dict collection settings."""
    enum_spec = _STRICT_ENUM_SETTINGS.get(key)
    if enum_spec is not None:
        allowed, require_str, template = enum_spec
        if require_str and not isinstance(value, str):
            return _err(f"{key} must be a string")
        val = str(value).strip().lower()
        if val not in allowed:
            return _err(template.format(value=value))
        return val, None
    if key in ("overlay_position", "silent_banner_position"):
        pos = str(value).strip().lower().replace("_", "-")
        if pos not in _CORNER_POSITIONS:
            return _err(f"Invalid {key}: {value}")
        return pos, None
    if key == "toast_position":
        pos = str(value).strip().lower().replace("_", "-")
        if pos not in _CORNER_POSITIONS:
            return _err(f"Invalid {key}: {value}")
        return pos, None
    return _normalize_collection_setting(self, key, value)


def _normalize_toggle_setting(self: Any, key: str, value: Any) -> _Normalized | None:
    """Boolean toggles, including immediate input-watcher / bookmark-manager sync."""
    if key in _STRICT_BOOL_SETTING_KEYS:
        if not isinstance(value, bool):
            return _err(f"{key} must be a boolean")
        return value, None
    if key in _BOOL_SETTING_KEYS:
        value = bool(value)
        watcher = getattr(self, "_input_watcher", None)
        if key == "gamepad_chords_enabled" and watcher:
            watcher.set_enabled(value)
        elif key == "desktop_chords_opt_in" and watcher and hasattr(watcher, "set_desktop_opt_in"):
            watcher.set_desktop_opt_in(value)
        return value, None
    if key == "travel_mode_auto_enabled":
        value = bool(value)
        if getattr(self, "_bookmark_manager", None):
            self._bookmark_manager.set_auto_travel_mode_enabled(value)
        return value, None
    if key == "travel_mode_show_when_online":
        return bool(value), None
    return None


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
