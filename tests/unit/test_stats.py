import asyncio
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

sys.modules.setdefault(
    "decky",
    SimpleNamespace(
        DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
        logger=Mock(),
        emit=AsyncMock(),
    ),
)
import main  # noqa: E402
from py_modules.core import config as common  # noqa: E402
from py_modules.features import stats  # noqa: E402


class StatsTrackerTests(unittest.TestCase):
    def _make_tracker(self, tmp_dir: str) -> stats.StatsTracker:
        return stats.StatsTracker(os.path.join(tmp_dir, "listening_stats.json"))

    def test_common_default_and_bool_coercion(self):
        self.assertIs(common.DEFAULT_SETTINGS["stats_tracking_enabled"], True)
        with tempfile.TemporaryDirectory() as tmp_dir:
            sfile = os.path.join(tmp_dir, "settings.json")
            with open(sfile, "w", encoding="utf-8") as f:
                json.dump({"stats_tracking_enabled": 0}, f)
            loaded = common._load_settings(sfile)
            self.assertIs(loaded["stats_tracking_enabled"], False)

    def test_monotonic_accumulation_seek_immune_and_suspend_clamp(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker = self._make_tracker(tmp_dir)
            meta = {
                "name": "Track One",
                "artist": "Artist A",
                "artist_id": "artA",
                "album": "Album X",
                "uri": "spotify:track:trk1",
                "media_type": "track",
            }
            # Simulate monotonic clock advancing: 0 -> +5s -> +8s (seek ignored) -> +120s (clamped to 60s)
            t = [100.0]
            with patch.object(stats.time, "monotonic", side_effect=lambda: t[0]):
                tracker.record_tick(
                    is_playing=True,
                    track_id="trk1",
                    track_meta=meta,
                    active_game_app_id=None,
                )
                t[0] = 105.0
                tracker.record_tick(
                    is_playing=True,
                    track_id="trk1",
                    track_meta=meta,
                    active_game_app_id=None,
                )
                t[0] = 113.0
                tracker.record_tick(
                    is_playing=True,
                    track_id="trk1",
                    track_meta=meta,
                    active_game_app_id=None,
                )
                t[0] = 233.0
                tracker.record_tick(
                    is_playing=True,
                    track_id="trk1",
                    track_meta=meta,
                    active_game_app_id=None,
                )
            tracker.flush()

            res = tracker.get_stats("all_time")
            self.assertTrue(res["ok"])
            # 5000ms + 8000ms + 60000ms (clamped from 120000ms) = 73000ms
            self.assertEqual(res["music_ms"], 73_000)
            self.assertEqual(res["podcast_ms"], 0)
            self.assertEqual(res["total_ms"], 73_000)
            self.assertEqual(len(res["top_tracks"]), 1)
            self.assertEqual(res["top_tracks"][0]["ms"], 73_000)
            self.assertEqual(res["top_tracks"][0]["play_count"], 1)

    def test_play_count_threshold_prevents_skip_inflation(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker = self._make_tracker(tmp_dir)
            meta = {"name": "Skipped Song", "artist": "Artist", "media_type": "track"}
            t = [10.0]
            with patch.object(stats.time, "monotonic", side_effect=lambda: t[0]):
                tracker.record_tick(is_playing=True, track_id="skip1", track_meta=meta, active_game_app_id=None)
                t[0] = 13.0
                tracker.record_tick(is_playing=True, track_id="skip1", track_meta=meta, active_game_app_id=None)
            tracker.on_playback_stopped()
            res = tracker.get_stats("all_time")
            self.assertEqual(res["top_tracks"][0]["ms"], 3000)
            self.assertEqual(res["top_tracks"][0]["play_count"], 0)

    def test_music_vs_podcast_separation_and_game_pairing(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker = self._make_tracker(tmp_dir)
            song_meta = {
                "name": "Cyber Beat",
                "artist": "Synth Artist",
                "artist_id": "synth1",
                "uri": "spotify:track:song1",
                "media_type": "track",
            }
            pod_meta = {
                "name": "Episode 42",
                "artist": "Deck Cast",
                "show_name": "Deck Cast",
                "show_id": "show42",
                "uri": "spotify:episode:ep42",
                "media_type": "episode",
            }
            t = [10.0]
            with patch.object(stats.time, "monotonic", side_effect=lambda: t[0]):
                tracker.record_tick(
                    is_playing=True,
                    track_id="song1",
                    track_meta=song_meta,
                    active_game_app_id=1091500,
                    game_name="Cyberpunk 2077",
                )
                t[0] = 25.0
                tracker.record_tick(
                    is_playing=True,
                    track_id="song1",
                    track_meta=song_meta,
                    active_game_app_id=1091500,
                    game_name="Cyberpunk 2077",
                )
                tracker.record_tick(
                    is_playing=True,
                    track_id="ep42",
                    track_meta=pod_meta,
                    active_game_app_id=None,
                )
                t[0] = 45.0
                tracker.record_tick(
                    is_playing=True,
                    track_id="ep42",
                    track_meta=pod_meta,
                    active_game_app_id=None,
                )
            tracker.flush()

            catalog = {
                "1091500": {"app_id": 1091500, "name": "Cyberpunk 2077", "icon_url": "https://cdn.example/cp.jpg"}
            }
            res = tracker.get_stats("all_time", game_catalog=catalog)
            self.assertEqual(res["music_ms"], 15_000)
            self.assertEqual(res["podcast_ms"], 20_000)
            self.assertEqual(res["total_ms"], 35_000)
            self.assertEqual([t["id"] for t in res["top_tracks"]], ["song1"])
            self.assertEqual([e["id"] for e in res["top_episodes"]], ["ep42"])
            self.assertEqual([s["name"] for s in res["top_shows"]], ["Deck Cast"])

            pairings_by_id = {p["app_id"]: p for p in res["game_pairings"]}
            self.assertIn(1091500, pairings_by_id)
            self.assertEqual(pairings_by_id[1091500]["icon_url"], "https://cdn.example/cp.jpg")
            self.assertEqual(pairings_by_id[1091500]["total_ms"], 15_000)
            self.assertIn(0, pairings_by_id)
            self.assertEqual(pairings_by_id[0]["name"], "SteamOS / No Game")
            self.assertEqual(pairings_by_id[0]["total_ms"], 20_000)

    def test_daily_bucket_window_filtering(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker = self._make_tracker(tmp_dir)
            today = datetime.now().date()
            d_today = today.strftime("%Y-%m-%d")
            d_10 = (today - timedelta(days=10)).strftime("%Y-%m-%d")
            d_45 = (today - timedelta(days=45)).strftime("%Y-%m-%d")
            payload = {
                "version": 1,
                "days": {
                    d_today: {
                        "music_ms": 1000,
                        "podcast_ms": 0,
                        "music_tracks": {},
                        "music_artists": {},
                        "podcast_episodes": {},
                        "podcast_shows": {},
                        "games": {},
                    },
                    d_10: {
                        "music_ms": 2000,
                        "podcast_ms": 0,
                        "music_tracks": {},
                        "music_artists": {},
                        "podcast_episodes": {},
                        "podcast_shows": {},
                        "games": {},
                    },
                    d_45: {
                        "music_ms": 4000,
                        "podcast_ms": 0,
                        "music_tracks": {},
                        "music_artists": {},
                        "podcast_episodes": {},
                        "podcast_shows": {},
                        "games": {},
                    },
                },
            }
            tracker.import_data(payload, mode="replace")
            self.assertEqual(tracker.get_stats("week")["music_ms"], 1000)
            self.assertEqual(tracker.get_stats("month")["music_ms"], 3000)
            self.assertEqual(tracker.get_stats("all_time")["music_ms"], 7000)

    def test_opt_out_halts_recording_without_deleting_and_reset_clears(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker = self._make_tracker(tmp_dir)
            meta = {"name": "Song", "artist": "Artist", "media_type": "track"}
            t = [10.0]
            with patch.object(stats.time, "monotonic", side_effect=lambda: t[0]):
                tracker.record_tick(
                    is_playing=True, track_id="s1", track_meta=meta, active_game_app_id=None, enabled=True
                )
                t[0] = 22.0
                tracker.record_tick(
                    is_playing=True, track_id="s1", track_meta=meta, active_game_app_id=None, enabled=True
                )
                # Opt-out
                t[0] = 30.0
                tracker.record_tick(
                    is_playing=True, track_id="s1", track_meta=meta, active_game_app_id=None, enabled=False
                )
                t[0] = 40.0
                tracker.record_tick(
                    is_playing=True, track_id="s1", track_meta=meta, active_game_app_id=None, enabled=False
                )
            self.assertEqual(tracker.get_stats("all_time")["music_ms"], 12_000)

            res = tracker.reset()
            self.assertTrue(res["ok"])
            self.assertEqual(tracker.get_stats("all_time")["total_ms"], 0)
            self.assertEqual(tracker.get_stats("all_time")["top_tracks"], [])

    def test_main_rpc_get_and_reset_stats(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            plugin = main.Plugin()
            plugin._stats_tracker = self._make_tracker(tmp_dir)
            with patch.object(main.vdf_parser, "get_installed_games", return_value=[]):
                res = asyncio.run(plugin.get_listening_stats("week"))
                self.assertTrue(res["ok"])
                self.assertEqual(res["time_range"], "week")
                reset_res = asyncio.run(plugin.reset_listening_stats())
                self.assertTrue(reset_res["ok"])


if __name__ == "__main__":
    unittest.main()
