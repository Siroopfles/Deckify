---
phase: 55-playback-content-features-context-jump-lyrics-podcast-chapters
plan: "05"
subsystem: lyrics-rendering-overlay
tags: [lyrics, klyric, tlyric, karaoke, translation, overlay, eco-mode, tv-split-view]
requires:
  - "55-01"
provides:
  - "LyricsTab klyricRaw/tlyricRaw matching and Eco/document.hidden karaoke suspension"
  - "TvSplitView opt-in translationEnabled=false default (D-02) with Eco suspension"
  - "DeckifyOverlay optional translation line (overlay_lyrics_translation_enabled, discrete setTimeout)"
  - "DeckifyOverlayWrapper duration_sec seconds fix and tlyric matching"
affects:
  - FEAT-03
  - FEAT-04
tech-stack:
  added: []
  patterns:
    - "Extracted overlayLyricDisplay.ts helper to keep DeckifyOverlay.tsx under 800 lines"
    - "Separate test file DeckifyOverlayTranslation.test.tsx to respect DeckifyOverlay.test.tsx 812-line allowlist ceiling"
key-files:
  created:
    - src/app/overlay/overlayLyricDisplay.ts
    - src/app/overlay/DeckifyOverlayTranslation.test.tsx
  modified:
    - src/features/playback/LyricsTab.tsx
    - src/features/playback/LyricsTab.test.tsx
    - src/app/tv/TvSplitView.tsx
    - src/app/tv/TvSplitView.test.tsx
    - src/app/overlay/DeckifyOverlay.tsx
    - src/app/overlay/DeckifyOverlayWrapper.tsx
    - src/app/overlay/DeckifyOverlayWrapper.test.tsx
decisions:
  - "Kept DeckifyOverlay.test.tsx at its 812-line allowlist ceiling by adding Phase 55 translation tests in src/app/overlay/DeckifyOverlayTranslation.test.tsx."
  - "Extracted parseOverlayLyricsResponse, resolveLineKaraokeAndTranslation, computeActiveLyricLineIndex, renderOverlaySubLine, and buildActiveLyricDisplay helpers to satisfy ESLint complexity and max-lines-per-function rules."
metrics:
  completed: "2026-12-31"
  tasks: 2
  files: 9
status: complete
---

# Phase 55 Plan 05: Lyrics Rendering, TV Opt-In Default & Overlay Translation Summary

Wired `klyricRaw`/`tlyricRaw` matching and Eco/`document.hidden` karaoke suspension across `LyricsTab` and `TvSplitView` (defaulting `translationEnabled` to `false` per D-02), extracted `overlayLyricDisplay.ts` to add an optional discrete-`setTimeout` translation line in `DeckifyOverlay`, and fixed the `duration_sec` milliseconds bug in `DeckifyOverlayWrapper.tsx`.

## Files Created

- `src/app/overlay/overlayLyricDisplay.ts` (86 lines) — Extracted `computeLyricDisplay` (with `makeStaticLyricDisplay` and `buildActiveLyricDisplay`) returning `activeTranslation` and `showTranslation`.
- `src/app/overlay/DeckifyOverlayTranslation.test.tsx` (105 lines) — Verifies optional `overlay-lyric-translation` line (default OFF, ON standalone, ON with dual romanization) and `computeLyricDisplay` empty/placeholder states.

## Files Modified

