---
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
plan: 01
subsystem: audio-dsp
tags: [pipewire, parec, fft, spectrum-visualizer, tv-mode, dock, steam-machine]
dependency_graph:
  requires: []
  provides:
    - SpectrumAnalyzer (py_modules/spectrum.py)
    - compute_16_bands pure-Python 1024-pt FFT
    - get_tv_hardware_context & DisplayPort classify_sink (py_modules/dock.py)
    - tv_* DEFAULT_SETTINGS & Plugin.set_tv_mode_active / get_tv_context RPCs
  affects:
    - main.py
    - py_modules/dock.py
    - py_modules/common.py
    - py_modules/eco.py
tech_stack:
  added: []
  patterns:
    - Pure-Python stdlib 1024-pt radix-2 Cooley-Tukey FFT (zero C-extensions)
    - Strict sink-input isolation via resolve_spotify_sink_input_ids()
    - Deterministic <100ms subprocess teardown (SIGTERM 50ms + SIGKILL 40ms)
key_files:
  created:
    - py_modules/spectrum.py
    - tests/test_spectrum.py
  modified:
    - py_modules/dock.py
    - py_modules/common.py
    - py_modules/eco.py
    - main.py
decisions:
  - Implemented _get_pactl_sink_inputs_stdout() locally in py_modules/spectrum.py as an async LD_LIBRARY_PATH-stripped helper feeding resolve_spotify_sink_input_ids()
  - Cached _last_sinks on DockAudioSwitcher and _host_hardware_label on Plugin so get_status() builds tv_context synchronously without blocking on pactl
  - Wired PowerGovernor._animations_suspended transitions in py_modules/eco.py directly to _spectrum_analyzer.evaluate_state() for immediate <100ms Eco-Mode teardown
metrics:
  duration: ~6min
  completed_date: 2026-12-01
  tasks: 2
  files: 6
  commits: 2
requirements-completed: [TV-01, TV-02]
---

# Phase 29 Plan 01: Backend PipeWire 16-Band Spectrum Analyzer & TV Hardware Context Summary

Pure-Python 1024-point radix-2 FFT PipeWire spectrum analyzer (`parec --monitor-stream=<id>` at 15 Hz with `<100ms` teardown) and unified Steam Deck dock + SteamOS Steam Machine TV hardware context detection.

## Tasks Completed

| Task | Name | Commit | Key Files |
| ---- | ---- | ------ | --------- |
| 1 | End-to-end 16-band PipeWire spectrum analyzer & Wave 0 unit tests | `cfdc8ab` | `py_modules/spectrum.py`, `tests/test_spectrum.py` |
| 2 | Wire Dock/Steam Machine TV context, DEFAULT_SETTINGS, and main.py RPCs & lifecycle | `d411e19` | `py_modules/dock.py`, `py_modules/common.py`, `py_modules/eco.py`, `main.py`, `tests/test_spectrum.py` |

## Verification Results

- `py -3 -m py_compile py_modules/common.py py_modules/dock.py py_modules/spectrum.py py_modules/eco.py main.py` -> passed
- `PYTHONPATH=tests py -3 -m unittest tests.test_spectrum tests.test_dock tests.test_eco -q` -> 49 tests ran, all passed
- Pre-commit full Python suite (`py -3 -m unittest discover -s tests -p "test_*.py"`) -> 833 tests ran, all passed

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added async `_get_pactl_sink_inputs_stdout()` in `py_modules/spectrum.py`**
- **Found during:** Task 1
- **Issue:** `py_modules/engine.py` did not export a standalone `_get_pactl_sink_inputs_stdout()` helper (it ran `pactl list sink-inputs` inline).
- **Fix:** Added `async def _get_pactl_sink_inputs_stdout()` in `py_modules/spectrum.py` using `_build_deck_command` with `LD_LIBRARY_PATH` stripped and passed its stdout to `resolve_spotify_sink_input_ids()`.
- **Files modified:** `py_modules/spectrum.py`
- **Commit:** `cfdc8ab`

**2. [Rule 2 - Missing Critical Functionality] Wired `PowerGovernor._animations_suspended` transition hook in `py_modules/eco.py`**
- **Found during:** Task 2
- **Issue:** `PowerGovernor.evaluate_now()` updated `_animations_suspended` internally without notifying `Plugin._spectrum_analyzer`.
- **Fix:** Added transition check in `PowerGovernor.evaluate_now()` to await `plugin._spectrum_analyzer.evaluate_state()` whenever `_animations_suspended` changes.
- **Files modified:** `py_modules/eco.py`
- **Commit:** `d411e19`

## Self-Check: PASSED

- `py_modules/spectrum.py`: FOUND
- `tests/test_spectrum.py`: FOUND
- `cfdc8ab`: FOUND in git history
- `d411e19`: FOUND in git history
