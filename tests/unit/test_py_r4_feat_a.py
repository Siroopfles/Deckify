"""Round 4 unit coverage tests for metadata, dock, equalizer, and soundtrack."""

from __future__ import annotations

import asyncio
import io
import os
import struct
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from py_modules.features import dock, equalizer, soundtrack
from py_modules.features.local_music import metadata

# ── local_music/metadata.py ──────────────────────────────────────────────────


def test_decode_id3_text_lookup_error(monkeypatch):
    monkeypatch.setitem(metadata._ID3_TEXT_ENCODINGS, 99, "no_such_codec_xyz")
    assert metadata._decode_id3_text(b"\x63hello") == ""


def test_extract_pic_cover_oversized_and_empty():
    # Empty image payload after null-terminated description
    assert metadata._extract_pic_cover(b"\x00PNG\x03\x00") is None
    # Oversized image payload
    big = b"\x00JPG\x03\x00" + b"\xff\xd8\xff" + b"a" * (metadata.MAX_LOCAL_COVER_BYTES + 1)
    assert metadata._extract_pic_cover(big) is None


def test_parse_id3v2_v2_and_v3_v4_edge_cases():
    # v2 with padding terminator \x00\x00\x00 and invalid PIC frame (triggers _consider_cover(None))
    pic_frame = b"PIC" + (6).to_bytes(3, "big") + b"\x00JPG\x03\x00"
    v2_data = pic_frame + b"\x00\x00\x00" + b"extra"
    fields, cover = metadata._parse_id3v2_frames(v2_data, 2, 0)
    assert fields == {}
    assert cover is None

    # v2 with empty text frame and cover already set (non-3 then 3)
    jpg_data = b"\xff\xd8\xff\xe0" + b"\x00" * 10
    pic_other = b"PIC" + (6 + len(jpg_data)).to_bytes(3, "big") + b"\x00JPG\x01\x00" + jpg_data
    pic_front = b"PIC" + (6 + len(jpg_data)).to_bytes(3, "big") + b"\x00JPG\x03\x00" + jpg_data
    _, cover2 = metadata._parse_id3v2_frames(pic_other + pic_front, 2, 0)
    assert cover2 is not None and cover2[1] == "image/jpeg"

    # v3 with zero frame terminator
    fields3, cover3 = metadata._parse_id3v2_frames(b"\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00", 3, 0)
    assert fields3 == {} and cover3 is None

    # v3 with frame_size == 0
    zero_frame = b"TIT2" + struct.pack(">I", 0) + b"\x00\x00"
    fields4, _ = metadata._parse_id3v2_frames(zero_frame, 3, 0)
    assert fields4 == {}

    # v4 APIC with data-length indicator (flag 0x01) and NO unsync flag (0x02)
    apic_body = b"\x00\x00\x00\x10" + b"\x00image/jpeg\x00\x03\x00" + jpg_data
    apic_frame = b"APIC" + struct.pack(">I", len(apic_body)) + bytes([0x00, 0x01]) + apic_body
    # Use synchsafe size if possible
    sz = len(apic_body)
    ss = bytes([(sz >> 21) & 0x7F, (sz >> 14) & 0x7F, (sz >> 7) & 0x7F, sz & 0x7F])
    apic_frame = b"APIC" + ss + bytes([0x00, 0x01]) + apic_body
    _, cover4 = metadata._parse_id3v2_frames(apic_frame, 4, 0)
    assert cover4 is not None and cover4[1] == "image/jpeg"

    # v4 APIC with unsync flag and oversized payload -> skipped
    oversized_len = metadata.MAX_LOCAL_COVER_BYTES + metadata._MAX_PICTURE_DESC_BYTES + 10
    big_apic = b"\x00" * oversized_len
    ss_big = bytes(
        [
            (oversized_len >> 21) & 0x7F,
            (oversized_len >> 14) & 0x7F,
            (oversized_len >> 7) & 0x7F,
            oversized_len & 0x7F,
        ]
    )
    big_frame = b"APIC" + ss_big + bytes([0x00, 0x02]) + big_apic
    _, cover5 = metadata._parse_id3v2_frames(big_frame, 4, 0)
    assert cover5 is None

    # v4 non-text frame with data-length indicator and empty text
    tit_body = b"\x00\x00\x00\x01\x03"
    tit_frame = b"TIT2" + bytes([0, 0, 0, len(tit_body)]) + bytes([0x00, 0x01]) + tit_body
    fields6, _ = metadata._parse_id3v2_frames(tit_frame, 4, 0)
    assert fields6 == {}

    # v4 extended header with ext_size < 6
    ext_small = bytes([0, 0, 0, 4]) + b"TIT2" + bytes([0, 0, 0, 3]) + b"\x00\x00\x03A"
    fields7, _ = metadata._parse_id3v2_frames(ext_small, 4, 0x40)
    assert isinstance(fields7, dict)


