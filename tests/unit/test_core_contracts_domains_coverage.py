"""Targeted behavioral coverage tests for contracts, core, and domains (Phase 50-08)."""

from __future__ import annotations

import dataclasses
import math
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Annotated
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.contracts import settings as settings_contract
from py_modules.core import settings_rpc_groups
from py_modules.domains.audio import lifecycle
from py_modules.domains.playback import local_player


@dataclasses.dataclass
class _DummyDomainWithExtraAnnotation:
    """Domain dataclass with a non-FieldMeta Annotated extra to cover branch skip."""

    label: Annotated[str, "non-meta-note", settings_contract.FieldMeta(description="dummy label")] = "x"
    plain: str = "y"


class TestContractsFullCoverage(unittest.TestCase):
    """Closes the remaining branch in py_modules/contracts/settings.py."""

    def test_extract_field_meta_ignores_non_fieldmeta_annotations(self) -> None:
        with patch.dict(
            settings_contract.SETTINGS_DOMAIN_CLASSES,
            {"dummy": _DummyDomainWithExtraAnnotation},
            clear=True,
        ):
            meta = settings_contract._extract_field_meta()
        self.assertIn(("dummy", "label"), meta)
        self.assertEqual(meta[("dummy", "label")].description, "dummy label")
        self.assertNotIn(("dummy", "plain"), meta)


class TestSettingsRpcGroupsCoverage(unittest.TestCase):
    """Covers numeric, duration, and collection normalization branches in settings_rpc_groups."""

    def _plugin(self, settings: dict | None = None) -> SimpleNamespace:
        return SimpleNamespace(_settings=settings if settings is not None else {})

    def test_ha_mqtt_port_validation_and_bounds(self) -> None:
        plugin = self._plugin()
        for bad in (True, False, "abc", None, 1883.5, math.inf, math.nan, 0, -1, 65536):
            val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, "ha_mqtt_port", bad)
            self.assertIsNone(val)
            self.assertFalse(err["ok"])
            self.assertIn("ha_mqtt_port", err["error"])

        val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, "ha_mqtt_port", "1883")
        self.assertEqual((val, err), (1883, None))
        val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, "ha_mqtt_port", 65535.0)
        self.assertEqual((val, err), (65535, None))

    def test_int_clamp_settings_validation(self) -> None:
        plugin = self._plugin()
        for key, (lo, hi, reject_bool, msg) in settings_rpc_groups._INT_CLAMP_SETTINGS.items():
            if reject_bool:
                val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, True)
                self.assertIsNone(val)
                self.assertEqual(err, {"ok": False, "error": msg})
            val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, "bad")
            self.assertIsNone(val)
            self.assertEqual(err, {"ok": False, "error": msg})
            val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, math.nan)
            self.assertIsNone(val)
            self.assertEqual(err, {"ok": False, "error": msg})
            val_lo, err_lo = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, lo - 100)
            self.assertEqual((val_lo, err_lo), (lo, None))
            val_hi, err_hi = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, hi + 100)
            self.assertEqual((val_hi, err_hi), (hi, None))

    def test_float_duration_and_range_settings_validation(self) -> None:
        plugin = self._plugin()
        for key in settings_rpc_groups._FLOAT_DURATION_KEYS:
            for bad in (True, "not-a-float", math.inf):
                val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, bad)
                self.assertIsNone(val)
                self.assertFalse(err["ok"])
                self.assertIn(key, err["error"])
            self.assertEqual(
                settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, 0.1),
                (0.5, None),
            )
            self.assertEqual(
                settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, 9.0),
                (3.0, None),
            )

        for key, (lo_f, hi_f) in settings_rpc_groups._FLOAT_RANGE_SETTINGS.items():
            for bad in (False, "oops", -math.inf):
                val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, bad)
                self.assertIsNone(val)
                self.assertFalse(err["ok"])
                self.assertIn(key, err["error"])
            self.assertEqual(
                settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, lo_f - 5.0),
                (lo_f, None),
            )
            self.assertEqual(
                settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, key, hi_f + 5.0),
                (hi_f, None),
            )

    def test_podcast_speed_offline_free_gb_and_unknown_key(self) -> None:
        plugin = self._plugin()
        for bad in (True, "fast", math.nan, 9.99):
            val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(
                plugin, "preferred_podcast_speed", bad
            )
            self.assertIsNone(val)
            self.assertFalse(err["ok"])
            self.assertIn("preferred_podcast_speed", err["error"])
        self.assertEqual(
            settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, "preferred_podcast_speed", 1.5),
            (1.5, None),
        )

        for bad in (True, "lots", math.inf):
            val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, "offline_min_free_gb", bad)
            self.assertIsNone(val)
            self.assertFalse(err["ok"])
            self.assertIn("offline_min_free_gb", err["error"])
        val, err = settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, "offline_min_free_gb", 2.5)
        self.assertIsNone(err)
        self.assertIsInstance(val, float)

        self.assertIsNone(settings_rpc_groups._normalize_numeric_and_duration_setting(plugin, "non_numeric_key", 1))

    def test_clean_text_list_and_collection_settings(self) -> None:
        cleaned = settings_rpc_groups._clean_text_list(
            [123, "bad\x00ctrl", "   ", "alpha", "alpha", "beta", "gamma"],
            max_len=4,
            limit=2,
        )
        self.assertEqual(cleaned, ["alph", "beta"])

        plugin = self._plugin()
        val, err = settings_rpc_groups._normalize_collection_setting(plugin, "search_history", "not-a-list")
        self.assertIsNone(val)
        self.assertFalse(err["ok"])
        self.assertIn("search_history", err["error"])
        val, err = settings_rpc_groups._normalize_collection_setting(plugin, "search_history", ["rock", "rock", "jazz"])
        self.assertEqual((val, err), (["rock", "jazz"], None))


