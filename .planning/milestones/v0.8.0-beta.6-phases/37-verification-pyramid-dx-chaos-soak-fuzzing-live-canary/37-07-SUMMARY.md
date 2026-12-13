---
phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
plan: 07
subsystem: storage-and-canary-scripts
tags: [sqlite, storage, soak-test, canary, playwright, steamos, gap-closure]
requires:
  - phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
    provides: SteamOS soak/canary wrappers and StorageService quota configuration
provides:
  - StorageService.__init__ accepts keyword-only cache_quota_mb with 250..1024 MB clamping
  - Case-insensitive PluginLoader/plugin_loader/Deckify PID matching in scripts/steam-soak-test.sh
  - Explicit missing-playwright guard with Playwright MCP guidance in canary scripts
affects: [phase-37-uat, phase-36-uat, steam-machine-canary]
tech-stack:
  added: []
  patterns: [keyword-only constructor quota clamping, try/catch dynamic import preflight]
key-files:
  created: []
  modified:
    - py_modules/core/storage.py
    - tests/unit/test_storage_service.py
    - scripts/steam-soak-test.sh
    - scripts/steam-machine-test.ps1
    - scripts/steam-machine-test.sh
key-decisions:
  - "Accepted keyword-only cache_quota_mb: int | None = None in StorageService.__init__ and clamped via _clamp_quota_mb (250..1024 MB), defaulting to DEFAULT_CACHE_QUOTA_MB (500)."
  - "Matched pgrep -fi 'plugin_loader|PluginLoader' with 'Deckify' fallback in scripts/steam-soak-test.sh."
  - "Caught ERR_MODULE_NOT_FOUND/MODULE_NOT_FOUND on import('playwright') in both canary wrappers to emit actionable Playwright MCP (browser_run_code_unsafe) guidance without adding npm dependencies."
requirements-completed:
  - TEST-02
  - ENG-05
status: complete
duration: 3m
completed: "2026-12-07T17:33:16Z"
commits: 2
plan_head_before: ba178ea37961f140d95085265181a86f22709a9f
plan_head_after: ab03c594721816d3cc1edf4ac3e154b9e8b69fb1
actuals:
  tokens: 1634
  tasks: 2
  commits: 2
coverage:
  - deliverable: "StorageService.__init__ accepts cache_quota_mb and clamps to 250..1024 MB"
    human_judgment: false
    verification:
      - kind: unittest
        ref: "tests/unit/test_storage_service.py#TestStorageService.test_cache_quota_mb_init_and_clamping"
        status: pass
  - deliverable: "scripts/steam-soak-test.sh matches PluginLoader/plugin_loader/Deckify and passes soak evaluator self-test"
    human_judgment: false
    verification:
      - kind: command
        ref: "bash -n scripts/steam-soak-test.sh && py scripts/soak_test.py --check-sample"
        status: pass
  - deliverable: "scripts/steam-machine-test.ps1 and .sh pass offline preflight and handle missing local playwright"
    human_judgment: false
    verification:
      - kind: command
        ref: "powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly && bash scripts/steam-machine-test.sh --verify-only"
        status: pass
---

# Phase 37 Plan 07: StorageService Quota Init & SteamOS Soak/Canary Hardening Summary

**StorageService now accepts and clamps `cache_quota_mb` on initialization, and the SteamOS soak and canary scripts handle `PluginLoader` PID matching and missing local `playwright` cleanly.**

## Performance

- **Duration:** 3m
- **Started:** 2026-12-07T17:30:36Z
- **Completed:** 2026-12-07T17:33:16Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- Added keyword-only `cache_quota_mb: int | None = None` to `StorageService.__init__` in `py_modules/core/storage.py`, clamping provided values via `_clamp_quota_mb` (250..1024 MB) and defaulting to `DEFAULT_CACHE_QUOTA_MB` (500).
- Added `test_cache_quota_mb_init_and_clamping` in `tests/unit/test_storage_service.py` covering explicit (`750`), low-clamped (`100 -> 250`), high-clamped (`2048 -> 1024`), and default (`500`) quotas; all 14 tests in `test_storage_coalescing.py` + `test_storage_service.py` pass.
- Updated `scripts/steam-soak-test.sh` to match `pgrep -fi "plugin_loader|PluginLoader"` with a `pgrep -f "Deckify"` fallback.
- Added explicit `ERR_MODULE_NOT_FOUND` / `MODULE_NOT_FOUND` handling around `await import("playwright")` in `scripts/steam-machine-test.ps1` and `scripts/steam-machine-test.sh` with clear Playwright MCP (`browser_run_code_unsafe`) fallback guidance, while keeping `-VerifyOnly` / `--verify-only` passing offline.

## Task Commits

1. **Task 1: Accept cache_quota_mb in StorageService.__init__ and add unit test** - `451af46` (`fix`)
2. **Task 2: Harden steam-soak-test.sh PID matching and steam-machine-test Playwright check** - `ab03c59` (`fix`)

## Files Created/Modified

- `py_modules/core/storage.py` - Accept `cache_quota_mb` in `StorageService.__init__` and clamp to `250..1024` MB.
- `tests/unit/test_storage_service.py` - Add `test_cache_quota_mb_init_and_clamping`.
- `scripts/steam-soak-test.sh` - Case-insensitive `plugin_loader|PluginLoader` PID lookup with `Deckify` fallback.
- `scripts/steam-machine-test.ps1` - Catch missing `playwright` module and print Playwright MCP guidance.
- `scripts/steam-machine-test.sh` - Catch missing `playwright` module and print Playwright MCP guidance.

## Decisions Made

- Used `try/catch` around `await import("playwright")` checking `ERR_MODULE_NOT_FOUND` / `MODULE_NOT_FOUND` in both CommonJS runner blocks so no new npm dependencies are required and Playwright MCP (`browser_run_code_unsafe`) is surfaced clearly.

## Deviations from Plan

None - plan executed as written. (Note: `scripts/steam-machine-test.ps1` already had an unstaged working-tree fix writing the inline Node runner to a temporary `.cjs` file; that fix was preserved alongside the new Playwright guard.)

## Issues Encountered

- Running `.husky/pre-commit` on Task 1 hit the Windows Store `python3` stub (`code 49`) in Git Bash; `gitleaks`, `py -m bandit`, `tests/unit/test_storage_coalescing.py`, `tests/unit/test_storage_service.py` (14/14 passed), and `tests/contract` (38/38 passed) were executed directly before committing Task 1.
- `bash` in default Windows PATH points to WSL without an installed distro; `bash -n` and `scripts/steam-machine-test.sh --verify-only` were validated via Git Bash (`C:\Program Files\Git\bin\bash.exe`), and `scripts/soak_test.py --check-sample` was validated via `py`.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 37-07 gap closure complete; ready for Plan 37-08 or phase re-verification.

## Self-Check: PASSED

- `py_modules/core/storage.py`: FOUND
- `tests/unit/test_storage_service.py`: FOUND
- `scripts/steam-soak-test.sh`: FOUND
- `scripts/steam-machine-test.ps1`: FOUND
- `scripts/steam-machine-test.sh`: FOUND
- Commit `451af46`: FOUND
- Commit `ab03c59`: FOUND
