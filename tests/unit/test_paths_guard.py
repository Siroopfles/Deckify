"""Unit tests for SEC-01 symlink-root-preserving path-traversal guards."""
from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from py_modules.core.paths import resolve_safe_cache_path
from py_modules.features.backup import ProfileBackupManager
from py_modules.integrations.images import proxy
from py_modules.integrations.spotify import client as spotify_client


class TestPathsGuard(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_valid_filename_resolves_inside_cache_dir(self) -> None:
        cache_dir = self.root / "cache"
        cache_dir.mkdir()
        resolved = resolve_safe_cache_path(cache_dir, "abc123.bin")
        self.assertEqual(resolved, (cache_dir / "abc123.bin").resolve())

    def test_rejects_empty_and_invalid_filenames(self) -> None:
        cache_dir = self.root / "cache"
        cache_dir.mkdir()
        bad_names = [
            "",
            ".",
            "..",
            "../etc/passwd",
            "..\\etc\\passwd",
            "sub/file.bin",
            "sub\\file.bin",
            "bad\x00name.bin",
            "   ",
        ]
        for name in bad_names:
            with self.subTest(name=name):
                with self.assertRaises(ValueError):
                    resolve_safe_cache_path(cache_dir, name)

    def test_rejects_non_string_filename(self) -> None:
        cache_dir = self.root / "cache"
        cache_dir.mkdir()
        with self.assertRaises(ValueError):
            resolve_safe_cache_path(cache_dir, None)  # type: ignore[arg-type]

    def test_allows_symlinked_cache_root_sd_card_setup(self) -> None:
        real_sd_cache = self.root / "sd_card" / "deckify_cache"
        real_sd_cache.mkdir(parents=True)
        symlink_cache = self.root / "cache_link"
        try:
            os.symlink(real_sd_cache, symlink_cache, target_is_directory=True)
        except OSError:
            # Windows without Developer Mode / SeCreateSymbolicLinkPrivilege
            with patch.object(Path, "is_symlink", return_value=False):
                resolved = resolve_safe_cache_path(real_sd_cache, "cover.bin")
                self.assertEqual(resolved, (real_sd_cache / "cover.bin").resolve())
            return

        resolved = resolve_safe_cache_path(symlink_cache, "cover.bin")
        self.assertEqual(resolved, (real_sd_cache / "cover.bin").resolve())
        self.assertTrue(resolved.is_relative_to(real_sd_cache.resolve()))

    def test_rejects_inner_symlink_via_mock(self) -> None:
        cache_dir = self.root / "cache"
        cache_dir.mkdir()
        with patch.object(Path, "is_symlink", return_value=True):
            with self.assertRaises(ValueError):
                resolve_safe_cache_path(cache_dir, "link.bin")

    def test_rejects_inner_symlink_real_fs(self) -> None:
        cache_dir = self.root / "cache"
        cache_dir.mkdir()
        outside = self.root / "secret.txt"
        outside.write_text("secret", encoding="utf-8")
        inner_link = cache_dir / "link.bin"
        try:
            os.symlink(outside, inner_link)
        except OSError:
            return
        with self.assertRaises(ValueError):
            resolve_safe_cache_path(cache_dir, "link.bin")

    def test_rejects_resolved_escape_outside_cache_root(self) -> None:
        cache_dir = self.root / "cache"
        cache_dir.mkdir()
        outside_path = (self.root / "outside.bin").resolve()
        original_resolve = Path.resolve

        def fake_resolve(path_self: Path, strict: bool = False) -> Path:
            if path_self.name == "escape.bin":
                return outside_path
            return original_resolve(path_self, strict=strict)

        with (
            patch.object(Path, "is_symlink", return_value=False),
            patch.object(Path, "resolve", fake_resolve),
        ):
            with self.assertRaises(ValueError):
                resolve_safe_cache_path(cache_dir, "escape.bin")

    def test_proxy_fetch_spotify_image_uses_resolve_safe_cache_path(self) -> None:
        cache_dir = self.root / "images"
        cache_dir.mkdir()
        url = "https://i.scdn.co/image/test123"
        with (
            patch.object(proxy, "IMAGE_CACHE_DIR", str(cache_dir)),
            patch.object(
                proxy,
                "resolve_safe_cache_path",
                wraps=resolve_safe_cache_path,
            ) as spy,
        ):
            # Pre-populate cache files so no network request is made
            import hashlib

            url_hash = hashlib.sha256(url.encode("utf-8")).hexdigest()
            (cache_dir / f"{url_hash}.bin").write_bytes(b"imgbytes")
            (cache_dir / f"{url_hash}.meta").write_text("image/jpeg", encoding="utf-8")

            ctype, body = proxy._fetch_spotify_image(url)
            self.assertEqual(ctype, "image/jpeg")
            self.assertEqual(body, b"imgbytes")
            self.assertGreaterEqual(spy.call_count, 2)

    def test_proxy_get_cached_image_file_uri_uses_resolve_safe_cache_path(self) -> None:
        cache_dir = self.root / "images"
        cache_dir.mkdir()
        url = "https://i.scdn.co/image/cached999"
        import hashlib

        url_hash = hashlib.sha256(url.encode("utf-8")).hexdigest()
        bin_path = cache_dir / f"{url_hash}.bin"
        bin_path.write_bytes(b"pngdata")

        with (
            patch.object(proxy, "IMAGE_CACHE_DIR", str(cache_dir)),
            patch.object(
                proxy,
                "resolve_safe_cache_path",
                wraps=resolve_safe_cache_path,
            ) as spy,
        ):
            uri = proxy.get_cached_image_file_uri(url)
            self.assertTrue(uri.startswith("file://"))
            spy.assert_called_once_with(str(cache_dir), f"{url_hash}.bin")

    def test_lyrics_cache_uses_resolve_safe_cache_path_and_rejects_symlinks(self) -> None:
        lyrics_dir = self.root / "lyrics"
        lyrics_dir.mkdir()
        with (
            patch.object(spotify_client, "LYRICS_CACHE_DIR", str(lyrics_dir)),
            patch.object(
                spotify_client,
                "resolve_safe_cache_path",
                wraps=resolve_safe_cache_path,
            ) as spy,
        ):
            spotify_client._put_cached_lyrics(
                "track123",
                {
                    "ok": True,
                    "source": "lrclib",
                    "synced_lyrics": "[00:01.00] Hello",
                    "plain_lyrics": "Hello",
                },
                artist="Artist",
                title="Song",
            )
            self.assertGreaterEqual(spy.call_count, 1)
            found = spotify_client._find_lrc_by_track_id("track123")
            self.assertIsNotNone(found)
            self.assertTrue(Path(found).is_relative_to(lyrics_dir.resolve()))

            # Reject traversal via _is_safe_lrc_path
            self.assertFalse(spotify_client._is_safe_lrc_path(str(self.root / "outside.lrc")))

            # Reject inner symlink
            with patch.object(Path, "is_symlink", return_value=True):
                self.assertFalse(
                    spotify_client._is_safe_lrc_path(str(lyrics_dir / "Artist - Song [track123].lrc"))
                )

    def test_backup_resolve_safe_backup_path_delegates_to_resolve_safe_cache_path(self) -> None:
        backups_dir = self.root / "backups"
        backups_dir.mkdir()
        mgr = ProfileBackupManager(backups_dir=str(backups_dir))
        valid_name = "deckify-backup-20261206-120000.json"

        with patch(
            "py_modules.features.backup.resolve_safe_cache_path",
            wraps=resolve_safe_cache_path,
        ) as spy:
            resolved = mgr._resolve_safe_backup_path(valid_name)
            self.assertEqual(Path(resolved), (backups_dir / valid_name).resolve())
            spy.assert_called_once_with(str(backups_dir), valid_name)

        with self.assertRaises(ValueError):
            mgr._resolve_safe_backup_path("../escape.json")

        with patch.object(Path, "is_symlink", return_value=True):
            with self.assertRaises(ValueError):
                mgr._resolve_safe_backup_path(valid_name)


if __name__ == "__main__":
    unittest.main()
