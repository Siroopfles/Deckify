---
phase: "55"
name: "Playback & Content Features (Context Jump, Lyrics & Podcast Chapters)"
slug: "playback-content-features-context-jump-lyrics-podcast-chapters"
created: "2026-12-31"
status: "discussed"
requirements:
  - FEAT-01
  - FEAT-02
  - FEAT-03
  - FEAT-04
  - FEAT-05
  - FEAT-06
---

# Phase 55: Playback & Content Features (Context Jump, Lyrics & Podcast Chapters) — Context

## Goal

Listeners can jump directly from playing tracks to their Artist, Album, or Playlist/Show context, enjoy smooth NetEase karaoke and translated lyrics across modal/TV/overlay surfaces, and navigate Podcast Chapters accurately with controller-first controls.

## Locked Decisions

### D-01: Context-jump chips in `NowPlayingTab` & `Sidebar` mini-player (`FEAT-01`, `FEAT-02`)
- Render a compact horizontal row of separate D-pad focusable chips directly below the track title/artist in `NowPlayingTab` for **Artist**, **Album**, and active **Playlist/Show** context.
- Context data is fetched **on-demand only** (zero hover prefetch), preserving the `navigationHistoryRef` backstack.
- Clicking/activating the `Sidebar` mini-player navigates directly to `NowPlayingTab` with focus-safe context jump/navigation while keeping **`Y` bound to `TrackActionModal`**.

### D-02: Separate persisted Lyrics & Overlay toggles (`FEAT-03`, `FEAT-04`)
- Regenerate `LyricsResultSchema` via SSOT `codegen` to accept `klyric` and `tlyric`; wire both fields through `modalDataHelpers.ts` and `modalTabRenderer.tsx` into `LyricsTab` and `TvSplitView`.
- Use **separate persisted toggles** for Karaoke (`klyric`) and Translation (`tlyric`).
- Defaults: **Karaoke ON when available**, **Translation OFF (opt-in)**, and **Overlay translation line OFF (opt-in)**.
- Active `klyric` words animate smoothly on the source line only (line-level fade for translation/romanization); suspend rAF when Eco mode is active or `document.hidden` is true.
- `DeckifyOverlay` displays the optional translation line using discrete `setTimeout` and passes `duration_sec` in **seconds** (not milliseconds) to `get_lyrics`.

### D-03: Opt-in NetEase enrichment (`FEAT-05`)
- NetEase enrichment is **default OFF (opt-in in Settings)** in `DEFAULT_SETTINGS`.
- Only enriches when LRCLIB returns synced lyrics without `klyric`/`tlyric`.
- Applies a **±5s duration sanity check** before accepting NetEase lyrics.
- Cached in the `.lrc` disk cache, guarded by a dedicated `CircuitBreaker`, and **bypassed in Travel Mode**.

### D-04: Podcast Chapters parsing & controls (`FEAT-06`)
- Use a strict timestamp parser (no mid-sentence false positives) and strip HTML tags/entities from `html_description`.
- Highlight active chapter live via `useClockPosition` with calculated chapter durations.
- Place **3s-smart Prev/Next chapter skip buttons** directly in `NowPlayingTab` when playing podcast episodes, and show zero-API chapter preview badges in `PodcastsTab`.
- **Hide the chapter UI completely** when 0 valid timestamps are detected for an episode (no empty placeholder card).

## Out of Scope / Deferred

- Visual design-token migration, QAM 2-row layout revamp, CSS Loader styling, and inline-style bundle cleanup belong to **Phase 56** (`UI-01..UI-06`).
- `LYR-FUT-01`: Adaptive translation font-size slider for 10-foot TV distances (pending UAT feedback).
- `POD-FUT-01`: Podcasting 2.0 external RSS chapter artwork.
