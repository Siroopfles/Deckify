---
phase: "60-adaptive-translation-font-scaling-tv-ui"
plan: "01"
subsystem: lyrics-tv-ui
tags: [lyrics, tv, settings-v2, codegen, lyr-fut-01]
status: complete
completed: "2027-01-01"
---

# Phase 60: Adaptive Translation Font Scaling for 10-Foot TV UI — Summary

Shipped `LYR-FUT-01`: a persisted `lyrics_translation_scale` setting (`0.75`–`1.4`, step `0.05`, default `1.0`) wired through `SettingsV2` SSOT codegen, strict validation in `settings_rpc_validators.py`, and `--deckify-tlyric-scale` across `LyricsTab` and `TvSplitView`.

## Changes Made

- `py_modules/contracts/settings.py`: added `lyrics_translation_scale` (`float`, `FieldMeta(min=0.75, max=1.4, step=0.05)`) defaulting to `1.0`.
- `py_modules/core/settings_rpc_validators.py`: added `"lyrics_translation_scale": (0.75, 1.4)` to `_FLOAT_RANGE_SETTINGS`.
- Regenerated 20 SSOT contract files via `pnpm run codegen`.
- `src/shared/theme/tokens.ts`: declared `--deckify-tlyric-scale: 1;` in `:root`.
- `src/features/playback/LyricsTab.tsx` & `src/app/tv/TvSplitView.tsx`: applied `var(--deckify-tlyric-scale, 1)` to `.deckify-lyric-translation`.
- `tests/unit/test_settings_lyrics_scale.py`: added default, clamping, bool, and NaN validation tests.

## Verification Results

- `pnpm run codegen:check`: `Contract check passed (0 drifted files).`
- `python3 -m pytest tests/contract/ tests/unit/test_codegen_contracts.py -q`: `99 passed in 48.16s`
- `python3 -m pytest tests/unit/test_settings_lyrics_scale.py -q`: `2 passed in 0.50s`
- `ruff check tests/unit/test_settings_lyrics_scale.py`: `All checks passed!`
- `pnpm run typecheck`: PASSED
- `pnpm run build`: PASSED (`created dist in 26.7s`)
- `pnpm run check:bundle`: PASSED (`1,782,324 bytes / 1.700 MB <= 1,835,008 bytes`)
- `pnpm run check:docs`: PASSED
