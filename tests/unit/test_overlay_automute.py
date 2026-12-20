"""Unit tests for DSP-03 overlay auto-mute, DSP-04 cutscene ducking, and SoundtrackManager lifecycle."""

from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from py_modules.domains.playback.volume import (
    VolumeFader,
    get_audio_sinks,
    set_overlay_muted_rpc,
)
from py_modules.features.soundtrack import _PROFILE_DEFAULTS, SoundtrackManager


def _make_plugin(settings: dict | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        _settings=dict(settings or {}),
        _save_settings=lambda s: None,
        _poll_volume=80,
        _pa_volume_boosted=False,
        _paused_by_overlay=False,
        control_playback=AsyncMock(return_value={"ok": True}),
        _volume_fader=None,
        _soundtrack_manager=None,
        _cutscene_detector=None,
        _equalizer_manager=None,
    )


class TestOverlayAutoMute(unittest.IsolatedAsyncioTestCase):
    async def test_default_off_does_not_mute(self) -> None:
        plugin = _make_plugin(settings={})
        fader = VolumeFader(plugin)
        fader.fade_to = AsyncMock()
        plugin._volume_fader = fader

        res = await set_overlay_muted_rpc(plugin, True)
        self.assertEqual(res, {"ok": True, "muted": False, "reason": "disabled"})
        self.assertNotIn("overlay", fader._duck_reasons)
        plugin.control_playback.assert_not_awaited()

    async def test_per_game_override_beats_global_setting(self) -> None:
        # Global OFF, game override ON
        plugin = _make_plugin(settings={"auto_mute_on_overlay": False})
        fader = VolumeFader(plugin)
        fader.fade_to = AsyncMock()
        plugin._volume_fader = fader
        plugin._soundtrack_manager = SimpleNamespace(
            _active_game_app_id=440,
            get_profile=lambda aid: {"auto_mute_overlay_override": True} if aid == 440 else None,
        )

        res = await set_overlay_muted_rpc(plugin, True)
        self.assertTrue(res["ok"])
        self.assertTrue(res["muted"])
        self.assertIn("overlay", fader._duck_reasons)
        self.assertEqual(fader._compute_target_sink_volume(), 0.0)
        plugin.control_playback.assert_not_awaited()

        # Global ON, game override OFF
        plugin._settings["auto_mute_on_overlay"] = True
        fader._duck_reasons.clear()
        plugin._soundtrack_manager = SimpleNamespace(
            _active_game_app_id=440,
            get_profile=lambda aid: {"auto_mute_overlay_override": False} if aid == 440 else None,
        )
        res2 = await set_overlay_muted_rpc(plugin, True)
        self.assertEqual(res2, {"ok": True, "muted": False, "reason": "disabled"})
        self.assertNotIn("overlay", fader._duck_reasons)

    async def test_fade_mute_mode_sets_and_clears_overlay_without_spotify_api(self) -> None:
        plugin = _make_plugin(settings={"auto_mute_on_overlay": True, "auto_mute_action": "fade_mute"})
        fader = VolumeFader(plugin)
        fader.fade_to = AsyncMock()
        plugin._volume_fader = fader

        res_on = await set_overlay_muted_rpc(plugin, True)
        self.assertEqual(res_on, {"ok": True, "muted": True, "action": "fade_mute"})
        self.assertIn("overlay", fader._duck_reasons)
        self.assertEqual(fader._compute_target_sink_volume(), 0.0)
        fader.fade_to.assert_awaited()
        self.assertEqual(fader.fade_to.await_args.args[0], 0.0)
        plugin.control_playback.assert_not_awaited()

        res_off = await set_overlay_muted_rpc(plugin, False)
        self.assertEqual(res_off, {"ok": True, "muted": False, "action": "fade_mute"})
        self.assertNotIn("overlay", fader._duck_reasons)
        self.assertEqual(fader._compute_target_sink_volume(), 100.0)
        plugin.control_playback.assert_not_awaited()

    async def test_pause_mode_respects_paused_by_overlay_ownership(self) -> None:
        plugin = _make_plugin(settings={"auto_mute_on_overlay": True, "auto_mute_action": "pause"})

        # Closing overlay when we did NOT pause must NOT resume playback
        res_noop = await set_overlay_muted_rpc(plugin, False)
        self.assertEqual(res_noop, {"ok": True, "muted": False, "action": "pause", "resumed": False})
        plugin.control_playback.assert_not_awaited()

        # Opening overlay pauses and sets flag
        res_on = await set_overlay_muted_rpc(plugin, True)
        self.assertEqual(res_on, {"ok": True, "muted": True, "action": "pause"})
        self.assertTrue(plugin._paused_by_overlay)
        plugin.control_playback.assert_awaited_once_with("pause")

        # Closing overlay resumes and clears flag
        res_off = await set_overlay_muted_rpc(plugin, False)
        self.assertEqual(res_off, {"ok": True, "muted": False, "action": "pause", "resumed": True})
        self.assertFalse(plugin._paused_by_overlay)
        self.assertEqual(plugin.control_playback.await_args_list[-1].args, ("play",))

    async def test_cutscene_duck_reason_and_sleep_lock(self) -> None:
        plugin = _make_plugin(
            settings={"cutscene_duck_pct": 85, "ducking_mode": "proportional", "ducking_proportional_pct": 50}
        )
        fader = VolumeFader(plugin)
        fader.fade_to = AsyncMock()

        await fader.set_duck_reason("cutscene", True)
        self.assertIn("cutscene", fader._duck_reasons)
        self.assertAlmostEqual(fader._compute_target_sink_volume(), 15.0, places=3)

        # Combining with game duck keeps the stronger cutscene attenuation
        fader._duck_reasons.add("game")
        self.assertAlmostEqual(fader._compute_target_sink_volume(), 15.0, places=3)

        # Overlay mute overrides cutscene duck to 0.0
        fader._duck_reasons.add("overlay")
        self.assertEqual(fader._compute_target_sink_volume(), 0.0)
        fader._duck_reasons.discard("overlay")

        # Sleep lock prevents fade_to calls
        fader.fade_to.reset_mock()
        fader._sleep_locked = True
        await fader.set_duck_reason("cutscene", False)
        fader.fade_to.assert_not_awaited()

    async def test_get_audio_sinks_exposes_has_acp5x(self) -> None:
        plugin = _make_plugin()
        with patch(
            "py_modules.features.dock.get_detailed_sinks",
            return_value=(
                [
                    {
                        "name": "alsa_output.pci-0000_04_00.5-platform-acp5x_mach.0.HiFi__hw_acp5x_0__sink",
                        "description": "Deck",
                    }
                ],
                "alsa_output.pci-0000_04_00.5-platform-acp5x_mach.0.HiFi__hw_acp5x_0__sink",
            ),
        ):
            res = await get_audio_sinks(plugin)
            self.assertTrue(res["ok"])
            self.assertTrue(res["has_acp5x"])

        with patch(
            "py_modules.features.dock.get_detailed_sinks",
            return_value=(
                [{"name": "alsa_output.pci-0000_01_00.1.hdmi-stereo", "description": "HDMI"}],
                "alsa_output.pci-0000_01_00.1.hdmi-stereo",
            ),
        ):
            res2 = await get_audio_sinks(plugin)
            self.assertTrue(res2["ok"])
            self.assertFalse(res2["has_acp5x"])

    def test_soundtrack_sanitize_and_effective_overlay_override(self) -> None:
        self.assertIn("auto_mute_overlay_override", _PROFILE_DEFAULTS)
        self.assertIsNone(_PROFILE_DEFAULTS["auto_mute_overlay_override"])

        plugin = _make_plugin(settings={"auto_mute_on_overlay": False, "game_audio_profiles": {}})
        mgr = SoundtrackManager(plugin)

        self.assertEqual(
            mgr._sanitize_profile(440, {"auto_mute_overlay_override": True})["auto_mute_overlay_override"], True
        )
        self.assertEqual(
            mgr._sanitize_profile(440, {"auto_mute_overlay_override": False})["auto_mute_overlay_override"], False
        )
        self.assertIsNone(
            mgr._sanitize_profile(440, {"auto_mute_overlay_override": None})["auto_mute_overlay_override"]
        )
        self.assertIsNone(
            mgr._sanitize_profile(440, {"auto_mute_overlay_override": "yes"})["auto_mute_overlay_override"]
        )
        self.assertIsNone(mgr._sanitize_profile(440, {"auto_mute_overlay_override": 1})["auto_mute_overlay_override"])

        # Effective value falls back to global setting when override is None
        mgr.save_profile(440, {"auto_mute_overlay_override": None}, resolve_vdf=False)
        self.assertFalse(mgr.get_effective_overlay_automute(440))
        plugin._settings["auto_mute_on_overlay"] = True
        self.assertTrue(mgr.get_effective_overlay_automute(440))

        # Explicit per-game False overrides global True
        mgr.save_profile(440, {"auto_mute_overlay_override": False}, resolve_vdf=False)
        self.assertFalse(mgr.get_effective_overlay_automute(440))

    async def test_soundtrack_launch_and_exit_gate_cutscene_detector_and_clear_overlay(self) -> None:
        plugin = _make_plugin(settings={"game_audio_profiles": {}})
        detector = AsyncMock()
        plugin._cutscene_detector = detector
        fader = VolumeFader(plugin)
        fader.fade_to = AsyncMock()
        fader._duck_reasons.add("overlay")
        plugin._volume_fader = fader

        mgr = SoundtrackManager(plugin)
        mgr.apply_active_audio_profile = AsyncMock()

        await mgr._run_launch(440)
        detector.start.assert_awaited_once_with(game_running=True)

        await mgr._run_exit(440)
        detector.stop.assert_awaited_once()
        self.assertNotIn("overlay", fader._duck_reasons)


if __name__ == "__main__":
    unittest.main()
