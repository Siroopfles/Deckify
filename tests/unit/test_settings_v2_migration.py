"""Unit tests for SettingsV2 schema, V1_TO_V2_MAP coverage, and v1 -> v2 migration."""

from __future__ import annotations

import dataclasses
import json
import os
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from py_modules.contracts.settings import (
    SETTINGS_DOMAIN_CLASSES,
    SETTINGS_FIELD_META,
    V1_TO_V2_MAP,
    SettingsV2,
)
from py_modules.core import config, settings_rpc
from py_modules.core.config import (
    DEFAULT_SETTINGS,
    _save_settings,
    flat_to_v2,
    get_setting_value,
    load_settings_v2,
    load_tokens,
    set_setting_value,
    v2_to_flat,
)
from py_modules.core.deprecation import DeprecationRegistry


class TestSettingsV2Contract(unittest.TestCase):
    """Verify SettingsV2 schema completeness and generated SETTINGS_META."""

    def test_every_default_setting_is_mapped_in_v1_to_v2_map(self) -> None:
        unmapped = [key for key in DEFAULT_SETTINGS if key not in V1_TO_V2_MAP]
        self.assertEqual(unmapped, [], f"Unmapped DEFAULT_SETTINGS keys: {unmapped}")

        expected_domains = {
            "audio",
            "overlay",
            "playback",
            "features",
            "chords",
            "soundtracks",
        }
        self.assertEqual(set(SETTINGS_DOMAIN_CLASSES.keys()), expected_domains)
        v2_fields = {f.name for f in dataclasses.fields(SettingsV2)}
        self.assertEqual(v2_fields, {"schema_version"} | expected_domains)

        for key, (domain, field_name) in V1_TO_V2_MAP.items():
            self.assertIn(domain, expected_domains, f"Invalid domain for {key}: {domain}")
            domain_cls = SETTINGS_DOMAIN_CLASSES[domain]
            domain_fields = {f.name for f in dataclasses.fields(domain_cls)}
            self.assertIn(field_name, domain_fields, f"{field_name} missing on {domain_cls}")

    def test_settings_meta_ts_contains_bounds_and_options(self) -> None:
        meta_path = Path(__file__).resolve().parents[2] / "src" / "contracts" / "settingsMeta.ts"
        self.assertTrue(meta_path.is_file(), "src/contracts/settingsMeta.ts was not generated")
        content = meta_path.read_text(encoding="utf-8")
        self.assertIn("export const SETTINGS_META", content)
        for key in (
            "audio.auto_ducking_volume",
            "playback.crossfade_seconds",
            "playback.sleep_timer_fade_duration",
            "playback.preferred_podcast_speed",
            "features.eco_timeout_minutes",
            "overlay.overlay_autohide_duration_s",
        ):
            self.assertIsNotNone(
                re.search(rf'"{re.escape(key)}":\s*\{{', content),
                f"Missing {key} in SETTINGS_META",
            )
        self.assertIn('"min":', content)
        self.assertIn('"max":', content)
        self.assertIn('"step":', content)
        self.assertIn('"options":', content)
        self.assertIn(("audio", "auto_ducking_volume"), SETTINGS_FIELD_META)

    def test_scopes_version_default_and_round_trip(self) -> None:
        self.assertEqual(DEFAULT_SETTINGS["scopes_version"], 0)
        self.assertEqual(V1_TO_V2_MAP["scopes_version"], ("features", "scopes_version"))

        v2 = flat_to_v2({"scopes_version": 8})
        self.assertEqual(v2["features"]["scopes_version"], 8)
        flat = v2_to_flat(v2)
        self.assertEqual(flat["scopes_version"], 8)

        default_v2 = flat_to_v2({})
        self.assertEqual(default_v2["features"]["scopes_version"], 0)


