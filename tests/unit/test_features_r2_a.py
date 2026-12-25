"""Round 2 coverage gap closure for local_music/metadata.py and equalizer.py."""

from __future__ import annotations

import asyncio
import json
import os
import struct
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock


from py_modules.features import equalizer as eq_mod
from py_modules.features.equalizer import EqualizerManager, parse_eq_node_id
from py_modules.features.local_music import metadata as md


def _synchsafe(val: int) -> bytes:
    return bytes(
        [
            (val >> 21) & 0x7F,
            (val >> 14) & 0x7F,
            (val >> 7) & 0x7F,
            val & 0x7F,
        ]
    )


def _id3v24_frame(frame_id: str, payload: bytes, flags: int = 0) -> bytes:
    return frame_id.encode("latin-1") + _synchsafe(len(payload)) + bytes([0, flags]) + payload


def _id3v23_frame(frame_id: str, payload: bytes, flags: int = 0) -> bytes:
    return frame_id.encode("latin-1") + struct.pack(">I", len(payload)) + bytes([0, flags]) + payload


def _id3v22_frame(frame_id: str, payload: bytes) -> bytes:
    return frame_id.encode("latin-1") + len(payload).to_bytes(3, "big") + payload


def _write_id3_mp3(path: Path, major: int, header_flags: int, body: bytes, tail: bytes = b"") -> None:
    hdr = b"ID3" + bytes([major, 0, header_flags]) + _synchsafe(len(body))
    path.write_bytes(hdr + body + tail)


class _BrokenSeekFile:
    def seek(self, *_args, **_kwargs):
        raise OSError("seek failed")

    def read(self, *_args, **_kwargs):
        raise OSError("read failed")


# ---------------------------------------------------------------------------
# local_music/metadata.py
# ---------------------------------------------------------------------------


def test_parse_track_number_unicode_digit_value_error():
    assert md._parse_track_number("²") is None
    assert md._parse_track_number("0") is None
    assert md._parse_track_number("3/12") == 3


def test_extract_pic_cover_invalid_mime():
    payload = b"\x00JPG\x03desc\x00not-an-image"
    assert md._extract_pic_cover(payload) is None
    # Short payload
    assert md._extract_pic_cover(b"\x00JPG") is None


def test_parse_id3v22_all_frames_and_stops():
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
    frames = b"".join(
        [
            _id3v22_frame("TT2", b"\x00Title22"),
            _id3v22_frame("TP1", b"\x00Artist22"),
            _id3v22_frame("TAL", b"\x00Album22"),
            _id3v22_frame("TRK", b"\x004"),
            _id3v22_frame("TYE", b"\x002021"),
            _id3v22_frame("PIC", b"\x00PNG\x03d\x00" + png),
            _id3v22_frame("TT2", b"\x00DuplicateTitle"),
            b"\x00\x00\x00",
        ]
    )
    fields, cover = md._parse_id3v2_frames(frames, 2, 0)
    assert fields == {
        "title": "Title22",
        "artist": "Artist22",
        "album": "Album22",
        "track": "4",
        "year": "2021",
    }
    assert cover is not None and cover[1] == "image/png"

    # Empty text frames hit the `if val:` false branches
    empty_frames = b"".join(
        [
            _id3v22_frame("TT2", b"\x00   "),
            _id3v22_frame("TP1", b"\x00   "),
            _id3v22_frame("TAL", b"\x00   "),
            _id3v22_frame("TRK", b"\x00   "),
            _id3v22_frame("TYE", b"\x00   "),
            _id3v22_frame("XXX", b"\x00ignored"),
        ]
    )
    f_empty, c_empty = md._parse_id3v2_frames(empty_frames, 2, 0)
    assert f_empty == {}
    assert c_empty is None

    # Truncated v2.2 frame header and oversized frame size
    assert md._parse_id3v2_frames(b"TT2", 2, 0) == ({}, None)
    assert md._parse_id3v2_frames(b"TT2\x00\x00\x20abc", 2, 0) == ({}, None)


