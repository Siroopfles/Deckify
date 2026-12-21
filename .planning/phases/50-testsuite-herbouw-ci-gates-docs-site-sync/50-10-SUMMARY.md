---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 10
subsystem: testing
tags: [rtl, msw, vitest, eslint, coverage, features]
requires:
  - phase: 50-09
    provides: RTL/jsdom test harness (`src/test/deckyUiMock.tsx`, `src/test/setup.ts`)
provides:
  - All 18 non-settings `src/features/` test files migrated off manual `vi.mock("react")` to real React + RTL
  - `DiscoveryTab.test.tsx` network interception routed through `msw` (`createVcrServer`)
  - ESLint cap lowered from 95 to 70 in `.github/workflows/ci.yml` (0 errors, 70 warnings)
  - New RTL tests for `RecentTab`, `LikedSongsTab`, and `AudioFeaturesFilterModal`
  - Measured per-file v8 coverage baseline for all 27 non-settings `src/features/` files in `50-BASELINE.md`
affects: [50-11, 50-12, 50-19]
tech-stack:
  added: []
  patterns:
    - Real React 18 + jsdom + `@testing-library/react` with `@decky/ui` doubled via `src/test/deckyUiMock.tsx`
    - `msw` (`createVcrServer`) fetch-level interception with `onUnhandledRequest: "error"`
key-files:
  created:
    - src/features/library/RecentTab.test.tsx
    - src/features/library/LikedSongsTab.test.tsx
    - src/features/library/AudioFeaturesFilterModal.test.tsx
  modified:
    - src/features/library/AlbumsTab.test.tsx
    - src/features/library/ArtistsTab.test.tsx
    - src/features/library/DiscoveryTab.test.tsx
    - src/features/library/PlaylistCleanerModal.test.tsx
    - src/features/library/PlaylistPickerModal.test.tsx
    - src/features/library/PlaylistsTab.test.tsx
    - src/features/library/PodcastsTab.test.tsx
    - src/features/library/SearchTab.test.tsx
    - src/features/library/TrackFilterSortBar.test.ts
    - src/features/local/LocalMusicTab.test.tsx
    - src/features/onboarding/OnboardingWizardModal.test.tsx
    - src/features/playback/DevicesTab.test.tsx
    - src/features/playback/LyricsTab.test.tsx
    - src/features/playback/NowPlayingTab.test.tsx
    - src/features/playback/QueueTab.test.tsx
    - src/features/playback/QueueTab.tsx
    - src/features/soundtracks/GameEqModal.test.tsx
    - src/features/soundtracks/SoundtracksTab.test.tsx
    - src/features/stats/StatsTab.test.tsx
    - src/features/library/AudioFeaturesFilterModal.tsx
    - src/features/library/DiscoveryTab.tsx
    - src/features/library/LikedSongsTab.tsx
    - src/features/library/PlaylistDetailView.tsx
    - src/features/library/PlaylistsTab.tsx
    - src/features/library/SearchTab.tsx
    - src/features/library/VoiceSearchLeaf.tsx
    - src/features/local/LocalMusicTab.tsx
    - src/features/local/LocalTrackList.tsx
    - src/features/onboarding/OnboardingWizardModal.tsx
    - src/features/playback/DevicesTab.tsx
    - src/features/playback/LyricsTab.tsx
    - src/features/playback/NowPlayingTab.tsx
    - src/features/soundtracks/GameEqModal.tsx
    - src/phase49AppFeaturesHigh.test.ts
    - .github/workflows/ci.yml
    - .planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-BASELINE.md
decisions:
  - "Preserved global vitest.config.ts thresholds (70/55) instead of committing a failing 100% glob threshold for non-settings src/features/** while 27 files remain below 100%; recorded full per-file baseline in 50-BASELINE.md."
  - "Fixed real event-bubbling bug discovered by RTL in QueueTab.tsx where clicking inline Reorder/Remove buttons also triggered row playback."
  - "Left src/features/settings/ untouched (owned by Plan 50-11)."
metrics:
  duration: ~38m
  completed: "2026-12-21"
status: complete
actuals:
  tasks: 3
  commits: 3
  plan_head_before: 27eb538ee2bd35cc676764e840f83b0fddce7644
  plan_head_after: bef53e2fce80995e4682ca764422ec643a10770c
---

# Phase 50 Plan 10: RTL-migratie Features (excl. SettingsTab), Coverage-baseline & ESLint-cap 70 Summary

