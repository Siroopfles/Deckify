---
phase: "61-translation-font-size-ui-slider"
plan: "01"
subsystem: lyrics-tv-ui
tags: [settings, slider, tv, lyrics, lyr-fut-01]
status: complete
completed: "2027-01-01"
---

# Phase 61: Translation Font Size UI Slider & Live CSS Binding — Summary

Added a controller-accessible `SliderField` for `lyrics_translation_scale` (`0.75x`–`1.40x`, step `0.05`) in `AppearanceHudCategory.tsx` and threaded clamped `translationScale` through `modalTabRenderer.tsx` into `LyricsTab` and `TvSplitView` via `--deckify-tlyric-scale`.

## Changes Made

- `src/features/settings/AppearanceHudCategory.tsx`: added `SliderField` (`Translation Font Size`) inside `LyricsToggleGroup`, reading `lyrics_translation_scale` via `readNumSetting` and persisting rounded `0.05` increments.
- `src/features/playback/LyricsTab.tsx`: accepted optional `translationScale?: number` and set `--deckify-tlyric-scale` on the root container.
- `src/app/tv/TvSplitView.tsx`: accepted optional `translationScale?: number` and set `--deckify-tlyric-scale` on the root container.
- `src/app/modal/modalTabRenderer.tsx`: read `core.playback.status?.settings?.lyrics_translation_scale`, clamped to `[0.75, 1.4]`, and passed it to both `renderTvSplitSection` and `lyrics`.

## Verification Results

- `pnpm run typecheck`: PASSED (`0` errors)
- `pnpm run build`: PASSED (`created dist in 27.3s`)
- `pnpm run check:bundle`: PASSED (`1,783,751 bytes / 1.701 MB <= 1,835,008 bytes`)
- Targeted Vitest (`settingsCategoriesR5Gap50`, `TvSplitView`, `LyricsTab`): `3 passed (3) · 36 passed (36)`
