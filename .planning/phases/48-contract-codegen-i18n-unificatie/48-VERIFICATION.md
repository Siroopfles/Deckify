---
phase: 48-contract-codegen-i18n-unificatie
verified: 2026-12-20T16:25:00Z
status: human_needed
score: 18/20 must-haves verified
covered_files:
  - .github/workflows/ci.yml
  - .husky/pre-commit
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-01-PLAN.md
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-01-SUMMARY.md
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-02-PLAN.md
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-02-SUMMARY.md
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-03-PLAN.md
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-03-SUMMARY.md
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-04-PLAN.md
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-04-SUMMARY.md
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-05-PLAN.md
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-05-SUMMARY.md
  - py_modules/contracts/features.py
  - py_modules/contracts/library.py
  - py_modules/contracts/rpc.py
  - py_modules/contracts/settings.py
  - py_modules/core/config.py
  - py_modules/core/default_settings_gen.py
  - py_modules/rpc/ecosystem_mixin.py
  - py_modules/rpc/library_mixin.py
  - py_modules/rpc/playback_mixin.py
  - scripts/cdp-tests/26-phase48-contracts-i18n.mjs
  - scripts/codegen.py
  - scripts/eslint-plugin-deckify.mjs
  - scripts/run_mutation_gates.py
  - src/contracts/rpc.ts
  - src/contracts/schemas.test.ts
  - src/contracts/settingsMeta.ts
  - src/contracts/types.ts
  - src/contracts/validators.ts
  - src/core/rpc/audio.ts
  - src/core/rpc/base.ts
  - src/core/rpc/ecosystem.ts
  - src/core/rpc/index.ts
  - src/core/rpc/library.ts
  - src/core/rpc/playback.ts
  - src/core/rpc/settings.ts
  - src/core/rpc/validators.ts
  - src/core/time.ts
  - src/i18n/index.ts
  - src/i18n/types.ts
  - src/shared/components/CollectionActionModal.tsx
  - src/shared/components/DeckifyImage.tsx
  - src/shared/components/InteractiveRow.tsx
  - src/shared/hooks/useGrabMoveOrder.ts
  - src/shared/hooks/usePlaybackClock.ts
  - src/shared/utils/triggerController.ts
  - src/utils.ts
  - tests/contract/test_codegen_contracts.py
  - tests/unit/test_rpc_bugfixes_p48.py
covered_digest: "v4:sha256:7a551c297fedccfd9e683557a18e78d1b063fd6c4cf92fa6faafaf2144c2e448"
behavior_unverified: 2
overrides_applied: 0
behavior_unverified_items:
  - truth: "SyncedLine.time_ms houdt actieve lyrics-regels live synchroon met Spotify-playback in LyricsTab / Overlay / TV Split View"
    test: "Start actieve Spotify-playback op een nummer met gesynchroniseerde lyrics en open het Lyrics-tabblad (plus optioneel Overlay / TV Split View)."
    expected: "De actieve regel wordt op het juiste moment gemarkeerd en schuift synchroon mee zonder NaN of vertraagde sprongen."
    why_human: "48-UAT.md Test 3 was blocked (physical-device): geen actieve Spotify-playback tijdens geautomatiseerde CDP-check."
  - truth: "usePlaybackClock (nowMs()/delta-cap/seekTimerRef-reset) houdt de voortgangsbalk en scrub-timer stabiel bij vooruit/achteruit spoelen en track-wissel"
    test: "Spoel tijdens actieve Spotify-playback vooruit/achteruit in een nummer en wissel daarna van track."
    expected: "De timer en voortgangsbalk lopen vloeiend mee zonder NaN, 0:00-flitsen of terugspringen na het scrubben."
    why_human: "48-UAT.md Test 4 was blocked (physical-device): geen actieve Spotify-playback tijdens geautomatiseerde CDP-check."
