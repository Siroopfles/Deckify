---
phase: 55-playback-content-features-context-jump-lyrics-podcast-chapters
plan: "02"
subsystem: ui
tags: [react, gamepad, navigation, now-playing, sidebar]
requires: []
provides:
  - D-pad focusable ContextJumpChips component for Artist, Album, and Playlist/Show context jumps
  - Direct Sidebar mini-player navigation to NowPlayingTab with Y -> TrackActionModal preserved
affects:
  - src/features/playback/NowPlayingTab.tsx
  - src/shared/components/Sidebar.tsx
tech-stack:
  added: []
  patterns:
    - On-demand context jump chips (zero hover/focus prefetch) using DeckifyPillButton inside horizontal Focusable
    - InteractiveRow forwarding onClick/onActivate and onFocus/onBlur + gamepad focus/blur
key-files:
  created:
    - src/features/playback/ContextJumpChips.tsx
    - src/features/playback/ContextJumpChips.test.tsx
  modified:
    - src/features/playback/NowPlayingTab.tsx
    - src/shared/components/Sidebar.tsx
    - src/shared/components/Sidebar.test.tsx
decisions:
  - Rendered ContextJumpChips whenever valid target IDs exist and safely invoked optional callbacks (`onOpenArtist`, `onOpenAlbum`, `onOpenPlaylist`, `onOpenShow`) on click/activate only.
  - Preserved `onOpenActions` in `SidebarProps` signature for backward compatibility with existing callers while routing mini-player click/activate to `onSelectMode("now_playing")`.
  - Refactored `extractContextTargets` with `buildTarget` and `extractShowTarget` helpers to satisfy ESLint complexity rule (max 15).
status: complete
---

# Phase 55 Plan 02: Context Jump Chips & Sidebar Mini-Player Summary

**Implemented D-pad focusable Artist/Album/Playlist/Show context-jump chips in `NowPlayingTab` and updated the `Sidebar` mini-player to navigate directly to `NowPlayingTab` while keeping `Y` bound to `TrackActionModal`.**

## Files Created / Modified

- Created [ContextJumpChips.tsx](file:///data/data/com.termux/files/home/Deckify/src/features/playback/ContextJumpChips.tsx) — `extractContextTargets` helper and `ContextJumpChips` component rendering separate `DeckifyPillButton` chips (`context-jump-artist`, `context-jump-album`, `context-jump-context`) inside a `Focusable flow-children="horizontal"` container with `minHeight: 32`, `maxWidth: 160` truncation, and zero hover/focus prefetch.
- Modified [NowPlayingTab.tsx](file:///data/data/com.termux/files/home/Deckify/src/features/playback/NowPlayingTab.tsx) — added optional `onOpenArtist`, `onOpenAlbum`, `onOpenPlaylist`, and `onOpenShow` props to `NowPlayingTabProps` and rendered `<ContextJumpChips />` directly beneath `<NowPlayingTitleBlock />`.
- Modified [Sidebar.tsx](file:///data/data/com.termux/files/home/Deckify/src/shared/components/Sidebar.tsx) — updated `renderSidebarNowPlaying` to call `onSelectMode("now_playing")` on click/activate (via `InteractiveRow`), added `data-testid="sidebar-mini-player"` and `aria-label`, and kept `onFocus`/`onBlur` bound to `onFocusTrack` so `Y` stays bound to `TrackActionModal`.
- Created [ContextJumpChips.test.tsx](file:///data/data/com.termux/files/home/Deckify/src/features/playback/ContextJumpChips.test.tsx) — 5 unit tests covering empty states, music track with playlist context, spoken episode with show_id, show context extraction from `status.context_uri`, missing/non-playlist `context_uri`, and zero hover/focus prefetch.
- Modified [Sidebar.test.tsx](file:///data/data/com.termux/files/home/Deckify/src/shared/components/Sidebar.test.tsx) — updated mini-player test to assert direct navigation to `now_playing` even when `onOpenActions` is provided, while verifying `onFocusTrack` on focus/blur and `aria-label`.

## Verification Results

- `npx vitest run src/features/playback/ContextJumpChips.test.tsx` — **PASSED (5/5 tests)** (re-run after complexity refactor)
- `npx vitest run src/shared/components/Sidebar.test.tsx` — **PASSED (6/6 tests)**
- `npx vitest run src/features/playback/NowPlayingTab.test.tsx` — **1 unrelated failure** in `parses hh:mm:ss podcast chapter timestamps in parsePodcastChapters` (received unexpected `durationMs` property from sibling Wave 1 Plan 55-03's in-progress `NowPlayingControlsLeaf.tsx` update; not modified by Plan 55-02).
- `npx eslint src/features/playback/ContextJumpChips.tsx src/features/playback/NowPlayingTab.tsx src/shared/components/Sidebar.tsx src/features/playback/ContextJumpChips.test.tsx src/shared/components/Sidebar.test.tsx` — initial run flagged `complexity` (17 > 15) on `extractContextTargets`; refactored with `buildTarget` and `extractShowTarget`, then re-ran `npx eslint src/features/playback/ContextJumpChips.tsx` — **PASSED (0 errors, 0 warnings)**.
- `npm run typecheck` (`tsc --noEmit`) — **PASSED (exit 0)**.
- `python3 scripts/check_import_layering.py` — **PASSED**.
- `python3 scripts/check_file_size.py` — **0 errors in Plan 55-02 files**; reported 2 ceiling breaches in sibling Wave 1 files (`src/contracts/settingsMeta.ts` 994 > 984, `src/contracts/types.ts` 832 > 830).

## Deviations from Plan

- **[Rule 1 - Auto-fix] ESLint complexity refactor in `ContextJumpChips.tsx`:** Extracted `buildTarget` and `extractShowTarget` helpers from `extractContextTargets` to reduce cyclomatic complexity below the repo's ESLint maximum of 15.
- **Git commits skipped per orchestrator instruction:** Did not run `git add` or `git commit` to avoid `.git/index.lock` contention with sibling Wave 1 executors (55-01 and 55-03). Did not modify `STATE.md` or `ROADMAP.md`.

## Self-Check: PASSED

- All 5 target files exist and were verified on disk.
- No out-of-scope files modified.
