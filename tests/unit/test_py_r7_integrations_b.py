"""Round 7 unit tests closing remaining reachable lines and branches in py_modules/integrations/."""

from __future__ import annotations

import asyncio
import email.message
import importlib
import io
import json
import sys
import types
import urllib.error
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.integrations.cdp import (
    cache as cdp_cache,
)
from py_modules.integrations.cdp import (
    client as cdp_client,
)
from py_modules.integrations.cdp import (
    discovery as cdp_discovery,
)
from py_modules.integrations.cdp import (
    player as cdp_player,
)
from py_modules.integrations.mpris import (
    dbus_wire,
    worker_manager,
)
from py_modules.integrations.mpris import (
    service as mpris_service,
)
from py_modules.integrations.mpris import (
    worker as mpris_worker,
)
from py_modules.integrations.spotify import (
    client as spotify_client,
)
from py_modules.integrations.spotify import oauth_server
from py_modules.integrations.steam import input_watch, vdf_parser


def _http_error(code: int, body: bytes = b"{}", headers: dict[str, str] | None = None) -> urllib.error.HTTPError:
    hdrs = email.message.Message()
    for key, value in (headers or {}).items():
        hdrs[key] = value
    return urllib.error.HTTPError("https://api.spotify.com/test", code, f"HTTP {code}", hdrs, io.BytesIO(body))


def _make_fake_response(body: bytes, status: int = 200, content_type: str = "image/jpeg") -> MagicMock:
    resp = MagicMock()
    resp.status = status
    resp.headers = MagicMock()
    resp.headers.get_content_type.return_value = content_type
    resp.read.return_value = body
    resp.__enter__.return_value = resp
    resp.__exit__.return_value = False
    return resp


def _make_writer_no_wait_closed() -> MagicMock:
    writer = MagicMock()
    writer.write = MagicMock()
    writer.drain = AsyncMock()
    writer.close = MagicMock()
    del writer.wait_closed
    return writer


# ---------------------------------------------------------------------------
# 1. py_modules/integrations/mpris/worker.py
# ---------------------------------------------------------------------------



@pytest.mark.asyncio
async def test_mpris_service_sync_callback_no_reply_and_unknown_properties_member() -> None:
    received: list[dict] = []
    writer = _make_writer_no_wait_closed()
    session = mpris_service.MprisDbusSession(MagicMock(), writer, on_command=received.append)

    await session._dispatch_command({"type": "method", "method": "Play"})
    assert received == [{"type": "method", "method": "Play"}]

    await session._handle_method_call(
        {
            "type": dbus_wire.MSG_METHOD_CALL,
            "flags": dbus_wire.FLAG_NO_REPLY_EXPECTED,
            "serial": 1,
            "fields": {
                dbus_wire.HDR_PATH: mpris_service.MPRIS_OBJECT_PATH,
                dbus_wire.HDR_INTERFACE: mpris_service.DBUS_PEER_IFACE,
                dbus_wire.HDR_MEMBER: "GetMachineId",
            },
            "args": [],
        }
    )
    await session._handle_method_call(
        {
            "type": dbus_wire.MSG_METHOD_CALL,
            "flags": 0,
            "serial": 2,
            "fields": {
                dbus_wire.HDR_PATH: mpris_service.MPRIS_OBJECT_PATH,
                dbus_wire.HDR_INTERFACE: mpris_service.DBUS_PROPERTIES_IFACE,
                dbus_wire.HDR_MEMBER: "UnknownOp",
            },
            "args": [],
        }
    )
    assert writer.write.call_count == 1  # only the UnknownMethod error reply for UnknownOp


@pytest.mark.asyncio
async def test_mpris_service_run_ignores_unmatched_replies_and_unknown_type_and_close_no_wait() -> None:
    writer = _make_writer_no_wait_closed()
    session = mpris_service.MprisDbusSession(MagicMock(), writer)
    loop = asyncio.get_running_loop()
    done_fut = loop.create_future()
    done_fut.set_result(["ok"])
    session._pending[99] = done_fut

    msgs = [
        {"type": dbus_wire.MSG_METHOD_RETURN, "fields": {dbus_wire.HDR_REPLY_SERIAL: 99}, "args": []},
        {"type": dbus_wire.MSG_ERROR, "fields": {dbus_wire.HDR_REPLY_SERIAL: 99}, "args": []},
        {"type": 99, "fields": {}, "args": []},
    ]
    with patch.object(
        mpris_service,
        "read_dbus_message_from_stream",
        side_effect=[*msgs, asyncio.IncompleteReadError(b"", 16)],
    ):
        await session.run()

    session._pending[100] = done_fut
    await session.close()
    assert session._pending == {}
    writer.close.assert_called_once()


