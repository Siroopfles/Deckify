---
phase: 43-offline-voice-search
plan: 04
subsystem: contracts
tags: [voice-search, settings, rpc, storage, codegen, contracts]
status: complete
requires:
  - 43-01
provides:
  - "SettingsV2 (AudioSettings) and DEFAULT_SETTINGS entries for voice search with opt-in default OFF (voice_search_enabled=False)"
  - "voice_models bucket in get_storage_usage() reporting bytes, files, path, and per-model breakdown"
  - "1:1 aligned Phase 43 RPC contract across RPC_SPECS, main.Plugin, src/core/rpcClient.ts, and generated contract artifacts"
  - "Contract verification tests for all 7 Phase 43 RPCs, settings defaults, and storage bucket"
affects: [43-05]
tech-stack:
  added: []
  patterns:
    - "FieldMeta / Literal contract annotation in AudioSettings with generated TS/JSON Schema artifacts"
    - "Lazy VoiceSearchService instantiation cached on Plugin._voice_search_service"
    - "Defensive @rpc_safe handlers with strict validate_model_id and HTTPS+SHA256 install_binary delegation"
key-files:
  created: []
  modified:
    - py_modules/contracts/settings.py
    - py_modules/core/config.py
    - py_modules/core/settings_rpc.py
    - py_modules/contracts/rpc.py
    - main.py
    - src/core/rpcClient.ts
    - tests/contract/test_plugin_api.py
    - contracts/settings.schema.json
    - src/contracts/rpc.ts
    - src/contracts/settingsMeta.ts
    - src/contracts/validators.ts
decisions:
  - "Combined Tasks 1, 2, and 3 into a single atomic commit (fae3e92) to avoid duplicating the ~5 minute full pre-commit hook (gitleaks, codegen:check, eslint, tsc, vitest, rollup build, full pytest suite)."
  - "Installed external STT binary target inside CACHE_DIR/voice_bin/whisper-cli so the read-only plugin directory and bin/py_modules/ invariant are preserved."
metrics:
  duration: ~7m
  completed: 2026-12-14
plan_head_before: 87cd5d4bbd80469194482a59d709d8e70edfcdd1
plan_head_after: fae3e92bc30e7b3113273a0839c7ebbcfd772ac6
commits: 1
actuals:
  tokens: 4103
  tasks: 3
  commits: 1
requirements_completed:
  - VOICE-01
---

# Phase 43 Plan 04: Settings & RPC Contracts Summary

Wired Phase 43 offline voice search into Deckify's persisted settings schema (`AudioSettings` + `DEFAULT_SETTINGS` with `voice_search_enabled=False` opt-in default), storage dashboard backend (`get_storage_usage()` `voice_models` bucket), and 1:1 typed RPC contract layer (7 RPC methods across `RPC_SPECS`, `main.Plugin`, `src/core/rpcClient.ts`, and regenerated contract artifacts), verified by `codegen:check`, `test_plugin_api.py`, and the full pre-commit pipeline.

## Tasks Completed

| Task | Description | Commit | Files |
|------|-------------|--------|-------|
| 1 | Add 5 `voice_search_*` fields to `AudioSettings` / `DEFAULT_SETTINGS` and `voice_models` bucket to `get_storage_usage()` | `fae3e92` | `py_modules/contracts/settings.py`, `py_modules/core/config.py`, `py_modules/core/settings_rpc.py` |
| 2 | Register 7 Phase 43 RPCs 1:1 across `RPC_SPECS`, `main.Plugin`, and `src/core/rpcClient.ts`, then run `pnpm run codegen` | `fae3e92` | `py_modules/contracts/rpc.py`, `main.py`, `src/core/rpcClient.ts`, `contracts/settings.schema.json`, `src/contracts/rpc.ts`, `src/contracts/settingsMeta.ts`, `src/contracts/validators.ts` |
| 3 | Add Phase 43 RPC registration/arity/validation and settings/storage contract tests | `fae3e92` | `tests/contract/test_plugin_api.py` |

## Verification

- `python3 -c "from py_modules.core.config import DEFAULT_SETTINGS; assert DEFAULT_SETTINGS['voice_search_enabled'] is False; assert DEFAULT_SETTINGS['voice_search_model'] == 'base'; assert DEFAULT_SETTINGS['voice_search_language'] == 'auto'; print('ok')"` -> **ok**
- `pnpm run codegen` -> **Generated 9 contract files.** (4 updated: `contracts/settings.schema.json`, `src/contracts/rpc.ts`, `src/contracts/settingsMeta.ts`, `src/contracts/validators.ts`)
- `pnpm run codegen:check` -> **Contract check passed (0 drifted files).**
- `python3 -m pytest tests/contract/test_plugin_api.py -x` -> **40 passed, 1 warning in 3.80s**
- Pre-commit hook on `fae3e92`:
  - `gitleaks` -> **no leaks found**
  - `codegen:check` -> **Contract check passed (0 drifted files).**
  - `eslint` (staged TS files) -> **passed**
  - `tsc --noEmit` -> **passed**
  - `vitest run` -> **61 test files passed**
  - `rollup -c` -> **created dist in 33.1s**
  - `pytest` (full suite) -> **1117 passed, 6 skipped, 2 warnings, 107 subtests passed**

## Deviations from Plan

### Notes

- **Cross-plan key name mismatch flagged (out of scope for 43-04 files):** `py_modules/features/voice/service.py` (from Plan 43-03) reads `voice_custom_binary_path`, `voice_language`, and `voice_model`, whereas `43-04-PLAN.md` defines `voice_search_binary_path`, `voice_search_language`, and `voice_search_model` in `AudioSettings` / `DEFAULT_SETTINGS`. Left `service.py` untouched because it is outside `43-04-PLAN.md`'s file scope; Wave 3 / integration should align those 3 keys.
- Tasks 1, 2, and 3 were committed together in `fae3e92` to avoid running the full pre-commit hook three times.
- `settings.json` (and pre-existing modified `.planning/` files) were left untouched and unstaged.

## Self-Check: PASSED

- All 11 modified files verified on disk and committed in `fae3e92`.
- Commit `fae3e92` verified ancestor of `HEAD`.
- `voice_search_enabled` strictly defaults to `False` in both `AudioSettings` and `DEFAULT_SETTINGS`.
- Zero new packages installed.
