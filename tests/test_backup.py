import asyncio
import json
import os
import stat
import sys
import tempfile
import unittest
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
from py_modules import backup, common, lyrics_offsets, stats
import main


class ProfileBackupManagerTests(unittest.TestCase):
    def _make_managers(self, tmp_dir: str):
        stats_file = os.path.join(tmp_dir, "listening_stats.json")
        backups_dir = os.path.join(tmp_dir, "backups")
        tracker = stats.StatsTracker(stats_file)
        mgr = backup.ProfileBackupManager(backups_dir=backups_dir, stats_tracker=tracker)
        return tracker, mgr, backups_dir

    def test_create_backup_redacts_secrets_and_sets_0600_permissions(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker, mgr, backups_dir = self._make_managers(tmp_dir)
            tracker.import_data({
                "version": 1,
                "days": {
                    "2026-12-01": {
                        "music_ms": 3_600_000,
                        "podcast_ms": 0,
                        "music_tracks": {},
                        "music_artists": {},
                        "podcast_episodes": {},
                        "podcast_shows": {},
                        "games": {},
                    }
                },
            }, mode="replace")

            settings = {
                **dict(common.DEFAULT_SETTINGS),
                "access_token": "SECRET_ACCESS",
                "refresh_token": "SECRET_REFRESH",
                "token_expires_at": 9999999999,
                "spotify_client_id": "SECRET_CLIENT_ID",
                "active_game_override_snapshot": {"app_id": 1091500},
                "spotify_folder_tree": [{"id": "transient"}],
                "eq_custom_bands": [3.0, 2.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 2.0],
                "pinned_playlists": [{"uri": "spotify:playlist:1", "name": "Favs", "type": "playlist"}],
                "playlist_folders": [{"id": "f1", "name": "Gaming"}],
                "game_audio_profiles": {"1091500": {"app_id": 1091500, "app_name": "Cyberpunk 2077"}},
                "gamepad_chord_bindings": {**common.DEFAULT_CHORD_BINDINGS, "play_pause": [15, 16]},
            }
            offsets = {"trk1": 250}

            res = mgr.create_backup(settings, lyrics_offsets=offsets, deckify_version="0.7.0")
            self.assertTrue(res["ok"])
            self.assertRegex(res["filename"], backup.BACKUP_FILENAME_RE)

            fpath = os.path.join(backups_dir, res["filename"])
            self.assertTrue(os.path.isfile(fpath))
            if os.name != "nt":
                mode = stat.S_IMODE(os.stat(fpath).st_mode)
                self.assertEqual(mode, 0o600)

            with open(fpath, "r", encoding="utf-8") as f:
                data = json.load(f)

            exported_settings = data["settings"]
            for secret_key in backup.REDACTED_SETTING_KEYS:
                self.assertNotIn(secret_key, exported_settings)
            self.assertEqual(exported_settings["eq_custom_bands"][0], 3.0)
            self.assertEqual(exported_settings["pinned_playlists"][0]["uri"], "spotify:playlist:1")
            self.assertEqual(exported_settings["playlist_folders"][0]["id"], "f1")
            self.assertIn("1091500", exported_settings["game_audio_profiles"])
            self.assertEqual(exported_settings["gamepad_chord_bindings"]["play_pause"], [15, 16])
            self.assertEqual(data["lyrics_offsets"], {"trk1": 250})
            self.assertEqual(data["listening_stats"]["days"]["2026-12-01"]["music_ms"], 3_600_000)
            self.assertEqual(data["summary"]["listening_hours"], 1.0)

    def test_path_traversal_and_invalid_filenames_rejected(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, _ = self._make_managers(tmp_dir)
            for bad_name in ("../etc/passwd", "/tmp/foo.json", "not-a-backup.json", "..\\secret.json"):
                res_restore = mgr.restore_backup(bad_name, dict(common.DEFAULT_SETTINGS), mode="replace")
                self.assertFalse(res_restore["ok"])
                res_del = mgr.delete_backup(bad_name)
                self.assertFalse(res_del["ok"])

    def test_replace_restore_preserves_secrets_and_clamps_values(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker, mgr, backups_dir = self._make_managers(tmp_dir)
            fname = "deckify-backup-20261201-120000.json"
            os.makedirs(backups_dir, exist_ok=True)
            payload = {
                "schema_version": 1,
                "created_at": "2026-12-01T12:00:00+00:00",
                "settings": {
                    "access_token": "ATTACKER_TOKEN",
                    "spotify_client_id": "ATTACKER_CLIENT",
                    "eq_preset": "custom",
                    "eq_custom_bands": [99.0, -99.0, 1.5, 0, 0, 0, 0, 0, 0, 0],
                    "offline_storage_path": tmp_dir,
                    "pinned_playlists": [
                        {"uri": "spotify:playlist:a", "name": "A", "type": "playlist"},
                    ],
                },
                "lyrics_offsets": {"trkA": 50000, "trkB": 0, "trkC": -300},
                "listening_stats": {
                    "version": 1,
                    "days": {
                        "2026-12-01": {"music_ms": 5000, "podcast_ms": 0, "music_tracks": {}, "music_artists": {}, "podcast_episodes": {}, "podcast_shows": {}, "games": {}}
                    },
                },
            }
            with open(os.path.join(backups_dir, fname), "w", encoding="utf-8") as f:
                json.dump(payload, f)

            current = {
                **dict(common.DEFAULT_SETTINGS),
                "access_token": "LOCAL_ACCESS",
                "refresh_token": "LOCAL_REFRESH",
                "token_expires_at": 123456,
                "spotify_client_id": "LOCAL_CLIENT",
                "active_game_override_snapshot": {"app_id": 42},
            }
            res = mgr.restore_backup(fname, current, mode="replace")
            self.assertTrue(res["ok"])
            self.assertEqual(res["warnings"], [])
            restored = res["settings"]
            self.assertEqual(restored["access_token"], "LOCAL_ACCESS")
            self.assertEqual(restored["refresh_token"], "LOCAL_REFRESH")
            self.assertEqual(restored["token_expires_at"], 123456)
            self.assertEqual(restored["spotify_client_id"], "LOCAL_CLIENT")
            self.assertEqual(restored["active_game_override_snapshot"], {"app_id": 42})
            self.assertEqual(restored["eq_custom_bands"][0], 12.0)
            self.assertEqual(restored["eq_custom_bands"][1], -12.0)
            self.assertEqual(res["lyrics_offsets"], {"trkA": 10000, "trkC": -300})
            self.assertEqual(tracker.get_stats("all_time")["music_ms"], 5000)

    def test_merge_restore_combines_profiles_pinned_chords_offsets_and_stats(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker, mgr, backups_dir = self._make_managers(tmp_dir)
            tracker.import_data({
                "version": 1,
                "days": {
                    "2026-12-01": {"music_ms": 2000, "podcast_ms": 0, "music_tracks": {}, "music_artists": {}, "podcast_episodes": {}, "podcast_shows": {}, "games": {}}
                },
            }, mode="replace")

            fname = "deckify-backup-20261201-130000.json"
            os.makedirs(backups_dir, exist_ok=True)
            payload = {
                "schema_version": 1,
                "settings": {
                    "game_audio_profiles": {"200": {"app_id": 200, "app_name": "Game B"}},
                    "pinned_playlists": [
                        {"uri": "spotify:playlist:1", "name": "One", "type": "playlist"},
                        {"uri": "spotify:playlist:2", "name": "Two", "type": "playlist"},
                    ],
                    "playlist_folders": [{"id": "f2", "name": "Chill"}],
                    "gamepad_chord_bindings": {**common.DEFAULT_CHORD_BINDINGS, "next": [17]},
                    "eq_custom_bands": [2.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
                    "offline_storage_path": tmp_dir,
                },
                "lyrics_offsets": {"trk2": 150},
                "listening_stats": {
                    "version": 1,
                    "days": {
                        "2026-12-01": {"music_ms": 3000, "podcast_ms": 0, "music_tracks": {}, "music_artists": {}, "podcast_episodes": {}, "podcast_shows": {}, "games": {}}
                    },
                },
            }
            with open(os.path.join(backups_dir, fname), "w", encoding="utf-8") as f:
                json.dump(payload, f)

            current = {
                **dict(common.DEFAULT_SETTINGS),
                "game_audio_profiles": {"100": {"app_id": 100, "app_name": "Game A"}},
                "pinned_playlists": [{"uri": "spotify:playlist:1", "name": "One", "type": "playlist"}],
                "playlist_folders": [{"id": "f1", "name": "Action"}],
                "gamepad_chord_bindings": {**common.DEFAULT_CHORD_BINDINGS, "play_pause": [15]},
                "offline_storage_path": tmp_dir,
            }
            res = mgr.restore_backup(fname, current, mode="merge")
            self.assertTrue(res["ok"])
            merged = res["settings"]
            self.assertIn("100", merged["game_audio_profiles"])
            self.assertIn("200", merged["game_audio_profiles"])
            self.assertEqual(len(merged["pinned_playlists"]), 2)
            self.assertEqual(len(merged["playlist_folders"]), 2)
            self.assertEqual(merged["gamepad_chord_bindings"]["play_pause"], [15])
            self.assertEqual(merged["gamepad_chord_bindings"]["next"], [17])
            self.assertEqual(merged["eq_custom_bands"][0], 2.0)
            self.assertEqual(tracker.get_stats("all_time")["music_ms"], 5000)

    def test_missing_offline_storage_path_falls_back_with_warning(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, backups_dir = self._make_managers(tmp_dir)
            fname = "deckify-backup-20261201-140000.json"
            os.makedirs(backups_dir, exist_ok=True)
            payload = {
                "schema_version": 1,
                "settings": {
                    "offline_storage_path": "/nonexistent/deckify/path/12345",
                },
                "lyrics_offsets": {},
                "listening_stats": {"version": 1, "days": {}},
            }
            with open(os.path.join(backups_dir, fname), "w", encoding="utf-8") as f:
                json.dump(payload, f)

            res = mgr.restore_backup(fname, dict(common.DEFAULT_SETTINGS), mode="replace")
            self.assertTrue(res["ok"])
            self.assertEqual(res["settings"]["offline_storage_path"], common.SPOTIFY_CLIENT_CACHE_DIR)
            self.assertTrue(len(res["warnings"]) >= 1)

    def test_main_backup_rpcs_lifecycle(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            plugin = main.Plugin()
            plugin._settings = dict(common.DEFAULT_SETTINGS)
            plugin._stats_tracker = stats.StatsTracker(os.path.join(tmp_dir, "stats.json"))
            plugin._backup_manager = backup.ProfileBackupManager(
                backups_dir=os.path.join(tmp_dir, "backups"),
                stats_tracker=plugin._stats_tracker,
            )
            plugin._equalizer_manager = SimpleNamespace(apply_preset=AsyncMock())
            plugin._soundtrack_manager = SimpleNamespace(_active_game_app_id=None)
            sfile = os.path.join(tmp_dir, "settings.json")
            ofile = os.path.join(tmp_dir, "lyrics_offsets.json")

            with patch.object(main, "SETTINGS_FILE", sfile), \
                 patch.object(main.lyrics_offsets, "LYRICS_OFFSETS_FILE", ofile):
                created = asyncio.run(plugin.create_profile_backup())
                self.assertTrue(created["ok"])
                listed = asyncio.run(plugin.list_profile_backups())
                self.assertTrue(listed["ok"])
                self.assertEqual(len(listed["backups"]), 1)

                restored = asyncio.run(plugin.restore_profile_backup(created["filename"], "replace"))
                self.assertTrue(restored["ok"])
                plugin._equalizer_manager.apply_preset.assert_awaited()

                deleted = asyncio.run(plugin.delete_profile_backup(created["filename"]))
                self.assertTrue(deleted["ok"])
                listed2 = asyncio.run(plugin.list_profile_backups())
                self.assertEqual(listed2["backups"], [])


if __name__ == "__main__":
    unittest.main()
