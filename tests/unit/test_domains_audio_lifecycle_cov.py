"""Focused branch & line coverage tests for py_modules.domains.audio.lifecycle."""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.domains.audio import lifecycle as lc


class _FakeProc:
    def __init__(self, pid: int = 5555, rc: int | None = None) -> None:
        self.pid = pid
        self._rc = rc
        self.returncode = rc
        self.terminated = False
        self.killed = False

    def poll(self) -> int | None:
        return self._rc

    def terminate(self) -> None:
        self.terminated = True

    def kill(self) -> None:
        self.killed = True
        self._rc = -9

    def wait(self, timeout: float | None = None) -> int:
        if self._rc is None:
            raise TimeoutError("timeout")
        return self._rc


class _FakePlugin:
    def __init__(self, settings: dict | None = None) -> None:
        self._settings = settings or {}
        self._process = None
        self._spotify_client_process = None
        self._kwin_process = None
        self._virtual_display = None
        self._last_event = None
        self._pa_volume_boosted = False
        self._crash_timestamps: list[float] = []
        self._stable_start = 0.0
        self._stop_monitor = AsyncMock()
        self._kill_librespot = AsyncMock()
        self._kill_spotify_client = AsyncMock()
        self._kill_stale_librespot = MagicMock()
        self._configure_pipewire_clock = AsyncMock()
        self._write_pid = MagicMock()
        self._clear_pid = MagicMock()
        self._start_monitor = MagicMock()
        self._write_spotify_client_prefs = MagicMock()
        self._boost_pa_volume = AsyncMock()
        self._sync_native_spotify_folders = AsyncMock()
        self._sync_spotify_client_quality_cdp = AsyncMock()
        self._refresh_audio_stream_info = AsyncMock()
        self.start_librespot = AsyncMock(return_value={"ok": True})
        self.start_spotify_client = AsyncMock(return_value={"ok": True})


def test_prepare_private_dirs_and_write_spotify_prefs(tmp_path: Path, monkeypatch) -> None:
    d = tmp_path / "priv"
    out = lc._prepare_private_deck_dir(str(d))
    assert os.path.isdir(out)

    # Not a real directory (file exists at path; bypass makedirs to exercise isdir guard)
    f = tmp_path / "notadir"
    f.write_text("x", encoding="utf-8")
    monkeypatch.setattr(os, "makedirs", lambda *_a, **_kw: None)
    with pytest.raises(RuntimeError, match="not a real directory"):
        lc._prepare_private_deck_dir(str(f))
    monkeypatch.undo()

    # Onevent socket dir without parent raises
    with pytest.raises(RuntimeError):
        lc._prepare_onevent_socket_dir("bare.sock")

    # Valid onevent socket dir with existing socket file
    sock_dir = tmp_path / "sockdir"
    sock_dir.mkdir()
    sock = sock_dir / "onevent.sock"
    sock.write_text("", encoding="utf-8")
    assert lc._prepare_onevent_socket_dir(str(sock)) == str(sock_dir)

    # Cache dir
    cache_dir = tmp_path / "cache"
    assert lc._prepare_librespot_cache_dir(str(cache_dir)) == str(cache_dir)

    # _write_spotify_client_prefs writes top-level and Users/<sub>/prefs
    cfg = tmp_path / "spotify_cfg"
    user_sub = cfg / "Users" / "user1"
    user_sub.mkdir(parents=True)
    (cfg / "prefs").write_text("audio.bitrate=2\n", encoding="utf-8")
    monkeypatch.setattr(lc, "SPOTIFY_CLIENT_CONFIG_DIR", str(cfg))
    plugin = _FakePlugin({"audio_quality": "320", "gapless": True, "normalisation": False, "crossfade_seconds": 3})
    lc._write_spotify_client_prefs(plugin)
    assert (cfg / "prefs").exists()
    assert (user_sub / "prefs").exists()


