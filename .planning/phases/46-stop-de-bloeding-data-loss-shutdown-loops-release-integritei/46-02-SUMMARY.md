---
phase: 46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei
plan: 02
subsystem: frontend-rpc
tags: [rpc, contracts, valibot, timeout, abort-signal, sleep-timer]
requires: []
provides:
  - "5-arg reorderPlaylistTracks matching library_mixin.py:reorder_playlist_tracks"
  - "4-arg reorderQueueTrack matching playback_mixin.py:reorder_queue_track"
  - "Aligned setSleepTimer(minutes, shutdownOnFinish, endOfTrack)"
  - "Explicit restoreProfileBackup allowUnverified (default false)"
  - "Redacted Valibot issue logging and DEFAULT_RPC_TIMEOUT_MS timeout wrapper in base.ts"
  - "Settled-guarded withAbortSignal in coalesce.ts"
  - "Safe Sleep Timer Power-Off toggle without hidden 30m timer"
affects: [46-03]
tech-stack:
  added: []
  patterns: [redacted-validation-warnings, rpc-timeout-race, abort-settled-guard]
key-files:
  created: []
  modified:
    - src/core/rpc/library.ts
    - src/core/rpc/playback.ts
    - src/core/rpc/settings.ts
    - src/core/rpc/base.ts
    - src/core/coalesce.ts
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/app/modal/DeckifyExpandedModal.test.tsx
    - src/features/settings/settingsCards.tsx
    - src/core/rpcClient.test.ts
    - src/features/settings/SettingsTab.test.tsx
key-decisions:
  - "Aligned TS RPC wrappers 1:1 with Python mixin signatures (FE-CORE-01..04, FE-FEAT-07)."
  - "Deferred migrating the 131 invokeOk bypasses to Phase 48/49 per D-06."
  - "When no sleep timer is active, Power-Off toggle stores pendingSleepShutdownPref without starting a 30m timer (FE-FEAT-08)."
requirements-completed:
  - FE-CORE-01
  - FE-CORE-02
  - FE-CORE-03
  - FE-CORE-04
  - FE-CORE-10
  - FE-FEAT-07
  - FE-FEAT-08
duration: resumed
completed: 2026-12-15
---

# Phase 46 Plan 02: Destructive RPC Contracts & `rpcClient` Hardening Summary

**Aligned all four destructive frontend-to-backend RPC wrappers 1:1 with Python mixins, redacted Valibot `.input` payload logging, added default RPC timeout and `withAbortSignal` settled guards, and fixed the Sleep Timer Power-Off toggle.**

## Performance

- **Completed:** 2026-12-15
- **Commits:** 1 combined code commit (`780a365`)
- **Files modified:** 10

## Accomplishments

- **Task 1 (`FE-CORE-01`, `FE-CORE-02`, `FE-CORE-03`, `FE-CORE-04`, `FE-FEAT-07`):**
  - Updated `reorderPlaylistTracks` (`src/core/rpc/library.ts`) and its call site in `DeckifyExpandedModal.tsx` to 5 args `(playlistId, rangeStart, insertBefore, snapshotId?, trackUri?)`.
  - Updated `reorderQueueTrack` (`src/core/rpc/playback.ts`) and its call site in `DeckifyExpandedModal.tsx` to `(fromIndex, toIndex, trackUid, upcomingTracks)`.
  - Aligned `setSleepTimer` (`src/core/rpc/playback.ts`) to `(minutes, shutdownOnFinish, endOfTrack)`.
  - Renamed `restoreProfileBackup`'s 4th param (`src/core/rpc/settings.ts`) from `dryRun` to `allowUnverified: boolean = false`.
  - Updated contract assertions in `src/core/rpcClient.test.ts` and `src/app/modal/DeckifyExpandedModal.test.tsx`.
- **Task 2 (`FE-CORE-10`):**
  - Corrected `startRadio` tuple labels in `src/core/rpc/playback.ts` to `(seedType, seedId, seedUri?, seedName?, artistName?)`.
  - Added `redactIssues` and `DEFAULT_RPC_TIMEOUT_MS` timeout wrapping with clean timer clearing in `src/core/rpc/base.ts` (avoiding extra microtask hops).
  - Added `settled` guard and cleanup helper to `withAbortSignal` in `src/core/coalesce.ts`.
- **Task 3 (`FE-FEAT-08`):**
  - Updated Sleep Timer Power-Off toggle in `src/features/settings/settingsCards.tsx` to preserve `end_of_track` (passing `remaining = null` when active `end_of_track` is true) and store `pendingSleepShutdownPref` instead of starting a hidden 30-minute timer when inactive.
  - Added unit tests in `src/features/settings/SettingsTab.test.tsx`.

## Task Commits

1. **Tasks 1–3 (combined recovery commit after subagent 429):** `780a365` — `fix(46-02): align destructive RPC contracts, redact logs, add timeout/abort guards, and fix sleep power-off toggle`

## Verification

- `pnpm exec vitest run src/core/rpcClient.test.ts src/features/settings/SettingsTab.test.tsx src/app/modal/DeckifyExpandedModal.test.tsx`: 3 passed, 135 tests passed.
- `pnpm exec eslint` on all 10 modified files: 0 errors (8 pre-existing warnings).
- `pnpm typecheck` (`tsc --noEmit`): passed.
- Husky pre-commit hook: `gitleaks` clean, `eslint` clean, `typecheck` passed, 29 affected Vitest suites (439 tests) passed.

## Deviations from Plan

- Original executor subagent hit a 429 quota error after editing and staging all files; the orchestrator verified the diffs, finished verification, and committed Tasks 1–3 together as `780a365`.
- `src/app/modal/DeckifyExpandedModal.test.tsx` was updated alongside `DeckifyExpandedModal.tsx` to assert the new 5-arg `reorderPlaylistTracks` contract.

## Self-Check: PASSED

- Commit `780a365` exists on `gsd/phase-46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei`.
- All 7 requirements (`FE-CORE-01`, `FE-CORE-02`, `FE-CORE-03`, `FE-CORE-04`, `FE-CORE-10`, `FE-FEAT-07`, `FE-FEAT-08`) implemented and verified.
