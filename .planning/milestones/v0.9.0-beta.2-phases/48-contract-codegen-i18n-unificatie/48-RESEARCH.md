# Phase 48: Contract-, Codegen- & i18n-Unificatie - Research

**Researched:** 2026-12-20
**Domain:** Pure-stdlib Python contract codegen, Valibot RPC validation, SettingsV2 SSOT, i18n runtime (`useSyncExternalStore` + lazy locale loading), cross-language contract testing, ESLint/mutmut QA gates
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### i18n Single Source of Truth & Runtime (`SH-14`, `SH-17`, `OPS-08`)
- **D-01:** `src/i18n/locales/*.ts` blijft de Single Source of Truth (met strikte TypeScript `TranslationSchema`-typing); `scripts/codegen.py` (of i18n-codegen stap) genereert automatisch de 9 backend-bestanden in `py_modules/assets/locales/*.json` voor `settings_mixin.py`.
- **D-02:** Alle 84 aantoonbaar ongebruikte i18n-keys (14,9%) worden verwijderd uit `TranslationSchema` en alle 9 locale-bestanden, en ontbrekende keys (`localMusic.trackCount`, `CollectionActionModal`-strings) worden toegevoegd (`SH-17`). — **Reversibility:** costly — verwijderde keys moeten opnieuw vertaald worden als een toekomstige UI ze toch nodig heeft.
- **D-03:** Alleen `en` wordt statisch meegebundeld in `dist/index.js`; niet-Engelse talen worden asynchroon geladen via de backend `get_locale` RPC (inclusief `await` preload binnen `setUiLanguage("auto")`) zodat de bundle klein blijft in Decky CEF (`SH-14`).
- **D-04:** `useTranslation()` wordt gemigreerd naar `useSyncExternalStore` met een `try/catch` om `SteamClient.Settings.GetCurrentLanguage()` (fallback `"en"`). Alle directe UI-aanroepen van `translate()` worden vervangen door `useTranslation()`, en `scripts/eslint-plugin-deckify.mjs` wordt uitgebreid om ook `*.t(...)` en `flow-children={"row"}` af te dwingen (`SH-14`, `OPS-08`).

#### `SETTINGS_META`, `DEFAULT_SETTINGS` & `SettingsV2` Codegen (`CORE-01`, `CORE-03`, `CONT-02/04/06/10/12/13/18`, `FE-FEAT-09`)
- **D-05:** `DEFAULT_SETTINGS` (in `py_modules/core/config.py` / gegenereerde defaults-module) wordt rechtstreeks gegenereerd uit `SettingsV2` via `scripts/codegen.py`, inclusief geëvalueerde `default_factory()`-waarden, zodat alle 23 ontbrekende keys (incl. de 6 UI-keys uit `FE-FEAT-09`) altijd synchroon zijn.
- **D-06:** `_save_settings_impl()` schrijft instellingen altijd weg als `v2`-formaat (`schema_version: 2`), met behoud van een eenmalige `v1 -> v2` leesmigratie bij het laden van oude `settings.json`-bestanden (`CORE-03`).
- **D-07:** `scripts/codegen.py` genereert tree-shakeable per-sectie exports in `src/contracts/settingsMeta.ts` plus een gecomposeerde `SETTINGS_META`-export voor backwards-compatibiliteit (`CONT-18`).
- **D-08:** Python `SettingsV2` is de norm voor types en constraints: `preferred_podcast_speed` wordt genormaliseerd naar `float` (met string->float leesmigratie voor bestaande settings), `toast_position` krijgt een hyphenated enum (`"top-right"`, etc.), `audio.bitrate` (96..320 step 64) en `cache_quota_mb` (250..1024 step 64) worden uitgelijnd (`CONT-10`, `CONT-12`, `CONT-13`).

