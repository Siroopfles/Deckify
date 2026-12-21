"""Focused unit tests closing line and branch coverage gaps in dbus_wire.py."""

from __future__ import annotations

import asyncio
import struct
from unittest.mock import patch

import pytest

from py_modules.integrations.mpris import dbus_wire as dw


class TestMprisMetadataHelpers:
    def test_format_mpris_track_id_sanitized_empty_returns_no_track(self):
        with patch.object(dw.resilience, "normalize_spotify_id", return_value="---"):
            assert dw.format_mpris_track_id("anything") == dw.NO_TRACK_PATH

    def test_build_mpris_metadata_non_dict_and_missing_id(self):
        assert dw.build_mpris_metadata(None) == {"mpris:trackid": ("o", dw.NO_TRACK_PATH)}
        assert dw.build_mpris_metadata({"name": "No ID"}) == {"mpris:trackid": ("o", dw.NO_TRACK_PATH)}

    def test_build_mpris_metadata_artist_list_and_invalid_duration(self):
        meta = dw.build_mpris_metadata(
            {
                "id": "abc123",
                "name": "Song",
                "artist": ["Alice", " ", "Bob"],
                "album": "LP",
                "duration_ms": "not-a-number",
            }
        )
        assert meta["xesam:artist"] == ("as", ["Alice", "Bob"])
        assert meta["mpris:length"] == ("x", 0)
        assert meta["xesam:title"] == ("s", "Song")
        assert "mpris:artUrl" not in meta


class TestSignatureAndAlignment:
    def test_split_types_nested_arrays_and_structs(self):
        assert dw._split_types("aai(su)a{sv}") == ["aai", "(su)", "a{sv}"]
        assert dw._split_types("aa(ui)") == ["aa(ui)"]

    @pytest.mark.parametrize(
        "sig",
        ["a", "a(su", "a{sv", "(su", "{sv"],
    )
    def test_split_types_malformed_raises(self, sig: str):
        with pytest.raises(dw.DbusProtocolError):
            dw._split_types(sig)

    def test_split_types_max_depth_raises(self):
        with pytest.raises(dw.DbusProtocolError):
            dw._split_types("i", _depth=dw.MAX_DBUS_DEPTH + 1)

    def test_type_alignment_cases(self):
        assert dw._type_alignment("y") == 1
        assert dw._type_alignment("s") == 4
        assert dw._type_alignment("d") == 8
        assert dw._type_alignment("(is)") == 8
        with pytest.raises(dw.DbusProtocolError):
            dw._type_alignment("")
        with pytest.raises(dw.DbusProtocolError):
            dw._type_alignment("z")


class TestMarshallerAndUnmarshaller:
    def test_roundtrip_all_basic_and_container_types(self):
        m = dw.DbusMarshaller()
        m.align(1)
        m.write("y", 0x7F)
        m.write("b", True)
        m.write("u", 42)
        m.write("i", -7)
        m.write("x", -1234567890)
        m.write("t", 9876543210)
        m.write("d", 3.5)
        m.write("s", "hello")
        m.write("o", "/org/mpris/MediaPlayer2")
        m.write("g", "a{sv}")
        m.write("(su)", ("pair", 9))
        m.write("a{sv}", {"k": ("i", 5)})
        m.write("as", ["x", "y"])

        u = dw.DbusUnmarshaller(bytes(m.buf))
        u.align(1)
        assert u.read("y") == 0x7F
        assert u.read("b") is True
        assert u.read("u") == 42
        assert u.read("i") == -7
        assert u.read("x") == -1234567890
        assert u.read("t") == 9876543210
        assert u.read("d") == 3.5
        assert u.read("s") == "hello"
        assert u.read("o") == "/org/mpris/MediaPlayer2"
        assert u.read("g") == "a{sv}"
        assert u.read("(su)") == ("pair", 9)
        assert u.read("a{sv}") == {"k": ("i", 5)}
        assert u.read("as") == ["x", "y"]
        assert u.read_args("") == []

    def test_marshaller_errors(self):
        m = dw.DbusMarshaller()
        with pytest.raises(ValueError, match="255 bytes"):
            m.write("g", "s" * 256)
        with pytest.raises(ValueError, match="Unsupported"):
            m.write("z", 1)

    def test_unmarshaller_validation_errors(self):
        # Empty/depth/unsupported
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"").read("i")
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"").read("")
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"").read("i", _depth=dw.MAX_DBUS_DEPTH + 1)
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"").read("z")
        # Truncated alignment padding
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"\x01", offset=1).align(4)
        # String > MAX_DBUS_BODY_BYTES
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(struct.pack("<I", dw.MAX_DBUS_BODY_BYTES + 1)).read("s")
        # String missing NUL terminator
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(struct.pack("<I", 2) + b"abX").read("s")
        # String invalid UTF-8
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(struct.pack("<I", 2) + b"\xff\xfe\x00").read("s")
        # Signature missing NUL terminator & invalid ASCII
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"\x01sX").read("g")
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"\x01\xff\x00").read("g")
        # Variant with multi-type signature
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"\x02is\x00").read("v")
        # Array errors
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"").read("a")
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(struct.pack("<I", dw.MAX_DBUS_BODY_BYTES + 1)).read("as")
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(struct.pack("<I", 10) + b"\x00\x00").read("ai")
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(struct.pack("<I", 0)).read("a{sv")
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(struct.pack("<I", 0) + b"\x00\x00\x00\x00").read("a{s}")
        # Unclosed struct
        with pytest.raises(dw.DbusProtocolError):
            dw.DbusUnmarshaller(b"\x00" * 8).read("(su")

    def test_unmarshaller_array_and_dict_bounds_exceeded(self):
        # Array of strings claiming byte_len=1, actual string takes 5 bytes
        bad_arr = struct.pack("<I", 1) + struct.pack("<I", 0) + b"\x00"
        with pytest.raises(dw.DbusProtocolError, match="exceeded array bounds"):
            dw.DbusUnmarshaller(bad_arr).read("as")
        # Dict claiming byte_len=1, actual entry takes more bytes
        bad_dict = struct.pack("<I", 1) + b"\x00" * 4 + struct.pack("<I", 0) + b"\x00" + b"\x00" * 3 + struct.pack("<I", 0)
        with pytest.raises(dw.DbusProtocolError, match="exceeded array bounds"):
            dw.DbusUnmarshaller(bad_dict).read("a{su}")


