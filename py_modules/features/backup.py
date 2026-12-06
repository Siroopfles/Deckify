"""Secret-redacted JSON Profile Backup & Restore manager (Phase 30)."""
from __future__ import annotations

import copy
from datetime import datetime, timezone
import json
import math
import os
import re
import tempfile

from py_modules.core.config import (
    CHORD_ACTION_IDS,
    DEFAULT_SETTINGS,
    SPOTIFY_CLIENT_CACHE_DIR,
    _load_settings,
    _sanitize_chord_bindings,
    _sanitize_pinned_playlists,
    decky,
)
from py_modules.core.paths import resolve_safe_cache_path
from py_modules.features.soundtrack import SoundtrackManager, validate_app_id
from py_modules.features.stats import StatsTracker

BACKUPS_DIR = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "backups")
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
})
PRESERVED_LOCAL_SETTING_KEYS = (
    "access_token",
    "refresh_token",
    "token_expires_at",
    "spotify_client_id",
    "scopes_version",
    "active_game_override_snapshot",
)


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


def _merge_playlist_folders(current_folders: list, imported_folders: list) -> list[dict]:
    result = _sanitize_playlist_folders(current_folders)
    seen_ids = {f.get("id") for f in result if f.get("id") is not None}
    for folder in _sanitize_playlist_folders(imported_folders):
        fid = folder.get("id")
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
                    try:
                        total_ms += max(0, int(raw))
                    except (TypeError, ValueError):
                        pass
    return round(total_ms / 3_600_000, 2)


def _write_json_0600(target_path: str, payload: dict) -> None:
    parent = os.path.dirname(target_path)
    if parent:
        os.makedirs(parent, exist_ok=True)
    tmp_path = f"{target_path}.{os.getpid()}.tmp"
    try:
        fd = os.open(tmp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2)
        os.replace(tmp_path, target_path)
        try:
            os.chmod(target_path, 0o600)
        except OSError:
            pass
    except Exception:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
        raise


