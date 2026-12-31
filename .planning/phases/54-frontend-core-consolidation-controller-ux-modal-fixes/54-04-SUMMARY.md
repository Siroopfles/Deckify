---
phase: 54-frontend-core-consolidation-controller-ux-modal-fixes
plan: 04
subsystem: frontend-modal-ux
tags: [modal, overlay, focus, inert, canvas, pocket-mode, error-handling]
requires:
  - "54-02"
  - "54-03"
provides:
  - "React-18-safe inertProps(blocked) helper"
  - "Unified 6-overlay cancel, trigger suppression, and inert isolation"
  - "FolderPickerModal initial focus, vgp_oncancel, and focus restoration"
  - "NowPlayingTab strict canvas URL validation and single enterPocketMode dispatch"
  - "modalDrilldowns.ts formatActionError helper and mountedRef/try-catch guards"
affects:
  - src/shared/utils/inertProps.ts
  - src/app/modal/modalInputHandlers.ts
  - src/app/modal/modalChordHandlers.ts
  - src/app/modal/modalOverlays.tsx
  - src/app/modal/modalTabRenderer.tsx
  - src/shared/components/FolderPickerModal.tsx
  - src/features/playback/NowPlayingTab.tsx
  - src/app/modal/modalDrilldowns.ts
tech-stack:
  added: []
  patterns:
    - "inertProps(blocked) returns { inert: '' } | {} for React 18 compatibility"
    - "Declarative LIFO overlayHandlers table in handleModalCancelEvent"
    - "formatActionError sanitizes error messages and suppresses '[object Object]'"
key-files:
  created:
    - src/shared/utils/inertProps.ts
  modified:
    - src/app/modal/modalInputHandlers.ts
    - src/app/modal/modalChordHandlers.ts
    - src/app/modal/modalOverlays.tsx
    - src/app/modal/modalTabRenderer.tsx
    - src/shared/components/FolderPickerModal.tsx
    - src/features/playback/NowPlayingTab.tsx
    - src/app/modal/modalDrilldowns.ts
    - src/features/playback/playbackR8Gap50.test.tsx
    - src/features/playback/playbackGap50A.test.tsx
    - src/features/playback/playbackR12Gap50A.test.tsx
decisions:
  - "Kept the 4 new ModalCancelCtx refs/setters optional so existing unit test fixtures remain valid while wiring all 6 in modalChordHandlers.ts and modalTabRenderer.tsx"
  - "Kept showOnboardingRef and folder/playlist picker refs inside modalTabRenderer.tsx state hooks instead of editing modalCoreHooks.ts"
  - "Extracted useModalPlaylistCreateHandlers and useFolderPickerFocus helpers and converted handleModalCancelEvent to a declarative table to satisfy eslint complexity/max-lines-per-function rules"
status: complete
---

# Phase 54 Plan 04: Modal Overlay Isolation, Focus Restore & Action Guards Summary

Unified all 6 top-level modal overlays behind LIFO cancel handling, trigger suppression, and React-18-safe `inertProps(blocked)`, added `FolderPickerModal` focus management, tightened `NowPlayingTab` canvas validation and pocket-mode RPC dispatch, and guarded async handlers in `modalDrilldowns.ts` with `mountedRef`, `try/catch`, and `formatActionError`.

## What Changed

### Task 1: Overlay isolation, `inertProps`, and `FolderPickerModal` focus management
- Created `src/shared/utils/inertProps.ts` exporting `inertProps(blocked: boolean)` returning `{ inert: "" }` when blocked and `{}` otherwise.
- Updated `src/app/modal/modalInputHandlers.ts` (`ModalCancelCtx` and `handleModalCancelEvent`) to cover all 6 top-level overlays: `folderPickerCollection`, `showOnboarding`, `playlistPickerOpen`, `showAddToPlaylistModal`, `jamModalOpen`, and `pendingEngineSwitchDownload`, refactored into a declarative LIFO table.
- Updated `src/app/modal/modalChordHandlers.ts` to expand `useModalTriggerWiring` `suppressed` and wire all 6 overlay refs/setters into `useModalAttachNav`.
- Updated `src/app/modal/modalOverlays.tsx` (`renderTvSplitSection`, `renderModalMainLayout`) to apply `{...inertProps(blocked)}`.
- Updated `src/app/modal/modalTabRenderer.tsx` to include `playlistPickerOpen` and `showAddToPlaylistModal` in `blocked` for both TV split and main modal layouts and maintain refs for the newly wired overlays.
- Updated `src/shared/components/FolderPickerModal.tsx` with `useVgpOnCancel` and `useFolderPickerFocus` (captures `document.activeElement` on mount, focuses `[data-testid="folder-picker-root"]` on open, restores focus on unmount if `isConnected`).

