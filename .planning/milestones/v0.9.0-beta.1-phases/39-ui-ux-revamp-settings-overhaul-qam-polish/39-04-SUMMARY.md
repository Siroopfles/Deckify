---
phase: 39-ui-ux-revamp-settings-overhaul-qam-polish
plan: "04"
subsystem: ui
tags: [steam-menu, position-picker, playlist-folders, modals, vitest]
requires:
  - phase: 39-01
    provides: "Existing manage_playlist_folder backend contract and Phase 39 foundations"
  - phase: 39-02
    provides: "Phase 39 steamMenu.* and folderPicker.* i18n keys across all 9 locales"
provides:
  - "Exported getMenuPosition(), setMenuPosition(pos), and optional secondaryLabel on SteamMenuEntry"
  - "Steam Menu Y-button 1-9 live position picker modal wired in src/index.tsx"
  - "Optional onMoveToFolder row in CollectionActionModal (playlists only)"
  - "FolderPickerModal and movePlaylistToFolder helper with native Spotify folder read-only guards"
affects: [39-05, 39-06]
tech-stack:
  added: []
  patterns:
    - "Safe localStorage validation/clamping (1-9, fallback 3) in steamMenu.tsx"
    - "Read-only native folder guard (spotify, spotify_client) before RPC mutation"
key-files:
  created:
    - src/core/steamMenu.test.ts
    - src/shared/components/FolderPickerModal.tsx
  modified:
    - src/core/steamMenu.tsx
    - src/index.tsx
    - src/shared/components/CollectionActionModal.tsx
    - src/shared/components/CollectionActionModal.test.tsx
    - src/app/overlay/DeckifyOverlayWrapper.test.tsx
    - src/app/qam/QuickAccessMenu.test.tsx
    - src/core/pluginRuntime.test.tsx
key-decisions:
  - "Kept getMenuPosition() returning 3 for out-of-range stored values (<1, >9, non-finite) to preserve compatibility with existing src/core/steamMenu.test.tsx while setMenuPosition() clamps integer inputs to 1-9."
  - "Used onGamepadFocus/onGamepadBlur outline styling on SteamMenuPositionPickerModal DialogButtons to preserve SteamOS controller focus visibility."
  - "Returned false from movePlaylistToFolder without calling rpcClient.managePlaylistFolder when target folder is read-only native or new folder name is empty/over 64 chars."
patterns-established:
  - "Steam Menu secondary actions pass localized secondaryLabel without pulling React hooks into steamMenu.tsx."
requirements-completed: [UI-04, UI-05]
status: complete
completed: 2026-12-13
plan_head_before: 78d12d0
plan_head_after: 271a5e1
commits: 2
---

# Phase 39 Plan 04: Steam Menu Y-Button Position Switch & Move to Folder UI Summary

**Wired the Steam Menu `Y`-button 1–9 live position picker persisted in `DECKIFY_MENU_POSITION` and added the playlist-only `"Move to Folder"` action and guarded `FolderPickerModal`.**

## Performance

- **Completed:** 2026-12-13
- **Tasks:** 2/2 completed
- **Commits:** 2 (`cd53f2a`, `271a5e1`)
- **Verification:** `vitest run` 56/56 files (601/601 tests) passed, `tsc --noEmit` passed, `eslint src/` 0 errors (24 warnings), Rollup build succeeded on both task commits.

## Accomplishments

- **Task 1 (`cd53f2a`) — Steam Menu `Y`-button live position picker (1–9):**
  - Exported `getMenuPosition()` and added `setMenuPosition(pos: number): number` in `src/core/steamMenu.tsx` with safe `try/catch` around `localStorage` and integer `1–9` validation (fallback `3` on invalid/non-finite input).
  - Added optional `secondaryLabel?: string` to `SteamMenuEntry` so `onSecondaryActionDescription` uses localized labels with `"Change Position"` fallback.
  - Added `SteamMenuPositionPickerModal` in `src/index.tsx` displaying positions `1–9` in a `flow-children="horizontal"` 3×3 grid highlighting the current position, saving via `setMenuPosition()`, showing a localized toast via `notifyMessage`, and closing side menus.
  - Added `src/core/steamMenu.test.ts` (9 tests) covering clamping, defaults, `localStorage` errors, and `onSecondary` registration.
