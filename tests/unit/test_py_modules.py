import io
import json
import sys
import tempfile
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock, patch
from urllib.error import HTTPError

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
from py_modules.core import config as common  # noqa: E402
from py_modules.core import process as core_process  # noqa: E402
from py_modules.domains import library as rpc_library  # noqa: E402
from py_modules.domains import playback as rpc_playback  # noqa: E402
from py_modules.domains.audio import device, engine  # noqa: E402
from py_modules.domains.library import playlists as lib_playlists  # noqa: E402
from py_modules.domains.library import podcasts as lib_podcasts  # noqa: E402
from py_modules.domains.playback import controls as playback_controls  # noqa: E402
from py_modules.integrations.images import proxy as images  # noqa: E402
from py_modules.integrations.spotify import auth  # noqa: E402
from py_modules.integrations.spotify import client as spotify  # noqa: E402


class PyModulesAuthTests(unittest.TestCase):
    def test_generate_pkce_pair(self):
        verifier, challenge = auth._generate_pkce_pair()
        self.assertIsInstance(verifier, str)
        self.assertIsInstance(challenge, str)
        self.assertGreaterEqual(len(verifier), 43)
        self.assertGreaterEqual(len(challenge), 43)
        self.assertNotIn("=", challenge)

    @patch("py_modules.integrations.spotify.auth.urllib.request.build_opener")
    def test_spotify_token_request_success(self, mock_build_opener):
        # 47-02/INT-14: token POST goes through a no-redirect opener so the
        # auth code / PKCE verifier body is never forwarded cross-host.
        mock_resp = MagicMock()
        mock_resp.read.return_value = json.dumps({"access_token": "mock-token", "expires_in": 3600}).encode("utf-8")
        mock_resp.__enter__.return_value = mock_resp
        mock_build_opener.return_value.open.return_value = mock_resp

        res = auth._spotify_token_request({"grant_type": "authorization_code", "code": "abc"})
        self.assertEqual(res["access_token"], "mock-token")
        self.assertEqual(res["expires_in"], 3600)
        mock_build_opener.return_value.open.assert_called_once()


