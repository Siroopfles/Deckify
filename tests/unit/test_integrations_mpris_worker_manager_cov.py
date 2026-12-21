"""Focused unit tests closing line and branch coverage gaps in worker_manager.py."""

from __future__ import annotations

import asyncio
import json
import subprocess
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.integrations.mpris import worker_manager as wm


def _make_plugin(**overrides):
    defaults = {
        "_settings": {"mpris_enabled": True, "mpris_auto_proxy": True},
        "_poll_play_state": "playing",
        "_poll_duration_ms": 180000,
        "_poll_progress_ms": 10000,
        "_poll_track_id": "abc123",
        "_poll_volume": 50,
        "_shuffle_state": False,
        "_repeat_state": "off",
        "_track_meta": {"track_id": "abc123", "name": "Song", "artist": "Artist"},
        "_last_event": {},
        "_volume_fader": None,
        "control_playback": AsyncMock(),
        "seek_playback": AsyncMock(),
        "play_tracks": AsyncMock(),
        "set_volume": AsyncMock(),
        "set_shuffle": AsyncMock(),
        "set_repeat": AsyncMock(),
    }
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


class TestUriAndSocketHelpers:
    @pytest.mark.parametrize(
        "raw,expected",
        [
            ("", None),
            (None, None),
            ("https://open.spotify.com/track/AbC123?si=xyz", "spotify:track:AbC123"),
            ("https://open.spotify.com/user/someone", None),
            ("https://open.spotify.com/track/bad-id!", None),
            ("spotify:album:XYZ789", "spotify:album:XYZ789"),
            ("spotify:track:bad-id!", None),
            ("http://example.com/track/123", None),
        ],
    )
    def test_parse_spotify_open_uri(self, raw, expected):
        assert wm._parse_spotify_open_uri(raw) == expected

    @pytest.mark.parametrize(
        "addr,expected",
        [
            ("", None),
            ("tcp:host=127.0.0.1", None),
            ("unix:abstract=/tmp/x;unix:path=/run/user/1000/bus,guid=abc", "/run/user/1000/bus"),
        ],
    )
    def test_parse_unix_bus_socket(self, addr, expected):
        assert wm._parse_unix_bus_socket(addr) == expected


