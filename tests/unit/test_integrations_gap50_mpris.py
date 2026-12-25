"""Targeted Phase 50-19 coverage tests for py_modules/integrations/mpris/*."""

from __future__ import annotations

import asyncio
import struct
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.integrations.mpris import dbus_wire, service, worker_manager


# ---------------------------------------------------------------------------
# mpris/dbus_wire.py
# ---------------------------------------------------------------------------


def test_dbus_wire_signature_and_dict_entry_errors():
    # Nested struct signature exercises closing-depth branch
    assert dbus_wire._split_types("(s(ii))") == ["(s(ii))"]
    assert dbus_wire._split_types("((ii))") == ["((ii))"]

    with pytest.raises(dbus_wire.DbusProtocolError, match="Incomplete array"):
        dbus_wire._split_types("a")

    u = dbus_wire.DbusUnmarshaller(struct.pack("<I", 0) + b"\x00" * 4)
    with pytest.raises(dbus_wire.DbusProtocolError, match="Unclosed dict entry"):
        u.read("a{sv")


def test_dbus_wire_unpack_header_malformed_fields():
    raw = dbus_wire.pack_dbus_message(
        dbus_wire.MSG_METHOD_CALL,
        1,
        {dbus_wire.HDR_SIGNATURE: "s"},
        "s",
        ["hi"],
    )
    msg = dbus_wire.unpack_dbus_message(raw)
    assert msg["args"] == ["hi"]


# ---------------------------------------------------------------------------
# mpris/service.py
# ---------------------------------------------------------------------------


def test_mpris_service_dispatch_and_no_reply_branches():
    async def run():
        writer = MagicMock()
        writer.write = MagicMock()
        writer.drain = AsyncMock()
        writer.close = MagicMock()
        writer.wait_closed = AsyncMock()

        reader = MagicMock()
        session = service.MprisDbusSession(reader, writer, on_command=None)
        await session._dispatch_command({"type": "method", "method": "Play"})

        # Send reply / error without destination
        await session._send_reply(1, "")
        await session._send_error(1, "", "org.freedesktop.DBus.Error.Failed", "err")
        assert writer.write.call_count == 2

        # Method calls with NO_REPLY_EXPECTED flag set
        base_msg = {
            "type": dbus_wire.MSG_METHOD_CALL,
            "flags": dbus_wire.FLAG_NO_REPLY_EXPECTED,
            "serial": 10,
            "fields": {
                dbus_wire.HDR_SENDER: ":1.1",
                dbus_wire.HDR_PATH: service.MPRIS_OBJECT_PATH,
                dbus_wire.HDR_INTERFACE: dbus_wire.DBUS_PEER_IFACE,
                dbus_wire.HDR_MEMBER: "Ping",
            },
            "args": [],
        }
        await session._handle_method_call(base_msg)

        for iface, member, args in [
            (dbus_wire.DBUS_PEER_IFACE, "GetMachineId", []),
            (dbus_wire.DBUS_INTROSPECTABLE_IFACE, "Introspect", []),
            (dbus_wire.DBUS_PROPERTIES_IFACE, "Get", ["bad.Iface", "X"]),
            (dbus_wire.DBUS_PROPERTIES_IFACE, "Get", [service.MPRIS_ROOT_IFACE, "NoSuchProp"]),
            (dbus_wire.DBUS_PROPERTIES_IFACE, "Get", [service.MPRIS_PLAYER_IFACE, "PlaybackStatus"]),
            (dbus_wire.DBUS_PROPERTIES_IFACE, "GetAll", ["bad.Iface"]),
            (dbus_wire.DBUS_PROPERTIES_IFACE, "GetAll", [service.MPRIS_PLAYER_IFACE]),
            (dbus_wire.DBUS_PROPERTIES_IFACE, "Set", [service.MPRIS_ROOT_IFACE, "Fullscreen", ("b", True)]),
            (dbus_wire.DBUS_PROPERTIES_IFACE, "Set", ["bad.Iface", "X", ("s", "y")]),
            (dbus_wire.DBUS_PROPERTIES_IFACE, "Set", [service.MPRIS_PLAYER_IFACE, "CanPlay", ("b", False)]),
            (dbus_wire.DBUS_PROPERTIES_IFACE, "Set", [service.MPRIS_PLAYER_IFACE, "Shuffle", ("b", True)]),
            (service.MPRIS_ROOT_IFACE, "Raise", []),
            (service.MPRIS_PLAYER_IFACE, "Play", []),
            (service.MPRIS_PLAYER_IFACE, "Seek", [1000]),
            (service.MPRIS_PLAYER_IFACE, "SetPosition", ["/obj", 1000]),
            (service.MPRIS_PLAYER_IFACE, "OpenUri", ["spotify:track:123"]),
            (service.MPRIS_PLAYER_IFACE, "NoSuchMethod", []),
            (service.MPRIS_PLAYER_IFACE, "Seek", []),
        ]:
            m = dict(base_msg)
            m["fields"] = {**base_msg["fields"], dbus_wire.HDR_INTERFACE: iface, dbus_wire.HDR_MEMBER: member}
            m["args"] = args
            await session._handle_method_call(m)

        await session.close()
        assert writer.close.called

    asyncio.run(run())


