"""Unit tests for monotonic SleepTimerManager and steam/system.py delegation (BUG-05, BUG-06)."""

import asyncio
import logging
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from py_modules.core.app_context import AppContext
from py_modules.features.sleep_timer import SleepTimerManager
from py_modules.integrations.steam import system as steam_system


def _make_plugin() -> SimpleNamespace:
    return SimpleNamespace(
        _settings={"sleep_timer_fade_enabled": False, "sleep_timer_fade_duration": 30},
        _sleep_timer_task=None,
        _sleep_timer_end=0.0,
        _sleep_timer_shutdown=False,
        _sleep_timer_end_of_track=False,
        _sleep_timer_initial_track_id=None,
        _sleep_timer_fading=False,
        _poll_track_id="track-1",
        _poll_play_state="playing",
        _poll_duration_ms=180000,
        _poll_progress_ms=60000,
        _poll_updated_at=0.0,
        _last_event={},
        _volume_fader=None,
        control_playback=AsyncMock(return_value={"ok": True}),
        _shutdown_system=AsyncMock(return_value={"ok": True}),
    )


class TestSleepTimerMonotonic(unittest.IsolatedAsyncioTestCase):
    def test_steam_system_has_no_legacy_sleep_timer_worker(self) -> None:
        """BUG-06: duplicate sleep_timer_worker must not exist in steam/system.py."""
        self.assertFalse(hasattr(steam_system, "sleep_timer_worker"))

    async def test_steam_system_delegates_to_sleep_timer_manager(self) -> None:
        """BUG-06: steam.system set_sleep_timer/get_sleep_timer_status delegate to SleepTimerManager."""
        plugin = _make_plugin()
        ctx = AppContext(plugin=plugin, settings=plugin._settings, logger=logging.getLogger("test"))
        mgr = SleepTimerManager(ctx, plugin=plugin)
        plugin._sleep_timer_manager = mgr

        res = await steam_system.set_sleep_timer(plugin, minutes=5, shutdown_on_finish=False)
        self.assertTrue(res["ok"])
        self.assertTrue(res["sleep_timer"]["active"])
        self.assertIsNotNone(mgr._task)

        status = steam_system.get_sleep_timer_status(plugin)
        self.assertTrue(status["active"])
        self.assertGreaterEqual(status["remaining_seconds"], 295)
        self.assertLessEqual(status["remaining_seconds"], 300)

        cancel = await steam_system.set_sleep_timer(plugin, minutes=0)
        self.assertTrue(cancel["ok"])
        self.assertFalse(cancel["sleep_timer"]["active"])

    async def test_monotonic_clock_ntp_jump_resilience(self) -> None:
        """BUG-05: wall-clock NTP jumps must not corrupt sleep timer
        remaining time or trigger early pause.
        """
        plugin = _make_plugin()
        ctx = AppContext(plugin=plugin, settings=plugin._settings, logger=logging.getLogger("test"))
        mgr = SleepTimerManager(ctx, plugin=plugin)

        mono_val = [1000.0]
        wall_val = [1_700_000_000.0]

        def fake_mono() -> float:
            return mono_val[0]

        def fake_wall() -> float:
            return wall_val[0]

        with (
            patch("py_modules.features.sleep_timer.monotonic_now", side_effect=fake_mono),
            patch("py_modules.features.sleep_timer.time.time", side_effect=fake_wall),
        ):
            res = await mgr.set_timer(minutes=10)
            self.assertTrue(res["ok"])
            self.assertEqual(res["sleep_timer"]["remaining_seconds"], 600)

            # Simulate a +1 hour NTP forward jump while monotonic clock only advances 5s
            wall_val[0] += 3600.0
            mono_val[0] += 5.0
            status_fwd = mgr.get_status()
            self.assertTrue(status_fwd["active"])
            self.assertEqual(status_fwd["remaining_seconds"], 595)
            plugin.control_playback.assert_not_awaited()

            # Simulate a -2 hour NTP backward jump while monotonic clock advances 5s more
            wall_val[0] -= 7200.0
            mono_val[0] += 5.0
            status_bwd = mgr.get_status()
            self.assertTrue(status_bwd["active"])
            self.assertEqual(status_bwd["remaining_seconds"], 590)
            plugin.control_playback.assert_not_awaited()

            # Cancel cleanly
            await mgr.stop()
            await asyncio.sleep(0)
            self.assertFalse(mgr.get_status()["active"])


if __name__ == "__main__":
    unittest.main()