def test_parse_id3v1_partial_fields():
    # Minimal TAG with only blanks and no track (v1.0)
    raw = b"TAG" + b" " * 125
    has_tag, out = metadata._parse_id3v1(io.BytesIO(raw), 128)
    assert has_tag is True
    assert out == {}

    # v1 with title, artist, album, year, track
    raw_full = (
        b"TAG"
        + b"MyTitle".ljust(30, b"\x00")
        + b"MyArtist".ljust(30, b"\x00")
        + b"MyAlbum".ljust(30, b"\x00")
        + b"2024"
        + b" " * 28
        + b"\x00\x05\x00"
    )
    has_tag2, out2 = metadata._parse_id3v1(io.BytesIO(raw_full), 128)
    assert has_tag2 is True
    assert out2 == {"title": "MyTitle", "artist": "MyArtist", "album": "MyAlbum", "year": "2024", "track": "5"}


def test_estimate_mp3_duration_zero_bitrate_and_layers(monkeypatch):
    # Monkeypatch bitrate table entry to 0 to exercise defensive check
    orig = metadata._BITRATE_TABLE[(1, 3)]
    monkeypatch.setitem(metadata._BITRATE_TABLE, (1, 3), (0,) * 16)
    # MPEG1 Layer3 44.1kHz header: 0xFF 0xFB 0x90 0x00
    buf = b"\xff\xfb\x90\x00" + b"\x00" * 100
    assert metadata._estimate_mp3_duration_ms(io.BytesIO(buf), 0, len(buf), False) == 0
    monkeypatch.setitem(metadata._BITRATE_TABLE, (1, 3), orig)

    # MPEG1 Layer1 header (layer_bits=3 -> layer=1): 0xFF 0xFF 0x90 0x00
    buf_l1 = b"\xff\xff\x90\x00" + b"\x00" * 100
    assert metadata._estimate_mp3_duration_ms(io.BytesIO(buf_l1), 0, len(buf_l1), False) > 0

    # MPEG1 Layer2 header (layer_bits=2 -> layer=2): 0xFF 0xFD 0x90 0x00
    buf_l2 = b"\xff\xfd\x90\x00" + b"\x00" * 100
    assert metadata._estimate_mp3_duration_ms(io.BytesIO(buf_l2), 0, len(buf_l2), False) > 0

    # MPEG1 Layer3 with Xing header present but flags missing 0x01
    xing_buf = b"\xff\xfb\x90\x00" + b"\x00" * 32 + b"Xing" + struct.pack(">I", 0) + b"\x00" * 20
    assert metadata._estimate_mp3_duration_ms(io.BytesIO(xing_buf), 0, len(xing_buf), False) > 0

    # MPEG1 Layer3 with Xing header and total_frames == 0
    xing_zero = b"\xff\xfb\x90\x00" + b"\x00" * 32 + b"Xing" + struct.pack(">II", 1, 0) + b"\x00" * 20
    assert metadata._estimate_mp3_duration_ms(io.BytesIO(xing_zero), 0, len(xing_zero), False) > 0

    # MPEG1 Layer3 with VBRI header and total_frames == 0
    vbri_zero = b"\xff\xfb\x90\x00" + b"\x00" * 32 + b"VBRI" + b"\x00" * 10 + struct.pack(">I", 0) + b"\x00" * 10
    assert metadata._estimate_mp3_duration_ms(io.BytesIO(vbri_zero), 0, len(vbri_zero), False) > 0


