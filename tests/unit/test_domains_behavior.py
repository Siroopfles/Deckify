"""Domain audio/device and Plugin edge-case behavior tests (migrated from test_century_coverage.py, D-01/TEST-07).

Covers SuspendResumeMonitor retry/EOF/cancel paths, pactl sink input parsing,
CDP frame error handling, and Plugin settings/playback/lifecycle branches.
"""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import tempfile
import time
import unittest
import urllib.error
from unittest.mock import AsyncMock, MagicMock, patch

import main
from py_modules.domains.audio import device, engine


class TestAudioDeviceMonitorBehavior(unittest.IsolatedAsyncioTestCase):
    """Behavior tests for py_modules.domains.audio.device.SuspendResumeMonitor."""

    async def test_monitor_retries_after_dbus_exception_and_stops(self):
        mon = device.SuspendResumeMonitor()
        sleep_calls = 0

        async def mock_sleep(_secs):
            nonlocal sleep_calls
            sleep_calls += 1
            mon._running = False

        with (
            patch("os.path.isfile", return_value=True),
            patch("os.access", return_value=True),
            patch("asyncio.create_subprocess_exec", side_effect=RuntimeError("DBus failed")),
            patch("asyncio.sleep", side_effect=mock_sleep),
        ):
            mon._running = True
            await mon._monitor_loop()

        self.assertEqual(sleep_calls, 1)

    async def test_monitor_handles_eof_and_cancelled_error(self):
        mon = device.SuspendResumeMonitor()
        proc = MagicMock()
        proc.stdout.readline = AsyncMock(return_value=b"")
        with (
            patch("os.path.isfile", return_value=True),
            patch("os.access", return_value=True),
            patch("asyncio.create_subprocess_exec", side_effect=[proc, asyncio.CancelledError()]),
        ):
            mon._running = True
            await mon._monitor_loop()

        proc.stdout.readline.assert_awaited()


class TestAudioEngineBehavior(unittest.TestCase):
    """Behavior tests for py_modules.domains.audio.engine."""

    def test_parse_pactl_sink_inputs_preserves_invalid_hz_label(self):
        raw = (
            "Sink Input #1\n"
            "Sample Specification: s16le 2ch notAnIntHz\n"
            "Resample method: src\n"
            "Corked: no\n"
            'application.name = "librespot"'
        )
        info = engine._parse_pactl_sink_inputs(raw)
        self.assertIsNotNone(info)
        self.assertEqual(info["application"], "librespot")
        self.assertIn("notAnIntHz", info["format_label"])

    def test_cdp_get_page_target_falls_back_to_first_target(self):
        mock_resp = MagicMock(read=MagicMock(return_value=json.dumps([{"type": "background"}]).encode()))
        mock_resp.__enter__.return_value = mock_resp
        with patch("urllib.request.urlopen", return_value=mock_resp):
            tgt = engine._cdp_get_page_target(target_title="NoMatch")
        self.assertEqual(tgt, {"type": "background"})

    def test_cdp_call_returns_none_on_eof_handshake(self):
        sock = MagicMock()
        sock.recv.return_value = b""
        # Internal CDP discovery helper patched -- isolates raw WebSocket framing.
        with (
            patch(
                "py_modules.domains.audio.engine._cdp_get_page_target",
                return_value={"webSocketDebuggerUrl": "ws://127.0.0.1:9222/p"},
            ),
            patch("socket.create_connection", return_value=sock),
        ):
            result = engine._cdp_call("Test.method")
        self.assertIsNone(result)

    def test_cdp_call_returns_none_on_truncated_126_frame(self):
        sock = MagicMock()
        sock.recv.side_effect = [
            b"HTTP/1.1 101 Switching Protocols\r\n\r\n",
            bytearray([0x81, 126, 0x00]),
            b"",
        ]
        # Internal CDP discovery helper patched -- isolates raw WebSocket framing.
        with (
            patch(
                "py_modules.domains.audio.engine._cdp_get_page_target",
                return_value={"webSocketDebuggerUrl": "ws://127.0.0.1:9222/p"},
            ),
            patch("socket.create_connection", return_value=sock),
        ):
            result = engine._cdp_call("Test.method")
        self.assertIsNone(result)

    def test_cdp_call_handles_truncated_127_partial_and_masked_frames(self):
        payload = b'{"id":1,"result":"val127"}'
        plen = len(payload)
        masked_hdr = bytearray([0x81, 0x80 | 127]) + plen.to_bytes(8, "big") + b"1234" + payload
        short_127 = bytearray([0x81, 127, 0, 0, 0])
        partial_frame = bytearray([0x81, 126, 0, 50]) + b"short"
        sock = MagicMock()
        sock.recv.side_effect = [
            b"HTTP/1.1 101 Switching Protocols\r\n\r\n",
            short_127,
            b"",
            b"HTTP/1.1 101 Switching Protocols\r\n\r\n",
            partial_frame,
            b"",
            b"HTTP/1.1 101 Switching Protocols\r\n\r\n",
            masked_hdr,
            b"",
        ]
        sock.close.side_effect = OSError("Close error")
        # Internal CDP discovery helper patched -- isolates raw WebSocket framing.
        with (
            patch(
                "py_modules.domains.audio.engine._cdp_get_page_target",
                return_value={"webSocketDebuggerUrl": "ws://127.0.0.1:9222/p"},
            ),
            patch("socket.create_connection", return_value=sock),
        ):
            self.assertIsNone(engine._cdp_call("Test.method"))
            self.assertIsNone(engine._cdp_call("Test.method"))
            self.assertEqual(engine._cdp_call("Test.method"), "val127")

    def test_cdp_call_returns_none_on_invalid_json_frame(self):
        sock = MagicMock()
        bad_frame = bytearray([0x81, 6]) + b"NOT_JS"
        sock.recv.side_effect = [
            b"HTTP/1.1 101 Switching Protocols\r\n\r\n",
            bad_frame,
            b"",
        ]
        # Internal CDP discovery helper patched -- isolates raw WebSocket framing.
        with (
            patch(
                "py_modules.domains.audio.engine._cdp_get_page_target",
                return_value={"webSocketDebuggerUrl": "ws://127.0.0.1:9222/p"},
            ),
            patch("socket.create_connection", return_value=sock),
        ):
            result = engine._cdp_call("Test.method")
        self.assertIsNone(result)


