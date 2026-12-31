---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
plan: 01
subsystem: contracts
tags: [codegen, settings-v2, valibot, status-response, auth-01, audio-07]
status: complete
requires: []
provides:
  - "`scopes_version: int = 0` in `SettingsV2` (`FeaturesSettings` and `V1_TO_V2_MAP`)"
  - "Optional `has_acp5x: bool = True` and `effective_latency_offset_ms: int = 0` on `StatusResponse` and generated `StatusResponseSchema`"
affects:
  - "py_modules/contracts/settings.py"
  - "py_modules/contracts/playback.py"
  - "src/contracts/validators.ts"
tech-stack:
  added: []
  patterns:
    - "SSOT contract regeneration via scripts/codegen.py"
key-files:
  created: []
  modified:
    - py_modules/contracts/settings.py
    - py_modules/contracts/playback.py
    - py_modules/core/default_settings_gen.py
    - contracts/playback.schema.json
    - contracts/settings.schema.json
    - src/contracts/rpc.ts
    - src/contracts/settingsMeta.ts
    - src/contracts/types.ts
    - src/contracts/validators.ts
    - scripts/check_file_size.py
    - tests/contract/test_codegen_contracts.py
    - tests/unit/test_settings_v2_migration.py
decisions:
  - "D-01/D-02: Added scopes_version: int = 0 to FeaturesSettings so _save_settings_impl persists it instead of stripping it."
  - "D-13/D-15: Added optional has_acp5x: bool = True and effective_latency_offset_ms: int = 0 to StatusResponse without adding klyric/tlyric to LyricsResultSchema (deferred to Phase 55)."
  - "Rule 3 deviation: Raised allowlist ceilings in scripts/check_file_size.py for auto-generated src/contracts/settingsMeta.ts (979->984) and src/contracts/types.ts (829->830)."
metrics:
  duration: ~25m (dominated by pre-commit full Vitest run)
  completed: 2026-12-31
actuals:
  tokens: 800
  tasks: 2
  commits: 2
  plan_head_before: 6178e5bf387065432e66a4278d384b4811230d1d
  plan_head_after: 2573e309a862e3c1aa5a8e6b1c6f97fcc4c9d2a9
---

# Phase 52 Plan 01: SSOT Contracts & Codegen Summary

Added `scopes_version: int = 0` to `SettingsV2` (`FeaturesSettings`) and optional `has_acp5x: bool = True` / `effective_latency_offset_ms: int = 0` to `StatusResponse`, regenerated all 20 SSOT contract outputs via `scripts/codegen.py`, and locked the new fields and `LyricsResultSchema` scope boundary with contract and migration tests.

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Add `scopes_version`, `has_acp5x`, `effective_latency_offset_ms` and run codegen | `8d05213c` | `py_modules/contracts/settings.py`, `py_modules/contracts/playback.py`, `py_modules/core/default_settings_gen.py`, `contracts/playback.schema.json`, `contracts/settings.schema.json`, `src/contracts/{rpc,settingsMeta,types,validators}.ts`, `scripts/check_file_size.py` |
| 2 | Update contract and SettingsV2 migration tests for new SSOT fields | `2573e309` | `tests/contract/test_codegen_contracts.py`, `tests/unit/test_settings_v2_migration.py` |

## Verification Results

- `python3 scripts/codegen.py` — `Generated 20 contract files.`
- `pnpm run codegen:check` — `Contract check passed (0 drifted files).`
- `pnpm run typecheck` — passed (0 errors)
- `python3 scripts/check_file_size.py` — `File-size budget check passed.`
- `python3 -m pytest tests/contract/test_codegen_contracts.py tests/unit/test_settings_v2_migration.py -x` — `17 passed in 11.53s`
- Pre-commit hooks on `8d05213c` — `gitleaks`, `codegen:check`, `eslint`, `typecheck`, `vitest` (`158 passed (158)`, `1440 passed (1440)`), and `pytest` (`56 passed in 19.55s`) all passed.
- Pre-commit hooks on `2573e309` — `gitleaks` and `pytest` (`66 passed in 17.14s`) passed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Allowlist ceiling exceeded for auto-generated contract files**
- **Found during:** Task 1 (`python3 scripts/check_file_size.py`)
- **Issue:** Adding `scopes_version` grew auto-generated `src/contracts/settingsMeta.ts` from 979 to 984 lines (+5) and `src/contracts/types.ts` from 829 to 830 lines (+1), exceeding their pinned ceilings in `scripts/check_file_size.py`.
- **Fix:** Updated the two auto-generated file ceilings in `scripts/check_file_size.py` (`979 -> 984` and `829 -> 830`) rather than reformatting `scripts/codegen.py` output.
- **Files modified:** `scripts/check_file_size.py`
- **Commit:** `8d05213c`

## Notes

- `py_modules/features/backup_sanitize.py` was left untouched (already references `scopes_version`).
- `klyric` and `tlyric` were NOT added to `LyricsResultSchema` in Phase 52 (deferred to Phase 55 per D-13).

## Self-Check: PASSED
- Both commits (`8d05213c`, `2573e309`) exist on branch `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits`.
- All 12 modified files verified present and clean.
