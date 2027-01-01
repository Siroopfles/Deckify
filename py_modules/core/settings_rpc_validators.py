"""Pure SettingsV2 validation tables, regexes, clamping helpers, and normalizers.

Layering contract: imports strictly from Python stdlib, py_modules.contracts.*,
and py_modules.core.* (no imports from domains, features, or integrations).
"""

import ipaddress
import math
import os
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

from py_modules.contracts.features import OPTIONAL_FEATURE_IDS
from py_modules.core import config as common
from py_modules.core.config import (
    ALLOWED_PLAYBACK_SPEEDS,
    DEFAULT_SETTINGS,
    MAX_PINNED_PLAYLISTS,
    _sanitize_pinned_playlists,
    _validate_chord_bindings,
)
from py_modules.core.paths import resolve_allowed_user_dir


@dataclass
class _SettingFlags:
    """Change markers collected while normalizing a setting; consumed by the side-effect stage."""

    backend_changed: bool = False
    quality_changed: bool = False


_Normalized = tuple[Any, dict[str, Any] | None]

_BOOL_SETTING_KEYS = frozenset({
    "normalisation", "gapless", "autoplay", "bit_perfect_clock",
    "overlay_enabled", "toast_enabled", "toast_sound_enabled",
    "gamepad_chords_enabled", "desktop_chords_opt_in", "silent_banner_enabled",
    "overlay_autohide", "overlay_show_progress", "overlay_lyrics_enabled",
    "romanize_lyrics_enabled", "romanize_overlay_enabled", "voice_ducking_enabled",
    "sleep_timer_fade_enabled", "dock_auto_switch_enabled", "dock_respect_bluetooth",
    "dock_pause_on_undock", "dock_toast_enabled", "resilience_auto_resume",
    "resilience_bookmark_never_expires", "resilience_toast_enabled",
    "resilience_prompt_held_enabled", "mpris_enabled", "mpris_auto_proxy",
    "eco_mode_enabled", "eco_sleep_spotify_client", "tv_visualizer_enabled",
    "tv_burnin_guard_enabled", "stats_tracking_enabled",
})

_STRICT_BOOL_SETTING_KEYS = frozenset({
    "audio_features_badges_enabled", "audio_features_external_fallback",
    "auto_mute_on_overlay", "auto_pause_on_sink_loss",
    "canvas_enabled", "canvas_overlay_enabled", "cutscene_auto_pause_enabled",
    "device_name_customized", "ha_allow_non_local",
    "ha_enabled", "ha_privacy_redact", "lyrics_karaoke_enabled",
    "lyrics_translation_enabled", "netease_enrichment_enabled",
    "onboarding_completed", "overlay_lyrics_translation_enabled",
    "safe_mode_active",
    "show_controller_hints", "travel_mode_enabled", "travel_mode_manual",
    "trigger_nav_enabled", "tv_mini_hud_always_visible", "voice_search_enabled",
})

