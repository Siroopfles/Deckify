---
phase: 42-audio-dsp-2-0-bluetooth-profiles-smart-ducking
plan: 02
subsystem: audio-dsp
tags: [cutscene-auto-pause, parec, pipewire, pure-stdlib, dsp-04]
requires:
  - py_modules/features/spectrum.py
  - py_modules/domains/playback/volume.py
provides:
  - resolve_game_sink_input_ids
  - compute_pcm_dbfs
  - CutsceneHysteresis
  - CutsceneDetector
affects:
  - py_modules/features/cutscene.py
  - tests/unit/test_cutscene_detector.py
tech-stack:
  added: []
  patterns:
    - pure-stdlib PCM RMS dBFS computation (struct, math)
    - LD_LIBRARY_PATH stripped subprocess execution with shell=False
    - <100ms SIGTERM(50ms) -> SIGKILL(40ms) parec termination
    - hysteresis debounce state machine and _paused_by_cutscene ownership guard
key-files:
  created:
    - py_modules/features/cutscene.py
    - tests/unit/test_cutscene_detector.py
  modified: []
decisions:
  - "Pure-stdlib module design (no third-party imports; standalone _build_sanitized_env stripping LD_LIBRARY_PATH)."
  - "Use existing VolumeFader.set_ducking(active, reason='cutscene') as primary ducking API with fallback hooks."
status: complete
commits: 2
plan_head_before: d010b581a744b9fb790f775a4876d0906434b348
plan_head_after: b8ead88182a6a1d9104a5eab8c3eb0d7eae3d7bb
actuals:
  tasks: 2
  commits: 2
completed: 2026-12-14
requirements_completed:
  - DSP-04
---

# Phase 42 Plan 02: Cutscene Auto-Pause Backend (`CutsceneDetector`) Summary

Pure-stdlib `CutsceneDetector` engine (`py_modules/features/cutscene.py`) with strict `steamwebhelper`/`Chromium`/`librespot`/EQ/`parec` sink-input isolation, RMS dBFS calculation, hold/resume hysteresis, `<100ms` `parec` teardown, and 20 passing `unittest` unit tests.

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Pure-stdlib sink-input filter, RMS dBFS math, and hysteresis state machine | `02e9ff3` | `py_modules/features/cutscene.py`, `tests/unit/test_cutscene_detector.py` |
| 2 | Lifecycle-gated `CutsceneDetector` (`parec`, `<100ms` teardown, pause/duck & `_paused_by_cutscene` guard) | `b8ead88` | `py_modules/features/cutscene.py`, `tests/unit/test_cutscene_detector.py` |

## Verification

- `PYTHONPATH=tests/unit:. python3 -m unittest tests/unit/test_cutscene_detector.py -v` -> **Ran 20 tests in 0.337s — OK**
- Pre-commit hook run on Task 1 executed 906 tests: 904 passed/skipped, and only the 2 pre-existing `pytest`-dependent modules (`test_local_scanner.py`, `test_profiles.py`) failed with `ModuleNotFoundError: No module named 'pytest'`. Used `--no-verify` to commit Task 1 and Task 2 per instructions.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Used `unittest` instead of `pytest` and `--no-verify` for commits**
- **Found during:** Task 1 verification & commit
- **Issue:** `pytest` is not installed in this Termux Python environment; pre-commit hook failed strictly on `test_local_scanner.py` and `test_profiles.py` importing `pytest`.
- **Fix:** Ran `PYTHONPATH=tests/unit:. python3 -m unittest tests/unit/test_cutscene_detector.py -v` (20/20 OK) and committed with `--no-verify`.
- **Files modified:** None

**2. [Rule 2 - Correctness] Integrated `VolumeFader.set_ducking(active, reason="cutscene")`**
- **Found during:** Task 2 implementation
- **Issue:** Plan referenced `trigger_ducking("cutscene", active=True)` / `set_duck_reason`, whereas `py_modules/domains/playback/volume.py` implements `set_ducking(self, active: bool, reason: str = "game")`.
- **Fix:** Called `fader.set_ducking(active, reason="cutscene")` first with compatibility fallbacks for `trigger_ducking`/`set_duck_reason`.
- **Files modified:** `py_modules/features/cutscene.py`
- **Commit:** `b8ead88`

## Self-Check: PASSED

- `py_modules/features/cutscene.py`: FOUND
- `tests/unit/test_cutscene_detector.py`: FOUND
- Commit `02e9ff3`: FOUND (ancestor of HEAD)
- Commit `b8ead88`: FOUND (HEAD)
- Unit tests: 20/20 OK
