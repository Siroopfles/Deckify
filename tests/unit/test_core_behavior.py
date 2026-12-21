"""Core and integration-boundary behavior tests (migrated from test_century_coverage.py, D-01/TEST-07).

Covers image proxy validation/SSRF protection, Spotify client empty-body/rootlist
edge cases, and core settings normalization / deck command construction with
explicit assertions on real return values and exceptions.
"""

from __future__ import annotations

import json
import os
import socket
import tempfile
import unittest
import urllib.request
from unittest.mock import MagicMock, patch

import main
from py_modules.integrations.images import proxy as images
from py_modules.integrations.spotify import client as spotify


class TestImageProxyBehavior(unittest.TestCase):
    """Behavior tests for py_modules.integrations.images.proxy."""

    PUBLIC_DNS = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))]
    PRIVATE_DNS = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.168.1.10", 443))]

    def test_redirect_request_allows_valid_public_target(self):
        handler = images._ImageRedirectHandler()
        req = urllib.request.Request("https://i.scdn.co/image/old")
        with (
            patch("py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=self.PUBLIC_DNS),
            patch.object(urllib.request.HTTPRedirectHandler, "redirect_request", return_value="ok"),
        ):
            result = handler.redirect_request(req, None, 302, "Found", {}, "https://i.scdn.co/image/new")
        self.assertEqual(result, "ok")

    def test_get_max_image_bytes_reflects_module_limit(self):
        with patch("py_modules.integrations.images.proxy.MAX_IMAGE_BYTES", 12345):
            self.assertEqual(images._get_max_image_bytes(), 12345)

    def test_fetch_image_rejects_unsupported_content_type(self):
        mock_resp = MagicMock()
        mock_resp.headers.get_content_type.return_value = "text/html"
        mock_resp.__enter__.return_value = mock_resp
        with (
            patch("urllib.request.build_opener") as mock_opener,
            patch("py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=self.PUBLIC_DNS),
            patch("os.path.isfile", return_value=False),
        ):
            mock_opener.return_value.open.return_value = mock_resp
            with self.assertRaises(RuntimeError) as ctx:
                images._fetch_spotify_image("https://i.scdn.co/image/test_unsupported_fmt")
        self.assertIn("unsupported image format", str(ctx.exception))

    def test_fetch_image_rejects_oversized_body(self):
        mock_resp = MagicMock()
        mock_resp.headers.get_content_type.return_value = "image/jpeg"
        mock_resp.read.return_value = b"A" * (images.MAX_IMAGE_BYTES + 2)
        mock_resp.__enter__.return_value = mock_resp
        with (
            patch("urllib.request.build_opener") as mock_opener,
            patch("py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=self.PUBLIC_DNS),
            patch("os.path.isfile", return_value=False),
        ):
            mock_opener.return_value.open.return_value = mock_resp
            with self.assertRaises(RuntimeError) as ctx:
                images._fetch_spotify_image("https://i.scdn.co/image/test_oversized")
        self.assertIn("exceeds the size limit", str(ctx.exception))

    def test_fetch_image_returns_content_type_and_bytes(self):
        mock_resp = MagicMock()
        mock_resp.headers.get_content_type.return_value = "image/png"
        mock_resp.read.return_value = b"PNGDATA"
        mock_resp.__enter__.return_value = mock_resp
        with (
            patch("urllib.request.build_opener") as mock_opener,
            patch("py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=self.PUBLIC_DNS),
            patch("os.path.isfile", return_value=False),
        ):
            mock_opener.return_value.open.return_value = mock_resp
            ctype, body = images._fetch_spotify_image("https://i.scdn.co/image/test_ok")
        self.assertEqual(ctype, "image/png")
        self.assertEqual(body, b"PNGDATA")

    def test_fetch_image_blocks_private_dns_ssrf(self):
        with (
            patch("py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=self.PRIVATE_DNS),
            patch("os.path.isfile", return_value=False),self.assertRaises(ValueError) as ctx
        ):
            images._fetch_spotify_image("https://i.scdn.co/image/rebound")
        self.assertIn("non-public", str(ctx.exception))

    def test_proxy_folder_tree_skips_non_dict_entries(self):
        tree = [
            None,
            "invalid",
            {"id": "f1", "playlists": [{"id": "p1", "image_url": "https://i.scdn.co/image/1"}]},
        ]
        result = images._proxy_folder_tree_images(tree)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["id"], "f1")


class TestSpotifyClientEdgeCases(unittest.TestCase):
    """Behavior tests for Spotify client empty-body and rootlist parsing."""

    def test_api_request_empty_response_returns_none(self):
        mock_resp = MagicMock(status=200, read=MagicMock(return_value=b"   "))
        mock_resp.__enter__.return_value = mock_resp
        # Internal opener patched -- isolates HTTP transport without real network.
        with patch(
            "py_modules.integrations.spotify.client._urlopen_no_redirect",
            return_value=mock_resp,
        ):
            result = spotify._spotify_api_request("test", "token", method="POST", body={"val": 1})
        self.assertIsNone(result)

    def test_parse_rootlist_folders_empty_bytes(self):
        self.assertEqual(spotify._parse_spotify_rootlist_folders(b""), [])


class TestCoreSettingsAndCommandBehavior(unittest.TestCase):
    """Behavior tests for settings normalization and root-to-deck command wrapping."""

    def test_load_settings_normalizes_malformed_values(self):
        with tempfile.NamedTemporaryFile("w+", delete=False) as f:
            f.write(
                json.dumps(
                    {
                        "audio_backend": "invalid",
                        "audio_quality": "9999",
                        "playlist_folders": 123,
                        "spotify_folder_tree": 456,
                        "game_audio_profiles": "str",
                    }
                )
            )
            temp_path = f.name
        try:
            with patch.object(main, "SETTINGS_FILE", temp_path):
                cfg = main._load_settings()
            self.assertEqual(cfg["audio_backend"], "librespot")
            self.assertEqual(cfg["audio_quality"], "320")
            self.assertEqual(cfg["playlist_folders"], [])
            self.assertEqual(cfg["spotify_folder_tree"], [])
            self.assertEqual(cfg["game_audio_profiles"], {})
        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)

    def test_load_settings_normalizes_unknown_spotify_client_quality(self):
        with tempfile.NamedTemporaryFile("w+", delete=False) as f:
            f.write(json.dumps({"audio_backend": "spotify_client", "audio_quality": "unknown_q"}))
            temp_path = f.name
        try:
            with patch.object(main, "SETTINGS_FILE", temp_path):
                cfg = main._load_settings()
            self.assertEqual(cfg["audio_quality"], "320")
            self.assertEqual(cfg["bitrate"], 320)
        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)

    @unittest.skipIf(os.name == "nt", "POSIX-only: requires /usr/sbin/runuser")
    def test_build_deck_command_wraps_with_runuser_when_root(self):
        with patch("os.geteuid", return_value=0, create=True):
            cmd, env = main._build_deck_command(["flatpak", "run", "spotify"])
        self.assertIn("runuser", cmd[0])
        self.assertEqual(cmd[1], "-u")
        self.assertTrue(bool(cmd[2]))
        self.assertIsInstance(env, dict)
