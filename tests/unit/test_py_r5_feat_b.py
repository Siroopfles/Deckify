"""Round 5 unit coverage tests for voice, local_music, backup, flatpak_installer, and soundtrack."""

from __future__ import annotations

import asyncio
import json
import os
import struct
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from py_modules.features import backup, flatpak_installer, soundtrack
from py_modules.features.local_music import metadata, scanner
from py_modules.features.voice import engine as voice_engine
from py_modules.features.voice import recorder as voice_recorder

# ── voice/engine.py ──────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_voice_engine_validation_and_parse(monkeypatch, tmp_path):
    assert voice_engine.validate_binary_path(123) is None  # type: ignore[arg-type]
    assert voice_engine.validate_binary_path("/usr/bin/whisper-cli;rm") is None

    with pytest.raises(ValueError):
        voice_engine.validate_mic_source(123)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        voice_engine.validate_mic_source("-bad")
    with pytest.raises(ValueError):
        voice_engine.validate_mic_source("bad source")
    with pytest.raises(ValueError):
        voice_engine.validate_mic_source("alsa_output.pci.monitor")

    # resolve_stt_engine picks custom validated path when own & system missing.
    fake_bin = tmp_path / "whisper-cli"
    fake_bin.write_text("#!/bin/sh\n", encoding="utf-8")
    fake_bin.chmod(0o755)
    monkeypatch.setattr(voice_engine, "_voice_bin_path", lambda: str(tmp_path / "missing"))
    monkeypatch.setattr(voice_engine, "_is_executable_file", lambda p: p == str(fake_bin))
    monkeypatch.setattr(voice_engine, "_is_known_binary_path", lambda p: p == str(fake_bin))
    res = voice_engine.resolve_stt_engine(str(fake_bin))
    assert res["available"] is True and res["source"] == "custom"

    # parse_pactl_sources_short skips blank, single-token, and .monitor lines.
    out = "\nonlyone\n1\talsa_output.monitor\tPipeWire\n2\talsa_input.mic\tPipeWire\ts16le\tRUNNING\n"
    parsed = voice_engine.parse_pactl_sources_short(out, default_source="alsa_input.mic")
    assert len(parsed) == 1 and parsed[0]["is_default"] is True

    # build_whisper_cmd invalid threads falls back to 4; sanitize_transcript empty.
    cmd = voice_engine.build_whisper_cmd(
        "/usr/bin/whisper-cli", "/m.bin", "/a.wav", threads="bad"  # type: ignore[arg-type]
    )
    assert cmd[-1] == "4"
    assert voice_engine.sanitize_transcript("") == ""

    with pytest.raises(ValueError):
        voice_engine._validate_cmd_arg_path(123, "x")  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        voice_engine._validate_cmd_arg_path("   ", "x")


