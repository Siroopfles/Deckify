"""Configuration constants, settings persistence/sanitization, and disk guardrails."""

import copy
import dataclasses
import json
import math
import os
import shutil
import ssl
import sys
from typing import Any

from py_modules.contracts.features import OPTIONAL_FEATURE_IDS
from py_modules.contracts.settings import (
    SETTINGS_DOMAIN_CLASSES,
    SETTINGS_FIELD_META,
    V1_TO_V2_MAP,
    SettingsV2,
)
from py_modules.core.atomic_io import atomic_write_json, quarantine_corrupt_file
from py_modules.core.decky_shim import (
    _VALID_USERNAME_RE as _VALID_USERNAME_RE,
)
from py_modules.core.decky_shim import (
    DBUS_SESSION_BUS_ADDRESS as DBUS_SESSION_BUS_ADDRESS,
)
from py_modules.core.decky_shim import (
    DECK_HOME as DECK_HOME,
)
from py_modules.core.decky_shim import (
    DECK_UID as DECK_UID,
)
from py_modules.core.decky_shim import (
    DECK_USER as DECK_USER,
)
from py_modules.core.decky_shim import (
    PULSE_SERVER as PULSE_SERVER,
)
from py_modules.core.decky_shim import (
    XDG_RUNTIME_DIR as XDG_RUNTIME_DIR,
)
from py_modules.core.decky_shim import (
    _async_noop as _async_noop,
)
from py_modules.core.decky_shim import (
    decky as decky,
)
from py_modules.core.decky_shim import (
    strip_ld_library_path as strip_ld_library_path,
)
from py_modules.core.process import (
    _ENV_KEY_RE as _ENV_KEY_RE,
)
from py_modules.core.process import (
    _build_deck_command as _build_deck_command,
)
from py_modules.core.process import (
    _exec as _exec,
)
from py_modules.core.process import (
    _exec_impl as _exec_impl,
)

SETTINGS_FILE = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json")
TOKENS_FILE = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "tokens.json")
PROFILES_FILE = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "profiles.json")
PROFILES_DIR = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "profiles")
TOKEN_KEYS = ("access_token", "refresh_token", "token_expires_at")
LIBRESPOT_BIN = os.path.join(decky.DECKY_PLUGIN_DIR, "bin", "librespot")
CACHE_DIR = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "cache")
LIBRESPOT_PID_FILE = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "librespot.pid")
SPOTIFY_CLIENT_PID_FILE = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "spotify_client.pid")
EQ_PID_FILE = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "eq.pid")
ONEVENT_SOCK_FILE = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "onevent.sock")
ONEVENT_EMITTER_SCRIPT = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "librespot-event.sh")
SESSION_BOOKMARK_FILE = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "session_bookmark.json")
SSL_CERT = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "cert.pem")
SSL_KEY = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "key.pem")

VALID_AUDIO_BACKENDS = ("librespot", "spotify_client")
VALID_LIBRESPOT_QUALITIES = ("96", "160", "320")
VALID_SPOTIFY_CLIENT_QUALITIES = ("96", "160", "320", "lossless")

SPOTIFY_FLATPAK_ID = "com.spotify.Client"
SPOTIFY_CDP_PORT = 9229

SPOTIFY_CLIENT_CONFIG_DIR = os.path.join(DECK_HOME, ".var", "app", SPOTIFY_FLATPAK_ID, "config", "spotify")
SPOTIFY_CLIENT_CACHE_DIR = os.path.join(DECK_HOME, ".var", "app", SPOTIFY_FLATPAK_ID, "cache", "spotify")

CHORD_ACTION_IDS = (
    "previous",
    "next",
    "play_pause",
    "volume_up",
    "volume_down",
    "toggle_like",
    "cycle_pinned",
    "toggle_lyrics",
    "pocket_mode",
)
GUIDE_BUTTON_IDS = frozenset({13, 14, 27, 28})
RESERVED_VALVE_TARGET_BUTTONS = frozenset({3, 5, 6})
MAX_CHORD_BUTTONS = 4
MIN_BUTTON_ID = 0
MAX_BUTTON_ID = 28

DEFAULT_CHORD_BINDINGS: dict[str, list[int]] = {
    "previous": [],
    "next": [],
    "play_pause": [],
    "volume_up": [],
    "volume_down": [],
    "toggle_like": [],
    "cycle_pinned": [],
    "toggle_lyrics": [],
    "pocket_mode": [],
}

