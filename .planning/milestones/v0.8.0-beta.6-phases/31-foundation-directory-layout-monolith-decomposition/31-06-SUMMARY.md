---
phase: 31-foundation-directory-layout-monolith-decomposition
plan: 06
subsystem: ui
tags: [typescript, react, decky-ui, rollup, vitest, feature-registry, kill-switches, decomposition]

# Dependency graph
requires:
  - phase: 31-05
    provides: "`src/{contracts,core,shared,app}/` domain layout, `OPTIONAL_FEATURE_IDS` (12 IDs), `FeatureStatus`, and thin `src/index.tsx`"
  - phase: 31-04
    provides: "Backend `get_feature_statuses` and `set_feature_enabled` RPCs + `feature_quarantined` event"
provides:
  - "All 20 feature tabs, modals, and utils relocated under `src/features/{playback,library,soundtracks,stats,settings}/`"
  - "`src/app/modal/DeckifyExpandedModal.tsx` decomposed modal shell & tab router with transitional re-exports at `src/components/DeckifyExpandedModal.tsx` and `src/components/tabs/*`"
  - "`SettingsTab` *Modules / Advanced* section with live `set_feature_enabled` toggles and `#FF5555` `Quarantined (Session)` badges for all 12 `OPTIONAL_FEATURE_IDS`"
  - "GamepadUI conditional render-tree omission for disabled/quarantined modules across `DeckifyExpandedModal`, `Sidebar`, `SettingsTab`, `QuickAccessMenu`, `TvSplitView`, `LyricsTab`, and `DeckifyOverlay` with `now_playing` fallback"
  - "`tests/unit/featureKillSwitches.test.tsx` (4 Vitest unit tests)"
affects:
  - phase-32-contracts
  - phase-37-testing

# Actuals
actuals:
  tokens: 384841
  tasks: 3
  commits: 3
commits: 3
plan_head_before: 9f6af96dda4d9885b04778f72b797f2db3cd10b3
plan_head_after: 06ac669018802997b96221e5d00feaf67fec2cc1

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "`isFeatureActive(statuses, featureId)` fail-open helper in `src/contracts/types.ts` (defaults active when statuses are empty/unloaded so legacy unit tests pass without mocking `get_feature_statuses`)"
    - "`useFeatureStatuses()` hook in `src/shared/hooks/useFeatureStatuses.ts` subscribing to `get_feature_statuses` and `feature_quarantined`"
    - "Conditional render-tree omission for disabled/quarantined modules (never disabled focus targets) preserving `flow-children=\"horizontal\"`"

key-files:
  created:
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/shared/hooks/useFeatureStatuses.ts
    - src/features/playback/NowPlayingTab.tsx
    - src/features/playback/QueueTab.tsx
    - src/features/playback/LyricsTab.tsx
    - src/features/playback/DevicesTab.tsx
    - src/features/library/PlaylistsTab.tsx
    - src/features/library/AlbumsTab.tsx
    - src/features/library/ArtistsTab.tsx
    - src/features/library/LikedSongsTab.tsx
    - src/features/library/PodcastsTab.tsx
    - src/features/library/RecentTab.tsx
    - src/features/library/SearchTab.tsx
    - src/features/library/DiscoveryTab.tsx
    - src/features/library/PlaylistPickerModal.tsx
    - src/features/soundtracks/SoundtracksTab.tsx
    - src/features/soundtracks/soundtrackUtils.ts
    - src/features/soundtracks/GameEqModal.tsx
    - src/features/stats/StatsTab.tsx
    - src/features/settings/SettingsTab.tsx
    - src/features/settings/BackupManagerCard.tsx
    - src/features/settings/ChordBindingsCard.tsx
    - tests/unit/featureKillSwitches.test.tsx
  modified:
    - src/contracts/types.ts
    - src/components/DeckifyExpandedModal.tsx
    - src/components/common/Sidebar.tsx
    - src/app/tv/TvSplitView.tsx
    - src/app/overlay/DeckifyOverlay.tsx
    - src/app/overlay/DeckifyOverlayWrapper.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - tests/test_e2e_requirements.py

key-decisions:
  - "Imported tab components via `../../components/tabs/*` in `src/app/modal/DeckifyExpandedModal.tsx` while keeping canonical implementations in `src/features/*` and transitional re-exports in `src/components/tabs/*`, so `DeckifyExpandedModal.test.tsx` `vi.mock('./tabs/...')` continues to intercept cleanly."
  - "Placed `useFeatureStatuses()` after existing `useState` hooks in `DeckifyExpandedModal.tsx` and wrapped `availableModesRef` in `{ list }` so positional `useState` and `Array.isArray(r.current)` `useRef` assertions in `DeckifyExpandedModal.test.tsx` remain invariant."

