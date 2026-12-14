---
phase: 45-safe-mode-recovery-layout-portability-live-verification
plan: 04
subsystem: settings-ui-qam-safe-mode-layout
tags: [safe-mode, layout-profile, qam, settings-ui, vitest, safe-01, safe-02]

requires:
  - phase: 45-safe-mode-recovery-layout-portability-live-verification
    plan: 03
    provides: Safe Mode RPCs, backup scope/ui_state RPC extension, codegen, and 9-locale safeMode.* / layoutProfile.* i18n keys
provides:
  - SafeModeRecoveryCard mounted in SystemStorageCategory with diagnostic-gated confirmation, healthy bulk-disable block + collapsible manual override, and 1-click snapshot restore
  - Subtle quarantine-only warning banner in QuickAccessMenu linking to Safe Mode (renders null when no module is quarantined)
  - BackupManagerCard [Full Profile | Layout & Device Profile] mode toggle, localStorage steam_menu_position (DECKIFY_MENU_POSITION) export/sync, layout diff preview table, protected local keys notice, and explicit confirmation
  - Unit tests in SettingsTab.test.tsx and QuickAccessMenu.test.tsx covering all Safe Mode, QAM quarantine banner, and Layout profile flows
affects: [45-05-cdp-live-verification]

tech-stack:
  added: []
  patterns: [diagnostic-gated confirmation UI, horizontal Focusable button groups, validated localStorage UI state sync]

key-files:
  created:
    - src/features/settings/SafeModeRecoveryCard.tsx
  modified:
    - src/features/settings/SystemStorageCategory.tsx
    - src/features/settings/BackupManagerCard.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - src/features/settings/SettingsTab.test.tsx
    - src/app/qam/QuickAccessMenu.test.tsx

key-decisions:
  - "Reused Deckify's existing localStorage key DECKIFY_MENU_POSITION with strict integer 1..9 validation on both export and post-restore sync (T-45-09)."
  - "Added zero flow-children='row' attributes; all horizontal button groups use flow-children='horizontal'."
  - "Wired QAM quarantine banner action button to openExpandedView() so users can jump straight into Deckify Settings from the QAM."

patterns-established:
  - "SafeModeRecoveryCard never auto-disables modules on mount and always requires explicit confirmation before invoking activateSafeMode (D-01, D-02, T-45-10)."

requirements-completed: [SAFE-01, SAFE-02]

actuals:
  tokens: 12000
  tasks: 3
  commits: 1
plan_head_before: f4ee485a87977b23bd58fe5d2b63c2deda4e810c
plan_head_after: 5b3d472
status: complete
duration: 5min
completed: 2026-12-14
---

# Phase 45 Plan 04: Safe Mode Recovery Card, QAM Quarantine Banner & Layout Profile UI Summary

**Implemented diagnostic-gated `SafeModeRecoveryCard` inside `SystemStorageCategory`, the subtle quarantine-only warning banner in `QuickAccessMenu`, and the `Layout & Device Profile` mode toggle/preview/confirmation workflow in `BackupManagerCard` with zero `flow-children="row"` attributes and 664/664 Vitest tests passing**

## Performance

- **Duration:** ~5 min
- **Started:** 2026-12-14T17:31:55Z
- **Completed:** 2026-12-14T17:36:33Z
- **Tasks:** 3
- **Files modified:** 6 (1 created, 5 modified; `settings.json` intentionally left unstaged/uncommitted)

## Accomplishments

### Task 1: `SafeModeRecoveryCard`, `SystemStorageCategory`, and QAM Quarantine Banner (`SAFE-01`)
- Created `src/features/settings/SafeModeRecoveryCard.tsx` (`data-testid="safe-mode-recovery-card"`):
  - Loads lightweight status on mount via `rpcClient.getSafeModeStatus()` (never auto-disables modules on mount).
  - Runs read-only diagnostics via `rpcClient.runSafeModeDiagnostics()` and displays diagnostic rows with localized pass/warn/fail badges and plain-text detail strings.
  - When `failing_features.length > 0`, displays the failing modules and requires an explicit confirmation step before calling `rpcClient.activateSafeMode(failing, false)`.
  - When `failing_features.length === 0`, blocks bulk disable with a clear healthy-state panel (`safeMode.healthyTitle` / `safeMode.healthyDesc`) and exposes a collapsible `Advanced Manual Override` section requiring explicit confirmation before calling `rpcClient.activateSafeMode(selectedIds, true)`.
  - Displays `safeMode.activeBadge` and a 1-click `Restore Previous Modules` button calling `rpcClient.restoreSafeModeSnapshot()` when `safe_mode_active` or `has_snapshot` is true.
