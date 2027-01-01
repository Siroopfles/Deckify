"""Unit tests for DSP-02 BluetoothProfileManager and dock.py integration."""

from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from py_modules.features.bluetooth_profiles import (
    BluetoothProfileManager,
    normalize_bt_sink_prefix,
    sanitize_bt_profile,
)
from py_modules.features.dock import DockAudioSwitcher, build_tv_hardware_context
from py_modules.features.equalizer import EqualizerManager


def _make_plugin(settings: dict | None = None, poll_volume: int = 75) -> SimpleNamespace:
    return SimpleNamespace(
        _settings=dict(settings or {}),
        _save_settings=lambda s: None,
        _poll_volume=poll_volume,
        set_volume=AsyncMock(),
        _equalizer_manager=None,
        _bt_profile_manager=None,
    )


class TestBluetoothProfiles(unittest.IsolatedAsyncioTestCase):
    def test_normalize_bt_sink_prefix(self) -> None:
        self.assertEqual(
            normalize_bt_sink_prefix("bluez_output.aa_bb_cc_dd_ee_ff.a2dp-sink"),
            "bluez_output.AA_BB_CC_DD_EE_FF",
        )
        self.assertEqual(
            normalize_bt_sink_prefix("bluez_output.AA_BB_CC_DD_EE_FF.headset-head-unit"),
            "bluez_output.AA_BB_CC_DD_EE_FF",
        )
        self.assertEqual(
            normalize_bt_sink_prefix("bluez_output.11_22_33_44_55_66"),
            "bluez_output.11_22_33_44_55_66",
        )
        self.assertIsNone(normalize_bt_sink_prefix("bluez_output.ZZ_BB_CC_DD_EE_FF.a2dp-sink"))
        self.assertIsNone(normalize_bt_sink_prefix("alsa_output.pci-0000_04_00.5.hdmi"))
        self.assertIsNone(normalize_bt_sink_prefix("bluez_output.AA_BB_CC_DD_EE_FF_BAD"))
        self.assertIsNone(normalize_bt_sink_prefix(""))
        self.assertIsNone(normalize_bt_sink_prefix(None))

    def test_sanitize_bt_profile_clamps_and_validates(self) -> None:
        prefix = "bluez_output.AA_BB_CC_DD_EE_FF"
        prof = sanitize_bt_profile(
            {
                "name": "A" * 120,
                "eq_preset": "BASS",
                "eq_bands": [99.0, -99.0, 2.5, float("nan"), True, 0, 0, 0, 0, 0],
                "preamp_mode": "manual",
                "preamp_db": 20.0,
                "target_volume": 150,
                "latency_offset_ms": -900,
            },
            prefix,
        )
        self.assertEqual(len(prof["name"]), 80)
        self.assertEqual(prof["eq_preset"], "bass")
        self.assertEqual(prof["eq_bands"][0], 12.0)
        self.assertEqual(prof["eq_bands"][1], -12.0)
        self.assertEqual(prof["eq_bands"][2], 2.5)
        self.assertEqual(prof["eq_bands"][3], 0.0)
        self.assertEqual(prof["eq_bands"][4], 0.0)
        self.assertEqual(prof["preamp_mode"], "manual")
        self.assertEqual(prof["preamp_db"], 6.0)
        self.assertEqual(prof["target_volume"], 100)
        self.assertEqual(prof["latency_offset_ms"], -500)

        with self.assertRaises(ValueError):
            sanitize_bt_profile({}, "invalid_sink")

    def test_crud_and_one_click_snapshot(self) -> None:
        plugin = _make_plugin(
            settings={
                "eq_preset": "vocal",
                "eq_custom_bands": [1.0] * 10,
                "eq_preamp_mode": "manual",
                "eq_preamp_db": -3.5,
                "audio_latency_offset_ms": 120,
            },
            poll_volume=60,
        )
        mgr = BluetoothProfileManager(plugin)

        snap = mgr.save_current_device_as_profile(
            "bluez_output.aa_bb_cc_dd_ee_ff.a2dp-sink",
            "Living Room Headphones",
        )
        self.assertTrue(snap["ok"])
        prefix = "bluez_output.AA_BB_CC_DD_EE_FF"
        self.assertEqual(snap["prefix"], prefix)
        self.assertEqual(snap["profile"]["name"], "Living Room Headphones")
        self.assertEqual(snap["profile"]["eq_preset"], "vocal")
        self.assertEqual(snap["profile"]["preamp_mode"], "manual")
        self.assertEqual(snap["profile"]["preamp_db"], -3.5)
        self.assertEqual(snap["profile"]["target_volume"], 60)
        self.assertEqual(snap["profile"]["latency_offset_ms"], 120)

        profiles = mgr.get_profiles()
        self.assertIn(prefix, profiles)

        deleted = mgr.delete_profile("bluez_output.aa_bb_cc_dd_ee_ff.headset-head-unit")
        self.assertTrue(deleted["ok"])
        self.assertTrue(deleted["removed"])
        self.assertNotIn(prefix, mgr.get_profiles())

    async def test_connect_snapshot_once_codec_switch_and_disconnect_restore(self) -> None:
        plugin = _make_plugin(
            settings={
                "eq_preset": "flat",
                "eq_preamp_mode": "auto",
                "eq_preamp_db": 0.0,
                "audio_latency_offset_ms": 10,
            },
            poll_volume=70,
        )
        eq_mgr = AsyncMock()
        plugin._equalizer_manager = eq_mgr
        mgr = BluetoothProfileManager(plugin)
        prefix = "bluez_output.AA_BB_CC_DD_EE_FF"
        mgr.save_profile(
            prefix,
            {
                "name": "Sony XM5",
                "eq_preset": "bass",
                "preamp_mode": "manual",
                "preamp_db": -2.0,
                "target_volume": 45,
                "latency_offset_ms": -150,
            },
        )

        with patch("py_modules.features.bluetooth_profiles.decky.emit", new_callable=AsyncMock) as emit_mock:
            # Initial connect on A2DP
            await mgr.on_sink_state_changed(
                [{"name": f"{prefix}.a2dp-sink", "kind": "bluetooth"}],
                f"{prefix}.a2dp-sink",
            )
            self.assertEqual(mgr._active_prefix, prefix)
            self.assertEqual(mgr._saved_baseline["volume"], 70)
            self.assertEqual(mgr._saved_baseline["latency_offset_ms"], 10)
            eq_mgr.set_bt_profile_override.assert_awaited_once_with("bass", None, "manual", -2.0)
            plugin.set_volume.assert_awaited_once_with(45)
            emit_mock.assert_awaited_once_with(
                "bt_audio_profile_switched",
                {"action": "applied", "prefix": prefix, "name": "Sony XM5"},
            )

            # Simulate user volume change + codec switch to HFP on same MAC
            plugin._poll_volume = 55
            await mgr.on_sink_state_changed(
                [{"name": f"{prefix}.headset-head-unit", "kind": "bluetooth"}],
                f"{prefix}.headset-head-unit",
            )
            # Baseline MUST NOT be overwritten and toast MUST NOT re-fire
            self.assertEqual(mgr._saved_baseline["volume"], 70)
            self.assertEqual(emit_mock.await_count, 1)
            self.assertEqual(eq_mgr.set_bt_profile_override.await_count, 1)

            # Disconnect back to HDMI
            await mgr.on_sink_state_changed(
                [{"name": "alsa_output.pci-0000_04_00.5.hdmi", "kind": "hdmi"}],
                "alsa_output.pci-0000_04_00.5.hdmi",
            )
            self.assertIsNone(mgr._active_prefix)
            self.assertIsNone(mgr._saved_baseline)
            eq_mgr.clear_bt_profile_override.assert_awaited_once()
            self.assertEqual(plugin.set_volume.await_args_list[-1].args, (70,))
            self.assertEqual(plugin._settings["audio_latency_offset_ms"], 10)
            self.assertEqual(
                emit_mock.await_args_list[-1].args,
                ("bt_audio_profile_switched", {"action": "restored", "prefix": prefix, "name": "Sony XM5"}),
            )

    async def test_game_eq_priority_over_bt_profile(self) -> None:
        plugin = _make_plugin(settings={"eq_preset": "flat"}, poll_volume=65)
        eq_mgr = EqualizerManager(plugin)
        eq_mgr.apply_preset = AsyncMock(return_value={"ok": True})
        # Active game ephemeral override
        eq_mgr._ephemeral_preset = "gaming"
        plugin._equalizer_manager = eq_mgr

        mgr = BluetoothProfileManager(plugin)
        prefix = "bluez_output.12_34_56_78_9A_BC"
        mgr.save_profile(prefix, {"name": "AirPods", "eq_preset": "bass"})

        with patch("py_modules.features.bluetooth_profiles.decky.emit", new_callable=AsyncMock):
            await mgr.on_sink_state_changed(
                [{"name": f"{prefix}.a2dp-sink", "kind": "bluetooth"}],
                f"{prefix}.a2dp-sink",
            )

        # BT slot stored as baseline, but game override prevents apply_preset from overwriting
        self.assertEqual(eq_mgr._bt_profile_preset, "bass")
        eq_mgr.apply_preset.assert_not_awaited()

    def test_latency_offset_fallback_chain(self) -> None:
        plugin = _make_plugin(
            settings={
                "audio_latency_offset_ms": 40,
                "sink_latency_offsets": {
                    "bluez_output.AA_BB_CC_DD_EE_FF": -80,
                    "alsa_output.hdmi": 120,
                },
            }
        )
        mgr = BluetoothProfileManager(plugin)

        # Fallback to global
        self.assertEqual(mgr.resolve_effective_latency_offset_ms("alsa_output.unknown"), 40)
        # Per-sink exact key
        self.assertEqual(mgr.resolve_effective_latency_offset_ms("alsa_output.hdmi"), 120)
        # Per-sink BT prefix normalized
        self.assertEqual(
            mgr.resolve_effective_latency_offset_ms("bluez_output.aa_bb_cc_dd_ee_ff.a2dp-sink"),
            -80,
        )
        # Active BT profile wins over everything
        mgr._active_latency_offset_ms = -200
        self.assertEqual(mgr.resolve_effective_latency_offset_ms("alsa_output.hdmi"), -200)

    def test_build_tv_hardware_context_exposes_has_acp5x(self) -> None:
        deck_ctx = build_tv_hardware_context(
            [{"name": "alsa_output.pci-0000_04_00.5-platform-acp5x_mach.0.HiFi__hw_acp5x_0__sink", "kind": "internal"}],
            power_state={"has_battery": True},
        )
        self.assertTrue(deck_ctx["has_acp5x"])

        steam_machine_ctx = build_tv_hardware_context(
            [{"name": "alsa_output.pci-0000_01_00.1.hdmi-stereo", "kind": "hdmi"}],
            power_state={"has_battery": False},
            hardware_label="Steam Machine",
        )
        self.assertFalse(steam_machine_ctx["has_acp5x"])

    async def test_dock_transition_invokes_bt_profile_manager_safely(self) -> None:
        plugin = _make_plugin(settings={})
        bt_mgr = AsyncMock()
        plugin._bt_profile_manager = bt_mgr
        switcher = DockAudioSwitcher(plugin)
        switcher._known_sink_names = {"alsa_output.internal"}

        sinks = [{"name": "bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink", "kind": "bluetooth", "description": "BT"}]
        with patch("py_modules.features.dock.volume.set_audio_sink", new_callable=AsyncMock), patch(
            "py_modules.features.dock.decky.emit", new_callable=AsyncMock
        ):
            await switcher._handle_sink_transitions(sinks, "bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink", {})
        bt_mgr.on_sink_state_changed.assert_awaited_once_with(sinks, "bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink")

        # Raising inside BT manager must not break dock transitions
        bt_mgr.on_sink_state_changed.side_effect = RuntimeError("boom")
        await switcher._handle_sink_transitions(sinks, "bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink", {})

    async def test_audio_mixin_bt_rpcs_and_set_eq_preamp(self) -> None:
        from py_modules.rpc.audio_mixin import AudioRpcMixin

        class _Dummy(AudioRpcMixin):
            def __init__(self) -> None:
                self._settings: dict = {}
                self._bt_profile_manager = BluetoothProfileManager(self)
                self._equalizer_manager = None

        dummy = _Dummy()
        dummy._bt_profile_manager._active_prefix = "bluez_output.AA_BB_CC_DD_EE_FF"

        with patch("py_modules.rpc.audio_mixin._save_settings"):  # -- mock internal seam
            profiles_res = await dummy.get_bt_audio_profiles()
            self.assertTrue(profiles_res["ok"])
            self.assertEqual(profiles_res["active_bt_prefix"], "bluez_output.AA_BB_CC_DD_EE_FF")

            bad_save = await dummy.save_bt_audio_profile("invalid_sink", {"name": "Bad"})
            self.assertIs(bad_save.get("ok"), False)
            self.assertIn("error", bad_save)

            bad_cur = await dummy.save_current_bt_device_profile("invalid_sink", "Bad")
            self.assertIs(bad_cur.get("ok"), False)
            self.assertIn("error", bad_cur)

            eq_mgr = AsyncMock()
            eq_mgr.is_active = True
            eq_mgr.apply_preamp = AsyncMock(return_value={"ok": True, "applied": True})
            dummy._equalizer_manager = eq_mgr

            preamp_res = await dummy.set_eq_preamp("manual", -3.0)
            self.assertTrue(preamp_res["ok"])
            self.assertEqual(preamp_res["eq_preamp_mode"], "manual")
            self.assertEqual(preamp_res["eq_preamp_db"], -3.0)
            eq_mgr.apply_preamp.assert_awaited_once_with()


if __name__ == "__main__":
    unittest.main()
