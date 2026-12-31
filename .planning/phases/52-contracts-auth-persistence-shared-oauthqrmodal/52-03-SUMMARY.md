---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
plan: 03
subsystem: audio-status-eq
tags: [audio, status-rpc, steam-machine, eq, acp5x, latency]
requires:
  - phase: 52-01
    provides: "Regenerated StatusResponseSchema with has_acp5x and effective_latency_offset_ms"
provides:
  - "Live has_acp5x and effective_latency_offset_ms fields in get_status()"
  - "Silent deck_speakers -> flat fallback in get_status() when has_acp5x is False"
  - "hasAcp5x prop threaded from modalTabRenderer -> SoundtracksTab -> GameEqModal"
affects: [AUDIO-07, settings_rpc, volume, soundtracks]
tech-stack:
  added: []
  patterns:
    - "Pure helper resolve_status_audio_flags(plugin) keeps settings_rpc.py under 800-line budget"
key-files:
  created:
    - .planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-03-SUMMARY.md
  modified:
    - py_modules/core/settings_rpc.py
    - py_modules/domains/playback/volume.py
    - src/app/modal/modalTabRenderer.tsx
    - src/features/soundtracks/SoundtracksTab.tsx
    - tests/unit/test_core_settings_rpc_cov.py
    - src/features/soundtracks/GameEqModal.test.tsx
key-decisions:
  - "Empty _last_sinks defaults has_acp5x to True so Steam Deck tests and unknown hardware preserve Deck Speakers behavior."
  - "Silent deck_speakers -> flat fallback applies only to the returned status payload settings dict without mutating persisted settings."
  - "src/features/settings/settingsAudioCards.tsx (785L) was left untouched."
status: complete
metrics:
  tasks: 2
  completed: 2026-12-31
actuals:
  tasks: 2
  commits: 2
plan_head_before: 8f3eb6e39ae13397b1bebbc64236fe490593ecf3
plan_head_after: fde9103c7845d9462898a36f38017c9d71124889
---

# Phase 52 Plan 03: Live `has_acp5x`, `effective_latency_offset_ms` & `GameEqModal` Fallback Summary

Live `has_acp5x` and `effective_latency_offset_ms` propagation in `get_status()`, silent `deck_speakers` → `flat` fallback on Steam Machine (`has_acp5x === false`), and `hasAcp5x` prop threading from `modalTabRenderer.tsx` through `SoundtracksTab.tsx` into `GameEqModal.tsx` (`AUDIO-07`).

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Populate `has_acp5x`, `effective_latency_offset_ms`, and `deck_speakers` → `flat` fallback in `get_status()` | `fb29fdf7` | `py_modules/core/settings_rpc.py`, `py_modules/domains/playback/volume.py` |
| 2 | Pass `hasAcp5x` into `GameEqModal` from `SoundtracksTab` and add unit tests | `fde9103c` | `src/app/modal/modalTabRenderer.tsx`, `src/features/soundtracks/SoundtracksTab.tsx`, `tests/unit/test_core_settings_rpc_cov.py`, `src/features/soundtracks/GameEqModal.test.tsx` |

## Verification Results

- `python3 -m pytest tests/unit/test_core_settings_rpc_cov.py tests/contract/test_codegen_contracts.py -x` — **14 passed** in 11.62s
- `pnpm vitest run src/features/settings/SettingsTab.audio.test.tsx src/features/soundtracks/GameEqModal.test.tsx` — **24 passed** (2 test files)
- `pnpm vitest run src/features/soundtracks/GameEqModal.test.tsx` (after `defaultProfile` type fix) — **13 passed**
- Pre-commit hooks on `fde9103c` — `gitleaks`, `eslint`, `tsc --noEmit`, **38 affected vitest suites / 304 tests**, and **63 pytest tests** all passed
- `pnpm run typecheck` — passed
- `python3 scripts/check_file_size.py` — passed (`settings_rpc.py`: 765L, `volume.py`: 480L, `modalTabRenderer.tsx`: 726L, `SoundtracksTab.tsx`: 734L; `settingsAudioCards.tsx` untouched)
- `python3 scripts/check_import_layering.py` — passed
- `ruff check py_modules/core/settings_rpc.py py_modules/domains/playback/volume.py` — passed

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed test fixture typing in `GameEqModal.test.tsx`**
- **Found during:** Task 2 verification (`pnpm run typecheck`)
- **Issue:** Inline `SoundtrackProfile` fixture in the new `SoundtracksTab` prop-threading test specified non-existent property `playback_mode`.
- **Fix:** Reused `defaultProfile(game)` from `./soundtrackUtils` and overrode `eq_preset: "custom"` and `eq_custom_bands`.
- **Files modified:** `src/features/soundtracks/GameEqModal.test.tsx`
- **Commit:** `fde9103c`

## Self-Check: PASSED

- All 6 modified files exist and remain under 800 lines.
- Both commits (`fb29fdf7`, `fde9103c`) are ancestors of `HEAD`.
- `src/features/settings/settingsAudioCards.tsx` was not modified.