**Alle 18 niet-settings feature-testbestanden gemigreerd naar echte React + jsdom + RTL (met MSW in `DiscoveryTab.test.tsx`), echte click-propagatiebug in `QueueTab.tsx` gefixt, ESLint-cap verlaagd van 95 naar 70 (0 errors, 70 warnings) en per-file coverage-baseline voor alle 27 niet-settings `src/features/`-bestanden vastgelegd.**

## Completed Tasks

| Task | Description | Commit | Result |
|------|-------------|--------|--------|
| 1 | Migrate 18 non-settings `src/features/` tests off `vi.mock("react")` to RTL + MSW (`DiscoveryTab.test.tsx`) | `03391d9` | 19/19 test files, 156/156 tests green; 0 `vi.mock("react")` left outside `src/features/settings/` |
| 3 | Split feature components/hooks and lower `--max-warnings` from 95 to 70 in `.github/workflows/ci.yml` | `632f083` | 0 errors, 70/70 warnings; 18/18 affected test files, 247/247 tests green |
| 2 | Add RTL tests for `RecentTab`, `LikedSongsTab`, `AudioFeaturesFilterModal` and record per-file coverage baseline in `50-BASELINE.md` | `bef53e2` | 3/3 new test files, 8/8 tests green; baseline table recorded |

## ESLint Warnings Breakdown (D-06)

- **Baseline before 50-10:** 94 warnings (`max-lines-per-function`: 64, `complexity`: 28, `max-params`: 2)
- **After 50-10:** **70 warnings** (`max-lines-per-function`: 46, `complexity`: 23, `max-params`: 1)
- **Errors:** 0 (`pnpm exec eslint src/ --max-warnings=70` exits 0)
- **Rules disabled:** none

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] QueueTab inline Reorder/Remove buttons bubbled click to row playback**
- **Found during:** Task 1 (`QueueTab.test.tsx` RTL migration)
- **Issue:** Clicking Remove or Reorder inside a `QueueTab` row also fired `handlePlayQueueTrack` on the parent `InteractiveRow` because `e?.stopPropagation?.()` was missing.
- **Fix:** Added `e?.stopPropagation?.()` to both `renderReorderButton` and the Remove button in `src/features/playback/QueueTab.tsx`.
- **Commit:** `03391d9`

**2. [Rule 3 - Source grep update] Updated `VoiceLevelMeter` assertion after component split**
- **Found during:** Task 3 pre-commit hook
- **Issue:** `src/phase49AppFeaturesHigh.test.ts:223` asserted the literal JSX string `<VoiceLevelMeter active={voice.isListening} ecoActive={Boolean(props.ecoActive)} />`, which changed to `<VoiceLevelMeter active={isListening} ecoActive={ecoActive} />` after extracting `SearchVoiceStatusBar`.
- **Fix:** Updated the assertion in `src/phase49AppFeaturesHigh.test.ts`.
- **Commit:** `632f083`

### Deferred Coverage Gap (Transparent Status)

- **Per-file 100% coverage in `src/features/` excl. `settings/` (Task 2):** Measuring all 27 non-settings feature files under v8 produced **69.07% lines / 62.91% functions / 66.70% statements** (`20/20` test files, `159/159` tests passed before adding the 3 new RTL tests). Because all 27 files remain below 100% (largest remaining gaps: `PlaylistCleanerModal.tsx` 22.7%, `LocalTrackList.tsx` 44.5%, `NowPlayingTab.tsx` 47.5%, `NowPlayingControlsLeaf.tsx` 49.6%, `LocalMusicTab.tsx` 56.4%), `vitest.config.ts` thresholds were **not** artificially raised to a failing 100% or lowered below 70%/55%. The full 27-file table is recorded in `50-BASELINE.md` §3b for follow-up coverage hardening alongside `50-11` / `50-12`.
- After the baseline measurement, RTL tests were added for `RecentTab.tsx`, `LikedSongsTab.tsx`, and `AudioFeaturesFilterModal.tsx` (8/8 passing) to eliminate the two 0%-covered tabs and the 11%-covered modal.

## Self-Check: PASSED

- All 3 task commits exist on `gsd/phase-50-testsuite-herbouw-ci-gates-docs-site-sync`: `03391d9`, `632f083`, `bef53e2`.
- `grep -rn 'vi.mock("react"' src/features/ | grep -v 'src/features/settings/'` returns 0 matches.
- `python3 scripts/check_test_theater.py` PASSED (6 checks).
- `pnpm exec eslint src/ --max-warnings=70` PASSED (0 errors, 70 warnings).
- `src/features/settings/` was left completely untouched for Plan 50-11.
