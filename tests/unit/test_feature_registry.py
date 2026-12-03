import tempfile
from types import SimpleNamespace
import unittest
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
    from py_modules.contracts.features import OPTIONAL_FEATURE_IDS
    from py_modules.core.app_context import AppContext
    from py_modules.core.config import sanitize_feature_kill_switches
    from py_modules.core.feature_registry import FeatureRegistry
    from py_modules.features.sleep_timer import SleepTimerManager


class TestFeatureRegistry(unittest.IsolatedAsyncioTestCase):
    def _make_ctx(self, settings=None):
        self.saved = []
        self.logger = MagicMock()
        self.emit = AsyncMock()
        ctx = AppContext(
            settings=settings if settings is not None else {},
            save_settings=lambda data: self.saved.append(dict(data)),
            logger=self.logger,
            emit=self.emit,
        )
        registry = FeatureRegistry(ctx)
        ctx.feature_registry = registry
        return ctx, registry

    def test_defaults_all_12_features_enabled_when_missing_or_empty(self):
        self.assertEqual(len(OPTIONAL_FEATURE_IDS), 12)
        for initial_settings in ({}, {"feature_kill_switches": {}}, {"feature_kill_switches": None}):
            _, registry = self._make_ctx(settings=initial_settings)
            statuses = registry.get_statuses()
            self.assertEqual([s["feature_id"] for s in statuses], list(OPTIONAL_FEATURE_IDS))
            for status in statuses:
                self.assertTrue(status["enabled"], f"{status['feature_id']} should default to enabled")
                self.assertFalse(status["quarantined"])
                self.assertIsNone(status["last_error"])

        self.assertEqual(
            sanitize_feature_kill_switches({}),
            {fid: True for fid in OPTIONAL_FEATURE_IDS},
        )

    async def test_live_toggle_calls_stop_and_start_without_reload(self):
        _, registry = self._make_ctx()
        starts = 0
        stops = 0

        def start_fn():
            nonlocal starts
            starts += 1

        async def stop_fn():
            nonlocal stops
            stops += 1

        registry.register("sleep_timer", start_fn=start_fn, stop_fn=stop_fn)
        await registry.start_all()
        self.assertEqual(starts, 1)
        self.assertEqual(stops, 0)

        res_off = await registry.set_enabled("sleep_timer", False)
        self.assertTrue(res_off["ok"])
        self.assertFalse(res_off["feature"]["enabled"])
        self.assertFalse(res_off["feature"]["running"])
        self.assertEqual(stops, 1)
        self.assertFalse(self.saved[-1]["feature_kill_switches"]["sleep_timer"])

        res_on = await registry.set_enabled("sleep_timer", True)
        self.assertTrue(res_on["ok"])
        self.assertTrue(res_on["feature"]["enabled"])
        self.assertTrue(res_on["feature"]["running"])
        self.assertEqual(starts, 2)
        self.assertTrue(self.saved[-1]["feature_kill_switches"]["sleep_timer"])

    async def test_unknown_feature_id_rejected_cleanly(self):
        _, registry = self._make_ctx()
        res = await registry.set_enabled("not_a_real_feature", False)
        self.assertFalse(res["ok"])
        self.assertIn("Unknown feature", res["error"])
        self.assertEqual(self.saved, [])

        with self.assertRaises(ValueError):
            registry.register("not_a_real_feature", start_fn=lambda: None)

    async def test_crashing_start_or_run_guarded_quarantines_only_failing_feature(self):
        _, registry = self._make_ctx()
        healthy_started = False

        def crash_start():
            raise RuntimeError("boom on start")

        def healthy_start():
            nonlocal healthy_started
            healthy_started = True

        registry.register("eco", start_fn=crash_start)
        registry.register("dock", start_fn=healthy_start)
        await registry.start_all()

        self.assertTrue(healthy_started)
        self.assertFalse(registry.is_enabled("eco"))
        self.assertTrue(registry.is_enabled("dock"))

        statuses = {s["feature_id"]: s for s in registry.get_statuses()}
        self.assertTrue(statuses["eco"]["quarantined"])
        self.assertFalse(statuses["eco"]["running"])
        self.assertIn("boom on start", statuses["eco"]["last_error"])
        self.assertTrue(statuses["dock"]["running"])
        self.assertFalse(statuses["dock"]["quarantined"])
        self.logger.error.assert_called()
        self.emit.assert_awaited_once()

        def crash_runtime():
            raise ValueError("runtime failure")

        out = registry.run_guarded("spectrum", crash_runtime, default="fallback")
        self.assertEqual(out, "fallback")
        self.assertFalse(registry.is_enabled("spectrum"))
        # Subsequent run_guarded skips without crashing
        self.assertEqual(registry.run_guarded("spectrum", lambda: "never", default="skip"), "skip")

    async def test_sleep_timer_manager_respects_kill_switch(self):
        ctx, registry = self._make_ctx()
        mgr = SleepTimerManager(ctx)
        registry.register("sleep_timer", start_fn=mgr.start, stop_fn=mgr.stop)
        await registry.start_all()
        self.assertTrue(mgr._running)

        await registry.set_enabled("sleep_timer", False)
        self.assertFalse(mgr._running)

        res = await mgr.set_timer(minutes=5)
        self.assertFalse(res["ok"])
        self.assertIn("disabled", res["error"].lower())


if __name__ == "__main__":
    unittest.main()
