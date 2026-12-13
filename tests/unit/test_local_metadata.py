"""Unit tests for pure-stdlib MP3/FLAC metadata parser."""

from __future__ import annotations

import os
import struct
from pathlib import Path

from py_modules.features.local_music.metadata import (
    MAX_LOCAL_COVER_BYTES,
    decode_synchsafe,
    find_folder_cover,
    parse_audio_metadata,
)

# Minimal valid image signatures
JPEG_MAGIC = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
WEBP_MAGIC = b"RIFF\x24\x00\x00\x00WEBPVP8 "


def _encode_synchsafe(val: int) -> bytes:
    return bytes(
        [
            (val >> 21) & 0x7F,
            (val >> 14) & 0x7F,
            (val >> 7) & 0x7F,
            val & 0x7F,
        ]
    )


def _id3v2_header(major: int, body: bytes, flags: int = 0) -> bytes:
    return b"ID3" + bytes([major, 0, flags]) + _encode_synchsafe(len(body)) + body


def _id3v22_frame(frame_id: bytes, payload: bytes) -> bytes:
    return frame_id + len(payload).to_bytes(3, "big") + payload


def _id3v23_frame(frame_id: bytes, payload: bytes, flags: bytes = b"\x00\x00") -> bytes:
    return frame_id + struct.pack(">I", len(payload)) + flags + payload


def _id3v24_frame(
    frame_id: bytes,
    payload: bytes,
    flags: bytes = b"\x00\x00",
    synchsafe: bool = True,
) -> bytes:
    size_bytes = _encode_synchsafe(len(payload)) if synchsafe else struct.pack(">I", len(payload))
    return frame_id + size_bytes + flags + payload


def _apic_payload(img_bytes: bytes, pic_type: int = 3, mime: bytes = b"image/jpeg", enc: int = 0) -> bytes:
    desc_term = b"\x00\x00" if enc in (1, 2) else b"\x00"
    return bytes([enc]) + mime + b"\x00" + bytes([pic_type]) + desc_term + img_bytes


def _mp3_cbr_frame(bitrate_idx: int = 9, sample_rate_idx: int = 0, stereo: bool = True) -> bytes:
    # MPEG1 (3), Layer III (1) -> 0b11111111 0b11111011
    b0 = 0xFF
    b1 = 0xFB
    b2 = (bitrate_idx << 4) | (sample_rate_idx << 2)
    b3 = 0x00 if stereo else 0xC0
    return bytes([b0, b1, b2, b3])


def _mp3_xing_payload(total_frames: int, stereo: bool = True) -> bytes:
    frame_hdr = _mp3_cbr_frame(bitrate_idx=9, sample_rate_idx=0, stereo=stereo)
    side_info = 32 if stereo else 17
    xing = b"Xing" + struct.pack(">II", 0x01, total_frames)
    return frame_hdr + (b"\x00" * side_info) + xing + (b"\x00" * 64)


def _flac_block(block_type: int, payload: bytes, is_last: bool = False) -> bytes:
    hdr_byte = (0x80 if is_last else 0x00) | (block_type & 0x7F)
    return bytes([hdr_byte]) + len(payload).to_bytes(3, "big") + payload


def _flac_streaminfo(
    sample_rate: int = 44100,
    channels: int = 2,
    bps: int = 16,
    total_samples: int = 44100 * 12,
) -> bytes:
    packed = (
        ((sample_rate & 0xFFFFF) << 44)
        | (((channels - 1) & 0x07) << 41)
        | (((bps - 1) & 0x1F) << 36)
        | (total_samples & 0xFFFFFFFFF)
    )
    return (b"\x00" * 10) + struct.pack(">Q", packed) + (b"\x00" * 16)


def _flac_vorbis(comments: dict[str, str]) -> bytes:
    vendor = b"deckify-test"
    out = bytearray(struct.pack("<I", len(vendor)) + vendor + struct.pack("<I", len(comments)))
    for k, v in comments.items():
        entry = f"{k}={v}".encode()
        out.extend(struct.pack("<I", len(entry)) + entry)
    return bytes(out)


def _flac_picture(img_bytes: bytes, pic_type: int = 3, mime: bytes = b"image/png") -> bytes:
    desc = b"cover"
    return (
        struct.pack(">II", pic_type, len(mime))
        + mime
        + struct.pack(">I", len(desc))
        + desc
        + struct.pack(">IIII", 100, 100, 24, 0)
        + struct.pack(">I", len(img_bytes))
        + img_bytes
    )


def test_decode_synchsafe_valid_and_invalid() -> None:
    assert decode_synchsafe(b"\x00\x00\x00\x00") == 0
    assert decode_synchsafe(b"\x00\x00\x02\x01") == 257
    assert decode_synchsafe(b"\x7f\x7f\x7f\x7f") == (1 << 28) - 1
    assert decode_synchsafe(b"\x00\x80\x00\x00") is None
    assert decode_synchsafe(b"\x00\x00\x00") is None


