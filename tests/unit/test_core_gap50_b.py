"""Phase 50-19 coverage gap tests for config.py, privacy.py, and profiles.py (batch B)."""

from __future__ import annotations

import asyncio
import json
import os
import stat
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import config, privacy, profiles
from py_modules.core.profiles import ProfileManager

# ---------------------------------------------------------------------------
# config.py
# ---------------------------------------------------------------------------


def test_config_chord_and_flat_settings_edge_cases(tmp_path: Path) -> None:
    # _validate_chord_bindings with base_bindings=None and duplicate chord
    ok_res, err = config._validate_chord_bindings({"play_pause": []}, base_bindings=None)
    assert err is None and ok_res is not None
    # Two actions bound to same chord
    dup_res, dup_err = config._validate_chord_bindings(
        {"play_pause": [10, 11], "next_track": [10, 11]},
        base_bindings={},
    )
    assert dup_res is None and dup_err is not None

    # _default_tokens_path with and without settings_file
    assert config._default_tokens_path() == config.TOKENS_FILE
    custom_settings = str(tmp_path / "settings.json")
    assert config._default_tokens_path(custom_settings) == str(tmp_path / "tokens.json")

    # _clamp_with_field_meta with non-finite float option and unknown field
    assert config._clamp_with_field_meta("nonexistent", "field", 123, 0) == 123
    assert config._clamp_with_field_meta("playback", "preferred_podcast_speed", float("nan"), 1.0) == 1.0
    assert config._clamp_with_field_meta("playback", "preferred_podcast_speed", "bad", 1.0) == 1.0
    assert config._clamp_with_field_meta("playback", "preferred_podcast_speed", True, 1.0) == 1.0
    assert config._clamp_with_field_meta("playback", "preferred_podcast_speed", 1.5, 1.0) == 1.5

    # _sanitize_flat_settings edge branches
    sanitized = config._sanitize_flat_settings(
        {
            "resilience_bookmark_expiry_hours": 999,
            "silent_banner_enabled": 0,
            "toast_position": "invalid-pos",
            "preferred_podcast_speed": True,
            "silent_banner_position": 123,
            "safe_mode_active": 1,
            "safe_mode_snapshot": {"spectrum": True, "bad_key": True, "dock": "nope"},
        }
    )
    assert sanitized["resilience_bookmark_expiry_hours"] == 24
    assert sanitized["silent_banner_enabled"] is False
    assert sanitized["toast_position"] == "top-right"
    assert sanitized["preferred_podcast_speed"] == 1.0
    assert sanitized["silent_banner_position"] == "top-right"
    assert sanitized["safe_mode_active"] is True
    assert sanitized["safe_mode_snapshot"] == {"spectrum": True}

    # Non-numeric resilience_bookmark_expiry_hours and preferred_podcast_speed
    s2 = config._sanitize_flat_settings(
        {
            "resilience_bookmark_expiry_hours": "bad",
            "preferred_podcast_speed": "bad",
            "silent_banner_enabled": "not-bool",
            "silent_banner_position": "middle-center",
        }
    )
    assert s2["resilience_bookmark_expiry_hours"] == 12
    assert s2["preferred_podcast_speed"] == 1.0
    assert s2["silent_banner_enabled"] is True
    assert s2["silent_banner_position"] == "top-right"


def test_config_save_and_disk_guardrail_branches(tmp_path: Path) -> None:
    settings_path = tmp_path / "settings.json"
    tokens_path = tmp_path / "tokens.json"

    # _save_settings with v2 payload and token updates
    v2 = config.flat_to_v2({"eq_preset": "bass_boost"})
    v2["access_token"] = "tok_123"
    config._save_settings(v2, str(settings_path))
    assert settings_path.exists()
    assert tokens_path.exists()
    loaded_tokens = config.load_tokens(str(tokens_path))
    assert loaded_tokens["access_token"] == "tok_123"

    # get_disk_free_bytes when target doesn't exist (walks up to parent)
    missing_deep = tmp_path / "no" / "such" / "dir"
    free = config.get_disk_free_bytes(str(missing_deep))
    assert free > 0


# ---------------------------------------------------------------------------
# privacy.py
# ---------------------------------------------------------------------------


