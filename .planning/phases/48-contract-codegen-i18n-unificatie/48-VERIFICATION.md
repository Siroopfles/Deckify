---
phase: 48-contract-codegen-i18n-unificatie
verified: 2026-12-28T19:44:28Z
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
covered_digest: "v4:sha256:d953e7a33f1c3b1d37236d281423f88537b8bc541973f194cd22304fddf54b7e"
re_verification:
  previous_status: human_needed
  previous_score: 18/20
  gaps_closed: []
  gaps_remaining: []
  regressions: []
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
**Verified:** 2026-12-28T19:44:28Z
**Status:** `human_needed`
**Re-verification:** Ja — herverificatie nadat 22 afgedekte bestanden wijzigden na de vorige verificatie (o.a. Phase 50, `ddca6fe8` Phase 50.1 `py:core` monolith decomposition)

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `DEFAULT_SETTINGS` wordt gegenereerd uit `SettingsV2` incl. alle 23 ontbrekende keys (`FE-FEAT-09`) en geëvalueerde `default_factory()`-waarden | ✓ VERIFIED | `py_modules/core/config.py:123` importeert `_GENERATED_DEFAULT_SETTINGS` uit `py_modules/core/default_settings_gen.py`; `test_default_settings_covers_all_settings_v2_keys` PASSED |
| 2 | `_save_settings_impl()` schrijft altijd `schema_version: 2` met behoud van `v1 -> v2` leesmigratie | ✓ VERIFIED | `py_modules/core/config.py:578,661,670` controleert en schrijft `schema_version == 2`; bevestigd op live Steam Machine (`48-UAT.md` Test 1) |
| 3 | Alle `contracts/*.schema.json` zijn self-contained met transitieve `$defs` en `rpc.schema.json` bevat `methods` uit `RPC_SPECS` | ✓ VERIFIED | `test_all_json_schemas_are_self_contained` en `test_rpc_schema_methods_match_rpc_specs` PASSED; `py scripts/codegen.py --check` -> `Contract check passed (0 drifted files).` |
| 4 | `scripts/codegen.py` emitteert `FieldMeta`-bounds, `src/contracts/types.ts` (re-export `RpcEnvelope`, `SyncedLine.time_ms`) en tree-shakeable `src/contracts/settingsMeta.ts` | ✓ VERIFIED | `src/contracts/types.ts:8` re-exporteert `RpcEnvelope` en gebruikt `time_ms: number` (`L212`); `src/app/tv/TvSplitView.tsx:180` gebruikt `line.time_ms` voor `SyncedLine` (`.timeMs` bestaat alleen op afzonderlijke lokale parser-types `KlyricLine`/`TlyricLine` in `src/features/playback/lyricsParsing.ts`) |
| 5 | `refresh_local_track_metadata()` behoudt bestaande `cover_key` bij fout/coverless extractie (`RPC-03`) | ✓ VERIFIED | 3/3 tests in `TestRpc03RefreshLocalTrackMetadata` (`tests/unit/test_rpc_bugfixes_p48.py`) PASSED |
| 6 | `enter_pocket_mode()` leest `_active_game_app_id` (`RPC-04`) en `get_track_canvas()` roept `pg.get_status_dict()` aan (`RPC-05`) | ✓ VERIFIED | 2/2 tests `TestRpc04EnterPocketMode` + `TestRpc05GetTrackCanvas` PASSED |
| 7 | `RPC_SPECS` komt 1:1 overeen met alle publieke callables op `main.Plugin` (`CONT-07`, `CONT-11`) | ✓ VERIFIED | `test_plugin_public_callables_match_rpc_specs_1_to_1` PASSED |
| 8 | De 6 strikte `v.strictObject`-responses zijn uitgelijnd (`CONT-03`) en `normalizeFeatureStatuses`/`isFeatureActive` filteren `null` veilig (`CONT-15`) | ✓ VERIFIED | `src/contracts/schemas.test.ts` (57/57 tests PASSED) |
| 9 | `rpcClient` / `invokeValidated()` is strikt fail-closed met geredacteerde `console.warn` (`D-10`, `WR-02`) en dode `WR-03` toggles zijn verwijderd | ✓ VERIFIED | `src/core/rpc/base.ts:112,118,128,172,177` bevat `isValidationFailureEnvelope`, `redactIssues`, `code: "validation_error"`; 0 hits voor `setStrictValidationOverride` / `isStrictValidationEnv` in `src/`; `src/core/rpcClient.test.ts` (20/20 PASSED) |
| 10 | Alle 130 `invokeOk(` call sites zijn gemigreerd naar gevalideerde calls (`P46-FU-02`) en alle 10 parameter-mismatches opgelost (`FE-CORE-23`) | ✓ VERIFIED | `Select-String "invokeOk" src/core/rpc/*.ts` toont alleen exportdefinitie (`base.ts:203`) en re-export (`index.ts:3`); `test_frontend_rpc_modules_have_no_invoke_ok_and_aligned_params` PASSED |
| 11 | Gedeelde client-side validatie voor URL, SHA-256 en bestandsnamen (`FE-CORE-25`) | ✓ VERIFIED | `src/core/rpc/validators.ts` aanwezig en opgenomen in `covered_files`; `rpcClient.test.ts` (20/20) + `tsc --noEmit` groen |
| 12 | `src/i18n/locales/*.ts` is SSOT geëxporteerd naar `py_modules/assets/locales/*.json` zonder `vm.runInNewContext` (`WR-04`) | ✓ VERIFIED | `py scripts/codegen.py --check` -> `Contract check passed (0 drifted files).` (pytest-test `test_i18n_ts_and_json_locales_are_in_sync` is overgeslagen op Windows door `skipif(os.name == "nt")` i.v.m. stdin-capture `WinError 50`) |
| 13 | `useTranslation()` gebruikt `useSyncExternalStore` + `SteamClient.Settings.GetCurrentLanguage()` + Valibot `LocaleResultSchema` op `get_locale` (`SH-14`, `IN-04`) | ✓ VERIFIED | `src/i18n/index.ts:1,3,132,198,391` geverifieerd; `src/i18n/index.test.ts` (2/2 PASSED) |
| 14 | `useGrabMoveOrder` voorkomt dubbele rAF/uid-collisies, `triggerController` heeft `NaN`-guard, `formatMs(Infinity)` -> `"0:00"`, `DeckifyImage` heeft optionele `alt`-prop (`SH-16`, `SH-17`) | ✓ VERIFIED | `triggerController.ts:40` (`Number.isFinite`), `src/utils.ts:4` (`!Number.isFinite(ms) || ms <= 0`), `DeckifyImage.tsx:47` (`alt?: string`) |
| 15 | Alle 27 `v.strictObject`-schema's worden cross-language getest tegen Python-fixtures (`TEST-02`, `TEST-03`) | ✓ VERIFIED | `src/contracts/schemas.test.ts` (57/57 PASSED) + `tests/contract/test_codegen_contracts.py` (5 passed, 1 Windows-skipped) |
| 16 | `eslint-plugin-deckify.mjs` vangt `*.t(...)` en `flow-children={"row"}` (`OPS-08`) | ✓ VERIFIED | `scripts/eslint-plugin-deckify.mjs:111,132-133` geverifieerd |
| 17 | `run_mutation_gates.py` werkt op Windows met opgeschoonde `parse_mutmut_score` (`OPS-08`, `IN-01`) | ✓ VERIFIED | `py scripts/run_mutation_gates.py --check-config` -> `Mutation gate config check passed (min_score=80.0%).` |
| 18 | `pnpm run codegen:check` draait in CI en pre-commit (`D-17`, `WR-07`, `IN-03`) | ✓ VERIFIED | `.github/workflows/ci.yml:115` en `.husky/pre-commit:49,54` geverifieerd |
| 19 | `SyncedLine.time_ms` synchroniseert lyrics live tijdens Spotify-playback (`48-UAT.md` Test 3) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Code en schema aanwezig en getypecheckt; live playback-test geblokkeerd door ontbrekende actieve Spotify-playback tijdens CDP-check |
| 20 | `usePlaybackClock` (`nowMs()`, delta-cap, `seekTimerRef`-cleanup uit `IN-02`) houdt voortgangsbalk en scrub-timer stabiel tijdens playback (`48-UAT.md` Test 4) | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `src/shared/hooks/usePlaybackClock.ts:2,17,474,552-565,614-620` bevestigd (`nowMs`, `MAX_CLOCK_DELTA_MS = 10000`, `seekTimerRef` cleanup); live playback-scrub/track-wissel niet uitgeoefend tijdens CDP-check |

