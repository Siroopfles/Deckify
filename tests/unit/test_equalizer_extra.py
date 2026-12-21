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
    from py_modules.core import config as common
from py_modules.features import equalizer

import main  # noqa: E402,F401  (decky stub: tests/conftest.py)


class TestEqualizerPriorityOverrides(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.plugin = main.Plugin()
        self.plugin._token_refresh_lock = asyncio.Lock()
        self.plugin._settings = dict(common.DEFAULT_SETTINGS)
        self.plugin._equalizer_manager = MagicMock()

    def test_filter_chain_conf_has_no_pipewire_quantum_overrides(self):
        conf = equalizer.generate_filter_chain_conf([1.0] * 10, target_sink="alsa_output.pci-0000_04_00.6.acp5x")
        self.assertIn("libpipewire-module-filter-chain", conf)
        self.assertNotIn("quantum", conf.lower())
        self.assertNotIn("node.latency", conf.lower())

    async def test_bt_profile_baseline_and_game_override_priority(self):
        self.plugin._settings["eq_preset"] = "vocal"
        self.plugin._settings["eq_preamp_mode"] = "auto"
        self.plugin._settings["eq_preamp_db"] = 0.0
        mgr = equalizer.EqualizerManager(self.plugin)
        applied: list[tuple[str, list[float] | None, str, float | None]] = []

        async def fake_apply(preset, custom_bands=None):
            mode, db = mgr.get_effective_preamp()
            applied.append((preset, custom_bands, mode, db))
            return {"ok": True, "preset": preset}

        with patch.object(mgr, "apply_preset", side_effect=fake_apply):
            # 1. BT profile applies immediately when no game override is active
            bt_bands = [3.0, 2.0] + [0.0] * 8
            ok = await mgr.set_bt_profile_override("custom", bt_bands, preamp_mode="manual", preamp_db=-2.0)
            self.assertTrue(ok)
            self.assertEqual(mgr.get_effective_preamp(), ("manual", -2.0))
            self.assertEqual(applied[-1], ("custom", bt_bands, "manual", -2.0))

            # 2. Game ephemeral override takes precedence over BT profile
            await mgr.apply_ephemeral_preset("gaming", app_id=1091500, app_name="Cyberpunk 2077")
            self.assertTrue(mgr.has_ephemeral_override)
            self.assertEqual(applied[-1][0], "gaming")

            # 3. BT reconnect while game is active defers live apply (returns False)
            new_bt_bands = [5.0, 4.0] + [0.0] * 8
            deferred = await mgr.set_bt_profile_override(
                "tv_soundbar", new_bt_bands, preamp_mode="manual", preamp_db=-3.0
            )
            self.assertFalse(deferred)
            self.assertEqual(applied[-1][0], "gaming")

            # 4. Game exit restores BT profile EQ/preamp instead of global "vocal"
            await mgr.clear_ephemeral_override()
            self.assertFalse(mgr.has_ephemeral_override)
            self.assertEqual(applied[-1], ("tv_soundbar", new_bt_bands, "manual", -3.0))

            # 5. BT disconnect restores global EQ and global preamp
            restored = await mgr.clear_bt_profile_override()
            self.assertTrue(restored)
            self.assertEqual(mgr.get_effective_preamp(), ("auto", 0.0))
            self.assertEqual(applied[-1], ("vocal", None, "auto", 0.0))


if __name__ == "__main__":
    unittest.main()