DEFAULT_SETTINGS = {
    "device_name": "",
    "audio_backend": "librespot",
    "audio_quality": "320",
    "bitrate": 320,
    "bit_perfect_clock": True,
    "spotify_client_id": "",
    "normalisation": True,
    "normalisation_pregain": 0.0,
    "gapless": True,
    "crossfade_seconds": 0,
    "autoplay": True,
    "playlist_folders": [],
    "spotify_folder_tree": [],
    "game_audio_profiles": {},
    "active_game_override_snapshot": None,
    "soundtrack_launch_debounce": 3.5,
    "soundtrack_exit_debounce": 3.0,
    "soundtrack_unbound_policy": "keep_playing",
    "soundtrack_default_playlist": "",
    "soundtrack_default_mode": "remember_position",
    "auto_ducking": True,
    "auto_ducking_volume": 30,
    "duck_fade_down_duration": 1.0,
    "duck_fade_up_duration": 1.5,
    "ducking_mode": "proportional",
    "ducking_proportional_pct": 50,
    "voice_ducking_enabled": True,
    "voice_ducking_volume": 25,
    "voice_ducking_hold_delay": 1.2,
    "gamepad_chords_enabled": True,
    "silent_banner_enabled": True,
    "silent_banner_position": "top-right",
    "gamepad_chord_bindings": {k: list(v) for k, v in DEFAULT_CHORD_BINDINGS.items()},
    "toast_enabled": True,
    "toast_sound_enabled": False,
    "toast_position": "top_right",
    "overlay_enabled": False,
    "overlay_position": "top-right",
    "overlay_autohide": False,
    "overlay_show_progress": False,
    "overlay_lyrics_enabled": False,
    "overlay_lyrics_offset_ms": 0,
    "overlay_autohide_duration_s": 6,
    "romanize_lyrics_enabled": False,
    "romanize_display_style": "dual",
    "romanize_overlay_enabled": False,
    "eq_preset": "flat",
    "eq_custom_bands": [0.0] * 10,
    "trigger_nav_enabled": True,
    "trigger_seek_seconds": 10,
    "trigger_page_size": 15,
    "show_controller_hints": True,
    "pinned_playlists": [],
    "sleep_timer_fade_enabled": True,
    "sleep_timer_fade_duration": 30,
    "dock_auto_switch_enabled": False,
    "dock_target_sink": "auto",
    "dock_respect_bluetooth": True,
    "dock_pause_on_undock": False,
    "dock_toast_enabled": True,
    "resilience_auto_resume": True,
    "resilience_bookmark_expiry_hours": 12,
    "resilience_bookmark_never_expires": False,
    "resilience_toast_enabled": True,
    "resilience_prompt_held_enabled": True,
    "mpris_enabled": True,
    "mpris_auto_proxy": True,
    "accent_theme": "spotify_green",
    "eco_mode_enabled": True,
    "eco_timeout_minutes": 15,
    "eco_sleep_spotify_client": False,
    "preferred_podcast_speed": 1.0,
    "search_history": [],
    "travel_mode_enabled": False,
    "travel_mode_manual": False,
    "travel_mode_auto_enabled": True,
    "travel_mode_show_when_online": False,
    "offline_min_free_gb": 3.0,
    "offline_storage_path": SPOTIFY_CLIENT_CACHE_DIR,
    "tv_auto_activate_mode": "off",
    "tv_layout_override": "auto",
    "tv_visualizer_enabled": True,
    "tv_visualizer_style": "left_bars",
    "tv_burnin_guard_enabled": False,
    "stats_tracking_enabled": True,
    "cache_quota_mb": 500,
    "desktop_chords_opt_in": False,
    "local_music_dirs": [],
    "voice_search_enabled": False,
    "voice_search_binary_path": "",
    "voice_search_model": "base",
    "voice_search_language": "auto",
    "voice_search_mic_source": "",
    "tv_mini_hud_mode": "auto",
    "tv_mini_hud_always_visible": False,
    "canvas_enabled": False,
    "canvas_overlay_enabled": False,
    "wol_hosts": [],
    "ha_enabled": False,
    "ha_webhook_url": "",
    "ha_mqtt_host": "",
    "ha_mqtt_port": 1883,
    "ha_mqtt_topic": "deckify/events",
    "ha_allow_non_local": False,
    "ha_privacy_redact": False,
    "feature_kill_switches": {fid: True for fid in OPTIONAL_FEATURE_IDS},
    "safe_mode_active": False,
    "safe_mode_snapshot": None,
}

ALLOWED_PLAYBACK_SPEEDS = (0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0)

SPOTIFY_AUTH_URL = "https://accounts.spotify.com/authorize"
SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token"  # nosec B105
SPOTIFY_API_BASE = "https://api.spotify.com/v1"
SPOTIFY_SCOPES = (
    "user-read-currently-playing user-read-playback-state user-modify-playback-state "
    "playlist-read-private playlist-read-collaborative playlist-modify-public "
    "playlist-modify-private user-library-read user-library-modify "
    "user-follow-read user-read-recently-played user-top-read "
    "user-read-playback-position"
)
CURRENT_SCOPES_VERSION = 8
OAUTH_SERVER_PORT = 39281
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_PINNED_PLAYLISTS = 4
VALID_PINNED_TYPES = ("playlist", "album", "liked_songs")

