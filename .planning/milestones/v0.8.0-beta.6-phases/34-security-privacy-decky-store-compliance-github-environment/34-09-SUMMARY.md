---
phase: 34-security-privacy-decky-store-compliance-github-environment
plan: 09
subsystem: infra
tags: [github-actions, release-workflow, upload-artifact-v4, ci, unittest]

# Dependency graph
requires:
  - phase: 34-06
    provides: Release workflow (.github/workflows/release.yml) and GitHub environment unit tests (tests/unit/test_github_env.py)
provides:
  - Resilient artifact path resolution in .github/workflows/release.yml handling actions/upload-artifact@v4 common-prefix stripping
  - Regression unit test preventing hardcoded nested artifact copy paths in release.yml (gap G-34-2)
affects: [release-automation, phase-34-uat]

# Actuals (#2632)
actuals:
  tokens: 737
  tasks: 2
  commits: 2
commits: 2
plan_head_before: adfc46fb71fee2b94afc33ba18215938d43d7e24
plan_head_after: 209d2205911538431226cec85dbdfecea911f14c

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Use scoped `find <artifact-dir> -name <file> -type f | head -n 1` with non-empty fail-fast diagnostics when consuming `actions/upload-artifact@v4` outputs"

key-files:
  created: []
  modified:
    - .github/workflows/release.yml
    - tests/unit/test_github_env.py

key-decisions:
  - "Resolved downloaded artifacts via scoped `find` under `artifacts/frontend` and `artifacts/librespot` with `-type f` and non-empty fail-fast guards so both flat (v4 stripped) and nested layouts succeed"

patterns-established:
  - "Artifact lookup resilience: never hardcode nested upload paths when downloading `actions/upload-artifact@v4` artifacts"

requirements-completed:
  - GH-03
  - REL-01

# Metrics
duration: 2min
completed: 2026-12-06
status: complete
---

# Phase 34 Plan 09: Release Workflow Artifact Path Stripping Fix Summary

**Replaced hardcoded nested `upload-artifact` copy paths in `.github/workflows/release.yml` with scoped `find` lookups and fail-fast diagnostics, backed by a regression test in `tests/unit/test_github_env.py`.**

## Performance

- **Duration:** 2 min
- **Started:** 2026-12-06T15:32:54Z
- **Completed:** 2026-12-06T15:35:16Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- Fixed `Generate third-party licenses and NOTICE` in `.github/workflows/release.yml` to locate `librespot-licenses.json` via `find artifacts/librespot -name "librespot-licenses.json" -type f | head -n 1` with a non-empty fail-fast guard.
- Fixed `Assemble release archives and checksums` in `.github/workflows/release.yml` to locate `index.js` under `artifacts/frontend` and `librespot` under `artifacts/librespot` via `find` with `-type f`, failing fast with `find artifacts -maxdepth 4` diagnostics if either binary is missing.
- Added `test_release_workflow_artifact_paths_handle_v4_prefix_stripping` to `TestGitHubEnvironment` in `tests/unit/test_github_env.py` and verified all 7 tests in `tests.unit.test_github_env` pass.

## Task Commits

Each task was committed atomically:

1. **Task 1: Fix upload-artifact@v4 stripped paths in .github/workflows/release.yml** - `994fb65` (fix)
2. **Task 2: Add artifact-path regression test in tests/unit/test_github_env.py** - `209d220` (test)

## Files Created/Modified
- `.github/workflows/release.yml` - Replaced hardcoded `artifacts/frontend/dist/index.js`, `artifacts/librespot/target/release/librespot`, and `artifacts/librespot/librespot-licenses.json` assumptions with `find`-based resolution and fail-fast diagnostics.
- `tests/unit/test_github_env.py` - Added `test_release_workflow_artifact_paths_handle_v4_prefix_stripping` regression test for `G-34-2`.

## Decisions Made
None - followed plan as specified.

## Deviations from Plan
None - plan executed exactly as written.

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Gap `G-34-2` is closed in `.github/workflows/release.yml` and covered by `tests/unit/test_github_env.py`.
- Ready for re-running tag release verification on `Siroopfles/Deckify` when ready.

## Self-Check: PASSED
- Verified `.github/workflows/release.yml` exists and passes the artifact-path assertion check.
- Verified `tests/unit/test_github_env.py` exists and `py -m unittest tests.unit.test_github_env -v` passes all 7 tests.
- Verified commits `994fb65` and `209d220` exist in `HEAD`.