def test_privacy_factory_reset_and_diagnostic_helpers(tmp_path: Path) -> None:
    cfg_dir = tmp_path / "cfg"
    cache_dir = tmp_path / "cache"
    backups_dir = tmp_path / "backups"
    log_dir = tmp_path / "logs"
    for d in (cfg_dir, cache_dir, backups_dir, log_dir):
        d.mkdir(parents=True)

    tokens_path = cfg_dir / "tokens.json"
    settings_path = cfg_dir / "settings.json"
    db_path = cfg_dir / "deckify.db"
    profiles_dir = cfg_dir / "profiles"
    profiles_dir.mkdir()
    tokens_path.write_text("{}", encoding="utf-8")
    settings_path.write_text("{}", encoding="utf-8")
    db_path.write_bytes(b"")

    # Symlink profiles_dir branch
    sym_profiles = cfg_dir / "sym_profiles"
    sym_profiles.symlink_to(profiles_dir)

    # Symlink backups_dir branch
    sym_backups = tmp_path / "sym_backups"
    sym_backups.symlink_to(backups_dir)

    class _RaisingTask:
        def done(self) -> bool:
            return False

        def cancel(self) -> None:
            raise RuntimeError("cancel boom")

    class _RaisingStorage:
        def close(self) -> None:
            raise RuntimeError("close boom")

    plugin = SimpleNamespace(
        stop_librespot=AsyncMock(side_effect=RuntimeError("stop boom")),
        _poll_task=_RaisingTask(),
        _api_poll_task=None,
        _close_storage=MagicMock(side_effect=RuntimeError("close_storage boom")),
        _storage=_RaisingStorage(),
        _settings={},
        _access_token="tok",
        _refresh_token="ref",
        _token_expires_at=999,
        _profiles_manager=SimpleNamespace(_profiles={"a": {}}, _active_profile_id="a"),
    )

    with patch("py_modules.core.privacy.get_active_storage", return_value=_RaisingStorage()):
        res = asyncio.run(
            privacy.factory_reset(
                plugin,
                preserve_backups=False,
                paths={
                    "config_dir": str(cfg_dir),
                    "cache_dir": str(cache_dir),
                    "db_path": str(db_path),
                    "backups_dir": str(sym_backups),
                    "tokens_path": str(tokens_path),
                    "settings_path": str(settings_path),
                    "profiles_dir": str(sym_profiles),
                },
            )
        )
    assert res["ok"] is True
    assert plugin._token_expires_at == 0
    assert plugin._profiles_manager._profiles == {}
    assert plugin._profiles_manager._active_profile_id is None

    # _read_os_release when /etc/os-release missing
    with patch("py_modules.core.privacy.os.path.isfile", return_value=False):
        assert privacy._read_os_release() == {}

    # _read_plugin_version when no package.json / plugin.json found
    with patch("py_modules.core.privacy.os.path.isfile", return_value=False):
        ver = privacy._read_plugin_version()
        assert isinstance(ver, str)

    # _collect_redacted_logs with symlink and regular file
    log_file = log_dir / "deckify.log"
    log_file.write_text("Bearer my_secret_token\n", encoding="utf-8")
    sym_log = log_dir / "deckify.log.1"
    sym_log.symlink_to(log_file)
    logs = privacy._collect_redacted_logs(str(log_dir))
    assert "[REDACTED]" in logs["logs/deckify.log"]
    assert "logs/deckify.log.1" not in logs

    # _collect_redacted_logs when listdir raises OSError
    with patch("py_modules.core.privacy.os.listdir", side_effect=OSError("denied")):
        assert privacy._collect_redacted_logs(str(log_dir)) == {"logs/deckify.log": ""}


# ---------------------------------------------------------------------------
# profiles.py
# ---------------------------------------------------------------------------


