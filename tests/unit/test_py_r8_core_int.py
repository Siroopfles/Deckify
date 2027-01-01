"""Unit tests targeting remaining uncovered lines/branches in core and integrations (r8)."""

from __future__ import annotations

import asyncio
import json
import os
import sqlite3
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import deprecation, lifecycle_orchestrator, settings_rpc_groups
from py_modules.core.db import SqliteDatabase
from py_modules.integrations.images import proxy as image_proxy
from py_modules.integrations.mpris import service as mpris_service
from py_modules.integrations.mpris.worker_manager import MprisBridge
from py_modules.integrations.spotify import client as spotify_client
from py_modules.integrations.spotify import lyrics_client
from py_modules.integrations.steam.input_watch import ControllerInputWatcher


def _make_resp(payload: object, status: int = 200) -> MagicMock:
    raw = json.dumps(payload).encode("utf-8")
    resp = MagicMock()
    resp.status = status
    resp.read.return_value = raw
    resp.__enter__.return_value = resp
    resp.__exit__.return_value = False
    return resp


class TestSettingsRpcGroups:
    """Cover remaining normalizer and safe-mode diagnostic paths in settings_rpc_groups."""

    def test_local_music_dirs_empty_list(self) -> None:
        val, err = settings_rpc_groups._normalize_collection_setting(SimpleNamespace(), "local_music_dirs", [])
        assert err is None
        assert val == []

    def test_spotify_folder_tree_valid_list_of_dicts(self) -> None:
        tree = [{"id": "f1", "name": "Rock", "playlist_ids": ["abc"]}]
        val, err = settings_rpc_groups._normalize_collection_setting(SimpleNamespace(), "spotify_folder_tree", tree)
        assert err is None
        assert val == tree

    def test_soundtrack_default_playlist_valid_uri(self) -> None:
        uri = "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"
        val, err = settings_rpc_groups._normalize_string_and_path_setting("soundtrack_default_playlist", uri)
        assert err is None
        assert val == uri

    def test_voice_search_mic_source_valid(self) -> None:
        val, err = settings_rpc_groups._normalize_string_and_path_setting("voice_search_mic_source", "default_mic")
        assert err is None
        assert val == "default_mic"

    def test_ha_webhook_url_empty_returns_empty(self) -> None:
        val, err = settings_rpc_groups._normalize_string_and_path_setting("ha_webhook_url", "   ")
        assert err is None
        assert val == ""

    def test_ha_mqtt_host_valid_hostname(self) -> None:
        val, err = settings_rpc_groups._normalize_string_and_path_setting("ha_mqtt_host", "mqtt.local")
        assert err is None
        assert val == "mqtt.local"

    @pytest.mark.asyncio
    async def test_run_safe_mode_diagnostics_returns_result(self) -> None:
        expected = {"ok": True, "checks": []}

        async def _fake_exec(fn):
            return fn()

        with (
            patch.object(settings_rpc_groups, "_exec", _fake_exec),  # -- seam
            patch.object(settings_rpc_groups.safe_mode, "run_diagnostics", return_value=expected),
        ):
            res = await settings_rpc_groups.run_safe_mode_diagnostics(SimpleNamespace())
        assert res == expected


