---
phase: 35-frontend-engineering-controller-ux-performance-i18n
plan: 04
subsystem: ui
tags: [react-19, tanstack-virtual, touch-parity, focus-restoration, skeleton-loader, i18n]
requires:
  - 35-01
  - 35-02
  - 35-03
provides:
  - Touch/mouse parity ('•••' 44px button + onContextMenu) on TrackRowItem inside flow-children="horizontal"
  - Focus capture and synchronous restoration on close/B-button across all 5 sub-modals (TrackActionModal, PlaylistPickerModal, GameEqModal, CollectionActionModal, JamQrModal)
  - VirtualList + SkeletonList + useVirtualListJump L2/R2 scrollToIndex integration across all 7 remaining long-list tabs (LikedSongsTab, PlaylistsTab, AlbumsTab, ArtistsTab, SearchTab, PodcastsTab, RecentTab)
  - Centered non-scrolling EmptyStateBox with localized empty-state copy
affects:
  - 35-05
  - 35-06
tech-stack:
  added: []
  patterns:
    - Shared useVirtualListJump hook using useRef for zero-rerender L2/R2 scrollToIndex focus transfer
    - Shared EmptyStateBox for centered non-scrolling empty collections
    - Horizontal Focusable control bar inside TrackRowItem with 44x44px FaEllipsisH action button and row onContextMenu
key-files:
  created:
    - src/shared/hooks/useVirtualListJump.ts
    - src/shared/components/EmptyStateBox.tsx
  modified:
    - src/components/common/InteractiveRow.tsx
    - src/components/common/TrackRowItem.tsx
    - src/components/common/TrackActionModal.tsx
    - src/features/library/PlaylistPickerModal.tsx
    - src/features/soundtracks/GameEqModal.tsx
    - src/components/common/CollectionActionModal.tsx
    - src/components/common/JamQrModal.tsx
    - src/i18n/index.ts
    - src/features/library/LikedSongsTab.tsx
    - src/features/library/PlaylistsTab.tsx
    - src/features/library/AlbumsTab.tsx
    - src/features/library/ArtistsTab.tsx
    - src/features/library/SearchTab.tsx
    - src/features/library/PodcastsTab.tsx
    - src/features/library/RecentTab.tsx
    - src/components/common/CollectionActionModal.test.tsx
    - src/components/common/JamQrModal.test.tsx
    - src/components/common/TrackActionModal.test.tsx
    - src/components/tabs/PlaylistPickerModal.test.tsx
    - src/components/tabs/PlaylistsTab.test.tsx
    - src/components/tabs/AlbumsTab.test.tsx
    - src/components/tabs/ArtistsTab.test.tsx
requirements-completed: [UX-01, UX-02, UX-04, UI-01]
    - src/components/tabs/SearchTab.test.tsx
    - src/components/tabs/PodcastsTab.test.tsx
    - src/components/DeckifyExpandedModal.test.tsx
decisions:
  - Removed useCallback wrapper from useTranslation() in src/i18n/index.ts so partial React mocks in Vitest suites without useCallback do not fail
  - Used useRef in useVirtualListJump.ts instead of useState so D-pad row focus changes neither re-render parent tabs nor shift positional hook mocks
  - Restored focus synchronously on sub-modal close/unmount while keeping requestAnimationFrame for initial focus-into-modal on mount
metrics:
  duration: 12m
  completed: "2026-12-06"
  status: complete
  commits: 2
  plan_head_before: 54136dabcafa8b7e56882db1760b5472a3748111
  plan_head_after: eb1c2ded50903bb5030c6363c91a281e39257e87
  actuals:
    tokens: 28112
    tasks: 3
    commits: 2
---

# Phase 35 Plan 04: Long-List Virtualization, Input Parity & Focus Restoration Summary

**Rolled out `VirtualList` (`useFlushSync: false`), `SkeletonList`, `useVirtualListJump` L2/R2 `scrollToIndex` focus transfer, `EmptyStateBox`, touch/mouse parity (`•••` 44px button + `onContextMenu`), and sub-modal focus restoration across `TrackRowItem`, 5 sub-modals, and all 7 remaining long-list tabs.**

## Performance

- **Duration:** 12m
- **Started:** 2026-12-06T17:21:39Z
- **Completed:** 2026-12-06T17:33:31Z
- **Tasks:** 3
- **Files modified:** 27 (2 created, 25 modified)

## Accomplishments

- **Task 1 — TrackRowItem Touch/Mouse Parity & Sub-Modal Focus Restoration:**
  - Added `onContextMenu` prop forwarding to `InteractiveRow.tsx`.
  - Updated `TrackRowItem.tsx` with a 44×44px inline `•••` (`FaEllipsisH`) `InteractiveRow` button inside a `flow-children="horizontal"` controls container, `onContextMenu` right-click handler, single-line ellipsis truncation, and `useTranslation()` `aria-label`s.
  - Added `returnFocusTarget`, `onAfterCloseRestoreFocus`, `onCancelButton` B-button handling, `useTranslation()` labels, and synchronous focus restoration on close/unmount to `TrackActionModal.tsx`, `PlaylistPickerModal.tsx`, `GameEqModal.tsx`, `CollectionActionModal.tsx`, and `JamQrModal.tsx`.
