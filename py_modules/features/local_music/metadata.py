"""Pure-stdlib MP3 (ID3v2/v1 + Xing/VBR/CBR) and FLAC metadata parser."""

from __future__ import annotations

import os
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO

MAX_TAG_BYTES = 8 * 1024 * 1024
MAX_LOCAL_COVER_BYTES = 2 * 1024 * 1024
# Strictly below 16 MiB to guard against memory spikes from malformed FLAC headers (FEAT-17).
MAX_FLAC_BLOCK_BYTES = 8 * 1024 * 1024
SUPPORTED_EXTENSIONS = frozenset({".mp3", ".flac"})
FOLDER_COVER_NAMES = ("folder.jpg", "cover.jpg", "cover.png")

_MAX_ID3_SEARCH_BYTES = 64 * 1024
_MAX_VORBIS_COMMENTS = 1024
_MAX_VORBIS_FIELD_BYTES = 64 * 1024
_MAX_PICTURE_DESC_BYTES = 64 * 1024

# Bitrate tables in kbps keyed by (mpeg_version_group, layer)
# mpeg_version_group: 1 = MPEG1, 2 = MPEG2 / MPEG2.5
_BITRATE_TABLE: dict[tuple[int, int], tuple[int, ...]] = {
    (1, 1): (0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0),
    (1, 2): (0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0),
    (1, 3): (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0),
    (2, 1): (0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, 0),
    (2, 2): (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0),
    (2, 3): (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0),
}

# Sample rate table in Hz keyed by MPEG version id (3=MPEG1, 2=MPEG2, 0=MPEG2.5)
_SAMPLE_RATE_TABLE: dict[int, tuple[int, int, int, int]] = {
    3: (44100, 48000, 32000, 0),
    2: (22050, 24000, 16000, 0),
    0: (11025, 12000, 8000, 0),
}

_ID3_TEXT_ENCODINGS: dict[int, str] = {
    0: "latin-1",
    1: "utf-16",
    2: "utf-16-be",
    3: "utf-8",
}


@dataclass(slots=True)
class LocalTrackMetadata:
    """Normalized metadata extracted from a local MP3 or FLAC file."""

    path: str
    root_dir: str
    title: str
    artist: str
    album: str
    album_artist: str
    track_number: int | None
    year: int | None
    duration_ms: int
    format: str
    size_bytes: int
    mtime: float
    cover_bytes: bytes | None = None
    cover_mime: str | None = None


def decode_synchsafe(raw: bytes) -> int | None:
    """Decode a 4-byte ID3v2 synchsafe integer, rejecting bytes with bit 7 set."""
    if len(raw) != 4:
        return None
    val = 0
    for b in raw:
        if b & 0x80:
            return None
        val = (val << 7) | b
    return val


def _detect_image_mime(data: bytes) -> str | None:
    """Detect image MIME type strictly from magic bytes."""
    if len(data) >= 3 and data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(data) >= 8 and data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _remove_unsync(data: bytes) -> bytes:
    """Decode ID3v2 unsynchronisation scheme (0xFF 0x00 -> 0xFF)."""
    return data.replace(b"\xff\x00", b"\xff")


def _decode_id3_text(payload: bytes) -> str:
    """Decode an ID3v2 text frame payload (encoding byte + encoded text)."""
    if not payload:
        return ""
    enc_byte = payload[0]
    encoding = _ID3_TEXT_ENCODINGS.get(enc_byte)
    if encoding is None:
        return ""
    raw = payload[1:]
    try:
        decoded = raw.decode(encoding, errors="replace")
    except (LookupError, UnicodeDecodeError):
        return ""
    parts = [p.replace("\ufeff", "").strip() for p in decoded.split("\x00")]
    parts = [p for p in parts if p]
    return ", ".join(parts)


def _parse_track_number(raw: str) -> int | None:
    if not raw:
        return None
    head = raw.split("/", 1)[0].strip()
    digits = "".join(ch for ch in head if ch.isdigit())
    if not digits:
        return None
    try:
        num = int(digits)
        return num if num > 0 else None
    except ValueError:
        return None


def _parse_year(raw: str) -> int | None:
    if not raw:
        return None
    text = raw.strip()
    for i in range(max(0, len(text) - 3)):
        chunk = text[i : i + 4]
        if chunk.isdigit():
            year = int(chunk)
            if 1000 <= year <= 9999:
                return year
    return None


