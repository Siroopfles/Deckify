"""Pure-Python D-Bus binary wire protocol codec and MPRIS metadata helpers."""

import asyncio
import re
import struct
from typing import Any

from py_modules.core import resilience
from py_modules.integrations.images import proxy as images

MPRIS_BUS_NAME = "org.mpris.MediaPlayer2.deckify"
MPRIS_OBJECT_PATH = "/org/mpris/MediaPlayer2"
MPRIS_ROOT_IFACE = "org.mpris.MediaPlayer2"
MPRIS_PLAYER_IFACE = "org.mpris.MediaPlayer2.Player"
DBUS_IFACE = "org.freedesktop.DBus"
DBUS_OBJECT_PATH = "/org/freedesktop/DBus"
DBUS_PROPERTIES_IFACE = "org.freedesktop.DBus.Properties"
DBUS_INTROSPECTABLE_IFACE = "org.freedesktop.DBus.Introspectable"
DBUS_PEER_IFACE = "org.freedesktop.DBus.Peer"
NO_TRACK_PATH = "/org/mpris/MediaPlayer2/NoTrack"
MAX_DBUS_BODY_BYTES = 65536
MAX_DBUS_DEPTH = 64

MSG_METHOD_CALL = 1
MSG_METHOD_RETURN = 2
MSG_ERROR = 3
MSG_SIGNAL = 4
_VALID_MSG_TYPES = (MSG_METHOD_CALL, MSG_METHOD_RETURN, MSG_ERROR, MSG_SIGNAL)


class DbusProtocolError(ValueError):
    """Raised on malformed D-Bus wire framing, truncation, or nesting depth violations."""

FLAG_NO_REPLY_EXPECTED = 0x1

HDR_PATH = 1
HDR_INTERFACE = 2
HDR_MEMBER = 3
HDR_ERROR_NAME = 4
HDR_REPLY_SERIAL = 5
HDR_DESTINATION = 6
HDR_SENDER = 7
HDR_SIGNATURE = 8

_HDR_TYPES = {
    HDR_PATH: "o",
    HDR_INTERFACE: "s",
    HDR_MEMBER: "s",
    HDR_ERROR_NAME: "s",
    HDR_REPLY_SERIAL: "u",
    HDR_DESTINATION: "s",
    HDR_SENDER: "s",
    HDR_SIGNATURE: "g",
}

INTROSPECT_XML = """<!DOCTYPE node PUBLIC "-//freedesktop//DTD D-BUS Object Introspection 1.0//EN"
"http://www.freedesktop.org/standards/dbus/1.0/introspect.dtd">
<node>
  <interface name="org.freedesktop.DBus.Introspectable">
    <method name="Introspect">
      <arg name="xml_data" type="s" direction="out"/>
    </method>
  </interface>
  <interface name="org.freedesktop.DBus.Peer">
    <method name="Ping"/>
    <method name="GetMachineId">
      <arg name="machine_uuid" type="s" direction="out"/>
    </method>
  </interface>
  <interface name="org.freedesktop.DBus.Properties">
    <method name="Get">
      <arg name="interface_name" type="s" direction="in"/>
      <arg name="property_name" type="s" direction="in"/>
      <arg name="value" type="v" direction="out"/>
    </method>
    <method name="GetAll">
      <arg name="interface_name" type="s" direction="in"/>
      <arg name="properties" type="a{sv}" direction="out"/>
    </method>
    <method name="Set">
      <arg name="interface_name" type="s" direction="in"/>
      <arg name="property_name" type="s" direction="in"/>
      <arg name="value" type="v" direction="in"/>
    </method>
    <signal name="PropertiesChanged">
      <arg name="interface_name" type="s"/>
      <arg name="changed_properties" type="a{sv}"/>
      <arg name="invalidated_properties" type="as"/>
    </signal>
  </interface>
  <interface name="org.mpris.MediaPlayer2">
    <method name="Raise"/>
    <method name="Quit"/>
    <property name="CanQuit" type="b" access="read"/>
    <property name="Fullscreen" type="b" access="readwrite"/>
    <property name="CanSetFullscreen" type="b" access="read"/>
    <property name="CanRaise" type="b" access="read"/>
    <property name="HasTrackList" type="b" access="read"/>
    <property name="Identity" type="s" access="read"/>
    <property name="DesktopEntry" type="s" access="read"/>
    <property name="SupportedUriSchemes" type="as" access="read"/>
    <property name="SupportedMimeTypes" type="as" access="read"/>
  </interface>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="Next"/>
    <method name="Previous"/>
    <method name="Pause"/>
    <method name="PlayPause"/>
    <method name="Stop"/>
    <method name="Play"/>
    <method name="Seek">
      <arg name="Offset" type="x" direction="in"/>
    </method>
    <method name="SetPosition">
      <arg name="TrackId" type="o" direction="in"/>
      <arg name="Position" type="x" direction="in"/>
    </method>
    <method name="OpenUri">
      <arg name="Uri" type="s" direction="in"/>
    </method>
    <signal name="Seeked">
      <arg name="Position" type="x"/>
    </signal>
    <property name="PlaybackStatus" type="s" access="read"/>
    <property name="LoopStatus" type="s" access="readwrite"/>
    <property name="Rate" type="d" access="readwrite"/>
    <property name="Shuffle" type="b" access="readwrite"/>
    <property name="Metadata" type="a{sv}" access="read"/>
    <property name="Volume" type="d" access="readwrite"/>
    <property name="Position" type="x" access="read"/>
    <property name="MinimumRate" type="d" access="read"/>
    <property name="MaximumRate" type="d" access="read"/>
    <property name="CanGoNext" type="b" access="read"/>
    <property name="CanGoPrevious" type="b" access="read"/>
    <property name="CanPlay" type="b" access="read"/>
    <property name="CanPause" type="b" access="read"/>
    <property name="CanSeek" type="b" access="read"/>
    <property name="CanControl" type="b" access="read"/>
  </interface>
</node>"""


