import threading
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock

from py_modules.core.deprecation import DeprecationRegistry, DeprecationWarningEntry


class TestDeprecationRegistry(unittest.TestCase):
    def test_warn_once_deduplicates_same_category_and_key(self):
        logger = MagicMock()
        registry = DeprecationRegistry(logger=logger)

        first = registry.warn_once(
            category="settings_v1",
            key="auto_ducking",
            replacement="audio.auto_ducking",
            remove_in="v1.0.0",
        )
        second = registry.warn_once(
            category="settings_v1",
            key="auto_ducking",
            replacement="audio.auto_ducking",
            remove_in="v1.0.0",
        )

        self.assertTrue(first)
        self.assertFalse(second)
        logger.warning.assert_called_once_with(
            "[DEPRECATION] [settings_v1] 'auto_ducking' is deprecated "
            "(use 'audio.auto_ducking'; scheduled for removal in v1.0.0)."
        )
        self.assertEqual(registry.count(), 1)
        summary = registry.get_summary()
        self.assertEqual(summary["unique_count"], 1)
        self.assertEqual(summary["total_count"], 2)
        self.assertEqual(summary["entries"][0]["count"], 2)

    def test_different_category_key_pairs_each_log_once_and_summarize(self):
        logger = MagicMock()
        registry = DeprecationRegistry(logger=logger)

        registry.warn_once("settings_v1", "auto_ducking", "audio.auto_ducking", "v1.0.0")
        registry.warn_once("settings_v1", "overlay_enabled", "overlay.enabled", "v1.0.0")
        registry.warn_once("rpc_legacy", "auto_ducking", "set_setting_v2", "v1.0.0")
        registry.warn_once("settings_v1", "overlay_enabled", "overlay.enabled", "v1.0.0")

        self.assertEqual(logger.warning.call_count, 3)
        self.assertEqual(registry.count(), 3)

        summary = registry.get_summary()
        self.assertEqual(summary["unique_count"], 3)
        self.assertEqual(summary["total_count"], 4)
        self.assertEqual(len(summary["entries"]), 3)
        self.assertIsInstance(DeprecationWarningEntry(
            category="c",
            key="k",
            replacement="r",
            remove_in="v1.0.0",
            message="m",
        ), DeprecationWarningEntry)

        registry.clear()
        self.assertEqual(registry.count(), 0)
        self.assertEqual(registry.get_summary()["unique_count"], 0)

    def test_thread_safe_and_resilient_when_logger_missing_or_throws(self):
        # Missing logger / logger without warning attribute
        no_logger_reg = DeprecationRegistry(logger=SimpleNamespace())
        self.assertTrue(no_logger_reg.warn_once("settings_v1", "k1", "v2.k1", "v1.0.0"))

        # Throwing logger
        broken_logger = MagicMock()
        broken_logger.warning.side_effect = RuntimeError("logger failed")
        broken_reg = DeprecationRegistry(logger=broken_logger)
        self.assertTrue(broken_reg.warn_once("settings_v1", "k2", "v2.k2", "v1.0.0"))

        # Concurrent warn_once calls for the same key only log once
        concurrent_logger = MagicMock()
        concurrent_reg = DeprecationRegistry(logger=concurrent_logger)
        barrier = threading.Barrier(8)
        results: list[bool] = []
        results_lock = threading.Lock()

        def worker():
            barrier.wait()
            emitted = concurrent_reg.warn_once(
                "settings_v1", "shared_key", "audio.shared_key", "v1.0.0"
            )
            with results_lock:
                results.append(emitted)

        threads = [threading.Thread(target=worker) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        self.assertEqual(results.count(True), 1)
        self.assertEqual(results.count(False), 7)
        self.assertEqual(concurrent_logger.warning.call_count, 1)
        self.assertEqual(concurrent_reg.get_summary()["total_count"], 8)


if __name__ == "__main__":
    unittest.main()
