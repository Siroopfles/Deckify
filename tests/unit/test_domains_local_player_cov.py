"""Focused branch & line coverage tests for py_modules.domains.playback.local_player."""

from __future__ import annotations

import json
import os
import socket
import tempfile
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.domains.playback import local_player as lp


class _FakeProc:
    def __init__(self, pid: int = 4242, rc: int | None = None) -> None:
        self.pid = pid
        self._rc = rc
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
        if not self.killed:
            raise TimeoutError("still running")
        return -9


def test_allowed_roots_from_settings_and_invalid_entries(monkeypatch) -> None:
    plugin = MagicMock()
    plugin._settings = {
        "local_music_dirs": [123, "/etc/passwd", "/home/deck/Music/Extra"],
    }
    monkeypatch.setattr(
        lp,
        "resolve_allowed_user_dir",
        lambda raw, must_exist=False: (_ for _ in ()).throw(ValueError("bad"))
        if raw == "/etc/passwd"
        else Path(raw),
    )
    mgr = lp.LocalPlayerManager(plugin)
    roots = mgr._allowed_roots()
    assert os.path.normpath("/home/deck/Music/Extra") in roots
    assert os.path.normpath("/etc/passwd") not in roots


def test_decoder_binary_and_validate_path_edge_cases(tmp_path: Path, monkeypatch) -> None:
    assert lp._decoder_binary("not-a-decoder") is None
    assert lp.detect_decoder(lambda _n: None) is None

    music = tmp_path / "music"
    music.mkdir()
    song = music / "track.mp3"
    song.write_bytes(b"ID3")

    assert lp.validate_local_audio_path(None, [str(music)]) is None
    assert lp.validate_local_audio_path("https://example.com/a.mp3", [str(music)]) is None
    assert lp.validate_local_audio_path(str(music / "missing.mp3"), [str(music)]) is None
    # On POSIX paths without drive-letter colon prefix, valid audio file returns canonical path.
    if os.name == "nt":
        import re as _re

        monkeypatch.setattr(lp, "_SCHEME_RE", _re.compile(r"^[A-Za-z][A-Za-z0-9+.-]+:"))
    assert lp.validate_local_audio_path(str(song), [str(music)]) == os.path.realpath(str(song))
    assert lp.validate_local_audio_path(str(music / "missing.mp3"), [str(music)]) is None


def test_terminate_proc_kills_on_wait_timeout_and_removes_ipc(tmp_path: Path) -> None:
    mgr = lp.LocalPlayerManager(runtime_dir=str(tmp_path))
    ipc_dir = mgr._make_ipc_dir()
    sock_file = os.path.join(ipc_dir, "mpv.sock")
    Path(sock_file).write_text("", encoding="utf-8")
    mgr._ipc_socket_path = sock_file
    proc = _FakeProc()
    mgr._proc = proc
    mgr._terminate_proc()
    assert proc.terminated is True
    assert proc.killed is True
    assert not os.path.exists(sock_file)
    assert not os.path.exists(ipc_dir)


def test_send_mpv_ipc_no_socket_and_oserror(tmp_path: Path, monkeypatch) -> None:
    mgr = lp.LocalPlayerManager(runtime_dir=str(tmp_path))
    assert mgr._send_mpv_ipc(["get_property", "time-pos"]) is None

    sock_path = tmp_path / "mpv.sock"
    sock_path.write_text("", encoding="utf-8")
    mgr._ipc_socket_path = str(sock_path)
    if not hasattr(socket, "AF_UNIX"):
        monkeypatch.setattr(socket, "AF_UNIX", 1, raising=False)

    fake_sock = MagicMock()
    fake_sock.connect.side_effect = OSError("refused")
    monkeypatch.setattr(socket, "socket", lambda *_a, **_kw: fake_sock)
    assert mgr._send_mpv_ipc(["get_property", "time-pos"]) is None
    fake_sock.close.assert_called_once()


def test_send_mpv_ipc_skips_async_events_and_matches_request_id(tmp_path: Path, monkeypatch) -> None:
    mgr = lp.LocalPlayerManager(runtime_dir=str(tmp_path))
    sock_path = tmp_path / "mpv.sock"
    sock_path.write_text("", encoding="utf-8")
    mgr._ipc_socket_path = str(sock_path)
    if not hasattr(socket, "AF_UNIX"):
        monkeypatch.setattr(socket, "AF_UNIX", 1, raising=False)

    lines = (
        "not-json\n"
        + json.dumps({"event": "playback-restart"})
        + "\n"
        + json.dumps({"request_id": 1, "data": 42.5, "error": "success"})
        + "\n"
    ).encode("utf-8")

    fake_sock = MagicMock()
    fake_sock.recv.side_effect = [lines, b""]
    monkeypatch.setattr(socket, "socket", lambda *_a, **_kw: fake_sock)
    resp = mgr._send_mpv_ipc(["get_property", "time-pos"], timeout=0.5)
    assert resp is not None
    assert resp["data"] == 42.5


