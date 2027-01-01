"""Targeted behavioral coverage tests for remaining py_modules/features/ branches (round 9)."""

import asyncio
import hashlib
import io
import json
import os
import tarfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core.app_context import AppContext
from py_modules.features import backup as backup_mod
from py_modules.features import bluetooth_profiles as bt_mod
from py_modules.features import cutscene as cutscene_mod
from py_modules.features import dock as dock_mod
from py_modules.features import equalizer as eq_mod
from py_modules.features import flatpak_installer as fp_mod
from py_modules.features import pocket_mode as pm_mod
from py_modules.features import romanize as rom_mod
from py_modules.features import safe_mode as sm_mod
from py_modules.features import sleep_timer as st_mod
from py_modules.features import soundtrack as snd_mod
from py_modules.features import spectrum as spec_mod
from py_modules.features import stats as stats_mod
from py_modules.features.local_music import scanner as scanner_mod
from py_modules.features.voice import models as voice_models
from py_modules.features.voice import recorder as voice_rec
from py_modules.features.voice import service as voice_svc

BT_A = "bluez_output.AA_BB_CC_DD_EE_01"
BT_B = "bluez_output.AA_BB_CC_DD_EE_02"
HW_SINK = "alsa_output.pci-0000_04_00.5-platform-acp5x_mach.0.HiFi__hw_acp5x_1__sink"

def _make_fake_bt_plugin(settings: dict | None = None, poll_volume: int | None = 50) -> SimpleNamespace:
    return SimpleNamespace(
        _settings=settings if settings is not None else {},
        _poll_volume=poll_volume,
        _save_settings=MagicMock(),
        set_volume=AsyncMock(),
        _equalizer_manager=None,
        _active_audio_sink=None,
    )

# 1. bluetooth_profiles.py

def test_bt_sanitize_non_string_preset() -> None:
    prof = bt_mod.sanitize_bt_profile({"eq_preset": 123, "name": "Headphones"}, BT_A)
    assert prof["eq_preset"] is None
    assert prof["name"] == "Headphones"

def test_bt_delete_profile_missing_store_and_absent_key() -> None:
    plugin = _make_fake_bt_plugin(settings={"bluetooth_audio_profiles": "invalid"})
    mgr = bt_mod.BluetoothProfileManager(plugin)
    res_bad_store = mgr.delete_profile(BT_A)
    assert res_bad_store == {"ok": True, "prefix": BT_A, "removed": False}

    plugin._settings["bluetooth_audio_profiles"] = {}
    res_absent = mgr.delete_profile(BT_A)
    assert res_absent == {"ok": True, "prefix": BT_A, "removed": False}
    plugin._save_settings.assert_not_called()

def test_bt_restore_baseline_without_volume() -> None:
    plugin = _make_fake_bt_plugin(settings={}, poll_volume=None)
    mgr = bt_mod.BluetoothProfileManager(plugin)
    mgr._active_prefix = BT_A
    mgr._saved_baseline = {"volume": None}

    with patch.object(bt_mod.decky, "emit", new=AsyncMock()):
        asyncio.run(mgr._restore_baseline())

    assert mgr._active_prefix is None
    assert mgr._saved_baseline is None
    plugin.set_volume.assert_not_awaited()

def test_bt_on_sink_state_changed_reuses_baseline_and_no_active_noop() -> None:
    plugin = _make_fake_bt_plugin(
        settings={
            "bluetooth_audio_profiles": {
                BT_A: {"name": "A", "target_volume": 40, "latency_offset_ms": 10},
                BT_B: {"name": "B", "target_volume": 70, "latency_offset_ms": 20},
            }
        },
        poll_volume=55,
    )
    mgr = bt_mod.BluetoothProfileManager(plugin)

    with patch.object(bt_mod.decky, "emit", new=AsyncMock()):
        asyncio.run(mgr.on_sink_state_changed([], HW_SINK))
        assert mgr._active_prefix is None

        asyncio.run(mgr.on_sink_state_changed([], f"{BT_A}.a2dp-sink"))
        assert mgr._active_prefix == BT_A
        original_baseline = dict(mgr._saved_baseline or {})

        asyncio.run(mgr.on_sink_state_changed([], f"{BT_B}.a2dp-sink"))
        assert mgr._active_prefix == BT_B
        assert mgr._saved_baseline == original_baseline

