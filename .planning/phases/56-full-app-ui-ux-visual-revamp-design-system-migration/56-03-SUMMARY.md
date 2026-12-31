---
phase: 56-full-app-ui-ux-visual-revamp-design-system-migration
plan: "03"
subsystem: ui-playback-lyrics-tv
tags:
  - design-system
  - css-utilities
  - now-playing
  - lyrics
  - tv-split-view
  - responsive
requires:
  - "56-01"
provides:
  - "SteamOS dark-slate NowPlayingTab, NowPlayingControlsLeaf, and ContextJumpChips using .deckify-* classes"
  - "Refined LyricsTab karaoke and translation hierarchy using .deckify-lyric* classes"
  - "Responsive 10-foot TvSplitView and tvShared helpers scaled via --deckify-scale"
affects:
  - "UI-04"
tech-stack:
  patterns:
    - "Reusable .deckify-* utility classes from src/shared/theme/utilities.ts"
    - "Responsive CSS var(--deckify-scale, 1) sizing for 1280x800 / 1080p / 4K TV layouts"
    - "Optional className forwarding on InteractiveRow and DeckifyPillButton"
key-files:
  modified:
    - src/features/playback/NowPlayingTab.tsx
    - src/features/playback/NowPlayingControlsLeaf.tsx
    - src/features/playback/ContextJumpChips.tsx
    - src/features/playback/LyricsTab.tsx
    - src/features/playback/NowPlayingTab.test.tsx
    - src/features/playback/LyricsTab.test.tsx
    - src/app/tv/TvSplitView.tsx
    - src/app/tv/tvShared.tsx
    - src/app/tv/TvSplitView.test.tsx
    - src/shared/components/InteractiveRow.tsx
status: complete
---

# Phase 56 Plan 03: Now Playing, Lyrics & TV Split-View Design-System Migration Summary

Migrated `NowPlayingTab`, `NowPlayingControlsLeaf`, `ContextJumpChips`, `LyricsTab`, `TvSplitView`, and `tvShared` to the shared SteamOS dark-slate design system and `.deckify-*` utility classes, added `--deckify-scale` responsive sizing for living-room 10-foot TV viewing, and enabled `className` forwarding on `InteractiveRow` and `DeckifyPillButton`.

## Changes Made

### Task 1: `NowPlayingTab`, `NowPlayingControlsLeaf`, and `ContextJumpChips`
- **`src/features/playback/NowPlayingTab.tsx`** (650 lines): Migrated root container to `.deckify-np`, hero artwork wrapper to `.deckify-np-hero` with subtle `--deckify-accent-rgb` ambient glow, placeholder artwork to `.deckify-card`, lossless badge to `.deckify-badge`, seek timestamps to `.deckify-flex-between .deckify-muted .deckify-tabular`, and Pocket Mode launch row/pill to `.deckify-flex-row` / `.deckify-pill`.
- **`src/features/playback/NowPlayingControlsLeaf.tsx`** (688 lines, down 47 lines): Removed redundant inline `AUDIO_BADGE_STYLE` in favor of `.deckify-badge .deckify-tabular`; migrated chapter list rows to `.deckify-row`, `.deckify-muted`, `.deckify-tabular`, `.deckify-truncate`; migrated chapters panel to `.deckify-card .deckify-flex-col`; migrated transport row, volume bar, DJ interlude timestamps, Connect banner, and Jam action bar pills to `.deckify-flex-row`, `.deckify-flex-between`, `.deckify-np-chips`, and `.deckify-pill`.
- **`src/features/playback/ContextJumpChips.tsx`** (169 lines, down 11 lines): Migrated chip bar to `.deckify-np-chips`, chip buttons to `.deckify-chip`, and labels to `.deckify-truncate` while removing duplicated `LABEL_STYLE`.
- **`src/features/playback/NowPlayingTab.test.tsx`**: Added test asserting `.deckify-np`, `.deckify-np-hero`, `.deckify-tabular`, `.deckify-np-chips`, `.deckify-chip`, and `.deckify-pill` are rendered.

