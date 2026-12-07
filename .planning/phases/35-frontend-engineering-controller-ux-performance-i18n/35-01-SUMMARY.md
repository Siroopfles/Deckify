---
phase: 35-frontend-engineering-controller-ux-performance-i18n
plan: 01
subsystem: ui
tags: [react-19, tanstack-virtual, error-boundary, skeleton-loader, queue-tab, gamepad-ui]
requires: []
provides:
  - Focus-pinned VirtualList wrapper backed by @tanstack/react-virtual (useFlushSync: false)
  - QueueTab end-to-end tracer integration with _rowKey getItemKey and Grab/Move scrollToIndex
  - DeckifyErrorBoundary class component with silent and card recovery modes
  - Fixed-size CSS-pulse SkeletonLoader primitives (SkeletonRow, SkeletonCard, SkeletonLyrics, SkeletonList)
affects:
  - 35-04
  - 35-05
tech-stack:
  added:
    - "@tanstack/react-virtual@3.14.32"
  patterns:
    - Focus-pinned overscan in VirtualList so GamepadUI spatial focus never unmounts off-screen
    - Imperative VirtualListHandle.scrollToIndex with behavior "auto" and post-commit rAF focus transfer
    - React class ErrorBoundary with silent (null) and card (Try again + resetKey) recovery modes
    - Fixed-dimension CSS-pulse skeleton primitives without Steam Spinner
key-files:
  created:
    - src/shared/components/VirtualList.tsx
    - src/shared/components/VirtualList.test.tsx
    - src/shared/components/DeckifyErrorBoundary.tsx
    - src/shared/components/DeckifyErrorBoundary.test.tsx
    - src/shared/components/SkeletonLoader.tsx
    - src/shared/components/SkeletonLoader.test.tsx
  modified:
    - package.json
    - pnpm-lock.yaml
    - src/features/playback/QueueTab.tsx
    - src/components/tabs/QueueTab.test.tsx
decisions:
  - Placed focusedIndex useState after useGrabMoveOrder in QueueTab.tsx to preserve positional stateOverrideQueue ordering in existing Vitest suites
  - Added out-of-bounds guard (vItem.index < items.length) in VirtualList.tsx before rendering virtual entries
metrics:
  duration: 4m
  completed: "2026-12-06"
status: complete
commits: 2
plan_head_before: 12543ff219a7417eb865cbe41d8ed53379ee5fb8
plan_head_after: b987dab0b6f313b9c87479e752641ba51723dd6d
actuals:
  tokens: 16442
  tasks: 3
  commits: 2
requirements-completed: [UX-01, UX-02, UX-03]
---

# Phase 35 Plan 01: Core UI Primitives & VirtualList Tracer Summary

**Focus-pinned `@tanstack/react-virtual` `VirtualList` (`useFlushSync: false`) wired into `QueueTab` with `_rowKey` `getItemKey` and Grab/Move `scrollToIndex`, plus `DeckifyErrorBoundary` and zero-CLS `SkeletonLoader` primitives.**

## Performance

- **Duration:** 4m
- **Started:** 2026-12-06T17:16:52Z
- **Completed:** 2026-12-06T17:20:45Z
- **Tasks:** 3 (1 human-verify gate + 2 implementation tasks)
- **Files modified:** 10

## Accomplishments

- **Package Legitimacy Gate (Task 1):** Verified human approval for `@tanstack/react-virtual@3.14.32` and installed it in `package.json` and `pnpm-lock.yaml`.
- **VirtualList Tracer & QueueTab Integration (Task 2):** Built `src/shared/components/VirtualList.tsx` (`useFlushSync: false`, `overscan: 6`, focus-pinned overscan for off-screen `focusedIndex`, and imperative `scrollToIndex(..., { behavior: "auto" })` with post-commit `requestAnimationFrame` focus transfer). Wired `VirtualList` into `src/features/playback/QueueTab.tsx`, removing the `.slice(0, 40)` cap, using `_rowKey` as `getItemKey`, and calling `scrollToIndex` when `grabbedKey` moves during D-pad reordering.
- **Error Boundary & Skeleton Primitives (Task 3):** Built `src/shared/components/DeckifyErrorBoundary.tsx` (`mode="silent"` returning `null` over gameplay; `mode="card"` rendering an error card with `'Try again'` reset and `resetKey` auto-recovery) and `src/shared/components/SkeletonLoader.tsx` (`SkeletonRow` 56px, `SkeletonCard` 1:1, `SkeletonLyrics` 4-line block, `SkeletonList`) with zero Steam `Spinner` usage.

## Task Commits

1. **Task 1: Package Legitimacy Gate** — Approved by user prior to execution.
2. **Task 2: VirtualList + QueueTab tracer** — `3d673e0` (`feat(35-01): add VirtualList tracer wired into QueueTab with @tanstack/react-virtual`)
3. **Task 3: DeckifyErrorBoundary + SkeletonLoader** — `b987dab` (`feat(35-01): add DeckifyErrorBoundary and fixed-size SkeletonLoader primitives`)

## Verification

- `pnpm run typecheck` — passed (0 errors)
- `pnpm run lint` — passed (0 errors)
- `pnpm vitest run src/shared/components/VirtualList.test.tsx src/shared/components/DeckifyErrorBoundary.test.tsx src/shared/components/SkeletonLoader.test.tsx src/components/tabs/QueueTab.test.tsx` — 4 test files, 34 tests passed
- Full pre-commit `pnpm test` + `pnpm build` — 46 test files, 534 tests passed; `dist/index.js` built cleanly

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Added virtualizer index bounds guard in VirtualList.tsx**
- **Found during:** Task 2 (`VirtualList.test.tsx` execution)
- **Issue:** When `virtualizer.getVirtualItems()` returns an index `>= items.length` during transient list shrinkage, `items[entry.index]` would be `undefined` in `renderItem`.
- **Fix:** Added `if (vItem.index < 0 || vItem.index >= items.length) continue;` in `VirtualList.tsx`.
- **Files modified:** `src/shared/components/VirtualList.tsx`
- **Commit:** `3d673e0`

## Self-Check: PASSED

- Created files verified on disk: `src/shared/components/VirtualList.tsx`, `src/shared/components/VirtualList.test.tsx`, `src/shared/components/DeckifyErrorBoundary.tsx`, `src/shared/components/DeckifyErrorBoundary.test.tsx`, `src/shared/components/SkeletonLoader.tsx`, `src/shared/components/SkeletonLoader.test.tsx`.
- Commits verified in git history: `3d673e0`, `b987dab`.
