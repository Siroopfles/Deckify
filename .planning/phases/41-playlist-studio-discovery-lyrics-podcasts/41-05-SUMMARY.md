---
phase: 41-playlist-studio-discovery-lyrics-podcasts
plan: 05
status: complete
subsystem: playback-discovery-lyrics-settings-ui
tags: [now-playing, audio-features, podcast-chapters, lyrics, klyric, tlyric, new-drops, settings, i18n]
dependency_graph:
  requires:
    - phase-41-rpc-specs
    - phase-41-settings-v2
    - phase-41-rpc-client-wrappers
    - phase-41-9-locale-i18n-keys
  provides:
    - now-playing-audio-feature-badges
    - podcast-chapter-parser-and-markers
    - lyrics-klyric-karaoke-and-tlyric-translation
    - discovery-new-drops-shelf
    - appearance-audio-features-lyrics-settings-card
  affects:
    - src/features/playback/NowPlayingTab.tsx
    - src/features/playback/LyricsTab.tsx
    - src/features/playback/LyricsTab.test.tsx
    - src/features/library/DiscoveryTab.tsx
    - src/features/library/DiscoveryTab.test.tsx
    - src/features/settings/AppearanceHudCategory.tsx
requirements:
  - LIB-03
  - LIB-04
  - LIB-05
tech_stack:
  added: []
  patterns:
    - gated-sqlite-cached-audio-feature-badges
    - zero-api-local-podcast-chapter-parsing
    - active-line-only-klyric-word-gradient-highlight
    - csp-safe-deckify-image-proxy-cards
    - horizontal-flow-children-gamepad-navigation
files_modified:
  - src/features/playback/NowPlayingTab.tsx
  - src/features/playback/LyricsTab.tsx
  - src/features/playback/LyricsTab.test.tsx
  - src/features/library/DiscoveryTab.tsx
  - src/features/library/DiscoveryTab.test.tsx
  - src/features/settings/AppearanceHudCategory.tsx
decisions:
  - "Left src/features/settings/settingsRegistry.ts untouched because searchable SettingsEntry records are registered in AppearanceHudCategory.tsx (buildAppearanceHudEntries)."
  - "Kept DeckifyOverlay.tsx completely untouched per D-17; klyric and tlyric rendering lives exclusively in LyricsTab.tsx."
metrics:
  duration: "~6m"
  completed: "2026-12-13"
commits: 3
plan_head_before: "d4ec4ccb1f60c5749a33f27bf13814ce44b6a873"
plan_head_after: "75f8c0724f3bbd902fe2752d58baeaae4157742c"
actuals:
  tasks: 3
  commits: 3
requirements_completed:
  - LIB-03
  - LIB-04
  - LIB-05
---

# Phase 41 Plan 05: NowPlaying Badges/Chapters, Lyrics Karaoke/Translation, New Drops & Settings Summary

Implemented the remaining Phase 41 frontend surfaces for `LIB-03`, `LIB-04`, and `LIB-05`: BPM/Energy/Key badges and local podcast chapters in `NowPlayingTab`, `klyric` karaoke highlighting and `tlyric` dual-line translation in `LyricsTab` (leaving `DeckifyOverlay.tsx` untouched per D-17), the 30-day `New Drops` horizontal shelf in `DiscoveryTab`, and the `Audio Features & Lyrics` settings card in `AppearanceHudCategory`.

## Tasks Completed

| Task | Description | Commit | Key Files |
|------|-------------|--------|-----------|
| 1 | Add BPM/Energy/Key badges & local podcast chapters to `NowPlayingTab.tsx` | `7dfe3f8` | `src/features/playback/NowPlayingTab.tsx` |
| 2 | Add `klyric` karaoke highlight & `tlyric` dual-line translation to `LyricsTab.tsx` | `d3cc5fc` | `src/features/playback/LyricsTab.tsx`, `src/features/playback/LyricsTab.test.tsx` |
| 3 | Add `New Drops (30 Days)` shelf to `DiscoveryTab.tsx` + `Audio Features & Lyrics` card in `AppearanceHudCategory.tsx` | `75f8c07` | `src/features/library/DiscoveryTab.tsx`, `src/features/library/DiscoveryTab.test.tsx`, `src/features/settings/AppearanceHudCategory.tsx` |

## What Was Built

### Task 1: `NowPlayingTab.tsx` (`LIB-03`, `LIB-05`)
- **BPM, Energy & Key Badges (`D-08`, `D-09`):** Added `useTrackAudioFeatures` calling `rpcClient.getAudioFeatures([trackId], allowExternalFallback)` only when `audio_features_badges_enabled !== false` and the current item is not spoken. Renders compact `tabular-nums` pills (`data-testid="audio-badge-bpm"`, `audio-badge-energy`, `audio-badge-key`) inside `<Focusable flow-children="horizontal">`, respecting `audio_features_key_format` (`"standard"` vs `"camelot"`). Hides silently on missing/empty data.
- **Podcast Chapters (`D-15`):** Added pure `parsePodcastChapters(description, durationMs)` helper using `MM:SS` / `H:MM:SS` regex validation, deduplication, ascending sort, and `< 2` threshold. Extended `ProgressScrubBar` with optional `chapters` prop rendering `2px × 10px` vertical markers (`data-testid="chapter-marker"`). Added `PodcastChaptersSection` with active chapter label (`data-testid="current-chapter-label"`), collapsed-by-default toggle (`data-testid="chapters-toggle-btn"`), and scrollable clickable chapter list (`maxHeight: 200`, `data-testid="chapter-row"`). Existing L2/R2 ±15s skip behavior stays untouched.

