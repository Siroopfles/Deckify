"""Offline VCR integration tests for LRCLIB lyrics client (TEST-05, D-04)."""

from __future__ import annotations

import json
import os
import sys
import unittest
from pathlib import Path

import yaml

_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import tests.fixtures.vcr as vcr_helper  # noqa: E402
from py_modules.core.circuit_breaker import get_breaker  # noqa: E402
from py_modules.integrations.spotify.lyrics_client import _http_lrclib_request  # noqa: E402


class TestVcrLrclib(unittest.TestCase):
    def setUp(self) -> None:
        get_breaker("lrclib").reset()

    def tearDown(self) -> None:
        get_breaker("lrclib").reset()

    def test_cassette_is_valid_yaml(self) -> None:
        cassette_path = Path(_ROOT) / "tests/fixtures/vcr/python/lrclib_synced_lyrics.yaml"
        self.assertTrue(cassette_path.exists())
        data = yaml.safe_load(cassette_path.read_text(encoding="utf-8"))
        self.assertEqual(data["version"], 1)
        self.assertEqual(len(data["interactions"]), 1)
        body = json.loads(data["interactions"][0]["response"]["body"]["string"])
        self.assertIn("[00:01.00]", body["syncedLyrics"])

    def test_scrub_response_handles_non_json_body(self) -> None:
        raw_response = {"body": {"string": b"plain-text-response"}}
        scrubbed = vcr_helper._scrub_response(raw_response)
        self.assertEqual(scrubbed["body"]["string"], b"plain-text-response")

    @vcr_helper.deckify_vcr.use_cassette("lrclib_synced_lyrics.yaml")
    def test_lrclib_client_parses_synced_lyrics_offline(self) -> None:
        payload = _http_lrclib_request(
            "/api/get",
            {"artist_name": "Deckify Test Artist", "track_name": "Offline Cassette Track"},
        )
        self.assertIsInstance(payload, dict)
        assert payload is not None
        self.assertEqual(payload["id"], 1001)
        self.assertEqual(payload["trackName"], "Offline Cassette Track")
        self.assertIn("[00:01.00] First offline line", payload["syncedLyrics"])
        self.assertFalse(get_breaker("lrclib").is_open())

    @vcr_helper.deckify_vcr.use_cassette("lrclib_synced_lyrics.yaml")
    def test_unrecorded_lrclib_url_returns_none_and_records_failure(self) -> None:
        breaker = get_breaker("lrclib")
        result = _http_lrclib_request("/api/search", {"q": "unrecorded"})
        self.assertIsNone(result)
        self.assertEqual(breaker.failures, 1)

    @vcr_helper.deckify_vcr.use_cassette("lrclib_error_paths.yaml")
    def test_lrclib_client_handles_429_and_backs_off_breaker(self) -> None:
        result = _http_lrclib_request(
            "/api/get",
            {"track_name": "RateLimited", "artist_name": "Deckify"},
        )
        self.assertIsNone(result)
        breaker = get_breaker("lrclib")
        self.assertTrue(breaker.is_open())
        self.assertGreater(breaker.remaining_cooldown_s(), 0.0)

    @vcr_helper.deckify_vcr.use_cassette("lrclib_error_paths.yaml")
    def test_lrclib_client_handles_invalid_json_and_404(self) -> None:
        bad_json = _http_lrclib_request(
            "/api/get",
            {"track_name": "BadJson", "artist_name": "Deckify"},
        )
        self.assertIsNone(bad_json)
        get_breaker("lrclib").reset()

        missing = _http_lrclib_request(
            "/api/get",
            {"track_name": "Missing", "artist_name": "Deckify"},
        )
        self.assertIsNone(missing)
        # 404 confirms LRCLIB is reachable, so breaker must stay closed.
        self.assertFalse(get_breaker("lrclib").is_open())


if __name__ == "__main__":
    unittest.main()