@pytest.mark.asyncio
async def test_voice_engine_terminate_list_and_transcribe_errors(monkeypatch):
    # _terminate_async_proc already exited returns immediately.
    await voice_engine._terminate_async_proc(SimpleNamespace(returncode=0))

    # _terminate_async_proc TimeoutError -> kill.
    killed = {"k": False}

    class _StubbornProc:
        returncode = None

        def terminate(self):
            pass

        def kill(self):
            killed["k"] = True

        async def wait(self):
            if not killed["k"]:
                await asyncio.Event().wait()
            return -9

    monkeypatch.setattr(voice_engine, "_TERM_TIMEOUT_SEC", 0.01)
    monkeypatch.setattr(voice_engine, "_KILL_TIMEOUT_SEC", 0.05)
    await voice_engine._terminate_async_proc(_StubbornProc())
    assert killed["k"] is True

    # list_mic_sources non-zero rc and exception paths.
    assert await voice_engine.list_mic_sources(runner=AsyncMock(return_value=(1, b"", b""))) == []
    assert await voice_engine.list_mic_sources(runner=AsyncMock(side_effect=OSError("no pactl"))) == []

    # list_mic_sources succeeds even if get-default-source raises.
    calls = {"n": 0}

    async def _runner(_cmd, _timeout):
        calls["n"] += 1
        if calls["n"] == 1:
            return 0, b"1\talsa_input.mic\tPipeWire\n", b""
        raise RuntimeError("default failed")

    sources = await voice_engine.list_mic_sources(runner=_runner)
    assert len(sources) == 1 and sources[0]["is_default"] is False

    # transcribe_wav errors: bad arg, privilege drop unavailable, timeout, FileNotFoundError, OSError, non-zero rc.
    r_bad = await voice_engine.transcribe_wav("-bad", "/m", "/w")
    assert r_bad["ok"] is False

    monkeypatch.setattr(voice_engine, "_is_known_binary_path", lambda _p: True)
    monkeypatch.setattr(voice_engine, "_build_deck_command", lambda _c: (_ for _ in ()).throw(RuntimeError("no drop")))
    r_priv = await voice_engine.transcribe_wav("/usr/bin/whisper-cli", "/m", "/w")
    assert r_priv["error"] == "privilege_drop_unavailable"

    monkeypatch.setattr(voice_engine, "_build_deck_command", lambda c: (c, {}))
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(side_effect=FileNotFoundError()))
    r_nf = await voice_engine.transcribe_wav("/usr/bin/whisper-cli", "/m", "/w")
    assert r_nf["error"] == "binary_not_found"

    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(side_effect=OSError("boom")))
    r_os = await voice_engine.transcribe_wav("/usr/bin/whisper-cli", "/m", "/w")
    assert r_os["error"] == "subprocess_error"

    rc_proc = SimpleNamespace(returncode=2, communicate=AsyncMock(return_value=(b"", b"err")))
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=rc_proc))
    r_rc = await voice_engine.transcribe_wav("/usr/bin/whisper-cli", "/m", "/w")
    assert r_rc["error"] == "exit_2"

    # _default_exec_capture timeout terminates proc.
    t_proc = SimpleNamespace(
        returncode=0,
        communicate=AsyncMock(side_effect=TimeoutError()),
        terminate=lambda: None,
        kill=lambda: None,
    )
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=t_proc))
    with pytest.raises(TimeoutError):
        await voice_engine._default_exec_capture(["/usr/bin/pactl"], 0.05)


# ── voice/recorder.py ────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_voice_recorder_wav_error_and_record_branches(monkeypatch):
    # write_temp_wav_0600 cleans up temp dir on failure.
    monkeypatch.setattr(voice_recorder.os, "fchmod", lambda _fd, _m: (_ for _ in ()).throw(OSError("chmod")))
    with pytest.raises(OSError, match="chmod"):
        voice_recorder.write_temp_wav_0600(b"\x00\x00")

    rec = voice_recorder.VoiceRecorder()
    rec.request_stop()  # _stop_event is None
    assert rec._stop_requested is True
    await rec._emit_level(None, -20.0)

    # Invalid mic source and privilege drop unavailable.
    r_bad = await rec.record(mic_source="-bad")
    assert r_bad["ok"] is False

    monkeypatch.setattr(
        voice_recorder, "_build_deck_command", lambda _c: (_ for _ in ()).throw(RuntimeError("no drop"))
    )
    r_priv = await rec.record()
    assert r_priv["error"] == "privilege_drop_unavailable"

    # Spawn FileNotFoundError, OSError, and missing stdout.
    monkeypatch.setattr(voice_recorder, "_build_deck_command", lambda c: (c, {}))
    rec_nf = voice_recorder.VoiceRecorder(proc_factory=AsyncMock(side_effect=FileNotFoundError()))
    assert (await rec_nf.record())["error"] == "parec_not_found"

    rec_os = voice_recorder.VoiceRecorder(proc_factory=AsyncMock(side_effect=OSError("fail")))
    assert (await rec_os.record())["error"].startswith("parec_spawn_error")

    no_out_proc = SimpleNamespace(stdout=None, returncode=0)
    rec_no = voice_recorder.VoiceRecorder(proc_factory=AsyncMock(return_value=no_out_proc))
    assert (await rec_no.record())["error"] == "parec_no_stdout"

    # Empty chunk stops with error when no speech detected.
    eof_proc = SimpleNamespace(stdout=SimpleNamespace(read=AsyncMock(return_value=b"")), returncode=0)
    rec_eof = voice_recorder.VoiceRecorder(proc_factory=AsyncMock(return_value=eof_proc))
    res_eof = await rec_eof.record(max_sec=0.2)
    assert res_eof["ok"] is True and res_eof["stop_reason"] == "error"

    # Loud chunk followed by silence chunks stops cleanly with stop_reason == "silence".
    loud = struct.pack("<1600h", *([8000] * 1600))
    quiet = b"\x00" * 3200
    seq = iter([loud, quiet, quiet])
    sil_proc = SimpleNamespace(stdout=SimpleNamespace(read=AsyncMock(side_effect=lambda _n: next(seq))), returncode=0)
    rec_sil = voice_recorder.VoiceRecorder(proc_factory=AsyncMock(return_value=sil_proc))
    res_sil = await rec_sil.record(silence_sec=0.0, max_sec=1.0)
    assert res_sil["ok"] is True and res_sil["speech_detected"] is True and res_sil["stop_reason"] == "silence"

    # max_bytes reached stops with timeout.
    big_proc = SimpleNamespace(stdout=SimpleNamespace(read=AsyncMock(return_value=loud)), returncode=0)
    rec_big = voice_recorder.VoiceRecorder(proc_factory=AsyncMock(return_value=big_proc))
    res_big = await rec_big.record(max_sec=0.05)
    assert res_big["ok"] is True and res_big["stop_reason"] == "timeout"