# key -> (min, max, reject_bool, error message)
_INT_CLAMP_SETTINGS: dict[str, tuple[int, int, bool, str]] = {
    "audio_latency_offset_ms": (
        -500, 500, True, "audio_latency_offset_ms must be an integer between -500 and 500",
    ),
    "crossfade_seconds": (0, 12, True, "crossfade_seconds must be an integer between 0 and 12"),
    "cutscene_duck_pct": (50, 95, True, "cutscene_duck_pct must be an integer between 50 and 95"),
    "cutscene_hold_ms": (500, 5000, True, "cutscene_hold_ms must be an integer between 500 and 5000"),
    "cutscene_resume_ms": (1000, 10000, True, "cutscene_resume_ms must be an integer between 1000 and 10000"),
    "resilience_bookmark_expiry_hours": (
        1, 24, True, "resilience_bookmark_expiry_hours must be an integer between 1 and 24",
    ),
    "scopes_version": (0, 1000, True, "scopes_version must be an integer between 0 and 1000"),
    "sleep_timer_fade_duration": (5, 120, True, "sleep_timer_fade_duration must be an integer between 5 and 120"),
    "overlay_lyrics_offset_ms": (
        -2000, 2000, True, "overlay_lyrics_offset_ms must be an integer between -2000 and 2000",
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
    "cutscene_threshold_db": (-48.0, -6.0),
    "eq_preamp_db": (-12.0, 6.0),
    "lyrics_translation_scale": (0.75, 1.4),
    "soundtrack_launch_debounce": (0.5, 10.0),
    "soundtrack_exit_debounce": (0.5, 10.0),
}

# key -> (canonical allowed values, error template with {value})
_CASE_SENSITIVE_ENUM_SETTINGS: dict[str, tuple[frozenset[str], str]] = {
    "ui_language": (
        frozenset({"auto", "en", "nl", "de", "fr", "es", "ja", "zh-CN", "ko", "pt-BR"}),
        "Invalid ui_language: {value}",
    ),
}

# key -> (allowed values, require str input, error template with {value})
_STRICT_ENUM_SETTINGS: dict[str, tuple[tuple[str, ...], bool, str]] = {
    "audio_features_key_format": (
        ("standard", "camelot"), True, "audio_features_key_format must be 'standard' or 'camelot'",
    ),
    "auto_mute_action": (
        ("fade_mute", "pause"), True, "auto_mute_action must be 'fade_mute' or 'pause'",
    ),
    "cutscene_action": (
        ("pause", "duck"), True, "cutscene_action must be 'pause' or 'duck'",
    ),
    "eq_preamp_mode": (
        ("auto", "manual"), True, "eq_preamp_mode must be 'auto' or 'manual'",
    ),
    "normalisation_gain_type": (
        ("track", "album", "auto"), True, "normalisation_gain_type must be 'track', 'album', or 'auto'",
    ),
    "romanize_display_style": (
        ("dual", "romanized_only"), True, "romanize_display_style must be 'dual' or 'romanized_only'",
    ),
    "accent_theme": (("spotify_green", "dynamic_album", "steamos_blue"), True, "Invalid accent_theme: {value}"),
    "tv_auto_activate_mode": (("off", "on_open", "live_hotplug"), True, "Invalid tv_auto_activate_mode: {value}"),
    "tv_layout_override": (("auto", "tv", "handheld"), True, "Invalid tv_layout_override: {value}"),
    "tv_visualizer_style": (
        ("left_bars", "bottom_strip", "mirrored_bars"), True, "Invalid tv_visualizer_style: {value}",
    ),
    "tv_mini_hud_mode": (("auto", "on", "off"), True, "Invalid tv_mini_hud_mode: {value}"),
    "voice_search_model": (("tiny", "base", "small"), True, "Invalid voice_search_model: {value}"),
    "soundtrack_default_mode": (("remember_position", "fresh_start"), True, "Invalid soundtrack_default_mode: {value}"),
    "soundtrack_unbound_policy": (("keep_playing", "pause"), True, "Invalid soundtrack_unbound_policy: {value}"),
    "ducking_mode": (("proportional", "fixed"), False, "ducking_mode must be 'proportional' or 'fixed'"),
}

_CORNER_POSITIONS = frozenset({"top-left", "top-right", "bottom-left", "bottom-right"})
_MAC_ADDRESS_RE = re.compile(r"^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$")
_CLIENT_ID_RE = re.compile(r"^[A-Za-z0-9]{1,64}$")
_SPOTIFY_URI_OR_ID_RE = re.compile(r"^[A-Za-z0-9:_-]{1,256}$")
_SINK_KEY_RE = re.compile(r"^[A-Za-z0-9._:/@+-]{1,128}$")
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


def _parse_bounded_float(key: str, value: Any, lo: float, hi: float) -> _Normalized:
    if isinstance(value, bool):
        return _err(f"{key} must be a number between {lo} and {hi}")
    try:
        raw_f = float(value)
    except (TypeError, ValueError):
        return _err(f"{key} must be a number between {lo} and {hi}")
    if not math.isfinite(raw_f):
        return _err(f"{key} must be a finite number between {lo} and {hi}")
    return max(lo, min(hi, raw_f)), None


def _normalize_numeric_and_duration_setting(
    self: Any,
    key: str,
    value: Any,
    *,
    cache_quota_fn: Callable[[Any, Any], _Normalized] | None = None,
) -> _Normalized | None:
    """Clamped integer/float settings (cache quota, timeouts, durations, ducking levels, offsets)."""
    if key == "cache_quota_mb" and cache_quota_fn is not None:
        return cache_quota_fn(self, value)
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
        return _parse_bounded_float(key, value, 0.5, 3.0)
    float_spec = _FLOAT_RANGE_SETTINGS.get(key)
    if float_spec is not None:
        return _parse_bounded_float(key, value, float_spec[0], float_spec[1])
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


def _normalize_collection_setting(
    self: Any,
    key: str,
    value: Any,
    *,
    resolve_dir: Callable[..., Any] | None = None,
) -> _Normalized | None:
    _resolve_dir = resolve_dir or resolve_allowed_user_dir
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
                cleaned_dirs.append(str(_resolve_dir(os.path.expanduser(entry.strip()), must_exist=False)))
            except ValueError:
                return _err("local_music_dirs entries must be directory paths inside allowed user folders")
        return cleaned_dirs, None
    if key == "game_audio_profiles":
        return (value, None) if isinstance(value, dict) else _err("game_audio_profiles must be a dict")
    if key == "bluetooth_audio_profiles":
        if not isinstance(value, dict):
            return _err("bluetooth_audio_profiles must be a dict")
        validated_bt: dict[str, dict[str, Any]] = {}
        for dev_key, profile in value.items():
            if not isinstance(dev_key, str) or _has_control_chars(dev_key) or not dev_key.strip():
                return _err("bluetooth_audio_profiles keys must be non-empty strings without control characters")
            if not isinstance(profile, dict):
                return _err(f"bluetooth_audio_profiles entry for '{dev_key}' must be a dict")
            validated_bt[dev_key.strip()] = profile
        return validated_bt, None
    if key == "sink_latency_offsets":
        if not isinstance(value, dict):
            return _err("sink_latency_offsets must be a dict")
        validated_offsets: dict[str, int] = {}
        for sink_key, offset in value.items():
            if not isinstance(sink_key, str) or _has_control_chars(sink_key):
                return _err("sink_latency_offsets keys must be non-empty strings without control characters")
            cleaned_sink = sink_key.strip()
            if not cleaned_sink or len(cleaned_sink) > 128 or not _SINK_KEY_RE.fullmatch(cleaned_sink):
                return _err(f"Invalid sink_latency_offsets key: {sink_key}")
            if isinstance(offset, bool) or not isinstance(offset, int):
                return _err(f"sink_latency_offsets value for '{cleaned_sink}' must be an integer between -500 and 500")
            validated_offsets[cleaned_sink] = max(-500, min(500, offset))
        return validated_offsets, None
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


def _normalize_string_and_path_setting(
    key: str,
    value: Any,
    *,
    resolve_dir: Callable[..., Any] | None = None,
) -> _Normalized | None:
    """Validate string, URL, host, topic, and filesystem path settings."""
    _resolve_dir = resolve_dir or resolve_allowed_user_dir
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
            safe_parent = _resolve_dir(parent, must_exist=False)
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
            return str(_resolve_dir(cleaned, must_exist=False)), None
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
            not cleaned or len(cleaned) > 256
            or any(ch in cleaned for ch in ("#", "+", "\x00"))
            or any(ch.isspace() for ch in cleaned)
        ):
            return _err("Invalid ha_mqtt_topic")
        return cleaned, None
    return None


