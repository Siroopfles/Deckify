import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import main as main_mod  # noqa: E402  (decky stub: tests/conftest.py)
from py_modules.core import config as common
from py_modules.domains import library as rpc_library
from py_modules.domains import playback as rpc_playback
from py_modules.domains.audio import engine
from py_modules.domains.library import catalog as lib_catalog
from py_modules.domains.library import podcasts as lib_podcasts
from py_modules.domains.playback import controls as playback_controls
from py_modules.domains.playback import controls_liked
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def make_plugin(audio_backend: str = "spotify_client"):
    settings = dict(common.DEFAULT_SETTINGS)
    settings["audio_backend"] = audio_backend
    return SimpleNamespace(
        _settings=settings,
        _playback_speed=1.0,
        _last_media_is_spoken=False,
        _ensure_token=AsyncMock(return_value="tok"),
    )


class TestPodcastSpeedTracer(unittest.IsolatedAsyncioTestCase):
    def test_scopes_version_8_includes_playback_position(self):
        self.assertEqual(common.CURRENT_SCOPES_VERSION, 8)
        self.assertIn("user-read-playback-position", common.SPOTIFY_SCOPES.split())

    def test_allowed_playback_speeds_and_default_setting(self):
        self.assertEqual(
            common.ALLOWED_PLAYBACK_SPEEDS,
            (0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0),
        )
        self.assertEqual(common.DEFAULT_SETTINGS["preferred_podcast_speed"], 1.0)

    def test_cdp_set_playback_speed_validates_speed(self):
        with patch.object(engine, "_cdp_evaluate") as mock_eval:
            res = engine._cdp_set_playback_speed(3.0)
            self.assertFalse(res.get("ok"))
            mock_eval.assert_not_called()

        with patch.object(engine, "_cdp_evaluate", return_value={"ok": True, "speed": 1.5}) as mock_eval:
            res = engine._cdp_set_playback_speed(1.5)
            self.assertTrue(res.get("ok"))
            mock_eval.assert_called_once()
            expr = mock_eval.call_args[0][0]
            self.assertIn("PlayerAPI", expr)
            self.assertIn("setSpeed", expr)
            self.assertIn("1.5", expr)

    async def test_set_playback_speed_spotify_client_success(self):
        plugin = make_plugin("spotify_client")
        self.assertFalse(hasattr(plugin, "_save_settings"))
        with (
            patch.object(
                playback_controls, "_cdp_set_playback_speed", return_value={"ok": True, "speed": 1.5}
            ) as mock_cdp,
            patch.object(playback_controls, "_save_settings") as mock_save,
            patch.object(playback_controls.decky, "emit", new_callable=AsyncMock) as mock_emit,
        ):
            res = await rpc_playback.set_playback_speed(plugin, 1.5)

        self.assertTrue(res.get("ok"))
        self.assertEqual(res.get("speed"), 1.5)
        mock_cdp.assert_called_once_with(1.5)
        self.assertEqual(plugin._playback_speed, 1.5)
        self.assertEqual(plugin._settings["preferred_podcast_speed"], 1.5)
        mock_save.assert_called_once_with(plugin._settings)
        mock_emit.assert_awaited_once_with("playback_speed_changed", {"speed": 1.5})

    async def test_set_playback_speed_librespot_unsupported(self):
        plugin = make_plugin("librespot")
        with (
            patch.object(playback_controls, "_cdp_set_playback_speed") as mock_cdp,
            patch.object(playback_controls, "_save_settings") as mock_save,
        ):
            res = await rpc_playback.set_playback_speed(plugin, 1.5)

        self.assertFalse(res.get("ok"))
        self.assertTrue(res.get("unsupported_backend"))
        self.assertEqual(plugin._playback_speed, 1.0)
        mock_cdp.assert_not_called()
        mock_save.assert_not_called()

    async def test_set_playback_speed_rejects_invalid_and_non_numeric(self):
        plugin = make_plugin("spotify_client")
        with patch.object(playback_controls, "_cdp_set_playback_speed") as mock_cdp:
            res_range = await rpc_playback.set_playback_speed(plugin, 3.0)
            res_str = await rpc_playback.set_playback_speed(plugin, "fast")  # type: ignore[arg-type]
            res_none = await rpc_playback.set_playback_speed(plugin, None)  # type: ignore[arg-type]

        for res in (res_range, res_str, res_none):
            self.assertFalse(res.get("ok"))
            self.assertIn("error", res)
        mock_cdp.assert_not_called()
        self.assertEqual(plugin._playback_speed, 1.0)


