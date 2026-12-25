"""Secret-redacted, checksummed JSON Profile Backup & Restore manager (Phase 30 / Phase 36 v2)."""
from __future__ import annotations

import contextlib
import copy
import hashlib
import hmac
import json
import math
import os
import re
import stat
from datetime import UTC, datetime

from py_modules.core.atomic_io import atomic_write_json
from py_modules.core.config import (
    CHORD_ACTION_IDS,
    DEFAULT_SETTINGS,
    SPOTIFY_CLIENT_CACHE_DIR,
    _sanitize_chord_bindings,
    _sanitize_flat_settings,
    _sanitize_pinned_playlists,
    decky,
)
from py_modules.core.decky_shim import DECK_HOME
from py_modules.core.paths import resolve_safe_cache_path
from py_modules.features.soundtrack import SoundtrackManager, validate_app_id
from py_modules.features.stats import StatsTracker

BACKUPS_DIR = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "backups")
# Never ~/Downloads: as _root that resolves to /root/Downloads (FEAT-10).
DOWNLOADS_DIR = os.path.join(DECK_HOME, "Downloads")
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


def _write_json_0600(target_path: str, payload: dict) -> None:
    """Atomically write ``payload`` 0o600, refusing a symlinked target.

    Uses the shared atomic writer (random temp name + fsync + replace);
    never a predictable ``<path>.<pid>.tmp`` an attacker could pre-plant
    as a symlink (FEAT-01).
    """
    if os.path.islink(target_path):
        raise ValueError("Backup target must not be a symlink")
    atomic_write_json(target_path, payload, mode=0o600)


