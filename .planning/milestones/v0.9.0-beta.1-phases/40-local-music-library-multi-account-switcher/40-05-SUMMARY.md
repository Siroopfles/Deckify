---
phase: 40-local-music-library-multi-account-switcher
plan: 05
subsystem: frontend-ui-and-i18n
tags: [react, i18n, local-music, multi-account, steam-linking, qam, storage-dashboard, focus-safety]
requires:
  - 40-04
provides:
  - Complete Phase 40 i18n keys across all 9 locales (en, nl, de, fr, es, ja, zh-CN, ko, pt-BR)
  - Dedicated 'local' ViewMode + Sidebar tab accessible offline/logged out
  - LocalMusicTab.tsx with grouped views, empty state, search, Like disabled toast, and Y action modal
  - LocalMusicFoldersCard mounted in Settings > General (default read-only + removable extra folders)
  - AccountsCard.tsx with DeckifyImage avatars, Switch/Nickname/Re-auth/Remove, 5-profile cap, and 1:1 Steam user linking picker
  - QamProfileSwitcher compact dropdown (2+ profiles) and defensive Steam user auto-switch on mount
  - Conditional StorageDashboardCard per-profile breakdown (2+ profiles only)
  - Component unit tests in LocalMusicTab.test.tsx (4/4) and AccountsCard.test.tsx (5/5)
affects:
  - src/i18n/locales/en.ts
  - src/i18n/locales/nl.ts
  - src/i18n/locales/de.ts
  - src/i18n/locales/fr.ts
  - src/i18n/locales/es.ts
  - src/i18n/locales/ja.ts
  - src/i18n/locales/zh-CN.ts
  - src/i18n/locales/ko.ts
  - src/i18n/locales/pt-BR.ts
  - src/contracts/types.ts
  - src/shared/components/Sidebar.tsx
  - src/app/modal/DeckifyExpandedModal.tsx
  - src/features/local/LocalMusicTab.tsx
  - src/features/local/LocalMusicTab.test.tsx
  - src/features/settings/AccountsCard.tsx
  - src/features/settings/AccountsCard.test.tsx
  - src/features/settings/GeneralCategory.tsx
  - src/features/settings/StorageDashboardCard.tsx
  - src/app/qam/QuickAccessMenu.tsx
key-decisions:
  - "TranslationDictionary and TranslationKey in src/i18n/types.ts are automatically derived from typeof en, so updating en.ts plus all 8 other locales enforces compile-time parity with zero changes needed to types.ts."
  - "Exported CARD_STYLE from StorageDashboardCard.tsx for reuse in AccountsCard.tsx matching existing Settings card styling."
  - "Kept LocalMusicFoldersCard colocated in src/features/local/LocalMusicTab.tsx and mounted both AccountsCard and LocalMusicFoldersCard in GeneralCategory.tsx."
  - "Updated QuickAccessMenu.tsx with a modular QamProfileSwitcher component that stays uncluttered for 1-profile users and triggers notifyActiveSteamUser() defensively on mount."
metrics:
  tasks: 3
  files: 19
  completed_date: "2026-12-13"
status: complete
actuals:
  tasks: 3
  commits: 1
requirements_completed:
  - LOCAL-01
  - MULTI-01
---

# Phase 40 Plan 05: Frontend UI — Local Music Tab, Accounts Card, QAM Switcher & 9-Locale i18n Summary

Implemented all Phase 40 frontend UI components matching `40-UI-SPEC.md`: full 9-locale i18n translations (`D-26`), `LocalMusicTab.tsx` + `LocalMusicFoldersCard` with offline-capable `Sidebar` registration (`LOCAL-01`), `AccountsCard.tsx` with 1:1 Steam user linking picker (`MULTI-01`, `D-28`), `QuickAccessMenu` profile switcher dropdown with defensive Steam auto-switch, and conditional `StorageDashboardCard` per-profile breakdown (`D-21`).

## Commits

- `7ad12c7` — `feat(40-05): add LocalMusicTab, AccountsCard, 9-locale i18n, QAM switcher, and storage breakdown`

## What Was Built

1. **9-Locale i18n & `'local'` ViewMode (Task 1)**:
   - Added `localMusic.*`, `accounts.*`, and `storageDashboard.byAccountTitle` to `en.ts`, `nl.ts`, `de.ts`, `fr.ts`, `es.ts`, `ja.ts`, `zh-CN.ts`, `ko.ts`, and `pt-BR.ts` (type-checked against `TranslationKey` derived from `typeof en`).
   - Registered `"local"` in `ViewMode` and `ALL_MODES` (`src/contracts/types.ts`).
   - Added `SidebarBtn` for `"local"` using `FaFolder` under `tabs.sectionLibrary` (`src/shared/components/Sidebar.tsx`), accessible offline/logged out.
   - Routed `mode === "local"` to `<LocalMusicTab />` in `src/app/modal/DeckifyExpandedModal.tsx`, passing `onOpenSettingsFolders` jumping straight to `Settings > General`.

