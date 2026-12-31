import asyncio
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

with patch.dict(
    "sys.modules",
    {
        "decky": SimpleNamespace(
            DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
            logger=MagicMock(),
            emit=AsyncMock(),
        )
    },
):
    from py_modules.features import dock

import main  # noqa: E402  (decky stub: tests/conftest.py)


class TestDockWatchdogRecovery(unittest.IsolatedAsyncioTestCase):
    async def test_monitor_loop_resets_running_on_early_exit(self):
        plugin = SimpleNamespace(_settings={}, _equalizer_manager=None)
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._running = True

        with patch.object(dock.shutil, "which", return_value=None):
            await switcher._monitor_loop()

        self.assertFalse(switcher._running)

    async def test_start_restarts_when_monitor_task_done(self):
        plugin = SimpleNamespace(_settings={}, _equalizer_manager=None)
        switcher = dock.DockAudioSwitcher(plugin)
        done_task = asyncio.create_task(asyncio.sleep(0))
        await done_task
        switcher._running = True
        switcher._monitor_task = done_task

        with patch.object(
            switcher, "_monitor_loop", new=AsyncMock()
        ):  # -- avoid spawning real pactl monitor loop in unit test
            switcher.start()
            new_task = switcher._monitor_task
            self.assertIsNotNone(new_task)
            self.assertIsNot(new_task, done_task)
            await new_task

    async def test_watchdog_restarts_dock_switcher_synchronously(self):
        plugin = main.Plugin()
        plugin._settings = {"dock_auto_switch_enabled": True}
        done_task = MagicMock()
        done_task.done.return_value = True
        dock_sw = MagicMock()
        dock_sw._monitor_task = done_task
        dock_sw.start = MagicMock(return_value=None)
        plugin._dock_switcher = dock_sw
        plugin._suspend_monitor = None
        plugin._event_server = None

        sleep_calls = 0

        async def _fake_sleep(_secs):
            nonlocal sleep_calls
            sleep_calls += 1
            if sleep_calls == 1:
                return None
            raise asyncio.CancelledError()

        with (
            patch.object(main.asyncio, "sleep", side_effect=_fake_sleep),
            patch.object(main.decky.logger, "warning") as m_warn,
        ):
            await plugin._periodic_watchdog()

        dock_sw.start.assert_called_once_with()
        m_warn.assert_not_called()

    async def test_watchdog_restarts_dock_switcher_when_auto_switch_disabled(self):
        plugin = main.Plugin()
        plugin._settings = {"dock_auto_switch_enabled": False}
        done_task = MagicMock()
        done_task.done.return_value = True
        dock_sw = MagicMock()
        dock_sw._monitor_task = done_task
        dock_sw.start = MagicMock(return_value=None)
        plugin._dock_switcher = dock_sw
        plugin._suspend_monitor = None
        plugin._event_server = None

        sleep_calls = 0

        async def _fake_sleep(_secs):
            nonlocal sleep_calls
            sleep_calls += 1
            if sleep_calls == 1:
                return None
            raise asyncio.CancelledError()

        with (
            patch.object(main.asyncio, "sleep", side_effect=_fake_sleep),
            patch.object(main.decky.logger, "warning") as m_warn,
        ):
            await plugin._periodic_watchdog()

        dock_sw.start.assert_called_once_with()
        m_warn.assert_not_called()