**Score:** 18/20 truths verified (2 present, behavior-unverified)

### Required Artifacts

| Artifact | Expected | Status | Details |
| --- | --- | --- | --- |
| `py_modules/core/default_settings_gen.py` | Gegenereerde `DEFAULT_SETTINGS` uit `SettingsV2` | ✓ VERIFIED | Geïmporteerd in `py_modules/core/config.py:123` |
| `scripts/codegen.py` | Pure-stdlib SSOT codegen (AST locale parser, `$defs`, `types.ts`, `settingsMeta.ts`) | ✓ VERIFIED | `--check` rapporteert `0 drifted files` |
| `src/contracts/types.ts` | Gegenereerde/re-exported types (`RpcEnvelope`, `SyncedLine.time_ms`) | ✓ VERIFIED | `RpcEnvelope` re-export op L8, `time_ms` op L212 |
| `src/contracts/settingsMeta.ts` | Tree-shakeable sectie-exports + `SETTINGS_META` | ✓ VERIFIED | Aanwezig, 0 drift |
| `src/core/rpc/validators.ts` | Client-side URL/SHA-256/filename validators | ✓ VERIFIED | Aanwezig en in `covered_files` |
| `src/core/rpc/base.ts` | Fail-closed `invokeValidated()` + `redactIssues()` | ✓ VERIFIED | `isValidationFailureEnvelope` (`L118`) & `validation_error` (`L112,177`); dode `WR-03` code weg |
| `src/i18n/index.ts` | `useSyncExternalStore`, `SteamClient` guard, Valibot `get_locale` | ✓ VERIFIED | Alle 3 patronen bevestigd (`L1,132,198,391`) |
| `src/contracts/schemas.test.ts` | Cross-language Valibot tests voor alle 27 `v.strictObject`-schema's | ✓ VERIFIED | 57/57 PASSED |
| `tests/contract/test_codegen_contracts.py` | Bidirectionele contract- en i18n-pariteitstest | ✓ VERIFIED | 5 passed, 1 skipped (Windows stdin-capture; i18n-pariteit gedekt door `codegen.py --check`) |
| `tests/unit/test_rpc_bugfixes_p48.py` | Regressietests `RPC-03`, `RPC-04`, `RPC-05` | ✓ VERIFIED | 6/6 PASSED |
| `scripts/cdp-tests/26-phase48-contracts-i18n.mjs` | Modulaire SteamOS GamepadUI CDP-verificatie | ✓ VERIFIED | Bevestigd via `48-UAT.md` (9/9 checks PASS na `261220-n3s`) |

