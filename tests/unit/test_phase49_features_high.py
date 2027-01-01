"""Phase 49 Plan 04 Task 1 regression tests for backend feature HIGH defects.

Covers:
- FEAT-12: stats.py corrupt JSON preservation & game_name=None guard; sleep_timer CancelledError & concurrency guard.
- FEAT-14: cutscene/spectrum/dock bounded async subprocess termination & FFT throttling/offloading.
- FEAT-15: eco.py sysfs offloading; bluetooth_profiles.py lock, no unrelated sink fallback, no latency corruption.
- FEAT-17: local_music unmounted SD preservation, duplicate scan guard, bounded FLAC (<16MB); romanize CJK detection.
"""

from __future__ import annotations

import asyncio
import os
import tempfile
import threading
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.features.bluetooth_profiles import BluetoothProfileManager
from py_modules.features.cutscene import CutsceneDetector
from py_modules.features.dock import DockAudioSwitcher
from py_modules.features.eco import PowerGovernor
from py_modules.features.local_music import (
    MAX_FLAC_BLOCK_BYTES,
    LocalMusicScanner,
    parse_audio_metadata,
)
from py_modules.features.romanize import has_cjk
from py_modules.features.sleep_timer import SleepTimerManager
from py_modules.features.spectrum import SpectrumAnalyzer
from py_modules.features.stats import StatsTracker


def test_stats_corrupt_json_preserved_and_not_overwritten():
    with tempfile.TemporaryDirectory() as tmpdir:
        stats_path = os.path.join(tmpdir, "listening_stats.json")
        raw_corrupt = "{broken json!!!"
        with open(stats_path, "w", encoding="utf-8") as f:
            f.write(raw_corrupt)

        tracker = StatsTracker(stats_file=stats_path)
        assert tracker._read_failed is True

        backup_path = f"{stats_path}.corrupt"
        assert os.path.isfile(backup_path)
        with open(backup_path, encoding="utf-8") as f:
            assert f.read() == raw_corrupt

        # Subsequent tick + flush must NOT overwrite or recreate stats_path
        tracker.record_tick(
            is_playing=True,
            track_id="t1",
            track_meta={"name": "Song"},
            active_game_app_id=123,
            game_name=None,
        )
        tracker._dirty = True
        tracker.flush()
        assert not os.path.exists(stats_path)


def test_stats_game_name_none_does_not_crash():
    with tempfile.TemporaryDirectory() as tmpdir:
        stats_path = os.path.join(tmpdir, "listening_stats.json")
        tracker = StatsTracker(stats_file=stats_path)
        tracker.record_tick(
            is_playing=True,
            track_id="t1",
            track_meta={"name": "Song"},
            active_game_app_id=420,
            game_name=None,
        )
        with patch("py_modules.features.stats.time.monotonic", return_value=time.monotonic() + 2.0):
            tracker.record_tick(
                is_playing=True,
                track_id="t1",
                track_meta={"name": "Song"},
                active_game_app_id=420,
                game_name=None,
            )
        stats = tracker.get_stats()
        assert stats["ok"] is True
        assert any(g["app_id"] == 420 for g in stats["game_pairings"])


def test_sleep_timer_propagates_cancelled_error_and_guards_race():
    async def _run():
        plugin = SimpleNamespace(
            _poll_track_id="t1",
            _poll_play_state="playing",
            _volume_fader=None,
            control_playback=AsyncMock(),
        )
        ctx = SimpleNamespace(
            plugin=plugin,
            settings={"sleep_timer_fade_enabled": False},
            feature_registry=None,
            logger=MagicMock(),
        )
        from conftest import FakeClock

        from py_modules.features.sleep_timer import monotonic_now

        mgr = SleepTimerManager(ctx, plugin=plugin)
        mgr._end = monotonic_now() + 60.0
        with FakeClock(auto_advance=False):
            mgr._end = monotonic_now() + 60.0
            worker_task = asyncio.create_task(mgr._worker(generation=mgr._generation))
            await asyncio.sleep(0)
            worker_task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await worker_task

        # Concurrent set_timer calls stay consistent
        await asyncio.gather(
            mgr.set_timer(minutes=5),
            mgr.set_timer(minutes=10),
        )
        assert mgr.get_status()["active"] is True
        await mgr.stop()
        assert mgr.get_status()["active"] is False

    asyncio.run(_run())


def test_dock_stop_bounded_termination_kills_hung_proc():
    async def _run():
        plugin = SimpleNamespace(_settings={})
        switcher = DockAudioSwitcher(plugin)

        class _HungProc:
            returncode = None

            def __init__(self):
                self.terminated = False
                self.killed = False

            def terminate(self):
                self.terminated = True

            def kill(self):
                self.killed = True
                self.returncode = -9

            async def wait(self):
                killed_event = asyncio.Event()
                while not self.killed:
                    await asyncio.sleep(0)
                killed_event.set()
                return -9

        proc = _HungProc()
        switcher._proc = proc
        t0 = time.monotonic()
        await switcher.stop()
        elapsed = time.monotonic() - t0
        assert proc.terminated is True
        assert proc.killed is True
        assert elapsed < 2.0

    asyncio.run(_run())