class TestMprisBridgeLifecycle:
    @pytest.mark.asyncio
    async def test_status_badges_and_emit_status_error(self):
        plugin = _make_plugin(_settings={"mpris_enabled": False})
        bridge = wm.MprisBridge(plugin)
        assert bridge.get_status_dict()["status"] == "disabled"

        plugin._settings["mpris_enabled"] = True
        assert bridge.get_status_dict()["status"] == "bus_unavailable"

        bridge._bus_registered = True
        assert bridge.get_status_dict()["status"] == "proxy_unavailable"

        bridge._proxy_running = True
        assert bridge.get_status_dict()["status"] == "active"

        with patch.object(wm.decky, "emit", side_effect=RuntimeError("emit failed")):
            await bridge._emit_status()

    @pytest.mark.asyncio
    async def test_start_disabled_and_already_running(self):
        plugin = _make_plugin(_settings={"mpris_enabled": False})
        bridge = wm.MprisBridge(plugin)
        with patch.object(wm.decky, "emit", new_callable=AsyncMock) as emit_mock:
            await bridge.start()
            assert bridge._running is False
            emit_mock.assert_awaited()

        bridge._settings_ok = True
        plugin._settings["mpris_enabled"] = True
        bridge._running = True
        with patch.object(wm.decky, "emit", new_callable=AsyncMock) as emit_mock:
            await bridge.start()
            emit_mock.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_terminate_async_proc_timeout_falls_back_to_kill(self):
        bridge = wm.MprisBridge(_make_plugin())
        proc = MagicMock()
        proc.stdin = MagicMock()
        proc.wait = AsyncMock(side_effect=[TimeoutError(), 0])
        await bridge._terminate_async_proc(proc, timeout=0.01)
        proc.stdin.close.assert_called_once()
        proc.terminate.assert_called_once()
        proc.kill.assert_called_once()

    @pytest.mark.asyncio
    async def test_terminate_popen_async_timeout_falls_back_to_kill(self):
        bridge = wm.MprisBridge(_make_plugin())
        proc = MagicMock()
        proc.wait = MagicMock(side_effect=[subprocess.TimeoutExpired("mpris-proxy", 0.01), 0])
        await bridge._terminate_popen_async(proc, timeout=0.01)
        proc.terminate.assert_called_once()
        proc.kill.assert_called_once()

    @pytest.mark.asyncio
    async def test_start_worker_success_failure_and_exception(self):
        plugin = _make_plugin()
        bridge = wm.MprisBridge(plugin)

        # Success handshake
        ok_proc = MagicMock()
        ok_proc.stdout = MagicMock()
        ok_proc.stdout.readline = AsyncMock(return_value=json.dumps({"ok": True}).encode() + b"\n")
        fake_task = MagicMock()
        fake_task.done.return_value = True
        with (
            patch.object(
                wm, "_build_deck_command", return_value=(["python3", "worker.py"], {"LD_LIBRARY_PATH": "/bad"})
            ),  # -- stub deck subprocess env builder
            patch("asyncio.create_subprocess_exec", new_callable=AsyncMock, return_value=ok_proc),
            patch.object(wm, "spawn_supervised", return_value=fake_task),
        ):
            await bridge._start_worker()
        assert bridge._bus_registered is True

        # Handshake returns ok: false
        bad_proc = MagicMock()
        bad_proc.stdout = MagicMock()
        bad_proc.stdout.readline = AsyncMock(return_value=b'{"ok": false}\n')
        bad_proc.wait = AsyncMock(return_value=0)
        with (
            patch.object(
                wm, "_build_deck_command", return_value=(["python3", "worker.py"], {})
            ),  # -- stub deck subprocess env builder
            patch("asyncio.create_subprocess_exec", new_callable=AsyncMock, return_value=bad_proc),
        ):
            await bridge._start_worker()
        assert bridge._bus_registered is False

        # Handshake raises timeout/json error
        err_proc = MagicMock()
        err_proc.stdout = MagicMock()
        err_proc.stdout.readline = AsyncMock(side_effect=TimeoutError())
        err_proc.wait = AsyncMock(return_value=0)
        with (
            patch.object(
                wm, "_build_deck_command", return_value=(["python3", "worker.py"], {})
            ),  # -- stub deck subprocess env builder
            patch("asyncio.create_subprocess_exec", new_callable=AsyncMock, return_value=err_proc),
        ):
            await bridge._start_worker()
        assert bridge._bus_registered is False

        # Spawn itself raises
        with (
            patch.object(
                wm, "_build_deck_command", return_value=(["python3", "worker.py"], {})
            ),  # -- stub deck subprocess env builder
            patch("asyncio.create_subprocess_exec", side_effect=OSError("no exec")),
        ):
            await bridge._start_worker()
        assert bridge._bus_registered is False

    @pytest.mark.asyncio
    async def test_read_worker_loop_dispatches_and_skips_bad_json(self):
        bridge = wm.MprisBridge(_make_plugin())
        await bridge._read_worker_loop()  # no worker_proc -> returns early

        proc = MagicMock()
        proc.stdout = MagicMock()
        proc.stdout.readline = AsyncMock(
            side_effect=[
                b"not-json\n",
                json.dumps({"type": "method", "method": "Play"}).encode() + b"\n",
                b"",
            ]
        )
        bridge._worker_proc = proc
        bridge._bus_registered = True
        bridge._running = True
        with patch.object(bridge, "handle_dbus_command", new_callable=AsyncMock) as cmd_mock:
            await bridge._read_worker_loop()
            cmd_mock.assert_awaited_once_with({"type": "method", "method": "Play"})
        assert bridge._bus_registered is False
        assert bridge._running is False

    @pytest.mark.asyncio
    async def test_start_inprocess_session_missing_socket_and_failure(self):
        bridge = wm.MprisBridge(_make_plugin())
        with patch.object(wm, "DBUS_SESSION_BUS_ADDRESS", ""):
            await bridge._start_inprocess_session()
        assert bridge._bus_registered is False

        fake_writer = MagicMock()
        with (
            patch.object(wm, "DBUS_SESSION_BUS_ADDRESS", "unix:path=/run/user/1000/bus"),
            patch.object(wm.os.path, "isabs", return_value=True),
            patch.object(wm.os.path, "islink", return_value=False),
            patch.object(wm.os.path, "exists", return_value=True),
            patch.object(
                wm.asyncio,
                "open_unix_connection",
                create=True,
                new_callable=AsyncMock,
                return_value=(MagicMock(), fake_writer),
            ),
            patch.object(
                wm, "_get_dbus_session_cls", return_value=MagicMock(side_effect=RuntimeError("init fail"))
            ),  # -- simulate D-Bus session init failure
        ):
            await bridge._start_inprocess_session()
        assert bridge._bus_registered is False
        fake_writer.close.assert_called_once()

    @pytest.mark.asyncio
    async def test_stop_cleans_up_reader_worker_session_and_proxy(self):
        bridge = wm.MprisBridge(_make_plugin())
        bridge._worker_reader_task = asyncio.create_task(asyncio.Event().wait())
        bridge._worker_proc = MagicMock()
        bridge._worker_proc.wait = AsyncMock(return_value=0)
        bridge._session = MagicMock()
        bridge._session.close = AsyncMock()
        bridge._proxy_proc = MagicMock()
        bridge._proxy_proc.wait = MagicMock(return_value=0)

        with patch.object(wm.decky, "emit", new_callable=AsyncMock):
            await bridge.stop()
        assert bridge._worker_proc is None
        assert bridge._session is None
        assert bridge._proxy_proc is None

    @pytest.mark.asyncio
    async def test_ensure_mpris_proxy_spawns_and_handles_failure(self):
        plugin = _make_plugin(_settings={"mpris_enabled": True, "mpris_auto_proxy": True})
        bridge = wm.MprisBridge(plugin)
        with (
            patch.object(wm.shutil, "which", return_value="/usr/bin/mpris-proxy"),
            patch.object(
                wm, "_build_deck_command", return_value=(["/usr/bin/mpris-proxy"], {})
            ),  # -- stub mpris-proxy command builder
            patch.object(
                wm, "_exec", new_callable=AsyncMock, return_value=SimpleNamespace(returncode=1)
            ),  # -- simulate missing running mpris-proxy
            patch.object(wm.subprocess, "Popen", side_effect=OSError("spawn fail")),
        ):
            await bridge._ensure_mpris_proxy()
        assert bridge._proxy_running is False
        assert bridge._proxy_managed is False


