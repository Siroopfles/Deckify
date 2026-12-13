---
phase: 33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening
plan: 05
subsystem: ui
tags: [coalescing, abort-controller, rpc, playback-clock, vitest]
requires:
  - phase: 33-01
    provides: "@rpc_safe error envelope and resilient backend RPC contracts"
provides:
  - "createTrailingCoalescer, createStepAccumulator, isAbortError, withAbortSignal in src/core/coalesce.ts"
  - "AbortSignal-aware invokeValidatedWithSignal in src/core/rpcClient.ts"
  - "220ms trailing seek coalescing with per-tap lastSeekTime protection in src/hooks/usePlaybackClock.ts"
  - "AbortController cancellation and silent AbortError suppression across 7 dynamic tabs"
affects: [33-06, phase-34, frontend-rpc, playback-clock]
tech-stack:
  added: []
  patterns:
    - "Trailing coalescing (220ms) and signed step accumulation (150ms) for D-pad/trigger bursts"
    - "AbortController + isAbortError silent cancellation across dynamic React tabs"
key-files:
  created:
    - src/core/coalesce.ts
    - src/core/coalesce.test.ts
  modified:
    - src/core/rpcClient.ts
    - src/hooks/usePlaybackClock.ts
    - src/hooks/usePlaybackClock.test.ts
    - src/features/library/SearchTab.tsx
    - src/features/library/DiscoveryTab.tsx
    - src/features/playback/LyricsTab.tsx
    - src/features/library/PlaylistsTab.tsx
    - src/features/library/AlbumsTab.tsx
    - src/features/library/ArtistsTab.tsx
    - src/features/library/LikedSongsTab.tsx
decisions:
  - "Kept AlbumsTab, ArtistsTab, and LyricsTab free of runtime react hook imports by using closure AbortController instances so Vitest unit tests without react mocks continue to load cleanly."
  - "Guarded DiscoveryTab useEffect directly with AbortController + isAbortError without an extra Promise wrapper hop so microtask timing matches existing Vitest expectations."
metrics:
  duration: 6min
  completed: "2026-12-04"
status: complete
commits: 3
plan_head_before: 9179e5b28184e43b9a57cb36935fa82e3662a92b
plan_head_after: dc73839ade838b7a0631fa9a74721dc8508f423c
actuals:
  tokens: 54640
  tasks: 3
  commits: 3
requirements-completed: [RESIL-03]
---

# Phase 33 Plan 05: Input Coalescing & AbortController Cancellation Summary

**Trailing 220ms/150ms input coalescing utilities, AbortSignal-aware RPC client, 220ms seek clock alignment, and silent AbortController cancellation across all 7 dynamic tabs**

## Performance

- **Duration:** 6 min
- **Started:** 2026-12-04T17:04:21Z
- **Completed:** 2026-12-04T17:10:42Z
- **Tasks:** 3
- **Files modified:** 12 (2 created, 10 modified)

## Accomplishments
- Created `src/core/coalesce.ts` with `createTrailingCoalescer`, `createStepAccumulator`, `isAbortError`, and `withAbortSignal`, plus `invokeValidatedWithSignal` in `src/core/rpcClient.ts`, backed by 8 Vitest unit tests in `src/core/coalesce.test.ts`.
- Aligned `usePlaybackClock.ts` (`PlaybackClockController` and `useClockScrubActions`) to `220ms` trailing seek coalescing and refreshed `lastSeekTime` on every `scrubTo`/`scrubDelta` tap as well as on async `onSeekCommit` resolution.
- Wired `AbortController`, `withAbortSignal`, and silent `isAbortError` handling across `SearchTab.tsx`, `DiscoveryTab.tsx`, `LyricsTab.tsx`, `PlaylistsTab.tsx`, `AlbumsTab.tsx`, `ArtistsTab.tsx`, and `LikedSongsTab.tsx`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Create src/core/coalesce.ts and add AbortSignal support to src/core/rpcClient.ts** - `e65f7be` (feat)
2. **Task 2: Align usePlaybackClock.ts seek coalescing to 220ms and refresh lastSeekTime on every tap** - `0f01e08` (feat)
3. **Task 3: Wire AbortController cancellation across SearchTab, DiscoveryTab, LyricsTab, and Library sub-tabs** - `dc73839` (feat)

## Files Created/Modified
- `src/core/coalesce.ts` - `createTrailingCoalescer`, `createStepAccumulator`, `isAbortError`, `withAbortSignal`
- `src/core/coalesce.test.ts` - 8 Vitest unit tests using fake timers and `AbortController`
- `src/core/rpcClient.ts` - `invokeValidatedWithSignal` wrapper
- `src/hooks/usePlaybackClock.ts` - `220ms` default `debounceSeekMs` and per-tap `lastSeekTime` refresh
- `src/hooks/usePlaybackClock.test.ts` - 20 Vitest unit tests including burst `lastSeekTime` protection
- `src/features/library/SearchTab.tsx` - `AbortController` cancellation for search queries, section paging, browse categories, and category drill-down
- `src/features/library/DiscoveryTab.tsx` - `AbortController` cancellation for feed loads and AI DJ activation
- `src/features/library/PlaylistsTab.tsx` - `AbortController` guards for form submission and playlist deletion
- `src/features/library/AlbumsTab.tsx` - `AbortController` guard for album radio action
- `src/features/library/ArtistsTab.tsx` - `AbortController` guards for artist track paging and artist radio action
- `src/features/library/LikedSongsTab.tsx` - `AbortController` guard for liked songs pagination
- `src/features/playback/LyricsTab.tsx` - `AbortController` guards for lyrics source switching

## Decisions Made
- Kept `AlbumsTab.tsx`, `ArtistsTab.tsx`, and `LyricsTab.tsx` free of runtime `react` hook imports by managing `AbortController` in action closures, preserving compatibility with Vitest unit tests that do not mock `react`.
- Used direct `.then/.catch/.finally` with `controller.signal.aborted` and `isAbortError` in `DiscoveryTab.tsx`'s `useEffect` so existing microtask-sensitive Vitest assertions pass without extra promise hops.

## Deviations from Plan

None - plan executed as written (with the two minor implementation adjustments documented in Decisions Made to keep existing Vitest suites green).

## Verification

- `pnpm run typecheck` — passed (exit 0)
- `pnpm run lint` — passed (0 errors)
- `pnpm test` — 40/40 test files passed (504/504 tests, including 8 in `src/core/coalesce.test.ts` and 20 in `src/hooks/usePlaybackClock.test.ts`)
- `pnpm run build` (via pre-commit hook) — Rollup bundle `dist/` built cleanly

## Self-Check: PASSED

- Created/modified files verified on disk (`src/core/coalesce.ts`, `src/core/coalesce.test.ts`, `src/core/rpcClient.ts`, `src/hooks/usePlaybackClock.ts`, `src/hooks/usePlaybackClock.test.ts`, and all 7 dynamic tab files).
- Commits `e65f7be`, `0f01e08`, and `dc73839` verified in `HEAD` ancestry.
