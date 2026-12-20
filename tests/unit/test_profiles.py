"""Unit tests for py_modules.core.profiles (MULTI-01)."""

from __future__ import annotations

import json
import os
import stat
from pathlib import Path
from unittest.mock import patch

import pytest

from py_modules.core.profiles import (
    DEFAULT_PROFILE_ID,
    MAX_LOGINUSERS_BYTES,
    MAX_PROFILES,
    ProfileManager,
    discover_steam_users,
    sanitize_profile_id,
)


def _write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2), encoding="utf-8")


class TestSanitizeProfileId:
    @pytest.mark.parametrize("valid_id", ["default", "alice_1", "bob-2", "A" * 64, "12345"])
    def test_accepts_valid_ids(self, valid_id: str) -> None:
        assert sanitize_profile_id(valid_id) == valid_id

    @pytest.mark.parametrize(
        "bad_id",
        ["", "../etc", "a/b", "a\\b", "foo.bar", "foo bar", "a" * 65, "..\x00", "alice:1"],
    )
    def test_rejects_traversal_and_invalid_chars(self, bad_id: str) -> None:
        with pytest.raises(ValueError):
            sanitize_profile_id(bad_id)

    def test_rejects_non_string(self) -> None:
        with pytest.raises(ValueError):
            sanitize_profile_id(123)  # type: ignore[arg-type]


class TestProfileMigrationAndPersistence:
    def test_migrates_legacy_tokens_and_creates_backup_0600(self, tmp_path: Path) -> None:
        legacy_tokens = {
            "access_token": "tok_access_123",
            "refresh_token": "tok_refresh_456",
            "token_expires_at": 1999999999,
            "extra_ignored": "nope",
        }
        tokens_path = tmp_path / "tokens.json"
        _write_json(tokens_path, legacy_tokens)

        mgr = ProfileManager(str(tmp_path))
        legacy_settings = {
            "spotify_client_id": "cid_abc",
            "scopes_version": 8,
            "pinned_playlists": [{"uri": "spotify:playlist:1", "name": "P1"}],
            "search_history": ["daft punk"],
            "playlist_folders": [{"id": "f1", "name": "Chill"}],
        }

        modes_seen: list[tuple[str, int]] = []
        from py_modules.core import atomic_io

        real_write_json = atomic_io.atomic_write_json

        def spy_write(target: str, data: object, mode: int = 0o600, **kwargs: object) -> None:
            modes_seen.append((target, mode))
            real_write_json(target, data, mode=mode, **kwargs)  # type: ignore[arg-type]

        with patch("py_modules.core.profiles.atomic_write_json", side_effect=spy_write):
            res = mgr.load_or_migrate(legacy_settings=legacy_settings)

        assert res["migrated"] is True
        assert res["active_profile_id"] == DEFAULT_PROFILE_ID
        assert len(res["profiles"]) == 1

        bak_path = tmp_path / "tokens.json.migrated.bak"
        assert bak_path.is_file()
        bak_data = json.loads(bak_path.read_text(encoding="utf-8"))
        assert bak_data["access_token"] == "tok_access_123"
        assert bak_data["refresh_token"] == "tok_refresh_456"
        assert "extra_ignored" not in bak_data

        profile_tokens_path = tmp_path / "profiles" / DEFAULT_PROFILE_ID / "tokens.json"
        assert profile_tokens_path.is_file()
        loaded_tokens = mgr.get_tokens(DEFAULT_PROFILE_ID)
        assert loaded_tokens == {
            "access_token": "tok_access_123",
            "refresh_token": "tok_refresh_456",
            "token_expires_at": 1999999999,
        }

        # Verify all atomic writes used 0o600
        assert len(modes_seen) >= 3
        assert all(mode == 0o600 for _, mode in modes_seen)

        # On POSIX, verify actual file permission bits
        if os.name == "posix":
            for p in (bak_path, profile_tokens_path, tmp_path / "profiles.json"):
                assert stat.S_IMODE(p.stat().st_mode) == 0o600

        # Registry never embeds tokens
        raw_registry = (tmp_path / "profiles.json").read_text(encoding="utf-8")
        assert "tok_access_123" not in raw_registry
        assert "tok_refresh_456" not in raw_registry

        # Metadata migrated from legacy_settings
        prof = mgr.get_profile(DEFAULT_PROFILE_ID)
        assert prof is not None
        assert prof["spotify_client_id"] == "cid_abc"
        assert prof["scopes_version"] == 8
        assert len(prof["pinned_playlists"]) == 1
        assert prof["search_history"] == ["daft punk"]
        assert len(prof["playlist_folders"]) == 1

        # Second call is idempotent (no re-migration)
        mgr2 = ProfileManager(str(tmp_path))
        res2 = mgr2.load_or_migrate()
        assert res2["migrated"] is False
        assert res2["active_profile_id"] == DEFAULT_PROFILE_ID

    def test_empty_dir_starts_with_no_profiles(self, tmp_path: Path) -> None:
        mgr = ProfileManager(str(tmp_path))
        res = mgr.load_or_migrate()
        assert res["migrated"] is False
        assert res["active_profile_id"] is None
        assert res["profiles"] == []
        assert mgr.get_tokens() == {}


