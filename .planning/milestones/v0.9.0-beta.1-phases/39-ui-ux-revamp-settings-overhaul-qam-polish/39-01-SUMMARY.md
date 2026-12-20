---
phase: 39-ui-ux-revamp-settings-overhaul-qam-polish
plan: "01"
subsystem: backend-rpc
tags: [settings, storage, health, codegen]
requires: []
provides:
  - get_storage_usage / clear_image_cache / clear_spotify_cache / get_decky_health RPCs
  - onboarding_completed setting
affects: [phase-39 frontend waves]
key-files:
  modified:
    - py_modules/contracts/settings.py
    - py_modules/contracts/rpc.py
    - py_modules/core/settings_rpc.py
    - main.py
    - src/core/rpcClient.ts
    - src/contracts/settingsMeta.ts
    - src/contracts/rpc.ts
    - src/contracts/validators.ts
    - contracts/settings.schema.json
  created:
    - tests/unit/test_storage_dashboard.py
requirements-completed: [UI-02, UI-03, UI-06]
status: complete
commits: 1
plan_head_before: 934270e
plan_head_after: c6b9549
actuals:
  tasks: 2
  commits: 1
---

# Phase 39 Plan 01: Backend contracts and RPCs Summary

Lazy symlink-safe storage scan, safe image/Spotify cache clearing, read-only Decky/CEF health probe, and a persisted `onboarding_completed` flag, all contract-aligned with codegen.

## Tasks
1. Tracer: `onboarding_completed` + `get_storage_usage` end to end.
2. `clear_image_cache`, `clear_spotify_cache`, `get_decky_health`.

Commit: c6b9549 (single commit, see deviation).

## Verification
- `pytest tests/contract/test_plugin_api.py tests/unit/test_storage_dashboard.py tests/unit/test_codegen_contracts.py`: 39 passed, 2 skipped (symlink tests skipped on Windows without symlink privilege).
- `npm run codegen:check`: 0 drifted files. `ruff check` on touched files: clean.
- Pre-commit hook full suite `tests/unit tests/contract`: 905 passed, 10 skipped.

## Deviations from Plan
- **Tasks 1 and 2 committed together** in one commit: both edit the same files, and the changes were implemented in one pass. The tracer gate ran as the combined verify.
- Codegen also regenerated `contracts/settings.schema.json`, `src/contracts/rpc.ts`, `src/contracts/validators.ts` (staged).
- Offline summary is computed by scanning `offline_storage_path` (read-only); no dedicated offline summary API existed.

## Known Stubs
None.

## Self-Check: PASSED