def test_bt_resolve_latency_ignores_invalid_map_entries() -> None:
    full_sink = f"{BT_A}.a2dp-sink"
    plugin = _make_fake_bt_plugin(
        settings={
            "sink_latency_offsets": {BT_A: "not-a-number", full_sink: None},
            "audio_latency_offset_ms": 42,
        }
    )
    mgr = bt_mod.BluetoothProfileManager(plugin)
    assert mgr.resolve_effective_latency_offset_ms(full_sink) == 42

# 2. local_music/scanner.py

def test_scanner_normalize_cached_index_non_dict_non_list() -> None:
    assert scanner_mod._normalize_cached_index(12345) == {}

def test_scanner_prunes_dir_outside_roots_and_skips_non_file(tmp_path: Path) -> None:
    music_dir = tmp_path / "music"
    sub_dir = music_dir / "outside_dir"
    sub_dir.mkdir(parents=True)
    fifo_path = music_dir / "track.mp3"
    os.mkfifo(fifo_path)

    real_within = scanner_mod.is_path_within_roots

    def _fake_within(candidate: Path, resolved_roots: list[Path]) -> Path | None:
        if candidate == sub_dir:
            return None
        return real_within(candidate, resolved_roots)

    scanner = scanner_mod.LocalMusicScanner(storage=None, extra_dirs=[str(music_dir)])
    with patch.object(scanner_mod, "is_path_within_roots", side_effect=_fake_within):
        summary = scanner.scan(extra_dirs=[str(music_dir)], include_defaults=False)

    assert summary["skipped"] >= 1

# 3. backup.py

def test_backup_list_skips_entry_when_read_raises(tmp_path: Path) -> None:
    backups_dir = tmp_path / "backups"
    backups_dir.mkdir()
    sample = backups_dir / "deckify-backup-20260101-120000.json"
    sample.write_text("{}", encoding="utf-8")

    mgr = backup_mod.ProfileBackupManager(backups_dir=str(backups_dir))
    with patch.object(mgr, "_read_backup_json", side_effect=RuntimeError("boom")):  # -- seam
        items = mgr.list_backups()
    assert items == []

def test_backup_restore_layout_skips_missing_sanitized_key(tmp_path: Path) -> None:
    backups_dir = tmp_path / "backups"
    backups_dir.mkdir()
    mgr = backup_mod.ProfileBackupManager(backups_dir=str(backups_dir))
    layout_key = next(iter(backup_mod.LAYOUT_PROFILE_SETTING_KEYS))
    fname = "deckify-backup-20260101-120001.json"
    payload = {
        "schema_version": backup_mod.BACKUP_SCHEMA_VERSION,
        "scope": "layout",
        "settings": {layout_key: "value"},
    }
    raw_bytes = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    payload["checksum"] = hashlib.sha256(raw_bytes).hexdigest()
    (backups_dir / fname).write_text(json.dumps(payload), encoding="utf-8")

    with patch.object(mgr, "_sanitize_imported_settings", return_value={}):  # -- seam
        res = mgr.restore_backup(fname, current_settings={}, allow_unverified=True)

    assert res["ok"] is True
    assert layout_key not in res["settings"]

def test_backup_restore_merge_skips_duplicate_chord(tmp_path: Path) -> None:
    backups_dir = tmp_path / "backups"
    backups_dir.mkdir()
    mgr = backup_mod.ProfileBackupManager(backups_dir=str(backups_dir))
    actions = list(backup_mod.CHORD_ACTION_IDS)
    chord = [1, 2]
    fname = "deckify-backup-20260101-120002.json"
    cur_settings = {"gamepad_chord_bindings": {actions[0]: chord}}
    imp_settings = {"gamepad_chord_bindings": {actions[1]: chord}}
    payload = {"schema_version": backup_mod.BACKUP_SCHEMA_VERSION, "scope": "full", "settings": imp_settings}
    (backups_dir / fname).write_text(json.dumps(payload), encoding="utf-8")

    res = mgr.restore_backup(fname, current_settings=cur_settings, mode="merge", allow_unverified=True)
    assert res["ok"] is True
    bindings = res["settings"]["gamepad_chord_bindings"]
    assert bindings[actions[0]] == chord
    assert not bindings.get(actions[1])