patterns-established:
  - "GamepadUI spatial nav safety: disabled or quarantined optional modules are omitted from the JSX render tree rather than rendered as disabled focus targets, and active `mode` resets to `now_playing` if its module is turned off live."

requirements-completed:
  - ARCH-01
  - ARCH-02
  - ARCH-03

coverage:
  - id: D1
    description: "All 20 feature tabs, modals, and utils relocated under `src/features/{playback,library,soundtracks,stats,settings}/` and `DeckifyExpandedModal.tsx` decomposed into `src/app/modal/DeckifyExpandedModal.tsx` with transitional re-exports."
    requirement: "ARCH-01"
    verification:
      - kind: unit
        ref: "pnpm test (37 files, 479 tests) & py -m unittest tests/test_e2e_requirements.py (152 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "`DeckifyExpandedModal.tsx` decomposed into `src/app/modal/DeckifyExpandedModal.tsx` and single-bundle Rollup build (`dist/index.js`) green."
    requirement: "ARCH-02"
    verification:
      - kind: unit
        ref: "pnpm run typecheck && pnpm run lint && pnpm test && pnpm run build"
        status: pass
    human_judgment: false
  - id: D3
    description: "`SettingsTab` *Modules / Advanced* renders live kill-switches for all 12 `OPTIONAL_FEATURE_IDS`, `#FF5555` `Quarantined (Session)` badges with `last_error`, and omits disabled/quarantined modules across `DeckifyExpandedModal`, `Sidebar`, `SettingsTab`, `QuickAccessMenu`, `TvSplitView`, `LyricsTab`, and `DeckifyOverlay`."
    requirement: "ARCH-03"
    verification:
      - kind: unit
        ref: "tests/unit/featureKillSwitches.test.tsx (4/4 tests)"
        status: pass
    human_judgment: false

# Metrics
duration: 14min
completed: 2026-12-03
status: complete
---

# Phase 31 Plan 06: `DeckifyExpandedModal` Decomposition & `SettingsTab` Kill-Switches Summary

**Relocated all 20 feature tabs/modals into `src/features/{playback,library,soundtracks,stats,settings}/`, decomposed `DeckifyExpandedModal.tsx` into `src/app/modal/DeckifyExpandedModal.tsx`, and implemented `SettingsTab` *Modules / Advanced* 12-module runtime kill-switches, `#FF5555` quarantine badges, and GamepadUI conditional tab hiding**

## Performance

- **Duration:** 14 min
- **Started:** 2026-12-03T18:17:24Z
- **Completed:** 2026-12-03T18:31:43Z
- **Tasks:** 3
- **Files modified:** 48

## Accomplishments
- Relocated all 20 domain tabs, modals, and utilities from `src/components/tabs/` into `src/features/{playback,library,soundtracks,stats,settings}/` and extracted `DeckifyExpandedModal` into `src/app/modal/DeckifyExpandedModal.tsx` with transitional re-exports at `src/components/DeckifyExpandedModal.tsx` and `src/components/tabs/*`.
- Added `OPTIONAL_FEATURE_LABELS`, `normalizeFeatureStatuses`, and `isFeatureActive` in `src/contracts/types.ts` plus `useFeatureStatuses` in `src/shared/hooks/useFeatureStatuses.ts`.
- Implemented the *Modules / Advanced* card in `src/features/settings/SettingsTab.tsx` with `ToggleField` controls for all 12 `OPTIONAL_FEATURE_IDS`, live `set_feature_enabled` RPC calls, `#FF5555` `Quarantined (Session)` status pills, and safe React text rendering of `last_error`.
- Omitted disabled/quarantined optional module UI (`soundtrack`, `stats`, `backup`, `input_chords`, `equalizer`, `dock`, `eco`, `sleep_timer`, `spectrum`, `romanize`) from the render tree across `DeckifyExpandedModal`, `Sidebar`, `SettingsTab`, `QuickAccessMenu`, `TvSplitView`, `LyricsTab`, and `DeckifyOverlay`, with automatic `now_playing` fallback when an active tab's module is turned off live.
- Added `tests/unit/featureKillSwitches.test.tsx` (4 tests) and verified `tsc --noEmit`, `eslint src/` (0 errors), Vitest (37 suites, 479/479 tests), Python `unittest` (858/858 tests), zero `flow-children="row"` occurrences, and single-bundle `dist/index.js` Rollup build.

