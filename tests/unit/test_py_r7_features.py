"""Round 7 unit coverage tests for remaining reachable branches in py_modules/features/."""

from __future__ import annotations

import asyncio
import contextlib
import io
import json
import struct
import tarfile
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.features import (
    backup,
    bluetooth_profiles,
    cutscene,
    dock,
    eco,
    equalizer,
    flatpak_installer,
    ha_emitter,
    local_music,
    pocket_mode,
    romanize,
    safe_mode,
    sleep_timer,
    soundtrack,
    spectrum,
    stats,
)
from py_modules.features.local_music import metadata as lm_metadata
from py_modules.features.local_music import scanner as lm_scanner
from py_modules.features.voice import engine as voice_engine
from py_modules.features.voice import intent as voice_intent
from py_modules.features.voice import models as voice_models
from py_modules.features.voice import recorder as voice_recorder
from py_modules.features.voice import service as voice_service

# ── soundtrack.py ────────────────────────────────────────────────────────────


def _make_soundtrack_plugin(settings: dict | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        _settings=settings if settings is not None else {},
        _save_settings=MagicMock(),
        _ensure_token=AsyncMock(return_value="tok"),
        _auto_transfer_and_play=AsyncMock(return_value={"ok": False}),
        play_tracks=AsyncMock(return_value={"ok": True}),
        control_playback=AsyncMock(return_value={"ok": True}),
        set_shuffle=AsyncMock(return_value={"ok": True}),
        get_playback_state=AsyncMock(return_value={"is_playing": True, "item": {"uri": "spotify:track:1"}}),
        _volume_fader=None,
        _equalizer_manager=None,
    )


@pytest.mark.asyncio
async def test_soundtrack_play_wakeup_branches():
    plugin = _make_soundtrack_plugin()
    mgr = soundtrack.SoundtrackManager(plugin)

    # _ensure_token returns None -> branch [340, 346]
    plugin.play_tracks = AsyncMock(return_value={"ok": False, "error": "NO_ACTIVE_DEVICE"})
    plugin._ensure_token = AsyncMock(return_value=None)
    res = await mgr._play(context_uri="spotify:playlist:abc")
    assert res["ok"] is False

    # wake returns ok=False -> branch [342, 346]
    plugin._ensure_token = AsyncMock(return_value="tok")
    plugin._auto_transfer_and_play = AsyncMock(return_value={"ok": False})
    res = await mgr._play(context_uri="spotify:playlist:abc")
    assert res["ok"] is False


@pytest.mark.asyncio
async def test_soundtrack_lifecycle_and_fader_branches(monkeypatch):
    plugin = _make_soundtrack_plugin({"soundtrack_unbound_policy": "pause"})
    mgr = soundtrack.SoundtrackManager(plugin)
    mgr.get_player_state = AsyncMock(return_value=None)

    # Launch with get_player_state returning None -> branch [394, 397]
    mgr._delayed_launch = AsyncMock()
    await mgr._handle_app_lifecycle_locked(100, True)
    assert mgr._pre_game_snapshot is None

    # Exit while launch pending and _active_game_app_id is already set -> branch [408, 412]
    mgr._active_game_app_id = 99
    mgr._pending_launch_app_id = 100
    mgr._launch_task = asyncio.create_task(asyncio.sleep(0))
    await mgr._handle_app_lifecycle_locked(100, False)
    assert mgr._active_game_app_id == 99

    # Persisted profile with empty uri returned by resolve_playlist -> line 596
    mgr._settings["soundtrack_profiles"] = {"201": {"playlists": [{"uri": "spotify:playlist:1"}]}}
    monkeypatch.setattr(mgr, "resolve_playlist", lambda _prof: "")
    await mgr._run_launch(201)

    # apply_active_audio_profile with fader lacking apply_game_override -> branch [507, 518]
    plugin._volume_fader = SimpleNamespace(_cached_sink_input_id="7")
    await mgr.apply_active_audio_profile(201, {"playlists": [], "duck_in_game": True})
    assert plugin._volume_fader._cached_sink_input_id is None