def _read_null_terminated(data: bytes, start: int, wide: bool) -> tuple[bytes, int]:
    """Read a null-terminated byte sequence starting at ``start``."""
    n = len(data)
    if wide:
        pos = start
        while pos + 1 < n:
            if data[pos] == 0 and data[pos + 1] == 0:
                return data[start:pos], pos + 2
            pos += 2
        return data[start:n], n
    idx = data.find(b"\x00", start)
    if idx == -1:
        return data[start:n], n
    return data[start:idx], idx + 1


def _extract_apic_cover(payload: bytes) -> tuple[int, bytes, str] | None:
    """Parse an ID3v2.3/v2.4 APIC frame, skipping payloads over MAX_LOCAL_COVER_BYTES."""
    if len(payload) < 4:
        return None
    enc = payload[0]
    wide_desc = enc in (1, 2)
    _, pos = _read_null_terminated(payload, 1, wide=False)
    if pos >= len(payload):
        return None
    pic_type = payload[pos]
    pos += 1
    _, img_start = _read_null_terminated(payload, pos, wide=wide_desc)
    img_len = len(payload) - img_start
    if img_len <= 0 or img_len > MAX_LOCAL_COVER_BYTES:
        return None
    img_bytes = payload[img_start:]
    mime = _detect_image_mime(img_bytes)
    if mime is None:
        return None
    return pic_type, img_bytes, mime


def _extract_pic_cover(payload: bytes) -> tuple[int, bytes, str] | None:
    """Parse an ID3v2.2 PIC frame, skipping payloads over MAX_LOCAL_COVER_BYTES."""
    if len(payload) < 6:
        return None
    enc = payload[0]
    wide_desc = enc in (1, 2)
    # bytes 1..4 are 3-char image format, byte 4 is picture type
    pic_type = payload[4]
    _, img_start = _read_null_terminated(payload, 5, wide=wide_desc)
    img_len = len(payload) - img_start
    if img_len <= 0 or img_len > MAX_LOCAL_COVER_BYTES:
        return None
    img_bytes = payload[img_start:]
    mime = _detect_image_mime(img_bytes)
    if mime is None:
        return None
    return pic_type, img_bytes, mime