- **Task 2 (`271a5e1`) — `"Move to Folder"` button and `FolderPickerModal`:**
  - Added optional `onMoveToFolder?: (collection: CollectionActionItem) => void` to `CollectionActionModal.tsx`, rendered only for `collection.type === "playlist" && Boolean(onMoveToFolder)`.
  - Created `src/shared/components/FolderPickerModal.tsx` with custom folders, read-only disabled badges for native Spotify folders (`source === "spotify" || source === "spotify_client"`), `"Root (No Folder)"`, and an inline `"+ New Folder"` flow (no `autoFocus`, trimmed, max 64 chars).
  - Exported `movePlaylistToFolder`, `isReadOnlyNativeFolder`, and `normalizeFolderName` executing `remove_playlist` -> `add_playlist` / `create` / none (Root) via `rpcClient.managePlaylistFolder`.
  - Extended `src/shared/components/CollectionActionModal.test.tsx` (9 tests total) covering playlist-only visibility, native folder guards, empty name rejection, and RPC call ordering.

## Task Commits

1. **Task 1:** `cd53f2a` (`feat(39-04): wire Steam Menu Y-button live position picker (1-9)`)
2. **Task 2:** `271a5e1` (`feat(39-04): add Move to Folder button and FolderPickerModal`)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Updated existing `steamMenu` mocks in 3 test files**
- **Found during:** Task 1 pre-commit hook (`vitest run`)
- **Issue:** `src/app/overlay/DeckifyOverlayWrapper.test.tsx`, `src/app/qam/QuickAccessMenu.test.tsx`, and `src/core/pluginRuntime.test.tsx` mocked `steamMenu` with only `registerSteamMenu`, causing 40 test failures once `src/index.tsx` imported `getMenuPosition`.
- **Fix:** Added `getMenuPosition` and `setMenuPosition` stubs to those 3 `vi.mock` declarations.
- **Commit:** `cd53f2a`

**2. [Rule 1 - Bug] Preserved fallback-to-3 behavior for out-of-range stored values in `getMenuPosition()`**
- **Found during:** Task 1 (`src/core/steamMenu.test.tsx`)
- **Issue:** Existing test explicitly asserted that `localStorage["DECKIFY_MENU_POSITION"] = "99"` falls back to default `3` (index 2).
- **Fix:** Kept `getMenuPosition()` returning `3` for out-of-range/invalid stored values while `setMenuPosition(pos)` clamps valid numeric inputs to integer `1–9` (fallback `3` on NaN/non-finite).
- **Commit:** `cd53f2a`

**3. [Rule 1 - Bug] Fixed ESLint/TypeScript diagnostics during pre-commit checks**
- **Found during:** Task 1 & Task 2 commits
- **Issue:** `no-useless-assignment` on `let raw = null`, `no-restricted-syntax` warning on `DialogButton` without `onGamepadFocus`, `GamepadEvent` parameter typing, and `GenericOkResult` not exported from `rpcClient`.
- **Fix:** Cleaned up `let raw: string | null;`, added `onGamepadFocus`/`onGamepadBlur` outline handlers, typed return shape explicitly as `Promise<{ ok: boolean; error?: string | null }>`, and guarded native folder `onClick` handler.
- **Commits:** `cd53f2a`, `271a5e1`

## Known Stubs

None.

## Self-Check: PASSED

- Created files exist: `src/core/steamMenu.test.ts`, `src/shared/components/FolderPickerModal.tsx`.
- Commits exist in HEAD history: `cd53f2a`, `271a5e1`.
- Verification passed: 56/56 Vitest test files (601/601 tests), `tsc --noEmit`, `eslint src/` (0 errors), Rollup build.
- `STATE.md` and `ROADMAP.md` were not modified by this executor.
