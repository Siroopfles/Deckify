"""Behavioral coverage tests for py_modules/core/circuit_breaker.py and resilience.py."""

from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import circuit_breaker as cb
from py_modules.core import config, resilience
from py_modules.core.circuit_breaker import (
    CircuitBreaker,
    _classify_exception,
    _get_logger,
    get_breaker,
    redact_secrets,
    rpc_safe,
)
from py_modules.core.resilience import (
    LibrespotEventServer,
    SessionBookmarkManager,
    _format_track_uri,
    _probe_network_sync,
    boottime_now,
    parse_busctl_prepare_for_sleep,
    parse_onevent_payload,
    write_onevent_emitter,
)

# ---------------------------------------------------------------------------
# circuit_breaker.py
# ---------------------------------------------------------------------------


def test_redact_secrets_empty_returns_empty() -> None:
    assert redact_secrets("") == ""


def test_get_logger_falls_back_when_decky_missing() -> None:
    with patch.dict(sys.modules, {"decky": None}):
        logger = _get_logger()
    assert logger is cb._FALLBACK_LOGGER


def test_breaker_half_open_single_probe_and_release() -> None:
    breaker = CircuitBreaker("probe_test", failure_threshold=1, base_cooldown_s=0.0, max_cooldown_s=0.0)
    assert breaker.remaining_cooldown_s() == 0.0

    # Zero base_cooldown_s opens immediately with 0.0s cooldown.
    cooldown = breaker.record_failure()
    assert cooldown == 0.0
    assert breaker.state == "open"

    # Snapshot reports half_open once cooldown expires.
    snap = breaker.snapshot()
    assert snap["state"] == "half_open"
    assert snap["remaining_cooldown_s"] == 0.0

    # First allow_request transitions open -> half_open and marks probe in flight.
    assert breaker.allow_request() is True
    assert breaker.state == "half_open"
    # Second request while probe is in flight is blocked.
    assert breaker.allow_request() is False

    # Releasing the probe allows another single probe without resetting failures.
    breaker.release_probe()
    assert breaker.failures == 1
    assert breaker.allow_request() is True

    # Releasing when not in flight or when closed is a safe no-op.
    breaker.record_success()
    breaker.release_probe()
    assert breaker.state == "closed"


def test_breaker_record_success_ignored_while_open_before_cooldown() -> None:
    breaker = CircuitBreaker("stay_open", failure_threshold=1, base_cooldown_s=30.0, max_cooldown_s=60.0)
    breaker.open_for(30.0)
    breaker.record_success()
    assert breaker.state == "open"
    assert breaker.is_open() is True
    assert breaker.remaining_cooldown_s() > 0.0


def test_get_breaker_creates_new_domain_breaker() -> None:
    name = "cov50_custom_domain_breaker"
    first = get_breaker(name)
    second = get_breaker(name)
    assert first is second
    assert first.name == name
    with cb._REGISTRY_LOCK:
        cb._BREAKERS.pop(name, None)


def test_classify_exception_generic_and_custom_retryable() -> None:
    class RetryableErr(RuntimeError):
        code = "TEMP_FAIL"
        retryable = True

    assert _classify_exception(ValueError("bad input")) == ("RPC_ERROR", "bad input", False)
    assert _classify_exception(RetryableErr("try again")) == ("TEMP_FAIL", "try again", True)


def test_rpc_safe_sync_reraises_cancelled_error() -> None:
    @rpc_safe
    def cancel_me() -> None:
        raise asyncio.CancelledError()

    with pytest.raises(asyncio.CancelledError):
        cancel_me()


# ---------------------------------------------------------------------------
# resilience.py: emitter, payload parsing, unix server
# ---------------------------------------------------------------------------