human_verification:
  - test: "Lyrics-synchronisatie tijdens actieve Spotify-playback (48-UAT.md Test 3)"
    expected: "Open Lyrics tijdens een afspelend nummer met synced lyrics; de actieve regel markeert en schuift synchroon mee op basis van time_ms."
    why_human: "Fysiek apparaat + actieve Spotify-playback vereist; tijdens geautomatiseerde CDP-verificatie was playbackStarted=false."
  - test: "Voortgangsbalk en scrub-gedrag tijdens actieve Spotify-playback (48-UAT.md Test 4)"
    expected: "Scrub vooruit/achteruit en wissel van track; timer/bar blijven vloeiend zonder NaN, 0:00-flitsen of stale seekTimerRef-terugsprongen."
    why_human: "Fysiek apparaat + actieve Spotify-playback vereist; IN-02 (seekTimerRef cleanup) en D-18 (nowMs()/delta-cap) kunnen niet volledig zonder echte playback-transitie bewezen worden."
---

# Phase 48: Contract-, Codegen- & i18n-Unificatie — Verificatierapport

**Phase Goal:** Establish a Single Source of Truth across Python contracts, `scripts/codegen.py`, `SettingsV2`, `rpcClient`, and i18n — resolving all 30 Phase 48 audit requirements plus `P46-FU-02` (all 130 `invokeOk(` call sites / 137 total references).
**Verified:** 2026-12-20T16:25:00Z
**Status:** `human_needed`
**Re-verification:** Nee — initiële verificatie na `48-REVIEW-FIX.md` en `48-UAT.md`

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `DEFAULT_SETTINGS` wordt gegenereerd uit `SettingsV2` incl. alle 23 ontbrekende keys (`FE-FEAT-09`) en geëvalueerde `default_factory()`-waarden | ✓ VERIFIED | `py_modules/core/config.py:122` importeert `_GENERATED_DEFAULT_SETTINGS` uit `py_modules/core/default_settings_gen.py`; `test_default_settings_covers_all_settings_v2_keys` PASSED; live `SCHEMA_VERSION=2` met 131/131 keys in `48-UAT.md` |
| 2 | `_save_settings_impl()` schrijft altijd `schema_version: 2` met behoud van `v1 -> v2` leesmigratie | ✓ VERIFIED | `py_modules/core/config.py:676,768` controleert en schrijft `schema_version == 2`; bevestigd op live Steam Machine (`48-UAT.md` Test 1) |
| 3 | Alle `contracts/*.schema.json` zijn self-contained met transitieve `$defs` en `rpc.schema.json` bevat `methods` uit `RPC_SPECS` | ✓ VERIFIED | `test_all_json_schemas_are_self_contained` en `test_rpc_schema_methods_match_rpc_specs` PASSED; `py scripts/codegen.py --check` -> `0 drifted files` |
| 4 | `scripts/codegen.py` emitteert `FieldMeta`-bounds, `src/contracts/types.ts` (re-export `RpcEnvelope`, `SyncedLine.time_ms`) en tree-shakeable `src/contracts/settingsMeta.ts` | ✓ VERIFIED | `src/contracts/settingsMeta.ts` bevat 6 sectie-exports (`AUDIO_SETTINGS_META`..`SOUNDTRACKS_SETTINGS_META`) + `SETTINGS_META`; `src/contracts/types.ts:8` re-exporteert `RpcEnvelope` en gebruikt `time_ms: number` (`L212`); 0 `.timeMs` hits in `src/` |
| 5 | `refresh_local_track_metadata()` behoudt bestaande `cover_key` bij fout/coverless extractie (`RPC-03`) | ✓ VERIFIED | 3/3 tests in `TestRpc03RefreshLocalTrackMetadata` (`tests/unit/test_rpc_bugfixes_p48.py`) PASSED |
| 6 | `enter_pocket_mode()` leest `_active_game_app_id` (`RPC-04`) en `get_track_canvas()` roept `pg.get_status_dict()` aan (`RPC-05`) | ✓ VERIFIED | 2/2 tests `TestRpc04EnterPocketMode` + `TestRpc05GetTrackCanvas` PASSED |
| 7 | `RPC_SPECS` komt 1:1 overeen met alle publieke callables op `main.Plugin` (`CONT-07`, `CONT-11`) | ✓ VERIFIED | `test_plugin_public_callables_match_rpc_specs_1_to_1` en `test_all_rpc_specs_exposed_on_plugin` PASSED |
| 8 | De 6 strikte `v.strictObject`-responses zijn uitgelijnd (`CONT-03`) en `normalizeFeatureStatuses`/`isFeatureActive` filteren `null` veilig (`CONT-15`) | ✓ VERIFIED | `src/contracts/schemas.test.ts` (55/55 tests PASSED) |
| 9 | `rpcClient` / `invokeValidated()` is strikt fail-closed met geredacteerde `console.warn` (`D-10`, `WR-02`) en dode `WR-03` toggles zijn verwijderd | ✓ VERIFIED | `src/core/rpc/base.ts` bevat `isValidationFailureEnvelope`, `redactIssues`, `code: "validation_error"`; 0 hits voor `setStrictValidationOverride` / `isStrictValidationEnv` in `src/`; `src/core/rpcClient.test.ts` (20/20 PASSED) |
| 10 | Alle 130 `invokeOk(` call sites zijn gemigreerd naar gevalideerde calls (`P46-FU-02`) en alle 10 parameter-mismatches opgelost (`FE-CORE-23`) | ✓ VERIFIED | `Select-String "invokeOk" src/core/rpc/*.ts` toont alleen exportdefinitie (`base.ts:201`) en re-export (`index.ts:3`); `test_frontend_rpc_modules_have_no_invoke_ok_and_aligned_params` PASSED (incl. WR-01 fix) |
| 11 | Gedeelde client-side validatie voor URL, SHA-256 en bestandsnamen (`FE-CORE-25`) | ✓ VERIFIED | `src/core/rpc/validators.ts` exporteert `validateSafeUrl`, `validateSha256`, `validateSafeFilename` met strikte checks |
| 12 | `src/i18n/locales/*.ts` is SSOT geëxporteerd naar `py_modules/assets/locales/*.json` zonder `vm.runInNewContext` (`WR-04`) | ✓ VERIFIED | `test_i18n_ts_and_json_locales_are_in_sync` PASSED; `scripts/codegen.py --check` -> `0 drifted files` |
| 13 | `useTranslation()` gebruikt `useSyncExternalStore` + `SteamClient.Settings.GetCurrentLanguage()` + Valibot `LocaleResultSchema` op `get_locale` (`SH-14`, `IN-04`) | ✓ VERIFIED | `src/i18n/index.ts:1,132,198,389` geverifieerd; `src/i18n/index.test.ts` (2/2 PASSED); `CollectionActionModal.tsx` gebruikt `useTranslation()` + `t("collectionAction.*")` |
| 14 | `useGrabMoveOrder` voorkomt dubbele rAF/uid-collisies, `triggerController` heeft `NaN`-guard, `formatMs(Infinity)` -> `"0:00"`, `DeckifyImage` heeft optionele `alt`-prop (`SH-16`, `SH-17`) | ✓ VERIFIED | Geverifieerd in `useGrabMoveOrder.ts` (`cancelAnimationFrame` + `uid`-dedupe), `triggerController.ts:40` (`Number.isFinite`), `src/utils.ts:4` (`!Number.isFinite(ms) || ms <= 0`), `DeckifyImage.tsx:45` (`alt?: string`) |
| 15 | Alle 27 `v.strictObject`-schema's worden cross-language getest tegen Python-fixtures (`TEST-02`, `TEST-03`) | ✓ VERIFIED | `src/contracts/schemas.test.ts` (55/55 PASSED) + `tests/contract/test_codegen_contracts.py` (6/6 PASSED) |
| 16 | `eslint-plugin-deckify.mjs` vangt `*.t(...)` en `flow-children={"row"}` (`OPS-08`) | ✓ VERIFIED | `scripts/eslint-plugin-deckify.mjs:109-111` en `L131-134` geverifieerd |
| 17 | `run_mutation_gates.py` werkt op Windows met opgeschoonde `parse_mutmut_score` (`OPS-08`, `IN-01`) | ✓ VERIFIED | `py scripts/run_mutation_gates.py --check-config` -> `Mutation gate config check passed (min_score=80.0%).` |
| 18 | `pnpm run codegen:check` draait in CI en pre-commit (`D-17`, `WR-07`, `IN-03`) | ✓ VERIFIED | `.github/workflows/ci.yml:102` en `.husky/pre-commit:43,48` geverifieerd |
| 19 | `SyncedLine.time_ms` synchroniseert lyrics live tijdens Spotify-playback (`48-UAT.md` Test 3) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Code en schema aanwezig en getypecheckt; live playback-test geblokkeerd door ontbrekende actieve Spotify-playback tijdens CDP-check |
| 20 | `usePlaybackClock` (`nowMs()`, delta-cap, `seekTimerRef`-cleanup uit `IN-02`) houdt voortgangsbalk en scrub-gedrag stabiel tijdens playback (`48-UAT.md` Test 4) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `src/core/time.ts` (`performance.now()`), `MAX_CLOCK_DELTA_MS = 10000` en `seekTimerRef` aanwezig; live playback-scrub/track-wissel niet uitgeoefend tijdens CDP-check |

