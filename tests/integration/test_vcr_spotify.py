"""Offline VCR integration tests for Spotify Web API (TEST-04, D-02)."""

from __future__ import annotations

import json
import os
import sys
import unittest
import urllib.request
from pathlib import Path

import yaml

_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from tests.fixtures.vcr import HAS_VCR, _scrub_response, deckify_vcr  # noqa: E402

if HAS_VCR:
    import vcr.errors


def _vcr_cassette(name: str):
    if HAS_VCR and deckify_vcr is not None:
        return deckify_vcr.use_cassette(name)
    return lambda fn: fn


class TestVcrSpotify(unittest.TestCase):
    def test_cassette_is_valid_yaml_and_scrubbed(self) -> None:
        cassette_path = Path(_ROOT) / "tests/fixtures/vcr/python/spotify_playback_state.yaml"
        self.assertTrue(cassette_path.exists())
        raw_text = cassette_path.read_text(encoding="utf-8")
        data = yaml.safe_load(raw_text)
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
            "headers": {"Authorization": ["Bearer secret-123"]},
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
        scrubbed = _scrub_response(raw_response)
        self.assertEqual(scrubbed["headers"]["Authorization"], ["REDACTED"])
        payload = json.loads(scrubbed["body"]["string"].decode("utf-8"))
        self.assertEqual(payload["access_token"], "REDACTED")
        self.assertEqual(payload["refresh_token"], "REDACTED")
        self.assertEqual(payload["client_secret"], "REDACTED")
        self.assertEqual(payload["nested"]["access_token"], "REDACTED")
        self.assertEqual(payload["expires_in"], 3600)

    @unittest.skipUnless(HAS_VCR, "vcrpy not installed")
    @_vcr_cassette("spotify_playback_state.yaml")
    def test_replays_spotify_playback_offline_without_mocking_urlopen(self) -> None:
        req = urllib.request.Request(
            "https://api.spotify.com/v1/me/player",
            headers={
                "Accept": "application/json",
                "Authorization": "Bearer dummy-test-token",
            },
        )
        with urllib.request.urlopen(req, timeout=2) as resp:
            self.assertEqual(resp.status, 200)
            payload = json.loads(resp.read().decode("utf-8"))
        self.assertTrue(payload["is_playing"])
        self.assertEqual(payload["item"]["id"], "track_vcr_001")

    @unittest.skipUnless(HAS_VCR, "vcrpy not installed")
    @_vcr_cassette("spotify_playback_state.yaml")
    def test_unrecorded_url_raises_cannot_overwrite_cassette(self) -> None:
        req = urllib.request.Request("https://api.spotify.com/v1/unrecorded-endpoint")
        with self.assertRaises(vcr.errors.CannotOverwriteExistingCassetteException):
            urllib.request.urlopen(req, timeout=2)


if __name__ == "__main__":
    unittest.main()
