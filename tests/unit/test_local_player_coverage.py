"""Targeted unit tests covering LocalPlayerManager lifecycle, queue, IPC, and error paths."""

from __future__ import annotations

import json
import os
import signal
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.domains.playback import local_player as lp


class _FakeProc:
    def __init__(self, pid: int = 4242, poll_result: int | None = None) -> None:
        self.pid = pid
        self._poll = poll_result
        self.terminated = False
        self.killed = False

    def poll(self) -> int | None:
        return self._poll

    def terminate(self) -> None:
        self.terminated = True
        self._poll = 0

    def wait(self, timeout: float | None = None) -> int:
        self._poll = 0 if self._poll is None else self._poll
        return self._poll

    def kill(self) -> None:
        self.killed = True
        self._poll = -9


class _FakePlugin:
    def __init__(self) -> None:
        self._settings = {"audio_backend": "librespot", "local_music_dirs": []}
        self._poll_play_state = None
        self._poll_progress_ms = 0
        self._poll_duration_ms = 0
        self._poll_updated_at = 0.0
        self._poll_track_id = None
        self._track_meta = {}
        self._is_liked = False
        self._last_event = None
        self._shuffle_state = False
        self._repeat_state = "off"
        self._mpris_bridge = SimpleNamespace(
            sync_from_plugin=AsyncMock(),
            notify_seeked=AsyncMock(),
        )
        self._storage = SimpleNamespace(save_session_bookmark=MagicMock())


def _make_audio_file(root: Path, name: str = "song.mp3") -> str:
    p = root / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b"FAKEAUDIO")
    return str(p)


def _which(target: str):
    return lambda name: os.path.join("/usr/bin", name) if name == target else None


def test_decoder_detection_and_labels() -> None:
    def which_bad(name: str) -> str | None:
        return "/tmp/evil/mpv" if name == "mpv" else None

    assert lp.detect_decoder(which_fn=_which("ffplay")) == "ffplay"
    assert lp.detect_decoder(which_fn=which_bad) is None
    assert lp.detect_decoder(which_fn=lambda _n: None) is None
    assert lp.validate_local_audio_path("", []) is None
    assert lp.validate_local_audio_path(123, []) is None
    assert lp.validate_local_audio_path("https://example.com/a.mp3", []) is None
    assert lp.validate_local_audio_path("relative/song.mp3", []) is None
    assert lp.validate_local_audio_path("/tmp/bad\x00.mp3", ["/tmp"]) is None
    assert lp.validate_local_audio_path("/tmp/song.txt", ["/tmp"]) is None
    assert isinstance(lp.default_music_roots(), list)
    assert len(lp.default_music_roots()) == 2


def test_get_local_player_resolution_paths() -> None:
    mgr = lp.LocalPlayerManager()
    assert lp.get_local_player(None) is None
    assert lp.get_local_player(SimpleNamespace()) is None

    via_svc = SimpleNamespace(get_service=lambda name: mgr if name == "local_player" else None)
    assert lp.get_local_player(via_svc) is mgr

    ctx = SimpleNamespace(get_service=lambda name: mgr if name == "local_player" else None)
    via_ctx = SimpleNamespace(_ctx=ctx)
    assert lp.get_local_player(via_ctx) is mgr

    via_attr = SimpleNamespace(_local_player=mgr)
    assert lp.get_local_player(via_attr) is mgr


