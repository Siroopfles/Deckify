# Phase 48: Contract-, Codegen- & i18n-Unificatie - Context

**Gathered:** 2026-12-20
**Status:** Ready for planning

<domain>
## Phase Boundary

Single Source of Truth unificatie voor contracten, codegen, `SettingsV2`, `rpcClient` en i18n — alle 30 Phase 48-items uit `.planning/REQUIREMENTS.md` plus `P46-FU-02` (migratie van de 137 `invokeOk`-bypasses):
- `scripts/codegen.py` als enige bron voor `DEFAULT_SETTINGS` (`CORE-01`, `CONT-02`, `FE-FEAT-09`), tree-shakeable `settingsMeta.ts` (`CONT-04`, `CONT-10`, `CONT-18`), self-contained JSON Schemas met transitieve `$defs` (`CONT-01`, `CONT-11`), volledige `src/contracts/types.ts` (`CONT-09`, `CONT-14`), en `FieldMeta`/Valibot-constraints (`CONT-06`, `CONT-12`, `CONT-13`, `CONT-16`, `CONT-17`, `CONT-18`)
- `_save_settings_impl()` altijd in v2-formaat (`CORE-03`) en directe backend RPC-bugfixes (`RPC-03`, `RPC-04`, `RPC-05`, `CONT-03`, `CONT-07`, `CONT-15`)
- Volledige migratie van de 137 `invokeOk`-bypasses naar gevalideerde `invoke()`-calls (`P46-FU-02`), `FE-CORE-23` parameterfixes en `FE-CORE-25` client-side validatie
- i18n Single Source of Truth (`src/i18n/locales/*.ts` -> `py_modules/assets/locales/*.json`), opschonen van 84 ongebruikte keys, `useSyncExternalStore` + `SteamClient` `try/catch` + `get_locale` preload (`SH-14`, `SH-16`, `SH-17`)
- Cross-language contract-tests (`TEST-02`, `TEST-03`), `codegen.py --check` CI/pre-commit gate, `OPS-08` (`eslint-plugin-deckify.mjs` + `run_mutation_gates.py`), en live Steam Machine + CDP-verificatie

</domain>

<decisions>
## Implementation Decisions

### i18n Single Source of Truth & Runtime (`SH-14`, `SH-17`, `OPS-08`)
- **D-01:** `src/i18n/locales/*.ts` blijft de Single Source of Truth (met strikte TypeScript `TranslationSchema`-typing); `scripts/codegen.py` (of i18n-codegen stap) genereert automatisch de 9 backend-bestanden in `py_modules/assets/locales/*.json` voor `settings_mixin.py`.
- **D-02:** Alle 84 aantoonbaar ongebruikte i18n-keys (14,9%) worden verwijderd uit `TranslationSchema` en alle 9 locale-bestanden, en ontbrekende keys (`localMusic.trackCount`, `CollectionActionModal`-strings) worden toegevoegd (`SH-17`). — **Reversibility:** costly — verwijderde keys moeten opnieuw vertaald worden als een toekomstige UI ze toch nodig heeft.
- **D-03:** Alleen `en` wordt statisch meegebundeld in `dist/index.js`; niet-Engelse talen worden asynchroon geladen via de backend `get_locale` RPC (inclusief `await` preload binnen `setUiLanguage("auto")`) zodat de bundle klein blijft in Decky CEF (`SH-14`).
- **D-04:** `useTranslation()` wordt gemigreerd naar `useSyncExternalStore` met een `try/catch` om `SteamClient.Settings.GetCurrentLanguage()` (fallback `"en"`). Alle directe UI-aanroepen van `translate()` worden vervangen door `useTranslation()`, en `scripts/eslint-plugin-deckify.mjs` wordt uitgebreid om ook `*.t(...)` en `flow-children={"row"}` af te dwingen (`SH-14`, `OPS-08`).

### `SETTINGS_META`, `DEFAULT_SETTINGS` & `SettingsV2` Codegen (`CORE-01`, `CORE-03`, `CONT-02/04/06/10/12/13/18`, `FE-FEAT-09`)
- **D-05:** `DEFAULT_SETTINGS` (in `py_modules/core/config.py` / gegenereerde defaults-module) wordt rechtstreeks gegenereerd uit `SettingsV2` via `scripts/codegen.py`, inclusief geëvalueerde `default_factory()`-waarden, zodat alle 23 ontbrekende keys (incl. de 6 UI-keys uit `FE-FEAT-09`) altijd synchroon zijn.
- **D-06:** `_save_settings_impl()` schrijft instellingen altijd weg als `v2`-formaat (`schema_version: 2`), met behoud van een eenmalige `v1 -> v2` leesmigratie bij het laden van oude `settings.json`-bestanden (`CORE-03`).
- **D-07:** `scripts/codegen.py` genereert tree-shakeable per-sectie exports in `src/contracts/settingsMeta.ts` plus een gecomposeerde `SETTINGS_META`-export voor backwards-compatibiliteit (`CONT-18`).
- **D-08:** Python `SettingsV2` is de norm voor types en constraints: `preferred_podcast_speed` wordt genormaliseerd naar `float` (met string->float leesmigratie voor bestaande settings), `toast_position` krijgt een hyphenated enum (`"top-right"`, etc.), `audio.bitrate` (96..320 step 64) en `cache_quota_mb` (250..1024 step 64) worden uitgelijnd (`CONT-10`, `CONT-12`, `CONT-13`).