## Task Commits

Each task was committed atomically:

1. **Task 1: Relocate feature tabs into src/features/ and decompose DeckifyExpandedModal.tsx into src/app/modal/** - `de63682` (refactor)
2. **Task 2: Implement SettingsTab Modules / Advanced kill-switches, quarantine badges, and GamepadUI conditional tab hiding** - `a58315f` (feat)
3. **Task 3: Add Vitest unit tests for FeatureRegistry kill-switches/quarantine UI & run full build/test gate** - `06ac669` (test)

## Files Created/Modified
- `src/features/{playback,library,soundtracks,stats,settings}/*` - Canonical feature tab, modal, and utility implementations
- `src/app/modal/DeckifyExpandedModal.tsx` - Decomposed modal shell & tab router with `availableModes` filtering and `now_playing` fallback
- `src/components/DeckifyExpandedModal.tsx` & `src/components/tabs/*` - Transitional re-export shims preserving `vi.mock("./tabs/...")`
- `src/contracts/types.ts` & `src/shared/hooks/useFeatureStatuses.ts` - `OPTIONAL_FEATURE_LABELS`, `isFeatureActive`, `normalizeFeatureStatuses`, and `useFeatureStatuses`
- `src/features/settings/SettingsTab.tsx` - *Modules / Advanced* 12-module kill-switches, `#FF5555` quarantine badge, and conditional card omission
- `src/components/common/Sidebar.tsx`, `src/features/playback/LyricsTab.tsx`, `src/app/tv/TvSplitView.tsx`, `src/app/overlay/{DeckifyOverlay,DeckifyOverlayWrapper}.tsx`, `src/app/qam/QuickAccessMenu.tsx` - Conditional render-tree omission for disabled/quarantined modules
- `tests/unit/featureKillSwitches.test.tsx` - Unit tests for 12 kill-switch toggles, quarantine display, and conditional omission
- `tests/test_e2e_requirements.py` - Updated static file-read paths from transitional shims to canonical `src/app/modal/` and `src/features/` paths

## Decisions Made
- Imported tab components via `../../components/tabs/*` in `src/app/modal/DeckifyExpandedModal.tsx` so `DeckifyExpandedModal.test.tsx`'s `vi.mock("./tabs/...")` continues to intercept mocked tabs while Rollup bundles the canonical `src/features/*` implementations through the shims.
- Placed `useFeatureStatuses()` after existing `useState` hooks in `DeckifyExpandedModal.tsx` and wrapped `availableModesRef` in `{ list }` so positional `useState` and `Array.isArray(r.current)` `useRef` checks in `DeckifyExpandedModal.test.tsx` remain unaffected.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Updated static file-read paths in `tests/test_e2e_requirements.py`**
- **Found during:** Task 3 commit (pre-commit Python `unittest` hook)
- **Issue:** 10 static-content tests in `tests/test_e2e_requirements.py` read `src/components/DeckifyExpandedModal.tsx`, `src/components/tabs/SettingsTab.tsx`, and `src/components/tabs/SoundtracksTab.tsx`, which are now 2-line transitional re-export shims.
- **Fix:** Updated those `read_project_file(...)` calls to point to the canonical `src/app/modal/DeckifyExpandedModal.tsx`, `src/features/settings/SettingsTab.tsx`, and `src/features/soundtracks/SoundtracksTab.tsx`.
- **Files modified:** `tests/test_e2e_requirements.py`
- **Verification:** `py -m unittest tests/test_e2e_requirements.py` (152/152 OK) and full pre-commit suite (858/858 OK).
- **Committed in:** `06ac669` (Task 3 commit)

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** Necessary to keep the pre-commit Python requirements suite aligned with the decomposed canonical file paths. No scope creep.

## Issues Encountered
None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Phase 31 (`31-01` through `31-06`) is complete and ready for Phase 32 (Contracts & Schema Validation).

## Self-Check: PASSED
- Key files verified on disk (`src/app/modal/DeckifyExpandedModal.tsx`, `src/features/settings/SettingsTab.tsx`, `src/features/soundtracks/SoundtracksTab.tsx`, `src/features/stats/StatsTab.tsx`, `tests/unit/featureKillSwitches.test.tsx`, `dist/index.js`).
- Commits `de63682`, `a58315f`, and `06ac669` verified in git history.

---
*Phase: 31-foundation-directory-layout-monolith-decomposition*
*Completed: 2026-12-03*