def test_get_position_ms_queries_mpv_ipc_and_updates_duration(tmp_path: Path, monkeypatch) -> None:
    mgr = lp.LocalPlayerManager(runtime_dir=str(tmp_path))
    mgr.decoder = "mpv"
    mgr.is_active = True
    mgr._ipc_socket_path = str(tmp_path / "mpv.sock")
    mgr.current_track = {"duration_ms": 0}
    monkeypatch.setattr(
        mgr,
        "_send_mpv_ipc",
        lambda cmd: {"data": 12.3} if cmd[1] == "time-pos" else {"data": 180.5},
    )
    assert mgr.get_position_ms() == 12300
    assert mgr.duration_ms == 180500
    assert mgr.current_track["duration_ms"] == 180500


@pytest.mark.asyncio
async def test_play_file_privilege_drop_and_spawn_errors(tmp_path: Path, monkeypatch) -> None:
    music = tmp_path / "music"
    music.mkdir()
    song = music / "a.mp3"
    song.write_bytes(b"ID3")

    monkeypatch.setattr(lp, "detect_decoder", lambda _w=None: "mpv")
    monkeypatch.setattr(lp, "validate_local_audio_path", lambda p, _roots: p)
    monkeypatch.setattr(lp, "decky", MagicMock(emit=AsyncMock(), logger=MagicMock()))

    # Privilege drop error
    mgr = lp.LocalPlayerManager(runtime_dir=str(tmp_path), allowed_roots=[str(music)])
    monkeypatch.setattr(
        lp, "_build_deck_command", lambda _argv: (_ for _ in ()).throw(RuntimeError("no runuser"))
    )
    res_priv = await mgr.play_file(str(song))
    assert res_priv["ok"] is False
    assert "privilege" in res_priv["error"].lower()

    # Spawn exception
    monkeypatch.setattr(lp, "_build_deck_command", lambda argv: (list(argv), {"PATH": "/usr/bin"}))
    mgr_spawn = lp.LocalPlayerManager(
        runtime_dir=str(tmp_path),
        allowed_roots=[str(music)],
        popen_fn=lambda *_a, **_kw: (_ for _ in ()).throw(OSError("exec failed")),
    )
    res_spawn = await mgr_spawn.play_file(str(song))
    assert res_spawn["ok"] is False
    assert "exec failed" in res_spawn["error"]

    # Immediate non-zero exit
    mgr_exit = lp.LocalPlayerManager(
        runtime_dir=str(tmp_path),
        allowed_roots=[str(music)],
        popen_fn=lambda *_a, **_kw: _FakeProc(pid=1234, rc=1),
    )
    res_exit = await mgr_exit.play_file(str(song))
    assert res_exit["ok"] is False


@pytest.mark.asyncio
async def test_queue_navigation_next_prev_eof_and_bookmark_fallback(tmp_path: Path, monkeypatch) -> None:
    music = tmp_path / "music"
    music.mkdir()
    s1 = music / "1.mp3"
    s2 = music / "2.mp3"
    s1.write_bytes(b"ID3")
    s2.write_bytes(b"ID3")

    plugin = MagicMock()
    plugin._settings = {}
    plugin._storage = None
    plugin._shuffle_state = False
    plugin._repeat_state = "off"
    plugin._mpris_bridge = MagicMock(sync_from_plugin=AsyncMock(), notify_seeked=AsyncMock())
    plugin._local_player = None

    mgr = lp.LocalPlayerManager(plugin, runtime_dir=str(tmp_path), allowed_roots=[str(music)])
    monkeypatch.setattr(lp, "decky", MagicMock(emit=AsyncMock(), logger=MagicMock()))
    monkeypatch.setattr(mgr, "play_file", AsyncMock(return_value={"ok": True}))

    # Empty queue navigation
    assert (await mgr.next_track())["ok"] is False
    assert (await mgr.previous_track())["ok"] is False

    # End of queue repeat off vs context
    mgr.queue_paths = [str(s1), str(s2)]
    mgr.queue_index = 1
    assert (await mgr.next_track())["ok"] is False
    plugin._repeat_state = "context"
    assert (await mgr.next_track())["ok"] is True
    assert mgr.queue_index == 0

    # Previous track wraps with repeat=context
    mgr.position_ms = 0
    assert (await mgr.previous_track())["ok"] is True
    assert mgr.queue_index == 1

    # Previous track >3s without seek restarts via play_file
    mgr.position_ms = 5000
    mgr.can_seek = False
    assert (await mgr.previous_track())["ok"] is True

    # Pause inactive / resume without track / bookmark with fallback storage error
    assert (await mgr.pause())["is_playing"] is False
    assert (await mgr.resume())["ok"] is False

    mgr.is_active = True
    mgr.is_playing = True
    mgr.current_track = {"path": str(s1), "title": "One", "artist": "A"}
    bad_store = MagicMock()
    bad_store.save_session_bookmark.side_effect = RuntimeError("db err")
    monkeypatch.setattr(lp, "get_active_storage", lambda: bad_store)
    res_bm = await mgr.save_suspend_bookmark()
    assert res_bm["ok"] is True
    assert res_bm["saved"] is True
    bad_store.save_session_bookmark.assert_called_once()


def test_get_local_player_and_state_snapshot() -> None:
    assert lp.get_local_player(None) is None
    with tempfile.TemporaryDirectory() as tmp:
        mgr = lp.LocalPlayerManager(runtime_dir=tmp)
        holder = MagicMock()
        holder.get_service = MagicMock(return_value=mgr)
        assert lp.get_local_player(holder) is mgr
        state = mgr.get_state()
        assert state["is_active"] is False
        assert state["pid"] is None
