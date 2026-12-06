---
phase: 33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening
plan: 04
subsystem: audio
tags: [pipewire, dock, librespot, replaygain, equalizer, steamwebhelper]
requires:
  - phase: 33-01
    provides: TaskSupervisor and resilience primitives
provides:
  - Sink-loss auto-pause detection, paused reconnect binding, and audio_sink_event emission in DockAudioSwitcher
  - Hardened steamwebhelper/Chromium PipeWire deny-list (including node.name) and _is_valid_sink_name validation
  - SettingsV2-driven librespot --normalisation-gain-type ('track' default) and start_new_session=True process-group isolation
affects: [33-05, 33-06, audio-routing, pipewire]
tech-stack:
  added: []
  patterns:
    - Bounded exponential backoff watchdog for pactl subscribe
    - Deny-list-first PipeWire stream isolation for steamwebhelper and Chromium
key-files:
  created: []
  modified:
    - py_modules/features/dock.py
    - py_modules/domains/audio/engine.py
    - py_modules/domains/audio/lifecycle.py
    - tests/test_dock.py
    - tests/test_device_and_engine.py
    - tests/test_equalizer.py
key-decisions:
  - "DockAudioSwitcher tracks _known_sink_names separately from _last_sinks (list[dict]) to preserve settings_rpc compatibility while detecting sink connect/disconnect transitions."
  - "Sink-loss auto-pause runs before dock_auto_switch_enabled early return so auto_pause_on_sink_loss=True works even when auto-dock switching is disabled."
  - "librespot defaults to --normalisation-gain-type track (validated against track/album/auto) and launches with start_new_session=True."
requirements-completed: [AUDIO-01, AUDIO-02, PLAT-05]
duration: 7 min
completed: 2026-12-04T17:03:24Z
status: complete
commits: 3
plan_head_before: bf164702c015fce3c5e505ef0b9202ac56b034d5
plan_head_after: 4ce2f8b8a4a4103e2c88bd065f7002c0176d6fcc
actuals:
  tokens: 6715
  tasks: 3
  commits: 3
coverage:
  - deliverable: "Sink-loss auto-pause, paused reconnect binding, and pactl subscribe watchdog"
    human_judgment: false
    verification:
      - kind: unittest
        ref: "tests/test_dock.py#TestSinkLossAndWatchdog"
        status: pass
  - deliverable: "Hardened steamwebhelper/Chromium deny-list and sink-name validation"
    human_judgment: false
    verification:
      - kind: unittest
        ref: "tests/test_device_and_engine.py#EngineModuleTests"
        status: pass
  - deliverable: "SettingsV2 ReplayGain track default and EQ without PipeWire quantum overrides"
    human_judgment: false
    verification:
      - kind: unittest
        ref: "tests/test_equalizer.py#TestMainEqualizerIntegration"
        status: pass
---

# Phase 33 Plan 04: PipeWire & Audio Hardening Summary

**Hardened PipeWire hot-plug sink-loss auto-pause, paused reconnect binding, `steamwebhelper`/`Chromium` stream isolation, and `librespot` ReplayGain `"track"` default.**

## Performance

- **Duration:** 7 min
- **Started:** 2026-12-04T16:56:23Z
- **Completed:** 2026-12-04T17:03:24Z
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments

- Implemented sink-loss auto-pause (`auto_pause_on_sink_loss`, default `True`) and paused reconnect binding in `py_modules/features/dock.py` emitting `audio_sink_event` (`"Audio output disconnected — paused"` / `"Audio output connected ({sink_name}) — press Play to resume"`), plus bounded exponential backoff (`1s` to `30s`) on `pactl subscribe`.
- Audited and hardened `py_modules/domains/audio/engine.py` with `_is_denied_ui_stream` (denying `steamwebhelper` and `Chromium` across `application.name`, `application.process.binary`, and `node.name` before allowlist/PID matching) and `_is_valid_sink_name` (rejecting leading `-` and shell metacharacters, stripping `LD_LIBRARY_PATH` across all `pactl` calls).
- Updated `py_modules/domains/audio/lifecycle.py` to pass `--normalisation-gain-type` from `SettingsV2` (`"track"` default, validated against `track`/`album`/`auto`) and launch `librespot` with `start_new_session=True`; verified `EqualizerManager` reads `SettingsV2` without adding PipeWire quantum/latency overrides.

## Task Commits

1. **Task 1: Sink-loss auto-pause, paused reconnect binding, and pactl subscribe watchdog** - `ea7b885` (feat)
2. **Task 2: Audit and harden steamwebhelper/Chromium deny-list and sink-name validation** - `3cf6ca5` (fix)
3. **Task 3: Wire SettingsV2 ReplayGain ('track' default) and start_new_session in lifecycle.py** - `4ce2f8b` (feat)

## Files Created/Modified

- `py_modules/features/dock.py` — `_handle_sink_transitions`, `_is_plugin_playing`, `_resolve_current_active_sink`, bounded backoff `_monitor_loop`
- `py_modules/domains/audio/engine.py` — `_is_valid_sink_name`, `_is_denied_ui_stream`, `LD_LIBRARY_PATH` stripping in `_get_pactl_sinks` and `_set_pactl_sink_input`
- `py_modules/domains/audio/lifecycle.py` — `normalisation_gain_type` (`"track"` default) and `start_new_session=True`
- `tests/test_dock.py` — `TestSinkLossAndWatchdog` (4 tests)
- `tests/test_device_and_engine.py` — `steamwebhelper`/`Chromium` deny-list and sink-name validation tests (2 tests)
- `tests/test_equalizer.py` — `librespot` `--normalisation-gain-type track`, `start_new_session`, and no-quantum EQ config tests (2 tests)

## Decisions Made

- Kept `self._last_sinks: list[dict]` intact in `DockAudioSwitcher` for `settings_rpc.py` and `get_tv_hardware_context` compatibility, tracking `_known_sink_names: set[str] | None` separately.
- Executed `_handle_sink_transitions` before the `dock_auto_switch_enabled` early return in `evaluate_now` so sink-loss auto-pause works regardless of auto-dock switching.

## Deviations from Plan

None - plan executed exactly as written.

## Verification

- `py -m unittest discover -s tests -p test_dock.py` — 24 tests passed
- `py -m unittest discover -s tests -p test_device_and_engine.py` — 19 tests passed
- `py -m unittest discover -s tests -p test_equalizer.py` — 37 tests passed
- `py -m unittest discover -s tests -p test_crossfade.py` — 5 tests passed
- Full pre-commit suite after Task 3 (`4ce2f8b`): 924 tests passed

## Self-Check: PASSED

- All modified files exist and commits `ea7b885`, `3cf6ca5`, `4ce2f8b` are ancestors of `HEAD`.
