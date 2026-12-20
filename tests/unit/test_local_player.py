"""Unit tests for LocalPlayerManager, PipeWire allowlist, FSM priority, and mutual auto-pause (LOCAL-01)."""

from __future__ import annotations

import os
import stat
import tempfile
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.domains.audio.engine import (
    _SPOTIFY_SINK_ALLOWLIST,
    _is_denied_ui_stream,
    resolve_spotify_sink_input_ids,
)
from py_modules.domains.playback import controls, polling
from py_modules.domains.playback.fsm import (
    SOURCE_PRIORITY_CLIENT,
    SOURCE_PRIORITY_LIBRESPOT,
    PlaybackStateMachine,
)
from py_modules.domains.playback.local_player import (
    DECODER_PRIORITY,
    LOCAL_APP_NAME,
    LOCAL_PULSE_PROP,
    LocalPlayerManager,
    detect_decoder,
    validate_local_audio_path,
)


class _FakeProc:
    def __init__(self, pid: int = 4242, rc: int | None = None):
        self.pid = pid
        self._rc = rc
        self.terminated = False
        self.killed = False

    def poll(self):
        return self._rc

    def terminate(self):
        self.terminated = True
        self._rc = 0

    def kill(self):
        self.killed = True
        self._rc = -9

    def wait(self, timeout=None):
        return self._rc if self._rc is not None else 0


class _FakePlugin:
    def __init__(self, *, fsm=None, storage=None):
        self._settings = {"audio_backend": "librespot"}
        self._poll_play_state = None
        self._poll_track_id = None
        self._poll_progress_ms = 0
        self._poll_duration_ms = 0
        self._poll_updated_at = 0.0
        self._track_meta = None
        self._is_liked = False
        self._last_event = None
        self._shuffle_state = False
        self._repeat_state = "off"
        self._playback_fsm = fsm or PlaybackStateMachine(audio_backend="librespot")
        self._storage = storage
        self._local_player = None
        self._mpris_bridge = None

    async def _ensure_token(self):
        return "tok-123"


class TestLocalPlayerDetectionAndAllowlist(unittest.TestCase):
    def test_decoder_fallback_priority_order(self):
        self.assertEqual(
            DECODER_PRIORITY,
            ("mpv", "ffplay", "gst-launch-1.0", "pw-play", "paplay"),
        )
        available = set(DECODER_PRIORITY)
        for expected in DECODER_PRIORITY:
            found = detect_decoder(lambda name, avail=available: f"/usr/bin/{name}" if name in avail else None)
            self.assertEqual(found, expected)
            available.remove(expected)
        self.assertIsNone(detect_decoder(lambda _name: None))

    def test_sink_allowlist_and_ui_stream_isolation(self):
        self.assertIn(LOCAL_APP_NAME, _SPOTIFY_SINK_ALLOWLIST)
        self.assertTrue(
            _is_denied_ui_stream(
                'application.process.binary = "steamwebhelper"\napplication.name = "deckify_local_player"'
            )
        )
        self.assertTrue(
            _is_denied_ui_stream('application.name = "Chromium"\nmedia.name = "deckify_local_player"'.lower())
        )

        pactl_stdout = """
Sink Input #10
\tProperties:
\t\tapplication.name = "deckify_local_player"
\t\tmedia.role = "music"
Sink Input #11
\tProperties:
\t\tapplication.name = "Chromium"
\t\tapplication.process.binary = "steamwebhelper"
Sink Input #12
\tProperties:
\t\tapplication.name = "deckify_local_player"
\t\tapplication.process.binary = "steamwebhelper"
"""
        matched = resolve_spotify_sink_input_ids(pactl_stdout)
        self.assertEqual(matched, ["10"])

    def test_fsm_priority_local_player_is_highest(self):
        self.assertEqual(SOURCE_PRIORITY_LIBRESPOT["local_player"], 4)
        self.assertEqual(SOURCE_PRIORITY_CLIENT["local_player"], 4)

        now = [100.0]
        fsm = PlaybackStateMachine(audio_backend="librespot", source_freshness_s=5.0, clock=lambda: now[0])
        fsm.apply_event("local_player", state="playing", is_local_device=True, position_ms=1200)
        self.assertEqual(fsm.state, "playing")

        # Stale Spotify web_api / onevent / cdp polls must not overwrite active local playback
        fsm.apply_event("web_api", state="idle", is_local_device=True)
        self.assertEqual(fsm.state, "playing")
        fsm.apply_event("onevent", state="paused", is_local_device=True)
        self.assertEqual(fsm.state, "playing")
        fsm.apply_event("cdp", state="paused", is_local_device=True)
        self.assertEqual(fsm.state, "playing")


