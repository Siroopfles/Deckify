"""Behavior & branch coverage tests for py_modules/integrations (TEST-08, D-02)."""

from __future__ import annotations

import asyncio
import io
import json
import os
import subprocess
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.core.circuit_breaker import get_breaker
from py_modules.integrations.cdp import canvas as cdp_canvas
from py_modules.integrations.cdp import client as cdp_client
from py_modules.integrations.mpris import worker as mpris_worker
from py_modules.integrations.spotify import auth as spotify_auth
from py_modules.integrations.steam import system as steam_system
from tests.conftest import FakeClock


class TestSteamSystemIntegration(unittest.IsolatedAsyncioTestCase):
    def test_sleep_timer_manager_lazy_creation_and_reuse(self) -> None:
        plugin = SimpleNamespace(_settings={"sleep_timer_minutes": 0})
        status = steam_system.get_sleep_timer_status(plugin)
        self.assertIsInstance(status, dict)
        mgr = plugin._sleep_timer_manager
        self.assertIs(steam_system._get_sleep_timer_manager(plugin), mgr)

    async def test_set_sleep_timer_delegates(self) -> None:
        fake_mgr = MagicMock()
        fake_mgr.set_timer = AsyncMock(return_value={"ok": True, "active": False})
        plugin = SimpleNamespace(_sleep_timer_manager=fake_mgr)
        res = await steam_system.set_sleep_timer(plugin, minutes=15, shutdown_on_finish=True, end_of_track=False)
        self.assertEqual(res, {"ok": True, "active": False})
        fake_mgr.set_timer.assert_awaited_once_with(minutes=15, shutdown_on_finish=True, end_of_track=False)

    async def test_shutdown_system_uses_fixed_argv_shell_false_and_strips_ld_library_path(self) -> None:
        fake_cp = subprocess.CompletedProcess([steam_system.SYSTEMCTL_PATH, "poweroff"], 0, "", "")
        with (
            patch.dict(os.environ, {"LD_LIBRARY_PATH": "/tmp/pyinstaller"}),
            patch.object(steam_system.os.path, "isfile", return_value=True),
            patch.object(steam_system.os, "access", return_value=True),
            patch.object(steam_system.subprocess, "run", return_value=fake_cp) as mock_run,
        ):
            res = await steam_system.shutdown_system()
        self.assertEqual(res, {"ok": True})
        mock_run.assert_called_once()
        args, kwargs = mock_run.call_args
        self.assertEqual(args[0], [steam_system.SYSTEMCTL_PATH, "poweroff"])
        self.assertIs(kwargs["shell"], False)
        self.assertNotIn("LD_LIBRARY_PATH", kwargs["env"])

    async def test_shutdown_system_error_paths(self) -> None:
        with (
            patch.object(steam_system.os.path, "isfile", return_value=False),
        ):
            res_missing = await steam_system.shutdown_system()
        self.assertFalse(res_missing["ok"])
        self.assertIn("not available", res_missing["error"])

        failed_cp = subprocess.CompletedProcess([steam_system.SYSTEMCTL_PATH, "poweroff"], 1, "", "permission denied")
        with (
            patch.object(steam_system.os.path, "isfile", return_value=True),
            patch.object(steam_system.os, "access", return_value=True),
            patch.object(steam_system.subprocess, "run", return_value=failed_cp),
        ):
            res_fail = await steam_system.shutdown_system()
        self.assertFalse(res_fail["ok"])
        self.assertEqual(res_fail["error"], "permission denied")

        with (
            patch.object(steam_system, "_exec", new=AsyncMock(return_value=None)),  # -- cover None result branch
        ):
            res_none = await steam_system.shutdown_system()
        self.assertFalse(res_none["ok"])
        self.assertEqual(res_none["error"], "systemctl poweroff failed")

    async def test_get_client_auth_status_success_and_exception(self) -> None:
        with patch.object(
            steam_system, "_exec", new=AsyncMock(return_value={"ok": True, "logged_in": True})
        ):  # -- mock executor
            self.assertTrue((await steam_system.get_client_auth_status())["logged_in"])
        with patch.object(
            steam_system, "_exec", new=AsyncMock(side_effect=RuntimeError("cdp down"))
        ):  # -- mock executor
            res = await steam_system.get_client_auth_status()
        self.assertFalse(res["ok"])
        self.assertFalse(res["running"])
        self.assertIn("cdp down", res["error"])