def format_mpris_track_id(track_id: str | None) -> str:
    """Format a Spotify track ID into a valid D-Bus object path under /org/mpris/MediaPlayer2/Track/."""
    normalized = resilience.normalize_spotify_id(track_id)
    if not normalized:
        return NO_TRACK_PATH
    sanitized = re.sub(r"[^A-Za-z0-9_]", "_", normalized).strip("_")
    if not sanitized:
        return NO_TRACK_PATH
    return f"/org/mpris/MediaPlayer2/Track/{sanitized}"


def build_mpris_metadata(track_meta: dict | None, duration_ms: int = 0) -> dict[str, tuple[str, Any]]:
    """Build MPRIS2 Metadata a{sv} dict with mpris:length in microseconds and local file:// artUrl."""
    if not isinstance(track_meta, dict):
        return {"mpris:trackid": ("o", NO_TRACK_PATH)}
    raw_tid = track_meta.get("track_id") or track_meta.get("id")
    if not raw_tid:
        return {"mpris:trackid": ("o", NO_TRACK_PATH)}

    title = str(track_meta.get("name") or "Unknown")
    album = str(track_meta.get("album") or "")
    raw_artist = track_meta.get("artist") or "Unknown"
    if isinstance(raw_artist, list):
        artists = [str(a).strip() for a in raw_artist if str(a).strip()] or ["Unknown"]
    else:
        artists = [a.strip() for a in str(raw_artist).split(",") if a.strip()] or ["Unknown"]

    raw_dur = track_meta.get("duration_ms") or duration_ms or 0
    try:
        length_us = max(0, int(raw_dur)) * 1000
    except (TypeError, ValueError):
        length_us = 0

    meta: dict[str, tuple[str, Any]] = {
        "mpris:trackid": ("o", format_mpris_track_id(str(raw_tid))),
        "mpris:length": ("x", length_us),
        "xesam:title": ("s", title),
        "xesam:artist": ("as", artists),
        "xesam:album": ("s", album),
    }

    raw_art = track_meta.get("artwork_url") or track_meta.get("image_url") or ""
    art_url = images.get_cached_image_file_uri(str(raw_art)) if raw_art else ""
    if art_url:
        meta["mpris:artUrl"] = ("s", art_url)
    return meta


