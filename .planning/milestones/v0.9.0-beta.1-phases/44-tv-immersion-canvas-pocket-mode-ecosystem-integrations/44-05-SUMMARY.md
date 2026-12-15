---
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
plan: 05
subsystem: ui
tags: [overlay, tv-mini-hud, spotify-canvas, pocket-mode, oled, qam, settings, react, vitest]

requires:
  - phase: 44-04
    provides: RPC contracts (getTrackCanvas, enterPocketMode, exitPocketMode), 9-locale i18n keys (tvMiniHud.*, canvas.*, pocketMode.*), and unbound pocket_mode chord action
provides:
  - DeckifyOverlay compact/tv-corner 10-foot display mode, alwaysVisible bypass, and opt-in https:// Canvas video slot with instant static fallback
  - DeckifyOverlayWrapper tv_mini_hud_mode derivation, eco_status_changed suppression, Canvas fetch, and PocketModeOverlay global mount
  - Pure-black OLED PocketModeOverlay fullscreen input lock with deterministic 2000ms hold-to-unlock (Y, B+A, or pointer hold)
  - Opt-in Spotify Canvas playback with Eco-Mode/onError static fallback in TvSplitView and NowPlayingTab
  - TV Mini-HUD and Pocket Mode quick-actions in QuickAccessMenu and NowPlayingTab
  - Declarative TV Corner Mini-HUD and Spotify Canvas settings cards in AppearanceHudCategory
affects: [44-06, overlay, tv-mode, qam, settings]

tech-stack:
  added: []
  patterns:
    - Opt-in https:// <video muted loop autoPlay playsInline> Canvas slot with immediate onError fallback to static DeckifyImage
    - Eco-Mode suppression via eco_status_changed / animationsSuspended
    - Hook slot-order preservation in DeckifyOverlayWrapper for mock-hook unit test stability
    - Pure #000000 OLED fullscreen overlay with ref-stabilized 2000ms hold timer and chord pass-through

key-files:
  created:
    - src/app/overlay/PocketModeOverlay.tsx
    - src/app/overlay/PocketModeOverlay.test.tsx
  modified:
    - src/contracts/types.ts
    - src/app/overlay/DeckifyOverlay.tsx
    - src/app/overlay/DeckifyOverlayWrapper.tsx
    - src/app/overlay/DeckifyOverlay.test.tsx
    - src/app/tv/TvSplitView.tsx
    - src/app/tv/TvSplitView.test.tsx
    - src/features/playback/NowPlayingTab.tsx
    - src/features/playback/NowPlayingTab.test.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - src/features/settings/AppearanceHudCategory.tsx

key-decisions:
  - "Added optional tv_mini_hud_mode, tv_mini_hud_always_visible, canvas_enabled, and canvas_overlay_enabled fields to EngineSettings in src/contracts/types.ts so TypeScript typecheck aligns with backend contracts."
  - "Kept Phase 44 hooks in DeckifyOverlayWrapper placed after existing hooks (and tracked tvConnected via a plain module-level box) to preserve flat mock-hook slot indices in DeckifyOverlayWrapper.test.tsx and pluginRuntime.test.tsx."
  - "Stabilized PocketModeOverlay keydown/keyup effect dependencies to [active] with refs so progress tick re-renders never reset the active hold timer."
  - "Used commit grouping of Task 1+2 (ead961f) and Task 3 (0cf3668) because the repo pre-commit hook runs tsc --noEmit and full vitest across the working tree and DeckifyOverlayWrapper imports PocketModeOverlay."

patterns-established:
  - "Canvas video rendering strictly requires opt-in + https:// URL + !ecoActive, resetting error state on track/URL change."
  - "All new horizontal control groups use flow-children='horizontal' and all new user-facing labels use useTranslation()."

requirements-completed: [ECO-01, ECO-02, ECO-03]

duration: 24min
completed: 2026-12-14
status: complete
actuals:
  tasks: 3
  commits: 2
  plan_head_before: 9c9f77fed596cb10de86a809740f2a8ac9cbd28e
  plan_head_after: 0cf3668d3d1ccfefa8c77c46ff6a7acb7e81acbb
---

# Phase 44 Plan 05: TV Mini-HUD, Spotify Canvas & OLED Pocket Mode Summary

**Extended DeckifyOverlay with tv-corner 10-foot mini-HUD and opt-in Canvas fallback, built pure-black OLED PocketModeOverlay with 2000ms hold-to-unlock, and wired all ECO-01..ECO-03 controls into TvSplitView, NowPlayingTab, QuickAccessMenu, and AppearanceHudCategory.**

## Performance

- **Duration:** ~24 min
- **Completed:** 2026-12-14
- **Tasks:** 3 completed
- **Commits:** 2 (`ead961f`, `0cf3668`)
- **Files created/modified:** 12 (2 created, 10 modified)