@pytest.mark.asyncio
async def test_sync_spotify_client_quality_and_crossfade_cdp(monkeypatch) -> None:
    plugin = _FakePlugin()
    # No process -> returns early without calling _exec
    called = []

    async def fake_exec(*_a, **_kw):
        called.append(True)
        return True

    monkeypatch.setattr(lc, "_exec", fake_exec)
    await lc._sync_spotify_client_quality_cdp(plugin, "lossless")
    await lc._sync_spotify_client_crossfade_cdp(plugin, 5)
    assert called == []

    # Active process -> evaluates CDP expression; exceptions swallowed
    plugin._spotify_client_process = _FakeProc(rc=None)
    await lc._sync_spotify_client_quality_cdp(plugin, "lossless")
    await lc._sync_spotify_client_crossfade_cdp(plugin, 5)
    assert len(called) == 2

    async def boom_exec(*_a, **_kw):
        raise RuntimeError("cdp fail")

    monkeypatch.setattr(lc, "_exec", boom_exec)
    await lc._sync_spotify_client_quality_cdp(plugin, "160")
    await lc._sync_spotify_client_crossfade_cdp(plugin, 0)
    assert len(called) == 2


@pytest.mark.asyncio
async def test_start_spotify_client_success_and_error(monkeypatch) -> None:
    emit = AsyncMock()
    monkeypatch.setattr(lc.decky, "emit", emit)

    plugin = _FakePlugin({"audio_quality": "lossless", "bit_perfect_clock": True})
    # Already running shortcut
    plugin._spotify_client_process = _FakeProc(rc=None)
    res_running = await lc.start_spotify_client(plugin)
    assert res_running["ok"] is True
    assert res_running["message"] == "already running"

    # Spawn failure path
    plugin._spotify_client_process = None
    monkeypatch.setattr(
        lc, "_build_deck_command", lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("no flatpak"))
    )
    res_fail = await lc.start_spotify_client(plugin)
    assert res_fail["ok"] is False
    plugin._kill_spotify_client.assert_awaited()

    # Success path with new X11 socket appearing
    glob_calls = [0]

    def fake_glob(_pat: str) -> list[str]:
        glob_calls[0] += 1
        return [] if glob_calls[0] == 1 else ["/tmp/.X11-unix/X7"]

    fake_sleep = AsyncMock()
    monkeypatch.setattr(lc.glob, "glob", fake_glob)
    monkeypatch.setattr(lc.asyncio, "sleep", fake_sleep)
    monkeypatch.setattr(lc, "_build_deck_command", lambda cmd, extra_env=None: (list(cmd), dict(extra_env or {})))
    monkeypatch.setattr(lc.subprocess, "Popen", lambda *_a, **_kw: _FakeProc(pid=8888, rc=None))
    monkeypatch.setattr(lc, "_exec", AsyncMock(return_value={"ok": False, "error": "timeout"}))

    res_ok = await lc.start_spotify_client(plugin)
    assert res_ok["ok"] is True
    assert res_ok["pid"] == 8888
    assert plugin._virtual_display == ":7"


@pytest.mark.asyncio
async def test_start_librespot_privilege_and_popen_failures(tmp_path: Path, monkeypatch) -> None:
    bin_path = tmp_path / "librespot"
    bin_path.write_text("#!/bin/sh\n", encoding="utf-8")
    monkeypatch.setattr(lc, "LIBRESPOT_BIN", str(bin_path))
    monkeypatch.setattr(lc, "CACHE_DIR", str(tmp_path / "cache"))
    monkeypatch.setattr(lc, "ONEVENT_SOCK_FILE", str(tmp_path / "sock" / "onevent.sock"))
    monkeypatch.setattr(lc.decky, "emit", AsyncMock())

    # Redirects to start_spotify_client when configured
    p_sp = _FakePlugin({"audio_backend": "spotify_client"})
    assert (await lc.start_librespot(p_sp))["ok"] is True
    p_sp.start_spotify_client.assert_awaited_once()

    # Privilege drop failure refuses to start
    plugin = _FakePlugin({"audio_backend": "librespot", "audio_quality": "invalid", "autoplay": False})
    monkeypatch.setattr(
        lc, "_build_deck_command", lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("drop failed"))
    )
    res_priv = await lc.start_librespot(plugin)
    assert res_priv["ok"] is False
    assert "privilege drop" in res_priv["error"].lower()

    # Popen failure
    monkeypatch.setattr(lc, "_build_deck_command", lambda cmd, extra_env=None: (list(cmd), dict(extra_env or {})))
    monkeypatch.setattr(lc.subprocess, "Popen", lambda *_a, **_kw: (_ for _ in ()).throw(OSError("spawn err")))
    res_popen = await lc.start_librespot(plugin)
    assert res_popen["ok"] is False
    assert "spawn err" in res_popen["error"]