### Task 2: `NowPlayingTab` guards and `modalDrilldowns.ts` error handling
- Updated `src/features/playback/NowPlayingTab.tsx` to validate canvas URLs with `isValidCanvasUrl` from `../../shared/components/imagePipeline` (in both `TrackArtwork` and `useTrackCanvasUrl`) and removed the duplicate direct `rpcClient.enterPocketMode(false)` call from `PocketModeLaunchButton` so only `deckify:pocket_mode_toggle` is dispatched.
- Updated `src/app/modal/modalDrilldowns.ts` with `formatActionError(err, fallback)` (rejects empty strings and `"[object Object]"`), a shared `mountedRef` in `useModalActionsRuntime`, and `try/catch` + unmount guards around `handleAddToQueue`, `handleAddTrackToPlaylist`, `handleCreateFolder`, `handleRenameFolder`, `handleDeleteFolder`, `handleTogglePin`, `handleCreatePlaylist`, `handleCreatePlaylistWithTrack`, `handleUpdatePlaylistDetails`, and `handleDeletePlaylist`.

## Verification

- `npx vitest run src/app/modal/modalChordHandlers.test.ts src/app/modal/DeckifyExpandedModal.test.tsx src/app/modal/modalExpandedR12Gap50A.test.tsx src/app/modal/modalExpandedR12Gap50B.test.tsx` — 4 files, 29 tests passed.
- `npx vitest run src/features/playback/NowPlayingTab src/app/modal/modalDrilldowns` — 4 files, 27 tests passed.
- `npx vitest run src/features/playback/playbackR8Gap50.test.tsx src/features/playback/playbackGap50A.test.tsx src/features/playback/playbackR12Gap50A.test.tsx` — 3 files, 25 tests passed (updated canvas URLs to `scdn.co` and pocket-mode assertions to expect event-only dispatch).
- `npm run typecheck` — passed (`tsc --noEmit`).
- `npx eslint` on all 8 modified/created files — passed (0 errors, 0 warnings).
- `python3 scripts/check_file_size.py` — passed (`modalDrilldowns.ts` at 796 lines, `modalOverlays.tsx` at 757 lines).
- `python3 scripts/check_import_layering.py` — passed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug / Lint] Resolved eslint complexity and max-lines-per-function errors**
- **Found during:** Post-edit verification (`npx eslint`)
- **Issue:** `handleModalCancelEvent` had complexity 21 (max 15), `useModalPlaylistHandlers` had 90 lines (max 80), and `FolderPickerModal` had 83 lines (max 80).
- **Fix:** Replaced repeated `if` branches in `handleModalCancelEvent` with a declarative `overlayHandlers` table, extracted `useModalPlaylistCreateHandlers` in `modalDrilldowns.ts`, and extracted `useFolderPickerFocus` in `FolderPickerModal.tsx`. Compacted `useModalPlaylistCreateHandlers` slightly to keep `modalDrilldowns.ts` under the 800-line budget.
- **Files modified:** `src/app/modal/modalInputHandlers.ts`, `src/app/modal/modalDrilldowns.ts`, `src/shared/components/FolderPickerModal.tsx`

**2. [Rule 1 - Test Alignment] Updated 3 playback tests for `isValidCanvasUrl` and single `enterPocketMode` dispatch**
- **Found during:** `.husky/pre-commit` (`vitest related`)
- **Issue:** `playbackR8Gap50.test.tsx`, `playbackGap50A.test.tsx`, and `playbackR12Gap50A.test.tsx` asserted the old pre-fix behavior (`https://cdn.example*/canvas.mp4` accepted and direct `rpcClient.enterPocketMode(false)` call from `PocketModeLaunchButton`).
- **Fix:** Updated the fixture canvas URLs to `https://canvaz.scdn.co/canvas.mp4` and updated assertions to `expect(mockRpc.enterPocketMode).not.toHaveBeenCalled()` while keeping the `deckify:pocket_mode_toggle` event checks.
- **Files modified:** `src/features/playback/playbackR8Gap50.test.tsx`, `src/features/playback/playbackGap50A.test.tsx`, `src/features/playback/playbackR12Gap50A.test.tsx`

## Self-Check: PASSED