2. **`LocalMusicTab.tsx`, `LocalMusicFoldersCard` & Tests (Task 2)**:
   - Lazy scan (`scanLocalMusic(false)`) on mount, horizontal filter pills (`flow-children="horizontal"`, zero `flow-children="row"`), compact search bar (no `autoFocus`).
   - Empty-state card listing scanned folders with `Default`/`Not found` badges plus `Scan / Refresh` and `Configure Folders` CTAs.
   - All cover art routed strictly through `DeckifyImage` (`local-cover://<cover_key>` fallback `FaMusic`).
   - Like (`X`) button shows `"Not available for local files"` toast without calling Spotify API; `Y`/options modal (`flow-children="column"`, `useEscapeAndRestoreFocus`) provides `Play Next`, `Reveal Path`, and `Refresh Metadata`.
   - `LocalMusicFoldersCard` renders read-only default folders, extra removable folders with missing-path warning badge, Cancel-first remove confirmation modal, and add-folder row (`flow-children="horizontal"`, no `autoFocus`).
   - `src/features/local/LocalMusicTab.test.tsx`: **4/4 passed**.

3. **`AccountsCard.tsx`, `GeneralCategory.tsx`, `StorageDashboardCard.tsx`, `QuickAccessMenu.tsx` & Tests (Task 3)**:
   - `AccountsCard.tsx`: `DeckifyImage` circular avatars, active badge, `count / 5` pill, Switch (`Switching…` disabled state + toast), Nickname inline editor, Re-auth, Cancel-first Remove confirmation modal (`useEscapeAndRestoreFocus`), `+ Add Account` (`startOAuth("qr", "add_account")`, disabled at 5 profiles), and 1:1 Steam user linking `DropdownItem` with reassignment toast and empty-list disabled state.
   - Mounted `AccountsCard` (`general-accounts`) and `LocalMusicFoldersCard` (`general-local-music-folders`) in `src/features/settings/GeneralCategory.tsx`.
   - Exported `CARD_STYLE` from `src/features/settings/StorageDashboardCard.tsx` and rendered `data-testid="storage-profile-breakdown"` strictly when `profiles_breakdown.length >= 2`.
   - Added `QamProfileSwitcher` to `src/app/qam/QuickAccessMenu.tsx` (`DropdownItem` when 2+ profiles, compact `+ Add Account` when 1 profile, defensive `notifyActiveSteamUser()` on mount).
   - `src/features/settings/AccountsCard.test.tsx`: **5/5 passed**.

## Deviations from Plan

### Auto-fixed Issues

1. **[Rule 3 - Type/Prop Alignment] Removed unused `onSecondaryAction` prop on `InteractiveRow` and tightened `normalizeFolders()` return type**:
   - `InteractiveRow` does not expose `onSecondaryAction`, so options modal opens via the track row options button. Updated `normalizeFolders()` to push typed `LocalFolderRecord` entries.
2. **[Rule 2 - Existing Convention] Reused auto-derived `src/i18n/types.ts`**:
   - `TranslationKey` and `TranslationDictionary` are automatically derived from `typeof en`, so no edits to `src/i18n/types.ts` were required.
3. **[Rule 2 - Note] `settingsRegistry.ts` unchanged**:
   - `settingsRegistry.ts` holds only the category definitions and helpers; searchable entries are declared in `GeneralCategory.tsx`'s `buildGeneralEntries()`, where `general-accounts` and `general-local-music-folders` were added.

## Verification

Pre-commit hook on `7ad12c7` exited **0**:
- `gitleaks`: no leaks found
- `pnpm run codegen:check`: `Contract check passed (0 drifted files).`
- `eslint` (19 staged files): **0 errors** (15 complexity/max-lines warnings)
- `tsc --noEmit`: **0 errors**
- `vitest run`: **59 passed (59), 616 passed (616)** (including `LocalMusicTab.test.tsx` 4/4 and `AccountsCard.test.tsx` 5/5)
- `rollup -c`: `created dist in 12.1s`

## Self-Check: PASSED

- Commit `7ad12c7` verified on branch `gsd/phase-40-local-music-library-multi-account-switcher`.
- `.planning/STATE.md` and `.planning/ROADMAP.md` were NOT modified (left for orchestrator).