def _parse_id3v2_frames(
    tag_data: bytes,
    major_version: int,
    header_flags: int,
) -> tuple[dict[str, str], tuple[bytes, str] | None]:
    """Parse ID3v2.2/v2.3/v2.4 frames into normalized fields and optional cover art."""
    fields: dict[str, str] = {}
    cover: tuple[bytes, str] | None = None
    cover_pic_type = -1

    global_unsync = bool(header_flags & 0x80)
    has_ext_header = bool(header_flags & 0x40)

    data = _remove_unsync(tag_data) if (global_unsync and major_version in (2, 3)) else tag_data
    pos = 0
    total = len(data)

    if has_ext_header and major_version in (3, 4) and total >= 4:
        if major_version == 3:
            ext_size = struct.unpack(">I", data[:4])[0]
            pos = min(total, 4 + ext_size)
        else:
            ext_size = decode_synchsafe(data[:4])
            if ext_size is not None and ext_size >= 6:
                pos = min(total, ext_size)

    def _consider_cover(parsed: tuple[int, bytes, str] | None) -> None:
        nonlocal cover, cover_pic_type
        if parsed is None:
            return
        pic_type, img_bytes, mime = parsed
        # Prefer Front Cover (type 3) over any other picture type.
        if cover is None or (pic_type == 3 and cover_pic_type != 3):
            cover = (img_bytes, mime)
            cover_pic_type = pic_type

    while pos < total:
        if major_version == 2:
            if pos + 6 > total:
                break
            frame_id_raw = data[pos : pos + 3]
            if frame_id_raw == b"\x00\x00\x00":
                break
            frame_size = int.from_bytes(data[pos + 3 : pos + 6], "big")
            pos += 6
            frame_flags = 0
            if frame_size <= 0 or pos + frame_size > total:
                break
            payload = data[pos : pos + frame_size]
            pos += frame_size
            frame_id = frame_id_raw.decode("latin-1", errors="ignore")
            if frame_id == "TT2":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("title", val)
            elif frame_id == "TP1":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("artist", val)
            elif frame_id == "TAL":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("album", val)
            elif frame_id == "TRK":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("track", val)
            elif frame_id == "TYE":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("year", val)
            elif frame_id == "PIC":
                _consider_cover(_extract_pic_cover(payload))
        else:
            if pos + 10 > total:
                break
            frame_id_raw = data[pos : pos + 4]
            if frame_id_raw == b"\x00\x00\x00\x00":
                break
            size_raw = data[pos + 4 : pos + 8]
            frame_flags = data[pos + 9]
            if major_version == 4:
                decoded = decode_synchsafe(size_raw)
                if decoded is not None:
                    frame_size = decoded
                else:
                    # Defensive fallback for non-synchsafe v2.4 writers, bounded by remaining tag.
                    be_size = struct.unpack(">I", size_raw)[0]
                    if pos + 10 + be_size <= total:
                        frame_size = be_size
                    else:
                        break
            else:
                frame_size = struct.unpack(">I", size_raw)[0]
            pos += 10
            if frame_size <= 0 or pos + frame_size > total:
                break
            payload_start = pos
            payload_end = pos + frame_size
            pos = payload_end

            frame_id = frame_id_raw.decode("latin-1", errors="ignore")
            # For cover frames, check length BEFORE slicing/copying into a new payload buffer.
            if frame_id == "APIC":
                raw_slice = data[payload_start:payload_end]
                if major_version == 4:
                    offset = 0
                    if frame_flags & 0x01 and len(raw_slice) >= 4:
                        offset = 4
                    if (frame_flags & 0x02) or global_unsync:
                        # Only unsync if payload is reasonably bounded to avoid huge allocations.
                        if len(raw_slice) - offset <= MAX_LOCAL_COVER_BYTES + _MAX_PICTURE_DESC_BYTES:
                            raw_slice = _remove_unsync(raw_slice[offset:])
                        else:
                            continue
                    elif offset:
                        raw_slice = raw_slice[offset:]
                _consider_cover(_extract_apic_cover(raw_slice))
                continue

            payload = data[payload_start:payload_end]
            if major_version == 4:
                if frame_flags & 0x01 and len(payload) >= 4:
                    payload = payload[4:]
                if (frame_flags & 0x02) or global_unsync:
                    payload = _remove_unsync(payload)

            if frame_id == "TIT2":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("title", val)
            elif frame_id == "TPE1":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("artist", val)
            elif frame_id == "TPE2":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("album_artist", val)
            elif frame_id == "TALB":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("album", val)
            elif frame_id == "TRCK":
                val = _decode_id3_text(payload)
                if val:
                    fields.setdefault("track", val)
            elif frame_id in ("TDRC", "TYER"):
                text = _decode_id3_text(payload)
                if text:
                    fields.setdefault("year", text)

    return fields, cover


def _parse_id3v1(f: BinaryIO, file_size: int) -> tuple[bool, dict[str, str]]:
    """Read trailing 128-byte ID3v1/v1.1 tag if present."""
    if file_size < 128:
        return False, {}
    try:
        f.seek(file_size - 128)
        raw = f.read(128)
    except OSError:
        return False, {}
    if len(raw) != 128 or raw[:3] != b"TAG":
        return False, {}
    out: dict[str, str] = {}
    title = raw[3:33].rstrip(b"\x00 ").decode("latin-1", errors="replace").strip()
    artist = raw[33:63].rstrip(b"\x00 ").decode("latin-1", errors="replace").strip()
    album = raw[63:93].rstrip(b"\x00 ").decode("latin-1", errors="replace").strip()
    year = raw[93:97].rstrip(b"\x00 ").decode("latin-1", errors="replace").strip()
    if title:
        out["title"] = title
    if artist:
        out["artist"] = artist
    if album:
        out["album"] = album
    if year:
        out["year"] = year
    if raw[125] == 0 and raw[126] != 0:
        out["track"] = str(raw[126])
    return True, out


