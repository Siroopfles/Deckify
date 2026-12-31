---
phase: 53-backend-silent-breakages-audio-pipewire-hardening
plan: 01
subsystem: core-settings-validators
tags: [settings, validators, contract-test, audio-01, d-12]
dependency-graph:
  requires: []
  provides:
    - Strict type, range, and enum validators for all 24 previously unvalidated DEFAULT_SETTINGS keys
    - Blocking completeness contract test tests/contract/test_settings_validators_complete.py
  affects:
    - py_modules/core/settings_rpc_validators.py
    - tests/contract/test_settings_validators_complete.py
tech-stack:
  added: []
  patterns:
    - Case-sensitive enum allowlist (_CASE_SENSITIVE_ENUM_SETTINGS) for BCP-47 locale preservation
    - Bounded int/float clamping with reject_bool=True and math.isfinite() checks
    - Safe dict key/value validation with control-char rejection and _SINK_KEY_RE
key-files:
  created:
    - tests/contract/test_settings_validators_complete.py
  modified:
    - py_modules/core/settings_rpc_validators.py
decisions:
  - Added _CASE_SENSITIVE_ENUM_SETTINGS checked before _STRICT_ENUM_SETTINGS so ui_language preserves exact canonical casing ('zh-CN', 'pt-BR') without lowercasing.
  - Added strict _SINK_KEY_RE (^[A-Za-z0-9._:/@+-]{1,128}$) and non-bool int clamping (-500..500) for sink_latency_offsets.
  - Validated scopes_version as a strict non-bool int clamped 0..1000 in _INT_CLAMP_SETTINGS.
  - Passed a pass-through resolve_dir stub in test_settings_validators_complete.py so the contract test validates rule completeness independent of host HOME layout (Termux vs Steam Deck /home/deck).
metrics:
  duration: ~3m
  completed: 2026-12-31
status: complete
actuals:
  tasks: 2
  commits: 1
---

# Phase 53 Plan 01: Settings Validators Completeness Summary

Strict type, range, and enum validators added for all 24 missing `DEFAULT_SETTINGS` keys in `py_modules/core/settings_rpc_validators.py`, locked down by a blocking completeness contract test (`AUDIO-01`, `D-12`).

## Tasks Completed

| Task | Name | Status |
|------|------|--------|
| 1 | Add Wave 0 completeness contract test for DEFAULT_SETTINGS validators | Complete (verified red baseline: 24 missing keys) |
| 2 | Add strict validators for all 24 missing DEFAULT_SETTINGS keys | Complete (41 passed) |

## Commit Details

- `57e0069ed2ddbcd65cc24871b15a659417f52e67` — Contains both `py_modules/core/settings_rpc_validators.py` and `tests/contract/test_settings_validators_complete.py`.
  - *Note:* Because sibling Wave 1 executors shared the same git index concurrently, `git add` staged our two files just before sibling executor `53-02` ran `git commit`, so `53-02`'s commit (`57e0069`) swept our staged changes into its commit along with `53-02` and `53-05` files. No history rewriting was performed.

## Changes Summary

### `py_modules/core/settings_rpc_validators.py`
- Added 9 boolean keys to `_STRICT_BOOL_SETTING_KEYS`: `audio_features_badges_enabled`, `audio_features_external_fallback`, `auto_mute_on_overlay`, `auto_pause_on_sink_loss`, `cutscene_auto_pause_enabled`, `device_name_customized`, `lyrics_karaoke_enabled`, `lyrics_translation_enabled`, `onboarding_completed`.
- Added 5 integer keys to `_INT_CLAMP_SETTINGS` (`reject_bool=True`): `audio_latency_offset_ms` (-500..500), `cutscene_duck_pct` (50..95), `cutscene_hold_ms` (500..5000), `cutscene_resume_ms` (1000..10000), `scopes_version` (0..1000).
- Added 2 float keys to `_FLOAT_RANGE_SETTINGS`: `cutscene_threshold_db` (-48.0..-6.0), `eq_preamp_db` (-12.0..6.0).
- Added 5 case-insensitive enum keys to `_STRICT_ENUM_SETTINGS`: `audio_features_key_format`, `auto_mute_action`, `cutscene_action`, `eq_preamp_mode`, `normalisation_gain_type`.
- Added `_CASE_SENSITIVE_ENUM_SETTINGS` for `ui_language` preserving exact mixed-case tags (`zh-CN`, `pt-BR`) and rejecting invalid locales.
- Added strict dict validators in `_normalize_collection_setting()` for `bluetooth_audio_profiles` and `sink_latency_offsets`.

### `tests/contract/test_settings_validators_complete.py`
- Dynamic completeness contract test verifying every key in `DEFAULT_SETTINGS` is either rejected as internal-only (`active_game_override_snapshot`), handled in `settings_rpc_groups.py` (`_GROUP_HANDLER_KEYS`), or accepted by `settings_rpc_validators.py`.
- Dedicated unit tests for `ui_language` case preservation, strict bool rejection, strict enum validation, numeric bool/NaN/inf rejection and clamping, `bluetooth_audio_profiles`, and `sink_latency_offsets`.

## Verification Results

- Wave 0 baseline (`pytest tests/contract/test_settings_validators_complete.py -x`): failed as expected with 24 missing keys.
- Final run:
  - `python3 -m pytest tests/contract/test_settings_validators_complete.py -x` → `41 passed in 1.60s`
  - `python3 scripts/check_file_size.py` → `File-size budget check passed.`
  - `python3 scripts/check_import_layering.py` → `Import-layering check passed.`
  - `ruff check py_modules/core/settings_rpc_validators.py tests/contract/test_settings_validators_complete.py` → `All checks passed!`
  - Pre-commit hook on commit `57e0069` → `115 passed in 27.85s`, `gitleaks` clean.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Host-dependent default path check for `offline_storage_path` in completeness test**
- **Found during:** Task 2 verification
- **Issue:** On Termux where `HOME` is not `/home/deck`, `DEFAULT_SETTINGS["offline_storage_path"]` (`'/.var/app/com.spotify.Client/cache/spotify'`) fails `resolve_allowed_user_dir()`.
- **Fix:** Passed a pass-through `resolve_dir` stub in `_run_validators()` inside `tests/contract/test_settings_validators_complete.py` so the completeness contract test verifies validator presence without failing on host filesystem layout.
- **Files modified:** `tests/contract/test_settings_validators_complete.py`
- **Commit:** `57e0069`

### Operational Notes

- **Combined commit due to parallel Wave 1 index sharing:** Task 1's standalone red commit was blocked by the husky pre-commit hook (as expected since it intentionally failed Wave 0), and Task 1 + Task 2 staged files were swept into sibling commit `57e0069ed2ddbcd65cc24871b15a659417f52e67` because parallel Wave 1 executors share `.git/index`. All Task 1 and Task 2 changes are committed and verified on the branch.

## Known Stubs

None.

## Self-Check: PASSED

- `py_modules/core/settings_rpc_validators.py` exists and verified.
- `tests/contract/test_settings_validators_complete.py` exists and passes (41/41).
- Commit `57e0069ed2ddbcd65cc24871b15a659417f52e67` is an ancestor of `HEAD` and includes both files.
