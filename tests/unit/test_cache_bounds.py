"""Regression tests for bounded OrderedDict LRU _liked_cache across profile switches (BUG-08)."""

from __future__ import annotations

import tempfile
import unittest
from collections import OrderedDict
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.core.profiles import ProfileManager
from py_modules.domains.playback import controls
from py_modules.domains.playback.fsm import PlaybackStateMachine
from py_modules.integrations.spotify import oauth_server


class TestLikedCacheBounds(unittest.IsolatedAsyncioTestCase):
    async def test_liked_cache_bounded_and_ordered_after_profile_switch(self):
        max_entries = controls._LIKED_CACHE_MAX_ENTRIES

        with tempfile.TemporaryDirectory() as tmpdir:
            pm = ProfileManager(tmpdir)
            pm.upsert_profile(
                spotify_user_id="user_one",
                display_name="One",
                tokens={"access_token": "tok-1", "refresh_token": "ref-1"},
                profile_id="default",
                make_active=True,
            )
            p2 = pm.upsert_profile(
                spotify_user_id="user_two",
                display_name="Two",
                tokens={"access_token": "tok-2", "refresh_token": "ref-2"},
                make_active=False,
            )["profile_id"]

            plugin = SimpleNamespace(
                _profiles_manager=pm,
                _storage=None,
                _settings={"spotify_client_id": "cid", "audio_backend": "librespot"},
                _access_token="tok-1",
                _refresh_token="ref-1",
                _token_expires_at=9999999999.0,
                _token_retry_at=0.0,
                _poll_play_state="paused",
                _poll_track_id="track-0",
                _poll_progress_ms=0,
                _poll_duration_ms=1000,
                _track_meta={"id": "track-0", "is_liked": False},
                _context_uri="",
                _active_device=None,
                _liked_cache={},  # start as plain dict to verify upgrade
                _is_liked=False,
                _last_event=None,
                _playback_fsm=PlaybackStateMachine(audio_backend="librespot"),
                _ensure_token=AsyncMock(return_value="tok-1"),
            )

            # 1. Insert more than max_entries via check_tracks_liked without _set_cached_liked hook
            overflow = 25
            track_ids = [f"t{i}" for i in range(max_entries + overflow)]

            async def fake_exec(_fn, _endpoint, _token, _method="GET", params=None):
                uris = (params or {}).get("uris", "")
                return [True] * len([u for u in uris.split(",") if u])

            with patch.object(controls, "_exec", side_effect=fake_exec):
                res = await controls.check_tracks_liked(plugin, "tok-1", track_ids)

            self.assertEqual(len(res), max_entries + overflow)
            self.assertIsInstance(plugin._liked_cache, OrderedDict)
            self.assertEqual(len(plugin._liked_cache), max_entries)
            # Oldest entries must be evicted; newest must remain
            self.assertNotIn("t0", plugin._liked_cache)
            self.assertNotIn(f"t{overflow - 1}", plugin._liked_cache)
            self.assertIn(f"t{overflow}", plugin._liked_cache)
            self.assertIn(f"t{max_entries + overflow - 1}", plugin._liked_cache)

            # 2. LRU promotion: touching oldest surviving key moves it to the end
            oldest_key = f"t{overflow}"
            controls._set_liked_cache_entry(plugin, oldest_key, False)
            controls._set_liked_cache_entry(plugin, "t_newest_extra", True)
            self.assertEqual(len(plugin._liked_cache), max_entries)
            self.assertIn(oldest_key, plugin._liked_cache)
            self.assertNotIn(f"t{overflow + 1}", plugin._liked_cache)
            self.assertIn("t_newest_extra", plugin._liked_cache)

            # 3. Profile switch resets _liked_cache to OrderedDict() (never plain dict)
            with patch("py_modules.integrations.spotify.oauth_server.decky.emit", new=AsyncMock()):
                switch_res = await oauth_server.switch_active_profile(plugin, p2)

            self.assertTrue(switch_res["ok"])
            self.assertIsInstance(plugin._liked_cache, OrderedDict)
            self.assertEqual(len(plugin._liked_cache), 0)

            # 4. Subsequent toggle_like_track write stays OrderedDict and bounded
            plugin._poll_track_id = "after-switch"
            plugin._track_meta = {"id": "after-switch", "is_liked": False}
            mock_exec = AsyncMock(return_value=None)
            with (
                patch.object(controls, "_exec", mock_exec),
                patch.object(controls, "decky", MagicMock(emit=AsyncMock(), logger=MagicMock())),
            ):
                like_res = await controls.toggle_like_track(plugin, "after-switch", True)

            self.assertTrue(like_res["ok"])
            self.assertIsInstance(plugin._liked_cache, OrderedDict)
            self.assertIn("after-switch", plugin._liked_cache)


if __name__ == "__main__":
    unittest.main()