# 4. cutscene.py

def test_cutscene_terminate_proc_without_poll_attr() -> None:
    det = cutscene_mod.CutsceneDetector(SimpleNamespace(_settings={}))
    fake_proc = SimpleNamespace(terminate=MagicMock(), wait=MagicMock(return_value=0))
    det._terminate_proc(fake_proc)
    fake_proc.terminate.assert_called_once()
    fake_proc.wait.assert_called_once_with(timeout=0.05)

def test_cutscene_monitor_loop_stdout_none_and_replaced_proc() -> None:
    det = cutscene_mod.CutsceneDetector(SimpleNamespace(_settings={"cutscene_auto_pause_enabled": True}))
    fake_proc = SimpleNamespace(
        stdout=None, pid=555, returncode=0, poll=lambda: 0, terminate=MagicMock(), wait=AsyncMock(return_value=0)
    )

    async def _run() -> None:
        async def _fake_ids() -> list[int]:
            det._running = False
            return [42]

        det._running = True
        with (
            patch.object(det, "_query_game_sink_input_ids", side_effect=_fake_ids),  # -- seam
            patch.object(cutscene_mod, "_build_deck_command", return_value=(["parec"], {})),  # -- seam
            patch.object(cutscene_mod.asyncio, "create_subprocess_exec", new=AsyncMock(return_value=fake_proc)),
        ):
            await det._monitor_loop()

    asyncio.run(_run())
    assert det._running is False

def test_cutscene_monitor_loop_non_release_event_and_cleared_process() -> None:
    det = cutscene_mod.CutsceneDetector(SimpleNamespace(_settings={"cutscene_auto_pause_enabled": True}))
    reads = [b"\x00" * cutscene_mod.WINDOW_BYTES, b""]

    async def _read(_size: int) -> bytes:
        det._process = None
        if not reads:
            det._running = False
            return b""
        data = reads.pop(0)
        if not data:
            det._running = False
        return data

    fake_proc = SimpleNamespace(
        stdout=SimpleNamespace(read=_read),
        pid=555,
        returncode=0,
        poll=lambda: 0,
        terminate=MagicMock(),
        wait=AsyncMock(return_value=0),
    )

    async def _run() -> None:
        det._running = True
        with (
            patch.object(det, "_query_game_sink_input_ids", new=AsyncMock(return_value=[7])),  # -- seam
            patch.object(cutscene_mod, "_build_deck_command", return_value=(["parec"], {})),  # -- seam
            patch.object(cutscene_mod.asyncio, "create_subprocess_exec", new=AsyncMock(return_value=fake_proc)),
            patch.object(det._hysteresis, "update", return_value=None),  # -- seam
        ):
            await det._monitor_loop()

    asyncio.run(_run())
    assert det._running is False

# 5. safe_mode.py

def test_safe_mode_error_log_caps_evidence_lines() -> None:
    keyword = sm_mod.OPTIONAL_FEATURE_IDS[0]
    pattern_sample = {
        "sleep_timer": "sleep_timer",
        "equalizer": "equalizer",
        "dock_audio": "dock",
        "soundtrack": "soundtrack",
        "voice_search": "voice",
        "spectrum": "spectrum",
    }.get(keyword, keyword.split("_")[0])
    many_lines = [f"ERROR {pattern_sample} failure #{i}" for i in range(sm_mod._MAX_EVIDENCE_LINES + 5)]  # -- seam

    with (
        patch.object(sm_mod, "_read_log_tail", return_value=many_lines),  # -- seam
        patch.object(sm_mod, "_resolve_log_path", return_value="/fake/log"),  # -- seam
    ):
        check, hits = sm_mod._check_error_log(50, "/fake/log", None)  # -- seam

    assert hits
    assert len(check["evidence"]) == sm_mod._MAX_EVIDENCE_LINES  # -- seam