def test_parse_flac_vorbis_and_picture_edge_cases(tmp_path):
    # Vendor len runs past end -> empty dict
    vc_short = struct.pack("<I", 100) + b"abcd"
    assert metadata._parse_flac_vorbis_comment(vc_short) == {}

    # Count=1, field_len exceeds remaining bytes
    vc_bad_field = struct.pack("<I", 0) + struct.pack("<II", 1, 50) + b"a=b"
    assert metadata._parse_flac_vorbis_comment(vc_bad_field) == {}

    # Valid vorbis comment with empty value & non-key & duplicate key
    def _field(b: bytes) -> bytes:
        return struct.pack("<I", len(b)) + b

    vc_ok = (
        struct.pack("<I", 0)
        + struct.pack("<I", 4)
        + _field(b"noeq")
        + _field(b"TITLE=")
        + _field(b"TITLE=One")
        + _field(b"TITLE=Two")
    )
    assert metadata._parse_flac_vorbis_comment(vc_ok) == {"title": "One"}

    # _read_flac_picture truncated at various offsets
    assert metadata._read_flac_picture(io.BytesIO(b"\x00" * 40), 10) is None
    assert metadata._read_flac_picture(io.BytesIO(struct.pack(">II", 3, 100000)), 40) is None
    # Valid mime_len=1, then truncated desc_len
    bio = io.BytesIO(struct.pack(">II", 3, 1) + b"a" + b"\x00" * 30)
    assert metadata._read_flac_picture(bio, 40) is None

    # desc_len oversized
    bio2 = io.BytesIO(struct.pack(">II", 3, 0) + struct.pack(">I", 100000) + b"\x00" * 40)
    assert metadata._read_flac_picture(bio2, 60) is None

    # data_len > block_end
    bio3 = io.BytesIO(struct.pack(">II", 3, 0) + struct.pack(">I", 0) + b"\x00" * 16 + struct.pack(">I", 999))
    assert metadata._read_flac_picture(bio3, 40) is None

    # data_len == 0
    bio4 = io.BytesIO(struct.pack(">II", 3, 0) + struct.pack(">I", 0) + b"\x00" * 16 + struct.pack(">I", 0))
    assert metadata._read_flac_picture(bio4, 40) is None

    # _parse_flac with block length exceeding file size
    flac_bad = tmp_path / "bad.flac"
    flac_bad.write_bytes(b"fLaC" + bytes([0x80, 0x00, 0xFF, 0xFF]) + b"\x00" * 4)
    res = metadata._parse_flac(flac_bad, str(tmp_path), flac_bad.stat().st_size, 0.0)
    assert res is not None and res.duration_ms == 0

    # _has_oversized_flac_block: not fLaC, truncated header, next_pos > file_size
    not_flac = tmp_path / "nope.flac"
    not_flac.write_bytes(b"NOPE1234")
    assert metadata._has_oversized_flac_block(not_flac) is False

    trunc_flac = tmp_path / "trunc.flac"
    trunc_flac.write_bytes(b"fLaC\x00\x00")
    assert metadata._has_oversized_flac_block(trunc_flac) is False

    assert metadata._has_oversized_flac_block(flac_bad) is False


def test_find_folder_cover_errors(tmp_path, monkeypatch):
    audio = tmp_path / "track.mp3"
    audio.write_bytes(b"abc")
    cover = tmp_path / "folder.jpg"
    cover.write_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 10)

    # scandir OSError
    orig_scandir = os.scandir
    monkeypatch.setattr(os, "scandir", lambda _p: (_ for _ in ()).throw(OSError("no dir")))
    assert metadata.find_folder_cover(audio, [tmp_path]) is None
    monkeypatch.setattr(os, "scandir", orig_scandir)

    # resolve OSError
    orig_resolve = Path.resolve

    def _bad_resolve(self, *args, **kwargs):
        if self.name == "folder.jpg":
            raise OSError("bad resolve")
        return orig_resolve(self, *args, **kwargs)

    monkeypatch.setattr(Path, "resolve", _bad_resolve)
    assert metadata.find_folder_cover(audio, [tmp_path]) is None
    monkeypatch.setattr(Path, "resolve", orig_resolve)

    # stat OSError
    orig_read_bytes = Path.read_bytes

    def _bad_read(self):
        if self.name == "folder.jpg":
            raise OSError("no read")
        return orig_read_bytes(self)

    monkeypatch.setattr(Path, "read_bytes", _bad_read)
    assert metadata.find_folder_cover(audio, [tmp_path]) is None
    monkeypatch.setattr(Path, "read_bytes", orig_read_bytes)


