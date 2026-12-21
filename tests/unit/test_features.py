import asyncio
import contextlib
import tempfile
import time
import unittest
from unittest.mock import AsyncMock, MagicMock, Mock, patch

import main  # noqa: E402,F401  (decky stub: tests/conftest.py)


class DeckifyFeatureTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.plugin = main.Plugin()
        self.plugin._token_refresh_lock = asyncio.Lock()
        self.plugin._access_token = "valid-token"
        self.plugin._refresh_token = "valid-refresh"
        self.plugin._token_expires_at = 9999999999
        self.plugin._settings = dict(main.DEFAULT_SETTINGS)
        self.execute = self.enterContext(patch("py_modules.core.process._exec_impl", new_callable=AsyncMock))
        self.save = self.enterContext(patch("py_modules.core.config._save_settings_impl"))
        self.emit = self.enterContext(patch.object(main.decky, "emit", new_callable=AsyncMock))

    async def test_seek_playback_clamps_and_updates_last_event(self):
        self.plugin._last_event = {"event": "playing", "position_ms": 1000}
        res = await self.plugin.seek_playback(45000, "dev-1")
        self.assertTrue(res["ok"])
        self.assertEqual(res["position_ms"], 45000)
        self.assertEqual(self.plugin._last_event["position_ms"], 45000)
        self.execute.assert_awaited_once_with(
            main._spotify_api_request,
            "me/player/seek",
            "valid-token",
            "PUT",
            {"position_ms": 45000, "device_id": "dev-1"},
        )

    async def test_shuffle_and_repeat_emit_playback_modes(self):
        res_shuf = await self.plugin.set_shuffle(True)
        self.assertTrue(res_shuf["ok"])
        self.assertTrue(self.plugin._shuffle_state)

        res_rep = await self.plugin.set_repeat("track")
        self.assertTrue(res_rep["ok"])
        self.assertEqual(self.plugin._repeat_state, "track")

        bad_rep = await self.plugin.set_repeat("invalid")
        self.assertFalse(bad_rep["ok"])

    async def test_toggle_like_updates_current_track_metadata(self):
        self.plugin._poll_track_id = "track-123"
        self.plugin._is_liked = False
        self.plugin._track_meta = {"track_id": "track-123", "name": "Test Song", "is_liked": False}

        res = await self.plugin.toggle_like_track("track-123", True)
        self.assertTrue(res["ok"])
        self.assertTrue(res["is_liked"])
        self.assertTrue(self.plugin._is_liked)
        self.assertTrue(self.plugin._track_meta["is_liked"])
        self.execute.assert_awaited_once_with(
            main._spotify_api_request,
            "me/library",
            "valid-token",
            "PUT",
            {"uris": "spotify:track:track-123"},
        )

    async def test_lossless_only_allowed_for_spotify_client_and_clean_backend_switching(self):
        # 1. With librespot active, lossless must be rejected
        self.plugin._settings["audio_backend"] = "librespot"
        res_reject = await self.plugin.set_setting("audio_quality", "lossless")
        self.assertFalse(res_reject["ok"])
        self.assertIn("Official Spotify Client", res_reject["error"])

        # 2. Switch to spotify_client -> cleanly stops librespot & starts spotify_client
        with patch.object(self.plugin, "start_spotify_client", new_callable=AsyncMock) as start_sc, \
                patch.object(self.plugin, "start_librespot", new_callable=AsyncMock) as start_ls, \
                patch.object(self.plugin, "_write_spotify_client_prefs"), \
                patch.object(self.plugin, "_configure_pipewire_clock", new_callable=AsyncMock):
            res_switch = await self.plugin.set_setting("audio_backend", "spotify_client")
            self.assertTrue(res_switch["ok"])
            self.assertEqual(self.plugin._settings["audio_backend"], "spotify_client")
            start_sc.assert_awaited_once()

            # 3. Now lossless is allowed!
            res_lossless = await self.plugin.set_setting("audio_quality", "lossless")
            self.assertTrue(res_lossless["ok"])
            self.assertEqual(self.plugin._settings["audio_quality"], "lossless")

            # 4. Switching back to librespot cleanly stops spotify_client and resets quality to 320
            res_back = await self.plugin.set_setting("audio_backend", "librespot")
            self.assertTrue(res_back["ok"])
            self.assertEqual(self.plugin._settings["audio_backend"], "librespot")
            self.assertEqual(self.plugin._settings["audio_quality"], "320")
            self.assertEqual(self.plugin._settings["bitrate"], 320)
            start_ls.assert_awaited_once()

    def test_update_spotify_prefs_content_lossless_and_bitrates(self):
        prefs = 'audio.play_bitrate_enumeration=4\nui.track_notifications_enabled=true\n'
        updated = main._update_spotify_prefs_content(prefs, "lossless", True, True)
        self.assertIn("audio.play_bitrate_enumeration=5", updated)
        self.assertIn("audio.play_bitrate_non_metered_enumeration=5", updated)
        self.assertIn("audio.sync_bitrate_enumeration=5", updated)
        self.assertIn("audio.hifi_upgraded=true", updated)
        self.assertIn("audio.gapless_v2=true", updated)
        self.assertIn("audio.normalize_v2=true", updated)

    def test_parse_pactl_sink_inputs_extracts_sample_rate_and_bit_depth(self):
        sample_output = (
            "Sink Input #142\n"
            "\tDriver: PipeWire\n"
            "\tSample Specification: s24le 2ch 44100Hz\n"
            "\tProperties:\n"
            '\t\tapplication.name = "Spotify"\n'
        )
        info = main._parse_pactl_sink_inputs(sample_output)
        self.assertIsNotNone(info)
        self.assertEqual(info["sample_spec"], "s24le 2ch 44100Hz")
        self.assertEqual(info["format_label"], "24-bit · 44.1 kHz")
        self.assertTrue(info["active"])

    async def test_add_track_to_playlist(self):
        self.execute.return_value = {"snapshot_id": "snap-1"}
        res = await self.plugin.add_track_to_playlist("pl-abc", "3n3Ppam7vgaVa1iaRUc9Lp")
        self.assertTrue(res["ok"])
        self.execute.assert_awaited_once_with(
            main._spotify_api_request,
            "playlists/pl-abc/items",
            "valid-token",
            "POST",
            None,
            {"uris": ["spotify:track:3n3Ppam7vgaVa1iaRUc9Lp"]},
        )

    def test_parse_spotify_rootlist_folders_and_manage_folders(self):
        raw_blob = (
            b"header..."
            b"spotify:start-group:f123:Workout%20Mixes\x00"
            b"spotify:playlist:37i9dQZF1DX76Wlfdnj7AP\x00"
            b"spotify:playlist:37i9dQZF1DX0XUsuxWHRQd\x00"
            b"spotify:end-group:f123\x00"
        )
        parsed = main._parse_spotify_rootlist_folders(raw_blob)
        self.assertEqual(len(parsed), 1)
        self.assertEqual(parsed[0]["name"], "Workout Mixes")
        self.assertEqual(
            parsed[0]["playlist_ids"],
            ["37i9dQZF1DX76Wlfdnj7AP", "37i9dQZF1DX0XUsuxWHRQd"],
        )

    async def test_manage_playlist_folder_crud(self):
        with patch.object(self.plugin, "_sync_native_spotify_folders", return_value=[]):
            res_create = await self.plugin.manage_playlist_folder("create", "", "Chill Vibes", "")
            self.assertTrue(res_create["ok"])
            self.assertEqual(len(res_create["folders"]), 1)
            folder_id = res_create["folders"][0]["id"]

            res_add = await self.plugin.manage_playlist_folder("add_playlist", folder_id, "", "pl-99")
            self.assertTrue(res_add["ok"])
            self.assertIn("pl-99", res_add["folders"][0]["playlist_ids"])

            res_rem = await self.plugin.manage_playlist_folder("remove_playlist", folder_id, "", "pl-99")
            self.assertTrue(res_rem["ok"])
            self.assertNotIn("pl-99", res_rem["folders"][0]["playlist_ids"])

            res_del = await self.plugin.manage_playlist_folder("delete", folder_id, "", "")
            self.assertTrue(res_del["ok"])
            self.assertEqual(len(res_del["folders"]), 0)

    async def test_queue_and_add_to_queue(self):
        self.execute.return_value = {
            "currently_playing": {
                "id": "t1",
                "name": "Current Song",
                "artists": [{"name": "Artist A"}],
                "album": {"name": "Album A", "images": []},
                "uri": "spotify:track:t1",
                "duration_ms": 180000,
            },
            "queue": [
                {
                    "id": "t2",
                    "name": "Next Song",
                    "artists": [{"name": "Artist B"}],
                    "album": {"name": "Album B", "images": []},
                    "uri": "spotify:track:t2",
                    "duration_ms": 200000,
                }
            ],
        }
        q_res = await self.plugin.get_queue()
        self.assertTrue(q_res["ok"])
        self.assertEqual(q_res["currently_playing"]["name"], "Current Song")
        self.assertEqual(len(q_res["queue"]), 1)
        self.assertEqual(q_res["queue"][0]["name"], "Next Song")

        add_res = await self.plugin.add_to_queue("spotify:track:t2")
        self.assertTrue(add_res["ok"])

    async def test_librespot_includes_normalisation_flags_and_no_simulated_mix(self):
        self.plugin._settings = {
            **main.DEFAULT_SETTINGS,
            "audio_backend": "librespot",
            "device_name": "SteamMachine",
            "normalisation": True,
            "normalisation_pregain": 1.5,
            "gapless": False,
            "autoplay": True,
        }
        process = Mock(pid=555)
        with tempfile.TemporaryDirectory() as tmpdir, \
                patch.object(main, "CACHE_DIR", tmpdir), \
                patch.object(main.os.path, "isfile", return_value=True), \
                patch.object(main.subprocess, "Popen", return_value=process) as popen, \
                patch.object(self.plugin, "_kill_stale_librespot"), \
                patch.object(self.plugin, "_kill_spotify_client", new_callable=AsyncMock), \
                patch.object(self.plugin, "_configure_pipewire_clock", new_callable=AsyncMock), \
                patch.object(self.plugin, "_write_pid"), \
                patch.object(self.plugin, "_start_monitor"):
            res = await self.plugin.start_librespot()
            self.assertTrue(res["ok"])
            cmd = popen.call_args.args[0]
            self.assertIn("--enable-volume-normalisation", cmd)
            self.assertIn("--disable-gapless", cmd)
            self.assertIn("--autoplay", cmd)
            self.assertEqual(cmd[cmd.index("--autoplay") + 1], "on")
            self.assertFalse(hasattr(self.plugin, "start_mix_play"))
            self.assertFalse(hasattr(self.plugin, "toggle_playlist_mix"))

    async def test_cdp_recursive_folders_sync_and_cache(self):
        fake_cdp_tree = [
            {
                "id": "spotify-folder-111",
                "uri": "spotify:start-group:111:My%20playlists",
                "name": "My playlists",
                "source": "spotify_client",
                "playlist_ids": ["pl_top"],
                "playlists": [
                    {
                        "id": "pl_top",
                        "name": "Top Playlist",
                        "uri": "spotify:playlist:pl_top",
                        "image_url": "spotify:image:ab67706c0000da840000",
                        "track_count": 42,
                        "owner_id": "user1",
                        "can_mix": True,
                        "is_mixed": False,
                    }
                ],
                "subfolders": [
                    {
                        "id": "spotify-folder-222",
                        "uri": "spotify:start-group:222:Genre",
                        "name": "Genre",
                        "source": "spotify_client",
                        "playlist_ids": ["pl_sub"],
                        "playlists": [
                            {
                                "id": "pl_sub",
                                "name": "Drum & Bass",
                                "uri": "spotify:playlist:pl_sub",
                                "image_url": "https://i.scdn.co/image/ab67706c0000da841111",
                                "track_count": 100,
                                "owner_id": "user1",
                                "can_mix": True,
                                "is_mixed": True,
                            }
                        ],
                        "subfolders": [],
                    }
                ],
            }
        ]
        self.execute.return_value = fake_cdp_tree
        res = await self.plugin.get_playlist_folders()
        self.assertTrue(res["ok"])
        self.assertEqual(len(res["folders"]), 1)
        top = res["folders"][0]
        self.assertEqual(top["name"], "My playlists")
        self.assertTrue(top["playlists"][0]["image_url"].startswith("https://i.scdn.co/image/"))
        self.assertEqual(len(top["subfolders"]), 1)
        self.assertEqual(top["subfolders"][0]["name"], "Genre")
        self.assertTrue(top["subfolders"][0]["playlists"][0]["is_mixed"])

        # When CDP is unavailable (e.g. switched back to librespot), cached tree is still returned
        self.execute.return_value = None
        res_cached = await self.plugin.get_playlist_folders()
        self.assertTrue(res_cached["ok"])
        self.assertEqual(len(res_cached["folders"]), 1)
        self.assertEqual(res_cached["folders"][0]["subfolders"][0]["name"], "Genre")

    async def test_native_playlist_mix_requires_spotify_client_backend(self):
        self.plugin._settings["audio_backend"] = "librespot"
        denied = await self.plugin.set_native_playlist_mix("pl_sub", True)
        self.assertFalse(denied["ok"])
        self.assertIn("Official Spotify Client", denied["error"])

        self.plugin._settings["audio_backend"] = "spotify_client"
        self.execute.return_value = {"ok": True, "playlist_id": "pl_sub", "is_mixed": True}
        allowed = await self.plugin.set_native_playlist_mix("pl_sub", True)
        self.assertTrue(allowed["ok"])
        self.assertTrue(allowed["is_mixed"])

    async def test_set_native_playlist_mix_librespot_triggers_fallback_play(self):
        """Verify that librespot active state triggers play_tracks fallback when play_now=True."""
        self.plugin._settings["audio_backend"] = "librespot"
        with patch.object(self.plugin, "play_tracks", new_callable=AsyncMock) as mock_play:
            mock_play.return_value = {"ok": True}
            res = await self.plugin.set_native_playlist_mix("pl_fallback", enabled=True, play_now=True)
            self.assertFalse(res["ok"])
            self.assertIn("Official Spotify Client", res["error"])
            mock_play.assert_awaited_once_with(context_uri="spotify:playlist:pl_fallback")

    async def test_control_playback_play_pause(self):
        self.plugin._poll_play_state = "playing"
        res = await self.plugin.control_playback("play_pause")
        self.assertTrue(res["ok"])
        self.execute.assert_awaited_with(main._spotify_api_request, "me/player/pause", "valid-token", "PUT", None)

        self.plugin._poll_play_state = "paused"
        res = await self.plugin.control_playback("play_pause")
        self.assertTrue(res["ok"])
        self.execute.assert_awaited_with(main._spotify_api_request, "me/player/play", "valid-token", "PUT", None)

    async def test_backend_sleep_timer(self):
        res = await self.plugin.set_sleep_timer(15, shutdown_on_finish=True, end_of_track=False)
        self.assertTrue(res["ok"])
        self.assertTrue(res["sleep_timer"]["active"])
        self.assertAlmostEqual(res["sleep_timer"]["remaining_seconds"], 15 * 60, delta=2)
        self.assertTrue(res["sleep_timer"]["shutdown_on_finish"])

        status = self.plugin.get_sleep_timer_status()
        self.assertTrue(status["active"])

        # Cancel timer
        cancel_res = await self.plugin.set_sleep_timer(None)
        self.assertTrue(cancel_res["ok"])
        self.assertFalse(cancel_res["sleep_timer"]["active"])

    async def test_create_and_remove_playlist_track(self):
        self.execute.side_effect = [
            {"id": "new_pl_id", "name": "Chill Beats"},
            {"snapshot_id": "snap123"},
        ]
        create_res = await self.plugin.create_playlist("Chill Beats", public=True)
        self.assertTrue(create_res["ok"])
        self.assertEqual(create_res["playlist"]["id"], "new_pl_id")

        remove_res = await self.plugin.remove_track_from_playlist("new_pl_id", "spotify:track:1234")
        self.assertTrue(remove_res["ok"])

    def test_rpc_method_aliases(self):
        """Verify backward-compatible method aliases for frontend RPC bindings."""
        from main import Plugin
        self.assertEqual(Plugin.play_track, Plugin.play_tracks)
        self.assertEqual(Plugin.toggle_like, Plugin.toggle_like_track)
        self.assertEqual(Plugin.set_native_mix, Plugin.set_native_playlist_mix)

    async def test_toast_sound_enabled_setting(self):
        from py_modules.core.config import DEFAULT_SETTINGS
        self.assertIn("toast_sound_enabled", DEFAULT_SETTINGS)
        self.assertIs(DEFAULT_SETTINGS["toast_sound_enabled"], False)

        self.plugin._settings["toast_sound_enabled"] = False
        status = await self.plugin.get_status()
        self.assertIn("toast_sound_enabled", status["settings"])
        self.assertIs(status["settings"]["toast_sound_enabled"], False)

        res = await self.plugin.set_setting("toast_sound_enabled", 1)
        self.assertTrue(res["ok"])
        self.assertIs(self.plugin._settings["toast_sound_enabled"], True)

    async def test_sleep_timer_fade_timed_pauses_drains_restores_before_shutdown(self):

        events = []
        fading_during_start = []

        async def mock_start_fade(duration):
            fading_during_start.append(self.plugin._sleep_timer_fading)
            events.append(("start_sleep_fade", round(duration, 1)))

        async def mock_release(restore_duration=0.0, wait=False):
            events.append(("release_sleep_lock", restore_duration, wait))

        async def mock_control(action):
            events.append(("control_playback", action))
            return {"ok": True}

        async def mock_shutdown():
            events.append(("shutdown_system",))
            return {"ok": True}

        from py_modules.core.app_context import AppContext
        from py_modules.features.sleep_timer import SleepTimerManager, monotonic_now

        self.plugin._settings["sleep_timer_fade_enabled"] = True
        self.plugin._settings["sleep_timer_fade_duration"] = 30
        self.plugin._sleep_timer_end_of_track = False
        self.plugin._sleep_timer_shutdown = True
        self.plugin._sleep_timer_end = monotonic_now() + 10.0  # < 30s -> immediate fade
        self.plugin._volume_fader = main.volume.VolumeFader(self.plugin)
        self.plugin._volume_fader.start_sleep_fade = AsyncMock(side_effect=mock_start_fade)
        self.plugin._volume_fader.release_sleep_lock = AsyncMock(side_effect=mock_release)
        self.plugin.control_playback = AsyncMock(side_effect=mock_control)
        self.plugin._shutdown_system = AsyncMock(side_effect=mock_shutdown)

        mgr = SleepTimerManager(
            AppContext(plugin=self.plugin, settings=self.plugin._settings, logger=main.decky.logger),
            plugin=self.plugin,
        )
        mgr._end_of_track = False
        mgr._shutdown = True
        mgr._end = self.plugin._sleep_timer_end

        sleep_calls = []
        real_sleep = asyncio.sleep

        async def mock_sleep(delay):
            sleep_calls.append(delay)
            await real_sleep(0)

        with patch("py_modules.features.sleep_timer.asyncio.sleep", side_effect=mock_sleep):
            await mgr._worker()

        self.assertEqual(fading_during_start, [True])
        self.assertFalse(self.plugin._sleep_timer_fading)
        self.assertIn(1.2, sleep_calls)
        self.assertEqual(
            [e[0] for e in events],
            ["start_sleep_fade", "control_playback", "release_sleep_lock", "shutdown_system"],
        )
        self.assertEqual(events[1], ("control_playback", "pause"))
        self.assertEqual(events[2], ("release_sleep_lock", 0.0, True))

    async def test_sleep_timer_end_of_track_skips_fade(self):
        from py_modules.core.app_context import AppContext
        from py_modules.features.sleep_timer import SleepTimerManager

        self.plugin._settings["sleep_timer_fade_enabled"] = True
        self.plugin._sleep_timer_end_of_track = True
        self.plugin._sleep_timer_shutdown = False
        self.plugin._poll_track_id = "track-1"
        self.plugin._poll_play_state = "playing"
        self.plugin._volume_fader = main.volume.VolumeFader(self.plugin)
        self.plugin._volume_fader.start_sleep_fade = AsyncMock()
        self.plugin.control_playback = AsyncMock(return_value={"ok": True})

        mgr = SleepTimerManager(
            AppContext(plugin=self.plugin, settings=self.plugin._settings, logger=main.decky.logger),
            plugin=self.plugin,
        )
        mgr._end_of_track = True
        mgr._shutdown = False

        async def mock_sleep(_delay):
            self.plugin._poll_track_id = "track-2"

        with patch("py_modules.features.sleep_timer.asyncio.sleep", side_effect=mock_sleep):
            await mgr._worker()

        self.plugin._volume_fader.start_sleep_fade.assert_not_awaited()
        self.plugin.control_playback.assert_awaited_once_with("pause")

    async def test_sleep_timer_fade_disabled_skips_fade(self):
        from py_modules.core.app_context import AppContext
        from py_modules.features.sleep_timer import SleepTimerManager, monotonic_now

        self.plugin._settings["sleep_timer_fade_enabled"] = False
        self.plugin._sleep_timer_end_of_track = False
        self.plugin._sleep_timer_shutdown = False
        self.plugin._sleep_timer_end = monotonic_now() - 0.1
        self.plugin._volume_fader = main.volume.VolumeFader(self.plugin)
        self.plugin._volume_fader.start_sleep_fade = AsyncMock()
        self.plugin.control_playback = AsyncMock(return_value={"ok": True})

        mgr = SleepTimerManager(
            AppContext(plugin=self.plugin, settings=self.plugin._settings, logger=main.decky.logger),
            plugin=self.plugin,
        )
        mgr._end_of_track = False
        mgr._shutdown = False
        mgr._end = self.plugin._sleep_timer_end

        await mgr._worker()

        self.plugin._volume_fader.start_sleep_fade.assert_not_awaited()
        self.plugin.control_playback.assert_awaited_once_with("pause")

    async def test_sleep_timer_cancel_mid_fade_restores_half_second(self):
        from py_modules.integrations.steam import system as sys_mod

        self.plugin._settings["sleep_timer_fade_enabled"] = True
        self.plugin._settings["sleep_timer_fade_duration"] = 30
        self.plugin._volume_fader = main.volume.VolumeFader(self.plugin)

        fade_started = asyncio.Event()

        async def hang_fade(_duration):
            self.plugin._volume_fader._sleep_locked = True
            fade_started.set()
            await asyncio.Event().wait()

        self.plugin._volume_fader.start_sleep_fade = AsyncMock(side_effect=hang_fade)
        self.plugin._volume_fader.release_sleep_lock = AsyncMock()

        from py_modules.features.sleep_timer import monotonic_now

        await sys_mod.set_sleep_timer(self.plugin, minutes=1, shutdown_on_finish=False, end_of_track=False)
        # Force immediate fade by moving _end within fade window
        self.plugin._sleep_timer_manager._end = monotonic_now() + 5
        self.plugin._sleep_timer_end = self.plugin._sleep_timer_manager._end
        await asyncio.wait_for(fade_started.wait(), timeout=2.0)

        cancel_res = await sys_mod.set_sleep_timer(self.plugin, minutes=0)
        self.assertTrue(cancel_res["ok"])
        self.assertFalse(cancel_res["sleep_timer"]["active"])
        self.assertFalse(self.plugin._sleep_timer_fading)
        self.plugin._volume_fader.release_sleep_lock.assert_awaited_once_with(0.5, wait=False)

    async def test_get_sleep_timer_status_includes_fading(self):
        from py_modules.integrations.steam import system as sys_mod

        # Inactive -> fading: False
        self.plugin._sleep_timer_task = None
        inactive = sys_mod.get_sleep_timer_status(self.plugin)
        self.assertFalse(inactive["fading"])

        # Active & fading -> fading: True
        async def _wait_forever():
            await asyncio.Event().wait()

        from py_modules.features.sleep_timer import monotonic_now

        task = asyncio.create_task(_wait_forever())
        try:
            self.plugin._sleep_timer_task = task
            self.plugin._sleep_timer_end = monotonic_now() + 10
            self.plugin._sleep_timer_end_of_track = False
            self.plugin._sleep_timer_shutdown = False
            self.plugin._sleep_timer_fading = True

            active_fading = sys_mod.get_sleep_timer_status(self.plugin)
            self.assertTrue(active_fading["active"])
            self.assertTrue(active_fading["fading"])

            self.plugin._sleep_timer_fading = False
            active_not_fading = sys_mod.get_sleep_timer_status(self.plugin)
            self.assertFalse(active_not_fading["fading"])
        finally:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    async def test_sleep_timer_fade_settings_defaults_and_clamping(self):
        self.assertTrue(main.DEFAULT_SETTINGS.get("sleep_timer_fade_enabled"))
        self.assertEqual(main.DEFAULT_SETTINGS.get("sleep_timer_fade_duration"), 30)

        res_low = await self.plugin.set_setting("sleep_timer_fade_duration", 2)
        self.assertTrue(res_low["ok"])
        self.assertEqual(self.plugin._settings["sleep_timer_fade_duration"], 5)

        res_high = await self.plugin.set_setting("sleep_timer_fade_duration", 300)
        self.assertTrue(res_high["ok"])
        self.assertEqual(self.plugin._settings["sleep_timer_fade_duration"], 120)

        res_bad = await self.plugin.set_setting("sleep_timer_fade_duration", "bad")
        self.assertFalse(res_bad["ok"])
        self.assertIn("error", res_bad)

        res_toggle = await self.plugin.set_setting("sleep_timer_fade_enabled", False)
        self.assertTrue(res_toggle["ok"])
        self.assertFalse(self.plugin._settings["sleep_timer_fade_enabled"])

    async def test_sleep_timer_fade_settings_exposed_in_get_status(self):
        self.plugin._is_engine_running = MagicMock(return_value=False)
        self.plugin._is_librespot_running = MagicMock(return_value=False)
        self.plugin._is_spotify_client_running = MagicMock(return_value=False)
        status = await self.plugin.get_status()
        self.assertIn("sleep_timer_fade_enabled", status["settings"])
        self.assertIn("sleep_timer_fade_duration", status["settings"])
        self.assertTrue(status["settings"]["sleep_timer_fade_enabled"])
        self.assertEqual(status["settings"]["sleep_timer_fade_duration"], 30)

    async def test_load_settings_impl_sanitizes_sleep_fade(self):
        import json
        import os
        import tempfile

        from py_modules.core.config import _load_settings

        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as tf:
            json.dump({"sleep_timer_fade_enabled": 0, "sleep_timer_fade_duration": 2}, tf)
            path = tf.name
        try:
            loaded = _load_settings(path)
            self.assertIs(loaded["sleep_timer_fade_enabled"], False)
            self.assertEqual(loaded["sleep_timer_fade_duration"], 5)

            with open(path, "w") as f:
                json.dump({"sleep_timer_fade_enabled": "yes", "sleep_timer_fade_duration": 999}, f)
            loaded_high = _load_settings(path)
            self.assertIs(loaded_high["sleep_timer_fade_enabled"], True)
            self.assertEqual(loaded_high["sleep_timer_fade_duration"], 120)

            with open(path, "w") as f:
                json.dump({"sleep_timer_fade_duration": "invalid"}, f)
            loaded_bad = _load_settings(path)
            self.assertEqual(loaded_bad["sleep_timer_fade_duration"], 30)
        finally:
            os.remove(path)

    async def test_end_of_track_pauses_at_duration_boundary_before_next_track(self):
        from py_modules.core.app_context import AppContext
        from py_modules.features.sleep_timer import SleepTimerManager, monotonic_now

        self.plugin._sleep_timer_end_of_track = True
        self.plugin._sleep_timer_end = 0
        self.plugin._poll_track_id = "track_same"
        self.plugin._poll_play_state = "playing"
        self.plugin._poll_duration_ms = 180000
        self.plugin._poll_progress_ms = 179900
        self.plugin._poll_updated_at = monotonic_now()
        self.plugin.control_playback = AsyncMock(return_value={"ok": True})

        mgr = SleepTimerManager(
            AppContext(plugin=self.plugin, settings=self.plugin._settings, logger=main.decky.logger),
            plugin=self.plugin,
        )
        mgr._end_of_track = True
        mgr._end = 0.0

        await asyncio.wait_for(mgr._worker(), timeout=1.0)
        self.plugin.control_playback.assert_awaited_once_with("pause")

    async def test_poll_updated_at_writers_share_monotonic_clock_domain(self):
        import inspect
        import re

        from py_modules.domains.playback import local_player, polling
        from py_modules.features.sleep_timer import monotonic_now

        for mod in (local_player, polling):
            src = inspect.getsource(mod)
            self.assertIsNone(re.search(r"_poll_updated_at\s*=\s*time\.time\(\)", src), mod.__name__)
            self.assertIn("_poll_updated_at = monotonic_now()", src, mod.__name__)
            self.assertIs(mod.monotonic_now, monotonic_now)

        # An epoch timestamp would clamp elapsed to 0.0 against the monotonic clock; monotonic advances.
        from conftest import FakeClock

        with FakeClock(auto_advance=False) as clock:
            updated_at = monotonic_now()
            clock.advance(0.02)
            self.assertGreater(monotonic_now() - updated_at, 0.0)
            self.assertEqual(max(0.0, monotonic_now() - time.time()), 0.0)

    async def test_auto_transfer_and_play_play_false_returns_device_id(self):
        from py_modules.domains import playback as rpc_playback
        from py_modules.domains.playback import controls as playback_controls

        self.plugin._poll_play_state = "paused"
        self.plugin._settings["device_name"] = "SteamMachine"
        self.execute.side_effect = [
            {
                "devices": [
                    {"id": "phone-1", "name": "Phone", "is_active": False},
                    {"id": "steam-1", "name": "SteamMachine", "is_active": False},
                ]
            },
            {},
        ]
        with patch.object(playback_controls, "_exec", self.execute):
            res = await rpc_playback.auto_transfer_and_play(self.plugin, "tok", "", play=False)
        self.assertTrue(res["ok"])
        self.assertEqual(res.get("device_id"), "steam-1")
        self.assertEqual(self.plugin._poll_play_state, "paused")
        put_call = self.execute.call_args_list[1]
        self.assertEqual(put_call.args[1], "me/player")
        self.assertEqual(put_call.args[5], {"device_ids": ["steam-1"], "play": False})

    async def test_play_tracks_context_uri_404_transfers_with_play_false(self):
        import io
        from urllib.error import HTTPError

        from py_modules.domains import playback as rpc_playback
        from py_modules.domains.playback import controls as playback_controls

        err_404 = HTTPError("url", 404, "Not Found", {}, io.BytesIO(b"{}"))
        self.execute.side_effect = [err_404, {}]
        with patch.object(playback_controls, "_exec", self.execute), patch.object(
            self.plugin,
            "_auto_transfer_and_play",
            AsyncMock(return_value={"ok": True, "device_id": "dev-1"}),
        ) as mock_transfer, patch(
            "py_modules.domains.library.playlists.get_playlist_tracks",
            AsyncMock(return_value={"tracks": []}),
        ), patch.object(playback_controls.asyncio, "sleep", AsyncMock()):
            res = await rpc_playback.play_tracks(
                self.plugin, context_uri="spotify:playlist:daylist123"
            )

        self.assertTrue(res["ok"])
        mock_transfer.assert_awaited_once_with("valid-token", play=False)
        retry_call = self.execute.call_args_list[1]
        self.assertEqual(retry_call.args[1], "me/player/play")
        self.assertEqual(retry_call.args[4], {"device_id": "dev-1"})
        self.assertEqual(retry_call.args[5], {"context_uri": "spotify:playlist:daylist123"})


if __name__ == "__main__":
    unittest.main()
