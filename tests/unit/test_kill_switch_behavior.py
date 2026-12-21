"""Behavioral tests for FeatureRegistry kill-switches and quarantine (TEST-06, D-01).

Verifies that disabling or quarantining a specific optional feature affects
only that feature (never a hardcoded unrelated category), persists settings,
stops/starts lifecycle hooks, and emits ``feature_quarantined`` on failure.
"""

from __future__ import annotations

import logging
import unittest
from unittest.mock import AsyncMock, MagicMock

from py_modules.contracts.features import OPTIONAL_FEATURE_IDS
from py_modules.core.app_context import AppContext
from py_modules.core.feature_registry import FeatureRegistry


def _make_context(switches: dict[str, bool] | None = None) -> tuple[AppContext, MagicMock, AsyncMock]:
    settings: dict = {}
    if switches is not None:
        settings["feature_kill_switches"] = dict(switches)
    persist = MagicMock()
    emit = AsyncMock()
    ctx = AppContext(
        settings=settings,
        logger=logging.getLogger("deckify.test.kill_switch"),
        save_settings=persist,
        emit=emit,
    )
    return ctx, persist, emit


class TestKillSwitchBehavior(unittest.IsolatedAsyncioTestCase):
    """Per-feature kill-switch isolation, lifecycle toggling, and quarantine."""

    def test_disabling_one_feature_leaves_all_others_enabled(self) -> None:
        target = "mpris"
        ctx, _, _ = _make_context({target: False})
        reg = FeatureRegistry(ctx)

        self.assertFalse(reg.is_enabled(target))
        for fid in OPTIONAL_FEATURE_IDS:
            if fid != target:
                self.assertTrue(reg.is_enabled(fid), f"{fid} must stay enabled when only {target} is disabled")

        statuses = {s["feature_id"]: s for s in reg.get_statuses()}
        self.assertFalse(statuses[target]["enabled"])
        self.assertTrue(statuses["spectrum"]["enabled"])
        self.assertTrue(statuses["soundtrack"]["enabled"])

    async def test_start_all_and_set_enabled_toggle_only_targeted_feature(self) -> None:
        ctx, persist, _ = _make_context({"spectrum": False})
        reg = FeatureRegistry(ctx)

        spectrum_start, spectrum_stop = AsyncMock(), AsyncMock()
        mpris_start, mpris_stop = AsyncMock(), AsyncMock()
        reg.register("spectrum", start_fn=spectrum_start, stop_fn=spectrum_stop)
        reg.register("mpris", start_fn=mpris_start, stop_fn=mpris_stop)

        await reg.start_all()
        spectrum_start.assert_not_awaited()
        mpris_start.assert_awaited_once()

        # Disable running feature -> stops only mpris and persists
        res_off = await reg.set_enabled("mpris", False)
        self.assertTrue(res_off["ok"])
        self.assertFalse(res_off["feature"]["enabled"])
        self.assertFalse(res_off["feature"]["running"])
        mpris_stop.assert_awaited_once()
        self.assertFalse(ctx.settings["feature_kill_switches"]["mpris"])
        persist.assert_called()

        # Re-enable spectrum -> starts only spectrum
        res_on = await reg.set_enabled("spectrum", True)
        self.assertTrue(res_on["ok"])
        self.assertTrue(res_on["feature"]["enabled"])
        self.assertTrue(res_on["feature"]["running"])
        spectrum_start.assert_awaited_once()
        self.assertFalse(reg.is_enabled("mpris"))

    async def test_run_guarded_async_quarantines_only_failing_feature(self) -> None:
        ctx, _, emit = _make_context()
        reg = FeatureRegistry(ctx)

        async def boom() -> str:
            raise RuntimeError("sensor disconnected")

        fallback = await reg.run_guarded_async("soundtrack", boom, default="fallback")
        self.assertEqual(fallback, "fallback")
        self.assertFalse(reg.is_enabled("soundtrack"))
        self.assertTrue(reg.is_enabled("mpris"))

        statuses = {s["feature_id"]: s for s in reg.get_statuses()}
        self.assertTrue(statuses["soundtrack"]["quarantined"])
        self.assertEqual(statuses["soundtrack"]["last_error"], "sensor disconnected")
        self.assertFalse(statuses["mpris"]["quarantined"])
        emit.assert_awaited_once()
        self.assertEqual(emit.call_args[0][0], "feature_quarantined")
        self.assertEqual(emit.call_args[0][1]["feature_id"], "soundtrack")

        # Subsequent guarded calls skip execution while quarantined
        should_not_run = AsyncMock(return_value="bad")
        skipped = await reg.run_guarded_async("soundtrack", should_not_run, default="safe")
        self.assertEqual(skipped, "safe")
        should_not_run.assert_not_awaited()

    async def test_unknown_feature_id_rejected(self) -> None:
        ctx, persist, _ = _make_context()
        reg = FeatureRegistry(ctx)

        self.assertFalse(reg.is_enabled("nonexistent_feature"))
        res = await reg.set_enabled("nonexistent_feature", False)
        self.assertFalse(res["ok"])
        self.assertIn("Unknown feature", res["error"])
        persist.assert_not_called()


if __name__ == "__main__":
    unittest.main()