# ── dock.py ──────────────────────────────────────────────────────────────────


def test_dock_get_detailed_sinks_fallbacks(monkeypatch):
    def _fake_run(cmd, **kwargs):
        if "get-default-sink" in cmd:
            return SimpleNamespace(returncode=1, stdout="")
        return SimpleNamespace(returncode=1, stdout="")

    monkeypatch.setattr(dock, "_build_deck_command", lambda args: (args, {}))
    monkeypatch.setattr(subprocess, "run", _fake_run)
    monkeypatch.setattr(
        dock,
        "_get_pactl_sinks",
        lambda: [
            {"name": "", "description": "empty"},
            {"name": dock.EQ_SINK_NAME, "description": "eq"},
            {"name": "alsa_output.usb-DAC", "description": "USB DAC"},
        ],
    )
    sinks, default_sink = dock.get_detailed_sinks()
    assert default_sink == ""
    assert len(sinks) == 1 and sinks[0]["kind"] == "usb"


def test_dock_select_target_auto_hdmi_and_none():
    hdmi = [{"name": "alsa_output.pci-0000_04_00.1.hdmi-stereo", "kind": "hdmi"}]
    assert dock.select_dock_target(hdmi, "auto") == hdmi[0]
    assert dock.select_dock_target([{"name": "alsa_output.pci-acp5x", "kind": "internal"}], "auto") is None


def test_dock_switcher_monitor_and_settings(monkeypatch):
    plugin = SimpleNamespace(_settings={})
    sw = dock.DockAudioSwitcher(plugin)

    # _monitor_loop exits early when pactl is missing
    monkeypatch.setattr(dock.shutil, "which", lambda _name: None)
    asyncio.run(sw._monitor_loop())
    assert sw._running is False

    # _monitor_loop handles subprocess without stdout and backoff
    class _FakeProc:
        stdout = None
        returncode = 0

    async def _fake_exec_sub(*args, **kwargs):
        sw._running = False
        return _FakeProc()

    monkeypatch.setattr(dock.shutil, "which", lambda _name: "/usr/bin/pactl")
    monkeypatch.setattr(dock, "_build_deck_command", lambda args: (args, {}))
    monkeypatch.setattr(asyncio, "create_subprocess_exec", _fake_exec_sub)
    sw._running = True
    asyncio.run(sw._monitor_loop())
    assert sw._running is False

    # _monitor_loop exception path with backoff
    calls = {"n": 0}

    async def _failing_sub(*args, **kwargs):
        calls["n"] += 1
        sw._running = False
        raise RuntimeError("boom")

    monkeypatch.setattr(asyncio, "create_subprocess_exec", _failing_sub)
    sw._running = True
    asyncio.run(sw._monitor_loop())
    assert calls["n"] == 1

    # _monitor_loop readline hotplug + terminate
    class _FakeStdout:
        def __init__(self):
            self._lines = [b"Event 'new' on sink #1\n", b""]

        async def readline(self):
            return self._lines.pop(0) if self._lines else b""

    class _FakeProc2:
        stdout = _FakeStdout()
        returncode = None

        def terminate(self):
            self.returncode = 0

        async def wait(self):
            return 0

    scheduled = []
    monkeypatch.setattr(sw, "_schedule_debounced_evaluate", lambda: scheduled.append(True))

    async def _fake_sub2(*args, **kwargs):
        return _FakeProc2()

    monkeypatch.setattr(asyncio, "create_subprocess_exec", _fake_sub2)

    async def _run_hotplug():
        sw._running = True
        orig_sleep = asyncio.sleep

        async def _stop_sleep(_s):
            sw._running = False
            await orig_sleep(0)

        monkeypatch.setattr(asyncio, "sleep", _stop_sleep)
        await sw._monitor_loop()

    asyncio.run(_run_hotplug())
    assert scheduled == [True]