## Accomplishments
- Extended `DeckifyOverlay` with `displayMode?: "compact" | "tv-corner"`, `alwaysVisible?: boolean`, `canvasUrl?: string | null`, and `ecoActive?: boolean` while preserving `pointerEvents: "none"` and `DeckifyErrorBoundary mode="silent"`.
- Extended `DeckifyOverlayWrapper` to derive `displayMode` from `tv_mini_hud_mode` / `tv_context.is_tv_connected` / `tv_layout_override`, subscribe to `eco_status_changed`, fetch `getTrackCanvas` only when opted in and not in Eco-Mode, and mount `PocketModeOverlay` globally for `deckify:pocket_mode_toggle` and `pocket_mode_changed` events.
- Created `PocketModeOverlay.tsx` with pure `#000000` fullscreen OLED surface (`zIndex: 10050`, `data-testid="pocket-mode-overlay"`), SVG circular progress ring, stray click capture, and deterministic 2000ms hold-to-unlock (`Y`, `B+A`, or pointer hold) without intercepting volume/skip keys.
- Wired opt-in Canvas `<video>` (with Eco-Mode suppression and instant `onError` static fallback) into `TvSplitView` and `NowPlayingTab`, added Pocket Mode entry buttons in `NowPlayingTab` and `QuickAccessMenu`, added a 1-click TV Mini-HUD toggle in `QuickAccessMenu`, and added TV Corner Mini-HUD + Spotify Canvas settings cards in `AppearanceHudCategory`.
- Added unit tests covering `tv-corner` sizing, `alwaysVisible` bypass, Canvas opt-in/HTTPS/Eco-Mode gating and `onError` fallback, and Pocket Mode lock/reset/unlock/chord pass-through/cleanup.

## Task Commits

1. **Task 1 & Task 2:** `ead961f` — `feat(44-05): add tv-corner mini-HUD, Canvas fallback, and OLED PocketModeOverlay`
2. **Task 3:** `0cf3668` — `feat(44-05): wire Canvas, TV Mini-HUD, and Pocket Mode across UI surfaces`

## Verification Results

- `pnpm exec vitest run src/app/overlay/DeckifyOverlay.test.tsx src/app/overlay/PocketModeOverlay.test.tsx src/app/tv/TvSplitView.test.tsx` → **3 passed, 48/48 tests passed**
- Pre-commit hooks on both commits passed: `gitleaks` (0 leaks), `codegen:check` (0 drifted files), `eslint`, `tsc --noEmit`, full `vitest run` (**62/62 files, 652/652 tests passed**), and `rollup -c` production build.
- Verified zero occurrences of `flow-children="row"` across all modified files.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added missing Phase 44 fields to `EngineSettings` in `src/contracts/types.ts`**
- **Found during:** Task 1 pre-commit `tsc --noEmit`
- **Issue:** `tv_mini_hud_mode`, `tv_mini_hud_always_visible`, `canvas_enabled`, and `canvas_overlay_enabled` were present in `src/contracts/rpc.ts` and backend contracts but absent on `EngineSettings` in `src/contracts/types.ts`.
- **Fix:** Added the 4 optional fields to `EngineSettings`.
- **Commit:** `ead961f`

**2. [Rule 1 - Bug] Stabilized `PocketModeOverlay` hold effect dependencies**
- **Found during:** Task 2 (`PocketModeOverlay.test.tsx`)
- **Issue:** Putting `startHold`/`stopHold` in `useEffect` deps caused effect cleanup on progress tick re-renders under mock-hook tests, prematurely resetting the hold timer.
- **Fix:** Stored `startHold`, `stopHold`, and `safeDuration` in refs and depended only on `[active]`.
- **Commit:** `ead961f`

**3. [Rule 1 - Bug] Preserved hook slot order in `DeckifyOverlayWrapper` & added `FaMoon` mock in `NowPlayingTab.test.tsx`**
- **Found during:** Full pre-commit `vitest run`
- **Issue:** Inserting `useState`/`useRef` hooks before `useOverlayLyricsSync` shifted slot indices in `DeckifyOverlayWrapper.test.tsx` and `pluginRuntime.test.tsx`; `NowPlayingTab.test.tsx` mocked `react-icons/fa` without `FaMoon`.
- **Fix:** Moved Phase 44 hooks after `useGamescopeNotificationComposition`, tracked `tvConnected` via a module-level box, and added `FaMoon` to the `react-icons/fa` mock in `NowPlayingTab.test.tsx`.
- **Commits:** `ead961f`, `0cf3668`

## Self-Check: PASSED
- All created and modified files exist on disk.
- Both commits (`ead961f`, `0cf3668`) are ancestors of `HEAD`.
- All 62 test files / 652 tests and production `rollup -c` build passed.