**Score:** 18/20 truths verified (2 present, behavior-unverified)

### Required Artifacts

| Artifact | Expected | Status | Details |
| --- | --- | --- | --- |
| `py_modules/core/default_settings_gen.py` | Gegenereerde `DEFAULT_SETTINGS` uit `SettingsV2` | ✓ VERIFIED | Geïmporteerd in `py_modules/core/config.py:122` |
| `scripts/codegen.py` | Pure-stdlib SSOT codegen (AST locale parser, `$defs`, `types.ts`, `settingsMeta.ts`) | ✓ VERIFIED | `--check` rapporteert `0 drifted files` |
| `src/contracts/types.ts` | Gegenereerde/re-exported types (`RpcEnvelope`, `SyncedLine.time_ms`) | ✓ VERIFIED | `RpcEnvelope` re-export op L8, `time_ms` op L212, 0 `.timeMs` refs |
| `src/contracts/settingsMeta.ts` | Tree-shakeable sectie-exports + `SETTINGS_META` | ✓ VERIFIED | 6 sectie-exports + gecomposeerde `SETTINGS_META` |
| `src/core/rpc/validators.ts` | Client-side URL/SHA-256/filename validators | ✓ VERIFIED | `validateSafeUrl`, `validateSha256`, `validateSafeFilename` |
| `src/core/rpc/base.ts` | Fail-closed `invokeValidated()` + `redactIssues()` | ✓ VERIFIED | `isValidationFailureEnvelope` & `validation_error` aanwezig; dode `WR-03` code weg |
| `src/i18n/index.ts` | `useSyncExternalStore`, `SteamClient` guard, Valibot `get_locale` | ✓ VERIFIED | Alle 3 patronen bevestigd in broncode |
| `src/contracts/schemas.test.ts` | Cross-language Valibot tests voor alle 27 `v.strictObject`-schema's | ✓ VERIFIED | 55/55 PASSED |
| `tests/contract/test_codegen_contracts.py` | Bidirectionele contract- en i18n-pariteitstest | ✓ VERIFIED | 6/6 PASSED (incl. WR-01 fix) |
| `tests/unit/test_rpc_bugfixes_p48.py` | Regressietests `RPC-03`, `RPC-04`, `RPC-05` | ✓ VERIFIED | 6/6 PASSED |
| `scripts/cdp-tests/26-phase48-contracts-i18n.mjs` | Modulaire SteamOS GamepadUI CDP-verificatie | ✓ VERIFIED | Opent Settings -> General (`G-48-2` gefixt in `261220-n3s`, 9/9 checks PASS volgens `48-UAT.md`) |