def test_dock_switcher_tv_mode_and_disable(monkeypatch):
    plugin = SimpleNamespace(_settings={"dock_auto_switch_enabled": False})
    sw = dock.DockAudioSwitcher(plugin)

    # on_tv_mode_changed when not running
    asyncio.run(sw.on_tv_mode_changed(True))
    assert sw._tv_mode_active is True

    # on_tv_mode_changed when running catches exception
    sw._running = True

    async def _boom():
        raise RuntimeError("eval fail")

    monkeypatch.setattr(sw, "evaluate_now", _boom)
    asyncio.run(sw.on_tv_mode_changed(False))
    assert sw._tv_mode_active is False

    # on_settings_changed disable when _docked_sink is set
    sw._docked_sink = "alsa_output.usb-DAC"
    monkeypatch.setattr(dock, "_exec", AsyncMock(return_value=([], "")))
    restore_mock = AsyncMock()
    monkeypatch.setattr(sw, "_restore_pre_dock", restore_mock)
    asyncio.run(sw.on_settings_changed("dock_auto_switch_enabled", False))
    assert sw._status == "disabled"
    restore_mock.assert_awaited_once()

    # _resolve_sink_label fallback
    assert sw._resolve_sink_label("missing", []) == "missing"

    # _is_bluetooth_active via EQ target_hardware_sink
    plugin._equalizer_manager = SimpleNamespace(is_active=True, _target_hardware_sink="bluez_output.AA_BB")
    assert sw._is_bluetooth_active("alsa_output.pci-acp5x") is True


def test_dock_switcher_is_plugin_playing_and_transitions(monkeypatch):
    plugin = SimpleNamespace(_settings={}, _poll_play_state="paused")
    sw = dock.DockAudioSwitcher(plugin)

    # callable _is_playing raising
    def _bad_playing():
        raise RuntimeError("nope")

    plugin._is_playing = _bad_playing
    assert sw._is_plugin_playing() is False

    # _is_playing returning True
    plugin._is_playing = lambda: True
    assert sw._is_plugin_playing() is True

    # _resolve_current_active_sink via EQ active
    plugin._equalizer_manager = SimpleNamespace(is_active=True, _target_hardware_sink="alsa_output.usb-1")
    assert sw._resolve_current_active_sink("alsa_output.pci-acp5x") == "alsa_output.usb-1"

    # _resolve_current_active_sink None when only eq_virtual
    plugin._equalizer_manager = SimpleNamespace(is_active=False)
    assert sw._resolve_current_active_sink(dock.EQ_SINK_NAME) is None

    # evaluate_now with invalid _exec return & dock_target_sink manual override reset
    sw._known_sink_names = {"alsa_output.usb-1"}
    sw._active_sink = "alsa_output.usb-1"
    plugin._settings = {
        "dock_auto_switch_enabled": True,
        "dock_target_sink": "auto",
        "auto_pause_on_sink_loss": True,
    }
    monkeypatch.setattr(dock, "_exec", AsyncMock(return_value=None))
    monkeypatch.setattr(dock.decky, "emit", AsyncMock())
    asyncio.run(sw.evaluate_now())
    assert sw._status == "idle"

    # evaluate_now with _manual_override when target changes
    sw._manual_override = True
    sw._dock_session_sink = "alsa_output.usb-OLD"
    usb_sinks = [{"name": "alsa_output.usb-NEW", "description": "New USB", "kind": "usb"}]
    monkeypatch.setattr(dock, "_exec", AsyncMock(return_value=(usb_sinks, "alsa_output.pci-acp5x")))
    monkeypatch.setattr(dock.volume, "set_audio_sink", AsyncMock(return_value={"ok": False}))
    asyncio.run(sw.evaluate_now())
    assert sw._manual_override is False

    # _restore_pre_dock pause error suppressed
    plugin._poll_play_state = "playing"
    plugin._settings = {"dock_pause_on_undock": True}
    plugin.control_playback = AsyncMock(side_effect=RuntimeError("pause fail"))
    monkeypatch.setattr(dock.volume, "configure_pipewire_clock", AsyncMock())
    sw._pre_dock_sink = None
    asyncio.run(sw._restore_pre_dock([], dock.EQ_SINK_NAME, skip_pause=False))
    assert sw._status == "idle"

    # get_tv_hardware_context OSError fallback
    monkeypatch.setattr(dock, "_exec", AsyncMock(return_value=([], "")))
    from py_modules.features import eco

    monkeypatch.setattr(eco, "read_power_supply_state", lambda: (_ for _ in ()).throw(OSError("no sysfs")))
    ctx = asyncio.run(dock.get_tv_hardware_context(plugin))
    assert "is_steam_machine" in ctx


