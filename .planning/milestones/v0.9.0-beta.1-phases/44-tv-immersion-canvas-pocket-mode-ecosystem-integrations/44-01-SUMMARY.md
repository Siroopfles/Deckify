---
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
plan: 01
subsystem: backend-immersion
tags: [python, stdlib, cdp, spotify-canvas, oled, pocket-mode, backlight, unit-tests]

# Dependency graph
requires:
  - phase: 21-eco-mode-dynamic-theme
    provides: Eco-Mode status payload (`animations_suspended`, `status == "on_battery_active"`)
  - phase: 39-ui-ux-revamp-settings-overhaul-qam-polish
    provides: Unified CDP client (`evaluate_with_registry`), `atomic_write_json`, `_build_deck_command`
provides:
  - Pure-stdlib Spotify Canvas CDP lookup helper with strict `https://` allowlist, bounded LRU cache, and Eco-Mode suppression (`py_modules/integrations/cdp/canvas.py`)
  - Pure-stdlib OLED Pocket Mode backlight controller with atomic `0o600` pre-dim snapshot, startup crash recovery, symlink/path-traversal guard, `brightnessctl` fallback, and game/docked auto-activation block (`py_modules/features/pocket_mode.py`)
  - Offline unit tests for `ECO-02` and `ECO-03` (`tests/unit/test_cdp_canvas.py`, `tests/unit/test_pocket_mode.py`)
affects: [44-02, 44-03, 44-04, 44-05, 44-06, rpc-contracts, main-startup]

# Actuals (#2632)
actuals:
  tokens: 8590
  tasks: 2
  commits: 2
plan_head_before: f548670056d817e698c3461a288ace310466f36a
plan_head_after: 041b5967580125e131aeca8f566967b426a58d18

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Strict https:// Spotify CDN URL allowlist + json.dumps + regex track URI validation before CDP JS evaluation"
    - "Atomic 0o600 pre-dim snapshot written before modifying sysfs backlight, with realpath containment checks"

key-files:
  created:
    - py_modules/integrations/cdp/canvas.py
    - py_modules/features/pocket_mode.py
    - tests/unit/test_cdp_canvas.py
    - tests/unit/test_pocket_mode.py
  modified: []

key-decisions:
  - "Accepted base62 track IDs matching `^spotify:track:[A-Za-z0-9]{1,64}$` before `json.dumps` serialization into CDP JS to block injection while supporting both standard 22-char IDs and short test URIs."
  - "Enforced `os.path.realpath` containment checks on both `backlight_dir` and the target `brightness` file path inside `PocketModeService` so tampered snapshots or symlinks cannot write outside `backlight_root`."
  - "Preserved original `previous_brightness` on double-`enter()` calls and wrote the `0o600` atomic snapshot before invoking backlight dimming."

patterns-established:
  - "Opt-in CDP media lookup helpers default OFF, short-circuit when Eco-Mode is active, and reuse `evaluate_with_registry` / `steam_cdp` circuit breaker."
  - "Hardware backlight controllers degrade gracefully to software-only state (`backlight_controlled: False`) when neither sysfs nor `brightnessctl` is available."

requirements-completed:
  - ECO-02
  - ECO-03

# Coverage metadata (#1602)
coverage:
  - id: D1
    description: "Spotify Canvas CDP helper validates https:// Spotify CDN URLs, gates on opt-in flag and Eco-Mode, caches up to 64 entries in LRU, and falls back gracefully on CDP/circuit-breaker errors"
    requirement: ECO-02
    verification:
      - kind: unit
        ref: "tests/unit/test_cdp_canvas.py"
        status: pass
    human_judgment: false
  - id: D2
    description: "OLED Pocket Mode backlight service writes atomic 0o600 restore snapshot before dimming, restores on exit and crash recovery, blocks auto-activation when playing/docked, guards against symlink/path traversal, and falls back to brightnessctl via _build_deck_command without LD_LIBRARY_PATH"
    requirement: ECO-03
    verification:
      - kind: unit
        ref: "tests/unit/test_pocket_mode.py"
        status: pass
    human_judgment: false

# Metrics
duration: 5min
completed: 2026-12-14
status: complete
---

# Phase 44 Plan 01: Canvas CDP Helper & Pocket Mode Backlight Service Summary

**Pure-stdlib Spotify Canvas CDP resolver (`ECO-02`) with strict `https://` allowlist and Eco-Mode gating, plus crash-resilient OLED Pocket Mode backlight controller (`ECO-03`) with atomic `0o600` snapshots and symlink guards**

## Performance

- **Duration:** 5 min
- **Started:** 2026-12-14T11:52:17Z
- **Completed:** 2026-12-14T11:56:58Z
- **Tasks:** 2
- **Files modified:** 4 created, 0 modified