# ---------------------------------------------------------------------------
# 7. py_modules/integrations/spotify/oauth_server.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_oauth_server_redirect_and_send_html_without_wait_closed() -> None:
    plugin = types.SimpleNamespace(_oauth_redirect_uri="http://127.0.0.1:8888/callback")
    writer = _make_writer_no_wait_closed()
    await oauth_server._redirect_to_spotify(plugin, "client1234", writer)
    await oauth_server._send_html(plugin, writer, 200, "<html>ok</html>")
    assert writer.close.call_count == 2


@pytest.mark.asyncio
async def test_oauth_server_idle_timeout_loops_then_stops() -> None:
    plugin = types.SimpleNamespace(
        _oauth_last_activity=100.0,
        _stop_oauth_server=AsyncMock(),
    )
    times = iter([105.0, 100.0 + oauth_server.OAUTH_IDLE_TIMEOUT_SECONDS + 1.0])
    with (
        patch.object(oauth_server.asyncio, "sleep", AsyncMock()),
        patch.object(oauth_server.time, "monotonic", side_effect=lambda: next(times)),
    ):
        await oauth_server._auto_shutdown_after_timeout(plugin)
    plugin._stop_oauth_server.assert_awaited_once()


@pytest.mark.asyncio
async def test_oauth_server_stop_with_already_done_timeout_task() -> None:
    done_task = asyncio.get_running_loop().create_future()
    done_task.set_result(None)
    plugin = types.SimpleNamespace(
        _oauth_timeout_task=done_task,
        _oauth_server=None,
        _oauth_state="s",
        _pkce_verifier="v",
        _oauth_session_nonce="n",
        _oauth_purpose="login",
        _oauth_client_id="c",
    )
    with patch.object(oauth_server, "_clear_pending_client_id"):  # -- mock internal seam
        await oauth_server._stop_oauth_server(plugin)
    assert plugin._oauth_timeout_task is None
    assert plugin._oauth_state is None


@pytest.mark.asyncio
async def test_oauth_server_ensure_token_no_active_profile_id_success_and_invalid_grant() -> None:
    pm = MagicMock()
    pm.get_active_profile_id.return_value = None
    plugin = types.SimpleNamespace(
        _access_token="expired",
        _refresh_token="ref-tok",
        _token_expires_at=0.0,
        _token_retry_at=0.0,
        _settings={"spotify_client_id": "cid1234"},
        _profiles_manager=pm,
    )
    with (
        patch.object(oauth_server, "_save_settings"),  # -- mock internal seam
        patch.object(
            oauth_server,
            "_exec",
            AsyncMock(return_value={"access_token": "new-tok", "expires_in": 3600}),
        ),
    ):
        assert await oauth_server._ensure_token(plugin) == "new-tok"

    plugin._token_expires_at = 0.0
    plugin._token_retry_at = 0.0
    err = _http_error(400, body=json.dumps({"error": "invalid_grant"}).encode("utf-8"))
    with (
        patch.object(oauth_server, "_save_settings"),  # -- mock internal seam
        patch.object(oauth_server, "_exec", AsyncMock(side_effect=err)),  # -- mock internal seam
        patch.object(oauth_server.decky, "emit", AsyncMock()) as mock_emit,
    ):
        assert await oauth_server._ensure_token(plugin) is None
        mock_emit.assert_awaited_once_with("auth_expired")
    pm.save_tokens.assert_not_called()


@pytest.mark.asyncio
async def test_oauth_server_switch_active_profile_non_dict_settings_and_no_fsm() -> None:
    pm = MagicMock()
    pm.get_tokens.return_value = {"access_token": "a", "refresh_token": "r", "token_expires_at": 100}
    pm.list_profiles.return_value = [{"profile_id": "p2"}]
    pm.set_active_profile.return_value = {"ok": True}
    plugin = types.SimpleNamespace(_profiles_manager=pm, _settings="not-a-dict", _poll_play_state="paused")

    with (
        patch.object(oauth_server, "get_active_storage", return_value=None),
        patch.object(oauth_server, "get_playback_fsm", return_value=None),
        patch.object(oauth_server.decky, "emit", AsyncMock()),
    ):
        res = await oauth_server.switch_active_profile(plugin, "p2")

    assert res["ok"] is True
    assert plugin._access_token == "a"


# ---------------------------------------------------------------------------
# 8. py_modules/integrations/steam/input_watch.py
# ---------------------------------------------------------------------------


