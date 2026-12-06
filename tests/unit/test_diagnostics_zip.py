"""Unit tests for anonymized Diagnostics Zip export and RPC wiring (PRIV-01, T-34-08)."""
from __future__ import annotations

import json
import os
import stat
import sys
import tempfile
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
import zipfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

import main
from py_modules.core import privacy
from py_modules.core.app_context import AppContext
from py_modules.core.feature_registry import FeatureRegistry
from py_modules.domains.playback.fsm import PlaybackStateMachine


class TestDiagnosticsZip(unittest.IsolatedAsyncioTestCase):
    def _make_plugin(self):
        plugin = MagicMock()
        plugin._access_token = "SECRET_ACCESS_TOKEN_XYZ"
        plugin._settings = {
            "audio_backend": "librespot",
            "audio_quality": "320",
            "access_token": "SECRET_ACCESS_TOKEN_XYZ",
            "refresh_token": "SECRET_REFRESH_TOKEN_ABC",
            "token_expires_at": 1999999999,
            "active_game_override_snapshot": {"eq_preset": "bass_boost"},
            "spotify_client_id": "SECRET_CLIENT_ID_999",
            "spotify_folder_tree": [{"name": "PrivateFolder"}],
        }
        ctx = AppContext(settings=plugin._settings)
        plugin._feature_registry = FeatureRegistry(ctx)
        plugin._playback_fsm = PlaybackStateMachine()
        return plugin

    async def test_export_diagnostics_zip_manifest_redaction_and_permissions(self):
        plugin = self._make_plugin()
        with tempfile.TemporaryDirectory() as tmpdir:
            log_dir = os.path.join(tmpdir, "logs")
            out_dir = os.path.join(tmpdir, "Downloads")
            os.makedirs(log_dir, exist_ok=True)
            with open(os.path.join(log_dir, "deckify.log"), "w", encoding="utf-8") as f:
                f.write(
                    "2026-12-06 INFO [abc12345] deckify: Authorization: Bearer SUPER_SECRET_BEARER\n"
                    "2026-12-06 ERROR [abc12345] deckify: refresh_token=SUPER_SECRET_REFRESH\n"
                    "2026-12-06 INFO [abc12345] deckify: code_verifier=PKCE_SECRET_123\n"
                    "2026-12-06 INFO [abc12345] deckify: normal playback started\n"
                )
            with open(os.path.join(log_dir, "deckify.log.1"), "w", encoding="utf-8") as f:
                f.write("2026-12-05 INFO [00000001] deckify: spotify_client_id=SECRET_CID_OLD\n")

            with patch("py_modules.core.privacy.atomic_write_bytes", wraps=privacy.atomic_write_bytes) as mock_write:
                res = await privacy.export_diagnostics_zip(plugin, output_dir=out_dir, log_dir=log_dir)

            self.assertTrue(res["ok"])
            zip_path = res["path"]
            self.assertTrue(os.path.isfile(zip_path))
            self.assertTrue(os.path.basename(zip_path).startswith("deckify-diagnostics-"))
            self.assertTrue(zip_path.endswith(".zip"))
            self.assertGreater(res["size_bytes"], 0)

            mock_write.assert_called_once()
            self.assertEqual(mock_write.call_args.kwargs.get("mode"), 0o600)
            if os.name == "posix":
                self.assertEqual(stat.S_IMODE(os.stat(zip_path).st_mode), 0o600)

            expected_manifest = [
                "environment.json",
                "logs/deckify.log",
                "logs/deckify.log.1",
                "settings.sanitized.json",
                "state.json",
            ]
            self.assertEqual(res["manifest"], expected_manifest)

            with zipfile.ZipFile(zip_path, "r") as zf:
                self.assertEqual(sorted(zf.namelist()), expected_manifest)
                all_text = ""
                for name in zf.namelist():
                    all_text += zf.read(name).decode("utf-8")

                for secret in (
                    "SECRET_ACCESS_TOKEN_XYZ",
                    "SECRET_REFRESH_TOKEN_ABC",
                    "SECRET_CLIENT_ID_999",
                    "SUPER_SECRET_BEARER",
                    "SUPER_SECRET_REFRESH",
                    "PKCE_SECRET_123",
                    "SECRET_CID_OLD",
                ):
                    self.assertNotIn(secret, all_text)

                settings_data = json.loads(zf.read("settings.sanitized.json").decode("utf-8"))
                self.assertEqual(settings_data.get("audio_backend"), "librespot")
                for redacted_key in privacy.REDACTED_SETTING_KEYS:
                    self.assertNotIn(redacted_key, settings_data)

                state_data = json.loads(zf.read("state.json").decode("utf-8"))
                self.assertTrue(state_data["authenticated"])
                self.assertIsInstance(state_data["features"], list)
                self.assertGreater(len(state_data["features"]), 0)
                self.assertIsInstance(state_data["playback_fsm"], dict)

                env_data = json.loads(zf.read("environment.json").decode("utf-8"))
                self.assertIn("python_version", env_data)
                self.assertIn("decky_plugin_version", env_data)

    async def test_main_plugin_exposes_rpc_safe_privacy_methods(self):
        plugin = main.Plugin()
        with patch("py_modules.core.settings_rpc.export_diagnostics_zip", new_callable=AsyncMock) as mock_exp:
            mock_exp.return_value = {"ok": True, "path": "/tmp/diag.zip", "size_bytes": 10, "manifest": []}
            res = await plugin.export_diagnostics_zip()
            self.assertTrue(res["ok"])
            mock_exp.assert_awaited_once_with(plugin)

        with patch("py_modules.core.settings_rpc.factory_reset", new_callable=AsyncMock) as mock_reset:
            mock_reset.return_value = {"ok": True, "cleared": [], "preserved_backups": False}
            res = await plugin.factory_reset(preserve_backups=False)
            self.assertTrue(res["ok"])
            mock_reset.assert_awaited_once_with(plugin, preserve_backups=False)


if __name__ == "__main__":
    unittest.main()
