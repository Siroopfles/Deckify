---
phase: "61"
name: "Translation Font Size UI Slider & Live CSS Binding"
slug: "translation-font-size-ui-slider"
created: "2027-01-01"
status: "complete"
requirements:
  - LYR-FUT-01
---

# Phase 61: Translation Font Size UI Slider & Live CSS Binding — Context

## Goal

Expose the persisted `lyrics_translation_scale` setting (`0.75`–`1.4`, step `0.05`, default `1.0`) as a controller-accessible `SliderField` in `AppearanceHudCategory.tsx`, and wire live `--deckify-tlyric-scale` CSS variable binding onto `LyricsTab` and `TvSplitView`.