class TestSpotifyAuthEdgeCases(unittest.IsolatedAsyncioTestCase):
    async def test_token_lifecycle_lock_reentrancy_and_errors(self) -> None:
        lock = spotify_auth.TokenLifecycleLock()
        self.assertFalse(lock.locked())
        with self.assertRaises(RuntimeError):
            lock.release()
        async with lock:
            self.assertTrue(lock.locked())
            async with lock:
                self.assertTrue(lock.locked())
        self.assertFalse(lock.locked())

    async def test_get_token_lifecycle_lock_global_and_plugin_reuse(self) -> None:
        g1 = spotify_auth._get_token_lifecycle_lock(None)  # -- cover global singleton
        g2 = spotify_auth._get_token_lifecycle_lock(None)  # -- cover global singleton
        self.assertIs(g1, g2)

        inner = asyncio.Lock()
        plugin = SimpleNamespace(_profile_switch_lock=inner)
        plock = spotify_auth._get_token_lifecycle_lock(plugin)  # -- cover plugin reuse
        self.assertIs(plock._inner, inner)
        self.assertIs(plugin._token_refresh_lock, plock)
        self.assertIs(plugin._profile_switch_lock, plock)

    def test_token_no_redirect_handler_and_size_limit(self) -> None:
        handler = spotify_auth._TokenNoRedirectHandler()
        self.assertIsNone(handler.redirect_request(None, None, 302, "Found", {}, "https://evil.example"))

        fake_resp = MagicMock()
        fake_resp.__enter__.return_value = fake_resp
        fake_resp.__exit__.return_value = False
        fake_resp.read.return_value = b"x" * (1024 * 1024 + 1)
        fake_opener = MagicMock()
        fake_opener.open.return_value = fake_resp
        with (
            patch.object(spotify_auth.urllib.request, "build_opener", return_value=fake_opener),
            self.assertRaises(ValueError),
        ):
            spotify_auth._spotify_token_request({"grant_type": "refresh_token"})

        fake_resp.read.return_value = json.dumps({"access_token": "tok"}).encode("utf-8")
        with patch.object(spotify_auth.urllib.request, "build_opener", return_value=fake_opener):
            self.assertEqual(
                spotify_auth._spotify_token_request({"grant_type": "refresh_token"}), {"access_token": "tok"}
            )


