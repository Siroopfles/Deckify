---
phase: 41-playlist-studio-discovery-lyrics-podcasts
plan: 04
status: complete
subsystem: library-studio-ui
tags: [library, playlists, liked-songs, cleaner, filter, sort, audio-features, smart-shuffle, vitest]
dependency_graph:
  requires:
    - phase-41-rpc-specs
    - phase-41-rpc-client-wrappers
    - phase-41-9-locale-i18n-keys
  provides:
    - shared-track-filter-sort-bar
    - playlist-cleaner-modal
    - audio-features-filter-modal
    - smart-shuffle-button-wiring
  affects:
    - src/shared/components/TrackFilterSortBar.tsx
    - src/shared/components/CollectionActionModal.tsx
    - src/features/library/PlaylistCleanerModal.tsx
    - src/features/library/AudioFeaturesFilterModal.tsx
    - src/features/library/PlaylistsTab.tsx
    - src/features/library/LikedSongsTab.tsx
    - src/features/library/TrackFilterSortBar.test.ts
requirements:
  - LIB-01
  - LIB-02
  - LIB-03
  - LIB-04
tech_stack:
  added: []
  patterns:
    - session-scoped-in-memory-sort-state
    - client-side-track-filtering-zero-api-overhead
    - destructive-modal-keep-playlist-first-default-focus
    - sqlite-backed-one-time-undo-toast
    - flow-children-horizontal-no-autofocus
files_modified:
  - src/shared/components/TrackFilterSortBar.tsx
  - src/shared/components/CollectionActionModal.tsx
  - src/features/library/PlaylistCleanerModal.tsx
  - src/features/library/AudioFeaturesFilterModal.tsx
  - src/features/library/PlaylistsTab.tsx
  - src/features/library/LikedSongsTab.tsx
  - src/features/library/TrackFilterSortBar.test.ts
  - src/features/library/PlaylistsTab.test.tsx
  - src/app/modal/DeckifyExpandedModal.test.tsx
decisions:
  - "Gated CollectionActionModal 'Clean Duplicates & Dead Tracks' strictly on collection.type === 'playlist' && collection.is_editable === true (per D-04 and plan spec)."
  - "Normalized audio features energy values gracefully in filterAndSortTracks so both 0..1 floats (Spotify/ReccoBeats) and 0..100 integers filter identically."
  - "Used Decky TextField label prop (rather than non-typed placeholder) and guarded InteractiveRow clicks with opacity/pointerEvents to match in-repo component prop contracts."
metrics:
  duration: "~5m"
  completed: "2026-12-13"
commits: 3
plan_head_before: "8391f45"
plan_head_after: "1ae8bc4"
actuals:
  tasks: 3
  commits: 3
requirements_completed:
  - LIB-01
  - LIB-02
  - LIB-03
  - LIB-04
---

# Phase 41 Plan 04: Library Studio UI (Filter/Sort Bar, Cleaner Modal, Audio Features Filter & Smart Shuffle) Summary

Delivered the Phase 41 library studio UI across `PlaylistsTab` and `LikedSongsTab`: shared client-side `TrackFilterSortBar` fixing the D-07 sort-reset bug, editable-playlist-only `PlaylistCleanerModal` wired from `CollectionActionModal` with one-time SQLite Undo toast, `AudioFeaturesFilterModal` with BPM steppers and Energy sliders, and the `Smart Shuffle` button beside Play/Shuffle.

## Tasks Completed

| Task | Description | Commit | Key Files |
|------|-------------|--------|-----------|
| 1 | Create shared `TrackFilterSortBar.tsx` + pure helpers & Wave 0 unit tests (`LIB-02`) | `51a2e74` | `src/shared/components/TrackFilterSortBar.tsx`, `src/features/library/TrackFilterSortBar.test.ts` |
| 2 | Create `PlaylistCleanerModal.tsx` and wire into `CollectionActionModal.tsx` (`LIB-01`) | `fb7617a` | `src/features/library/PlaylistCleanerModal.tsx`, `src/shared/components/CollectionActionModal.tsx` |
| 3 | Create `AudioFeaturesFilterModal.tsx` + wire `PlaylistsTab` & `LikedSongsTab` (`LIB-02/03/04`) | `1ae8bc4` | `src/features/library/AudioFeaturesFilterModal.tsx`, `src/features/library/PlaylistsTab.tsx`, `src/features/library/LikedSongsTab.tsx`, `src/features/library/PlaylistsTab.test.tsx`, `src/app/modal/DeckifyExpandedModal.test.tsx` |

## What Was Built