def test_profiles_dir_size_and_discover_steam_users(tmp_path: Path) -> None:
    # _dir_size_bytes: non-dir, file + symlink, OSError on getsize
    assert profiles._dir_size_bytes(str(tmp_path / "missing")) == 0
    sub = tmp_path / "sub"
    sub.mkdir()
    f = sub / "a.bin"
    f.write_bytes(b"12345")
    sym = sub / "sym.bin"
    sym.symlink_to(f)
    assert profiles._dir_size_bytes(str(sub)) == 5
    with patch("py_modules.core.profiles.os.path.getsize", side_effect=OSError("stat fail")):
        assert profiles._dir_size_bytes(str(sub)) == 0

    # discover_steam_users: missing file, invalid VDF, missing users section
    assert profiles.discover_steam_users(str(tmp_path / "missing.vdf")) == []
    bad_vdf = tmp_path / "bad.vdf"
    bad_vdf.write_text('"root" { "other" "1" }', encoding="utf-8")
    assert profiles.discover_steam_users(str(bad_vdf)) == []


def test_profile_manager_edge_cases(tmp_path: Path) -> None:
    mgr = ProfileManager(str(tmp_path))

    # _generate_profile_id collision & fallback
    mgr._profiles["alice"] = {"profile_id": "alice"}
    cand = mgr._generate_profile_id("alice")
    assert cand == "alice_2"

    # _load_json_dict: non-dict JSON quarantined, corrupt JSON quarantined, OSError
    bad_list = tmp_path / "list.json"
    bad_list.write_text("[1, 2]", encoding="utf-8")
    assert mgr._load_json_dict(str(bad_list), quarantine_on_corrupt=True) is None

    bad_json = tmp_path / "bad.json"
    bad_json.write_text("{not valid", encoding="utf-8")
    assert mgr._load_json_dict(str(bad_json), quarantine_on_corrupt=True) is None

    os_err_file = tmp_path / "unreadable.json"
    os_err_file.write_text("{}", encoding="utf-8")
    with patch("builtins.open", side_effect=OSError("perm")):
        assert mgr._load_json_dict(str(os_err_file)) is None

    # load_or_migrate with non-dict entry and invalid profile id in profiles.json
    profiles_file = tmp_path / "profiles.json"
    profiles_file.write_text(
        json.dumps(
            {
                "schema_version": 1,
                "active_profile_id": "missing",
                "profiles": {
                    "not_a_dict": "bad",
                    "../escape": {"display_name": "evil"},
                    "valid1": {"display_name": "Valid One", "last_used_at": 100.0},
                },
            }
        ),
        encoding="utf-8",
    )
    mgr2 = ProfileManager(str(tmp_path))
    mgr2.load_or_migrate()
    assert mgr2.get_active_profile_id() == "valid1"

    # backfill_me_metadata for missing profile
    assert mgr2.backfill_me_metadata("nobody", "u1")["ok"] is False
    # backfill_me_metadata for existing profile
    res = mgr2.backfill_me_metadata("valid1", "u1", display_name="User One", avatar_url="https://a/b.png")
    assert res["ok"] is True
    assert res["profile"]["spotify_user_id"] == "u1"

    # remove_profile when profile dir is a symlink escaping profiles_dir raises ValueError
    sym_dir = Path(mgr2.profiles_dir) / "symprof"
    real_target = tmp_path / "real_target"
    real_target.mkdir()
    sym_dir.parent.mkdir(parents=True, exist_ok=True)
    sym_dir.symlink_to(real_target)
    mgr2._profiles["symprof"] = profiles._make_empty_profile_entry("symprof")
    with pytest.raises(ValueError, match="escapes profiles_dir"):
        mgr2.remove_profile("symprof")

    # remove_profile when profile dir is a symlink pointing inside profiles_dir unlinks it
    inside_target = Path(mgr2.profiles_dir) / "inside_target"
    inside_target.mkdir()
    sym_inside = Path(mgr2.profiles_dir) / "syminside"
    sym_inside.symlink_to(inside_target)
    mgr2._profiles["syminside"] = profiles._make_empty_profile_entry("syminside")
    rm = mgr2.remove_profile("syminside")
    assert rm["ok"] is True
    assert not sym_inside.exists()

    # get_profile_storage_breakdown skips invalid profile_id
    mgr2._profiles["../bad"] = {"profile_id": "../bad"}
    breakdown = mgr2.get_profile_storage_breakdown()
    assert any(item["profile_id"] == "valid1" for item in breakdown)
    assert all(item["profile_id"] != "../bad" for item in breakdown)

    # _dir_size_bytes with unreadable dir branch just sanity-checks chmod isn't needed
    assert stat.S_ISDIR(os.stat(tmp_path).st_mode)