def _split_types(sig: str, _depth: int = 0) -> list[str]:
    """Split a D-Bus signature string into top-level complete types."""
    if _depth > MAX_DBUS_DEPTH:
        raise DbusProtocolError(f"D-Bus signature nesting depth exceeds limit ({MAX_DBUS_DEPTH})")
    types: list[str] = []
    i = 0
    n = len(sig)
    while i < n:
        c = sig[i]
        if c == "a":
            if i + 1 >= n:
                raise DbusProtocolError(f"Incomplete array signature: {sig}")
            if sig[i + 1] in ("(", "{"):
                close_c = ")" if sig[i + 1] == "(" else "}"
                open_c = sig[i + 1]
                depth = 0
                j = i + 1
                while j < n:
                    if sig[j] == open_c:
                        depth += 1
                    elif sig[j] == close_c:
                        depth -= 1
                        if depth == 0:
                            break
                    j += 1
                if depth != 0:
                    raise DbusProtocolError(f"Unclosed container in signature: {sig}")
                types.append(sig[i : j + 1])
                i = j + 1
            else:
                # Could be nested 'aa...' or single basic type
                sub_rest = _split_types(sig[i + 1 :], _depth + 1)
                if not sub_rest:  # pragma: no cover -- _split_types never returns empty list
                    raise DbusProtocolError(f"Incomplete array signature: {sig}")
                types.append("a" + sub_rest[0])
                i += 1 + len(sub_rest[0])
        elif c in ("(", "{"):
            close_c = ")" if c == "(" else "}"
            depth = 0
            j = i
            while j < n:
                if sig[j] == c:
                    depth += 1
                elif sig[j] == close_c:
                    depth -= 1
                    if depth == 0:
                        break
                j += 1
            if depth != 0:
                raise DbusProtocolError(f"Unclosed container in signature: {sig}")
            types.append(sig[i : j + 1])
            i = j + 1
        else:
            types.append(c)
            i += 1
    return types


def _type_alignment(sig: str) -> int:
    if not sig:
        raise DbusProtocolError("Empty D-Bus signature")
    c = sig[0]
    if c in ("y", "g", "v"):
        return 1
    if c in ("b", "u", "i", "s", "o", "a"):
        return 4
    if c in ("x", "t", "d", "(", "{"):
        return 8
    raise DbusProtocolError(f"Unsupported D-Bus type: {sig}")


class DbusMarshaller:
    """Little-Endian ('l') D-Bus wire-protocol marshaller."""

    def __init__(self) -> None:
        self.buf = bytearray()

    def align(self, boundary: int) -> None:
        if boundary <= 1:
            return
        rem = len(self.buf) % boundary
        if rem:
            self.buf.extend(b"\x00" * (boundary - rem))

    def write(self, sig: str, value: Any) -> None:
        c = sig[0]
        if c == "y":
            self.buf.append(int(value) & 0xFF)
        elif c == "b":
            self.align(4)
            self.buf.extend(struct.pack("<I", 1 if value else 0))
        elif c == "u":
            self.align(4)
            self.buf.extend(struct.pack("<I", int(value)))
        elif c == "i":
            self.align(4)
            self.buf.extend(struct.pack("<i", int(value)))
        elif c == "x":
            self.align(8)
            self.buf.extend(struct.pack("<q", int(value)))
        elif c == "t":
            self.align(8)
            self.buf.extend(struct.pack("<Q", int(value)))
        elif c == "d":
            self.align(8)
            self.buf.extend(struct.pack("<d", float(value)))
        elif c in ("s", "o"):
            self.align(4)
            encoded = str(value).encode("utf-8")
            self.buf.extend(struct.pack("<I", len(encoded)))
            self.buf.extend(encoded)
            self.buf.append(0)
        elif c == "g":
            encoded = str(value).encode("ascii")
            if len(encoded) > 255:
                raise ValueError("D-Bus signature exceeds 255 bytes")
            self.buf.append(len(encoded))
            self.buf.extend(encoded)
            self.buf.append(0)
        elif c == "v":
            v_sig, v_val = value
            self.write("g", v_sig)
            self.write(v_sig, v_val)
        elif c == "a":
            elem_sig = sig[1:]
            elem_align = _type_alignment(elem_sig)
            self.align(4)
            len_pos = len(self.buf)
            self.buf.extend(b"\x00\x00\x00\x00")
            # Always align to element alignment after length, even if empty
            self.align(elem_align)
            data_start = len(self.buf)
            if elem_sig.startswith("{"):
                # Dict a{KV}
                inner = elem_sig[1:-1]
                k_sig, v_sig = _split_types(inner)
                items = value.items() if isinstance(value, dict) else value
                for k, v in items:
                    self.align(8)
                    self.write(k_sig, k)
                    self.write(v_sig, v)
            else:
                for item in value:
                    self.write(elem_sig, item)
            byte_len = len(self.buf) - data_start
            struct.pack_into("<I", self.buf, len_pos, byte_len)
        elif c == "(":
            self.align(8)
            inner_types = _split_types(sig[1:-1])
            for t, item in zip(inner_types, value, strict=False):
                self.write(t, item)
        else:
            raise ValueError(f"Unsupported D-Bus signature: {sig}")

    def write_args(self, sig: str, args: list[Any] | tuple[Any, ...]) -> None:
        for t, v in zip(_split_types(sig), args, strict=False):
            self.write(t, v)