@pytest.mark.asyncio
async def test_kill_spotify_client_and_librespot_sigkill(monkeypatch) -> None:
    plugin = _FakePlugin()
    sp = _FakeProc(pid=101, rc=None)
    kw = _FakeProc(pid=102, rc=None)
    plugin._spotify_client_process = sp
    plugin._kwin_process = kw
    monkeypatch.setattr(lc, "_build_deck_command", lambda cmd, extra_env=None: (list(cmd), {}))
    monkeypatch.setattr(lc, "_exec", AsyncMock(side_effect=RuntimeError("flatpak kill err")))
    monkeypatch.setattr(lc, "_wait_proc_nonblocking", AsyncMock(side_effect=TimeoutError("hung")))

    await lc._kill_spotify_client(plugin)
    assert sp.terminated is True and sp.killed is True
    assert kw.terminated is True and kw.killed is True

    # _kill_librespot when already exited
    done_proc = _FakeProc(pid=201, rc=0)
    plugin._process = done_proc
    await lc._kill_librespot(plugin)
    plugin._clear_pid.assert_called_once()

    # _kill_librespot when terminate raises ProcessLookupError
    pl_proc = _FakeProc(pid=202, rc=None)
    pl_proc.terminate = MagicMock(side_effect=ProcessLookupError())
    plugin._process = pl_proc
    await lc._kill_librespot(plugin)
    assert plugin._clear_pid.call_count == 2

    # _kill_librespot timeout -> SIGKILL
    hung = _FakeProc(pid=203, rc=None)
    plugin._process = hung
    await lc._kill_librespot(plugin)
    assert hung.terminated is True and hung.killed is True


def test_write_and_clear_pid_and_kill_stale_invalid(tmp_path: Path, monkeypatch) -> None:
    pid_file = tmp_path / "sub" / "librespot.pid"
    monkeypatch.setattr(lc, "LIBRESPOT_PID_FILE", str(pid_file))

    # Invalid PIDs ignored
    lc._write_pid(1)
    lc._write_pid(True)
    assert not pid_file.exists()

    lc._write_pid(12345)
    assert pid_file.read_text(encoding="utf-8") == "12345"

    plugin = _FakePlugin()
    # Non-verified PID refused
    monkeypatch.setattr(lc, "_is_verified_librespot_pid", lambda _pid: False)
    lc._kill_stale_librespot(plugin)
    plugin._clear_pid.assert_called_once()

    # Corrupt PID file ignored
    pid_file.write_text("not-an-int", encoding="utf-8")
    lc._kill_stale_librespot(plugin)
    assert plugin._clear_pid.call_count == 1

    lc._clear_pid()
    assert not pid_file.exists()


@pytest.mark.asyncio
async def test_monitor_process_crash_max_and_restart_failure(monkeypatch) -> None:
    emit = AsyncMock()
    monkeypatch.setattr(lc.decky, "emit", emit)
    monkeypatch.setattr(lc.asyncio, "sleep", AsyncMock())

    # Max auto-restart limit reached
    plugin = _FakePlugin({"audio_backend": "librespot"})
    plugin._process = _FakeProc(pid=301, rc=1)
    now = lc.time.monotonic()
    plugin._crash_timestamps = [now, now, now, now, now]
    await lc._monitor_process(plugin)
    assert any("limit reached" in str(call) for call in emit.call_args_list)

    # Auto-restart fails -> emits failure and breaks
    emit.reset_mock()
    plugin2 = _FakePlugin({"audio_backend": "spotify_client"})
    plugin2._spotify_client_process = _FakeProc(pid=302, rc=2)
    plugin2.start_spotify_client = AsyncMock(return_value={"ok": False, "error": "boom"})
    await lc._monitor_process(plugin2)
    assert any("boom" in str(call) for call in emit.call_args_list)

    # Healthy spotify_client without folder tree syncs folders and quality before cancel
    plugin3 = _FakePlugin({"audio_backend": "spotify_client", "audio_quality": "320"})
    plugin3._spotify_client_process = _FakeProc(pid=303, rc=None)
    monkeypatch.setattr(lc.asyncio, "sleep", AsyncMock(side_effect=asyncio.CancelledError()))
    await lc._monitor_process(plugin3)
    plugin3._sync_native_spotify_folders.assert_awaited_once()
    plugin3._sync_spotify_client_quality_cdp.assert_awaited_once()


