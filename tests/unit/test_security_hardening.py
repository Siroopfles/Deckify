import asyncio
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import main
from py_modules.core.config import OAUTH_SERVER_PORT
from py_modules.domains.audio import device
from py_modules.integrations.spotify import oauth_server


def _make_fake_plugin() -> SimpleNamespace:
    plugin = SimpleNamespace(
        _oauth_server=None,
        _oauth_timeout_task=None,
        _oauth_state=None,
        _pkce_verifier=None,
        _oauth_redirect_uri=None,
        _settings={},
        _handle_oauth_connection=AsyncMock(),
    )

    async def _stop():
        await oauth_server._stop_oauth_server(plugin)

    async def _auto_shutdown():
        await oauth_server._auto_shutdown_after_timeout(plugin)

    plugin._stop_oauth_server = _stop
    plugin._auto_shutdown_after_timeout = _auto_shutdown
    return plugin


class TestSecurityHardening(unittest.IsolatedAsyncioTestCase):
    async def test_start_oauth_defaults_to_localhost(self):
        plugin = _make_fake_plugin()
        fake_server = MagicMock()
        fake_server.close = MagicMock()
        fake_server.wait_closed = AsyncMock()

        with (
            patch.object(main, "_ensure_ssl_cert", return_value=(MagicMock(), None)),
            patch("asyncio.start_server", new_callable=AsyncMock, return_value=fake_server) as mock_srv,
            patch.object(oauth_server, "_get_mdns_host", return_value="steamdeck.local"),
        ):
            res = await oauth_server.start_oauth(plugin)

        self.assertTrue(res["ok"])
        self.assertTrue(res["landing_url"].startswith(f"https://127.0.0.1:{OAUTH_SERVER_PORT}/?nonce="))
        self.assertGreater(len(res["landing_url"].split("nonce=")[1]), 20)
        mock_srv.assert_awaited_once()
        self.assertEqual(mock_srv.call_args.args[1], "127.0.0.1")
        self.assertEqual(mock_srv.call_args.args[2], OAUTH_SERVER_PORT)
        await oauth_server._stop_oauth_server(plugin)

    async def test_start_oauth_qr_binds_all_interfaces_and_schedules_timeout(self):
        plugin = _make_fake_plugin()
        fake_server = MagicMock()
        fake_server.close = MagicMock()
        fake_server.wait_closed = AsyncMock()

        with (
            patch.object(main, "_ensure_ssl_cert", return_value=(MagicMock(), None)),
            patch("asyncio.start_server", new_callable=AsyncMock, return_value=fake_server) as mock_srv,
            patch.object(oauth_server, "_get_mdns_host", return_value="steamdeck.local"),
        ):
            res = await oauth_server.start_oauth(plugin, mode="qr")

        self.assertTrue(res["ok"])
        self.assertTrue(res["landing_url"].startswith(f"https://steamdeck.local:{OAUTH_SERVER_PORT}/?nonce="))
        self.assertEqual(mock_srv.call_args.args[1], "0.0.0.0")
        self.assertEqual(mock_srv.call_args.args[2], OAUTH_SERVER_PORT)
        self.assertIsNotNone(plugin._oauth_timeout_task)
        self.assertEqual(oauth_server.OAUTH_TIMEOUT_SECONDS, 300)
        self.assertEqual(oauth_server.OAUTH_IDLE_TIMEOUT_SECONDS, 300)
        await oauth_server._stop_oauth_server(plugin)

    async def test_start_oauth_invalid_mode_rejected(self):
        plugin = _make_fake_plugin()
        with patch("asyncio.start_server", new_callable=AsyncMock) as mock_srv:
            res = await oauth_server.start_oauth(plugin, mode="invalid")

        self.assertFalse(res["ok"])
        mock_srv.assert_not_awaited()

    async def test_stop_oauth_server_cancels_timeout_and_clears_state(self):
        plugin = _make_fake_plugin()
        fake_server = MagicMock()
        fake_server.close = MagicMock()
        fake_server.wait_closed = AsyncMock()
        plugin._oauth_server = fake_server
        plugin._oauth_state = "stale-state"
        plugin._pkce_verifier = "stale-verifier"

        async def _never():
            await asyncio.Event().wait()

        plugin._oauth_timeout_task = asyncio.create_task(_never())

        await oauth_server._stop_oauth_server(plugin)

        self.assertIsNone(plugin._oauth_server)
        self.assertIsNone(plugin._oauth_timeout_task)
        self.assertIsNone(plugin._oauth_state)
        self.assertIsNone(plugin._pkce_verifier)
        fake_server.close.assert_called_once()

    async def test_auto_shutdown_after_timeout_stops_server(self):
        plugin = _make_fake_plugin()
        plugin._stop_oauth_server = AsyncMock()

        plugin._oauth_last_activity = 0
        with (
            patch("asyncio.sleep", new_callable=AsyncMock) as mock_sleep,
            patch.object(oauth_server.time, "monotonic", return_value=10000.0),
        ):
            await oauth_server._auto_shutdown_after_timeout(plugin)

        mock_sleep.assert_awaited_once_with(oauth_server.OAUTH_TIMEOUT_SECONDS)
        plugin._stop_oauth_server.assert_awaited_once()

    async def test_plugin_start_oauth_forwards_mode(self):
        plugin = main.Plugin()
        with patch.object(
            oauth_server,
            "start_oauth",
            new_callable=AsyncMock,
            return_value={"ok": True, "landing_url": "https://steamdeck.local:39281"},
        ) as mock_start:
            res = await plugin.start_oauth(mode="qr")

        self.assertTrue(res["ok"])
        mock_start.assert_awaited_once_with(plugin, mode="qr")

    def test_ensure_ssl_cert_strips_ld_library_path(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cert_path = os.path.join(tmpdir, "cert.pem")
            key_path = os.path.join(tmpdir, "key.pem")
            fake_result = MagicMock(returncode=1, stderr="mocked")

            with (
                patch.dict(os.environ, {"LD_LIBRARY_PATH": "/tmp/decky-lib"}, clear=False),
                patch.object(device, "SSL_CERT", cert_path),
                patch.object(device, "SSL_KEY", key_path),
                patch("subprocess.run", return_value=fake_result) as mock_run,
            ):
                ctx, err = device._ensure_ssl_cert()

            self.assertIsNone(ctx)
            self.assertIn("openssl failed", err or "")
            mock_run.assert_called_once()
            passed_env = mock_run.call_args.kwargs.get("env")
            self.assertIsNotNone(passed_env)
            self.assertNotIn("LD_LIBRARY_PATH", passed_env)

    async def test_add_local_music_folder_rejects_system_paths(self):
        plugin = main.Plugin()
        plugin._settings = {}
        for bad in ("/etc", "/root", "/etc/ssh"):
            res = await plugin.add_local_music_folder(bad)
            self.assertFalse(res["ok"], f"Expected rejection for {bad}")
            self.assertNotIn(bad, str(res.get("error", "")))

    async def test_rpc_mixins_redact_raw_exception_strings(self):
        secret = "LEAK_ME_SECRET_98765"
        plugin = main.Plugin()
        plugin._settings = {}

        with patch.object(main.EcosystemRpcMixin, "_get_ha_emitter", side_effect=RuntimeError(secret)):
            res_ha = await plugin.save_ha_secrets(webhook_token="tok")
            self.assertFalse(res_ha["ok"])
            self.assertNotIn(secret, str(res_ha.get("error", "")))

        with patch(
            "py_modules.rpc.library_mixin.library_playlists.scan_playlist_issues", side_effect=RuntimeError(secret)
        ):
            res_scan = await plugin.scan_playlist_issues("pl1")
            self.assertFalse(res_scan["ok"])
            self.assertNotIn(secret, str(res_scan.get("error", "")))

        with patch.object(plugin, "_ensure_token", side_effect=RuntimeError(secret)):
            res_af = await plugin.get_audio_features(["t1"])
            self.assertFalse(res_af["ok"])
            self.assertNotIn(secret, str(res_af.get("error", "")))


if __name__ == "__main__":
    unittest.main()
