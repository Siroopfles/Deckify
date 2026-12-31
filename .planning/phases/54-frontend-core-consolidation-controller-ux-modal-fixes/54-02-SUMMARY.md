---
phase: 54-frontend-core-consolidation-controller-ux-modal-fixes
plan: 02
subsystem: frontend-ux
tags: [vgp_oncancel, controller-ux, modal, lifo, react, vitest]
dependency_graph:
  requires: []
  provides:
    - src/shared/hooks/useVgpOnCancel.ts
    - src/shared/components/SteamMenuPositionPickerModal.tsx
  affects:
    - src/index.tsx
    - src/features/settings/PrivacyDiagnosticsCard.tsx
    - src/features/settings/AccountsCard.tsx
    - src/features/settings/StorageDashboardCard.tsx
    - src/features/settings/settingsSystemCards.tsx
    - src/features/settings/BackupConfirmModals.tsx
    - src/features/stats/StatsResetModal.tsx
    - src/features/local/LocalMusicTab.tsx
    - src/features/local/LocalTrackList.tsx
    - src/shared/components/OAuthQrModal.tsx
tech_stack:
  added: []
  patterns:
    - Imperative DOM vgp_oncancel listener with shared LIFO stack and DOM-containment precedence
    - ModalRootCompat wrapper with 3 explicit flow-children="horizontal" Focusable rows
key_files:
  created:
    - src/shared/hooks/useVgpOnCancel.ts
    - src/shared/hooks/useVgpOnCancel.test.ts
    - src/shared/components/SteamMenuPositionPickerModal.tsx
    - src/shared/components/SteamMenuPositionPickerModal.test.tsx
  modified:
    - src/index.tsx
    - src/features/settings/PrivacyDiagnosticsCard.tsx
    - src/features/settings/AccountsCard.tsx
    - src/features/settings/StorageDashboardCard.tsx
    - src/features/settings/settingsSystemCards.tsx
    - src/features/settings/BackupConfirmModals.tsx
    - src/features/stats/StatsResetModal.tsx
    - src/features/local/LocalMusicTab.tsx
    - src/features/local/LocalTrackList.tsx
    - src/shared/components/OAuthQrModal.tsx
    - src/features/settings/settingsSniperR18.test.tsx
    - src/features/settings/settingsSniperR20.test.tsx
    - src/features/stats/statsSharedR12Gap50.test.tsx
    - src/features/local/localLibraryR14Gap50.test.tsx
decisions:
  - "useVgpOnCancel resolves the topmost overlay by DOM containment first (so nested overlays mounted in the same React render pass still resolve inner-before-outer despite child-before-parent useEffect order) and falls back to registration sequence (last-mounted wins) for sibling/portal overlays."
  - "LocalMusicTab wraps its Focusable root in a div ref so useVgpOnCancel attaches to a guaranteed DOM node."
  - "OAuthQrModal routes its existing imperative vgp_oncancel listener through useVgpOnCancel so it shares the global LIFO stack, and drops the duplicate JSX vgp_oncancel prop."
  - "SteamMenuPositionPickerModal extracts style constants (PANEL_STYLE, ROW_STYLE, getPositionButtonStyle) to stay well under the ESLint max-lines-per-function limit of 80 lines."
metrics:
  completed_date: 2026-12-31
  commits: 0
status: blocked-on-pre-commit-hook
requirements:
  - UX-01
  - UX-02
---

# Phase 54 Plan 02: Imperative `useVgpOnCancel` & `SteamMenuPositionPickerModal` Summary

All code edits, unit tests, typecheck, ESLint, file-size, and import-layering checks for Plan 54-02 are complete. Source commits are currently held because `.husky/pre-commit` runs `vitest related --run` across the shared working tree, where sibling Wave 1 executor `54-01`'s in-progress edits (`QuickAccessMenu.tsx`, `DeckifyOverlayWrapper.tsx`, `usePlaybackStatus.ts`, etc.) cause unrelated test failures. Per executor instructions, `--no-verify` was NOT used.

## Completed Changes

### Task 1: Imperative LIFO `useVgpOnCancel` hook and unit tests
- Created `src/shared/hooks/useVgpOnCancel.ts` with module-level LIFO stack, `preventDefault()`, `stopPropagation()`, and `stopImmediatePropagation()`, plus `onCancelRef` stability so inline callbacks do not reorder the stack.
- Created `src/shared/hooks/useVgpOnCancel.test.ts` covering single cancel, 2- and 3-layer nested LIFO order, `stopPropagation`/`preventDefault`, `enabled` toggling, re-render callback stability, and unmount cleanup.

### Task 2: Replace all broken JSX `vgp_oncancel` props
- Removed all 10 broken JSX `vgp_oncancel` spread props across the 8 target files and routed each through `useVgpOnCancel`:
  1. `src/features/settings/PrivacyDiagnosticsCard.tsx`
  2. `src/features/settings/AccountsCard.tsx`
  3. `src/features/settings/StorageDashboardCard.tsx`
  4. `src/features/settings/settingsSystemCards.tsx`
  5. `src/features/settings/BackupConfirmModals.tsx` (both `RestoreBackupConfirmModal` and `DeleteBackupConfirmModal`)
  6. `src/features/stats/StatsResetModal.tsx`
  7. `src/features/local/LocalMusicTab.tsx` (with `enabled = canCancelDrill`)
  8. `src/features/local/LocalTrackList.tsx` (both `LocalFolderRemoveModal` and `LocalTrackActionModal`)