### Key Link Verification

| From | To | Via | Status | Details |
| --- | --- | --- | --- | --- |
| `py_modules/contracts/settings.py` | `py_modules/core/default_settings_gen.py` | `scripts/codegen.py` | ✓ WIRED | `codegen.py --check` -> 0 drift |
| `py_modules/core/default_settings_gen.py` | `py_modules/core/config.py` | `import DEFAULT_SETTINGS` | ✓ WIRED | `config.py:122` |
| `py_modules/contracts/rpc.py` | `tests/contract/test_codegen_contracts.py` | 1:1 `Plugin <-> RPC_SPECS <-> src/core/rpc/*.ts` | ✓ WIRED | 6/6 tests groen |
| `src/i18n/locales/*.ts` | `py_modules/assets/locales/*.json` | `scripts/codegen.py` AST export | ✓ WIRED | `test_i18n_ts_and_json_locales_are_in_sync` groen |
| `src/i18n/index.ts` | `src/contracts/validators.ts` | `v.safeParse(LocaleResultSchema, raw)` | ✓ WIRED | `src/i18n/index.ts:3,198` |
| `.github/workflows/ci.yml` | `scripts/codegen.py` | `pnpm run codegen:check` | ✓ WIRED | `ci.yml:102` |
| `.husky/pre-commit` | `scripts/codegen.py` | `HAS_CONTRACTS` incl. `i18n/locales` | ✓ WIRED | `.husky/pre-commit:43,48` |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| --- | --- | --- | --- |
| Codegen & i18n SSOT drift check | `py scripts/codegen.py --check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| Contract & RPC bugfix pytest | `py -m pytest tests/contract/ tests/unit/test_rpc_bugfixes_p48.py -v` | 60 passed, 1 failed (`test_shutdown_system` — Windows mist `/usr/bin/systemctl`, pre-existing INT-21 uit Phase 47) | ✓ PASS (met omgevingsnotitie) |
| Frontend contract/RPC/i18n Vitest | `pnpm exec vitest run src/contracts/schemas.test.ts src/core/rpcClient.test.ts src/i18n/index.test.ts --maxWorkers=1 --no-file-parallelism` | 3 files, 77 tests passed | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` | `tsc --noEmit` -> exit 0 | ✓ PASS |
| Mutation gate config (Windows) | `py scripts/run_mutation_gates.py --check-config` | `Mutation gate config check passed (min_score=80.0%).` | ✓ PASS |

