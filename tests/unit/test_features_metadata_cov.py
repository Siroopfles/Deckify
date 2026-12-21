"""Focused branch & line coverage tests for py_modules.features.local_music.metadata."""

from __future__ import annotations

import io
import struct
from pathlib import Path
from unittest.mock import patch

from py_modules.features.local_music.metadata import (
    MAX_FLAC_BLOCK_BYTES,
    MAX_LOCAL_COVER_BYTES,
    _decode_id3_text,
    _detect_image_mime,
    _estimate_mp3_duration_ms,
    _extract_apic_cover,
    _extract_pic_cover,
    _has_oversized_flac_block,
    _parse_flac,
    _parse_flac_streaminfo,
    _parse_flac_vorbis_comment,
    _parse_id3v1,
    _parse_id3v2_frames,
    _parse_mp3,
    _parse_track_number,
    _parse_year,
    _read_flac_picture,
    _read_null_terminated,
    find_folder_cover,
    parse_audio_metadata,
)

JPEG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF"
PNG_BYTES = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
WEBP_BYTES = b"RIFF\x24\x00\x00\x00WEBPVP8 "


def _make_id3v22_frame(frame_id: bytes, payload: bytes) -> bytes:
    return frame_id + len(payload).to_bytes(3, "big") + payload


def _make_id3v23_frame(frame_id: bytes, payload: bytes, flags: int = 0) -> bytes:
    return frame_id + struct.pack(">I", len(payload)) + bytes([0, flags]) + payload


def _make_synchsafe(n: int) -> bytes:
    return bytes([(n >> 21) & 0x7F, (n >> 14) & 0x7F, (n >> 7) & 0x7F, n & 0x7F])


def _make_id3v24_frame(frame_id: bytes, payload: bytes, flags: int = 0, synchsafe: bool = True) -> bytes:
    size = _make_synchsafe(len(payload)) if synchsafe else struct.pack(">I", len(payload))
    return frame_id + size + bytes([0, flags]) + payload


def test_metadata_small_helpers() -> None:
    assert _detect_image_mime(JPEG_BYTES) == "image/jpeg"
    assert _detect_image_mime(PNG_BYTES) == "image/png"
    assert _detect_image_mime(WEBP_BYTES) == "image/webp"
    assert _detect_image_mime(b"BAD") is None

    assert _decode_id3_text(b"") == ""
    assert _decode_id3_text(b"\x99abc") == ""
    assert _decode_id3_text(b"\x03Hello\x00World") == "Hello, World"

    assert _parse_track_number("") is None
    assert _parse_track_number("abc") is None
    assert _parse_track_number("0/10") is None
    assert _parse_track_number("3/10") == 3

    assert _parse_year("") is None
    assert _parse_year("99") is None
    assert _parse_year("0500") is None
    assert _parse_year("released 2024-05") == 2024

    assert _read_null_terminated(b"ab\x00\x00cd", 0, wide=True) == (b"ab", 4)
    assert _read_null_terminated(b"abcd", 0, wide=True) == (b"abcd", 4)
    assert _read_null_terminated(b"abcd", 0, wide=False) == (b"abcd", 4)

    assert _extract_apic_cover(b"\x00\x00") is None
    assert _extract_apic_cover(b"\x00image/jpeg") is None
    assert _extract_apic_cover(b"\x00image/jpeg\x00\x03\x00BAD") is None
    big_apic = b"\x00image/jpeg\x00\x03\x00" + b"\xff\xd8\xff" + b"\x00" * MAX_LOCAL_COVER_BYTES
    assert _extract_apic_cover(big_apic) is None

    assert _extract_pic_cover(b"\x00JPG") is None
    assert _extract_pic_cover(b"\x00JPG\x03\x00BAD") is None
    pic = _extract_pic_cover(b"\x00JPG\x03\x00" + JPEG_BYTES)
    assert pic is not None and pic[0] == 3 and pic[2] == "image/jpeg"