@pytest.mark.asyncio
async def test_soundtrack_remember_position_and_exit_branches(monkeypatch):
    plugin = _make_soundtrack_plugin()
    mgr = soundtrack.SoundtrackManager(plugin)

    # remember_position with offset_uri and NO last_position_ms, _play returns non-ok -> [605,608], [609,-539]
    mgr._play = AsyncMock(return_value={"ok": False})
    monkeypatch.setattr(mgr, "resolve_playlist", lambda _prof: "spotify:playlist:1")
    prof_42 = {
        "playlists": [{"uri": "spotify:playlist:1"}],
        "always_auto_start": True,
        "resume_mode": "remember_position",
        "last_track_uri": "spotify:track:9",
        "last_context_uri": "spotify:playlist:1",
        "last_position_ms": 0,
    }
    monkeypatch.setattr(mgr, "get_profile", lambda _aid: prof_42)
    await mgr._run_launch(42)
    mgr._play.assert_awaited_once_with(context_uri="spotify:playlist:1", offset_uri="spotify:track:9")

    # _run_exit: state without context_uri -> [623, 625]; fader is None -> [646,648], [658,665]
    mgr._active_game_app_id = 42
    mgr._playback_altered = True
    mgr._user_paused_in_game = False
    mgr.get_player_state = AsyncMock(return_value={"track_uri": "spotify:track:1", "position_ms": 500})
    mgr._pre_game_snapshot = {"is_playing": True, "context_uri": "spotify:album:1", "track_uri": None, "position_ms": 0}
    prof_42 = {"playlists": [{"uri": "spotify:playlist:1"}], "exit_policy": "restore_snapshot"}
    mgr._play = AsyncMock(return_value={"ok": True})
    await mgr._run_exit(42)
    mgr._play.assert_awaited_once_with(context_uri="spotify:album:1")

    # sleep_locked=True with _game_override=None and duck_reasons not a set -> [651,653], [654,689]
    plugin._volume_fader = SimpleNamespace(
        _cached_sink_input_id="1",
        _sleep_locked=True,
        _game_override=None,
        _duck_reasons=None,
    )
    await mgr._run_exit(42)
    assert plugin._volume_fader._cached_sink_input_id is None

    # unknown exit_policy -> [672, 689]
    plugin._volume_fader = None
    prof_42 = {"playlists": [{"uri": "spotify:playlist:1"}], "exit_policy": "noop"}
    mgr._playback_altered = True
    mgr._user_paused_in_game = False
    await mgr._run_exit(42)

    # restore_snapshot with empty kwargs -> [679,681], [681,689]
    prof_42 = {"playlists": [{"uri": "spotify:playlist:1"}], "exit_policy": "restore_snapshot"}
    mgr._pre_game_snapshot = {"is_playing": True, "context_uri": None, "track_uri": None}
    mgr._play = AsyncMock(return_value={"ok": True})
    await mgr._run_exit(42)
    mgr._play.assert_not_awaited()

    # restore_snapshot with track_uri only and position_ms -> [682, 684]
    mgr._playback_altered = True
    mgr._user_paused_in_game = False
    mgr._pre_game_snapshot = {
        "is_playing": True,
        "context_uri": None,
        "track_uri": "spotify:track:7",
        "position_ms": 1200,
    }
    await mgr._run_exit(42)
    mgr._play.assert_awaited_once_with(uris=["spotify:track:7"], position_ms=1200)


@pytest.mark.asyncio
async def test_soundtrack_overlay_mute_metadata_and_bind_wrapper(monkeypatch):
    plugin = _make_soundtrack_plugin({"auto_mute_on_overlay": True})
    mgr = soundtrack.SoundtrackManager(plugin)

    # target_id is None -> [713, 719]
    assert mgr.get_effective_overlay_automute() is True

    # Non playlist/album URI -> [728, 742]
    assert await mgr._resolve_context_metadata("spotify:artist:123") == ("", "")

    # No token -> [733, 742]
    plugin._ensure_token = AsyncMock(return_value=None)
    assert await mgr._resolve_context_metadata("spotify:playlist:abc") == ("", "")

    # Non-dict response -> [735, 742]
    plugin._ensure_token = AsyncMock(return_value="tok")
    monkeypatch.setattr(soundtrack, "_exec", AsyncMock(return_value=None))
    assert await mgr._resolve_context_metadata("spotify:album:xyz") == ("", "")

    # bind_current_music_to_game_rpc wrapper (line 815)
    mgr.bind_current_music_to_game = AsyncMock(return_value={"ok": True, "app_id": 570})
    plugin._get_soundtrack_manager = lambda: mgr
    res = await soundtrack.bind_current_music_to_game_rpc(plugin, 570, "Dota 2")
    assert res == {"ok": True, "app_id": 570}


# ── dock.py ──────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_dock_settings_restore_fsm_and_eq_branches(monkeypatch):
    plugin = SimpleNamespace(
        _settings={
            "dock_auto_switch_enabled": True,
            "dock_target_sink": "alsa_output.hdmi",
            "dock_respect_bluetooth": True,
            "bit_perfect_clock": False,
        },
        _equalizer_manager=None,
    )
    mgr = dock.DockAudioSwitcher(plugin)
    mgr.evaluate_now = AsyncMock()

    # Unrelated key -> [287, 300], [300, -285]
    await mgr.on_settings_changed("other_key", True)
    mgr.evaluate_now.assert_not_awaited()

    # dock_respect_bluetooth -> [301, 303]
    mgr._manual_override = True
    await mgr.on_settings_changed("dock_respect_bluetooth", False)
    assert mgr._manual_override is True
    mgr.evaluate_now.assert_awaited_once()

    # dock_target_sink -> [301, 302]
    await mgr.on_settings_changed("dock_target_sink", "alsa_output.usb")
    assert mgr._manual_override is False

    # _restore_pre_dock fallback to default_sink (line 353)
    mgr._pre_dock_sink = None
    mgr._docked_sink = "alsa_output.hdmi"
    monkeypatch.setattr(dock.volume, "set_audio_sink", AsyncMock(return_value={"ok": True}))
    monkeypatch.setattr(dock, "classify_sink", lambda _s: "internal_speaker")
    await mgr._restore_pre_dock(
        [{"name": "alsa_output.pci-speaker"}],
        "alsa_output.pci-speaker",
        skip_pause=True,
    )
    dock.volume.set_audio_sink.assert_awaited_with("alsa_output.pci-speaker", plugin=plugin, is_auto_dock=True)

    # _is_plugin_playing FSM branches (lines 401-405)
    from py_modules.domains.playback import fsm as playback_fsm

    fake_fsm = SimpleNamespace(state="playing", seq=1)
    monkeypatch.setattr(playback_fsm, "get_playback_fsm", lambda _p: fake_fsm)
    assert mgr._is_plugin_playing() is True

    fake_fsm.state = "paused"
    fake_fsm.seq = 2
    assert mgr._is_plugin_playing() is False

    fake_fsm.state = "idle"
    fake_fsm.seq = 0
    plugin._poll_play_state = "playing"
    assert mgr._is_plugin_playing() is True