def test_parse_id3v23_ext_header_and_empty_frames():
    ext_hdr = struct.pack(">I", 6) + b"\x00" * 6
    frames = b"".join(
        [
            _id3v23_frame("TIT2", b"\x00   "),
            _id3v23_frame("TPE1", b"\x00   "),
            _id3v23_frame("TPE2", b"\x00   "),
            _id3v23_frame("TALB", b"\x00   "),
            _id3v23_frame("TRCK", b"\x00   "),
            _id3v23_frame("TDRC", b"\x00   "),
            _id3v23_frame("COMM", b"\x00ignored"),
            b"\x00\x00\x00\x00",
        ]
    )
    fields, cover = md._parse_id3v2_frames(ext_hdr + frames, 3, 0x40)
    assert fields == {}
    assert cover is None


def test_parse_id3v24_ext_header_non_synchsafe_and_flags():
    # Extended header >= 6 bytes
    ext_hdr = _synchsafe(8) + b"\x00" * 4
    # Frame with non-synchsafe size (byte 3 has 0x80 bit set) that fits inside remaining tag
    bad_ss_payload = b"\x00Hello" + b"\x00" * 124
    non_ss_frame = b"TIT2" + b"\x00\x00\x00\x82" + b"\x00\x00" + bad_ss_payload
    # Unsynced + data-length-indicator text frame
    dli_frame = _id3v24_frame("TPE1", b"\x00\x00\x00\x05\x00Art\xff\x00!", flags=0x03)
    # APIC with data-length-indicator and unsync
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
    apic_payload = b"\x00\x00\x00\x10" + b"\x00image/png\x00\x03d\x00" + png
    apic_frame = _id3v24_frame("APIC", apic_payload, flags=0x03)

    fields, cover = md._parse_id3v2_frames(ext_hdr + non_ss_frame + dli_frame + apic_frame, 4, 0x40)
    assert fields["title"] == "Hello"
    assert fields["artist"] == "Art\xff!"
    assert cover is not None and cover[1] == "image/png"

    # Non-synchsafe frame whose big-endian size overflows tag -> break
    overflow_frame = b"TIT2" + b"\x80\x00\x01\x00" + b"\x00\x00" + b"abc"
    assert md._parse_id3v2_frames(overflow_frame, 4, 0) == ({}, None)

    # Frame with header shorter than 10 bytes
    assert md._parse_id3v2_frames(b"TIT2abc", 4, 0) == ({}, None)


def test_parse_id3v24_apic_oversized_unsync_skipped(monkeypatch):
    monkeypatch.setattr(md, "MAX_LOCAL_COVER_BYTES", 4)
    monkeypatch.setattr(md, "_MAX_PICTURE_DESC_BYTES", 2)
    apic_frame = _id3v24_frame("APIC", b"\x00" * 20, flags=0x02)
    fields, cover = md._parse_id3v2_frames(apic_frame, 4, 0)
    assert fields == {}
    assert cover is None


def test_id3v1_and_duration_oserror_paths():
    assert md._parse_id3v1(_BrokenSeekFile(), 256) == (False, {})
    assert md._estimate_mp3_duration_ms(_BrokenSeekFile(), 0, 256, False) == 0


def test_mp3_cbr_frame_sync_and_invalid_header():
    import io

    # Invalid MPEG version bits followed by valid MPEG-1 Layer III frame (128kbps, 44.1kHz)
    invalid_hdr = b"\xff\xe8\x00\x00"
    valid_hdr = b"\xff\xfb\x90\x00" + b"\x00" * 400
    buf = io.BytesIO(invalid_hdr + valid_hdr)
    dur = md._estimate_mp3_duration_ms(buf, 0, len(invalid_hdr + valid_hdr), False)
    assert dur > 0


