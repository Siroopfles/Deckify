"""Round 7 unit coverage tests for remaining reachable branches in py_modules/features/."""

from __future__ import annotations

import asyncio
import contextlib
import io
import json
import struct
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.features import (
    cutscene,
    dock,
    safe_mode,
    soundtrack,
    stats,
)
from py_modules.features.local_music import metadata as lm_metadata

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
    async def _read_and_stop(_n):
        det._running = False
        return b"\x00" * 64

    fake_stdout = SimpleNamespace(read=_read_and_stop)
    fake_proc = SimpleNamespace(
        stdout=fake_stdout,
        pid=555,
        returncode=0,
        poll=lambda: None,
        terminate=MagicMock(),
        wait=AsyncMock(return_value=0),
    )
    det._query_game_sink_input_ids = AsyncMock(return_value=[42])
    monkeypatch.setattr(cutscene, "_build_deck_command", lambda cmd: (cmd, {}))
    monkeypatch.setattr(cutscene.asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))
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
    payload = {"version": 1, "days": {"2026-01-01": {"ms": 1000, "plays": 1}}}
    stats_file.write_text(json.dumps(payload), encoding="utf-8")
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