def test_mp3_id3v22_with_pic(tmp_path: Path) -> None:
    pic_payload = b"\x00JPG\x03\x00" + JPEG_MAGIC
    body = (
        _id3v22_frame(b"TT2", b"\x00Retro Song")
        + _id3v22_frame(b"TP1", b"\x00Old Artist")
        + _id3v22_frame(b"TAL", b"\x00Vintage Album")
        + _id3v22_frame(b"TRK", b"\x002/10")
        + _id3v22_frame(b"TYE", b"\x001999")
        + _id3v22_frame(b"PIC", pic_payload)
    )
    mp3 = tmp_path / "retro.mp3"
    mp3.write_bytes(_id3v2_header(2, body) + _mp3_xing_payload(383))

    meta = parse_audio_metadata(mp3, tmp_path)
    assert meta is not None
    assert meta.title == "Retro Song"
    assert meta.artist == "Old Artist"
    assert meta.album == "Vintage Album"
    assert meta.track_number == 2
    assert meta.year == 1999
    assert meta.cover_mime == "image/jpeg"
    assert meta.cover_bytes == JPEG_MAGIC
    assert meta.duration_ms > 9000


def test_mp3_id3v23_encodings_and_front_cover_preference(tmp_path: Path) -> None:
    utf16_title = "Café Track".encode("utf-16")
    utf16be_artist = "Synth Artist".encode("utf-16-be")
    body = (
        _id3v23_frame(b"TIT2", b"\x01" + utf16_title)
        + _id3v23_frame(b"TPE1", b"\x02" + utf16be_artist)
        + _id3v23_frame(b"TPE2", b"\x03Various Artists")
        + _id3v23_frame(b"TALB", b"\x00Night Drive")
        + _id3v23_frame(b"TRCK", b"\x004/12")
        + _id3v23_frame(b"TYER", b"\x002021")
        # Back cover first (type 4), then front cover (type 3)
        + _id3v23_frame(b"APIC", _apic_payload(PNG_MAGIC, pic_type=4, mime=b"image/png"))
        + _id3v23_frame(b"APIC", _apic_payload(WEBP_MAGIC, pic_type=3, mime=b"image/jpeg"))  # wrong header mime
    )
    mp3 = tmp_path / "encodings.mp3"
    mp3.write_bytes(_id3v2_header(3, body) + _mp3_xing_payload(100))

    meta = parse_audio_metadata(mp3, tmp_path)
    assert meta is not None
    assert meta.title == "Café Track"
    assert meta.artist == "Synth Artist"
    assert meta.album_artist == "Various Artists"
    assert meta.album == "Night Drive"
    assert meta.track_number == 4
    assert meta.year == 2021
    # Front cover wins and MIME is detected from magic bytes, not tag header.
    assert meta.cover_bytes == WEBP_MAGIC
    assert meta.cover_mime == "image/webp"


def test_mp3_id3v23_global_unsync(tmp_path: Path) -> None:
    apic_raw = _apic_payload(JPEG_MAGIC, pic_type=3)
    body = _id3v23_frame(b"TIT2", b"\x03Unsynced") + _id3v23_frame(b"APIC", apic_raw)
    unsynced = body.replace(b"\xff", b"\xff\x00")
    mp3 = tmp_path / "unsync.mp3"
    mp3.write_bytes(_id3v2_header(3, unsynced, flags=0x80) + _mp3_cbr_frame() + (b"\x00" * 16000))

    meta = parse_audio_metadata(mp3, tmp_path)
    assert meta is not None
    assert meta.title == "Unsynced"
    assert meta.cover_mime == "image/jpeg"
    assert meta.cover_bytes == JPEG_MAGIC


def test_mp3_id3v24_non_synchsafe_and_per_frame_unsync(tmp_path: Path) -> None:
    long_title = "A" * 200  # > 127 bytes triggers difference between synchsafe and BE int32
    apic_raw = _apic_payload(PNG_MAGIC, pic_type=3).replace(b"\xff", b"\xff\x00")
    body = (
        _id3v24_frame(b"TIT2", b"\x03" + long_title.encode("utf-8"), synchsafe=False)
        + _id3v24_frame(b"TDRC", b"\x032024-07-15")
        + _id3v24_frame(b"APIC", apic_raw, flags=b"\x00\x02")
    )
    mp3 = tmp_path / "v24.mp3"
    mp3.write_bytes(_id3v2_header(4, body) + _mp3_cbr_frame() + (b"\x00" * 16000))

    meta = parse_audio_metadata(mp3, tmp_path)
    assert meta is not None
    assert meta.title == long_title
    assert meta.year == 2024
    assert meta.cover_mime == "image/png"


