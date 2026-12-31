---
phase: 54-frontend-core-consolidation-controller-ux-modal-fixes
plan: 03
subsystem: frontend-core
tags: [imagePipeline, abort-isolation, cache, gamepad, raf-throttling, ux]
requires: []
provides:
  - "Isolated per-caller AbortSignal handling for shared imgPending cover-art fetches"
  - "Global imgMemoryCache preserved across expanded modal closes"
  - "Idle- and visibility-aware rAF polling loop in useTriggerNavigation"
affects:
  - src/shared/components/imagePipeline.ts
  - src/app/modal/modalChordHandlers.ts
  - src/shared/hooks/useTriggerNavigation.ts
tech-stack:
  added: []
  patterns:
    - "Shared upstream promise decoupled from caller-specific AbortSignals"
    - "Visibility- and connection-driven rAF lifecycle for gamepad polling"
key-files:
  created:
    - src/shared/hooks/useTriggerNavigation.test.ts
  modified:
    - src/shared/components/imagePipeline.ts
    - src/shared/components/imagePipeline.test.ts
    - src/app/modal/modalChordHandlers.ts
    - src/shared/hooks/useTriggerNavigation.ts
key-decisions:
  - "Never bind the first caller's AbortSignal to imgRequestQueue.enqueue for shared imgPending entries; wrap every caller with a signal in the per-caller abort resolver instead (D-04, UX-03)."
  - "Remove clearImageCache() from modal unmount cleanup in modalChordHandlers.ts so reopening the modal reuses imgMemoryCache (D-04, UX-03)."
  - "Extract createGamepadPoller helper from useTriggerNavigation to keep both the hook and its effect under ESLint's 80-line max-lines-per-function cap while pausing rAF on idle or document.hidden (D-05, UX-05)."
status: complete-pending-commit
completed: 2026-12-31
---

# Phase 54 Plan 03: imagePipeline Abort Isolation & Trigger Navigation Throttling Summary

**Isolated shared `imgPending` fetch aborts, preserved `imgMemoryCache` across modal closes, and paused `useTriggerNavigation` rAF polling when idle or hidden.**

## Tasks Completed

### Task 1: Isolate shared `imgPending` fetch aborts and preserve `imgMemoryCache` on modal close
- Updated `src/shared/components/imagePipeline.ts` so `imgRequestQueue.enqueue(() => backendGetImage(src))` is never bound to the first caller's `AbortSignal`.
- Wrapped every caller that provides a `signal` (including the first caller) in the per-caller `onAbort` promise resolver so aborting caller A resolves `null` only for caller A without cancelling or poisoning sibling callers awaiting the same `imgPending` entry.
- Removed `clearImageCache()` and its unused import from `src/app/modal/modalChordHandlers.ts` (`useModalCleanupAndLineScroll`).
- Added regression tests in `src/shared/components/imagePipeline.test.ts`:
  - First caller abort while request is queued does not poison sibling caller.
  - First caller abort while request is in-flight does not poison sibling caller (and cache hit persists across callers).
- Fixed the pre-existing `"fetchWithQueueAndCache resolves null when aborted while queued"` test to resolve `queued-abort` after the 4 hanging calls complete so the shared `imgRequestQueue` drains `activeCount` back to `0` instead of leaking a slot into subsequent tests.

### Task 2: Pause `useTriggerNavigation` rAF polling when idle or `document.hidden` is true
- Updated `pollGamepadsOnce` in `src/shared/hooks/useTriggerNavigation.ts` to return a `boolean` indicating whether any connected gamepad was seen.
- Added `isDocumentHidden()` and extracted `createGamepadPoller(...)` to manage the rAF lifecycle:
  - Stops scheduling `requestAnimationFrame` and resets controllers when `document.hidden` is true or no connected gamepads are detected (idle).
  - Registers `visibilitychange` on `document` and `gamepadconnected` on `window` to resume polling when visible or when a controller connects.
  - Removes `visibilitychange` and `gamepadconnected` listeners and cancels any pending `rafId` in `cleanupTriggerListeners`.
- Created `src/shared/hooks/useTriggerNavigation.test.ts` covering connected polling, idle pause + `gamepadconnected` resume, `document.hidden` pause + `visibilitychange` resume, and unmount listener cleanup.

## Verification Results

- `npx vitest run src/shared/components/imagePipeline.test.ts src/app/modal/modalChordHandlers.test.ts` -> **23/23 passed** (9/9 `modalChordHandlers.test.ts`, 14/14 `imagePipeline.test.ts` after draining test queue).
- `npx vitest run src/shared/hooks/useTriggerNavigation.test.ts` -> **4/4 passed**.
- `npm run typecheck` (`tsc --noEmit`) -> **passed (0 errors)**.
- `npx eslint src/shared/components/imagePipeline.ts src/shared/components/imagePipeline.test.ts src/app/modal/modalChordHandlers.ts src/shared/hooks/useTriggerNavigation.ts src/shared/hooks/useTriggerNavigation.test.ts` -> **passed (0 errors, 0 warnings)**.
- `python3 scripts/check_file_size.py` -> **passed**.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed leaked queue slot in existing `queued-abort` test**
- **Found during:** Task 1 verification
- **Issue:** In `imagePipeline.test.ts`, `"fetchWithQueueAndCache resolves null when aborted while queued"` previously relied on the first caller's abort removing the queued task from `imgRequestQueue`. Once abort isolation decoupled the shared task from caller A's signal, the 5th task started after the 4 hanging calls released and remained unresolved forever (`activeCount = 1`), starving the next test.
- **Fix:** Updated the mock in that test to resolve `queued-abort` and flush microtasks so `activeCount` returns to `0`.
- **Files modified:** `src/shared/components/imagePipeline.test.ts`

**2. [Rule 3 - Refactor] Extracted `createGamepadPoller` helper for ESLint `max-lines-per-function`**
- **Found during:** Task 2 ESLint check
- **Issue:** Adding idle/visibility throttling inside `useTriggerNavigation` pushed the hook to 118 lines and its `useEffect` callback to 97 lines, exceeding ESLint's 80-line `max-lines-per-function` rule.
- **Fix:** Extracted `createGamepadPoller(...)` above `useTriggerNavigation`.
- **Files modified:** `src/shared/hooks/useTriggerNavigation.ts`

## Commit Status (Blocked by Sibling `.git/index.lock`)

All edits are verified on disk on branch `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits`, but commits could not acquire `.git/index.lock` within 3 minutes because sibling Wave 1 executor 54-02 (PID `29624`) is holding `.git/index.lock` while running `.husky/pre-commit` (`vitest related --maxWorkers=1 --no-file-parallelism`). `--no-verify` was **not** used.

Once `.git/index.lock` clears, commit atomically with:
```bash
git commit --only src/shared/components/imagePipeline.ts src/shared/components/imagePipeline.test.ts src/app/modal/modalChordHandlers.ts -m "fix(54-03): isolate shared imgPending aborts and preserve cache on modal close"
git add src/shared/hooks/useTriggerNavigation.test.ts && git commit --only src/shared/hooks/useTriggerNavigation.ts src/shared/hooks/useTriggerNavigation.test.ts -m "perf(54-03): pause useTriggerNavigation rAF polling when idle or hidden"
git add .planning/phases/54-frontend-core-consolidation-controller-ux-modal-fixes/54-03-SUMMARY.md && git commit --only .planning/phases/54-frontend-core-consolidation-controller-ux-modal-fixes/54-03-SUMMARY.md -m "docs(54-03): add plan summary"
```

## Self-Check: PASSED (code & verification); PENDING (git commits awaiting index.lock)