_API_SSL_CTX: ssl.SSLContext | None = None
for _ca in ("/etc/ssl/certs/ca-certificates.crt", "/etc/ssl/cert.pem"):
    if os.path.isfile(_ca):
        _API_SSL_CTX = ssl.create_default_context(cafile=_ca)  # pragma: no cover
        break  # pragma: no cover
if _API_SSL_CTX is None:
    _API_SSL_CTX = ssl.create_default_context()


def sanitize_feature_kill_switches(raw: Any) -> dict[str, bool]:
    """Normalize feature_kill_switches to all 12 known OPTIONAL_FEATURE_IDS defaulting to True."""
    if not isinstance(raw, dict):
        return {fid: True for fid in OPTIONAL_FEATURE_IDS}
    result: dict[str, bool] = {}
    for fid in OPTIONAL_FEATURE_IDS:
        val = raw.get(fid, True)
        result[fid] = val if isinstance(val, bool) else True
    return result


def _sanitize_pinned_playlists(raw: Any) -> list[dict[str, Any]]:
    """Validate, deduplicate, and cap pinned playlist items to MAX_PINNED_PLAYLISTS."""
    if not isinstance(raw, list):
        return []
    result: list[dict[str, Any]] = []
    seen_uris: set[str] = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        uri = item.get("uri")
        name = item.get("name")
        if not isinstance(uri, str) or not uri.strip():
            continue
        if not isinstance(name, str) or not name.strip():
            continue
        uri = uri.strip()
        if uri in seen_uris:
            continue
        seen_uris.add(uri)
        item_type = item.get("type")
        if item_type not in VALID_PINNED_TYPES:
            item_type = "playlist"
        raw_img = item.get("image_url")
        image_url = raw_img.strip() if isinstance(raw_img, str) and raw_img.strip() else None
        result.append(
            {
                "uri": uri,
                "name": name.strip(),
                "type": item_type,
                "image_url": image_url,
            }
        )
        if len(result) >= MAX_PINNED_PLAYLISTS:
            break
    return result


def _normalize_chord_buttons(raw_btns: Any) -> tuple[list[int] | None, str | None]:
    """Validate, normalize (28 -> 27), deduplicate, and sort a chord button list."""
    if not isinstance(raw_btns, list):
        return None, "Chord binding must be a list of button IDs"
    seen: set[int] = set()
    normalized: list[int] = []
    for btn in raw_btns:
        if isinstance(btn, bool) or not isinstance(btn, int) or not (MIN_BUTTON_ID <= btn <= MAX_BUTTON_ID):
            return None, "Invalid button ID in chord binding"
        canon = 27 if btn == 28 else btn
        if canon not in seen:
            seen.add(canon)
            normalized.append(canon)
    normalized.sort()
    if len(normalized) > MAX_CHORD_BUTTONS:
        return None, "Chords support up to 4 buttons."
    if any(b in GUIDE_BUTTON_IDS for b in normalized):
        return (
            None,
            "STEAM / QAM button combos are intercepted by SteamOS and don't work in-game. Use other buttons like L4, R4, L5, or R5.",  # noqa: E501
        )
    if (
        len(normalized) == 2
        and any(b in GUIDE_BUTTON_IDS for b in normalized)
        and any(b in RESERVED_VALVE_TARGET_BUTTONS for b in normalized)
    ):
        return None, "That combination is reserved by Steam. Choose a different one."
    return normalized, None


def _sanitize_chord_bindings(raw: Any) -> dict[str, list[int]]:
    """Recover valid chord bindings from persisted disk JSON without shared references."""
    if not isinstance(raw, dict):
        return {k: list(v) for k, v in DEFAULT_CHORD_BINDINGS.items()}
    used_chords: set[tuple[int, ...]] = set()
    result: dict[str, list[int]] = {}
    for action in CHORD_ACTION_IDS:
        if action not in raw:
            candidate = list(DEFAULT_CHORD_BINDINGS[action])
        else:
            norm, err = _normalize_chord_buttons(raw[action])
            candidate = list(DEFAULT_CHORD_BINDINGS[action]) if err is not None or norm is None else norm
        chord_key = tuple(candidate)
        if chord_key:
            if chord_key in used_chords:
                candidate = []
            else:
                used_chords.add(chord_key)
        result[action] = list(candidate)
    return result