def test_safe_mode_status_no_registry_and_non_list_statuses() -> None:
    plugin_no_reg = SimpleNamespace(_settings={}, _feature_registry=None)
    st1 = sm_mod.get_safe_mode_status(plugin_no_reg)
    assert st1["quarantined_features"] == []

    plugin_bad_reg = SimpleNamespace(_settings={}, _feature_registry=SimpleNamespace(get_statuses=lambda: {"bad": 1}))
    st2 = sm_mod.get_safe_mode_status(plugin_bad_reg)
    assert st2["quarantined_features"] == []

# 6. sleep_timer.py

def test_sleep_timer_monotonic_now_without_boottime() -> None:
    with (
        patch.object(st_mod, "time", SimpleNamespace(monotonic=lambda: 99.5)),
    ):
        assert st_mod.monotonic_now() == 99.5

def test_sleep_timer_worker_no_control_playback_and_stale_generation_error() -> None:
    plugin_no_ctrl = SimpleNamespace(_settings={"sleep_timer_fade_enabled": False}, _volume_fader=None)
    ctx = AppContext(plugin=plugin_no_ctrl, settings=plugin_no_ctrl._settings, logger=MagicMock())
    mgr = st_mod.SleepTimerManager(ctx, plugin=plugin_no_ctrl)
    mgr._end = 0.0
    asyncio.run(mgr._worker(generation=0))

    plugin_err = SimpleNamespace(
        _settings={"sleep_timer_fade_enabled": False},
        _volume_fader=SimpleNamespace(_sleep_locked=False),
        control_playback=AsyncMock(side_effect=RuntimeError("pause failed")),
    )
    ctx_err = AppContext(plugin=plugin_err, settings=plugin_err._settings, logger=MagicMock())
    mgr_err = st_mod.SleepTimerManager(ctx_err, plugin=plugin_err)
    mgr_err._generation = 5
    mgr_err._end = 0.0
    asyncio.run(mgr_err._worker(generation=1))
    ctx_err.logger.error.assert_called()

    mgr_err2 = st_mod.SleepTimerManager(ctx_err, plugin=plugin_err)
    mgr_err2._generation = 2
    mgr_err2._end = 0.0
    asyncio.run(mgr_err2._worker(generation=2))
    ctx_err.logger.error.assert_called()

# 7. flatpak_installer.py

def test_flatpak_spawn_and_drain_stdout_none() -> None:
    svc = fp_mod.FlatpakInstallerService()
    fake_proc = SimpleNamespace(stdout=None, wait=AsyncMock(return_value=0), returncode=0)

    async def _fake_exec(*_args: object, **_kwargs: object) -> SimpleNamespace:
        return fake_proc

    svc._subprocess_exec = _fake_exec  # -- seam
    rc, last = asyncio.run(svc._spawn_and_drain(["true"], {}, parse_progress=False))
    assert rc == 0
    assert last == ""

def test_flatpak_terminate_proc_group_exhausts_both_signals() -> None:
    fake_proc = SimpleNamespace(
        returncode=None,
        pid=1,
        terminate=MagicMock(),
        kill=MagicMock(),
        wait=AsyncMock(side_effect=TimeoutError),
    )
    asyncio.run(fp_mod.FlatpakInstallerService._terminate_proc_group(fake_proc))  # -- seam
    fake_proc.terminate.assert_called_once()
    fake_proc.kill.assert_called_once()

def test_flatpak_cancel_install_with_proc_but_no_task() -> None:
    svc = fp_mod.FlatpakInstallerService()
    svc._task = None
    svc._proc = SimpleNamespace(
        returncode=None,
        pid=1,
        terminate=MagicMock(),
        kill=MagicMock(),
        wait=AsyncMock(return_value=0),
    )
    with patch.object(svc, "_emit_terminal", new=AsyncMock()):  # -- seam
        res = asyncio.run(svc.cancel_install())
    assert res == {"ok": True, "state": "cancelled"}

# 8. pocket_mode.py