class TestPodcastPollAndShowEpisodes(unittest.IsolatedAsyncioTestCase):
    async def test_get_show_episodes_sanitizes_and_normalizes(self):
        plugin = make_plugin("spotify_client")
        empty_res = await rpc_library.get_show_episodes(plugin, "   ")
        self.assertFalse(empty_res.get("ok"))

        def fake_api(endpoint, token, method="GET", params=None, body=None):
            if endpoint == "shows/show%2F123%3Fx%3D1":
                return {
                    "name": "Tech Talk",
                    "images": [{"url": "https://i.scdn.co/image/show1"}],
                }
            if endpoint == "shows/show%2F123%3Fx%3D1/episodes":
                self.assertEqual(params.get("market"), "from_token")
                return {
                    "total": 1,
                    "items": [
                        {
                            "id": "ep1",
                            "name": "Episode 1",
                            "uri": "spotify:episode:ep1",
                            "duration_ms": 1800000,
                            "release_date": "2026-11-20",
                            "images": [],
                            "resume_point": {
                                "resume_position_ms": 420000,
                                "fully_played": False,
                            },
                        }
                    ],
                }
            raise AssertionError(f"Unexpected endpoint: {endpoint}")

        with patch.object(lib_podcasts, "_spotify_api_request", side_effect=fake_api):
            res = await rpc_library.get_show_episodes(plugin, "show/123?x=1", offset=-5)

        self.assertTrue(res.get("ok"))
        self.assertEqual(res.get("offset"), 0)
        self.assertEqual(res.get("total"), 1)
        ep = res["episodes"][0]
        self.assertEqual(ep["id"], "ep1")
        self.assertEqual(ep["show_name"], "Tech Talk")
        self.assertEqual(ep["duration_ms"], 1800000)
        self.assertEqual(ep["resume_position_ms"], 420000)
        self.assertFalse(ep["fully_played"])
        self.assertEqual(ep["image_url"], "https://i.scdn.co/image/show1")

    async def test_poll_player_media_type_and_get_status_playback_speed(self):
        plugin = main_mod.Plugin()
        plugin._settings = dict(common.DEFAULT_SETTINGS)
        plugin._settings["audio_backend"] = "spotify_client"
        plugin._settings["preferred_podcast_speed"] = 1.5
        plugin._access_token = "tok"
        plugin._ensure_token = AsyncMock(return_value="tok")
        plugin._check_tracks_liked = AsyncMock(return_value={})
        plugin._maybe_trigger_local_crossfade = AsyncMock()
        plugin._is_engine_running = MagicMock(return_value=True)
        plugin._is_librespot_running = MagicMock(return_value=False)
        plugin._is_spotify_client_running = MagicMock(return_value=True)

        status = await plugin.get_status()
        self.assertIn("playback_speed", status)
        self.assertEqual(status["playback_speed"], 1.0)

        ep_payload = {
            "is_playing": True,
            "progress_ms": 1000,
            "item": {
                "id": "ep10",
                "type": "episode",
                "uri": "spotify:episode:ep10",
                "name": "Ep 10",
                "duration_ms": 600000,
                "show": {"name": "Pod", "images": [{"url": "https://i.scdn.co/image/pod"}]},
                "images": [{"url": "https://i.scdn.co/image/ep10"}],
            },
        }
        with (
            patch("py_modules.domains.playback.polling._spotify_api_request", return_value=ep_payload),
            patch(
                "py_modules.domains.playback.polling._cdp_set_playback_speed", return_value={"ok": True, "speed": 1.5}
            ) as mock_cdp,
            patch.object(main_mod.decky, "emit", new_callable=AsyncMock) as mock_emit,
        ):
            await plugin._poll_playback()

        meta_calls = [c for c in mock_emit.await_args_list if c.args[0] == "track_metadata"]
        self.assertEqual(len(meta_calls), 1)
        self.assertEqual(meta_calls[0].args[1]["media_type"], "episode")
        self.assertEqual(plugin._playback_speed, 1.5)
        mock_cdp.assert_called_once_with(1.5)

    async def test_poll_player_music_auto_reset_and_podcast_restore(self):
        plugin = main_mod.Plugin()
        plugin._settings = dict(common.DEFAULT_SETTINGS)
        plugin._settings["audio_backend"] = "spotify_client"
        plugin._settings["preferred_podcast_speed"] = 1.5
        plugin._playback_speed = 1.5
        plugin._last_media_is_spoken = True
        plugin._poll_track_id = "ep_prev"
        plugin._access_token = "tok"
        plugin._ensure_token = AsyncMock(return_value="tok")
        plugin._check_tracks_liked = AsyncMock(return_value={"t1": False})
        plugin._maybe_trigger_local_crossfade = AsyncMock()

        music_payload = {
            "is_playing": True,
            "progress_ms": 5000,
            "item": {
                "id": "t1",
                "type": "track",
                "uri": "spotify:track:t1",
                "name": "Song 1",
                "duration_ms": 200000,
                "artists": [{"id": "a1", "name": "Band"}],
                "album": {"id": "al1", "name": "Album", "images": [{"url": "https://i.scdn.co/image/t1"}]},
            },
        }
        with (
            patch("py_modules.domains.playback.polling._spotify_api_request", return_value=music_payload),
            patch(
                "py_modules.domains.playback.polling._cdp_set_playback_speed", return_value={"ok": True, "speed": 1.0}
            ) as mock_cdp,
            patch.object(main_mod.decky, "emit", new_callable=AsyncMock) as mock_emit,
        ):
            await plugin._poll_playback()

        self.assertEqual(plugin._playback_speed, 1.0)
        self.assertEqual(plugin._settings["preferred_podcast_speed"], 1.5)
        mock_cdp.assert_called_once_with(1.0)
        speed_calls = [c for c in mock_emit.await_args_list if c.args[0] == "playback_speed_changed"]
        self.assertEqual(len(speed_calls), 1)
        self.assertEqual(speed_calls[0].args[1], {"speed": 1.0})

        ep_payload = {
            "is_playing": True,
            "progress_ms": 2000,
            "item": {
                "id": "ep_next",
                "type": "episode",
                "uri": "spotify:episode:ep_next",
                "name": "Next Ep",
                "duration_ms": 900000,
                "show": {"name": "Pod", "images": []},
                "images": [],
            },
        }
        with (
            patch("py_modules.domains.playback.polling._spotify_api_request", return_value=ep_payload),
            patch(
                "py_modules.domains.playback.polling._cdp_set_playback_speed", return_value={"ok": True, "speed": 1.5}
            ) as mock_cdp2,
            patch.object(main_mod.decky, "emit", new_callable=AsyncMock) as mock_emit2,
        ):
            await plugin._poll_playback()

        self.assertEqual(plugin._playback_speed, 1.5)
        mock_cdp2.assert_called_once_with(1.5)
        speed_calls2 = [c for c in mock_emit2.await_args_list if c.args[0] == "playback_speed_changed"]
        self.assertEqual(len(speed_calls2), 1)
        self.assertEqual(speed_calls2[0].args[1], {"speed": 1.5})