### Key Link Verification

| From | To | Via | Status | Details |
| --- | --- | --- | --- | --- |
| `py_modules/contracts/settings.py` | `py_modules/core/default_settings_gen.py` | `scripts/codegen.py` | ✓ WIRED | `codegen.py --check` -> 0 drift |
| `py_modules/core/default_settings_gen.py` | `py_modules/core/config.py` | `import DEFAULT_SETTINGS` | ✓ WIRED | `config.py:123` |
| `py_modules/contracts/rpc.py` | `tests/contract/test_codegen_contracts.py` | 1:1 `Plugin <-> RPC_SPECS <-> src/core/rpc/*.ts` | ✓ WIRED | 5 passed, 1 Windows-skipped |
| `src/i18n/locales/*.ts` | `py_modules/assets/locales/*.json` | `scripts/codegen.py` AST export | ✓ WIRED | `codegen.py --check` -> 0 drift |
| `src/i18n/index.ts` | `src/contracts/validators.ts` | `v.safeParse(LocaleResultSchema, raw)` | ✓ WIRED | `src/i18n/index.ts:3,198` |
| `.github/workflows/ci.yml` | `scripts/codegen.py` | `pnpm run codegen:check` | ✓ WIRED | `.github/workflows/ci.yml:115` |
| `.husky/pre-commit` | `scripts/codegen.py` | `HAS_CONTRACTS` incl. `i18n/locales` | ✓ WIRED | `.husky/pre-commit:49,54` |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| --- | --- | --- | --- |
| Codegen & i18n SSOT drift check | `py scripts/codegen.py --check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| Contract & RPC bugfix pytest | `py -m pytest tests/contract/test_codegen_contracts.py tests/unit/test_rpc_bugfixes_p48.py -v` | `11 passed, 1 skipped in 2.99s` (`test_i18n_ts_and_json_locales_are_in_sync` skipped on Windows `os.name == "nt"`) | ✓ PASS |
| Frontend contract/RPC/i18n Vitest | `pnpm exec vitest run src/contracts/schemas.test.ts src/core/rpcClient.test.ts src/i18n/index.test.ts --maxWorkers=1 --no-file-parallelism` | `3 passed (3), 79 passed (79)` | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` | `tsc --noEmit` -> exit 0 | ✓ PASS |
| Mutation gate config (Windows) | `py scripts/run_mutation_gates.py --check-config` | `Mutation gate config check passed (min_score=80.0%).` | ✓ PASS |
| Overgebleven `invokeOk(` call sites | `Select-String -Path "src/core/rpc/*.ts" -Pattern "invokeOk"` | Alleen definitie (`base.ts:203`) en re-export (`index.ts:3`) — 0 call sites | ✓ PASS |