def test_cutscene_and_spectrum_stop_bounded():
    async def _run():
        plugin = SimpleNamespace(_settings={})
        detector = CutsceneDetector(plugin)
        mock_proc = MagicMock()
        mock_proc.returncode = None
        mock_proc.pid = -1
        mock_proc.poll.return_value = None
        mock_proc.wait = AsyncMock(return_value=0)
        detector._process = mock_proc
        await detector.stop()
        mock_proc.terminate.assert_called_once()

        analyzer = SpectrumAnalyzer(plugin)
        await analyzer.stop()
        assert analyzer._active is False

    asyncio.run(_run())


def test_eco_evaluate_now_offloads_sysfs():
    async def _run():
        plugin = SimpleNamespace(_settings={"eco_mode_enabled": True}, _dock_switcher=None)
        gov = PowerGovernor(plugin)
        with patch("py_modules.features.eco.asyncio.to_thread", new=AsyncMock(return_value=(True, True))) as mock_tt:
            await gov.evaluate_now()
            assert mock_tt.called

    asyncio.run(_run())


def test_bt_profiles_no_unrelated_sink_fallback_and_no_global_latency_corrupt():
    async def _run():
        plugin = SimpleNamespace(
            _settings={
                "audio_latency_offset_ms": 25,
                "bluetooth_audio_profiles": {
                    "bluez_output.AA_BB_CC_DD_EE_FF": {
                        "name": "Headphones",
                        "latency_offset_ms": 180,
                        "target_volume": 50,
                    }
                },
            },
            _poll_volume=70,
            _equalizer_manager=None,
            _active_audio_sink="alsa_output.pci-0000_00_1f.3",
            set_volume=AsyncMock(),
        )
        mgr = BluetoothProfileManager(plugin)
        # Default sink is empty, active sink is ALSA (not BT); must NOT pick unrelated BT sink from list
        unrelated = [{"name": "bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink"}]
        assert mgr._resolve_active_bt_prefix(unrelated, "") is None

        # Switching to the BT sink and back must NOT corrupt global audio_latency_offset_ms
        await mgr.on_sink_state_changed(unrelated, "bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink")
        assert mgr.resolve_effective_latency_offset_ms() == 180
        plugin._settings["audio_latency_offset_ms"] = 40  # user changed global while BT connected
        await mgr.on_sink_state_changed([], "alsa_output.pci-0000_00_1f.3")
        assert plugin._settings["audio_latency_offset_ms"] == 40
        assert mgr.resolve_effective_latency_offset_ms() == 40

    asyncio.run(_run())


def test_local_music_unmounted_root_preserves_index_and_flac_limit():
    assert MAX_FLAC_BLOCK_BYTES < 16 * 1024 * 1024

    with tempfile.TemporaryDirectory() as tmpdir:
        unmounted_sd = os.path.join(tmpdir, "unmounted_sd")
        sd_track = os.path.join(unmounted_sd, "song.mp3")
        deleted_paths: list[str] = []

        class _FakeStorage:
            def get_local_tracks_index(self):
                return {sd_track: (1234, 1.0)}

            def upsert_local_tracks(self, rows):
                pass

            def delete_local_tracks_by_paths(self, paths):
                deleted_paths.extend(paths)

        scanner = LocalMusicScanner(storage=_FakeStorage(), extra_dirs=[unmounted_sd])
        result = scanner.scan(include_defaults=False)
        assert result["scanned"] == 0
        assert deleted_paths == []

        # Oversized FLAC metadata block (> MAX_FLAC_BLOCK_BYTES) rejected safely by both parser and scanner.scan()
        flac_dir = os.path.join(tmpdir, "music")
        os.makedirs(flac_dir, exist_ok=True)
        flac_path = os.path.join(flac_dir, "huge.flac")
        oversized_len = (MAX_FLAC_BLOCK_BYTES + 1024).to_bytes(3, "big")
        with open(flac_path, "wb") as f:
            f.write(b"fLaC" + bytes([0x84]) + oversized_len + b"\x00" * 16)
        assert parse_audio_metadata(flac_path, flac_dir) is None
        added_rows: list = []

        class _ScanStorage:
            def get_local_tracks_index(self):
                return {}

            def upsert_local_tracks(self, rows):
                added_rows.extend(rows)

            def delete_local_tracks_by_paths(self, paths):
                pass

        scan_res = LocalMusicScanner(storage=_ScanStorage(), extra_dirs=[flac_dir]).scan(include_defaults=False)
        assert scan_res["skipped"] >= 1
        assert added_rows == []


def test_local_music_duplicate_scan_guarded():
    scanner = LocalMusicScanner()
    entered = threading.Event()
    release = threading.Event()

    def _slow_scan(*args, **kwargs):
        entered.set()
        release.wait(timeout=2.0)
        return {"scanned": 1, "added": 0, "updated": 0, "removed": 0, "skipped": 0, "folders": []}

    with patch("py_modules.features.local_music.scanner.LocalMusicScanner.scan", side_effect=_slow_scan):
        t = threading.Thread(target=lambda: scanner.scan(include_defaults=False, extra_dirs=[]))
        t.start()
        assert entered.wait(timeout=1.0)
        dup = scanner.scan(include_defaults=False, extra_dirs=[])
        assert dup.get("busy") is True
        release.set()
        t.join(timeout=2.0)


def test_romanize_has_cjk_handles_non_str_and_extensions():
    assert has_cjk(None) is False
    assert has_cjk(123) is False  # type: ignore[arg-type]
    assert has_cjk("hello") is False
    assert has_cjk("こんにちは") is True
    assert has_cjk("한국어") is True
    assert has_cjk("\U00020000") is True  # CJK Extension B
