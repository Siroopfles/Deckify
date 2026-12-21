"""Behavior & branch coverage tests for main.py entrypoint (TEST-08, D-02)."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from collections import OrderedDict
from unittest.mock import AsyncMock, MagicMock, patch

import main
from py_modules.core import config as common
from py_modules.core.storage import StorageService


class TestMainModuleHelpers(unittest.TestCase):
    def test_ld_library_path_stripped_and_plugin_module_ref(self) -> None:
        self.assertIs(main._PLUGIN_MODULE_REF, sys.modules.get("main"))
        self.assertIsNone(os.environ.get("LD_LIBRARY_PATH"))

    def test_load_and_save_settings_delegate_to_common(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            path = os.path.join(tmpdir, "settings.json")
            with (
                patch.object(common, "_load_settings", return_value={"volume": 50}) as mock_load,  # -- verify delegator
                patch.object(common, "_save_settings") as mock_save,  # -- verify delegator
            ):
                self.assertEqual(main._load_settings(path), {"volume": 50})
                mock_load.assert_called_once_with(path)
                main._save_settings({"volume": 80}, path)
                mock_save.assert_called_once_with({"volume": 80}, path)

    def test_load_and_save_settings_use_default_settings_file(self) -> None:
        with (
            patch.object(common, "_load_settings", return_value={}) as mock_load,  # -- verify default path
            patch.object(common, "_save_settings") as mock_save,  # -- verify default path
        ):
            main._load_settings()
            mock_load.assert_called_once_with(main.SETTINGS_FILE)
            main._save_settings({"k": "v"})
            mock_save.assert_called_once_with({"k": "v"}, main.SETTINGS_FILE)


class TestMainPluginEntrypoint(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.plugin = main.Plugin()

    def test_is_playing_property(self) -> None:
        self.plugin._poll_play_state = "paused"
        self.assertFalse(self.plugin._is_playing)
        self.plugin._poll_play_state = "playing"
        self.assertTrue(self.plugin._is_playing)

    def test_liked_cache_ordered_dict_ttl_and_lru(self) -> None:
        self.plugin._liked_cache = OrderedDict()
        self.assertIsNone(self.plugin._get_cached_liked("missing", now=1000.0))

        self.plugin._set_cached_liked("t1", True, now=1000.0)
        self.assertTrue(self.plugin._get_cached_liked("t1", now=1005.0))
        # Expired entry is evicted and returns None
        self.assertIsNone(self.plugin._get_cached_liked("t1", now=1000.0 + main._LIKED_CACHE_TTL_S + 1))
        self.assertNotIn("t1", self.plugin._liked_cache)

        # Fill beyond max entries -> oldest evicted
        for i in range(main._LIKED_CACHE_MAX_ENTRIES + 5):
            self.plugin._set_cached_liked(f"track_{i}", i % 2 == 0, now=2000.0)
        self.assertEqual(len(self.plugin._liked_cache), main._LIKED_CACHE_MAX_ENTRIES)
        self.assertNotIn("track_0", self.plugin._liked_cache)
        self.assertIn(f"track_{main._LIKED_CACHE_MAX_ENTRIES + 4}", self.plugin._liked_cache)

        # Setting a new item also purges expired items
        self.plugin._set_cached_liked("fresh", False, now=2000.0 + main._LIKED_CACHE_TTL_S + 10)
        self.assertEqual(list(self.plugin._liked_cache.keys()), ["fresh"])

    def test_liked_cache_plain_dict_branch(self) -> None:
        self.plugin._liked_cache = {}
        self.plugin._set_cached_liked("a", True, now=100.0)
        self.assertTrue(self.plugin._get_cached_liked("a", now=110.0))
        for i in range(main._LIKED_CACHE_MAX_ENTRIES + 3):
            self.plugin._set_cached_liked(f"p_{i}", True, now=100.0)
        self.assertEqual(len(self.plugin._liked_cache), main._LIKED_CACHE_MAX_ENTRIES)

    async def test_on_travel_mode_changed_success_and_error_paths(self) -> None:
        self.plugin._settings = {}
        with (
            patch.object(main, "_save_settings") as mock_save,  # -- isolate filesystem write
            patch.object(main.decky, "emit", new=AsyncMock()) as mock_emit,
            patch.object(main.library_offline, "notify_outbox_ready_if_pending", new=AsyncMock()) as mock_notify,
        ):
            await self.plugin._on_travel_mode_changed(
                {"travel_mode_enabled": True, "travel_mode_manual": True, "travel_mode_auto_enabled": False}
            )
            mock_save.assert_called_once()
            mock_emit.assert_awaited_once()
            mock_notify.assert_not_awaited()
            self.assertTrue(self.plugin._settings["travel_mode_enabled"])

            # Now disable travel mode -> notifies outbox
            await self.plugin._on_travel_mode_changed(
                {"travel_mode_enabled": False, "travel_mode_manual": False, "travel_mode_auto_enabled": True}
            )
            mock_notify.assert_awaited_once()

        # Both emit and notify raise -> swallowed cleanly
        with (
            patch.object(main, "_save_settings"),  # -- isolate filesystem write
            patch.object(main.decky, "emit", new=AsyncMock(side_effect=RuntimeError("emit boom"))),
            patch.object(
                main.library_offline,
                "notify_outbox_ready_if_pending",
                new=AsyncMock(side_effect=RuntimeError("notify boom")),
            ),
        ):
            await self.plugin._on_travel_mode_changed({"travel_mode_enabled": False})

    async def test_stop_equalizer_and_dock_subsystems(self) -> None:
        self.plugin._equalizer_manager = None
        await self.plugin._stop_equalizer_subsystem()

        eq = MagicMock()
        eq.unload = AsyncMock()
        self.plugin._equalizer_manager = eq
        await self.plugin._stop_equalizer_subsystem()
        eq.unload.assert_awaited_once()
        self.assertIsNone(self.plugin._equalizer_manager)

        self.plugin._dock_switcher = None
        await self.plugin._stop_dock_subsystem()

        dock = MagicMock()
        dock.stop = AsyncMock()
        self.plugin._dock_switcher = dock
        await self.plugin._stop_dock_subsystem()
        dock.stop.assert_awaited_once()
        self.assertIsNone(self.plugin._dock_switcher)

    def test_init_app_context_branches(self) -> None:
        # Existing ctx with dict settings updates ctx.settings reference
        new_settings = {"audio_backend": "librespot"}
        self.plugin._settings = new_settings
        ctx = self.plugin._init_app_context()
        self.assertIs(ctx.settings, new_settings)

        # Existing ctx with non-dict settings leaves ctx.settings untouched
        self.plugin._settings = None
        self.assertIs(self.plugin._init_app_context().settings, new_settings)

        # Fresh ctx with pre-existing storage & deprecation_registry
        self.plugin._ctx = None
        self.plugin._settings = {"audio_backend": "librespot"}
        fake_storage = MagicMock(spec=StorageService)
        fake_dep = MagicMock()
        self.plugin._storage = fake_storage
        self.plugin._deprecation_registry = fake_dep
        ctx2 = self.plugin._init_app_context()
        self.assertIs(ctx2.services["storage"], fake_storage)
        self.assertIs(ctx2.services["deprecations"], fake_dep)

    def test_close_storage_branches(self) -> None:
        # None storage is a no-op
        self.plugin._storage = None
        self.plugin._close_storage()

        # Success path with ctx present
        fake_storage = MagicMock()
        self.plugin._storage = fake_storage
        self.plugin._ctx.services["storage"] = fake_storage
        with patch.object(main, "set_active_storage") as mock_set:
            self.plugin._close_storage()
            fake_storage.close.assert_called_once()
            mock_set.assert_called_once_with(None)
            self.assertIsNone(self.plugin._storage)
            self.assertNotIn("storage", self.plugin._ctx.services)

        # Close raises exception, ctx is None -> handled cleanly
        bad_storage = MagicMock()
        bad_storage.close.side_effect = OSError("disk error")
        self.plugin._storage = bad_storage
        self.plugin._ctx = None
        with patch.object(main, "set_active_storage") as mock_set:
            self.plugin._close_storage()
            mock_set.assert_called_once_with(None)
            self.assertIsNone(self.plugin._storage)

    async def test_lifecycle_delegators_and_controller_event(self) -> None:
        with (
            patch.object(main.lifecycle_orchestrator, "run_plugin_main", new=AsyncMock()) as m_main,
            patch.object(main.lifecycle_orchestrator, "run_periodic_cache_eviction", new=AsyncMock()) as m_evict,
            patch.object(main.lifecycle_orchestrator, "run_periodic_watchdog", new=AsyncMock()) as m_watch,
            patch.object(main.lifecycle_orchestrator, "teardown_plugin_subsystems", new=AsyncMock()) as m_down,
            patch.object(main.lifecycle_orchestrator, "handle_deck_sleep", new=AsyncMock()) as m_sleep,
            patch.object(main.lifecycle_orchestrator, "handle_deck_resume", new=AsyncMock()) as m_resume,
            patch.object(main.lifecycle_orchestrator, "run_plugin_migration", new=AsyncMock()) as m_mig,
        ):
            await self.plugin._main()
            m_main.assert_awaited_once()
            await self.plugin._periodic_cache_eviction()
            m_evict.assert_awaited_once()
            await self.plugin._periodic_watchdog()
            m_watch.assert_awaited_once()
            await self.plugin._unload()
            await self.plugin._uninstall()
            self.assertEqual(m_down.await_count, 2)
            await self.plugin._on_deck_sleep()
            m_sleep.assert_awaited_once()
            await self.plugin._on_deck_resume()
            m_resume.assert_awaited_once()
            await self.plugin._migration()
            m_mig.assert_awaited_once()

        with patch.object(main.decky, "emit", new=AsyncMock()) as mock_emit:
            await self.plugin._on_controller_input_event(1, True, "evdev")
            mock_emit.assert_awaited_once_with(
                "controller_input", {"button": 1, "pressed": True, "source": "evdev"}
            )

        with patch.object(main.decky, "emit", new=AsyncMock(side_effect=RuntimeError("boom"))):
            await self.plugin._on_controller_input_event(2, False, "evdev")

    def test_main_decky_shim_import_fallback_branch(self) -> None:
        # Exercise the ImportError fallback branch in main.py when decky is absent
        import importlib.util

        spec = importlib.util.spec_from_file_location("_main_fallback_check", main.__file__)
        assert spec is not None and spec.loader is not None
        fresh_mod = importlib.util.module_from_spec(spec)
        with patch.dict("sys.modules", {"decky": None}):
            spec.loader.exec_module(fresh_mod)
        self.assertIsNotNone(fresh_mod.decky)