class TestAudioLifecycleKillFallback(unittest.IsolatedAsyncioTestCase):
    """Covers sp_proc.kill() fallback when terminate() raises (lifecycle.py:546)."""

    async def test_kill_spotify_client_falls_back_to_kill_on_terminate_error(self) -> None:
        sp_proc = MagicMock()
        sp_proc.pid = 777
        sp_proc.poll.return_value = None
        sp_proc.terminate.side_effect = OSError("term failed")
        fake_self = SimpleNamespace(
            _spotify_client_process=sp_proc,
            _kwin_process=None,
            _virtual_display=None,
        )
        with (
            patch.object(
                lifecycle, "_build_deck_command", return_value=(["true"], {})
            ),  # -- avoid real deck cmd builder
            patch.object(
                lifecycle, "_exec", new=AsyncMock(return_value=SimpleNamespace(returncode=0))
            ),  # -- avoid real flatpak kill subprocess
        ):
            await lifecycle._kill_spotify_client(fake_self)
        sp_proc.terminate.assert_called_once()
        sp_proc.kill.assert_called_once()
        self.assertIsNone(fake_self._spotify_client_process)


class TestLocalPlayerHelpersCoverage(unittest.TestCase):
    """Covers decoder lookup, path validation, env isolation, and service resolution in local_player."""

    @unittest.skipIf(os.name == "nt", "POSIX-only: expects /usr/bin/mpv")
    def test_decoder_binary_and_detect_decoder_security(self) -> None:
        self.assertIsNone(local_player._decoder_binary("unknown-player"))
        self.assertIsNone(local_player._decoder_binary("mpv", which_fn=lambda _n: "/tmp/evil/mpv"))
        self.assertEqual(
            local_player._decoder_binary("mpv", which_fn=lambda _n: "/usr/bin/mpv"),
            "/usr/bin/mpv",
        )
        self.assertEqual(
            local_player.detect_decoder(which_fn=lambda n: "/usr/local/bin/ffplay" if n == "ffplay" else None),
            "ffplay",
        )
        self.assertIsNone(local_player.detect_decoder(which_fn=lambda _n: None))

    @unittest.skipIf(os.name == "nt", "POSIX-only: Windows drive letter matches scheme regex")
    def test_validate_local_audio_path_rejects_unsafe_inputs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "music")
            os.makedirs(root)
            good = os.path.join(root, "song.mp3")
            Path(good).write_bytes(b"ID3")
            bad_ext = os.path.join(root, "notes.txt")
            Path(bad_ext).write_text("hi", encoding="utf-8")
            outside = os.path.join(tmp, "outside.mp3")
            Path(outside).write_bytes(b"ID3")

            self.assertIsNone(local_player.validate_local_audio_path(123, [root]))
            self.assertIsNone(local_player.validate_local_audio_path("   ", [root]))
            self.assertIsNone(local_player.validate_local_audio_path(f"{root}/bad\x00.mp3", [root]))
            self.assertIsNone(local_player.validate_local_audio_path("file:///tmp/a.mp3", [root]))
            self.assertIsNone(local_player.validate_local_audio_path("relative/song.mp3", [root]))
            self.assertIsNone(local_player.validate_local_audio_path(bad_ext, [root]))
            self.assertIsNone(local_player.validate_local_audio_path(outside, [root]))
            self.assertIsNone(local_player.validate_local_audio_path(os.path.join(root, "missing.mp3"), [root]))
            self.assertIsNone(local_player.validate_local_audio_path(root, [root]))  # directory with no audio ext

            self.assertEqual(local_player.validate_local_audio_path(good, [root]), os.path.realpath(good))

    def test_labels_roots_env_and_service_resolution(self) -> None:
        self.assertEqual(local_player._file_format_label("track.flac"), "FLAC")
        self.assertEqual(local_player._file_format_label("noext"), "audio")
        self.assertIn("OGG", local_player._missing_decoder_error("a.ogg"))
        self.assertTrue(len(local_player.default_music_roots()) >= 2)

        mgr = local_player.LocalPlayerManager()
        self.assertIsNone(local_player.get_local_player(None))
        self.assertIsNone(local_player.get_local_player(SimpleNamespace()))
        self.assertIs(local_player.get_local_player(SimpleNamespace(_local_player=mgr)), mgr)
        self.assertIs(
            local_player.get_local_player(
                SimpleNamespace(get_service=lambda name: mgr if name == "local_player" else None)
            ),
            mgr,
        )
        ctx = SimpleNamespace(get_service=lambda name: mgr if name == "local_player" else None)
        self.assertIs(local_player.get_local_player(SimpleNamespace(_ctx=ctx)), mgr)

        env = mgr._build_env({"LD_LIBRARY_PATH": "/bad", "LD_PRELOAD": "/evil", "KEEP": "ok"})
        self.assertNotIn("LD_LIBRARY_PATH", env)
        self.assertNotIn("LD_PRELOAD", env)
        self.assertEqual(env["KEEP"], "ok")
        self.assertEqual(env["PULSE_PROP"], local_player.LOCAL_PULSE_PROP)

        with tempfile.TemporaryDirectory() as tmp:
            tmp_mgr = local_player.LocalPlayerManager(runtime_dir=tmp)
            ipc_dir = tmp_mgr._make_ipc_dir()
            self.assertTrue(os.path.isdir(ipc_dir))
            self.assertTrue(ipc_dir.startswith(os.path.realpath(tmp)))
            os.rmdir(ipc_dir)

    def test_allowed_roots_handles_invalid_settings_entries(self) -> None:
        plugin = SimpleNamespace(_settings={"local_music_dirs": [123, "/etc/passwd"]})
        mgr = local_player.LocalPlayerManager(plugin=plugin)
        roots = mgr._allowed_roots()
        self.assertTrue(all("/etc/passwd" not in r for r in roots))
        self.assertGreaterEqual(len(roots), 2)


if __name__ == "__main__":
    unittest.main()
