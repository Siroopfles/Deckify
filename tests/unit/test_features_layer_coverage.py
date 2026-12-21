"""Targeted behavioral coverage tests for py_modules/features/ (TEST-08, D-02).

Uses FakeClock for all timer/poller waits and public seams wherever possible.
Covers missing branches in:
- py_modules/features/local_music/__init__.py
- py_modules/features/voice/intent.py
- py_modules/features/wol.py
- py_modules/features/pocket_mode.py
- py_modules/features/sleep_timer.py
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from conftest import FakeClock

from py_modules.features import pocket_mode, sleep_timer, wol
from py_modules.features.local_music import LocalMusicScanner, _UnmountedPreservingStorage
from py_modules.features.voice import intent


class TestLocalMusicInitCoverage(unittest.TestCase):
    def test_filtered_storage_proxy_all_unmounted_returns_none(self) -> None:
        inner = MagicMock()
        proxy = _UnmountedPreservingStorage(inner, ["/run/media/mmcblk0p1"])
        self.assertIsNone(proxy.delete_local_tracks_by_paths(["/run/media/mmcblk0p1/song.mp3"]))
        inner.delete_local_tracks_by_paths.assert_not_called()

    def test_scanner_scan_include_defaults_false(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            scanner = LocalMusicScanner(storage=None, extra_dirs=[td])
            res = scanner.scan(include_defaults=False)
            self.assertEqual(res["scanned"], 0)
            self.assertEqual(len(res["folders"]), 1)
            self.assertFalse(res["folders"][0]["is_default"])


class TestVoiceIntentCoverage(unittest.TestCase):
    def test_empty_after_filler_and_prefix_only_intents(self) -> None:
        self.assertEqual(intent.parse_voice_intent("please ")["intent"], "search")
        self.assertEqual(intent.parse_voice_intent("play please")["intent"], "search")
        self.assertEqual(intent.parse_voice_intent("search for")["intent"], "search")
        self.assertEqual(intent.parse_voice_intent("search for please")["intent"], "search")
        self.assertEqual(intent.parse_voice_intent("")["intent"], "unknown")
        self.assertEqual(intent.parse_voice_intent("   ")["intent"], "unknown")


class TestWolCoverage(unittest.TestCase):
    def test_validate_ipv4_and_normalize_edge_cases(self) -> None:
        with self.assertRaises(ValueError):
            wol._validate_ipv4("   ")
        self.assertEqual(wol.normalize_wol_hosts("not-a-list"), [])
        many = [{"mac": f"AA:BB:CC:DD:EE:{i:02X}"} for i in range(wol.MAX_WOL_HOSTS + 3)]
        self.assertEqual(len(wol.normalize_wol_hosts(many)), wol.MAX_WOL_HOSTS)
        res = wol.normalize_wol_hosts(
            [
                {"mac": "AA:BB:CC:DD:EE:01", "broadcast_ip": "not-an-ip"},
                {"mac": "AA:BB:CC:DD:EE:02", "port": None, "check_host": "bad host!!"},
                {"mac": "AA:BB:CC:DD:EE:03", "port": 99999},
                {"mac": "AA:BB:CC:DD:EE:04", "check_port": "invalid"},
            ]
        )
        self.assertEqual(len(res), 2)
        self.assertEqual(res[0]["port"], wol.DEFAULT_WOL_PORT)
        self.assertEqual(res[0]["check_host"], "")
        self.assertEqual(res[1]["check_port"], wol.DEFAULT_CHECK_PORT)

    def test_send_magic_packet_oserror_and_check_host_branches(self) -> None:
        def _failing_socket(*_a, **_kw):
            raise OSError("network down")

        res = wol.send_magic_packet("AA:BB:CC:DD:EE:FF", socket_factory=_failing_socket)
        self.assertFalse(res["ok"])

        # Ping fallback when TCP fails and ping returns 0 vs non-zero vs OSError vs disabled
        with patch("socket.create_connection", side_effect=OSError("closed")):
            ok_ping = wol.check_host_reachable(
                "192.168.1.50",
                check_port=99999,
                use_ping_fallback=True,
                run_cmd=lambda *_a, **_kw: SimpleNamespace(returncode=0),
            )
            self.assertTrue(ok_ping["reachable"])
            self.assertEqual(ok_ping["method"], "ping")

            def _raise_ping(*_a, **_kw):
                raise subprocess.TimeoutExpired(cmd="ping", timeout=1)

            err_ping = wol.check_host_reachable(
                "192.168.1.50",
                check_port=22,
                use_ping_fallback=True,
                run_cmd=_raise_ping,
            )
            self.assertFalse(err_ping["reachable"])
            self.assertEqual(err_ping["method"], "none")

            no_ping = wol.check_host_reachable(
                "192.168.1.50",
                check_port=22,
                use_ping_fallback=False,
            )
            self.assertFalse(no_ping["reachable"])
            self.assertEqual(no_ping["method"], "none")


class TestPocketModeCoverage(unittest.TestCase):
    @unittest.skipIf(os.name == "nt", "POSIX-only: sysfs/symlink behavior")
    def test_pocket_mode_edge_branches(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td) / "backlight"
            dev = root / "amdgpu_bl0"
            dev.mkdir(parents=True)
            (dev / "brightness").write_text("50\n", encoding="utf-8")
            (dev / "max_brightness").write_text("100\n", encoding="utf-8")
            snap = Path(td) / "snap.json"

            svc = pocket_mode.PocketModeService(
                backlight_root=str(root),
                snapshot_path=str(snap),
                run_cmd=lambda *_a, **_kw: SimpleNamespace(returncode=1),
            )

            # _is_within_backlight_root ValueError/OSError branch
            with patch("os.path.commonpath", side_effect=ValueError("cross-drive")):
                self.assertFalse(svc._is_within_backlight_root(str(dev)))  # -- testing internal root guard

            # _open_sysfs non-backlight attr rejected
            with self.assertRaises(ValueError):
                svc._open_sysfs(str(dev / "other"), os.O_RDONLY)  # -- testing allowlist guard

            # _set_brightness_via_brightnessctl error branch
            def _boom(*_a, **_kw):
                raise subprocess.TimeoutExpired(cmd="brightnessctl", timeout=3)

            svc_err = pocket_mode.PocketModeService(
                backlight_root=str(root),
                snapshot_path=str(snap),
                run_cmd=_boom,
            )
            self.assertFalse(svc_err._set_brightness_via_brightnessctl(10))  # -- testing timeout fallback

            # _apply_brightness falls back to brightnessctl when write fails
            with patch.object(svc, "_write_sysfs_int", return_value=False):  # -- simulate read-only sysfs
                self.assertFalse(svc._apply_brightness(str(dev), 10))  # -- simulate read-only sysfs

            # detect_backlight_dir skips non-dir, out-of-root, OSError, and missing root
            (root / "file.txt").write_text("x", encoding="utf-8")
            with patch.object(svc, "_is_within_backlight_root", return_value=False):  # -- simulate escaped symlink
                self.assertIsNone(svc.detect_backlight_dir())
            with patch("os.scandir", side_effect=OSError("no access")):
                self.assertIsNone(svc.detect_backlight_dir())

            # _compute_target_brightness invalid dim_percent falls back to default
            self.assertEqual(svc._compute_target_brightness(100, "invalid"), 2)  # -- testing invalid input fallback
            self.assertEqual(svc._compute_target_brightness(100, 0), 0)  # -- testing zero dim ratio

            # enter() restores previous brightness when _apply_brightness raises
            with patch.object(
                svc, "_apply_brightness", side_effect=[RuntimeError("hw"), True]
            ) as m_app:  # -- test rollback
                with self.assertRaises(RuntimeError):
                    svc.enter()
                self.assertEqual(m_app.call_count, 2)

            # enter() with controlled=False leaves backlight_controlled False
            with patch.object(svc, "_apply_brightness", return_value=False):  # -- test write failure path
                res = svc.enter()
                self.assertFalse(res["backlight_controlled"])

            # exit() with non-controlled snapshot skips restore
            snap.write_text(
                json.dumps({"active": True, "backlight_controlled": False, "previous_brightness": 50}),
                encoding="utf-8",
            )
            self.assertFalse(svc.exit()["restored"])

            # get_status() when snapshot does not exist
            snap.unlink()
            self.assertFalse(svc.get_status()["active"])


class TestSleepTimerCoverage(unittest.IsolatedAsyncioTestCase):
    @unittest.skipIf(os.name == "nt", "POSIX-only: requires time.clock_gettime")
    async def test_monotonic_now_fallback_when_boottime_fails(self) -> None:
        with patch("time.clock_gettime", side_effect=OSError("unsupported")):
            val = sleep_timer.monotonic_now()
            self.assertIsInstance(val, float)

    async def test_get_status_from_plugin_end_of_track_and_cancel_disabled(self) -> None:
        plugin = SimpleNamespace(
            _sleep_timer_task=asyncio.create_task(asyncio.Event().wait()),
            _sleep_timer_end=100.0,
            _sleep_timer_shutdown=True,
            _sleep_timer_end_of_track=True,
            _sleep_timer_fading=False,
            _last_event={"duration_ms": 10000, "position_ms": 2000},
            _poll_track_id="t1",
            _poll_play_state="playing",
            _poll_duration_ms=0,
            _poll_progress_ms=0,
            _poll_updated_at=0.0,
            _volume_fader=None,
            control_playback=AsyncMock(),
        )
        try:
            reg = MagicMock()
            reg.is_enabled.return_value = False
            ctx = SimpleNamespace(plugin=plugin, settings={}, feature_registry=reg, logger=MagicMock())
            mgr = sleep_timer.SleepTimerManager(ctx, plugin=plugin)
            status = mgr.get_status()
            self.assertTrue(status["active"])
            self.assertEqual(status["remaining_seconds"], 8)

            # end_of_track with duration <= position keeps remaining_seconds = 0
            plugin._last_event = {"duration_ms": 1000, "position_ms": 2000}
            self.assertEqual(mgr.get_status()["remaining_seconds"], 0)

            # set_timer rejected when feature disabled
            self.assertFalse((await mgr.set_timer(minutes=5))["ok"])

            # set_timer end_of_track=True sets _end = 0.0
            reg.is_enabled.return_value = True
            with FakeClock(auto_advance=False):
                res = await mgr.set_timer(minutes=0, end_of_track=True)
                self.assertTrue(res["ok"])
                self.assertEqual(mgr._end, 0.0)
                await mgr.stop()
        finally:
            if plugin._sleep_timer_task is not None and not plugin._sleep_timer_task.done():
                plugin._sleep_timer_task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await plugin._sleep_timer_task

    async def test_worker_end_of_track_unknown_duration_and_exception_branch(self) -> None:
        fader = SimpleNamespace(_sleep_locked=True, release_sleep_lock=AsyncMock())
        plugin = SimpleNamespace(
            _poll_track_id="t1",
            _poll_play_state="playing",
            _poll_duration_ms=0,
            _poll_progress_ms=0,
            _poll_updated_at=0.0,
            _volume_fader=fader,
            control_playback=AsyncMock(side_effect=RuntimeError("rpc fail")),
        )
        ctx = SimpleNamespace(
            plugin=plugin,
            settings={"sleep_timer_fade_enabled": False},
            feature_registry=None,
            logger=MagicMock(),
        )
        mgr = sleep_timer.SleepTimerManager(ctx, plugin=plugin)
        mgr._end_of_track = True
        with FakeClock(auto_advance=False) as clock:
            task = asyncio.create_task(mgr._worker(generation=mgr._generation))
            await asyncio.sleep(0)
            plugin._poll_play_state = "paused"
            clock.advance(0.3)
            await task
        fader.release_sleep_lock.assert_awaited_once_with(0.0, wait=False)

        # Fade loop sleeps when _end - fade_duration > monotonic_now()
        fader2 = SimpleNamespace(
            _sleep_locked=False,
            start_sleep_fade=AsyncMock(),
            release_sleep_lock=AsyncMock(),
        )
        plugin2 = SimpleNamespace(
            _poll_track_id="t1",
            _poll_play_state="playing",
            _volume_fader=fader2,
            control_playback=AsyncMock(),
        )
        ctx2 = SimpleNamespace(
            plugin=plugin2,
            settings={"sleep_timer_fade_enabled": True, "sleep_timer_fade_duration": 5},
            feature_registry=None,
            logger=MagicMock(),
        )
        mgr2 = sleep_timer.SleepTimerManager(ctx2, plugin=plugin2)
        with FakeClock(auto_advance=False) as clock:
            mgr2._end = sleep_timer.monotonic_now() + 7.0
            task2 = asyncio.create_task(mgr2._worker(generation=mgr2._generation))
            for _ in range(10):
                await asyncio.sleep(0)
                if task2.done():
                    break
                clock.advance(2.0)
            await task2
        fader2.start_sleep_fade.assert_awaited_once()
        fader2.release_sleep_lock.assert_awaited_once_with(0.0, wait=True)