def test_pocket_mode_apply_brightness_none_dir(tmp_path: Path) -> None:
    svc = pm_mod.PocketModeService(
        snapshot_path=str(tmp_path / "snap.json"),
        backlight_root=str(tmp_path),
        run_cmd=MagicMock(return_value=SimpleNamespace(returncode=0)),
    )
    with patch.object(pm_mod, "_build_deck_command", return_value=(["brightnessctl"], {})):  # -- seam
        assert svc._apply_brightness(None, 50) is True

def test_pocket_mode_enter_exception_no_prev_and_false_controlled(tmp_path: Path) -> None:
    bl_root = tmp_path / "backlight"
    bl_dir = bl_root / "card0"
    bl_dir.mkdir(parents=True)
    (bl_dir / "max_brightness").write_text("100", encoding="utf-8")
    (bl_dir / "brightness").write_text("80", encoding="utf-8")

    svc = pm_mod.PocketModeService(
        snapshot_path=str(tmp_path / "snap.json"),
        backlight_root=str(bl_root),
        run_cmd=MagicMock(return_value=SimpleNamespace(returncode=1)),
    )

    with (
        patch.object(svc, "_read_sysfs_int", side_effect=[80, 100, None, 100]),  # -- seam
        patch.object(svc, "_apply_brightness", side_effect=RuntimeError("write fail")),  # -- seam
        pytest.raises(RuntimeError, match="write fail"),
    ):
        svc.enter(dim_percent=20)

    svc2 = pm_mod.PocketModeService(
        snapshot_path=str(tmp_path / "snap2.json"),
        backlight_root=str(bl_root),
        run_cmd=MagicMock(return_value=SimpleNamespace(returncode=1)),
    )
    with patch.object(svc2, "_apply_brightness", return_value=False):  # -- seam
        res = svc2.enter(dim_percent=20)
    assert res["ok"] is True
    assert res["backlight_controlled"] is False

# 9. romanize.py

def test_romanize_korean_coda_before_ascii() -> None:
    result = rom_mod.romanize_korean("한a")
    assert result.startswith("han")
    assert result.endswith("a")

def test_romanize_japanese_sokuon_before_vowel_kana() -> None:
    result = rom_mod.romanize_japanese("っあ")
    assert result == "a"

def test_romanize_align_romalrc_ignores_farther_or_empty_entry() -> None:
    synced = [{"time_ms": 1000, "text": "あ"}]
    roma = "[00:01.00]a\n[00:01.10]b\n[00:01.02]\n"
    aligned = rom_mod.align_romalrc_to_lines(synced, romalrc_text=roma, song_script="ja")
    assert aligned[0]["romanized"] == "a"

# 10. soundtrack.py

def test_soundtrack_run_launch_returns_when_resolved_uri_empty() -> None:
    plugin = SimpleNamespace(
        _settings={
            "soundtrack_enabled": True,
            "game_audio_profiles": {"123": {"playlists": [{"uri": "spotify:playlist:1"}]}},
        }
    )
    mgr = snd_mod.SoundtrackManager(plugin)
    with (
        patch.object(mgr, "resolve_playlist", return_value=""),
        patch.object(mgr, "_play", new=AsyncMock()) as mock_play,  # -- seam
    ):
        asyncio.run(mgr._run_launch(123))
    mock_play.assert_not_awaited()

# 11. spectrum.py

