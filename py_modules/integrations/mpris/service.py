"""MPRIS D-Bus service lifecycle, Properties/Player handlers, and UID 1000 bridge."""

import asyncio
import contextlib
import json
import os
import posixpath
import re
import shutil
import struct
import subprocess
import time
import urllib.parse
from collections.abc import Callable
from pathlib import Path
from typing import Any

from py_modules.core import resilience
from py_modules.core.config import (
    DBUS_SESSION_BUS_ADDRESS,
    DECK_USER,
    _build_deck_command,
    _exec,
)
from py_modules.core.decky_shim import decky
from py_modules.core.supervisor import spawn_supervised
from py_modules.integrations.mpris.dbus_wire import (
    DBUS_IFACE,
    DBUS_INTROSPECTABLE_IFACE,
    DBUS_OBJECT_PATH,
    DBUS_PEER_IFACE,
    DBUS_PROPERTIES_IFACE,
    FLAG_NO_REPLY_EXPECTED,
    HDR_DESTINATION,
    HDR_ERROR_NAME,
    HDR_INTERFACE,
    HDR_MEMBER,
    HDR_PATH,
    HDR_REPLY_SERIAL,
    HDR_SENDER,
    INTROSPECT_XML,
    MPRIS_BUS_NAME,
    MPRIS_OBJECT_PATH,
    MPRIS_PLAYER_IFACE,
    MPRIS_ROOT_IFACE,
    MSG_ERROR,
    MSG_METHOD_CALL,
    MSG_METHOD_RETURN,
    MSG_SIGNAL,
    NO_TRACK_PATH,
    DbusProtocolError,
    build_mpris_metadata,
    format_mpris_track_id,
    pack_dbus_message,
    read_dbus_message_from_stream,
)
from py_modules.integrations.mpris.dbus_wire import (
    HDR_SIGNATURE as HDR_SIGNATURE,
)
from py_modules.integrations.mpris.dbus_wire import (
    MAX_DBUS_BODY_BYTES as MAX_DBUS_BODY_BYTES,
)
from py_modules.integrations.mpris.dbus_wire import (
    DbusMarshaller as DbusMarshaller,
)
from py_modules.integrations.mpris.dbus_wire import (
    DbusUnmarshaller as DbusUnmarshaller,
)
from py_modules.integrations.mpris.dbus_wire import (
    unpack_dbus_message as unpack_dbus_message,
)