### Requirements Coverage

Alle 30 Phase 48 audit-requirements + `P46-FU-02` (31 totaal) zijn aanwezig in de `48-*-PLAN.md` frontmatter en afgedekt (0 orphaned requirements):

| Requirement | Source Plan | Status | Evidence |
| --- | --- | --- | --- |
| `CORE-01` | 48-01 | ✓ SATISFIED | `default_settings_gen.py` gegenereerd uit `SettingsV2`; 131/131 keys |
| `CORE-03` | 48-01 | ✓ SATISFIED | `config.py` schrijft `schema_version: 2`; live UAT Test 1 PASS |
| `RPC-03` | 48-02 | ✓ SATISFIED | `TestRpc03RefreshLocalTrackMetadata` (3/3 PASSED) |
| `RPC-04` | 48-02 | ✓ SATISFIED | `TestRpc04EnterPocketMode` (2/2 PASSED) |
| `RPC-05` | 48-02 | ✓ SATISFIED | `TestRpc05GetTrackCanvas` PASSED |
| `CONT-01` | 48-01 | ✓ SATISFIED | `test_all_json_schemas_are_self_contained` PASSED |
| `CONT-02` | 48-01 | ✓ SATISFIED | `test_default_settings_covers_all_settings_v2_keys` PASSED |
| `CONT-03` | 48-02 | ✓ SATISFIED | `schemas.test.ts` (55/55 PASSED) |
| `CONT-04` | 48-01 | ✓ SATISFIED | `default_factory()` geëvalueerd in `codegen.py` + `default_settings_gen.py` |
| `CONT-06` | 48-01 | ✓ SATISFIED | `FieldMeta`-bounds geëmitteerd naar Valibot; `codegen:check` groen |
| `CONT-07` | 48-02 | ✓ SATISFIED | `test_plugin_public_callables_match_rpc_specs_1_to_1` PASSED |
| `CONT-09` | 48-01 | ✓ SATISFIED | `types.ts` gegenereerd; `tsc --noEmit` groen |
| `CONT-10` | 48-01 | ✓ SATISFIED | `settingsMeta.ts` & `default_settings_gen.py` synchroon via `codegen.py` |
| `CONT-11` | 48-01, 48-02 | ✓ SATISFIED | `test_rpc_schema_methods_match_rpc_specs` PASSED |
| `CONT-12` | 48-01 | ✓ SATISFIED | `toast_position` enum/hyphen normalisatie; `codegen:check` groen |
| `CONT-13` | 48-01 | ✓ SATISFIED | Bounds op `audio.bitrate` & `cache_quota_mb` via `codegen.py` |
| `CONT-14` | 48-01 | ✓ SATISFIED | `ChordBindingsMap` + `voice_search` in contracten; `test_chord_settings.py` (8/8 PASSED) |
| `CONT-15` | 48-02 | ✓ SATISFIED | Null-safe feature status filtering + `schemas.test.ts` groen |
| `CONT-16` | 48-01 | ✓ SATISFIED | `FeatureStatus` strikt contract; `schemas.test.ts` groen |
| `CONT-17` | 48-01 | ✓ SATISFIED | `RpcEnvelope.ok` verplicht & `RepeatResult.repeat_state` Literal; `schemas.test.ts` groen |
| `CONT-18` | 48-01 | ✓ SATISFIED | Tree-shakeable `settingsMeta.ts`, `RpcEnvelope` re-export, `SyncedLine.time_ms`, LF endings |
| `FE-CORE-23` | 48-03 | ✓ SATISFIED | `test_frontend_rpc_modules_have_no_invoke_ok_and_aligned_params` PASSED (incl. WR-01) |
| `FE-CORE-25` | 48-03 | ✓ SATISFIED | `src/core/rpc/validators.ts` geïmplementeerd en geëxporteerd |
| `FE-FEAT-09` | 48-01 | ✓ SATISFIED | 6 UI-setting keys opgenomen in `default_settings_gen.py` & live UAT Test 1 |
| `SH-14` | 48-04 | ✓ SATISFIED | `useSyncExternalStore` + `SteamClient` guard + Valibot `get_locale` (`IN-04`); `index.test.ts` groen |
| `SH-16` | 48-04 | ? NEEDS HUMAN | `nowMs()`/delta-cap/`seekTimerRef` (`IN-02`), `useGrabMoveOrder` en `triggerController` geverifieerd in code; live scrub/track-wissel wacht op actieve playback (`48-UAT.md` Test 4) |
| `SH-17` | 48-04 | ✓ SATISFIED | `DeckifyImage` `alt?: string`, `formatMs(Infinity) -> "0:00"`, `CollectionActionModal` gelokaliseerd, i18n JSON in sync |
| `TEST-02` | 48-05 | ✓ SATISFIED | `tests/contract/test_codegen_contracts.py` (6/6 PASSED) |
| `TEST-03` | 48-05 | ✓ SATISFIED | `src/contracts/schemas.test.ts` (55/55 PASSED) |
| `OPS-08` | 48-05 | ✓ SATISFIED | `eslint-plugin-deckify.mjs` + `run_mutation_gates.py --check-config` groen |
| `P46-FU-02` | 48-03 | ✓ SATISFIED | 0 `invokeOk(` call sites over in `src/core/rpc/*.ts` |