class TestPluginDomainBehavior(unittest.IsolatedAsyncioTestCase):
    """Entrypoint glue tests for Plugin lifecycle, settings, and playback branches."""

    async def asyncSetUp(self):
        self.plugin = main.Plugin()
        self.plugin._token_refresh_lock = asyncio.Lock()
        self.plugin._access_token = "valid-token"
        self.plugin._refresh_token = "valid-refresh"
        self.plugin._token_expires_at = time.time() + 3600
        self.plugin._settings = dict(main.DEFAULT_SETTINGS)
        self.plugin._sse = MagicMock()
        # Entrypoint glue: patch shared process executor and config persistence seams.
        self.execute = self.enterContext(
            patch("py_modules.core.process._exec_impl", new_callable=AsyncMock)  # -- shared executor seam
        )
        self.save = self.enterContext(
            patch("py_modules.core.config._save_settings_impl")  # -- config persistence seam
        )
        self.emit = self.enterContext(patch.object(main.decky, "emit", new_callable=AsyncMock))

    async def test_unload_and_uninstall_stop_suspend_monitor(self):
        mock_mon = MagicMock(stop=AsyncMock())
        self.plugin._suspend_monitor = mock_mon
        await self.plugin._unload()
        mock_mon.stop.assert_awaited()

        self.plugin._suspend_monitor = mock_mon
        await self.plugin._uninstall()
        self.assertEqual(mock_mon.stop.await_count, 2)

    async def test_on_deck_resume_swallows_token_error(self):
        with (
            patch.object(
                self.plugin,
                "_ensure_token",  # -- entrypoint glue seam for resume error path
                new_callable=AsyncMock,
                side_effect=RuntimeError("Resume token fail"),
            ) as mock_ensure,
            patch("asyncio.sleep", new_callable=AsyncMock),
        ):
            await self.plugin._on_deck_resume()
        self.assertGreaterEqual(mock_ensure.await_count, 1)

    async def test_start_librespot_already_running_and_missing_binary(self):
        self.plugin._process = MagicMock(poll=MagicMock(return_value=None))
        res_already = await self.plugin.start_librespot()
        self.assertTrue(res_already["ok"])
        self.assertEqual(res_already["message"], "already running")

        self.plugin._process = None
        with patch("os.path.isfile", return_value=False):
            res_nobin = await self.plugin.start_librespot()
        self.assertFalse(res_nobin["ok"])
        self.assertIn("not found", res_nobin["error"])

    async def test_set_setting_rejects_invalid_keys_and_qualities(self):
        self.assertFalse((await self.plugin.set_setting("unknown_key", "val"))["ok"])
        self.assertFalse((await self.plugin.set_setting("audio_backend", "invalid"))["ok"])
        self.plugin._settings["audio_backend"] = "librespot"
        self.assertFalse((await self.plugin.set_setting("audio_quality", "invalid_q"))["ok"])
        self.plugin._settings["audio_backend"] = "spotify_client"
        self.assertFalse((await self.plugin.set_setting("audio_quality", "invalid_client_q"))["ok"])

    async def test_playback_and_library_error_branches(self):
        self.execute.side_effect = urllib.error.HTTPError("url", 404, "Not Found", {}, None)
        r_ctrl = await self.plugin.control_playback("pause")
        self.assertFalse(r_ctrl["ok"])
        self.assertIn("No active device", r_ctrl["error"])

        self.execute.side_effect = RuntimeError("Device fetch fail")
        self.assertFalse((await self.plugin._auto_transfer_and_play("token", ""))["ok"])

        self.assertEqual(await self.plugin._check_tracks_liked("token", []), {})
        self.execute.side_effect = RuntimeError("me/library error")
        self.assertEqual(await self.plugin._check_tracks_liked("token", ["tid1"]), {})

        self.plugin._poll_track_id = ""
        self.assertFalse((await self.plugin.toggle_like_track(""))["ok"])

        self.plugin._poll_track_id = "curr1"
        self.plugin._is_liked = False
        self.plugin._track_meta = {"id": "curr1"}
        self.execute.side_effect = [{"ok": True}]
        r_like = await self.plugin.toggle_like_track("curr1")
        self.assertTrue(r_like["ok"])
        self.assertTrue(r_like["is_liked"])

        self.assertFalse((await self.plugin.add_to_queue(""))["ok"])

        self.execute.side_effect = [{"items": [None, {"id": "p1", "name": "P1"}], "total": 1}]
        self.assertEqual(len((await self.plugin.get_playlists())["playlists"]), 1)

        self.execute.side_effect = [
            {"items": [{"track": None}, {"track": {"id": "t1", "name": "T1"}}], "total": 1},
            [False],
        ]
        self.assertEqual(len((await self.plugin.get_playlist_tracks("p1"))["tracks"]), 1)

        self.assertFalse((await self.plugin.add_track_to_playlist("", ""))["ok"])
        self.execute.side_effect = urllib.error.HTTPError("url", 500, "Server Error", {}, None)
        self.assertFalse((await self.plugin.add_track_to_playlist("p1", "t1"))["ok"])

    async def test_folder_mix_queue_and_search_branches(self):
        self.assertFalse((await self.plugin.manage_playlist_folder(action="invalid"))["ok"])
        self.assertFalse((await self.plugin.manage_playlist_folder(action="create", name=""))["ok"])
        self.assertFalse((await self.plugin.manage_playlist_folder(action="rename", folder_id=""))["ok"])
        self.assertFalse((await self.plugin.manage_playlist_folder(action="add_playlist", folder_id=""))["ok"])
        self.assertFalse(
            (
                await self.plugin.manage_playlist_folder(
                    action="add_playlist", folder_id="nonexistent", playlist_id="p1"
                )
            )["ok"]
        )
        self.assertFalse((await self.plugin.manage_playlist_folder(action="remove_playlist", folder_id=""))["ok"])

        self.plugin._settings["audio_backend"] = "spotify_client"
        self.assertFalse((await self.plugin.set_native_playlist_mix(""))["ok"])
        self.plugin._settings["spotify_folder_tree"] = [
            {"id": "f1", "subfolders": [{"id": "sf1", "playlists": [{"id": "pl_mix"}]}]}
        ]
        self.execute.side_effect = [{"ok": True}]
        self.assertTrue((await self.plugin.set_native_playlist_mix("pl_mix", enabled=True))["ok"])

        self.execute.side_effect = [{"ok": False, "error": "Mix error"}]
        self.assertFalse((await self.plugin.set_native_playlist_mix("p1"))["ok"])
        self.execute.side_effect = [None]
        self.assertFalse((await self.plugin.set_native_playlist_mix("p1"))["ok"])
        self.execute.side_effect = RuntimeError("Mix crash")
        self.assertFalse((await self.plugin.set_native_playlist_mix("p1"))["ok"])

        self.execute.side_effect = [{"currently_playing": None, "queue": [None]}]
        self.assertEqual((await self.plugin.get_queue())["queue"], [])
        self.execute.side_effect = urllib.error.HTTPError("url", 400, "Bad Request", {}, None)
        self.assertFalse((await self.plugin.get_queue())["ok"])

        self.execute.side_effect = [
            {
                "artists": {"items": [{"id": "a1", "name": "Art", "images": []}]},
                "albums": {"items": [{"id": "al1", "name": "Alb", "artists": [{"name": "A"}], "images": []}]},
                "playlists": {"items": [None, {"id": "p1", "name": "Pl", "images": []}]},
            },
            [],
        ]
        s_res = await self.plugin.search_spotify("test")
        self.assertEqual((len(s_res["artists"]), len(s_res["albums"]), len(s_res["playlists"])), (1, 1, 1))

    async def test_poll_token_and_process_cleanup_branches(self):
        self.plugin._access_token = ""
        self.assertTrue(await self.plugin._poll_playback())
        self.plugin._access_token = "valid"

        self.plugin._token_expires_at = time.time() + 3600
        self.execute.side_effect = urllib.error.HTTPError("url", 500, "Error", {}, None)
        self.assertTrue(await self.plugin._poll_playback())

        self.execute.side_effect = RuntimeError("Poll error")
        self.assertFalse(await self.plugin._poll_playback())

        self.execute.side_effect = [{"is_playing": True, "item": None}]
        self.assertTrue(await self.plugin._poll_playback())

        self.plugin._access_token = "exp"
        self.plugin._token_expires_at = 0
        self.plugin._refresh_token = ""
        self.assertIsNone(await self.plugin._ensure_token())

        self.plugin._access_token = "tok_after_lock"
        self.plugin._refresh_token = "ref"
        self.plugin._token_expires_at = 50.0
        with patch("time.time", side_effect=[100.0, 40.0]):
            self.assertEqual(await self.plugin._ensure_token(), "tok_after_lock")

        ls_proc = MagicMock(poll=MagicMock(return_value=None))
        ls_proc.terminate.side_effect = ProcessLookupError()
        self.plugin._process = ls_proc
        await self.plugin._kill_librespot()
        self.assertIsNone(self.plugin._process)

        kw_proc = MagicMock(poll=MagicMock(return_value=None))
        kw_proc.terminate.side_effect = RuntimeError("KW terminate err")
        kw_proc.kill.side_effect = RuntimeError("KW kill err")
        self.plugin._kwin_process = kw_proc
        sc_proc = MagicMock(poll=MagicMock(return_value=None))
        sc_proc.terminate.side_effect = RuntimeError("SC terminate err")
        self.plugin._spotify_client_process = sc_proc
        await self.plugin._kill_spotify_client()
        self.assertIsNone(self.plugin._kwin_process)
        self.assertIsNone(self.plugin._spotify_client_process)

        p_alive = MagicMock(poll=MagicMock(side_effect=[None, 0]))
        p_alive.wait.side_effect = [subprocess.TimeoutExpired("cmd", 5), None]
        p_alive.kill.side_effect = ProcessLookupError()
        self.plugin._process = p_alive
        await self.plugin._kill_librespot()
        self.assertIsNone(self.plugin._process)

        self.execute.side_effect = RuntimeError("Systemctl fail")
        self.assertFalse((await self.plugin._shutdown_system())["ok"])

        self.plugin._settings["audio_backend"] = "spotify_client"
        self.plugin._spotify_client_process = MagicMock(poll=MagicMock(return_value=None))
        self.assertTrue(self.plugin._is_engine_running())

        self.plugin._api_poll_task = None
        self.plugin._start_api_poll()
        self.assertIsNotNone(self.plugin._api_poll_task)
        await self.plugin._stop_api_poll()

    async def test_oauth_and_stale_pid_and_status_branches(self):
        # Internal SSL cert helper patched -- isolates OAuth startup error paths.
        with patch(
            "py_modules.integrations.spotify.oauth_server._ensure_ssl_cert",  # -- SSL cert seam
            return_value=(None, "No SSL"),
        ):
            self.assertFalse((await self.plugin.start_oauth())["ok"])
        with (
            patch(
                "py_modules.integrations.spotify.oauth_server._ensure_ssl_cert",  # -- SSL cert seam
                return_value=(MagicMock(), None),
            ),
            patch("asyncio.start_server", side_effect=OSError("Port bound")),
        ):
            self.assertFalse((await self.plugin.start_oauth())["ok"])

        mock_oauth_srv = MagicMock(wait_closed=AsyncMock())
        self.plugin._oauth_server = mock_oauth_srv
        await self.plugin._stop_oauth_server()
        self.assertIsNone(self.plugin._oauth_server)
        mock_oauth_srv.wait_closed.assert_awaited()

        with tempfile.NamedTemporaryFile("w+", delete=False) as f:
            f.write("9999\n")
            p_file = f.name
        try:
            with (
                patch("py_modules.domains.audio.lifecycle.LIBRESPOT_PID_FILE", p_file),
                patch("os.kill") as mock_kill,
            ):
                self.plugin._kill_stale_librespot()
            # DOM-01: unverified cmdline must never receive a signal
            mock_kill.assert_not_called()
        finally:
            if os.path.exists(p_file):
                os.remove(p_file)

        self.plugin._process = None
        self.plugin._last_event = {"position_ms": 1234}
        st_dict = await self.plugin.get_status()
        self.assertFalse(st_dict["librespot_running"])
