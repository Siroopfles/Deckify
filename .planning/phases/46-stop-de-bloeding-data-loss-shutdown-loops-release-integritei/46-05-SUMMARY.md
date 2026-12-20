---
phase: 46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei
plan: 05
subsystem: ui
tags: [pocket-mode, gamescope, gamepad, playlist-cleaner, onboarding, focus-management]
requires: []
provides:
  - "Pocket Mode dual unlock (2s touch-hold with pointerId capture + 2s gamepad L1+R1 hold + keyboard fallback) with suspend/blur/visibility resets"
  - "Gamescope SetComposition(1) kept active whenever pocketModeActive is true"
  - "Strict integer position validation and position:uri deduplication in PlaylistCleanerModal"
  - "OnboardingWizardModal initial focus, Escape/cancel dismissal, and focus restoration"
affects:
  - src/app/overlay/PocketModeOverlay.tsx
  - src/app/overlay/DeckifyOverlayWrapper.tsx
  - src/features/library/PlaylistCleanerModal.tsx
  - src/features/onboarding/OnboardingWizardModal.tsx
tech-stack:
  added: []
  patterns:
    - "useOnboardingFocusRestore mirroring useCleanerFocusRestore for safe modal focus entry/restore and vgp_oncancel/Escape handling"
    - "parseValidPosition strict non-negative integer guard replacing unsafe ?? 0 fallbacks"
    - "pointerId tracking with try/catch setPointerCapture/releasePointerCapture for synthetic test compatibility"
    - "Monotonic clock delta > 500ms suspend/wake reset guard"
key-files:
  created:
    - src/features/library/PlaylistCleanerModal.test.tsx
  modified:
    - src/app/overlay/PocketModeOverlay.tsx
    - src/app/overlay/PocketModeOverlay.test.tsx
    - src/app/overlay/DeckifyOverlayWrapper.tsx
    - src/app/overlay/DeckifyOverlayWrapper.test.tsx
    - src/features/library/PlaylistCleanerModal.tsx
    - src/features/onboarding/OnboardingWizardModal.tsx
    - src/features/onboarding/OnboardingWizardModal.test.tsx
key-decisions:
  - "Added a secondary pocket-mode-gamepad-hint span rather than mutating i18n keys outside plan files_modified, preserving existing unlockHint test expectations while displaying the dual-unlock hint."
  - "Subscribes to L1+R1 via SteamClient.Input.RegisterForControllerInputMessages, falling back to RegisterForControllerStateChanges and FocusNavController.m_rgGamepadInputSources."
  - "Exported parseValidPosition, normalizeDuplicates, normalizeDeadTracks, and collectSelectedCleanerItems from PlaylistCleanerModal.tsx for direct unit testing."
patterns-established:
  - "Dual unlock with monotonic suspend-jump protection for full-screen overlays"
  - "Strict non-negative integer position validation before playlist DELETE payloads"
requirements-completed:
  - APP-07
  - APP-08
  - APP-09
  - FE-FEAT-01
  - FE-FEAT-06
plan_head_before: 9936772
plan_head_after: a022ff3
commits: 2
actuals:
  tasks: 2
  commits: 2
status: complete
completed: 2026-12-15
---

# Phase 46 Plan 05: Pocket Mode Dual Unlock, Gamescope Composition, Playlist Cleaner & Onboarding Focus Summary

**Dual-unlock Pocket Mode (`L1+R1` + `pointerId` touch-hold + keyboard fallback) with suspend-jump resets, persistent Gamescope composition, strict PlaylistCleaner position validation/deduplication, and OnboardingWizardModal focus/Escape handling.**

## Performance

- **Duration:** ~3m
- **Started:** 2026-12-15T18:14:18Z
- **Completed:** 2026-12-15T18:17:00Z
- **Tasks:** 2
- **Files modified:** 8 (1 created, 7 modified)

## Accomplishments

- Implemented dual unlock in `PocketModeOverlay.tsx` (`APP-07`, `APP-09`):
  - Retained existing keyboard fallback (`y` / `b+a`) and monotonic `nowMs()` clock.
  - Added 2-second gamepad `L1+R1` hold unlock (`GAMEPAD_BUTTON.BUMPER_LEFT` + `GAMEPAD_BUTTON.BUMPER_RIGHT`) supporting `SteamClient.Input.RegisterForControllerInputMessages`, `RegisterForControllerStateChanges`, and `FocusNavController.m_rgGamepadInputSources` with clean handle teardown on unmount.
  - Tracked active `pointerId` with `try/catch` `setPointerCapture` / `releasePointerCapture`, ignoring mismatched pointer up/cancel/leave events.
  - Reset hold progress and pressed inputs on `document` `visibilitychange`, `window` `blur`, `pointercancel`, and monotonic tick delta jumps `> 500ms`.
  - Displayed dual-unlock hint (`pocket-mode-gamepad-hint`) alongside the existing hint and progress ring.