def test_input_watch_hidraw_full_batch_none_mask_and_no_running_loop() -> None:
    watcher = input_watch.ControllerInputWatcher(on_button_event=lambda *a: None)
    watcher._open_devices["/dev/hidraw0"] = input_watch._OpenDevice(
        path="/dev/hidraw0", kind="hidraw", fd=7
    )
    with (
        patch.object(input_watch.os, "read", return_value=b"\x01" * 64),
        patch.object(input_watch, "parse_valve_hidraw_report", return_value=None),
    ):
        watcher._on_fd_readable("/dev/hidraw0")

    # Now produce a transition outside any running event loop.
    dev = watcher._open_devices["/dev/hidraw0"]
    dev.prev_masks[1] = (0, 0)
    reads = iter([b"\x01" * 64, BlockingIOError()])
    with (
        patch.object(input_watch.os, "read", side_effect=lambda *a: _raise_or_return(next(reads))),
        patch.object(input_watch, "parse_valve_hidraw_report", return_value=(1, 0)),
        patch.object(input_watch, "diff_valve_button_masks", return_value=[(1, True)]),
        patch.object(watcher, "is_emission_allowed", return_value=True),
        patch.object(input_watch.asyncio, "get_running_loop", side_effect=RuntimeError("no loop")),
    ):
        watcher._on_fd_readable("/dev/hidraw0")
    assert dev.prev_b0 == 1


def _raise_or_return(val):
    if isinstance(val, Exception):
        raise val
    return val


@pytest.mark.asyncio
async def test_input_watch_emit_exception_without_logger_and_rescan_stops() -> None:
    def _boom(*args):
        raise RuntimeError("cb failed")

    watcher = input_watch.ControllerInputWatcher(on_button_event=_boom, logger=None)
    with patch.object(watcher, "is_emission_allowed", return_value=True):
        await watcher._emit_transition(1, True, "hidraw")

    watcher._running = True

    async def _stop_during_sleep(_delay: float) -> None:
        watcher._running = False

    with (
        patch.object(input_watch.asyncio, "sleep", side_effect=_stop_during_sleep),
        patch.object(watcher, "discover_devices") as mock_discover,
    ):
        await watcher._rescan_loop()
    mock_discover.assert_not_called()


# ---------------------------------------------------------------------------
# 9. py_modules/integrations/mpris/worker_manager.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_worker_manager_settings_commands_and_cleared_worker_proc() -> None:
    plugin = types.SimpleNamespace(
        _settings={"mpris_enabled": False},
        _volume_fader=types.SimpleNamespace(_sleep_locked=True),
        _shuffle_state=True,
        _repeat_state="track",
        _poll_play_state="paused",
        _poll_volume=50,
        _poll_progress_ms=1000,
        _track_meta=None,
        _poll_track_id=None,
        _last_event=None,
    )
    bridge = worker_manager.MprisBridge(plugin)

    with patch.object(bridge, "_emit_status", AsyncMock()) as mock_emit:  # -- mock internal seam
        await bridge.on_settings_changed("mpris_auto_proxy", True)
        mock_emit.assert_awaited_once()

    await bridge.handle_dbus_command({"type": "method", "method": "OpenUri", "uri": "ftp://invalid"})
    await bridge.handle_dbus_command({"type": "set_property", "property": "Volume", "value": 0.5})
    await bridge.handle_dbus_command({"type": "set_property", "property": "Shuffle", "value": True})
    await bridge.handle_dbus_command({"type": "set_property", "property": "LoopStatus", "value": "Track"})

    class _ClearingLock:
        async def __aenter__(self):
            bridge._worker_proc = None
            return self

        async def __aexit__(self, *args):
            return False

    fake_proc = types.SimpleNamespace(stdin=MagicMock())
    bridge._worker_stdin_lock = _ClearingLock()
    bridge._worker_proc = fake_proc
    await bridge.notify_seeked(5000)

    bridge._worker_proc = fake_proc
    with patch.object(worker_manager.resilience, "is_local_device_active", return_value=True):
        await bridge.sync_from_plugin()
    assert bridge._worker_proc is None


# ---------------------------------------------------------------------------
# 10. py_modules/integrations/steam/vdf_parser.py
# ---------------------------------------------------------------------------


def test_vdf_parser_image_data_uri_unsupported_ext_and_read_oserror(tmp_path: Path) -> None:
    txt_file = tmp_path / "cover.txt"
    txt_file.write_text("nope", encoding="utf-8")
    assert vdf_parser._read_image_data_uri(str(txt_file), extra_roots=(str(tmp_path),)) == ""

    png_file = tmp_path / "cover.png"
    png_file.write_bytes(b"\x89PNG\r\n\x1a\n")
    fake_file = MagicMock()
    fake_file.read.side_effect = OSError("read error")
    fake_file.__enter__.return_value = fake_file
    fake_file.__exit__.return_value = False
    with patch.object(vdf_parser.os, "fdopen", return_value=fake_file):
        assert vdf_parser._read_image_data_uri(str(png_file), extra_roots=(str(tmp_path),)) == ""


