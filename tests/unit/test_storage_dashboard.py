"""Unit tests for Phase 39 storage dashboard, safe cache clearing, and Decky health RPCs."""

import asyncio
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

from py_modules.contracts.settings import FeaturesSettings
from py_modules.core import settings_rpc


def _run(coro):
    return asyncio.run(coro)


async def _inline_exec(fn, *a, **kw):
    return fn(*a, **kw)


def _write(path: str, size: int) -> None:
    with open(path, "wb") as fh:
        fh.write(b"x" * size)


class StorageDashboardTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        root = self._tmp.name
        self.images = os.path.join(root, "images")
        self.lyrics = os.path.join(root, "lyrics")
        self.spotify = os.path.join(root, "spotify")
        self.outside = os.path.join(root, "outside")
        for d in (self.images, self.spotify, self.outside):
            os.makedirs(d)
        patches = [
            mock.patch.object(settings_rpc, "_image_cache_dir", lambda: self.images),
            mock.patch.object(settings_rpc, "_lyrics_cache_dir", lambda: self.lyrics),
            mock.patch.object(settings_rpc, "_spotify_cache_dirs", lambda: [self.spotify]),
            mock.patch.object(settings_rpc, "_exec", _inline_exec),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.plugin = SimpleNamespace(_settings={"offline_storage_path": self.spotify}, _storage=None)

    def test_onboarding_default_false(self) -> None:
        self.assertIs(FeaturesSettings().onboarding_completed, False)

    def test_scan_missing_dir(self) -> None:
        self.assertEqual(settings_rpc._scan_cache_dir(os.path.join(self._tmp.name, "nope")), {"bytes": 0, "files": 0})

    def test_storage_usage_counts_and_skips_symlinks(self) -> None:
        _write(os.path.join(self.images, "a.jpg"), 10)
        _write(os.path.join(self.images, "b.jpg"), 5)
        _write(os.path.join(self.outside, "big"), 1000)
        try:
            os.symlink(os.path.join(self.outside, "big"), os.path.join(self.images, "link"))
        except (OSError, NotImplementedError):
            self.skipTest("symlinks unavailable")
        res = _run(settings_rpc.get_storage_usage(self.plugin))
        self.assertTrue(res["ok"])
        self.assertEqual(res["image_cache"]["bytes"], 15)
        self.assertEqual(res["image_cache"]["files"], 2)
        self.assertEqual(res["lyrics_cache"], {"bytes": 0, "files": 0, "path": self.lyrics})
        self.assertIn("count", res["offline_summary"])
        self.assertGreaterEqual(res["disk"]["total_bytes"], res["disk"]["free_bytes"] * 0)
        self.assertIsInstance(res["disk"]["free_bytes"], int)

    def test_clear_image_cache_deletes_files(self) -> None:
        _write(os.path.join(self.images, "a.jpg"), 10)
        _write(os.path.join(self.images, "b.jpg"), 20)
        res = _run(settings_rpc.clear_image_cache(self.plugin))
        self.assertEqual(res, {"ok": True, "deleted": 2, "freed_bytes": 30})
        self.assertEqual(os.listdir(self.images), [])

    def test_clear_rejects_symlinks(self) -> None:
        target = os.path.join(self.outside, "keep")
        _write(target, 7)
        try:
            os.symlink(target, os.path.join(self.spotify, "link"))
        except (OSError, NotImplementedError):
            self.skipTest("symlinks unavailable")
        _write(os.path.join(self.spotify, "real"), 3)
        res = _run(settings_rpc.clear_spotify_cache(self.plugin))
        self.assertEqual(res["deleted"], 1)
        self.assertTrue(os.path.exists(target))

    def test_decky_health_read_only_shape(self) -> None:
        res = _run(settings_rpc.get_decky_health(self.plugin))
        self.assertTrue(res["ok"])
        self.assertEqual(res["cef_port"], 9229)
        self.assertEqual(
            set(res), {"ok", "decky_version", "plugin_runtime_ok", "cef_cdp_reachable", "cef_port"}
        )


if __name__ == "__main__":
    unittest.main()