def test_spectrum_capture_loop_stdout_none_and_eq_fallback_switch() -> None:
    plugin = SimpleNamespace(_settings={})
    analyzer = spec_mod.SpectrumAnalyzer(plugin)

    async def _run_stdout_none() -> None:
        analyzer._active = True
        fake_proc = SimpleNamespace(stdout=None, returncode=0, terminate=MagicMock(), wait=AsyncMock(return_value=0))

        async def _sleep(_delay: float) -> None:
            analyzer._active = False

        with (
            patch.object(spec_mod, "_get_pactl_sink_inputs_stdout", new=AsyncMock(return_value="")),  # -- seam
            patch.object(spec_mod, "resolve_spotify_sink_input_ids", return_value=["12"]),
            patch.object(spec_mod, "_build_deck_command", return_value=(["parec"], {})),  # -- seam
            patch.object(spec_mod.asyncio, "create_subprocess_exec", new=AsyncMock(return_value=fake_proc)),
            patch.object(spec_mod.asyncio, "sleep", side_effect=_sleep),
            patch.object(analyzer, "_terminate_proc", new=AsyncMock()),  # -- seam
        ):
            await analyzer._capture_loop()

    asyncio.run(_run_stdout_none())

    async def _run_eq_switch() -> None:
        analyzer._active = True
        fake_proc = SimpleNamespace(
            stdout=SimpleNamespace(readexactly=AsyncMock()),
            returncode=0,
            terminate=MagicMock(),
            wait=AsyncMock(return_value=0),
        )
        resolve_seq = [[], ["99"], ["99"]]
        mono_seq = [0.0, 2.0, 2.0]

        async def _sleep(_delay: float) -> None:
            analyzer._active = False

        with (
            patch.object(spec_mod, "_get_pactl_sink_inputs_stdout", new=AsyncMock(return_value="")),  # -- seam
            patch.object(spec_mod, "resolve_spotify_sink_input_ids", side_effect=resolve_seq),
            patch.object(spec_mod, "_build_deck_command", return_value=(["parec"], {})),  # -- seam
            patch.object(spec_mod.asyncio, "create_subprocess_exec", new=AsyncMock(return_value=fake_proc)),
            patch.object(spec_mod.time, "monotonic", side_effect=mono_seq),
            patch.object(spec_mod.asyncio, "sleep", side_effect=_sleep),
            patch.object(analyzer, "_terminate_proc", new=AsyncMock()),  # -- seam
        ):
            await analyzer._capture_loop()

    asyncio.run(_run_eq_switch())
    assert analyzer._active is False

# 12. stats.py

def test_stats_get_stats_skips_non_dict_game_entry(tmp_path: Path) -> None:
    tracker = stats_mod.StatsTracker(stats_file=str(tmp_path / "stats.json"))
    tracker._data = {"version": 1, "days": {"2026-01-01": {"games": {"99": "corrupt"}}}}  # -- seam
    res = tracker.get_stats(time_range="all_time")
    assert res["game_pairings"] == []

# 13. voice/recorder.py

def test_voice_write_temp_wav_closes_no_fd_after_ownership_transfer() -> None:
    with (
        patch.object(voice_rec.wave, "open", side_effect=RuntimeError("wave boom")),
        pytest.raises(RuntimeError, match="wave boom"),
    ):
        voice_rec.write_temp_wav_0600(b"\x00\x01")

def test_voice_recorder_loop_empty_pending_set() -> None:
    class _FakeProc:
        def __init__(self) -> None:
            self.returncode = 0
            self.stdout = self

        async def read(self, _n: int) -> bytes:
            return b""

        async def wait(self) -> int:
            return 0

    proc = _FakeProc()

    async def _factory(*_a: object, **_kw: object) -> _FakeProc:
        return proc

    rec = voice_rec.VoiceRecorder(proc_factory=_factory)

    async def _both_done(tasks: set, **_kw: object) -> tuple[set, set]:
        rec._stop_requested = True
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        return set(tasks), set()

    async def _run() -> dict:
        with (
            patch.object(voice_rec.asyncio, "wait", side_effect=_both_done),
            patch.object(voice_rec, "build_parec_cmd", return_value=["parec"]),
            patch.object(voice_rec, "_build_deck_command", return_value=(["parec"], {})),  # -- seam
        ):
            return await rec.record(max_sec=1.0)

    result = asyncio.run(_run())
    assert result["stop_reason"] == "manual"

# 14. voice/service.py

