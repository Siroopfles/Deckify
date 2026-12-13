---
phase: 32-contracts-playback-fsm-settings-schema-unified-storage
plan: 02
subsystem: infra
tags: [atomic-io, fsync, quarantine, deprecation, stdlib, python]

# Dependency graph
requires:
  - phase: 31-foundation-directory-layout-monolith-decomposition
    provides: py_modules/core/ layout and AppContext dependency injection pattern
provides:
  - Crash-safe atomic_write_bytes, atomic_write_json, and quarantine_corrupt_file in py_modules/core/atomic_io.py
  - Thread-safe deduplicated DeprecationRegistry and DeprecationWarningEntry in py_modules/core/deprecation.py
affects: [32-04-settings-v2, 32-05-storage-service, 32-06-wiring]

actuals:
  tokens: 3971
  tasks: 2
  commits: 2

commits: 2
plan_head_before: b26558068422782295c6c2626eb0b2bd25f61b8c
plan_head_after: 4ccd1d01cd763f83ee124c6e72a4361ddb6e0c47

tech-stack:
  added: []
  patterns:
    - "NamedTemporaryFile(dir=parent, delete=False) + flush + os.fsync + chmod 0o600 + os.replace atomic persistence"
    - "Thread-safe (category, key) deduplicated DeprecationRegistry with resilient logger invocation"

key-files:
  created:
    - py_modules/core/atomic_io.py
    - py_modules/core/deprecation.py
    - tests/unit/test_atomic_io.py
    - tests/unit/test_deprecation.py
  modified: []

key-decisions:
  - "Pure-stdlib atomic_write_bytes uses NamedTemporaryFile in target parent directory with os.fsync and best-effort directory fsync (safe on Windows and POSIX)."
  - "quarantine_corrupt_file returns None rather than raising on OSError so startup recovery never blocks boot."
  - "DeprecationRegistry defaults to decky.logger via _UNSET sentinel while accepting explicit logger injection and ignoring logger errors."

patterns-established:
  - "Atomic JSON persistence: serialize in memory via json.dumps before touching temp file so serialization errors never touch disk."
  - "Session-scoped deprecation logging: warn_once tracks unique (category, key) tuples with occurrence counts for diagnostics."

requirements-completed: [DATA-03, ENG-04]

coverage:
  - id: D1
    description: "Crash-safe atomic_write_bytes, atomic_write_json, and quarantine_corrupt_file primitives (DATA-03)"
    requirement: "DATA-03"
    verification:
      - kind: unit
        ref: "tests/unit/test_atomic_io.py#TestAtomicIO"
        status: pass
    human_judgment: false
  - id: D2
    description: "Thread-safe deduplicated DeprecationRegistry emitting structured logger warnings once per (category, key) per session (ENG-04)"
    requirement: "ENG-04"
    verification:
      - kind: unit
        ref: "tests/unit/test_deprecation.py#TestDeprecationRegistry"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-03
status: complete
---

# Phase 32 Plan 02: Atomic I/O & Deprecation Registry Summary

**Pure-stdlib crash-safe atomic file I/O (`NamedTemporaryFile` + `fsync` + `os.replace` + `.corrupt.<ts>` quarantine) and thread-safe deduplicated `DeprecationRegistry`**

## Performance

- **Duration:** 4 min
- **Started:** 2026-12-03T19:34:45Z
- **Completed:** 2026-12-03T19:38:38Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments
- Implemented `atomic_write_bytes`, `atomic_write_json`, and `quarantine_corrupt_file` in `py_modules/core/atomic_io.py` with zero `O_TRUNC` usage and `0o600` file permissions.
- Implemented `DeprecationWarningEntry` and `DeprecationRegistry` in `py_modules/core/deprecation.py` with `threading.Lock()` deduplication, structured `[DEPRECATION]` log formatting, and resilient logger handling.
- Verified both modules with TDD unit suites (`tests/unit/test_atomic_io.py` and `tests/unit/test_deprecation.py`) and full 869-test Python `unittest` discovery pass.

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement crash-safe atomic_io.py (temp + fsync + os.replace + quarantine)** - `9e5ad47` (feat)
2. **Task 2: Implement DeprecationRegistry for ENG-04** - `4ccd1d0` (feat)

## Files Created/Modified
- `py_modules/core/atomic_io.py` - Crash-safe temp+fsync+os.replace writers and `.corrupt.<ts>` quarantine helper
- `py_modules/core/deprecation.py` - Session-scoped deduplicated deprecation warning registry
- `tests/unit/test_atomic_io.py` - Crash simulation, serialization failure, permission, and quarantine tests (6 tests)
- `tests/unit/test_deprecation.py` - Deduplication, summary, concurrency, and resilient logging tests (3 tests)

## Decisions Made
- None - followed plan as specified.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- `py_modules/core/atomic_io.py` and `py_modules/core/deprecation.py` are ready for Wave 2 consumers (`config.py`, `storage.py`, and `settings_rpc.py`).

## Self-Check: PASSED
- Verified `py_modules/core/atomic_io.py`, `py_modules/core/deprecation.py`, `tests/unit/test_atomic_io.py`, and `tests/unit/test_deprecation.py` exist on disk.
- Verified commits `9e5ad47` and `4ccd1d0` are ancestors of `HEAD` and all 869 Python unit tests pass.

---
*Phase: 32-contracts-playback-fsm-settings-schema-unified-storage*
*Completed: 2026-12-03*