### Task 2: `LyricsTab.tsx` (`LIB-05`, `D-16`..`D-18`)
- Added pure parsers `parseKlyric`, `parseTlyric`, and `matchTlyricLine` (`±500ms` tolerance).
- Added **Karaoke** (`data-testid="lyrics-karaoke-toggle"`) and **Translation** (`data-testid="lyrics-translation-toggle"`, defaults `false` per D-18) compact pills to `LyricsNudgeToolbar`, persisting `lyrics_karaoke_enabled` / `lyrics_translation_enabled` via `rpcClient.setSetting`.
- Rendered word-level `--deckify-accent` gradient progress fill on the active lyric line only when Karaoke is ON and word timings exist; inactive lines remain plain text for low GC.
- Rendered translated `tlyric` line (`data-testid="tlyric-line"`, `12px`, `--deckify-text-muted`) beneath the original line when Translation is ON, coexisting with CJK romanization.
- **`src/app/overlay/DeckifyOverlay.tsx` remains completely untouched (D-17).**

### Task 3: `DiscoveryTab.tsx` & `AppearanceHudCategory.tsx` (`LIB-03`, `LIB-04`, `LIB-05`)
- **`DiscoveryTab.tsx` (`D-13`, `D-14`):** Added `NewDropsSection` (`data-testid="discovery-new-drops-section"`) lazy-fetching `rpcClient.getNewDrops(false, 21600, 30)` on mount, header with `newDrops.sectionTitle`, scan progress pill (`data-testid="new-drops-progress"`), and manual `Refresh Releases` button (`data-testid="new-drops-refresh-btn"`, calling `rpcClient.refreshNewDrops(30)`). Reuses `DiscoveryCard` / `DeckifyImage` (Base64 proxy, zero raw `i.scdn.co` URLs) inside `<Focusable flow-children="horizontal">`, with `newDrops.empty` and `newDrops.errorCached` fallback states.
- **`AppearanceHudCategory.tsx`:** Added `AudioFeaturesLyricsCard` (`id: "appearance-audio-features-lyrics"`) reusing `CARD_STYLE` with searchable keywords `"bpm energy key camelot reccobeats fallback privacy lyrics translation tlyric karaoke netease"`, exposing toggles for `audio_features_badges_enabled`, `audio_features_key_format` segmented control (`Standard (E maj)` / `Camelot (12B)` with `flow-children="horizontal"`), `audio_features_external_fallback` (default `false` with privacy hint), and `lyrics_translation_enabled` (default `false`).

## Verification

- `pnpm run typecheck` — **0 errors**
- `pnpm exec eslint` on modified files — **0 errors**
- `pnpm exec vitest run` (via pre-commit on each commit) — **60/60 test files, 621/621 tests passed**
- `rollup -c` (via pre-commit on each commit) — **built cleanly**
- `git diff --name-only src/app/overlay/DeckifyOverlay.tsx` — **empty (D-17 preserved)**

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added `rpcClient` mock to `src/features/playback/LyricsTab.test.tsx`**
- **Found during:** Task 2 commit
- **Issue:** Pre-commit Vitest failed to import `@decky/manifest` via `rpcClient` because `LyricsTab.test.tsx` did not previously mock `../../core/rpcClient`.
- **Fix:** Added a minimal `vi.mock("../../core/rpcClient", ...)` mock in `src/features/playback/LyricsTab.test.tsx`.
- **Commit:** `d3cc5fc`

**2. [Rule 3 - Blocking] Updated `FaCompactDisc` icon mock and `useEffect` dep capture in `src/features/library/DiscoveryTab.test.tsx`**
- **Found during:** Task 3 verification
- **Issue:** `DiscoveryTab.test.tsx` mocked `react-icons/fa` without `FaCompactDisc`, and its `lastEffectDeps` helper was overwritten by `NewDropsSection`'s mount-only `useEffect(..., [])`.
- **Fix:** Added `FaCompactDisc` to the `react-icons/fa` mock and only updated `lastEffectDeps` when `deps.length > 0`.
- **Commit:** `75f8c07`

## Known Stubs

None.

## Self-Check: PASSED

- `src/features/playback/NowPlayingTab.tsx`: updated & committed (`7dfe3f8`)
- `src/features/playback/LyricsTab.tsx` & `LyricsTab.test.tsx`: updated & committed (`d3cc5fc`)
- `src/features/library/DiscoveryTab.tsx`, `DiscoveryTab.test.tsx`, `src/features/settings/AppearanceHudCategory.tsx`: updated & committed (`75f8c07`)
- `DeckifyOverlay.tsx`, `STATE.md`, `ROADMAP.md`, and unrelated Phase 40 files left untouched.