class TestProfileCrudDedupAndCap:
    def test_deduplicates_by_spotify_user_id_even_at_max_cap(self, tmp_path: Path) -> None:
        mgr = ProfileManager(str(tmp_path))
        mgr.load_or_migrate()

        for i in range(MAX_PROFILES):
            r = mgr.upsert_profile(
                spotify_user_id=f"user_{i}",
                display_name=f"User {i}",
                tokens={"access_token": f"acc_{i}", "refresh_token": f"ref_{i}"},
            )
            assert r["ok"] is True
            assert r["created"] is True

        assert len(mgr.list_profiles()) == MAX_PROFILES

        # 6th distinct user is rejected
        overflow = mgr.upsert_profile(
            spotify_user_id="user_overflow",
            display_name="Overflow",
            tokens={"access_token": "acc_x", "refresh_token": "ref_x"},
        )
        assert overflow["ok"] is False
        assert overflow["error"] == "max_profiles_reached"
        assert overflow["max_profiles"] == MAX_PROFILES

        # Re-authorizing existing user_2 updates in place even at cap 5
        dup = mgr.upsert_profile(
            spotify_user_id="user_2",
            display_name="User Two Updated",
            tokens={"access_token": "acc_2_new", "refresh_token": "ref_2_new"},
        )
        assert dup["ok"] is True
        assert dup["created"] is False
        assert len(mgr.list_profiles()) == MAX_PROFILES
        assert mgr.get_tokens(dup["profile_id"])["access_token"] == "acc_2_new"
        updated = mgr.get_profile(dup["profile_id"])
        assert updated is not None
        assert updated["display_name"] == "User Two Updated"

    def test_remove_active_profile_promotes_next_or_none(self, tmp_path: Path) -> None:
        mgr = ProfileManager(str(tmp_path))
        mgr.load_or_migrate()

        r1 = mgr.upsert_profile(
            spotify_user_id="alice",
            display_name="Alice",
            tokens={"access_token": "a1"},
        )
        r2 = mgr.upsert_profile(
            spotify_user_id="bob",
            display_name="Bob",
            tokens={"access_token": "b1"},
        )
        assert mgr.get_active_profile_id() == r2["profile_id"]

        # Removing active Bob promotes Alice
        rm_bob = mgr.remove_profile(r2["profile_id"])
        assert rm_bob["ok"] is True
        assert rm_bob["active_profile_id"] == r1["profile_id"]
        assert rm_bob["remaining_count"] == 1
        assert not (tmp_path / "profiles" / r2["profile_id"]).exists()

        # Removing Alice leaves None
        rm_alice = mgr.remove_profile(r1["profile_id"])
        assert rm_alice["ok"] is True
        assert rm_alice["active_profile_id"] is None
        assert rm_alice["remaining_count"] == 0

    def test_rename_profile_strips_and_caps_nickname(self, tmp_path: Path) -> None:
        mgr = ProfileManager(str(tmp_path))
        mgr.load_or_migrate()
        r = mgr.upsert_profile(spotify_user_id="alice", display_name="Alice")
        pid = r["profile_id"]

        ren = mgr.rename_profile(pid, "  " + "X" * 100 + "  ")
        assert ren["ok"] is True
        assert len(ren["nickname"]) == 64
        assert ren["label"] == "X" * 64

        clr = mgr.rename_profile(pid, "   ")
        assert clr["ok"] is True
        assert clr["nickname"] == ""
        assert clr["label"] == "Alice"

    def test_backfill_me_metadata_and_storage_breakdown(self, tmp_path: Path) -> None:
        mgr = ProfileManager(str(tmp_path))
        mgr.load_or_migrate()
        mgr.upsert_profile(profile_id="default", tokens={"access_token": "abc"})
        bf = mgr.backfill_me_metadata(
            "default",
            spotify_user_id="sp_user_1",
            display_name="Deck User",
            avatar_url="https://i.scdn.co/image/abc",
        )
        assert bf["ok"] is True
        prof = mgr.get_profile("default")
        assert prof is not None
        assert prof["spotify_user_id"] == "sp_user_1"
        assert prof["display_name"] == "Deck User"

        breakdown = mgr.get_profile_storage_breakdown()
        assert len(breakdown) == 1
        assert breakdown[0]["profile_id"] == "default"
        assert breakdown[0]["label"] == "Deck User"
        assert breakdown[0]["bytes"] > 0


