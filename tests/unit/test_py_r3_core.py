"""Round 3 coverage gap tests for py_modules/core/{resilience,config,profiles}.py."""

from __future__ import annotations

import asyncio
import json
import os
import socket
import time
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from py_modules.core import config, profiles, resilience
from py_modules.core.resilience import (
    LibrespotEventServer,
    SessionBookmarkManager,
    _format_track_uri,
    _probe_network_sync,
    boottime_now,
    cleanup_stale_runtime_files,
    parse_busctl_prepare_for_sleep,
    parse_onevent_payload,
    write_onevent_emitter,
)

# ---------------------------------------------------------------------------
# py_modules/core/resilience.py
# ---------------------------------------------------------------------------


def test_write_onevent_emitter_chown_when_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    target = tmp_path / "emitter.sh"
    chowned: list[tuple[str, int, int]] = []
    monkeypatch.setattr(os, "geteuid", lambda: 0)
    monkeypatch.setattr(os, "chown", lambda p, u, g: chowned.append((str(p), u, g)))

    result = write_onevent_emitter(str(target))
    assert result == str(target)
    assert target.exists()
    assert len(chowned) == 1
    assert chowned[0][0] == str(target)


def test_parse_onevent_payload_json_non_dict_returns_none() -> None:
    assert parse_onevent_payload(b"[1, 2, 3]") is None
    assert parse_onevent_payload(b'"just a string"') is None


@pytest.mark.asyncio
async def test_event_server_start_without_socket_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    sock_path = str(tmp_path / "missing.sock")
    server = LibrespotEventServer(plugin=SimpleNamespace(), sock_path=sock_path)

    async def _fake_start_unix(_cb, path: str):
        return SimpleNamespace(close=lambda: None, wait_closed=AsyncMock())

    monkeypatch.setattr(asyncio, "start_unix_server", _fake_start_unix)
    ok = await server.start()
    assert ok is True
    assert not os.path.exists(sock_path)


def test_probe_network_sync_decky_module_path(monkeypatch: pytest.MonkeyPatch) -> None:
    closed = {"called": False}

    class _FakeConn:
        def close(self) -> None:
            closed["called"] = True

    monkeypatch.setattr(socket, "create_connection", lambda *_a, **_kw: _FakeConn())
    fake_decky = SimpleNamespace(__name__="decky", emit=lambda *_a, **_kw: None)
    monkeypatch.setattr(resilience, "decky", fake_decky)
    monkeypatch.setattr("py_modules.core.resilience_events.decky", fake_decky)

    assert _probe_network_sync() is True
    assert closed["called"] is True


def test_format_track_uri_bare_id_and_invalid() -> None:
    assert _format_track_uri("4uLU6hMCjMI75M1A2tKUQC") == "spotify:track:4uLU6hMCjMI75M1A2tKUQC"
    assert _format_track_uri("   ") == ""


def test_bookmark_write_atomic_empty_path_noop() -> None:
    mgr = SessionBookmarkManager(plugin=SimpleNamespace(), bookmark_file="/tmp/unused.json")
    mgr.bookmark_file = ""
    mgr._write_bookmark_atomic({"track_uri": "spotify:track:abc"})
    assert mgr._last_snapshot_write_ts == 0.0


