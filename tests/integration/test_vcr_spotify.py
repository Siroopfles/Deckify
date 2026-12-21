"""Offline VCR integration tests for Spotify Web API client (TEST-05, D-04)."""

from __future__ import annotations

import json
import os
import sys
import unittest
import urllib.error
from pathlib import Path

import vcr.errors
import yaml

_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import tests.fixtures.vcr as vcr_helper  # noqa: E402
from py_modules.core.circuit_breaker import get_breaker  # noqa: E402
from py_modules.integrations.spotify.client import (  # noqa: E402
    SpotifyRateLimitError,
    _parse_spotify_error,
    _reset_rate_limit_breaker,
    _spotify_api_request,
    is_rate_limit_breaker_open,
)


class TestVcrSpotify(unittest.TestCase):
    def setUp(self) -> None:
        _reset_rate_limit_breaker()

    def tearDown(self) -> None:
        _reset_rate_limit_breaker()

    def test_vcr_helper_has_no_skip_flag_and_record_mode_none(self) -> None:
        self.assertFalse(hasattr(vcr_helper, "HAS_VCR"))
        self.assertEqual(vcr_helper.deckify_vcr.record_mode, "none")

    def test_cassette_is_valid_yaml_and_scrubbed(self) -> None:
        cassette_path = Path(_ROOT) / "tests/fixtures/vcr/python/spotify_playback_state.yaml"
        self.assertTrue(cassette_path.exists())
        data = yaml.safe_load(cassette_path.read_text(encoding="utf-8"))
        self.assertEqual(data["version"], 1)
        self.assertGreaterEqual(len(data["interactions"]), 2)
        auth_header = data["interactions"][0]["request"]["headers"]["Authorization"][0]
        self.assertEqual(auth_header, "Bearer REDACTED")
        token_body = json.loads(data["interactions"][1]["response"]["body"]["string"])
        self.assertEqual(token_body["access_token"], "REDACTED")
        self.assertEqual(token_body["refresh_token"], "REDACTED")
        self.assertEqual(token_body["client_secret"], "REDACTED")

    def test_scrub_response_strips_oauth_tokens(self) -> None:
        raw_response = {
            "headers": {"Authorization": ["Bearer secret-123"], "Set-Cookie": ["sid=abc"]},
            "body": {
                "string": json.dumps(
                    {
                        "access_token": "real-access-token",
                        "refresh_token": "real-refresh-token",
                        "client_secret": "real-client-secret",
                        "nested": {"access_token": "nested-secret"},
                        "expires_in": 3600,
                    }
                ).encode("utf-8")
            },
        }
        scrubbed = vcr_helper._scrub_response(raw_response)
        self.assertEqual(scrubbed["headers"]["Authorization"], ["REDACTED"])
        self.assertEqual(scrubbed["headers"]["Set-Cookie"], ["REDACTED"])
        payload = json.loads(scrubbed["body"]["string"].decode("utf-8"))
        self.assertEqual(payload["access_token"], "REDACTED")
        self.assertEqual(payload["refresh_token"], "REDACTED")
        self.assertEqual(payload["client_secret"], "REDACTED")
        self.assertEqual(payload["nested"]["access_token"], "REDACTED")
        self.assertEqual(payload["expires_in"], 3600)

    @vcr_helper.deckify_vcr.use_cassette("spotify_playback_state.yaml")
    def test_spotify_client_parses_playback_state_offline(self) -> None:
        payload = _spotify_api_request("me/player", "dummy-test-token")
        self.assertIsInstance(payload, dict)
        assert payload is not None
        self.assertTrue(payload["is_playing"])
        self.assertEqual(payload["progress_ms"], 42000)
        self.assertEqual(payload["item"]["id"], "track_vcr_001")
        self.assertEqual(payload["item"]["artists"][0]["name"], "Deckify Test Artist")
        self.assertEqual(payload["device"]["name"], "Steam Deck")
        self.assertFalse(is_rate_limit_breaker_open())

    @vcr_helper.deckify_vcr.use_cassette("spotify_playback_state.yaml")
    def test_unrecorded_url_raises_cannot_overwrite_cassette(self) -> None:
        with self.assertRaises(vcr.errors.CannotOverwriteExistingCassetteException):
            _spotify_api_request("me/unrecorded-endpoint", "dummy-test-token")

    @vcr_helper.deckify_vcr.use_cassette("spotify_playback_state.yaml")
    def test_method_mismatch_raises_cannot_overwrite_cassette(self) -> None:
        with self.assertRaises(vcr.errors.CannotOverwriteExistingCassetteException):
            _spotify_api_request("me/player", "dummy-test-token", method="POST")

    @vcr_helper.deckify_vcr.use_cassette("spotify_error_paths.yaml")
    def test_spotify_client_handles_401_without_opening_breaker(self) -> None:
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            _spotify_api_request("me/player", "expired-test-token")
        self.assertEqual(ctx.exception.code, 401)
        self.assertEqual(_parse_spotify_error(ctx.exception), "The access token expired")
        self.assertFalse(is_rate_limit_breaker_open())

    @vcr_helper.deckify_vcr.use_cassette("spotify_error_paths.yaml")
    def test_spotify_client_handles_429_and_opens_rate_limit_breaker(self) -> None:
        with self.assertRaises(SpotifyRateLimitError) as ctx:
            _spotify_api_request("me/player/devices", "dummy-test-token")
        self.assertGreaterEqual(ctx.exception.retry_after, 7.0)
        self.assertTrue(is_rate_limit_breaker_open())
        # Subsequent call is blocked immediately by the open breaker without touching network/cassette.
        with self.assertRaises(SpotifyRateLimitError):
            _spotify_api_request("me/player/devices", "dummy-test-token")
        self.assertGreater(get_breaker("spotify_api").remaining_cooldown_s(), 0.0)

    @vcr_helper.deckify_vcr.use_cassette("spotify_error_paths.yaml")
    def test_spotify_client_returns_none_on_invalid_json(self) -> None:
        result = _spotify_api_request("me/player/queue", "dummy-test-token")
        self.assertIsNone(result)


if __name__ == "__main__":
    unittest.main()