def test_validate_audio_path_rejects_outside_and_directory() -> None:
    import re

    scheme_re = re.compile(r"^(?:[A-Za-z][A-Za-z0-9+.-]{1,}:)") if os.name == "nt" else lp._SCHEME_RE
    with (
        tempfile.TemporaryDirectory() as tmp,
        patch.object(lp, "_SCHEME_RE", scheme_re),  # -- Windows drive letter C:\
    ):
        root = Path(tmp) / "music"
        other = Path(tmp) / "other"
        inside = _make_audio_file(root, "a.flac")
        outside = _make_audio_file(other, "b.flac")
        dir_as_mp3 = root / "folder.mp3"
        dir_as_mp3.mkdir(parents=True, exist_ok=True)
        missing = str(root / "missing.mp3")

        assert lp.validate_local_audio_path(inside, [str(root)]) == os.path.realpath(inside)
        assert lp.validate_local_audio_path(outside, [str(root)]) is None
        assert lp.validate_local_audio_path(str(dir_as_mp3), [str(root)]) is None
        assert lp.validate_local_audio_path(missing, [str(root)]) is None


@pytest.mark.asyncio
async def test_play_file_mpv_lifecycle_seek_pause_resume_stop() -> None:
    import re

    scheme_re = re.compile(r"^(?:[A-Za-z][A-Za-z0-9+.-]{1,}:)") if os.name == "nt" else lp._SCHEME_RE
    with (
        tempfile.TemporaryDirectory() as tmp,
        patch.object(lp, "_SCHEME_RE", scheme_re),  # -- Windows drive letter C:\
    ):
        root = Path(tmp) / "music"
        rt = Path(tmp) / "rt"
        song1 = _make_audio_file(root, "Artist/Album/track1.mp3")
        song2 = _make_audio_file(root, "track2.mp3")
        now = [100.0]
        procs: list[_FakeProc] = []

        def fake_popen(cmd, **_kwargs):
            p = _FakeProc(pid=5000 + len(procs))
            procs.append(p)
            return p

        plugin = _FakePlugin()
        mgr = lp.LocalPlayerManager(
            plugin,
            runtime_dir=str(rt),
            which_fn=_which("mpv"),
            popen_fn=fake_popen,
            clock_fn=lambda: now[0],
            allowed_roots=[str(root)],
        )

        # Invalid path and missing decoder guards
        assert (await mgr.play_file(str(root / "nope.mp3")))["ok"] is False
        assert mgr.get_active_pid() is None
        assert (await mgr.pause())["ok"] is True
        assert (await mgr.resume())["ok"] is False
        assert (await mgr.seek(1000))["ok"] is False
        assert (await mgr.next_track())["ok"] is False
        assert (await mgr.previous_track())["ok"] is False
        assert (await mgr.save_suspend_bookmark())["saved"] is False

        res = await mgr.play_file(
            song1,
            track_meta={"title": "Track One", "artist": "Art", "duration_ms": 60000, "cover_key": "abc"},
            queue_paths=[song1, song2],
        )
        assert res["ok"] is True
        assert res["decoder"] == "mpv"
        assert res["can_seek"] is True
        assert res["track"]["artwork_url"] == "local-cover://abc"
        assert mgr.get_active_pid() == 5000

        now[0] = 105.0
        assert mgr.get_position_ms() >= 0

        # Seek clamped to duration
        seek_res = await mgr.seek(999999)
        assert seek_res["ok"] is True
        assert seek_res["position_ms"] == 60000
        plugin._mpris_bridge.notify_seeked.assert_awaited()

        # Pause & resume while proc is alive
        pause_res = await mgr.pause()
        assert pause_res["ok"] is True
        assert mgr.is_playing is False
        resume_res = await mgr.resume()
        assert resume_res["ok"] is True
        assert mgr.is_playing is True

        # Mutual auto-pause
        assert await mgr.pause_if_active() is True
        assert mgr.active_source == "spotify"
        assert await mgr.pause_if_active() is False

        # Save suspend bookmark
        bm = await mgr.save_suspend_bookmark()
        assert bm["ok"] is True
        assert bm["saved"] is True
        plugin._storage.save_session_bookmark.assert_called_once()

        # Resume after process terminated restarts track
        resumed_restart = await mgr.resume()
        assert resumed_restart["ok"] is True
        assert len(procs) >= 2

        state = mgr.get_state()
        assert state["is_active"] is True
        assert state["queue_index"] == 0
        assert state["current_track"]["title"] == "Track One"

        stop_res = await mgr.stop()
        assert stop_res["ok"] is True
        assert mgr.is_active is False
        assert mgr.get_active_pid() is None


