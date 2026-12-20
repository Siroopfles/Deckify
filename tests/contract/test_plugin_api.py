import asyncio
import json
import os
import sys
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.error import HTTPError

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "unit"))
import main  # noqa: E402,F401  (decky stub: tests/conftest.py)


class PluginApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.plugin = main.Plugin()
        self.plugin._token_refresh_lock = asyncio.Lock()
        self.plugin._access_token = "valid-token"
        self.plugin._refresh_token = "valid-refresh"
        self.plugin._token_expires_at = 9999999999
        self.plugin._settings = dict(main.DEFAULT_SETTINGS)
        self.plugin._sse = MagicMock()
        self.execute = self.enterContext(patch("py_modules.core.process._exec_impl", new_callable=AsyncMock))
        self.save = self.enterContext(patch("py_modules.core.config._save_settings_impl"))
        self.emit = self.enterContext(patch.object(main.decky, "emit", new_callable=AsyncMock))

    # ── Playback & Queue Controls ──────────────────────────────

    async def test_control_playback_play_with_active_device(self):
        self.plugin._active_device = {"id": "dev1", "name": "Deck"}
        self.execute.return_value = {}
        res = await self.plugin.control_playback("play", "dev1")
        self.assertTrue(res["ok"])
        self.execute.assert_awaited_once_with(
            main._spotify_api_request,
            "me/player/play",
            "valid-token",
            "PUT",
            {"device_id": "dev1"},
        )

    async def test_control_playback_play_auto_transfer_success(self):
        self.plugin._active_device = None
        self.execute.side_effect = HTTPError("url", 404, "Not Found", {}, None)
        with patch.object(self.plugin, "_auto_transfer_and_play", new_callable=AsyncMock) as mock_transfer:
            mock_transfer.return_value = {"ok": True}
            res = await self.plugin.control_playback("play")
            self.assertTrue(res["ok"])
            mock_transfer.assert_awaited_once()

    async def test_control_playback_pause(self):
        self.plugin._active_device = {"id": "dev1"}
        self.execute.return_value = {}
        res = await self.plugin.control_playback("pause")
        self.assertTrue(res["ok"])

    async def test_control_playback_next_and_previous(self):
        self.execute.return_value = {}
        res_next = await self.plugin.control_playback("next")
        self.assertTrue(res_next["ok"])
        res_prev = await self.plugin.control_playback("previous")
        self.assertTrue(res_prev["ok"])

    async def test_control_playback_invalid_action(self):
        res = await self.plugin.control_playback("explode")
        self.assertFalse(res["ok"])
        self.assertIn("Unknown action", res["error"])

    async def test_control_playback_error_handling(self):
        self.execute.side_effect = RuntimeError("Network down")
        res = await self.plugin.control_playback("play")
        self.assertFalse(res["ok"])
        self.assertIn("Network down", res["error"])

    async def test_set_volume_clamps_and_updates(self):
        self.execute.return_value = {}
        res = await self.plugin.set_volume(150)
        self.assertTrue(res["ok"])
        self.execute.assert_awaited_with(
            main._spotify_api_request,
            "me/player/volume",
            "valid-token",
            "PUT",
            {"volume_percent": 100},
        )

        res_neg = await self.plugin.set_volume(-10)
        self.assertTrue(res_neg["ok"])
        self.execute.assert_awaited_with(
            main._spotify_api_request,
            "me/player/volume",
            "valid-token",
            "PUT",
            {"volume_percent": 0},
        )

    async def test_get_queue_formats_items(self):
        self.execute.return_value = {
            "currently_playing": {
                "id": "t1",
                "name": "Track 1",
                "uri": "spotify:track:t1",
                "duration_ms": 180000,
                "artists": [{"name": "Artist 1"}],
                "album": {"name": "Album 1", "images": [{"url": "https://img.com/1"}]},
            },
            "queue": [
                {
                    "id": "t2",
                    "name": "Track 2",
                    "uri": "spotify:track:t2",
                    "duration_ms": 200000,
                    "artists": [{"name": "Artist 2"}],
                    "album": {"name": "Album 2", "images": []},
                }
            ],
        }
        res = await self.plugin.get_queue()
        self.assertTrue(res["ok"])
        self.assertEqual(res["currently_playing"]["id"], "t1")
        self.assertEqual(len(res["queue"]), 1)
        self.assertEqual(res["queue"][0]["name"], "Track 2")

    async def test_add_to_queue(self):
        self.execute.return_value = {}
        res = await self.plugin.add_to_queue("spotify:track:123", "dev1")
        self.assertTrue(res["ok"])
        self.execute.assert_awaited_once_with(
            main._spotify_api_request,
            "me/player/queue",
            "valid-token",
            "POST",
            {"uri": "spotify:track:123", "device_id": "dev1"},
        )

    # ── Playlists & Tracks ─────────────────────────────────────

    async def test_get_playlists_paginated(self):
        self.execute.return_value = {
            "items": [
                {
                    "id": "p1",
                    "name": "Chill Vibes",
                    "uri": "spotify:playlist:p1",
                    "images": [{"url": "https://img/p1"}],
                    "tracks": {"total": 42},
                    "owner": {"id": "user1"},
                }
            ],
            "total": 1,
            "limit": 50,
            "offset": 0,
        }
        res = await self.plugin.get_playlists(offset=0)
        self.assertTrue(res["ok"])
        self.assertEqual(len(res["playlists"]), 1)
        self.assertEqual(res["playlists"][0]["name"], "Chill Vibes")

    async def test_get_playlist_tracks_fetch_all(self):
        page1 = {
            "items": [
                {
                    "track": {
                        "id": "trk1",
                        "name": "Song 1",
                        "uri": "spotify:track:trk1",
                        "duration_ms": 100000,
                        "artists": [{"name": "Artist A"}],
                        "album": {"name": "Album A", "images": []},
                    }
                }
            ],
            "total": 2,
            "limit": 100,
            "offset": 0,
        }
        page2 = {
            "items": [
                {
                    "track": {
                        "id": "trk2",
                        "name": "Song 2",
                        "uri": "spotify:track:trk2",
                        "duration_ms": 120000,
                        "artists": [{"name": "Artist B"}],
                        "album": {"name": "Album B", "images": []},
                    }
                }
            ],
            "total": 2,
            "limit": 100,
            "offset": 100,
        }
        with patch.object(self.plugin, "_check_tracks_liked", new_callable=AsyncMock) as mock_liked:
            mock_liked.return_value = {"trk1": True, "trk2": False}
            self.execute.side_effect = [page1, page2]
            res = await self.plugin.get_playlist_tracks("p1", fetch_all=True)
            self.assertTrue(res["ok"])
            self.assertEqual(len(res["tracks"]), 2)
            self.assertTrue(res["tracks"][0]["is_liked"])
            self.assertFalse(res["tracks"][1]["is_liked"])

    async def test_get_liked_tracks_pagination(self):
        page = {
            "items": [
                {
                    "track": {
                        "id": "lk1",
                        "name": "Liked Song",
                        "uri": "spotify:track:lk1",
                        "duration_ms": 90000,
                        "artists": [{"name": "Liked Artist"}],
                        "album": {"name": "Album L", "images": []},
                    }
                }
            ],
            "total": 1,
            "limit": 50,
            "offset": 0,
        }
        self.execute.return_value = page
        res = await self.plugin.get_liked_tracks(fetch_all=False)
        self.assertTrue(res["ok"])
        self.assertEqual(len(res["tracks"]), 1)
        self.assertTrue(res["tracks"][0]["is_liked"])

    async def test_get_saved_episodes(self):
        self.execute.return_value = {
            "items": [
                {
                    "episode": {
                        "id": "ep1",
                        "name": "Podcast Ep 1",
                        "uri": "spotify:episode:ep1",
                        "duration_ms": 1800000,
                        "show": {"name": "Good Podcast"},
                        "images": [{"url": "https://img/ep1"}],
                    }
                }
            ],
            "total": 1,
            "limit": 50,
            "offset": 0,
        }
        res = await self.plugin.get_saved_episodes()
        self.assertTrue(res["ok"])
        self.assertEqual(len(res["episodes"]), 1)
        self.assertEqual(res["episodes"][0]["name"], "Podcast Ep 1")

    async def test_get_saved_albums_and_album_tracks(self):
        self.execute.return_value = {
            "items": [
                {
                    "album": {
                        "id": "alb1",
                        "name": "Greatest Hits",
                        "uri": "spotify:album:alb1",
                        "artists": [{"name": "Star"}],
                        "images": [],
                        "total_tracks": 12,
                    }
                }
            ],
            "total": 1,
        }
        res_alb = await self.plugin.get_saved_albums()
        self.assertTrue(res_alb["ok"])
        self.assertEqual(len(res_alb["albums"]), 1)

        self.execute.return_value = {
            "items": [
                {
                    "id": "atrk1",
                    "name": "Hit 1",
                    "uri": "spotify:track:atrk1",
                    "duration_ms": 200000,
                    "artists": [{"name": "Star"}],
                }
            ],
            "total": 1,
        }
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):
            res_atrks = await self.plugin.get_album_tracks("alb1")
            self.assertTrue(res_atrks["ok"])
            self.assertEqual(len(res_atrks["tracks"]), 1)

    async def test_get_followed_artists_and_top_tracks(self):
        self.execute.return_value = {
            "artists": {
                "items": [
                    {
                        "id": "art1",
                        "name": "Daft Punk",
                        "uri": "spotify:artist:art1",
                        "images": [],
                    }
                ]
            }
        }
        res_arts = await self.plugin.get_followed_artists()
        self.assertTrue(res_arts["ok"])
        self.assertEqual(len(res_arts["artists"]), 1)

        self.execute.return_value = {
            "tracks": [
                {
                    "id": "top1",
                    "name": "One More Time",
                    "uri": "spotify:track:top1",
                    "duration_ms": 320000,
                    "artists": [{"name": "Daft Punk"}],
                    "album": {"name": "Discovery", "images": []},
                }
            ]
        }
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):
            res_top = await self.plugin.get_artist_top_tracks("art1")
            self.assertTrue(res_top["ok"])
            self.assertEqual(len(res_top["tracks"]), 1)

    async def test_get_recently_played_and_search(self):
        self.execute.return_value = {
            "items": [
                {
                    "track": {
                        "id": "rec1",
                        "name": "Recent Song",
                        "uri": "spotify:track:rec1",
                        "duration_ms": 150000,
                        "artists": [{"name": "Artist R"}],
                        "album": {"name": "Album R", "images": []},
                    },
                    "played_at": "2026-11-08T12:00:00Z",
                }
            ]
        }
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):
            res_rec = await self.plugin.get_recently_played(limit=10)
            self.assertTrue(res_rec["ok"])
            self.assertEqual(len(res_rec["tracks"]), 1)

        self.execute.return_value = {
            "tracks": {"items": [{"id": "s1", "name": "Searched Song"}]},
            "artists": {"items": []},
            "albums": {"items": []},
            "playlists": {"items": []},
        }
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):
            res_search = await self.plugin.search_spotify("test")
            self.assertTrue(res_search["ok"])
            self.assertEqual(len(res_search["tracks"]), 1)

    async def test_get_track_recommendations(self):
        self.execute.return_value = {
            "tracks": [
                {
                    "id": "rec_trk1",
                    "name": "Recommended Song",
                    "uri": "spotify:track:rec_trk1",
                    "duration_ms": 210000,
                    "artists": [{"name": "Reco Artist"}],
                    "album": {"name": "Reco Album", "images": []},
                }
            ]
        }
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):
            res = await self.plugin.get_track_recommendations("seed123")
            self.assertTrue(res["ok"])
            self.assertEqual(len(res["tracks"]), 1)

    async def test_get_lyrics(self):
        async def fake_exec(fn, *a, **k):
            return fn(*a)
        self.execute.side_effect = fake_exec

        lrclib_payload = {
            "syncedLyrics": "[00:10.00] Line one\n[00:15.00] Line two",
            "plainLyrics": "Line one\nLine two",
        }
        # 47-02: lyrics fetch goes through the redirect-blocking opener.
        with patch(
            "py_modules.integrations.spotify.client._urlopen_no_redirect"
        ) as mock_open:
            mock_resp = MagicMock()
            mock_resp.read.return_value = json.dumps(lrclib_payload).encode("utf-8")
            mock_resp.__enter__.return_value = mock_resp
            mock_open.return_value = mock_resp

            res = await self.plugin.get_lyrics("Line one", "Singer", 180)
            self.assertTrue(res["ok"])
            self.assertEqual(res["plain_lyrics"], "Line one\nLine two")
            self.assertIn("Line one", res["synced_lyrics"])

        with patch(
            "py_modules.integrations.spotify.client._urlopen_no_redirect",
            side_effect=Exception("Not found"),
        ):
            res_nf = await self.plugin.get_lyrics("Missing", "Nobody")
            self.assertFalse(res_nf["ok"])

    async def test_play_tracks(self):
        self.execute.return_value = {}
        # Context URI mode
        res_ctx = await self.plugin.play_tracks(context_uri="spotify:album:123", offset_uri="spotify:track:456")
        self.assertTrue(res_ctx["ok"])
        self.execute.assert_awaited_with(
            main._spotify_api_request,
            "me/player/play",
            "valid-token",
            "PUT",
            None,
            {"context_uri": "spotify:album:123", "offset": {"uri": "spotify:track:456"}},
        )

        # URIs list mode
        res_uris = await self.plugin.play_tracks(uris=["spotify:track:1", "spotify:track:2"], position=5000)
        self.assertTrue(res_uris["ok"])
        self.execute.assert_awaited_with(
            main._spotify_api_request,
            "me/player/play",
            "valid-token",
            "PUT",
            None,
            {"uris": ["spotify:track:1", "spotify:track:2"], "offset": {"position": 5000}},
        )

    async def test_play_track_alias_and_delegation(self):
        self.assertEqual(self.plugin.play_track, self.plugin.play_tracks)
        self.execute.return_value = {}
        res = await self.plugin.play_track(
            uris=["spotify:track:queue1", "spotify:track:queue2"], position=0
        )
        self.assertTrue(res["ok"])
        self.execute.assert_awaited_with(
            main._spotify_api_request,
            "me/player/play",
            "valid-token",
            "PUT",
            None,
            {"uris": ["spotify:track:queue1", "spotify:track:queue2"]},
        )

    async def test_get_devices_and_transfer_playback(self):
        self.execute.return_value = {
            "devices": [
                {"id": "d1", "name": "Deck", "is_active": True, "type": "Computer"},
                {"id": "d2", "name": "Phone", "is_active": False, "type": "Smartphone"},
            ]
        }
        res_devs = await self.plugin.get_devices()
        self.assertTrue(res_devs["ok"])
        self.assertEqual(len(res_devs["devices"]), 2)

        self.execute.return_value = {}
        res_trans = await self.plugin.transfer_playback("d2")
        self.assertTrue(res_trans["ok"])
        self.execute.assert_awaited_with(
            main._spotify_api_request,
            "me/player",
            "valid-token",
            "PUT",
            None,
            {"device_ids": ["d2"]},
        )

    # ── Settings & Audio Profiles ──────────────────────────────

    async def test_settings_get_and_set(self):
        original_settings = dict(self.plugin._settings)
        try:
            self.plugin._settings.update({
                "access_token": "secret-access-token",
                "refresh_token": "secret-refresh-token",
                "token_expires_at": 9999999999,
                "active_game_override_snapshot": {"volume": 42},
                "device_name": "Living Room Deck",
            })
            s = await self.plugin.get_settings()
            self.assertIsInstance(s, dict)
            for internal_key in (
                "access_token",
                "refresh_token",
                "token_expires_at",
                "active_game_override_snapshot",
            ):
                self.assertNotIn(internal_key, s)
            self.assertEqual(s.get("device_name"), "Living Room Deck")
        finally:
            self.plugin._settings = original_settings

        # Test audio profiles
        prof_res = await self.plugin.set_setting("game_audio_profiles", {"game_123": 45})
        self.assertTrue(prof_res["ok"])
        self.assertEqual(self.plugin._settings["game_audio_profiles"]["game_123"], 45)

        # Test auto ducking
        duck_res = await self.plugin.set_setting("auto_ducking", False)
        self.assertTrue(duck_res["ok"])
        self.assertFalse(self.plugin._settings["auto_ducking"])

        vol_res = await self.plugin.set_setting("auto_ducking_volume", 20)
        self.assertTrue(vol_res["ok"])
        self.assertEqual(self.plugin._settings["auto_ducking_volume"], 20)

        # Test toasts
        toast_res = await self.plugin.set_setting("toast_enabled", False)
        self.assertTrue(toast_res["ok"])
        self.assertFalse(self.plugin._settings["toast_enabled"])

        pos_res = await self.plugin.set_setting("toast_position", "bottom_left")
        self.assertTrue(pos_res["ok"])
        self.assertEqual(self.plugin._settings["toast_position"], "bottom-left")

    async def test_set_setting_device_name(self):
        res = await self.plugin.set_setting("device_name", "Gamer Deck")
        self.assertTrue(res["ok"])
        self.assertEqual(self.plugin._settings["device_name"], "Gamer Deck")
        self.assertTrue(self.plugin._settings["device_name_customized"])

    async def test_set_setting_audio_backend(self):
        with patch.object(self.plugin, "start_spotify_client", new_callable=AsyncMock) as mock_start:
            mock_start.return_value = {"ok": True}
            res = await self.plugin.set_setting("audio_backend", "spotify_client")
            self.assertTrue(res["ok"])
            mock_start.assert_awaited_once()

    # ── Power & Lifecycle ──────────────────────────────────────

    async def test_shutdown_system(self):
        self.assertFalse(hasattr(main.Plugin, "shutdown_system"))
        async def fake_exec(fn, *a, **k):
            return fn(*a)
        self.execute.side_effect = fake_exec
        with (
            patch("os.path.isfile", return_value=True),
            patch("os.access", return_value=True),
            patch("subprocess.run") as mock_run,
        ):
            mock_run.return_value = MagicMock(returncode=0, stdout="", stderr="")
            res = await self.plugin._shutdown_system()
            self.assertTrue(res["ok"])
            mock_run.assert_called_once()
            argv = mock_run.call_args.args[0]
            self.assertEqual(argv, ["/usr/bin/systemctl", "poweroff"])
            self.assertFalse(mock_run.call_args.kwargs.get("shell", False))

    # ── Lifecycle & Suspend ────────────────────────────────────

    async def test_on_deck_sleep_and_resume(self):
        await self.plugin._on_deck_sleep()

        with patch.object(self.plugin, "_ensure_token", new_callable=AsyncMock) as m_token, \
             patch.object(self.plugin, "_poll_playback", new_callable=AsyncMock) as m_poll, \
             patch.object(self.plugin, "_refresh_audio_stream_info", new_callable=AsyncMock) as m_audio:
            await self.plugin._on_deck_resume()
            m_token.assert_awaited_once()
            m_poll.assert_awaited_once()
            m_audio.assert_awaited_once()
            self.emit.assert_awaited_with("deck_resumed")

    async def test_migration(self):
        main.decky.DECKY_USER_HOME = "/home/deck"
        main.decky.DECKY_HOME = "/home/deck"
        with patch.object(main.decky, "migrate_logs", create=True) as m_logs, \
             patch.object(main.decky, "migrate_settings", create=True) as m_settings, \
             patch.object(main.decky, "migrate_runtime", create=True) as m_runtime:
            await self.plugin._migration()
            m_logs.assert_called_once()
            m_settings.assert_called_once()
            m_runtime.assert_called_once()

    # ── Native Audio Sinks & CDP Auth Status ───────────────────

    async def test_audio_sinks_and_cdp_status(self):
        self.execute.return_value = [{"name": "speakers", "description": "Speakers"}]
        sinks = await self.plugin.get_audio_sinks()
        self.assertTrue(sinks["ok"])
        self.assertEqual(len(sinks["sinks"]), 1)

        self.execute.return_value = True
        res = await self.plugin.set_audio_sink("speakers")
        self.assertTrue(res["ok"])

        self.execute.return_value = {"authenticated": True, "running": True}
        cdp_status = await self.plugin.get_spotify_client_auth_status()
        self.assertTrue(cdp_status["authenticated"])

    async def test_get_status_exposes_phase10_and_phase08_public_settings(self):
        self.plugin._settings.update({
            "overlay_lyrics_enabled": True,
            "overlay_lyrics_offset_ms": -400,
            "overlay_autohide_duration_s": 11,
            "trigger_nav_enabled": False,
            "trigger_seek_seconds": 20,
            "trigger_page_size": 25,
            "show_controller_hints": False,
            "_internal_secret": "do-not-leak",
        })
        res = await self.plugin.get_status()
        settings = res["settings"]
        self.assertEqual(settings["overlay_lyrics_enabled"], True)
        self.assertEqual(settings["overlay_lyrics_offset_ms"], -400)
        self.assertEqual(settings["overlay_autohide_duration_s"], 11)
        self.assertEqual(settings["trigger_nav_enabled"], False)
        self.assertEqual(settings["trigger_seek_seconds"], 20)
        self.assertEqual(settings["trigger_page_size"], 25)
        self.assertEqual(settings["show_controller_hints"], False)
        self.assertNotIn("_internal_secret", settings)

    async def test_poll_playback_emits_live_dj_x_interlude_metadata(self):
        async def fake_exec(fn, *a, **k):
            return fn(*a)

        self.execute.side_effect = fake_exec
        self.plugin._poll_play_state = "playing"
        self.plugin._ensure_token = AsyncMock(return_value="tok-dj")
        self.plugin._is_spotify_client_running = MagicMock(return_value=True)

        # Case 1: item is None during DJ X spoken intro
        player_data_none = {
            "is_playing": True,
            "currently_playing_type": "unknown",
            "context": {"uri": "spotify:playlist:37i9dQZF1EYkqdzj48dyYq"},
            "item": None,
        }
        cdp_state_welcome = {
            "ok": True,
            "is_playing": True,
            "context_uri": "spotify:playlist:37i9dQZF1EYkqdzj48dyYq",
            "track_uri": "",
            "track_name": "",
            "media_type": "unknown",
            "is_dj_interlude": True,
            "image_url": "https://i.scdn.co/image/djx-welcome",
            "title": "Welcome",
            "subtitle": "Up next: Synthwave Mix",
        }
        with patch("py_modules.domains.playback.polling._spotify_api_request", return_value=player_data_none), \
             patch(
                 "py_modules.domains.playback.polling._cdp_get_player_state",
                 return_value=cdp_state_welcome) as m_cdp:
            ok = await self.plugin._poll_playback()
        self.assertTrue(ok)
        m_cdp.assert_called_once()
        meta_calls = [c for c in self.emit.await_args_list if c.args and c.args[0] == "track_metadata"]
        self.assertTrue(meta_calls)
        emitted_meta = meta_calls[-1].args[1]
        self.assertEqual(emitted_meta["name"], "Welcome")
        self.assertEqual(emitted_meta["artist"], "Up next: Synthwave Mix")
        self.assertEqual(emitted_meta["image_url"], "https://i.scdn.co/image/djx-welcome")
        self.assertEqual(emitted_meta["media_type"], "dj_interlude")

        # Case 2: item is non-None with currently_playing_type == "unknown" during DJ X transition
        self.emit.reset_mock()
        player_data_unknown_item = {
            "is_playing": True,
            "currently_playing_type": "unknown",
            "context": {"uri": "spotify:playlist:37i9dQZF1EYkqdzj48dyYq"},
            "item": {"id": "", "name": "", "uri": "", "artists": [], "album": {"name": "", "images": []}},
        }
        cdp_state_up_next = {
            "ok": True,
            "is_playing": True,
            "context_uri": "spotify:playlist:37i9dQZF1EYkqdzj48dyYq",
            "track_uri": "",
            "track_name": "",
            "media_type": "unknown",
            "is_dj_interlude": True,
            "image_url": "https://i.scdn.co/image/djx-vibe",
            "title": "Up next",
            "subtitle": "Late Night Indie",
        }
        with patch("py_modules.domains.playback.polling._spotify_api_request", return_value=player_data_unknown_item), \
             patch(
                 "py_modules.domains.playback.polling._cdp_get_player_state",
                 return_value=cdp_state_up_next) as m_cdp2:
            ok2 = await self.plugin._poll_playback()
        self.assertTrue(ok2)
        m_cdp2.assert_called_once()
        meta_calls2 = [c for c in self.emit.await_args_list if c.args and c.args[0] == "track_metadata"]
        self.assertTrue(meta_calls2)
        emitted_meta2 = meta_calls2[-1].args[1]
        self.assertEqual(emitted_meta2["name"], "Up next")
        self.assertEqual(emitted_meta2["artist"], "Late Night Indie")
        self.assertEqual(emitted_meta2["media_type"], "dj_interlude")

    def test_all_rpc_specs_exposed_on_plugin(self):
        from py_modules.contracts.rpc import RPC_SPECS

        missing = [name for name in RPC_SPECS if not callable(getattr(main.Plugin, name, None))]
        self.assertEqual(missing, [])

    def test_rpc_client_wire_names_match_rpc_specs_and_plugin(self):
        import re
        from pathlib import Path

        from py_modules.contracts.rpc import RPC_SPECS

        rpc_dir = Path(__file__).resolve().parents[2] / "src" / "core" / "rpc"
        rpc_files = sorted(rpc_dir.glob("*.ts")) if rpc_dir.is_dir() else []
        if not rpc_files:
            rpc_files = [Path(__file__).resolve().parents[2] / "src" / "core" / "rpcClient.ts"]
        source = "\n".join(p.read_text(encoding="utf-8") for p in rpc_files)

        wire_names: set[str] = set()
        for match in re.finditer(r"\binvoke(?:Validated(?:WithSignal)?|Ok)\b", source):
            idx = match.end()
            n = len(source)
            while idx < n and source[idx].isspace():
                idx += 1
            if idx < n and source[idx] == "<":
                depth = 0
                while idx < n:
                    if source[idx] == "<":
                        depth += 1
                    elif source[idx] == ">" and (idx == 0 or source[idx - 1] != "="):
                        depth -= 1
                        if depth == 0:
                            idx += 1
                            break
                    idx += 1
                while idx < n and source[idx].isspace():
                    idx += 1
            if idx >= n or source[idx] != "(":
                continue
            idx += 1
            arg_match = re.match(r'\s*["\']([a-zA-Z0-9_]+)["\']', source[idx:])
            if arg_match:
                wire_names.add(arg_match.group(1))

        self.assertTrue(wire_names, "Expected at least one RPC wire name in src/core/rpcClient.ts")

        missing_specs = sorted(name for name in wire_names if name not in RPC_SPECS)
        self.assertEqual(missing_specs, [], f"Wire names missing from RPC_SPECS: {missing_specs}")

        non_canonical_client = sorted(
            name
            for name in wire_names
            if not callable(getattr(main.Plugin, name, None))
            or getattr(main.Plugin, name).__name__ != name
        )
        self.assertEqual(
            non_canonical_client,
            [],
            f"Wire names not canonical on main.Plugin: {non_canonical_client}",
        )

        # Reverse parity: every public (non-`_`) callable on main.Plugin must be
        # wired in rpcClient.ts, a documented Phase 37.3 alias, or explicitly allowlisted.
        COMPAT_ALIASES = frozenset({
            "play_track",      # Phase 37.3 backward-compat alias for play_tracks
            "toggle_like",     # Phase 37.3 backward-compat alias for toggle_like_track
            "set_native_mix",  # Phase 37.3 backward-compat alias for set_native_playlist_mix
        })

        non_canonical_specs = sorted(
            name
            for name in RPC_SPECS
            if not callable(getattr(main.Plugin, name, None))
            or (getattr(main.Plugin, name).__name__ != name and name not in COMPAT_ALIASES)
        )
        self.assertEqual(
            non_canonical_specs,
            [],
            f"RPC_SPECS keys not canonical on main.Plugin: {non_canonical_specs}",
        )

        ALLOWED_NON_CLIENT_PLUGIN_METHODS = frozenset({
            "get_sleep_timer_status",     # Sync status helper embedded in get_status()
        })
        public_plugin_methods = {
            name
            for name in dir(main.Plugin)
            if not name.startswith("_") and callable(getattr(main.Plugin, name))
        }
        extra_public = sorted(
            public_plugin_methods
            - wire_names
            - COMPAT_ALIASES
            - ALLOWED_NON_CLIENT_PLUGIN_METHODS
        )
        self.assertEqual(
            extra_public,
            [],
            f"Uncategorized public methods on main.Plugin: {extra_public}",
        )

    async def test_get_deprecation_warnings_via_plugin_rpc(self):
        from py_modules.core.deprecation import DeprecationRegistry

        registry = DeprecationRegistry()
        registry.warn_once("settings", "legacy_key", "replacement_key")
        self.plugin._deprecation_registry = registry
        res = await self.plugin.get_deprecation_warnings()
        self.assertTrue(res["ok"])
        self.assertEqual(res["unique_count"], 1)
        self.assertEqual(res["total_count"], 1)
        self.assertEqual(res["count"], 1)
        self.assertIsInstance(res["entries"], list)
        self.assertEqual(len(res["entries"]), 1)
        self.assertEqual(res["warnings"], res["entries"])

    async def test_phase40_rpcs_registered_and_profiles_strip_tokens(self):
        from py_modules.contracts.rpc import RPC_SPECS

        expected_rpcs = (
            "scan_local_music",
            "get_local_library",
            "play_local_track",
            "control_local_playback",
            "queue_local_track_next",
            "refresh_local_track_metadata",
            "add_local_music_folder",
            "remove_local_music_folder",
            "get_profiles",
            "switch_profile",
            "remove_profile",
            "rename_profile",
            "get_steam_users",
            "link_profile_to_steam_user",
            "notify_active_steam_user",
        )
        for name in expected_rpcs:
            self.assertIn(name, RPC_SPECS, f"Missing from RPC_SPECS: {name}")
            self.assertTrue(callable(getattr(main.Plugin, name, None)), f"Missing on Plugin: {name}")

        fake_pm = MagicMock()
        fake_pm.get_active_profile_id.return_value = "default"
        fake_pm.list_profiles.return_value = [
            {
                "profile_id": "default",
                "display_name": "Deck User",
                "access_token": "SECRET-ACCESS",
                "refresh_token": "SECRET-REFRESH",
                "token_expires_at": 123456,
            }
        ]
        self.plugin._profiles_manager = fake_pm
        res = await self.plugin.get_profiles()
        self.assertTrue(res["ok"])
        self.assertEqual(res["active_profile_id"], "default")
        self.assertEqual(len(res["profiles"]), 1)
        prof = res["profiles"][0]
        self.assertNotIn("access_token", prof)
        self.assertNotIn("refresh_token", prof)
        self.assertNotIn("token_expires_at", prof)
        self.assertEqual(prof["display_name"], "Deck User")

    async def test_storage_usage_includes_profiles_breakdown_only_for_multi_profile(self):
        self.execute.side_effect = lambda fn, *a, **k: fn(*a)
        fake_pm = MagicMock()
        fake_pm.get_profile_storage_breakdown.return_value = [
            {"profile_id": "default", "label": "One", "bytes": 100}
        ]
        self.plugin._profiles_manager = fake_pm
        single = await self.plugin.get_storage_usage()
        self.assertTrue(single["ok"])
        self.assertNotIn("profiles_breakdown", single)

        fake_pm.get_profile_storage_breakdown.return_value = [
            {"profile_id": "default", "label": "One", "bytes": 100},
            {"profile_id": "two", "label": "Two", "bytes": 200},
        ]
        multi = await self.plugin.get_storage_usage()
        self.assertTrue(multi["ok"])
        self.assertEqual(len(multi["profiles_breakdown"]), 2)

    async def test_status_exposes_local_music_dirs_setting(self):
        self.plugin._settings["local_music_dirs"] = ["/run/media/mmcblk0p1/Music"]
        res = await self.plugin.get_status()
        self.assertEqual(res["settings"]["local_music_dirs"], ["/run/media/mmcblk0p1/Music"])

    async def test_phase41_rpcs_registered_and_delegate(self):
        from py_modules.contracts.rpc import RPC_SPECS

        expected_rpcs = (
            "scan_playlist_issues",
            "clean_playlist_tracks",
            "undo_playlist_clean",
            "get_audio_features",
            "smart_shuffle_playlist",
            "get_new_drops",
            "refresh_new_drops",
        )
        for name in expected_rpcs:
            self.assertIn(name, RPC_SPECS, f"Missing from RPC_SPECS: {name}")
            self.assertTrue(callable(getattr(main.Plugin, name, None)), f"Missing on Plugin: {name}")

        with patch.object(
            main.library_playlists,
            "scan_playlist_issues",
            new_callable=AsyncMock,
            return_value={"ok": True, "duplicates": [], "dead_tracks": []},
        ) as m_scan:
            res = await self.plugin.scan_playlist_issues("pl123", fuzzy=True, keep_policy="newest")
            self.assertTrue(res["ok"])
            m_scan.assert_awaited_once_with(self.plugin, "pl123", fuzzy=True, keep_policy="newest")

        with patch.object(
            main.library_playlists,
            "scan_playlist_issues",
            new_callable=AsyncMock,
            side_effect=RuntimeError("boom"),
        ):
            err_res = await self.plugin.scan_playlist_issues("pl123")
            self.assertFalse(err_res["ok"])
            # 47-01: raw exception text must not leak to RPC callers.
            self.assertNotIn("boom", err_res["error"])

        with patch.object(
            main.library_discovery,
            "refresh_new_drops",
            new_callable=AsyncMock,
            return_value={"ok": True, "releases": []},
        ) as m_drops:
            res = await self.plugin.refresh_new_drops(window_days=14)
            self.assertTrue(res["ok"])
            m_drops.assert_awaited_once_with(self.plugin, window_days=14)

    async def test_status_exposes_phase41_settings_defaults(self):
        res = await self.plugin.get_status()
        settings = res["settings"]
        self.assertEqual(settings.get("audio_features_badges_enabled", True), True)
        self.assertEqual(settings.get("audio_features_key_format", "standard"), "standard")
        self.assertEqual(settings.get("audio_features_external_fallback", False), False)
        self.assertEqual(settings.get("lyrics_karaoke_enabled", True), True)
        self.assertEqual(settings.get("lyrics_translation_enabled", False), False)

    async def test_phase43_rpcs_registered_and_delegate(self):
        import inspect

        from py_modules.contracts.rpc import RPC_SPECS

        expected_rpcs = {
            "get_voice_search_status": 0,
            "list_voice_sources": 0,
            "start_voice_search": 1,
            "stop_voice_search": 0,
            "download_voice_model": 1,
            "delete_voice_model": 1,
            "install_voice_binary": 0,  # D-01: pinned release, no caller url/sha256
        }
        for name, expected_arity in expected_rpcs.items():
            self.assertIn(name, RPC_SPECS, f"Missing from RPC_SPECS: {name}")
            fn = getattr(main.Plugin, name, None)
            self.assertTrue(callable(fn), f"Missing on Plugin: {name}")
            sig = inspect.signature(fn)
            params = [p for p in sig.parameters.values() if p.name != "self"]
            self.assertEqual(
                len(params),
                expected_arity,
                f"Arity mismatch for {name}: expected {expected_arity}, got {len(params)}",
            )

        # Invalid model_id is rejected before any file operation
        bad_dl = await self.plugin.download_voice_model("../../etc/passwd")
        self.assertFalse(bad_dl["ok"])
        bad_del = await self.plugin.delete_voice_model("large")
        self.assertFalse(bad_del["ok"])

        # Mocked VoiceSearchService delegation returns structured ok dict
        fake_svc = MagicMock()
        fake_svc.get_status = AsyncMock(return_value={"enabled": False, "available": False, "reason": "missing_engine"})
        fake_svc.start = AsyncMock(return_value={"ok": False, "error": "Voice search is disabled"})
        fake_svc.stop = MagicMock(return_value={"ok": True, "action": "idle", "state": "idle"})
        self.plugin._voice_search_service = fake_svc

        st = await self.plugin.get_voice_search_status()
        self.assertTrue(st["ok"])
        self.assertFalse(st["enabled"])

        started = await self.plugin.start_voice_search("chord")
        self.assertFalse(started["ok"])
        fake_svc.start.assert_awaited_once_with(source="chord")

        stopped = await self.plugin.stop_voice_search()
        self.assertTrue(stopped["ok"])
        fake_svc.stop.assert_called_once()

    async def test_phase43_settings_defaults_and_storage_bucket(self):
        from py_modules.contracts.settings import AudioSettings

        audio = AudioSettings()
        self.assertIs(audio.voice_search_enabled, False)
        self.assertEqual(audio.voice_search_binary_path, "")
        self.assertEqual(audio.voice_search_model, "base")
        self.assertEqual(audio.voice_search_language, "auto")
        self.assertEqual(audio.voice_search_mic_source, "")

        self.assertIs(main.DEFAULT_SETTINGS["voice_search_enabled"], False)
        self.assertEqual(main.DEFAULT_SETTINGS["voice_search_binary_path"], "")
        self.assertEqual(main.DEFAULT_SETTINGS["voice_search_model"], "base")
        self.assertEqual(main.DEFAULT_SETTINGS["voice_search_language"], "auto")
        self.assertEqual(main.DEFAULT_SETTINGS["voice_search_mic_source"], "")

        self.execute.side_effect = lambda fn, *args, **kwargs: fn(*args, **kwargs)
        storage = await self.plugin.get_storage_usage()
        self.assertTrue(storage["ok"])
        self.assertIn("voice_models", storage)
        vm = storage["voice_models"]
        for key in ("bytes", "files", "path", "models"):
            self.assertIn(key, vm)

    async def test_get_locale_allowlist_and_path_traversal_rejection(self):
        # Valid locale returns dictionary
        res_nl = await self.plugin.get_locale("nl")
        self.assertTrue(res_nl["ok"])
        self.assertEqual(res_nl["code"], "nl")
        self.assertIsInstance(res_nl["dictionary"], dict)
        self.assertIn("common", res_nl["dictionary"])

        # Unknown and traversal attempts are strictly rejected
        for bad in ("../en", "../../etc/passwd", "nl.json", "foo", "", "en/../../main"):
            res = await self.plugin.get_locale(bad)
            self.assertFalse(res["ok"], f"Expected rejection for {bad!r}")
            self.assertEqual(res["error"], "unsupported_locale")
