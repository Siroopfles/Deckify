import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.core.config import DEFAULT_SETTINGS
from py_modules.core.privacy import factory_reset, get_local_data_inventory
from py_modules.core.storage import StorageService, get_active_storage, set_active_storage


class TestPrivacyReset(unittest.IsolatedAsyncioTestCase):
    def tearDown(self):
        active = get_active_storage()
        if active is not None:
            active.close()
            set_active_storage(None)

    def _make_tree(self, root: str) -> dict[str, str]:
        config_dir = os.path.join(root, "config")
        cache_dir = os.path.join(root, "cache")
        backups_dir = os.path.join(config_dir, "backups")
        os.makedirs(os.path.join(cache_dir, "images"), exist_ok=True)
        os.makedirs(os.path.join(cache_dir, "lyrics"), exist_ok=True)
        os.makedirs(backups_dir, exist_ok=True)

        tokens_path = os.path.join(config_dir, "tokens.json")
        settings_path = os.path.join(config_dir, "settings.json")
        v1_bak_path = os.path.join(config_dir, "settings.json.v1.bak")
        db_path = os.path.join(config_dir, "deckify.db")

        with open(tokens_path, "w", encoding="utf-8") as f:
            f.write('{"access_token": "secret"}')
        with open(settings_path, "w", encoding="utf-8") as f:
            f.write('{"device_name": "Deck"}')
        with open(v1_bak_path, "w", encoding="utf-8") as f:
            f.write('{"device_name": "OldDeck"}')
        with open(os.path.join(cache_dir, "images", "cover.jpg"), "wb") as f:
            f.write(b"jpegdata")
        with open(os.path.join(cache_dir, "lyrics", "track.lrc"), "w", encoding="utf-8") as f:
            f.write("[00:01.00] hello")
        with open(os.path.join(backups_dir, "deckify-backup-20261206-000000.json"), "w", encoding="utf-8") as f:
            f.write("{}")

        return {
            "config_dir": config_dir,
            "tokens_path": tokens_path,
            "settings_path": settings_path,
            "db_path": db_path,
            "cache_dir": cache_dir,
            "backups_dir": backups_dir,
        }

    def test_inventory_reports_sizes_and_existence(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            paths = self._make_tree(tmpdir)
            storage = StorageService(paths["db_path"])
            storage.close()

            inv = get_local_data_inventory(
                config_dir=paths["config_dir"],
                cache_dir=paths["cache_dir"],
                db_path=paths["db_path"],
                backups_dir=paths["backups_dir"],
            )
            self.assertTrue(inv["tokens"]["exists"])
            self.assertTrue(inv["settings"]["exists"])
            self.assertTrue(inv["database"]["exists"])
            self.assertTrue(inv["cache"]["exists"])
            self.assertTrue(inv["backups"]["exists"])
            self.assertGreater(inv["total_bytes"], 0)

    async def test_factory_reset_preserves_backups_and_closes_storage(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            paths = self._make_tree(tmpdir)
            storage = StorageService(paths["db_path"])
            set_active_storage(storage)

            poll_task = MagicMock()
            poll_task.done.return_value = False
            plugin = SimpleNamespace(
                _storage=storage,
                stop_librespot=AsyncMock(),
                _poll_task=poll_task,
                _settings={"device_name": "Custom"},
                _access_token="abc",
                _refresh_token="def",
                _token_expires_at=12345,
                _token_retry_at=67890,
            )

            result = await factory_reset(plugin, preserve_backups=True, paths=paths)
            self.assertTrue(result["ok"])
            self.assertTrue(result["preserved_backups"])
            self.assertIsNone(get_active_storage())
            self.assertIsNone(plugin._storage)
            plugin.stop_librespot.assert_awaited_once()
            self.assertIsNone(plugin._access_token)
            self.assertIsNone(plugin._refresh_token)
            self.assertEqual(plugin._token_expires_at, 0)
            self.assertEqual(plugin._token_retry_at, 0)
            poll_task.cancel.assert_called_once()

            self.assertFalse(os.path.exists(paths["tokens_path"]))
            self.assertFalse(os.path.exists(paths["settings_path"]))
            self.assertFalse(os.path.exists(paths["settings_path"] + ".v1.bak"))
            self.assertFalse(os.path.exists(paths["db_path"]))
            self.assertFalse(os.path.exists(paths["db_path"] + "-wal"))
            self.assertFalse(os.path.exists(paths["db_path"] + "-shm"))
            self.assertEqual(os.listdir(paths["cache_dir"]), [])
            self.assertTrue(os.path.isdir(paths["backups_dir"]))
            self.assertEqual(len(os.listdir(paths["backups_dir"])), 1)
            self.assertEqual(plugin._settings, DEFAULT_SETTINGS)

    async def test_factory_reset_wipes_backups_when_preserve_false(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            paths = self._make_tree(tmpdir)
            plugin = SimpleNamespace(_settings={}, _tokens={})

            result = await factory_reset(plugin, preserve_backups=False, paths=paths)
            self.assertTrue(result["ok"])
            self.assertFalse(result["preserved_backups"])
            self.assertFalse(os.path.exists(paths["backups_dir"]))

    async def test_factory_reset_is_idempotent_when_files_missing(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            paths = {
                "config_dir": os.path.join(tmpdir, "missing_cfg"),
                "tokens_path": os.path.join(tmpdir, "missing_cfg", "tokens.json"),
                "settings_path": os.path.join(tmpdir, "missing_cfg", "settings.json"),
                "db_path": os.path.join(tmpdir, "missing_cfg", "deckify.db"),
                "cache_dir": os.path.join(tmpdir, "missing_cache"),
                "backups_dir": os.path.join(tmpdir, "missing_cfg", "backups"),
            }
            plugin = SimpleNamespace(_settings={}, _tokens={})
            result = await factory_reset(plugin, preserve_backups=False, paths=paths)
            self.assertTrue(result["ok"])
            self.assertEqual(result["cleared"], [])

    async def test_factory_reset_reinitializes_storage_when_paths_none(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            paths = self._make_tree(tmpdir)
            storage = StorageService(paths["db_path"])
            set_active_storage(storage)

            plugin = SimpleNamespace(
                _storage=storage,
                _ctx=SimpleNamespace(services={"storage": storage}),
                _settings={"device_name": "Custom"},
                _tokens={"access_token": "abc"},
            )

            with patch("py_modules.core.privacy._resolve_paths", return_value=paths):
                result = await factory_reset(plugin, preserve_backups=True, paths=None)

            self.assertTrue(result["ok"])
            self.assertIsNotNone(plugin._storage)
            self.assertIsInstance(plugin._storage, StorageService)
            self.assertIsNot(plugin._storage, storage)
            self.assertIs(get_active_storage(), plugin._storage)
            self.assertIs(plugin._ctx.services["storage"], plugin._storage)

            # When plugin._storage was None before reset, it remains None
            plugin._storage.close()
            set_active_storage(None)
            plugin_without_storage = SimpleNamespace(
                _storage=None,
                _settings={},
                _tokens={},
            )
            with patch("py_modules.core.privacy._resolve_paths", return_value=paths):
                result2 = await factory_reset(plugin_without_storage, preserve_backups=True, paths=None)

            self.assertTrue(result2["ok"])
            self.assertIsNone(plugin_without_storage._storage)
            self.assertIsNone(get_active_storage())


if __name__ == "__main__":
    unittest.main()