@pytest.mark.asyncio
async def test_play_file_error_branches_and_decoders() -> None:
    import re

    scheme_re = re.compile(r"^(?:[A-Za-z][A-Za-z0-9+.-]{1,}:)") if os.name == "nt" else lp._SCHEME_RE
    with (
        tempfile.TemporaryDirectory() as tmp,
        patch.object(lp, "_SCHEME_RE", scheme_re),  # -- Windows drive letter C:\
    ):
        root = Path(tmp) / "music"
        rt = Path(tmp) / "rt"
        song = _make_audio_file(root, "one.ogg")

        # No decoder installed
        no_dec = lp.LocalPlayerManager(
            None,
            runtime_dir=str(rt),
            which_fn=lambda _n: None,
            allowed_roots=[str(root)],
        )
        res_no = await no_dec.play_file(song)
        assert res_no["ok"] is False
        assert "No audio decoder" in res_no["error"]

        # Privilege drop error
        with patch.object(
            lp, "_build_deck_command", side_effect=RuntimeError("boom")  # -- simulate priv-drop error
        ):
            mgr_priv = lp.LocalPlayerManager(
                None,
                runtime_dir=str(rt),
                which_fn=_which("pw-play"),
                allowed_roots=[str(root)],
            )
            res_priv = await mgr_priv.play_file(song)
            assert res_priv["ok"] is False
            assert res_priv["error"] == "Privilege drop unavailable"

        # Spawn exception
        def fail_popen(*_a, **_kw):
            raise OSError("exec failed")

        mgr_spawn = lp.LocalPlayerManager(
            None,
            runtime_dir=str(rt),
            which_fn=_which("gst-launch-1.0"),
            popen_fn=fail_popen,
            allowed_roots=[str(root)],
        )
        res_spawn = await mgr_spawn.play_file(song)
        assert res_spawn["ok"] is False
        assert "Failed to start" in res_spawn["error"]

        # Non-zero immediate exit code
        mgr_rc = lp.LocalPlayerManager(
            None,
            runtime_dir=str(rt),
            which_fn=_which("ffplay"),
            popen_fn=lambda *_a, **_kw: _FakeProc(pid=111, poll_result=1),
            allowed_roots=[str(root)],
        )
        res_rc = await mgr_rc.play_file(song)
        assert res_rc["ok"] is False
        assert "No audio decoder" in res_rc["error"]


