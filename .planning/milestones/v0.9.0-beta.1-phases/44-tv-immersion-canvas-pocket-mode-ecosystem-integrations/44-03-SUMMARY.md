---
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
plan: 03
subsystem: backend-installer
tags: [flatpak, spotify, subprocess, asyncio, eco-06, stdlib]

requires:
  - phase: core
    provides:
      - _build_deck_command() in py_modules/core/process.py for UID 1000 deck isolation and LD_LIBRARY_PATH stripping
      - SPOTIFY_FLATPAK_ID constant in py_modules/core/config.py
provides:
  - Pure-stdlib UID 1000 deck Flatpak detection, Flathub remote check, command builders, and progress parser
  - Single-flight, cancelable async FlatpakInstallerService with ~4 Hz progress throttling and post-install re-detection
  - Offline unit tests covering command building, detection, regex progress parsing, single-flight guard, cancel/kill fallback, and bounded errors
affects: [rpc-contracts, settings-playback-engine, onboarding-wizard]

actuals:
  tokens: 9208
  tasks: 2
  commits: 2
  plan_head_before: ac84b2d8bf9037113cb7daf93234fccd5b25469c
  plan_head_after: b25f4e842e291091d6363df371415b28c7b035e4

tech-stack:
  added: []
  patterns:
    - "Subprocess execution strictly via _build_deck_command() with LD_LIBRARY_PATH stripped and no sudo/shell=True"
    - "Throttled asyncio progress emission (~4 Hz) with immediate terminal state delivery"
    - "Terminate -> bounded wait (3.0s) -> kill cancellation lifecycle"

key-files:
  created:
    - py_modules/features/flatpak_installer.py
    - tests/unit/test_flatpak_installer.py
  modified: []

key-decisions:
  - "Kept flatpak_installer.py pure Python stdlib reusing SPOTIFY_FLATPAK_ID and _build_deck_command() directly."
  - "Used asyncio.run() inside standard pytest methods so async tests run natively without pytest-asyncio."
  - "Sanitized and truncated non-zero subprocess error lines to 240 chars with control characters collapsed."

patterns-established:
  - "Single-flight background installer service accepting injectable emit_fn, subprocess_exec, run_cmd, and clock for deterministic offline testing."

requirements-completed:
  - ECO-06

coverage:
  - id: D1
    description: "UID 1000 deck Flatpak command builders (install and official Flathub remote-add) stripping LD_LIBRARY_PATH with no sudo or shell=True"
    requirement: ECO-06
    verification:
      - kind: unit
        ref: "tests/unit/test_flatpak_installer.py::TestCommandBuilders"
        status: pass
    human_judgment: false
  - id: D2
    description: "Flatpak detection (--user then --system), Flathub remote check, and regex progress parser handling step, clamped percent, speed, and CR chunks"
    requirement: ECO-06
    verification:
      - kind: unit
        ref: "tests/unit/test_flatpak_installer.py::TestDetectionAndRemoteCheck"
        status: pass
      - kind: unit
        ref: "tests/unit/test_flatpak_installer.py::TestProgressParser"
        status: pass
    human_judgment: false
  - id: D3
    description: "Single-flight cancelable async FlatpakInstallerService with auto Flathub remote setup, ~4 Hz progress throttling, terminate-then-kill cancel, bounded error text, and exit-0 re-detection"
    requirement: ECO-06
    verification:
      - kind: unit
        ref: "tests/unit/test_flatpak_installer.py::TestFlatpakInstallerService"
        status: pass
    human_judgment: false

duration: 7min
completed: 2026-12-14
status: complete
---

# Phase 44 Plan 03: 1-Click Spotify Flatpak Installer Summary

**Pure-stdlib UID 1000 `deck` Spotify Flatpak (`com.spotify.Client`) installer service with `LD_LIBRARY_PATH` stripping, live regex progress parsing, ~4 Hz throttled events, terminate-then-kill cancellation, and automatic post-install re-detection.**

## Performance

- **Duration:** ~7 min
- **Started:** 2026-12-14T12:04:58Z
- **Completed:** 2026-12-14T12:12:00Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- Implemented `build_flatpak_install_cmd()` and `build_flathub_remote_add_cmd()` delegating directly to `_build_deck_command()` with fixed `SPOTIFY_FLATPAK_ID` (`com.spotify.Client`) and official Flathub remote URL (`https://dl.flathub.org/repo/flathub.flatpakrepo`).
- Implemented `detect_spotify_flatpak()` (user scope then system scope, graceful missing binary/timeout handling), `check_flathub_remote()`, and `parse_flatpak_progress_line()` (step, clamped `0..100` percent, transfer speed, `\r` chunk handling).
- Implemented `FlatpakInstallerService` with single-flight `start_install()` guard, automatic user Flathub remote registration when missing, incremental CR/LF stdout parsing, ~4 Hz progress emit throttling, immediate terminal emits, `cancel_install()` (`terminate()` -> 3.0s wait -> `kill()`), bounded error sanitization (`MAX_ERROR_LEN = 240`), and automatic `detect_spotify_flatpak()` re-check on exit code `0`.
- Added 26 offline unit tests in `tests/unit/test_flatpak_installer.py` (all passing; full pre-commit pytest suite passed 1210 tests, 6 skipped).

## Task Commits

Each task was committed atomically:

1. **Task 1: Create UID 1000 Flatpak detection, command builder, and progress parser (ECO-06)** - `973121f` (feat)
2. **Task 2: Implement cancelable async FlatpakInstallerService with throttled progress & auto re-check (ECO-06)** - `b25f4e8` (feat)

## Files Created/Modified
- `py_modules/features/flatpak_installer.py` - UID 1000 Flatpak command builders, detection, remote check, progress parser, and `FlatpakInstallerService`.
- `tests/unit/test_flatpak_installer.py` - Offline unit and async lifecycle tests (26 tests).

## Decisions Made
- Reused `SPOTIFY_FLATPAK_ID` from `py_modules/core/config.py` and `_build_deck_command` from `py_modules/core/process.py` directly with zero new dependencies.
- Structured async unit tests using `asyncio.run()` inside standard pytest methods since `pytest-asyncio` is not installed in the test environment.
- Added injectable `clock` and `cancel_timeout_sec` kwargs on `FlatpakInstallerService` for deterministic throttling and timeout-kill tests.

## Deviations from Plan

### Auto-fixed Issues

None - plan executed exactly as written. (Note: in unit tests, patched `py_modules.core.process.DECK_USER` to `"deck"` for root-mode command assertions because the local Termux environment defaults `DECK_USER` to `"system"`.)

## Issues Encountered
- Initial test run for root-mode `runuser -u deck` failed on Termux because `DECK_USER` defaulted to `"system"`; fixed by patching `py_modules.core.process.DECK_USER = "deck"` in the test.
- Initial `test_single_flight_rejects_concurrent_start` cancelled before the background task spawned the subprocess; fixed by awaiting a `started` `asyncio.Event` before calling `cancel_install()`.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- `py_modules/features/flatpak_installer.py` is ready to be wired into Decky RPC contracts, `Settings > Playback & Engine`, and the First-Run Onboarding Wizard in subsequent Phase 44 plans.

## Self-Check: PASSED

- `py_modules/features/flatpak_installer.py`: FOUND
- `tests/unit/test_flatpak_installer.py`: FOUND
- Commit `973121f`: FOUND
- Commit `b25f4e8`: FOUND
- Verification `python3 -m pytest tests/unit/test_flatpak_installer.py -x`: 26 passed, 0 failed

---
*Phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations*
*Completed: 2026-12-14*