class TestPackUnpackAndStream:
    def test_unpack_header_validation_errors(self):
        with pytest.raises(dw.DbusProtocolError):
            dw.unpack_dbus_message(b"short")
        with pytest.raises(dw.DbusProtocolError):
            dw.unpack_dbus_message(b"B" + b"\x01\x00\x01" + b"\x00" * 12)
        with pytest.raises(dw.DbusProtocolError):
            dw.unpack_dbus_message(b"l\x09\x00\x01" + b"\x00" * 12)
        with pytest.raises(dw.DbusProtocolError):
            dw.unpack_dbus_message(b"l\x01\x00\x02" + b"\x00" * 12)
        with pytest.raises(dw.DbusProtocolError):
            dw.unpack_dbus_message(
                b"l\x01\x00\x01" + struct.pack("<III", dw.MAX_DBUS_BODY_BYTES + 1, 1, 0)
            )
        with pytest.raises(dw.DbusProtocolError):
            dw.unpack_dbus_message(
                b"l\x01\x00\x01" + struct.pack("<III", 0, 1, dw.MAX_DBUS_BODY_BYTES + 1)
            )
        with pytest.raises(dw.DbusProtocolError):
            dw.unpack_dbus_message(b"l\x01\x00\x01" + struct.pack("<III", 10, 1, 0))

    def test_unpack_body_exceeded_declared_body_len(self):
        raw = dw.pack_dbus_message(
            dw.MSG_METHOD_CALL,
            1,
            {dw.HDR_PATH: "/a", dw.HDR_MEMBER: "M"},
            signature="u",
            args=[123],
        )
        # Shrink declared body_len from 4 to 1 so reading 'u' exceeds expected_total
        tampered = bytearray(raw)
        struct.pack_into("<I", tampered, 4, 1)
        with pytest.raises(dw.DbusProtocolError, match="exceeded declared body_len"):
            dw.unpack_dbus_message(bytes(tampered))

    @pytest.mark.asyncio
    async def test_read_dbus_message_from_stream_rejects_bad_headers(self):
        cases = [
            b"B\x01\x00\x01" + b"\x00" * 12,
            b"l\x09\x00\x01" + b"\x00" * 12,
            b"l\x01\x00\x02" + b"\x00" * 12,
            b"l\x01\x00\x01" + struct.pack("<III", dw.MAX_DBUS_BODY_BYTES + 1, 1, 0),
            b"l\x01\x00\x01" + struct.pack("<III", 0, 1, dw.MAX_DBUS_BODY_BYTES + 1),
        ]
        for header in cases:
            reader = asyncio.StreamReader()
            reader.feed_data(header)
            reader.feed_eof()
            with pytest.raises(dw.DbusProtocolError):
                await dw.read_dbus_message_from_stream(reader)