class TestSettingsV2Migration(unittest.TestCase):
    """Verify v1 -> v2 migration, .v1.bak, tokens.json extraction, quarantine, and deprecation."""

    def test_v1_migrates_to_v2_with_backup_and_tokens_extraction(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            settings_path = os.path.join(tmp, "settings.json")
            tokens_path = os.path.join(tmp, "tokens.json")
            v1_payload = {
                "audio_backend": "librespot",
                "auto_ducking_volume": 45,
                "crossfade_seconds": 99,  # out of bounds -> clamped to 12
                "overlay_enabled": True,
                "access_token": "secret-access",
                "refresh_token": "secret-refresh",
                "token_expires_at": 1893456000.0,
            }
            with open(settings_path, "w", encoding="utf-8") as f:
                json.dump(v1_payload, f)

            migrated = load_settings_v2(settings_path, tokens_path)

            self.assertEqual(migrated["schema_version"], 2)
            self.assertEqual(migrated["audio"]["auto_ducking_volume"], 45)
            self.assertTrue(migrated["audio"]["auto_pause_on_sink_loss"])
            self.assertEqual(migrated["audio"]["normalisation_gain_type"], "track")
            self.assertEqual(migrated["playback"]["crossfade_seconds"], 12)
            self.assertTrue(migrated["overlay"]["overlay_enabled"])

            # .v1.bak preserved once
            bak_path = f"{settings_path}.v1.bak"
            self.assertTrue(os.path.isfile(bak_path))
            with open(bak_path, encoding="utf-8") as bf:
                bak_data = json.load(bf)
            self.assertEqual(bak_data["access_token"], "secret-access")

            # tokens.json written without leaving tokens in settings.json
            self.assertTrue(os.path.isfile(tokens_path))
            tokens = load_tokens(tokens_path)
            self.assertEqual(tokens["access_token"], "secret-access")
            self.assertEqual(tokens["refresh_token"], "secret-refresh")
            self.assertEqual(tokens["token_expires_at"], 1893456000.0)

            with open(settings_path, encoding="utf-8") as sf:
                disk_v2 = json.load(sf)
            self.assertEqual(disk_v2["schema_version"], 2)
            for tk in ("access_token", "refresh_token", "token_expires_at"):
                self.assertNotIn(tk, disk_v2)

            if os.name == "posix":
                self.assertEqual(os.stat(tokens_path).st_mode & 0o777, 0o600)

    def test_corrupt_settings_quarantined_and_recovers_from_v1_bak_or_defaults(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            settings_path = os.path.join(tmp, "settings.json")
            tokens_path = os.path.join(tmp, "tokens.json")
            bak_path = f"{settings_path}.v1.bak"

            # Case 1: valid .v1.bak exists
            with open(bak_path, "w", encoding="utf-8") as bf:
                json.dump({"auto_ducking_volume": 15}, bf)
            with open(settings_path, "w", encoding="utf-8") as sf:
                sf.write("{corrupt json!!!")

            recovered = load_settings_v2(settings_path, tokens_path)
            self.assertEqual(recovered["audio"]["auto_ducking_volume"], 15)
            corrupt_files = [n for n in os.listdir(tmp) if ".corrupt." in n]
            self.assertEqual(len(corrupt_files), 1)

            # Case 2: no .v1.bak -> falls back to SettingsV2 defaults
            os.remove(bak_path)
            with open(settings_path, "w", encoding="utf-8") as sf:
                sf.write("not-json")
            fallback = load_settings_v2(settings_path, tokens_path)
            self.assertEqual(fallback["schema_version"], 2)
            self.assertEqual(fallback["audio"]["auto_ducking_volume"], 30)
            self.assertTrue(fallback["audio"]["auto_pause_on_sink_loss"])
            self.assertEqual(fallback["audio"]["normalisation_gain_type"], "track")

    def test_v2_and_deprecated_v1_keys_with_clamping_and_dedup_warnings(self) -> None:
        logger = MagicMock()
        reg = DeprecationRegistry(logger=logger)
        v2_settings = load_settings_v2(os.path.join(tempfile.gettempdir(), "nonexistent_deckify_v2.json"))

        # v2 domain path -> no deprecation warning, clamps out-of-bounds
        ok, val, err = set_setting_value(v2_settings, "audio.auto_ducking_volume", 150, deprecations=reg)
        self.assertTrue(ok)
        self.assertIsNone(err)
        self.assertEqual(val, 100)
        self.assertEqual(get_setting_value(v2_settings, "audio.auto_ducking_volume"), 100)
        self.assertEqual(reg.count(), 0)

        # v1 flat key -> emits warning once per session/key
        ok1, val1, _ = set_setting_value(v2_settings, "auto_ducking", False, deprecations=reg)
        ok2, val2, _ = set_setting_value(v2_settings, "auto_ducking", True, deprecations=reg)
        self.assertTrue(ok1 and ok2)
        self.assertFalse(val1)
        self.assertTrue(val2)
        self.assertEqual(reg.count(), 1)
        logger.warning.assert_called_once()
        self.assertEqual(get_setting_value(v2_settings, "auto_ducking", deprecations=reg), True)
        self.assertEqual(reg.get_summary()["total_count"], 3)

    def test_no_o_trunc_in_config_and_save_hook_preserved(self) -> None:
        config_src = Path(config.__file__).read_text(encoding="utf-8")
        self.assertNotIn("O_TRUNC", config_src)

        mock_save = MagicMock()
        with patch("py_modules.core.config._save_settings_impl", mock_save):
            _save_settings({"auto_ducking": True}, None)
        mock_save.assert_called_once_with({"auto_ducking": True}, None)


class TestSettingsRpcV2AndDeprecation(unittest.IsolatedAsyncioTestCase):
    """Verify settings_rpc supports v2 domain keys, v1 aliases, and get_deprecation_warnings."""

    async def test_set_setting_supports_v2_and_v1_with_deprecation_summary(self) -> None:
        logger = MagicMock()
        reg = DeprecationRegistry(logger=logger)
        plugin = MagicMock()
        plugin._settings = dict(DEFAULT_SETTINGS)
        plugin._deprecation_registry = reg
        plugin._volume_fader = None
        plugin._dock_switcher = None
        plugin._mpris_bridge = None
        plugin._power_governor = None
        plugin._spectrum_analyzer = None
        plugin._public_settings_payload = lambda: dict(plugin._settings)

        with patch.object(settings_rpc, "_m", return_value=MagicMock()):
            res_v2 = await settings_rpc.set_setting(plugin, "audio.auto_ducking", False)
            self.assertTrue(res_v2["ok"])
            self.assertFalse(plugin._settings["auto_ducking"])
            self.assertEqual(reg.count(), 0)

            res_v1 = await settings_rpc.set_setting(plugin, "auto_ducking", True)
            self.assertTrue(res_v1["ok"])
            self.assertTrue(plugin._settings["auto_ducking"])
            self.assertEqual(reg.count(), 1)

            summary = await settings_rpc.get_deprecation_warnings(plugin)
            self.assertTrue(summary["ok"])
            self.assertEqual(summary["unique_count"], 1)
            self.assertEqual(summary["entries"][0]["key"], "auto_ducking")
            self.assertEqual(summary["entries"][0]["replacement"], "audio.auto_ducking")

    async def test_tv_soundbar_preserved_and_non_finite_or_bool_rejected(self) -> None:
        sanitized = config._sanitize_flat_settings(
            {
                "eq_preset": "tv_soundbar",
                "eq_custom_bands": [True, float("nan"), float("inf"), float("-inf"), 2.5, 0, 0, 0, 0, 0],
                "soundtrack_launch_debounce": True,
                "soundtrack_exit_debounce": float("inf"),
                "overlay_lyrics_offset_ms": float("nan"),
                "sleep_timer_fade_duration": True,
            }
        )
        self.assertEqual(sanitized["eq_preset"], "tv_soundbar")
        self.assertEqual(sanitized["eq_custom_bands"][:5], [0.0, 0.0, 0.0, 0.0, 2.5])
        self.assertEqual(sanitized["soundtrack_launch_debounce"], 3.5)
        self.assertEqual(sanitized["soundtrack_exit_debounce"], 3.0)
        self.assertEqual(sanitized["overlay_lyrics_offset_ms"], 0)
        self.assertEqual(sanitized["sleep_timer_fade_duration"], 30)

        plugin = MagicMock()
        plugin._settings = dict(DEFAULT_SETTINGS)
        plugin._deprecation_registry = DeprecationRegistry(logger=MagicMock())
        plugin._public_settings_payload = lambda: dict(plugin._settings)
        with patch.object(settings_rpc, "_m", return_value=MagicMock()):
            for key, bad_val in (
                ("crossfade_seconds", True),
                ("sleep_timer_fade_duration", True),
                ("ha_mqtt_port", True),
                ("ha_mqtt_port", 70000),
                ("trigger_page_size", float("nan")),
                ("trigger_seek_seconds", float("inf")),
                ("soundtrack_launch_debounce", float("nan")),
                ("soundtrack_exit_debounce", True),
                ("preferred_podcast_speed", float("inf")),
                ("preferred_podcast_speed", 3.5),
                ("normalisation_pregain", float("nan")),
                ("eq_custom_bands", [True] + [0.0] * 9),
                ("eq_custom_bands", [float("inf")] + [0.0] * 9),
                ("feature_kill_switches", {"unknown_feature": True}),
                ("ha_webhook_url", "file:///etc/passwd"),
                ("ha_mqtt_host", "http://bad/host"),
                ("ha_mqtt_topic", "deckify/#"),
                ("wol_hosts", [{"mac": "not-a-mac"}]),
                ("offline_storage_path", "/etc"),
                ("cache_quota_mb", float("inf")),
                ("eco_timeout_minutes", float("inf")),
                ("local_music_dirs", ["/etc"]),
                ("local_music_dirs", ["/home/deck/Music", "/root"]),
                ("voice_search_enabled", "true"),
                ("tv_mini_hud_mode", "invalid"),
                ("voice_search_model", "huge"),
                ("unknown_future_key", "anything"),
            ):
                res = await settings_rpc.set_setting(plugin, key, bad_val)
                self.assertFalse(res["ok"], f"Expected rejection for {key}={bad_val!r}, got {res}")

    async def test_settings_rpc_redacts_internal_exception_messages(self) -> None:
        secret = "INTERNAL_SECRET_PATH_/root/token_12345"
        plugin = MagicMock()
        plugin._settings = dict(DEFAULT_SETTINGS)
        plugin._stats_tracker = MagicMock()
        plugin._stats_tracker.get_stats.side_effect = RuntimeError(secret)
        plugin._stats_tracker.reset.side_effect = RuntimeError(secret)
        plugin._backup_manager = MagicMock()

        async def _boom(*_args, **_kwargs):
            raise RuntimeError(secret)

        with patch.object(settings_rpc, "_m", return_value=_boom):
            for res in (
                await settings_rpc.get_storage_usage(plugin),
                await settings_rpc.clear_image_cache(plugin),
                await settings_rpc.clear_spotify_cache(plugin),
                await settings_rpc.get_listening_stats(plugin),
                await settings_rpc.reset_listening_stats(plugin),
                await settings_rpc.create_profile_backup(plugin),
                await settings_rpc.list_profile_backups(plugin),
                await settings_rpc.preview_profile_backup(plugin, "b.json"),
                await settings_rpc.restore_profile_backup(plugin, "b.json"),
                await settings_rpc.delete_profile_backup(plugin, "b.json"),
                await settings_rpc.run_safe_mode_diagnostics(plugin),
            ):
                self.assertFalse(res["ok"])
                self.assertNotIn(secret, str(res.get("error", "")))


if __name__ == "__main__":
    unittest.main()
