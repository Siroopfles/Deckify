"""Unit tests for bounded LRU + TTL caches in main.py and spotify client."""

from __future__ import annotations

import os
import sys
import unittest
from unittest.mock import patch

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

import main  # noqa: E402
from py_modules.integrations.spotify import client as spotify_client  # noqa: E402


class TestLikedCacheBounds(unittest.TestCase):
    def setUp(self) -> None:
        self.plugin = main.Plugin()

    def test_liked_cache_enforces_500_entry_lru_eviction(self) -> None:
        base_now = 1_000_000.0
        for i in range(505):
            self.plugin._set_cached_liked(f"track_{i}", i % 2 == 0, now=base_now)

        self.assertEqual(len(self.plugin._liked_cache), 500)
        for i in range(5):
            self.assertNotIn(f"track_{i}", self.plugin._liked_cache)
        self.assertIn("track_5", self.plugin._liked_cache)
        self.assertIn("track_504", self.plugin._liked_cache)

        # Refresh track_5 via _get_cached_liked, then insert track_505 -> track_6 should be evicted
        self.assertIsNotNone(self.plugin._get_cached_liked("track_5", now=base_now + 10.0))
        self.plugin._set_cached_liked("track_505", True, now=base_now + 10.0)
        self.assertEqual(len(self.plugin._liked_cache), 500)
        self.assertIn("track_5", self.plugin._liked_cache)
        self.assertNotIn("track_6", self.plugin._liked_cache)

    def test_liked_cache_enforces_300s_ttl_expiry(self) -> None:
        base_now = 2_000_000.0
        self.plugin._set_cached_liked("track_ttl", True, now=base_now)

        # Within TTL
        self.assertTrue(self.plugin._get_cached_liked("track_ttl", now=base_now + 299.0))
        # Expired (>= 300s)
        self.assertIsNone(self.plugin._get_cached_liked("track_ttl", now=base_now + 300.0))
        self.assertNotIn("track_ttl", self.plugin._liked_cache)


class TestLyricsCacheBounds(unittest.TestCase):
    def setUp(self) -> None:
        spotify_client._LYRICS_CACHE.clear()

    def tearDown(self) -> None:
        spotify_client._LYRICS_CACHE.clear()

    def test_lyrics_cache_enforces_100_entry_cap(self) -> None:
        with (
            patch.object(spotify_client, "LYRICS_CACHE_DIR", os.path.join(ROOT, ".tmp_nonexistent_lrc")),
            patch("os.makedirs"),
            patch("os.scandir", return_value=[]),
        ):
            for i in range(105):
                spotify_client._put_cached_lyrics(
                    f"tid_{i}",
                    {"ok": True, "plain_lyrics": f"line {i}"},
                    artist="Artist",
                    title=f"Title {i}",
                )
        self.assertEqual(len(spotify_client._LYRICS_CACHE), 100)
        for i in range(5):
            self.assertNotIn(f"tid_{i}", spotify_client._LYRICS_CACHE)
        self.assertIn("tid_5", spotify_client._LYRICS_CACHE)
        self.assertIn("tid_104", spotify_client._LYRICS_CACHE)

    def test_lyrics_cache_enforces_3600s_ttl_expiry(self) -> None:
        base_now = 3_000_000.0
        with (
            patch("time.time", return_value=base_now),
            patch("os.makedirs"),
            patch("os.scandir", return_value=[]),
        ):
            spotify_client._put_cached_lyrics(
                "tid_ttl",
                {"ok": True, "plain_lyrics": "hello"},
                artist="Artist",
                title="Song",
            )

        with patch.object(spotify_client, "_find_lrc_by_track_id", return_value=None):
            with patch("time.time", return_value=base_now + 3599.0):
                hit = spotify_client._get_cached_lyrics("tid_ttl")
                self.assertIsNotNone(hit)
                self.assertTrue(hit["cached"])

            with patch("time.time", return_value=base_now + 3600.0):
                miss = spotify_client._get_cached_lyrics("tid_ttl")
                self.assertIsNone(miss)
                self.assertNotIn("tid_ttl", spotify_client._LYRICS_CACHE)


if __name__ == "__main__":
    unittest.main()
