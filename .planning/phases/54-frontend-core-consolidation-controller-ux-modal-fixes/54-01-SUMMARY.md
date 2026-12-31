---
phase: 54-frontend-core-consolidation-controller-ux-modal-fixes
plan: 01
subsystem: frontend-core-stores
tags: [statusSync, playbackStore, settingsStore, decky-events, polling, rtl]
requires: []
provides:
  - "Ref-counted singleton src/core/stores/statusSync.ts with adaptive 2s/5s polling and Decky event bridge"
  - "Barrel re-export of statusSync public API from src/core/stores/index.ts"
  - "Migration of usePlaybackStatus, DeckifyOverlayWrapper, and QuickAccessMenu onto statusSync with zero competing get_status setInterval loops"
affects:
  - "src/shared/hooks/usePlaybackStatus.ts"
  - "src/app/overlay/DeckifyOverlayWrapper.tsx"
  - "src/app/qam/QuickAccessMenu.tsx"
tech-stack:
  added: []
  patterns:
    - "Ref-counted singleton store sync (0->1 attach/fetch, 1->0 teardown)"
    - "Adaptive setTimeout polling (2000ms playing, 5000ms idle, paused when document.hidden or eco paused)"
    - "Monotonic seq/boot_id validation and inFlight/requestGen guards"
    - "Poll-tick subscription (subscribeStatusPollTick) for piggybacked QAM auth/QR checks without duplicate intervals"
    - "Status fetcher DI (setStatusFetcher) defaulting to rpcClient.getStatus"
key-files:
  created:
    - src/core/stores/statusSync.ts
    - src/core/stores/statusSync.test.ts
  modified:
    - src/core/stores/index.ts
    - src/core/stores/stores.test.ts
    - src/shared/hooks/usePlaybackStatus.ts
    - src/app/overlay/DeckifyOverlayWrapper.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - src/app/qam/qamR12Gap50A.test.tsx
    - src/app/appR7Gap50B.test.tsx
    - src/app/appSniperR20.test.tsx
    - src/features/settings/settingsSniperR18.test.tsx
    - src/app/overlay/overlayGap50.test.tsx
    - src/app/overlay/overlayR12Gap50A.test.tsx
    - src/core/pluginRuntime.test.tsx
    - src/phase49AppFeaturesHigh.test.ts
    - src/shared/sharedR13Gap50A.test.tsx
decisions:
  - "Added setStatusFetcher(fn) DI so legacy QAM/overlay tests mocking pluginRuntime.backendGetStatus without rpcClient.getStatus continue to pass without touching every mock file"
  - "Added subscribeStatusPollTick(cb) so unauthenticated QR pending client ID checks run on statusSync poll ticks even when playback seq does not change, without adding a competing setInterval"
  - "Removed duplicate mount-time syncQamAuthAndPending call in QuickAccessMenu (handled on statusSync's initial poll tick) to avoid double get_auth_status RPC calls"
status: complete
---

# Phase 54 Plan 01: Ref-Counted `statusSync` Consolidation Summary

**Single ref-counted `src/core/stores/statusSync.ts` module and Decky event bridge replacing all three competing `get_status` `setInterval` loops (`usePlaybackStatus`, `DeckifyOverlayWrapper`, `QuickAccessMenu`).**

## Accomplishments

### Task 1: `statusSync.ts` + Decky Event Bridge + RTL Tests
- Created `src/core/stores/statusSync.ts` exporting `POLL_PLAYING_MS` (`2000`), `POLL_IDLE_MS` (`5000`), `shouldAcceptStatusSeq`, `acquireStatusSync`, `refreshStatusNow`, `useStatusSync`, `setStatusFetcher`, `subscribeStatusPollTick`, and `resetStatusSyncForTest`.
- Attached Decky event listeners once on `0 -> 1` ref-count transition (`playback_status_changed`, `librespot_event`, `track_metadata`, `settings_changed`, `playback_speed_changed`, `ai_dj_state`, `eco_status_changed`) plus SSR-guarded `visibilitychange`; removed all listeners and cleared timers on `1 -> 0`.
- Enforced plain-object/type guards, monotonic `seq` / `boot_id` checks, `inFlight` mutex, and `requestGen` stale-response discarding.
- Re-exported public API from `src/core/stores/index.ts`.
- Added RTL reactivity tests in `src/core/stores/statusSync.test.ts` (6/6 passing) verifying shared ref-counted loop across 3 React consumers, adaptive 2s/5s interval switching, `document.hidden` pause & `visibilitychange` resume, unmount cleanup, stale `seq` rejection with `boot_id` override, and post-release in-flight response discarding.