def _estimate_mp3_duration_ms(
    f: BinaryIO,
    audio_offset: int,
    file_size: int,
    has_id3v1: bool,
) -> int:
    """Estimate MP3 duration via Xing/Info/VBRI VBR header or CBR bitrate fallback."""
    audio_end = file_size - (128 if has_id3v1 else 0)
    audio_bytes = max(0, audio_end - audio_offset)
    if audio_bytes < 4:
        return 0
    try:
        f.seek(audio_offset)
        buf = f.read(min(_MAX_ID3_SEARCH_BYTES, audio_bytes))
    except OSError:
        return 0

    n = len(buf)
    i = 0
    while i + 4 <= n:
        if buf[i] != 0xFF or (buf[i + 1] & 0xE0) != 0xE0:
            i += 1
            continue
        b1, b2, b3 = buf[i + 1], buf[i + 2], buf[i + 3]
        version_id = (b1 >> 3) & 0x03
        layer_bits = (b1 >> 1) & 0x03
        bitrate_idx = (b2 >> 4) & 0x0F
        sample_rate_idx = (b2 >> 2) & 0x03
        channel_mode = (b3 >> 6) & 0x03

        if version_id == 1 or layer_bits == 0 or bitrate_idx in (0, 15) or sample_rate_idx == 3:
            i += 1
            continue

        layer = 4 - layer_bits  # 1, 2, or 3
        ver_group = 1 if version_id == 3 else 2
        bitrate_kbps = _BITRATE_TABLE[(ver_group, layer)][bitrate_idx]
        sample_rate = _SAMPLE_RATE_TABLE[version_id][sample_rate_idx]
        if bitrate_kbps <= 0 or sample_rate <= 0:
            i += 1
            continue

        if layer == 1:
            samples_per_frame = 384
        elif layer == 2:
            samples_per_frame = 1152
        else:
            samples_per_frame = 1152 if ver_group == 1 else 576

        # Xing / Info VBR header
        is_mono = channel_mode == 3
        side_info = (17 if is_mono else 32) if ver_group == 1 else (9 if is_mono else 17)
        xing_pos = i + 4 + side_info
        if xing_pos + 8 <= n and buf[xing_pos : xing_pos + 4] in (b"Xing", b"Info"):
            flags = struct.unpack(">I", buf[xing_pos + 4 : xing_pos + 8])[0]
            if (flags & 0x01) and xing_pos + 12 <= n:
                total_frames = struct.unpack(">I", buf[xing_pos + 8 : xing_pos + 12])[0]
                if total_frames > 0:
                    return round(total_frames * samples_per_frame * 1000 / sample_rate)

        # VBRI VBR header (always 32 bytes after 4-byte frame header)
        vbri_pos = i + 4 + 32
        if vbri_pos + 18 <= n and buf[vbri_pos : vbri_pos + 4] == b"VBRI":
            total_frames = struct.unpack(">I", buf[vbri_pos + 14 : vbri_pos + 18])[0]
            if total_frames > 0:
                return round(total_frames * samples_per_frame * 1000 / sample_rate)

        # CBR fallback
        bitrate_bps = bitrate_kbps * 1000
        return round(audio_bytes * 8 * 1000 / bitrate_bps)

    return 0


def _parse_mp3(path: Path, root_dir: str, size_bytes: int, mtime: float) -> LocalTrackMetadata | None:
    if size_bytes <= 0:
        return None
    fields: dict[str, str] = {}
    cover: tuple[bytes, str] | None = None
    audio_offset = 0

    try:
        with path.open("rb") as f:
            head = f.read(10)
            if len(head) == 10 and head[:3] == b"ID3":
                major = head[3]
                flags = head[5]
                tag_size = decode_synchsafe(head[6:10])
                if major in (2, 3, 4) and tag_size is not None:
                    audio_offset = min(size_bytes, 10 + tag_size)
                    if tag_size <= MAX_TAG_BYTES:
                        tag_data = f.read(tag_size)
                        fields, cover = _parse_id3v2_frames(tag_data, major, flags)

            has_id3v1, v1_fields = _parse_id3v1(f, size_bytes)
            for k, v in v1_fields.items():
                if not fields.get(k):
                    fields[k] = v

            duration_ms = _estimate_mp3_duration_ms(f, audio_offset, size_bytes, has_id3v1)
    except OSError:
        return None

    title = fields.get("title") or path.stem
    artist = fields.get("artist") or ""
    album = fields.get("album") or path.parent.name
    album_artist = fields.get("album_artist") or artist
    track_number = _parse_track_number(fields.get("track", ""))
    year = _parse_year(fields.get("year", ""))

    return LocalTrackMetadata(
        path=str(path),
        root_dir=root_dir,
        title=title,
        artist=artist,
        album=album,
        album_artist=album_artist,
        track_number=track_number,
        year=year,
        duration_ms=duration_ms,
        format="mp3",
        size_bytes=size_bytes,
        mtime=mtime,
        cover_bytes=cover[0] if cover else None,
        cover_mime=cover[1] if cover else None,
    )


