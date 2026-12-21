import asyncio
import json
import os
import sys
import tempfile
import time
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.error import HTTPError

sys.path.insert(0, os.path.dirname(__file__))
import contextlib

import main  # noqa: E402,F401  (decky stub: tests/conftest.py)
from py_modules.core import config as common
from py_modules.domains.audio import device, engine


class FinalCoverageTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.plugin = main.Plugin()
        self.plugin._token_refresh_lock = asyncio.Lock()
        self.plugin._access_token = "valid-token"
        self.plugin._refresh_token = "valid-refresh"
        self.plugin._token_expires_at = time.time() + 3600
        self.plugin._settings = dict(main.DEFAULT_SETTINGS)
        self.execute = self.enterContext(patch("py_modules.core.process._exec_impl", new_callable=AsyncMock))
        self.save = self.enterContext(patch("py_modules.core.config._save_settings_impl"))
        self.emit = self.enterContext(patch.object(main.decky, "emit", new_callable=AsyncMock))

    # ── PyModules Common Coverage ─────────────────────────────

    def test_common_load_settings_malformed_fields(self):
        with tempfile.NamedTemporaryFile("w+", delete=False) as f:
            f.write(json.dumps({
                "playlist_folders": "not-a-list",
                "spotify_folder_tree": 12345,
                "game_audio_profiles": "not-a-dict",
                "audio_backend": "invalid_backend",
                "audio_quality": "9999",
            }))
            temp_path = f.name
        try:
            cfg = common._load_settings(temp_path)
            self.assertEqual(cfg["playlist_folders"], [])
            self.assertEqual(cfg["spotify_folder_tree"], [])
            self.assertEqual(cfg["game_audio_profiles"], {})
            self.assertEqual(cfg["audio_backend"], "librespot")
            self.assertEqual(cfg["audio_quality"], "320")
        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)

    # ── PyModules Device Coverage ─────────────────────────────

    async def test_device_suspend_monitor_edge_cases(self):
        mon = device.SuspendResumeMonitor()

        async def fail_sleep():
            mon._running = False
            raise Exception("sleep fail")

        mon.on_sleep = fail_sleep

        # test stop with failing proc terminate
        mock_proc = MagicMock()
        mock_proc.terminate.side_effect = Exception("boom")
        mock_proc.wait = AsyncMock()
        mon._proc = mock_proc
        mon._running = True
        await mon.stop()
        self.assertIsNone(mon._proc)

        # test _monitor_loop when stdout is None
        with patch("os.path.isfile", return_value=True), \
             patch("os.access", return_value=True), \
             patch("asyncio.create_subprocess_exec") as mock_exec:
            proc_no_out = MagicMock()
            proc_no_out.stdout = None
            mock_exec.return_value = proc_no_out
            mon._running = True
            await mon._monitor_loop()

        # test _monitor_loop when line triggers sleep callback
        with patch("os.path.isfile", return_value=True), \
             patch("os.access", return_value=True), \
             patch("asyncio.create_subprocess_exec") as mock_exec:
            proc_out = MagicMock()
            proc_out.stdout.readline = AsyncMock(return_value=b"PrepareForSleep=true\n")
            mock_exec.return_value = proc_out
            mon._running = True
            await mon._monitor_loop()
            self.assertFalse(mon._running)

    # ── PyModules Engine Coverage ─────────────────────────────

    def test_engine_cdp_large_frame_and_eval_exceptions(self):
        # Test _cdp_call with > 65535 byte payload and 127 length
        large_params = {"big": "A" * 70000}
        with patch("py_modules.domains.audio.engine._cdp_get_page_target") as mock_tgt, \
             patch("socket.create_connection") as mock_sock_conn:
            mock_tgt.return_value = {"webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/page/1"}
            mock_sock = MagicMock()
            msg_payload = b'{"id":1,"result":"ok"}'
            frame = bytearray([0x81, len(msg_payload)]) + msg_payload
            # handshake response, followed by frame, followed by b"" (EOF)
            mock_sock.recv.side_effect = [
                b"HTTP/1.1 101 Switching Protocols\r\n\r\n",
                frame,
                b"",
            ]
            mock_sock_conn.return_value = mock_sock

            res = engine._cdp_call("Test.large", large_params)
            self.assertEqual(res, "ok")

        # Test _fetch_spotify_cdp_folder_tree exception handler
        with patch("py_modules.domains.audio.engine._cdp_evaluate", side_effect=Exception("CDP fail")):
            self.assertIsNone(engine._fetch_spotify_cdp_folder_tree())

    # ── Official Spotify Client Preferences Coverage ──────────

    def test_write_spotify_client_prefs_multi_user(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            users_dir = os.path.join(tmp_dir, "Users")
            os.makedirs(os.path.join(users_dir, "user1"), exist_ok=True)
            os.makedirs(os.path.join(users_dir, "user2"), exist_ok=True)
            with open(os.path.join(users_dir, "user1", "prefs"), "w") as f:
                f.write('audio.sync_bitrate_4=320\n')

            with patch("py_modules.domains.audio.lifecycle.SPOTIFY_CLIENT_CONFIG_DIR", tmp_dir), \
                 patch("os.geteuid", return_value=0, create=True), \
                 patch("os.chown", create=True) as mock_chown:
                self.plugin._write_spotify_client_prefs()
                self.assertTrue(os.path.exists(os.path.join(tmp_dir, "prefs")))
                self.assertTrue(os.path.exists(os.path.join(users_dir, "user1", "prefs")))
                self.assertTrue(os.path.exists(os.path.join(users_dir, "user2", "prefs")))
                mock_chown.assert_called()

    # ── start_librespot & backend settings ─────────────────────

    async def test_start_librespot_failure(self):
        with patch("os.path.isfile", return_value=True), \
             patch("subprocess.Popen", side_effect=OSError("binary not executable")):
            res = await self.plugin.start_librespot()
            self.assertFalse(res["ok"])
            self.assertIn("binary not executable", res["error"])

    async def test_set_setting_bitrate_and_bounds(self):
        # Bitrate setting
        res_err = await self.plugin.set_setting("bitrate", "invalid")
        self.assertFalse(res_err["ok"])
        res_err2 = await self.plugin.set_setting("bitrate", 500)
        self.assertFalse(res_err2["ok"])
        res_ok = await self.plugin.set_setting("bitrate", "160")
        self.assertTrue(res_ok["ok"])
        self.assertEqual(self.plugin._settings["bitrate"], 160)
        self.assertEqual(self.plugin._settings["audio_quality"], "160")

        # normalisation_pregain clamp & error
        res_clamped = await self.plugin.set_setting("normalisation_pregain", 25.0)
        self.assertTrue(res_clamped["ok"])
        self.assertEqual(self.plugin._settings["normalisation_pregain"], 10.0)
        res_invalid = await self.plugin.set_setting("normalisation_pregain", "not_a_num")
        self.assertFalse(res_invalid["ok"])

        # playlist_folders invalid type
        res_pf_err = await self.plugin.set_setting("playlist_folders", "not_a_list")
        self.assertFalse(res_pf_err["ok"])

    async def test_switch_audio_backend_and_status(self):
        with patch.object(self.plugin, "start_librespot", new_callable=AsyncMock) as m_ls:
            m_ls.return_value = {"ok": True}
            res = await self.plugin.switch_audio_backend("librespot")
            self.assertTrue(res["ok"])

        status = await self.plugin.get_status()
        self.assertIn("running", status)
        self.assertIn("settings", status)

    # ── Playback & Queue Edge Cases ────────────────────────────

    async def test_auto_transfer_and_play_branches(self):
        # 1. No device_id provided, fetch devices succeeds and picks first
        self.execute.side_effect = [
            {"devices": [{"id": "d1", "name": "Deck"}]},  # me/player/devices
            {"ok": True},  # me/player PUT
        ]
        res1 = await self.plugin._auto_transfer_and_play("token", "")
        self.assertTrue(res1["ok"])

        # 2. No device_id provided, fetch devices returns empty list
        self.execute.side_effect = [{"devices": []}]
        res2 = await self.plugin._auto_transfer_and_play("token", "")
        self.assertFalse(res2["ok"])
        self.assertIn("No active device", res2["error"])

        # 3. PUT me/player raises exception
        self.execute.side_effect = Exception("Network error")
        res3 = await self.plugin._auto_transfer_and_play("token", "d1")
        self.assertFalse(res3["ok"])

    async def test_playback_controls_404_and_exceptions(self):
        err_404 = HTTPError("url", 404, "Not Found", {}, None)

        # seek_playback 404 and exception
        self.execute.side_effect = err_404
        r_seek_404 = await self.plugin.seek_playback(1000)
        self.assertFalse(r_seek_404["ok"])
        self.assertIn("No active device", r_seek_404["error"])

        self.execute.side_effect = Exception("Seek fail")
        r_seek_err = await self.plugin.seek_playback(1000)
        self.assertFalse(r_seek_err["ok"])

        # set_shuffle 404 and exception
        self.execute.side_effect = err_404
        r_shuf_404 = await self.plugin.set_shuffle(True, device_id="d1")
        self.assertFalse(r_shuf_404["ok"])

        self.execute.side_effect = Exception("Shuf fail")
        r_shuf_err = await self.plugin.set_shuffle(True)
        self.assertFalse(r_shuf_err["ok"])

        # set_repeat 404 and exception
        self.execute.side_effect = err_404
        r_rep_404 = await self.plugin.set_repeat("track", device_id="d1")
        self.assertFalse(r_rep_404["ok"])

        self.execute.side_effect = Exception("Rep fail")
        r_rep_err = await self.plugin.set_repeat("track")
        self.assertFalse(r_rep_err["ok"])

        # set_volume 404 and exception
        self.execute.side_effect = err_404
        r_vol_404 = await self.plugin.set_volume(50)
        self.assertFalse(r_vol_404["ok"])

        self.execute.side_effect = Exception("Vol fail")
        r_vol_err = await self.plugin.set_volume(50)
        self.assertFalse(r_vol_err["ok"])

        # add_to_queue 404 and exception
        self.execute.side_effect = err_404
        r_q_404 = await self.plugin.add_to_queue("spotify:track:123", device_id="d1")
        self.assertFalse(r_q_404["ok"])

        self.execute.side_effect = Exception("Queue fail")
        r_q_err = await self.plugin.add_to_queue("spotify:track:123")
        self.assertFalse(r_q_err["ok"])

        # transfer_playback exception
        self.execute.side_effect = Exception("Transfer fail")
        r_tf_err = await self.plugin.transfer_playback("d1")
        self.assertFalse(r_tf_err["ok"])

    async def test_get_queue_episode_and_empty(self):
        # Empty queue
        self.execute.return_value = None
        q_empty = await self.plugin.get_queue()
        self.assertTrue(q_empty["ok"])
        self.assertEqual(q_empty["queue"], [])

        # Episode currently playing and in queue
        self.execute.side_effect = [
            {
                "currently_playing": {
                    "type": "episode",
                    "id": "ep1",
                    "name": "Podcast Ep",
                    "show": {"name": "Tech Talk", "images": [{"url": "https://img/ep"}]},
                    "uri": "spotify:episode:ep1",
                    "duration_ms": 300000,
                },
                "queue": [
                    {
                        "type": "episode",
                        "id": "ep2",
                        "name": "Podcast Ep 2",
                        "show": {"name": "Tech Talk"},
                        "uri": "spotify:episode:ep2",
                        "duration_ms": 120000,
                    }
                ],
            },
            [False, False],  # me/library/contains
        ]
        q_ep = await self.plugin.get_queue()
        self.assertTrue(q_ep["ok"])
        self.assertEqual(q_ep["currently_playing"]["artist"], "Tech Talk")

    async def test_toggle_like_track_other_track_and_error(self):
        # Target ID different from poll_track_id, liked=None
        self.plugin._poll_track_id = "poll1"
        self.execute.side_effect = [
            [False],  # me/library/contains
            {"ok": True},  # me/library PUT
        ]
        r1 = await self.plugin.toggle_like_track("spotify:track:other_id")
        self.assertTrue(r1["ok"])
        self.assertEqual(r1["track_id"], "other_id")
        self.assertTrue(r1["is_liked"])

        # Exception during toggle
        self.execute.side_effect = Exception("Toggle error")
        r2 = await self.plugin.toggle_like_track("spotify:track:other_id", liked=True)
        self.assertFalse(r2["ok"])

    async def test_toggle_like_track_403_forbidden(self):
        err_403 = HTTPError("url", 403, "Forbidden", {}, None)
        self.execute.side_effect = [err_403]
        res = await self.plugin.toggle_like_track("spotify:track:other_id", liked=True)
        self.assertFalse(res["ok"])
        self.assertIn("403 Forbidden", res["error"])
        self.assertIn("Re-authenticate in Settings", res["error"])

        # When spotify_client is active and running, 403 invokes _cdp_toggle_like_track and fails if CDP fails
        self.plugin._settings["audio_backend"] = "spotify_client"
        proc = MagicMock()
        proc.poll.return_value = None
        self.plugin._spotify_client_process = proc
        self.execute.side_effect = [err_403, {"ok": False, "error": "CDP unavailable"}]
        res_cdp_fail = await self.plugin.toggle_like_track("spotify:track:other_id", liked=True)
        self.assertFalse(res_cdp_fail["ok"])
        self.assertIn("403 Forbidden", res_cdp_fail["error"])
        self.assertEqual(self.execute.call_count, 3)

        err_500 = HTTPError("url", 500, "Server Error", {}, None)
        self.execute.side_effect = [err_500]
        res_500 = await self.plugin.toggle_like_track("spotify:track:other_id", liked=True)
        self.assertFalse(res_500["ok"])
        self.assertNotIn("403 Forbidden", res_500["error"])

    async def test_artist_top_tracks_403_fallback(self):
        err_403 = HTTPError("url", 403, "Forbidden", {}, None)
        self.execute.side_effect = [
            err_403,  # top-tracks fails with 403
            {"name": "Artist X"},  # artists/{id}
            {"tracks": {"items": [{"id": "t1", "name": "Song 1", "artists": [{"name": "Artist X"}]}]}},  # search
            [False],  # me/library/contains
        ]
        res = await self.plugin.get_artist_top_tracks("art1")
        self.assertTrue(res["ok"])
        self.assertEqual(len(res["tracks"]), 1)
        self.assertEqual(res["tracks"][0]["name"], "Song 1")

        # Non-403 error re-raised
        err_500 = HTTPError("url", 500, "Server Error", {}, None)
        self.execute.side_effect = err_500
        res_err = await self.plugin.get_artist_top_tracks("art1")
        self.assertFalse(res_err["ok"])

    async def test_search_spotify_and_recommendations(self):
        # Search returning empty data
        self.execute.return_value = None
        s_none = await self.plugin.search_spotify("test")
        self.assertTrue(s_none["ok"])
        self.assertEqual(s_none["tracks"], [])

        # Recommendations with spotify:track: prefix
        self.execute.return_value = {"tracks": [{"id": "rec1", "name": "Rec 1", "artists": [{"name": "A"}]}]}
        rec = await self.plugin.get_track_recommendations("spotify:track:seed123")
        self.assertTrue(rec["ok"])
        self.assertEqual(len(rec["tracks"]), 1)

    async def test_play_tracks_404_auto_transfer_retry(self):
        err_404 = HTTPError("url", 404, "Not Found", {}, None)
        self.execute.side_effect = [
            err_404,  # me/player/play 404
            {"devices": [{"id": "d1"}]},  # devices
            {"ok": True},  # me/player transfer PUT
            {"ok": True},  # me/player/play retry PUT
        ]
        with patch("asyncio.sleep", new_callable=AsyncMock):
            res = await self.plugin.play_tracks(context_uri="spotify:album:123")
            self.assertTrue(res["ok"])

    # ── Process Monitor & Stale Librespot ──────────────────────

    def test_kill_stale_librespot_process_alive(self):
        with tempfile.NamedTemporaryFile("w+", delete=False) as f:
            f.write("12345\n")
            pid_file = f.name
        try:
            with patch("py_modules.domains.audio.lifecycle.LIBRESPOT_PID_FILE", pid_file), \
                 patch(
                     "py_modules.domains.audio.lifecycle._is_verified_librespot_pid",
                     return_value=True,
                 ), \
                 patch("os.kill") as mock_kill, \
                 patch.object(self.plugin, "_clear_pid") as mock_clear:
                # 47-03/DOM-01: only a cmdline-verified librespot PID is
                # signalled, exactly once with SIGTERM (no killpg, no probe).
                self.plugin._kill_stale_librespot()
                mock_kill.assert_called_once_with(12345, 15)
                mock_clear.assert_called()
        finally:
            if os.path.exists(pid_file):
                os.remove(pid_file)

    async def test_monitor_wake_gap_for_spotify_client(self):
        self.plugin._settings["audio_backend"] = "spotify_client"
        mock_proc = MagicMock()
        mock_proc.poll.return_value = None
        self.plugin._spotify_client_process = mock_proc

        fake_ticks = iter([100.0, 100.0, 145.0, 145.0, 145.0, 145.0])
        fake_time = MagicMock()
        fake_time.monotonic.side_effect = lambda: next(fake_ticks, 145.0)
        with patch.object(self.plugin, "_kill_spotify_client", new_callable=AsyncMock) as m_kill, \
             patch.object(self.plugin, "start_spotify_client", new_callable=AsyncMock) as m_start, \
             patch.object(self.plugin, "_refresh_audio_stream_info", new_callable=AsyncMock), \
             patch("py_modules.domains.audio.lifecycle.time", fake_time), \
             patch("asyncio.sleep", side_effect=asyncio.CancelledError):
            # Advance time by 45s to trigger SUSPEND_THRESHOLD
            with contextlib.suppress(asyncio.CancelledError):
                await self.plugin._monitor_process()
            m_kill.assert_awaited()
            m_start.assert_awaited()

    async def test_monitor_crash_auto_restart_failed(self):
        self.plugin._settings["audio_backend"] = "librespot"
        mock_proc = MagicMock()
        mock_proc.poll.return_value = 1
        mock_proc.returncode = 1
        self.plugin._process = mock_proc

        with patch.object(self.plugin, "start_librespot", new_callable=AsyncMock) as m_start, \
             patch.object(self.plugin, "_refresh_audio_stream_info", new_callable=AsyncMock), \
             patch("asyncio.sleep", new_callable=AsyncMock):
            m_start.return_value = {"ok": False, "error": "Crash loop"}
            await self.plugin._monitor_process()
            self.emit.assert_awaited()
            self.assertIn("Auto-restart failed", self.emit.call_args[0][1]["error"])

    # ── OAuth server helper coverage ──────────────────────────

    async def test_handle_auth_redirect_and_missing_client(self):
        # 47-02/D-04: /auth is read-only and nonce-gated. Without the
        # single-use session nonce it is 403, and a client_id query
        # parameter is ignored -- never persisted over LAN HTTP.
        writer_err = MagicMock()
        writer_err.write = MagicMock()
        writer_err.drain = AsyncMock()
        writer_err.close = MagicMock()
        await self.plugin._handle_auth_redirect("client_id=attacker_id", writer_err)
        self.assertIn(b"403 Forbidden", writer_err.write.call_args[0][0])
        self.assertNotEqual(self.plugin._settings.get("spotify_client_id"), "attacker_id")

        # Valid nonce but no configured client_id -> 400, nonce unconsumed
        # so Continue works after Deck confirmation of a pending offer.
        self.plugin._oauth_session_nonce = "test-nonce"
        self.plugin._oauth_state = None
        self.plugin._settings["spotify_client_id"] = ""
        writer_missing = MagicMock()
        writer_missing.write = MagicMock()
        writer_missing.drain = AsyncMock()
        writer_missing.close = MagicMock()
        await self.plugin._handle_auth_redirect("nonce=test-nonce", writer_missing)
        self.assertIn(b"400 Bad Request", writer_missing.write.call_args[0][0])
        self.assertIn(b"not configured yet", writer_missing.write.call_args[0][0])
        self.assertEqual(self.plugin._oauth_session_nonce, "test-nonce")

        # Valid nonce + configured client_id -> 302 to Spotify, nonce
        # consumed (single-use), stored client_id untouched by the query.
        self.plugin._settings["spotify_client_id"] = "my_client_id"
        writer_ok = MagicMock()
        writer_ok.write = MagicMock()
        writer_ok.drain = AsyncMock()
        writer_ok.close = MagicMock()
        await self.plugin._handle_auth_redirect(
            "nonce=test-nonce&client_id=attacker_id", writer_ok
        )
        self.assertEqual(self.plugin._settings["spotify_client_id"], "my_client_id")
        self.assertIn(b"302 Found", writer_ok.write.call_args[0][0])
        self.assertIsNone(self.plugin._oauth_session_nonce)

    async def test_tasks_lifecycle_management(self):
        # 1. Start monitor when already running
        mock_task = asyncio.create_task(asyncio.Event().wait())
        self.plugin._monitor_task = mock_task
        self.plugin._start_monitor()
        self.assertEqual(self.plugin._monitor_task, mock_task)

        # 2. Stop monitor
        await self.plugin._stop_monitor()
        self.assertIsNone(self.plugin._monitor_task)

        # 3. Start api poll when already running
        mock_poll_task = asyncio.create_task(asyncio.Event().wait())
        self.plugin._api_poll_task = mock_poll_task
        self.plugin._start_api_poll()
        self.assertEqual(self.plugin._api_poll_task, mock_poll_task)

        # 4. Stop api poll
        await self.plugin._stop_api_poll()
        self.assertIsNone(self.plugin._api_poll_task)

    async def test_monitor_process_max_crashes_reached(self):
        self.plugin._settings["audio_backend"] = "librespot"
        mock_proc = MagicMock(poll=MagicMock(return_value=1), returncode=1)
        self.plugin._process = mock_proc
        self.plugin._crash_timestamps = [time.time()] * 5

        with patch("asyncio.sleep", new_callable=AsyncMock):
            await self.plugin._monitor_process()
            self.emit.assert_awaited()
            self.assertIn("Auto-restart limit reached", self.emit.call_args[0][1]["error"])

    async def test_oauth_connection_and_callback_exceptions(self):
        # 1. OAuth connection timeout
        w_tmo = MagicMock(close=MagicMock())
        r_tmo = MagicMock(read=AsyncMock(side_effect=asyncio.TimeoutError))
        await self.plugin._handle_oauth_connection(r_tmo, w_tmo)
        w_tmo.close.assert_called()

        # 2. OAuth connection exception
        w_exc = MagicMock(write=MagicMock(), drain=AsyncMock(), close=MagicMock())
        r_exc = MagicMock(read=AsyncMock(side_effect=Exception("TLS Handshake failure")))
        await self.plugin._handle_oauth_connection(r_exc, w_exc)
        self.assertIn(b"500 Internal Server Error", w_exc.write.call_args[0][0])

        # 3. OAuth callback exception (with live state/PKCE, 47-02/D-04:
        # without them the callback is 403 fail-closed before any exchange)
        w_cb = MagicMock(write=MagicMock(), drain=AsyncMock(), close=MagicMock())
        self.execute.side_effect = Exception("Token endpoint unreachable")
        self.plugin._oauth_state = "test-state"
        self.plugin._pkce_verifier = "test-verifier"
        await self.plugin._handle_oauth_callback("code=valid_code&state=test-state", w_cb)
        self.assertIn(b"500 Internal Server Error", w_cb.write.call_args[0][0])

