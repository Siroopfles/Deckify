"""Branch and line coverage tests for py_modules/core/profiles.py."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from py_modules.core import profiles


def test_profile_label_and_dir_size_bytes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert profiles._profile_label({"profile_id": "p1"}) == "p1"
    assert profiles._profile_label({"spotify_user_id": "u1", "profile_id": "p1"}) == "u1"
    assert profiles._profile_label({}) == profiles.DEFAULT_PROFILE_ID

    assert profiles._dir_size_bytes(str(tmp_path / "missing")) == 0
    sub = tmp_path / "sub"
    sub.mkdir()
    (sub / "a.txt").write_bytes(b"12345")
    assert profiles._dir_size_bytes(str(sub)) == 5

    monkeypatch.setattr(profiles.os, "walk", MagicMock(side_effect=OSError("denied")))
    assert profiles._dir_size_bytes(str(sub)) == 0


def test_discover_steam_users_edge_cases(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert profiles.discover_steam_users(str(tmp_path / "missing.vdf")) == []

    # Empty file
    empty_vdf = tmp_path / "empty.vdf"
    empty_vdf.write_text("", encoding="utf-8")
    assert profiles.discover_steam_users(str(empty_vdf)) == []

    # Unparseable VDF
    bad_vdf = tmp_path / "bad.vdf"
    bad_vdf.write_text('"users" { invalid', encoding="utf-8")
    monkeypatch.setattr(profiles, "parse_text_vdf", MagicMock(side_effect=ValueError("bad vdf")))
    assert profiles.discover_steam_users(str(bad_vdf)) == []

    # Non-dict parse result
    monkeypatch.setattr(profiles, "parse_text_vdf", lambda _s: "not-a-dict")
    assert profiles.discover_steam_users(str(bad_vdf)) == []

    # Valid parse with invalid entry, invalid id, and non-int timestamp
    monkeypatch.setattr(
        profiles,
        "parse_text_vdf",
        lambda _s: {
            "Users": {
                "bad": {"PersonaName": "Skip"},
                "76561198000000001": "not-a-dict",
                "76561198000000002": {"PersonaName": "Deck", "MostRecent": "1", "Timestamp": "nope"},
            }
        },
    )
    found = profiles.discover_steam_users(str(bad_vdf))
    assert len(found) == 1
    assert found[0]["steam_id64"] == "76561198000000002"
    assert found[0]["timestamp"] == 0


def test_profile_manager_properties_and_corrupt_load(tmp_path: Path) -> None:
    mgr = profiles.ProfileManager(str(tmp_path))
    assert mgr.settings_dir == str(tmp_path.resolve())
    assert mgr.profiles_file.endswith("profiles.json")
    assert mgr.profiles_dir.endswith("profiles")
    assert mgr.get_active_profile() is None
    assert mgr.get_tokens() == {}
    assert mgr.get_profile("missing") is None
    assert mgr.discover_steam_users(str(tmp_path / "none.vdf")) == []

    # Non-dict profiles.json is quarantined and ignored
    (tmp_path / "profiles.json").write_text(json.dumps(["not-a-dict"]), encoding="utf-8")
    state = mgr.load_or_migrate()
    assert state["profiles"] == []

    # Corrupt JSON in profiles.json is quarantined
    (tmp_path / "profiles.json").write_text("{corrupt", encoding="utf-8")
    state2 = mgr.load_or_migrate()
    assert state2["migrated"] is False

    # profiles.json with bad entries and missing active_profile_id falls back to most recent
    valid_reg = {
        "schema_version": 1,
        "active_profile_id": "nonexistent",
        "profiles": {
            "bad/id": {"display_name": "Skip"},
            "skip_entry": "not-a-dict",
            "alice": {"display_name": "Alice", "last_used_at": 10.0},
            "bob": {"display_name": "Bob", "last_used_at": 50.0},
        },
    }
    (tmp_path / "profiles.json").write_text(json.dumps(valid_reg), encoding="utf-8")
    state3 = mgr.load_or_migrate()
    assert state3["active_profile_id"] == "bob"


def test_profile_manager_upsert_remove_rename_backfill_steam(tmp_path: Path) -> None:
    mgr = profiles.ProfileManager(str(tmp_path))
    # First create with user id "user1"
    r1 = mgr.upsert_profile(
        spotify_user_id="user1",
        display_name="User One",
        nickname="One",
        spotify_client_id="cid1",
        scopes_version=1,
    )
    assert r1["ok"] is True
    assert r1["created"] is True

    # Collision slug generates user1_2
    r2 = mgr.upsert_profile(spotify_user_id="user1!", display_name="Alt", make_active=False)
    assert r2["ok"] is True
    assert r2["profile_id"] == "user1_2"

    # Update existing by profile_id without spotify_user_id
    r3 = mgr.upsert_profile(
        profile_id=r1["profile_id"],
        nickname="Renamed",
        spotify_client_id="cid2",
        scopes_version=2,
    )
    assert r3["ok"] is True
    assert r3["created"] is False
    assert r3["profile"]["nickname"] == "Renamed"
    assert r3["profile"]["scopes_version"] == 2

    # Error paths for missing profile_id
    assert mgr.rename_profile("nope", "x") == {"ok": False, "error": "not_found"}
    assert mgr.backfill_me_metadata("nope", "uid") == {"ok": False, "error": "not_found"}
    assert mgr.remove_profile("nope") == {"ok": False, "error": "not_found"}
    assert mgr.link_steam_user("nope", "76561198000000001") == {"ok": False, "error": "not_found"}

    # Partial backfill
    bf = mgr.backfill_me_metadata(r1["profile_id"], "", display_name="Only Name", avatar_url="")
    assert bf["ok"] is True
    assert bf["profile"]["display_name"] == "Only Name"

    # find_profile_by_steam_id invalid inputs
    assert mgr.find_profile_by_steam_id(123) is None  # type: ignore[arg-type]
    assert mgr.find_profile_by_steam_id("not-17-digits") is None

    # Link steam user and remove non-active profile
    lk = mgr.link_steam_user(r1["profile_id"], "76561198000000001", "SteamUser")
    assert lk["ok"] is True
    assert mgr.find_profile_by_steam_id("76561198000000001") is not None

    rem = mgr.remove_profile(r2["profile_id"])
    assert rem["ok"] is True
    assert rem["active_profile_id"] == r1["profile_id"]

    # Legacy migration when .migrated.bak already exists
    mig_dir = tmp_path / "mig"
    mig_dir.mkdir()
    (mig_dir / "tokens.json").write_text(json.dumps({"access_token": "tok"}), encoding="utf-8")
    (mig_dir / "tokens.json.migrated.bak").write_text(json.dumps({"old": True}), encoding="utf-8")
    mig_mgr = profiles.ProfileManager(str(mig_dir))
    res = mig_mgr.load_or_migrate()
    assert res["migrated"] is True
    assert res["active_profile_id"] == profiles.DEFAULT_PROFILE_ID


def test_profile_manager_storage_breakdown_and_steam_move(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    mgr = profiles.ProfileManager(str(tmp_path))
    p1 = mgr.upsert_profile(spotify_user_id="acct_a", tokens={"access_token": "t1"}, display_name="A")
    p2 = mgr.upsert_profile(spotify_user_id="acct_b", tokens={"access_token": "t2"}, display_name="B")
    assert p1["ok"] is True and p2["ok"] is True

    breakdown = mgr.get_profile_storage_breakdown()
    assert len(breakdown) == 2
    assert all(item["bytes"] > 0 for item in breakdown)

    # Random acct_ fallback when spotify_user_id is empty/punctuation
    rand_id = mgr._generate_profile_id("!!!")
    assert rand_id.startswith("acct_")

    # OSError in _load_json_dict returns None
    target = tmp_path / "unreadable.json"
    target.write_text("{}", encoding="utf-8")
    real_open = open

    def failing_open(path, *args, **kwargs):
        if str(path) == str(target):
            raise OSError("denied")
        return real_open(path, *args, **kwargs)

    monkeypatch.setattr("builtins.open", failing_open)
    assert mgr._load_json_dict(str(target)) is None
    monkeypatch.setattr("builtins.open", real_open)

    # Steam 1:1 link move and unlink
    assert mgr.link_steam_user(p1["profile_id"], "bad")["ok"] is False
    l1 = mgr.link_steam_user(p1["profile_id"], "76561198000000011", "Player1")
    assert l1["ok"] is True
    l2 = mgr.link_steam_user(p2["profile_id"], "76561198000000011", "Player1")
    assert l2["moved_from_profile_id"] == p1["profile_id"]
    unlinked = mgr.link_steam_user(p2["profile_id"], None)
    assert unlinked["linked_steam_id64"] is None

    # Max profiles enforced
    for i in range(3):
        assert mgr.upsert_profile(spotify_user_id=f"extra_{i}")["ok"] is True
    assert mgr.upsert_profile(spotify_user_id="overflow")["error"] == "max_profiles_reached"
