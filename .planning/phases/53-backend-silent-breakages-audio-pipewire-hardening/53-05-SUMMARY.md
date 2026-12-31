---
phase: 53-backend-silent-breakages-audio-pipewire-hardening
plan: 05
subsystem: audio-pipewire-hardening
tags: [equalizer, bluetooth, dock, supervisor, sqlite, pipewire]
requires:
  - 53-02
  - 53-03
provides:
  - Locked EqualizerManager.apply_preamp() preserving game > BT > global precedence
  - BT-preserving EqualizerManager.clear_preview()
  - TaskSupervisor registration for equalizer, kwin_wayland, and spotify_client
  - spotify_client start EQ sink routing with brief retry
  - BluetoothProfileManager RPC _active_prefix fix and error propagation
  - Unconditional DockAudioSwitcher watchdog restart for sink-loss auto-pause and BT profiles
  - Offloaded remaining direct synchronous storage.* calls in playlists_cleaner.py and polling.py
affects:
  - py_modules/features/equalizer.py
  - py_modules/domains/audio/spotify_client_lifecycle.py
  - py_modules/rpc/audio_mixin.py
  - py_modules/core/lifecycle_orchestrator.py
  - py_modules/domains/library/playlists_cleaner.py
  - py_modules/domains/playback/polling.py
tech-stack:
  added: []
  patterns:
    - async with self._lock serialization for pw-cli DSP mutations
    - register_supervised_process/unregister_supervised_process with start_new_session=True
    - asyncio.to_thread for SQLite calls in functions whose tests monkeypatch module _exec
key-files:
  created: []
  modified:
    - py_modules/features/equalizer.py
    - py_modules/rpc/audio_mixin.py
    - py_modules/core/lifecycle_orchestrator.py
    - py_modules/domains/audio/spotify_client_lifecycle.py
    - py_modules/domains/library/playlists_cleaner.py
    - py_modules/domains/playback/polling.py
    - tests/unit/test_equalizer_extra.py
    - tests/unit/test_bluetooth_profiles.py
    - tests/unit/test_dock_watchdog.py
decisions:
  - Used asyncio.to_thread for storage.* offloading in playlists_cleaner.py so existing unit tests monkeypatching pc._exec for Spotify HTTP simulation continue to work cleanly.
  - Removed the dock_auto_switch_enabled gate from _watchdog_tick in py_modules/core/lifecycle_orchestrator.py so DockAudioSwitcher monitor restarts unconditionally for sink-loss auto-pause and BT profile switching.
metrics:
  duration: ~9m
  completed: 2026-12-31
status: complete
actuals:
  tasks: 3
  commits: 3
  plan_head_before: 623694d79a93ccea4c6692eefa7651b9accb8556
  plan_head_after: 276a76bd889afad968e9b86265d4d458d9230f37
---

# Phase 53 Plan 05: Equalizer Locking, BT RPC Fixes, Watchdog & Offloading Summary

Hardened `EqualizerManager` locking and `game > BT > global` precedence, fixed `BluetoothProfileManager` RPCs and unconditional `DockAudioSwitcher` watchdog recovery, registered `equalizer`/`kwin_wayland`/`spotify_client` with `TaskSupervisor`, routed `spotify_client` into `deckify_eq_sink` on start, and offloaded remaining synchronous SQLite calls off the event loop.

## Tasks Completed

| Task | Name | Commit | Key Files |
| ---- | ---- | ------ | --------- |
| 1 | Add locked `EqualizerManager.apply_preamp()`, fix `clear_preview()` BT precedence, and register equalizer process | `8237b739` | `py_modules/features/equalizer.py`, `tests/unit/test_equalizer_extra.py` |
| 2 | Fix BT RPC `_active_prefix`, error propagation, `set_eq_preamp` delegation, and verify `DockAudioSwitcher` watchdog | `a01a7906` | `py_modules/rpc/audio_mixin.py`, `py_modules/core/lifecycle_orchestrator.py`, `tests/unit/test_bluetooth_profiles.py`, `tests/unit/test_dock_watchdog.py` |
| 3 | Register `kwin_wayland`/`spotify_client`, route `spotify_client` to EQ sink, and offload sync SQLite calls | `276a76bd` | `py_modules/domains/audio/spotify_client_lifecycle.py`, `py_modules/domains/library/playlists_cleaner.py`, `py_modules/domains/playback/polling.py` |

## Verification Results

- `python3 -m pytest tests/unit/test_equalizer.py tests/unit/test_equalizer_extra.py tests/unit/test_bluetooth_profiles.py tests/unit/test_dock_watchdog.py -x`: **56 passed in 6.40s**
- `python3 -m pytest tests/unit/test_core_storage_cleaner_cov.py tests/unit/test_domains_playlists_cleaner_cov.py tests/unit/test_playlist_cleaner.py -x`: **24 passed in 5.48s**
- `python3 scripts/check_file_size.py`: **passed**
- `python3 scripts/check_import_layering.py`: **passed**
- `ruff check` on all modified Python files: **All checks passed!**
- Pre-commit hooks (gitleaks, bandit, targeted pytest) passed on all 3 commits (`8237b739`: 103 passed, `a01a7906`: 110 passed, `276a76bd`: 97 passed).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Removed `dock_auto_switch_enabled` gate from `_watchdog_tick` in `lifecycle_orchestrator.py`**
- **Found during:** Task 2
- **Issue:** `py_modules/core/lifecycle_orchestrator.py:239` gated `DockAudioSwitcher` watchdog restarts on `dock_auto_switch_enabled=True`, which would leave sink-loss auto-pause and BT profile switching dead if the monitor died while auto-switch was disabled.
- **Fix:** Removed the `bool(plugin._settings.get("dock_auto_switch_enabled", False))` check so the watchdog always restarts a finished `_monitor_task`. Added `test_watchdog_restarts_dock_switcher_when_auto_switch_disabled` in `tests/unit/test_dock_watchdog.py`.
- **Files modified:** `py_modules/core/lifecycle_orchestrator.py`, `tests/unit/test_dock_watchdog.py`
- **Commit:** `a01a7906`

**2. [Rule 1 - Bug] Used `asyncio.to_thread` instead of `_exec` for `storage.*` in `playlists_cleaner.py`**
- **Found during:** Task 3
- **Issue:** `tests/unit/test_domains_playlists_cleaner_cov.py` monkeypatches `playlists_cleaner._exec` to simulate Spotify HTTP responses, so routing `storage.*` calls through `_exec` caused `test_clean_playlist_tracks_edge_cases_and_partial_trim` to fail with `KeyError: 'rate_limited'`.
- **Fix:** Switched all `storage.*` calls in `playlists_cleaner.py` to `await asyncio.to_thread(...)`, keeping them off the event loop without colliding with HTTP `_exec` monkeypatching.
- **Files modified:** `py_modules/domains/library/playlists_cleaner.py`
- **Commit:** `276a76bd`

### Notes
- `py_modules/rpc/library_mixin.py` already executes both `storage.list_local_tracks()` and `storage.upsert_local_tracks([row])` inside `def _refresh()` via `await _exec(_refresh)`, so no changes were needed there.
- `py_modules/features/dock.py` already runs `_handle_sink_transitions()` (sink-loss auto-pause and BT profile manager notification) before checking `dock_auto_switch_enabled` in `evaluate_now()`, so no changes were needed in `dock.py` itself.

## Self-Check: PASSED

- All 3 task commits exist on `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits`: `8237b739`, `a01a7906`, `276a76bd`.
- All verification tests, file-size check, import-layering check, and ruff passed.