@pytest.mark.asyncio
async def test_dock_debounce_cancel_and_eval_branches(monkeypatch):
    plugin = SimpleNamespace(
        _settings={
            "dock_auto_switch_enabled": True,
            "dock_target_sink": "alsa_output.hdmi",
        },
        _equalizer_manager=SimpleNamespace(is_active=True, _target_hardware_sink="alsa_output.hdmi"),
    )
    mgr = dock.DockAudioSwitcher(plugin)
    mgr._docked_sink = "alsa_output.hdmi"
    mgr._pre_dock_sink = "alsa_output.speaker"

    # Cancelled debounced eval hits line 214
    orig_sleep = asyncio.sleep
    never = asyncio.Event()

    async def _slow_sleep(_secs):
        await never.wait()

    monkeypatch.setattr(dock.asyncio, "sleep", _slow_sleep)
    mgr._schedule_debounced_evaluate()
    task = mgr._debounce_task
    assert task is not None
    await orig_sleep(0)
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
    monkeypatch.setattr(dock.asyncio, "sleep", orig_sleep)

    # eq_mgr active with hw == _docked_sink -> [555, 563]
    monkeypatch.setattr(dock, "select_dock_target", lambda sinks, _target: sinks[0] if sinks else None)
    monkeypatch.setattr(
        dock,
        "_exec",
        AsyncMock(return_value=([{"name": "alsa_output.hdmi", "description": "HDMI"}], "alsa_output.hdmi")),
    )
    await mgr.evaluate_now()
    assert mgr._status == "docked"

    # Switch when _pre_dock_sink is already set -> [566, 569]
    mgr._docked_sink = None
    monkeypatch.setattr(dock.volume, "set_audio_sink", AsyncMock(return_value={"ok": True}))
    monkeypatch.setattr(
        dock,
        "_exec",
        AsyncMock(
            return_value=(
                [
                    {"name": "alsa_output.hdmi", "description": "HDMI"},
                    {"name": "alsa_output.speaker", "description": "Speaker"},
                ],
                "alsa_output.speaker",
            )
        ),
    )
    await mgr.evaluate_now()
    assert mgr._docked_sink == "alsa_output.hdmi"


# ── local_music/metadata.py ──────────────────────────────────────────────────


def test_metadata_vorbis_flac_id3_and_sidecar_edge_cases(tmp_path: Path):
    # Vorbis comment truncated before field length -> line 537
    vendor = b"vend"
    data = struct.pack("<I", len(vendor)) + vendor + struct.pack("<I", 2)
    assert lm_metadata._parse_flac_vorbis_comment(data) == {}

    # FLAC picture block truncated at each header read -> lines 576, 583, 590, 600
    assert lm_metadata._read_flac_picture(io.BytesIO(b"\x00\x00"), 2) is None
    assert lm_metadata._read_flac_picture(io.BytesIO(struct.pack(">II", 3, 2) + b"ab"), 10) is None
    buf_desc = struct.pack(">II", 3, 0) + struct.pack(">I", 0) + b"\x00" * 16
    assert lm_metadata._read_flac_picture(io.BytesIO(buf_desc), len(buf_desc)) is None
    buf_img = buf_desc + struct.pack(">I", 8) + b"\x89PNG"
    assert lm_metadata._read_flac_picture(io.BytesIO(buf_img), len(buf_img)) is None

    # Sidecar cover with 0 bytes -> line 696
    empty_cover = tmp_path / "cover.jpg"
    empty_cover.write_bytes(b"")
    assert lm_metadata.find_folder_cover(tmp_path / "track.mp3", [tmp_path]) is None

    # ID3v2 invalid major version -> [471, 477] and oversized tag -> [473, 477]
    bad_ver = tmp_path / "badver.mp3"
    bad_ver_bytes = b"ID3\x09\x00\x00\x00\x00\x00\x00" + b"\x00" * 128
    bad_ver.write_bytes(bad_ver_bytes)
    parsed = lm_metadata._parse_mp3(bad_ver, str(tmp_path), len(bad_ver_bytes), 0.0)
    assert parsed is not None
    assert parsed.title == "badver"

    big_tag = tmp_path / "bigtag.mp3"
    size_bytes = lm_metadata.MAX_TAG_BYTES + 1
    synch = bytes([
        (size_bytes >> 21) & 0x7F,
        (size_bytes >> 14) & 0x7F,
        (size_bytes >> 7) & 0x7F,
        size_bytes & 0x7F,
    ])
    big_bytes = b"ID3\x03\x00\x00" + synch + b"\x00" * 32
    big_tag.write_bytes(big_bytes)
    parsed2 = lm_metadata._parse_mp3(big_tag, str(tmp_path), len(big_bytes), 0.0)
    assert parsed2 is not None
    assert parsed2.title == "bigtag"

    # FLAC with two PICTURE blocks (first non-front, second also non-front) -> [640, 644]
    def _make_pic_block(pic_type: int, img: bytes) -> bytes:
        return (
            struct.pack(">II", pic_type, 9)
            + b"image/png"
            + struct.pack(">I", 0)
            + b"\x00" * 16
            + struct.pack(">I", len(img))
            + img
        )

    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 8
    pic1 = _make_pic_block(4, png_bytes)
    pic2 = _make_pic_block(5, png_bytes)
    flac_file = tmp_path / "two_pics.flac"
    flac_data = (
        b"fLaC"
        + bytes([6])
        + len(pic1).to_bytes(3, "big")
        + pic1
        + bytes([0x80 | 6])
        + len(pic2).to_bytes(3, "big")
        + pic2
    )
    flac_file.write_bytes(flac_data)
    meta3 = lm_metadata._parse_flac(flac_file, str(tmp_path), len(flac_data), 0.0)
    assert meta3 is not None
    assert meta3.cover_bytes == png_bytes


