---
phase: 45-safe-mode-recovery-layout-portability-live-verification
plan: 03
subsystem: contracts-rpc-i18n
tags: [safe-mode, layout-profile, rpc, codegen, settings-v2, i18n, mypy, safe-01, safe-02]

requires:
  - phase: 45-safe-mode-recovery-layout-portability-live-verification
    plan: 01
    provides: py_modules/features/safe_mode.py (run_diagnostics, get_safe_mode_status, activate_safe_mode, restore_safe_mode_snapshot)
  - phase: 45-safe-mode-recovery-layout-portability-live-verification
    plan: 02
    provides: py_modules/features/backup.py v2 scope="full"|"layout" and ui_state support
provides:
  - safe_mode_active and safe_mode_snapshot fields in DEFAULT_SETTINGS and FeaturesSettings
  - 4 Safe Mode RPCs wired 1:1 across RPC_SPECS, settings_rpc.py, main.py (@rpc_safe), and src/core/rpcClient.ts
  - Extended create_profile_backup accepting optional scope ("full" | "layout") and ui_state
  - Regenerated contracts/settings.schema.json, src/contracts/rpc.ts, src/contracts/settingsMeta.ts, and src/contracts/validators.ts
  - Complete safeMode.* (27 keys) and layoutProfile.* (16 keys) namespaces across all 9 locales
affects: [45-04-safe-mode-ui, 45-04-backup-layout-ui, 45-04-qam-quarantine-banner]

tech-stack:
  added: []
  patterns: [contract-first RPC codegen, strict mypy Linux verification, 9-locale leaf-key parity]

key-files:
  created: []
  modified:
    - contracts/settings.schema.json
    - main.py
    - py_modules/contracts/rpc.py
    - py_modules/contracts/settings.py
    - py_modules/core/config.py
    - py_modules/core/settings_rpc.py
    - src/contracts/rpc.ts
    - src/contracts/settingsMeta.ts
    - src/contracts/validators.ts
    - src/core/rpcClient.ts
    - src/i18n/locales/en.ts
    - src/i18n/locales/nl.ts
    - src/i18n/locales/de.ts
    - src/i18n/locales/fr.ts
    - src/i18n/locales/es.ts
    - src/i18n/locales/ja.ts
    - src/i18n/locales/zh-CN.ts
    - src/i18n/locales/ko.ts
    - src/i18n/locales/pt-BR.ts

key-decisions:
  - "Exposed safe_mode_active and safe_mode_snapshot in get_status public_keys (only non-secret boolean and feature-ID boolean map, per T-45-08)."
  - "Added sanitization for safe_mode_active and safe_mode_snapshot in _sanitize_flat_settings() restricting snapshot keys to OPTIONAL_FEATURE_IDS with boolean values."
  - "Kept create_profile_backup positional arguments backward compatible by appending optional scope='full' and ui_state=None."
  - "Never invoke activate_safe_mode automatically on startup (per D-01)."

patterns-established:
  - "Typed RpcSafeModeCheck, RpcSafeModeDiagnosticsResult, RpcSafeModeStatusResult, RpcBackupScope, and RpcLayoutKeyDiff interfaces exported from src/core/rpcClient.ts."

requirements-completed: [SAFE-01, SAFE-02]

actuals:
  tokens: 6800
  tasks: 2
  commits: 1
plan_head_before: 80793aaffc61132e95d0f6bf529560ca3ef0fc8c
plan_head_after: f4ee485
status: complete
duration: 5min
completed: 2026-12-14
---

# Phase 45 Plan 03: Safe Mode & Layout Portability Contracts, RPC Wiring & i18n Summary

**Wired Safe Mode (`SAFE-01`) and Layout Portability (`SAFE-02`) end-to-end across `DEFAULT_SETTINGS`, `SettingsV2`, `RPC_SPECS`, codegen, `settings_rpc.py`, `main.py` (`@rpc_safe`), `src/core/rpcClient.ts`, and all 9 locales with zero contract drift and 100% i18n parity**

## Performance

- **Duration:** ~5 min
- **Started:** 2026-12-14T17:27:00Z
- **Completed:** 2026-12-14T17:31:35Z
- **Tasks:** 2
- **Files modified:** 19 (`settings.json` intentionally left unstaged/uncommitted)

## Accomplishments

