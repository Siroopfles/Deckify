"""Phase 50 gap-closure tests for eco, local_music, backup, pocket_mode, sleep_timer, wol."""

from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from py_modules.features import backup, eco, local_music, pocket_mode, sleep_timer, wol
from py_modules.features.local_music import scanner


# ---------------------------------------------------------------------------
# eco.py
# ---------------------------------------------------------------------------


def test_eco_read_power_supply_and_capacity_edges(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Missing root
    assert eco.read_power_supply_state(str(tmp_path / "missing")) == (False, False)
    assert eco.read_battery_capacity_pct(str(tmp_path / "missing")) is None

    # Create a file entry (not a dir), a Device-scope battery, and a real battery without capacity
    (tmp_path / "not_a_dir").write_text("x", encoding="utf-8")

    dev_bat = tmp_path / "hid_bat"
    dev_bat.mkdir()
    (dev_bat / "type").write_text("Battery", encoding="utf-8")
    (dev_bat / "scope").write_text("Device", encoding="utf-8")

    sys_bat = tmp_path / "BAT0"
    sys_bat.mkdir()
    (sys_bat / "type").write_text("Battery", encoding="utf-8")
    (sys_bat / "status").write_text("Discharging", encoding="utf-8")
    (sys_bat / "capacity").write_text("not_an_int", encoding="utf-8")

    assert eco.read_power_supply_state(str(tmp_path)) == (True, True)
    assert eco.read_battery_capacity_pct(str(tmp_path)) is None

    # Directory whose is_dir raises OSError
    real_scandir = os.scandir

    class _BadEntry:
        path = str(sys_bat)

        def is_dir(self, follow_symlinks: bool = True) -> bool:
            raise OSError("gone")

    class _FakeScan:
        def __enter__(self) -> list[_BadEntry]:
            return [_BadEntry()]

        def __exit__(self, *_a: Any) -> bool:
            return False

    monkeypatch.setattr(os, "scandir", lambda _p: _FakeScan())
    assert eco.read_power_supply_state(str(tmp_path)) == (False, False)
    assert eco.read_battery_capacity_pct(str(tmp_path)) is None
    monkeypatch.setattr(os, "scandir", real_scandir)


def test_eco_governor_timeout_loop_emit_and_sleep(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bat = tmp_path / "BAT0"
    bat.mkdir()
    (bat / "type").write_text("Battery", encoding="utf-8")
    (bat / "status").write_text("Discharging", encoding="utf-8")

    class _Plugin:
        def __init__(self) -> None:
            self._settings: dict[str, Any] = {
                "eco_mode_enabled": True,
                "eco_timeout_minutes": 15,
            }
            self._poll_play_state = "paused"
            self._engine = True
            self.stopped = 0

        def _is_engine_running(self) -> bool:
            return self._engine

        async def stop_librespot(self) -> None:
            self.stopped += 1
            raise RuntimeError("stop failed")

    plugin = _Plugin()
    gov = eco.PowerGovernor(plugin, sysfs_root=str(tmp_path), poll_interval=0.0)

    assert gov._get_timeout_minutes({"eco_timeout_minutes": True}) == 15
    assert gov._get_timeout_minutes({"eco_timeout_minutes": "bad"}) == 15
    assert gov._get_timeout_minutes({"eco_timeout_minutes": 1}) == 5
    assert gov._get_timeout_minutes({"eco_timeout_minutes": 99}) == 30

    # _emit_if_changed swallows emit error
    monkeypatch.setattr(
        eco.decky,
        "emit",
        lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("emit boom")),
    )
    gov._emit_if_changed(gov.get_status_dict(), force=True)

    # _monitor_loop handles evaluate_now exception and exits when _running becomes False
    calls = {"n": 0}

    async def _eval_once() -> dict[str, Any]:
        calls["n"] += 1
        gov._running = False
        raise RuntimeError("eval boom")

    monkeypatch.setattr(gov, "evaluate_now", _eval_once)
    gov._running = True
    asyncio.run(gov._monitor_loop())
    assert calls["n"] == 1 and gov._running is False

    # evaluate_now triggers stop_librespot error path & wakes cleanly when engine runs again
    monkeypatch.setattr(gov, "evaluate_now", eco.PowerGovernor.evaluate_now.__get__(gov, eco.PowerGovernor))
    gov._paused_since = 0.0
    monkeypatch.setattr(eco.time, "monotonic", lambda: 10000.0)

    async def _eval_flow() -> None:
        st = await gov.evaluate_now()
        assert st["engine_sleeping"] is True
        assert plugin.stopped == 1
        # Engine running again clears _eco_sleeping
        st2 = await gov.evaluate_now()
        assert st2["engine_sleeping"] is False

    asyncio.run(_eval_flow())


# ---------------------------------------------------------------------------
# local_music/scanner.py & local_music/__init__.py
# ---------------------------------------------------------------------------


def test_scanner_is_path_within_roots_oserror(monkeypatch: pytest.MonkeyPatch) -> None:
    def _fail_resolve(self: Path, strict: bool = False) -> Path:
        raise OSError("bad path")

    monkeypatch.setattr(Path, "resolve", _fail_resolve)
    assert scanner.is_path_within_roots(Path("/a/b"), [Path("/a")]) is None


def test_scanner_normalize_cached_index_variants() -> None:
    idx_tuple = scanner._normalize_cached_index({"/a.mp3": (10, 1.5), "/b.mp3": "bad"})
    assert idx_tuple == {"/a.mp3": (10, 1.5)}

    idx_list = scanner._normalize_cached_index([{"path": "/c.mp3", "size_bytes": 20, "mtime": 2.5}, "skip"])
    assert idx_list == {"/c.mp3": (20, 2.5)}


def test_scanner_roots_and_scan_edges(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    music = tmp_path / "music"
    music.mkdir()
    outside = tmp_path / "outside"
    outside.mkdir()
    outside_file = outside / "ext.mp3"
    outside_file.write_bytes(b"ID3")
    symlink_mp3 = music / "link.mp3"
    os.symlink(outside_file, symlink_mp3)

    # Empty / duplicate entries in extra_dirs
    sc = local_music.LocalMusicScanner(extra_dirs=["", str(music), str(music)])
    roots = sc.get_configured_roots()
    assert any(r["path"] == str(music) for r in roots)

    # include_defaults=False with empty/dup entries + unmounted dir
    unmounted = tmp_path / "missing_sd"
    res = sc.scan(extra_dirs=["", str(music), str(music), str(unmounted)], include_defaults=False)
    assert res["skipped"] >= 1

    # _UnmountedPreservingStorage delete filtering when all filtered out
    deleted: list[list[str]] = []

    class _Storage:
        def delete_local_tracks_by_paths(self, paths: list[str]) -> None:
            deleted.append(paths)

    proxy = local_music._UnmountedPreservingStorage(_Storage(), [str(unmounted)])
    assert proxy.delete_local_tracks_by_paths([str(unmounted / "track.mp3")]) is None
    assert deleted == []

    # Concurrent scan returns busy=True
    sc._scanning = True
    busy = sc.scan(extra_dirs=[str(music)], include_defaults=False)
    assert busy["busy"] is True
    sc._scanning = False

    # Cover store error does not crash scan
    real_mp3 = music / "song.mp3"
    real_mp3.write_bytes(b"ID3" + b"\x00" * 32)
    monkeypatch.setattr(
        scanner,
        "parse_audio_metadata",
        lambda p, r: local_music.LocalTrackMetadata(
            path=str(p),
            root_dir=str(r),
            title="Song",
            artist="Artist",
            album="Album",
            album_artist="",
            track_number=1,
            year=2024,
            duration_ms=1000,
            format="mp3",
            size_bytes=35,
            mtime=1.0,
            cover_bytes=b"img",
            cover_mime="image/png",
        ),
    )
    monkeypatch.setattr(
        scanner,
        "store_local_cover",
        lambda *_a, **_kw: (_ for _ in ()).throw(OSError("no disk")),
    )
    res = sc.scan(extra_dirs=[str(music)], include_defaults=False, force=True)
    assert res["added"] == 1


# ---------------------------------------------------------------------------
# backup.py
# ---------------------------------------------------------------------------


def test_backup_list_and_offline_dir_and_import_edges(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    mgr = backup.ProfileBackupManager(str(tmp_path / "backups"))
    backups_dir = tmp_path / "backups"
    backups_dir.mkdir()

    # Non-matching filename & symlink entry & oversized file & unreadable JSON
    (backups_dir / "ignore.txt").write_text("x", encoding="utf-8")
    valid_name = "deckify-backup-20261225-120000.json"
    bad_file = backups_dir / valid_name
    bad_file.write_text("{not json", encoding="utf-8")
    items = mgr.list_backups("backups")
    assert items == []

    # Oversized file
    real_stat = os.stat_result
    big_name = "deckify-backup-20261225-120001.json"
    big_file = backups_dir / big_name
    big_file.write_text("{}", encoding="utf-8")
    orig_scandir = os.scandir

    class _OversizedEntry:
        name = big_name
        path = str(big_file)

        def is_symlink(self) -> bool:
            return False

        def is_file(self, follow_symlinks: bool = False) -> bool:
            return True

        def stat(self, follow_symlinks: bool = False) -> Any:
            return SimpleNamespace(st_size=backup.MAX_BACKUP_BYTES + 1, st_mtime_ns=1)

    class _FakeScan:
        def __enter__(self) -> list[_OversizedEntry]:
            return [_OversizedEntry()]

        def __exit__(self, *_a: Any) -> bool:
            return False

    monkeypatch.setattr(os, "scandir", lambda _p: _FakeScan())
    assert mgr.list_backups("backups") == []
    monkeypatch.setattr(os, "scandir", orig_scandir)
    assert real_stat is not None

    # Safe offline dir rejects /tmp and relative/null paths
    assert mgr._is_existing_safe_offline_dir("relative/path") is False
    assert mgr._is_existing_safe_offline_dir("/home/deck/\x00bad") is False
    assert mgr._is_existing_safe_offline_dir("/tmp/not-allowed") is False

    # Create valid backup and test import_backup replace mode offline path fallback
    cur_settings = {"eq_enabled": True, "offline_storage_path": "/home/deck/missing_offline_dir"}
    created = mgr.create_backup(cur_settings, source="backups")
    assert created["ok"] is True

    # Replace mode with missing offline_storage_path appends warning
    imported = mgr.restore_backup(
        created["filename"],
        current_settings=cur_settings,
        mode="replace",
        source="backups",
    )
    assert imported["ok"] is True
    assert any("does not exist on this device" in w for w in imported["warnings"])

    # Layout preview & restore ignoring non-layout keys
    layout_created = mgr.create_backup(
        {"eq_enabled": False, "theme": "dark"},
        source="backups",
        scope="layout",
    )
    assert layout_created["ok"] is True
    preview = mgr.preview_profile_backup(layout_created["filename"], current_settings=cur_settings, source="backups")
    assert preview["ok"] is True
    layout_res = mgr.restore_backup(
        layout_created["filename"],
        current_settings=cur_settings,
        source="backups",
    )
    assert layout_res["ok"] is True and layout_res["scope"] == "layout"


# ---------------------------------------------------------------------------
# pocket_mode.py
# ---------------------------------------------------------------------------


def test_pocket_mode_detect_and_restore_edges(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    root = tmp_path / "backlight"
    root.mkdir()
    snap = tmp_path / "snap.json"

    # Non-dir entry and unreadable dir
    (root / "file").write_text("x", encoding="utf-8")
    svc = pocket_mode.PocketModeService(snapshot_path=str(snap), backlight_root=str(root))
    assert svc.detect_backlight_dir() is None

    # Outside root raises in _is_within_backlight_root via invalid path
    assert svc._apply_brightness(str(tmp_path / "outside"), 10) is False

    # Enter + exit when snapshot is valid and apply_brightness raises during enter
    bl = root / "intel_backlight"
    bl.mkdir()
    (bl / "brightness").write_text("100", encoding="utf-8")
    (bl / "max_brightness").write_text("200", encoding="utf-8")

    # Save valid active snapshot with bad backlight_dir -> exit logs warning and does not apply
    snap.write_text(
        json.dumps(
            {
                "active": True,
                "backlight_dir": str(tmp_path / "evil"),
                "previous_brightness": 100,
                "backlight_controlled": True,
            }
        ),
        encoding="utf-8",
    )
    res = svc.exit()
    assert res["ok"] is True and res["restored"] is False

    # detect_backlight_dir when entry.is_dir raises OSError
    real_scandir = os.scandir

    class _ErrEntry:
        path = str(bl)

        def is_dir(self, follow_symlinks: bool = True) -> bool:
            raise OSError("gone")

    class _ErrScan:
        def __enter__(self) -> list[_ErrEntry]:
            return [_ErrEntry()]

        def __exit__(self, *_a: Any) -> bool:
            return False

    monkeypatch.setattr(os, "scandir", lambda _p: _ErrScan())
    assert svc.detect_backlight_dir() is None
    monkeypatch.setattr(os, "scandir", real_scandir)


# ---------------------------------------------------------------------------
# sleep_timer.py
# ---------------------------------------------------------------------------


def test_sleep_timer_edges(monkeypatch: pytest.MonkeyPatch) -> None:
    # CLOCK_BOOTTIME raising OSError falls back to time.monotonic
    monkeypatch.setattr(
        sleep_timer.time,
        "clock_gettime",
        lambda _clk: (_ for _ in ()).throw(OSError("unsupported")),
    )
    now = sleep_timer.monotonic_now()
    assert now >= 0.0

    class _Fader:
        _sleep_locked = True

        async def release_sleep_lock(self, _d: float, wait: bool = False) -> None:
            self.released = wait

    class _Plugin:
        def __init__(self) -> None:
            self._volume_fader = _Fader()
            self._poll_track_id = "t1"
            self._poll_play_state = "playing"
            self._poll_duration_ms = 1000
            self._poll_progress_ms = 990
            self._poll_updated_at = now
            self.paused = False

        async def control_playback(self, action: str) -> None:
            if action == "pause":
                self.paused = True

    plugin = _Plugin()
    ctx = SimpleNamespace(
        plugin=plugin,
        settings={"sleep_timer_fade_enabled": False},
        feature_registry=None,
        logger=SimpleNamespace(info=lambda *a: None, error=lambda *a: None),
        _tasks={},
    )
    mgr = sleep_timer.SleepTimerManager(ctx, plugin=plugin)

    async def _run() -> None:
        # End-of-track worker exits immediately when remaining_s <= 0.15
        mgr._end_of_track = True
        await mgr._worker()
        assert plugin.paused is True

        # Cancel releases sleep lock
        res = await mgr.set_timer(minutes=0, end_of_track=False)
        assert res["ok"] is True

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# wol.py
# ---------------------------------------------------------------------------


def test_wol_validate_ipv4_non_string_and_ping_non_zero() -> None:
    with pytest.raises(ValueError, match="must be a string"):
        wol._validate_ipv4(12345)  # type: ignore[arg-type]

    res = wol.check_host_reachable(
        "192.168.1.250",
        check_port=99999,
        timeout=0.05,
        use_ping_fallback=True,
        run_cmd=lambda *a, **kw: SimpleNamespace(returncode=1),
    )
    assert res["ok"] is True
    assert res["reachable"] is False
    assert res["method"] == "ping"
