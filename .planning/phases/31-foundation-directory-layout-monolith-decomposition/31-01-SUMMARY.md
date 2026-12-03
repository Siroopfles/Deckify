---
phase: 31-foundation-directory-layout-monolith-decomposition
plan: 01
subsystem: infra
tags: [architecture, dependency-injection, feature-registry, kill-switches, python]

# Dependency graph
requires: []
provides:
  - Target domain directory layout (`py_modules/{contracts,core,domains,integrations,features}/`, `src/{contracts,core,app,features,shared}/`, `contracts/`, `tests/{unit,contract,integration,e2e}/`)
  - "`AppContext` DI dataclass in `py_modules/core/app_context.py`"
  - "`FeatureRegistry` with 12 optional subsystem kill-switches, live `start()`/`stop()`, and session quarantine"
  - "`SleepTimerManager` end-to-end tracer wired via `FeatureRegistry` in `main.py`"
  - Transitional module-alias shims at `py_modules/common.py` and `py_modules/resilience.py`
affects:
  - 31-02
  - 31-03
  - 31-04
  - 31-05
  - 31-06
  - phase-32-contracts

# Actuals
actuals:
  tokens: 50839
  tasks: 2
  commits: 2
commits: 2
plan_head_before: 6c6c43f61d8473eb3abbaa6b0f2e1edcea9f89ee
plan_head_after: 780dd84e2382212cbf0a77819f7f1a23b610920b

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "AppContext explicit dataclass DI passed from Plugin._init_app_context"
    - "FeatureRegistry fail-open try/except boundary with per-session quarantine"
    - "sys.modules[__name__] module-alias shims for backwards-compatible unittest.mock.patch targets"

key-files:
  created:
    - py_modules/contracts/__init__.py
    - py_modules/contracts/features.py
    - py_modules/core/__init__.py
    - py_modules/core/app_context.py
    - py_modules/core/feature_registry.py
    - py_modules/core/decky_shim.py
    - py_modules/core/config.py
    - py_modules/core/process.py
    - py_modules/core/resilience.py
    - py_modules/domains/__init__.py
    - py_modules/integrations/__init__.py
    - py_modules/features/__init__.py
    - py_modules/features/sleep_timer.py
    - contracts/README.md
    - tests/unit/test_app_context.py
    - tests/unit/test_feature_registry.py
    - tests/unit/test_architecture_layout.py
  modified:
    - py_modules/common.py
    - py_modules/resilience.py
    - main.py

key-decisions:
  - "Preserved legacy patch.object(main, '_exec') and patch.object(main, '_save_settings') test hooks directly via sys.modules.get('main') in core/process.py and core/config.py without _MAIN_MODULE or _get_main_attr."
  - "Initialized AppContext, FeatureRegistry, and SleepTimerManager lazily via Plugin._init_app_context() so tests instantiating Plugin() without calling _main() can still exercise sleep_timer and feature_registry RPCs."

patterns-established:
  - "AppContext DI: Pass explicit AppContext(settings, save_settings, exec_fn, logger, emit, feature_registry, services) instead of global module lookups."
  - "FeatureRegistry Kill-Switches: Validate feature_id against OPTIONAL_FEATURE_IDS, persist to settings['feature_kill_switches'], toggle live via start()/stop(), and quarantine crashing modules per session."

requirements-completed:
  - ARCH-01
  - ARCH-02
  - ARCH-03

coverage:
  - id: D1
    description: "Target domain directory layout created across py_modules/, src/, contracts/, and tests/ with root entrypoints intact and zero bin/py_modules shadowing."
    requirement: "ARCH-01"
    verification:
      - kind: unit
        ref: "tests/unit/test_architecture_layout.py#TestArchitectureLayout"
        status: pass
    human_judgment: false
  - id: D2
    description: "AppContext DI container replaces common._MAIN_MODULE and common._get_main_attr across core/config, core/process, core/resilience, and main.py."
    requirement: "ARCH-02"
    verification:
      - kind: unit
        ref: "tests/unit/test_app_context.py#TestAppContext"
        status: pass
    human_judgment: false
  - id: D3
    description: "FeatureRegistry registers all 12 optional subsystems, persists feature_kill_switches, toggles live via start()/stop(), quarantines crashing modules, and wires sleep_timer end-to-end."
    requirement: "ARCH-03"
    verification:
      - kind: unit
        ref: "tests/unit/test_feature_registry.py#TestFeatureRegistry"
        status: pass
    human_judgment: false

# Metrics
duration: 12min
completed: 2026-12-03
status: complete
---

# Phase 31 Plan 01: Foundation Directory Layout, AppContext DI & FeatureRegistry Summary

**Domain directory skeleton, `AppContext` dependency injection, `FeatureRegistry` with 12 runtime kill-switches + session quarantine, and `SleepTimerManager` tracer wired end-to-end in `main.py`**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-03T17:16:11Z
- **Completed:** 2026-12-03T17:28:00Z
- **Tasks:** 2
- **Files modified:** 28