@pytest.mark.asyncio
async def test_ffplay_pause_resume_and_non_seekable_queue_navigation() -> None:
    import re

    scheme_re = re.compile(r"^(?:[A-Za-z][A-Za-z0-9+.-]{1,}:)") if os.name == "nt" else lp._SCHEME_RE
    with (
        tempfile.TemporaryDirectory() as tmp,
        patch.object(lp, "_SCHEME_RE", scheme_re),  # -- Windows drive letter C:\
    ):
        root = Path(tmp) / "music"
        rt = Path(tmp) / "rt"
        s1 = _make_audio_file(root, "1.mp3")
        s2 = _make_audio_file(root, "2.mp3")
        s3 = _make_audio_file(root, "3.mp3")
        now = [10.0]
        plugin = _FakePlugin()

        mgr = lp.LocalPlayerManager(
            plugin,
            runtime_dir=str(rt),
            which_fn=_which("ffplay"),
            popen_fn=lambda *_a, **_kw: _FakeProc(pid=2222),
            clock_fn=lambda: now[0],
            allowed_roots=[str(root)],
        )

        # play_next on empty queue and invalid path
        assert mgr.play_next(str(root / "missing.mp3"))["ok"] is False
        pn_empty = mgr.play_next(s1)
        assert pn_empty["ok"] is True
        assert pn_empty["inserted_index"] == 0

        # play_next after current index
        pn_next = mgr.play_next(s3)
        assert pn_next["ok"] is True
        assert pn_next["inserted_index"] == 1

        # Start s1 with full queue [s1, s2]
        assert (await mgr.play_file(s1, queue_paths=[s1, s2]))["ok"] is True
        assert mgr.can_seek is False
        assert (await mgr.seek(500))["ok"] is False

        # ffplay pause/resume calls os.kill with SIGSTOP/SIGCONT when available
        if hasattr(signal, "SIGSTOP"):
            with patch("py_modules.domains.playback.local_player.os.kill") as mock_kill:
                await mgr.pause()
                await mgr.resume()
                assert mock_kill.call_count >= 2
        else:
            await mgr.pause()
            await mgr.resume()

        # previous_track when >3s restarts track (non-seekable -> re-spawns)
        now[0] = 20.0
        prev_restart = await mgr.previous_track()
        assert prev_restart["ok"] is True

        # next_track advances, then end-of-queue errors when repeat=off
        assert (await mgr.next_track())["ok"] is True
        assert mgr.queue_index == 1
        end_res = await mgr.next_track()
        assert end_res["ok"] is False

        # repeat=context wraps around
        plugin._repeat_state = "context"
        assert (await mgr.next_track())["ok"] is True
        assert mgr.queue_index == 0
        assert (await mgr.previous_track())["ok"] is True
        assert mgr.queue_index == 1


@pytest.mark.asyncio
async def test_handle_eof_all_modes_and_parse_eof_line() -> None:
    import re

    scheme_re = re.compile(r"^(?:[A-Za-z][A-Za-z0-9+.-]{1,}:)") if os.name == "nt" else lp._SCHEME_RE
    with (
        tempfile.TemporaryDirectory() as tmp,
        patch.object(lp, "_SCHEME_RE", scheme_re),  # -- Windows drive letter C:\
    ):
        root = Path(tmp) / "music"
        rt = Path(tmp) / "rt"
        s1 = _make_audio_file(root, "a.mp3")
        s2 = _make_audio_file(root, "b.mp3")
        plugin = _FakePlugin()
        mgr = lp.LocalPlayerManager(
            plugin,
            runtime_dir=str(rt),
            which_fn=_which("mpv"),
            popen_fn=lambda *_a, **_kw: _FakeProc(pid=3333),
            allowed_roots=[str(root)],
        )

        # Empty queue EOF
        assert (await mgr.handle_eof())["action"] == "stopped"

        # repeat=track replays current track
        await mgr.play_file(s1, queue_paths=[s1, s2])
        plugin._repeat_state = "track"
        assert (await mgr.handle_eof())["ok"] is True
        assert mgr.queue_index == 0

        # shuffle selects another track
        plugin._repeat_state = "off"
        plugin._shuffle_state = True
        assert (await mgr.handle_eof())["ok"] is True
        assert mgr.queue_index == 1

        # sequential advance then repeat=context wrap then repeat=off ended
        plugin._shuffle_state = False
        mgr.queue_index = 0
        assert (await mgr.handle_eof())["ok"] is True
        assert mgr.queue_index == 1

        plugin._repeat_state = "context"
        assert (await mgr.handle_eof())["ok"] is True
        assert mgr.queue_index == 0

        plugin._repeat_state = "off"
        mgr.queue_index = 1
        ended = await mgr.handle_eof()
        assert ended["action"] == "ended"
        assert mgr.is_active is False

        # JSON EOF line helper
        assert mgr._parse_mpv_eof_line("not json") is False  # noqa: SLF001
        assert mgr._parse_mpv_eof_line(json.dumps({"event": "end-file", "reason": "eof"})) is True  # noqa: SLF001
        assert mgr._parse_mpv_eof_line(json.dumps({"event": "start-file"})) is False  # noqa: SLF001