### Task 1: SettingsV2, RPC_SPECS, codegen, `settings_rpc.py`, `main.py`, and `rpcClient.ts`
- Added `safe_mode_active: bool = False` and `safe_mode_snapshot: dict[str, bool] | None = None` to `py_modules/core/config.py` (`DEFAULT_SETTINGS` + `_sanitize_flat_settings`) and `py_modules/contracts/settings.py` (`FeaturesSettings`).
- Updated `py_modules/contracts/rpc.py:RPC_SPECS`:
  - `run_safe_mode_diagnostics`: `()` -> `GenericOkResult`
  - `activate_safe_mode`: `("list[str]", "bool")` -> `GenericOkResult`
  - `restore_safe_mode_snapshot`: `()` -> `GenericOkResult`
  - `get_safe_mode_status`: `()` -> `GenericOkResult`
  - `create_profile_backup`: extended from `("str | None",)` to `("str | None", "str | None", "dict[str, Any] | None")`
- Updated `py_modules/core/settings_rpc.py`:
  - Exposed `safe_mode_active` and `safe_mode_snapshot` in `get_status` `public_keys`.
  - Forwarded `scope="full"` and `ui_state=None` in `create_profile_backup` to `ProfileBackupManager.create_backup`.
  - Added async handlers `run_safe_mode_diagnostics`, `activate_safe_mode`, `restore_safe_mode_snapshot`, and `get_safe_mode_status` delegating to `py_modules/features/safe_mode.py`.
- Wired all 4 Safe Mode RPC methods and extended `create_profile_backup` on `main.py:Plugin` with `@rpc_safe` (zero auto-disable on startup).
- Regenerated contracts via `pnpm run codegen`: `contracts/settings.schema.json`, `src/contracts/rpc.ts`, `src/contracts/settingsMeta.ts`, and `src/contracts/validators.ts`.
- Added typed camelCase wrappers and interfaces in `src/core/rpcClient.ts`:
  - `runSafeModeDiagnostics()`
  - `activateSafeMode(featureIds, allowOverride = false)`
  - `restoreSafeModeSnapshot()`
  - `getSafeModeStatus()`
  - `createProfileBackup(source?, scope?, uiState?)`
  - Exported types: `RpcBackupScope`, `RpcLayoutKeyDiff`, `RpcSafeModeCheck`, `RpcSafeModeDiagnosticsResult`, `RpcSafeModeStatusResult` (and extended `RpcProfileBackupPreviewResult`).

### Task 2: 9-Locale i18n Keys (`safeMode.*` and `layoutProfile.*`)
- Added `safeMode` (27 leaf keys) and `layoutProfile` (16 leaf keys) across all 9 locales: `en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`.
- Verified 100% leaf-key parity and non-empty localized values via `src/i18n/i18n.test.ts`.

## Task Commit

- `f4ee485` — `feat(45-03): wire Safe Mode RPCs, backup scope/ui_state, codegen, and 9-locale i18n` (19 files changed, +642 / -8 lines)

## Verification Results

- `pnpm run codegen:check`: **Contract check passed (0 drifted files)**
- `py -m pytest tests/contract/ -x`: **48 passed, 0 failed** (1.81s)
- `py -m mypy --platform linux py_modules/core py_modules/contracts`: **Success: no issues found in 25 source files**
- `py -m ruff check main.py py_modules/core/config.py py_modules/contracts/settings.py py_modules/core/settings_rpc.py`: **All checks passed!**
- `pnpm exec vitest run src/i18n/i18n.test.ts`: **5 passed, 0 failed** (100% 9-locale parity)
- `pnpm exec tsc --noEmit`: **0 errors**
- Pre-commit hook on `f4ee485`:
  - `gitleaks`: **no leaks found**
  - `eslint` (13 staged TS files): **passed**
  - `vitest run`: **62 test files passed, 658 tests passed**
  - `rollup -c`: **created dist in 16.1s**
  - `pytest` full suite: **1221 passed, 11 skipped** (1m 49s)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added missing `from typing import Any` import in `main.py`**
- **Found during:** `ruff check` verification after Task 1
- **Issue:** Adding `ui_state: dict[str, Any] | None = None` to `main.py:Plugin.create_profile_backup` triggered `F821 Undefined name 'Any'`.
- **Fix:** Added `from typing import Any` at top of `main.py`.
- **Files modified:** `main.py`
- **Commit:** `f4ee485`

### Notes
- On Windows, running `py -m mypy py_modules/core py_modules/contracts` without `--platform linux` reports 4 pre-existing Windows-only POSIX attribute errors (`pwd.getpwuid`, `pwd.getpwnam`, `os.getpgid`, `os.chown`). Running with `--platform linux` (matching SteamOS target) reports 0 issues in 25 source files.
- `py_modules/contracts/rpc.py:454` has a pre-existing `E501` line length (121 > 120) on an untouched Phase 42 line (`save_current_bt_device_profile`); left untouched per scope boundary.

## Known Stubs

None.

## Self-Check: PASSED

- All 19 modified files exist and are committed in `f4ee485`.
- `settings.json` was not staged or committed.
- All verification gates passed.