def test_flac_vorbis_comment_and_picture_edge_cases(tmp_path: Path):
    # Vorbis comment with too-short buffer, bad vendor len, truncated field, no '=', empty value
    assert md._parse_flac_vorbis_comment(b"\x00\x00") == {}
    assert md._parse_flac_vorbis_comment(struct.pack("<II", 100, 1)) == {}
    comments = [b"NOEQUALS", b"EMPTY=   ", b"TITLE=Track1"]
    vc = struct.pack("<I", 4) + b"test" + struct.pack("<I", len(comments))
    for c in comments:
        vc += struct.pack("<I", len(c)) + c
    # Append truncated field length header
    vc += struct.pack("<I", 999) + b"abc"
    parsed = md._parse_flac_vorbis_comment(vc)
    assert parsed == {"title": "Track1"}

    # FLAC picture: truncated / oversized mime / oversized desc / bad image magic
    import io

    assert md._read_flac_picture(io.BytesIO(b"\x00" * 10), 10) is None
    bad_mime = struct.pack(">II", 3, 999999) + b"\x00" * 40
    assert md._read_flac_picture(io.BytesIO(bad_mime), len(bad_mime)) is None
    bad_desc = struct.pack(">II", 3, 2) + b"ab" + struct.pack(">I", 999999) + b"\x00" * 40
    assert md._read_flac_picture(io.BytesIO(bad_desc), len(bad_desc)) is None
    bad_img = (
        struct.pack(">II", 3, 9)
        + b"image/png"
        + struct.pack(">I", 0)
        + struct.pack(">IIII", 1, 1, 24, 0)
        + struct.pack(">I", 8)
        + b"NOTIMAGE"
    )
    assert md._read_flac_picture(io.BytesIO(bad_img), len(bad_img)) is None

    # Truncated FLAC block header
    short_flac = tmp_path / "short.flac"
    short_flac.write_bytes(b"fLaC\x00\x00")
    meta = md._parse_flac(short_flac, str(tmp_path), 6, 1.0)
    assert meta is not None and meta.format == "flac"

    # Oversized FLAC block header
    oversized = tmp_path / "over.flac"
    oversized.write_bytes(b"fLaC" + bytes([0x80, 0xFF, 0xFF, 0xFF]))
    assert md._has_oversized_flac_block(oversized, max_bytes=16) is True
    assert md.parse_audio_metadata(oversized, str(tmp_path)) is None

    # Non-existent file -> OSError handled
    assert md._has_oversized_flac_block(tmp_path / "missing.flac") is False
    assert md._parse_flac(tmp_path / "missing.flac", str(tmp_path), 100, 1.0) is None


def test_find_folder_cover_edge_cases(tmp_path: Path):
    # Missing parent directory -> OSError
    assert md.find_folder_cover(tmp_path / "nope" / "song.mp3", [tmp_path]) is None

    # Invalid image bytes in folder.jpg
    album_dir = tmp_path / "album"
    album_dir.mkdir()
    (album_dir / "folder.jpg").write_bytes(b"not a real jpeg")
    assert md.find_folder_cover(album_dir / "song.mp3", [tmp_path]) is None

    # Symlink escape outside resolved_roots
    outside = tmp_path / "outside"
    outside.mkdir()
    outside_img = outside / "cover.png"
    outside_img.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16)
    inside = tmp_path / "inside"
    inside.mkdir()
    (inside / "cover.png").symlink_to(outside_img)
    assert md.find_folder_cover(inside / "song.mp3", [inside.resolve()]) is None


# ---------------------------------------------------------------------------
# equalizer.py
# ---------------------------------------------------------------------------


def _make_eq_manager(tmp_path: Path, settings: dict | None = None) -> tuple[EqualizerManager, SimpleNamespace]:
    plugin = SimpleNamespace(
        _settings=settings if settings is not None else {"eq_preset": "flat", "eq_custom_bands": [0.0] * 10}
    )
    mgr = EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"), pid_path=str(tmp_path / "eq.pid"))
    return mgr, plugin