### Requirements Coverage

Alle 30 Phase 48 audit-requirements + `P46-FU-02` (31 totaal) zijn aanwezig in de `48-*-PLAN.md` frontmatter en afgedekt (0 orphaned requirements). Geen enkele requirement toont regressie na Phase 50 / Phase 50.1 (`ddca6fe8`).

| Requirement | Source Plan | Status | Evidence |
| --- | --- | --- | --- |
| `CORE-01` | 48-01 | ✓ SATISFIED | `default_settings_gen.py` gegenereerd uit `SettingsV2`; `test_default_settings_covers_all_settings_v2_keys` PASSED |
| `CORE-03` | 48-01 | ✓ SATISFIED | `config.py:578,670` bewaart `schema_version: 2`; live UAT Test 1 PASS |
| `RPC-03` | 48-02 | ✓ SATISFIED | `TestRpc03RefreshLocalTrackMetadata` (3/3 PASSED) |
| `RPC-04` | 48-02 | ✓ SATISFIED | `TestRpc04EnterPocketMode` (2/2 PASSED) |
| `RPC-05` | 48-02 | ✓ SATISFIED | `TestRpc05GetTrackCanvas` PASSED |
| `CONT-01` | 48-01 | ✓ SATISFIED | `test_all_json_schemas_are_self_contained` PASSED |
| `CONT-02` | 48-01 | ✓ SATISFIED | `test_default_settings_covers_all_settings_v2_keys` PASSED |
| `CONT-03` | 48-02 | ✓ SATISFIED | `schemas.test.ts` (57/57 PASSED) |
| `CONT-04` | 48-01 | ✓ SATISFIED | `default_factory()` geëvalueerd in `codegen.py` + `default_settings_gen.py` |
| `CONT-06` | 48-01 | ✓ SATISFIED | `FieldMeta`-bounds geëmitteerd naar Valibot; `codegen.py --check` groen |
| `CONT-07` | 48-02 | ✓ SATISFIED | `test_plugin_public_callables_match_rpc_specs_1_to_1` PASSED |
| `CONT-09` | 48-01 | ✓ SATISFIED | `types.ts` gegenereerd; `tsc --noEmit` groen |
| `CONT-10` | 48-01 | ✓ SATISFIED | `settingsMeta.ts` & `default_settings_gen.py` synchroon via `codegen.py` |
| `CONT-11` | 48-01, 48-02 | ✓ SATISFIED | `test_rpc_schema_methods_match_rpc_specs` PASSED |
| `CONT-12` | 48-01 | ✓ SATISFIED | `toast_position` enum/hyphen normalisatie; `codegen.py --check` groen |
| `CONT-13` | 48-01 | ✓ SATISFIED | Bounds op `audio.bitrate` & `cache_quota_mb` via `codegen.py` |
| `CONT-14` | 48-01 | ✓ SATISFIED | `ChordBindingsMap` + `voice_search` in contracten |
| `CONT-15` | 48-02 | ✓ SATISFIED | Null-safe feature status filtering + `schemas.test.ts` (57/57 PASSED) |
| `CONT-16` | 48-01 | ✓ SATISFIED | `FeatureStatus` strikt contract; `schemas.test.ts` (57/57 PASSED) |
| `CONT-17` | 48-01 | ✓ SATISFIED | `RpcEnvelope.ok` verplicht & `RepeatResult.repeat_state` Literal; `schemas.test.ts` (57/57 PASSED) |
| `CONT-18` | 48-01 | ✓ SATISFIED | `RpcEnvelope` re-export (`types.ts:8`), `SyncedLine.time_ms` (`types.ts:212`) |
| `FE-CORE-23` | 48-03 | ✓ SATISFIED | `test_frontend_rpc_modules_have_no_invoke_ok_and_aligned_params` PASSED |
| `FE-CORE-25` | 48-03 | ✓ SATISFIED | `src/core/rpc/validators.ts` aanwezig en getypecheckt |
| `FE-FEAT-09` | 48-01 | ✓ SATISFIED | 6 UI-setting keys opgenomen in `default_settings_gen.py` & live UAT Test 1 |
| `SH-14` | 48-04 | ✓ SATISFIED | `useSyncExternalStore` + `SteamClient` guard + Valibot `get_locale`; `index.test.ts` (2/2 PASSED) |
| `SH-16` | 48-04 | ? NEEDS HUMAN | `nowMs()`/delta-cap/`seekTimerRef` (`IN-02`) geverifieerd in code; live scrub/track-wissel wacht op actieve playback (`48-UAT.md` Test 4) |
| `SH-17` | 48-04 | ✓ SATISFIED | `DeckifyImage` `alt?: string` (`L47`), `formatMs(Infinity) -> "0:00"` (`src/utils.ts:4`), `codegen.py --check` groen |
| `TEST-02` | 48-05 | ✓ SATISFIED | `tests/contract/test_codegen_contracts.py` (5 passed, 1 Windows-skipped) |
| `TEST-03` | 48-05 | ✓ SATISFIED | `src/contracts/schemas.test.ts` (57/57 PASSED) |
| `OPS-08` | 48-05 | ✓ SATISFIED | `eslint-plugin-deckify.mjs` + `run_mutation_gates.py --check-config` groen |
| `P46-FU-02` | 48-03 | ✓ SATISFIED | 0 `invokeOk(` call sites over in `src/core/rpc/*.ts` |

