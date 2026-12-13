---
phase: 31-foundation-directory-layout-monolith-decomposition
plan: 05
subsystem: ui
tags: [typescript, react, decky-ui, rollup, vitest, architecture, decomposition]

# Dependency graph
requires:
  - phase: 31-01
    provides: Target domain directory layout (`src/{contracts,core,shared,app,features}/`) and `OPTIONAL_FEATURE_IDS` (12 IDs) contract in `py_modules/contracts/features.py`
provides:
  - "`src/contracts/types.ts` with `OPTIONAL_FEATURE_IDS`, `OptionalFeatureId`, and `FeatureStatus`"
  - "`src/core/{bannerBus,themeBus,chords,steamMenu,pluginRuntime}` runtime layer"
  - "`src/shared/{components,hooks,utils}/*` shared primitive barrels"
  - "`src/app/qam/QuickAccessMenu.tsx`, `src/app/overlay/{DeckifyOverlay,SilentBanner,DeckifyOverlayWrapper}.tsx`, `src/app/tv/TvSplitView.tsx`"
  - "Thin `definePlugin()` composition root in `src/index.tsx` (168 lines)"
  - "Transitional re-exports at legacy paths (`src/types.ts`, `src/bannerBus.ts`, `src/chords.ts`, `src/steamMenu.tsx`, `src/utils/themeBus.ts`, `src/components/{DeckifyOverlay,SilentBanner,TvSplitView}.tsx`)"
affects:
  - 31-06
  - phase-32-contracts

# Actuals
actuals:
  tokens: 89394
  tasks: 2
  commits: 2
commits: 2
plan_head_before: 3b4356ee61946c044042ef3c74c1ddcb291dac1a
plan_head_after: dfc0c99adfceb08b6b653e042f6a1a7ad2483bdc

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Shared mutable `runtimeState` container in `src/core/pluginRuntime.tsx` connecting `definePlugin()`, `QuickAccessMenu`, and `DeckifyOverlayWrapper`"
    - "Transitional re-export barrels preserving Vitest `vi.mock()` module paths across `src/components/`, `src/hooks/`, `src/utils/`, and `src/steamMenu.tsx`"

key-files:
  created:
    - src/contracts/types.ts
    - src/core/bannerBus.ts
    - src/core/chords.ts
    - src/core/steamMenu.tsx
    - src/core/themeBus.ts
    - src/core/pluginRuntime.tsx
    - src/shared/components/DeckifyImage.tsx
    - src/shared/components/imagePipeline.ts
    - src/shared/components/Sidebar.tsx
    - src/shared/components/InteractiveRow.tsx
    - src/shared/components/TrackRowItem.tsx
    - src/shared/components/TrackActionModal.tsx
    - src/shared/components/CollectionActionModal.tsx
    - src/shared/components/EqBandFaders.tsx
    - src/shared/components/JamQrModal.tsx
    - src/shared/components/OfflineStatusUI.tsx
    - src/shared/hooks/usePlaybackClock.ts
    - src/shared/hooks/usePlaybackStatus.ts
    - src/shared/hooks/useTriggerNavigation.ts
    - src/shared/hooks/useGrabMoveOrder.ts
    - src/shared/utils/playback.ts
    - src/shared/utils/listNavigation.ts
    - src/shared/utils/triggerController.ts
    - src/shared/utils/accentTheme.ts
    - src/shared/utils/chime.ts
    - src/app/qam/QuickAccessMenu.tsx
    - src/app/overlay/DeckifyOverlay.tsx
    - src/app/overlay/SilentBanner.tsx
    - src/app/overlay/DeckifyOverlayWrapper.tsx
    - src/app/tv/TvSplitView.tsx
  modified:
    - src/types.ts
    - src/bannerBus.ts
    - src/chords.ts
    - src/steamMenu.tsx
    - src/utils/themeBus.ts
    - src/components/DeckifyOverlay.tsx
    - src/components/SilentBanner.tsx
    - src/components/TvSplitView.tsx
    - src/index.tsx

key-decisions:
  - "Kept implementations in `src/components/common/*`, `src/hooks/*`, and `src/utils/*` with `src/shared/*` re-export barrels so existing `vi.mock('./DeckifyImage')`, `vi.mock('./common/InteractiveRow')`, and `vi.mock('../hooks/usePlaybackClock')` test mocks intercept without editing any test file."
  - "Extracted shared RPC callables, chord matcher, and `runtimeState` into `src/core/pluginRuntime.tsx` and `DeckifyOverlayWrapper` into `src/app/overlay/DeckifyOverlayWrapper.tsx` so `src/index.tsx` shrinks from 2,279 lines to 168 lines."

patterns-established:
  - "Thin composition root: `src/index.tsx` only registers `/deckify`, `DeckifyOverlayWrapper`, `QuickAccessMenu`, `registerSteamMenu`, chords, and global event listeners."

requirements-completed:
  - ARCH-01
  - ARCH-02

coverage:
  - id: D1
    description: "Frontend contracts, core runtime buses/chords/steamMenu/pluginRuntime, and shared component/hook/util barrels established under src/{contracts,core,shared}/ with transitional legacy re-exports."
    requirement: "ARCH-01"
    verification:
      - kind: unit
        ref: "pnpm run typecheck && pnpm run lint && pnpm test (36 files, 475 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "src/index.tsx (2,279 lines) decomposed into thin definePlugin() root (168 lines), src/app/qam/QuickAccessMenu.tsx, src/app/overlay/{DeckifyOverlay,SilentBanner,DeckifyOverlayWrapper}.tsx, and src/app/tv/TvSplitView.tsx with single-bundle Rollup output (dist/index.js)."
    requirement: "ARCH-02"
    verification:
      - kind: unit
        ref: "pnpm run build (dist/index.js single bundle) && pnpm test (475/475)"
        status: pass
    human_judgment: false