def test_id3v22_v23_v24_frames() -> None:
    # ID3v2.2 with all supported frames + padding stop
    v22 = b"".join(
        [
            _make_id3v22_frame(b"TT2", b"\x03Song22"),
            _make_id3v22_frame(b"TP1", b"\x03Artist22"),
            _make_id3v22_frame(b"TAL", b"\x03Album22"),
            _make_id3v22_frame(b"TRK", b"\x032/9"),
            _make_id3v22_frame(b"TYE", b"\x032021"),
            _make_id3v22_frame(b"PIC", b"\x00JPG\x06\x00" + PNG_BYTES),
            _make_id3v22_frame(b"PIC", b"\x00JPG\x03\x00" + JPEG_BYTES),
            b"\x00\x00\x00",
        ]
    )
    fields, cover = _parse_id3v2_frames(v22, major_version=2, header_flags=0)
    assert fields == {
        "title": "Song22",
        "artist": "Artist22",
        "album": "Album22",
        "track": "2/9",
        "year": "2021",
    }
    assert cover == (JPEG_BYTES, "image/jpeg")

    # ID3v2.3 with extended header
    ext_v23 = struct.pack(">I", 6) + b"\x00" * 6
    v23 = ext_v23 + _make_id3v23_frame(b"TIT2", b"\x03Song23") + _make_id3v23_frame(b"TPE2", b"\x03AlbArt")
    fields, _ = _parse_id3v2_frames(v23, major_version=3, header_flags=0x40)
    assert fields["title"] == "Song23"
    assert fields["album_artist"] == "AlbArt"

    # ID3v2.4 with ext header, data length indicator, unsync, and non-synchsafe fallback
    ext_v24 = _make_synchsafe(6) + b"\x00\x00"
    v24 = (
        ext_v24
        + _make_id3v24_frame(b"TIT2", b"\x00\x00\x00\x06\x00Hi\xff\x00!", flags=0x03)
        + _make_id3v24_frame(b"APIC", b"\x00\x00\x00\x00\x00image/jpeg\x00\x03\x00" + JPEG_BYTES, flags=0x03)
        + _make_id3v24_frame(b"TDRC", b"\x032025", synchsafe=False)
    )
    fields, cover = _parse_id3v2_frames(v24, major_version=4, header_flags=0x40)
    assert fields["title"] == "Hi\xff!"
    assert fields["year"] == "2025"
    assert cover == (JPEG_BYTES, "image/jpeg")


def test_id3v1_and_mp3_duration_variants(tmp_path: Path) -> None:
    assert _parse_id3v1(io.BytesIO(b"short"), 5) == (False, {})

    v1 = bytearray(128)
    v1[:3] = b"TAG"
    v1[3:33] = b"V1 Title".ljust(30, b"\x00")
    v1[33:63] = b"V1 Artist".ljust(30, b"\x00")
    v1[63:93] = b"V1 Album".ljust(30, b"\x00")
    v1[93:97] = b"1999"
    v1[125] = 0
    v1[126] = 7
    has_v1, v1_fields = _parse_id3v1(io.BytesIO(bytes(v1)), 128)
    assert has_v1 is True and v1_fields["track"] == "7"

    # MPEG1 Layer 3 stereo with VBRI header
    hdr = bytes([0xFF, 0xFB, 0x90, 0x00])  # MPEG1 L3, 128kbps, 44100Hz, stereo
    vbri = hdr + b"\x00" * 32 + b"VBRI" + b"\x00" * 10 + struct.pack(">I", 100)
    dur_vbri = _estimate_mp3_duration_ms(io.BytesIO(vbri), 0, len(vbri), False)
    assert dur_vbri > 0

    # MPEG1 Layer 1 frame CBR fallback
    hdr_l1 = bytes([0xFF, 0xFE, 0x50, 0x00])
    dur_l1 = _estimate_mp3_duration_ms(io.BytesIO(hdr_l1 + b"\x00" * 500), 0, 504, False)
    assert dur_l1 > 0

    # MPEG1 Layer 2 frame CBR fallback
    hdr_l2 = bytes([0xFF, 0xFC, 0x50, 0x00])
    dur_l2 = _estimate_mp3_duration_ms(io.BytesIO(hdr_l2 + b"\x00" * 500), 0, 504, False)
    assert dur_l2 > 0

    # No sync word -> 0
    assert _estimate_mp3_duration_ms(io.BytesIO(b"\x00" * 32), 0, 32, False) == 0

    # _parse_mp3 with empty size -> None
    mp3_path = tmp_path / "song.mp3"
    mp3_path.write_bytes(hdr + b"\x00" * 64)
    assert _parse_mp3(mp3_path, str(tmp_path), 0, 1.0) is None
    with patch.object(Path, "open", side_effect=OSError("locked")):
        assert _parse_mp3(mp3_path, str(tmp_path), 68, 1.0) is None