class DbusUnmarshaller:
    """Little-Endian ('l') D-Bus wire-protocol unmarshaller."""

    def __init__(self, data: bytes, offset: int = 0) -> None:
        self.data = data
        self.pos = offset

    def _require(self, count: int, label: str = "bytes") -> None:
        if count < 0 or self.pos + count > len(self.data):
            raise DbusProtocolError(
                f"Truncated {label}: need {count} bytes at offset {self.pos}/{len(self.data)}"
            )

    def align(self, boundary: int) -> None:
        if boundary <= 1:
            return
        rem = self.pos % boundary
        if rem:
            pad = boundary - rem
            if self.pos + pad > len(self.data):
                raise DbusProtocolError(
                    f"Truncated alignment padding ({boundary}): offset {self.pos}/{len(self.data)}"
                )
            self.pos += pad

    def read(self, sig: str, _depth: int = 0) -> Any:
        if _depth > MAX_DBUS_DEPTH:
            raise DbusProtocolError(f"D-Bus container nesting depth exceeds limit ({MAX_DBUS_DEPTH})")
        if not sig:
            raise DbusProtocolError("Empty D-Bus signature")
        c = sig[0]
        if c == "y":
            self._require(1, "byte")
            val = self.data[self.pos]
            self.pos += 1
            return val
        if c == "b":
            self.align(4)
            self._require(4, "bool")
            (raw,) = struct.unpack_from("<I", self.data, self.pos)
            self.pos += 4
            return bool(raw)
        if c == "u":
            self.align(4)
            self._require(4, "uint32")
            (val,) = struct.unpack_from("<I", self.data, self.pos)
            self.pos += 4
            return val
        if c == "i":
            self.align(4)
            self._require(4, "int32")
            (val,) = struct.unpack_from("<i", self.data, self.pos)
            self.pos += 4
            return val
        if c == "x":
            self.align(8)
            self._require(8, "int64")
            (val,) = struct.unpack_from("<q", self.data, self.pos)
            self.pos += 8
            return val
        if c == "t":
            self.align(8)
            self._require(8, "uint64")
            (val,) = struct.unpack_from("<Q", self.data, self.pos)
            self.pos += 8
            return val
        if c == "d":
            self.align(8)
            self._require(8, "double")
            (val,) = struct.unpack_from("<d", self.data, self.pos)
            self.pos += 8
            return val
        if c in ("s", "o"):
            self.align(4)
            self._require(4, "string length")
            (slen,) = struct.unpack_from("<I", self.data, self.pos)
            self.pos += 4
            if slen > MAX_DBUS_BODY_BYTES:
                raise DbusProtocolError(f"String length {slen} exceeds MAX_DBUS_BODY_BYTES")
            self._require(slen + 1, "string")
            end = self.pos + slen
            if self.data[end] != 0:
                raise DbusProtocolError("String missing terminating NUL byte")
            try:
                val = self.data[self.pos : end].decode("utf-8")
            except UnicodeDecodeError as e:
                raise DbusProtocolError(f"Invalid UTF-8 in D-Bus string: {e}") from e
            self.pos = end + 1
            return val
        if c == "g":
            self._require(1, "signature length")
            slen = self.data[self.pos]
            self.pos += 1
            self._require(slen + 1, "signature body")
            end = self.pos + slen
            if self.data[end] != 0:
                raise DbusProtocolError("Signature missing terminating NUL byte")
            try:
                val = self.data[self.pos : end].decode("ascii")
            except UnicodeDecodeError as e:
                raise DbusProtocolError(f"Invalid ASCII in D-Bus signature: {e}") from e
            self.pos = end + 1
            return val
        if c == "v":
            v_sig = self.read("g", _depth + 1)
            v_types = _split_types(v_sig, _depth + 1)
            if len(v_types) != 1:
                raise DbusProtocolError(f"Invalid variant signature: {v_sig!r}")
            v_val = self.read(v_types[0], _depth + 1)
            return (v_sig, v_val)
        if c == "a":
            elem_sig = sig[1:]
            if not elem_sig:
                raise DbusProtocolError(f"Incomplete array signature: {sig}")
            elem_align = _type_alignment(elem_sig)
            self.align(4)
            self._require(4, "array length")
            (byte_len,) = struct.unpack_from("<I", self.data, self.pos)
            self.pos += 4
            if byte_len > MAX_DBUS_BODY_BYTES:
                raise DbusProtocolError(f"Array byte length {byte_len} exceeds MAX_DBUS_BODY_BYTES")
            self.align(elem_align)
            end_pos = self.pos + byte_len
            if end_pos > len(self.data):
                raise DbusProtocolError("Truncated array")
            if elem_sig.startswith("{"):
                if not elem_sig.endswith("}"):
                    raise DbusProtocolError(f"Unclosed dict entry signature: {elem_sig}")
                inner = elem_sig[1:-1]
                kv_types = _split_types(inner, _depth + 1)
                if len(kv_types) != 2:
                    raise DbusProtocolError(f"Invalid dict entry signature: {elem_sig}")
                k_sig, v_sig = kv_types
                out_dict: dict[Any, Any] = {}
                while self.pos < end_pos:
                    prev_pos = self.pos
                    self.align(8)
                    k = self.read(k_sig, _depth + 1)
                    v = self.read(v_sig, _depth + 1)
                    if self.pos <= prev_pos or self.pos > end_pos:
                        raise DbusProtocolError("Dict entry exceeded array bounds")
                    out_dict[k] = v
                return out_dict
            out_list: list[Any] = []
            while self.pos < end_pos:
                prev_pos = self.pos
                out_list.append(self.read(elem_sig, _depth + 1))
                if self.pos <= prev_pos or self.pos > end_pos:
                    raise DbusProtocolError("Array element exceeded array bounds")
            return out_list
        if c == "(":
            if not sig.endswith(")"):
                raise DbusProtocolError(f"Unclosed struct signature: {sig}")
            self.align(8)
            inner_types = _split_types(sig[1:-1], _depth + 1)
            return tuple(self.read(t, _depth + 1) for t in inner_types)
        raise DbusProtocolError(f"Unsupported D-Bus signature: {sig}")

    def read_args(self, sig: str) -> list[Any]:
        if not sig:
            return []
        return [self.read(t, 0) for t in _split_types(sig, 0)]


