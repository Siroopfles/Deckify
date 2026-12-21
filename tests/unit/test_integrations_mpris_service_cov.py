"""Focused unit tests closing line and branch coverage gaps in mpris/service.py."""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from py_modules.integrations.mpris import dbus_wire as dw
from py_modules.integrations.mpris.service import MprisDbusSession


class _FakeWriter:
    def __init__(self) -> None:
        self.buffer = bytearray()
        self.closed = False

    def write(self, data: bytes) -> None:
        self.buffer.extend(data)

    async def drain(self) -> None:
        return None

    def close(self) -> None:
        self.closed = True

    async def wait_closed(self) -> None:
        return None

    def messages(self) -> list[dict]:
        out = []
        pos = 0
        raw = bytes(self.buffer)
        while pos < len(raw):
            msg = dw.unpack_dbus_message(raw[pos:])
            import struct

            body_len, _, fields_len = struct.unpack_from("<III", raw, pos + 4)
            fields_end = 16 + fields_len
            pad_len = (8 - (fields_end % 8)) % 8
            pos += fields_end + pad_len + body_len
            out.append(msg)
        return out


def _make_call(
    path: str,
    iface: str,
    member: str,
    sig: str = "",
    args: list | tuple = (),
    serial: int = 10,
    flags: int = 0,
    sender: str = ":1.99",
) -> dict:
    return {
        "type": dw.MSG_METHOD_CALL,
        "flags": flags,
        "serial": serial,
        "fields": {
            dw.HDR_PATH: path,
            dw.HDR_INTERFACE: iface,
            dw.HDR_MEMBER: member,
            dw.HDR_SENDER: sender,
        },
        "signature": sig,
        "args": list(args),
    }


class TestMprisDbusSessionAuthAndRegister:
    @pytest.mark.asyncio
    async def test_authenticate_failure_raises(self):
        reader = asyncio.StreamReader()
        reader.feed_data(b"REJECTED EXTERNAL\r\n")
        session = MprisDbusSession(reader, _FakeWriter(), uid=1000)
        with pytest.raises(RuntimeError, match="auth failed"):
            await session.authenticate()

    @pytest.mark.asyncio
    async def test_register_fails_on_non_owner_reply_code(self):
        reader = asyncio.StreamReader()
        reader.feed_data(b"OK deadbeef\r\n")
        writer = _FakeWriter()
        session = MprisDbusSession(reader, writer, uid=1000)

        async def fake_call_method(dest, path, iface, member, **kwargs):
            if member == "Hello":
                return [":1.42"]
            if member == "RequestName":
                return [3]  # EXISTS (not 1 or 4)
            return []

        with (
            patch.object(session, "call_method", side_effect=fake_call_method),
            pytest.raises(RuntimeError, match="returned code 3"),
        ):
            await session.register()
        assert session.bus_registered is False
        assert writer.closed is True

    @pytest.mark.asyncio
    async def test_get_position_us_while_playing_and_empty_emit(self):
        writer = _FakeWriter()
        session = MprisDbusSession(asyncio.StreamReader(), writer, uid=1000)
        session._playback_status = "Playing"
        session.update_position_anchor(5000)
        assert session.get_position_us() >= 5000
        await session.emit_properties_changed({})
        assert writer.buffer == b""


