"""Unit tests for SSD write coalescing and dynamic cache-quota eviction (DATA-05, D-07, D-08)."""

import os
import tempfile
import time
import unittest
from unittest.mock import patch

from py_modules.core.storage import COALESCE_FLUSH_INTERVAL_S, StorageService
from py_modules.features.stats import StatsTracker


class TestStorageCoalescing(unittest.TestCase):
    def test_rapid_writes_coalesce_until_periodic_interval(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            with StorageService(db_path) as storage:
                t0 = 1000.0
                storage._last_coalesce_flush_mono = t0

                # Rapid position updates + cache touches + queue metadata
                for pos_ms in (1000, 2000, 3000, 4000):
                    storage.queue_coalesced_write(
                        "session_bookmark",
                        {"track_id": "t1", "position_ms": pos_ms},
                    )
                for idx in range(3):
                    storage.queue_coalesced_write(
                        "cache_touch",
                        "img_1",
                        "images",
                        os.path.join(tmp, "img_1.bin"),
                        1234 + idx,
                    )
                storage.queue_coalesced_write(
                    "queue_metadata",
                    "discovery_mixes",
                    {"mixes": [1, 2]},
                )

                # Before 45s interval, nothing should be written to SQLite yet
                res_early = storage.maybe_flush_coalesced(now=t0 + 10.0)
                self.assertEqual(res_early["flushed_bookmark"], 0)
                self.assertIsNone(storage.get_session_bookmark())
                self.assertIsNone(storage.get_cache_entry("img_1"))
                self.assertIsNone(storage.get_queue_metadata("discovery_mixes"))

                # After COALESCE_FLUSH_INTERVAL_S (45s), single batch flush persists latest state
                res_due = storage.maybe_flush_coalesced(now=t0 + COALESCE_FLUSH_INTERVAL_S)
                self.assertEqual(res_due["flushed_bookmark"], 1)
                self.assertEqual(res_due["flushed_cache_touches"], 1)
                self.assertEqual(res_due["flushed_queue_meta"], 1)

                bookmark = storage.get_session_bookmark()
                self.assertEqual(bookmark["position_ms"], 4000)
                entry = storage.get_cache_entry("img_1")
                self.assertEqual(entry["size_bytes"], 1236)
                self.assertEqual(storage.get_queue_metadata("discovery_mixes"), {"mixes": [1, 2]})

    def test_immediate_flush_on_pause_track_change_sleep_and_unload(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            storage = StorageService(db_path)
            for reason in ("pause", "track_change", "sleep"):
                storage.queue_coalesced_write(
                    "session_bookmark",
                    {"track_id": f"t_{reason}", "position_ms": 5000},
                )
                res = storage.flush_all_coalesced(reason=reason)
                self.assertEqual(res["flushed_bookmark"], 1)
                self.assertEqual(res["reason"], reason)
                self.assertEqual(storage.get_session_bookmark()["track_id"], f"t_{reason}")

            # Close flushes pending dirty writes with reason="unload"
            storage.queue_coalesced_write(
                "session_bookmark",
                {"track_id": "t_unload", "position_ms": 9999},
            )
            storage.close()

            with StorageService(db_path) as reopened:
                self.assertEqual(reopened.get_session_bookmark()["track_id"], "t_unload")

    def test_stats_tracker_flush_on_lifecycle_reasons(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            with StorageService(db_path) as storage:
                tracker = StatsTracker(storage=storage)
                tracker._dirty = True
                tracker._data = {"version": 1, "days": {"2026-12-07": {"music_ms": 5000, "podcast_ms": 0}}}
                storage.queue_coalesced_write(
                    "session_bookmark",
                    {"track_id": "t_stats", "position_ms": 1200},
                )
                tracker.flush(reason="pause")
                self.assertFalse(tracker._dirty)
                self.assertEqual(storage.get_session_bookmark()["track_id"], "t_stats")


class TestDynamicCacheQuotaAndClear(unittest.TestCase):
    def test_evict_cache_honors_cache_quota_mb(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            cache_dir = os.path.join(tmp, "images")
            os.makedirs(cache_dir, exist_ok=True)

            f1 = os.path.join(cache_dir, "old.bin")
            f2 = os.path.join(cache_dir, "new.bin")
            with open(f1, "wb") as fp:
                fp.write(b"a" * 100)
            with open(f2, "wb") as fp:
                fp.write(b"b" * 100)

            with StorageService(db_path, cache_root=tmp) as storage:
                now = time.time()
                storage.touch_cache_entry("k1", "images", f1, 200 * 1024 * 1024, now=now - 100)
                storage.touch_cache_entry("k2", "images", f2, 100 * 1024 * 1024, now=now - 10)

                usage = storage.get_cache_usage(quota_mb=250)
                self.assertEqual(usage["entry_count"], 2)
                self.assertEqual(usage["quota_mb"], 250)
                self.assertEqual(usage["used_bytes"], 300 * 1024 * 1024)

                # Quota 250 MB -> 300 MB exceeds 250 MB, so oldest (200 MB) is evicted
                storage.set_cache_quota_mb(250)
                evicted = storage.evict_cache(category="images", now=now)
                self.assertEqual(evicted["evicted_lru"], 1)
                self.assertFalse(os.path.exists(f1))
                self.assertTrue(os.path.exists(f2))

    def test_clear_all_cache_removes_safe_files_and_ignores_outside_paths(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with tempfile.TemporaryDirectory() as outside_tmp:
                db_path = os.path.join(tmp, "deckify.db")
                cache_dir = os.path.join(tmp, "images")
                os.makedirs(cache_dir, exist_ok=True)

                safe_file = os.path.join(cache_dir, "safe.bin")
                outside_file = os.path.join(outside_tmp, "secret.txt")
                with open(safe_file, "wb") as fp:
                    fp.write(b"cached")
                with open(outside_file, "wb") as fp:
                    fp.write(b"do_not_delete")

                with StorageService(db_path, cache_root=tmp) as storage:
                    storage.touch_cache_entry("safe", "images", safe_file, 6)
                    storage.touch_cache_entry("outside", "images", outside_file, 13)

                    res = storage.clear_all_cache()
                    self.assertEqual(res["cleared_entries"], 2)
                    self.assertFalse(os.path.exists(safe_file))
                    # T-36-09: never unlink arbitrary paths outside Deckify's cache directory
                    self.assertTrue(os.path.exists(outside_file))
                    usage = storage.get_cache_usage()
                    self.assertEqual(usage["entry_count"], 0)
                    self.assertEqual(usage["used_bytes"], 0)


if __name__ == "__main__":
    unittest.main()