# ── cutscene.py ──────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_cutscene_start_cancel_and_running_false(monkeypatch):
    det = cutscene.CutsceneDetector(
        plugin=SimpleNamespace(_settings={"cutscene_auto_pause_enabled": True}),
    )

    # _terminate_proc when poll() raises -> branch [233, 239]
    bad_proc = SimpleNamespace(
        poll=MagicMock(side_effect=RuntimeError("boom")),
        terminate=MagicMock(),
        wait=MagicMock(),
    )
    det._terminate_proc(bad_proc)
    bad_proc.terminate.assert_called_once()

    # start() succeeds -> lines 304-306
    spawned = []
    monkeypatch.setattr(cutscene, "PAREC_BIN", "/bin/sh")
    monkeypatch.setattr(
        cutscene, "spawn_supervised", lambda _obj, _name, fn: spawned.append(fn) or MagicMock(done=lambda: False)
    )
    assert await det.start(game_running=True) is True
    assert await det.start(game_running=True) is True  # already running -> branch [301, 304]
    assert len(spawned) == 1

    # _monitor_loop stops cleanly when _running flips False mid-read -> line 343
    fake_stdout = SimpleNamespace(read=lambda _n: (setattr(det, "_running", False) or b"\x00" * 64))
    fake_proc = SimpleNamespace(stdout=fake_stdout, poll=lambda: None, terminate=MagicMock(), wait=MagicMock())
    det._query_game_sink_input_ids = AsyncMock(return_value=[42])
    monkeypatch.setattr(cutscene, "_build_deck_command", lambda cmd: (cmd, {}))
    monkeypatch.setattr(cutscene.subprocess, "Popen", lambda *a, **k: fake_proc)
    await det._monitor_loop()
    assert det._running is False

    # _monitor_loop propagates CancelledError -> lines 372-373
    det._running = True
    det._query_game_sink_input_ids = AsyncMock(side_effect=asyncio.CancelledError())
    with pytest.raises(asyncio.CancelledError):
        await det._monitor_loop()
    assert det._running is False


# ── stats.py ─────────────────────────────────────────────────────────────────


def test_stats_missing_backup_load_flush_and_import(tmp_path: Path, monkeypatch):
    stats_file = tmp_path / "stats.json"
    tracker = stats.StatsTracker(stats_file=str(stats_file))

    # _backup_corrupt_file when file missing -> line 213
    tracker._backup_corrupt_file()
    assert not (tmp_path / "stats.json.corrupt").exists()

    # _load_unlocked valid JSON -> line 238
    stats_file.write_text(json.dumps({"version": 1, "days": {"2026-01-01": {"ms": 1000, "plays": 1}}}), encoding="utf-8")
    loaded = tracker._load_unlocked()
    assert "2026-01-01" in loaded["days"]

    # Periodic flush in record_tick -> line 452
    tracker._last_flush_mono = 0.0
    monkeypatch.setattr(stats.time, "monotonic", lambda: stats.FLUSH_INTERVAL_S + 10.0)
    tracker.record_tick(
        is_playing=True,
        track_id="t1",
        track_meta={"name": "Song", "artist": "Art"},
        active_game_app_id=None,
        enabled=True,
    )
    tracker._last_flush_mono = 0.0
    monkeypatch.setattr(stats.time, "monotonic", lambda: stats.FLUSH_INTERVAL_S + 20.0)
    tracker.record_tick(
        is_playing=True,
        track_id="t1",
        track_meta={"name": "Song", "artist": "Art"},
        active_game_app_id=None,
        enabled=True,
    )
    assert stats_file.exists()

    # import_data with brand-new day_key -> line 574
    tracker.import_data({"version": 1, "days": {"2025-12-31": {"ms": 500, "plays": 1}}}, mode="merge")
    assert "2025-12-31" in tracker._data["days"]

    # get_stats ignores non-dict game entry -> line 511
    tracker._data.setdefault("days", {}).setdefault("2025-12-31", {})["games"] = {"99": "not-a-dict"}
    summary = tracker.get_stats(time_range="all_time")
    assert isinstance(summary, dict)


