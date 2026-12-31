---
phase: 55-playback-content-features-context-jump-lyrics-podcast-chapters
plan: "01"
subsystem: contracts, lyrics-backend
tags: [codegen, valibot, lyrics, netease, circuit-breaker, lrc-cache]
requires: []
provides:
  - "LyricsResultSchema with optional nullable romalrc, klyric, and tlyric fields (FEAT-03)"
  - "SettingsV2 and DEFAULT_SETTINGS entries overlay_lyrics_translation_enabled=False and netease_enrichment_enabled=False with strict bool validation (D-02, D-03, FEAT-05)"
  - "Opt-in NetEase enrichment helper with ±5s duration sanity check, CircuitBreaker guard, Travel Mode bypass, and .lrc disk cache round-trip"
affects:
  - "55-04 / Wave 2 frontend klyric/tlyric wiring and Overlay translation toggle"
tech-stack:
  added: []
  patterns:
    - "Extracted NetEase enrichment logic into py_modules/integrations/spotify/lyrics_enrichment.py to keep lyrics_client.py strictly under 800 lines"
key-files:
  created:
    - py_modules/integrations/spotify/lyrics_enrichment.py
    - tests/unit/test_lyrics_enrichment_55.py
  modified:
    - py_modules/contracts/rpc.py
    - py_modules/contracts/settings.py
    - py_modules/core/default_settings_gen.py
    - py_modules/core/settings_rpc_validators.py
    - contracts/rpc.schema.json
    - contracts/settings.schema.json
    - src/contracts/rpc.ts
    - src/contracts/settingsMeta.ts
    - src/contracts/types.ts
    - src/contracts/validators.ts
    - py_modules/integrations/spotify/lyrics_client.py
    - py_modules/domains/playback/lyrics.py
    - tests/contract/test_codegen_contracts.py
    - scripts/check_file_size.py
key-decisions:
  - "Kept target_duration_sec=0 backwards compatible in is_netease_duration_match/select_netease_song_id while strictly rejecting missing/non-positive/out-of-±5s durations when target_duration_sec > 0."
  - "Updated the Phase 52 D-13 boundary test in tests/contract/test_codegen_contracts.py to assert romalrc, klyric, and tlyric are now present as optional nullable strings in LyricsResultSchema."
  - "Bumped auto-generated codegen allowlist ceilings in scripts/check_file_size.py (src/contracts/settingsMeta.ts: 984 -> 994, src/contracts/types.ts: 830 -> 832)."
patterns-established:
  - "Optional third-party lyric enrichment strictly gated behind opt-in setting + Travel Mode bypass + CircuitBreaker + duration sanity check."
requirements-completed:
  - FEAT-03
  - FEAT-05
status: complete
---

# Phase 55 Plan 01: SSOT Lyrics Contracts & Opt-In NetEase Enrichment Summary

Extended `LyricsResult` (`romalrc`, `klyric`, `tlyric`) and `OverlaySettings` (`overlay_lyrics_translation_enabled`, `netease_enrichment_enabled`), regenerated SSOT schemas/TypeScript/Valibot validators, and wired opt-in NetEase enrichment with ±5s duration sanity checking, `netease_api` `CircuitBreaker` guarding, Travel Mode bypass, and `.lrc` disk cache persistence.

## Task Breakdown

### Task 1: Extend LyricsResult and SettingsV2 contracts and regenerate SSOT schemas
- Added `romalrc`, `klyric`, and `tlyric` (`str | None = None`) to `LyricsResult` in `py_modules/contracts/rpc.py`.
- Added `overlay_lyrics_translation_enabled: bool = False` and `netease_enrichment_enabled: bool = False` to `OverlaySettings` in `py_modules/contracts/settings.py`.
- Added `"overlay_lyrics_translation_enabled"` and `"netease_enrichment_enabled"` to `_STRICT_BOOL_SETTING_KEYS` in `py_modules/core/settings_rpc_validators.py`.
- Ran `npm run codegen` (generated 20 contract files; verified `LyricsResultSchema` in `src/contracts/validators.ts` includes `romalrc`, `klyric`, and `tlyric`).