class TestCoreDb:
    """Cover relative db_path with empty dirname in SqliteDatabase."""

    def test_connect_and_verify_without_parent_dir(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.chdir(tmp_path)
        mgr = SqliteDatabase(str(tmp_path / "relative_only.db"))
        mgr._db_path = "relative_only.db"
        conn = mgr.connect_and_verify()
        try:
            assert isinstance(conn, sqlite3.Connection)
            assert (tmp_path / "relative_only.db").is_file()
        finally:
            conn.close()


class TestCoreDeprecation:
    """Cover warn_once when target_logger is None."""

    def test_warn_once_with_none_logger_skips_emission(self) -> None:
        registry = deprecation.DeprecationRegistry(logger=None)
        emitted = registry.warn_once(
            category="settings",
            key="old_key",
            replacement="new_key",
            remove_in="2.0",
        )
        assert emitted is True
        summary = registry.get_summary()
        assert summary["unique_count"] == 1
        assert summary["total_count"] == 1


class TestLifecycleOrchestrator:
    """Cover _watchdog_tick keeping dock switcher active for sink-loss/BT even when auto-switch is False (AUDIO-06)."""

    @pytest.mark.asyncio
    async def test_watchdog_tick_skips_disabled_dock_switcher(self) -> None:
        dock_sw = MagicMock()
        dock_sw._monitor_task = MagicMock()
        dock_sw._monitor_task.done.return_value = True
        plugin = SimpleNamespace(
            _dock_switcher=dock_sw,
            _settings={"dock_auto_switch_enabled": False},
            _suspend_monitor=None,
            _event_server=None,
        )
        attempts = {"dock": 0, "suspend": 0, "event_server": 0}
        await lifecycle_orchestrator._watchdog_tick(plugin, SimpleNamespace(logger=MagicMock()), attempts)
        dock_sw.start.assert_called_once()


class TestMprisWorkerManager:
    """Cover remaining fall-through branches in MprisBridge."""

    @staticmethod
    def _make_bridge(fader: object | None = None) -> tuple[MprisBridge, SimpleNamespace]:
        plugin = SimpleNamespace(
            _settings={"mpris_enabled": True},
            _volume_fader=fader,
            _poll_volume=50,
            set_volume=AsyncMock(),
        )
        return MprisBridge(plugin), plugin

    @pytest.mark.asyncio
    async def test_on_settings_changed_ignores_unrelated_key(self) -> None:
        bridge, _ = self._make_bridge()
        bridge.start = AsyncMock()  # type: ignore[method-assign]
        bridge.stop = AsyncMock()  # type: ignore[method-assign]
        await bridge.on_settings_changed("unrelated_setting", True)
        bridge.start.assert_not_awaited()
        bridge.stop.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_handle_dbus_command_unknown_method_is_noop(self) -> None:
        bridge, plugin = self._make_bridge()
        await bridge.handle_dbus_command({"type": "method", "method": "NonExistent"})
        plugin.set_volume.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_handle_dbus_command_unknown_type_is_noop(self) -> None:
        bridge, plugin = self._make_bridge()
        await bridge.handle_dbus_command({"type": "signal"})
        plugin.set_volume.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_handle_dbus_command_volume_when_fader_not_ducked(self) -> None:
        fader = SimpleNamespace(_sleep_locked=False, is_ducked=False, fade_to=AsyncMock())
        bridge, plugin = self._make_bridge(fader=fader)
        await bridge.handle_dbus_command({"type": "set_property", "property": "Volume", "value": 0.42})
        assert plugin._poll_volume == 42
        plugin.set_volume.assert_awaited_once_with(42)
        fader.fade_to.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_handle_dbus_command_unknown_property_is_noop(self) -> None:
        bridge, plugin = self._make_bridge()
        await bridge.handle_dbus_command({"type": "set_property", "property": "Rate", "value": 1.0})
        plugin.set_volume.assert_not_awaited()


class TestLyricsClient:
    """Cover empty/blank provider responses and provider_offset > 3 in lyrics_client."""

    def test_fetch_musixmatch_empty_list_returns_none(self) -> None:
        with patch.object(spotify_client, "_urlopen_no_redirect", return_value=_make_resp([])):  # -- seam
            result = lyrics_client._impl__fetch_musixmatch_lyrics("Song", "Artist")
        assert result is None

    def test_fetch_plain_lyrics_blank_returns_none(self) -> None:
        payload = {"lyrics": "   \n  "}
        with patch.object(spotify_client, "_urlopen_no_redirect", return_value=_make_resp(payload)):  # -- seam
            result = lyrics_client._impl__fetch_plain_lyrics_fallback("Song", "Artist")
        assert result is None

    def test_fetch_lyrics_sync_skips_musixmatch_when_offset_gt_3(self) -> None:
        with (
            patch.object(spotify_client, "_fetch_musixmatch_lyrics") as mock_mm,  # -- seam
            patch.object(
                spotify_client,
                "_fetch_plain_lyrics_fallback",  # -- seam
                return_value={"syncedLyrics": None, "plainLyrics": "hello world"},
            ) as mock_ovh,
            patch.object(lyrics_client, "_put_cached_lyrics"),  # -- seam
        ):
            res = lyrics_client._fetch_lyrics_sync(
                "Track",
                "Artist",
                duration_sec=180,
                provider_offset=4,
                track_id="tid-r8-skip-mm",
                force_refresh=True,
            )
        mock_mm.assert_not_called()
        mock_ovh.assert_called_once()
        assert res["ok"] is True
        assert res["source"] == "Lyrics.ovh"


class TestSpotifyClient:
    """Cover inflight identity mismatch on cleanup and orphan playlist token."""

    def test_spotify_api_request_skips_del_when_inflight_replaced(self) -> None:
        endpoint = "me/playlists"
        token = "tok-r8-inflight"
        cache_key = spotify_client._make_get_cache_key(endpoint, token, None)

        def _fake_urlopen(req, timeout=10):
            with spotify_client._API_CACHE_LOCK:
                spotify_client._INFLIGHT_GETS[cache_key] = {"sentinel": True}
            return _make_resp({"items": []})

        spotify_client._INFLIGHT_GETS.pop(cache_key, None)
        spotify_client._GET_CACHE.pop(cache_key, None)
        try:
            with (
                patch.object(spotify_client, "_pace_outgoing_request", return_value=True),  # -- seam
                patch.object(spotify_client, "_urlopen_no_redirect", side_effect=_fake_urlopen),  # -- seam
            ):
                result = spotify_client._spotify_api_request(endpoint, token, method="GET")
            assert result == {"items": []}
            assert spotify_client._INFLIGHT_GETS.get(cache_key) == {"sentinel": True}
        finally:
            spotify_client._INFLIGHT_GETS.pop(cache_key, None)
            spotify_client._GET_CACHE.pop(cache_key, None)

    def test_parse_spotify_rootlist_folders_ignores_orphan_playlist(self) -> None:
        raw = b"spotify:playlist:1234567890123456789012"
        assert spotify_client._parse_spotify_rootlist_folders(raw) == []


class TestImageProxy:
    """Cover LRU cache cleanup continuing past first deleted file."""

    def test_clean_image_cache_lru_deletes_multiple_files(
        self,
        tmp_path: Path,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        f1 = tmp_path / "a.jpg"
        f2 = tmp_path / "b.jpg"
        f3 = tmp_path / "c.jpg"
        f1.write_bytes(b"a" * 50)
        f2.write_bytes(b"b" * 50)
        f3.write_bytes(b"c" * 60)
        os.utime(f1, (1000, 1000))
        os.utime(f2, (2000, 2000))
        os.utime(f3, (3000, 3000))
        monkeypatch.setattr(image_proxy, "IMAGE_CACHE_DIR", str(tmp_path))
        monkeypatch.setattr(image_proxy, "MAX_IMAGE_CACHE_BYTES", 100)
        with patch.object(image_proxy, "get_active_storage", return_value=None):
            image_proxy._clean_image_cache_lru(storage=None)
        assert not f1.exists()
        assert not f2.exists()
        assert f3.exists()


class TestMprisService:
    """Cover unknown member on org.freedesktop.DBus.Peer falling through."""

    @pytest.mark.asyncio
    async def test_handle_method_call_unknown_peer_member_falls_through(self) -> None:
        session = mpris_service.MprisDbusSession(MagicMock(), MagicMock())
        session._send_reply = AsyncMock()  # type: ignore[method-assign]
        session._send_error = AsyncMock()  # type: ignore[method-assign]
        msg = {
            "serial": 1,
            "flags": 0,
            "fields": {
                mpris_service.HDR_SENDER: ":1.1",
                mpris_service.HDR_PATH: mpris_service.MPRIS_OBJECT_PATH,
                mpris_service.HDR_INTERFACE: mpris_service.DBUS_PEER_IFACE,
                mpris_service.HDR_MEMBER: "UnknownPeerMember",
            },
            "args": [],
        }
        await session._handle_method_call(msg)
        session._send_reply.assert_not_awaited()
        session._send_error.assert_awaited_once()


class TestSteamInputWatch:
    """Cover _rescan_loop exiting cleanly when _running flips False during discover_devices."""

    @pytest.mark.asyncio
    async def test_rescan_loop_skips_apply_when_stopped_mid_discover(self) -> None:
        watcher = ControllerInputWatcher(on_button_event=lambda *_args: None)
        watcher._running = True
        apply_mock = MagicMock()
        watcher._apply_discovered_devices = apply_mock  # type: ignore[method-assign]

        def _discover_and_stop():
            watcher._running = False
            return ["/dev/input/event0"]

        watcher.discover_devices = _discover_and_stop  # type: ignore[method-assign]

        async def _instant_sleep(_seconds: float) -> None:
            return None

        with patch.object(asyncio, "sleep", side_effect=_instant_sleep):
            await watcher._rescan_loop()

        apply_mock.assert_not_called()