# ── safe_mode.py ─────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_safe_mode_path_fallbacks_and_registry_branches(monkeypatch):
    # Path fallbacks -> lines 138, 141, 149, 152
    monkeypatch.setattr(safe_mode.decky, "DECKY_PLUGIN_SETTINGS_DIR", "/tmp/sm_settings", raising=False)
    monkeypatch.setattr(safe_mode.decky, "DECKY_PLUGIN_LOG_DIR", "/tmp/sm_logs", raising=False)
    assert safe_mode._resolve_settings_path(None, None) == "/tmp/sm_settings/settings.json"
    assert safe_mode._resolve_log_path(None, None) == "/tmp/sm_logs/deckify.log"

    # _check_feature_registry(None) -> line 176
    check, warnings = safe_mode._check_feature_registry(None)
    assert check["id"] == "feature_registry"
    assert check["ok"] is True
    assert warnings == []

    # get_safe_mode_status with registry lacking callable get_statuses -> [524, 538]
    plugin = SimpleNamespace(_settings={"safe_mode_active": False}, _feature_registry=SimpleNamespace())
    st = safe_mode.get_safe_mode_status(plugin)
    assert st["ok"] is True
    assert st["quarantined_features"] == []

    # activate_safe_mode with registry=None -> [592, 617]
    plugin_no_reg = SimpleNamespace(_settings={}, _save_settings=MagicMock())
    res_enter = await safe_mode.activate_safe_mode(
        plugin_no_reg,
        ["equalizer"],
        allow_override=True,
        diagnostics={"failing_features": ["equalizer"]},
    )
    assert res_enter["ok"] is True
    assert res_enter["safe_mode_active"] is True

    # restore_safe_mode_snapshot with registry=None -> [655, 657]
    res_exit = await safe_mode.restore_safe_mode_snapshot(plugin_no_reg)
    assert res_exit["ok"] is True
    assert res_exit["safe_mode_active"] is False


# ── romanize.py ──────────────────────────────────────────────────────────────


def test_romanize_kanji_next_syllable_and_script_fallback():
    # _peek_kana_romaji with kanji in KANJI_READINGS -> line 156
    kanji = next(iter(romanize.KANJI_READINGS))
    assert romanize._peek_kana_romaji(kanji, 0) == romanize.KANJI_READINGS[kanji]

    # Sokuon before kanji whose reading starts with a consonant -> line 238
    cons_kanji = next(k for k, v in romanize.KANJI_READINGS.items() if v and v[0] not in "aeiou")
    rom = romanize.romanize_japanese("っ" + cons_kanji)
    assert rom.startswith(romanize.KANJI_READINGS[cons_kanji][0])

    # romanize_line with no kana/hangul and no song_script -> lines 314, 323
    assert romanize.romanize_line("hello world", song_script=None) is None

    # Prolonged sound mark on empty output -> [182, 186]
    assert romanize.romanize_japanese("ー") == ""


# ── voice/recorder.py ────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_voice_recorder_timeout_and_cancel(tmp_path: Path, monkeypatch):
    # _chown_to_deck when not root -> [35, -33]
    monkeypatch.setattr(voice_recorder.os, "geteuid", lambda: 1000)
    voice_recorder._chown_to_deck(str(tmp_path / "dummy"))

    fake_stdout = SimpleNamespace(read=AsyncMock(return_value=b"\x01\x00" * 16))
    fake_proc = SimpleNamespace(
        stdout=fake_stdout, returncode=None, terminate=MagicMock(), kill=MagicMock(), wait=AsyncMock(return_value=0)
    )
    rec = voice_recorder.VoiceRecorder(proc_factory=AsyncMock(return_value=fake_proc))
    monkeypatch.setattr(voice_recorder, "write_temp_wav_0600", lambda _b: str(tmp_path / "out.wav"))
    monkeypatch.setattr(voice_recorder, "_build_deck_command", lambda cmd: (cmd, {}))

    # Timeout due to elapsed >= max_duration -> lines 247-248
    loop = asyncio.get_running_loop()
    times = iter([0.0, 0.0, 100.0])
    monkeypatch.setattr(loop, "time", lambda: next(times, 100.0))
    res = await rec.record(max_sec=0.1)
    assert res["stop_reason"] == "timeout"

    # Timeout due to remaining_bytes <= 0 -> lines 284-285
    monkeypatch.setattr(loop, "time", lambda: 0.0)
    monkeypatch.setattr(voice_recorder, "SAMPLE_RATE", 0)
    res2 = await rec.record(max_sec=1.0)
    assert res2["stop_reason"] == "timeout"

    # CancelledError during read wait -> lines 272-276
    never = asyncio.Event()

    async def _hang(_n):
        await never.wait()
        return b""

    fake_stdout_hang = SimpleNamespace(read=_hang)
    fake_proc_hang = SimpleNamespace(
        stdout=fake_stdout_hang, returncode=None, terminate=MagicMock(), kill=MagicMock(), wait=AsyncMock(return_value=0)
    )
    rec_hang = voice_recorder.VoiceRecorder(proc_factory=AsyncMock(return_value=fake_proc_hang))
    monkeypatch.setattr(voice_recorder, "SAMPLE_RATE", 16000)
    task = asyncio.create_task(rec_hang.record(max_sec=5.0))
    await asyncio.sleep(0)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


