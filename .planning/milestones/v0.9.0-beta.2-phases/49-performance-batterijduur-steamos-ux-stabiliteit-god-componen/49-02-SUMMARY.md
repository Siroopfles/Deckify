---
phase: 49-performance-batterijduur-steamos-ux-stabiliteit-god-componen
plan: 02
subsystem: frontend-critical
tags: [gamepad, steam-menu, oauth-qr, spectrum, overlay-ipc, lyrics, abort-controller]
requires: []
provides:
  - "Multi-gamepad trigger tracking with vgp_onbuttonup re-arming (SH-01, D-14)"
  - "Disposed-flag passthrough in steamMenu patches (FE-CORE-05)"
  - "AccountsCard OAuth QR modal reusing landing_url with error toasting (APP-05, D-15)"
  - "Leaf-isolated SpectrumVisualizer with adaptive throttle and hidden pause (APP-06, D-06)"
  - "Idle-stopped SetComposition(1) and guarded 4s overlay status poll (APP-10, D-07)"
  - "useRef AbortController cleanup in ArtistsTab/LyricsTab (FE-FEAT-03)"
  - "Non-doubling NetEase YRC timestamps and parenthesized word parsing (FE-FEAT-04)"
  - "Muted volume 0 preservation via nullish coalescing (FE-FEAT-05)"
affects:
  - src/shared/hooks/useTriggerNavigation.ts
  - src/core/steamMenu.tsx
  - src/features/settings/AccountsCard.tsx
  - src/app/tv/TvSplitView.tsx
  - src/app/overlay/DeckifyOverlayWrapper.tsx
  - src/features/library/ArtistsTab.tsx
  - src/features/playback/LyricsTab.tsx
  - src/features/playback/lyricsParsing.ts
  - src/features/playback/NowPlayingTab.tsx
  - src/phase49Critical.test.ts
tech-stack:
  added: []
  patterns:
    - "Per-controller TriggerController Map keyed by source ID"
    - "Leaf-component hook isolation with visibilitychange/eco throttling"
    - "Disposed-flag closure passthrough for stacked React fiber patches"
key-files:
  created:
    - src/phase49Critical.test.ts
  modified:
    - src/shared/hooks/useTriggerNavigation.ts
    - src/core/steamMenu.tsx
    - src/features/settings/AccountsCard.tsx
    - src/app/tv/TvSplitView.tsx
    - src/app/overlay/DeckifyOverlayWrapper.tsx
    - src/features/library/ArtistsTab.tsx
    - src/features/playback/LyricsTab.tsx
    - src/features/playback/lyricsParsing.ts
    - src/features/playback/NowPlayingTab.tsx
    - src/core/pluginRuntime.test.tsx
    - src/app/tv/TvSplitView.test.tsx
decisions:
  - "D-14: Track TriggerController per controller ID across getGamepads, FocusNavController.m_rgGamepadInputSources, and vgp_onbuttondown/vgp_onbuttonup so secondary controllers never reset active trigger hold state."
  - "D-15: Reuse QRCodeSVG in AccountsCard via an in-component OAuthQrModal displaying res.landing_url, closing on Escape or profiles_changed, and toasting errors/rejections."
  - "D-06: Move useSpectrumBands into SpectrumVisualizer leaf with 16ms active / 66ms eco throttle and 0 Hz pause when disabled, paused, animationsSuspended, or document.hidden."
  - "D-07: Remove the unconditional 500ms SetComposition(1) interval in DeckifyOverlayWrapper and guard the 4s status poll with inFlight, ecoPaused, and document.hidden."
metrics:
  completed: 2026-12-20
status: complete
actuals:
  tasks: 3
  commits: 3
  plan_head_before: c74251bce87ed36d23fe23ee8cca71c309d5af68
  plan_head_after: 11d1d0dae7d069167e1af025ee2d6ec4ac5e7673
---

# Phase 49 Plan 02: Frontend Wave 1 Critical Fixes Summary

Eliminated all 8 frontend CRITICAL defects (`FE-CORE-05`, `APP-05`, `APP-06`, `APP-10`, `FE-FEAT-03`, `FE-FEAT-04`, `FE-FEAT-05`, `SH-01`) with atomic commits, gitleaks/eslint/tsc pre-commit gates passing, and regression tests in `src/phase49Critical.test.ts`.

## Commits

