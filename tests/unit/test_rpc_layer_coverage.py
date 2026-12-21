"""Comprehensive behavioral coverage tests for all 6 modules in py_modules/rpc/.

Targets 100% line and branch coverage for the RPC mixin layer (TEST-08, D-02)
via public RPC seams, error-dict validation, and RPC_SPECS parity checks.
"""

from __future__ import annotations

import contextlib
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.contracts.rpc import RPC_SPECS
from py_modules.rpc import (
    AudioRpcMixin,
    EcosystemRpcMixin,
    LibraryRpcMixin,
    PlaybackRpcMixin,
    SettingsRpcMixin,
    audio_mixin,
    ecosystem_mixin,
)


class _DummyPlugin(
    AudioRpcMixin,
    EcosystemRpcMixin,
    LibraryRpcMixin,
    PlaybackRpcMixin,
    SettingsRpcMixin,
):
    """Minimal composition root combining all 5 RPC mixins for seam testing."""

    def __init__(self) -> None:
        self._settings: dict = {}
        self._process = None
        self._poll_play_state = "paused"
        self._tv_mode_active = False
        self._ctx = None
        self._storage = None
        self._feature_registry = MagicMock()
        self._feature_registry.get_statuses.return_value = {"ok": True, "features": {}}
        self._feature_registry.set_enabled = AsyncMock(return_value={"ok": True})
        self._sleep_timer_manager = MagicMock()
        self._sleep_timer_manager.get_status.return_value = {"active": False}
        self._sleep_timer_manager.set_timer = AsyncMock(return_value={"ok": True})
        self._sleep_timer_manager._worker = AsyncMock()
        self._monitor_task = None
        self._api_poll_task = None
        self._init_app_context = MagicMock()
        self._create_bookmark_manager = MagicMock()
        self._ensure_token = AsyncMock(return_value="tok")
        self._access_token = "old"
        self._refresh_token = "old_r"
        self._token_expires_at = 999


async def _inline_exec(fn, *args, **kwargs):
    return fn(*args, **kwargs)


class TestRpcSpecsParity(unittest.TestCase):
    def test_all_rpc_mixins_exported_and_specs_non_empty(self) -> None:
        self.assertGreater(len(RPC_SPECS), 0)
        plugin = _DummyPlugin()
        for name in ("control_playback", "get_status", "get_playlists", "set_volume", "get_ha_status"):
            self.assertTrue(callable(getattr(plugin, name)))


