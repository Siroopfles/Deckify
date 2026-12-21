"""Branch and line coverage tests for py_modules/core/resilience.py."""

from __future__ import annotations

import asyncio
import json
import os
import socket
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.core import resilience


def _make_plugin(settings: dict | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        _settings=dict(settings or {"audio_backend": "librespot", "device_name": "Deck"}),
        _active_device=None,
        _poll_play_state=None,
        _poll_progress_ms=0,
        _poll_duration_ms=0,
        _poll_volume=50,
        _poll_updated_at=0.0,
        _poll_track_id=None,
        _last_event=None,
        _track_meta={},
        _context_uri="",
        _access_token="tok",
        _poll_wake_event=asyncio.Event(),
        _process=None,
        _spotify_client_process=None,
        _poll_playback=AsyncMock(),
        _ensure_token=AsyncMock(return_value="tok"),
        _kill_librespot=AsyncMock(),
        start_librespot=AsyncMock(),
        _kill_spotify_client=AsyncMock(),
        start_spotify_client=AsyncMock(),
        _is_librespot_running=lambda: True,
    )


def test_parse_payload_and_helpers(monkeypatch: pytest.MonkeyPatch) -> None:
    assert resilience.parse_onevent_payload(12345) is None  # type: ignore[arg-type]
    assert resilience.parse_onevent_payload(b"") is None
    assert resilience.parse_onevent_payload(json.dumps(["not-a-dict"])) is None
    assert resilience.parse_onevent_payload("{bad json") is None
    assert resilience.parse_onevent_payload("POST / HTTP/1.1\n\nPLAYER_EVENT=paused\nVOLUME=32768") == {
        "event": "paused",
        "volume": 50,
    }
    assert resilience.is_device_dict_local(_make_plugin(), {"name": "   "}) is False
    monkeypatch.setattr(socket, "gethostname", MagicMock(side_effect=OSError("no host")))
    assert resilience.is_device_dict_local(_make_plugin(), {"name": "Deck"}) is True

    assert resilience._format_track_uri("   ") == ""
    assert resilience._format_track_uri("spotify:episode:abc") == "spotify:episode:abc"
    assert resilience._format_track_uri("spotify:track:xyz") == "spotify:track:xyz"