def pack_dbus_message(
    msg_type: int,
    serial: int,
    fields: dict[int, Any],
    signature: str = "",
    args: list[Any] | tuple[Any, ...] = (),
    flags: int = 0,
) -> bytes:
    """Pack a complete Little-Endian D-Bus wire message."""
    body_m = DbusMarshaller()
    if signature and args:
        body_m.write_args(signature, args)
    body_bytes = bytes(body_m.buf)

    hdr_fields = dict(fields)
    if signature:
        hdr_fields[HDR_SIGNATURE] = signature

    m = DbusMarshaller()
    m.write("y", ord("l"))
    m.write("y", msg_type)
    m.write("y", flags)
    m.write("y", 1)  # protocol version
    m.write("u", len(body_bytes))
    m.write("u", serial)

    # Header fields a(yv)
    m.align(4)
    len_pos = len(m.buf)
    m.buf.extend(b"\x00\x00\x00\x00")
    m.align(8)
    data_start = len(m.buf)
    for code, val in hdr_fields.items():
        m.align(8)
        m.write("y", code)
        m.write("v", (_HDR_TYPES[code], val))
    struct.pack_into("<I", m.buf, len_pos, len(m.buf) - data_start)

    # Header must end on an 8-byte boundary before body
    m.align(8)
    m.buf.extend(body_bytes)
    return bytes(m.buf)