- `src/features/playback/LyricsTab.tsx` (713 lines) — Added `klyricRaw`, `tlyricRaw`, and `ecoActive` props; memoized `parseKlyric`/`parseTlyric` matching when inline fields are absent; suspended gradient karaoke fill and smooth `scrollIntoView` when `ecoActive || document.hidden`; extracted `resolveLineKaraokeAndTranslation` and `computeActiveLyricLineIndex`.
- `src/app/tv/TvSplitView.tsx` (515 lines) — Changed `TvLyricsSection` default `translationEnabled` from `true` to `false` (opt-in per D-02) while keeping `karaokeEnabled` default `true`; passed `animationsSuspended` into `TvSyncedLyricRow`/`renderTvKaraokeWords` to disable per-word highlight in Eco mode.
- `src/app/overlay/DeckifyOverlay.tsx` (749 lines) — Delegated `computeLyricDisplay` to `./overlayLyricDisplay`; added `translationOverlayEnabled?: boolean` (default `false`); updated `getLyricRowMetrics` using `OVERLAY_LYRIC_ROW_METRICS` table; rendered `<span data-testid="overlay-lyric-translation">` via `renderOverlaySubLine` strictly under discrete `setTimeout`.
- `src/app/overlay/DeckifyOverlayWrapper.tsx` (519 lines) — Fixed `backendGetLyrics` to pass `Math.round((durationMs || track?.duration_ms || 0) / 1000)` (seconds, not ms); extracted `parseOverlayLyricsResponse` to match `tlyric` onto `syncedLyrics`; passed `translationOverlayEnabled: Boolean(settings?.overlay_lyrics_translation_enabled)`.
- `src/features/playback/LyricsTab.test.tsx` — Added tests for `klyricRaw`/`tlyricRaw` matching and Eco/`document.hidden` suspension.
- `src/app/tv/TvSplitView.test.tsx` — Updated klyric/tlyric test to verify `translationEnabled` defaults to `false` and renders translations when opted in; added Eco mode suspension test.
- `src/app/overlay/DeckifyOverlayWrapper.test.tsx` — Updated `backendGetLyrics` assertion to expect `180` seconds instead of `180000` ms, asserted `translationOverlayEnabled: false` default, and added test for `tlyric` matching and `translationOverlayEnabled: true`.

## Verification Results

- **Vitest:** `npx vitest run src/features/playback/LyricsTab.test.tsx src/app/tv/TvSplitView.test.tsx src/app/overlay/DeckifyOverlay.test.tsx src/app/overlay/DeckifyOverlayWrapper.test.tsx src/app/overlay/DeckifyOverlayTranslation.test.tsx` -> **5 test files passed, 64/64 tests passed** (55.42s).
- **ESLint:** Zero errors and zero warnings on all modified/created files.
- **File Size Check:** `python3 scripts/check_file_size.py` -> **passed** (`DeckifyOverlay.tsx`: 749 lines < 800; `DeckifyOverlay.test.tsx`: unchanged at 812 lines ceiling).
- **Import Layering:** `python3 scripts/check_import_layering.py` -> **passed**.
- **TypeScript (`npm run typecheck`):** Zero errors in any `55-05` file. Pre-existing/parallel sibling wave-2 errors only in `src/app/modal/modalTabRenderer.tsx:152-154` (out of scope for `55-05`, belonging to sibling executor `55-04`).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - File Size Gate] Kept `DeckifyOverlay.test.tsx` within allowlist ceiling (812 lines)**
- **Found during:** Task 2 verification (`python3 scripts/check_file_size.py`)
- **Issue:** Adding translation tests directly to `src/app/overlay/DeckifyOverlay.test.tsx` grew it to 863 lines, exceeding the 812-line allowlist ceiling.
- **Fix:** Reverted additions in `DeckifyOverlay.test.tsx` (kept at 812 lines) and placed the new tests in `src/app/overlay/DeckifyOverlayTranslation.test.tsx`.

**2. [Rule 1 - Lint Gate] Extracted small helpers to satisfy ESLint complexity/max-lines/max-params**
- **Found during:** ESLint verification on modified/created files.
- **Issue:** `getLyricRowMetrics`, `renderOverlayLyricRow`, `useOverlayLyricsSync`, `computeLyricDisplay`, and `SyncedLyricsList` exceeded repo ESLint limits.
- **Fix:** Extracted `OVERLAY_LYRIC_ROW_METRICS`, `renderOverlaySubLine` (options object), `parseOverlayLyricsResponse`, `makeStaticLyricDisplay`, `buildActiveLyricDisplay` (options object), `resolveLineKaraokeAndTranslation`, and `computeActiveLyricLineIndex`.

## Notes

- No `git add` or `git commit` run (per orchestrator instructions while sibling Wave 2 executor `55-04` runs in parallel).
- `STATE.md` and `ROADMAP.md` were not modified.

## Self-Check: PASSED