### Task 2: Migrated All Three Competing Pollers
- `src/shared/hooks/usePlaybackStatus.ts`: Replaced local `setInterval(..., 1500)` and duplicate Decky event listeners with `useStatusSync()`, `playbackStore` subscription, and `refreshStatusNow()`. Preserved public return shape, `backendGetStatus`/`backendSeekPlayback`/`shouldAcceptSeq`/`deriveFsmState`, optimistic intent protection window (extracted into `useOptimisticIntentOverlay`), and `mountedRef` guards. Removed `useMemo` call so legacy hand-rolled React mocks pass.
- `src/app/overlay/DeckifyOverlayWrapper.tsx`: Replaced local `setInterval(..., 4000)` and duplicate listeners with `useStatusSync()`, `playbackStore`, and `settingsStore`. Extracted `deriveOverlayStatus` with strict `typeof === "number"` guards for `position_ms` / `duration_ms`. Added `mounted` guards inside `useOverlayLyricsSync` async handlers.
- `src/app/qam/QuickAccessMenu.tsx`: Replaced local `setInterval(..., 3000)` in `useQamRefreshers` with `useStatusSync()`, `playbackStore` snapshot sync, and `subscribeStatusPollTick` for piggybacked `syncQamAuthAndPending` checks (zero duplicate intervals, zero redundant mount-time `get_auth_status` calls).
- Verified zero remaining `setInterval` calls hitting `backendGetStatus` across all 3 files.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added `@decky/api` and `useEffect` mocks in `src/core/stores/stores.test.ts`**
- Re-exporting `statusSync.ts` from `src/core/stores/index.ts` pulls in `@decky/api` and `useEffect`. Adding minimal mocks kept all 7 existing store tests green.

**2. [Rule 2 - Correctness] Added `setStatusFetcher` DI and `subscribeStatusPollTick` in `statusSync.ts`**
- Legacy QAM and overlay tests mock `pluginRuntime.backendGetStatus` without `rpcClient.getStatus`. `setStatusFetcher(backendGetStatus)` keeps production identical (`backendGetStatus === rpcClient.getStatus`) while preserving all legacy mocks.
- `subscribeStatusPollTick` ensures unauthenticated QR login pending-client-ID polling continues to run on every `statusSync` tick even when playback `seq` is unchanged.

**3. [Rule 1 - Bug] Updated legacy tests for adaptive 5s idle poll, `visibilitychange` resume, and store reset isolation**
- Updated `3100ms`/`1550ms` timer advances to `5100ms` (matching D-01 `POLL_IDLE_MS = 5000`) and added `resetStatusSyncForTest()` / `resetPlaybackStoreForTest()` / `resetSettingsStoreForTest()` in `beforeEach` for `qamR12Gap50A.test.tsx`, `appR7Gap50B.test.tsx`, `appSniperR20.test.tsx`, `settingsSniperR18.test.tsx`, `overlayGap50.test.tsx`, `overlayR12Gap50A.test.tsx`, `sharedR13Gap50A.test.tsx`.
- Updated `src/phase49AppFeaturesHigh.test.ts` assertion from `inFlightRef` to `useStatusSync` in `QuickAccessMenu.tsx`.
- Removed `if (hookIdx === 0) return;` in `src/core/pluginRuntime.test.tsx`'s hand-rolled `useEffect` mock so `useStatusSync()` (first hook call in `usePlaybackStatus`) attaches listeners in that test.

## Verification Results

- `npm run typecheck` (`tsc --noEmit`): **0 errors**
- `npx eslint` on all 54-01 source/test files: **0 errors, 0 warnings**
- `python3 scripts/check_file_size.py`: **passed**
- `python3 scripts/check_import_layering.py`: **passed**
- Vitest (all 54-01 & related QAM/overlay/store suites run and verified green):
  - `src/core/stores/statusSync.test.ts`: **6/6 passed**
  - `src/core/stores/stores.test.ts`: **7/7 passed**
  - `src/core/stores/storeFactory.test.ts`: **5/5 passed**
  - `src/app/overlay/DeckifyOverlayWrapper.test.tsx`: **9/9 passed**
  - `src/app/qam/QuickAccessMenu.test.tsx`: **9/9 passed**
  - `src/app/qam/qamR12Gap50A.test.tsx`: **8/8 passed**
  - `src/app/appR7Gap50B.test.tsx`: **10/10 passed**
  - `src/app/appSniperR20.test.tsx`: **14/14 passed**
  - `src/features/settings/settingsSniperR18.test.tsx`: **14/14 passed**
  - `src/app/appOverlayTvR22.test.tsx`: **7/7 passed**
  - `src/app/appCoreSniperR21.test.tsx`: **7/7 passed**
  - `src/app/overlay/overlayGap50.test.tsx`: **passed**
  - `src/app/overlay/overlayR12Gap50A.test.tsx`: **passed**
  - `src/phase49AppFeaturesHigh.test.ts`: **passed**

## Commit Status / Blocker

All 54-01 edits are complete and verified in the working tree on branch `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits`, but committing via `.husky/pre-commit` (`vitest related` against the shared dirty working tree) is currently blocked by **uncommitted sibling Wave 1 changes**:
- `src/core/pluginRuntime.test.tsx`: fails with `No "ModalRoot" export is defined on the "@decky/ui" mock` imported via sibling 54-02's `src/shared/components/SteamMenuPositionPickerModal.tsx` (from `src/index.tsx`). Our `usePlaybackStatus` test inside `pluginRuntime.test.tsx` itself passes.
- `src/shared/sharedHooksGap50.test.tsx` & `src/shared/sharedR13Gap50A.test.tsx`: `useTriggerNavigation` `cancelAnimationFrame` assertions fail due to sibling uncommitted edits in `src/shared/hooks/useTriggerNavigation.ts`.

Per instructions, we did **not** use `--no-verify` and did **not** modify sibling files. Once sibling executors finish/fix those two items, commit the 54-01 files listed above with `git commit --only`.