class TestCdpClientAndCanvasCoverage(unittest.TestCase):
    def setUp(self) -> None:
        get_breaker("steam_cdp").reset()
        cdp_canvas.clear_canvas_cache()

    def test_strip_html_helpers_and_safe_image_url(self) -> None:
        self.assertEqual(cdp_client._strip_html(None), "")  # -- direct helper contract
        self.assertEqual(cdp_client._strip_html("<b>Hi</b>  &amp; Bye"), "Hi & Bye")  # -- direct helper contract
        self.assertEqual(cdp_client._strip_html_linear("A < B <i>ok</i>"), "A < B ok")  # -- direct fallback check

        self.assertEqual(cdp_client._safe_image_url(""), "")  # -- direct validator check
        self.assertEqual(
            cdp_client._safe_image_url("https://i.scdn.co/a.jpg"), "https://i.scdn.co/a.jpg"
        )  # -- valid https
        self.assertEqual(cdp_client._safe_image_url("data:image/svg+xml;base64,AAA"), "")  # -- block svg
        self.assertEqual(
            cdp_client._safe_image_url("data:image/png;base64,AAA"), "data:image/png;base64,AAA"
        )  # -- allow png
        self.assertEqual(cdp_client._safe_image_url("data:text/html,hi"), "")  # -- block non-image data
        self.assertEqual(cdp_client._safe_image_url("http://insecure.example/a.jpg"), "")  # -- block http

    def test_is_spotify_client_running_branches(self) -> None:
        self.assertFalse(cdp_client.is_spotify_client_running(None))
        self.assertFalse(cdp_client.is_spotify_client_running(SimpleNamespace(_settings="bad")))
        self.assertFalse(
            cdp_client.is_spotify_client_running(SimpleNamespace(_settings={"audio_backend": "librespot"}))
        )
        proc = MagicMock()
        proc.poll.return_value = None
        self.assertTrue(
            cdp_client.is_spotify_client_running(
                SimpleNamespace(_settings={"audio_backend": "spotify_client"}, _spotify_client_process=proc)
            )
        )

    def test_evaluate_with_registry_breaker_and_non_dict_and_exception(self) -> None:
        breaker = get_breaker("steam_cdp")
        breaker.open_for(30.0)
        res_open = cdp_client.evaluate_with_registry("return { ok: true };")
        self.assertEqual(res_open, {"ok": False, "error": "CDP circuit breaker open"})
        breaker.reset()

        res_nondict = cdp_client.evaluate_with_registry("return 1;", eval_fn=lambda *_a, **_k: None)
        self.assertEqual(res_nondict, {"ok": False, "error": "CDP returned no result"})

        def boom(*_a, **_k):
            raise RuntimeError("ws closed")

        res_err = cdp_client.evaluate_with_registry("return 1;", eval_fn=boom)
        self.assertEqual(res_err, {"ok": False, "error": "ws closed"})

    def test_wait_for_cdp_ready_success_and_timeout(self) -> None:
        calls = 0

        def flaky(*_a, **_k):
            nonlocal calls
            calls += 1
            return {"ok": True, "ready": calls >= 2}

        with FakeClock() as clock:
            res = cdp_client.wait_for_cdp_ready(timeout=2.0, poll_interval=0.5, eval_fn=flaky)
            self.assertEqual(res, {"ok": True, "ready": True})
            self.assertEqual(calls, 2)
            self.assertEqual(clock.sleeps, [0.5])

            res_to = cdp_client.wait_for_cdp_ready(
                timeout=0.5, poll_interval=0.25, eval_fn=lambda *_a, **_k: {"ok": True, "ready": False}
            )
            self.assertFalse(res_to["ok"])
            self.assertFalse(res_to["ready"])

    def test_canvas_url_validation_and_lru_cache(self) -> None:
        self.assertEqual(cdp_canvas.validate_canvas_url(None), "")
        self.assertEqual(cdp_canvas.validate_canvas_url("https://evil.com\\@canvaz.scdn.co/a.mp4"), "")
        self.assertEqual(cdp_canvas.validate_canvas_url("https://canvaz.scdn.co/a b.mp4"), "")
        self.assertEqual(cdp_canvas.validate_canvas_url("http://canvaz.scdn.co/a.mp4"), "")
        self.assertEqual(cdp_canvas.validate_canvas_url("https://user:pass@canvaz.scdn.co/a.mp4"), "")
        self.assertEqual(cdp_canvas.validate_canvas_url("https://canvaz.scdn.co:8443/a.mp4"), "")
        self.assertEqual(cdp_canvas.validate_canvas_url("https://canvaz.scdn.co./a.mp4"), "")
        self.assertEqual(cdp_canvas.validate_canvas_url("https://evil.example/a.mp4"), "")
        self.assertEqual(
            cdp_canvas.validate_canvas_url("https://sub.scdn.co/v.mp4"),
            "https://sub.scdn.co/v.mp4",
        )
        self.assertFalse(cdp_canvas.is_eco_suppressing_canvas(None))
        self.assertTrue(cdp_canvas.is_eco_suppressing_canvas({"animations_suspended": True}))

        for i in range(cdp_canvas.MAX_CANVAS_CACHE_ENTRIES + 2):
            cdp_canvas._cache_set(f"spotify:track:{i:022d}", f"https://canvaz.scdn.co/{i}.mp4")  # -- verify LRU cap
        self.assertEqual(len(cdp_canvas._canvas_cache), cdp_canvas.MAX_CANVAS_CACHE_ENTRIES)

        self.assertEqual(cdp_canvas.get_track_canvas_url("spotify:track:123", enabled=False)["reason"], "disabled")
        self.assertEqual(
            cdp_canvas.get_track_canvas_url(
                "spotify:track:123", enabled=True, eco_status={"status": "on_battery_active"}
            )["reason"],
            "eco_mode",
        )
        self.assertEqual(cdp_canvas.get_track_canvas_url("bad-uri", enabled=True)["reason"], "invalid_track_uri")
        self.assertEqual(
            cdp_canvas.get_track_canvas_url(
                "spotify:track:abc123", enabled=True, eval_fn=lambda *_a, **_k: {"ok": False}
            )["reason"],
            "unavailable",
        )
        self.assertEqual(
            cdp_canvas.get_track_canvas_url(
                "spotify:track:abc124", enabled=True, eval_fn=lambda *_a, **_k: {"ok": True, "canvas_url": ""}
            )["reason"],
            "unavailable",
        )
        # Cached negative hit
        self.assertEqual(cdp_canvas.get_track_canvas_url("spotify:track:abc124", enabled=True)["reason"], "unavailable")
        # Invalid URL gets negatively cached
        self.assertEqual(
            cdp_canvas.get_track_canvas_url(
                "spotify:track:abc125",
                enabled=True,
                eval_fn=lambda *_a, **_k: {"ok": True, "url": "https://evil.example/x.mp4"},
            )["reason"],
            "invalid_url",
        )
        # Valid URL gets cached and returned
        ok_res = cdp_canvas.get_track_canvas_url(
            "spotify:track:abc126",
            enabled=True,
            eval_fn=lambda *_a, **_k: {"ok": True, "canvas_url": "https://canvaz.scdn.co/ok.mp4"},
        )
        self.assertEqual(ok_res["canvas_url"], "https://canvaz.scdn.co/ok.mp4")
        self.assertFalse(ok_res["fallback"])
        self.assertEqual(
            cdp_canvas.get_track_canvas_url("spotify:track:abc126", enabled=True)["canvas_url"],
            "https://canvaz.scdn.co/ok.mp4",
        )