def test_parse_eq_node_id_skips_non_dict_entries():
    payload = json.dumps(
        [
            "junk",
            42,
            {"type": "PipeWire:Interface:Node", "id": 77, "info": {"props": {"node.name": eq_mod.EQ_SINK_NAME}}},
        ]
    )
    assert parse_eq_node_id(payload) == 77
    assert parse_eq_node_id("not-json") is None
    assert parse_eq_node_id("{}") is None


def test_equalizer_write_pid_rejects_symlink(tmp_path: Path):
    mgr, _ = _make_eq_manager(tmp_path)
    target = tmp_path / "real.pid"
    target.write_text("1")
    Path(mgr.pid_path).symlink_to(target)
    mgr._write_pid(12345)
    assert target.read_text() == "1"


def test_equalizer_cleanup_stale_process_kill_error(tmp_path: Path, monkeypatch):
    mgr, _ = _make_eq_manager(tmp_path)
    Path(mgr.pid_path).write_text("999999")
    conf = os.path.abspath(mgr.conf_path)
    cmdline = b"pipewire\x00-c\x00" + conf.encode("utf-8") + b"\x00"

    real_open = open

    def fake_open(path, *args, **kwargs):
        if str(path) == "/proc/999999/cmdline":
            import io

            return io.BytesIO(cmdline)
        return real_open(path, *args, **kwargs)

    async def noop_exec(_fn, *_args, **_kwargs):
        return False

    monkeypatch.setattr("builtins.open", fake_open)
    monkeypatch.setattr(eq_mod, "_exec", noop_exec)
    monkeypatch.setattr(os, "kill", lambda *_a, **_k: (_ for _ in ()).throw(ProcessLookupError("gone")))

    asyncio.run(mgr.cleanup_stale_process())
    assert not Path(mgr.pid_path).exists()


def test_equalizer_resolve_preset_bands_sources(tmp_path: Path):
    mgr, _ = _make_eq_manager(tmp_path, {"eq_preset": "custom", "eq_custom_bands": [1.0] * 10})
    assert mgr._resolve_preset_bands("custom", custom_bands=[2.0] * 10) == [2.0] * 10
    assert mgr._resolve_preset_bands("custom") == [1.0] * 10

    mgr._bt_profile_bands = [3.0] * 10
    assert mgr._resolve_preset_bands("custom") == [3.0] * 10

    mgr._ephemeral_preset = "custom"
    mgr._ephemeral_bands = [4.0] * 10
    assert mgr._resolve_preset_bands("custom") == [4.0] * 10


def test_equalizer_apply_params_and_wait_sink_inactive(tmp_path: Path):
    mgr, _ = _make_eq_manager(tmp_path)
    # Inactive manager returns False immediately
    assert asyncio.run(mgr._apply_pw_cli_params([0.0] * 10)) is False
    assert asyncio.run(mgr._wait_for_eq_sink(timeout_s=0.1)) is False


