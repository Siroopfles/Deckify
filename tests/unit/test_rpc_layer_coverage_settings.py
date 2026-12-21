"""Behavioral coverage tests for py_modules/rpc/settings_mixin.py.

Split from tests/unit/test_rpc_layer_coverage.py to stay within file size budget.
"""

from __future__ import annotations

import contextlib
import json
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.rpc import SettingsRpcMixin, settings_mixin
from tests.unit.test_rpc_layer_coverage import _DummyPlugin, _inline_exec


class TestSettingsRpcMixin(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.p = _DummyPlugin()

    async def test_delegated_and_misc_settings_rpcs(self) -> None:
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as tf:
            json.dump({"hello": "world"}, tf)
            locale_file = tf.name
        try:
            self.assertEqual(settings_mixin._read_locale_file(locale_file), {"hello": "world"})
        finally:
            os.unlink(locale_file)

        ds = MagicMock()
        ds.on_tv_mode_changed = AsyncMock()
        sa = MagicMock()
        sa.set_tv_open = AsyncMock()
        self.p._dock_switcher = ds
        self.p._spectrum_analyzer = sa
        self.assertTrue((await self.p.set_tv_mode_active(True))["active"])
        ds.on_tv_mode_changed.side_effect = RuntimeError("hook err")
        self.p._spectrum_analyzer = None
        self.assertFalse((await self.p.set_tv_mode_active(False))["active"])
        self.p._dock_switcher = None
        self.assertTrue((await self.p.set_tv_mode_active(True))["active"])

        bm = MagicMock()
        bm.get_status_dict.return_value = {"ok": True}
        bm.restore_held_bookmark = AsyncMock(return_value={"ok": True})
        bm.dismiss_held_bookmark = AsyncMock(return_value={"ok": True})
        self.p._create_bookmark_manager.return_value = bm

        fake_mpris = MagicMock()
        fake_mpris.get_status_dict.return_value = {"ok": True}

        with contextlib.ExitStack() as stack:
            for fn in ("get_status", "get_settings", "set_setting", "get_deprecation_warnings", "get_listening_stats", "reset_listening_stats", "create_profile_backup", "run_safe_mode_diagnostics", "activate_safe_mode", "restore_safe_mode_snapshot", "get_safe_mode_status", "list_profile_backups", "preview_profile_backup", "restore_profile_backup", "delete_profile_backup", "get_storage_usage", "clear_image_cache", "clear_spotify_cache", "get_decky_health", "factory_reset", "export_diagnostics_zip"):
                stack.enter_context(patch.object(settings_mixin.settings_rpc, fn, new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(settings_mixin.settings_rpc, "_public_settings_payload", return_value={"a": 1}))  # -- rpc mixin forwarding seam
            stack.enter_context(patch.object(settings_mixin.dock, "get_tv_hardware_context", new_callable=AsyncMock, return_value={"tv": True}))
            stack.enter_context(patch.object(settings_mixin.steamos_mode, "SteamOSModeDetector", return_value=SimpleNamespace(snapshot=lambda: SimpleNamespace(mode="gaming", drm_connected=True, has_battery=True, overlay_active=True, cdp_polling_active=True, chords_default_active=True, audio_daemon_active=True))))
            stack.enter_context(patch.object(settings_mixin.system, "get_client_auth_status", new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(settings_mixin.mpris, "MprisBridge", return_value=fake_mpris))
            for fn in ("start_oauth", "get_auth_status", "get_pending_client_id", "confirm_pending_client_id", "reject_pending_client_id", "logout_spotify"):
                stack.enter_context(patch.object(settings_mixin.oauth_server, fn, new_callable=AsyncMock, return_value={"ok": True}))
            m_hoc = stack.enter_context(patch.object(settings_mixin.oauth_server, "_handle_oauth_connection", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_cb = stack.enter_context(patch.object(settings_mixin.oauth_server, "_handle_oauth_callback", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_lp = stack.enter_context(patch.object(settings_mixin.oauth_server, "_send_landing_page", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_ar = stack.enter_context(patch.object(settings_mixin.oauth_server, "_handle_auth_redirect", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_rs = stack.enter_context(patch.object(settings_mixin.oauth_server, "_redirect_to_spotify", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_sh = stack.enter_context(patch.object(settings_mixin.oauth_server, "_send_html", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_hr = stack.enter_context(patch.object(settings_mixin.oauth_server, "_send_http_response", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_to = stack.enter_context(patch.object(settings_mixin.oauth_server, "_auto_shutdown_after_timeout", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_st = stack.enter_context(patch.object(settings_mixin.oauth_server, "_stop_oauth_server", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            stack.enter_context(patch.object(settings_mixin.oauth_server, "_ensure_token", new_callable=AsyncMock, return_value="tok"))  # -- rpc mixin forwarding seam
            self.assertTrue((await self.p.get_status())["ok"])
            self.assertTrue((await self.p.get_tv_context())["ok"])
            self.assertEqual((await self.p.get_steamos_mode())["mode"], "gaming")
            self.assertTrue((await self.p.get_settings())["ok"])
            self.assertEqual(self.p._public_settings_payload(), {"a": 1})
            self.assertTrue((await self.p.set_setting("k", "v"))["ok"])
            self.assertTrue((await self.p.get_deprecation_warnings())["ok"])
            self.assertTrue((await self.p.get_feature_statuses())["ok"])
            self.assertTrue((await self.p.set_feature_enabled("f", True))["ok"])
            self.assertTrue((await self.p.get_spotify_client_auth_status())["ok"])
            self.assertTrue((await self.p.get_resilience_status())["ok"])
            # Reuse cached bookmark manager
            self.assertTrue((await self.p.get_resilience_status())["ok"])
            self.assertTrue((await self.p.restore_bookmark())["ok"])
            self.assertTrue((await self.p.dismiss_bookmark())["ok"])
            self.p._bookmark_manager = None
            self.assertTrue((await self.p.restore_bookmark())["ok"])
            self.p._bookmark_manager = None
            self.assertTrue((await self.p.dismiss_bookmark())["ok"])
            self.assertTrue((await self.p.get_mpris_status())["ok"])
            self.assertTrue((await self.p.get_mpris_status())["ok"])
            self.assertTrue((await self.p.get_listening_stats())["ok"])
            self.assertTrue((await self.p.reset_listening_stats())["ok"])
            self.assertTrue((await self.p.create_profile_backup())["ok"])
            self.assertTrue((await self.p.run_safe_mode_diagnostics())["ok"])
            self.assertTrue((await self.p.activate_safe_mode([]))["ok"])
            self.assertTrue((await self.p.restore_safe_mode_snapshot())["ok"])
            self.assertTrue((await self.p.get_safe_mode_status())["ok"])
            self.assertTrue((await self.p.list_profile_backups())["ok"])
            self.assertTrue((await self.p.preview_profile_backup("b.json"))["ok"])
            self.assertTrue((await self.p.restore_profile_backup("b.json"))["ok"])
            self.assertTrue((await self.p.delete_profile_backup("b.json"))["ok"])
            self.assertTrue((await self.p.get_storage_usage())["ok"])
            self.assertTrue((await self.p.clear_image_cache())["ok"])
            self.assertTrue((await self.p.clear_spotify_cache())["ok"])
            self.assertTrue((await self.p.get_decky_health())["ok"])
            self.assertTrue((await self.p.factory_reset())["ok"])
            self.assertTrue((await self.p.export_diagnostics_zip())["ok"])
            self.assertTrue((await self.p.start_oauth("local", "login"))["ok"])
            self.assertTrue((await self.p.start_oauth("qr", "add_account"))["ok"])
            self.assertTrue((await self.p.get_auth_status())["ok"])
            self.assertTrue((await self.p.get_pending_client_id())["ok"])
            self.assertTrue((await self.p.confirm_pending_client_id())["ok"])
            self.assertTrue((await self.p.reject_pending_client_id())["ok"])
            self.assertTrue((await self.p.logout_spotify())["ok"])
            await self.p._handle_oauth_connection(MagicMock(), MagicMock())
            m_hoc.assert_awaited_once()
            await self.p._handle_oauth_callback("q", MagicMock())
            m_cb.assert_awaited_once()
            await self.p._send_landing_page(MagicMock())
            m_lp.assert_awaited_once()
            await self.p._handle_auth_redirect("q", MagicMock())
            m_ar.assert_awaited_once()
            await self.p._redirect_to_spotify("cid", MagicMock())
            m_rs.assert_awaited_once()
            await self.p._send_html(MagicMock(), 200, "<h1>ok</h1>")
            m_sh.assert_awaited_once()
            await self.p._send_http_response(MagicMock(), 200, "ok")
            m_hr.assert_awaited_once()
            await self.p._auto_shutdown_after_timeout()
            m_to.assert_awaited_once()
            await self.p._stop_oauth_server()
            m_st.assert_awaited_once()
            self.assertEqual(await SettingsRpcMixin._ensure_token(self.p), "tok")

    async def test_cache_and_profile_rpcs(self) -> None:
        self.assertFalse((await self.p.get_cache_usage())["ok"])
        self.assertFalse((await self.p.clear_all_cache())["ok"])
        storage = MagicMock()
        storage.get_cache_usage.return_value = {"used_bytes": 10}
        storage.clear_all_cache.return_value = {"cleared_entries": 1}
        storage.delete_profile_data = MagicMock()
        storage.set_active_profile_id = MagicMock()
        self.p._storage = storage
        self.assertTrue((await self.p.get_cache_usage())["ok"])
        self.assertTrue((await self.p.clear_all_cache())["ok"])

        pm = MagicMock()
        pm.list_profiles.return_value = [{"id": "p1", "access_token": "secret"}, "not-a-dict"]
        pm.get_active_profile_id.return_value = "p1"
        pm.discover_steam_users.return_value = [{"steam_id64": "7656119", "display_name": "Deck"}]
        pm.remove_profile.return_value = {"ok": True, "active_profile_id": "p2"}
        pm.rename_profile.return_value = {"ok": True}
        pm.link_steam_user.return_value = {"ok": True}

        with (
            patch.object(settings_mixin, "ProfileManager", return_value=pm),
            patch.object(settings_mixin, "_exec", side_effect=_inline_exec),  # -- rpc mixin forwarding seam
            patch.object(settings_mixin.oauth_server, "switch_active_profile", new_callable=AsyncMock, return_value={"ok": True}),
            patch.object(settings_mixin.oauth_server, "handle_active_steam_user", new_callable=AsyncMock, return_value={"ok": True}),
            patch.object(settings_mixin.decky, "emit", new_callable=AsyncMock),
        ):
            res_p = await self.p.get_profiles()
            self.assertTrue(res_p["ok"])
            self.assertNotIn("access_token", res_p["profiles"][0])
            self.assertFalse((await self.p.switch_profile("../bad"))["ok"])
            self.assertTrue((await self.p.switch_profile("p1"))["ok"])
            self.assertFalse((await self.p.remove_profile("../bad"))["ok"])
            self.assertTrue((await self.p.remove_profile("p1"))["ok"])
            # Removing last active profile resets tokens (and with storage=None)
            pm.remove_profile.return_value = {"ok": True, "active_profile_id": None}
            self.assertTrue((await self.p.remove_profile("p1"))["ok"])
            self.assertIsNone(self.p._access_token)
            self.p._storage = None
            self.assertTrue((await self.p.remove_profile("p1"))["ok"])
            self.p._storage = storage
            # Removing inactive profile skips switch
            pm.get_active_profile_id.return_value = "other"
            self.assertTrue((await self.p.remove_profile("p1"))["ok"])
            # Failure branch
            pm.remove_profile.return_value = {"ok": False, "error": "nope"}
            self.assertFalse((await self.p.remove_profile("p1"))["ok"])

            self.assertFalse((await self.p.rename_profile("../bad", "n"))["ok"])
            self.assertTrue((await self.p.rename_profile("p1", "Nick"))["ok"])
            pm.rename_profile.return_value = {"ok": False}
            self.assertFalse((await self.p.rename_profile("p1", "Nick"))["ok"])

            self.assertTrue((await self.p.get_steam_users())["ok"])
            self.assertFalse((await self.p.link_profile_to_steam_user("../bad"))["ok"])
            self.assertTrue((await self.p.link_profile_to_steam_user("p1", "7656119"))["ok"])
            self.assertTrue((await self.p.link_profile_to_steam_user("p1", "999999"))["ok"])
            pm.link_steam_user.return_value = {"ok": False}
            self.assertFalse((await self.p.link_profile_to_steam_user("p1", None))["ok"])

            self.assertFalse((await self.p.notify_active_steam_user(""))["ok"])
            self.assertTrue((await self.p.notify_active_steam_user("7656119"))["ok"])

    async def test_get_locale_branches(self) -> None:
        self.assertFalse((await self.p.get_locale("../etc/passwd"))["ok"])
        with patch.object(settings_mixin.os.path, "commonpath", return_value="/other"):
            self.assertFalse((await self.p.get_locale("en"))["ok"])
        with patch.object(settings_mixin.os.path, "isfile", return_value=False):
            self.assertEqual((await self.p.get_locale("en"))["error"], "locale_not_found")
        with (
            patch.object(settings_mixin.os.path, "isfile", return_value=True),
            patch.object(settings_mixin, "_read_locale_file", side_effect=OSError("boom")),  # -- rpc mixin forwarding seam
        ):
            self.assertEqual((await self.p.get_locale("en"))["error"], "locale_read_failed")
        with (
            patch.object(settings_mixin.os.path, "isfile", return_value=True),
            patch.object(settings_mixin, "_read_locale_file", return_value={"k": "v"}),  # -- rpc mixin forwarding seam
        ):
            res = await self.p.get_locale("en")
            self.assertTrue(res["ok"])
            self.assertEqual(res["dictionary"], {"k": "v"})