- `7740dadb` — `fix(49-02): isolate multi-gamepad triggers and neutralize disposed steamMenu patches`
  - `src/shared/hooks/useTriggerNavigation.ts` (`SH-01`, `D-14`): Replaced single shared `TriggerController` with a `Map<string, TriggerController>` keyed by controller ID across `navigator.getGamepads()`, all `FocusNavController.m_rgGamepadInputSources`, and `vgp_onbuttondown`/`vgp_onbuttonup` so secondary controllers never reset controller 0 and released triggers re-arm cleanly.
  - `src/core/steamMenu.tsx` (`FE-CORE-05`): Added a `disposed` flag checked at the top of `wrapper` and `innerWrapper` so disposed patches act as pure passthroughs even across stacked patches or evicted fiber entries.
  - `src/phase49Critical.test.ts`: Added 12 Vitest regression tests covering all 8 fixes.
- `f3d5279e` — `fix(49-02): fix Add Account QR modal, isolate TvSplitView spectrum, stop idle overlay IPC`
  - `src/features/settings/AccountsCard.tsx` (`APP-05`, `D-15`): Handled `startOAuth("qr", "add_account")` return value in both `handleAddAccount` and `handleReauth`, opening `OAuthQrModal` with `QRCodeSVG` and `res.landing_url`, auto-closing on `profiles_changed`, and surfacing errors via `showToast`.
  - `src/app/tv/TvSplitView.tsx` (`APP-06`, `D-06`): Removed `useSpectrumBands()` from `TvSplitView` root and isolated it inside `SpectrumVisualizer` with adaptive throttling (`16ms` active, `66ms` eco, `0 Hz` when disabled/paused/suspended/`document.hidden`).
  - `src/app/overlay/DeckifyOverlayWrapper.tsx` (`APP-10`, `D-07`): Removed the unconditional 500ms `SetComposition(1)` interval and added `inFlight`, `ecoPaused`, and `document.hidden` guards to the 4s status poller.
  - `src/core/pluginRuntime.test.tsx`, `src/app/tv/TvSplitView.test.tsx`: Updated two existing test expectations (see Deviations below).
- `11d1d0da` — `fix(49-02): fix AbortController refs, NetEase YRC timestamps, and muted volume 0`
  - `src/features/library/ArtistsTab.tsx`, `src/features/playback/LyricsTab.tsx` (`FE-FEAT-03`): Replaced plain object `{ current: null }` `controllerRef` with `useRef<AbortController | null>(null)` and abort cleanup on unmount.
  - `src/features/playback/lyricsParsing.ts` (`FE-FEAT-04`): Detected absolute NetEase YRC word timestamps (`>= line startMs`) so `start_ms` is not doubled by `startMs + rawStart`, and updated `KLYRIC_WORD_RE` lookahead so parenthesized words are preserved.
  - `src/features/playback/NowPlayingTab.tsx` (`FE-FEAT-05`): Changed `status?.volume || 50` to `status?.volume ?? 50`.

## Verification Results

- `npx vitest run src/phase49Critical.test.ts` — **12/12 passed**
- `npx tsc --noEmit` — **exit 0**
- Pre-commit hooks (gitleaks + eslint + `tsc --noEmit` + affected Vitest suites) passed on every commit:
  - Task 1 (`7740dadb`): 10/10 test files, **128/128 tests passed**
  - Task 2 (`f3d5279e`): 7/7 test files, **155/155 tests passed**
  - Task 3 (`11d1d0da`): 9/9 test files, **111/111 tests passed**

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Updated stale test assertions in `pluginRuntime.test.tsx` and `TvSplitView.test.tsx`**
- **Found during:** Task 2 pre-commit hook
- **Issue:**
  - `src/core/pluginRuntime.test.tsx` asserted the removed `APP-10` bug (`vi.advanceTimersByTime(500); expect(mockSetComposition).toHaveBeenCalledWith(1, [], 0)`).
  - `src/app/tv/TvSplitView.test.tsx` uses a flat global `stateValues` cursor in `expandTree`, which collided after `useSpectrumBands` moved into `SpectrumVisualizer` when switching `visualizerStyle` across branches (`left_bars` -> `bottom_strip` -> `left_bars`).
- **Fix:** Updated `pluginRuntime.test.tsx` to assert `expect(mockSetComposition).not.toHaveBeenCalled()` after 500ms, and reset the mock hook slots (`stateValues`, `refValues`, `effectSlots`) in `TvSplitView.test.tsx` when remounting `SpectrumVisualizer` in a different branch.
- **Files modified:** `src/core/pluginRuntime.test.tsx`, `src/app/tv/TvSplitView.test.tsx`
- **Commit:** `f3d5279e`

## Self-Check: PASSED

- All 3 commits (`7740dadb`, `f3d5279e`, `11d1d0da`) are ancestors of HEAD.
- `src/phase49Critical.test.ts` exists and passes.
- `STATE.md` and `ROADMAP.md` were left untouched per orchestrator instructions.
