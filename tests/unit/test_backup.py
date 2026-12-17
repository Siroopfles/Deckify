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
import main  # noqa: E402
from py_modules.core import config as common  # noqa: E402
from py_modules.features import backup, stats  # noqa: E402


class ProfileBackupManagerTests(unittest.TestCase):
    def _make_managers(self, tmp_dir: str):
        stats_file = os.path.join(tmp_dir, "listening_stats.json")
        backups_dir = os.path.join(tmp_dir, "backups")
        downloads_dir = os.path.join(tmp_dir, "downloads")
        tracker = stats.StatsTracker(stats_file)
        mgr = backup.ProfileBackupManager(
            backups_dir=backups_dir,
            stats_tracker=tracker,
            downloads_dir=downloads_dir,
        )
        return tracker, mgr, backups_dir

    @staticmethod
    def _seal_v2(payload: dict) -> dict:
        sealed = dict(payload)
        sealed["schema_version"] = backup.BACKUP_SCHEMA_VERSION
        sealed.setdefault("source_device", "Steam Deck")
        sealed.pop("sha256", None)
        sealed["sha256"] = backup._compute_backup_sha256(sealed)
        return sealed

    def test_create_backup_redacts_secrets_and_sets_0600_permissions(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker, mgr, backups_dir = self._make_managers(tmp_dir)
            tracker.import_data(
                {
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
                },
                mode="replace",
            )

            settings = {
                **dict(common.DEFAULT_SETTINGS),
                "access_token": "SECRET_ACCESS",
                "refresh_token": "SECRET_REFRESH",
                "token_expires_at": 9999999999,
                "spotify_client_id": "SECRET_CLIENT_ID",
                "ha_webhook_url": "http://192.168.1.10:8123/api/webhook/SECRET_HOOK",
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

            with open(fpath, encoding="utf-8") as f:
                data = json.load(f)

            exported_settings = data["settings"]
            for secret_key in backup.REDACTED_SETTING_KEYS:
                self.assertNotIn(secret_key, exported_settings)
            self.assertNotIn("SECRET_HOOK", json.dumps(data))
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
            payload = self._seal_v2(
                {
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
                            "2026-12-01": {
                                "music_ms": 5000,
                                "podcast_ms": 0,
                                "music_tracks": {},
                                "music_artists": {},
                                "podcast_episodes": {},
                                "podcast_shows": {},
                                "games": {},
                            }
                        },
                    },
                }
            )
            with open(os.path.join(backups_dir, fname), "w", encoding="utf-8") as f:
                json.dump(payload, f)

            current = {
                **dict(common.DEFAULT_SETTINGS),
                "access_token": "LOCAL_ACCESS",
                "refresh_token": "LOCAL_REFRESH",
                "token_expires_at": 123456,
                "spotify_client_id": "LOCAL_CLIENT",
                "active_game_override_snapshot": {"app_id": 42},
                "ha_webhook_url": "http://192.168.1.10:8123/api/webhook/LOCAL_HOOK",
                "ha_mqtt_password": "LOCAL_MQTT_PW",
            }
            res = mgr.restore_backup(fname, current, mode="replace")
            self.assertTrue(res["ok"])
            # /tmp offline paths are refused now (FEAT-19): fallback warning.
            self.assertTrue(any("Offline storage path" in w for w in res["warnings"]))
            self.assertEqual(res["settings"]["offline_storage_path"], common.SPOTIFY_CLIENT_CACHE_DIR)
            restored = res["settings"]
            self.assertEqual(restored["access_token"], "LOCAL_ACCESS")
            self.assertEqual(restored["refresh_token"], "LOCAL_REFRESH")
            self.assertEqual(restored["token_expires_at"], 123456)
            self.assertEqual(restored["spotify_client_id"], "LOCAL_CLIENT")
            self.assertEqual(restored["active_game_override_snapshot"], {"app_id": 42})
            self.assertEqual(
                restored["ha_webhook_url"],
                "http://192.168.1.10:8123/api/webhook/LOCAL_HOOK",
            )
            self.assertEqual(restored["ha_mqtt_password"], "LOCAL_MQTT_PW")
            self.assertEqual(restored["eq_custom_bands"][0], 12.0)
            self.assertEqual(restored["eq_custom_bands"][1], -12.0)
            self.assertEqual(res["lyrics_offsets"], {"trkA": 10000, "trkC": -300})
            self.assertEqual(tracker.get_stats("all_time")["music_ms"], 5000)

    def test_merge_restore_combines_profiles_pinned_chords_offsets_and_stats(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            tracker, mgr, backups_dir = self._make_managers(tmp_dir)
            tracker.import_data(
                {
                    "version": 1,
                    "days": {
                        "2026-12-01": {
                            "music_ms": 2000,
                            "podcast_ms": 0,
                            "music_tracks": {},
                            "music_artists": {},
                            "podcast_episodes": {},
                            "podcast_shows": {},
                            "games": {},
                        }
                    },
                },
                mode="replace",
            )

            fname = "deckify-backup-20261201-130000.json"
            os.makedirs(backups_dir, exist_ok=True)
            payload = self._seal_v2(
                {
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
                            "2026-12-01": {
                                "music_ms": 3000,
                                "podcast_ms": 0,
                                "music_tracks": {},
                                "music_artists": {},
                                "podcast_episodes": {},
                                "podcast_shows": {},
                                "games": {},
                            }
                        },
                    },
                }
            )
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
            payload = self._seal_v2(
                {
                    "settings": {
                        "offline_storage_path": "/nonexistent/deckify/path/12345",
                    },
                    "lyrics_offsets": {},
                    "listening_stats": {"version": 1, "days": {}},
                }
            )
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

            with (
                patch.object(main, "SETTINGS_FILE", sfile),
                patch.object(main.lyrics_offsets, "LYRICS_OFFSETS_FILE", ofile),
            ):
                created = asyncio.run(plugin.create_profile_backup())
                self.assertTrue(created["ok"])
                listed = asyncio.run(plugin.list_profile_backups())
                self.assertTrue(listed["ok"])
                self.assertEqual(len(listed["backups"]), 1)

                restored = asyncio.run(plugin.restore_profile_backup(created["filename"], "replace"))
                self.assertTrue(restored["ok"])
                plugin._equalizer_manager.apply_preset.assert_awaited()
                listed_after = asyncio.run(plugin.list_profile_backups())
                self.assertTrue(any("-pre-import" in b["filename"] for b in listed_after["backups"]))

                for b in listed_after["backups"]:
                    deleted = asyncio.run(plugin.delete_profile_backup(b["filename"]))
                    self.assertTrue(deleted["ok"])
                listed2 = asyncio.run(plugin.list_profile_backups())
                self.assertEqual(listed2["backups"], [])

    def test_v2_envelope_and_sha256_determinism(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, backups_dir = self._make_managers(tmp_dir)
            res = mgr.export_profile_backup(
                dict(common.DEFAULT_SETTINGS),
                lyrics_offsets={"trk1": 120},
                deckify_version="0.8.0-beta.3",
                source_device="Steam Deck",
            )
            self.assertTrue(res["ok"])
            self.assertEqual(res["schema_version"], 2)
            self.assertEqual(res["source_device"], "Steam Deck")
            self.assertEqual(len(res["sha256"]), 64)

            with open(os.path.join(backups_dir, res["filename"]), encoding="utf-8") as f:
                raw = json.load(f)
            body = {k: v for k, v in raw.items() if k != "sha256"}
            self.assertEqual(backup._compute_backup_sha256(body), raw["sha256"])
            self.assertEqual(
                backup._compute_backup_sha256(body), backup._compute_backup_sha256(dict(reversed(list(body.items()))))
            )

    def test_cross_device_hardware_fields_preserved_and_uninstalled_profiles_kept(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, backups_dir = self._make_managers(tmp_dir)
            fname = "deckify-backup-20261207-100000.json"
            os.makedirs(backups_dir, exist_ok=True)
            payload = self._seal_v2(
                {
                    "source_device": "Steam Deck",
                    "settings": {
                        "dock_target_sink": "alsa_output.pci-deck-speaker",
                        "dock_auto_switch_enabled": False,
                        "dock_respect_bluetooth": False,
                        "dock_pause_on_undock": False,
                        "offline_storage_path": "/home/deck/.cache/deckify/offline",
                        "device_name": "My Steam Deck",
                        "device_name_customized": True,
                        "tv_auto_activate_mode": "never",
                        "tv_layout_override": "handheld",
                        "audio_backend": "spotifyd",
                        "eq_preset": "bass",
                        "game_audio_profiles": {
                            "9999999": {"app_id": 9999999, "app_name": "Uninstalled Game"},
                        },
                    },
                    "lyrics_offsets": {"trk9": 400},
                    "listening_stats": {"version": 1, "days": {}},
                }
            )
            with open(os.path.join(backups_dir, fname), "w", encoding="utf-8") as f:
                json.dump(payload, f)

            target_machine_settings = {
                **dict(common.DEFAULT_SETTINGS),
                "dock_target_sink": "alsa_output.hdmi-stereo",
                "dock_auto_switch_enabled": True,
                "dock_respect_bluetooth": True,
                "dock_pause_on_undock": True,
                "offline_storage_path": "/var/home/deck/ssd-cache",
                "device_name": "Living Room Steam Machine",
                "device_name_customized": True,
                "tv_auto_activate_mode": "always",
                "tv_layout_override": "tv",
                "audio_backend": "librespot",
            }
            res = mgr.restore_profile_backup(
                fname,
                mode="replace",
                current_settings=target_machine_settings,
            )
            self.assertTrue(res["ok"])
            restored = res["settings"]
            self.assertEqual(restored["dock_target_sink"], "alsa_output.hdmi-stereo")
            self.assertTrue(restored["dock_auto_switch_enabled"])
            self.assertTrue(restored["dock_respect_bluetooth"])
            self.assertTrue(restored["dock_pause_on_undock"])
            self.assertEqual(restored["offline_storage_path"], "/var/home/deck/ssd-cache")
            self.assertEqual(restored["device_name"], "Living Room Steam Machine")
            self.assertTrue(restored["device_name_customized"])
            self.assertEqual(restored["tv_auto_activate_mode"], "always")
            self.assertEqual(restored["tv_layout_override"], "tv")
            self.assertEqual(restored["audio_backend"], "librespot")
            # Portable preferences and uninstalled game soundtrack profiles are migrated
            self.assertEqual(restored["eq_preset"], "bass")
            self.assertIn("9999999", restored["game_audio_profiles"])

    def test_downloads_source_export_list_preview_restore_and_traversal_guard(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, _ = self._make_managers(tmp_dir)
            settings = {
                **dict(common.DEFAULT_SETTINGS),
                "game_audio_profiles": {"1091500": {"app_id": 1091500, "app_name": "Cyberpunk 2077"}},
                "pinned_playlists": [{"uri": "spotify:playlist:1", "name": "Favs", "type": "playlist"}],
            }
            exp = mgr.export_profile_backup(
                settings, lyrics_offsets={"trk1": 100}, source="downloads", source_device="Steam Machine"
            )
            self.assertTrue(exp["ok"])
            self.assertEqual(exp["source"], "downloads")

            listed = mgr.list_backups(source="downloads")
            self.assertEqual(len(listed), 1)
            self.assertEqual(listed[0]["filename"], exp["filename"])
            self.assertTrue(listed[0]["checksum_valid"])

            preview = mgr.preview_profile_backup(exp["filename"], source="downloads")
            self.assertTrue(preview["ok"])
            self.assertTrue(preview["checksum_valid"])
            self.assertFalse(preview["version_mismatch"])
            self.assertEqual(preview["source_device"], "Steam Machine")
            self.assertEqual(preview["summary"]["profiles"], 1)
            self.assertEqual(preview["summary"]["pinned"], 1)
            self.assertEqual(preview["summary"]["offsets"], 1)

            for bad_name in ("../etc/passwd", "../deckify-backup-20261207-100000.json", "evil.json"):
                self.assertFalse(mgr.preview_profile_backup(bad_name, source="downloads")["ok"])
                self.assertFalse(mgr.restore_profile_backup(bad_name, mode="merge", source="downloads")["ok"])

            # Symlink inside downloads is rejected
            dl_dir = mgr._get_source_dir("downloads")
            sym_path = os.path.join(dl_dir, "deckify-backup-20261207-999999.json")
            try:
                os.symlink(os.path.join(dl_dir, exp["filename"]), sym_path)
            except (OSError, NotImplementedError):
                self.skipTest("symlinks not supported on this filesystem")
            self.assertFalse(
                mgr.preview_profile_backup("deckify-backup-20261207-999999.json", source="downloads")["ok"]
            )

    def test_tampered_or_version_mismatched_backup_rejected_unless_allow_unverified(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, backups_dir = self._make_managers(tmp_dir)
            fname = "deckify-backup-20261207-110000.json"
            os.makedirs(backups_dir, exist_ok=True)
            payload = self._seal_v2(
                {
                    "settings": {
                        "eq_custom_bands": [42.0, -42.0, 1.0, 0, 0, 0, 0, 0, 0, 0],
                    },
                    "lyrics_offsets": {"trk1": 99999},
                    "listening_stats": {"version": 1, "days": {}},
                }
            )
            # Tamper with payload after sealing
            payload["settings"]["eq_preset"] = "rock"
            fpath = os.path.join(backups_dir, fname)
            with open(fpath, "w", encoding="utf-8") as f:
                json.dump(payload, f)

            preview = mgr.preview_profile_backup(fname)
            self.assertTrue(preview["ok"])
            self.assertFalse(preview["checksum_valid"])

            refused = mgr.restore_profile_backup(fname, mode="merge", current_settings=dict(common.DEFAULT_SETTINGS))
            self.assertFalse(refused["ok"])
            self.assertEqual(refused["error"], "checksum_mismatch")

            overridden = mgr.restore_profile_backup(
                fname,
                mode="merge",
                current_settings=dict(common.DEFAULT_SETTINGS),
                allow_unverified=True,
            )
            self.assertTrue(overridden["ok"])
            self.assertIsNotNone(overridden["safety_backup_filename"])
            self.assertIn("-pre-import", overridden["safety_backup_filename"])
            self.assertEqual(overridden["settings"]["eq_custom_bands"][0], 12.0)
            self.assertEqual(overridden["settings"]["eq_custom_bands"][1], -12.0)
            self.assertEqual(overridden["lyrics_offsets"]["trk1"], 10000)

            # Version mismatch check
            v1_fname = "deckify-backup-20261207-110001.json"
            v1_payload = {
                "schema_version": 1,
                "settings": {"eq_preset": "flat"},
                "lyrics_offsets": {},
                "listening_stats": {"version": 1, "days": {}},
            }
            with open(os.path.join(backups_dir, v1_fname), "w", encoding="utf-8") as f:
                json.dump(v1_payload, f)

            v1_preview = mgr.preview_profile_backup(v1_fname)
            self.assertTrue(v1_preview["ok"])
            self.assertTrue(v1_preview["version_mismatch"])
            v1_refused = mgr.restore_profile_backup(
                v1_fname, mode="merge", current_settings=dict(common.DEFAULT_SETTINGS)
            )
            self.assertFalse(v1_refused["ok"])
            self.assertEqual(v1_refused["error"], "version_mismatch")

    def test_layout_backup_allow_list_tv_keys_and_checksum(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, backups_dir = self._make_managers(tmp_dir)
            settings = {
                **dict(common.DEFAULT_SETTINGS),
                "access_token": "SECRET_ACCESS",
                "refresh_token": "SECRET_REFRESH",
                "ha_webhook_token": "SECRET_HA_TOKEN",
                "dock_target_sink": "alsa_output.pci-deck-speaker",
                "offline_storage_path": "/home/deck/offline",
                "audio_backend": "spotifyd",
                "device_name": "Living Room Steam Machine",
                "device_name_customized": True,
                "scopes_version": 9,
                "eq_preset": "rock",
                "eq_custom_bands": [5.0, 4.0, 3.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
                "game_audio_profiles": {"1091500": {"app_id": 1091500, "app_name": "Cyberpunk 2077"}},
                "tv_layout_override": "tv",
                "tv_auto_activate_mode": "always",
                "overlay_position": "bottom-right",
                "accent_theme": "blue",
                "ui_language": "nl",
                "pinned_playlists": [{"uri": "spotify:playlist:1", "name": "Favs", "type": "playlist"}],
            }
            res = mgr.create_backup(
                settings,
                deckify_version="0.9.0",
                source_device="Steam Machine",
                scope="layout",
                ui_state={"steam_menu_position": 4, "ignored_key": "nope"},
            )
            self.assertTrue(res["ok"])
            self.assertEqual(res["scope"], "layout")
            self.assertEqual(res["ui_state"], {"steam_menu_position": 4})

            fpath = os.path.join(backups_dir, res["filename"])
            with open(fpath, encoding="utf-8") as f:
                data = json.load(f)

            self.assertEqual(data["scope"], "layout")
            self.assertEqual(data["schema_version"], backup.BACKUP_SCHEMA_VERSION)
            self.assertNotIn("lyrics_offsets", data)
            self.assertNotIn("listening_stats", data)
            self.assertEqual(data["ui_state"], {"steam_menu_position": 4})

            exported = data["settings"]
            self.assertEqual(exported["tv_layout_override"], "tv")
            self.assertEqual(exported["tv_auto_activate_mode"], "always")
            self.assertEqual(exported["overlay_position"], "bottom-right")
            self.assertEqual(exported["accent_theme"], "blue")
            self.assertEqual(exported["ui_language"], "nl")
            self.assertEqual(exported["pinned_playlists"][0]["uri"], "spotify:playlist:1")
            for key in exported:
                self.assertIn(key, backup.LAYOUT_PROFILE_SETTING_KEYS)
            for protected_key in backup.LAYOUT_PROTECTED_LOCAL_KEYS:
                self.assertNotIn(protected_key, exported)
            self.assertNotIn("eq_preset", exported)
            self.assertNotIn("game_audio_profiles", exported)

            body = {k: v for k, v in data.items() if k != "sha256"}
            self.assertEqual(backup._compute_backup_sha256(body), data["sha256"])

            listed = mgr.list_backups()
            self.assertEqual(len(listed), 1)
            self.assertEqual(listed[0]["scope"], "layout")
            self.assertTrue(listed[0]["checksum_valid"])

    def test_sanitize_ui_state_drops_invalid_values_and_unknown_keys(self):
        self.assertEqual(backup._sanitize_ui_state(None), {})
        self.assertEqual(backup._sanitize_ui_state("not-a-dict"), {})
        self.assertEqual(backup._sanitize_ui_state({"steam_menu_position": 1}), {"steam_menu_position": 1})
        self.assertEqual(backup._sanitize_ui_state({"steam_menu_position": 9}), {"steam_menu_position": 9})
        for bad in (0, -1, 10, True, False, "4", 4.5, None):
            self.assertEqual(backup._sanitize_ui_state({"steam_menu_position": bad}), {})
        self.assertEqual(
            backup._sanitize_ui_state({"steam_menu_position": 3, "extra": "drop"}),
            {"steam_menu_position": 3},
        )

    def test_layout_preview_and_restore_ignore_injected_protected_keys_and_sync_ui_state(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, backups_dir = self._make_managers(tmp_dir)
            fname = "deckify-backup-20261214-120000-layout.json"
            os.makedirs(backups_dir, exist_ok=True)
            payload = self._seal_v2(
                {
                    "scope": "layout",
                    "created_at": "2026-12-14T12:00:00+00:00",
                    "settings": {
                        "tv_layout_override": "tv",
                        "tv_auto_activate_mode": "always",
                        "overlay_position": "bottom-left",
                        "access_token": "EVIL_TOKEN",
                        "ha_webhook_token": "EVIL_WEBHOOK",
                        "dock_target_sink": "alsa_output.evil",
                        "offline_storage_path": "/tmp/evil",
                        "audio_backend": "evil_backend",
                        "eq_preset": "rock",
                    },
                    "ui_state": {"steam_menu_position": 6, "unknown": 123},
                }
            )
            with open(os.path.join(backups_dir, fname), "w", encoding="utf-8") as f:
                json.dump(payload, f)

            current = {
                **dict(common.DEFAULT_SETTINGS),
                "access_token": "LOCAL_ACCESS",
                "ha_webhook_token": "LOCAL_HA_TOKEN",
                "dock_target_sink": "alsa_output.hdmi-stereo",
                "offline_storage_path": "/home/deck/ssd",
                "audio_backend": "librespot",
                "eq_preset": "flat",
                "tv_layout_override": "handheld",
                "tv_auto_activate_mode": "never",
                "overlay_position": "top-left",
            }
            preview = mgr.preview_profile_backup(fname, current_settings=current)
            self.assertTrue(preview["ok"])
            self.assertEqual(preview["scope"], "layout")
            self.assertTrue(preview["checksum_valid"])
            self.assertEqual(preview["ui_state"], {"steam_menu_position": 6})
            changed_keys = {item["key"]: item for item in preview["changed_layout_keys"]}
            self.assertEqual(
                changed_keys["tv_layout_override"],
                {"key": "tv_layout_override", "current": "handheld", "incoming": "tv"},
            )
            self.assertEqual(
                changed_keys["tv_auto_activate_mode"],
                {"key": "tv_auto_activate_mode", "current": "never", "incoming": "always"},
            )
            self.assertIn("access_token", preview["protected_local_keys"])
            self.assertIn("dock_target_sink", preview["protected_local_keys"])
            self.assertIn("offline_storage_path", preview["protected_local_keys"])
            self.assertIn("ha_webhook_token", preview["protected_local_keys"])

            restored = mgr.restore_backup(
                fname,
                current_settings=current,
                current_offsets={"trk1": 150},
                mode="merge",
            )
            self.assertTrue(restored["ok"])
            self.assertEqual(restored["scope"], "layout")
            self.assertEqual(restored["applied_ui_state"], {"steam_menu_position": 6})
            self.assertIsNotNone(restored["safety_backup_filename"])
            self.assertIn("-pre-import", restored["safety_backup_filename"])
            self.assertEqual(restored["lyrics_offsets"], {"trk1": 150})
            self.assertIn("access_token", restored["ignored_keys"])
            self.assertIn("dock_target_sink", restored["ignored_keys"])
            self.assertIn("eq_preset", restored["ignored_keys"])

            next_settings = restored["settings"]
            self.assertEqual(next_settings["tv_layout_override"], "tv")
            self.assertEqual(next_settings["tv_auto_activate_mode"], "always")
            self.assertEqual(next_settings["overlay_position"], "bottom-left")
            # Protected local keys and non-layout keys remain untouched
            self.assertEqual(next_settings["access_token"], "LOCAL_ACCESS")
            self.assertEqual(next_settings["ha_webhook_token"], "LOCAL_HA_TOKEN")
            self.assertEqual(next_settings["dock_target_sink"], "alsa_output.hdmi-stereo")
            self.assertEqual(next_settings["offline_storage_path"], "/home/deck/ssd")
            self.assertEqual(next_settings["audio_backend"], "librespot")
            self.assertEqual(next_settings["eq_preset"], "flat")

    def test_layout_tamper_rejected_invalid_scope_rejected_and_legacy_defaults_to_full(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, backups_dir = self._make_managers(tmp_dir)
            os.makedirs(backups_dir, exist_ok=True)

            bad_create = mgr.create_backup(dict(common.DEFAULT_SETTINGS), scope="evil")
            self.assertFalse(bad_create["ok"])
            self.assertIn("scope", bad_create["error"])

            # Invalid scope inside file
            bad_fname = "deckify-backup-20261214-120001.json"
            bad_payload = self._seal_v2({"scope": "evil", "settings": {}})
            with open(os.path.join(backups_dir, bad_fname), "w", encoding="utf-8") as f:
                json.dump(bad_payload, f)
            self.assertFalse(mgr.preview_profile_backup(bad_fname)["ok"])
            self.assertFalse(mgr.restore_backup(bad_fname, current_settings=dict(common.DEFAULT_SETTINGS))["ok"])

            # Tampered layout backup rejected
            tampered_fname = "deckify-backup-20261214-120002-layout.json"
            tampered_payload = self._seal_v2({
                "scope": "layout",
                "settings": {"overlay_position": "top-left"},
            })
            tampered_payload["settings"]["overlay_position"] = "bottom-right"
            with open(os.path.join(backups_dir, tampered_fname), "w", encoding="utf-8") as f:
                json.dump(tampered_payload, f)
            refused = mgr.restore_backup(tampered_fname, current_settings=dict(common.DEFAULT_SETTINGS))
            self.assertFalse(refused["ok"])
            self.assertEqual(refused["error"], "checksum_mismatch")

            # Legacy v2 backup without `scope` field defaults to "full"
            legacy_fname = "deckify-backup-20261214-120003.json"
            legacy_payload = self._seal_v2({
                "settings": {"eq_preset": "bass"},
                "lyrics_offsets": {"trk1": 200},
                "listening_stats": {"version": 1, "days": {}},
            })
            legacy_payload.pop("scope", None)
            legacy_payload["sha256"] = backup._compute_backup_sha256(
                {k: v for k, v in legacy_payload.items() if k != "sha256"}
            )
            with open(os.path.join(backups_dir, legacy_fname), "w", encoding="utf-8") as f:
                json.dump(legacy_payload, f)

            legacy_preview = mgr.preview_profile_backup(legacy_fname)
            self.assertTrue(legacy_preview["ok"])
            self.assertEqual(legacy_preview["scope"], "full")
            self.assertTrue(legacy_preview["checksum_valid"])

            legacy_restore = mgr.restore_backup(
                legacy_fname, current_settings=dict(common.DEFAULT_SETTINGS), mode="replace"
            )
            self.assertTrue(legacy_restore["ok"])
            self.assertEqual(legacy_restore["scope"], "full")
            self.assertEqual(legacy_restore["settings"]["eq_preset"], "bass")
            self.assertEqual(legacy_restore["lyrics_offsets"], {"trk1": 200})


    def test_verify_envelope_strict_int_and_unhashable_folder_ids(self):
        for bad_version in (2.0, True, "2", None):
            payload = {"schema_version": bad_version, "settings": {}}
            payload["sha256"] = backup._compute_backup_sha256(payload)
            _valid, mismatch, _raw = backup.ProfileBackupManager._verify_envelope(payload)
            self.assertTrue(mismatch, bad_version)
        merged = backup._merge_playlist_folders(
            [{"id": ["unhashable"], "name": "A"}],
            [{"id": {"x": 1}, "name": "B"}, {"id": "f1", "name": "C"}, {"id": "f1", "name": "dup"}],
        )
        self.assertEqual([f["name"] for f in merged], ["A", "B", "C"])

    def test_symlinked_backup_target_refused_and_no_temp_pollution(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, backups_dir = self._make_managers(tmp_dir)
            os.makedirs(backups_dir, exist_ok=True)
            outside = os.path.join(tmp_dir, "outside.json")
            with open(outside, "w", encoding="utf-8") as fh:
                fh.write("{}")
            link = os.path.join(backups_dir, "deckify-backup-20261201-120000.json")
            os.symlink(outside, link)
            with self.assertRaises(ValueError):
                backup._write_json_0600(link, {"x": 1})
            with open(outside, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), "{}")
            # Restore through the symlink is refused (O_NOFOLLOW/read guard).
            res = mgr.restore_backup(
                "deckify-backup-20261201-120000.json",
                dict(common.DEFAULT_SETTINGS),
                mode="replace",
            )
            self.assertFalse(res["ok"])
            # In-memory sanitize leaves no validate temp / .v1.bak behind.
            mgr._sanitize_imported_settings({"eq_preset": "custom"})
            leftovers = [n for n in os.listdir(backups_dir) if "validate" in n or n.endswith(".v1.bak")]
            self.assertEqual(leftovers, [])

    def test_downloads_dir_is_deck_home_and_tag_capped(self):
        self.assertEqual(backup.DOWNLOADS_DIR, os.path.join(backup.DECK_HOME, "Downloads"))
        with tempfile.TemporaryDirectory() as tmp_dir:
            _, mgr, _ = self._make_managers(tmp_dir)
            res = mgr.create_backup(dict(common.DEFAULT_SETTINGS), tag="x" * 500)
            self.assertTrue(res["ok"])
            self.assertLessEqual(len(res["filename"]), len("deckify-backup-20261201-120000-") + 64 + len(".json"))


if __name__ == "__main__":
    unittest.main()