class TestLocalPlayerManager(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self._music_dir = self._tmp.name
        for name in ("song.flac", "a.mp3", "b.flac", "1.mp3", "2.mp3", "3.mp3", "next.mp3", "-weird-flag.mp3"):
            with open(os.path.join(self._music_dir, name), "wb") as fh:
                fh.write(b"fake-audio")

    async def asyncTearDown(self):
        self._tmp.cleanup()

    def _path(self, name: str) -> str:
        return os.path.join(self._music_dir, name)

    async def test_missing_decoder_returns_structured_error(self):
        plugin = _FakePlugin()
        mgr = LocalPlayerManager(plugin, which_fn=lambda _name: None, allowed_roots=[self._music_dir])
        res = await mgr.play_file(self._path("song.flac"))
        self.assertFalse(res["ok"])
        self.assertIn("FLAC", res["error"])
        self.assertFalse(mgr.is_active)

    async def test_spawn_strips_ld_library_path_uses_shell_false_and_double_dash(self):
        plugin = _FakePlugin()
        captured: dict = {}

        def fake_popen(cmd, **kwargs):
            captured["cmd"] = list(cmd)
            captured["kwargs"] = dict(kwargs)
            return _FakeProc(pid=9001)

        mgr = LocalPlayerManager(
            plugin,
            runtime_dir=self._music_dir,
            allowed_roots=[self._music_dir],
            which_fn=lambda name: "/usr/bin/mpv" if name == "mpv" else None,
            popen_fn=fake_popen,
        )
        plugin._local_player = mgr

        with (
            patch.dict("os.environ", {"LD_LIBRARY_PATH": "/bad/lib"}, clear=False),
            patch(
                "py_modules.domains.playback.local_player._build_deck_command",
                side_effect=lambda c: (list(c), {"LD_LIBRARY_PATH": "/bad/lib", "PATH": "/usr/bin"}),
            ),
            patch("py_modules.domains.playback.local_player.decky.emit", new=AsyncMock()),
        ):
            res = await mgr.play_file(
                self._path("-weird-flag.mp3"),
                track_meta={
                    "title": "Weird",
                    "artist": "Tester",
                    "album": "Test",
                    "duration_ms": 180000,
                    "cover_key": "a" * 64,
                },
            )

        self.assertTrue(res["ok"])
        self.assertEqual(mgr.get_active_pid(), 9001)
        self.assertTrue(mgr.can_seek)
        self.assertFalse(captured["kwargs"]["shell"])
        self.assertTrue(captured["kwargs"]["start_new_session"])
        self.assertNotIn("LD_LIBRARY_PATH", captured["kwargs"]["env"])
        self.assertEqual(captured["kwargs"]["env"]["PULSE_PROP"], LOCAL_PULSE_PROP)
        cmd = captured["cmd"]
        self.assertEqual(cmd[0], "/usr/bin/mpv")
        self.assertIn("--no-ytdl", cmd)
        ipc_arg = next(a for a in cmd if a.startswith("--input-ipc-server="))
        ipc_path = ipc_arg.split("=", 1)[1]
        self.assertNotEqual(ipc_path, "/tmp/local_mpv.sock")
        self.assertTrue(os.path.basename(os.path.dirname(ipc_path)).startswith("deckify-mpv-"))
        if os.name != "nt":
            self.assertEqual(stat.S_IMODE(os.stat(os.path.dirname(ipc_path)).st_mode), 0o700)
        sep_idx = cmd.index("--")
        self.assertEqual(cmd[sep_idx + 1], self._path("-weird-flag.mp3"))
        self.assertEqual(plugin._track_meta["artwork_url"], f"local-cover://{'a' * 64}")
        self.assertTrue(plugin._track_meta["is_local"])

    async def test_mutual_auto_pause_both_directions_and_polling_guard(self):
        plugin = _FakePlugin()
        plugin._poll_play_state = "playing"
        mgr = LocalPlayerManager(
            plugin,
            which_fn=lambda name: "/usr/bin/mpv" if name == "mpv" else None,
            popen_fn=lambda _cmd, **_kw: _FakeProc(pid=1111),
            allowed_roots=[self._music_dir],
        )
        plugin._local_player = mgr

        # Direction 1: starting local pauses Spotify
        with (
            patch(
                "py_modules.domains.playback.controls.control_playback",
                new=AsyncMock(return_value={"ok": True}),
            ) as mock_ctrl,
            patch("py_modules.domains.playback.local_player.decky.emit", new=AsyncMock()),
        ):
            res = await mgr.play_file(self._path("a.mp3"))
            self.assertTrue(res["ok"])
            mock_ctrl.assert_awaited_once_with(plugin, "pause")

        # Polling guard: active local player skips Spotify API overwrite
        with patch("py_modules.domains.playback.polling._spotify_api_request") as mock_api:
            polled = await polling._poll_playback(plugin)
            self.assertTrue(polled)
            mock_api.assert_not_called()
            self.assertTrue(mgr.is_playing)

        # Direction 2: starting Spotify via control_playback("play") pauses local player
        with (
            patch("py_modules.domains.playback.controls._exec", new=AsyncMock(return_value=None)),
            patch("py_modules.domains.playback.local_player.decky.emit", new=AsyncMock()),
        ):
            ctrl_res = await controls.control_playback(plugin, "play")
            self.assertTrue(ctrl_res["ok"])
            self.assertFalse(mgr.is_playing)
            self.assertEqual(mgr.active_source, "spotify")

        # Direction 2b: play_tracks also pauses local player
        mgr.is_active = True
        mgr.is_playing = True
        mgr.active_source = "local"
        with (
            patch("py_modules.domains.playback.controls._exec", new=AsyncMock(return_value=None)),
            patch("py_modules.domains.playback.local_player.decky.emit", new=AsyncMock()),
        ):
            pt_res = await controls.play_tracks(plugin, uris=["spotify:track:xyz"])
            self.assertTrue(pt_res["ok"])
            self.assertFalse(mgr.is_playing)

    async def test_like_disabled_for_local_tracks(self):
        plugin = _FakePlugin()
        plugin._track_meta = {"is_local": True, "track_id": "local:/music/a.mp3"}
        with patch("py_modules.domains.playback.controls._spotify_api_request") as mock_api:
            res = await controls.toggle_like_track(plugin)
            self.assertFalse(res["ok"])
            self.assertEqual(res["error"], "Not available for local files")
            self.assertTrue(res["local"])
            mock_api.assert_not_called()

            res_explicit = await controls.toggle_like_track(plugin, "local:/music/b.flac")
            self.assertFalse(res_explicit["ok"])
            self.assertEqual(res_explicit["error"], "Not available for local files")
            mock_api.assert_not_called()

    async def test_queue_play_next_shuffle_and_repeat_auto_advance(self):
        plugin = _FakePlugin()
        mgr = LocalPlayerManager(
            plugin,
            which_fn=lambda name: "/usr/bin/ffplay" if name == "ffplay" else None,
            popen_fn=lambda _cmd, **_kw: _FakeProc(pid=2222),
            allowed_roots=[self._music_dir],
        )
        plugin._local_player = mgr

        with patch("py_modules.domains.playback.local_player.decky.emit", new=AsyncMock()):
            queue = [self._path("1.mp3"), self._path("2.mp3"), self._path("3.mp3")]
            await mgr.play_file(self._path("1.mp3"), queue_paths=queue)
            self.assertFalse(mgr.can_seek)
            # play_next inserts right after current index (0 -> 1)
            pn = mgr.play_next(self._path("next.mp3"))
            self.assertTrue(pn["ok"])
            expected = [self._path(n) for n in ("1.mp3", "next.mp3", "2.mp3", "3.mp3")]
            self.assertEqual(mgr.queue_paths, expected)

            # repeat == "track" replays current track
            plugin._repeat_state = "track"
            await mgr.handle_eof()
            self.assertEqual(mgr.current_track["path"], self._path("1.mp3"))

            # shuffle picks another index
            plugin._repeat_state = "off"
            plugin._shuffle_state = True
            with patch("py_modules.domains.playback.local_player.random.choice", return_value=2):
                await mgr.handle_eof()
            self.assertEqual(mgr.queue_index, 2)
            self.assertEqual(mgr.current_track["path"], self._path("2.mp3"))

            # repeat == "context" wraps from end to 0
            plugin._shuffle_state = False
            plugin._repeat_state = "context"
            mgr.queue_index = len(mgr.queue_paths) - 1
            await mgr.handle_eof()
            self.assertEqual(mgr.queue_index, 0)

            # repeat == "off" at end stops without resuming Spotify
            plugin._repeat_state = "off"
            mgr.queue_index = len(mgr.queue_paths) - 1
            with patch("py_modules.domains.playback.controls.control_playback", new=AsyncMock()) as mock_ctrl:
                end_res = await mgr.handle_eof()
                self.assertEqual(end_res["action"], "ended")
                self.assertFalse(mgr.is_playing)
                self.assertFalse(mgr.is_active)
                mock_ctrl.assert_not_awaited()

    async def test_rejects_urls_and_outside_paths(self):
        plugin = _FakePlugin()
        mgr = LocalPlayerManager(
            plugin,
            which_fn=lambda name: "/usr/bin/mpv" if name == "mpv" else None,
            popen_fn=lambda _cmd, **_kw: _FakeProc(pid=4444),
            allowed_roots=[self._music_dir],
        )
        for bad in (
            "ytdl://foo",
            "https://evil.com/a.mp3",
            "http://evil.com/a.mp3",
            "file:///etc/passwd",
            "/etc/passwd",
            self._path("song.txt"),
            os.path.join(self._music_dir, "missing.mp3"),
            "relative.mp3",
        ):
            res = await mgr.play_file(bad)
            self.assertFalse(res["ok"], bad)
            self.assertFalse(mgr.is_active)
        # Symlink escaping the allowed folder is refused.
        outside = os.path.join(tempfile.gettempdir(), "deckify-outside-test.mp3")
        with open(outside, "wb") as fh:
            fh.write(b"x")
        try:
            link = self._path("escape.mp3")
            os.symlink(outside, link)
            self.assertIsNone(validate_local_audio_path(link, [self._music_dir]))
            res = await mgr.play_file(link)
            self.assertFalse(res["ok"])
        finally:
            os.unlink(outside)
        self.assertEqual(
            validate_local_audio_path(self._path("a.mp3"), [self._music_dir]),
            os.path.realpath(self._path("a.mp3")),
        )

    async def test_suspend_bookmark_saves_and_pauses_without_auto_resume(self):
        storage = MagicMock()
        now = [10.0]
        plugin = _FakePlugin(storage=storage)
        mgr = LocalPlayerManager(
            plugin,
            which_fn=lambda name: "/usr/bin/ffplay" if name == "ffplay" else None,
            popen_fn=lambda _cmd, **_kw: _FakeProc(pid=3333),
            clock_fn=lambda: now[0],
            allowed_roots=[self._music_dir],
        )
        plugin._local_player = mgr

        with patch("py_modules.domains.playback.local_player.decky.emit", new=AsyncMock()):
            meta = {"title": "Song", "artist": "Art", "duration_ms": 60000}
            await mgr.play_file(self._path("song.flac"), track_meta=meta)
            now[0] = 22.5  # 12.5s elapsed
            res = await mgr.save_suspend_bookmark()

        self.assertTrue(res["ok"])
        self.assertTrue(res["saved"])
        self.assertFalse(mgr.is_playing)
        self.assertIsNone(mgr.get_active_pid())
        storage.save_session_bookmark.assert_called_once()
        saved = storage.save_session_bookmark.call_args[0][0]
        self.assertEqual(saved["source"], "local")
        self.assertEqual(saved["path"], self._path("song.flac"))
        self.assertEqual(saved["position_ms"], 12500)
        self.assertTrue(saved["was_playing"])


if __name__ == "__main__":
    unittest.main()
