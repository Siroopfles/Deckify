"""Unit tests for Spotify Canvas CDP helper (ECO-02)."""

import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

with patch.dict(
    "sys.modules",
    {
        "decky": SimpleNamespace(
            DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
            logger=MagicMock(),
            emit=AsyncMock(),
        )
    },
):
    from py_modules.core.circuit_breaker import get_breaker
    from py_modules.integrations.cdp import canvas

VALID_URI = "spotify:track:4uLU6hMCjMI75M1A2tKUQC"
VALID_CANVAS_URL = "https://canvaz.scdn.co/upload/artist/video/loop.mp4"


class TestValidateCanvasUrl(unittest.TestCase):
    def test_accepts_allowlisted_spotify_cdn_https_urls(self):
        urls = [
            "https://canvaz.scdn.co/upload/artist/video/loop.mp4",
            "https://video-fa.scdn.co/canvas/abc.mp4",
            "https://image-cdn-ak.spotifycdn.com/image/abc",
            "https://image-cdn-fa.spotifycdn.com/video/abc.mp4",
            "https://sub.canvaz.scdn.co/foo.mp4",
        ]
        for url in urls:
            with self.subTest(url=url):
                self.assertEqual(canvas.validate_canvas_url(url), url)

    def test_rejects_invalid_schemes_credentials_control_chars_and_hosts(self):
        bad_urls = [
            None,
            "",
            "   ",
            "http://canvaz.scdn.co/video.mp4",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "data:video/mp4;base64,AAAA",
            "https://user:pass@canvaz.scdn.co/video.mp4",
            "https://user@canvaz.scdn.co/video.mp4",
            "https://evil.example.com/video.mp4",
            "https://canvaz.scdn.co.evil.com/video.mp4",
            "https://.scdn.co/video.mp4",
            "https://canvaz.scdn.co/video.mp4\nX-Injected: 1",
            "https://canvaz.scdn.co/video.mp4\x00",
            "https://evil.com\\@canvaz.scdn.co/v.mp4",
            "https://canvaz.scdn.co\\@evil.com/v.mp4",
            "https://canvaz.scdn.co:1337/video.mp4",
        ]
        for url in bad_urls:
            with self.subTest(url=url):
                self.assertEqual(canvas.validate_canvas_url(url), "")


class TestGetTrackCanvasUrl(unittest.TestCase):
    def setUp(self):
        canvas.clear_canvas_cache()
        get_breaker("steam_cdp").reset()

    def tearDown(self):
        canvas.clear_canvas_cache()
        get_breaker("steam_cdp").reset()

    def test_disabled_default_off_skips_cdp(self):
        eval_fn = MagicMock()
        res = canvas.get_track_canvas_url(VALID_URI, eval_fn=eval_fn)
        self.assertEqual(
            res,
            {"ok": True, "canvas_url": "", "fallback": True, "reason": "disabled"},
        )
        eval_fn.assert_not_called()

    def test_eco_mode_suppresses_canvas_without_calling_cdp(self):
        eval_fn = MagicMock()
        for eco_status in (
            {"animations_suspended": True, "status": "bypassed"},
            {"animations_suspended": False, "status": "on_battery_active"},
        ):
            with self.subTest(eco_status=eco_status):
                res = canvas.get_track_canvas_url(
                    VALID_URI,
                    enabled=True,
                    eco_status=eco_status,
                    eval_fn=eval_fn,
                )
                self.assertEqual(
                    res,
                    {"ok": True, "canvas_url": "", "fallback": True, "reason": "eco_mode"},
                )
        eval_fn.assert_not_called()

    def test_invalid_track_uri_rejected_before_cdp(self):
        eval_fn = MagicMock()
        bad_uris = [
            "",
            "spotify:album:4uLU6hMCjMI75M1A2tKUQC",
            "spotify:track:abc');alert(1)//",
            "spotify:track:abc\n123",
            "https://open.spotify.com/track/123",
        ]
        for uri in bad_uris:
            with self.subTest(uri=uri):
                res = canvas.get_track_canvas_url(uri, enabled=True, eval_fn=eval_fn)
                self.assertTrue(res["ok"])
                self.assertTrue(res["fallback"])
                self.assertEqual(res["canvas_url"], "")
                self.assertEqual(res["reason"], "invalid_track_uri")
        eval_fn.assert_not_called()

    def test_valid_url_returned_cached_and_cleared(self):
        eval_fn = MagicMock(return_value={"ok": True, "canvas_url": VALID_CANVAS_URL})

        res1 = canvas.get_track_canvas_url(VALID_URI, enabled=True, eval_fn=eval_fn)
        self.assertEqual(
            res1,
            {"ok": True, "canvas_url": VALID_CANVAS_URL, "fallback": False, "reason": ""},
        )
        self.assertEqual(eval_fn.call_count, 1)
        expr = eval_fn.call_args[0][0]
        self.assertIn(f'"{VALID_URI}"', expr)

        # Second call hits LRU cache
        res2 = canvas.get_track_canvas_url(VALID_URI, enabled=True, eval_fn=eval_fn)
        self.assertEqual(res2, res1)
        self.assertEqual(eval_fn.call_count, 1)

        # Clearing cache triggers a fresh lookup
        canvas.clear_canvas_cache()
        res3 = canvas.get_track_canvas_url(VALID_URI, enabled=True, eval_fn=eval_fn)
        self.assertEqual(res3, res1)
        self.assertEqual(eval_fn.call_count, 2)

    def test_lru_cache_bounded_to_max_entries(self):
        def fake_eval(expr, port=9229, timeout=4.0):
            return {"ok": True, "canvas_url": VALID_CANVAS_URL}

        for i in range(canvas.MAX_CANVAS_CACHE_ENTRIES + 5):
            uri = f"spotify:track:track{i:04d}abcdef"
            res = canvas.get_track_canvas_url(uri, enabled=True, eval_fn=fake_eval)
            self.assertFalse(res["fallback"])

        self.assertEqual(len(canvas._canvas_cache), canvas.MAX_CANVAS_CACHE_ENTRIES)
        self.assertNotIn("spotify:track:track0000abcdef", canvas._canvas_cache)

    def test_invalid_returned_url_falls_back(self):
        eval_fn = MagicMock(
            return_value={"ok": True, "canvas_url": "https://evil.example.com/loop.mp4"}
        )
        res = canvas.get_track_canvas_url(VALID_URI, enabled=True, eval_fn=eval_fn)
        self.assertEqual(
            res,
            {"ok": True, "canvas_url": "", "fallback": True, "reason": "invalid_url"},
        )

    def test_cdp_error_and_circuit_breaker_graceful_fallback(self):
        eval_fn = MagicMock(side_effect=RuntimeError("CDP unreachable"))
        res = canvas.get_track_canvas_url(VALID_URI, enabled=True, eval_fn=eval_fn)
        self.assertEqual(
            res,
            {"ok": True, "canvas_url": "", "fallback": True, "reason": "unavailable"},
        )

        # Open circuit breaker and verify fallback without invoking eval_fn
        breaker = get_breaker("steam_cdp")
        for _ in range(10):
            breaker.record_failure()
        eval_fn.reset_mock()
        res_open = canvas.get_track_canvas_url(VALID_URI, enabled=True, eval_fn=eval_fn)
        self.assertEqual(
            res_open,
            {"ok": True, "canvas_url": "", "fallback": True, "reason": "unavailable"},
        )
        eval_fn.assert_not_called()


if __name__ == "__main__":
    unittest.main()