- Mounted `SafeModeRecoveryCard` inside `src/features/settings/SystemStorageCategory.tsx` right alongside `PrivacyDiagnosticsCard` and `renderModulesAdvancedCard` with searchable keywords.
- Updated `src/app/qam/QuickAccessMenu.tsx` to pass `featureStatuses` into `renderQamSections` and render `data-testid="qam-quarantine-banner"` right after `<QamStatusBanner />` **only** when `featureStatuses.some((f) => Boolean(f.quarantined))` (returns `null` otherwise).

### Task 2: `BackupManagerCard` Layout & Device Profile Mode (`SAFE-02`)
- Extended `src/features/settings/BackupManagerCard.tsx`:
  - Added `[Full Profile] | [Layout & Device Profile]` mode toggle (`data-testid="backup-mode-toggle"`, `flow-children="horizontal"`).
  - Added `readSteamMenuPositionFromStorage()` and `writeSteamMenuPositionToStorage()` operating safely on `DECKIFY_MENU_POSITION` with strict integer `1..9` validation (per T-45-09).
  - Export in `"layout"` mode calls `rpcClient.createProfileBackup(source, "layout", uiState)` and displays `layoutProfile.exportedToast`.
  - Extended `RestoreBackupConfirmModal` so `"layout"` previews render a structured diff table (`data-testid="layout-preview-diff-table"`), optional `ui_state.steam_menu_position` (`data-testid="layout-preview-ui-state"`), protected local keys notice (`data-testid="layout-preview-protected-keys"`), and require explicit confirmation (`data-testid="confirm-apply-layout-btn"`).
  - Syncs `applied_ui_state.steam_menu_position` back to `localStorage` on successful restore.
  - Preserved all existing `"full"` backup/restore flows intact.

### Task 3: Vitest Unit Tests
- Extended `src/features/settings/SettingsTab.test.tsx` with 4 new tests covering:
  - Mounting `SafeModeRecoveryCard` inside `SystemStorageCategory` with zero `flow-children="row"`.
  - Healthy diagnostics blocking bulk disable and exposing collapsible `Advanced Manual Override`.
  - Failing diagnostics requiring explicit confirmation before `activateSafeMode` and supporting 1-click `restoreSafeModeSnapshot`.
  - `BackupManagerCard` switching to `Layout & Device Profile` mode, exporting with `scope="layout"` and `ui_state`, rendering preview diffs + protected keys notice, and requiring explicit confirmation.
- Extended `src/app/qam/QuickAccessMenu.test.tsx` with 2 new tests covering hidden (healthy) and visible (quarantined) states of `qam-quarantine-banner`.

## Task Commit

- `5b3d472` — `feat(45-04): add SafeModeRecoveryCard, QAM quarantine banner, and Layout profile UI` (6 files changed, +1240 / -18 lines)

## Verification Results

- `Select-String 'flow-children="row"'` across touched components: **0 matches**
- `pnpm exec vitest run src/features/settings/SettingsTab.test.tsx src/app/qam/QuickAccessMenu.test.tsx`: **2 test files passed, 93 tests passed**
- `pnpm exec tsc --noEmit`: **0 errors**
- `pnpm exec eslint` (6 touched TS/TSX files): **0 errors** (25 pre-existing/complexity warnings)
- `pnpm run build`: **created dist in 16.4s**
- Pre-commit hook on `5b3d472`:
  - `gitleaks`: **no leaks found**
  - `eslint` (6 staged TS/TSX files): **passed**
  - `typecheck`: **0 errors**
  - `vitest run` (full suite): **62 test files passed, 664 tests passed**
  - `rollup -c`: **created dist in 21.4s**

## Deviations from Plan

None — plan executed as written.

## Known Stubs

None.

## Self-Check: PASSED

- All 6 created/modified files exist and are committed in `5b3d472`.
- `settings.json` was not staged or committed.
- All verification gates passed.
