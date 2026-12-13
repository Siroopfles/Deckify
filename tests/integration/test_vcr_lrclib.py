"""Offline VCR integration tests for LRCLIB API (TEST-04, D-02)."""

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


class TestVcrLrclib(unittest.TestCase):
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
        scrubbed = _scrub_response(raw_response)
        self.assertEqual(scrubbed["body"]["string"], b"plain-text-response")

    @unittest.skipUnless(HAS_VCR, "vcrpy not installed")
    @_vcr_cassette("lrclib_synced_lyrics.yaml")
    def test_replays_lrclib_synced_lyrics_offline_without_mocking_urlopen(self) -> None:
        req = urllib.request.Request(
            "https://lrclib.net/api/get?artist_name=Deckify+Test+Artist&track_name=Offline+Cassette+Track",
            headers={"Accept": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=2) as resp:
            self.assertEqual(resp.status, 200)
            payload = json.loads(resp.read().decode("utf-8"))
        self.assertEqual(payload["id"], 1001)
        self.assertIn("First offline line", payload["syncedLyrics"])

    @unittest.skipUnless(HAS_VCR, "vcrpy not installed")
    @_vcr_cassette("lrclib_synced_lyrics.yaml")
    def test_unrecorded_lrclib_url_raises_cannot_overwrite_cassette(self) -> None:
        req = urllib.request.Request("https://lrclib.net/api/search?q=unrecorded")
        with self.assertRaises(vcr.errors.CannotOverwriteExistingCassetteException):
            urllib.request.urlopen(req, timeout=2)


if __name__ == "__main__":
    unittest.main()