# ── equalizer.py ─────────────────────────────────────────────────────────────


def test_equalizer_parse_node_id_and_misc(tmp_path, monkeypatch):
    # non-list JSON
    assert equalizer.parse_eq_node_id('{"a": 1}') is None

    plugin = SimpleNamespace(_settings={"eq_preset": "flat", "eq_custom_bands": [0.0] * 10})
    conf = tmp_path / "eq.conf"
    pid = tmp_path / "eq.pid"
    mgr = equalizer.EqualizerManager(plugin, conf_path=str(conf), pid_path=str(pid))

    # _clear_pid symlink path
    link = tmp_path / "link.pid"
    link.symlink_to(tmp_path / "nonexistent")
    mgr.pid_path = str(link)
    mgr._clear_pid()
    assert not link.exists() and not link.is_symlink()

    # _clear_pid exception path
    mgr.pid_path = str(pid)
    pid.write_text("123")
    monkeypatch.setattr(os, "remove", lambda _p: (_ for _ in ()).throw(PermissionError("deny")))
    mgr._clear_pid()

    # cleanup_stale_process with symlink pid_path
    link.symlink_to(tmp_path / "target")
    mgr.pid_path = str(link)
    asyncio.run(mgr.cleanup_stale_process())


def test_equalizer_routing_and_start_errors(tmp_path, monkeypatch):
    plugin = SimpleNamespace(_settings={"eq_preset": "flat", "eq_custom_bands": [0.0] * 10})
    conf = tmp_path / "eq.conf"
    pid = tmp_path / "eq.pid"
    mgr = equalizer.EqualizerManager(plugin, conf_path=str(conf), pid_path=str(pid))

    # _route_librespot_to_sink TypeError fallback
    calls = []

    async def _fake_exec_type(fn, *args, **kwargs):
        calls.append(len(args))
        if len(args) == 4:
            raise TypeError("old sig")
        return True

    monkeypatch.setattr(equalizer, "_exec", _fake_exec_type)
    assert asyncio.run(mgr._route_librespot_to_sink("hw")) is True
    assert 2 in calls

    # _route_eq_output_to_sink TypeError fallback
    async def _only_type_err(fn, *args, **kwargs):
        raise TypeError("old sig")

    monkeypatch.setattr(equalizer, "_exec", _only_type_err)
    assert asyncio.run(mgr._route_eq_output_to_sink("hw")) is False

    # _start_process symlink conf_path
    conf.symlink_to(tmp_path / "target.conf")
    res = asyncio.run(mgr._start_process([0.0] * 10))
    assert res["ok"] is False and "symlink" in res["error"]
    conf.unlink()

    # _start_process wait_for_eq_sink fails
    class _DeadProc:
        pid = 12345

        def poll(self):
            return 1

    monkeypatch.setattr(subprocess, "Popen", lambda *a, **kw: _DeadProc())
    monkeypatch.setattr(mgr, "_wait_for_eq_sink", AsyncMock(return_value=False))
    monkeypatch.setattr(mgr, "_fallback_to_hardware_sink", AsyncMock())
    monkeypatch.setattr(mgr, "stop", AsyncMock())
    res2 = asyncio.run(mgr._start_process([0.0] * 10))
    assert res2["ok"] is False

    # apply_preset when not active and start fails
    monkeypatch.setattr(mgr, "_start_process", AsyncMock(return_value={"ok": False, "error": "fail"}))
    res3 = asyncio.run(mgr.apply_preset("rock"))
    assert res3["ok"] is False