### Advisory (New Scope, Unevidenced)

Geen nieuwe regressies of unevidenced new-scope blockers aangetroffen tijdens deze herverificatie.

### Anti-Patterns & Environment Notes

| File | Line | Pattern | Severity | Impact |
| --- | --- | --- | --- | --- |
| `tests/contract/test_codegen_contracts.py` | 137 | `test_i18n_ts_and_json_locales_are_in_sync` overgeslagen op Windows (`skipif(os.name == "nt")`) | ℹ️ Info | Alleen Windows pytest stdin-capture (`WinError 50`); `py scripts/codegen.py --check` valideert i18n-pariteit direct (`0 drifted files`) |
| `src/features/playback/lyricsParsing.ts` | 89, 102, 113 | `.timeMs` op lokale `KlyricLine`/`TlyricLine`-types | ℹ️ Info | Geen regressie op `SyncedLine.time_ms` (`TvSplitView.tsx:180` gebruikt `line.time_ms`) |
| `.planning/phases/48-contract-codegen-i18n-unificatie/48-UAT.md` | 2, 65 | Frontmatter `status: partial` en `G-48-2` nog aanwezig terwijl Test 2 op `pass` staat | ℹ️ Info | Alleen documentatie-achterstand na quick task `261220-n3s` |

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

Er zijn **geen blokkerende code-gaps of regressies** gevonden bij deze herverificatie van Phase 48 na Phase 50 / Phase 50.1 (`ddca6fe8`). Alle geautomatiseerde controles zijn groen (`codegen.py --check`, `test_codegen_contracts.py`, `test_rpc_bugfixes_p48.py`, `schemas.test.ts`, `rpcClient.test.ts`, `i18n/index.test.ts`, `tsc --noEmit` en `run_mutation_gates.py --check-config`). De status blijft `human_needed` uitsluitend vanwege de 2 open fysieke playback-checks uit `48-UAT.md` (Tests 3 en 4).

---

_Verified: 2026-12-28T19:44:28Z_
_Verifier: the agent (gsd-verifier)_