class TestSteamUserDiscoveryAndLinking:
    def test_discover_valid_loginusers_sorted_by_most_recent(self, tmp_path: Path) -> None:
        vdf_path = tmp_path / "loginusers.vdf"
        vdf_path.write_text(
            """
"users"
{
    "76561198000000001"
    {
        "AccountName"   "older_acc"
        "PersonaName"   "Older Player"
        "MostRecent"    "0"
        "Timestamp"     "1700000100"
    }
    "76561198000000002"
    {
        "AccountName"   "recent_acc"
        "PersonaName"   "Recent Player"
        "MostRecent"    "1"
        "Timestamp"     "1700000050"
    }
    "76561198000000003"
    {
        "AccountName"   "fallback_acc"
        "MostRecent"    "0"
        "Timestamp"     "1700000200"
    }
    "not_a_steam_id"
    {
        "PersonaName"   "Invalid"
    }
}
""",
            encoding="utf-8",
        )

        users = discover_steam_users(str(vdf_path))
        assert [u["steam_id64"] for u in users] == [
            "76561198000000002",
            "76561198000000003",
            "76561198000000001",
        ]
        assert users[0]["display_name"] == "Recent Player"
        assert users[0]["most_recent"] is True
        assert users[1]["display_name"] == "fallback_acc"

    def test_discover_missing_corrupt_and_oversized(self, tmp_path: Path) -> None:
        assert discover_steam_users(str(tmp_path / "does_not_exist.vdf")) == []

        corrupt = tmp_path / "corrupt.vdf"
        corrupt.write_text("{{{ not valid vdf {{{", encoding="utf-8")
        assert discover_steam_users(str(corrupt)) == []

        huge = tmp_path / "huge.vdf"
        huge.write_bytes(b"a" * (MAX_LOGINUSERS_BYTES + 1))
        assert discover_steam_users(str(huge)) == []

    def test_steam_link_1_to_1_move_and_unlink(self, tmp_path: Path) -> None:
        mgr = ProfileManager(str(tmp_path))
        mgr.load_or_migrate()
        alice_id = mgr.upsert_profile(spotify_user_id="alice", display_name="Alice")["profile_id"]
        bob_id = mgr.upsert_profile(spotify_user_id="bob", display_name="Bob")["profile_id"]

        steam_id = "76561198012345678"
        res1 = mgr.link_steam_user(alice_id, steam_id, "DeckOwner")
        assert res1["ok"] is True
        assert res1["moved_from_name"] is None
        assert mgr.find_profile_by_steam_id(steam_id)["profile_id"] == alice_id  # type: ignore[index]

        # Reject invalid steam_id64
        bad = mgr.link_steam_user(bob_id, "12345", "Bad")
        assert bad["ok"] is False
        assert bad["error"] == "invalid_steam_id64"

        # Linking same SteamID64 to Bob moves it cleanly from Alice
        res2 = mgr.link_steam_user(bob_id, steam_id, "DeckOwner")
        assert res2["ok"] is True
        assert res2["moved_from_profile_id"] == alice_id
        assert res2["moved_from_name"] == "Alice"
        assert mgr.get_profile(alice_id)["linked_steam_id64"] is None  # type: ignore[index]
        assert mgr.find_profile_by_steam_id(steam_id)["profile_id"] == bob_id  # type: ignore[index]

        # Unlink
        res3 = mgr.link_steam_user(bob_id, None)
        assert res3["ok"] is True
        assert mgr.find_profile_by_steam_id(steam_id) is None
