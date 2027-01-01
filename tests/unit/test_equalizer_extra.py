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
import main  # noqa: E402,F401  (decky stub: tests/conftest.py)
from py_modules.features import equalizer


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

    async def test_apply_preamp_acquires_lock_and_preserves_precedence(self):
        self.plugin._settings["eq_preset"] = "vocal"
        mgr = equalizer.EqualizerManager(self.plugin)
        mgr._process = MagicMock(poll=lambda: None)
        applied_bands: list[list[float]] = []

        async def fake_pw_cli(bands):
            self.assertTrue(mgr._lock.locked(), "apply_preamp must hold _lock")
            applied_bands.append(list(bands))
            return True

        with patch.object(mgr, "_apply_pw_cli_params", side_effect=fake_pw_cli):  # -- mock internal seam
            # 1. Active bands take priority
            active = [1.0] * 10
            mgr._active_bands = active
            mgr._ephemeral_preset = "custom"
            mgr._ephemeral_bands = [2.0] * 10
            mgr._bt_profile_bands = [3.0] * 10
            res = await mgr.apply_preamp()
            self.assertEqual(res, {"ok": True, "applied": True})
            self.assertEqual(applied_bands[-1], active)

            # 2. Ephemeral game bands over BT when _active_bands is None
            mgr._active_bands = None
            res = await mgr.apply_preamp()
            self.assertEqual(res, {"ok": True, "applied": True})
            self.assertEqual(applied_bands[-1], [2.0] * 10)

            # 3. BT bands over global when no game override
            mgr._ephemeral_preset = None
            mgr._ephemeral_bands = None
            res = await mgr.apply_preamp()
            self.assertEqual(res, {"ok": True, "applied": True})
            self.assertEqual(applied_bands[-1], [3.0] * 10)

            # 4. Global preset fallback when neither game nor BT bands set
            mgr._bt_profile_bands = None
            res = await mgr.apply_preamp()
            self.assertEqual(res, {"ok": True, "applied": True})
            self.assertEqual(applied_bands[-1], list(equalizer.EQ_PRESETS["vocal"]))

    async def test_apply_preamp_inactive_noop(self):
        mgr = equalizer.EqualizerManager(self.plugin)
        res = await mgr.apply_preamp()
        self.assertEqual(res, {"ok": True, "applied": False})

    async def test_clear_preview_restores_bt_profile_before_global(self):
        self.plugin._settings["eq_preset"] = "vocal"
        mgr = equalizer.EqualizerManager(self.plugin)
        bt_bands = [4.0, 2.0] + [0.0] * 8
        mgr._bt_profile_preset = "custom"
        mgr._bt_profile_bands = bt_bands
        mgr._preview_active = True

        applied: list[tuple[str, list[float] | None]] = []

        async def fake_apply(preset, custom_bands=None):
            applied.append((preset, custom_bands))
            return {"ok": True, "preset": preset}

        with patch.object(mgr, "apply_preset", side_effect=fake_apply):
            res = await mgr.clear_preview()
            self.assertTrue(res["ok"])
            self.assertFalse(mgr._preview_active)
            self.assertEqual(applied[-1], ("custom", bt_bands))

    async def test_start_and_stop_register_and_unregister_supervised_process(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            conf_path = f"{tmpdir}/eq.conf"
            mgr = equalizer.EqualizerManager(self.plugin, conf_path=conf_path)
            fake_proc = MagicMock(pid=43210, poll=lambda: None)
            with (
                patch("py_modules.features.equalizer.subprocess.Popen", return_value=fake_proc),
                patch.object(mgr, "_wait_for_eq_sink", new=AsyncMock(return_value=True)),  # -- mock internal seam
                patch.object(mgr, "_discover_node_id", new=AsyncMock(return_value=99)),  # -- mock internal seam
                patch("py_modules.features.equalizer.register_supervised_process") as reg_mock,
                patch("py_modules.features.equalizer.unregister_supervised_process") as unreg_mock,
                patch("py_modules.features.equalizer.os.killpg"),
                patch("py_modules.features.equalizer.os.getpgid", return_value=43210),
                patch("py_modules.features.equalizer._exec", new=AsyncMock(return_value=0)),  # -- mock internal seam
            ):
                res = await mgr._start_process([0.0] * 10)
                self.assertEqual(res, {"ok": True})
                reg_mock.assert_called_once_with(mgr, fake_proc)
                await mgr.stop()
                unreg_mock.assert_called_once_with(mgr, fake_proc)


if __name__ == "__main__":
    unittest.main()