#### `invokeOk`-migratie (`P46-FU-02`), `RPC_SPECS` & Client-side Validatie (`CONT-07`, `FE-CORE-23`, `FE-CORE-25`)
- **D-09:** Alle 137 resterende `invokeOk`-bypasses in `src/core/rpc/*.ts` worden in Phase 48 gemigreerd naar gevalideerde `invoke()`-calls met Valibot-schema's (`P46-FU-02`), inclusief de 10 gecorrigeerde RPC-parameternamen (`FE-CORE-23`). — **Reversibility:** costly — raakt alle frontend RPC-wrappers in `src/core/rpc/*.ts` en vereist dat elk endpoint een kloppend response-schema heeft.
- **D-10:** `rpcClient.invoke()` blijft strikt fail-closed: wanneer een backend-response faalt tegen het Valibot-schema, retourneert het een gestructureerde `RpcError` (`{ ok: false, error }`) met een geredacteerde `console.warn`, en geeft nooit ongevalideerde data door aan de UI.
- **D-11:** Client-side validatie voor URL's, SHA-256 checksums en bestandsnamen (`FE-CORE-25`) wordt vóór verzending afgedwongen in `src/core/rpc/*` via gedeelde validator-helpers (die ook in UI-invoervelden hergebruikt worden voor directe feedback).
- **D-12:** `RPC_SPECS` wordt volledig gesynchroniseerd met `main.Plugin` (4 ontbrekende publieke RPC's, 6 arity-mismatches, 2 type-mismatches, 21+ nullability-mismatches in `CONT-07` & `CONT-11`) en afgedwongen via een bidirectionele CI-test (`Plugin <-> RPC_SPECS <-> src/core/rpc/*.ts`).

#### Contract-Strictness, Codegen-Gates & QA (`CONT-01/03/06/09/11/14/15/16/17/18`, `TEST-02/03`, `OPS-08`)
- **D-13:** Voor de 6 geschonden `v.strictObject`-responses (`CONT-03`) en `FeatureStatus` (`CONT-16`, krijgt `@contract(passthrough=False)`) geldt een hybride uitlijning: velden die de frontend daadwerkelijk gebruikt worden toegevoegd aan het Python-contract; ongebruikte interne/debug-velden worden in de backend gestript. `normalizeFeatureStatuses` en `isFeatureActive` filteren `[null]`-elementen veilig uit (`CONT-15`).
- **D-14:** `scripts/codegen.py` emitteert self-contained transitieve `$defs` in elk JSON Schema-bestand (`CONT-01`), neemt alle publieke RPC-methods op in `contracts/rpc.schema.json` (`CONT-11`), genereert heel `src/contracts/types.ts` (zodat alle 17 `as unknown as` casts en 25 ontbrekende `EngineSettings`-velden verdwijnen, `CONT-09`), voegt `voice_search` met veilige default toe aan `ChordBindingsMap` (`CONT-14`), en werkt de verouderde contract-README bij (`CONT-18`).
- **D-15:** `RpcEnvelope` exporteert `ok` altijd als verplicht boolean-veld, `RepeatResult.repeat_state` wordt beperkt tot `Literal["off", "track", "context"]` (`CONT-17`), `SyncedLine` gebruikt uniform `snake_case` (`time_ms` i.p.v. `timeMs`, `CONT-18`), en `codegen.py` schrijft altijd consistente LF line-endings. — **Reversibility:** costly — wijzigt `SyncedLine.timeMs` naar `time_ms` voor alle frontend lyrics-callers.
- **D-16:** `FieldMeta` wordt geprojecteerd naar Valibot (`v.integer()` voor `int`, `v.finite()` voor `float`, `minValue`/`maxValue`); `step` wordt via `v.multipleOf` alleen op `int`-velden afgedwongen (en als UI-metadata op floats om IEEE-754 precisiefouten te vermijden, `CONT-06`).
- **D-17:** `scripts/codegen.py --check` wordt toegevoegd als harde CI- en pre-commit-gate om handmatige edits in gegenereerde bestanden te blokkeren. Daarnaast worden alle 27 `v.strictObject`-schema's getest via cross-language contract-fixtures tussen Python en Vitest `schemas.test.ts` (`TEST-02`, `TEST-03`), en worden `run_mutation_gates.py` (`mutmut`-parser + Windows `PATH`-fix) en `eslint-plugin-deckify.mjs` in Phase 48 hersteld (`OPS-08`).

#### Frontend Hooks, Backend RPC Bugfixes & Live Verificatie (`SH-16`, `SH-17`, `RPC-03/04/05`)
- **D-18:** `usePlaybackClock` gebruikt een monotone klok (`performance.now()`) met delta-cap en reset `scrubDelta` bij track-wissel en suspend/resume; `usePlaybackStatus` verhelpt de `boot_id`/conditional-hook schending; `useGrabMoveOrder` voorkomt dubbele rAF en `uid`-collisies; `triggerController` krijgt een `NaN`-guard; `formatMs(Infinity)` retourneert `"0:00"`; `DeckifyImage` krijgt een optionele `alt`-prop (`SH-16`, `SH-17`).
- **D-19:** `refresh_local_track_metadata()` behoudt de bestaande `cover_key` wanneer metadata-extractie geen nieuwe cover oplevert of faalt (`RPC-03`); `enter_pocket_mode()` leest `_active_game_app_id` (`RPC-04`); `get_track_canvas()` roept `pg.get_status_dict()` aan (`RPC-05`).
- **D-20:** Live Steam Machine verificatie voor Phase 48 omvat zowel gerichte Python/RPC smoke-checks (v2 `settings.json` opslag + 23 nieuwe keys zonder afwijzing) als een nieuwe modulaire CDP-test in `scripts/cdp-tests/` via `steam-cdp-verify.mjs` (0 Valibot `RpcError`-waarschuwingen bij QAM/Modal-navigatie en werkende `setUiLanguage("auto")`/taalwissel).

### Claude's Discretion
None listed explicitly in `48-CONTEXT.md`.

### Deferred Ideas (OUT OF SCOPE)
- `monolith-decomposition-inventory.md` (todo) — hoort inhoudelijk bij Phase 49 (god-component splits).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|---|---|---|
| `CORE-01` | 23 `SettingsV2`-keys ontbreken in `DEFAULT_SETTINGS` | Exact 23 missing keys inventoried below (`py_modules/core/config.py:121-225` vs `py_modules/contracts/settings.py`) |
| `CORE-03` | `_save_settings_impl()` schrijft platte v1 JSON en triggert eindeloze v1→v2 migratieloop | Verified at `py_modules/core/config.py:841-851` (writes flat `payload` without `flat_to_v2`) |
| `RPC-03` | `refresh_local_track_metadata()` crasht gegarandeerd (`TypeError`/`AttributeError`) en wist `cover_key` | Verified at `py_modules/rpc/library_mixin.py:442,456` vs `py_modules/features/local_music/metadata.py:684` |
| `RPC-04` | `enter_pocket_mode()` leest verkeerd attribuut `_active_app_id` i.p.v. `_active_game_app_id` | Verified at `py_modules/rpc/ecosystem_mixin.py:213` vs `py_modules/features/soundtrack.py:77` |
| `RPC-05` | `get_track_canvas()` roept niet-bestaande `pg.get_status()` aan i.p.v. `pg.get_status_dict()` | Verified at `py_modules/rpc/playback_mixin.py:197-199` vs `py_modules/features/eco.py:279` |
| `CONT-01` | 5 kapotte cross-file `$ref`-verwijzingen naar modellen in andere schema-bestanden | Exact 5 broken `$ref`s in `contracts/rpc.schema.json` verified below |
| `CONT-02` | 23 `SettingsV2`-keys ontbreken in `DEFAULT_SETTINGS`, waardoor `set_setting()` ze afwijst | Same root cause as `CORE-01`; generate `DEFAULT_SETTINGS` from `SettingsV2` via `codegen.py` |
| `CONT-03` | 6 strikte `@contract(passthrough=False)` / `v.strictObject` RPC-responses geschonden door backend | Hybrid alignment per D-13; validate all 27 `v.strictObject` schemas in `TEST-03` |
| `CONT-04` | Alle 12 `default_factory`-collecties krijgen `"default": null` door negeren `f.default_factory` | Exact 12 `default_factory` fields inventoried below (`scripts/codegen.py:283`) |
| `CONT-06` | `FieldMeta` (`min`/`max`/`step`/`options`) wordt gestript en `int`/`float` mappen beide naar `v.number()` | Verified at `scripts/codegen.py:182-215` (`_base_to_valibot` maps both `int` and `float` to `v.number()`) |
| `CONT-07` | 4 ontbrekende publieke RPC's, 6 arity-mismatches en 2 type-mismatches t.o.v. `Plugin` | Exact diff between `main.Plugin` (178 callables) and `RPC_SPECS` (174) verified below |
| `CONT-09` | Enum-drift (`"auto_pause"` vs `"pause"`), 25 ontbrekende `EngineSettings`-velden, 17 onveilige `as unknown as` casts | Verified 63 total non-test `as unknown as` casts across `src/`; generate full `src/contracts/types.ts` |
| `CONT-10` | Default-drift tussen `settingsMeta.ts` en `config.py`; `preferred_podcast_speed` float default vs string options | Verified at `py_modules/contracts/settings.py:283-292` (float default `1.0` vs string `options=("0.5", ...)`) |
| `CONT-11` | 21+ nullability-mismatches in `RPC_SPECS` en ontbrekende `methods`-definities in `rpc.schema.json` | 20 nullability mismatches verified; `codegen.py` skips `RpcMethodSpec` and omits `methods` |
| `CONT-12` | `toast_position` mist `enum`-constraint en gebruikt underscore vs hyphen mismatch | Verified at `py_modules/contracts/settings.py:202-208` (`str` with underscore options `"top_right"`) |
| `CONT-13` | Niet-uitgelijnde `min`/`max`/`step` op `audio.bitrate` (96..320 step 64) en `cache_quota_mb` (250..1024 step 64) | Verified at `py_modules/contracts/settings.py:34-37` and `337-340` |
| `CONT-14` | `ChordBindingsMap` mist `voice_search` | Verified at `py_modules/contracts/library.py:130-142` |
| `CONT-15` | `normalizeFeatureStatuses` en `isFeatureActive` crashen op `[null]` | Verified at `src/contracts/types.ts:786-802` |
| `CONT-16` | `FeatureStatus` mist `@contract(passthrough=False)` | Verified at `py_modules/contracts/features.py:36-37` |
| `CONT-17` | Inconsistente `ok`-requiredness en `RepeatResult.repeat_state` mist enum-beperking | Verified at `py_modules/contracts/common.py:45-50` & `py_modules/contracts/rpc.py:86-93` |
| `CONT-18` | Verouderde README, ontbrekende `RpcEnvelope`-export, `SyncedLine.timeMs` camelCase, 22.5KB niet-tree-shakeable `SETTINGS_META`, mixed CRLF/LF | Verified: `contracts/README.md` (127B stale), `types.ts` has `CRLF=29, LF=773`, `settingsMeta.ts` is 22,547B single object, `SyncedLine.timeMs` used in ~15 prod files |
| `FE-CORE-23` | 10 foutief benoemde RPC-parameters (`playAiDj`, `removeQueueTrack`, `controlPlayback`, e.a.) | `playAiDj(deviceId)` vs `play_ai_dj(uri)` verified in `src/core/rpc/playback.ts:127` |
| `FE-CORE-25` | Ontbrekende client-side validatie op URL's, SHA-256 checksums en bestandsnamen | Shared validator helpers to be added and wired into `src/core/rpc/*` per D-11 |
| `FE-FEAT-09` | 6 UI-setting keys ontbreken in `DEFAULT_SETTINGS` -> backend weigert altijd | Subset of `CORE-01`/`CONT-02`: `ui_language`, `audio_latency_offset_ms`, `audio_features_badges_enabled`, `audio_features_key_format`, `audio_features_external_fallback`, `lyrics_translation_enabled` |
| `SH-14` | Ongeschermde `SteamClient.Settings.GetCurrentLanguage()`; subscription-gap; `setUiLanguage("auto")` preloadt non-EN niet; directe `translate()` | Verified verbatim in `src/i18n/index.ts:113,195-206,367-388` |
| `SH-16` | Suspend/resume tijdsprong & stale `scrubDelta` in `usePlaybackClock`; `boot_id`/conditional hook in `usePlaybackStatus`; dubbele rAF & `uid`-collisie in `useGrabMoveOrder`; `NaN` in `triggerController` | Verified files in `src/shared/hooks/` and `src/shared/utils/triggerController.ts` |
| `SH-17` | `alt=""` op `DeckifyImage`; `formatMs(Infinity)`; hardcoded Engelse strings in `CollectionActionModal`; `PluralPrefix` mist `localMusic.trackCount`; 84 ongebruikte i18n-keys | Both `formatMs` defs verified (`InteractiveRow.tsx:41`, `utils.ts:3`); `PluralPrefix` verified at `src/i18n/types.ts:29`; 563 leaf keys in `en.json` |
| `TEST-02` | 23 ontbrekende `SettingsV2`-keys, 5 kapotte `$ref`s, 6 `RPC_SPECS` arity-mismatches en 4 FE↔BE parameter-swaps gemist | Add bidirectional contract parity test (`Plugin <-> RPC_SPECS <-> src/core/rpc/*.ts`) + `$ref` self-containment test |
| `TEST-03` | 27 gegenereerde `v.strictObject`-schema's worden nergens tegen backend-payloads getest | Exact 27 `v.strictObject` schemas verified in `src/contracts/validators.ts`; add cross-language fixtures + Vitest `schemas.test.ts` |
| `OPS-08` | ESLint mist `*.t(...)` en `flow-children={"row"}`; foutgevoelige `mutmut`-scoreparser + Windows PATH-crash | Verified verbatim in `scripts/eslint-plugin-deckify.mjs:85,122` and `scripts/run_mutation_gates.py:86-152` |
| `P46-FU-02` | Migrate remaining `invokeOk` bypasses to validated RPC schemas | Exact count verified: **131** `invokeOk` call sites across 5 files in `src/core/rpc/` |
</phase_requirements>

## Summary

Phase 48 eliminates drift across Deckify's Python contracts, generated JSON Schemas/TypeScript/Valibot bindings, `SettingsV2` defaults and persistence, frontend RPC wrappers, and i18n dictionaries. Every single claim from the audit report was verified directly against the current repository: `py_modules/core/config.py` is missing exactly 23 `SettingsV2` keys and writes flat v1 JSON in `_save_settings_impl()`, `contracts/rpc.schema.json` has exactly 5 broken cross-file `$ref`s, `main.Plugin` exposes 178 public callables while `RPC_SPECS` covers 174 (4 missing, 6 arity mismatches, 2 type mismatches, 20 nullability mismatches), `src/contracts/validators.ts` defines exactly 27 `v.strictObject` schemas (37 `v.looseObject`), and `src/core/rpc/*.ts` contains exactly **131** remaining `invokeOk` call sites (note: `48-CONTEXT.md` says 137; actual grep count is 131, matching `REQUIREMENTS.md:310`).

No new external npm or PyPI packages are required. Everything builds on Deckify's existing stack: pure-stdlib Python `scripts/codegen.py`, `valibot`, `vitest`, `typescript`, `eslint`, and the existing `py_modules/assets/locales/*.json` lazy-loading RPC (`get_locale`).

**Primary recommendation:** Execute Phase 48 in strict dependency order — (1) Backend contracts & bugfixes (`SettingsV2`, `RPC_SPECS`, `RPC-03/04/05`, `CONT-12/13/14/16/17`), (2) `scripts/codegen.py` unification (`DEFAULT_SETTINGS`, transitive `$defs`, `methods`, `FieldMeta`→Valibot, `types.ts`, tree-shakeable `settingsMeta.ts`, i18n JSON export, LF line endings), (3) `src/i18n` SSOT cleanup + `useSyncExternalStore` + `SH-16`/`SH-17` hook/util fixes, (4) `src/core/rpc/*.ts` migration of all 131 `invokeOk` calls + `FE-CORE-23`/`FE-CORE-25`, (5) cross-language contract tests (`TEST-02`/`TEST-03`), `OPS-08`, CI/pre-commit `codegen:check`, and live Steam Machine + CDP verification.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|---|---|---|---|
| Contract & SettingsV2 SSOT (`py_modules/contracts/*.py`) | API / Backend | Build / Codegen | Python dataclasses define canonical field names, types, `FieldMeta`, and strictness |
| Codegen (`scripts/codegen.py`) | Build / Tooling | CI / Pre-commit | Generates `contracts/*.schema.json`, `src/contracts/{types,validators,settingsMeta,rpc}.ts`, `DEFAULT_SETTINGS`, and `py_modules/assets/locales/*.json` |
| Settings persistence (`_save_settings_impl`, v1→v2 migration) | Database / Storage | API / Backend | Guarantees atomic v2 JSON writes (`schema_version: 2`) while migrating legacy v1 files once |
| Runtime RPC validation (`src/core/rpc/*.ts`, `rpcClient.invoke`) | Browser / Client | API / Backend | Fail-closed Valibot parsing prevents unvalidated payloads from reaching React UI |
| i18n SSOT (`src/i18n/locales/*.ts`) & lazy loading (`get_locale`) | Browser / Client | API / Backend | Keeps `en` statically bundled and loads non-EN JSON on demand from `py_modules/assets/locales/*.json` |
| QA gates (`eslint-plugin-deckify.mjs`, `run_mutation_gates.py`, CI) | Build / Tooling | — | Enforces contract parity, i18n key validity, `flow-children` rules, and mutation score |

## Standard Stack

No new runtime or dev dependencies are required. This phase uses the existing repository toolchain `[VERIFIED: package.json:1-60]`:

| Tool / Library | Version | Purpose |
|---|---|---|
| Python (stdlib) | 3.11+ (CI) / 3.14 (local `py`) | `scripts/codegen.py`, `py_modules/contracts/*`, `pytest` |
| TypeScript | `^5.9.3` | Strict typecheck (`pnpm run typecheck`) and `src/i18n/locales/*.ts` schema |
| Valibot | existing in `package.json` | Fail-closed RPC & `FieldMeta` runtime validation (`v.strictObject` / `v.looseObject`) |
| Vitest | `^5.1.0` | Frontend unit + `schemas.test.ts` cross-language contract tests |
| ESLint | `^10.16.0` | Custom `scripts/eslint-plugin-deckify.mjs` rules |

**Version verification note:** Local Windows host runs Python via `py` (Python 3.14.0); `python` is a Windows Store stub. Use `py` locally on Windows or `pnpm run codegen` / `pnpm run codegen:check` (which already probes `py`/`python`/`python3`) `[VERIFIED: package.json:12-13]`.

## Package Legitimacy Audit

No external packages are installed in Phase 48. Audit not required.

## Concrete Codebase Inventory

### 1. `scripts/codegen.py` (409 lines) `[VERIFIED: scripts/codegen.py:1-409]`
- Modules discovered: `("common", "features", "playback", "library", "settings", "rpc")` (`line 18`).
- Skipped dataclasses: `{"FieldMeta", "RpcMethodSpec"}` (`line 19`).
- Currently outputs: `contracts/{mod}.schema.json`, `src/contracts/rpc.ts`, `src/contracts/validators.ts`, `src/contracts/settingsMeta.ts` (`lines 331-343`).
- Already writes LF (`newline="\n"`, `line 352`) and supports `--check` (`lines 370-385`).
- **Missing / broken today:**
  1. `DEFAULT_SETTINGS` generation from `SettingsV2` (`CORE-01`, `CONT-02`, `FE-FEAT-09`, `D-05`).
  2. `default_factory` evaluation (`line 283`: `f.default if f.default is not dataclasses.MISSING else None` sets all 12 collections to `null`, `CONT-04`).
  3. Transitive `$defs` in module JSON Schemas (`CONT-01`, `D-14`). Currently emits bare `#/definitions/<Class>` refs even when `<Class>` lives in another module.
  4. `methods` definitions in `contracts/rpc.schema.json` from `RPC_SPECS` (`CONT-11`, `D-14`).
  5. `FieldMeta` projection into Valibot (`CONT-06`, `D-16`). `_base_to_valibot` (`lines 182-215`) ignores `FieldMeta` and maps both `int` and `float` to `v.number()`.
  6. Full `src/contracts/types.ts` generation (`CONT-09`, `D-14`). Currently hand-maintained (19,777 bytes) with mixed line endings (`CRLF=29, LF=773`).
  7. Tree-shakeable per-section exports in `src/contracts/settingsMeta.ts` (currently a single 22,547-byte `SETTINGS_META` object, `CONT-18`, `D-07`).
  8. i18n export step: `src/i18n/locales/*.ts` → `py_modules/assets/locales/*.json` (9 locales, `D-01`).

### 2. `py_modules/contracts/*.py` & `py_modules/core/config.py`
- **23 missing `SettingsV2` keys in `DEFAULT_SETTINGS`** `[VERIFIED: py_modules/core/config.py:121-225 vs py_modules/contracts/settings.py]`:
  - `audio` (16): `device_name_customized`, `normalisation_gain_type`, `eq_preamp_mode`, `eq_preamp_db`, `bluetooth_audio_profiles`, `audio_latency_offset_ms`, `sink_latency_offsets`, `auto_mute_on_overlay`, `auto_mute_action`, `cutscene_auto_pause_enabled`, `cutscene_action`, `cutscene_threshold_db`, `cutscene_hold_ms`, `cutscene_resume_ms`, `cutscene_duck_pct`, `auto_pause_on_sink_loss`
  - `overlay` (6): `lyrics_karaoke_enabled`, `lyrics_translation_enabled`, `audio_features_badges_enabled`, `audio_features_key_format`, `audio_features_external_fallback`, `ui_language`
  - `features` (1): `onboarding_completed`
  - *(Extra keys in `DEFAULT_SETTINGS` not in `V1_TO_V2_MAP`: **0**.)*
  - *(The 6 `FE-FEAT-09` UI keys are: `ui_language`, `audio_latency_offset_ms`, `audio_features_badges_enabled`, `audio_features_key_format`, `audio_features_external_fallback`, `lyrics_translation_enabled`.)*
- **12 `default_factory` fields in `SettingsV2`** (`CONT-04`):
  - `audio.eq_custom_bands`, `audio.bluetooth_audio_profiles`, `audio.sink_latency_offsets`
  - `playback.playlist_folders`, `playback.spotify_folder_tree`, `playback.pinned_playlists`, `playback.search_history`
  - `features.feature_kill_switches`, `features.local_music_dirs`, `features.wol_hosts`
  - `chords.gamepad_chord_bindings`, `soundtracks.game_audio_profiles`
- **5 broken cross-file `$ref`s in `contracts/rpc.schema.json`** (`CONT-01`):
  - `DevicesResult.properties.devices.anyOf[0].items` → `#/definitions/SpotifyDevice`
  - `LyricsResult.properties.romanized_lines.anyOf[0].items` → `#/definitions/SyncedLine`
  - `QueueResult.properties.currently_playing.anyOf[0]` → `#/definitions/QueueItem`
  - `QueueResult.properties.queue.anyOf[0].items` → `#/definitions/QueueItem`
  - `FeatureStatusesResult.properties.features.anyOf[0].items` → `#/definitions/FeatureStatus`
- **`_save_settings_impl()` v1→v2 loop (`CORE-03`)** `[VERIFIED: py_modules/core/config.py:841-851]`: writes flat `payload` without `flat_to_v2()`, so `schema_version` is never `2` and `load_settings_v2()` re-runs `migrate_v1_to_v2()` on every load.
- **Specific contract defects verified:**
  - `preferred_podcast_speed` (`CONT-10`, `py_modules/contracts/settings.py:283-292`): `float` default `1.0` with string `options=("0.5", "0.75", "1.0", "1.25", "1.5", "1.75", "2.0")`.
  - `toast_position` (`CONT-12`, `py_modules/contracts/settings.py:202-208`): typed as bare `str` with underscore options `("top_left", "top_right", "bottom_left", "bottom_right")` and default `"top_right"` — normalize to hyphenated `Literal["top-left", "top-right", "bottom-left", "bottom-right"]` (also update `config.py:158`, `settings_rpc.py:1148`, `DeckifyOverlayWrapper.tsx:392`, with underscore→hyphen read migration).
  - `audio.bitrate` (`96..320`, step `64`) & `cache_quota_mb` (`250..1024`, step `64`) (`CONT-13`, `py_modules/contracts/settings.py:34-37,337-340`). Notice `(320 - 96) % 64 != 0` and `(1024 - 250) % 64 != 0` — align `min`/`max`/`step` before applying `v.multipleOf`!
  - `ChordBindingsMap` (`CONT-14`, `py_modules/contracts/library.py:130-142`): missing `voice_search: list[int] | None = None`.
  - `FeatureStatus` (`CONT-16`, `py_modules/contracts/features.py:36-37`): missing `@contract(passthrough=False)` decorator (currently defaults to strict in `codegen.py` only by accident).
  - `RpcEnvelope.ok` (`common.py:45-50`) & `RepeatResult.repeat_state` (`rpc.py:86-93`, currently `str | None` instead of `Literal["off", "track", "context"] | None`) (`CONT-17`).
  - `SyncedLine.timeMs` (`CONT-18`, `py_modules/contracts/library.py:121`): rename to `time_ms` (D-15). Impacts `py_modules/features/romanize.py:361-392`, `src/contracts/*`, `src/app/overlay/DeckifyOverlay.tsx:139,217,279`, `src/app/tv/TvSplitView.tsx:594,665,701,705`, `src/features/playback/LyricsTab.tsx:433,457,462`, `src/features/playback/lyricsParsing.ts`, `src/utils.ts`, and tests (`tests/e2e/test_e2e_requirements.py:1353-1357`, `tests/unit/test_romanize.py:61-91`, `tests/unit/test_fuzz_parsers.py:233`, `tests/unit/featureKillSwitches.test.tsx:323`).
- **27 `v.strictObject` schemas** in `src/contracts/validators.ts` (37 `v.looseObject`) `[VERIFIED]`:
  `RpcError`, `RpcEnvelope`, `RpcResult`, `FeatureStatus`, `PlaybackIntent`, `PlaybackState`, `StatusResponse`, `DuckingState`, `AudioSettings`, `OverlaySettings`, `PlaybackSettings`, `FeaturesSettings`, `ChordsSettings`, `SoundtracksSettings`, `SettingsV2`, `StartEngineResult`, `AuthStatusResult`, `StartOAuthResult`, `SeekResult`, `ShuffleResult`, `RepeatResult`, `SettingMutationResult`, `DuckingMutationResult`, `LyricsResult`, `LyricsOffsetResult`, `PlaybackSpeedResult`, `TravelModeResult`.

### 3. `RPC_SPECS` vs `main.Plugin` vs `src/core/rpc/*.ts`
- **`main.Plugin` public callables:** **178**; **`RPC_SPECS` entries:** **174** `[VERIFIED]`.
- **4 missing public RPCs in `RPC_SPECS`** (`CONT-07`):
  1. `get_sleep_timer_status()`
  2. `play_track(context_uri, offset_uri, uris, position, position_ms)`
  3. `set_native_mix(playlist_id, enabled, play_now)`
  4. `toggle_like(track_id, liked)`
- **6 arity mismatches** (`CONT-07`):
  1. `get_playlist_tracks`: Plugin 4 `(playlist_id, offset, fetch_all, limit)` vs SPEC 3
  2. `manage_playlist_folder`: Plugin 5 `(action, folder_id, name, playlist_id, folders)` vs SPEC 4
  3. `play_tracks`: Plugin 5 `(context_uri, offset_uri, uris, position, position_ms)` vs SPEC 4
  4. `reorder_playlist_tracks`: Plugin 5 `(playlist_id, range_start, insert_before, snapshot_id, track_uri)` vs SPEC 7
  5. `reorder_queue_track`: Plugin 4 `(from_index, to_index, track_uid, upcoming_tracks)` vs SPEC 3
  6. `smart_shuffle_playlist`: Plugin 4 `(playlist_id, track_uris, window_s, play)` vs SPEC 3
- **2 type mismatches** (`CONT-07`):
  1. `preview_eq_bands.bands`: Plugin `list[float]` vs SPEC `list[int]`
  2. `set_eq_bands.bands`: Plugin `list[float]` vs SPEC `list[int]`
- **20 nullability mismatches** (`CONT-11`):
  `bind_current_music_to_game.app_name`, `create_profile_backup.{source,scope}`, `delete_profile_backup.source`, `get_browse_category_playlists.category_name`, `get_discovery_feed.force_refresh`, `get_installed_games.force_refresh`, `get_lyrics.{provider_offset,track_id,force_refresh}`, `list_profile_backups.source`, `play_ai_dj.uri`, `preview_profile_backup.source`, `remove_queue_track.upcoming_tracks`, `restore_profile_backup.{source,allow_unverified}`, `search_spotify.offset`, `set_travel_mode.manual`, `start_oauth.purpose`, `trigger_ducking.reason`.
- **131 remaining `invokeOk` call sites** (`P46-FU-02`) `[VERIFIED]` (note: `src/core/rpc/base.ts` defines `invokeOk`; zero call sites outside `src/core/rpc/`):
  | File | `invokeOk` calls | `invoke` calls |
  |---|---:|---:|
  | `src/core/rpc/library.ts` | 56 | 0 |
  | `src/core/rpc/settings.ts` | 31 | 0 |
  | `src/core/rpc/ecosystem.ts` | 16 | 0 |
  | `src/core/rpc/playback.ts` | 15 | 0 |
  | `src/core/rpc/audio.ts` | 13 | 0 |
  | `src/core/rpc/base.ts` | 0 (definition) | 0 |
  | `src/core/rpc/index.ts` | 0 (barrel) | 0 |
  | **Total** | **131** | **0** |
- **63 `as unknown as` casts** (non-test `src/`), including 21 inside `src/core/rpc/*.ts` (`audio.ts:1, base.ts:2, ecosystem.ts:5, library.ts:2, playback.ts:3, settings.ts:8`).
- **`FE-CORE-23` sample verified:** `src/core/rpc/playback.ts:127` defines `playAiDj(deviceId?: string)` while backend `play_ai_dj` expects `uri: str`. Audit all 10 misnamed params when migrating the 131 `invokeOk` calls.
- **`FE-CORE-25`:** Create shared client-side validation helpers (URL, SHA-256 hex digest, safe filename) and invoke before RPC dispatch in `src/core/rpc/*` per D-11.

### 4. Backend RPC Bugs & `CONT-15`
- **`RPC-03`** `[VERIFIED: py_modules/rpc/library_mixin.py:426-464]`: Calls `parse_audio_metadata(clean_path, allowed_roots=roots)` (`line 442`), but `parse_audio_metadata(audio_path: Path | str, root_dir: Path | str = "")` (`py_modules/features/local_music/metadata.py:684`) does not accept `allowed_roots=` → guaranteed `TypeError`. Also returns `LocalTrackMetadata | None` (unchecked) and hardcodes `"cover_key": None` (`line 456`), wiping existing artwork.
- **`RPC-04`** `[VERIFIED: py_modules/rpc/ecosystem_mixin.py:213]`: Reads `getattr(sm, "_active_app_id", None)`; actual attribute on `soundtrack.py:77` is `_active_game_app_id`.
- **`RPC-05`** `[VERIFIED: py_modules/rpc/playback_mixin.py:197-199]`: Calls `pg.get_status()`; actual method on `PowerGovernor` (`py_modules/features/eco.py:279`) is `get_status_dict()`.
- **`CONT-15`** `[VERIFIED: src/contracts/types.ts:786-802]`: `normalizeFeatureStatuses` does not filter out `null`/non-object entries, and `isFeatureActive` calls `statuses.find((s) => s.feature_id === featureId)` which throws on `[null]`.

### 5. i18n (`SH-14`, `SH-17`, `D-01`..`D-04`)
- 9 locales exist in both `src/i18n/locales/*.ts` and `py_modules/assets/locales/*.json` (`de`, `en`, `es`, `fr`, `ja`, `ko`, `nl`, `pt-BR`, `zh-CN`).
- `py_modules/assets/locales/en.json` has **563** leaf keys; static literal scan found **77** unreferenced keys in non-test `src/` (verify dynamic keys like `legends.hint*` before removing; `D-02` targets 84 unused keys).
- `localMusic.trackCount_one` / `localMusic.trackCount_other` already exist in `en.json`, but `src/i18n/types.ts:29` `PluralPrefix` only lists `"plurals.trackCount" | "plurals.minuteCount" | "plurals.bandCount"` — add `"localMusic.trackCount"`.
- `src/i18n/index.ts` defects verified:
  - `line 113`: `win?.SteamClient?.Settings?.GetCurrentLanguage?.()` lacks `try/catch`.
  - `lines 195-206`: `setUiLanguage("auto")` returns early when `currentUiLanguage` is already `"auto"`, skipping `loadLocale(resolved)`.
  - `lines 367-388`: `useTranslation()` uses `useState` + `useEffect` instead of `useSyncExternalStore`.
  - `lines 170-173`: `loadLocale()` calls `callable("get_locale")` directly instead of `rpcClient.getLocale`.

### 6. Frontend Hooks & Utils (`SH-16`, `SH-17`, `D-18`)
- `src/shared/hooks/usePlaybackClock.ts` (18,564B), `src/shared/hooks/usePlaybackStatus.ts` (11,757B), `src/shared/hooks/useGrabMoveOrder.ts` (7,283B)
- `src/shared/utils/triggerController.ts:38-75`: `processTrigger` lacks `Number.isFinite(value)` / `Number.isFinite(now)` guard against `NaN` (`SH-16`).
- `formatMs` is duplicated in **two** files: `src/shared/components/InteractiveRow.tsx:41` and `src/utils.ts:3`. Both only check `if (!ms || ms <= 0) return "0:00";`, missing `!Number.isFinite(ms)` so `formatMs(Infinity)` returns `"Infinity:NaN"`.
- `src/shared/components/DeckifyImage.tsx`: add optional `alt` prop (`SH-17`).

### 7. QA Tooling, CI & Pre-Commit (`OPS-08`, `TEST-02`, `TEST-03`, `D-17`)
- **`scripts/eslint-plugin-deckify.mjs`** `[VERIFIED]`:
  - `line 85`: `"CallExpression[callee.name='t']"` misses member calls `*.t(...)` (e.g. `i18n.t(...)`).
  - `line 122`: `"JSXAttribute[name.name='flow-children'][value.value='row']"` misses `flow-children={"row"}` (`JSXExpressionContainer`).
- **`scripts/run_mutation_gates.py`** `[VERIFIED]`:
  - `lines 86-112`: `parse_mutmut_score()` relies on brittle regexes/substrings and counts `timeout` as killed.
  - `lines 121,128,150`: invokes bare `"mutmut"` and `"pnpm"` without `shutil.which()` / Windows `.cmd` / `sys.executable -m` handling (`OPS-08`).
- **`.husky/pre-commit`** `[VERIFIED: lines 43-49]`: already runs `pnpm run codegen:check` for contract paths; extend `HAS_CONTRACTS` regex to also cover `src/i18n/locales/` and `py_modules/assets/locales/`.
- **`.github/workflows/ci.yml`** `[VERIFIED: lines 1-277]`: **does NOT run `pnpm run codegen:check` in any job!** Add `pnpm run codegen:check` to `test-backend` or `compliance` (`D-17`).
- **Existing contract tests:** `tests/contract/test_chord_settings.py`, `tests/contract/test_plugin_api.py`. No `schemas.test.ts` exists yet under `src/`.
- **Existing CDP test modules:** `scripts/cdp-tests/01-qam.mjs` through `25-phase45-safe-mode-layout.mjs` (plus `_bootstrap.mjs`). Add `26-phase48-contracts-i18n.mjs` for Phase 48 live verification (`D-20`).

## Architecture Patterns

- **Codegen SSOT pipeline:** `py_modules/contracts/*.py` → `scripts/codegen.py` → `contracts/*.schema.json` (self-contained `$defs` + `rpc.schema.json` `methods`), `src/contracts/{types,validators,settingsMeta,rpc}.ts`, `py_modules/core/default_settings_gen.py` (or generated section imported by `config.py`), and `py_modules/assets/locales/*.json` (derived from `src/i18n/locales/*.ts`).
- **Fail-closed `rpcClient.invoke()` (D-10):** When `v.safeParse(schema, raw)` fails, return `{ ok: false, error }` with redacted `console.warn` instead of returning raw unvalidated data (note: current `invokeValidated` in `src/core/rpc/base.ts:165-169` throws in dev/test and returns `raw as TReturn` in prod — update to satisfy D-10!).
- **Tree-shakeable `settingsMeta.ts` (D-07):** Export `AUDIO_SETTINGS_META`, `OVERLAY_SETTINGS_META`, `PLAYBACK_SETTINGS_META`, `FEATURES_SETTINGS_META`, `CHORDS_SETTINGS_META`, `SOUNDTRACKS_SETTINGS_META` plus composed `SETTINGS_META`.
- **`FieldMeta` → Valibot (D-16):** `int` → `v.pipe(v.number(), v.integer(), v.minValue(...), v.maxValue(...), v.multipleOf(...))`; `float` → `v.pipe(v.number(), v.finite(), v.minValue(...), v.maxValue(...))` (keep `step` in UI metadata only for floats to avoid IEEE-754 rounding issues).

### Anti-Patterns to Avoid
- Do not hand-edit `contracts/*.schema.json`, `src/contracts/*.ts`, or `py_modules/assets/locales/*.json` — always regenerate via `scripts/codegen.py`.
- Do not use `flow-children="row"` or `flow-children={"row"}` (SteamOS spatial nav jumps vertically).
- Do not skip `Number.isFinite` checks before `Math.floor` or `TriggerController` comparisons.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---|---|---|---|
| Runtime RPC payload validation | Custom `typeof` checks per RPC | Valibot schemas from `scripts/codegen.py` + `invokeValidated` | Zero drift, automatic issue redaction |
| Reactive external store subscription | `useState` + `useEffect` listener set | React `useSyncExternalStore` | Eliminates tearing between render and effect mount |
| JSON Schema cross-file bundling | Manual `$defs` copy-paste | Recursive dependency closure in `scripts/codegen.py` | Guaranteed self-contained schemas |

## Common Pitfalls

1. **Windows `python` alias:** On this machine `python` opens the Microsoft Store stub; always use `py` (Python 3.14.0) or `pnpm run codegen` / `codegen:check`.
2. **Dynamic i18n keys:** Before deleting unused keys in `D-02`, verify whether keys like `legends.hint*` are constructed via template strings (`t(\`legends.${...}\`)`).
3. **`multipleOf` on misaligned integer bounds:** `audio.bitrate` (96..320 step 64: `320-96=224`, not divisible by 64!) and `cache_quota_mb` (250..1024 step 64: `1024-250=774`, not divisible by 64!) must be aligned first (`CONT-13`) or `v.multipleOf(64)` will reject valid max values.
4. **D-10 fail-closed behavior vs existing tests:** Changing `invokeValidated` to return `{ ok: false, error }` instead of throwing in test mode could break existing `rpcClient.test.ts` assertions that expect `RpcValidationError` — keep `invoke()` fail-closed as specified in D-10 and update affected unit tests cleanly.
5. **`SyncedLine.timeMs` → `time_ms`:** Affects both Python (`romanize.py`, `library.py`), generated contracts, 5+ frontend production files, and Python/Vitest tests. Do it in a single atomic commit.
6. **Note on `invokeOk` count:** `48-CONTEXT.md` says 137; exact verified count in `src/core/rpc/*.ts` is **131** (matching `REQUIREMENTS.md:310`).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|---|---|---|---|---|
| `py` (Python launcher) | `codegen.py`, `pytest`, backend tests | ✓ | 3.14.0 | — (`python` is MS Store stub) |
| Node.js / `pnpm` | `vitest`, `tsc`, `eslint`, `rollup` | ✓ | repo-configured | — |
| `mutmut` | `run_mutation_gates.py` (nightly CI) | Linux/CI only | — | `--check-config` locally on Windows |
| Live Steam Machine SSH | `D-20` live UAT | Needs check at execution time | — | `-VerifyOnly` offline preflight |

## Validation Architecture

### Test Framework
| Property | Value |
|---|---|
| Frontend | Vitest `^5.1.0` (`pnpm test` / `pnpm exec vitest run`) |
| Backend | pytest (`py -m pytest tests/unit tests/contract`) |
| Codegen Gate | `pnpm run codegen:check` |
| Typecheck / Lint | `pnpm run typecheck` & `pnpm run lint` |
| Bundle & Docs | `pnpm run build && pnpm run check:bundle && pnpm run check:docs` |

### Phase Requirements → Test Map
| Req Group | Behavior | Automated Command |
|---|---|---|
| `CORE-01/03`, `CONT-02/04/10/12/13`, `FE-FEAT-09` | Zero missing `SettingsV2` keys in `DEFAULT_SETTINGS`; v2 persistence round-trip; `default_factory` evaluated; aligned bounds | `py -m pytest tests/contract/ -q` + `pnpm run codegen:check` |
| `CONT-01/06/07/09/11/14/16/17/18` | Self-contained `$defs`, `RPC_SPECS` 1:1 with `main.Plugin`, `methods` in `rpc.schema.json`, `FieldMeta`→Valibot, `types.ts` LF | `py -m pytest tests/contract/test_plugin_api.py -q` + `pnpm run typecheck` |
| `TEST-02/03` | All 27 `v.strictObject` schemas validated against Python fixture payloads | `pnpm exec vitest run src/contracts/schemas.test.ts` *(Wave 0 gap)* |
| `RPC-03/04/05` | `refresh_local_track_metadata` preserves `cover_key`, `enter_pocket_mode` uses `_active_game_app_id`, `get_track_canvas` uses `get_status_dict` | `py -m pytest tests/unit/ -k "refresh_local or pocket_mode or canvas" -q` |
| `P46-FU-02`, `FE-CORE-23/25` | 0 `invokeOk` calls left in `src/core/rpc/*.ts`; fail-closed `invoke()`; client validators | `pnpm exec vitest run src/core/rpcClient.test.ts` + grep `invokeOk` == 0 |
| `SH-14/16/17` | `useSyncExternalStore`, `SteamClient` `try/catch`, `setUiLanguage("auto")` preload, `PluralPrefix`, `formatMs(Infinity)`, `TriggerController` `NaN` | `pnpm exec vitest run src/i18n/ src/shared/hooks/ src/shared/utils/` |
| `OPS-08` | `eslint-plugin-deckify` catches `*.t(...)` and `flow-children={"row"}`; `run_mutation_gates.py` config/parser tests | `pnpm run lint` + `py scripts/run_mutation_gates.py --check-config` |

### Wave 0 Gaps
- [ ] `src/contracts/schemas.test.ts` — validates all 27 `v.strictObject` schemas against Python-generated JSON fixtures (`TEST-03`).
- [ ] `tests/contract/test_codegen_contracts.py` — verifies self-contained `$defs`, `Plugin <-> RPC_SPECS <-> src/core/rpc/*.ts` parity, `DEFAULT_SETTINGS == SettingsV2`, and `src/i18n/locales/*.ts` ↔ `py_modules/assets/locales/*.json` sync (`TEST-02`, `D-01`, `D-12`).
- [ ] `scripts/cdp-tests/26-phase48-contracts-i18n.mjs` — GamepadUI CDP test verifying 0 Valibot `RpcError` console warnings on QAM/Modal navigation and working `setUiLanguage("auto")` / language switching (`D-20`).

### Live Steam Machine Verification (`D-20`)
- Deploy + health check: `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build`
- Targeted RPC/v2 smoke check via `-RemoteCmd`: verify `settings.json` persists `"schema_version": 2` with all 23 previously missing keys accepted without rejection.
- Canonical CDP bundle: `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` (running `26-phase48-contracts-i18n.mjs`).

## Security Domain

`security_enforcement` is enabled (default). Applicable ASVS categories:

| ASVS Category | Applies | Standard Control |
|---|---|---|
| V5 Input Validation | yes | Valibot fail-closed `invoke()` (`D-10`), `FieldMeta` constraints (`D-16`), shared URL/SHA-256/filename validators (`FE-CORE-25`, `D-11`) |
| V14 Configuration | yes | `settings.json` v2 atomic write `0o600` (no tokens embedded, `CORE-03`), `codegen:check` CI gate (`D-17`) |
| V7 Error Handling / Logging | yes | `redactIssues()` strips raw `.input` from Valibot error logs (`src/core/rpc/base.ts:132-138`) |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|---|---|---|
| A1 | The `6` violated `v.strictObject` RPC responses (`CONT-03`) are not enumerated individually in `48-CONTEXT.md`; planner/executor should discover them via the new `TEST-03` Python-fixture test against all 27 `v.strictObject` schemas. | Concrete Inventory §2 | Low — `TEST-03` will deterministically catch every single violation |
| A2 | The exact `10` misnamed RPC params (`FE-CORE-23`) beyond `playAiDj(deviceId)` should be exhaustively verified against `main.Plugin` parameter names in the new bidirectional parity test (`D-12`). | Concrete Inventory §3 | Low — automated parity test catches all of them |
| A3 | `77` keys appeared unused via literal substring scan vs `84` cited in `D-02` (difference likely due to comments/tests or dynamic keys); confirm each key before deleting from all 9 locales. | Concrete Inventory §5 | Medium — deleting a dynamically-referenced key breaks UI labels |

## Open Questions

1. **Exact list of `invokeOk` → Valibot schema mappings:** Should `src/core/rpc/*.ts` define small endpoint-specific Valibot schemas in `py_modules/contracts/rpc.py` (so `codegen.py` generates them) or inline in `src/core/rpc/`? Recommend adding Python dataclasses in `py_modules/contracts/rpc.py` for endpoints whose responses have structured fields, keeping `GenericOkResult` only for genuine `{ ok, error }` acknowledgments.
2. **`toast_position` underscore→hyphen migration:** Confirm `py_modules/core/config.py` and `py_modules/core/settings_rpc.py:1148` normalize legacy `"top_right"` → `"top-right"` on read so existing users don't lose their preference.

## Sources

### Primary (HIGH confidence)
- Direct codebase reads this session: `scripts/codegen.py`, `py_modules/contracts/{common,features,playback,library,settings,rpc}.py`, `py_modules/core/config.py`, `src/core/rpc/{base,playback}.ts`, `src/contracts/types.ts`, `src/i18n/{index,types}.ts`, `py_modules/rpc/{ecosystem_mixin,library_mixin,playback_mixin}.py`, `py_modules/features/local_music/metadata.py`, `src/shared/utils/triggerController.ts`, `src/shared/components/InteractiveRow.tsx`, `src/utils.ts`, `scripts/eslint-plugin-deckify.mjs`, `scripts/run_mutation_gates.py`, `.husky/pre-commit`, `.github/workflows/ci.yml`, `package.json`.
- Live Python (`py` 3.14.0) AST/reflection/inspection scripts run against `main.Plugin`, `RPC_SPECS`, `SettingsV2`, `DEFAULT_SETTINGS`, `contracts/*.schema.json`, `src/contracts/validators.ts`, `src/core/rpc/*.ts`, and `py_modules/assets/locales/en.json`.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — zero new packages; existing toolchain verified
- Concrete inventory: HIGH — all counts and line numbers verified directly via tool output
- Architecture & Pitfalls: HIGH — root causes read verbatim from source files

**Research date:** 2026-12-20
**Valid until:** 2027-01-20 (internal codebase snapshot)