### `invokeOk`-migratie (`P46-FU-02`), `RPC_SPECS` & Client-side Validatie (`CONT-07`, `FE-CORE-23`, `FE-CORE-25`)
- **D-09:** Alle 137 resterende `invokeOk`-bypasses in `src/core/rpc/*.ts` worden in Phase 48 gemigreerd naar gevalideerde `invoke()`-calls met Valibot-schema's (`P46-FU-02`), inclusief de 10 gecorrigeerde RPC-parameternamen (`FE-CORE-23`). — **Reversibility:** costly — raakt alle frontend RPC-wrappers in `src/core/rpc/*.ts` en vereist dat elk endpoint een kloppend response-schema heeft.
- **D-10:** `rpcClient.invoke()` blijft strikt fail-closed: wanneer een backend-response faalt tegen het Valibot-schema, retourneert het een gestructureerde `RpcError` (`{ ok: false, error }`) met een geredacteerde `console.warn`, en geeft nooit ongevalideerde data door aan de UI.
- **D-11:** Client-side validatie voor URL's, SHA-256 checksums en bestandsnamen (`FE-CORE-25`) wordt vóór verzending afgedwongen in `src/core/rpc/*` via gedeelde validator-helpers (die ook in UI-invoervelden hergebruikt worden voor directe feedback).
- **D-12:** `RPC_SPECS` wordt volledig gesynchroniseerd met `main.Plugin` (4 ontbrekende publieke RPC's, 6 arity-mismatches, 2 type-mismatches, 21+ nullability-mismatches in `CONT-07` & `CONT-11`) en afgedwongen via een bidirectionele CI-test (`Plugin <-> RPC_SPECS <-> src/core/rpc/*.ts`).

### Contract-Strictness, Codegen-Gates & QA (`CONT-01/03/06/09/11/14/15/16/17/18`, `TEST-02/03`, `OPS-08`)
- **D-13:** Voor de 6 geschonden `v.strictObject`-responses (`CONT-03`) en `FeatureStatus` (`CONT-16`, krijgt `@contract(passthrough=False)`) geldt een hybride uitlijning: velden die de frontend daadwerkelijk gebruikt worden toegevoegd aan het Python-contract; ongebruikte interne/debug-velden worden in de backend gestript. `normalizeFeatureStatuses` en `isFeatureActive` filteren `[null]`-elementen veilig uit (`CONT-15`).
- **D-14:** `scripts/codegen.py` emitteert self-contained transitieve `$defs` in elk JSON Schema-bestand (`CONT-01`), neemt alle publieke RPC-methods op in `contracts/rpc.schema.json` (`CONT-11`), genereert heel `src/contracts/types.ts` (zodat alle 17 `as unknown as` casts en 25 ontbrekende `EngineSettings`-velden verdwijnen, `CONT-09`), voegt `voice_search` met veilige default toe aan `ChordBindingsMap` (`CONT-14`), en werkt de verouderde contract-README bij (`CONT-18`).
- **D-15:** `RpcEnvelope` exporteert `ok` altijd als verplicht boolean-veld, `RepeatResult.repeat_state` wordt beperkt tot `Literal["off", "track", "context"]` (`CONT-17`), `SyncedLine` gebruikt uniform `snake_case` (`time_ms` i.p.v. `timeMs`, `CONT-18`), en `codegen.py` schrijft altijd consistente LF line-endings. — **Reversibility:** costly — wijzigt `SyncedLine.timeMs` naar `time_ms` voor alle frontend lyrics-callers.
- **D-16:** `FieldMeta` wordt geprojecteerd naar Valibot (`v.integer()` voor `int`, `v.finite()` voor `float`, `minValue`/`maxValue`); `step` wordt via `v.multipleOf` alleen op `int`-velden afgedwongen (en als UI-metadata op floats om IEEE-754 precisiefouten te vermijden, `CONT-06`).
- **D-17:** `scripts/codegen.py --check` wordt toegevoegd als harde CI- en pre-commit-gate om handmatige edits in gegenereerde bestanden te blokkeren. Daarnaast worden alle 27 `v.strictObject`-schema's getest via cross-language contract-fixtures tussen Python en Vitest `schemas.test.ts` (`TEST-02`, `TEST-03`), en worden `run_mutation_gates.py` (`mutmut`-parser + Windows `PATH`-fix) en `eslint-plugin-deckify.mjs` in Phase 48 hersteld (`OPS-08`).

### Frontend Hooks, Backend RPC Bugfixes & Live Verificatie (`SH-16`, `SH-17`, `RPC-03/04/05`)
- **D-18:** `usePlaybackClock` gebruikt een monotone klok (`performance.now()`) met delta-cap en reset `scrubDelta` bij track-wissel en suspend/resume; `usePlaybackStatus` verhelpt de `boot_id`/conditional-hook schending; `useGrabMoveOrder` voorkomt dubbele rAF en `uid`-collisies; `triggerController` krijgt een `NaN`-guard; `formatMs(Infinity)` retourneert `"0:00"`; `DeckifyImage` krijgt een optionele `alt`-prop (`SH-16`, `SH-17`).
- **D-19:** `refresh_local_track_metadata()` behoudt de bestaande `cover_key` wanneer metadata-extractie geen nieuwe cover oplevert of faalt (`RPC-03`); `enter_pocket_mode()` leest `_active_game_app_id` (`RPC-04`); `get_track_canvas()` roept `pg.get_status_dict()` aan (`RPC-05`).
- **D-20:** Live Steam Machine verificatie voor Phase 48 omvat zowel gerichte Python/RPC smoke-checks (v2 `settings.json` opslag + 23 nieuwe keys zonder afwijzing) als een nieuwe modulaire CDP-test in `scripts/cdp-tests/` via `steam-cdp-verify.mjs` (0 Valibot `RpcError`-waarschuwingen bij QAM/Modal-navigatie en werkende `setUiLanguage("auto")`/taalwissel).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Audit & Requirements
- `Deckify Complete Audit Report.md` — Bronrapport met alle 272 bevindingen (Phase 48 dekt 30 items + `P46-FU-02`)
- `.planning/REQUIREMENTS.md` — Phase 48 sectie (regels 99–131) en `P46-FU-02` (regel 310)
- `.planning/ROADMAP.md` — Milestone `v0.9.0-beta.2` en Phase 48 scope

### Codegen, Contracts & Settings
- `scripts/codegen.py` — Pure-stdlib contract codegen (uitbreiden met `DEFAULT_SETTINGS`, transitieve `$defs`, `FieldMeta`, `types.ts`, tree-shakeable `settingsMeta.ts`, i18n JSON-export, `--check`)
- `py_modules/contracts/` — Python contract dataclasses (`common.py`, `features.py`, `library.py`, `playback.py`, `rpc.py`, `settings.py`)
- `py_modules/core/config.py` — `DEFAULT_SETTINGS`, `_save_settings_impl()`, `v1 -> v2` migratie
- `src/contracts/` — Gegenereerde/te genereren TS-contracten (`types.ts`, `validators.ts`, `settingsMeta.ts`, `rpc.ts`)
- `contracts/` — JSON Schema output (`*.schema.json`)

### RPC Client & i18n
- `src/core/rpcClient.ts` — Centrale `invoke()` / `invokeOk()` bridge
- `src/core/rpc/` — Alle frontend RPC-wrappers (137 `invokeOk`-migraties, `FE-CORE-23`, `FE-CORE-25`)
- `src/i18n/index.ts`, `src/i18n/locales/*.ts`, `py_modules/assets/locales/*.json` — i18n runtime (`useSyncExternalStore`) en locale SSOT

### QA Gates & Verification
- `scripts/eslint-plugin-deckify.mjs` — Custom ESLint rules (`*.t(...)`, `flow-children={"row"}`)
- `scripts/run_mutation_gates.py` — `mutmut` parser & Windows `PATH` fix (`OPS-08`)
- `scripts/steam-cdp-verify.mjs` & `scripts/cdp-tests/` — Canonieke SteamOS GamepadUI CDP-verificatie

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `scripts/codegen.py` (409 regels, pure-stdlib Python): heeft al topological sort en module discovery voor `py_modules/contracts/`
- `src/core/rpcClient.ts`: biedt al `invoke()` met Valibot-validatie; 137 `invokeOk()`-calls in `src/core/rpc/*.ts` omzeilen dit nog
- `py_modules/rpc/settings_mixin.py`: laadt al `py_modules/assets/locales/{code}.json` met `_ALLOWED_LOCALES` allowlist

### Established Patterns
- Pure-stdlib Python backend, `@contract(passthrough=False)` -> `v.strictObject`, en `Steam` CEF CSP-beperkingen
- `scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` voor GamepadUI verificatie

### Integration Points
- `py_modules/contracts/settings.py` <-> `py_modules/core/config.py` <-> `src/contracts/settingsMeta.ts`
- `py_modules/contracts/rpc.py` <-> `main.Plugin` <-> `src/core/rpc/*.ts`
- `src/i18n/locales/*.ts` -> `py_modules/assets/locales/*.json` -> `py_modules/rpc/settings_mixin.py`

</code_context>

<specifics>
## Specific Ideas

- Gebruik voor alle 137 `invokeOk`-migraties de daadwerkelijke backend-responses als uitgangspunt (hybride aanpak uit D-13) zodat de live Steam Machine UAT geen onverwachte Valibot `RpcError`s triggert op velden die de frontend nodig heeft.

</specifics>

<deferred>
## Deferred Ideas

- `monolith-decomposition-inventory.md` (todo) — hoort inhoudelijk bij Phase 49 (god-component splits).

</deferred>

---

*Phase: 48-Contract-, Codegen- & i18n-Unificatie*
*Context gathered: 2026-12-20*