def _validate_chord_bindings(
    raw: Any,
    base_bindings: dict[str, Any] | None = None,
) -> tuple[dict[str, list[int]] | None, str | None]:
    """Strictly validate a gamepad_chord_bindings payload for set_setting."""
    if not isinstance(raw, dict):
        return None, "gamepad_chord_bindings must be a dict"
    for action_key in raw:
        if action_key not in CHORD_ACTION_IDS:
            return None, f"Unknown chord action: {action_key}"
    if base_bindings is not None:
        merged = _sanitize_chord_bindings(base_bindings)
    else:
        merged = {k: list(v) for k, v in DEFAULT_CHORD_BINDINGS.items()}
    for action_key, raw_btns in raw.items():
        norm, err = _normalize_chord_buttons(raw_btns)
        if err is not None or norm is None:
            return None, err
        merged[action_key] = norm
    seen_chords: set[tuple[int, ...]] = set()
    result: dict[str, list[int]] = {}
    for action in CHORD_ACTION_IDS:
        btns = list(merged.get(action, []))
        chord_key = tuple(btns)
        if chord_key:
            if chord_key in seen_chords:
                return None, "Duplicate chord binding across actions"
            seen_chords.add(chord_key)
        result[action] = btns
    return result, None


def _default_tokens_path(settings_file: str | None = None) -> str:
    if settings_file:
        return os.path.join(os.path.dirname(os.path.abspath(settings_file)), "tokens.json")
    return TOKENS_FILE


