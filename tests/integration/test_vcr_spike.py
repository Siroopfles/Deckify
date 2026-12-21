"""VCR spike proving vcrpy intercepts _urlopen_no_redirect custom opener traffic (TEST-05, D-04)."""

from __future__ import annotations

import os
import sys
import unittest

_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import tests.fixtures.vcr as vcr_helper  # noqa: E402
from py_modules.integrations.spotify.client import (  # noqa: E402
    _reset_rate_limit_breaker,
    _spotify_api_request,
)


class TestVcrSpike(unittest.TestCase):
    def setUp(self) -> None:
        _reset_rate_limit_breaker()

    def tearDown(self) -> None:
        _reset_rate_limit_breaker()

    def test_vcr_helper_has_no_skip_flag(self) -> None:
        self.assertFalse(hasattr(vcr_helper, "HAS_VCR"))
        self.assertIsNotNone(vcr_helper.deckify_vcr)

    def test_vcr_intercepts_spotify_custom_opener(self) -> None:
        with vcr_helper.deckify_vcr.use_cassette("spotify_playback_state.yaml"):
            payload = _spotify_api_request("me/player", "dummy-test-token")
        self.assertIsInstance(payload, dict)
        assert payload is not None
        self.assertTrue(payload["is_playing"])
        self.assertEqual(payload["progress_ms"], 42000)
        self.assertEqual(payload["item"]["id"], "track_vcr_001")
        self.assertEqual(payload["device"]["name"], "Steam Deck")


if __name__ == "__main__":
    unittest.main()