class TestMprisDbusSessionMethodCalls:
    @pytest.mark.asyncio
    async def test_unknown_object_and_peer_and_introspect(self):
        writer = _FakeWriter()
        session = MprisDbusSession(asyncio.StreamReader(), writer, uid=1000)

        await session._handle_method_call(
            _make_call("/wrong/path", dw.DBUS_PEER_IFACE, "Ping", serial=1)
        )
        await session._handle_method_call(
            _make_call("/wrong/path", dw.DBUS_PEER_IFACE, "Ping", serial=2, flags=dw.FLAG_NO_REPLY_EXPECTED)
        )
        await session._handle_method_call(
            _make_call(dw.MPRIS_OBJECT_PATH, dw.DBUS_PEER_IFACE, "Ping", serial=3)
        )
        await session._handle_method_call(
            _make_call(dw.MPRIS_OBJECT_PATH, dw.DBUS_PEER_IFACE, "GetMachineId", serial=4)
        )
        await session._handle_method_call(
            _make_call(dw.MPRIS_OBJECT_PATH, dw.DBUS_INTROSPECTABLE_IFACE, "Introspect", serial=5)
        )
        await session._handle_method_call(
            _make_call(dw.MPRIS_OBJECT_PATH, dw.MPRIS_ROOT_IFACE, "Raise", serial=6)
        )
        await session._handle_method_call(
            _make_call(dw.MPRIS_OBJECT_PATH, "com.example.NoSuch", "Boom", serial=7)
        )

        msgs = writer.messages()
        assert len(msgs) == 6
        assert msgs[0]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.UnknownObject"
        assert msgs[1]["type"] == dw.MSG_METHOD_RETURN
        assert msgs[2]["args"] == [session.machine_id]
        assert "org.mpris.MediaPlayer2.Player" in msgs[3]["args"][0]
        assert msgs[4]["type"] == dw.MSG_METHOD_RETURN
        assert msgs[5]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.UnknownMethod"

    @pytest.mark.asyncio
    async def test_properties_get_getall_and_errors(self):
        writer = _FakeWriter()
        session = MprisDbusSession(asyncio.StreamReader(), writer, uid=1000)

        calls = [
            _make_call(dw.MPRIS_OBJECT_PATH, dw.DBUS_PROPERTIES_IFACE, "Get", "ss", [dw.MPRIS_ROOT_IFACE], serial=1),
            _make_call(
                dw.MPRIS_OBJECT_PATH, dw.DBUS_PROPERTIES_IFACE, "Get", "ss", [dw.MPRIS_ROOT_IFACE, "Identity"], serial=2
            ),
            _make_call(
                dw.MPRIS_OBJECT_PATH, dw.DBUS_PROPERTIES_IFACE, "Get", "ss", ["com.unknown", "X"], serial=3
            ),
            _make_call(
                dw.MPRIS_OBJECT_PATH, dw.DBUS_PROPERTIES_IFACE, "Get", "ss", [dw.MPRIS_PLAYER_IFACE, "NoProp"], serial=4
            ),
            _make_call(dw.MPRIS_OBJECT_PATH, dw.DBUS_PROPERTIES_IFACE, "GetAll", "s", [], serial=5),
            _make_call(dw.MPRIS_OBJECT_PATH, dw.DBUS_PROPERTIES_IFACE, "GetAll", "s", [dw.MPRIS_ROOT_IFACE], serial=6),
            _make_call(dw.MPRIS_OBJECT_PATH, dw.DBUS_PROPERTIES_IFACE, "GetAll", "s", [""], serial=7),
            _make_call(dw.MPRIS_OBJECT_PATH, dw.DBUS_PROPERTIES_IFACE, "GetAll", "s", ["com.unknown"], serial=8),
        ]
        for call in calls:
            await session._handle_method_call(call)

        msgs = writer.messages()
        assert msgs[0]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.InvalidArgs"
        assert msgs[1]["args"] == [("s", "Deckify")]
        assert msgs[2]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.UnknownInterface"
        assert msgs[3]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.UnknownProperty"
        assert msgs[4]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.InvalidArgs"
        assert msgs[5]["args"][0]["Identity"] == ("s", "Deckify")
        assert "PlaybackStatus" in msgs[6]["args"][0] and "Identity" in msgs[6]["args"][0]
        assert msgs[7]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.UnknownInterface"

    @pytest.mark.asyncio
    async def test_properties_set_variants_and_errors(self):
        dispatched: list[dict] = []

        async def on_cmd(cmd: dict) -> None:
            dispatched.append(cmd)

        writer = _FakeWriter()
        session = MprisDbusSession(asyncio.StreamReader(), writer, on_command=on_cmd, uid=1000)

        calls = [
            _make_call(dw.MPRIS_OBJECT_PATH, dw.DBUS_PROPERTIES_IFACE, "Set", "ssv", ["a", "b"], serial=1),
            _make_call(
                dw.MPRIS_OBJECT_PATH,
                dw.DBUS_PROPERTIES_IFACE,
                "Set",
                "ssv",
                [dw.MPRIS_ROOT_IFACE, "Fullscreen", ("b", True)],
                serial=2,
            ),
            _make_call(
                dw.MPRIS_OBJECT_PATH,
                dw.DBUS_PROPERTIES_IFACE,
                "Set",
                "ssv",
                ["com.unknown", "X", ("b", True)],
                serial=3,
            ),
            _make_call(
                dw.MPRIS_OBJECT_PATH,
                dw.DBUS_PROPERTIES_IFACE,
                "Set",
                "ssv",
                [dw.MPRIS_PLAYER_IFACE, "Volume", ("d", 1.5)],
                serial=4,
            ),
            _make_call(
                dw.MPRIS_OBJECT_PATH,
                dw.DBUS_PROPERTIES_IFACE,
                "Set",
                "ssv",
                [dw.MPRIS_PLAYER_IFACE, "Shuffle", True],
                serial=5,
            ),
            _make_call(
                dw.MPRIS_OBJECT_PATH,
                dw.DBUS_PROPERTIES_IFACE,
                "Set",
                "ssv",
                [dw.MPRIS_PLAYER_IFACE, "LoopStatus", ("s", "Invalid")],
                serial=6,
            ),
            _make_call(
                dw.MPRIS_OBJECT_PATH,
                dw.DBUS_PROPERTIES_IFACE,
                "Set",
                "ssv",
                [dw.MPRIS_PLAYER_IFACE, "LoopStatus", ("s", "Playlist")],
                serial=7,
            ),
            _make_call(
                dw.MPRIS_OBJECT_PATH,
                dw.DBUS_PROPERTIES_IFACE,
                "Set",
                "ssv",
                [dw.MPRIS_PLAYER_IFACE, "Rate", ("d", 1.0)],
                serial=8,
            ),
            _make_call(
                dw.MPRIS_OBJECT_PATH,
                dw.DBUS_PROPERTIES_IFACE,
                "Set",
                "ssv",
                [dw.MPRIS_PLAYER_IFACE, "CanPlay", ("b", False)],
                serial=9,
            ),
        ]
        for call in calls:
            await session._handle_method_call(call)

        msgs = writer.messages()
        assert msgs[0]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.InvalidArgs"
        assert msgs[1]["type"] == dw.MSG_METHOD_RETURN
        assert msgs[2]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.UnknownInterface"
        assert msgs[5]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.InvalidArgs"
        assert msgs[8]["fields"][dw.HDR_ERROR_NAME] == "org.freedesktop.DBus.Error.PropertyReadOnly"
        assert session._volume == 1.0
        assert session._shuffle is True
        assert session._loop_status == "Playlist"
        assert len(dispatched) == 3

    @pytest.mark.asyncio
    async def test_player_arg_errors_and_exception_handler(self):
        async def failing_cmd(_cmd: dict) -> None:
            raise RuntimeError("boom")

        writer = _FakeWriter()
        session = MprisDbusSession(asyncio.StreamReader(), writer, on_command=failing_cmd, uid=1000)

        await session._handle_method_call(
            _make_call(dw.MPRIS_OBJECT_PATH, dw.MPRIS_PLAYER_IFACE, "Seek", "x", [], serial=1)
        )
        await session._handle_method_call(
            _make_call(dw.MPRIS_OBJECT_PATH, dw.MPRIS_PLAYER_IFACE, "SetPosition", "ox", ["/t"], serial=2)
        )
        await session._handle_method_call(
            _make_call(dw.MPRIS_OBJECT_PATH, dw.MPRIS_PLAYER_IFACE, "OpenUri", "s", [], serial=3)
        )
        await session._handle_method_call(
            _make_call(dw.MPRIS_OBJECT_PATH, dw.MPRIS_PLAYER_IFACE, "Play", serial=4)
        )
        await session._handle_method_call(
            _make_call(
                dw.MPRIS_OBJECT_PATH,
                dw.MPRIS_PLAYER_IFACE,
                "Play",
                serial=5,
                flags=dw.FLAG_NO_REPLY_EXPECTED,
            )
        )

        msgs = writer.messages()
        assert [m["fields"][dw.HDR_ERROR_NAME] for m in msgs] == [
            "org.freedesktop.DBus.Error.InvalidArgs",
            "org.freedesktop.DBus.Error.InvalidArgs",
            "org.freedesktop.DBus.Error.InvalidArgs",
            "org.freedesktop.DBus.Error.Failed",
        ]