### Review Disposition & UAT Status

- **`48-REVIEW-DISPOSITION.md`:** 12/12 bevindingen afgehandeld (`open: 0`, `fixed: 12` — 7 warnings `WR-01`..`WR-07`, 5 info `IN-01`..`IN-05`). `WR-03` (verwijderde dode `setStrictValidationOverride`/`isStrictValidationEnv`) is in de codebase bevestigd (0 hits in `src/`).
- **`48-UAT.md`:** 4/6 tests `pass` (Tests 1, 2, 5, 6 — incl. live Steam Machine verificatie na quick tasks `261220-n3s` en `261220-nhw`), 2/6 tests `blocked` door ontbrekende actieve Spotify-playback (`physical-device`: Tests 3 & 4). *Opmerking:* de frontmatter (`status: partial`) en de verouderde `G-48-2`-sectie in `48-UAT.md` zijn niet overschreven maar weerspiegelen nog de staat van vóór quick task `261220-n3s`.

### Anti-Patterns & Environment Notes

| File | Line | Pattern | Severity | Impact |
| --- | --- | --- | --- | --- |
| `tests/contract/test_plugin_api.py` | 536 | `test_shutdown_system` faalt op Windows (`systemctl` ontbreekt in `py_modules/integrations/steam/system.py:62`) | ℹ️ Info | Pre-existing Phase 47 Linux-only check (`INT-21`), geen Phase 48-regressie |
| `.planning/phases/48-contract-codegen-i18n-unificatie/48-UAT.md` | 2, 65 | Frontmatter `status: partial` en `G-48-2` nog aanwezig terwijl Test 2 op `pass` staat | ℹ️ Info | Alleen documentatie-achterstand na quick task `261220-n3s`; bewust niet overschreven |