def _parse_flac_streaminfo(data: bytes) -> int:
    """Extract duration_ms from a FLAC STREAMINFO metadata block."""
    if len(data) < 34:
        return 0
    packed = struct.unpack(">Q", data[10:18])[0]
    sample_rate = (packed >> 44) & 0xFFFFF
    total_samples = packed & 0xFFFFFFFFF
    if sample_rate <= 0 or total_samples <= 0:
        return 0
    return round(total_samples * 1000 / sample_rate)


def _parse_flac_vorbis_comment(data: bytes) -> dict[str, str]:
    """Parse a FLAC VORBIS_COMMENT block (little-endian lengths)."""
    out: dict[str, str] = {}
    n = len(data)
    if n < 8:
        return out
    vendor_len = struct.unpack("<I", data[:4])[0]
    pos = 4 + vendor_len
    if pos + 4 > n:
        return out
    count = struct.unpack("<I", data[pos : pos + 4])[0]
    pos += 4
    for _ in range(min(count, _MAX_VORBIS_COMMENTS)):
        if pos + 4 > n:
            break
        field_len = struct.unpack("<I", data[pos : pos + 4])[0]
        pos += 4
        if field_len > _MAX_VORBIS_FIELD_BYTES or pos + field_len > n:
            break
        raw = data[pos : pos + field_len]
        pos += field_len
        try:
            text = raw.decode("utf-8", errors="replace")
        except UnicodeDecodeError:  # pragma: no cover -- utf-8 errors='replace' never raises
            continue
        if "=" not in text:
            continue
        key, val = text.split("=", 1)
        k_up = key.strip().upper()
        v_clean = val.strip()
        if not v_clean:
            continue
        if k_up == "TITLE":
            out.setdefault("title", v_clean)
        elif k_up == "ARTIST":
            out.setdefault("artist", v_clean)
        elif k_up == "ALBUMARTIST":
            out.setdefault("album_artist", v_clean)
        elif k_up == "ALBUM":
            out.setdefault("album", v_clean)
        elif k_up == "TRACKNUMBER":
            out.setdefault("track", v_clean)
        elif k_up in ("DATE", "YEAR"):
            out.setdefault("year", v_clean)
    return out


def _read_flac_picture(f: BinaryIO, block_end: int) -> tuple[int, bytes, str] | None:
    """Read a FLAC PICTURE block while skipping >2 MB payloads before allocating."""
    if block_end - f.tell() < 32:
        return None
    raw_head = f.read(8)
    if len(raw_head) != 8:
        return None
    pic_type, mime_len = struct.unpack(">II", raw_head)
    if mime_len > _MAX_PICTURE_DESC_BYTES or f.tell() + mime_len + 4 > block_end:
        return None
    f.seek(mime_len, os.SEEK_CUR)
    raw_desc_len = f.read(4)
    if len(raw_desc_len) != 4:
        return None
    desc_len = struct.unpack(">I", raw_desc_len)[0]
    if desc_len > _MAX_PICTURE_DESC_BYTES or f.tell() + desc_len + 20 > block_end:
        return None
    f.seek(desc_len + 16, os.SEEK_CUR)  # skip description + width/height/depth/colors
    raw_data_len = f.read(4)
    if len(raw_data_len) != 4:
        return None
    data_len = struct.unpack(">I", raw_data_len)[0]
    if data_len <= 0 or data_len > MAX_LOCAL_COVER_BYTES:
        # Advance past oversized payload without allocating it into memory.
        f.seek(min(block_end, f.tell() + data_len))
        return None
    if f.tell() + data_len > block_end:
        return None
    img_bytes = f.read(data_len)
    if len(img_bytes) != data_len:
        return None
    mime = _detect_image_mime(img_bytes)
    if mime is None:
        return None
    return pic_type, img_bytes, mime