@pytest.mark.asyncio
async def test_monitor_process_suppresses_false_exit_on_stop_or_backend_switch(monkeypatch) -> None:
    emit = AsyncMock()
    err_log = MagicMock()
    monkeypatch.setattr(lc.decky, "emit", emit)
    monkeypatch.setattr(lc.decky, "logger", MagicMock(error=err_log))
    monkeypatch.setattr(lc.asyncio, "sleep", AsyncMock(side_effect=asyncio.CancelledError()))

    # Intentional stop suppresses "exited unexpectedly"
    p_stop = _FakePlugin({"audio_backend": "librespot"})
    p_stop._stopping = True
    p_stop._process = _FakeProc(pid=401, rc=1)
    await lc._monitor_process(p_stop)
    err_log.assert_not_called()
    emit.assert_not_awaited()

    # Backend switch mid-poll suppresses "exited unexpectedly"
    class _SwitchingProc(_FakeProc):
        def __init__(self, plugin: _FakePlugin, pid: int, rc: int) -> None:
            super().__init__(pid=pid, rc=rc)
            self._plugin = plugin

        def poll(self) -> int | None:
            self._plugin._settings["audio_backend"] = "spotify_client"
            self._plugin._process = None
            return self._rc

    p_sw = _FakePlugin({"audio_backend": "librespot"})
    p_sw._stopping = False
    p_sw._process = _SwitchingProc(p_sw, pid=402, rc=1)
    await lc._monitor_process(p_sw)
    err_log.assert_not_called()
    emit.assert_not_awaited()

    # stop_spotify_client and stop_librespot reset _stopping in finally
    p_sc = _FakePlugin({"audio_backend": "spotify_client"})
    await lc.stop_spotify_client(p_sc)
    assert p_sc._stopping is False
    await lc.stop_librespot(p_sc)
    assert p_sc._stopping is False


def test_kill_stale_kwin_spotify_only_targets_virtual_spotify_socket(monkeypatch, tmp_path) -> None:
    import io

    fake_cmdlines = {
        "1": b"/sbin/init\x00",
        "100": b"/usr/bin/kwin_wayland\x00--xwayland\x00",  # real desktop session
        "200": b"/usr/bin/kwin_wayland\x00--virtual\x00--xwayland\x00--socket\x00wayland-spotify\x00",
        "300": b"/usr/bin/python3\x00--virtual\x00wayland-spotify\x00",  # wrong binary
    }
    killed = []
    monkeypatch.setattr(lc.os.path, "isdir", lambda p: p == "/proc")
    monkeypatch.setattr(lc.os, "listdir", lambda p: list(fake_cmdlines.keys()))
    monkeypatch.setattr(lc.os, "getpid", lambda: 999)
    monkeypatch.setattr(lc.os, "kill", lambda pid, sig: killed.append((pid, sig)))
    monkeypatch.setattr(lc.time, "sleep", lambda _s: None)

    orig_open = open

    def _fake_open(path, mode="r", *args, **kwargs):
        s = str(path).replace("\\", "/")
        if s.startswith("/proc/") and s.endswith("/cmdline"):
            pid_str = s.split("/")[2]
            if pid_str in fake_cmdlines:
                return io.BytesIO(fake_cmdlines[pid_str])
            raise FileNotFoundError(s)
        return orig_open(path, mode, *args, **kwargs)

    monkeypatch.setattr("builtins.open", _fake_open)

    count = lc._kill_stale_kwin_spotify()
    assert count == 1
    assert killed == [(200, 15)]