- Updated `DeckifyOverlayWrapper.tsx` (`APP-08`) to derive `pocketModeActive` unconditionally before `useGamescopeNotificationComposition` and pass `anyHudVisible || pocketModeActive`, keeping Gamescope `SetComposition(1)` active while Pocket Mode is shown over games.
- Hardened `PlaylistCleanerModal.tsx` (`FE-FEAT-01`):
  - Added `parseValidPosition` (`typeof raw === "number" && Number.isInteger(raw) && raw >= 0`) and removed both `entry.position ?? 0` fallbacks in `normalizeDuplicates` and `normalizeDeadTracks` (and guarded `keep_position`).
  - Added `collectSelectedCleanerItems` deduplicating by `${position}:${uri}` via `Set<string>` and excluding invalid positions and local tracks.
- Hardened `OnboardingWizardModal.tsx` (`FE-FEAT-06`):
  - Added `useOnboardingFocusRestore` (mirroring `useCleanerFocusRestore`) to save `document.activeElement`, move initial focus into the wizard on mount, listen for `vgp_oncancel` and `window` `Escape` keydown, clean up listeners on unmount, and restore previous focus.
  - Wired `onCancelButton={onClose}` on the `<Focusable>` wizard card.

## Task Commits

1. **Task 1: Pocket Mode dual unlock, pointer capture, suspend resets & Gamescope composition** - `7e5e113` (`fix(46-05): add pocket mode dual unlock, suspend resets, and gamescope composition`)
2. **Task 2: PlaylistCleaner position validation/dedup & Onboarding focus/Escape** - `a022ff3` (`fix(46-05): validate playlist cleaner positions and add onboarding focus/escape`)

## Files Created/Modified

- `src/app/overlay/PocketModeOverlay.tsx` - Dual unlock (`L1+R1` + `pointerId` touch-hold + keyboard fallback), suspend/blur/visibility resets, dual-unlock hint.
- `src/app/overlay/PocketModeOverlay.test.tsx` - Added tests for `pointerId` capture/mismatch, `L1+R1` FocusNavController unlock/cleanup, and `visibilitychange`/`blur`/`pointercancel`/`>500ms` delta jump resets (10/10 pass).
- `src/app/overlay/DeckifyOverlayWrapper.tsx` - Moved `pocketModeActive` state above `useGamescopeNotificationComposition` and included it in `anyHudVisible`.
- `src/app/overlay/DeckifyOverlayWrapper.test.tsx` - Added test asserting `SetComposition(1)` when `pocketModeActive` is `true` with no other HUD banner visible (10/10 pass).
- `src/features/library/PlaylistCleanerModal.tsx` - Added strict `parseValidPosition` and `collectSelectedCleanerItems` deduplication.
- `src/features/library/PlaylistCleanerModal.test.tsx` - New unit test suite for position validation, invalid-entry exclusion, and `${position}:${uri}` deduplication (4/4 pass).
- `src/features/onboarding/OnboardingWizardModal.tsx` - Added `useOnboardingFocusRestore` and `onCancelButton={onClose}`.
- `src/features/onboarding/OnboardingWizardModal.test.tsx` - Extended mocks with `useRef`/cleanups and added test for initial focus, `Escape`, `onCancelButton`, and focus restoration on unmount (8/8 pass).

## Verification Results

- `pnpm test -- src/app/overlay/PocketModeOverlay.test.tsx src/app/overlay/DeckifyOverlayWrapper.test.tsx`: **20/20 passed**
- `pnpm test -- src/features/library/PlaylistCleanerModal.test.tsx src/features/onboarding/OnboardingWizardModal.test.tsx`: **12/12 passed**
- Pre-commit hooks (`gitleaks`, `eslint` on staged files, `tsc --noEmit`, affected `vitest`):
  - Task 1 (`7e5e113`): **58/58 affected tests passed**, 0 leaks, 0 TS/ESLint errors
  - Task 2 (`a022ff3`): **76/76 affected tests passed**, 0 leaks, 0 TS/ESLint errors
- `pnpm lint`: **0 errors** (124 warnings)

## Deviations from Plan

- **[Rule 3 - Scope Boundary]** Did not modify `src/i18n/en.ts` (outside `files_modified`); added a dedicated `data-testid="pocket-mode-gamepad-hint"` secondary hint element inside `PocketModeOverlay.tsx` so both unlock methods are clearly shown without altering existing i18n keys or breaking the existing `pocket-mode-hint` test assertion.
- **[Minor Adjustment]** Added React/JSX runtime and `react-icons/fa` mocks to the new `src/features/library/PlaylistCleanerModal.test.tsx` matching `OnboardingWizardModal.test.tsx` so Vitest can import `PlaylistCleanerModal.tsx` in the project's node test environment.

## Known Stubs

None.

## Self-Check: PASSED

- All 8 source/test files present and committed in `7e5e113` and `a022ff3`.
- Unrelated dirty `.planning/STATE.md`, `.planning/state.json`, and untracked `Deckify Complete Audit Report.md` left untouched.