### Task 1: Shared `TrackFilterSortBar.tsx` + Unit Tests (`LIB-02`)
- Exported pure client-side helpers (`filterAndSortTracks`, `getSessionTrackSort`, `setSessionTrackSort`, `resetSessionTrackSort`, `isAudioFilterActive`, `extractTrackId`, `DEFAULT_AUDIO_FILTER`).
- Built `<TrackFilterSortBar />` inside `<Focusable flow-children="horizontal">` with NO `autoFocus` on `TextField` (D-06), `Clear (X)` button (`playlist-search-clear-btn`), sort `Dropdown` (`playlist-sort-select`: Default / Title / Artist / Date Added / Duration), asc/desc direction toggle (`playlist-sort-dir-btn`), and optional `Filter Tracks` button (`playlist-audio-filter-btn`) with active accent indicator dot (`playlist-audio-filter-dot`).
- Added Wave 0 unit tests in `src/features/library/TrackFilterSortBar.test.ts` (5 tests covering search, all 5 sort modes × asc/desc, session memory persistence, partial audio-feature cache coverage, and component focus/UI invariants).

### Task 2: `PlaylistCleanerModal.tsx` & `CollectionActionModal.tsx` (`LIB-01`)
- Wired `onCleanPlaylist` in `CollectionActionModal.tsx` (`data-testid="collection-action-clean-playlist"`, `FaBroom`), rendered strictly when `collection.type === "playlist" && collection.is_editable === true`.
- Built `PlaylistCleanerModal.tsx` with `Duplicates` / `Dead Tracks` tabs (`flow-children="horizontal"`), `Fuzzy match` toggle (default OFF per D-01), `Keep First` / `Keep Newest` toggle (default `oldest` per D-02), dead-track warning banner with every dead track unchecked by default (D-03), `Keep Playlist` placed first with default focus, disabled destructive button during scanning/mutation without unmounting, `vgp_oncancel` focus-restore trap, and Decky toast with one-time `Undo` callback calling `rpcClient.undoPlaylistClean(undoId)` (D-04).

### Task 3: `AudioFeaturesFilterModal.tsx`, `PlaylistsTab.tsx` & `LikedSongsTab.tsx` (`LIB-02/03/04`)
- Built `AudioFeaturesFilterModal.tsx` with BPM `-5 / +5` steppers (`40`–`220`, no `autoFocus`), Energy Min/Max `@decky/ui` `SliderField` controls (`0%`–`100%`, step `5%`), live cached-track coverage count (`audio-filter-coverage`), and `Reset Filters` / `Close Filter` / `Apply Filters` footer (`flow-children="horizontal"`).
- Replaced inline track filter/sort markup in `PlaylistsTab.tsx` with `<TrackFilterSortBar />`, **fixed the D-07 sort-reset bug** (removed `setTrackSortBy("custom")` from the `activePlaylistId` effect while resetting search/meta/audio filters), wired `PlaylistCleanerModal` and lazy `AudioFeaturesFilterModal`, and added `Smart Shuffle` (`data-testid="smart-shuffle-btn"`) calling `rpcClient.smartShufflePlaylist(...)` with active/fallback toasts.
- Mounted `<TrackFilterSortBar />`, `<AudioFeaturesFilterModal />`, and `Smart Shuffle` in `LikedSongsTab.tsx`.

## Verification

- `pnpm exec vitest run src/features/library/TrackFilterSortBar.test.ts src/shared/components/CollectionActionModal.test.tsx src/features/library/PlaylistsTab.test.tsx` — **3 files, 29 passed**
- `pnpm exec tsc --noEmit` — **0 errors**
- `pnpm exec eslint` on all 7 owned TS/TSX files — **0 errors** (13 pre-existing style/size warnings)
- Full pre-commit suite on `51a2e74`, `fb7617a`, `1ae8bc4`: `gitleaks`, `eslint`, `typecheck`, `vitest` (**60 files, 621 passed**), `rollup` build (**12.4s–13s**)
- Verified zero `flow-children="row"` and zero new `autoFocus` introduced in modified files.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated existing unit tests aligned with new `TrackFilterSortBar` & `Smart Shuffle` UI**
- **Found during:** Verification & pre-commit hook (`task-101`)
- **Issue:** `src/features/library/PlaylistsTab.test.tsx` queried removed inline `Filter tracks` / `track-sort-bar` selectors (and lacked `Dropdown`/`SliderField` in its `@decky/ui` mock), and `src/app/modal/DeckifyExpandedModal.test.tsx:1247` expected `3` header buttons instead of `4` after adding `Smart Shuffle`.
- **Fix:** Added `Dropdown`/`SliderField` mocks and updated selectors in `PlaylistsTab.test.tsx` (15/15 passing), and updated the header button count assertion from `3` to `4` in `DeckifyExpandedModal.test.tsx` (35/35 passing).
- **Commit:** `1ae8bc4`

## Known Stubs

None.

## Self-Check: PASSED

- All owned files created/modified and committed (`51a2e74`, `fb7617a`, `1ae8bc4`).
- Full Vitest suite (60 files, 621 tests), `tsc --noEmit`, `eslint`, `gitleaks`, and `rollup` build all passed.
- Unrelated Phase 40 working-tree files, `STATE.md`, and `ROADMAP.md` left untouched.