def test_flac_metadata_and_folder_cover(tmp_path: Path) -> None:
    assert _parse_flac_streaminfo(b"short") == 0
    assert _parse_flac_streaminfo(b"\x00" * 34) == 0

    assert _parse_flac_vorbis_comment(b"short") == {}
    assert _parse_flac_vorbis_comment(struct.pack("<I", 100) + b"abcd") == {}
    # Valid vorbis comment with NOEQUAL, empty val, ALBUMARTIST, DATE
    comments = [b"NOEQUAL", b"TITLE=", b"ALBUMARTIST=AA", b"DATE=2023", b"TRACKNUMBER=4"]
    vc = struct.pack("<I", 3) + b"lib" + struct.pack("<I", len(comments))
    for c in comments:
        vc += struct.pack("<I", len(c)) + c
    parsed_vc = _parse_flac_vorbis_comment(vc)
    assert parsed_vc == {"album_artist": "AA", "year": "2023", "track": "4"}

    # _read_flac_picture edge cases: short, bad mime, valid
    assert _read_flac_picture(io.BytesIO(b"\x00" * 8), 8) is None
    bad_pic = (
        struct.pack(">II", 3, 10) + b"image/jpeg" + struct.pack(">I", 0) + b"\x00" * 16 + struct.pack(">I", 4) + b"NOPE"
    )
    assert _read_flac_picture(io.BytesIO(bad_pic), len(bad_pic)) is None
    oversized_pic = (
        struct.pack(">II", 3, 10)
        + b"image/jpeg"
        + struct.pack(">I", 0)
        + b"\x00" * 16
        + struct.pack(">I", MAX_LOCAL_COVER_BYTES + 1)
    )
    assert _read_flac_picture(io.BytesIO(oversized_pic), len(oversized_pic)) is None

    # _parse_flac non-fLaC & too small
    bad_flac = tmp_path / "bad.flac"
    bad_flac.write_bytes(b"NOPE1234")
    assert _parse_flac(bad_flac, str(tmp_path), 2, 1.0) is None
    assert _parse_flac(bad_flac, str(tmp_path), 8, 1.0) is None
    assert _has_oversized_flac_block(bad_flac) is False

    # Oversized FLAC block header
    huge_flac = tmp_path / "huge.flac"
    huge_hdr = b"fLaC" + bytes([0x84]) + (MAX_FLAC_BLOCK_BYTES + 10).to_bytes(3, "big")
    huge_flac.write_bytes(huge_hdr)
    assert _has_oversized_flac_block(huge_flac) is True
    assert parse_audio_metadata(huge_flac, tmp_path) is None

    # parse_audio_metadata unsupported extension & empty file
    txt = tmp_path / "note.txt"
    txt.write_text("hi", encoding="utf-8")
    assert parse_audio_metadata(txt) is None
    empty_mp3 = tmp_path / "empty.mp3"
    empty_mp3.write_bytes(b"")
    assert parse_audio_metadata(empty_mp3) is None

    # find_folder_cover: missing/bad mime/valid
    (tmp_path / "cover.jpg").write_bytes(b"NOT_AN_IMAGE")
    (tmp_path / "folder.jpg").write_bytes(JPEG_BYTES)
    found = find_folder_cover(empty_mp3, [tmp_path.resolve()])
    assert found == (JPEG_BYTES, "image/jpeg")
    assert find_folder_cover(empty_mp3, [tmp_path / "other_root"]) is None