## Accomplishments
- Implemented `py_modules/integrations/cdp/canvas.py` reusing `evaluate_with_registry` (`steam_cdp` circuit breaker) and `SPOTIFY_CDP_PORT`:
  - Strict `validate_canvas_url()` requiring `https://`, no userinfo/control chars/whitespace, and allowlisted Spotify CDN hosts (`.scdn.co`, `.spotifycdn.com`).
  - Bounded `OrderedDict` LRU cache (`MAX_CANVAS_CACHE_ENTRIES = 64`) with `clear_canvas_cache()`.
  - Default-OFF opt-in gating (`enabled=False`) and Eco-Mode suppression (`animations_suspended` or `status == "on_battery_active"`).
  - Strict `spotify:track:[A-Za-z0-9]{1,64}` regex check and `json.dumps` serialization before CDP JS evaluation.
- Implemented `py_modules/features/pocket_mode.py` reusing `atomic_write_json` and `_build_deck_command`:
  - `detect_backlight_dir()` scanning `backlight_root` with `os.scandir` and `OSError` guards.
  - Atomic `0o600` pre-dim restore snapshot written before modifying backlight brightness, with idempotent `enter()` preserving original `previous_brightness`.
  - `exit()` and startup `restore_if_stale()` crash recovery, plus `os.path.realpath` containment checks rejecting tampered/symlinked paths.
  - `brightnessctl` fallback via `_build_deck_command` (`LD_LIBRARY_PATH` stripped, no `shell=True`) and safe software-only degradation (`backlight_controlled: False`).
  - Auto-activation refusal (`blocked_game_or_docked`) when `is_game_running=True` or `is_docked=True`.
- Added offline unit test suites `tests/unit/test_cdp_canvas.py` (9 tests) and `tests/unit/test_pocket_mode.py` (8 tests); full pre-commit pytest suite passed (`1134 passed, 6 skipped`).

## Task Commits

Each task was committed atomically:

1. **Task 1: Create Spotify Canvas CDP helper with URL validation and Eco-Mode gate (ECO-02)** - `36c78ba` (feat)
2. **Task 2: Create OLED Pocket Mode backlight service with atomic crash-safe restore snapshot (ECO-03)** - `041b596` (feat)

## Files Created/Modified
- `py_modules/integrations/cdp/canvas.py` - Spotify Canvas CDP lookup helper, URL validator, Eco-Mode gate, and bounded LRU cache.
- `tests/unit/test_cdp_canvas.py` - 9 unit tests covering URL validation, opt-in default OFF, Eco-Mode suppression, track URI validation, LRU cache, and circuit-breaker fallback.
- `py_modules/features/pocket_mode.py` - `PocketModeService` backlight controller, atomic `0o600` restore snapshot, crash recovery, symlink guard, and `brightnessctl` fallback.
- `tests/unit/test_pocket_mode.py` - 8 unit tests covering sysfs detection, atomic pre-dim ordering, double-enter idempotency, stale crash recovery, game/docked guard, symlink rejection, `brightnessctl` fallback, and software-only fallback.

## Decisions Made
- Used `^spotify:track:[A-Za-z0-9]{1,64}$` + `json.dumps` to validate and serialize track URIs safely before embedding into CDP JavaScript.
- Validated both `backlight_dir` and target `brightness` path with `os.path.realpath` + `os.path.commonpath` against `os.path.realpath(backlight_root)`.
- Updated `tests/unit/test_pocket_mode.py` to spy via `patch.object(pocket_mode, "_build_deck_command", ...)` instead of string-path patching so the assertion binds reliably under pytest module loading.

## Deviations from Plan

None - plan executed exactly as written. (Note: `.planning/ROADMAP.md` and `settings.json` were already dirty before this plan started and were left untouched.)

## Issues Encountered
- Initial run of `tests/unit/test_pocket_mode.py` failed on `spy_build.assert_called_once_with(...)` because `patch("py_modules.features.pocket_mode._build_deck_command", ...)` did not match the imported module reference during pytest collection; switching to `patch.object(pocket_mode, "_build_deck_command", ...)` resolved it cleanly (8/8 passed).

## User Setup Required
None - no external service configuration required.

## Known Stubs
None.

## Self-Check: PASSED
- Found: `py_modules/integrations/cdp/canvas.py`
- Found: `py_modules/features/pocket_mode.py`
- Found: `tests/unit/test_cdp_canvas.py`
- Found: `tests/unit/test_pocket_mode.py`
- Found commit: `36c78ba` (ancestor of HEAD)
- Found commit: `041b596` (ancestor of HEAD)

## Next Phase Readiness
- Both backend primitives (`canvas.py` and `pocket_mode.py`) are ready to be wired into `py_modules/contracts/rpc.py`, `main.py` (`restore_if_stale()` on startup), and frontend UI surfaces in subsequent Phase 44 plans.
- Pre-existing dirty files (`.planning/ROADMAP.md`, `.planning/STATE.md`, `.planning/state.json`, `settings.json`) were left untouched.

---
*Phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations*
*Completed: 2026-12-14*
