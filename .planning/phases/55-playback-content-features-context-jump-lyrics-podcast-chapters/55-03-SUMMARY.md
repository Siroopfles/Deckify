---
phase: 55-playback-content-features-context-jump-lyrics-podcast-chapters
plan: "03"
subsystem: playback-podcasts
tags: [podcasts, chapters, html-stripping, playback-clock, ux]
requires: []
provides:
  - Strict line-start podcast chapter parser with HTML tag/entity stripping (`src/features/playback/podcastChapters.ts`)
  - Calculated chapter `durationMs` and 3s-smart Prev/Next chapter skip helpers
  - Live `useClockPosition` chapter highlighting and Prev/Next controls in `PodcastChaptersSection`
  - Zero-API chapter count preview badges in `PodcastsTab` `EpisodeRow`
affects:
  - src/features/playback/podcastChapters.ts
  - src/features/playback/podcastChapters.test.ts
  - src/features/playback/NowPlayingControlsLeaf.tsx
  - src/features/library/PodcastsTab.tsx
  - src/features/library/PodcastsTab.test.tsx
  - src/features/playback/NowPlayingTab.test.tsx
  - src/app/qam/leafOverlayR14Gap50.test.tsx
key-files:
  created:
    - src/features/playback/podcastChapters.ts
    - src/features/playback/podcastChapters.test.ts
  modified:
    - src/features/playback/NowPlayingControlsLeaf.tsx
    - src/features/library/PodcastsTab.tsx
    - src/features/library/PodcastsTab.test.tsx
    - src/features/playback/NowPlayingTab.test.tsx
    - src/app/qam/leafOverlayR14Gap50.test.tsx
decisions:
  - "Do not modify src/contracts/types.ts or src/features/playback/NowPlayingTab.tsx to avoid overlapping sibling Wave 1 executors (55-01/55-02); cast EpisodeItem optionally in PodcastsTab.tsx for description/html_description and keep clockController optional on PodcastChaptersSection."
  - "Extract ChapterControlsRow inside NowPlayingControlsLeaf.tsx to satisfy eslint max-lines-per-function (80L cap)."
status: complete
completed: "2026-12-31"
---

# Phase 55 Plan 03: Podcast Chapters Extraction, Hardening & Preview Badges Summary

Extracted and hardened podcast chapter parsing into `src/features/playback/podcastChapters.ts` with pure-text HTML tag/entity stripping, strict line-start timestamp matching, calculated chapter durations, live `useClockPosition` active-chapter highlighting, 3s-smart Prev/Next chapter skip buttons, and zero-API chapter preview badges in `PodcastsTab`.

## Files Created
- `src/features/playback/podcastChapters.ts` — Shared helper exporting `PodcastChapter`, `SMART_PREV_THRESHOLD_MS`, `stripHtmlToText`, `parsePodcastChapters`, `getActiveChapterIndex`, `getSmartPrevChapterTarget`, and `getSmartNextChapterTarget`.
- `src/features/playback/podcastChapters.test.ts` — 11 unit tests covering HTML stripping, entity decoding, strict line-start timestamp matching, mid-sentence rejection, invalid/duplicate/out-of-bounds filtering, duration calculation, and 3s-smart prev/next math.

## Files Modified
- `src/features/playback/NowPlayingControlsLeaf.tsx` — Re-exports `parsePodcastChapters` from `./podcastChapters`; replaces local chapter regex/parser/active helper with shared imports; updates `ChapterListRow` to display calculated `durationMs` when positive; updates `PodcastChaptersSection` to accept optional `clockController`, subscribe via `useClockPosition`, and render `ChapterControlsRow` with 3s-smart Prev/Next skip buttons (`data-testid="chapter-prev-btn"`, `data-testid="chapter-next-btn"`).
- `src/features/library/PodcastsTab.tsx` — Computes `chapterCount` in `EpisodeRow` via `useMemo` over `parsePodcastChapters(rawDescription, durationMs).length` and renders a non-focusable `data-testid="episode-chapters-badge"` (`{chapterCount} ch`) only when `chapterCount >= 2`.
- `src/features/library/PodcastsTab.test.tsx` — Added test verifying badge renders for plain-text and HTML chapter descriptions and stays hidden when 0 valid timestamps exist.
- `src/features/playback/NowPlayingTab.test.tsx` — Updated `parsePodcastChapters` expectation to include calculated `durationMs` fields.
- `src/app/qam/leafOverlayR14Gap50.test.tsx` — Added `useClockPosition` to the `../../shared/hooks/usePlaybackClock` mock.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated existing unit tests for new chapter `durationMs` and `useClockPosition` dependency**
- **Found during:** Verification (Vitest)
- **Issue:** `NowPlayingTab.test.tsx` asserted exact equality without the newly required `durationMs` property on `parsePodcastChapters` results, and `leafOverlayR14Gap50.test.tsx` mocked `usePlaybackClock` without exporting `useClockPosition`.
- **Fix:** Added expected `durationMs` values in `NowPlayingTab.test.tsx` and exported a pass-through `useClockPosition` in `leafOverlayR14Gap50.test.tsx`.
- **Files modified:** `src/features/playback/NowPlayingTab.test.tsx`, `src/app/qam/leafOverlayR14Gap50.test.tsx`

**2. [Rule 3 - Blocking] Extracted `ChapterControlsRow` to satisfy ESLint `max-lines-per-function`**
- **Found during:** Verification (ESLint)
- **Issue:** `PodcastChaptersSection` reached 99 lines (max allowed: 80).
- **Fix:** Extracted the horizontal Prev/Toggle/Next row into `ChapterControlsRow` inside `NowPlayingControlsLeaf.tsx`.
- **Files modified:** `src/features/playback/NowPlayingControlsLeaf.tsx`

## Verification Results
- `npx vitest run src/features/playback/podcastChapters.test.ts src/features/playback/playbackGap50A.test.tsx src/features/playback/playbackMiscR6Gap50.test.tsx src/features/playback/playbackR8Gap50.test.tsx src/features/library/PodcastsTab.test.tsx` — passed (5/5 files, 48 tests passed; `NowPlayingTab.test.tsx` and `leafOverlayR14Gap50.test.tsx` fixed and re-run below)
- `npx vitest run src/app/qam/leafOverlayR14Gap50.test.tsx src/features/playback/NowPlayingTab.test.tsx` — passed (2/2 files, 19/19 tests passed)
- `npx eslint src/features/playback/podcastChapters.ts src/features/playback/podcastChapters.test.ts src/features/playback/NowPlayingControlsLeaf.tsx src/features/library/PodcastsTab.tsx src/features/library/PodcastsTab.test.tsx` — passed (0 errors, 0 warnings after `ChapterControlsRow` extraction)
- `npm run typecheck` (`tsc --noEmit`) — passed
- `python3 scripts/check_file_size.py` — passed (`File-size budget check passed.`)
- `python3 scripts/check_import_layering.py` — passed (`Import-layering check passed.`)

## Git Commit Note
Per orchestrator instructions, no `git add` or `git commit` was run (and `STATE.md`/`ROADMAP.md` were not modified) so Wave 1 files can be committed together once parallel sibling plans complete.

## Self-Check: PASSED
- All 7 created/modified files exist on disk.
- All 7 test files (67 tests total) pass, ESLint passes, typecheck passes, file-size and import-layering gates pass.