def load_tokens(tokens_file: str | None = None) -> dict[str, Any]:
    """Load OAuth tokens from dedicated tokens.json, quarantining corrupt JSON."""
    target = tokens_file or TOKENS_FILE
    if not os.path.exists(target):
        return {}
    try:
        with open(target, encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            quarantine_corrupt_file(target)
            return {}
        return {k: data[k] for k in TOKEN_KEYS if k in data}
    except json.JSONDecodeError:
        quarantine_corrupt_file(target)
        return {}
    except OSError:
        return {}


def save_tokens(tokens: dict[str, Any], tokens_file: str | None = None) -> None:
    """Persist OAuth tokens atomically to tokens.json with 0o600 permissions."""
    target = tokens_file or TOKENS_FILE
    payload = {k: tokens[k] for k in TOKEN_KEYS if k in tokens and tokens[k] is not None}
    atomic_write_json(target, payload, mode=0o600)


def _clamp_with_field_meta(domain: str, field_name: str, value: Any, default: Any) -> Any:
    meta = SETTINGS_FIELD_META.get((domain, field_name))
    if meta is None:
        return value
    if meta.options is not None and isinstance(default, str):
        val_str = str(value).strip() if value is not None else default
        if val_str in meta.options:
            return val_str
        lowered = val_str.lower()
        for opt in meta.options:
            if opt.lower() == lowered:
                return opt
        return default
    if meta.options is not None and isinstance(default, float):
        if isinstance(value, bool):
            return default
        try:
            num = float(value)
        except (TypeError, ValueError):
            return default
        if not math.isfinite(num):
            return default
        allowed = [float(o) for o in meta.options]
        return num if num in allowed else default
    if meta.min is not None or meta.max is not None:
        if isinstance(value, bool):
            return default
        if isinstance(default, int) and not isinstance(default, bool):
            try:
                num_i = int(value)
            except (TypeError, ValueError):
                return default
            if meta.min is not None:
                num_i = max(int(meta.min), num_i)
            if meta.max is not None:
                num_i = min(int(meta.max), num_i)
            return num_i
        try:
            num_f = float(value)
        except (TypeError, ValueError):
            return default
        if not math.isfinite(num_f):
            return default
        if meta.min is not None:
            num_f = max(float(meta.min), num_f)
        if meta.max is not None:
            num_f = min(float(meta.max), num_f)
        return num_f
    return value


def _sanitize_flat_settings(saved: dict[str, Any]) -> dict[str, Any]:
    """Sanitize a flat settings dict against all legacy + FieldMeta constraints."""
    default_settings = DEFAULT_SETTINGS
    for obsolete in ("mix_mode", "mixed_playlists"):
        saved.pop(obsolete, None)
    merged = {**copy.deepcopy(default_settings), **saved}
    raw_cf = merged.get("crossfade_seconds", 0)
    if isinstance(raw_cf, bool):
        merged["crossfade_seconds"] = 0
    else:
        try:
            merged["crossfade_seconds"] = max(0, min(12, int(raw_cf)))
        except (TypeError, ValueError):
            merged["crossfade_seconds"] = 0
    if merged["device_name"] == "Steam Deck" and not saved.get("device_name_customized"):
        merged["device_name"] = ""
    if merged.get("audio_backend") not in VALID_AUDIO_BACKENDS:
        merged["audio_backend"] = "librespot"
    raw_q = str(merged.get("audio_quality") or merged.get("bitrate", 320)).lower()
    if merged["audio_backend"] == "librespot":
        if raw_q not in VALID_LIBRESPOT_QUALITIES:
            raw_q = "320"
        merged["audio_quality"] = raw_q
        merged["bitrate"] = int(raw_q)
    else:
        if raw_q not in VALID_SPOTIFY_CLIENT_QUALITIES:
            raw_q = "320"
        merged["audio_quality"] = raw_q
        merged["bitrate"] = 320 if raw_q == "lossless" else int(raw_q)
    if not isinstance(merged.get("playlist_folders"), list):
        merged["playlist_folders"] = []
    if not isinstance(merged.get("spotify_folder_tree"), list):
        merged["spotify_folder_tree"] = []
    if not isinstance(merged.get("game_audio_profiles"), dict):
        merged["game_audio_profiles"] = {}
    raw_game_snap = merged.get("active_game_override_snapshot")
    if raw_game_snap is not None:
        if not isinstance(raw_game_snap, dict):
            merged["active_game_override_snapshot"] = None
        else:
            snap_app_id = raw_game_snap.get("app_id")
            if (
                isinstance(snap_app_id, bool)
                or not isinstance(snap_app_id, int)
                or not (1 <= snap_app_id <= 0xFFFFFFFF)
            ):
                merged["active_game_override_snapshot"] = None
    for _k, _default in (("soundtrack_launch_debounce", 3.5), ("soundtrack_exit_debounce", 3.0)):
        try:
            merged[_k] = max(0.5, min(10.0, float(merged.get(_k, _default))))
        except (TypeError, ValueError):
            merged[_k] = _default
    if merged.get("soundtrack_unbound_policy") not in ("keep_playing", "pause"):
        merged["soundtrack_unbound_policy"] = "keep_playing"
    if not isinstance(merged.get("soundtrack_default_playlist"), str):
        merged["soundtrack_default_playlist"] = ""
    if merged.get("soundtrack_default_mode") not in ("remember_position", "fresh_start"):
        merged["soundtrack_default_mode"] = "remember_position"
    if not isinstance(merged.get("overlay_enabled"), bool):
        merged["overlay_enabled"] = bool(merged.get("overlay_enabled", False))
    if merged.get("overlay_position") not in ("top-left", "top-right", "bottom-left", "bottom-right"):
        merged["overlay_position"] = "top-right"
    if not isinstance(merged.get("overlay_autohide"), bool):
        merged["overlay_autohide"] = bool(merged.get("overlay_autohide", False))
    if not isinstance(merged.get("overlay_show_progress"), bool):
        merged["overlay_show_progress"] = bool(merged.get("overlay_show_progress", False))
    if not isinstance(merged.get("overlay_lyrics_enabled"), bool):
        merged["overlay_lyrics_enabled"] = bool(merged.get("overlay_lyrics_enabled", False))
    try:
        merged["overlay_lyrics_offset_ms"] = max(-2000, min(2000, int(merged.get("overlay_lyrics_offset_ms", 0))))
    except (TypeError, ValueError):
        merged["overlay_lyrics_offset_ms"] = 0
    try:
        merged["overlay_autohide_duration_s"] = max(3, min(15, int(merged.get("overlay_autohide_duration_s", 6))))
    except (TypeError, ValueError):
        merged["overlay_autohide_duration_s"] = 6
    if not isinstance(merged.get("romanize_lyrics_enabled"), bool):
        merged["romanize_lyrics_enabled"] = bool(merged.get("romanize_lyrics_enabled", False))
    if merged.get("romanize_display_style") not in ("dual", "romanized_only"):
        merged["romanize_display_style"] = "dual"
    if not isinstance(merged.get("romanize_overlay_enabled"), bool):
        merged["romanize_overlay_enabled"] = bool(merged.get("romanize_overlay_enabled", False))
    if merged.get("eq_preset") not in ("flat", "bass", "vocal", "gaming", "deck_speakers", "late_night", "custom"):
        merged["eq_preset"] = "flat"
    raw_bands = merged.get("eq_custom_bands")
    if isinstance(raw_bands, list):
        clamped_bands: list[float] = []
        for idx in range(10):
            if idx < len(raw_bands):
                try:
                    b_val = float(raw_bands[idx])
                    if b_val != b_val:
                        b_val = 0.0
                except (TypeError, ValueError):
                    b_val = 0.0
            else:
                b_val = 0.0
            clamped_bands.append(round(max(-12.0, min(12.0, b_val)), 2))
        merged["eq_custom_bands"] = clamped_bands
    else:
        merged["eq_custom_bands"] = [0.0] * 10
    if not isinstance(merged.get("auto_ducking"), bool):
        merged["auto_ducking"] = bool(merged.get("auto_ducking", True))
    try:
        merged["duck_fade_down_duration"] = max(0.5, min(3.0, float(merged.get("duck_fade_down_duration", 1.0))))
    except (TypeError, ValueError):
        merged["duck_fade_down_duration"] = 1.0
    try:
        merged["duck_fade_up_duration"] = max(0.5, min(3.0, float(merged.get("duck_fade_up_duration", 1.5))))
    except (TypeError, ValueError):
        merged["duck_fade_up_duration"] = 1.5
    if merged.get("ducking_mode") not in ("proportional", "fixed"):
        merged["ducking_mode"] = "proportional"
    try:
        merged["ducking_proportional_pct"] = max(10, min(90, int(merged.get("ducking_proportional_pct", 50))))
    except (TypeError, ValueError):
        merged["ducking_proportional_pct"] = 50
    if not isinstance(merged.get("voice_ducking_enabled"), bool):
        merged["voice_ducking_enabled"] = bool(merged.get("voice_ducking_enabled", True))
    try:
        merged["voice_ducking_volume"] = max(10, min(50, int(merged.get("voice_ducking_volume", 25))))
    except (TypeError, ValueError):
        merged["voice_ducking_volume"] = 25
    try:
        merged["voice_ducking_hold_delay"] = max(0.5, min(3.0, float(merged.get("voice_ducking_hold_delay", 1.2))))
    except (TypeError, ValueError):
        merged["voice_ducking_hold_delay"] = 1.2
    if not isinstance(merged.get("sleep_timer_fade_enabled"), bool):
        merged["sleep_timer_fade_enabled"] = bool(merged.get("sleep_timer_fade_enabled", True))
    try:
        merged["sleep_timer_fade_duration"] = max(5, min(120, int(merged.get("sleep_timer_fade_duration", 30))))
    except (TypeError, ValueError):
        merged["sleep_timer_fade_duration"] = 30
    for _rbool, _rdef in (
        ("resilience_auto_resume", True),
        ("resilience_bookmark_never_expires", False),
        ("resilience_toast_enabled", True),
        ("resilience_prompt_held_enabled", True),
        ("mpris_enabled", True),
        ("mpris_auto_proxy", True),
        ("travel_mode_show_when_online", False),
        ("stats_tracking_enabled", True),
    ):
        if not isinstance(merged.get(_rbool), bool):
            merged[_rbool] = bool(merged.get(_rbool, _rdef))
    raw_expiry = merged.get("resilience_bookmark_expiry_hours", 12)
    if isinstance(raw_expiry, bool):
        merged["resilience_bookmark_expiry_hours"] = 12
    else:
        try:
            merged["resilience_bookmark_expiry_hours"] = max(1, min(24, int(raw_expiry)))
        except (TypeError, ValueError):
            merged["resilience_bookmark_expiry_hours"] = 12
    raw_silent_banner = merged.get("silent_banner_enabled", True)
    if isinstance(raw_silent_banner, bool):
        merged["silent_banner_enabled"] = raw_silent_banner
    elif isinstance(raw_silent_banner, int):
        merged["silent_banner_enabled"] = bool(raw_silent_banner)
    else:
        merged["silent_banner_enabled"] = True
    raw_banner_pos = merged.get("silent_banner_position", "top-right")
    if isinstance(raw_banner_pos, str):
        norm_banner_pos = raw_banner_pos.strip().lower().replace("_", "-")
    else:
        norm_banner_pos = "top-right"
    if norm_banner_pos not in ("top-left", "top-right", "bottom-left", "bottom-right"):
        norm_banner_pos = "top-right"
    merged["silent_banner_position"] = norm_banner_pos
    merged["gamepad_chord_bindings"] = _sanitize_chord_bindings(merged.get("gamepad_chord_bindings"))
    merged["pinned_playlists"] = _sanitize_pinned_playlists(merged.get("pinned_playlists"))
    merged["feature_kill_switches"] = sanitize_feature_kill_switches(merged.get("feature_kill_switches"))
    if not isinstance(merged.get("safe_mode_active"), bool):
        merged["safe_mode_active"] = bool(merged.get("safe_mode_active", False))
    raw_safe_snap = merged.get("safe_mode_snapshot")
    if isinstance(raw_safe_snap, dict):
        merged["safe_mode_snapshot"] = {
            fid: raw_safe_snap[fid]
            for fid in OPTIONAL_FEATURE_IDS
            if fid in raw_safe_snap and isinstance(raw_safe_snap[fid], bool)
        }
    else:
        merged["safe_mode_snapshot"] = None
    return merged


def flat_to_v2(flat: dict[str, Any]) -> dict[str, Any]:
    """Convert a sanitized flat settings dictionary into a SettingsV2 nested dictionary."""
    v2_obj = SettingsV2()
    v2_dict = dataclasses.asdict(v2_obj)
    for flat_key, value in flat.items():
        if flat_key in TOKEN_KEYS:
            continue
        target = V1_TO_V2_MAP.get(flat_key)
        if target is None:
            continue
        domain, field_name = target
        v2_dict[domain][field_name] = copy.deepcopy(value)
    if not v2_dict["features"].get("offline_storage_path"):
        v2_dict["features"]["offline_storage_path"] = SPOTIFY_CLIENT_CACHE_DIR
    return v2_dict


def v2_to_flat(v2: dict[str, Any]) -> dict[str, Any]:
    """Flatten a SettingsV2 nested dictionary into a sanitized flat settings dict."""
    flat: dict[str, Any] = {}
    for domain in SETTINGS_DOMAIN_CLASSES:
        section = v2.get(domain)
        if isinstance(section, dict):
            for field_name, val in section.items():
                flat[field_name] = copy.deepcopy(val)
    return _sanitize_flat_settings(flat)


def sanitize_v2_settings(raw_v2: dict[str, Any]) -> dict[str, Any]:
    """Sanitize a SettingsV2 dictionary via FieldMeta and domain rules."""
    flat = v2_to_flat(raw_v2)
    return flat_to_v2(flat)


def migrate_v1_to_v2(
    raw_v1: dict[str, Any],
    settings_file: str | None = None,
    tokens_file: str | None = None,
) -> dict[str, Any]:
    """Migrate a v1 flat settings dict to v2, creating .v1.bak and extracting tokens.json."""
    target_settings = settings_file or SETTINGS_FILE
    target_tokens = tokens_file or _default_tokens_path(target_settings)

    bak_path = f"{target_settings}.v1.bak"
    if not os.path.exists(bak_path):
        atomic_write_json(bak_path, raw_v1, mode=0o600)

    extracted_tokens = {k: raw_v1[k] for k in TOKEN_KEYS if k in raw_v1 and raw_v1[k] not in (None, "")}
    if extracted_tokens:
        existing_tokens = load_tokens(target_tokens)
        merged_tokens = {**existing_tokens, **extracted_tokens}
        save_tokens(merged_tokens, target_tokens)

    cleaned_v1 = {k: v for k, v in raw_v1.items() if k not in TOKEN_KEYS}
    sanitized_flat = _sanitize_flat_settings(cleaned_v1)
    v2_dict = flat_to_v2(sanitized_flat)
    atomic_write_json(target_settings, v2_dict, mode=0o600)
    return v2_dict


def load_settings_v2(
    settings_file: str | None = None,
    tokens_file: str | None = None,
) -> dict[str, Any]:
    """Load SettingsV2 from disk, eagerly migrating v1 or recovering from corrupt JSON."""
    target_file = settings_file or SETTINGS_FILE
    target_tokens = tokens_file or _default_tokens_path(target_file)
    if not os.path.exists(target_file):
        return flat_to_v2(copy.deepcopy(DEFAULT_SETTINGS))

    try:
        with open(target_file, encoding="utf-8") as f:
            saved = json.load(f)
    except json.JSONDecodeError:
        quarantine_corrupt_file(target_file)
        bak_path = f"{target_file}.v1.bak"
        if os.path.exists(bak_path):
            try:
                with open(bak_path, encoding="utf-8") as bf:
                    bak_data = json.load(bf)
                if isinstance(bak_data, dict):
                    return migrate_v1_to_v2(bak_data, target_file, target_tokens)
            except Exception:
                pass
        return flat_to_v2(copy.deepcopy(DEFAULT_SETTINGS))
    except OSError:
        return flat_to_v2(copy.deepcopy(DEFAULT_SETTINGS))

    if not isinstance(saved, dict):
        quarantine_corrupt_file(target_file)
        return flat_to_v2(copy.deepcopy(DEFAULT_SETTINGS))

    if saved.get("schema_version") == 2:
        # Strip any accidentally embedded token keys from v2 settings.json
        for tk in TOKEN_KEYS:
            saved.pop(tk, None)
        return sanitize_v2_settings(saved)

    return migrate_v1_to_v2(saved, target_file, target_tokens)


def resolve_setting_key(
    key: str,
    deprecations: Any = None,
) -> tuple[str, str] | None:
    """Resolve a v2 'domain.field' or deprecated v1 flat key into (domain, field_name)."""
    if "." in key:
        domain, field_name = key.split(".", 1)
        domain_cls = SETTINGS_DOMAIN_CLASSES.get(domain)
        if domain_cls is not None and any(f.name == field_name for f in dataclasses.fields(domain_cls)):
            return (domain, field_name)
        return None
    target = V1_TO_V2_MAP.get(key)
    if target is not None and deprecations is not None:
        domain, field_name = target
        deprecations.warn_once(
            "settings",
            key,
            f"{domain}.{field_name}",
            remove_in="v1.0.0",
        )
    return target


def get_setting_value(
    settings: dict[str, Any],
    key: str,
    default: Any = None,
    deprecations: Any = None,
) -> Any:
    """Read a setting by v2 'domain.field' or deprecated v1 flat key."""
    resolved = resolve_setting_key(key, deprecations=deprecations)
    if resolved is None:
        return settings.get(key, default)
    domain, field_name = resolved
    if isinstance(settings.get(domain), dict):
        return settings[domain].get(field_name, default)
    return settings.get(field_name, default)


def set_setting_value(
    settings: dict[str, Any],
    key: str,
    value: Any,
    deprecations: Any = None,
) -> tuple[bool, Any, str | None]:
    """Validate/clamp and write a setting by v2 'domain.field' or deprecated v1 flat key."""
    resolved = resolve_setting_key(key, deprecations=deprecations)
    if resolved is None:
        return False, None, f"unknown setting: {key}"
    domain, field_name = resolved
    default_val = DEFAULT_SETTINGS.get(field_name)
    sanitized = _clamp_with_field_meta(domain, field_name, value, default_val)
    if isinstance(settings.get(domain), dict):
        settings[domain][field_name] = sanitized
    else:
        settings[field_name] = sanitized
    return True, sanitized, None


def _load_settings(settings_file: str | None = None) -> dict[str, Any]:
    target_file = settings_file or SETTINGS_FILE
    if not os.path.exists(target_file):
        return copy.deepcopy(DEFAULT_SETTINGS)
    v2 = load_settings_v2(target_file)
    flat = v2_to_flat(v2)
    tokens = load_tokens(_default_tokens_path(target_file))
    for k, v in tokens.items():
        flat[k] = v
    return flat


_load_settings_impl = _load_settings


def _save_settings_impl(settings: dict[str, Any], settings_file: str | None = None) -> None:
    target_file = settings_file or SETTINGS_FILE
    payload = copy.deepcopy(settings)
    if isinstance(payload, dict):
        token_updates = {k: payload.pop(k) for k in TOKEN_KEYS if k in payload and payload[k] is not None}
        if token_updates:
            tokens_path = _default_tokens_path(target_file)
            existing_tokens = load_tokens(tokens_path)
            save_tokens({**existing_tokens, **token_updates}, tokens_path)
    atomic_write_json(target_file, payload, mode=0o600)


def _save_settings(settings: dict[str, Any], settings_file: str | None = None) -> None:
    main_mod = sys.modules.get("main")
    if main_mod is not None:
        target_save = getattr(main_mod, "_save_settings", None)
        default_save = getattr(main_mod, "_default_save_settings", None)
        if target_save is not None and target_save is not default_save and target_save is not _save_settings:
            target_save(settings, settings_file)
            return
    _save_settings_impl(settings, settings_file)


def clamp_offline_min_free_gb(value: Any) -> float:
    """Clamp offline minimum free-space threshold in GB to [0.5, 50.0], defaulting to 3.0."""
    if isinstance(value, bool) or value is None:
        return 3.0
    try:
        num = float(value)
    except (TypeError, ValueError):
        return 3.0
    if not math.isfinite(num):
        return 3.0
    return max(0.5, min(50.0, num))


def get_disk_free_bytes(path: str) -> int:
    """Return non-root available bytes for the filesystem containing `path` or its nearest existing parent."""
    target = os.path.abspath(os.path.expanduser(str(path or SPOTIFY_CLIENT_CACHE_DIR)))
    while target and not os.path.exists(target):
        parent = os.path.dirname(target)
        if parent == target:
            break
        target = parent
    if hasattr(os, "statvfs"):
        st = os.statvfs(target)
        return int(st.f_bavail) * int(st.f_frsize)
    return int(shutil.disk_usage(target).free)


def check_disk_guardrail(path: str, min_free_gb: float = 3.0) -> dict[str, Any]:
    """Check whether `path` has at least `min_free_gb` free bytes available for offline downloads."""
    target_path = str(path or SPOTIFY_CLIENT_CACHE_DIR)
    free_bytes = get_disk_free_bytes(target_path)
    min_gb = clamp_offline_min_free_gb(min_free_gb)
    required_bytes = int(min_gb * (1024**3))
    return {
        "allowed": free_bytes >= required_bytes,
        "free_bytes": free_bytes,
        "free_gb": round(free_bytes / (1024**3), 2),
        "min_free_gb": min_gb,
        "path": target_path,
    }