class MprisDbusSession:
    """Pure-Python asyncio D-Bus session managing org.mpris.MediaPlayer2.deckify."""

    def __init__(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
        on_command: Callable[[dict[str, Any]], Any] | None = None,
        uid: int | None = None,
        machine_id: str = "deckify0000000000000000000000000",
    ) -> None:
        self.reader = reader
        self.writer = writer
        self.on_command = on_command
        self.uid = (
            uid
            if uid is not None
            else (
                os.geteuid()
                if hasattr(os, "geteuid")
                else (os.getuid() if hasattr(os, "getuid") else 1000)
            )
        )
        self.machine_id = machine_id
        self._serial = 1
        self._pending: dict[int, asyncio.Future] = {}
        self._write_lock = asyncio.Lock()
        self._reader_task: asyncio.Task | None = None
        self.unique_name: str = ""
        self.bus_registered: bool = False

        # MPRIS2 state
        self._playback_status: str = "Stopped"
        self._loop_status: str = "None"
        self._shuffle: bool = False
        self._volume: float = 1.0
        self._metadata: dict[str, tuple[str, Any]] = {"mpris:trackid": ("o", NO_TRACK_PATH)}
        self._position_us: int = 0
        self._position_anchor_mono: float = time.monotonic()

    def _next_serial(self) -> int:
        s = self._serial
        self._serial += 1
        return s

    async def _send_raw(self, data: bytes) -> None:
        async with self._write_lock:
            self.writer.write(data)
            await self.writer.drain()

    async def authenticate(self) -> None:
        """Perform D-Bus SASL EXTERNAL handshake over stream."""
        hex_uid = str(self.uid).encode("ascii").hex()
        self.writer.write(b"\x00AUTH EXTERNAL " + hex_uid.encode("ascii") + b"\r\n")
        await self.writer.drain()
        line = await self.reader.readline()
        if not line.startswith(b"OK "):
            raise RuntimeError(f"D-Bus SASL EXTERNAL auth failed: {line!r}")
        self.writer.write(b"BEGIN\r\n")
        await self.writer.drain()

    async def call_method(
        self,
        destination: str,
        path: str,
        interface: str,
        member: str,
        signature: str = "",
        args: list[Any] | tuple[Any, ...] = (),
        timeout: float = 5.0,
    ) -> list[Any]:
        serial = self._next_serial()
        loop = asyncio.get_running_loop()
        fut: asyncio.Future = loop.create_future()
        self._pending[serial] = fut
        msg = pack_dbus_message(
            MSG_METHOD_CALL,
            serial,
            {
                HDR_PATH: path,
                HDR_INTERFACE: interface,
                HDR_MEMBER: member,
                HDR_DESTINATION: destination,
            },
            signature=signature,
            args=args,
        )
        try:
            await self._send_raw(msg)
            return await asyncio.wait_for(fut, timeout=timeout)
        finally:
            self._pending.pop(serial, None)

    async def register(self) -> None:
        """Authenticate, start reader loop, call Hello, and RequestName for MPRIS_BUS_NAME."""
        try:
            await self.authenticate()
            self._reader_task = spawn_supervised(self, "mpris_dbus_reader", self.run)
            hello_res = await self.call_method(DBUS_IFACE, DBUS_OBJECT_PATH, DBUS_IFACE, "Hello")
            self.unique_name = str(hello_res[0]) if hello_res else ""
            # Flags: ALLOW_REPLACEMENT (1) | REPLACE_EXISTING (2) | DO_NOT_QUEUE (4) = 0x7
            req_res = await self.call_method(
                DBUS_IFACE,
                DBUS_OBJECT_PATH,
                DBUS_IFACE,
                "RequestName",
                signature="su",
                args=[MPRIS_BUS_NAME, 0x7],
            )
            reply_code = req_res[0] if req_res else 0
            # 1 = PRIMARY_OWNER, 4 = ALREADY_OWNER
            if reply_code not in (1, 4):
                raise RuntimeError(f"RequestName({MPRIS_BUS_NAME}) returned code {reply_code}")
            self.bus_registered = True
        except BaseException:
            await self.close()
            raise

    def get_position_us(self) -> int:
        if self._playback_status == "Playing":
            elapsed_us = max(0, int((time.monotonic() - self._position_anchor_mono) * 1_000_000))
            return self._position_us + elapsed_us
        return self._position_us

    def update_position_anchor(self, position_us: int) -> None:
        self._position_us = max(0, int(position_us))
        self._position_anchor_mono = time.monotonic()

    def get_root_properties(self) -> dict[str, tuple[str, Any]]:
        return {
            "CanQuit": ("b", False),
            "Fullscreen": ("b", False),
            "CanSetFullscreen": ("b", False),
            "CanRaise": ("b", False),
            "HasTrackList": ("b", False),
            "Identity": ("s", "Deckify"),
            "DesktopEntry": ("s", "deckify"),
            "SupportedUriSchemes": ("as", ["spotify"]),
            "SupportedMimeTypes": ("as", ["x-scheme-handler/spotify"]),
        }

    def get_player_properties(self) -> dict[str, tuple[str, Any]]:
        has_track = self._metadata.get("mpris:trackid", ("o", NO_TRACK_PATH))[1] != NO_TRACK_PATH
        can_control = True
        return {
            "PlaybackStatus": ("s", self._playback_status),
            "LoopStatus": ("s", self._loop_status),
            "Rate": ("d", 1.0),
            "Shuffle": ("b", self._shuffle),
            "Metadata": ("a{sv}", self._metadata),
            "Volume": ("d", self._volume),
            "Position": ("x", self.get_position_us()),
            "MinimumRate": ("d", 1.0),
            "MaximumRate": ("d", 1.0),
            "CanGoNext": ("b", True),
            "CanGoPrevious": ("b", True),
            "CanPlay": ("b", True),
            "CanPause": ("b", True),
            "CanSeek": ("b", has_track),
            "CanControl": ("b", can_control),
        }

    async def emit_properties_changed(
        self,
        changed_props: dict[str, tuple[str, Any]],
        invalidated: list[str] | None = None,
    ) -> None:
        if not changed_props and not invalidated:
            return
        msg = pack_dbus_message(
            MSG_SIGNAL,
            self._next_serial(),
            {
                HDR_PATH: MPRIS_OBJECT_PATH,
                HDR_INTERFACE: DBUS_PROPERTIES_IFACE,
                HDR_MEMBER: "PropertiesChanged",
            },
            signature="sa{sv}as",
            args=[MPRIS_PLAYER_IFACE, changed_props, invalidated or []],
        )
        await self._send_raw(msg)

    async def emit_seeked(self, position_us: int) -> None:
        self.update_position_anchor(position_us)
        msg = pack_dbus_message(
            MSG_SIGNAL,
            self._next_serial(),
            {
                HDR_PATH: MPRIS_OBJECT_PATH,
                HDR_INTERFACE: MPRIS_PLAYER_IFACE,
                HDR_MEMBER: "Seeked",
            },
            signature="x",
            args=[max(0, int(position_us))],
        )
        await self._send_raw(msg)

    async def _send_reply(
        self,
        reply_serial: int,
        destination: str | None,
        signature: str = "",
        args: list[Any] | tuple[Any, ...] = (),
    ) -> None:
        fields: dict[int, Any] = {HDR_REPLY_SERIAL: reply_serial}
        if destination:
            fields[HDR_DESTINATION] = destination
        msg = pack_dbus_message(
            MSG_METHOD_RETURN,
            self._next_serial(),
            fields,
            signature=signature,
            args=args,
        )
        await self._send_raw(msg)

    async def _send_error(
        self,
        reply_serial: int,
        destination: str | None,
        error_name: str,
        error_message: str,
    ) -> None:
        fields: dict[int, Any] = {
            HDR_ERROR_NAME: error_name,
            HDR_REPLY_SERIAL: reply_serial,
        }
        if destination:
            fields[HDR_DESTINATION] = destination
        msg = pack_dbus_message(
            MSG_ERROR,
            self._next_serial(),
            fields,
            signature="s",
            args=[error_message],
        )
        await self._send_raw(msg)

    async def _dispatch_command(self, cmd: dict[str, Any]) -> None:
        if not self.on_command:
            return
        res = self.on_command(cmd)
        if asyncio.iscoroutine(res):
            await res

    async def _handle_method_call(self, msg: dict[str, Any]) -> None:
        fields = msg["fields"]
        serial = msg["serial"]
        no_reply = bool(msg["flags"] & FLAG_NO_REPLY_EXPECTED)
        sender = fields.get(HDR_SENDER)
        path = fields.get(HDR_PATH, "")
        iface = fields.get(HDR_INTERFACE, "")
        member = fields.get(HDR_MEMBER, "")
        args = msg["args"]

        if path != MPRIS_OBJECT_PATH:
            if not no_reply:
                await self._send_error(
                    serial, sender, "org.freedesktop.DBus.Error.UnknownObject", f"Unknown object: {path}"
                )
            return

        try:
            if iface == DBUS_PEER_IFACE:
                if member == "Ping":
                    if not no_reply:
                        await self._send_reply(serial, sender)
                    return
                if member == "GetMachineId":
                    if not no_reply:
                        await self._send_reply(serial, sender, "s", [self.machine_id])
                    return

            if iface == DBUS_INTROSPECTABLE_IFACE and member == "Introspect":
                if not no_reply:
                    await self._send_reply(serial, sender, "s", [INTROSPECT_XML])
                return

            if iface == DBUS_PROPERTIES_IFACE:
                if member == "Get":
                    if len(args) != 2:
                        raise ValueError("Properties.Get expects (iface, prop)")
                    target_iface, prop_name = str(args[0]), str(args[1])
                    if target_iface == MPRIS_ROOT_IFACE:
                        props = self.get_root_properties()
                    elif target_iface == MPRIS_PLAYER_IFACE:
                        props = self.get_player_properties()
                    else:
                        if not no_reply:
                            await self._send_error(
                                serial,
                                sender,
                                "org.freedesktop.DBus.Error.UnknownInterface",
                                f"Unknown interface: {target_iface}",
                            )
                        return
                    if prop_name not in props:
                        if not no_reply:
                            await self._send_error(
                                serial,
                                sender,
                                "org.freedesktop.DBus.Error.UnknownProperty",
                                f"Unknown property: {prop_name}",
                            )
                        return
                    if not no_reply:
                        await self._send_reply(serial, sender, "v", [props[prop_name]])
                    return

                if member == "GetAll":
                    if len(args) != 1:
                        raise ValueError("Properties.GetAll expects (iface)")
                    target_iface = str(args[0])
                    if target_iface == MPRIS_ROOT_IFACE:
                        props = self.get_root_properties()
                    elif target_iface == MPRIS_PLAYER_IFACE:
                        props = self.get_player_properties()
                    elif target_iface == "":
                        props = {**self.get_root_properties(), **self.get_player_properties()}
                    else:
                        if not no_reply:
                            await self._send_error(
                                serial,
                                sender,
                                "org.freedesktop.DBus.Error.UnknownInterface",
                                f"Unknown interface: {target_iface}",
                            )
                        return
                    if not no_reply:
                        await self._send_reply(serial, sender, "a{sv}", [props])
                    return

                if member == "Set":
                    if len(args) != 3:
                        raise ValueError("Properties.Set expects (iface, prop, value)")
                    target_iface, prop_name, variant = str(args[0]), str(args[1]), args[2]
                    val = variant[1] if isinstance(variant, tuple) and len(variant) == 2 else variant
                    if target_iface == MPRIS_ROOT_IFACE and prop_name == "Fullscreen":
                        if not no_reply:
                            await self._send_reply(serial, sender)
                        return
                    if target_iface != MPRIS_PLAYER_IFACE:
                        if not no_reply:
                            await self._send_error(
                                serial,
                                sender,
                                "org.freedesktop.DBus.Error.UnknownInterface",
                                f"Unknown interface: {target_iface}",
                            )
                        return
                    if prop_name == "Volume":
                        vol = max(0.0, min(1.0, float(val)))
                        self._volume = vol
                        await self._dispatch_command({"type": "set_property", "property": "Volume", "value": vol})
                    elif prop_name == "Shuffle":
                        shuf = bool(val)
                        self._shuffle = shuf
                        await self._dispatch_command({"type": "set_property", "property": "Shuffle", "value": shuf})
                    elif prop_name == "LoopStatus":
                        loop_s = str(val)
                        if loop_s not in ("None", "Track", "Playlist"):
                            raise ValueError(f"Invalid LoopStatus: {loop_s}")
                        self._loop_status = loop_s
                        await self._dispatch_command(
                            {"type": "set_property", "property": "LoopStatus", "value": loop_s}
                        )
                    elif prop_name == "Rate":
                        pass
                    else:
                        if not no_reply:
                            await self._send_error(
                                serial,
                                sender,
                                "org.freedesktop.DBus.Error.PropertyReadOnly",
                                f"Property not writable: {prop_name}",
                            )
                        return
                    if not no_reply:
                        await self._send_reply(serial, sender)
                    return

            if iface == MPRIS_ROOT_IFACE and member in ("Raise", "Quit"):
                if not no_reply:
                    await self._send_reply(serial, sender)
                return

            if iface == MPRIS_PLAYER_IFACE:
                if member in ("Play", "Pause", "PlayPause", "Stop", "Next", "Previous"):
                    await self._dispatch_command({"type": "method", "method": member})
                    if not no_reply:
                        await self._send_reply(serial, sender)
                    return
                if member == "Seek":
                    if len(args) != 1:
                        raise ValueError("Seek expects (Offset)")
                    await self._dispatch_command({"type": "method", "method": "Seek", "offset_us": int(args[0])})
                    if not no_reply:
                        await self._send_reply(serial, sender)
                    return
                if member == "SetPosition":
                    if len(args) != 2:
                        raise ValueError("SetPosition expects (TrackId, Position)")
                    await self._dispatch_command(
                        {
                            "type": "method",
                            "method": "SetPosition",
                            "track_id": str(args[0]),
                            "position_us": int(args[1]),
                        }
                    )
                    if not no_reply:
                        await self._send_reply(serial, sender)
                    return
                if member == "OpenUri":
                    if len(args) != 1:
                        raise ValueError("OpenUri expects (Uri)")
                    await self._dispatch_command({"type": "method", "method": "OpenUri", "uri": str(args[0])})
                    if not no_reply:
                        await self._send_reply(serial, sender)
                    return

            if not no_reply:
                await self._send_error(
                    serial, sender, "org.freedesktop.DBus.Error.UnknownMethod", f"Unknown method: {iface}.{member}"
                )
        except (struct.error, ValueError, TypeError) as e:
            if not no_reply:
                await self._send_error(serial, sender, "org.freedesktop.DBus.Error.InvalidArgs", str(e))
        except Exception as e:
            decky.logger.error(f"MprisDbusSession error handling {iface}.{member}: {e}")
            if not no_reply:
                await self._send_error(serial, sender, "org.freedesktop.DBus.Error.Failed", str(e))

    async def run(self) -> None:
        """Read and dispatch D-Bus messages until stream EOF or cancellation."""
        try:
            while True:
                try:
                    msg = await read_dbus_message_from_stream(self.reader)
                except asyncio.IncompleteReadError:
                    break
                except DbusProtocolError as e:
                    decky.logger.warning(f"MprisDbusSession protocol framing error, closing stream: {e}")
                    break
                except (struct.error, ValueError) as e:
                    decky.logger.warning(f"MprisDbusSession malformed frame, closing stream: {e}")
                    break

                mtype = msg["type"]
                if mtype == MSG_METHOD_RETURN:
                    rserial = msg["fields"].get(HDR_REPLY_SERIAL)
                    fut = self._pending.get(rserial)
                    if fut and not fut.done():
                        fut.set_result(msg["args"])
                elif mtype == MSG_ERROR:
                    rserial = msg["fields"].get(HDR_REPLY_SERIAL)
                    fut = self._pending.get(rserial)
                    if fut and not fut.done():
                        err_name = msg["fields"].get(HDR_ERROR_NAME, "org.freedesktop.DBus.Error.Failed")
                        err_msg = msg["args"][0] if msg["args"] else err_name
                        fut.set_exception(RuntimeError(f"{err_name}: {err_msg}"))
                elif mtype == MSG_METHOD_CALL:
                    await self._handle_method_call(msg)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            decky.logger.error(f"MprisDbusSession reader loop exited: {e}")
        finally:
            self.bus_registered = False
            for fut in self._pending.values():
                if not fut.done():
                    fut.set_exception(ConnectionError("D-Bus session closed"))

    async def close(self) -> None:
        self.bus_registered = False
        reader_task = self._reader_task
        self._reader_task = None
        current_task = asyncio.current_task()
        try:
            if reader_task is not None and reader_task is not current_task and not reader_task.done():
                reader_task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await reader_task
        finally:
            for fut in list(self._pending.values()):
                if not fut.done():
                    fut.set_exception(ConnectionError("D-Bus session closed"))
            self._pending.clear()
            with contextlib.suppress(Exception):
                self.writer.close()
            wait_closed = getattr(self.writer, "wait_closed", None)
            if callable(wait_closed):
                with contextlib.suppress(asyncio.TimeoutError, Exception):
                    await asyncio.wait_for(wait_closed(), timeout=1.0)


from py_modules.integrations.mpris.worker_manager import (
    _VALID_SPOTIFY_URI_TYPES,
    MprisBridge,
    _parse_spotify_open_uri,
    _parse_unix_bus_socket,
)

__all__ = [
    "DbusMarshaller",
    "DbusUnmarshaller",
    "HDR_SIGNATURE",
    "MAX_DBUS_BODY_BYTES",
    "MprisBridge",
    "MprisDbusSession",
    "_VALID_SPOTIFY_URI_TYPES",
    "_parse_spotify_open_uri",
    "_parse_unix_bus_socket",
    "unpack_dbus_message",
]
