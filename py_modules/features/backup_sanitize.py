"""Pure constants, sanitizers, hash, and merge helpers for profile backups."""
from __future__ import annotations

import contextlib
import copy
import hashlib
import json
import math
import re

from py_modules.features.soundtrack import SoundtrackManager, validate_app_id

BACKUP_SCHEMA_VERSION = 2
VALID_BACKUP_SCOPES = ("full", "layout")
BACKUP_FILENAME_RE = re.compile(
    r"^deckify-backup-\d{8}-\d{6}(?:-[A-Za-z0-9_-]+)?\.json$"
)
MAX_BACKUP_BYTES = 10 * 1024 * 1024
REDACTED_SETTING_KEYS = frozenset({
    "access_token",
    "refresh_token",
    "token_expires_at",
    "active_game_override_snapshot",
    "spotify_client_id",
    "spotify_folder_tree",
    "profiles",
    "active_profile_id",
    "ha_webhook_token",
    "ha_webhook_url",
    "ha_mqtt_username",
    "ha_mqtt_password",
})
LAYOUT_PROFILE_SETTING_KEYS: tuple[str, ...] = (
    # Overlay / TV Mini-HUD
    "overlay_enabled",
    "overlay_position",
    "overlay_autohide",
    "overlay_show_progress",
    "overlay_lyrics_enabled",
    "overlay_lyrics_offset_ms",
    "overlay_autohide_duration_s",
    "romanize_lyrics_enabled",
    "romanize_display_style",
    "romanize_overlay_enabled",
    "tv_mini_hud_mode",
    "tv_mini_hud_always_visible",
    "canvas_enabled",
    "canvas_overlay_enabled",
    # TV Split-View
    "tv_auto_activate_mode",
    "tv_layout_override",
    "tv_visualizer_enabled",
    "tv_visualizer_style",
    "tv_burnin_guard_enabled",
    # Theme / Language / Hints / Notifications
    "accent_theme",
    "ui_language",
    "show_controller_hints",
    "toast_enabled",
    "toast_sound_enabled",
    "toast_position",
    "silent_banner_enabled",
    "silent_banner_position",
    # Chords & Nav
    "gamepad_chords_enabled",
    "desktop_chords_opt_in",
    "gamepad_chord_bindings",
    "trigger_nav_enabled",
    "trigger_seek_seconds",
    "trigger_page_size",
    # Pinned Playlists
    "pinned_playlists",
)
LAYOUT_PROTECTED_LOCAL_KEYS: frozenset[str] = frozenset({
    "dock_target_sink",
    "dock_auto_switch_enabled",
    "dock_respect_bluetooth",
    "dock_pause_on_undock",
    "offline_storage_path",
    "audio_backend",
    "device_name",
    "device_name_customized",
    "scopes_version",
}) | REDACTED_SETTING_KEYS
PRESERVED_LOCAL_SETTING_KEYS = (
    "ha_webhook_url",
    "ha_webhook_token",
    "ha_mqtt_username",
    "ha_mqtt_password",
    "access_token",
    "refresh_token",
    "token_expires_at",
    "spotify_client_id",
    "scopes_version",
    "active_game_override_snapshot",
    "dock_target_sink",
    "dock_auto_switch_enabled",
    "dock_respect_bluetooth",
    "dock_pause_on_undock",
    "offline_storage_path",
    "device_name",
    "device_name_customized",
    "tv_auto_activate_mode",
    "tv_layout_override",
    "audio_backend",
)


def _sanitize_ui_state(raw_ui_state: object) -> dict[str, object]:
    """Sanitize optional frontend UI state stored in layout profile backups."""
    if not isinstance(raw_ui_state, dict):
        return {}
    cleaned: dict[str, object] = {}
    pos = raw_ui_state.get("steam_menu_position")
    if not isinstance(pos, bool) and isinstance(pos, int) and 1 <= pos <= 9:
        cleaned["steam_menu_position"] = pos
    return cleaned


def _compute_backup_sha256(envelope_without_checksum: dict) -> str:
    """Compute canonical SHA-256 hex digest over a backup envelope without its checksum."""
    canonical = json.dumps(
        envelope_without_checksum,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _detect_source_device() -> str:
    """Best-effort detection of the host hardware label ('Steam Deck', 'Steam Machine', etc.)."""
    try:
        from py_modules.domains.playback.controls import detect_host_hardware_label

        return str(detect_host_hardware_label() or "Local Device")
    except Exception:
        return "Local Device"


def _clamp_eq_bands(raw_bands) -> list[float]:
    if not isinstance(raw_bands, list):
        return [0.0] * 10
    result: list[float] = []
    for idx in range(10):
        val = 0.0
        if idx < len(raw_bands):
            item = raw_bands[idx]
            if not isinstance(item, bool) and isinstance(item, (int, float)):
                fval = float(item)
                if math.isfinite(fval):
                    val = round(max(-12.0, min(12.0, fval)), 2)
        result.append(val)
    return result


def _sanitize_lyrics_offsets(raw_offsets) -> dict[str, int]:
    if not isinstance(raw_offsets, dict):
        return {}
    cleaned: dict[str, int] = {}
    for k, v in raw_offsets.items():
        if not isinstance(k, str):
            continue
        tid = k.strip()
        if not tid or isinstance(v, bool):
            continue
        try:
            clamped = max(-10000, min(10000, int(v)))
        except (TypeError, ValueError):
            continue
        if clamped != 0:
            cleaned[tid] = clamped
    return cleaned


def _sanitize_game_profiles(raw_profiles) -> dict[str, dict]:
    if not isinstance(raw_profiles, dict):
        return {}
    sm = SoundtrackManager(None)
    cleaned: dict[str, dict] = {}
    for raw_key, raw_prof in raw_profiles.items():
        if not isinstance(raw_prof, dict):
            continue
        try:
            app_id = validate_app_id(raw_key)
        except ValueError:
            continue
        sanitized = sm._sanitize_profile(app_id, raw_prof)
        sanitized["app_id"] = app_id
        cleaned[str(app_id)] = sanitized
    return cleaned


def _sanitize_playlist_folders(raw_folders) -> list[dict]:
    if not isinstance(raw_folders, list):
        return []
    return [copy.deepcopy(f) for f in raw_folders if isinstance(f, dict)]


def _hashable_folder_id(value: object) -> str | int | None:
    """Return a hashable folder id or None (unhashable ids never crash)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (str, int)):
        return value
    return None


def _merge_playlist_folders(current_folders: list, imported_folders: list) -> list[dict]:
    result = _sanitize_playlist_folders(current_folders)
    seen_ids = {
        fid for f in result if (fid := _hashable_folder_id(f.get("id"))) is not None
    }
    for folder in _sanitize_playlist_folders(imported_folders):
        fid = _hashable_folder_id(folder.get("id"))
        if fid is not None and fid in seen_ids:
            continue
        if fid is None and folder in result:
            continue
        if fid is not None:
            seen_ids.add(fid)
        result.append(folder)
    return result


def _compute_listening_hours(stats_data: dict) -> float:
    days = stats_data.get("days") if isinstance(stats_data, dict) else None
    if not isinstance(days, dict):
        return 0.0
    total_ms = 0
    for day_val in days.values():
        if isinstance(day_val, dict):
            for key in ("music_ms", "podcast_ms"):
                raw = day_val.get(key, 0)
                if not isinstance(raw, bool):
                    with contextlib.suppress(TypeError, ValueError):
                        total_ms += max(0, int(raw))
    return round(total_ms / 3_600_000, 2)