def test_equalizer_preview_set_bands_and_stop(tmp_path, monkeypatch):
    plugin = SimpleNamespace(_settings={"eq_preset": "flat", "eq_custom_bands": [0.0] * 10})
    mgr = equalizer.EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"), pid_path=str(tmp_path / "eq.pid"))

    # preview_bands when _ensure_started_locked fails
    monkeypatch.setattr(mgr, "_ensure_started_locked", AsyncMock(return_value={"ok": False, "error": "no pw"}))
    res = asyncio.run(mgr.preview_bands([1.0] * 10))
    assert res["ok"] is False and mgr._preview_active is False

    # preview_bands when cancelled mid-flight
    async def _cancel_preview(_bands):
        mgr._preview_active = False
        return None

    monkeypatch.setattr(mgr, "_ensure_started_locked", _cancel_preview)
    res2 = asyncio.run(mgr.preview_bands([1.0] * 10))
    assert res2.get("cancelled") is True

    # _throttled_pw_cli_flush when cancelled
    async def _run_throttle():
        orig_sleep = asyncio.sleep
        monkeypatch.setattr(asyncio, "sleep", AsyncMock(side_effect=asyncio.CancelledError()))
        await mgr._throttled_pw_cli_flush()
        monkeypatch.setattr(asyncio, "sleep", orig_sleep)

    asyncio.run(_run_throttle())

    # _debounced_save_settings when cancelled
    async def _run_save():
        orig_sleep = asyncio.sleep
        monkeypatch.setattr(asyncio, "sleep", AsyncMock(side_effect=asyncio.CancelledError()))
        await mgr._debounced_save_settings()
        monkeypatch.setattr(asyncio, "sleep", orig_sleep)

    asyncio.run(_run_save())

    # set_bands when ephemeral override becomes active inside lock
    monkeypatch.setattr(equalizer, "spawn_supervised", lambda *a, **kw: MagicMock(done=lambda: True))
    mgr._ephemeral_preset = None
    orig_ensure = AsyncMock(return_value={"ok": False, "error": "boom"})
    monkeypatch.setattr(mgr, "_ensure_started_locked", orig_ensure)
    res3 = asyncio.run(mgr.set_bands([2.0] * 10))
    assert res3["ok"] is False

    async def _set_override(_bands):
        mgr._ephemeral_preset = "bass"
        return None

    monkeypatch.setattr(mgr, "_ensure_started_locked", _set_override)
    res4 = asyncio.run(mgr.set_bands([2.0] * 10))
    assert res4.get("deferred_by_game_override") is True

    mgr._ephemeral_preset = None

    async def _bump_seq(_bands):
        mgr._eq_seq += 1
        return None

    monkeypatch.setattr(mgr, "_ensure_started_locked", _bump_seq)
    res5 = asyncio.run(mgr.set_bands([2.0] * 10))
    assert res5.get("cancelled") is True

    # stop() exception fallback with SIGKILL and proc.kill()
    class _StubbornProc:
        pid = 1

        def poll(self):
            return None

        def terminate(self):
            raise RuntimeError("term fail")

        def kill(self):
            pass

        def wait(self):
            return 0

    mgr._process = _StubbornProc()
    monkeypatch.setattr(equalizer, "_exec", AsyncMock(return_value=0))
    asyncio.run(mgr.stop())
    assert mgr._process is None

    # unload() cancels pending _save_task and saves
    save_mock = MagicMock()
    monkeypatch.setattr(equalizer, "_save_settings", save_mock)
    mgr._save_task = MagicMock(done=lambda: False)
    asyncio.run(mgr.unload())
    mgr._save_task = None
    save_mock.assert_called_once()