### Task 2: `LyricsTab`, `TvSplitView`, and `tvShared`
- **`src/features/playback/LyricsTab.tsx`** (707 lines, down 6 lines): Migrated header, toolbar, source bar, and plain/synced lyric containers to `.deckify-flex-between`, `.deckify-flex-row`, `.deckify-flex-col`, `.deckify-muted`, `.deckify-truncate`, `.deckify-chip`, `.deckify-pill`, `.deckify-card`, `.deckify-lyric-line`, `.deckify-lyric-line-active`, and `.deckify-lyric-translation`. All lyric/translation lines remain plain React text nodes with `overflow-wrap: anywhere` (T-56-04).
- **`src/app/tv/TvSplitView.tsx`** (502 lines, down 13 lines): Applied `.deckify-tv`, `.deckify-tv-split`, `.deckify-card`, `.deckify-flex-col`, `.deckify-lyric-line`, and `.deckify-lyric-translation` classes and scaled root font-size, padding, gaps, and lyrics pane spacing via `calc(... * var(--deckify-scale, 1))`.
- **`src/app/tv/tvShared.tsx`** (198 lines, down 6 lines): Migrated status pill wrapper and badge to `.deckify-flex-row` and `.deckify-pill` with `--deckify-scale` font sizing.
- **`src/features/playback/LyricsTab.test.tsx`**: Added assertion verifying `.deckify-lyric-line-active`, `.deckify-lyric-line`, `.deckify-lyric-translation`, and `.deckify-chip`.
- **`src/app/tv/TvSplitView.test.tsx`**: Added assertion verifying `.deckify-tv`, `--deckify-scale` font-size/padding, `.deckify-tv-split`, `.deckify-card`, and `.deckify-lyric-line-active`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added optional `className?: string` forwarding to `InteractiveRow` and `DeckifyPillButton`**
- **Found during:** Verification (`npm run typecheck` and `NowPlayingTab.test.tsx`)
- **Issue:** `InteractiveRowProps` and `DeckifyPillButtonProps` in `src/shared/components/InteractiveRow.tsx` did not declare or forward `className`, causing 11 TS2322 errors and preventing `.deckify-chip`, `.deckify-pill`, and `.deckify-row` from reaching the DOM.
- **Fix:** Added optional `className?: string` prop to both interfaces and forwarded it to the underlying `Focusable` / `DialogButton`; compacted `handleFocus`/`handleBlur` lines to satisfy ESLint `max-lines-per-function`.
- **Files modified:** `src/shared/components/InteractiveRow.tsx` (250 lines).

## Verification Results

- `npx vitest run src/features/playback/NowPlayingTab.test.tsx src/features/playback/ContextJumpChips.test.tsx src/features/playback/LyricsTab.test.tsx src/app/tv/TvSplitView.test.tsx` → **44/44 tests passed** (5 ContextJumpChips + 11 LyricsTab + 14 TvSplitView + 14 NowPlayingTab after `InteractiveRow.tsx` fix).
- `npx eslint` on all 10 modified files → **0 errors, 0 warnings** (after compacting root `style` prop in `TvSplitView.tsx` and `handleFocus`/`handleBlur` in `InteractiveRow.tsx` to satisfy `max-lines-per-function`).
- `npm run typecheck` → **exit 0**.
- `python3 scripts/check_file_size.py` → **File-size budget check passed**.
- `python3 scripts/check_import_layering.py` → **Import-layering check passed**.

## Notes

- Per orchestrator instructions, no `git add` / `git commit` commands were run and neither `STATE.md` nor `ROADMAP.md` was modified.

## Self-Check: PASSED
- All 10 modified files exist and are strictly `<= 800` lines.
- `56-03-SUMMARY.md` created on disk.