class TestMprisWorkerLoop(unittest.IsolatedAsyncioTestCase):
    @unittest.skipIf(os.name == "nt", "POSIX-only: requires asyncio.open_unix_connection")
    async def test_worker_full_session_and_messages(self) -> None:
        stdin_lines = [
            "not-json\n",
            json.dumps({"type": "seeked", "position_us": 5000}) + "\n",
            json.dumps(
                {
                    "type": "state",
                    "position_us": 12000,
                    "snapshot": {
                        "PlaybackStatus": ["s", "Playing"],
                        "LoopStatus": ["s", "Track"],
                        "Shuffle": ["b", True],
                        "Volume": ["d", 0.7],
                        "Metadata": ["a{sv}", {"xesam:title": ["s", "Song"]}],
                    },
                    "changed": {
                        "PlaybackStatus": ["s", "Playing"],
                        "Metadata": ["a{sv}", {"xesam:title": ["s", "Song"]}],
                    },
                }
            )
            + "\n",
            "",
        ]
        stdin_buf = io.StringIO("".join(stdin_lines))
        stdout_buf = io.StringIO()

        fake_session = MagicMock()
        fake_session.register = AsyncMock()
        fake_session.emit_seeked = AsyncMock()
        fake_session.emit_properties_changed = AsyncMock()
        fake_session.update_position_anchor = MagicMock()
        fake_session.close = AsyncMock()

        async def capture_session(reader, writer, on_command):
            await on_command({"type": "cmd", "action": "play"})
            return fake_session

        def make_session(reader, writer, on_command):
            fake_session._on_cmd = on_command
            return fake_session

        with (
            patch.object(
                mpris_worker.asyncio, "open_unix_connection", new=AsyncMock(return_value=(MagicMock(), MagicMock()))
            ),
            patch.object(mpris_worker, "MprisDbusSession", side_effect=make_session),
            patch.object(mpris_worker.sys, "stdin", stdin_buf),
            patch.object(mpris_worker.sys, "stdout", stdout_buf),
        ):
            await mpris_worker._run_worker_main()  # -- test worker entrypoint loop

        out_lines = [json.loads(line) for line in stdout_buf.getvalue().strip().splitlines()]
        self.assertEqual(out_lines[0], {"type": "registered", "ok": True})
        fake_session.register.assert_awaited_once()
        fake_session.emit_seeked.assert_awaited_once_with(5000)
        fake_session.update_position_anchor.assert_called_once_with(12000)
        fake_session.emit_properties_changed.assert_awaited_once()
        fake_session.close.assert_awaited_once()

    @unittest.skipIf(os.name == "nt", "POSIX-only: requires asyncio.open_unix_connection")
    async def test_worker_registration_failures(self) -> None:
        # Failure after session creation closes session
        fake_session = MagicMock()
        fake_session.register = AsyncMock(side_effect=RuntimeError("dbus rejected"))
        fake_session.close = AsyncMock()
        stdout_buf = io.StringIO()
        with (
            patch.object(
                mpris_worker.asyncio, "open_unix_connection", new=AsyncMock(return_value=(MagicMock(), MagicMock()))
            ),
            patch.object(mpris_worker, "MprisDbusSession", return_value=fake_session),
            patch.object(mpris_worker.sys, "stdout", stdout_buf),
        ):
            await mpris_worker._run_worker_main()  # -- test registration failure cleanup
        fake_session.close.assert_awaited_once()
        self.assertFalse(json.loads(stdout_buf.getvalue().strip())["ok"])

        # Failure when session creation raises after open_unix_connection closes writer
        fake_writer = MagicMock()
        fake_writer.close.side_effect = OSError("already closed")
        stdout_buf2 = io.StringIO()
        with (
            patch.object(
                mpris_worker.asyncio, "open_unix_connection", new=AsyncMock(return_value=(MagicMock(), fake_writer))
            ),
            patch.object(mpris_worker, "MprisDbusSession", side_effect=RuntimeError("init boom")),
            patch.object(mpris_worker.sys, "stdout", stdout_buf2),
        ):
            await mpris_worker._run_worker_main()  # -- test writer cleanup on init error
        fake_writer.close.assert_called_once()
        self.assertFalse(json.loads(stdout_buf2.getvalue().strip())["ok"])