def test_bookmark_snapshot_throttled_skips_write(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    bm_file = tmp_path / "bm.json"
    mgr = SessionBookmarkManager(plugin=SimpleNamespace(), bookmark_file=str(bm_file), snapshot_throttle_s=60.0)
    monkeypatch.setattr(time, "monotonic", lambda: 100.0)
    first = mgr.snapshot_from_state(
        track_uri="spotify:track:4uLU6hMCjMI75M1A2tKUQC", position_ms=1000, was_playing=True
    )
    assert first is not None
    assert bm_file.exists()
    mtime_before = bm_file.stat().st_mtime_ns

    monkeypatch.setattr(time, "monotonic", lambda: 105.0)
    second = mgr.snapshot_from_state(
        track_uri="spotify:track:4uLU6hMCjMI75M1A2tKUQC",
        position_ms=2000,
        was_playing=True,
        force=False,
    )
    assert second is not None
    assert second["position_ms"] == 2000
    assert bm_file.stat().st_mtime_ns == mtime_before


@pytest.mark.asyncio
async def test_on_onevent_stopped_and_session_disconnected_branches(tmp_path: Path) -> None:
    bm_file = tmp_path / "bm.json"
    mgr = SessionBookmarkManager(plugin=SimpleNamespace(), bookmark_file=str(bm_file))

    await mgr.on_onevent({"event": "stopped"})
    assert mgr._network_lost_session is False

    mgr._wifi_drop_started_at = 1.0
    mgr._bookmark = None
    await mgr.on_onevent({"event": "stopped"})
    assert mgr._network_lost_session is True
    assert not bm_file.exists()


@pytest.mark.asyncio
async def test_on_poll_network_result_notify_outbox_error_handled(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    plugin = SimpleNamespace()
    mgr = SessionBookmarkManager(plugin=plugin, bookmark_file=str(tmp_path / "bm.json"))
    mgr._network_lost_session = True

    import py_modules.domains.library.offline as offline_mod

    monkeypatch.setattr(offline_mod, "notify_outbox_ready_if_pending", AsyncMock(side_effect=RuntimeError("boom")))
    monkeypatch.setattr(mgr, "handle_wake_recovery", AsyncMock(return_value={"ok": True}))

    res = await mgr.on_poll_network_result(True)
    assert res == {"ok": True}
    assert mgr._network_lost_session is False


@pytest.mark.asyncio
async def test_wait_for_network_and_token_propagates_cancellation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    plugin = SimpleNamespace(_ensure_token=AsyncMock(side_effect=asyncio.CancelledError()))
    mgr = SessionBookmarkManager(plugin=plugin, bookmark_file=str(tmp_path / "bm.json"))

    async def _cancel_exec(*_a, **_kw):
        raise asyncio.CancelledError()

    monkeypatch.setattr(resilience, "_exec", _cancel_exec)
    with pytest.raises(asyncio.CancelledError):
        await mgr._wait_for_network_and_token()

    async def _ok_exec(*_a, **_kw):
        return True

    monkeypatch.setattr(resilience, "_exec", _ok_exec)
    with pytest.raises(asyncio.CancelledError):
        await mgr._wait_for_network_and_token()


@pytest.mark.asyncio
async def test_restart_active_backend_spotify_client_sleep_no_proc(tmp_path: Path) -> None:
    calls: list[str] = []

    async def _fake_start() -> None:
        calls.append("start")

    plugin = SimpleNamespace(
        _settings={"audio_backend": "spotify_client"},
        _spotify_client_process=None,
        start_spotify_client=_fake_start,
    )
    mgr = SessionBookmarkManager(plugin=plugin, bookmark_file=str(tmp_path / "bm.json"))
    await mgr._restart_active_backend("sleep")
    assert calls == []


@pytest.mark.asyncio
async def test_wait_for_local_device_without_get_devices(tmp_path: Path) -> None:
    mgr = SessionBookmarkManager(plugin=SimpleNamespace(), bookmark_file=str(tmp_path / "bm.json"))
    result = await mgr._wait_for_local_device()
    assert result is None


@pytest.mark.asyncio
async def test_invoke_play_tracks_falls_back_to_rpc_playback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from py_modules.domains.playback import controls as rpc_playback

    called: list[dict[str, object]] = []

    async def _fake_play(_plugin, **kwargs):
        called.append(kwargs)
        return {"ok": True, "via": "rpc"}

    monkeypatch.setattr(rpc_playback, "play_tracks", _fake_play)
    mgr = SessionBookmarkManager(plugin=SimpleNamespace(), bookmark_file=str(tmp_path / "bm.json"))
    res = await mgr._invoke_play_tracks(context_uri="spotify:playlist:1", offset_uri="", position_ms=500)
    assert res == {"ok": True, "via": "rpc"}
    assert len(called) == 1


@pytest.mark.asyncio
async def test_handle_wake_recovery_local_device_playing_restores(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bm_file = tmp_path / "bm.json"
    bm = {
        "track_uri": "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
        "context_uri": "spotify:playlist:1",
        "position_ms": 1200,
        "was_playing": True,
        "updated_at": time.time(),
    }
    bm_file.write_text(json.dumps(bm), encoding="utf-8")

    plugin = SimpleNamespace(
        _settings={"audio_backend": "librespot", "device_name": "Deckify"},
        _local_device_name="Deckify",
    )
    mgr = SessionBookmarkManager(plugin=plugin, bookmark_file=str(bm_file))
    mgr.load_bookmark()

    monkeypatch.setattr(mgr, "_wait_for_network_and_token", AsyncMock(return_value="tok"))
    monkeypatch.setattr(mgr, "_restart_active_backend", AsyncMock())
    monkeypatch.setattr(
        mgr,
        "_fetch_current_player",
        AsyncMock(return_value={"is_playing": True, "device": {"name": "Deckify"}}),
    )
    monkeypatch.setattr(mgr, "_wait_for_local_device", AsyncMock())
    invoke_mock = AsyncMock(return_value={"ok": True})
    monkeypatch.setattr(mgr, "_invoke_play_tracks", invoke_mock)
    monkeypatch.setattr(mgr, "emit_status", AsyncMock())

    res = await mgr.handle_wake_recovery(source="sleep")
    assert res["ok"] is True
    assert res["restored"] is True
    invoke_mock.assert_awaited_once()


def test_cleanup_stale_runtime_files_missing_dir_and_empty_entry(tmp_path: Path) -> None:
    removed = cleanup_stale_runtime_files(
        runtime_dir=str(tmp_path / "does_not_exist"),
        pid_files=["", "missing.pid"],
    )
    assert removed == []


def test_boottime_now_oserror_falls_back_to_monotonic(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(time, "clock_gettime", lambda _clk: (_ for _ in ()).throw(OSError("no clock")))
    monkeypatch.setattr(time, "monotonic", lambda: 42.5)
    assert boottime_now() == 42.5


def test_parse_busctl_prepare_for_sleep_ignores_unknown_boolean() -> None:
    output = (
        "‣ Type=signal member=PrepareForSleep\n"
        "  boolean maybe;\n"
        "‣ Type=signal member=PrepareForSleep\n"
        "  boolean false;\n"
    )
    assert parse_busctl_prepare_for_sleep(output) == [False]


# ---------------------------------------------------------------------------
# py_modules/core/config.py
# ---------------------------------------------------------------------------


def test_sanitize_feature_kill_switches_non_dict_returns_all_true() -> None:
    res = config.sanitize_feature_kill_switches(None)
    assert len(res) == len(config.OPTIONAL_FEATURE_IDS)
    assert all(v is True for v in res.values())


def test_validate_chord_binding_guide_button_rejected() -> None:
    guide = next(iter(config.GUIDE_BUTTON_IDS))
    reserved = next(iter(config.RESERVED_VALVE_TARGET_BUTTONS))
    norm, err = config._normalize_chord_buttons([guide, reserved])
    assert norm is None
    assert err is not None
    assert "intercepted" in err.lower()


def test_sanitize_setting_value_passthrough_and_optional_bounds(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_meta = SimpleNamespace(type="str", options=None, min=None, max=None, default="abc")
    monkeypatch.setitem(config.SETTINGS_FIELD_META, ("d", "plain"), fake_meta)
    assert config._clamp_with_field_meta("d", "plain", "hello", "abc") == "hello"

    int_no_bounds = SimpleNamespace(type="int", options=None, min=None, max=10, default=5)
    monkeypatch.setitem(config.SETTINGS_FIELD_META, ("d", "int_max"), int_no_bounds)
    assert config._clamp_with_field_meta("d", "int_max", 20, 5) == 10

    int_min_only = SimpleNamespace(type="int", options=None, min=1, max=None, default=5)
    monkeypatch.setitem(config.SETTINGS_FIELD_META, ("d", "int_min"), int_min_only)
    assert config._clamp_with_field_meta("d", "int_min", -3, 5) == 1

    flt_max_only = SimpleNamespace(type="float", options=None, min=None, max=2.5, default=1.0)
    monkeypatch.setitem(config.SETTINGS_FIELD_META, ("d", "flt_max"), flt_max_only)
    assert config._clamp_with_field_meta("d", "flt_max", 9.0, 1.0) == 2.5

    flt_min_only = SimpleNamespace(type="float", options=None, min=0.5, max=None, default=1.0)
    monkeypatch.setitem(config.SETTINGS_FIELD_META, ("d", "flt_min"), flt_min_only)
    assert config._clamp_with_field_meta("d", "flt_min", 0.1, 1.0) == 0.5


def test_sanitize_flat_settings_invalid_podcast_speed() -> None:
    res = config._sanitize_flat_settings({"preferred_podcast_speed": 99.0})
    assert res["preferred_podcast_speed"] == 1.0


def test_flat_to_v2_skips_tokens_and_unknown_keys() -> None:
    v2 = config.flat_to_v2({"access_token": "secret", "unknown_xyz_key": 123})
    assert "access_token" not in v2
    assert "unknown_xyz_key" not in v2


def test_v2_to_flat_skips_non_dict_section() -> None:
    v2 = config.flat_to_v2({})
    first_domain = next(iter(config.SETTINGS_DOMAIN_CLASSES))
    v2[first_domain] = "not-a-dict"
    flat = config.v2_to_flat(v2)
    assert isinstance(flat, dict)


def test_load_settings_corrupt_with_non_dict_backup(tmp_path: Path) -> None:
    settings_path = tmp_path / "settings.json"
    bak_path = tmp_path / "settings.json.bak"
    settings_path.write_text("{corrupt", encoding="utf-8")
    bak_path.write_text("[1, 2, 3]", encoding="utf-8")
    loaded = config.load_settings_v2(str(settings_path))
    assert isinstance(loaded, dict)
    assert loaded.get("schema_version") == 2


def test_save_settings_impl_non_dict_payload(tmp_path: Path) -> None:
    target = tmp_path / "non_dict.json"
    config._save_settings_impl(["a", "b"], str(target))  # type: ignore[arg-type]
    assert json.loads(target.read_text(encoding="utf-8")) == ["a", "b"]


def test_get_available_disk_bytes_exists_always_false(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(os.path, "exists", lambda _p: False)
    monkeypatch.setattr(os, "statvfs", lambda _p: SimpleNamespace(f_bavail=10, f_frsize=4096))
    assert config.get_disk_free_bytes("/nonexistent/a/b/c") == 40960


# ---------------------------------------------------------------------------
# py_modules/core/profiles.py
# ---------------------------------------------------------------------------


def test_has_usable_tokens_non_dict_returns_false() -> None:
    assert profiles._has_usable_tokens(None) is False
    assert profiles._has_usable_tokens({}) is False


def test_discover_steam_users_oserror_and_empty(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    empty_file = tmp_path / "loginusers.vdf"
    empty_file.write_text("", encoding="utf-8")
    assert profiles.discover_steam_users(str(empty_file)) == []

    monkeypatch.setattr(os, "open", lambda *_a, **_kw: (_ for _ in ()).throw(OSError("denied")))
    assert profiles.discover_steam_users(str(empty_file)) == []


def test_profile_manager_generate_profile_id_branches(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    mgr = profiles.ProfileManager(settings_dir=str(tmp_path))
    # Without spotify_user_id
    pid = mgr._generate_profile_id(None)
    assert pid.startswith("acct_")

    # Collision on slug and suffix
    mgr._profiles["alice"] = {}
    mgr._profiles["alice_2"] = {}
    assert mgr._generate_profile_id("alice") == "alice_3"

    # Exhaust all 16 random attempts
    fixed_hex = "0" * 32
    mgr._profiles[f"acct_{fixed_hex[:12]}"] = {}
    monkeypatch.setattr(uuid, "uuid4", lambda: SimpleNamespace(hex=fixed_hex))
    with pytest.raises(RuntimeError, match="Unable to allocate unique profile_id"):
        mgr._generate_profile_id(None)


def test_load_json_dict_without_quarantine(tmp_path: Path) -> None:
    mgr = profiles.ProfileManager(settings_dir=str(tmp_path))
    arr_file = tmp_path / "arr.json"
    arr_file.write_text("[1, 2]", encoding="utf-8")
    bad_file = tmp_path / "bad.json"
    bad_file.write_text("{oops", encoding="utf-8")

    assert mgr._load_json_dict(str(arr_file), quarantine_on_corrupt=False) is None
    assert arr_file.exists()
    assert mgr._load_json_dict(str(bad_file), quarantine_on_corrupt=False) is None
    assert bad_file.exists()


def test_load_or_migrate_with_non_dict_profiles_field(tmp_path: Path) -> None:
    reg = tmp_path / "profiles.json"
    reg.write_text(json.dumps({"schema_version": 1, "profiles": []}), encoding="utf-8")
    mgr = profiles.ProfileManager(settings_dir=str(tmp_path))
    mgr.load_or_migrate()
    assert mgr.list_profiles() == []


def test_profile_manager_active_missing_delete_symlink_update_empty(tmp_path: Path) -> None:
    import shutil

    mgr = profiles.ProfileManager(settings_dir=str(tmp_path))
    created = mgr.upsert_profile(spotify_user_id="user1", display_name="User One", nickname="Primary")
    pid = created["profile"]["profile_id"]
    mgr.set_active_profile(pid)
    active = mgr.get_active_profile()
    assert active is not None
    assert active["profile_id"] == pid

    assert mgr.set_active_profile("missing_id") == {"ok": False, "error": "not_found"}

    updated = mgr.backfill_me_metadata(pid, spotify_user_id="user1", display_name="", avatar_url="")
    assert updated["ok"] is True
    assert mgr.get_profile(pid)["display_name"] == "User One"

    # Replace profile directory with a symlink pointing outside profiles_dir:
    # _profile_dir() calls .resolve() so escaping symlinks raise ValueError.
    pdir = mgr._profile_dir(pid)
    real_target = tmp_path / "real_dir"
    real_target.mkdir()
    if pdir.exists():
        shutil.rmtree(pdir)
    pdir.parent.mkdir(parents=True, exist_ok=True)
    pdir.symlink_to(real_target)
    with pytest.raises(ValueError, match="escapes profiles_dir"):
        mgr.remove_profile(pid)
    pdir.unlink()
    res = mgr.remove_profile(pid)
    assert res["ok"] is True
    assert real_target.exists()
