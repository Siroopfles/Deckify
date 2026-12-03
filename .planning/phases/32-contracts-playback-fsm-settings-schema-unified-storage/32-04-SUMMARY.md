---
phase: 32-contracts-playback-fsm-settings-schema-unified-storage
plan: 04
subsystem: settings
tags: [settings-v2, migration, codegen, atomic-io, deprecation, tokens]

requires:
  - phase: 32-01
    provides: py_modules/contracts/common.py FieldMeta, scripts/codegen.py, src/contracts/rpc.ts, src/contracts/validators.ts
  - phase: 32-02
    provides: atomic_write_json, quarantine_corrupt_file in py_modules/core/atomic_io.py; DeprecationRegistry in py_modules/core/deprecation.py
provides:
  - SettingsV2 schema with 6 domain dataclasses (audio, overlay, playback, features, chords, soundtracks) and V1_TO_V2_MAP
  - Generated contracts/settings.schema.json and src/contracts/settingsMeta.ts (SETTINGS_META)
  - Eager v1 -> v2 migration with one-time settings.json.v1.bak backup and atomic 0o600 tokens.json extraction
  - Crash-safe atomic _save_settings_impl (no os.O_TRUNC) preserving main._save_settings hook
  - v2 domain key + deprecated v1 flat key support in config.py and settings_rpc.py with DeprecationRegistry
affects: [32-05-storage-service, 32-06-wiring]

actuals:
  tokens: 24287
  tasks: 2
  commits: 2
plan_head_before: 0d77514f478f28fd565b8d37eabd591f61e29395
plan_head_after: 3e4e359ec452c1bd3810c2e40bbb9637b701913a

tech-stack:
  added: []
  patterns:
    - "SettingsV2 6-domain dataclass SSOT with Annotated[..., FieldMeta(...)] exporting SETTINGS_META to TypeScript"
    - "Eager v1 -> v2 migration with one-time .v1.bak backup, tokens.json 0o600 isolation, and .corrupt.<ts> quarantine"
    - "Dual v2 domain.field and deprecated v1 flat-key resolution with session-deduplicated DeprecationRegistry warnings"

key-files:
  created:
    - py_modules/contracts/settings.py
    - contracts/settings.schema.json
    - src/contracts/settingsMeta.ts
    - tests/unit/test_settings_v2_migration.py
  modified:
    - py_modules/contracts/__init__.py
    - src/contracts/rpc.ts
    - src/contracts/validators.ts
    - py_modules/core/config.py
    - py_modules/core/settings_rpc.py

key-decisions:
  - "Flatten SettingsV2 back into in-memory flat dict in _load_settings (merging tokens.json in memory only) while keeping settings.json on disk strictly v2 and token-free so legacy callers and tests remain compatible until 32-06."
  - "Extract any in-memory token keys passed to _save_settings_impl into tokens.json atomically rather than writing them into settings.json."

patterns-established:
  - "FieldMeta clamping SSOT: py_modules/contracts/settings.py -> SETTINGS_META (TS) and _clamp_with_field_meta (Python)"
  - "Token isolation: access_token, refresh_token, token_expires_at stored exclusively in 0o600 tokens.json"

requirements-completed:
  - SETTINGS-01
  - ENG-04
  - DATA-03

coverage:
  - id: D1
    description: "SettingsV2 6-domain schema and V1_TO_V2_MAP cover 100% of DEFAULT_SETTINGS and generate SETTINGS_META with zero codegen drift"
    requirement: "SETTINGS-01"
    verification:
      - kind: unit
        ref: "tests/unit/test_settings_v2_migration.py#TestSettingsV2Contract"
        status: pass
      - kind: other
        ref: "py scripts/codegen.py --check"
        status: pass
    human_judgment: false
  - id: D2
    description: "Eager v1 -> v2 migration creates .v1.bak, extracts tokens.json (0o600), quarantines corrupt JSON, and saves atomically without O_TRUNC"
    requirement: "DATA-03"
    verification:
      - kind: unit
        ref: "tests/unit/test_settings_v2_migration.py#TestSettingsV2Migration"
        status: pass
    human_judgment: false
  - id: D3
    description: "settings_rpc.py and config.py support v2 domain paths and deprecated v1 flat keys with deduplicated DeprecationRegistry warnings"
    requirement: "ENG-04"
    verification:
      - kind: unit
        ref: "tests/unit/test_settings_v2_migration.py#TestSettingsRpcV2AndDeprecation"
        status: pass
      - kind: unit
        ref: "py -m unittest discover (884 tests)"
        status: pass
    human_judgment: false

duration: 9min
completed: 2026-12-03
status: complete
---

# Phase 32 Plan 04: SettingsV2 Schema, Migration, Token Isolation & Deprecation Summary

**`SettingsV2` 6-domain dataclass schema (`py_modules/contracts/settings.py`) with generated `SETTINGS_META` (`src/contracts/settingsMeta.ts`), eager `v1 -> v2` migration with `.v1.bak` + `0o600` `tokens.json` extraction, crash-safe `atomic_write_json` persistence, and `DeprecationRegistry` wiring.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-12-03T19:50:34Z
- **Completed:** 2026-12-03T19:59:03Z
- **Tasks:** 2
- **Files modified:** 9