class TestMprisDbusSessionRunAndClose:
    @pytest.mark.asyncio
    async def test_run_handles_error_reply_and_protocol_error(self):
        reader = asyncio.StreamReader()
        err_msg = dw.pack_dbus_message(
            dw.MSG_ERROR,
            2,
            {dw.HDR_REPLY_SERIAL: 7, dw.HDR_ERROR_NAME: "org.example.Err"},
            signature="s",
            args=["nope"],
        )
        reader.feed_data(err_msg)
        # Follow with invalid endianness byte to trigger DbusProtocolError exit
        reader.feed_data(b"B\x01\x00\x01" + b"\x00" * 12)
        reader.feed_eof()

        session = MprisDbusSession(reader, _FakeWriter(), uid=1000)
        fut = asyncio.get_running_loop().create_future()
        pending_orphan = asyncio.get_running_loop().create_future()
        session._pending[7] = fut
        session._pending[8] = pending_orphan

        await session.run()
        with pytest.raises(RuntimeError, match="org.example.Err: nope"):
            fut.result()
        with pytest.raises(ConnectionError, match="closed"):
            pending_orphan.result()

    @pytest.mark.asyncio
    async def test_run_handles_malformed_frame_value_error(self):
        reader = asyncio.StreamReader()
        session = MprisDbusSession(reader, _FakeWriter(), uid=1000)
        with patch(
            "py_modules.integrations.mpris.service.read_dbus_message_from_stream",
            side_effect=ValueError("bad frame"),
        ):
            await session.run()
        assert session.bus_registered is False

    @pytest.mark.asyncio
    async def test_run_handles_generic_exception_and_closes_pending(self):
        reader = asyncio.StreamReader()
        session = MprisDbusSession(reader, _FakeWriter(), uid=1000)
        pending = asyncio.get_running_loop().create_future()
        session._pending[1] = pending
        with patch(
            "py_modules.integrations.mpris.service.read_dbus_message_from_stream",
            side_effect=RuntimeError("unexpected"),
        ):
            await session.run()
        with pytest.raises(ConnectionError):
            pending.result()

    @pytest.mark.asyncio
    async def test_close_cancels_reader_and_pending_futures(self):
        writer = _FakeWriter()
        session = MprisDbusSession(asyncio.StreamReader(), writer, uid=1000)
        pending = asyncio.get_running_loop().create_future()
        session._pending[99] = pending
        session._reader_task = asyncio.create_task(asyncio.Event().wait())
        await session.close()
        assert writer.closed is True
        assert pending.cancelled() is False
        with pytest.raises(ConnectionError):
            pending.result()