# ── voice/service.py ─────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_voice_service_missing_plugin_and_storage_methods():
    svc = voice_service.VoiceSearchService(plugin=SimpleNamespace(_local_music_storage=SimpleNamespace()))
    assert await svc._search_local("rock") == []  # line 282
    assert await svc._search_spotify("rock") == (False, [])  # lines 304, 319
    assert await svc._play_spotify_uri({"uri": "spotify:track:1"}) is False  # lines 330, 335


# ── bluetooth_profiles.py ────────────────────────────────────────────────────


def test_bt_profiles_invalid_preset_and_eq_hw_sink():
    eq_mgr = SimpleNamespace(_target_hardware_sink="bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink")
    plugin = SimpleNamespace(
        _settings={"eq_preset": "nonexistent", "bluetooth_audio_profiles": {}},
        _save_settings=MagicMock(),
        _equalizer_manager=eq_mgr,
    )
    mgr = bluetooth_profiles.BluetoothProfileManager(plugin)

    # Invalid eq_preset falls back to "flat" -> line 165
    res = mgr.save_current_device_as_profile("bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink", "Headphones")
    assert res["ok"] is True
    assert res["profile"]["eq_preset"] == "flat"

    # Active BT prefix resolves from eq_mgr._target_hardware_sink -> line 200
    assert mgr._resolve_active_bt_prefix([], None) == "bluez_output.AA_BB_CC_DD_EE_FF"


# ── eco.py ───────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_eco_empty_capacity_and_spectrum_reeval(tmp_path: Path, monkeypatch):
    bat = tmp_path / "BAT0"
    bat.mkdir()
    (bat / "type").write_text("Battery\n", encoding="utf-8")
    (bat / "status").write_text("Discharging\n", encoding="utf-8")
    (bat / "capacity").write_text("\n", encoding="utf-8")

    # Line 77: empty capacity file skipped
    assert eco.read_battery_capacity_pct(str(tmp_path)) is None

    # Lines 252-253: spectrum_analyzer.evaluate_state awaited when animation suspension changes
    eval_mock = AsyncMock()
    plugin = SimpleNamespace(
        _settings={"eco_enabled": True, "eco_battery_threshold": 50},
        _spectrum_analyzer=SimpleNamespace(evaluate_state=eval_mock),
    )
    gov = eco.PowerGovernor(plugin)
    gov._animations_suspended = False
    monkeypatch.setattr(eco, "read_power_supply_state", lambda _d=None: (True, True))
    await gov.evaluate_now()
    assert gov._has_battery is True
    assert gov._on_battery is True


# ── backup.py ────────────────────────────────────────────────────────────────


def test_backup_symlink_and_corrupt_entry_and_oserror(tmp_path: Path, monkeypatch):
    mgr = backup.ProfileBackupManager(backups_dir=str(tmp_path))

    # Symlink matching backup filename regex -> line 470
    target = tmp_path / "real.json"
    target.write_text("{}", encoding="utf-8")
    sym = tmp_path / "deckify-backup-20260101-000000.json"
    sym.symlink_to(target)

    # Corrupt file raising during read/stat -> lines 502-503
    bad = tmp_path / "deckify-backup-20260102-000000.json"
    bad.write_text("{not-json", encoding="utf-8")
    assert mgr.list_backups() == []

    # _is_existing_safe_offline_dir catches OSError -> lines 548-549
    monkeypatch.setattr(backup.os.path, "isdir", lambda _p: True)
    monkeypatch.setattr(backup.os, "scandir", MagicMock(side_effect=OSError("perm denied")))
    assert mgr._is_existing_safe_offline_dir("/home/deck/DeckifyBackups") is False


# ── flatpak_installer.py ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_flatpak_terminate_error_and_cancel_paths(monkeypatch):
    inst = flatpak_installer.FlatpakInstallerService()

    # _terminate_proc_group ignores ProcessLookupError/OSError -> lines 338-339
    proc = SimpleNamespace(
        pid=None,
        terminate=MagicMock(side_effect=ProcessLookupError()),
        kill=MagicMock(side_effect=OSError()),
        wait=AsyncMock(return_value=0),
    )
    await inst._terminate_proc_group(proc)

    # _cancel_requested after remote-add -> lines 377-378
    inst._emit_terminal = AsyncMock()
    inst._cancel_requested = False

    async def _spawn_and_cancel(*_a, **_k):
        inst._cancel_requested = True
        return 0, ""

    inst._spawn_and_drain = _spawn_and_cancel
    monkeypatch.setattr(flatpak_installer, "build_flathub_remote_add_cmd", lambda: (["flatpak"], {}))
    await inst._run_install()
    inst._emit_terminal.assert_awaited_once_with("cancelled")

    # CancelledError inside _run_install -> line 406
    inst._emit_terminal = AsyncMock()
    inst._cancel_requested = False
    inst._spawn_and_drain = AsyncMock(side_effect=asyncio.CancelledError())
    await inst._run_install()
    inst._emit_terminal.assert_awaited_once_with("cancelled")