- **Task 2 — Virtualized LikedSongsTab, PlaylistsTab, AlbumsTab, and ArtistsTab:**
  - Created `src/shared/hooks/useVirtualListJump.ts` (L2/R2 `computeListJump` + `virtualListRef.current?.scrollToIndex(targetIndex, { align: "center", focus: true })`) and `src/shared/components/EmptyStateBox.tsx`.
  - Replaced flat `.map()` lists and loading text in `LikedSongsTab.tsx`, `PlaylistsTab.tsx` (overview & detail track lists), `AlbumsTab.tsx` (albums & album tracks), and `ArtistsTab.tsx` (followed artists, top tracks, all tracks) with `<VirtualList>` (`estimateSize={56}`, `overscan={6}`) and `<SkeletonList count={8} />`.
- **Task 3 — Virtualized SearchTab, PodcastsTab, and RecentTab:**
  - Wrapped `SearchTab.tsx` (tracks, episodes, category drill-down playlists), `PodcastsTab.tsx` (saved episodes and show episode lists), and `RecentTab.tsx` (recently played tracks) in `<VirtualList>` (`estimateSize={56}`, `overscan={6}`), replaced loading indicators with `<SkeletonList count={6} />`, and wired `useTranslation()` + `EmptyStateBox`.

## Task Commits

1. **Task 1: TrackRowItem touch/mouse parity & 5 sub-modals focus restoration** — `00d6a76` (`feat(35-04): add touch/mouse parity to TrackRowItem and focus restoration to sub-modals`)
2. **Tasks 2 & 3: Virtualize all 7 library/search/podcasts/recent tabs with skeletons & i18n** — `eb1c2de` (`feat(35-04): virtualize SearchTab, PodcastsTab, and RecentTab with skeletons and i18n`)

## Verification

- `pnpm run typecheck` — passed (0 errors)
- `pnpm run lint` — passed (0 errors)
- `pnpm test` (pre-commit hook on `eb1c2de`) — 46 test files, 534 tests passed
- `pnpm build` (`rollup -c` pre-commit hook on `eb1c2de`) — `dist/index.js` built cleanly

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added `onContextMenu` prop to `InteractiveRow.tsx`**
- **Found during:** Task 1 (`TrackRowItem.tsx`)
- **Issue:** `InteractiveRowProps` did not declare or forward `onContextMenu` to `<Focusable>`.
- **Fix:** Added `onContextMenu?: (e: any) => void` to `InteractiveRowProps` and forwarded it to `<Focusable>`.
- **Files modified:** `src/components/common/InteractiveRow.tsx`
- **Commit:** `00d6a76`

**2. [Rule 3 - Blocking] Removed `useCallback` from `useTranslation()` in `src/i18n/index.ts`**
- **Found during:** Task 1 Vitest verification
- **Issue:** Existing Vitest suites mock `"react"` with only `{ useState, useEffect, useRef }`, causing `useCallback` imports in `src/i18n/index.ts` to throw.
- **Fix:** Returned plain `t` and `plural` closures from `useTranslation()`.
- **Files modified:** `src/i18n/index.ts`
- **Commit:** `00d6a76`

**3. [Rule 3 - Blocking] Updated Vitest `"react"` and `VirtualList` mocks in existing test suites**
- **Found during:** Tasks 1, 2, and 3 Vitest verification
- **Issue:** Existing test files mocked `"react"` without `useState`/`forwardRef`/`useImperativeHandle`, didn't stub `navigator.language` away from host OS locale (`nl-NL`), or traversed JSX trees without expanding `VirtualList` `renderItem`.
- **Fix:** Updated `"react"` mocks, added `VirtualList` test passthroughs, and stubbed `navigator.language = "en-US"` where English copy was asserted.
- **Files modified:** `CollectionActionModal.test.tsx`, `JamQrModal.test.tsx`, `TrackActionModal.test.tsx`, `PlaylistPickerModal.test.tsx`, `PlaylistsTab.test.tsx`, `AlbumsTab.test.tsx`, `ArtistsTab.test.tsx`, `SearchTab.test.tsx`, `PodcastsTab.test.tsx`, `DeckifyExpandedModal.test.tsx`
- **Commits:** `00d6a76`, `eb1c2de`

## Self-Check: PASSED

- Created files verified on disk: `src/shared/hooks/useVirtualListJump.ts`, `src/shared/components/EmptyStateBox.tsx`.
- Commits verified in git history: `00d6a76`, `eb1c2de`.