# ── local_music/scanner.py ───────────────────────────────────────────────────


def test_scanner_edge_cases(monkeypatch, tmp_path):
    # _normalize_cached_index skips non-dict / pathless list entries.
    idx = scanner._normalize_cached_index([{"size_bytes": 1}, "bad", {"path": "/a.mp3", "size_bytes": 10, "mtime": 1}])
    assert list(idx.keys()) == ["/a.mp3"]

    # _load_index swallows storage errors.
    bad_storage = SimpleNamespace(get_local_tracks_index=lambda: (_ for _ in ()).throw(RuntimeError("db down")))
    sc = scanner.LocalMusicScanner(storage=bad_storage)
    assert sc._load_index() == {}

    # scan with include_defaults=False skips blank entries, symlink dirs, and stat OSError files.
    music_root = tmp_path / "music"
    music_root.mkdir()
    outside = tmp_path / "outside"
    outside.mkdir()
    os.symlink(outside, music_root / "link_dir")
    bad_mp3 = music_root / "bad.mp3"
    bad_mp3.write_bytes(b"")

    orig_stat = Path.stat

    def _flaky_stat(self, *args, **kwargs):
        if self == bad_mp3:
            raise OSError("stat failed")
        return orig_stat(self, *args, **kwargs)

    monkeypatch.setattr(Path, "stat", _flaky_stat)
    summary = sc.scan(extra_dirs=["", "   ", str(music_root)], include_defaults=False)
    assert summary["skipped"] >= 1


# ── local_music/metadata.py ──────────────────────────────────────────────────


def test_metadata_id3_flac_and_folder_cover_edges(monkeypatch, tmp_path):
    # ID3v2.2 with empty text frames (exercises empty-val branches).
    v2_frames = b"".join(
        fid + (1).to_bytes(3, "big") + b"\x00" for fid in (b"TT2", b"TP1", b"TAL", b"TRK", b"TYE")
    )
    fields2, cover2 = metadata._parse_id3v2_frames(v2_frames, 2, 0)
    assert fields2 == {} and cover2 is None

    # ID3v2.3 with empty text frames.
    v3_frames = b"".join(
        fid + struct.pack(">I", 1) + b"\x00\x00\x00"
        for fid in (b"TIT2", b"TPE1", b"TPE2", b"TALB", b"TRCK", b"TDRC")
    )
    fields3, _ = metadata._parse_id3v2_frames(v3_frames, 3, 0)
    assert fields3 == {}

    # ID3v1 OSError and duration OSError.
    class _ErrFile:
        def seek(self, *_a):
            raise OSError("seek failed")

        def read(self, *_a):
            raise OSError("read failed")

    assert metadata._parse_id3v1(_ErrFile(), 256) == (False, {})  # type: ignore[arg-type]
    assert metadata._estimate_mp3_duration_ms(_ErrFile(), 0, 256, False) == 0  # type: ignore[arg-type]

    # Vorbis comment edge cases: short, truncated count, invalid UTF-8, no '=', empty value.
    assert metadata._parse_flac_vorbis_comment(b"\x00" * 4) == {}
    vc = struct.pack("<I", 2) + b"ab" + struct.pack("<I", 3)
    vc += struct.pack("<I", 5) + b"NO_EQ"
    vc += struct.pack("<I", 6) + b"TITLE="
    vc += struct.pack("<I", 11) + b"TITLE=Hello"
    assert metadata._parse_flac_vorbis_comment(vc) == {"title": "Hello"}

    # _read_flac_picture with block too short.
    import io

    assert metadata._read_flac_picture(io.BytesIO(b"\x00" * 10), 10) is None

    # find_folder_cover when scandir fails.
    monkeypatch.setattr(metadata.os, "scandir", lambda _p: (_ for _ in ()).throw(OSError("no dir")))
    assert metadata.find_folder_cover(tmp_path / "song.mp3", [tmp_path]) is None

    # _has_oversized_flac_block returns False on OSError.
    assert metadata._has_oversized_flac_block(tmp_path / "missing.flac") is False