## Accomplishments
- Created the target domain directory layout: `py_modules/{contracts,core,domains,integrations,features}/`, `src/{contracts,core,app,features,shared}/`, `contracts/README.md`, and `tests/{unit,contract,integration,e2e}/`.
- Extracted `py_modules/core/` (`decky_shim.py`, `process.py`, `config.py`, `resilience.py`, `app_context.py`, `feature_registry.py`), replacing `common._MAIN_MODULE` and `common._get_main_attr` while preserving legacy module-alias shims at `py_modules/common.py` and `py_modules/resilience.py`.
- Implemented `FeatureRegistry` covering all 12 `OPTIONAL_FEATURE_IDS` with `sanitize_feature_kill_switches`, live `start()`/`stop()` toggling without plugin reload, and fail-open per-session quarantine (`run_guarded`, `run_guarded_async`, `feature_quarantined` event).
- Extracted `SleepTimerManager` to `py_modules/features/sleep_timer.py` and wired `AppContext`, `FeatureRegistry`, `get_feature_statuses`, and `set_feature_enabled` into `main.py`.
- Added Wave 0/1 unit tests (`tests/unit/test_app_context.py`, `tests/unit/test_feature_registry.py`, `tests/unit/test_architecture_layout.py`) with all 857 Python tests and all Vitest/tsc/Rollup checks passing.

## Task Commits

Each task was committed atomically:

1. **Task 1: Create domain directory layout, AppContext DI, FeatureRegistry, and sleep_timer end-to-end tracer** - `097f90d` (feat)
2. **Task 2: Add Wave 0/1 unit tests for AppContext DI, FeatureRegistry kill-switches/quarantine, and ARCH-01 layout** - `780dd84` (test)

## Files Created/Modified
- `py_modules/contracts/features.py` - `OPTIONAL_FEATURE_IDS` (12 IDs), `FEATURE_LABELS`, and `FeatureStatus` dataclass
- `py_modules/core/app_context.py` - Explicit `AppContext` DI container
- `py_modules/core/feature_registry.py` - `FeatureRegistry` runtime kill-switches and fail-open session quarantine
- `py_modules/core/decky_shim.py` - Fallback `decky` shim, `LD_LIBRARY_PATH` stripping, and dynamic user/UID resolution
- `py_modules/core/config.py` - Settings constants, `DEFAULT_SETTINGS` with `feature_kill_switches`, `sanitize_feature_kill_switches`, `_load_settings`, `_save_settings_impl`, and disk guardrails
- `py_modules/core/process.py` - `_exec_impl`, `_exec`, and `_build_deck_command`
- `py_modules/core/resilience.py` - Moved resilience module using `AppContext` instead of `common._get_main_attr`
- `py_modules/features/sleep_timer.py` - `SleepTimerManager` wired to `FeatureRegistry`
- `py_modules/common.py`, `py_modules/resilience.py` - Transitional `sys.modules[__name__]` module-alias shims
- `main.py` - `AppContext` + `FeatureRegistry` + `SleepTimerManager` wiring and `get_feature_statuses` / `set_feature_enabled` RPCs
- `tests/unit/test_app_context.py`, `tests/unit/test_feature_registry.py`, `tests/unit/test_architecture_layout.py` - Wave 0/1 unit tests

## Decisions Made
- Preserved backwards compatibility for unmigrated tests that `patch.object(main, "_exec")` or `patch.object(main, "_save_settings")` via `sys.modules.get("main")` in `core/process.py` and `core/config.py` without reintroducing `_MAIN_MODULE` or `_get_main_attr`.
- Initialized `AppContext` and `FeatureRegistry` in `Plugin._init_app_context()` (called from both `__init__` and `_main`) so RPC methods work even in unit tests that do not await `_main()`.

## Deviations from Plan

None - plan executed as specified.

## Issues Encountered
- Initial Task 1 pre-commit run surfaced 89 failures/14 errors in existing tests that patch `main._exec` and `main._save_settings` directly. Resolved by checking `sys.modules.get("main")` in `py_modules/core/process.py` and `py_modules/core/config.py` without `_MAIN_MODULE`/`_get_main_attr`, restoring 100% pass rate (846/846 existing + 11 new = 857/857).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Foundation layout, `AppContext` DI, and `FeatureRegistry` tracer are verified and green.
- Ready for Wave 2 monolith decomposition (`31-02`, `31-03`, `31-04`).

## Self-Check: PASSED
- Created files verified on disk (`py_modules/core/app_context.py`, `py_modules/core/feature_registry.py`, `py_modules/contracts/features.py`, `py_modules/features/sleep_timer.py`, `tests/unit/test_app_context.py`, `tests/unit/test_feature_registry.py`, `tests/unit/test_architecture_layout.py`).
- Commits `097f90d` and `780dd84` verified in git history.

---
*Phase: 31-foundation-directory-layout-monolith-decomposition*
*Completed: 2026-12-03*
