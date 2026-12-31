---
phase: 53-backend-silent-breakages-audio-pipewire-hardening
plan: 04
subsystem: audio-cutscene-supervision
tags: [cutscene, pipewire, parec, task-supervisor, librespot, mpris-proxy, asyncio]
requires:
  - 53-01
  - 53-02
provides:
  - Async multi-stream-safe CutsceneDetector with Corked filtering and process-group teardown
  - Live mid-game cutscene_auto_pause_enabled toggle without forced resume
  - TaskSupervisor registration for cutscene, librespot, and mpris-proxy subprocesses
  - Event-loop offloading for sync storage flush and DMI reads in playback controls
affects:
  - py_modules/features/cutscene.py
  - py_modules/core/settings_rpc_groups.py
  - py_modules/domains/playback/controls.py
  - py_modules/domains/audio/lifecycle.py
  - py_modules/integrations/mpris/worker_manager.py
tech-stack:
  added: []
  patterns:
    - asyncio.create_subprocess_exec(..., start_new_session=True) + terminate_process_tree()
    - register_supervised_process() / unregister_supervised_process() lifecycle pairing
    - _in_cutscene_action try/finally re-entrancy guard around self-triggered control_playback()
key-files:
  created: []
  modified:
    - py_modules/features/cutscene.py
    - py_modules/core/settings_rpc_groups.py
    - py_modules/domains/playback/controls.py
    - py_modules/domains/audio/lifecycle.py
    - py_modules/integrations/mpris/worker_manager.py
    - tests/unit/test_cutscene_detector.py
    - tests/unit/test_cutscene_coverage.py
key-decisions:
  - "Periodic re-query in CutsceneDetector._monitor_loop() every 10 PCM chunks (~1s) detects corked/disappeared streams and cleanly tears down parec to reselect the next active uncorked stream."
  - "Preserved CutsceneDetector._terminate_proc() using _send_group_signal() (os.killpg) for backward compatibility with direct sync test callers while async paths use terminate_process_tree(proc, timeout=0.05)."
  - "control_playback() calls notify_manual_playback_change() only when cutscene_detector._in_cutscene_action is False."
status: complete
plan_head_before: 623694d79a93ccea4c6692eefa7651b9accb8556
plan_head_after: 154ff33b
commits: 3
actuals:
  tasks: 3
  commits: 3
---

# Phase 53 Plan 04: CutsceneDetector Hardening, TaskSupervisor Registration & Controls Offloading Summary

Hardened `CutsceneDetector` for async multi-stream `Corked: yes/no` PipeWire playback with `os.killpg` teardown and `control_playback("pause"|"play")`, wired live mid-game toggling, registered `cutscene`/`librespot`/`mpris-proxy` with `TaskSupervisor`, and offloaded sync storage/DMI calls in `controls.py`.

## Tasks Completed

| Task | Name | Commit | Key Files |
|------|------|--------|-----------|
| 1 | Refactor CutsceneDetector for Corked filtering, async parec, os.killpg, and control_playback | `11f16600` | `py_modules/features/cutscene.py`, `tests/unit/test_cutscene_detector.py`, `tests/unit/test_cutscene_coverage.py` |
| 2 | Wire live mid-game cutscene toggle and offload sync calls in controls.py | `c9362f55` | `py_modules/core/settings_rpc_groups.py`, `py_modules/domains/playback/controls.py` |
| 3 | Register librespot and mpris-proxy with TaskSupervisor | `154ff33b` | `py_modules/domains/audio/lifecycle.py`, `py_modules/integrations/mpris/worker_manager.py` |

## Verification Results

- `python3 -m pytest tests/unit/test_supervisor.py tests/unit/test_task_supervisor.py tests/unit/test_cutscene_detector.py tests/unit/test_cutscene_coverage.py -x`: **41 passed in 8.98s**
- `python3 scripts/check_file_size.py`: **passed**
- `python3 scripts/check_import_layering.py`: **passed**
- `ruff check py_modules/features/cutscene.py py_modules/core/settings_rpc_groups.py py_modules/domains/playback/controls.py py_modules/domains/audio/lifecycle.py py_modules/integrations/mpris/worker_manager.py`: **All checks passed!**
- Pre-commit hooks (gitleaks + targeted pytest suites): passed on all 3 task commits (`11f16600`: 124 passed, `c9362f55`: 97 passed, `154ff33b`: 97 passed).

## Deviations from Plan

None - plan executed as written.

## Self-Check: PASSED

- All modified files exist and are committed on `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits`.
- All 3 task commits (`11f16600`, `c9362f55`, `154ff33b`) are present in git history.
- `STATE.md` and `ROADMAP.md` were not modified (left for orchestrator).