async def test_event_server_start_stop_and_payload_branches(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    plugin = _make_plugin()
    plugin._bookmark_manager = SimpleNamespace(on_onevent=AsyncMock(side_effect=RuntimeError("bm err")))
    plugin._mpris_bridge = SimpleNamespace(on_onevent=AsyncMock(side_effect=RuntimeError("mpris err")))
    monkeypatch.setattr(resilience.decky, "emit", AsyncMock())

    sock = str(tmp_path / "onevent.sock")
    srv = resilience.LibrespotEventServer(plugin, sock_path=sock, debounce_s=0.0)

    # No asyncio.start_unix_server (Windows) -> unhealthy False
    monkeypatch.setattr(asyncio, "start_unix_server", None, raising=False)
    assert await srv.start() is False
    assert srv.is_healthy(plugin) is False

    # Already running shortcut
    fake_server = SimpleNamespace(close=MagicMock(), wait_closed=AsyncMock(side_effect=RuntimeError("close err")))
    srv._running = True
    srv._server = fake_server
    assert await srv.start() is True

    # Invalid payload
    assert await srv.process_payload("PLAYER_EVENT=unknown") is None

    # Stopped + session_disconnected + track_changed without track_id
    ev_stop = await srv.process_payload("PLAYER_EVENT=stopped\nDURATION_MS=1000\nVOLUME=25")
    assert ev_stop is not None and ev_stop["event"] == "stopped"
    assert plugin._poll_play_state is None
    assert plugin._poll_duration_ms == 1000
    assert plugin._poll_volume == 25

    ev_tc = await srv.process_payload("PLAYER_EVENT=track_changed\nPOSITION_MS=0")
    assert ev_tc is not None and ev_tc["event"] == "track_changed"
    # Duplicate signature skipped
    ev_tc2 = await srv.process_payload("PLAYER_EVENT=track_changed\nPOSITION_MS=0")
    assert ev_tc2 is not None

    # Debounced enrichment error path
    plugin._poll_playback.side_effect = RuntimeError("poll fail")
    await srv._run_debounced_enrichment()

    # get_poll_interval for spotify_client
    plugin._settings["audio_backend"] = "spotify_client"
    plugin._poll_play_state = "playing"
    assert srv.get_poll_interval(plugin) == 15.0
    plugin._poll_play_state = "paused"
    assert srv.get_poll_interval(plugin) == resilience.POLL_INTERVAL_RELAXED_S

    # Stop swallows wait_closed error
    await srv.stop()
    assert srv._server is None


async def test_event_server_handle_client_http_ack_and_errors(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = _make_plugin()
    srv = resilience.LibrespotEventServer(plugin, sock_path=str(tmp_path / "c.sock"))
    monkeypatch.setattr(resilience.decky, "emit", AsyncMock())

    reader = SimpleNamespace(read=AsyncMock(return_value=b"POST / HTTP/1.1\r\n\r\nPLAYER_EVENT=paused"))
    writer = SimpleNamespace(
        write=MagicMock(),
        drain=AsyncMock(side_effect=OSError("broken pipe")),
        close=MagicMock(),
        wait_closed=AsyncMock(side_effect=OSError("close fail")),
    )
    await srv._handle_client(reader, writer)
    assert plugin._poll_play_state == "paused"
    writer.close.assert_called_once()

    reader_err = SimpleNamespace(read=AsyncMock(side_effect=TimeoutError("timeout")))
    await srv._handle_client(reader_err, writer)
    assert writer.close.call_count == 2


async def test_bookmark_manager_recovery_and_edge_cases(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = _make_plugin({"audio_backend": "spotify_client", "resilience_auto_resume": True})
    bm_file = str(tmp_path / "bookmark.json")
    mgr = resilience.SessionBookmarkManager(
        plugin,
        bookmark_file=bm_file,
        cooldown_s=0.0,
        on_travel_mode_changed=MagicMock(side_effect=RuntimeError("cb boom")),
    )
    monkeypatch.setattr(resilience.decky, "emit", AsyncMock())

    # Corrupt bookmark and missing track_uri
    Path(bm_file).write_text("{corrupt", encoding="utf-8")
    assert mgr.load_bookmark() is None
    Path(bm_file).write_text(json.dumps({"track_uri": ""}), encoding="utf-8")
    assert mgr.load_bookmark() is None

    # Travel mode toggle triggers failing callback safely
    st = mgr.set_manual_travel_mode(True)
    assert st["travel_mode_enabled"] is True

    # on_onevent session_disconnected persists existing bookmark
    mgr.snapshot_from_state(track_uri="spotify:track:abc", position_ms=5000, was_playing=True, force=True)
    await mgr.on_onevent({"event": "session_disconnected"})
    assert mgr._network_lost_session is True

    # _fetch_current_player fallback error path
    monkeypatch.setattr(resilience, "_exec", AsyncMock(side_effect=RuntimeError("api fail")))
    assert await mgr._fetch_current_player("tok") is None

    # _wait_for_local_device non-list and error paths
    plugin.get_devices = AsyncMock(return_value={"devices": "not-a-list"})
    await mgr._wait_for_local_device()
    plugin.get_devices = AsyncMock(side_effect=RuntimeError("dev err"))
    await mgr._wait_for_local_device()

    # _restart_active_backend for spotify_client
    await mgr._restart_active_backend("wifi")
    plugin._kill_spotify_client.assert_awaited_once()
    plugin.start_spotify_client.assert_awaited_once()

    # restore_held_bookmark when empty vs failure
    mgr.clear_bookmark()
    assert (await mgr.restore_held_bookmark())["ok"] is False

    mgr.snapshot_from_state(track_uri="spotify:track:abc", position_ms=100, was_playing=True, force=True)
    monkeypatch.setattr(resilience.rpc_playback, "play_tracks", AsyncMock(return_value={"ok": False, "error": "nope"}))
    res = await mgr.restore_held_bookmark()
    assert res == {"ok": False, "error": "nope"}


def test_pid_cleanup_quarantine_boottime_and_busctl(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    assert resilience.is_pid_alive(0) is False
    assert resilience.is_pid_alive(True) is False  # type: ignore[arg-type]
    monkeypatch.setattr(os, "kill", MagicMock(side_effect=PermissionError))
    assert resilience.is_pid_alive(99999) is True

    rt = tmp_path / "rt"
    rt.mkdir()
    (rt / "stale.tmp").write_text("x", encoding="utf-8")
    (rt / "dead.pid").write_text("not-an-int", encoding="utf-8")
    removed = resilience.cleanup_stale_runtime_files(str(rt), [str(rt / "dead.pid")])
    assert len(removed) == 2

    assert resilience.quarantine_corrupt_json(str(tmp_path / "missing.json")) is False
    bad = tmp_path / "bad.json"
    bad.write_text("{bad", encoding="utf-8")
    monkeypatch.setattr(os, "replace", MagicMock(side_effect=OSError("locked")))
    assert resilience.quarantine_corrupt_json(str(bad)) is False

    monkeypatch.setattr(time, "clock_gettime", MagicMock(side_effect=OSError("no clk")), raising=False)
    assert resilience.boottime_now() >= 0.0

    assert resilience.parse_busctl_prepare_for_sleep("") == []
    sample = "\n".join(
        [
            "member=PrepareForSleep",
            "   BOOLEAN true",
            "member=PrepareForSleep",
            "   BOOLEAN false",
            "member=PrepareForSleep",
            "type=signal sender=org.freedesktop.login1",
            "member=PrepareForSleep boolean true",
            "member=PrepareForSleep boolean false",
        ]
    )
    assert resilience.parse_busctl_prepare_for_sleep(sample) == [True, False, True, False]


async def test_wait_for_network_and_wake_recovery_failures(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = _make_plugin({"audio_backend": "librespot", "resilience_auto_resume": True})
    plugin._active_device = {"name": "Remote Phone"}
    bm_file = str(tmp_path / "bm.json")
    mgr = resilience.SessionBookmarkManager(plugin, bookmark_file=bm_file, cooldown_s=0.0)
    monkeypatch.setattr(resilience.decky, "emit", AsyncMock())
    monkeypatch.setattr(resilience.asyncio, "sleep", AsyncMock())

    # _wait_for_network_and_token with probe failures then _ensure_token error
    calls = 0

    async def flaky_exec(fn, *args, **kwargs):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise OSError("dns down")
        return True

    monkeypatch.setattr(resilience, "_exec", flaky_exec)
    plugin._ensure_token = AsyncMock(side_effect=RuntimeError("refresh fail"))
    tok = await mgr._wait_for_network_and_token()
    assert tok is None

    # handle_wake_recovery yields when remote device active and player_data is None
    monkeypatch.setattr(resilience, "_exec", AsyncMock(return_value=True))
    plugin._ensure_token = AsyncMock(return_value="tok")
    plugin._fetch_current_player = AsyncMock(return_value=None)
    mgr.snapshot_from_state(track_uri="spotify:track:xyz", position_ms=100, was_playing=True, force=True)
    res_remote = await mgr.handle_wake_recovery(source="dbus")
    assert res_remote["held"] is True
    assert res_remote["held_reason"] == "remote_active"

    # handle_wake_recovery propagates play_tracks ok=False
    plugin._active_device = {"name": "Deckify"}
    plugin.get_devices = AsyncMock(return_value={"devices": [{"name": "Deckify"}]})
    monkeypatch.setattr(resilience.rpc_playback, "play_tracks", AsyncMock(return_value={"ok": False, "error": "err"}))
    res_fail = await mgr.handle_wake_recovery(source="dbus")
    assert res_fail["ok"] is False, f"unexpected res_fail={res_fail}"
    assert res_fail["restored"] is False