# Metrics
duration: 6min
completed: 2026-12-03
status: complete
---

# Phase 31 Plan 05: Frontend Domain Layout & `src/index.tsx` Decomposition Summary

**Established `src/{contracts,core,shared,app}/` domain layout and decomposed `src/index.tsx` (2,279 → 168 lines) into `src/core/pluginRuntime.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/app/overlay/*`, and `src/app/tv/TvSplitView.tsx` with all 475 Vitest tests and single-bundle Rollup build passing**

## Performance

- **Duration:** 6 min
- **Started:** 2026-12-03T17:39:32Z
- **Completed:** 2026-12-03T17:45:55Z
- **Tasks:** 2
- **Files modified:** 39

## Accomplishments
- Created `src/contracts/types.ts` with `OPTIONAL_FEATURE_IDS` (12 IDs matching `py_modules/contracts/features.py`), `OptionalFeatureId`, and `FeatureStatus`, with `src/types.ts` as a transitional re-export.
- Moved `bannerBus.ts`, `chords.ts`, `steamMenu.tsx`, and `themeBus.ts` into `src/core/` with transitional re-exports at their legacy paths, and created `src/shared/{components,hooks,utils}/*` barrels.
- Moved `DeckifyOverlay.tsx`, `SilentBanner.tsx` to `src/app/overlay/` and `TvSplitView.tsx` to `src/app/tv/` with transitional re-exports in `src/components/`.
- Extracted QAM UI (`PinnedPill` + `QuickAccessMenu`) into `src/app/qam/QuickAccessMenu.tsx`, shared runtime/chords/RPCs into `src/core/pluginRuntime.tsx`, and `DeckifyOverlayWrapper` into `src/app/overlay/DeckifyOverlayWrapper.tsx`, reducing `src/index.tsx` from 2,279 lines to 168 lines.
- Verified `tsc --noEmit`, `eslint src/` (0 errors), all 36 Vitest test suites (475/475 tests), zero `flow-children="row"` occurrences, and single-bundle `dist/index.js` Rollup build.

## Task Commits

Each task was committed atomically:

1. **Task 1: Populate src/contracts/, src/core/, and src/shared/ with transitional legacy re-exports** - `cb5fc49` (feat)
2. **Task 2: Decompose src/index.tsx (2,279 lines) into thin definePlugin() root + src/app/qam/QuickAccessMenu.tsx & overlay/tv shells** - `dfc0c99` (refactor)

## Files Created/Modified
- `src/contracts/types.ts` - Shared TypeScript interfaces plus `OPTIONAL_FEATURE_IDS`, `OptionalFeatureId`, and `FeatureStatus`
- `src/core/{bannerBus,chords,steamMenu,themeBus,pluginRuntime}.ts(x)` - Core event buses, gamepad chords, Steam main menu patch, and shared plugin runtime/RPCs
- `src/shared/{components,hooks,utils}/*` - Shared UI, hook, and utility barrels
- `src/app/qam/QuickAccessMenu.tsx` - Quick Access Menu sidebar component extracted from `src/index.tsx`
- `src/app/overlay/{DeckifyOverlay,SilentBanner,DeckifyOverlayWrapper}.tsx` - Gamescope HUD overlay, silent banner, and overlay wrapper
- `src/app/tv/TvSplitView.tsx` - 10-foot Docked TV Split-View component
- `src/index.tsx` - Thin `definePlugin()` composition root (168 lines)
- `src/types.ts`, `src/bannerBus.ts`, `src/chords.ts`, `src/steamMenu.tsx`, `src/utils/themeBus.ts`, `src/components/{DeckifyOverlay,SilentBanner,TvSplitView}.tsx` - Transitional re-exports

## Decisions Made
- Kept implementations in `src/components/common/*`, `src/hooks/*`, and `src/utils/*` with `src/shared/*` re-export barrels so all existing `vi.mock(...)` relative paths in `*.test.ts(x)` continue to intercept without modifying any test files.
- Extracted `runtimeState`, RPC callables, and chord listener into `src/core/pluginRuntime.tsx` and `DeckifyOverlayWrapper` into `src/app/overlay/DeckifyOverlayWrapper.tsx` to keep `src/index.tsx` well under the 400-line target (168 lines).

## Deviations from Plan

None - plan executed as specified.

## Issues Encountered
- Initial Task 1 attempt relocated `src/components/common/*` implementations out of `src/components/common/`, which broke relative `vi.mock("./DeckifyImage")` and `vi.mock("../hooks/usePlaybackClock")` in 5 test files. Resolved by keeping the implementations in `src/components/common/*`, `src/hooks/*`, and `src/utils/*` and exposing `src/shared/*` as re-export barrels, restoring 475/475 passing tests without touching any test files.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Frontend `src/{contracts,core,shared,app}/` layout and thin `src/index.tsx` are ready for `31-06` (`DeckifyExpandedModal.tsx` decomposition, `src/features/*` relocation, and `SettingsTab` runtime kill-switches).

## Self-Check: PASSED
- Key files verified on disk (`src/contracts/types.ts`, `src/core/pluginRuntime.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/app/overlay/DeckifyOverlay.tsx`, `src/app/overlay/SilentBanner.tsx`, `src/app/overlay/DeckifyOverlayWrapper.tsx`, `src/app/tv/TvSplitView.tsx`, `src/index.tsx`, `dist/index.js`).
- Commits `cb5fc49` and `dfc0c99` verified in git history.

---
*Phase: 31-foundation-directory-layout-monolith-decomposition*
*Completed: 2026-12-03*