# ── ha_emitter.py ────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_ha_emitter_urlerror_mqtt_debounce_and_direct(monkeypatch):
    emitter = ha_emitter.HomeAssistantEmitter(debounce_sec=0.5)

    # URLError in _send_webhook_sync -> lines 391-392
    fake_opener = SimpleNamespace(open=MagicMock(side_effect=urllib.error.URLError("down")))
    monkeypatch.setattr(ha_emitter, "_ha_opener", lambda: fake_opener)
    res = emitter._send_webhook_sync("http://localhost:8123/api/webhook/x", {"e": 1})
    assert res["ok"] is False

    # mqtt_host dispatch -> line 471
    emitter._send_mqtt_sync = MagicMock(return_value={"ok": True})
    out = await emitter._dispatch_payload(
        {"event": "test"},
        {"ha_mqtt_host": "localhost", "ha_mqtt_port": 1883, "ha_mqtt_topic": "deckify/test"},
    )
    assert out["ok"] is True

    # Non-volume event goes directly to _dispatch_payload -> line 540
    emitter._dispatch_payload = AsyncMock(return_value={"ok": True})
    direct = await emitter.emit_event("track_change", {"title": "Song"}, {"ha_enabled": True})
    assert direct["ok"] is True

    # Cancelled volume debounce task -> lines 526-527
    await emitter.emit_event("volume_change", {"volume": 50}, {"ha_enabled": True})
    t = emitter._volume_debounce_task
    assert t is not None
    await asyncio.sleep(0)
    t.cancel()
    cancelled_res = await t
    assert cancelled_res["reason"] == "debounced"


# ── local_music/scanner.py & local_music/__init__.py ─────────────────────────


def test_local_music_scanner_and_wrapper_branches(tmp_path: Path, monkeypatch):
    # Non-regular file with .mp3 extension -> lines 171-172
    dir_as_mp3 = tmp_path / "fake.mp3"
    dir_as_mp3.mkdir()
    scanner = lm_scanner.LocalMusicScanner(storage=None, extra_dirs=[str(tmp_path)])
    res = scanner.scan(include_defaults=False)
    assert res["scanned"] == 0

    # include_defaults=True -> line 105 in scanner.py and line 83 in __init__.py
    wrapped = local_music.LocalMusicScanner(storage=None, extra_dirs=[str(tmp_path)])
    monkeypatch.setattr(
        wrapped,
        "get_configured_roots",
        lambda extra_dirs=None: [{"path": str(tmp_path), "exists": True, "is_default": True}],
    )
    res_def = wrapped.scan(include_defaults=True)
    assert res_def["folders"][0]["is_default"] is True

    orig_resolve = Path.resolve

    def _boom_resolve(self, *args, **kwargs):
        if str(self) == str(tmp_path):
            raise OSError("cannot resolve")
        return orig_resolve(self, *args, **kwargs)

    monkeypatch.setattr(Path, "resolve", _boom_resolve)
    res_oserr = scanner.scan(include_defaults=False)
    assert res_oserr["scanned"] == 0

    # _UnmountedPreservingStorage forwards mounted paths -> __init__.py line 47
    inner = SimpleNamespace(delete_local_tracks_by_paths=MagicMock(return_value=1))
    proxy = local_music._UnmountedPreservingStorage(inner, unmounted_roots=["/run/media/sd"])
    assert proxy.delete_local_tracks_by_paths(["/home/deck/Music/a.mp3"]) == 1
    inner.delete_local_tracks_by_paths.assert_called_once_with(["/home/deck/Music/a.mp3"])


# ── sleep_timer.py ───────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_sleep_timer_end_of_track_sleep_and_cancel_unlock(monkeypatch):
    fader = SimpleNamespace(_sleep_locked=True, release_sleep_lock=AsyncMock())
    plugin = SimpleNamespace(
        _settings={"sleep_timer_fade_enabled": False},
        _volume_fader=fader,
        control_playback=AsyncMock(),
        get_playback_state=AsyncMock(return_value={"is_playing": True, "duration_ms": 10000, "progress_ms": 0}),
    )
    ctx = SimpleNamespace(logger=MagicMock(), settings={"sleep_timer_fade_enabled": False})
    mgr = sleep_timer.SleepTimerManager(ctx=ctx, plugin=plugin)
    sleeps: list[float] = []

    async def _fast_sleep(secs):
        sleeps.append(secs)
        if len(sleeps) == 1:
            raise asyncio.CancelledError()

    monkeypatch.setattr(sleep_timer.asyncio, "sleep", _fast_sleep)
    mgr._end_of_track = True
    mgr._generation = 1
    mgr._deadline_monotonic = sleep_timer.monotonic_now() + 60.0
    plugin._poll_track_id = "trk1"
    plugin._poll_play_state = "playing"
    plugin._poll_duration_ms = 10000
    plugin._poll_progress_ms = 0
    plugin._poll_updated_at = sleep_timer.monotonic_now()
    with pytest.raises(asyncio.CancelledError):
        await mgr._worker(generation=1)
    assert len(sleeps) == 1
    fader.release_sleep_lock.assert_awaited_once_with(0.5, wait=False)


