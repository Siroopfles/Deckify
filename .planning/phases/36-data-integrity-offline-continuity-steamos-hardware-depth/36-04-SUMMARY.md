---
phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
plan: 04
subsystem: steamos-platform
tags: [steamos, mode-detection, soundtrack, hysteresis, vdf-parser, non-steam]

# Dependency graph
requires:
  - phase: 31-35
    provides: Decomposed steam integration and soundtrack feature modules
provides:
  - Pure-stdlib SteamOS runtime mode detector (gamepadui / desktop / headless)
  - Symmetric launch/exit hysteresis in SoundtrackManager
  - mtime-invalidated shortcuts.vdf cache, unsigned 32-bit AppID normalization, and title/exe fallback in vdf_parser.py
affects: [phase-36-tv-split-view, phase-36-chords, phase-36-verification]

actuals:
  tokens: 0
  tasks: 3
  commits: 0

tech-stack:
  added: []
  patterns:
    - "Pure-stdlib sysfs DRM connector probing with O_NOFOLLOW and context-managed os.scandir"
    - "Symmetric launch/exit hysteresis separating _pending_launch_app_id from _active_game_app_id"
    - "shortcuts.vdf st_mtime_ns cache invalidation and unsigned 32-bit AppID normalization"

key-files:
  created:
    - py_modules/integrations/steam/mode.py
    - tests/unit/test_steamos_mode.py
  modified:
    - py_modules/features/soundtrack.py
    - tests/test_soundtrack.py
    - py_modules/integrations/steam/vdf_parser.py
    - tests/test_vdf_parser.py

key-decisions:
  - "Defer committing _active_game_app_id in SoundtrackManager until _delayed_launch completes its debounce sleep so rapid launch->exit transitions produce zero playback/EQ mutations"
  - "Track shortcuts.vdf nanosecond mtime per path in vdf_parser._games_cache and skip symlinks with bounded 8 MiB reads"

patterns-established:
  - "SteamOSModeDetector.get_adaptation() keeps audio_daemon_active=True across gamepadui, desktop, and headless modes"

requirements-completed:
  - PLAT-01
  - PLAT-03

coverage:
  - id: D1
    description: "Pure-stdlib SteamOS mode detector classifying gamepadui, desktop, and headless with audio_daemon_active=True"
    requirement: PLAT-01
    verification:
      - kind: unit
        ref: "tests/unit/test_steamos_mode.py"
        status: unknown
    human_judgment: true
    rationale: "Subagent shell execution blocked (fork/exec /root/.local/bin/agy: operation not permitted); orchestrator must run unit tests"
  - id: D2
    description: "Symmetric launch/exit hysteresis in SoundtrackManager preventing Proton/launcher flapping"
    requirement: PLAT-03
    verification:
      - kind: unit
        ref: "tests/test_soundtrack.py#TestSymmetricHysteresis"
        status: unknown
    human_judgment: true
    rationale: "Subagent shell execution blocked (fork/exec /root/.local/bin/agy: operation not permitted); orchestrator must run unit tests"
  - id: D3
    description: "vdf_parser.py mtime-aware shortcuts.vdf reload, unsigned 32-bit AppID normalization, and title/exe fallback"
    requirement: PLAT-03
    verification:
      - kind: unit
        ref: "tests/test_vdf_parser.py#TestNonSteamHardening"
        status: unknown
    human_judgment: true
    rationale: "Subagent shell execution blocked (fork/exec /root/.local/bin/agy: operation not permitted); orchestrator must run unit tests"

duration: 10min
completed: 2026-12-07
status: complete
---

# Phase 36 Plan 04: SteamOS Mode Detection & Soundtrack/VDF Hardening Summary

**Implemented pure-stdlib SteamOS mode detection (`gamepadui`/`desktop`/`headless`), symmetric launch/exit hysteresis in `SoundtrackManager`, and `mtime`-invalidated `shortcuts.vdf` reloading with unsigned 32-bit AppID normalization and title/exe fallback.**

## Performance

- **Duration:** ~10 min
- **Tasks:** 3
- **Files modified:** 6 (2 created, 4 modified)

## Accomplishments
- Created `py_modules/integrations/steam/mode.py` with `detect_steamos_mode()`, `get_mode_adaptation()`, `probe_drm_connected()`, `SteamOSModeSnapshot`, and `SteamOSModeDetector` using pure-stdlib `os.scandir` (`with`-scoped) and `O_NOFOLLOW` sysfs reads.
- Updated `SoundtrackManager.handle_app_lifecycle` and `_delayed_launch` in `py_modules/features/soundtrack.py` to track `_pending_launch_app_id` separately, defer `_active_game_app_id` assignment until launch confirmation completes, cancel unconfirmed launches cleanly on rapid exit without scheduling `_delayed_exit`, and preserve active soundtracks on rapid exit-then-relaunch.
- Hardened `py_modules/integrations/steam/vdf_parser.py` with bounded `shortcuts.vdf` reads (`_MAX_VDF_BYTES`), `st_mtime_ns` cache invalidation in `get_installed_games()`, `normalize_appid()` (`& 0xFFFFFFFF`), `normalize_game_token()`, and `match_non_steam_game()` title/exe fallback.
- Added unit tests in `tests/unit/test_steamos_mode.py`, `tests/test_soundtrack.py` (`TestSymmetricHysteresis`), and `tests/test_vdf_parser.py` (`TestNonSteamHardening`).

## Task Commits

Changes are left unstaged in the working tree because shell execution (`run_command`) failed in this subagent sandbox (`fork/exec /root/.local/bin/agy: operation not permitted`). The orchestrator should run the unit tests and commit the changes.

## Files Created/Modified
- `py_modules/integrations/steam/mode.py` - Pure-stdlib SteamOS mode detector and adaptation flags
- `tests/unit/test_steamos_mode.py` - Unit tests for `gamepadui`, `desktop`, `headless`, and symlink safety
- `py_modules/features/soundtrack.py` - Symmetric launch/exit hysteresis in `SoundtrackManager`
- `tests/test_soundtrack.py` - Added `TestSymmetricHysteresis` test cases
- `py_modules/integrations/steam/vdf_parser.py` - `mtime` cache invalidation, `normalize_appid`, `normalize_game_token`, and `match_non_steam_game`
- `tests/test_vdf_parser.py` - Added `TestNonSteamHardening` test cases

## Decisions Made
- Separated `_pending_launch_app_id` from `_active_game_app_id` in `SoundtrackManager` so an unconfirmed launch cancelled within the debounce window never triggers `_delayed_exit` or EQ/fader side effects.
- Used `os.lstat` nanosecond mtime tracking (`st_mtime_ns`) and `O_NOFOLLOW` bounded reads for `shortcuts.vdf` to satisfy `T-36-06` and immediate reload on modification.

## Deviations from Plan

None - code and test changes executed as written.

## Issues Encountered
- `run_command` failed with `fork/exec /root/.local/bin/agy: operation not permitted` in this subagent environment, so unit tests (`tests/unit/test_steamos_mode.py`, `tests/test_soundtrack.py`, `tests/test_vdf_parser.py`) and git commits could not be executed by the subagent and remain for the orchestrator to run.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Orchestrator should run `py -m unittest tests/unit/test_steamos_mode.py tests/test_soundtrack.py tests/test_vdf_parser.py -q` (or `python3 -m unittest ...`), verify all tests pass, and commit the changes.

---
*Phase: 36-data-integrity-offline-continuity-steamos-hardware-depth*
*Completed: 2026-12-07*