# ── backup.py ────────────────────────────────────────────────────────────────


def test_backup_list_offline_dir_and_restore_edges(monkeypatch, tmp_path):
    bdir = tmp_path / "backups"
    bdir.mkdir()
    mgr = backup.ProfileBackupManager(backups_dir=str(bdir))

    # Oversized backup (>10MB) is skipped in list_backups.
    big_name = "deckify-backup-20260101-000001.json"
    big_path = bdir / big_name
    with big_path.open("wb") as fh:
        fh.truncate(backup.MAX_BACKUP_BYTES + 1)
    assert mgr.list_backups() == []

    # _is_existing_safe_offline_dir rejects non-existent / non-D-07 root.
    assert mgr._is_existing_safe_offline_dir("/tmp/not_allowed_dir") is False

    # Layout backup preview & restore when create_backup fails.
    created = mgr.create_backup({"overlay_enabled": True, "accent_theme": "blue"}, scope="layout")
    assert created["ok"] is True
    preview = mgr.preview_profile_backup(
        created["filename"],
        current_settings={"overlay_enabled": True, "accent_theme": "red"},
    )
    assert preview["ok"] is True
    assert [c["key"] for c in preview["changed_layout_keys"]] == ["accent_theme"]

    monkeypatch.setattr(mgr, "create_backup", lambda *a, **kw: {"ok": False})
    restored_layout = mgr.restore_backup(created["filename"], current_settings={})
    assert restored_layout["ok"] is True and restored_layout["safety_backup_filename"] is None

    # Full backup with non-dict listening_stats falls back gracefully.
    full_path = bdir / "deckify-backup-20260101-000002.json"
    body = {
        "schema_version": backup.BACKUP_SCHEMA_VERSION,
        "scope": "full",
        "settings": {"overlay_enabled": False},
        "lyrics_offsets": {},
        "listening_stats": "not-a-dict",
    }
    body["sha256"] = backup._compute_backup_sha256(body)
    full_path.write_text(json.dumps(body), encoding="utf-8")
    restored_full = mgr.restore_backup(full_path.name, current_settings={}, mode="replace")
    assert restored_full["ok"] is True and restored_full["safety_backup_filename"] is None


