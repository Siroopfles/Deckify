"""Focused branch & line coverage tests for py_modules.features.backup."""

from __future__ import annotations

import json
import os
from pathlib import Path
from unittest.mock import patch

import pytest

from py_modules.core.config import DEFAULT_SETTINGS
from py_modules.features import backup
from py_modules.features.backup import (
    BACKUP_SCHEMA_VERSION,
    ProfileBackupManager,
    _clamp_eq_bands,
    _compute_listening_hours,
    _detect_source_device,
    _hashable_folder_id,
    _merge_playlist_folders,
    _sanitize_game_profiles,
    _sanitize_lyrics_offsets,
    _sanitize_playlist_folders,
    _write_json_0600,
)


def test_backup_helper_edge_cases(tmp_path: Path) -> None:
    with patch(
        "py_modules.domains.playback.controls.detect_host_hardware_label",
        side_effect=RuntimeError("boom"),
    ):
        assert _detect_source_device() == "Local Device"

    assert _clamp_eq_bands("not-a-list") == [0.0] * 10
    clamped = _clamp_eq_bands([True, "bad", float("nan"), float("inf"), 20.0, -20.0, 1.234])
    assert clamped == [0.0, 0.0, 0.0, 0.0, 12.0, -12.0, 1.23, 0.0, 0.0, 0.0]

    assert _sanitize_lyrics_offsets("not-a-dict") == {}
    offsets = _sanitize_lyrics_offsets(
        {123: 100, "   ": 100, "t1": True, "t2": "abc", "t3": 0, "t4": 99999, "t5": -50}
    )
    assert offsets == {"t4": 10000, "t5": -50}

    assert _sanitize_game_profiles("nope") == {}
    profs = _sanitize_game_profiles({"123": "bad", "not_int": {}, "440": {"name": "TF2"}})
    assert list(profs.keys()) == ["440"]

    assert _sanitize_playlist_folders("nope") == []
    assert _hashable_folder_id(True) is None
    assert _hashable_folder_id(["unhashable"]) is None
    assert _hashable_folder_id("f1") == "f1"

    merged = _merge_playlist_folders(
        [{"name": "NoId"}, {"id": "a", "name": "A"}],
        [{"name": "NoId"}, {"id": "a", "name": "Dup"}, {"id": "b", "name": "B"}],
    )
    assert len(merged) == 3
    assert [f.get("id") for f in merged] == [None, "a", "b"]

    assert _compute_listening_hours({"days": "bad"}) == 0.0
    hours = _compute_listening_hours(
        {
            "days": {
                "2026-01-01": "bad",
                "2026-01-02": {"music_ms": True, "podcast_ms": "nope"},
                "2026-01-03": {"music_ms": 3_600_000, "podcast_ms": 1_800_000},
            }
        }
    )
    assert hours == 1.5

    target = tmp_path / "sym.json"
    with patch("os.path.islink", return_value=True):
        with pytest.raises(ValueError, match="symlink"):
            _write_json_0600(str(target), {"a": 1})


def test_read_backup_json_and_source_dir_errors(tmp_path: Path) -> None:
    mgr = ProfileBackupManager(
        backups_dir=str(tmp_path / "backups"),
        downloads_dir=str(tmp_path / "downloads"),
    )
    with pytest.raises(ValueError, match="source"):
        mgr._get_source_dir("invalid")

    data, err = mgr._read_backup_json(str(tmp_path / "missing.json"))
    assert data is None and err == "Backup file not found"

    bad_json = tmp_path / "bad.json"
    bad_json.write_text("{not valid json", encoding="utf-8")
    data, err = mgr._read_backup_json(str(bad_json))
    assert data is None and "Invalid backup JSON" in (err or "")

    list_json = tmp_path / "list.json"
    list_json.write_text("[1, 2, 3]", encoding="utf-8")
    data, err = mgr._read_backup_json(str(list_json))
    assert data is None and err == "Backup root must be a JSON object"

    big_json = tmp_path / "big.json"
    big_json.write_text("{}", encoding="utf-8")
    with patch("os.fstat") as mock_fstat:
        mock_fstat.return_value.st_mode = 0o100644
        mock_fstat.return_value.st_size = backup.MAX_BACKUP_BYTES + 1
        data, err = mgr._read_backup_json(str(big_json))
    assert data is None and "10 MB" in (err or "")

    with patch("os.fstat") as mock_fstat:
        mock_fstat.return_value.st_mode = 0o040755
        mock_fstat.return_value.st_size = 0
        data, err = mgr._read_backup_json(str(list_json))
    assert data is None and "regular file" in (err or "")

    with patch("os.open", side_effect=PermissionError("denied")):
        data, err = mgr._read_backup_json(str(list_json))
    assert data is None and "Unable to open" in (err or "")


