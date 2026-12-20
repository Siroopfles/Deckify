---
phase: 38-ci-strict-quality-gates-and-pr-29-closure
plan: 04
subsystem: testing
tags: [pytest, coverage, e2e, core, resilience, storage, settings-rpc, config, privacy, supervisor, feature-registry, ruff]
requires:
  - phase: 38-02
    provides: strict mypy typing on py_modules/core and py_modules/contracts
  - phase: 38-05
    provides: domain library unit test coverage
  - phase: 38-06
    provides: domain playback and audio unit test coverage
provides:
  - Updated post-Phase-37.4 e2e assertions for R7.5, R10.1, and SOUND-01
  - Isolated offline unit test suite covering py_modules/core error, boundary, quarantine, redaction, and lifecycle branches
  - Full backend pytest pyramid passing >= 95% coverage threshold (96.24%)
affects:
  - CI-04
  - PR #29 Python Verification Pyramid
key-files:
  created:
    - tests/unit/test_core_coverage_38.py
  modified:
    - tests/e2e/test_e2e_requirements.py
decisions:
  - Keep all assertions in tests/e2e/test_e2e_requirements.py meaningful after Phase 37.4 file moves (match setActionTrack/setActionCollection/handleGamepadTrackAction for Gamepad Y).
  - Patch settings_rpc._m in unit tests so _exec and _save_settings mocks remain isolated regardless of whether main has been imported earlier in the test session.
status: complete
plan_head_before: eff71824c90e7d226092d2fc9bbd140f6bb71513
plan_head_after: c0d31de37473e9224f86925c398650917d94f836
commits: 2
actuals:
  tasks: 3
  commits: 2
duration: 10m
completed: 2026-12-13
---

# Phase 38 Plan 04: E2E Path Fixes & Core Coverage Closure Summary

Fixed the 3 stale post-Phase-37.4 assertions in `tests/e2e/test_e2e_requirements.py` and added 23 offline unit tests in `tests/unit/test_core_coverage_38.py` covering the 7 highest-gap `py_modules/core/` modules, bringing total backend coverage across `core + contracts + domains` to **96.24%** (exceeding the 95% gate with zero relaxed thresholds).

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Fix 3 stale legacy assertions in `tests/e2e/test_e2e_requirements.py` | `a3e6f01` | `tests/e2e/test_e2e_requirements.py` |
| 2 | Add targeted unit tests for `py_modules/core/` coverage gaps | `c0d31de` | `tests/unit/test_core_coverage_38.py` |
| 3 | Verify full `pytest --cov-fail-under=95`, `pytest -m "fuzz or chaos"`, and `ruff check` | verified | — |

## Verification Results

- **Ruff check** (`python -m ruff check tests/e2e/test_e2e_requirements.py tests/unit/test_core_coverage_38.py`):
  `All checks passed!` (exit 0)
- **Full CI coverage gate** (`python -m pytest tests/unit tests/contract tests/integration tests/e2e --cov=py_modules/core --cov=py_modules/contracts --cov=py_modules/domains --cov-fail-under=95 --cov-report=term-missing`):
  **1110 passed, 12 skipped, 2 warnings in 117.36s** — **TOTAL 9437 stmts, 355 miss, 96.24%** (exit 0)
- **Fuzz & Chaos gate** (`python -m pytest -m "fuzz or chaos"`):
  **4 passed, 6 skipped, 1112 deselected in 1.33s** (exit 0; 6 skips due to `hypothesis` not installed locally — enforced in CI)

## Core Module Coverage Improvements

| Module | Before | After |
|--------|--------|-------|
| `py_modules/core/feature_registry.py` | 84% (25 miss) | **100%** (0 miss) |
| `py_modules/core/config.py` | 83% (94 miss) | **98%** (9 miss) |
| `py_modules/core/supervisor.py` | 82% (33 miss) | **98%** (3 miss) |
| `py_modules/core/privacy.py` | 80% (50 miss) | **97%** (7 miss) |
| `py_modules/core/storage.py` | 85% (95 miss) | **95%** (31 miss) |
| `py_modules/core/settings_rpc.py` | 78% (104 miss) | **95%** (24 miss) |
| `py_modules/core/resilience.py` | 80% (158 miss) | **92%** (64 miss) |

## Deviations from Plan

None — plan executed as written. No production code, `pyproject.toml`, or coverage thresholds were modified.

## Notes / Untracked Artifacts

- Pre-commit pytest run left an untracked `settings.json` in the repository root (generated at `14:31:45` by an existing test writing via default `SETTINGS_FILE`). Left untouched to respect strict plan file boundaries.

## Self-Check: PASSED

- `tests/e2e/test_e2e_requirements.py` updated and committed (`a3e6f01`).
- `tests/unit/test_core_coverage_38.py` created and committed (`c0d31de`).
- All CI verification commands exited 0 with `96.24%` coverage (`>= 95%`).