# ── flatpak_installer.py ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_flatpak_installer_drain_terminate_and_cancel(monkeypatch):
    # _terminate_proc_group already exited is a no-op.
    await flatpak_installer.FlatpakInstallerService._terminate_proc_group(SimpleNamespace(returncode=0))

    # _terminate_proc_group non-int pid uses fallback terminate().
    called = {"t": False}
    non_int_proc = SimpleNamespace(
        returncode=None,
        pid=None,
        terminate=lambda: called.__setitem__("t", True),
        kill=lambda: None,
        wait=AsyncMock(return_value=0),
    )
    await flatpak_installer.FlatpakInstallerService._terminate_proc_group(non_int_proc)
    assert called["t"] is True

    # _spawn_and_drain handles trailing buffer with no newline and parse_progress=False.
    chunks = iter([b"Downloading 50% 1.2 MB/s", b""])
    fake_proc = SimpleNamespace(
        stdout=SimpleNamespace(read=AsyncMock(side_effect=lambda _n: next(chunks))),
        wait=AsyncMock(return_value=0),
        returncode=None,
        pid=None,
    )
    svc = flatpak_installer.FlatpakInstallerService(
        emit_fn=AsyncMock(return_value=None),
        subprocess_exec=AsyncMock(return_value=fake_proc),
        run_cmd=lambda *a, **kw: SimpleNamespace(returncode=0, stdout="flathub\n"),
    )
    rc, last_line = await svc._spawn_and_drain(["flatpak"], {}, parse_progress=False)
    assert rc == 0 and "Downloading 50%" in last_line

    # _handle_progress_line handles line with speed only (step/percent None).
    await svc._handle_progress_line("2.5 MB/s")
    assert svc._speed == "2.5 MB/s"

    # _run_install handles generic Exception -> error state.
    svc2 = flatpak_installer.FlatpakInstallerService(
        emit_fn=AsyncMock(return_value=None),
        subprocess_exec=AsyncMock(side_effect=RuntimeError("unexpected")),
        run_cmd=lambda *a, **kw: SimpleNamespace(returncode=0, stdout="flathub\n"),
    )
    await svc2._run_install()
    assert svc2._state == "error" and "unexpected" in (svc2._error or "")

    # cancel_install when task completes within timeout.
    svc3 = flatpak_installer.FlatpakInstallerService(emit_fn=AsyncMock(return_value=None))
    done_soon = asyncio.create_task(asyncio.sleep(0))
    svc3._task = done_soon
    res_cancel = await svc3.cancel_install()
    assert res_cancel["ok"] is True and res_cancel["state"] == "cancelled"


# ── soundtrack.py ────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_soundtrack_edges_and_sleep_locked_exit(monkeypatch):
    # bind_current_music_to_game_rpc invalid app_id.
    plugin = SimpleNamespace(_settings={"soundtrack_unbound_policy": "pause"})
    res_bad = await soundtrack.bind_current_music_to_game_rpc(plugin, -5)
    assert res_bad["ok"] is False

    mgr = soundtrack.SoundtrackManager(plugin)
    plugin._get_soundtrack_manager = lambda: mgr
    plugin._equalizer_manager = SimpleNamespace(clear_ephemeral_override=AsyncMock(return_value=None))
    plugin._cutscene_detector = SimpleNamespace(stop=AsyncMock(return_value=None))
    plugin._save_settings = lambda _s: None

    # _run_launch with unbound_policy == "pause" does NOT pause when remote device active.
    monkeypatch.setattr(soundtrack.resilience, "is_local_device_active", lambda _p: False)
    pause_mock = AsyncMock(return_value=None)
    monkeypatch.setattr(mgr, "_pause", pause_mock)
    await mgr._run_launch(100)
    pause_mock.assert_not_awaited()

    # _run_launch EQ-only persisted profile ignores unbound_policy == "pause".
    plugin._settings["game_audio_profiles"] = {"200": {"app_id": 200, "eq_preset": "bass", "playlists": []}}
    monkeypatch.setattr(soundtrack.resilience, "is_local_device_active", lambda _p: True)
    await mgr._run_launch(200)
    pause_mock.assert_not_awaited()

    # _run_exit with _sleep_locked clears _game_override and discards game/overlay duck reasons.
    fader = SimpleNamespace(
        _sleep_locked=True,
        _game_override={"volume": 50},
        _duck_reasons={"game", "overlay", "other"},
        _cached_sink_input_id=5,
    )
    plugin._volume_fader = fader
    await mgr._run_exit(200)
    assert fader._game_override is None
    assert fader._duck_reasons == {"other"}

    # _run_exit without _sleep_locked discards overlay reason when set_duck_reason is absent.
    fader2 = SimpleNamespace(
        _sleep_locked=False,
        _duck_reasons={"overlay"},
        _cached_sink_input_id=5,
    )
    plugin._volume_fader = fader2
    await mgr._run_exit(200)
    assert fader2._duck_reasons == set()

    # Ensure subprocess import is referenced cleanly.
    assert subprocess.TimeoutExpired is not None