class PyModulesCommonTests(unittest.IsolatedAsyncioTestCase):
    def test_settings_load_and_save(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            test_file = f"{tmpdir}/test_settings.json"
            # When file doesn't exist, returns DEFAULT_SETTINGS copy
            s = common._load_settings(test_file)
            self.assertIsInstance(s, dict)
            self.assertEqual(s["audio_quality"], "320")
            self.assertTrue(s["trigger_nav_enabled"])
            self.assertEqual(s["trigger_seek_seconds"], 10)
            self.assertEqual(s["trigger_page_size"], 15)
            self.assertTrue(s["show_controller_hints"])

            # Save custom settings
            s["device_name"] = "Custom Deck"
            s["audio_quality"] = "160"
            s["trigger_nav_enabled"] = False
            s["trigger_seek_seconds"] = 20
            s["trigger_page_size"] = 25
            s["show_controller_hints"] = False
            common._save_settings(s, test_file)

            loaded = common._load_settings(test_file)
            self.assertEqual(loaded["device_name"], "Custom Deck")
            self.assertEqual(loaded["audio_quality"], "160")
            self.assertEqual(loaded["bitrate"], 160)
            self.assertFalse(loaded["trigger_nav_enabled"])
            self.assertEqual(loaded["trigger_seek_seconds"], 20)
            self.assertEqual(loaded["trigger_page_size"], 25)
            self.assertFalse(loaded["show_controller_hints"])

    def test_build_deck_command(self):
        cmd = ["echo", "hello"]
        with patch("os.geteuid", return_value=0, create=True):
            deck_cmd, env = core_process._build_deck_command(cmd, extra_env={"FOO": "BAR"})
            self.assertEqual(deck_cmd[0], "/usr/sbin/runuser")  # 47-03: absolute binary
            self.assertIn("FOO=BAR", deck_cmd)
            self.assertEqual(env["FOO"], "BAR")

        with patch("os.geteuid", return_value=1000, create=True):
            normal_cmd, normal_env = core_process._build_deck_command(cmd)
            self.assertEqual(normal_cmd, cmd)
            self.assertIn("HOME", normal_env)

    async def test_exec_async_helper(self):
        def blocking_fn(x, y):
            return x + y

        res = await core_process._exec(blocking_fn, 5, 7, timeout=2)
        self.assertEqual(res, 12)

        def slow_fn():
            time.sleep(0.5)

        with self.assertRaises(TimeoutError):
            await core_process._exec(slow_fn, timeout=0.05)


class PyModulesImagesTests(unittest.TestCase):
    def test_validate_image_url_accepts_valid_hosts(self):
        valid_urls = [
            "https://i.scdn.co/image/ab67616d0000b273b069d54e8ff7d47ba849a656",
            "https://mosaic.scdn.co/300/ab67616d0000b273",
            "https://seed-mix-image.spotifycdn.com/v6/img/artist/123/en/default",
        ]
        for url in valid_urls:
            with self.subTest(url=url):
                images._validate_image_url(url)

    def test_validate_image_url_rejects_invalid(self):
        invalid_urls = [
            "http://i.scdn.co/image/123",
            "https://evil.com/image.jpg",
            "https://i.scdn.co:8080/image",
            "ftp://i.scdn.co/image",
            "https://user:pass@i.scdn.co/image",
        ]
        for url in invalid_urls:
            with self.subTest(url=url), self.assertRaises(ValueError):
                images._validate_image_url(url)

    def test_proxy_spotify_image_url(self):
        self.assertIsNone(images._proxy_spotify_image_url(None))
        self.assertIsNone(images._proxy_spotify_image_url(""))
        self.assertIsNone(images._proxy_spotify_image_url("   "))
        self.assertIsNone(images._proxy_spotify_image_url("https://malicious.org/pic.png"))

        # Valid direct HTTPS scdn URL
        already = "https://i.scdn.co/image/abc"
        self.assertEqual(images._proxy_spotify_image_url(already), already)

        # spotify:image: URI -> direct https scdn URL
        sp_img = "spotify:image:ab67616d0000b273"
        proxied = images._proxy_spotify_image_url(sp_img)
        self.assertEqual(proxied, "https://i.scdn.co/image/ab67616d0000b273")

        # spotify:mosaic: URI -> direct mosaic URL
        sp_mosaic = "spotify:mosaic:ab67:1234:5678:9abc"
        proxied_mosaic = images._proxy_spotify_image_url(sp_mosaic)
        self.assertEqual(proxied_mosaic, "https://mosaic.scdn.co/300/ab67123456789abc")

    def test_proxy_folder_tree_images(self):
        raw_tree = [
            {
                "id": "f1",
                "name": "Rock",
                "playlists": [
                    {"id": "p1", "name": "Classic", "image_url": "spotify:image:abcd1234efgh"},
                    {"id": "p2", "name": "Metal", "image_url": None},
                ],
                "subfolders": [
                    {"id": "f2", "name": "Sub", "playlists": [{"id": "p3", "image_url": "https://i.scdn.co/image/xyz"}]}
                ],
            }
        ]
        result = images._proxy_folder_tree_images(raw_tree)
        self.assertEqual(result[0]["playlists"][0]["image_url"], "https://i.scdn.co/image/abcd1234efgh")
        self.assertIsNone(result[0]["playlists"][1]["image_url"])
        self.assertEqual(result[0]["subfolders"][0]["playlists"][0]["image_url"], "https://i.scdn.co/image/xyz")


class PyModulesSpotifyTests(unittest.TestCase):
    @patch("py_modules.integrations.spotify.client._urlopen_no_redirect")
    def test_spotify_api_request_success(self, mock_urlopen):
        mock_resp = MagicMock()
        mock_resp.status = 200
        mock_resp.read.return_value = b'{"items": [{"id": "1", "name": "Song"}]}'
        mock_resp.__enter__.return_value = mock_resp
        mock_urlopen.return_value = mock_resp

        res = spotify._spotify_api_request("me/player", "fake-token", method="GET", params={"limit": 5})
        self.assertEqual(res["items"][0]["name"], "Song")

    @patch("py_modules.integrations.spotify.client._urlopen_no_redirect")
    def test_spotify_api_request_no_content_204(self, mock_urlopen):
        mock_resp = MagicMock()
        mock_resp.status = 204
        mock_resp.__enter__.return_value = mock_resp
        mock_urlopen.return_value = mock_resp

        res = spotify._spotify_api_request("me/player/pause", "fake-token", method="PUT")
        self.assertIsNone(res)

    @patch("py_modules.integrations.spotify.client._urlopen_no_redirect")
    def test_spotify_api_request_invalid_json(self, mock_urlopen):
        mock_resp = MagicMock()
        mock_resp.status = 200
        mock_resp.read.return_value = b"not json"
        mock_resp.__enter__.return_value = mock_resp
        mock_urlopen.return_value = mock_resp

        res = spotify._spotify_api_request("me/player", "fake-token")
        self.assertIsNone(res)

    def test_parse_spotify_error(self):
        err = HTTPError("http://example.com", 400, "Bad Request", {}, io.BytesIO(b'{"error":{"message":"Invalid ID"}}'))
        self.assertEqual(spotify._parse_spotify_error(err), "Invalid ID")

        err_fallback = HTTPError("http://example.com", 500, "Server Error", {}, io.BytesIO(b"broken"))
        self.assertEqual(spotify._parse_spotify_error(err_fallback), "Spotify API error: 500")

    @patch("py_modules.integrations.spotify.client._fetch_spotify_cdp_lyrics", return_value=None)
    @patch("py_modules.integrations.spotify.client._urlopen_no_redirect")
    def test_fetch_lyrics_sync(self, mock_urlopen, mock_cdp):
        spotify._clear_lyrics_cache()
        mock_resp = MagicMock()
        mock_resp.read.return_value = json.dumps(
            {
                "syncedLyrics": "[00:10.00] Line 1\n[00:15.00] Line 2",
                "plainLyrics": "Line 1\nLine 2",
            }
        ).encode("utf-8")
        mock_resp.__enter__.return_value = mock_resp
        mock_urlopen.return_value = mock_resp

        res = spotify._fetch_lyrics_sync("Unique Song", "Unique Artist", duration_sec=180)
        self.assertTrue(res["ok"])
        self.assertIn("Line 1", res["synced_lyrics"])
        self.assertEqual(res["plain_lyrics"], "Line 1\nLine 2")

    def test_sanitize_track_title(self):
        """Test regex sanitization on common Spotify metadata noise strings."""
        cases = [
            ("Hotel California - 2013 Remaster", "Hotel California"),
            ("Comfortably Numb - 2011 Remastered Version", "Comfortably Numb"),
            ("In the End (Remastered)", "In the End"),
            ("Yesterday (Remastered 2009)", "Yesterday"),
            ("Time [2011 Remaster]", "Time"),
            ("Empire State of Mind (feat. Alicia Keys)", "Empire State of Mind"),
            ("Starboy [feat. Daft Punk]", "Starboy"),
            ("Levitating (featuring Daft Punk)", "Levitating"),
            ("Industry Baby (ft. Jack Harlow)", "Industry Baby"),
            ("Song Title - feat. Artist", "Song Title"),
            ("Song Title (Deluxe Edition)", "Song Title"),
            ("Song Title - Deluxe Edition", "Song Title"),
            ("Song Title (Live at Wembley)", "Song Title"),
            ("Song Title - Live at the BBC", "Song Title"),
            ("Song Title (Radio Edit)", "Song Title"),
            ("Song Title - Single Version", "Song Title"),
            ("Good Riddance (Time of Your Life)", "Good Riddance (Time of Your Life)"),
            ("(Don't Fear) The Reaper", "(Don't Fear) The Reaper"),
            ("Song Title - 2020 Remastered", "Song Title"),
            ("Song Title (Anniversary Edition)", "Song Title"),
            ("Song Title - Bonus Track", "Song Title"),
        ]
        for raw, expected in cases:
            self.assertEqual(spotify._sanitize_track_title(raw), expected, f"Failed on {raw}")

    @patch("py_modules.integrations.spotify.client._urlopen_no_redirect")
    def test_fetch_lyrics_sync_fallback_tiers(self, mock_urlopen):
        """Verify fallback from Tier 1 (404) to Tier 2 and Tier 3 search."""
        spotify._clear_lyrics_cache()

        req_count = 0

        def fake_urlopen(req, timeout=3.5, context=None):
            nonlocal req_count
            req_count += 1
            url = req.full_url if hasattr(req, "full_url") else req.get_full_url()
            if "duration=180" in url:
                raise HTTPError(url, 404, "Not Found", {}, None)
            mock_resp = MagicMock()
            mock_resp.read.return_value = json.dumps(
                {
                    "syncedLyrics": "[00:10.00] Fallback line",
                    "plainLyrics": "Fallback line",
                }
            ).encode("utf-8")
            mock_resp.__enter__.return_value = mock_resp
            return mock_resp

        mock_urlopen.side_effect = fake_urlopen
        res = spotify._fetch_lyrics_sync("Song (Remastered)", "Artist", duration_sec=180)
        self.assertTrue(res["ok"])
        self.assertIn("Fallback line", res["synced_lyrics"])
        self.assertGreaterEqual(req_count, 2)

    @patch("py_modules.integrations.spotify.client._urlopen_no_redirect")
    def test_fetch_lyrics_sync_search_q_tier(self, mock_urlopen):
        """Verify Tier 3 /api/search?q= candidate ranking and selection."""
        spotify._clear_lyrics_cache()

        def fake_urlopen(req, timeout=3.5, context=None):
            url = req.full_url if hasattr(req, "full_url") else req.get_full_url()
            if "/api/get" in url:
                raise HTTPError(url, 404, "Not Found", {}, None)
            mock_resp = MagicMock()
            mock_resp.read.return_value = json.dumps(
                [
                    {
                        "trackName": "Song (Live)",
                        "artistName": "Artist",
                        "duration": 300,
                        "plainLyrics": "Live plain line",
                    },
                    {
                        "trackName": "Song",
                        "artistName": "Artist",
                        "duration": 182,
                        "syncedLyrics": "[00:10.00] Studio synced line",
                        "plainLyrics": "Studio synced line",
                    },
                ]
            ).encode("utf-8")
            mock_resp.__enter__.return_value = mock_resp
            return mock_resp

        mock_urlopen.side_effect = fake_urlopen
        res = spotify._fetch_lyrics_sync("Song", "Artist", duration_sec=180)
        self.assertTrue(res["ok"])
        self.assertIn("Studio synced line", res["synced_lyrics"])

    @patch("py_modules.integrations.spotify.client._urlopen_no_redirect")
    @patch("py_modules.integrations.spotify.client._fetch_spotify_cdp_lyrics", return_value=None)
    def test_fetch_lyrics_sync_caching(self, mock_cdp, mock_urlopen):
        """Verify in-memory LRU cache prevents second network request."""
        spotify._clear_lyrics_cache()

        mock_resp = MagicMock()
        mock_resp.read.return_value = json.dumps(
            {
                "syncedLyrics": "[00:05.00] Cached line",
                "plainLyrics": "Cached line",
            }
        ).encode("utf-8")
        mock_resp.__enter__.return_value = mock_resp
        mock_urlopen.return_value = mock_resp

        res1 = spotify._fetch_lyrics_sync("Cached Track", "Artist", duration_sec=180)
        self.assertTrue(res1["ok"])
        initial_calls = mock_urlopen.call_count

        res2 = spotify._fetch_lyrics_sync("Cached Track", "Artist", duration_sec=180)
        self.assertTrue(res2["ok"])
        self.assertEqual(mock_urlopen.call_count, initial_calls)


class PyModulesDeviceTests(unittest.TestCase):
    def test_resolve_device_hostname(self):
        with patch("socket.gethostname", return_value="deck-machine"):
            self.assertEqual(device.resolve_device_hostname(), "deck-machine")
        with patch("socket.gethostname", side_effect=Exception("error")):
            self.assertEqual(device.resolve_device_hostname(), "Steam Deck")

    def test_get_lan_ip(self):
        with patch("socket.socket") as mock_sock_cls:
            mock_sock = MagicMock()
            mock_sock.getsockname.return_value = ["192.168.1.100", 12345]
            mock_sock_cls.return_value = mock_sock
            self.assertEqual(device._get_lan_ip(), "192.168.1.100")

        with patch("socket.socket", side_effect=Exception("network down")):
            self.assertEqual(device._get_lan_ip(), "127.0.0.1")

    def test_get_mdns_host(self):
        with patch("socket.gethostname", return_value="steamdeck"):
            self.assertEqual(device._get_mdns_host(), "steamdeck.local")
        with (
            patch("socket.gethostname", side_effect=Exception),
            patch.object(device, "_get_lan_ip", return_value="192.168.1.50"),
        ):
            self.assertEqual(device._get_mdns_host(), "192.168.1.50")

    @patch("subprocess.Popen")
    def test_shutdown_system_sync(self, mock_popen):
        device.shutdown_system_sync()
        mock_popen.assert_called_once()
        self.assertEqual(mock_popen.call_args[0][0], ["/usr/bin/systemctl", "poweroff"])
        self.assertFalse(mock_popen.call_args[1]["shell"])
        self.assertNotIn("LD_LIBRARY_PATH", mock_popen.call_args[1]["env"])

    @patch("ssl.SSLContext")
    @patch("os.path.isfile", return_value=True)
    def test_ensure_ssl_cert_existing(self, mock_isfile, mock_ssl):
        with patch.object(device, "_enforce_ssl_key_permissions"):
            ctx, err = device._ensure_ssl_cert()
        self.assertIsNone(err)
        self.assertIsNotNone(ctx)

    @patch("os.path.isfile", return_value=False)
    @patch("subprocess.run")
    @patch("ssl.SSLContext")
    def test_ensure_ssl_cert_generation(self, mock_ssl, mock_run, mock_isfile):
        mock_proc = MagicMock()
        mock_proc.returncode = 0
        mock_run.return_value = mock_proc
        ctx, err = device._ensure_ssl_cert()
        self.assertIsNone(err)


class PyModulesLyricsWaterfallTests(unittest.TestCase):
    def test_fetch_lyrics_waterfall_fallback_and_offset(self):
        spotify._clear_lyrics_cache()
        with (
            patch.object(spotify, "_fetch_spotify_cdp_lyrics", return_value=None),
            patch.object(spotify, "_http_lrclib_request", return_value=None),
            patch.object(
                spotify,
                "_fetch_netease_lyrics",
                return_value={"syncedLyrics": "[00:01.00] NetEase line", "plainLyrics": None},
            ),
        ):
            res = spotify._fetch_lyrics_sync("Waterfall Song", "Test Artist", duration_sec=180, provider_offset=0)
            self.assertTrue(res["ok"])
            self.assertEqual(res["source"], "NetEase")
            self.assertIn("NetEase line", res["synced_lyrics"])

        # Offset skips first 3 providers and tries Musixmatch
        with patch.object(
            spotify, "_fetch_musixmatch_lyrics", return_value={"syncedLyrics": None, "plainLyrics": "Musixmatch plain"}
        ):
            res_offset = spotify._fetch_lyrics_sync(
                "Waterfall Song", "Test Artist", duration_sec=180, provider_offset=3
            )
            self.assertTrue(res_offset["ok"])
            self.assertEqual(res_offset["source"], "Musixmatch")
            self.assertEqual(res_offset["plain_lyrics"], "Musixmatch plain")


class PyModulesEngineTests(unittest.TestCase):
    def test_cdp_evaluate_and_call_parsing(self):
        with patch.object(
            engine, "_cdp_get_page_target", return_value={"webSocketDebuggerUrl": "ws://127.0.0.1:9229/page/1"}
        ), patch.object(engine, "_cdp_call", return_value={"result": {"value": 42}}):
            val = engine._cdp_evaluate("1 + 41")
            self.assertEqual(val, 42)

    def test_cdp_evaluate_positional_timeout_typeguard(self):
        """Test that _cdp_evaluate treats a float passed as 3rd arg as timeout."""
        with patch.object(engine, "_cdp_call", return_value={"result": {"value": 123}}) as mock_call:
            val = engine._cdp_evaluate("expr", 9222, 6.0)
            self.assertEqual(val, 123)
            mock_call.assert_called_once_with(
                "Runtime.evaluate",
                {"expression": "expr", "awaitPromise": True, "returnByValue": True},
                port=9222,
                target_title=None,
                timeout=6.0,
            )

    def test_cdp_get_page_target(self):
        with patch("urllib.request.urlopen") as mock_open:
            mock_resp = MagicMock()
            mock_resp.read.return_value = json.dumps(
                [
                    {"title": "Background", "type": "background_page"},
                    {
                        "title": "SharedJSContext",
                        "type": "page",
                        "webSocketDebuggerUrl": "ws://127.0.0.1:8080/devtools/page/xyz",
                    },
                ]
            ).encode("utf-8")
            mock_resp.__enter__.return_value = mock_resp
            mock_open.return_value = mock_resp

            target = engine._cdp_get_page_target(port=8080, target_title="SharedJSContext")
            self.assertEqual(target["title"], "SharedJSContext")

            generic = engine._cdp_get_page_target(port=8080)
            self.assertEqual(generic["type"], "page")


class PyModulesPlaylistPlaybackTests(unittest.IsolatedAsyncioTestCase):
    async def test_get_playlist_tracks_followed_playlist_fallback(self):
        plugin = SimpleNamespace(
            _ensure_token=AsyncMock(return_value="tok"),
            _annotate_tracks_liked=AsyncMock(),
        )

        def fake_api(endpoint, token, method="GET", params=None, body=None):
            if endpoint.endswith("/items") or endpoint.endswith("/tracks"):
                raise HTTPError(endpoint, 404, "Not Found", {}, io.BytesIO(b"{}"))
            return {
                "tracks": {
                    "items": [
                        {
                            "track": {
                                "id": "t1",
                                "name": "Followed Song",
                                "artists": [{"id": "a1", "name": "Artist 1"}],
                                "album": {"id": "alb1", "name": "Album 1", "images": []},
                                "uri": "spotify:track:t1",
                                "duration_ms": 180000,
                            }
                        }
                    ],
                    "total": 1,
                }
            }

        with patch.object(lib_playlists, "_spotify_api_request", side_effect=fake_api):
            res = await rpc_library.get_playlist_tracks(plugin, "spotify:playlist:pl_followed")

        self.assertTrue(res["ok"])
        self.assertEqual(res["total"], 1)
        self.assertEqual(len(res["tracks"]), 1)
        self.assertEqual(res["tracks"][0]["name"], "Followed Song")

    async def test_play_tracks_wakes_librespot_and_sets_offset(self):
        plugin = SimpleNamespace(
            _ensure_token=AsyncMock(return_value="tok"),
            _is_engine_running=Mock(return_value=False),
            _settings={"audio_backend": "librespot"},
            start_librespot=AsyncMock(return_value={"ok": True}),
            _auto_transfer_and_play=AsyncMock(side_effect=[{"ok": False, "error": "No devices"}, {"ok": True}]),
            _context_uri=None,
        )

        play_calls = []

        def fake_api(endpoint, token, method="GET", params=None, body=None):
            play_calls.append((endpoint, body))
            if len(play_calls) == 1:
                raise HTTPError(endpoint, 404, "Not Found", {}, io.BytesIO(b"{}"))
            return {}

        with (
            patch.object(playback_controls, "_spotify_api_request", side_effect=fake_api),
            patch.object(playback_controls, "get_devices", AsyncMock(return_value={"devices": [{"id": "dev-1"}]})),
            patch("asyncio.sleep", AsyncMock()),
        ):
            res = await rpc_playback.play_tracks(plugin, context_uri="spotify:playlist:pl1", position=3)

        self.assertTrue(res["ok"])
        plugin.start_librespot.assert_awaited_once()
        self.assertEqual(play_calls[-1][1], {"context_uri": "spotify:playlist:pl1", "offset": {"position": 3}})

        # Also verify offset_uri takes precedence when provided
        with patch.object(playback_controls, "_spotify_api_request", return_value={}) as mock_api:
            res2 = await rpc_playback.play_tracks(
                plugin, context_uri="spotify:playlist:pl1", offset_uri="spotify:track:t2"
            )
        self.assertTrue(res2["ok"])
        self.assertEqual(
            mock_api.call_args[0][4], {"context_uri": "spotify:playlist:pl1", "offset": {"uri": "spotify:track:t2"}}
        )

    async def test_get_saved_episodes_handles_null_show_and_direct_items(self):
        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
        payload = {
            "items": [
                {
                    "episode": {
                        "id": "ep1",
                        "name": "Wrapped Null Show",
                        "show": None,
                        "uri": "spotify:episode:ep1",
                        "duration_ms": 120000,
                        "images": [{"url": "https://i.scdn.co/image/ep1"}],
                        "resume_point": None,
                    }
                },
                {
                    "id": "ep2",
                    "name": "Direct Episode",
                    "show": {"name": "Podcast 2"},
                    "uri": "spotify:episode:ep2",
                    "duration_ms": 240000,
                    "images": [],
                    "resume_point": {"resume_position_ms": 30000, "fully_played": False},
                },
            ],
            "total": 2,
        }
        with patch.object(lib_podcasts, "_spotify_api_request", return_value=payload):
            res = await rpc_library.get_saved_episodes(plugin, offset=0)

        self.assertTrue(res["ok"])
        self.assertEqual(res["total"], 2)
        self.assertEqual(len(res["episodes"]), 2)
        self.assertEqual(res["episodes"][0]["show_name"], "")
        self.assertEqual(res["episodes"][0]["resume_position_ms"], 0)
        self.assertEqual(res["episodes"][1]["show_name"], "Podcast 2")
        self.assertEqual(res["episodes"][1]["resume_position_ms"], 30000)


if __name__ == "__main__":
    unittest.main()
