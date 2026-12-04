---
phase: 33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening
plan: 02
subsystem: resilience-lifecycle
tags: [asyncio, taskgroup, supervisor, process-tree, self-heal, watchdog, backoff]
requires:
  - phase: 31-architecture-decomposition-di-feature-registry
    provides: Core package layout (`py_modules/core/`)
provides:
  - `TaskSupervisor` (`asyncio.TaskGroup`-backed task & process-tree supervision)
  - `terminate_process_tree` (`SIGTERM -> wait -> SIGKILL` process-group teardown)
  - `spawn_deck_subprocess_env` (`LD_LIBRARY_PATH`-stripped Deck user env helper)
  - `is_pid_alive`, `cleanup_stale_runtime_files`, `quarantine_corrupt_json`, `compute_watchdog_backoff`
affects: [33-03, 33-04, 33-05, 33-06]
tech-stack:
  added: []
  patterns:
    - "`asyncio.TaskGroup` runner with per-task `Exception` quarantine and `CancelledError` pass-through"
    - "Process-group aware `SIGTERM -> wait -> SIGKILL` teardown checking `os.getpgid(pid) == pid`"
    - "Non-blocking startup self-heal quarantining corrupt JSON to `.corrupt.<ts>.bak`"
key-files:
  created:
    - py_modules/core/supervisor.py
    - tests/unit/test_task_supervisor.py
  modified:
    - py_modules/core/process.py
    - py_modules/core/resilience.py
    - tests/test_resilience.py
key-decisions:
  - "Quarantined task exceptions inside TaskSupervisor wrapper coroutines so a single task failure logs and restarts with bounded backoff without cancelling sibling tasks in asyncio.TaskGroup."
  - "Guarded os.killpg with os.getpgid(pid) == pid so terminate_process_tree never signals the parent Decky Loader / test runner process group."
  - "Used equal-jitter bounded exponential backoff in compute_watchdog_backoff(attempt, base_s=2.0, max_s=60.0)."
requirements-completed: [RESIL-04, RESIL-05]
status: complete
duration: 5 min
completed: 2026-12-04T16:45:00Z
commits: 2
plan_head_before: 773b7873b2d2766677c148ba824d85b0afda28e5
plan_head_after: 3a2fbd1ceed30fadf07db08c53afc8ff2afbb348
actuals:
  tokens: 25250
  tasks: 2
  commits: 2
coverage:
  - deliverable: "TaskSupervisor (asyncio.TaskGroup supervision, exception quarantine, and process-group teardown)"
    human_judgment: false
    verification:
      - kind: unit-test
        ref: "tests/unit/test_task_supervisor.py"
        status: pass
  - deliverable: "Non-blocking startup stale-file self-heal, corrupt JSON quarantine, and bounded watchdog backoff"
    human_judgment: false
    verification:
      - kind: unit-test
        ref: "tests/test_resilience.py#TestStartupSelfHealAndWatchdogBackoff"
        status: pass
---

# Phase 33 Plan 02: TaskSupervisor & Startup Self-Heal Summary

`TaskSupervisor` (`asyncio.TaskGroup`-backed task & process-tree supervision) and non-blocking startup/watchdog self-heal utilities implemented and verified with 908 passing Python tests.

## Performance

- **Duration:** 5 min
- **Started:** 2026-12-04T16:39:53Z
- **Completed:** 2026-12-04T16:45:00Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- Created `py_modules/core/supervisor.py` with `TaskSupervisor` (`start`, `spawn`, `cancel_task`, `register_process`, `unregister_process`, `shutdown`) and `terminate_process_tree` (`SIGTERM` -> wait -> `SIGKILL` with POSIX process-group safety).
- Exported `spawn_deck_subprocess_env` in `py_modules/core/process.py` (stripping `LD_LIBRARY_PATH` and normalizing Deck user environment variables) and reused it in `_build_deck_command`.
- Added `is_pid_alive`, `cleanup_stale_runtime_files`, `quarantine_corrupt_json`, and `compute_watchdog_backoff` to `py_modules/core/resilience.py`.
- Added 6 unit tests in `tests/unit/test_task_supervisor.py` and 3 unit tests in `tests/test_resilience.py` (`TestStartupSelfHealAndWatchdogBackoff`); all 25 targeted tests and the full 908-test pre-commit suite passed.

## Task Commits

1. **Task 1: Create TaskSupervisor (asyncio.TaskGroup + process-group teardown)** - `9bc9b08` (`feat(33-02): add TaskSupervisor with TaskGroup and process-group teardown`)
2. **Task 2: Add non-blocking startup stale-lockfile/cache self-heal and bounded-backoff watchdog helpers** - `3a2fbd1` (`feat(33-02): add startup stale-file self-heal and bounded watchdog backoff`)

## Files Created/Modified

- `py_modules/core/supervisor.py` - `TaskSupervisor` and `terminate_process_tree`
- `py_modules/core/process.py` - `spawn_deck_subprocess_env` helper reused by `_build_deck_command`
- `py_modules/core/resilience.py` - `is_pid_alive`, `cleanup_stale_runtime_files`, `quarantine_corrupt_json`, `compute_watchdog_backoff`
- `tests/unit/test_task_supervisor.py` - 6 unit tests for TaskGroup supervision, `CancelledError`, process-tree cleanup, and `LD_LIBRARY_PATH` stripping
- `tests/test_resilience.py` - 3 unit tests in `TestStartupSelfHealAndWatchdogBackoff`

## Decisions Made

- Quarantined task exceptions inside `TaskSupervisor._quarantined_runner` so a single failing task logs and restarts with bounded backoff without cancelling sibling tasks in `asyncio.TaskGroup`.
- Guarded `os.killpg` with `os.getpgid(pid) == pid` so `terminate_process_tree` never signals the parent Decky Loader or test runner process group.
- Used equal-jitter bounded exponential backoff (`[cap/2, cap]`) in `compute_watchdog_backoff`.

## Deviations from Plan

None - plan executed exactly as written.

## Known Stubs

None.

## Issues Encountered

None.

## Next Phase Readiness

Ready for `33-03-PLAN.md` and Wave 2 integration into `main.py` and audio/playback loops.

## Self-Check: PASSED
- `py_modules/core/supervisor.py`: FOUND
- `py_modules/core/process.py`: FOUND
- `py_modules/core/resilience.py`: FOUND
- `tests/unit/test_task_supervisor.py`: FOUND
- `tests/test_resilience.py`: FOUND
- Commit `9bc9b08`: FOUND
- Commit `3a2fbd1`: FOUND