def _normalize_enum_and_collection_setting(
    self: Any,
    key: str,
    value: Any,
    *,
    resolve_dir: Callable[..., Any] | None = None,
) -> _Normalized | None:
    """Enumerated choices, screen positions and list/dict collection settings."""
    cs_spec = _CASE_SENSITIVE_ENUM_SETTINGS.get(key)
    if cs_spec is not None:
        allowed_cs, template_cs = cs_spec
        if not isinstance(value, str):
            return _err(f"{key} must be a string")
        val_cs = value.strip()
        if val_cs not in allowed_cs:
            return _err(template_cs.format(value=value))
        return val_cs, None
    enum_spec = _STRICT_ENUM_SETTINGS.get(key)
    if enum_spec is not None:
        allowed, require_str, template = enum_spec
        if require_str and not isinstance(value, str):
            return _err(f"{key} must be a string")
        val = str(value).strip().lower()
        if val not in allowed:
            return _err(template.format(value=value))
        return val, None
    if key in ("overlay_position", "silent_banner_position", "toast_position"):
        pos = str(value).strip().lower().replace("_", "-")
        if pos not in _CORNER_POSITIONS:
            return _err(f"Invalid {key}: {value}")
        return pos, None
    return _normalize_collection_setting(self, key, value, resolve_dir=resolve_dir)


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
