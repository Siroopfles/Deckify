import unittest
from unittest.mock import AsyncMock, patch

from tests.unit.test_soundtrack import PL_A, SoundtrackBase, snap


class TestSymmetricHysteresis(SoundtrackBase):
    async def test_rapid_launch_exit_within_debounce_mutates_nothing(self):
        self.mgr.save_profile(
            10,
            {"playlists": [{"uri": PL_A}], "always_auto_start": True, "eq_preset": "gaming", "volume_override": 40},
        )
        with patch.object(self.mgr, "get_player_state", AsyncMock(return_value=snap())):
            await self.mgr.handle_app_lifecycle(10, True)
            self.assertIsNone(self.mgr._active_game_app_id)
            self.assertEqual(self.mgr._pending_launch_app_id, 10)
            await self.mgr.handle_app_lifecycle(10, False)
            await self.settle()
        self.assertIsNone(self.mgr._active_game_app_id)
        self.assertIsNone(self.mgr._pending_launch_app_id)
        self.assertIsNone(self.mgr._pre_game_snapshot)
        self.plugin.play_tracks.assert_not_called()
        self.plugin.control_playback.assert_not_called()
        self.plugin._equalizer_manager.apply_ephemeral_preset.assert_not_called()
        self.plugin._equalizer_manager.clear_ephemeral_override.assert_not_called()
        self.plugin._volume_fader.apply_game_override.assert_not_called()
        self.plugin._volume_fader.clear_game_override.assert_not_called()

    async def test_rapid_exit_relaunch_of_active_game_preserves_soundtrack(self):
        self.mgr.save_profile(
            10,
            {"playlists": [{"uri": PL_A}], "always_auto_start": True, "eq_preset": "gaming", "volume_override": 40},
        )
        with patch.object(self.mgr, "get_player_state", AsyncMock(return_value=snap())):
            await self.mgr.handle_app_lifecycle(10, True)
            await self.settle()
            self.assertEqual(self.mgr._active_game_app_id, 10)
            self.plugin.play_tracks.reset_mock()
            self.plugin._equalizer_manager.clear_ephemeral_override.reset_mock()
            self.plugin._volume_fader.clear_game_override.reset_mock()

            await self.mgr.handle_app_lifecycle(10, False)
            self.assertIsNotNone(self.mgr._exit_task)
            await self.mgr.handle_app_lifecycle(10, True)
            await self.settle()
        self.assertEqual(self.mgr._active_game_app_id, 10)
        self.assertIsNone(self.mgr._exit_task)
        self.plugin.play_tracks.assert_not_called()
        self.plugin._equalizer_manager.clear_ephemeral_override.assert_not_called()
        self.plugin._volume_fader.clear_game_override.assert_not_called()

    async def test_normal_launch_confirm_exit_restores(self):
        self.mgr.save_profile(10, {"playlists": [{"uri": PL_A}], "always_auto_start": True})
        with patch.object(self.mgr, "get_player_state", AsyncMock(return_value=snap())):
            await self.mgr.handle_app_lifecycle(10, True)
            self.assertIsNone(self.mgr._active_game_app_id)
            await self.settle()
            self.assertEqual(self.mgr._active_game_app_id, 10)
            self.plugin.play_tracks.reset_mock()
            await self.mgr.handle_app_lifecycle(10, False)
            await self.settle()
        self.assertIsNone(self.mgr._active_game_app_id)
        self.plugin.play_tracks.assert_awaited_once()
        self.assertEqual(self.plugin.play_tracks.await_args.kwargs["context_uri"], "spotify:playlist:pre")


if __name__ == "__main__":
    unittest.main()