class TestMprisBridgeCommandsAndSync:
    @pytest.mark.asyncio
    async def test_on_settings_changed_toggles_bridge_and_proxy(self):
        plugin = _make_plugin()
        bridge = wm.MprisBridge(plugin)
        with (
            patch.object(bridge, "start", new_callable=AsyncMock) as start_m,
            patch.object(bridge, "stop", new_callable=AsyncMock) as stop_m,
            patch.object(
                bridge, "_ensure_mpris_proxy", new_callable=AsyncMock
            ) as ensure_m,  # -- verify proxy start delegation
            patch.object(
                bridge, "_stop_mpris_proxy", new_callable=AsyncMock
            ) as stop_p,  # -- verify proxy stop delegation
            patch.object(bridge, "_emit_status", new_callable=AsyncMock),  # -- suppress Decky event emission
        ):
            await bridge.on_settings_changed("mpris_enabled", True)
            await bridge.on_settings_changed("mpris_enabled", False)
            await bridge.on_settings_changed("mpris_auto_proxy", True)
            await bridge.on_settings_changed("mpris_auto_proxy", False)
            start_m.assert_awaited_once()
            stop_m.assert_awaited_once()
            ensure_m.assert_awaited_once()
            stop_p.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_handle_dbus_command_volume_shuffle_loop_and_open_uri(self):
        fader = MagicMock()
        fader._sleep_locked = True
        fader.is_ducked = False
        plugin = _make_plugin(_volume_fader=fader, _shuffle_state=True, _repeat_state="track")
        bridge = wm.MprisBridge(plugin)

        # Sleep locked skips volume change
        await bridge.handle_dbus_command({"type": "set_property", "property": "Volume", "value": 0.2})
        plugin.set_volume.assert_not_awaited()

        # Unlocked + ducked triggers fade_to
        fader._sleep_locked = False
        fader.is_ducked = True
        fader._compute_target_sink_volume.return_value = 30
        fader.fade_to = AsyncMock()
        await bridge.handle_dbus_command({"type": "set_property", "property": "Volume", "value": 0.8})
        plugin.set_volume.assert_awaited_once_with(80)
        fader.fade_to.assert_awaited_once_with(30, 0.15)

        # Same shuffle / repeat are no-ops
        await bridge.handle_dbus_command({"type": "set_property", "property": "Shuffle", "value": True})
        await bridge.handle_dbus_command({"type": "set_property", "property": "LoopStatus", "value": "Track"})
        plugin.set_shuffle.assert_not_awaited()
        plugin.set_repeat.assert_not_awaited()

        # Changed shuffle / repeat trigger plugin methods
        with patch.object(bridge, "sync_from_plugin", new_callable=AsyncMock):
            await bridge.handle_dbus_command({"type": "set_property", "property": "Shuffle", "value": False})
            await bridge.handle_dbus_command({"type": "set_property", "property": "LoopStatus", "value": "Playlist"})
        plugin.set_shuffle.assert_awaited_once_with(False)
        plugin.set_repeat.assert_awaited_once_with("context")

        # OpenUri invalid / track / context
        await bridge.handle_dbus_command({"type": "method", "method": "OpenUri", "uri": "bad"})
        await bridge.handle_dbus_command({"type": "method", "method": "OpenUri", "uri": "spotify:track:abc123"})
        await bridge.handle_dbus_command({"type": "method", "method": "OpenUri", "uri": "spotify:album:xyz789"})
        assert plugin.play_tracks.await_count == 2

    @pytest.mark.asyncio
    async def test_on_onevent_notify_seeked_and_sync_via_worker_stdin(self):
        plugin = _make_plugin(_poll_play_state="paused")
        bridge = wm.MprisBridge(plugin)
        proc = MagicMock()
        proc.stdin = MagicMock()
        proc.stdin.drain = AsyncMock()
        bridge._worker_proc = proc

        await bridge.on_onevent({"event": "seeked", "position_ms": 25000})
        await bridge.on_onevent({"event": "playing"})
        assert proc.stdin.write.call_count >= 2
        assert bridge.get_current_position_ms() == 10000