### Human Verification Required

1. **Lyrics-synchronisatie tijdens actieve Spotify-playback (`48-UAT.md` Test 3)**
   - **Test:** Start een nummer met gesynchroniseerde lyrics en open het Lyrics-tabblad (plus optioneel Overlay / TV Split View).
   - **Expected:** De actieve regel markeert op het juiste moment en schuift synchroon mee op basis van `SyncedLine.time_ms`.
   - **Why human:** Vereist actieve Spotify-playback op een fysiek apparaat (`playbackStarted=false` tijdens geautomatiseerde CDP-check).

2. **Voortgangsbalk en scrub-gedrag tijdens actieve Spotify-playback (`48-UAT.md` Test 4)**
   - **Test:** Spoel tijdens actieve Spotify-playback vooruit/achteruit en wissel daarna van track.
   - **Expected:** Timer en voortgangsbalk blijven vloeiend zonder `NaN`, `0:00`-flitsen of terugspringen na het scrubben.
   - **Why human:** Vereist actieve Spotify-playback op een fysiek apparaat om `usePlaybackClock` (`nowMs()`, delta-cap en `seekTimerRef`-cleanup uit `IN-02`) end-to-end te testen.

### Gaps Summary

Er zijn **geen blokkerende code-gaps** gevonden in Phase 48. Alle 30 Phase 48 audit-requirements en `P46-FU-02` zijn geïmplementeerd, gekoppeld en geautomatiseerd geverifieerd (incl. `codegen.py --check`, `test_codegen_contracts.py`, `test_rpc_bugfixes_p48.py`, `schemas.test.ts`, `rpcClient.test.ts`, `i18n/index.test.ts`, `tsc --noEmit` en `run_mutation_gates.py --check-config`). De status is `human_needed` uitsluitend vanwege de 2 open fysieke playback-checks uit `48-UAT.md` (Tests 3 en 4).

---

_Verified: 2026-12-20T16:25:00Z_
_Verifier: the agent (gsd-verifier)_