def test_equalizer_wait_sink_handles_exception_and_succeeds(tmp_path: Path, monkeypatch):
    mgr, _ = _make_eq_manager(tmp_path)
    proc = MagicMock()
    proc.poll.return_value = None
    mgr._process = proc
    calls = {"n": 0}

    async def fake_exec(_fn, *_args, **_kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("transient pactl error")
        return subprocess.CompletedProcess([], 0, stdout=eq_mod.EQ_SINK_NAME, stderr="")

    async def fast_sleep(_s):
        return None

    monkeypatch.setattr(eq_mod, "_exec", fake_exec)
    monkeypatch.setattr(asyncio, "sleep", fast_sleep)
    assert asyncio.run(mgr._wait_for_eq_sink(timeout_s=1.0)) is True


def test_equalizer_apply_preset_and_ephemeral_and_preview(tmp_path: Path, monkeypatch):
    mgr, plugin = _make_eq_manager(tmp_path, {"eq_preset": "flat", "eq_custom_bands": [0.0] * 10})
    mgr._target_hardware_sink = "alsa_output.test"

    async def fake_exec(_fn, *_args, **_kwargs):
        return True

    async def fake_start(_bands):
        proc = MagicMock()
        proc.poll.return_value = None
        proc.pid = 43210
        mgr._process = proc
        mgr._node_id = 55
        return {"ok": True}

    async def fake_apply_params(_bands):
        return True

    async def fast_sleep(_s):
        return None

    monkeypatch.setattr(eq_mod, "_exec", fake_exec)
    monkeypatch.setattr(mgr, "_start_process", fake_start)
    monkeypatch.setattr(mgr, "_apply_pw_cli_params", fake_apply_params)
    monkeypatch.setattr(asyncio, "sleep", fast_sleep)

    # Invalid preset
    bad = asyncio.run(mgr.apply_preset("nonexistent"))
    assert bad["ok"] is False

    # Ephemeral invalid preset & global clear when none active
    assert asyncio.run(mgr.apply_ephemeral_preset("invalid"))["ok"] is False
    assert asyncio.run(mgr.apply_ephemeral_preset("global"))["ok"] is True

    # Apply ephemeral preset twice (second hits idempotent fast-path)
    preset_name = next(p for p in eq_mod.EQ_PRESETS if p not in ("flat", "custom"))
    res1 = asyncio.run(mgr.apply_ephemeral_preset(preset_name, app_id=10, app_name="TestGame"))
    res2 = asyncio.run(mgr.apply_ephemeral_preset(preset_name, app_id=10, app_name="TestGame"))
    assert res1["ok"] is True and res2["ok"] is True

    # set_bands while ephemeral override active -> deferred
    set_res = asyncio.run(mgr.set_bands([1.0] * 10))
    assert set_res["deferred_by_game_override"] is True

    # clear_ephemeral_override restores global preset
    plugin._settings["eq_preset"] = "flat"
    clr = asyncio.run(mgr.clear_ephemeral_override())
    assert clr["ok"] is True

    # preview_bands & clear_preview
    async def run_preview():
        p = await mgr.preview_bands([2.0] * 10)
        c = await mgr.clear_preview()
        c2 = await mgr.clear_preview()
        return p, c, c2

    p_res, c_res, c2_res = asyncio.run(run_preview())
    assert p_res["preview"] is True
    assert c_res["ok"] is True
    assert c2_res["restored"] is False


def test_equalizer_on_sink_changed_restart_failure_and_route(tmp_path: Path, monkeypatch):
    mgr, plugin = _make_eq_manager(tmp_path, {"eq_preset": "rock", "eq_custom_bands": [0.0] * 10})

    assert asyncio.run(mgr.on_sink_changed("bad sink;id"))["ok"] is False

    proc = MagicMock()
    proc.poll.return_value = None
    proc.pid = 1
    mgr._process = proc
    mgr._config_target_sink = "old_sink"
    mgr._active_bands = [1.0] * 10

    async def fail_start(_bands):
        return {"ok": False, "error": "boom"}

    async def fake_exec(_fn, *_args, **_kwargs):
        return True

    monkeypatch.setattr(mgr, "_start_process", fail_start)
    monkeypatch.setattr(eq_mod, "_exec", fake_exec)

    res = asyncio.run(mgr.on_sink_changed("new_sink"))
    assert res["ok"] is False and res["isolated"] is False

    # route_librespot_to_eq when ephemeral override active
    mgr._ephemeral_preset = "rock"
    mgr._process = None
    assert asyncio.run(mgr.route_librespot_to_eq()) is False
    plugin._settings["eq_preset"] = "flat"
    mgr._ephemeral_preset = None
    assert asyncio.run(mgr.route_librespot_to_eq()) is False


def test_equalizer_stop_uses_terminate_for_pid_1(tmp_path: Path, monkeypatch):
    mgr, _ = _make_eq_manager(tmp_path)
    proc = MagicMock()
    proc.poll.return_value = None
    proc.pid = 1
    proc.wait.return_value = 0
    mgr._process = proc

    async def fake_exec(fn, *_args, **_kwargs):
        return fn()

    monkeypatch.setattr(eq_mod, "_exec", fake_exec)
    asyncio.run(mgr.stop())
    proc.terminate.assert_called_once()