def test_create_list_preview_restore_delete_edge_cases(tmp_path: Path) -> None:
    backups_dir = tmp_path / "backups"
    downloads_dir = tmp_path / "downloads"
    mgr = ProfileBackupManager(backups_dir=str(backups_dir), downloads_dir=str(downloads_dir))

    assert mgr.create_backup({}, scope="bogus")["ok"] is False

    # Same timestamp forces suffix "-1"
    with patch("py_modules.features.backup.datetime") as mock_dt:
        mock_dt.now.return_value.strftime.return_value = "20261221-120000"
        mock_dt.now.return_value.isoformat.return_value = "2026-12-21T12:00:00+00:00"
        first = mgr.create_backup(
            {"overlay_enabled": True, "pinned_playlists": []},
            scope="layout",
            ui_state={"steam_menu_position": 3},
        )
        second = mgr.create_backup(
            {"overlay_enabled": False},
            scope="layout",
            ui_state={},
        )
    assert first["ok"] is True
    assert second["ok"] is True
    assert second["filename"].endswith("-1.json")

    # list_backups skips non-matching, corrupt, and oversized files; uses cache on second call
    (backups_dir / "ignore.txt").write_text("x", encoding="utf-8")
    corrupt = backups_dir / "deckify-backup-20261221-110000.json"
    corrupt.write_text("{bad", encoding="utf-8")
    listed_1 = mgr.list_backups()
    listed_2 = mgr.list_backups()
    assert len(listed_1) == 2
    assert len(listed_2) == 2

    # preview error branches
    assert mgr.preview_profile_backup("bad-name.json")["ok"] is False
    assert mgr.preview_profile_backup("deckify-backup-20990101-000000.json")["ok"] is False
    no_settings = backups_dir / "deckify-backup-20261221-100000.json"
    no_settings.write_text(json.dumps({"schema_version": BACKUP_SCHEMA_VERSION}), encoding="utf-8")
    assert mgr.preview_profile_backup(no_settings.name)["ok"] is False

    bad_scope = backups_dir / "deckify-backup-20261221-100001.json"
    bad_scope.write_text(
        json.dumps({"schema_version": BACKUP_SCHEMA_VERSION, "scope": "nope", "settings": {}}),
        encoding="utf-8",
    )
    assert mgr.preview_profile_backup(bad_scope.name)["ok"] is False

    # restore error branches
    assert mgr.restore_backup(first["filename"], mode="invalid")["ok"] is False
    assert mgr.restore_backup("bad-name.json")["ok"] is False
    assert mgr.restore_backup("deckify-backup-20990101-000000.json")["ok"] is False
    assert mgr.restore_backup(no_settings.name)["ok"] is False
    assert mgr.restore_backup(bad_scope.name)["ok"] is False

    # delete error branches
    assert mgr.delete_backup("bad-name.json")["ok"] is False
    assert mgr.delete_backup("deckify-backup-20990101-000000.json")["ok"] is False

    # delete valid backup
    assert mgr.delete_backup(second["filename"])["ok"] is True


def test_offline_dir_validation_and_restore_merge_chords(tmp_path: Path) -> None:
    assert ProfileBackupManager._is_existing_safe_offline_dir("relative/path") is False
    assert ProfileBackupManager._is_existing_safe_offline_dir("/home/deck/a\x00b") is False
    assert ProfileBackupManager._is_existing_safe_offline_dir("/tmp/evil") is False

    # Fake safe root resolution pointing to tmp_path/home/deck
    safe_root = tmp_path / "home" / "deck"
    safe_sub = safe_root / "music"
    safe_sub.mkdir(parents=True)
    with patch("os.path.realpath", return_value=str(safe_root)):
        # /home/deck isn't equal to safe_root on Windows, so test both False and safe walk logic
        assert ProfileBackupManager._is_existing_safe_offline_dir(str(safe_sub)) is True
        assert ProfileBackupManager._is_existing_safe_offline_dir(str(safe_root / "missing")) is False

    backups_dir = tmp_path / "backups"
    mgr = ProfileBackupManager(backups_dir=str(backups_dir))
    imp_settings = dict(DEFAULT_SETTINGS)
    imp_settings["offline_storage_path"] = "/tmp/nonexistent-deckify-offline"
    imp_settings["eq_custom_bands"] = [0.0] * 10
    imp_settings["gamepad_chord_bindings"] = {"play_pause": [4, 15]}
    created = mgr.create_backup(imp_settings, scope="full")
    assert created["ok"] is True

    # Replace mode warns and falls back on unsafe offline_storage_path
    replaced = mgr.restore_backup(
        created["filename"],
        current_settings=dict(DEFAULT_SETTINGS),
        mode="replace",
    )
    assert replaced["ok"] is True
    assert replaced["warnings"]

    # Merge mode keeps non-zero current eq bands and imports missing chord bindings
    cur = dict(DEFAULT_SETTINGS)
    cur["eq_custom_bands"] = [2.0] + [0.0] * 9
    cur["gamepad_chord_bindings"] = {"play_pause": []}
    merged = mgr.restore_backup(created["filename"], current_settings=cur, mode="merge")
    assert merged["ok"] is True
    assert merged["settings"]["eq_custom_bands"][0] == 2.0
    assert merged["settings"]["gamepad_chord_bindings"].get("play_pause") == [4, 15]

    # Unverified preview/restore with allow_unverified=True
    tampered_path = backups_dir / created["filename"]
    raw = json.loads(tampered_path.read_text(encoding="utf-8"))
    raw["schema_version"] = 99
    tampered_path.write_text(json.dumps(raw), encoding="utf-8")
    res_unverified = mgr.restore_backup(created["filename"], mode="merge", allow_unverified=True)
    assert res_unverified["ok"] is True
    assert res_unverified["warnings"]
