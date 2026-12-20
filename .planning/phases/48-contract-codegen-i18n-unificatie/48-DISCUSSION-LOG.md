# Phase 48: Contract-, Codegen- & i18n-Unificatie - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-20
**Phase:** 48-Contract-, Codegen- & i18n-Unificatie
**Areas discussed:** i18n Single Source of Truth & ongebruikte keys, SETTINGS_META & DEFAULT_SETTINGS codegen, Scope van invokeOk-migratie (P46-FU-02), Strictness van @contract & backend-payloads, Frontend hooks & klok/animatie edge-cases (SH-16/17), Backend RPC bugfixes (RPC-03/04/05), Live Steam Machine verificatie-scope

---

## i18n Single Source of Truth & ongebruikte keys

- **SSOT-richting:** Gekozen voor `src/i18n/locales/*.ts` als bron -> genereer `py_modules/assets/locales/*.json` via codegen (t.o.v. JSON als bron of "Jullie bepalen").
- **84 ongebruikte keys (`SH-17`):** Gekozen voor verwijderen van alle 84 aantoonbaar ongebruikte keys.
- **Non-EN laden (`SH-14`):** Gekozen voor EN in bundle + non-EN via backend `get_locale` RPC (incl. preload bij `"auto"`).
- **Runtime & ESLint (`SH-14`, `OPS-08`):** Gekozen voor `useSyncExternalStore` + `SteamClient` `try/catch` fallback (`"en"`) + alle UI-callers naar `useTranslation()` (gehandhaafd door ESLint incl. `*.t(...)`).

---

## SETTINGS_META & DEFAULT_SETTINGS codegen

- **`DEFAULT_SETTINGS` sync (`CORE-01`, `CONT-02`, `FE-FEAT-09`):** Gekozen voor genereren rechtstreeks vanuit `SettingsV2` via `scripts/codegen.py`.
- **`_save_settings_impl()` (`CORE-03`):** Gekozen voor altijd opslaan als `v2`-formaat (`schema_version: 2`) + eenmalige `v1 -> v2` leesmigratie.
- **`SETTINGS_META` (`CONT-18`):** Gekozen voor per-sectie tree-shakeable exports in `settingsMeta.ts` (+ gecomposeerde `SETTINGS_META` fallback).
- **Type-/waardendrift (`CONT-10/12/13`):** Gekozen voor Python `SettingsV2` als norm (`float` voor `preferred_podcast_speed` met leesmigratie, hyphenated `toast_position` enum, uitgelijnde `min`/`max`/`step`).

---

## Scope van invokeOk-migratie (P46-FU-02)

- **Scope (`P46-FU-02`):** Gekozen voor alle 137 `invokeOk`-bypasses direct in Phase 48 migreren naar gevalideerde `invoke()`-calls.
- **Validatiefout-gedrag:** Gekozen voor fail-closed: Valibot-fout geeft gestructureerde `RpcError` (`{ ok: false }`) + geredacteerde `console.warn`.
- **Client-side validatie (`FE-CORE-25`):** Gekozen voor validatie in `src/core/rpc/*` vóór verzending via gedeelde helpers (hergebruikt in UI-inputs).
- **Bidirectionele CI-test (`CONT-07`, `TEST-02`):** Gekozen voor `Plugin <-> RPC_SPECS <-> src/core/rpc/*.ts` controle op arity, param-namen en return-schema's.

---

## Strictness van @contract & backend-payloads

- **6 geschonden `strictObject`-responses (`CONT-03`, `CONT-16`):** Gekozen voor hybride aanpak op basis van UI-gebruik (gebruikte velden in contract, interne/debug-velden strippen).
- **Cross-file `$ref` (`CONT-01`):** Gekozen voor transitieve `$defs` in elk schema-bestand (self-contained JSON Schema).
- **Contract-tests (`TEST-02`, `TEST-03`):** Gekozen voor cross-language contract-fixtures (Python + Vitest `schemas.test.ts` voor alle 27 `v.strictObject`-schema's).
- **`src/contracts/types.ts` (`CONT-09`):** Gekozen voor volledige codegen en verwijderen van alle 17 `as unknown as` casts.
- **`SyncedLine` & `[null]` & LF (`CONT-15`, `CONT-18`):** Gekozen voor uniform `snake_case` (`time_ms`), null-safe filtering in `normalizeFeatureStatuses`/`isFeatureActive`, en consistente LF line-endings.
- **`RpcEnvelope` & `RepeatResult` (`CONT-17`, `CONT-18`):** Gekozen voor `ok` verplicht op `RpcEnvelope` en `RepeatResult.repeat_state` als `Literal["off", "track", "context"]`.
- **`OPS-08`:** Gekozen voor fixen van zowel `eslint-plugin-deckify.mjs` als `run_mutation_gates.py` (`mutmut`-parser + Windows `PATH`) in Phase 48.
- **Nullability (`CONT-11`):** Gekozen voor alle 21+ nullability-mismatches en ontbrekende `methods` in `rpc.schema.json` uitlijnen met echte Python return-types.
- **`FieldMeta.step` (`CONT-06`):** Gekozen voor `v.integer()`/`v.finite()` + `minValue`/`maxValue`, en `v.multipleOf` alleen op `int`-velden.
- **Codegen CI/pre-commit gate:** Gekozen voor `scripts/codegen.py --check` als harde gate.
- **`ChordBindingsMap` & README (`CONT-14`, `CONT-18`):** Gekozen voor `voice_search` met veilige default + bijwerken verouderde contract-README.

---

## Frontend hooks, Backend RPC bugfixes & Live Verificatie

- **`SH-16`, `SH-17`:** Gekozen voor monotone `performance.now()` + delta-cap + `scrubDelta` reset, `NaN`-guard in `triggerController`, `formatMs(Infinity) -> "0:00"`, en optionele `alt` op `DeckifyImage`.
- **`RPC-03`, `RPC-04`, `RPC-05`:** Gekozen voor behoud van `cover_key` bij mislukte/lege metadata-refresh, `_active_game_app_id` in `enter_pocket_mode()`, en `pg.get_status_dict()` in `get_track_canvas()`.
- **Live Steam Machine verificatie:** Gekozen voor volledige live smoke (v2 `settings.json` + 23 nieuwe keys) en een nieuwe CDP-testmodule in `scripts/cdp-tests/` via `steam-cdp-verify.mjs`.

## the agent's Discretion

None — all choices explicitly confirmed by user.

## Deferred Ideas

- `monolith-decomposition-inventory.md` (todo) — hoort bij Phase 49.
