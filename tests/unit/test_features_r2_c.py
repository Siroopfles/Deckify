"""Round 2 coverage gap closure for soundtrack.py, safe_mode.py, and flatpak_installer.py."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from py_modules.features import flatpak_installer as fp_mod
from py_modules.features import safe_mode as sm_mod
from py_modules.features import soundtrack as st_mod
from py_modules.features.flatpak_installer import FlatpakInstallerService as FlatpakInstaller
from py_modules.features.soundtrack import SoundtrackManager

# ---------------------------------------------------------------------------
# soundtrack.py
# ---------------------------------------------------------------------------


def test_soundtrack_get_player_state_error_and_play_wake(monkeypatch):
    plugin = SimpleNamespace(
        _settings={},
        _persist_settings=lambda: None,
        _ensure_token=AsyncMock(return_value="tok"),
        _auto_transfer_and_play=AsyncMock(return_value={"ok": True}),
        play_tracks=AsyncMock(side_effect=[{"ok": False}, {"ok": True}]),
        control_playback=AsyncMock(),
    )
    mgr = SoundtrackManager(plugin)

    async def boom_exec(_fn, *_args, **_kwargs):
        raise RuntimeError("api boom")

    monkeypatch.setattr(st_mod, "_exec", boom_exec)
    assert asyncio.run(mgr.get_player_state()) is None

    # _play wakes Connect device on failure and retries
    res = asyncio.run(mgr._play(context_uri="spotify:playlist:abc"))
    assert res["ok"] is True
    assert plugin.play_tracks.await_count == 2


def test_soundtrack_get_player_state_no_token():
    plugin = SimpleNamespace(
        _settings={},
        _persist_settings=lambda: None,
        _ensure_token=AsyncMock(return_value=None),
    )
    mgr = SoundtrackManager(plugin)
    assert asyncio.run(mgr.get_player_state()) is None


def test_soundtrack_handle_app_lifetime_event_rpc_invalid_id():
    plugin = SimpleNamespace(_get_soundtrack_manager=lambda: SimpleNamespace())
    res = asyncio.run(st_mod.handle_app_lifetime_event_rpc(plugin, -1, True))
    assert res["ok"] is False


def test_soundtrack_run_exit_and_bind_edge_cases(monkeypatch):
    emitted: list[tuple[str, dict]] = []

    async def fake_emit(name, payload):
        emitted.append((name, payload))

    fader = SimpleNamespace(
        _cached_sink_input_id=10,
        _sleep_locked=True,
        _game_override={"x": 1},
        _duck_reasons={"game", "overlay"},
    )
    plugin = SimpleNamespace(
        _settings={"active_game_override_snapshot": {"app_id": 100}},
        _persist_settings=lambda: None,
        _volume_fader=fader,
        _cutscene_detector=SimpleNamespace(stop=AsyncMock(side_effect=RuntimeError("stop err"))),
        _equalizer_manager=SimpleNamespace(clear_ephemeral_override=AsyncMock()),
        _ensure_token=AsyncMock(return_value="tok"),
    )
    mgr = SoundtrackManager(plugin)
    mgr._active_game_app_id = 100
    mgr._playback_altered = False

    monkeypatch.setattr(st_mod.decky, "emit", fake_emit)
    asyncio.run(mgr._run_exit(100))
    assert fader._game_override is None
    assert "game" not in fader._duck_reasons
    assert "overlay" not in fader._duck_reasons
    assert mgr._active_game_app_id is None


def test_soundtrack_clear_active_eq_preview_error():
    eq_mgr = SimpleNamespace(_preview_active=True, clear_preview=AsyncMock(side_effect=RuntimeError("preview fail")))
    plugin = SimpleNamespace(_equalizer_manager=eq_mgr)
    asyncio.run(st_mod.clear_active_eq_preview_rpc(plugin))
    eq_mgr.clear_preview.assert_awaited_once()


def test_soundtrack_save_and_delete_rpc_refresh_active():
    mgr = SimpleNamespace(
        _active_game_app_id=42,
        save_profile=lambda _aid, _p: {"ok": True},
        delete_profile=lambda _aid: {"ok": True},
        refresh_active_overrides=AsyncMock(),
    )
    plugin = SimpleNamespace(
        _get_soundtrack_manager=lambda: mgr,
        _clear_active_eq_preview=AsyncMock(),
    )
    res_save = asyncio.run(st_mod.save_game_soundtrack_profile_rpc(plugin, 42, {}))
    assert res_save["ok"] is True
    assert mgr.refresh_active_overrides.await_count == 1

    res_del = asyncio.run(st_mod.delete_game_soundtrack_profile_rpc(plugin, 42))
    assert res_del["ok"] is True
    assert mgr.refresh_active_overrides.await_count == 2


# ---------------------------------------------------------------------------
# safe_mode.py
# ---------------------------------------------------------------------------


def test_safe_mode_helpers_and_fallbacks(tmp_path: Path):
    # _get_feature_registry with None
    assert sm_mod._get_feature_registry(None) is None

    # _get_settings via _ctx.settings
    ctx_settings = {"a": 1}
    ctx = SimpleNamespace(settings=ctx_settings, persist_settings=lambda: None)
    plugin_ctx = SimpleNamespace(_ctx=ctx)
    assert sm_mod._get_settings(plugin_ctx) is ctx_settings
    assert sm_mod._get_settings(SimpleNamespace()) == {}

    # _read_enabled_map edge cases
    assert sm_mod._read_enabled_map(None) == {}
    assert sm_mod._read_enabled_map(SimpleNamespace()) == {}
    bad_reg = SimpleNamespace(get_statuses=lambda: (_ for _ in ()).throw(RuntimeError("boom")))
    assert sm_mod._read_enabled_map(bad_reg) == {}
    non_list_reg = SimpleNamespace(get_statuses=lambda: "not-a-list")
    assert sm_mod._read_enabled_map(non_list_reg) == {}

    # _build_kill_switch_snapshot with non-dict and non-bool values
    snap = sm_mod._build_kill_switch_snapshot({"feature_kill_switches": {"equalizer": "yes"}})
    assert snap["equalizer"] is True
    snap2 = sm_mod._build_kill_switch_snapshot({})
    assert all(v is True for v in snap2.values())

    # _extract_snapshot
    assert sm_mod._extract_snapshot({}) is None
    assert sm_mod._extract_snapshot({"safe_mode_snapshot": "bad"}) is None

    # _resolve_settings_path & _resolve_log_path
    p_with_path = SimpleNamespace(_settings_path="/tmp/custom_settings.json")
    assert sm_mod._resolve_settings_path(p_with_path, None) == "/tmp/custom_settings.json"
    assert sm_mod._resolve_settings_path(None, "/x/y.json") == "/x/y.json"
    assert sm_mod._resolve_log_path(None, str(tmp_path)).endswith("deckify.log")

    # _read_log_tail with symlink and max_lines=0
    assert sm_mod._read_log_tail("", 10) == []
    assert sm_mod._read_log_tail(str(tmp_path / "x.log"), 0) == []
    real_log = tmp_path / "real.log"
    real_log.write_text("line1\n")
    link_log = tmp_path / "link.log"
    link_log.symlink_to(real_log)
    assert sm_mod._read_log_tail(str(link_log), 10) == []


def test_safe_mode_check_feature_registry_error():
    bad_reg = SimpleNamespace(get_statuses=lambda: (_ for _ in ()).throw(RuntimeError("reg fail")))
    check, failing = sm_mod._check_feature_registry(bad_reg)
    assert check["ok"] is False
    assert check["status"] == "fail"
    assert failing == []


def test_safe_mode_check_error_log_empty(tmp_path: Path):
    check, hits = sm_mod._check_error_log(50, None, str(tmp_path))
    assert check["ok"] is True
    assert hits == []


def test_safe_mode_persist_settings_via_ctx():
    called = {"n": 0}
    ctx = SimpleNamespace(persist_settings=lambda: called.__setitem__("n", called["n"] + 1))
    plugin = SimpleNamespace(_ctx=ctx)
    sm_mod._persist_settings(plugin)
    assert called["n"] == 1
    sm_mod._persist_settings(None)
    assert called["n"] == 1


# ---------------------------------------------------------------------------
# flatpak_installer.py
# ---------------------------------------------------------------------------


def test_flatpak_installer_spawn_and_drain_trailing_and_cancel(monkeypatch):
    installer = FlatpakInstaller()

    class _FakeStdout:
        def __init__(self, chunks):
            self._chunks = list(chunks)

        async def read(self, _n):
            return self._chunks.pop(0) if self._chunks else b""

    fake_proc = SimpleNamespace(
        stdout=_FakeStdout([b"Installing 50%\n", b"trailing line"]),
        returncode=None,
        pid=1,
        wait=AsyncMock(return_value=0),
        terminate=lambda: None,
        kill=lambda: None,
    )
    installer = FlatpakInstaller(subprocess_exec=AsyncMock(return_value=fake_proc))
    handled: list[str] = []

    async def fake_handle(line):
        handled.append(line)

    monkeypatch.setattr(installer, "_handle_progress_line", fake_handle)

    rc, last_line = asyncio.run(installer._spawn_and_drain(["flatpak"], {}, parse_progress=True))
    assert rc == 0
    assert last_line == "trailing line"
    assert "Installing 50%" in handled
    assert "trailing line" in handled


def test_flatpak_installer_terminate_proc_group_timeout_then_kill():
    waits = {"n": 0}

    async def fake_wait():
        waits["n"] += 1
        if waits["n"] == 1:
            raise TimeoutError("still alive")
        return 0

    killed = {"n": 0}
    terminated = {"n": 0}
    proc = SimpleNamespace(
        returncode=None,
        pid=1,
        terminate=lambda: terminated.__setitem__("n", terminated["n"] + 1),
        kill=lambda: killed.__setitem__("n", killed["n"] + 1),
        wait=fake_wait,
    )
    asyncio.run(FlatpakInstaller._terminate_proc_group(proc))
    assert terminated["n"] == 1
    assert killed["n"] == 1


def test_flatpak_installer_run_install_error_and_oserror(monkeypatch):
    installer = FlatpakInstaller()
    emitted: list[str] = []

    async def fake_emit_terminal(state, error=None):
        emitted.append(f"{state}:{error}")

    monkeypatch.setattr(installer, "_emit", AsyncMock())
    monkeypatch.setattr(installer, "_emit_terminal", fake_emit_terminal)
    monkeypatch.setattr(fp_mod, "check_flathub_remote", lambda run_cmd=None: False)
    monkeypatch.setattr(fp_mod, "build_flathub_remote_add_cmd", lambda: (["flatpak"], {}))
    monkeypatch.setattr(installer, "_spawn_and_drain", AsyncMock(return_value=(1, "remote add failed")))

    asyncio.run(installer._run_install())
    assert emitted == ["error:remote add failed"]

    # OSError path sets _flatpak_available = False
    emitted.clear()
    monkeypatch.setattr(installer, "_spawn_and_drain", AsyncMock(side_effect=OSError("no flatpak")))
    asyncio.run(installer._run_install())
    assert installer._flatpak_available is False
    assert emitted == ["error:no flatpak"]


def test_flatpak_installer_cancel_install_when_not_running():
    installer = FlatpakInstaller()
    res = asyncio.run(installer.cancel_install())
    assert res["ok"] is False
    assert res["reason"] == "not_running"