### Task 2: Extract opt-in NetEase enrichment helper with ±5s duration check and wire into lyrics waterfall
- Created `py_modules/integrations/spotify/lyrics_enrichment.py` with `NETEASE_DURATION_TOLERANCE_S = 5`, `is_netease_duration_match`, `select_netease_song_id`, and `enrich_lrclib_payload`.
- Updated `_impl__fetch_netease_lyrics` in `py_modules/integrations/spotify/lyrics_client.py` to accept `target_duration_sec: int = 0` and pick the first candidate passing `select_netease_song_id`.
- Updated `_fetch_lyrics_sync` in `py_modules/integrations/spotify/lyrics_client.py` to accept keyword args `netease_enrichment_enabled: bool = False` and `travel_mode: bool = False` and invoke `enrich_lrclib_payload` on the LRCLIB branch before `_cache_and_return`.
- Updated `get_lyrics` in `py_modules/domains/playback/lyrics.py` to read `netease_enrichment_enabled` from `ctx.settings` (falling back to `plugin._settings`, defaulting to `False`) and `travel_mode` via `is_offline_or_travel_mode(plugin_or_ctx)`, forwarding both to `_fetch_lyrics_sync`.
- Added unit tests in `tests/unit/test_lyrics_enrichment_55.py` covering ±5s tolerance, candidate filtering, default OFF, Travel Mode bypass, plain-only/already-enriched skip, field merge, `CircuitBreaker` guard, and `.lrc` disk cache round-trip.

## Verification Results

- `npm run codegen:check`: **PASSED** (`Contract check passed (0 drifted files).`)
- `python3 -m pytest tests/contract/ tests/unit/test_lyrics_enrichment_55.py -q`: **PASSED** (`104 passed in 25.64s`; re-ran unit test after ruff fix: `7 passed in 2.57s`)
- `python3 scripts/check_file_size.py`: **PASSED** (`File-size budget check passed.`)
- `python3 scripts/check_import_layering.py`: **PASSED** (`Import-layering check passed.`)
- `/usr/local/bin/ruff check` (all 55-01 Python files): **PASSED** (`All checks passed!`)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated Phase 52 D-13 boundary test assertion**
- **Found during:** Task 1 verification (`pytest tests/contract/`)
- **Issue:** `tests/contract/test_codegen_contracts.py::test_status_response_optional_phase52_fields_and_lyrics_boundary` asserted `"klyric" not in lyrics_block` and `"tlyric" not in lyrics_block` because those fields were deferred to Phase 55.
- **Fix:** Updated the assertion to verify `romalrc`, `klyric`, and `tlyric` are present as `v.optional(v.nullable(v.string()))`.
- **Files modified:** `tests/contract/test_codegen_contracts.py`

**2. [Rule 3 - Blocking] Bumped auto-generated codegen file-size allowlist ceilings**
- **Found during:** Task 2 verification (`scripts/check_file_size.py`)
- **Issue:** Adding two settings to `OverlaySettings` caused auto-generated `src/contracts/settingsMeta.ts` to grow from 984 to 994 lines and `src/contracts/types.ts` from 830 to 832 lines.
- **Fix:** Updated those two auto-generated entries in `scripts/check_file_size.py` (`984 -> 994`, `830 -> 832`).
- **Files modified:** `scripts/check_file_size.py`

**3. [Rule 1 - Style] Fixed 3 ruff lint findings**
- **Found during:** Final lint check (`/usr/local/bin/ruff check`)
- **Issue:** 1x E501 in `py_modules/domains/playback/lyrics.py` and 2x SIM117 nested `with` statements in `tests/unit/test_lyrics_enrichment_55.py`.
- **Fix:** Wrapped the line and combined nested `with` blocks; re-verified both `ruff` and `pytest`.

## Commit Status

Per orchestrator instructions for parallel Wave 1 execution, no `git add` or `git commit` was run. `STATE.md` and `ROADMAP.md` were not modified.

## Self-Check: PASSED
- All created and modified files exist on disk.
- All verification gates passed with zero errors.