- Updated `src/shared/components/OAuthQrModal.tsx` to route its imperative cancel listener through `useVgpOnCancel` and remove the duplicate JSX `vgp_oncancel` prop.
- Updated 4 legacy tests that mocked `vgp_oncancel` as a JSX prop on `<Focusable>` so they dispatch real DOM `vgp_oncancel` events instead:
  - `src/features/settings/settingsSniperR18.test.tsx`
  - `src/features/settings/settingsSniperR20.test.tsx`
  - `src/features/stats/statsSharedR12Gap50.test.tsx`
  - `src/features/local/localLibraryR14Gap50.test.tsx`
- Verified `! grep -rn --exclude="*.test.*" "vgp_oncancel:" src/` returns zero matches.

### Task 3: Extract `SteamMenuPositionPickerModal`
- Created `src/shared/components/SteamMenuPositionPickerModal.tsx` wrapped in `<ModalRootCompat closeModal={closeModal} onCancel={closeModal}>` with 3 explicit `<Focusable flow-children="horizontal">` rows (`[[1, 2, 3], [4, 5, 6], [7, 8, 9]]`), imperative `useVgpOnCancel`, immediate `setMenuPosition(pos)` + `closeModal?.()` + toast + `Navigation.CloseSideMenus?.()`, and no Save/Confirm button.
- Created `src/shared/components/SteamMenuPositionPickerModal.test.tsx` (3/3 passing).
- Updated `src/index.tsx` to import `SteamMenuPositionPickerModal` and removed the inline definition and unused `MENU_POSITIONS` / `setFocusOutline` helpers.

## Verification Results

| Check | Result |
|-------|--------|
| `! grep -rn --exclude="*.test.*" "vgp_oncancel:" src/` | PASSED (0 matches) |
| `npx vitest run src/shared/hooks/useVgpOnCancel.test.ts` | PASSED (5/5) |
| `npx vitest run src/shared/components/SteamMenuPositionPickerModal.test.tsx` | PASSED (3/3) |
| `npx vitest run src/features/settings/settingsSniperR18.test.tsx src/features/settings/settingsSniperR20.test.tsx src/features/stats/statsSharedR12Gap50.test.tsx src/features/local/localLibraryR14Gap50.test.tsx src/shared/components/OAuthQrModal.test.tsx` | 51/52 passed (all `54-02` modal/cancel tests passed; the 1 failure is `QuickAccessMenu exact gaps` in `settingsSniperR18.test.tsx`, caused by sibling `54-01` WIP edits) |
| `npm run typecheck` | PASSED (exit 0) |
| `npx eslint` on all 14 `54-02` source/test files | PASSED after trimming `LocalMusicTab.tsx` and extracting style constants in `SteamMenuPositionPickerModal.tsx` |
| `python3 scripts/check_file_size.py` | PASSED |
| `python3 scripts/check_import_layering.py` | PASSED |

## Deviations from Plan

1. **[Rule 1 - Bug] DOM-containment precedence in `useVgpOnCancel`:** React runs child `useEffect` hooks before parent `useEffect` hooks, so pure insertion-order LIFO placed outer overlays above inner overlays when both mounted in the same render pass. Added DOM containment precedence (`top.el.contains(candidate.el)`) with sequence fallback for sibling/portal overlays.
2. **[Rule 3 - Blocking] Legacy test mocks updated:** 4 existing test files (`settingsSniperR18.test.tsx`, `settingsSniperR20.test.tsx`, `statsSharedR12Gap50.test.tsx`, `localLibraryR14Gap50.test.tsx`) asserted on the removed dead JSX `vgp_oncancel` prop mock; updated them to dispatch real DOM `vgp_oncancel` events.
3. **[Rule 2 - Lint] `max-lines-per-function` cleanup:** Trimmed 2 lines in `LocalMusicTab.tsx` and extracted style constants in `SteamMenuPositionPickerModal.tsx` so both stay under ESLint's 80-line limit.

## Blocker: Shared Working-Tree Pre-Commit Hook

Attempting `git commit --only` on `src/shared/hooks/useVgpOnCancel.ts` and `src/shared/hooks/useVgpOnCancel.test.ts` passed `gitleaks`, `lint-staged`/`eslint`, and `tsc --noEmit`, then failed in `.husky/pre-commit`'s `vitest related --run` across 86 test files in the shared working tree because sibling Wave 1 executor `54-01` has uncommitted WIP edits in `QuickAccessMenu.tsx`, `DeckifyOverlayWrapper.tsx`, `usePlaybackStatus.ts`, and `src/core/stores/statusSync.ts`.

Once `54-01` stabilizes (or in a serialized commit step), stage and commit the `54-02` files with `git commit --only` (no `--no-verify` needed):
- `src/shared/hooks/useVgpOnCancel.ts`
- `src/shared/hooks/useVgpOnCancel.test.ts`
- `src/shared/components/SteamMenuPositionPickerModal.tsx`
- `src/shared/components/SteamMenuPositionPickerModal.test.tsx`
- `src/index.tsx`
- `src/features/settings/PrivacyDiagnosticsCard.tsx`
- `src/features/settings/AccountsCard.tsx`
- `src/features/settings/StorageDashboardCard.tsx`
- `src/features/settings/settingsSystemCards.tsx`
- `src/features/settings/BackupConfirmModals.tsx`
- `src/features/stats/StatsResetModal.tsx`
- `src/features/local/LocalMusicTab.tsx`
- `src/features/local/LocalTrackList.tsx`
- `src/shared/components/OAuthQrModal.tsx`
- `src/features/settings/settingsSniperR18.test.tsx`
- `src/features/settings/settingsSniperR20.test.tsx`
- `src/features/stats/statsSharedR12Gap50.test.tsx`
- `src/features/local/localLibraryR14Gap50.test.tsx`

## Self-Check: PASSED (code & verification); source commits deferred due to shared-tree pre-commit hook