## Accomplishments
- Created `py_modules/contracts/settings.py` defining `AudioSettings`, `OverlaySettings`, `PlaybackSettings`, `FeaturesSettings`, `ChordsSettings`, `SoundtracksSettings`, `SettingsV2`, `V1_TO_V2_MAP`, and `SETTINGS_FIELD_META` covering 100% of `DEFAULT_SETTINGS`.
- Generated `contracts/settings.schema.json`, `src/contracts/settingsMeta.ts` (`SETTINGS_META`), and updated `src/contracts/rpc.ts` / `src/contracts/validators.ts` via `scripts/codegen.py` with zero drift.
- Replaced `os.O_TRUNC` in `_save_settings_impl` with `atomic_write_json` (preserving `main._save_settings` monkeypatch hook), added `load_tokens`/`save_tokens`, `migrate_v1_to_v2`, `load_settings_v2` with `.v1.bak` and `.corrupt.<ts>` quarantine recovery, and `get_setting_value`/`set_setting_value`.
- Wired `DeprecationRegistry` into `py_modules/core/config.py` and `py_modules/core/settings_rpc.py` (supporting `v2` `"domain.field"` paths, deprecated `v1` flat keys, `get_settings_v2`, and `get_deprecation_warnings`).

## Task Commits

Each task was committed atomically:

1. **Task 1: Define SettingsV2 contract, V1_TO_V2_MAP, and generate SETTINGS_META** - `a4bc599` (feat)
2. **Task 2: Implement v1 -> v2 migration, tokens.json extraction, atomic save, and DeprecationRegistry wiring** - `3e4e359` (feat)

## Files Created/Modified
- `py_modules/contracts/settings.py` - `SettingsV2`, 6 domain dataclasses, `FieldMeta` bounds, and `V1_TO_V2_MAP`
- `py_modules/contracts/__init__.py` - Exported `SettingsV2` and domain contracts
- `contracts/settings.schema.json` - Generated JSON Schema Draft-07 for `SettingsV2`
- `src/contracts/settingsMeta.ts` - Generated `SETTINGS_META` (`min`, `max`, `step`, `default`, `options`)
- `src/contracts/rpc.ts` & `src/contracts/validators.ts` - Updated generated TS interfaces and Valibot schemas
- `py_modules/core/config.py` - `v1 -> v2` migration, `tokens.json` extraction, quarantine recovery, atomic save, and `FieldMeta` clamping
- `py_modules/core/settings_rpc.py` - `v2` domain path + `v1` alias handling, `get_settings_v2`, and `get_deprecation_warnings`
- `tests/unit/test_settings_v2_migration.py` - Unit tests for schema coverage, migration, `.v1.bak`, `tokens.json`, quarantine, clamping, and deprecation

## Decisions Made
- Merged `tokens.json` into the in-memory flat dictionary returned by legacy `_load_settings` (while keeping `settings.json` on disk strictly `v2` and token-free) and extracted any token keys passed to `_save_settings_impl` into `tokens.json`, preserving compatibility with `main.py` and existing `test_device_name.py` until Plan 32-06 wires `main.py` directly.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Preserved in-memory token keys in legacy `_load_settings` and `_save_settings_impl`**
- **Found during:** Task 2 (full test suite pre-commit run)
- **Issue:** `tests/test_device_name.py` (`test_existing_settings_preserve_custom_names_and_credentials`) and `main.py` read `refresh_token` from the dict returned by `_load_settings()`. Stripping tokens from the in-memory return value caused `KeyError: 'refresh_token'`.
- **Fix:** Kept `settings.json` on disk 100% token-free (`tokens.json` holds tokens on disk), while `_load_settings` merges `load_tokens()` into its returned flat dict and `_save_settings_impl` routes any token keys in its payload to `save_tokens()`.
- **Files modified:** `py_modules/core/config.py`
- **Verification:** `py -m unittest discover -s tests -p "test_*.py"` (884/884 passed)
- **Committed in:** `3e4e359` (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - backward compatibility)
**Impact on plan:** Necessary for zero regression on existing callers before Plan 32-06; zero scope creep.

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- `SettingsV2`, `SETTINGS_META`, `tokens.json` isolation, and `DeprecationRegistry` are in place for Plan 32-05 (`StorageService`) and Plan 32-06 (full `main.py` / UI wiring).

## Self-Check: PASSED
- Verified `py_modules/contracts/settings.py`, `contracts/settings.schema.json`, `src/contracts/settingsMeta.ts`, `py_modules/core/config.py`, `py_modules/core/settings_rpc.py`, and `tests/unit/test_settings_v2_migration.py` exist on disk.
- Verified commits `a4bc599` and `3e4e359` are ancestors of `HEAD`.
- Verified `py scripts/codegen.py --check`, `tests/unit/` (38 tests), and full Python `unittest` suite (884 tests) pass.

---
*Phase: 32-contracts-playback-fsm-settings-schema-unified-storage*
*Completed: 2026-12-03*