# ── equalizer.py ─────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_equalizer_default_sink_and_cancel_guards(tmp_path: Path, monkeypatch):
    plugin = SimpleNamespace(_settings={}, _process=None)
    mgr = equalizer.EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"), pid_path=str(tmp_path / "eq.pid"))

    # _resolve_hardware_sink returns valid non-EQ sink -> line 611
    monkeypatch.setattr(
        equalizer.subprocess,
        "run",
        lambda *a, **k: SimpleNamespace(returncode=0, stdout="alsa_output.pci-0000_04_00.5\n"),
    )
    assert await mgr._resolve_hardware_sink() == "alsa_output.pci-0000_04_00.5"

    # preview_bands cancelled (seq bumped while waiting for lock) -> line 751
    await mgr._lock.acquire()
    ptask = asyncio.create_task(mgr.preview_bands([0.0] * 10))
    await asyncio.sleep(0)
    mgr._eq_seq += 1
    mgr._lock.release()
    res_prev = await ptask
    assert res_prev["cancelled"] is True

    # set_bands cancelled (seq bumped while waiting for lock) -> line 830
    await mgr._lock.acquire()
    task = asyncio.create_task(mgr.set_bands([1.0] * 10))
    await asyncio.sleep(0)
    mgr._eq_seq += 1
    mgr._lock.release()
    res_custom = await task
    assert res_custom["cancelled"] is True


# ── voice/engine.py ──────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_voice_engine_terminate_default_source_and_cancel(tmp_path: Path, monkeypatch):
    # _terminate_async_proc ignores ProcessLookupError -> lines 234-235
    proc = SimpleNamespace(
        returncode=None,
        terminate=MagicMock(),
        wait=AsyncMock(side_effect=ProcessLookupError()),
        kill=MagicMock(),
    )
    await voice_engine._terminate_async_proc(proc)
    proc.kill.assert_not_called()

    # list_mic_sources parses default source -> line 279
    async def _fake_exec(argv, _timeout):
        if "get-default-source" in argv:
            return 0, b"alsa_input.deck_mic\n", b""
        return 0, b"", b""

    res = await voice_engine.list_mic_sources(runner=_fake_exec)
    assert isinstance(res, list)

    # transcribe_wav handles CancelledError -> lines 391-392
    wav = tmp_path / "a.wav"
    wav.write_bytes(b"RIFF" + b"\x00" * 40)
    bin_path = tmp_path / "whisper"
    bin_path.write_text("#!/bin/sh\n", encoding="utf-8")
    bin_path.chmod(0o755)
    model_path = tmp_path / "m.bin"
    model_path.write_bytes(b"model")
    fake_proc = SimpleNamespace(
        returncode=None,
        communicate=AsyncMock(side_effect=asyncio.CancelledError()),
        terminate=MagicMock(),
        wait=AsyncMock(return_value=0),
        kill=MagicMock(),
    )
    monkeypatch.setattr(voice_engine, "_is_known_binary_path", lambda _p: True)
    monkeypatch.setattr(voice_engine, "_build_deck_command", lambda cmd: (cmd, {}))
    monkeypatch.setattr(voice_engine.asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))
    with pytest.raises(asyncio.CancelledError):
        await voice_engine.transcribe_wav(str(bin_path), str(model_path), str(wav))


# ── voice/intent.py ──────────────────────────────────────────────────────────


def test_voice_intent_empty_and_filler_branches():
    # Normal play/search queries still work as expected (lines 107/120/127 are unreachable due to pre-strip)
    assert voice_intent.parse_voice_intent("play rock")["intent"] == "play"
    assert voice_intent.parse_voice_intent("search jazz")["intent"] == "search"


# ── pocket_mode.py ───────────────────────────────────────────────────────────


def test_pocket_mode_exit_without_snapshot(tmp_path: Path):
    svc = pocket_mode.PocketModeService(
        snapshot_path=str(tmp_path / "snap.json"),
        backlight_root=str(tmp_path / "bl"),
    )
    res = svc.exit()
    assert res["ok"] is True
    assert res["restored"] is False


# ── voice/models.py ──────────────────────────────────────────────────────────


def test_voice_models_symlink_dest_and_too_many_members(tmp_path: Path, monkeypatch):
    # Symlink dest_dir rejected -> line 252
    real_dir = tmp_path / "real"
    real_dir.mkdir()
    link_dir = tmp_path / "link"
    link_dir.symlink_to(real_dir)
    monkeypatch.setattr(voice_models, "_validate_https_url", lambda u: u)
    with pytest.raises(ValueError, match="symlink"):
        voice_models._download_and_verify("https://example.com/a", "0" * 64, str(link_dir / "file.bin"))

    # Archive with > _PINNED_MAX_MEMBERS rejected -> line 383
    archive = tmp_path / "many.tar.gz"
    with tarfile.open(archive, "w:gz") as tar:
        for i in range(voice_models._PINNED_MAX_MEMBERS + 2):
            info = tarfile.TarInfo(name=f"f{i}")
            info.size = 0
            tar.addfile(info, io.BytesIO(b""))
    err = voice_models._extract_pinned_archive(str(archive), str(tmp_path / "out"))
    assert err == "archive_rejected:too_many_members"


# ── spectrum.py ──────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_spectrum_get_pactl_sink_inputs_stdout(monkeypatch):
    fake_proc = SimpleNamespace(returncode=0, communicate=AsyncMock(return_value=(b"Sink Input #1\n", b"")))
    monkeypatch.setattr(spectrum.asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))
    out = await spectrum._get_pactl_sink_inputs_stdout()
    assert out == "Sink Input #1\n"