def test_mpris_service_reader_incomplete_read(monkeypatch):
    async def run():
        writer = MagicMock()
        writer.close = MagicMock()
        writer.wait_closed = AsyncMock()
        session = service.MprisDbusSession(MagicMock(), writer, on_command=None)

        async def raise_incomplete(_reader):
            raise asyncio.IncompleteReadError(b"", 16)

        monkeypatch.setattr(service, "read_dbus_message_from_stream", raise_incomplete)
        await session.run()
        assert session._pending == {}

    asyncio.run(run())


# ---------------------------------------------------------------------------
# mpris/worker_manager.py
# ---------------------------------------------------------------------------


def test_worker_manager_helpers_and_inprocess_fallback(monkeypatch):
    cls = worker_manager._get_dbus_session_cls()
    assert cls is service.MprisDbusSession

    assert worker_manager._parse_unix_bus_socket("tcp:host=127.0.0.1,port=1234") is None
    assert worker_manager._parse_unix_bus_socket("unix:abstract=/tmp/foo") is None
    assert worker_manager._parse_spotify_open_uri("spotify:invalid:123") is None

    async def run():
        plugin = MagicMock()
        plugin._settings = {"mpris_enabled": True, "mpris_auto_proxy": False}
        plugin._poll_volume = 50
        plugin._repeat_state = "off"
        plugin._poll_progress_ms = 0
        plugin.seek_playback = AsyncMock()
        plugin.set_volume = AsyncMock()
        plugin.set_shuffle = AsyncMock()
        plugin.set_repeat = AsyncMock()
        plugin.play_tracks = AsyncMock()

        mgr = worker_manager.MprisBridge(plugin)
        # Force non-root path -> _start_inprocess_session
        monkeypatch.setattr(worker_manager.os, "geteuid", lambda: 1000)

        fake_session = MagicMock()
        fake_session.bus_registered = False
        fake_session.register = AsyncMock()
        fake_session.close = AsyncMock()
        monkeypatch.setattr(worker_manager, "_get_dbus_session_cls", lambda: lambda *_a, **_kw: fake_session)
        monkeypatch.setattr(
            worker_manager.asyncio,
            "open_unix_connection",
            AsyncMock(return_value=(MagicMock(), MagicMock())),
        )
        monkeypatch.setattr(worker_manager, "_parse_unix_bus_socket", lambda _a: "/tmp/fake.sock")

        await mgr._start_inprocess_session()
        assert mgr._running is False
        assert mgr._bus_registered is False

        # _start_inprocess_session failure when session.register raises closes session
        fake_session.register = AsyncMock(side_effect=RuntimeError("reg fail"))
        await mgr._start_inprocess_session()
        assert mgr._bus_registered is False
        assert mgr._running is False

        # Worker stdin write error is suppressed
        bad_proc = MagicMock()
        bad_proc.stdin = MagicMock()
        bad_proc.stdin.write = MagicMock(side_effect=BrokenPipeError("pipe"))
        bad_proc.stdin.drain = AsyncMock()
        mgr._worker_proc = bad_proc
        await mgr.notify_seeked(500)
        await mgr.sync_from_plugin()

    asyncio.run(run())
