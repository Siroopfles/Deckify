"""Comprehensive behavioral coverage tests for all 6 modules in py_modules/rpc/.

Targets 100% line and branch coverage for the RPC mixin layer (TEST-08, D-02)
via public RPC seams, error-dict validation, and RPC_SPECS parity checks.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.contracts.rpc import RPC_SPECS
from py_modules.rpc import (
    AudioRpcMixin,
    EcosystemRpcMixin,
    LibraryRpcMixin,
    PlaybackRpcMixin,
    SettingsRpcMixin,
)
from py_modules.rpc import (
    audio_mixin,
    ecosystem_mixin,
    library_mixin,
    playback_mixin,
    settings_mixin,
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
            m_clock = stack.enter_context(patch.object(audio_mixin.volume, "configure_pipewire_clock", new_callable=AsyncMock))
            m_prefs = stack.enter_context(patch.object(audio_mixin.lifecycle, "_write_spotify_client_prefs"))  # -- rpc mixin forwarding seam
            m_q = stack.enter_context(patch.object(audio_mixin.lifecycle, "_sync_spotify_client_quality_cdp", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_cf = stack.enter_context(patch.object(audio_mixin.lifecycle, "_sync_spotify_client_crossfade_cdp", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            for fn in ("start_spotify_client", "stop_spotify_client", "start_librespot", "stop_librespot"):
                stack.enter_context(patch.object(audio_mixin.lifecycle, fn, new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(self.p, "set_setting", new_callable=AsyncMock, return_value={"ok": True}))
            m_clr_prev = stack.enter_context(patch.object(audio_mixin.soundtrack, "clear_active_eq_preview_rpc", new_callable=AsyncMock))
            for fn in ("set_volume", "trigger_ducking_rpc", "get_ducking_state_rpc", "apply_equalizer_preset", "set_eq_bands_rpc", "preview_eq_bands_rpc", "clear_eq_preview_rpc", "get_audio_sinks", "set_audio_sink", "set_device_volume"):
                stack.enter_context(patch.object(audio_mixin.volume, fn, new_callable=AsyncMock, return_value={"ok": True}))
            m_ksc = stack.enter_context(patch.object(audio_mixin.lifecycle, "_kill_spotify_client", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_kl = stack.enter_context(patch.object(audio_mixin.lifecycle, "_kill_librespot", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_ksl = stack.enter_context(patch.object(audio_mixin.lifecycle, "_kill_stale_librespot"))  # -- rpc mixin forwarding seam
            m_wp = stack.enter_context(patch.object(audio_mixin.lifecycle, "_write_pid"))  # -- rpc mixin forwarding seam
            m_cp = stack.enter_context(patch.object(audio_mixin.lifecycle, "_clear_pid"))  # -- rpc mixin forwarding seam
            m_ras = stack.enter_context(patch.object(audio_mixin.volume, "refresh_audio_stream_info", new_callable=AsyncMock))
            stack.enter_context(patch.object(audio_mixin.volume, "set_pa_volume_percent", new_callable=AsyncMock, return_value=True))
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
        with patch.object(audio_mixin.common, "_save_settings") as m_save:  # -- rpc mixin forwarding seam
            audio_mixin._save_settings({"a": 1})
            m_save.assert_called_once()

    async def test_set_eq_preamp_branches(self) -> None:
        self.p._settings = "not-a-dict"
        eq_mgr = MagicMock()
        eq_mgr.is_active = True
        eq_mgr._resolve_preset_bands.return_value = [0.0] * 10
        eq_mgr._apply_pw_cli_params = AsyncMock()
        self.p._equalizer_manager = eq_mgr
        with patch.object(audio_mixin, "_save_settings") as m_save:  # -- rpc mixin forwarding seam
            res = await self.p.set_eq_preamp("manual", 3.0)
        self.assertTrue(res["ok"])
        self.assertEqual(res["eq_preamp_mode"], "manual")
        m_save.assert_called_once()
        eq_mgr._apply_pw_cli_params.assert_awaited_once()

        eq_mgr.is_active = False
        with patch.object(audio_mixin, "_save_settings"):  # -- rpc mixin forwarding seam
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
            patch.object(audio_mixin, "_save_settings"),  # -- rpc mixin forwarding seam
            patch.object(audio_mixin, "round", side_effect=OverflowError("boom"), create=True),
        ):
            self.assertFalse((await self.p.set_sink_latency_offset("global", _OverflowRound()))["ok"])

        mgr = MagicMock()
        mgr.resolve_effective_latency_offset_ms.return_value = 50
        self.p._bt_profile_manager = mgr
        self.p._settings = "bad"
        with patch.object(audio_mixin, "_save_settings"):  # -- rpc mixin forwarding seam
            res_g = await self.p.set_sink_latency_offset("global", 999)
        self.assertTrue(res_g["ok"])
        self.assertEqual(res_g["offset_ms"], 500)

        self.p._settings["sink_latency_offsets"] = "not-a-dict"
        with patch.object(audio_mixin, "_save_settings"):  # -- rpc mixin forwarding seam
            res_s = await self.p.set_sink_latency_offset("bluez_output.12", -999)
        self.assertTrue(res_s["ok"])
        self.assertEqual(res_s["offset_ms"], -500)
        # Existing dict branch
        with patch.object(audio_mixin, "_save_settings"):  # -- rpc mixin forwarding seam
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
            patch.object(ecosystem_mixin.soundtrack, "save_game_soundtrack_profile_rpc", new_callable=AsyncMock, return_value={"ok": True}),
            patch.object(ecosystem_mixin.soundtrack, "delete_game_soundtrack_profile_rpc", new_callable=AsyncMock, return_value={"ok": True}),
            patch.object(ecosystem_mixin.soundtrack, "bind_current_music_to_game_rpc", new_callable=AsyncMock, return_value={"ok": True}),
            patch.object(ecosystem_mixin.soundtrack, "handle_app_lifetime_event_rpc", new_callable=AsyncMock, return_value={"ok": True}),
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
            patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec),  # -- rpc mixin forwarding seam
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
            patch("py_modules.features.voice.engine.list_mic_sources", new_callable=AsyncMock, side_effect=RuntimeError("e")),
            patch("py_modules.features.voice.models.validate_model_id", side_effect=ValueError("bad")),
            patch("py_modules.features.voice.models.install_binary", side_effect=RuntimeError("e")),
            patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec),  # -- rpc mixin forwarding seam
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
            patch.object(ecosystem_mixin, "FlatpakInstallerService", side_effect=lambda emit_fn: (emit_fn("ev", {}), fake_fp)[1]),
            patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec),  # -- rpc mixin forwarding seam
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
        with patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec):  # -- rpc mixin forwarding seam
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
            patch.object(ecosystem_mixin, "_exec", side_effect=_inline_exec),  # -- rpc mixin forwarding seam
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


class TestPlaybackRpcMixin(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.p = _DummyPlugin()

    async def test_all_playback_rpcs(self) -> None:
        sm = MagicMock()
        sa = MagicMock()
        sa.evaluate_state = AsyncMock()
        self.p._soundtrack_manager = sm
        self.p._spectrum_analyzer = sa
        self.p._poll_play_state = "playing"

        pg = MagicMock()
        pg.get_status_dict.return_value = {"eco": False}
        self.p._power_governor = pg

        with contextlib.ExitStack() as stack:
            for fn in ("control_playback", "set_playback_speed", "auto_transfer_and_play", "seek_playback", "set_shuffle", "set_repeat", "toggle_like_track", "play_tracks", "get_devices", "transfer_playback", "pull_playback_to_deck", "quick_play_pinned", "play_ai_dj"):
                stack.enter_context(patch.object(playback_mixin.playback_controls, fn, new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(playback_mixin.playback_controls, "check_tracks_liked", new_callable=AsyncMock, return_value={"t1": True}))
            m_ann = stack.enter_context(patch.object(playback_mixin.playback_controls, "annotate_tracks_liked", new_callable=AsyncMock))
            for fn in ("get_queue", "add_to_queue", "reorder_queue_track", "remove_queue_track", "clear_queue"):
                stack.enter_context(patch.object(playback_mixin.playback_queue, fn, new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(playback_mixin.volume, "set_overlay_muted_rpc", new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch("py_modules.integrations.cdp.canvas.get_track_canvas_url", return_value={"ok": True, "canvas_url": ""}))
            stack.enter_context(patch.object(playback_mixin, "_exec", side_effect=_inline_exec))  # -- rpc mixin forwarding seam
            stack.enter_context(patch.object(playback_mixin.library_discovery, "get_track_recommendations", new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(playback_mixin.rpc_playback, "start_radio", new_callable=AsyncMock, return_value={"ok": True}))
            for fn in ("get_lyrics", "get_track_lyrics_offset", "set_track_lyrics_offset", "clear_lyrics_cache"):
                stack.enter_context(patch.object(playback_mixin.playback_lyrics, fn, new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(playback_mixin.system, "shutdown_system", new_callable=AsyncMock, return_value={"ok": True}))
            for fn in ("start_spotify_jam", "get_jam_status", "end_spotify_jam"):
                stack.enter_context(patch.object(playback_mixin.library_jam, fn, new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(playback_mixin.library_audio_features, "get_audio_features", return_value={"ok": True}))
            stack.enter_context(patch.object(playback_mixin.library_playlists, "smart_shuffle_playlist", new_callable=AsyncMock, return_value={"ok": True}))
            m_cf = stack.enter_context(patch.object(playback_mixin.playback_polling, "_maybe_trigger_local_crossfade", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            stack.enter_context(patch.object(playback_mixin.playback_polling, "_poll_playback", new_callable=AsyncMock, return_value=True))  # -- rpc mixin forwarding seam
            m_mon = stack.enter_context(patch.object(playback_mixin.lifecycle, "_monitor_process", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            m_poll = stack.enter_context(patch.object(playback_mixin.playback_polling, "_poll_api_loop", new_callable=AsyncMock))  # -- rpc mixin forwarding seam
            self.assertTrue((await self.p.control_playback("play_pause"))["ok"])
            sm.record_manual_pause.assert_called_once()
            sa.evaluate_state.assert_awaited_once()
            self.p._soundtrack_manager = None
            self.p._spectrum_analyzer = None
            self.assertTrue((await self.p.control_playback("next"))["ok"])
            self.assertTrue((await self.p.set_playback_speed(1.25))["ok"])
            self.assertTrue((await self.p._auto_transfer_and_play("tok"))["ok"])
            self.assertTrue((await self.p.seek_playback(1000))["ok"])
            self.assertTrue((await self.p.set_shuffle(True))["ok"])
            self.assertTrue((await self.p.set_repeat("track"))["ok"])
            self.assertEqual(await self.p._check_tracks_liked("tok", ["t1"]), {"t1": True})
            await self.p._annotate_tracks_liked("tok", [])
            m_ann.assert_awaited_once()
            self.assertTrue((await self.p.toggle_like_track("t1"))["ok"])
            self.assertTrue((await self.p.get_queue())["ok"])
            self.assertTrue((await self.p.add_to_queue("spotify:track:1"))["ok"])
            self.assertTrue((await self.p.reorder_queue_track(0, 1))["ok"])
            self.assertTrue((await self.p.remove_queue_track(0))["ok"])
            self.assertTrue((await self.p.clear_queue())["ok"])
            self.assertFalse(self.p.get_sleep_timer_status()["active"])
            self.assertTrue((await self.p.set_sleep_timer(5))["ok"])
            await self.p._sleep_timer_worker()
            self.assertTrue((await self.p.set_overlay_muted(True))["ok"])
            self.assertTrue((await self.p.get_track_canvas("spotify:track:1"))["ok"])
            self.p._power_governor = None
            self.assertTrue((await self.p.get_track_canvas("spotify:track:1"))["ok"])
            self.assertTrue((await self.p.get_track_recommendations("t1"))["ok"])
            self.assertTrue((await self.p.start_radio("track", "t1"))["ok"])
            self.assertTrue((await self.p.get_lyrics("t", "a"))["ok"])
            self.assertTrue((await self.p.get_track_lyrics_offset("t1"))["ok"])
            self.assertTrue((await self.p.set_track_lyrics_offset("t1", 100))["ok"])
            self.assertTrue((await self.p.clear_lyrics_cache())["ok"])
            self.assertTrue((await self.p._shutdown_system())["ok"])
            self.assertTrue((await self.p.play_tracks())["ok"])
            self.assertTrue((await self.p.get_devices())["ok"])
            self.assertTrue((await self.p.transfer_playback("d1"))["ok"])
            self.assertTrue((await self.p.pull_playback_to_deck())["ok"])
            self.assertTrue((await self.p.quick_play_pinned("uri"))["ok"])
            self.assertTrue((await self.p.play_ai_dj())["ok"])
            self.assertTrue((await self.p.start_spotify_jam())["ok"])
            self.assertTrue((await self.p.get_jam_status())["ok"])
            self.assertTrue((await self.p.end_spotify_jam())["ok"])
            self.assertTrue((await self.p.get_audio_features(["t1"]))["ok"])
            self.assertTrue((await self.p.smart_shuffle_playlist("pl1"))["ok"])
            await self.p._maybe_trigger_local_crossfade("t1", True, 1, 2)
            m_cf.assert_awaited_once()
            self.assertTrue(await self.p._poll_playback())
            await self.p._monitor_process()
            m_mon.assert_awaited_once()
            await self.p._poll_api_loop()
            m_poll.assert_awaited_once()

        # Error branches
        with (
            patch.object(playback_mixin, "_exec", side_effect=RuntimeError("boom")),  # -- rpc mixin forwarding seam
            patch.object(playback_mixin.library_playlists, "smart_shuffle_playlist", new_callable=AsyncMock, side_effect=RuntimeError("boom")),
        ):
            self.assertTrue((await self.p.get_track_canvas("u"))["fallback"])
            self.assertFalse((await self.p.get_audio_features(["t1"]))["ok"])
            self.assertFalse((await self.p.smart_shuffle_playlist("pl1"))["ok"])

    async def test_monitor_and_poll_task_lifecycle(self) -> None:
        async def _hang() -> None:
            await asyncio.Event().wait()

        with patch.object(playback_mixin, "spawn_supervised", side_effect=lambda _s, _n, _fn: asyncio.create_task(_hang())):
            self.p._start_monitor()
            self.p._start_api_poll()
            mon = self.p._monitor_task
            poll = self.p._api_poll_task
            # Already running -> no-op
            self.p._start_monitor()
            self.p._start_api_poll()
            self.assertIs(self.p._monitor_task, mon)
            self.assertIs(self.p._api_poll_task, poll)
            await self.p._stop_api_poll()
            await self.p._stop_monitor()
            # Already stopped -> no-op
            await self.p._stop_api_poll()
            await self.p._stop_monitor()


class TestLibraryRpcMixin(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.p = _DummyPlugin()

    async def test_delegated_library_rpcs(self) -> None:
        with contextlib.ExitStack() as stack:
            m_save = stack.enter_context(patch.object(library_mixin.common, "_save_settings"))  # -- rpc mixin forwarding seam
            for fn in ("get_playlists", "add_track_to_playlist", "get_playlist_folders", "manage_playlist_folder", "set_native_playlist_mix", "create_playlist", "update_playlist_details", "delete_playlist", "reorder_playlist_tracks", "remove_track_from_playlist", "scan_playlist_issues", "clean_playlist_tracks", "undo_playlist_clean"):
                stack.enter_context(patch.object(library_mixin.library_playlists, fn, new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(library_mixin.library_playlists, "sync_native_spotify_folders", new_callable=AsyncMock, return_value=[]))
            for fn in ("get_playlist_tracks", "get_artist_info", "get_artist_all_tracks"):
                stack.enter_context(patch.object(library_mixin.rpc_library, fn, new_callable=AsyncMock, return_value={"ok": True}))
            for fn in ("get_liked_tracks", "get_saved_albums", "get_album_tracks", "get_followed_artists", "get_artist_albums", "get_artist_top_tracks", "get_recently_played", "get_image"):
                stack.enter_context(patch.object(library_mixin.library_catalog, fn, new_callable=AsyncMock, return_value={"ok": True}))
            for fn in ("get_saved_episodes", "get_saved_shows", "get_show_episodes"):
                stack.enter_context(patch.object(library_mixin.library_podcasts, fn, new_callable=AsyncMock, return_value={"ok": True}))
            for fn in ("get_discovery_feed", "get_search_browse_categories", "get_browse_category_playlists", "search_spotify", "get_new_drops", "refresh_new_drops"):
                stack.enter_context(patch.object(library_mixin.library_discovery, fn, new_callable=AsyncMock, return_value={"ok": True}))
            for fn in ("get_offline_outbox_state", "clear_offline_outbox", "dismiss_failed_outbox_items"):
                stack.enter_context(patch.object(library_mixin.library_offline, fn, return_value={"ok": True}))
            for fn in ("replay_offline_mutations", "toggle_offline_download", "get_offline_status", "get_offline_downloads_list", "remove_all_offline_downloads", "set_offline_storage_path", "set_travel_mode"):
                stack.enter_context(patch.object(library_mixin.library_offline, fn, new_callable=AsyncMock, return_value={"ok": True}))
            stack.enter_context(patch.object(library_mixin.library_offline, "_get_offline_storage_path", return_value="/tmp"))  # -- rpc mixin forwarding seam
            stack.enter_context(patch.object(library_mixin.library_offline, "_get_offline_min_free_gb", return_value=2.0))  # -- rpc mixin forwarding seam
            stack.enter_context(patch.object(library_mixin.library_offline, "_is_cdp_not_ready_error", return_value=True))  # -- rpc mixin forwarding seam
            library_mixin._save_settings({"x": 1})
            m_save.assert_called_once()
            self.assertTrue((await self.p.get_playlists())["ok"])
            self.assertTrue((await self.p.get_playlist_tracks("p1"))["ok"])
            self.assertTrue((await self.p.add_track_to_playlist("p1", "u"))["ok"])
            self.assertEqual(await self.p._sync_native_spotify_folders(), [])
            self.assertTrue((await self.p.get_playlist_folders())["ok"])
            self.assertTrue((await self.p.manage_playlist_folder("add"))["ok"])
            self.assertTrue((await self.p.set_native_playlist_mix("p1"))["ok"])
            self.assertTrue((await self.p.create_playlist("n"))["ok"])
            self.assertTrue((await self.p.update_playlist_details("p1", "n"))["ok"])
            self.assertTrue((await self.p.delete_playlist("p1"))["ok"])
            self.assertTrue((await self.p.reorder_playlist_tracks("p1", 0, 1))["ok"])
            self.assertTrue((await self.p.remove_track_from_playlist("p1", "u"))["ok"])
            self.assertTrue((await self.p.get_liked_tracks())["ok"])
            self.assertTrue((await self.p.get_saved_episodes())["ok"])
            self.assertTrue((await self.p.get_saved_shows())["ok"])
            self.assertTrue((await self.p.get_show_episodes("s1"))["ok"])
            self.assertTrue((await self.p.get_saved_albums())["ok"])
            self.assertTrue((await self.p.get_album_tracks("a1"))["ok"])
            self.assertTrue((await self.p.get_followed_artists())["ok"])
            self.assertTrue((await self.p.get_artist_albums("a1"))["ok"])
            self.assertTrue((await self.p.get_artist_top_tracks("a1"))["ok"])
            self.assertTrue((await self.p.get_artist_info("a1"))["ok"])
            self.assertTrue((await self.p.get_artist_all_tracks("a1"))["ok"])
            self.assertTrue((await self.p.get_recently_played())["ok"])
            self.assertTrue((await self.p.get_discovery_feed())["ok"])
            self.assertTrue((await self.p.get_search_browse_categories())["ok"])
            self.assertTrue((await self.p.get_browse_category_playlists("c1"))["ok"])
            self.assertTrue((await self.p.search_spotify("q"))["ok"])
            self.assertTrue((await self.p.get_offline_outbox_state())["ok"])
            self.assertTrue((await self.p.replay_offline_mutations())["ok"])
            self.assertTrue((await self.p.clear_offline_outbox())["ok"])
            self.assertTrue((await self.p.dismiss_failed_outbox_items())["ok"])
            self.assertTrue((await self.p.get_image("https://i.scdn.co/a"))["ok"])
            self.assertEqual(self.p._get_offline_storage_path(), "/tmp")
            self.assertEqual(self.p._get_offline_min_free_gb(), 2.0)
            self.assertTrue(self.p._is_cdp_not_ready_error({}))
            self.assertTrue((await self.p.toggle_offline_download("u"))["ok"])
            self.assertTrue((await self.p._get_offline_status())["ok"])
            self.assertTrue((await self.p.get_offline_downloads_list())["ok"])
            self.assertTrue((await self.p.remove_all_offline_downloads())["ok"])
            self.assertTrue((await self.p.set_offline_storage_path("/tmp"))["ok"])
            self.assertTrue((await self.p.set_travel_mode(True))["ok"])
            self.assertTrue((await self.p.scan_playlist_issues("p1"))["ok"])
            self.assertTrue((await self.p.clean_playlist_tracks("p1", []))["ok"])
            self.assertTrue((await self.p.undo_playlist_clean("u1"))["ok"])
            self.assertTrue((await self.p.get_new_drops())["ok"])
            self.assertTrue((await self.p.refresh_new_drops())["ok"])

        with (
            patch.object(library_mixin.library_playlists, "scan_playlist_issues", new_callable=AsyncMock, side_effect=RuntimeError("e")),
            patch.object(library_mixin.library_playlists, "clean_playlist_tracks", new_callable=AsyncMock, side_effect=RuntimeError("e")),
            patch.object(library_mixin.library_playlists, "undo_playlist_clean", new_callable=AsyncMock, side_effect=RuntimeError("e")),
            patch.object(library_mixin.library_discovery, "get_new_drops", new_callable=AsyncMock, side_effect=RuntimeError("e")),
            patch.object(library_mixin.library_discovery, "refresh_new_drops", new_callable=AsyncMock, side_effect=RuntimeError("e")),
        ):
            self.assertFalse((await self.p.scan_playlist_issues("p1"))["ok"])
            self.assertFalse((await self.p.clean_playlist_tracks("p1", []))["ok"])
            self.assertFalse((await self.p.undo_playlist_clean("u1"))["ok"])
            self.assertFalse((await self.p.get_new_drops())["ok"])
            self.assertFalse((await self.p.refresh_new_drops())["ok"])

    async def test_local_music_rpcs_full_branches(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            song = Path(td) / "track.flac"
            song.write_bytes(b"fake")

            fake_scanner = MagicMock()
            fake_scanner.scan.return_value = {"added": 1}
            fake_scanner.get_configured_roots.return_value = [{"path": td}]

            fake_storage = MagicMock()
            fake_storage.list_local_tracks.return_value = [
                {"path": str(song), "artist": "Art", "album": "Alb", "year": 2024, "cover_key": "abc"},
                {"path": str(Path(td) / "other.mp3"), "artist": "Art", "album": "Alb", "cover_key": ""},
            ]
            self.p._storage = fake_storage
            self.p._ctx = SimpleNamespace(services={})

            fake_player = MagicMock()
            fake_player.play_file = AsyncMock(return_value={"ok": True})
            fake_player.pause = AsyncMock(return_value={"ok": True})
            fake_player.resume = AsyncMock(return_value={"ok": True})
            fake_player.stop = AsyncMock(return_value={"ok": True})
            fake_player.next_track = AsyncMock(return_value={"ok": True})
            fake_player.previous_track = AsyncMock(return_value={"ok": True})
            fake_player.seek = AsyncMock(return_value={"ok": True})
            fake_player.play_next.return_value = {"ok": True}

            with (
                patch.object(library_mixin, "LocalMusicScanner", return_value=fake_scanner),
                patch.object(library_mixin, "LocalPlayerManager", return_value=fake_player),
                patch.object(library_mixin, "_exec", side_effect=_inline_exec),  # -- rpc mixin forwarding seam
                patch.object(library_mixin, "resolve_allowed_user_dir", return_value=Path(td)),
                patch.object(library_mixin, "_save_settings"),  # -- rpc mixin forwarding seam
            ):
                self.assertTrue((await self.p.scan_local_music(True))["ok"])
                # Second call reuses existing scanner
                lib = await self.p.get_local_library("invalid_mode", "a")
                self.assertEqual(lib["group_by"], "all")
                self.assertEqual(len(lib["artists"]), 1)

                # Non-list raw_tracks branch and storage=None branch
                fake_storage.list_local_tracks.return_value = None
                self.assertEqual((await self.p.get_local_library("tracks"))["tracks"], [])
                self.p._storage = None
                self.assertEqual((await self.p.get_local_library("tracks"))["tracks"], [])
                self.p._storage = fake_storage

                # First _get_local_player with ctx=None
                self.p._local_player = None
                self.p._ctx = None
                self.assertTrue((await self.p.play_local_track(str(song)))["ok"])
                self.p._ctx = SimpleNamespace(services={})
                self.p._local_player = None

                # play_local_track validation & happy path
                self.assertFalse((await self.p.play_local_track(""))["ok"])
                self.assertFalse((await self.p.play_local_track("bad\x00path"))["ok"])
                self.assertTrue((await self.p.play_local_track(str(song), [str(song), ""]))["ok"])

                # control_local_playback all actions
                for act in ("pause", "resume", "stop", "next", "previous"):
                    self.assertTrue((await self.p.control_local_playback(act))["ok"])
                self.assertFalse((await self.p.control_local_playback("seek", None))["ok"])
                self.assertFalse((await self.p.control_local_playback("seek", True))["ok"])
                self.assertTrue((await self.p.control_local_playback("seek", 5000))["ok"])
                self.assertFalse((await self.p.control_local_playback("bogus"))["ok"])

                # queue_local_track_next
                self.assertFalse((await self.p.queue_local_track_next(""))["ok"])
                self.assertTrue((await self.p.queue_local_track_next(str(song)))["ok"])

                # add/remove local music folder
                self.assertFalse((await self.p.add_local_music_folder(""))["ok"])
                self.assertFalse((await self.p.add_local_music_folder("a\x07b"))["ok"])
                self.assertTrue((await self.p.add_local_music_folder(td))["ok"])
                # Duplicate folder branch
                self.assertTrue((await self.p.add_local_music_folder(td))["ok"])
                self.assertFalse((await self.p.remove_local_music_folder(""))["ok"])
                self.assertTrue((await self.p.remove_local_music_folder(td))["ok"])

                # add_local_music_folder ValueError branch
                with patch.object(library_mixin, "resolve_allowed_user_dir", side_effect=ValueError("denied")):
                    self.assertFalse((await self.p.add_local_music_folder("/etc"))["ok"])

                # refresh_local_track_metadata branches
                self.assertFalse((await self.p.refresh_local_track_metadata(""))["ok"])
                self.assertFalse((await self.p.refresh_local_track_metadata("/outside/file.mp3"))["ok"])
                self.assertFalse((await self.p.refresh_local_track_metadata(str(Path(td) / "missing.mp3")))["ok"])

                meta = SimpleNamespace(
                    title="T", artist="A", album="Al", album_artist="AA",
                    track_number=1, year=2024, duration_ms=1000, format="flac",
                    cover_bytes=None, cover_mime=None,
                )
                fake_storage.list_local_tracks.return_value = [
                    {"path": str(Path(td) / "other.mp3"), "cover_key": "skip"},
                    {"path": str(song), "cover_key": ""},
                ]
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch("py_modules.features.local_music.metadata.find_folder_cover", return_value=None),
                ):
                    res_empty = await self.p.refresh_local_track_metadata(str(song))
                self.assertTrue(res_empty["ok"])
                fake_storage.list_local_tracks.return_value = [
                    {"path": str(Path(td) / "other.mp3"), "cover_key": "skip"},
                ]
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch("py_modules.features.local_music.metadata.find_folder_cover", return_value=(b"img", "image/jpeg")),
                    patch("py_modules.integrations.images.proxy.store_local_cover", return_value=""),
                ):
                    res_none_digest = await self.p.refresh_local_track_metadata(str(song))
                self.assertTrue(res_none_digest["ok"])
                fake_storage.list_local_tracks.return_value = [{"path": str(song), "cover_key": "existing_k"}]
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch("py_modules.features.local_music.metadata.find_folder_cover", return_value=(b"img", "image/jpeg")),
                    patch("py_modules.integrations.images.proxy.store_local_cover", return_value="new_digest"),
                ):
                    res = await self.p.refresh_local_track_metadata(str(song))
                self.assertTrue(res["ok"])
                self.assertEqual(res["track"]["cover_key"], "new_digest")

                # parse_audio_metadata returns None / raises / storage raises / folder cover raises / store_local_cover raises
                fake_storage.list_local_tracks.side_effect = RuntimeError("db err")
                with patch.object(library_mixin, "parse_audio_metadata", side_effect=RuntimeError("parse")):
                    self.assertFalse((await self.p.refresh_local_track_metadata(str(song)))["ok"])
                with patch.object(library_mixin, "parse_audio_metadata", return_value=None):
                    self.assertFalse((await self.p.refresh_local_track_metadata(str(song)))["ok"])
                self.p._storage = None
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch("py_modules.features.local_music.metadata.find_folder_cover", side_effect=OSError("no")),
                ):
                    self.assertTrue((await self.p.refresh_local_track_metadata(str(song)))["ok"])
                meta.cover_bytes = b"img"
                meta.cover_mime = "image/png"
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch("py_modules.integrations.images.proxy.store_local_cover", side_effect=ValueError("bad")),
                ):
                    self.assertTrue((await self.p.refresh_local_track_metadata(str(song)))["ok"])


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
