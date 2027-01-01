---
phase: "60"
name: "Adaptive Translation Font Scaling for 10-Foot TV UI"
slug: "adaptive-translation-font-scaling-tv-ui"
created: "2027-01-01"
status: "planned"
requirements:
  - LYR-FUT-01
---

# Phase 60: Adaptive Translation Font Scaling for 10-Foot TV UI — Context

## Goal

Ship `LYR-FUT-01` from `REQUIREMENTS.md`: a persisted `lyrics_translation_scale` setting (`0.75`–`1.4`, default `1.0`) wired end-to-end through `SettingsV2` SSOT codegen, `SettingsTab`, `LyricsTab`, and `TvSplitView` so translated lyrics remain crisp and readable at both handheld and 10-foot living-room TV distances.

## Scope & Decisions

### D-01: Full SSOT + 9-Locale Alignment
- Add `lyrics_translation_scale` to `py_modules/contracts/settings.py` with strict validator in `py_modules/core/settings_rpc_validators.py`.
- Regenerate contracts via `pnpm run codegen` and verify `pnpm run codegen:check`.
- Apply CSS scale variable (`--deckify-tlyric-scale`) cleanly on `.deckify-lyric-translation` in `LyricsTab` and `TvSplitView` without adding inline style bloat.
- Add translation keys across all 9 locales and targeted unit tests.