def test_write_onevent_emitter_relative_path_and_root_chown(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.chdir(tmp_path)
    chown_mock = MagicMock()
    monkeypatch.setattr(os, "geteuid", lambda: 0, raising=False)
    monkeypatch.setattr(os, "chown", chown_mock, raising=False)
    result = write_onevent_emitter("emitter.sh")
    assert result == "emitter.sh"
    assert (tmp_path / "emitter.sh").is_file()
    chown_mock.assert_called_once()


def test_parse_onevent_payload_http_lf_and_non_dict_json() -> None:
    lf_http = "POST / HTTP/1.1\nHost: localhost\n\nPLAYER_EVENT=playing\nPOSITION_MS=1234"
    parsed = parse_onevent_payload(lf_http)
    assert parsed == {"event": "playing", "position_ms": 1234}

    no_blank = "POST / HTTP/1.1\nPLAYER_EVENT=paused"
    assert parse_onevent_payload(no_blank) == {"event": "paused"}

    assert parse_onevent_payload("[1, 2, 3]") is None


@pytest.mark.asyncio
async def test_event_server_start_relative_unlinks_and_succeeds(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.chdir(tmp_path)
    sock_name = "event.sock"
    Path(sock_name).write_text("stale", encoding="utf-8")

    fake_server = MagicMock()
    fake_server.close = MagicMock()
    fake_server.wait_closed = AsyncMock()

    async def fake_start_unix(handler: object, path: str) -> MagicMock:
        assert not os.path.exists(path)
        Path(path).write_text("", encoding="utf-8")
        return fake_server

    plugin = SimpleNamespace(_settings={"audio_backend": "librespot"}, _last_event=None)
    server = LibrespotEventServer(plugin, sock_path=sock_name)
    monkeypatch.setattr(asyncio, "start_unix_server", fake_start_unix, raising=False)

    assert await server.start() is True
    assert server._running is True
    assert server._unhealthy is False
    await server.stop()
    assert not os.path.exists(sock_name)


@pytest.mark.asyncio
async def test_event_server_handle_client_variants() -> None:
    plugin = SimpleNamespace(_settings={"audio_backend": "librespot"}, _last_event=None)
    server = LibrespotEventServer(plugin, sock_path="/tmp/unused_cov50.sock")

    # Non-HTTP payload, writer without wait_closed.
    reader = MagicMock()
    reader.read = AsyncMock(return_value=b"PLAYER_EVENT=session_disconnected\n")
    writer = SimpleNamespace(write=MagicMock(), drain=AsyncMock(), close=MagicMock())
    with patch.object(server, "process_payload", new_callable=AsyncMock) as proc_mock:
        await server._handle_client(reader, writer)  # type: ignore[arg-type]
    writer.write.assert_not_called()
    proc_mock.assert_awaited_once()

    # Empty payload skips process_payload.
    empty_reader = MagicMock()
    empty_reader.read = AsyncMock(return_value=b"")
    writer2 = SimpleNamespace(write=MagicMock(), drain=AsyncMock(), close=MagicMock())
    with patch.object(server, "process_payload", new_callable=AsyncMock) as proc_mock2:
        await server._handle_client(empty_reader, writer2)  # type: ignore[arg-type]
    proc_mock2.assert_not_awaited()


@pytest.mark.asyncio
async def test_event_server_process_payload_disconnect_and_empty_playing() -> None:
    plugin = SimpleNamespace(
        _settings={"audio_backend": "librespot"},
        _poll_play_state="playing",
        _poll_track_id="abc",
        _last_event=None,
    )
    server = LibrespotEventServer(plugin, sock_path="/tmp/unused_cov50.sock")
    server._last_seen_track_id = "abc"

    with patch("py_modules.core.resilience.decky.emit", new_callable=AsyncMock):
        res_disc = await server.process_payload("PLAYER_EVENT=session_disconnected")
        assert res_disc is not None and res_disc["event"] == "session_disconnected"
        assert plugin._poll_play_state is None
        assert server._last_seen_track_id == "abc"
        res_play = await server.process_payload("PLAYER_EVENT=playing")

    assert res_play is not None and res_play["event"] == "playing"
    assert plugin._poll_play_state == "playing"


def test_event_server_mark_unhealthy_without_wake_and_proc_fallback() -> None:
    proc = MagicMock()
    proc.poll.return_value = None
    plugin = SimpleNamespace(_settings={"audio_backend": "librespot"}, _process=proc, _poll_play_state="playing")
    server = LibrespotEventServer(plugin, sock_path="/tmp/unused_cov50.sock")
    server._running = True
    server._server = MagicMock()
    server._started_at = time.monotonic()

    assert server.is_healthy(plugin) is True
    server.mark_unhealthy()
    assert server._unhealthy is True
    assert server.is_healthy(plugin) is False

    proc.poll.return_value = 1
    server._unhealthy = False
    assert server.is_healthy(plugin) is False


# ---------------------------------------------------------------------------
# resilience.py: _probe_network_sync, _format_track_uri, SessionBookmarkManager
# ---------------------------------------------------------------------------


def test_probe_network_sync_mocked_and_decky_emit_branch() -> None:
    conn_with_close = MagicMock()
    with patch("py_modules.core.resilience.socket.create_connection", return_value=conn_with_close) as cc:
        assert _probe_network_sync() is True
    cc.assert_called_once()
    conn_with_close.close.assert_called_once()

    conn_no_close = object()
    with patch("py_modules.core.resilience.socket.create_connection", return_value=conn_no_close):
        assert _probe_network_sync() is True

    fake_decky = SimpleNamespace(__name__="decky", emit=lambda *a, **kw: None)
    conn2 = MagicMock()
    with (
        patch.object(resilience, "decky", fake_decky),
        patch("py_modules.core.resilience.socket.create_connection", return_value=conn2),
    ):
        assert _probe_network_sync() is True
    conn2.close.assert_called_once()


def test_format_track_uri_episode_and_empty_prefix() -> None:
    assert _format_track_uri("spotify:episode:1234567890123456789012") == "spotify:episode:1234567890123456789012"
    assert _format_track_uri("spotify:track:   ") == ""
    assert _format_track_uri("   ") == ""


def test_bookmark_manager_notify_exception_and_load_edge_cases(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(_state: dict[str, object]) -> None:
        raise RuntimeError("callback error")

    mgr = SessionBookmarkManager(SimpleNamespace(), bookmark_file="", on_travel_mode_changed=boom)
    state = mgr.set_manual_travel_mode(True)
    assert state["travel_mode_enabled"] is True

    # Empty bookmark_file is a no-op.
    mgr._write_bookmark_atomic({"track_uri": "spotify:track:1"})

    # Non-dict JSON returns None.
    bad_list = tmp_path / "list.json"
    bad_list.write_text(json.dumps(["not", "dict"]), encoding="utf-8")
    mgr2 = SessionBookmarkManager(SimpleNamespace(), bookmark_file=str(bad_list))
    assert mgr2.load_bookmark() is None

    # Prefix-only URI normalizes to empty -> returns None.
    empty_norm = tmp_path / "empty_norm.json"
    empty_norm.write_text(json.dumps({"track_uri": "spotify:track:   "}), encoding="utf-8")
    mgr3 = SessionBookmarkManager(SimpleNamespace(), bookmark_file=str(empty_norm))
    assert mgr3.load_bookmark() is None

    # Default bookmark file with mocked ctx.save_settings skips disk write.
    mock_ctx = SimpleNamespace(save_settings=MagicMock())
    mgr4 = SessionBookmarkManager(
        SimpleNamespace(),
        bookmark_file=config.SESSION_BOOKMARK_FILE,
        ctx=mock_ctx,  # type: ignore[arg-type]
    )
    mgr4._write_bookmark_atomic({"track_uri": "spotify:track:123"})
    assert mgr4._last_snapshot_write_ts > 0.0

    # Relative bookmark filename (empty parent dir).
    monkeypatch.chdir(tmp_path)
    mgr5 = SessionBookmarkManager(SimpleNamespace(), bookmark_file="bm.json")
    mgr5._write_bookmark_atomic({"track_uri": "spotify:track:abc"})
    assert (tmp_path / "bm.json").is_file()


@pytest.mark.asyncio
async def test_bookmark_manager_on_onevent_ignores_unrelated() -> None:
    mgr = SessionBookmarkManager(SimpleNamespace(), bookmark_file="")
    await mgr.on_onevent({"event": "volume_set", "volume": 50})
    assert mgr._bookmark is None


@pytest.mark.asyncio
async def test_on_poll_network_result_wifi_grace_and_auto_travel_mode() -> None:
    changes: list[dict[str, object]] = []
    mgr = SessionBookmarkManager(
        SimpleNamespace(),
        bookmark_file="",
        wifi_grace_s=4.0,
        wake_grace_s=10.0,
        travel_mode_auto_enabled=True,
        on_travel_mode_changed=changes.append,
    )
    # First failure records drop start.
    with patch("py_modules.core.resilience.time.monotonic", return_value=100.0):
        assert await mgr.on_poll_network_result(False) is None
    assert mgr._wifi_drop_started_at == 100.0

    # Still within grace window (2s < 4s).
    with patch("py_modules.core.resilience.time.monotonic", return_value=102.0):
        assert await mgr.on_poll_network_result(False) is None
    assert mgr._network_lost_session is False
    assert mgr.travel_mode_enabled is False

    # Past grace window and not in wake grace -> enables auto travel mode.
    with patch("py_modules.core.resilience.time.monotonic", return_value=105.0):
        assert await mgr.on_poll_network_result(False) is None
    assert mgr._network_lost_session is True
    assert mgr.travel_mode_enabled is True
    assert mgr.travel_mode_manual is False
    assert len(changes) == 1

    # Already lost session -> second failure past grace does not duplicate callback.
    with patch("py_modules.core.resilience.time.monotonic", return_value=106.0):
        assert await mgr.on_poll_network_result(False) is None
    assert len(changes) == 1


@pytest.mark.asyncio
async def test_wait_for_network_and_token_without_ensure_token() -> None:
    plugin = SimpleNamespace(_access_token="tok_direct")
    mgr = SessionBookmarkManager(plugin, bookmark_file="")
    with patch("py_modules.core.resilience._exec", new_callable=AsyncMock, return_value=True):  # -- skip TCP probe
        assert await mgr._wait_for_network_and_token() == "tok_direct"


@pytest.mark.asyncio
async def test_restart_active_backend_missing_hooks() -> None:
    # spotify_client backend without kill/start hooks.
    sp_plugin = SimpleNamespace(_settings={"audio_backend": "spotify_client"}, _spotify_client_process=object())
    mgr_sp = SessionBookmarkManager(sp_plugin, bookmark_file="")
    await mgr_sp._restart_active_backend("watchdog")
    assert sp_plugin._settings["audio_backend"] == "spotify_client"

    # librespot backend with running process but no kill/start hooks.
    proc = MagicMock()
    proc.poll.return_value = None
    ls_plugin = SimpleNamespace(_settings={"audio_backend": "librespot"}, _process=proc)
    mgr_ls = SessionBookmarkManager(ls_plugin, bookmark_file="")
    await mgr_ls._restart_active_backend("dbus")
    assert proc.poll.called

    # librespot backend stopped and no bookmark -> no-op branch.
    stopped_proc = MagicMock()
    stopped_proc.poll.return_value = 0
    ls_idle = SimpleNamespace(_settings={"audio_backend": "librespot"}, _process=stopped_proc)
    mgr_idle = SessionBookmarkManager(ls_idle, bookmark_file="")
    await mgr_idle._restart_active_backend("dbus")
    assert stopped_proc.poll.called


@pytest.mark.asyncio
async def test_fetch_current_player_and_wait_for_local_device_edges() -> None:
    mgr_no_tok = SessionBookmarkManager(SimpleNamespace(), bookmark_file="")
    assert await mgr_no_tok._fetch_current_player(None) is None

    # get_devices returns non-list -> exits early.
    p_nonlist = SimpleNamespace(get_devices=AsyncMock(return_value={"devices": None}))
    await SessionBookmarkManager(p_nonlist, bookmark_file="")._wait_for_local_device()
    p_nonlist.get_devices.assert_awaited_once()

    # get_devices raises -> exits early.
    p_err = SimpleNamespace(get_devices=AsyncMock(side_effect=RuntimeError("offline")))
    await SessionBookmarkManager(p_err, bookmark_file="")._wait_for_local_device()
    p_err.get_devices.assert_awaited_once()

    # get_devices never matches local name -> exhausts 8 retries (sleep mocked).
    p_miss = SimpleNamespace(get_devices=AsyncMock(return_value={"devices": [{"name": "Other TV"}]}))
    with patch("py_modules.core.resilience.asyncio.sleep", new_callable=AsyncMock):
        await SessionBookmarkManager(p_miss, bookmark_file="")._wait_for_local_device()
    assert p_miss.get_devices.await_count == 8


@pytest.mark.asyncio
async def test_invoke_play_tracks_plugin_mock_and_emit_status_error() -> None:
    plugin = SimpleNamespace(play_tracks=AsyncMock(return_value={"ok": True}))
    mgr = SessionBookmarkManager(plugin, bookmark_file="")
    res = await mgr._invoke_play_tracks("spotify:playlist:1", "spotify:track:1", 500)
    assert res == {"ok": True}
    plugin.play_tracks.assert_awaited_once()

    with patch("py_modules.core.resilience.decky.emit", new_callable=AsyncMock, side_effect=RuntimeError("emit boom")):
        await mgr.emit_status()


@pytest.mark.asyncio
async def test_handle_wake_recovery_watchdog_load_paused_and_bad_expiry(tmp_path: Path) -> None:
    # watchdog shortcut when time.time has side_effect
    mgr_wd = SessionBookmarkManager(SimpleNamespace(_settings={"audio_backend": "librespot"}), bookmark_file="")
    with (
        patch("py_modules.core.resilience.time.time", side_effect=[10.0, 20.0]),
        patch.object(mgr_wd, "_restart_active_backend", new_callable=AsyncMock),  # -- isolate watchdog branch
    ):
        res_wd = await mgr_wd.handle_wake_recovery(source="watchdog")
    assert res_wd == {"ok": True, "restored": False, "source": "watchdog"}

    # Non-default bookmark_file loaded when _bookmark is None; was_playing=False with source != dbus.
    bm_path = tmp_path / "paused.json"
    bm_path.write_text(
        json.dumps({"track_uri": "spotify:track:123", "was_playing": False, "position_ms": 0}),
        encoding="utf-8",
    )
    plugin_paused = SimpleNamespace(_settings={"resilience_auto_resume": True}, _poll_playback=AsyncMock())
    mgr_paused = SessionBookmarkManager(plugin_paused, bookmark_file=str(bm_path))
    with (
        patch.object(
            mgr_paused,
            "_wait_for_network_and_token",
            new_callable=AsyncMock,
            return_value="tok",
        ),  # -- skip net
        patch.object(mgr_paused, "_restart_active_backend", new_callable=AsyncMock),  # -- skip restart
        patch("py_modules.core.resilience.decky.emit", new_callable=AsyncMock),
    ):
        res_paused = await mgr_paused.handle_wake_recovery(source="wifi")
    assert res_paused == {"ok": True, "restored": False, "reason": "was_paused"}
    plugin_paused._poll_playback.assert_not_awaited()

    # Invalid resilience_bookmark_expiry_hours falls back to 12h.
    plugin_exp = SimpleNamespace(
        _settings={
            "resilience_auto_resume": True,
            "resilience_bookmark_expiry_hours": "not-an-int",
            "resilience_bookmark_never_expires": False,
        }
    )
    mgr_exp = SessionBookmarkManager(plugin_exp, bookmark_file=str(tmp_path / "exp.json"))
    mgr_exp._bookmark = {
        "track_uri": "spotify:track:abc",
        "context_uri": "",
        "position_ms": 1000,
        "was_playing": True,
        "saved_at": time.time() - (13 * 3600),
    }
    with (
        patch.object(mgr_exp, "_wait_for_network_and_token", new_callable=AsyncMock, return_value="tok"),  # -- skip net
        patch.object(mgr_exp, "_restart_active_backend", new_callable=AsyncMock),  # -- skip restart
        patch("py_modules.core.resilience.decky.emit", new_callable=AsyncMock),
    ):
        res_exp = await mgr_exp.handle_wake_recovery(source="wifi")
    assert res_exp["held"] is True
    assert res_exp["held_reason"] == "expired"


def test_boottime_now_and_busctl_header_reset() -> None:
    with (
        patch.object(time, "CLOCK_BOOTTIME", 7, create=True),
        patch.object(time, "clock_gettime", return_value=42.5, create=True),
    ):
        assert boottime_now() == 42.5

    with (
        patch.object(time, "CLOCK_BOOTTIME", 7, create=True),
        patch.object(time, "clock_gettime", side_effect=OSError("unsupported"), create=True),
    ):
        assert boottime_now() >= 0.0

    # A new signal header line resets waiting_for_bool without emitting a bogus event.
    sample = "member=PrepareForSleep\ntype=signal\nBOOLEAN true\n"
    assert parse_busctl_prepare_for_sleep(sample) == []