def test_mp3_id3v1_fallback_and_cbr_duration(tmp_path: Path) -> None:
    # 16,000 bytes at 128 kbps = 1,000 ms
    audio = _mp3_cbr_frame(bitrate_idx=9, sample_rate_idx=0) + (b"\x00" * 15996)
    id3v1 = (
        b"TAG"
        + b"V1 Title".ljust(30, b"\x00")
        + b"V1 Artist".ljust(30, b"\x00")
        + b"V1 Album".ljust(30, b"\x00")
        + b"1985"
        + (b"\x00" * 28)
        + b"\x00"
        + bytes([7])
        + bytes([12])
    )
    mp3 = tmp_path / "v1.mp3"
    mp3.write_bytes(audio + id3v1)

    meta = parse_audio_metadata(mp3, tmp_path)
    assert meta is not None
    assert meta.title == "V1 Title"
    assert meta.artist == "V1 Artist"
    assert meta.album == "V1 Album"
    assert meta.year == 1985
    assert meta.track_number == 7
    assert meta.duration_ms == 1000


def test_flac_streaminfo_vorbis_and_picture(tmp_path: Path) -> None:
    streaminfo = _flac_block(0, _flac_streaminfo(sample_rate=44100, total_samples=44100 * 15))
    vorbis = _flac_block(
        4,
        _flac_vorbis(
            {
                "TITLE": "FLAC Song",
                "ARTIST": "Lossless Artist",
                "ALBUMARTIST": "Album Band",
                "ALBUM": "Crystal",
                "TRACKNUMBER": "3/12",
                "DATE": "2023-11-01",
            }
        ),
    )
    pic_back = _flac_block(6, _flac_picture(JPEG_MAGIC, pic_type=4, mime=b"image/jpeg"))
    pic_front = _flac_block(6, _flac_picture(PNG_MAGIC, pic_type=3, mime=b"image/png"), is_last=True)

    flac = tmp_path / "crystal.flac"
    flac.write_bytes(b"fLaC" + streaminfo + vorbis + pic_back + pic_front)

    meta = parse_audio_metadata(flac, tmp_path)
    assert meta is not None
    assert meta.format == "flac"
    assert meta.title == "FLAC Song"
    assert meta.artist == "Lossless Artist"
    assert meta.album_artist == "Album Band"
    assert meta.album == "Crystal"
    assert meta.track_number == 3
    assert meta.year == 2023
    assert meta.duration_ms == 15000
    assert meta.cover_mime == "image/png"
    assert meta.cover_bytes == PNG_MAGIC


def test_oversized_cover_skipped_and_folder_cover_fallback(tmp_path: Path) -> None:
    album_dir = tmp_path / "My Album"
    album_dir.mkdir()
    oversized = JPEG_MAGIC + (b"\x00" * (MAX_LOCAL_COVER_BYTES + 10))
    streaminfo = _flac_block(0, _flac_streaminfo())
    pic_big = _flac_block(6, _flac_picture(oversized, pic_type=3), is_last=True)
    flac = album_dir / "big_cover.flac"
    flac.write_bytes(b"fLaC" + streaminfo + pic_big)

    meta = parse_audio_metadata(flac, tmp_path)
    assert meta is not None
    assert meta.cover_bytes is None
    assert meta.title == "big_cover"
    assert meta.album == "My Album"

    # Folder cover fallback picks cover.jpg / folder.jpg case-insensitively
    cover_file = album_dir / "Cover.JPG"
    cover_file.write_bytes(JPEG_MAGIC)
    folder_cover = find_folder_cover(flac, [tmp_path.resolve()])
    assert folder_cover is not None
    assert folder_cover[1] == "image/jpeg"
    assert folder_cover[0] == JPEG_MAGIC


def test_folder_cover_rejects_outside_symlink(tmp_path: Path) -> None:
    root = tmp_path / "music"
    root.mkdir()
    outside = tmp_path / "secret.jpg"
    outside.write_bytes(JPEG_MAGIC)

    audio = root / "track.mp3"
    audio.write_bytes(_mp3_cbr_frame() + (b"\x00" * 100))

    link = root / "folder.jpg"
    try:
        os.symlink(outside, link)
    except OSError:
        return  # Windows without symlink privileges

    assert find_folder_cover(audio, [root.resolve()]) is None


def test_corrupt_and_empty_files(tmp_path: Path) -> None:
    empty = tmp_path / "empty.mp3"
    empty.write_bytes(b"")
    assert parse_audio_metadata(empty, tmp_path) is None

    bad_flac = tmp_path / "bad.flac"
    bad_flac.write_bytes(b"NOTFLAC_GARBAGE")
    assert parse_audio_metadata(bad_flac, tmp_path) is None

    trunc_mp3 = tmp_path / "trunc.mp3"
    trunc_mp3.write_bytes(b"ID3\x03\x00\x00\x00\x00\x00\x50TIT2")
    meta = parse_audio_metadata(trunc_mp3, tmp_path)
    assert meta is not None
    assert meta.title == "trunc"
    assert meta.duration_ms == 0