def test_vdf_parser_read_bounded_vdf_grows_past_limit_and_match_no_exe(tmp_path: Path) -> None:
    vdf_file = tmp_path / "shortcuts.vdf"
    vdf_file.write_bytes(b"small")
    fake_file = MagicMock()
    fake_file.read.return_value = b"x" * (vdf_parser._MAX_VDF_BYTES + 1)
    fake_file.__enter__.return_value = fake_file
    fake_file.__exit__.return_value = False
    with patch.object(vdf_parser.os, "fdopen", return_value=fake_file):
        assert vdf_parser._read_bounded_vdf(str(vdf_file)) is None

    assert vdf_parser.match_non_steam_game(app_id=None, title="", exe="", games=[]) is None


# ---------------------------------------------------------------------------
# 11. py_modules/integrations/cdp/discovery.py
# ---------------------------------------------------------------------------


def test_cdp_fetch_discovery_mixes_dedups_dom_scrape_and_debug_logs_warnings() -> None:
    items = [
        {"id": "p1", "name": "Playlist One", "uri": "spotify:playlist:p1", "owner_id": "u1"},
        {"id": "p2", "name": "Playlist Two", "uri": "spotify:playlist:p2", "owner_id": "u1"},
        {"id": "p3", "name": "Playlist Three", "uri": "spotify:playlist:p3", "owner_id": "u1"},
    ]
    with (
        patch.object(
            cdp_discovery,
            "evaluate_with_registry",
            return_value={"ok": True, "items": items, "warnings": ["minor warning"]},
        ),
        patch.object(
            cdp_discovery,
            "_cdp_scrape_home_mixes_dom",
            return_value=[
                {
                    "id": "p1",
                    "name": "Playlist One",
                    "uri": "spotify:playlist:p1",
                    "owner": "u1",
                    "subtitle": "",
                }
            ],
        ),
        patch.object(cdp_discovery, "_classify_discovery_kind", return_value="core"),  # -- mock internal seam
        patch.object(cdp_discovery.decky.logger, "debug") as mock_debug,
    ):
        res = cdp_discovery.cdp_fetch_discovery_mixes()

    assert res["ok"] is True
    assert len(res["items"]) == 3
    mock_debug.assert_called_once()


# ---------------------------------------------------------------------------
# 12. py_modules/integrations/cdp/cache.py
# ---------------------------------------------------------------------------


def test_cdp_cache_write_errors_without_tmp_file(tmp_path: Path) -> None:
    disc_target = tmp_path / "discovery.json"
    with patch("builtins.open", side_effect=OSError("cannot open")), pytest.raises(OSError, match="cannot open"):
            cdp_cache.save_discovery_mixes_cache({"a": 1}, cache_file=str(disc_target))

    off_target = tmp_path / "offline.json"
    with patch("builtins.open", side_effect=OSError("cannot open")):
        assert cdp_cache.save_offline_downloads_cache({"a": 1}, cache_file=str(off_target)) is False


# ---------------------------------------------------------------------------
# 13. py_modules/integrations/cdp/client.py
# ---------------------------------------------------------------------------


def test_cdp_client_reload_without_html_parser() -> None:
    try:
        with patch.dict(sys.modules, {"html.parser": None}):
            reloaded = importlib.reload(cdp_client)
            assert reloaded.HTMLParser is None
            assert reloaded._strip_html_linear("<b>Hi</b> A < B") == "Hi A < B"
    finally:
        importlib.reload(cdp_client)


def test_cdp_client_evaluate_with_registry_non_dict_without_breaker() -> None:
    res = cdp_client.evaluate_with_registry("return null;", eval_fn=lambda *a, **k: "not-a-dict", use_breaker=False)
    assert res == {"ok": False, "error": "CDP returned no result"}


# ---------------------------------------------------------------------------
# 14. py_modules/integrations/cdp/player.py
# ---------------------------------------------------------------------------


def test_validate_jam_join_url_rejects_malformed_urlsplit() -> None:
    assert cdp_player._validate_jam_join_url("https://[invalid-ipv6") is None


# ---------------------------------------------------------------------------
# 15. Unreachable defensive line noted for report:
# py_modules/integrations/steam/mode.py line 118 (`return "headless"`) and
# branch [115, 118] are unreachable because line 106 already returns "headless"
# when all four env vars are empty, and lines 109 & 112 cover gamescope/xdg_desktop.
# ---------------------------------------------------------------------------