def unpack_dbus_message(raw: bytes) -> dict[str, Any]:
    """Unpack a complete Little-Endian D-Bus wire message from raw bytes."""
    if len(raw) < 16:
        raise DbusProtocolError("D-Bus message shorter than 16-byte header")
    if raw[0] != ord("l"):
        raise DbusProtocolError(f"Unsupported D-Bus endianness: {raw[0]!r}")
    msg_type = raw[1]
    if msg_type not in _VALID_MSG_TYPES:
        raise DbusProtocolError(f"Invalid D-Bus message type: {msg_type}")
    flags = raw[2]
    version = raw[3]
    if version != 1:
        raise DbusProtocolError(f"Unsupported D-Bus protocol version: {version}")
    body_len, serial, fields_len = struct.unpack_from("<III", raw, 4)
    if body_len > MAX_DBUS_BODY_BYTES:
        raise DbusProtocolError(f"D-Bus message body {body_len} exceeds MAX_DBUS_BODY_BYTES")
    if fields_len > MAX_DBUS_BODY_BYTES:
        raise DbusProtocolError(f"D-Bus header fields {fields_len} exceeds MAX_DBUS_BODY_BYTES")

    fields_end = 16 + fields_len
    pad_len = (8 - (fields_end % 8)) % 8
    expected_total = fields_end + pad_len + body_len
    if len(raw) < expected_total:
        raise DbusProtocolError(
            f"Truncated D-Bus message: got {len(raw)} bytes, expected at least {expected_total}"
        )

    u = DbusUnmarshaller(raw, offset=12)
    raw_fields = u.read("a(yv)")
    fields: dict[int, Any] = {}
    for item in raw_fields:
        if not isinstance(item, tuple) or len(item) != 2:
            raise DbusProtocolError("Malformed D-Bus header field entry")
        code, variant = item
        if not isinstance(variant, tuple) or len(variant) != 2:
            raise DbusProtocolError(f"Malformed D-Bus header field variant for code {code}")
        fields[code] = variant[1]
    u.align(8)
    sig = fields.get(HDR_SIGNATURE, "")
    if not isinstance(sig, str):
        raise DbusProtocolError("D-Bus header signature field must be a string")
    args = u.read_args(sig) if body_len > 0 and sig else []
    if u.pos > expected_total:
        raise DbusProtocolError("D-Bus message body exceeded declared body_len")
    return {
        "type": msg_type,
        "flags": flags,
        "serial": serial,
        "fields": fields,
        "signature": sig,
        "args": args,
    }


async def read_dbus_message_from_stream(reader: asyncio.StreamReader) -> dict[str, Any]:
    """Read and decode a single Little-Endian D-Bus wire message from an asyncio StreamReader."""
    fixed = await reader.readexactly(16)
    if fixed[0] != ord("l"):
        raise DbusProtocolError(f"Unsupported D-Bus endianness: {fixed[0]!r}")
    if fixed[1] not in _VALID_MSG_TYPES:
        raise DbusProtocolError(f"Invalid D-Bus message type: {fixed[1]}")
    if fixed[3] != 1:
        raise DbusProtocolError(f"Unsupported D-Bus protocol version: {fixed[3]}")
    body_len, _serial, fields_len = struct.unpack_from("<III", fixed, 4)
    if body_len > MAX_DBUS_BODY_BYTES:
        raise DbusProtocolError(f"D-Bus body length {body_len} exceeds limit")
    if fields_len > MAX_DBUS_BODY_BYTES:
        raise DbusProtocolError(f"D-Bus header fields length {fields_len} exceeds limit")

    # Header after 16-byte prefix = fields_len + padding to 8-byte boundary
    fields_end = 16 + fields_len
    pad_len = (8 - (fields_end % 8)) % 8
    rest = await reader.readexactly(fields_len + pad_len + body_len)
    return unpack_dbus_message(fixed + rest)