class ProfileBackupManager:
    """Manages secret-redacted JSON profile backups and Replace/Merge restores."""

    def __init__(
        self,
        backups_dir: str | None = None,
        stats_tracker: StatsTracker | None = None,
    ):
        self._backups_dir = backups_dir or BACKUPS_DIR
        self._stats_tracker = stats_tracker

    def _resolve_safe_backup_path(self, filename: str) -> str:
        if not isinstance(filename, str) or not BACKUP_FILENAME_RE.fullmatch(filename):
            raise ValueError("Invalid backup filename")
        return str(resolve_safe_cache_path(self._backups_dir, filename))

    def create_backup(
        self,
        settings: dict,
        lyrics_offsets: dict | None = None,
        deckify_version: str = "",
    ) -> dict:
        os.makedirs(self._backups_dir, exist_ok=True)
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
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        filename = f"deckify-backup-{stamp}.json"
        target = self._resolve_safe_backup_path(filename)
        suffix = 1
        while os.path.exists(target):
            filename = f"deckify-backup-{stamp}-{suffix}.json"
            target = self._resolve_safe_backup_path(filename)
            suffix += 1

        created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        payload = {
            "schema_version": 1,
            "created_at": created_at,
            "deckify_version": str(deckify_version or ""),
            "summary": summary,
            "settings": clean_settings,
            "lyrics_offsets": clean_offsets,
            "listening_stats": stats_data,
        }
        _write_json_0600(target, payload)
        return {
            "ok": True,
            "filename": filename,
            "created_at": created_at,
            "size_bytes": os.path.getsize(target),
            "summary": summary,
        }

    def list_backups(self) -> list[dict]:
        if not os.path.isdir(self._backups_dir):
            return []
        items: list[dict] = []
        for name in os.listdir(self._backups_dir):
            if not BACKUP_FILENAME_RE.fullmatch(name):
                continue
            path = os.path.join(self._backups_dir, name)
            if os.path.islink(path) or not os.path.isfile(path):
                continue
            try:
                size_bytes = os.path.getsize(path)
                if size_bytes > MAX_BACKUP_BYTES:
                    continue
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if not isinstance(data, dict):
                    continue
                items.append({
                    "filename": name,
                    "created_at": str(data.get("created_at") or ""),
                    "size_bytes": size_bytes,
                    "deckify_version": str(data.get("deckify_version") or ""),
                    "summary": data.get("summary") if isinstance(data.get("summary"), dict) else {},
                })
            except Exception:
                continue
        items.sort(key=lambda x: (x["created_at"], x["filename"]), reverse=True)
        return items

    @staticmethod
    def _is_existing_safe_offline_dir(candidate: str) -> bool:
        """Validate offline_storage_path against allowed roots via scandir without passing untrusted paths to stat."""
        if "\x00" in candidate or not os.path.isabs(candidate):
            return False
        normalized = os.path.normpath(candidate)
        allowed_roots = (
            os.path.normpath(os.path.expanduser("~")),
            os.path.realpath(os.path.expanduser("~")),
            os.path.normpath(tempfile.gettempdir()),
            os.path.realpath(tempfile.gettempdir()),
            "/home/deck",
            "/var/home/deck",
            "/run/media",
        )
        for root in allowed_roots:
            if not (normalized == root or normalized.startswith(root + os.sep)):
                continue
            if not os.path.isdir(root):
                continue
            rel = os.path.relpath(normalized, root)
            parts = [] if rel == "." else [p for p in rel.split(os.sep) if p and p != "."]
            if any(p == ".." for p in parts):
                continue
            cur = root
            try:
                for seg in parts:
                    match = next(
                        (e.path for e in os.scandir(cur) if e.name == seg and e.is_dir(follow_symlinks=False)),
                        None,
                    )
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
        # Validate scalar/enum/boolean fields using common._load_settings via a temp file
        tmp_settings_path = os.path.join(self._backups_dir, f".validate-{os.getpid()}.tmp")
        try:
            _write_json_0600(tmp_settings_path, stripped)
            validated = _load_settings(tmp_settings_path)
        finally:
            if os.path.exists(tmp_settings_path):
                try:
                    os.remove(tmp_settings_path)
                except OSError:
                    pass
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

    def restore_backup(
        self,
        filename: str,
        current_settings: dict,
        mode: str = "replace",
        current_offsets: dict | None = None,
    ) -> dict:
        if mode not in ("replace", "merge"):
            return {"ok": False, "error": "mode must be 'replace' or 'merge'"}
        try:
            target = self._resolve_safe_backup_path(filename)
        except ValueError as e:
            return {"ok": False, "error": str(e)}

        if not os.path.isfile(target):
            return {"ok": False, "error": "Backup file not found"}
        if os.path.getsize(target) > MAX_BACKUP_BYTES:
            return {"ok": False, "error": "Backup file exceeds 10 MB limit"}

        try:
            with open(target, "r", encoding="utf-8") as f:
                payload = json.load(f)
        except Exception as e:
            return {"ok": False, "error": f"Invalid backup JSON: {e}"}

        if not isinstance(payload, dict):
            return {"ok": False, "error": "Backup root must be a JSON object"}

        raw_settings = payload.get("settings")
        if not isinstance(raw_settings, dict):
            return {"ok": False, "error": "Backup missing settings object"}

        sanitized_imported = self._sanitize_imported_settings(raw_settings)
        imported_offsets = _sanitize_lyrics_offsets(payload.get("lyrics_offsets"))
        imported_stats = payload.get("listening_stats")
        if not isinstance(imported_stats, dict):
            imported_stats = {"version": 1, "days": {}}

        warnings: list[str] = []
        cur = copy.deepcopy(current_settings) if isinstance(current_settings, dict) else copy.deepcopy(DEFAULT_SETTINGS)

        if mode == "replace":
            raw_offline_path = raw_settings.get("offline_storage_path")
            if isinstance(raw_offline_path, str) and raw_offline_path.strip():
                if not self._is_existing_safe_offline_dir(raw_offline_path.strip()):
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

        if self._stats_tracker is not None:
            self._stats_tracker.import_data(imported_stats, mode=mode)

        return {
            "ok": True,
            "mode": mode,
            "settings": next_settings,
            "lyrics_offsets": next_offsets,
            "warnings": warnings,
        }

    def delete_backup(self, filename: str) -> dict:
        try:
            target = self._resolve_safe_backup_path(filename)
        except ValueError as e:
            return {"ok": False, "error": str(e)}
        if not os.path.isfile(target):
            return {"ok": False, "error": "Backup file not found"}
        os.unlink(target)
        return {"ok": True, "filename": filename}