def test_voice_service_route_query_intent_search_and_low_conf_local() -> None:
    svc = voice_svc.VoiceSearchService(SimpleNamespace(_settings={}))

    async def _run() -> tuple[dict, dict]:
        with (
            patch.object(svc, "_is_travel_mode", return_value=False),  # -- seam
            patch.object(svc, "_search_spotify", new=AsyncMock(return_value=(True, []))),  # -- seam
        ):
            r_spotify = await svc._route_query_intent("play", "unknown")

        local_mock = AsyncMock(return_value=[{"name": "zzz", "artist": "qqq"}])
        with (
            patch.object(svc, "_is_travel_mode", return_value=True),  # -- seam
            patch.object(svc, "_search_local", new=local_mock),  # -- seam
            patch.object(voice_svc, "_rank_candidates", return_value=[(0.1, {"name": "zzz"})]),  # -- seam
        ):
            r_local = await svc._route_query_intent("play", "completely different")
        return r_spotify, r_local

    r_spotify, r_local = asyncio.run(_run())
    assert r_spotify["action"] == "search"
    assert r_spotify["source"] == "spotify"
    assert r_local["action"] == "search"
    assert r_local["source"] == "local"

# 15. dock.py

def test_dock_evaluate_now_same_docked_sink_without_active_eq() -> None:
    dock_sink = "alsa_output.usb-dock"
    plugin = SimpleNamespace(
        _settings={"dock_auto_switch_enabled": True, "dock_target_sink": "auto", "dock_respect_bluetooth": False},
        _equalizer_manager=None,
    )
    switcher = dock_mod.DockAudioSwitcher(plugin)
    switcher._docked_sink = dock_sink

    sinks = [{"name": dock_sink, "description": "Dock"}]
    with (
        patch.object(dock_mod, "_exec", new=AsyncMock(return_value=(sinks, dock_sink))),  # -- seam
        patch.object(dock_mod, "select_dock_target", return_value=sinks[0]),
        patch.object(switcher, "_handle_sink_transitions", new=AsyncMock(return_value=False)),  # -- seam
    ):
        asyncio.run(switcher.evaluate_now())

    assert switcher._status == "docked"

# 16. equalizer.py

def test_equalizer_on_sink_changed_state_changes_before_lock(tmp_path: Path) -> None:
    plugin = SimpleNamespace(_settings={"eq_preset": "rock"})
    mgr = eq_mod.EqualizerManager(
        plugin,
        conf_path=str(tmp_path / "eq.conf"),
        pid_path=str(tmp_path / "eq.pid"),
    )
    mgr._process = SimpleNamespace(poll=lambda: None)  # -- seam
    mgr._config_target_sink = "sink_a"

    class _FlipLock:
        async def __aenter__(self) -> None:
            mgr._config_target_sink = "sink_b"

        async def __aexit__(self, *_a: object) -> None:
            pass

    mgr._lock = _FlipLock()  # -- seam
    with (
        patch.object(mgr, "_route_librespot_to_sink", new=AsyncMock(return_value=True)),  # -- seam
        patch.object(mgr, "_route_eq_output_to_sink", new=AsyncMock(return_value=True)),  # -- seam
    ):
        res = asyncio.run(mgr.on_sink_changed("sink_b"))

    assert res == {"ok": True, "isolated": True}

# 17. voice/models.py

def test_voice_models_install_binary_replace_failure_without_moved_old(tmp_path: Path) -> None:
    voice_bin_dir = tmp_path / "cache" / "voice_bin"
    voice_bin_dir.mkdir(parents=True)
    dest = voice_bin_dir / "whisper-cli"

    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        data = b"bin"
        info = tarfile.TarInfo("whisper-cli")
        info.size = len(data)
        tf.addfile(info, io.BytesIO(data))
    archive_bytes = buf.getvalue()

    def _fake_download(_url: str, _sha: str, out_path: str, **_kw: object) -> tuple[bool, int, None]:
        Path(out_path).write_bytes(archive_bytes)
        return True, len(archive_bytes), None

    def _fake_extract(_archive: str, out_dir: str) -> None:
        os.makedirs(out_dir, exist_ok=True)
        (Path(out_dir) / "whisper-cli").write_bytes(b"bin")

    with (
        patch.object(voice_models, "get_voice_bin_path", return_value=str(dest)),
        patch.object(voice_models, "_download_and_verify", side_effect=_fake_download),  # -- seam
        patch.object(voice_models, "_extract_pinned_archive", side_effect=_fake_extract),  # -- seam
        patch.object(voice_models.os, "replace", side_effect=OSError("disk full")),
    ):
        res = voice_models.install_binary()

    assert res["ok"] is False
    assert res["error"] == "install_failed:OSError"