# ── soundtrack.py ────────────────────────────────────────────────────────────


def test_soundtrack_get_player_state_and_helpers(monkeypatch):
    plugin = SimpleNamespace(
        _settings={},
        _ensure_token=AsyncMock(return_value="tok"),
        control_playback=AsyncMock(),
        play_tracks=AsyncMock(return_value={"ok": False}),
        _auto_transfer_and_play=AsyncMock(return_value={"ok": True}),
    )
    mgr = soundtrack.SoundtrackManager(plugin)

    # get_player_state returns None on API exception
    monkeypatch.setattr(soundtrack, "_exec", AsyncMock(side_effect=RuntimeError("net")))
    assert asyncio.run(mgr.get_player_state()) is None

    # get_player_state returns None on empty data
    monkeypatch.setattr(soundtrack, "_exec", AsyncMock(return_value=None))
    assert asyncio.run(mgr.get_player_state()) is None

    # get_player_state success
    monkeypatch.setattr(
        soundtrack,
        "_exec",
        AsyncMock(
            return_value={
                "is_playing": True,
                "context": {"uri": "spotify:playlist:1"},
                "item": {"uri": "spotify:track:1"},
                "progress_ms": 1200,
                "device": {"volume_percent": 75},
            }
        ),
    )
    snap = asyncio.run(mgr.get_player_state())
    assert snap["is_playing"] is True and snap["volume"] == 75

    # _play wakes device and retries
    plugin.play_tracks = AsyncMock(side_effect=[{"ok": False}, {"ok": True}])
    res = asyncio.run(mgr._play(context_uri="spotify:playlist:1"))
    assert res["ok"] is True


def test_soundtrack_exit_sleep_locked_and_rpc(monkeypatch):
    fader = SimpleNamespace(_sleep_locked=True, _game_override="x", _duck_reasons={"game", "overlay"})
    plugin = SimpleNamespace(
        _settings={"active_game_override_snapshot": {"app_id": 1}},
        _volume_fader=fader,
        _equalizer_manager=SimpleNamespace(clear_ephemeral_override=AsyncMock()),
    )
    mgr = soundtrack.SoundtrackManager(plugin)
    mgr._active_game_app_id = 1
    mgr._playback_altered = True
    monkeypatch.setattr(mgr, "get_player_state", AsyncMock(return_value=None))
    monkeypatch.setattr(soundtrack.decky, "emit", AsyncMock())
    monkeypatch.setattr(mgr, "_persist", lambda: None)

    asyncio.run(mgr._run_exit(1))
    assert fader._game_override is None
    assert "game" not in fader._duck_reasons
    assert "overlay" not in fader._duck_reasons

    # _run_exit with overlay duck reason discarded via fallback (no set_duck_reason)
    fader2 = SimpleNamespace(_sleep_locked=False, _duck_reasons={"overlay"}, clear_game_override=AsyncMock())
    plugin._volume_fader = fader2
    mgr._active_game_app_id = 1
    mgr._playback_altered = False
    asyncio.run(mgr._run_exit(1))
    assert "overlay" not in fader2._duck_reasons

    # clear_active_eq_preview_rpc exception suppressed
    plugin._equalizer_manager = SimpleNamespace(
        _preview_active=True,
        clear_preview=AsyncMock(side_effect=RuntimeError()),
    )
    asyncio.run(soundtrack.clear_active_eq_preview_rpc(plugin))

    # save_game_soundtrack_profile_rpc with invalid app_id
    plugin._clear_active_eq_preview = AsyncMock()
    bad = asyncio.run(soundtrack.save_game_soundtrack_profile_rpc(plugin, -1, {}))
    assert bad["ok"] is False

    # handle_app_lifetime_event_rpc exception path
    plugin._get_soundtrack_manager = lambda: SimpleNamespace(
        handle_app_lifecycle=AsyncMock(side_effect=RuntimeError("boom"))
    )
    err = asyncio.run(soundtrack.handle_app_lifetime_event_rpc(plugin, 100, True))
    assert err["ok"] is False and "boom" in err["error"]