class TestRateLimitAndDmiCache(unittest.IsolatedAsyncioTestCase):
    async def test_podcasts_and_catalog_return_rate_limited_payload(self):
        plugin = make_plugin("spotify_client")
        err = SpotifyRateLimitError("slow down", retry_after=30)

        with patch.object(lib_podcasts, "_spotify_api_request", side_effect=err):  # -- mock internal seam
            res_show = await rpc_library.get_show_episodes(plugin, "show123")
        self.assertFalse(res_show.get("ok"))
        self.assertTrue(res_show.get("rate_limited"))
        self.assertIn("slow down", res_show.get("error", ""))

        with patch.object(lib_catalog, "_spotify_api_request", side_effect=err):  # -- mock internal seam
            res_album = await rpc_library.get_album_tracks(plugin, "album123")
            res_artist = await rpc_library.get_artist_albums(plugin, "artist123")

        for res in (res_album, res_artist):
            self.assertFalse(res.get("ok"))
            self.assertTrue(res.get("rate_limited"))
            self.assertIn("slow down", res.get("error", ""))

    def test_detect_host_hardware_label_caches_default_paths_only(self):
        orig = controls_liked._cached_host_hardware_label
        controls_liked._cached_host_hardware_label = None
        try:
            with patch.object(controls_liked, "_read_dmi_attr", return_value="jupiter") as mock_dmi:  # -- seam
                first = controls_liked.detect_host_hardware_label(
                    read_power_supply_fn=lambda _: (True, None),
                )
                second = controls_liked.detect_host_hardware_label(
                    read_power_supply_fn=lambda _: (True, None),
                )
            self.assertEqual(first, "Steam Deck")
            self.assertEqual(second, "Steam Deck")
            self.assertEqual(mock_dmi.call_count, 2)

            with patch.object(controls_liked, "_read_dmi_attr", side_effect=["fremont", ""]):  # -- mock internal seam
                custom = controls_liked.detect_host_hardware_label(
                    dmi_root="/tmp/custom-dmi",
                    sysfs_root="/tmp/custom-sysfs",
                    read_power_supply_fn=lambda _: (False, None),
                )
            self.assertEqual(custom, "Steam Machine")
            self.assertEqual(controls_liked._cached_host_hardware_label, "Steam Deck")
        finally:
            controls_liked._cached_host_hardware_label = orig


if __name__ == "__main__":
    unittest.main()