def _parse_flac(path: Path, root_dir: str, size_bytes: int, mtime: float) -> LocalTrackMetadata | None:
    if size_bytes < 4:
        return None
    fields: dict[str, str] = {}
    duration_ms = 0
    cover: tuple[bytes, str] | None = None
    cover_pic_type = -1

    try:
        with path.open("rb") as f:
            if f.read(4) != b"fLaC":
                return None
            while True:
                blk_hdr = f.read(4)
                if len(blk_hdr) != 4:
                    break
                is_last = bool(blk_hdr[0] & 0x80)
                blk_type = blk_hdr[0] & 0x7F
                blk_len = int.from_bytes(blk_hdr[1:4], "big")
                blk_start = f.tell()
                blk_end = blk_start + blk_len
                if blk_len > MAX_FLAC_BLOCK_BYTES or blk_end > size_bytes:
                    break

                if blk_type == 0:
                    duration_ms = _parse_flac_streaminfo(f.read(blk_len))
                elif blk_type == 4:
                    for k, v in _parse_flac_vorbis_comment(f.read(blk_len)).items():
                        fields.setdefault(k, v)
                elif blk_type == 6:
                    parsed = _read_flac_picture(f, blk_end)
                    if parsed is not None:
                        pic_type, img_bytes, mime = parsed
                        if cover is None or (pic_type == 3 and cover_pic_type != 3):
                            cover = (img_bytes, mime)
                            cover_pic_type = pic_type

                f.seek(blk_end)
                if is_last:
                    break
    except OSError:
        return None

    title = fields.get("title") or path.stem
    artist = fields.get("artist") or ""
    album = fields.get("album") or path.parent.name
    album_artist = fields.get("album_artist") or artist
    track_number = _parse_track_number(fields.get("track", ""))
    year = _parse_year(fields.get("year", ""))

    return LocalTrackMetadata(
        path=str(path),
        root_dir=root_dir,
        title=title,
        artist=artist,
        album=album,
        album_artist=album_artist,
        track_number=track_number,
        year=year,
        duration_ms=duration_ms,
        format="flac",
        size_bytes=size_bytes,
        mtime=mtime,
        cover_bytes=cover[0] if cover else None,
        cover_mime=cover[1] if cover else None,
    )


def find_folder_cover(audio_path: Path, resolved_roots: list[Path]) -> tuple[bytes, str] | None:
    """Find folder.jpg/cover.jpg/cover.png next to ``audio_path``, rejecting symlink escapes."""
    parent = audio_path.parent
    try:
        entries = {entry.name.lower(): Path(entry.path) for entry in os.scandir(parent)}
    except OSError:
        return None

    for target_name in FOLDER_COVER_NAMES:
        candidate = entries.get(target_name)
        if candidate is None:
            continue
        try:
            resolved = candidate.resolve(strict=False)
        except OSError:
            continue
        if not any(resolved.is_relative_to(root) for root in resolved_roots):
            continue
        try:
            st = resolved.stat()
            if not resolved.is_file() or st.st_size <= 0 or st.st_size > MAX_LOCAL_COVER_BYTES:
                continue
            raw = resolved.read_bytes()
        except OSError:
            continue
        mime = _detect_image_mime(raw)
        if mime is not None:
            return raw, mime
    return None


def _has_oversized_flac_block(audio_path: Path, max_bytes: int = MAX_FLAC_BLOCK_BYTES) -> bool:
    """Inspect FLAC metadata block headers without allocating oversized payloads."""
    try:
        file_size = audio_path.stat().st_size
        with audio_path.open("rb") as f:
            if f.read(4) != b"fLaC":
                return False
            while True:
                hdr = f.read(4)
                if len(hdr) != 4:
                    break
                is_last = bool(hdr[0] & 0x80)
                blk_len = int.from_bytes(hdr[1:4], "big")
                if blk_len > max_bytes:
                    return True
                next_pos = f.tell() + blk_len
                if next_pos > file_size:
                    break
                f.seek(next_pos)
                if is_last:
                    break
    except OSError:
        return False
    return False


def parse_audio_metadata(audio_path: Path | str, root_dir: Path | str = "") -> LocalTrackMetadata | None:
    """Parse metadata from an MP3 or FLAC file without raising on corrupt/truncated inputs."""
    try:
        p = Path(audio_path)
        ext = p.suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            return None
        st = p.stat()
        if not p.is_file() or st.st_size <= 0:
            return None
        root_str = str(root_dir) if root_dir else str(p.parent)
        if ext == ".mp3":
            return _parse_mp3(p, root_str, st.st_size, st.st_mtime)
        if _has_oversized_flac_block(p):
            return None
        return _parse_flac(p, root_str, st.st_size, st.st_mtime)
    except Exception:
        return None