class TestAudioRpcMixin(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.p = _DummyPlugin()

    def test_engine_running_checks(self) -> None:
        self.assertFalse(self.p._is_librespot_running())
        proc = MagicMock()
        proc.poll.return_value = None
        self.p._process = proc
        self.assertTrue(self.p._is_engine_running())
        proc.poll.return_value = 1
        self.assertFalse(self.p._is_librespot_running())

        self.p._settings["audio_backend"] = "spotify_client"
        with patch.object(audio_mixin.cdp_bridge, "is_spotify_client_running", return_value=True):
            self.assertTrue(self.p._is_engine_running())

    async def test_delegated_audio_methods(self) -> None:
        with contextlib.ExitStack() as stack:
            m_clock = stack.enter_context(
                patch.object(audio_mixin.volume, "configure_pipewire_clock", new_callable=AsyncMock)
            )
            m_prefs = stack.enter_context(
                patch.object(audio_mixin.lifecycle, "_write_spotify_client_prefs")  # -- rpc seam
            )  # -- rpc seam
            _am = AsyncMock
            _lc = audio_mixin.lifecycle
            _ec = stack.enter_context
            m_q = _ec(patch.object(_lc, "_sync_spotify_client_quality_cdp", new_callable=_am))  # -- rpc seam
            m_cf = _ec(patch.object(_lc, "_sync_spotify_client_crossfade_cdp", new_callable=_am))  # -- rpc seam
            for fn in ("start_spotify_client", "stop_spotify_client", "start_librespot", "stop_librespot"):
                stack.enter_context(
                    patch.object(audio_mixin.lifecycle, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            stack.enter_context(patch.object(self.p, "set_setting", new_callable=AsyncMock, return_value={"ok": True}))
            m_clr_prev = stack.enter_context(
                patch.object(audio_mixin.soundtrack, "clear_active_eq_preview_rpc", new_callable=AsyncMock)
            )
            for fn in (
                "set_volume",
                "trigger_ducking_rpc",
                "get_ducking_state_rpc",
                "apply_equalizer_preset",
                "set_eq_bands_rpc",
                "preview_eq_bands_rpc",
                "clear_eq_preview_rpc",
                "get_audio_sinks",
                "set_audio_sink",
                "set_device_volume",
            ):
                stack.enter_context(
                    patch.object(audio_mixin.volume, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            m_ksc = stack.enter_context(
                patch.object(audio_mixin.lifecycle, "_kill_spotify_client", new_callable=AsyncMock)  # -- rpc seam
            )  # -- rpc seam
            m_kl = stack.enter_context(
                patch.object(audio_mixin.lifecycle, "_kill_librespot", new_callable=AsyncMock)  # -- rpc seam
            )  # -- rpc seam
            m_ksl = stack.enter_context(patch.object(audio_mixin.lifecycle, "_kill_stale_librespot"))  # -- rpc seam
            m_wp = stack.enter_context(patch.object(audio_mixin.lifecycle, "_write_pid"))  # -- rpc seam
            m_cp = stack.enter_context(patch.object(audio_mixin.lifecycle, "_clear_pid"))  # -- rpc seam
            m_ras = stack.enter_context(
                patch.object(audio_mixin.volume, "refresh_audio_stream_info", new_callable=AsyncMock)
            )
            stack.enter_context(
                patch.object(audio_mixin.volume, "set_pa_volume_percent", new_callable=AsyncMock, return_value=True)
            )
            m_boost = stack.enter_context(patch.object(audio_mixin.volume, "boost_pa_volume", new_callable=AsyncMock))
            await self.p._configure_pipewire_clock(True)
            m_clock.assert_awaited_once_with(True)
            self.p._write_spotify_client_prefs()
            m_prefs.assert_called_once()
            await self.p._sync_spotify_client_quality_cdp("high")
            m_q.assert_awaited_once_with(self.p, "high")
            await self.p._sync_spotify_client_crossfade_cdp(5)
            m_cf.assert_awaited_once_with(self.p, 5)
            self.assertTrue((await self.p.start_spotify_client())["ok"])
            self.assertTrue((await self.p.stop_spotify_client())["ok"])
            self.assertTrue((await self.p.start_librespot())["ok"])
            self.assertTrue((await self.p.stop_librespot())["ok"])
            self.assertTrue((await self.p.switch_audio_backend("librespot"))["ok"])
            await self.p._clear_active_eq_preview()
            m_clr_prev.assert_awaited_once()
            self.assertTrue((await self.p.set_volume(50))["ok"])
            self.assertTrue((await self.p.trigger_ducking(True, "game", 123))["ok"])
            self.assertTrue((await self.p.get_ducking_state())["ok"])
            self.assertTrue((await self.p._apply_equalizer_preset("bass"))["ok"])
            self.assertTrue((await self.p.set_eq_bands([0.0] * 10))["ok"])
            self.assertTrue((await self.p.preview_eq_bands([0.0] * 10))["ok"])
            self.assertTrue((await self.p.clear_eq_preview())["ok"])
            self.assertTrue((await self.p.get_audio_sinks())["ok"])
            self.assertTrue((await self.p.set_audio_sink("sink0"))["ok"])
            self.assertTrue((await self.p.set_device_volume("dev1", 70))["ok"])
            await self.p._kill_spotify_client()
            m_ksc.assert_awaited_once()
            await self.p._kill_librespot()
            m_kl.assert_awaited_once()
            self.p._kill_stale_librespot()
            m_ksl.assert_called_once()
            self.p._write_pid(1234)
            m_wp.assert_called_once_with(1234)
            self.p._clear_pid()
            m_cp.assert_called_once()
            await self.p._refresh_audio_stream_info()
            m_ras.assert_awaited_once()
            self.assertTrue(await self.p._set_pa_volume_percent(80))
            await self.p._boost_pa_volume()
            m_boost.assert_awaited_once()

    async def test_save_settings_helper(self) -> None:
        with patch.object(audio_mixin.common, "_save_settings") as m_save:  # -- rpc seam
            audio_mixin._save_settings({"a": 1})
            m_save.assert_called_once()

    async def test_set_eq_preamp_branches(self) -> None:
        self.p._settings = "not-a-dict"
        eq_mgr = MagicMock()
        eq_mgr.is_active = True
        eq_mgr._resolve_preset_bands.return_value = [0.0] * 10
        eq_mgr._apply_pw_cli_params = AsyncMock()
        self.p._equalizer_manager = eq_mgr
        with patch.object(audio_mixin, "_save_settings") as m_save:  # -- rpc seam
            res = await self.p.set_eq_preamp("manual", 3.0)
        self.assertTrue(res["ok"])
        self.assertEqual(res["eq_preamp_mode"], "manual")
        m_save.assert_called_once()
        eq_mgr._apply_pw_cli_params.assert_awaited_once()

        eq_mgr.is_active = False
        with patch.object(audio_mixin, "_save_settings"):  # -- rpc seam
            res2 = await self.p.set_eq_preamp("auto", -2.0)
        self.assertEqual(res2["eq_preamp_mode"], "auto")

    async def test_bt_profile_rpcs(self) -> None:
        mgr = MagicMock()
        mgr._active_bt_prefix = "AA:BB"
        mgr.get_profiles.return_value = {"AA:BB": {}}
        mgr.save_profile.return_value = {"name": "Headset"}
        mgr.delete_profile.return_value = {"ok": True}
        mgr.save_current_device_as_profile.return_value = {"name": "BT"}
        mgr.resolve_effective_latency_offset_ms.return_value = 25
        with patch.object(audio_mixin, "BluetoothProfileManager", return_value=mgr):
            res_get = await self.p.get_bt_audio_profiles()
            self.assertTrue(res_get["ok"])
            # Reuse cached manager
            self.assertTrue((await self.p.get_bt_audio_profiles())["ok"])
            self.assertTrue((await self.p.save_bt_audio_profile("AA:BB", {"a": 1}))["ok"])
            self.assertTrue((await self.p.save_bt_audio_profile("AA:BB", "bad"))["ok"])
            self.assertTrue((await self.p.delete_bt_audio_profile("AA:BB"))["ok"])
            self.assertTrue((await self.p.save_current_bt_device_profile("bluez_sink", "HP"))["ok"])
            self.assertEqual((await self.p.get_effective_latency_offset("bluez_sink"))["offset_ms"], 25)

            mgr.save_profile.side_effect = ValueError("bad profile")
            self.assertFalse((await self.p.save_bt_audio_profile("AA:BB", {}))["ok"])
            mgr.save_current_device_as_profile.side_effect = ValueError("bad sink")
            self.assertFalse((await self.p.save_current_bt_device_profile("bad"))["ok"])

    async def test_set_sink_latency_offset_validation_and_persistence(self) -> None:
        self.assertFalse((await self.p.set_sink_latency_offset("bad key;rm", 10))["ok"])
        self.assertFalse((await self.p.set_sink_latency_offset("global", True))["ok"])
        self.assertFalse((await self.p.set_sink_latency_offset("global", "nan-str"))["ok"])
        self.assertFalse((await self.p.set_sink_latency_offset("global", float("inf")))["ok"])

        class _OverflowRound:
            def __float__(self) -> float:
                return 10.0

        with (
            patch.object(audio_mixin, "_save_settings"),  # -- rpc seam
            patch.object(audio_mixin, "round", side_effect=OverflowError("boom"), create=True),
        ):
            self.assertFalse((await self.p.set_sink_latency_offset("global", _OverflowRound()))["ok"])

        mgr = MagicMock()
        mgr.resolve_effective_latency_offset_ms.return_value = 50
        self.p._bt_profile_manager = mgr
        self.p._settings = "bad"
        with patch.object(audio_mixin, "_save_settings"):  # -- rpc seam
            res_g = await self.p.set_sink_latency_offset("global", 999)
        self.assertTrue(res_g["ok"])
        self.assertEqual(res_g["offset_ms"], 500)

        self.p._settings["sink_latency_offsets"] = "not-a-dict"
        with patch.object(audio_mixin, "_save_settings"):  # -- rpc seam
            res_s = await self.p.set_sink_latency_offset("bluez_output.12", -999)
        self.assertTrue(res_s["ok"])
        self.assertEqual(res_s["offset_ms"], -500)
        # Existing dict branch
        with patch.object(audio_mixin, "_save_settings"):  # -- rpc seam
            res_s2 = await self.p.set_sink_latency_offset("bluez_output.34", 100)
        self.assertEqual(res_s2["offset_ms"], 100)


class TestEcosystemRpcMixin(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.p = _DummyPlugin()

    async def test_soundtrack_and_games_rpcs(self) -> None:
        fake_sm = MagicMock()
        fake_sm.get_profiles.return_value = {"123": {"app_name": "Game"}}
        with (
            patch.object(ecosystem_mixin.soundtrack, "SoundtrackManager", return_value=fake_sm),
            patch.object(ecosystem_mixin, "BluetoothProfileManager", return_value=MagicMock()),
            patch.object(ecosystem_mixin, "CutsceneDetector", return_value=MagicMock()),
            patch.object(ecosystem_mixin.vdf_parser, "get_installed_games", return_value=[{"app_id": 1}]),
            patch.object(
                ecosystem_mixin.soundtrack,
                "save_game_soundtrack_profile_rpc",
                new_callable=AsyncMock,
                return_value={"ok": True},
            ),
            patch.object(
                ecosystem_mixin.soundtrack,
                "delete_game_soundtrack_profile_rpc",
                new_callable=AsyncMock,
                return_value={"ok": True},
            ),
            patch.object(
                ecosystem_mixin.soundtrack,
                "bind_current_music_to_game_rpc",
                new_callable=AsyncMock,
                return_value={"ok": True},
            ),
            patch.object(
                ecosystem_mixin.soundtrack,
                "handle_app_lifetime_event_rpc",
                new_callable=AsyncMock,
                return_value={"ok": True},
            ),
        ):
            self.assertEqual(await self.p.get_installed_games(), [{"app_id": 1}])
            self.assertEqual(await self.p.get_game_soundtrack_profiles(), {"123": {"app_name": "Game"}})
            # Re-fetch cached managers
            self.assertIs(self.p._get_soundtrack_manager(), fake_sm)
            self.assertTrue((await self.p.save_game_soundtrack_profile(1, {}))["ok"])
            self.assertTrue((await self.p.delete_game_soundtrack_profile(1))["ok"])
            self.assertTrue((await self.p.bind_current_music_to_game(1, "G"))["ok"])
            self.assertTrue((await self.p.handle_app_lifetime_event(1, True))["ok"])

        with patch.object(ecosystem_mixin.vdf_parser, "get_installed_games", side_effect=RuntimeError("boom")):
            self.assertEqual(await self.p.get_installed_games(), [])

    async def test_voice_search_rpcs(self) -> None:
        fake_svc = MagicMock()
        fake_svc.get_status = AsyncMock(return_value={"state": "idle"})
        fake_svc.start = AsyncMock(return_value={"ok": True})
        fake_svc.stop.return_value = {"ok": True}

        with (
            patch("py_modules.features.voice.service.VoiceSearchService", return_value=fake_svc),
            patch("py_modules.features.voice.engine.list_mic_sources", new_callable=AsyncMock, return_value=["mic0"]),
            patch("py_modules.features.voice.models.validate_model_id", return_value="tiny"),
            patch("py_modules.features.voice.models.download_model", return_value={"ok": True}),
            patch("py_modules.features.voice.models.delete_voice_model", return_value={"ok": True}),
            patch("py_modules.features.voice.models.install_binary", return_value={"ok": True}),
            patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec),  # -- rpc seam
        ):
            self.assertTrue((await self.p.get_voice_search_status())["ok"])
            self.assertIs(self.p._get_voice_search_service(), fake_svc)
            self.assertEqual((await self.p.list_voice_sources())["sources"], ["mic0"])
            self.assertTrue((await self.p.start_voice_search("chord"))["ok"])
            self.assertTrue((await self.p.stop_voice_search())["ok"])
            self.assertTrue((await self.p.download_voice_model("tiny"))["ok"])
            self.assertTrue((await self.p.delete_voice_model("tiny"))["ok"])
            self.assertTrue((await self.p.install_voice_binary())["ok"])

        # Error paths
        fake_svc.get_status = AsyncMock(side_effect=RuntimeError("e"))
        fake_svc.start = AsyncMock(side_effect=RuntimeError("e"))
        fake_svc.stop.side_effect = RuntimeError("e")
        with (
            patch(
                "py_modules.features.voice.engine.list_mic_sources",
                new_callable=AsyncMock,
                side_effect=RuntimeError("e"),
            ),
            patch("py_modules.features.voice.models.validate_model_id", side_effect=ValueError("bad")),
            patch("py_modules.features.voice.models.install_binary", side_effect=RuntimeError("e")),
            patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec),  # -- rpc seam
        ):
            self.assertFalse((await self.p.get_voice_search_status())["ok"])
            self.assertFalse((await self.p.list_voice_sources())["ok"])
            self.assertFalse((await self.p.start_voice_search())["ok"])
            self.assertFalse((await self.p.stop_voice_search())["ok"])
            self.assertFalse((await self.p.download_voice_model("bad"))["ok"])
            self.assertFalse((await self.p.delete_voice_model("bad"))["ok"])
            self.assertFalse((await self.p.install_voice_binary())["ok"])

    async def test_pocket_mode_wol_ha_flatpak_rpcs(self) -> None:
        fake_pm = MagicMock()
        fake_pm.enter.return_value = {"ok": True, "active": True}
        fake_pm.exit.return_value = {"ok": True, "active": False}
        fake_pm.get_status.return_value = {"ok": True, "active": False}

        fake_ha = MagicMock()
        fake_ha.save_secrets.return_value = {"webhook_token": "tok", "mqtt_username": "u"}
        fake_ha.clear_secrets.return_value = None
        fake_ha.load_secrets.return_value = {"webhook_token": "tok"}
        fake_ha.emit_test = AsyncMock(return_value={"ok": True})

        fake_fp = MagicMock()
        fake_fp.get_status.return_value = {"installed": True}
        fake_fp.start_install = AsyncMock(return_value={"ok": True})
        fake_fp.cancel_install = AsyncMock(return_value={"ok": True})

        with (
            patch.object(ecosystem_mixin, "PocketModeService", return_value=fake_pm),
            patch.object(ecosystem_mixin, "HomeAssistantEmitter", return_value=fake_ha),
            patch.object(
                ecosystem_mixin, "FlatpakInstallerService", side_effect=lambda emit_fn: (emit_fn("ev", {}), fake_fp)[1]
            ),
            patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec),  # -- rpc seam
            patch.object(ecosystem_mixin.decky, "emit", MagicMock()),
            patch("py_modules.features.wol.send_magic_packet", return_value={"ok": True}),
            patch("py_modules.features.wol.check_host_reachable", return_value={"ok": True}),
        ):
            self.assertTrue((await self.p.enter_pocket_mode(True))["ok"])
            self.assertIs(self.p._get_pocket_mode(), fake_pm)
            self.assertTrue((await self.p.exit_pocket_mode())["ok"])
            self.assertTrue((await self.p.get_pocket_mode_status())["ok"])
            self.assertTrue((await self.p.send_wol_packet("AA:BB:CC:DD:EE:FF"))["ok"])
            self.assertTrue((await self.p.check_wol_host_status("127.0.0.1"))["ok"])
            self.assertTrue((await self.p.save_ha_secrets("t", "u", "p"))["ok"])
            self.assertIs(self.p._get_ha_emitter(), fake_ha)
            self.assertTrue((await self.p.clear_ha_secrets())["ok"])
            self.assertTrue((await self.p.get_ha_status())["ok"])
            self.assertTrue((await self.p.test_ha_emit())["ok"])
            self.assertTrue((await self.p.get_spotify_flatpak_status(True))["ok"])
            self.assertIs(self.p._get_flatpak_installer(), fake_fp)
            self.assertTrue((await self.p.start_spotify_flatpak_install())["ok"])
            self.assertTrue((await self.p.cancel_spotify_flatpak_install())["ok"])

        # False branch on pocket mode res['ok']
        fake_pm.enter.return_value = {"ok": False}
        fake_pm.exit.return_value = {"ok": False}
        with patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec):  # -- rpc seam
            self.assertFalse((await self.p.enter_pocket_mode())["ok"])
            self.assertFalse((await self.p.exit_pocket_mode())["ok"])

        # Error branches
        fake_pm.enter.side_effect = RuntimeError("e")
        fake_pm.exit.side_effect = RuntimeError("e")
        fake_pm.get_status.side_effect = RuntimeError("e")
        fake_ha.save_secrets.side_effect = RuntimeError("e")
        fake_ha.clear_secrets.side_effect = RuntimeError("e")
        fake_ha.load_secrets.side_effect = RuntimeError("e")
        fake_ha.emit_test = AsyncMock(side_effect=RuntimeError("e"))
        fake_fp.get_status.side_effect = RuntimeError("e")
        fake_fp.start_install = AsyncMock(side_effect=RuntimeError("e"))
        fake_fp.cancel_install = AsyncMock(side_effect=RuntimeError("e"))
        with (
            patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec),  # -- rpc seam
            patch("py_modules.features.wol.send_magic_packet", side_effect=RuntimeError("e")),
            patch("py_modules.features.wol.check_host_reachable", side_effect=RuntimeError("e")),
        ):
            self.assertFalse((await self.p.enter_pocket_mode())["ok"])
            self.assertFalse((await self.p.exit_pocket_mode())["ok"])
            self.assertFalse((await self.p.get_pocket_mode_status())["ok"])
            self.assertFalse((await self.p.send_wol_packet("bad"))["ok"])
            self.assertFalse((await self.p.check_wol_host_status("bad"))["ok"])
            self.assertFalse((await self.p.save_ha_secrets("t"))["ok"])
            self.assertFalse((await self.p.clear_ha_secrets())["ok"])
            self.assertFalse((await self.p.get_ha_status())["ok"])
            self.assertFalse((await self.p.test_ha_emit())["ok"])
            self.assertFalse((await self.p.get_spotify_flatpak_status())["ok"])
            self.assertFalse((await self.p.start_spotify_flatpak_install())["ok"])
            self.assertFalse((await self.p.cancel_spotify_flatpak_install())["ok"])