class TestCdpCacheAndOfflineAndSteamMode(unittest.TestCase):
    def test_cdp_cache_discovery_and_offline_roundtrip_and_errors(self) -> None:
        import tempfile

        from py_modules.integrations.cdp import cache as cdp_cache

        with tempfile.TemporaryDirectory() as tmp:
            disc_path = os.path.join(tmp, "sub", "disc.json")
            self.assertEqual(cdp_cache.load_discovery_mixes_cache(disc_path), {})
            cdp_cache.save_discovery_mixes_cache({"mix1": {"name": "Daily"}}, disc_path)
            self.assertEqual(cdp_cache.load_discovery_mixes_cache(disc_path), {"mix1": {"name": "Daily"}})

            # Corrupt JSON returns {}
            with open(disc_path, "w", encoding="utf-8") as f:
                f.write("{broken")
            self.assertEqual(cdp_cache.load_discovery_mixes_cache(disc_path), {})

            # Non-dict JSON returns {}
            with open(disc_path, "w", encoding="utf-8") as f:
                f.write("[]")
            self.assertEqual(cdp_cache.load_discovery_mixes_cache(disc_path), {})

            # Offline helpers
            self.assertEqual(cdp_cache._normalize_offline_progress("bad"), 0)
            self.assertEqual(cdp_cache._normalize_offline_progress(float("inf")), 0)
            self.assertEqual(cdp_cache._normalize_offline_progress(150), 100)
            self.assertEqual(cdp_cache._normalize_offline_state("complete"), "downloaded")
            self.assertEqual(cdp_cache._normalize_offline_state("syncing"), "downloading")
            self.assertEqual(cdp_cache._normalize_offline_state("low_space"), "paused_low_space")
            self.assertEqual(cdp_cache._normalize_offline_state("unknown", progress=100), "downloaded")
            self.assertEqual(cdp_cache._normalize_offline_state("unknown", progress=40), "downloading")
            self.assertEqual(cdp_cache._normalize_offline_state("unknown", progress=0), "not_downloaded")

            off_path = os.path.join(tmp, "off.json")
            self.assertEqual(cdp_cache.load_offline_downloads_cache(off_path), {})
            self.assertTrue(cdp_cache.save_offline_downloads_cache({"u1": {"progress": 10}}, off_path))
            self.assertEqual(cdp_cache.load_offline_downloads_cache(off_path)["u1"]["progress"], 10)
            self.assertTrue(cdp_cache._update_offline_cache_entry("u1", {"progress": 50}, off_path))
            self.assertEqual(cdp_cache.load_offline_downloads_cache(off_path)["u1"]["progress"], 50)
            self.assertTrue(cdp_cache._update_offline_cache_entry("u1", None, off_path))
            self.assertNotIn("u1", cdp_cache.load_offline_downloads_cache(off_path))

            with open(off_path, "w", encoding="utf-8") as f:
                f.write("{corrupt")
            self.assertEqual(cdp_cache.load_offline_downloads_cache(off_path), {})

            with patch.object(cdp_cache.os, "replace", side_effect=OSError("disk full")):
                self.assertFalse(cdp_cache._write_offline_cache_unlocked({"a": 1}, off_path))
                with self.assertRaises(OSError):
                    cdp_cache.save_discovery_mixes_cache({"a": 1}, disc_path)

    def test_cdp_offline_guardrail_and_empty_uri(self) -> None:
        from py_modules.integrations.cdp import offline as cdp_offline

        self.assertFalse(cdp_offline.cdp_set_offline_download("", True)["ok"])
        with patch.object(
            cdp_offline,
            "check_disk_guardrail",
            return_value={"allowed": False, "free_gb": 1.2, "min_free_gb": 3.0},
        ):
            res = cdp_offline.cdp_set_offline_download("spotify:playlist:abc", True)
        self.assertFalse(res["ok"])
        self.assertEqual(res["offline_state"], "paused_low_space")

    @unittest.skipIf(os.name == "nt", "POSIX-only: requires symlink privilege")
    def test_steam_mode_sysfs_and_detection_branches(self) -> None:
        import tempfile

        from py_modules.integrations.steam import mode as steam_mode

        with tempfile.TemporaryDirectory() as tmp:
            # Missing / empty connector status
            card = os.path.join(tmp, "card0-DP-1")
            os.makedirs(card)
            with open(os.path.join(card, "status"), "w", encoding="utf-8") as f:
                f.write("disconnected\n")
            self.assertFalse(steam_mode.probe_drm_connected(tmp))
            with open(os.path.join(card, "status"), "w", encoding="utf-8") as f:
                f.write("connected\n")
            self.assertTrue(steam_mode.probe_drm_connected(tmp))
            self.assertIsNone(steam_mode.probe_drm_connected(os.path.join(tmp, "missing")))

            # Non-connector file ignored
            with open(os.path.join(tmp, "version"), "w", encoding="utf-8") as f:
                f.write("1")
            # Symlink rejected
            link_path = os.path.join(tmp, "link_status")
            os.symlink(os.path.join(card, "status"), link_path)
            self.assertEqual(steam_mode._read_sysfs_status(link_path), "")
            self.assertEqual(steam_mode._read_sysfs_status(os.path.join(tmp, "nope")), "")

        with patch.object(steam_mode, "read_power_supply_state", side_effect=RuntimeError("no sysfs")):
            self.assertIsNone(steam_mode._resolve_has_battery(None))

        self.assertEqual(steam_mode.detect_steamos_mode(env={}, drm_connected=False, has_battery=False), "headless")
        self.assertEqual(steam_mode.detect_steamos_mode(env={}, drm_connected=True, has_battery=True), "headless")
        self.assertEqual(
            steam_mode.detect_steamos_mode(env={"WAYLAND_DISPLAY": "wayland-0"}, drm_connected=True, has_battery=True),
            "desktop",
        )
        self.assertEqual(steam_mode.get_mode_adaptation("invalid")["mode"], "headless")