class ProfileBackupManager:
    """Manages secret-redacted, checksummed JSON profile backups and Replace/Merge restores."""

    def __init__(
        self,
        backups_dir: str | None = None,
        stats_tracker: StatsTracker | None = None,
        downloads_dir: str | None = None,
    ):
        self._backups_dir = backups_dir or BACKUPS_DIR
        self._downloads_dir = downloads_dir or DOWNLOADS_DIR
        self._stats_tracker = stats_tracker
        # (path, size, mtime_ns) -> listed item; avoids re-reading and
        # re-hashing up to 10 MB per backup on every list_backups().
        self._list_cache: dict[tuple[str, int, int], dict] = {}

    def _get_source_dir(self, source: str = "backups") -> str:
        if source == "backups":
            return self._backups_dir
        if source == "downloads":
            return self._downloads_dir
        raise ValueError("source must be 'backups' or 'downloads'")

    def _resolve_safe_backup_path(self, filename: str, source: str = "backups") -> str:
        if not isinstance(filename, str) or not BACKUP_FILENAME_RE.fullmatch(filename):
            raise ValueError("Invalid backup filename")
        base_dir = self._get_source_dir(source)
        return str(resolve_safe_cache_path(base_dir, filename))

    @staticmethod
    def _read_backup_json(target: str) -> tuple[dict | None, str | None]:
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
        try:
            fd = os.open(target, flags)
        except FileNotFoundError:
            return None, "Backup file not found"
        except OSError as e:
            return None, f"Unable to open backup file: {e}"
        try:
            st = os.fstat(fd)
            if not stat.S_ISREG(st.st_mode):
                return None, "Backup path is not a regular file"
            if st.st_size > MAX_BACKUP_BYTES:
                return None, "Backup file exceeds 10 MB limit"
            with os.fdopen(fd, "r", encoding="utf-8") as f:
                fd = -1
                payload = json.load(f)
        except Exception as e:
            return None, f"Invalid backup JSON: {e}"
        finally:
            if fd != -1:
                with contextlib.suppress(OSError):
                    os.close(fd)
        if not isinstance(payload, dict):
            return None, "Backup root must be a JSON object"
        return payload, None

    @staticmethod
    def _verify_envelope(payload: dict) -> tuple[bool, bool, object]:
        raw_version = payload.get("schema_version")
        # Strict int: 2.0 == 2 and True == 1 must not pass (FEAT-19).
        version_mismatch = type(raw_version) is not int or raw_version != BACKUP_SCHEMA_VERSION
        stored_sha = payload.get("sha256")
        checksum_valid = False
        if isinstance(stored_sha, str) and len(stored_sha) == 64:
            envelope_body = {k: v for k, v in payload.items() if k != "sha256"}
            expected_sha = _compute_backup_sha256(envelope_body)
            checksum_valid = hmac.compare_digest(stored_sha.lower(), expected_sha)
        return checksum_valid, version_mismatch, raw_version

    def create_backup(
        self,
        settings: dict,
        lyrics_offsets: dict | None = None,
        deckify_version: str = "",
        source: str = "backups",
        tag: str = "",
        source_device: str | None = None,
        scope: str = "full",
        ui_state: dict | None = None,
    ) -> dict:
        if scope not in VALID_BACKUP_SCOPES:
            return {"ok": False, "error": "scope must be 'full' or 'layout'"}
        target_dir = self._get_source_dir(source)
        os.makedirs(target_dir, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        effective_tag = tag if tag else ("layout" if scope == "layout" else "")
        clean_tag = re.sub(r"[^A-Za-z0-9_-]+", "-", str(effective_tag or ""))[:64].strip("-")
        base_stem = f"deckify-backup-{stamp}-{clean_tag}" if clean_tag else f"deckify-backup-{stamp}"
        filename = f"{base_stem}.json"
        target = self._resolve_safe_backup_path(filename, source=source)
        suffix = 1
        while os.path.lexists(target):
            filename = f"{base_stem}-{suffix}.json"
            target = self._resolve_safe_backup_path(filename, source=source)
            suffix += 1

        created_at = datetime.now(UTC).isoformat(timespec="seconds")
        resolved_device = str(source_device or _detect_source_device() or "Local Device")

        if scope == "layout":
            clean_settings = {
                k: copy.deepcopy(v)
                for k, v in (settings or {}).items()
                if k in LAYOUT_PROFILE_SETTING_KEYS
                and k not in REDACTED_SETTING_KEYS
                and k not in LAYOUT_PROTECTED_LOCAL_KEYS
            }
            clean_ui_state = _sanitize_ui_state(ui_state)
            summary: dict[str, int | float] = {
                "layout_keys": len(clean_settings),
                "pinned_playlists": len(clean_settings.get("pinned_playlists") or []),
                "ui_state_keys": len(clean_ui_state),
            }
            payload: dict = {
                "schema_version": BACKUP_SCHEMA_VERSION,
                "scope": "layout",
                "source_device": resolved_device,
                "created_at": created_at,
                "deckify_version": str(deckify_version or ""),
                "summary": summary,
                "settings": clean_settings,
            }
            if clean_ui_state:
                payload["ui_state"] = clean_ui_state
            payload["sha256"] = _compute_backup_sha256(payload)
            _write_json_0600(target, payload)
            return {
                "ok": True,
                "filename": filename,
                "source": source,
                "scope": "layout",
                "schema_version": BACKUP_SCHEMA_VERSION,
                "source_device": resolved_device,
                "sha256": payload["sha256"],
                "created_at": created_at,
                "size_bytes": os.path.getsize(target),
                "summary": summary,
                "ui_state": clean_ui_state,
            }

        clean_settings = {
            k: copy.deepcopy(v)
            for k, v in (settings or {}).items()
            if k not in REDACTED_SETTING_KEYS
        }
        clean_offsets = _sanitize_lyrics_offsets(lyrics_offsets)
        stats_data = (
            self._stats_tracker.export_data()
            if self._stats_tracker is not None
            else {"version": 1, "days": {}}
        )
        summary = {
            "game_profiles": len(clean_settings.get("game_audio_profiles") or {}),
            "pinned_playlists": len(clean_settings.get("pinned_playlists") or []),
            "lyric_offsets": len(clean_offsets),
            "listening_hours": _compute_listening_hours(stats_data),
        }
        payload = {
            "schema_version": BACKUP_SCHEMA_VERSION,
            "scope": "full",
            "source_device": resolved_device,
            "created_at": created_at,
            "deckify_version": str(deckify_version or ""),
            "summary": summary,
            "settings": clean_settings,
            "lyrics_offsets": clean_offsets,
            "listening_stats": stats_data,
        }
        payload["sha256"] = _compute_backup_sha256(payload)
        _write_json_0600(target, payload)
        return {
            "ok": True,
            "filename": filename,
            "source": source,
            "scope": "full",
            "schema_version": BACKUP_SCHEMA_VERSION,
            "source_device": resolved_device,
            "sha256": payload["sha256"],
            "created_at": created_at,
            "size_bytes": os.path.getsize(target),
            "summary": summary,
        }

    export_profile_backup = create_backup

    def list_backups(self, source: str = "backups") -> list[dict]:
        target_dir = self._get_source_dir(source)
        if not os.path.isdir(target_dir):
            return []
        items: list[dict] = []
        with os.scandir(target_dir) as entries:
            for entry in entries:
                name = entry.name
                if not BACKUP_FILENAME_RE.fullmatch(name):
                    continue
                if entry.is_symlink() or not entry.is_file(follow_symlinks=False):
                    continue
                try:
                    entry_stat = entry.stat(follow_symlinks=False)
                    size_bytes = entry_stat.st_size
                    if size_bytes > MAX_BACKUP_BYTES:
                        continue
                    cache_key = (entry.path, size_bytes, entry_stat.st_mtime_ns)
                    cached = self._list_cache.get(cache_key)
                    if cached is not None:
                        items.append(copy.deepcopy(cached))
                        continue
                    data, err = self._read_backup_json(entry.path)
                    if err or data is None:
                        continue
                    checksum_valid, version_mismatch, raw_version = self._verify_envelope(data)
                    raw_scope = data.get("scope")
                    scope = raw_scope if raw_scope in VALID_BACKUP_SCOPES else "full"
                    item = {
                        "filename": name,
                        "source": source,
                        "scope": scope,
                        "created_at": str(data.get("created_at") or ""),
                        "size_bytes": size_bytes,
                        "deckify_version": str(data.get("deckify_version") or ""),
                        "schema_version": raw_version,
                        "source_device": str(data.get("source_device") or ""),
                        "checksum_valid": checksum_valid,
                        "version_mismatch": version_mismatch,
                        "summary": data.get("summary") if isinstance(data.get("summary"), dict) else {},
                    }
                    self._list_cache[cache_key] = copy.deepcopy(item)
                    items.append(item)
                except Exception:
                    continue
        items.sort(key=lambda x: (x["created_at"], x["filename"]), reverse=True)
        return items

    @staticmethod
    def _is_existing_safe_offline_dir(candidate: str) -> bool:
        """Validate offline_storage_path against D-07 roots only.

        Canonical path must live under /home/deck or /run/media/deck
        (realpath forms included for the SteamOS /var/home symlink);
        /tmp, /root and every other system tree are refused (FEAT-19).
        Symlinked path segments are rejected by the scandir walk.
        """
        if "\x00" in candidate or not os.path.isabs(candidate):
            return False
        normalized = os.path.normpath(candidate)
        allowed_roots = (
            "/home/deck",
            "/var/home/deck",
            "/run/media/deck",
            os.path.realpath("/home/deck"),
            os.path.realpath("/run/media/deck"),
        )
        for root in dict.fromkeys(allowed_roots):
            if not (normalized == root or normalized.startswith(root + os.sep)):
                continue
            if not os.path.isdir(root):
                continue
            rel = os.path.relpath(normalized, root)
            parts = [] if rel == "." else [p for p in rel.split(os.sep) if p and p != "."]
            if any(p == ".." for p in parts):  # pragma: no cover -- relpath guarded by startswith(root)
                continue
            cur: str | None = root
            try:
                for seg in parts:
                    match = None
                    with os.scandir(cur) as entries:
                        for e in entries:
                            if e.name == seg and e.is_dir(follow_symlinks=False):
                                match = e.path
                                break
                    if match is None:
                        cur = None
                        break
                    cur = match
            except OSError:
                continue
            if cur is not None:
                return True
        return False

    def _sanitize_imported_settings(self, raw_settings: dict) -> dict:
        stripped = {
            k: copy.deepcopy(v)
            for k, v in raw_settings.items()
            if k not in REDACTED_SETTING_KEYS
        }
        # Validate in memory only (FEAT-02): no temp file, no .v1.bak
        # pollution, no thread race on a predictable path, and tokens.json
        # is never loaded as a side effect.
        validated = _sanitize_flat_settings(copy.deepcopy(stripped))
        validated["eq_custom_bands"] = _clamp_eq_bands(validated.get("eq_custom_bands"))
        validated["game_audio_profiles"] = _sanitize_game_profiles(
            validated.get("game_audio_profiles")
        )
        validated["pinned_playlists"] = _sanitize_pinned_playlists(
            validated.get("pinned_playlists")
        )
        validated["playlist_folders"] = _sanitize_playlist_folders(
            validated.get("playlist_folders")
        )
        validated["gamepad_chord_bindings"] = _sanitize_chord_bindings(
            validated.get("gamepad_chord_bindings")
        )
        return validated

    def preview_profile_backup(
        self,
        filename: str,
        current_settings: dict | None = None,
        current_offsets: dict | None = None,
        source: str = "backups",
    ) -> dict:
        try:
            target = self._resolve_safe_backup_path(filename, source=source)
        except ValueError as e:
            return {"ok": False, "error": str(e)}

        payload, err = self._read_backup_json(target)
        if err or payload is None:
            return {"ok": False, "error": err or "Unable to read backup"}

        raw_settings = payload.get("settings")
        if not isinstance(raw_settings, dict):
            return {"ok": False, "error": "Backup missing settings object"}

        raw_scope = payload.get("scope")
        if raw_scope is None:
            scope = "full"
        elif raw_scope in VALID_BACKUP_SCOPES:
            scope = raw_scope
        else:
            return {"ok": False, "error": "Invalid backup scope"}

        checksum_valid, version_mismatch, raw_version = self._verify_envelope(payload)
        cur = current_settings if isinstance(current_settings, dict) else {}

        if scope == "layout":
            sanitized_ui_state = _sanitize_ui_state(payload.get("ui_state"))
            layout_incoming = {
                k: copy.deepcopy(v)
                for k, v in raw_settings.items()
                if k in LAYOUT_PROFILE_SETTING_KEYS
                and k not in LAYOUT_PROTECTED_LOCAL_KEYS
            }
            sanitized_layout = self._sanitize_imported_settings(layout_incoming)
            changed_layout_keys: list[dict[str, object]] = []
            for key in LAYOUT_PROFILE_SETTING_KEYS:
                if key not in layout_incoming:
                    continue
                incoming_val = sanitized_layout.get(key)
                current_val = cur.get(key)
                if current_val != incoming_val:
                    changed_layout_keys.append({
                        "key": key,
                        "current": copy.deepcopy(current_val),
                        "incoming": copy.deepcopy(incoming_val),
                    })
            protected_local_keys = sorted(
                k for k in LAYOUT_PROTECTED_LOCAL_KEYS if k in cur or k in raw_settings
            )
            imported_pinned = _sanitize_pinned_playlists(layout_incoming.get("pinned_playlists"))
            cur_pinned_uris = {
                p.get("uri")
                for p in _sanitize_pinned_playlists(cur.get("pinned_playlists"))
                if isinstance(p, dict) and p.get("uri")
            }
            summary = {
                "profiles": 0,
                "pinned": len(imported_pinned),
                "offsets": 0,
                "stats_hours": 0.0,
                "layout_keys": len(layout_incoming),
                "ui_state_keys": len(sanitized_ui_state),
            }
            diff = {
                "added_profiles": 0,
                "updated_profiles": 0,
                "added_pinned": sum(
                    1
                    for p in imported_pinned
                    if isinstance(p, dict) and p.get("uri") not in cur_pinned_uris
                ),
                "added_offsets": 0,
                "updated_offsets": 0,
                "preserved_local_keys": protected_local_keys,
            }
            return {
                "ok": True,
                "filename": filename,
                "source": source,
                "scope": "layout",
                "source_device": str(payload.get("source_device") or "Unknown Device"),
                "schema_version": raw_version,
                "checksum_valid": checksum_valid,
                "version_mismatch": version_mismatch,
                "created_at": str(payload.get("created_at") or ""),
                "deckify_version": str(payload.get("deckify_version") or ""),
                "summary": summary,
                "diff": diff,
                "changed_layout_keys": changed_layout_keys,
                "protected_local_keys": protected_local_keys,
                "ui_state": sanitized_ui_state,
            }

        imported_profiles = _sanitize_game_profiles(raw_settings.get("game_audio_profiles"))
        imported_pinned = _sanitize_pinned_playlists(raw_settings.get("pinned_playlists"))
        imported_offsets = _sanitize_lyrics_offsets(payload.get("lyrics_offsets"))
        imported_stats = payload.get("listening_stats")
        stats_hours = _compute_listening_hours(imported_stats if isinstance(imported_stats, dict) else {})

        cur_profiles = _sanitize_game_profiles(cur.get("game_audio_profiles"))
        cur_pinned_uris = {
            p.get("uri")
            for p in _sanitize_pinned_playlists(cur.get("pinned_playlists"))
            if isinstance(p, dict) and p.get("uri")
        }
        cur_offsets = _sanitize_lyrics_offsets(current_offsets)

        summary = {
            "profiles": len(imported_profiles),
            "pinned": len(imported_pinned),
            "offsets": len(imported_offsets),
            "stats_hours": stats_hours,
        }
        diff = {
            "added_profiles": sum(1 for k in imported_profiles if k not in cur_profiles),
            "updated_profiles": sum(1 for k in imported_profiles if k in cur_profiles),
            "added_pinned": sum(
                1 for p in imported_pinned if isinstance(p, dict) and p.get("uri") not in cur_pinned_uris
            ),
            "added_offsets": sum(1 for k in imported_offsets if k not in cur_offsets),
            "updated_offsets": sum(1 for k in imported_offsets if k in cur_offsets),
            "preserved_local_keys": [k for k in PRESERVED_LOCAL_SETTING_KEYS if k in cur],
        }
        return {
            "ok": True,
            "filename": filename,
            "source": source,
            "scope": "full",
            "source_device": str(payload.get("source_device") or "Unknown Device"),
            "schema_version": raw_version,
            "checksum_valid": checksum_valid,
            "version_mismatch": version_mismatch,
            "created_at": str(payload.get("created_at") or ""),
            "deckify_version": str(payload.get("deckify_version") or ""),
            "summary": summary,
            "diff": diff,
            "changed_layout_keys": [],
            "protected_local_keys": [],
            "ui_state": {},
        }

    def restore_backup(
        self,
        filename: str,
        current_settings: dict | None = None,
        mode: str = "replace",
        current_offsets: dict | None = None,
        source: str = "backups",
        allow_unverified: bool = False,
    ) -> dict:
        if mode not in ("replace", "merge"):
            return {"ok": False, "error": "mode must be 'replace' or 'merge'"}
        try:
            target = self._resolve_safe_backup_path(filename, source=source)
        except ValueError as e:
            return {"ok": False, "error": str(e)}

        payload, err = self._read_backup_json(target)
        if err or payload is None:
            return {"ok": False, "error": err or "Unable to read backup"}

        raw_settings = payload.get("settings")
        if not isinstance(raw_settings, dict):
            return {"ok": False, "error": "Backup missing settings object"}

        raw_scope = payload.get("scope")
        if raw_scope is None:
            scope = "full"
        elif raw_scope in VALID_BACKUP_SCOPES:
            scope = raw_scope
        else:
            return {"ok": False, "error": "Invalid backup scope"}

        checksum_valid, version_mismatch, raw_version = self._verify_envelope(payload)
        if not allow_unverified:
            if version_mismatch:
                return {
                    "ok": False,
                    "error": "version_mismatch",
                    "message": (
                        f"Backup schema_version {raw_version!r} does not match supported version "
                        f"{BACKUP_SCHEMA_VERSION}."
                    ),
                    "checksum_valid": checksum_valid,
                    "version_mismatch": True,
                    "schema_version": raw_version,
                }
            if not checksum_valid:
                return {
                    "ok": False,
                    "error": "checksum_mismatch",
                    "message": "Backup SHA-256 checksum verification failed.",
                    "checksum_valid": False,
                    "version_mismatch": version_mismatch,
                    "schema_version": raw_version,
                }

        cur = copy.deepcopy(current_settings) if isinstance(current_settings, dict) else copy.deepcopy(DEFAULT_SETTINGS)
        warnings: list[str] = []
        if allow_unverified and (not checksum_valid or version_mismatch):
            warnings.append(
                "Imported unverified backup (checksum/version check overridden by user)."
            )

        if scope == "layout":
            safety_backup_filename: str | None = None
            safety_res = self.create_backup(
                cur,
                lyrics_offsets=current_offsets,
                source="backups",
                tag="pre-import",
            )
            if safety_res.get("ok"):
                safety_backup_filename = safety_res.get("filename")

            allowed_raw = {
                k: copy.deepcopy(v)
                for k, v in raw_settings.items()
                if k in LAYOUT_PROFILE_SETTING_KEYS
                and k not in LAYOUT_PROTECTED_LOCAL_KEYS
            }
            ignored_keys = sorted(
                k
                for k in raw_settings
                if k not in LAYOUT_PROFILE_SETTING_KEYS
                or k in LAYOUT_PROTECTED_LOCAL_KEYS
            )
            sanitized_layout = self._sanitize_imported_settings(allowed_raw)
            next_settings = copy.deepcopy(cur)
            for key in allowed_raw:
                if key in sanitized_layout:
                    next_settings[key] = copy.deepcopy(sanitized_layout[key])
            for key in LAYOUT_PROTECTED_LOCAL_KEYS:
                if key in cur:
                    next_settings[key] = copy.deepcopy(cur[key])
            applied_ui_state = _sanitize_ui_state(payload.get("ui_state"))
            return {
                "ok": True,
                "scope": "layout",
                "mode": mode,
                "source": source,
                "settings": next_settings,
                "lyrics_offsets": _sanitize_lyrics_offsets(current_offsets),
                "warnings": warnings,
                "checksum_valid": checksum_valid,
                "version_mismatch": version_mismatch,
                "safety_backup_filename": safety_backup_filename,
                "applied_ui_state": applied_ui_state,
                "ignored_keys": ignored_keys,
            }

        safety_backup_filename = None
        if mode == "replace" or allow_unverified:
            safety_res = self.create_backup(
                cur,
                lyrics_offsets=current_offsets,
                source="backups",
                tag="pre-import",
            )
            if safety_res.get("ok"):
                safety_backup_filename = safety_res.get("filename")

        sanitized_imported = self._sanitize_imported_settings(raw_settings)
        imported_offsets = _sanitize_lyrics_offsets(payload.get("lyrics_offsets"))
        imported_stats = payload.get("listening_stats")
        if not isinstance(imported_stats, dict):
            imported_stats = {"version": 1, "days": {}}

        if mode == "replace":
            raw_offline_path = raw_settings.get("offline_storage_path")
            if (
                isinstance(raw_offline_path, str)
                and raw_offline_path.strip()
                and not self._is_existing_safe_offline_dir(raw_offline_path.strip())
            ):
                sanitized_imported["offline_storage_path"] = SPOTIFY_CLIENT_CACHE_DIR
                warnings.append(
                    f"Offline storage path '{raw_offline_path.strip()}' does not exist on this device; "
                    f"fell back to '{SPOTIFY_CLIENT_CACHE_DIR}'."
                )
            next_settings = sanitized_imported
            next_offsets = imported_offsets
        else:
            next_settings = copy.deepcopy(cur)
            next_settings["game_audio_profiles"] = {
                **_sanitize_game_profiles(cur.get("game_audio_profiles")),
                **sanitized_imported["game_audio_profiles"],
            }
            next_settings["pinned_playlists"] = _sanitize_pinned_playlists(
                (cur.get("pinned_playlists") or []) + sanitized_imported["pinned_playlists"]
            )
            next_settings["playlist_folders"] = _merge_playlist_folders(
                cur.get("playlist_folders") or [],
                sanitized_imported["playlist_folders"],
            )
            cur_chords = _sanitize_chord_bindings(cur.get("gamepad_chord_bindings"))
            imp_chords = sanitized_imported["gamepad_chord_bindings"]
            used_chords = {tuple(v) for v in cur_chords.values() if v}
            for action in CHORD_ACTION_IDS:
                if not cur_chords.get(action) and imp_chords.get(action):
                    chord_key = tuple(imp_chords[action])
                    if chord_key not in used_chords:
                        cur_chords[action] = list(imp_chords[action])
                        used_chords.add(chord_key)
            next_settings["gamepad_chord_bindings"] = _sanitize_chord_bindings(cur_chords)

            cur_bands = _clamp_eq_bands(cur.get("eq_custom_bands"))
            imp_bands = sanitized_imported["eq_custom_bands"]
            if any(abs(b) > 0.001 for b in imp_bands) or not any(abs(b) > 0.001 for b in cur_bands):
                next_settings["eq_custom_bands"] = imp_bands

            next_offsets = {
                **_sanitize_lyrics_offsets(current_offsets),
                **imported_offsets,
            }

        for key in PRESERVED_LOCAL_SETTING_KEYS:
            if key in cur:
                next_settings[key] = copy.deepcopy(cur[key])
        # Redacted keys are absent from the backup by design; a replace
        # restore must preserve the on-disk values instead of wiping them
        # with sanitizer defaults (FEAT-10).
        for key in REDACTED_SETTING_KEYS:
            if key in cur:
                next_settings[key] = copy.deepcopy(cur[key])

        if self._stats_tracker is not None:
            self._stats_tracker.import_data(imported_stats, mode=mode)

        return {
            "ok": True,
            "scope": "full",
            "mode": mode,
            "source": source,
            "settings": next_settings,
            "lyrics_offsets": next_offsets,
            "warnings": warnings,
            "checksum_valid": checksum_valid,
            "version_mismatch": version_mismatch,
            "safety_backup_filename": safety_backup_filename,
            "applied_ui_state": {},
        }

    def restore_profile_backup(
        self,
        filename: str,
        mode: str = "merge",
        source: str = "backups",
        allow_unverified: bool = False,
        current_settings: dict | None = None,
        current_offsets: dict | None = None,
    ) -> dict:
        return self.restore_backup(
            filename,
            current_settings=current_settings,
            mode=mode,
            current_offsets=current_offsets,
            source=source,
            allow_unverified=allow_unverified,
        )

    def delete_backup(self, filename: str, source: str = "backups") -> dict:
        try:
            target = self._resolve_safe_backup_path(filename, source=source)
        except ValueError as e:
            return {"ok": False, "error": str(e)}
        if os.path.islink(target) or not os.path.isfile(target):
            return {"ok": False, "error": "Backup file not found"}
        os.unlink(target)
        return {"ok": True, "filename": filename, "source": source}
