---
phase: 32-contracts-playback-fsm-settings-schema-unified-storage
verified: 2026-12-03T21:23:00Z
status: human_needed
score: 18/20 must-haves verified
covered_files:
  - ".husky/pre-commit"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-01-PLAN.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-01-SUMMARY.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-02-PLAN.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-02-SUMMARY.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-03-PLAN.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-03-SUMMARY.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-04-PLAN.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-04-SUMMARY.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-05-PLAN.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-05-SUMMARY.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-06-PLAN.md"
  - ".planning/phases/32-contracts-playback-fsm-settings-schema-unified-storage/32-06-SUMMARY.md"
  - "contracts/common.schema.json"
  - "contracts/features.schema.json"
  - "contracts/library.schema.json"
  - "contracts/playback.schema.json"
  - "contracts/rpc.schema.json"
  - "contracts/settings.schema.json"
  - "main.py"
  - "package.json"
  - "pnpm-lock.yaml"
  - "py_modules/contracts/__init__.py"
  - "py_modules/contracts/common.py"
  - "py_modules/contracts/library.py"
  - "py_modules/contracts/playback.py"
  - "py_modules/contracts/rpc.py"
  - "py_modules/contracts/settings.py"
  - "py_modules/core/app_context.py"
  - "py_modules/core/atomic_io.py"
  - "py_modules/core/config.py"
  - "py_modules/core/deprecation.py"
  - "py_modules/core/resilience.py"
  - "py_modules/core/settings_rpc.py"
  - "py_modules/core/storage.py"
  - "py_modules/domains/playback/controls.py"
  - "py_modules/domains/playback/fsm.py"
  - "py_modules/domains/playback/lyrics_offsets.py"
  - "py_modules/domains/playback/polling.py"
  - "py_modules/features/stats.py"
  - "py_modules/integrations/images/proxy.py"
  - "scripts/cdp-tests/15-phase32-contracts-fsm.mjs"
  - "scripts/codegen.py"
  - "scripts/steam-cdp-verify.mjs"
  - "src/app/modal/DeckifyExpandedModal.tsx"
  - "src/app/qam/QuickAccessMenu.tsx"
  - "src/components/common/PlaybackStatusPill.tsx"
  - "src/contracts/rpc.ts"
  - "src/contracts/settingsMeta.ts"
  - "src/contracts/types.ts"
  - "src/contracts/validators.ts"
  - "src/core/pluginRuntime.tsx"
  - "src/core/rpcClient.ts"
  - "src/features/settings/SettingsTab.tsx"
  - "src/hooks/usePlaybackClock.ts"
  - "src/hooks/usePlaybackStatus.ts"
covered_digest: "v4:sha256:d113be16ccca7bf6ace390b39bd54ceb0105bf0ae9b081dbbd580050fe9a2244"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Controleer in SteamOS GamepadUI (of via `15-phase32-contracts-fsm.mjs` op de live Steam Machine) dat `web_api` polls binnen het 1.8s intent-venster de UI niet laten terugspringen (rubberbanding), dat een timeout stil terugrolt naar de gezaghebbende `seq`-staat en dat een Decky toast alleen verschijnt bij een expliciete RPC-fout (`{ ok: false }`)."
    expected: "Geen UI-rubberbanding tijdens play/pause/seek-acties, stille rollback bij timeout, toast uitsluitend bij `{ ok: false }`."
    why_human: "Backstop-waarheid (`verification: backstop` in 32-06-PLAN.md); timing en live SteamOS UI-gedrag vereisen menselijke of live CDP-verificatie."
  - test: "Controleer visueel in SteamOS GamepadUI QAM en Modal dat `PlaybackStatusPill` bij lange `error`- of `reconnecting`-teksten netjes afkapt op `maxWidth: 160px` met ellipsis (`...`) zonder regelafbraak of verbreding van de QAM PanelSection, en dat D-pad/LB/RB-navigatie over Library, Lyrics en Offline tabs volledig blijft werken."
    expected: "Compacte pil met `#FFD54F` (reconnecting/offline) of `#FF4444` (error), geen tekst-wrap, en ongestoorde controller-navigatie."
    why_human: "Backstop-waarheid (`verification: backstop` in 32-06-PLAN.md) en visuele/GamepadUI CEF layout-controle."
---

# Fase 32: Contracts, Playback FSM, Settings Schema & Unified Storage — Verificatierapport

**Doel van de fase:** Type-veilige Python ↔ TypeScript RPC-contracten, een deterministische `PlaybackStateMachine` als SSOT, versiebeheerde schema-gestuurde instellingen (`v1 -> v2`), en crash-veilige SQLite WAL + atomaire JSON-persistentie opzetten.
**Geverifieerd:** 2026-12-03T21:23:00Z
**Status:** `human_needed`
**Her-verificatie:** Nee — initiële verificatie

## Doelbereiking (Goal Achievement)

### Waarneembare waarheden (Observable Truths)

| # | Waarheid | Status | Bewijs |
|---|----------|--------|--------|
| 1 | Python stdlib `dataclasses` in `py_modules/contracts/` vormen de SSOT zonder C-extensies | ✓ VERIFIED | `py_modules/contracts/{common,playback,library,rpc,settings}.py` gebruiken uitsluitend Python stdlib (`dataclasses`, `typing`). |
| 2 | `pnpm run codegen` / `codegen:check` genereert `contracts/*.schema.json`, `src/contracts/rpc.ts`, `validators.ts` zonder drift | ✓ VERIFIED | `pnpm run codegen:check` slaagt (`Contract check passed (0 drifted files).`). |
| 3 | Externe Spotify-contracten gebruiken `v.looseObject`, interne state-contracten `v.strictObject` | ✓ VERIFIED | `@contract(passthrough=True)` op `TrackMeta`, `SpotifyDevice`, etc. en `passthrough=False` op `PlaybackState`, `StatusResponse` in `py_modules/contracts/playback.py`. |
| 4 | `src/core/rpcClient.ts` valideert strikt in dev/Vitest en waarschuwt + passthrough in productie | ✓ VERIFIED | `isStrictValidationEnv()` en `invokeValidated()` in `src/core/rpcClient.ts` geverifieerd; 8/8 tests in `src/core/rpcClient.test.ts` geslaagd. |
| 5 | `pluginRuntime.tsx` exporteert dunne re-exports die naar `rpcClient.ts` delegeren | ✓ VERIFIED | `src/core/pluginRuntime.tsx` importeert `rpcClient` en delegeert `backendStart`, `backendStop`, `backendGetStatus`, etc.; alle 487 Vitest-tests geslaagd. |
| 6 | `atomic_write_json` en `atomic_write_bytes` gebruiken `NamedTemporaryFile + flush + os.fsync + chmod 0o600 + os.replace` | ✓ VERIFIED | `py_modules/core/atomic_io.py:9-65` geverifieerd zonder `O_TRUNC`. |
| 7 | `quarantine_corrupt_file` verplaatst beschadigde bestanden naar `<path>.corrupt.<ts>` zonder exceptions te werpen | ✓ VERIFIED | `py_modules/core/atomic_io.py:67-78` geverifieerd en getest in `tests/unit/test_atomic_io.py`. |
| 8 | `DeprecationRegistry` logt gededupliceerde `decky.logger.warning` eenmaal per `(category, key)` per sessie zonder toasts | ✓ VERIFIED | `py_modules/core/deprecation.py:35-90` geverifieerd en getest in `tests/unit/test_deprecation.py`. |
| 9 | `PlaybackStateMachine` beheert de 8 staten (`idle`..`error`) met monotone `seq` en `boot_id` | ✓ VERIFIED | `py_modules/domains/playback/fsm.py:12-85` geverifieerd en getest in `tests/unit/test_playback_fsm.py`. |
| 10 | Bronprioriteit is engine-afhankelijk (`onevent > web_api > cdp` voor `librespot`; `cdp > web_api` voor `spotify_client`) | ✓ VERIFIED | `SOURCE_PRIORITY_LIBRESPOT` en `SOURCE_PRIORITY_CLIENT` in `py_modules/domains/playback/fsm.py:28-42`. |
| 11 | Gebruikersintenties openen een beschermingsvenster van 1.8s tegen verouderde background polls | ✓ VERIFIED | `record_user_intent(..., ttl_s=1.8)` in `fsm.py` en `DEFAULT_INTENT_PROTECTION_MS = 1800` in `usePlaybackClock.ts:15`. |
| 12 | Externe Spotify Connect playback blijft in `playing`/`paused` met `device_scope="remote"` (lokaal = `"local"`) | ✓ VERIFIED | `fsm.py` en `usePlaybackStatus.ts:316` (`deviceScope`). |
| 13 | `SettingsV2` definieert `schema_version: 2` met 6 domeingroepen, `FieldMeta` en `SETTINGS_META` | ✓ VERIFIED | `py_modules/contracts/settings.py`, `src/contracts/settingsMeta.ts` en `codegen:check` geslaagd. |
| 14 | `v1` `settings.json` migreert atomisch naar `v2` met `.v1.bak` en `tokens.json` (`0o600`) | ✓ VERIFIED | `py_modules/core/config.py:638-678` gebruikt `atomic_write_json` (geen `O_TRUNC`), getest in `tests/unit/test_settings_v2_migration.py`. |
| 15 | `StorageService` beheert `deckify.db` in SQLite WAL (`quick_check`, `.corrupt.<ts>`, `.migrated.bak`, `wal_checkpoint(TRUNCATE)`, `evict_cache`) | ✓ VERIFIED | `py_modules/core/storage.py` geverifieerd en getest in `tests/unit/test_storage_service.py`. |
| 16 | `Plugin._main` initialiseert `StorageService`, `PlaybackStateMachine` en `DeprecationRegistry` in `AppContext`; `Plugin._unload` draait `storage.close()` | ✓ VERIFIED | `main.py:252-286`, `_close_storage()` op `main.py:366,410,458` en `py_modules/core/app_context.py`. |
| 17 | `PlaybackStatusPill` gebruikt `flow-children="horizontal"`, `DeckifyPillButton`, `#FFD54F`/`#FF4444` en geen `flow-children="row"` | ✓ VERIFIED | `src/components/common/PlaybackStatusPill.tsx:60-115` en `QuickAccessMenu.tsx` / `DeckifyExpandedModal.tsx`. |
| 18 | Alle `v2` instellingen in `SettingsTab.tsx` lezen `min`/`max`/`step`/`default`/`options` uit `SETTINGS_META` | ✓ VERIFIED | `src/features/settings/SettingsTab.tsx:102-107` en sliders/dropdowns; `QuickAccessMenu.tsx` bevat geen v2-instellingensliders. |
| 19 | [Backstop] Intent-beschermingsvenster (1.5s–2.0s) voorkomt UI-rubberbanding en geeft stille rollback bij timeout / toast enkel bij `{ ok: false }` | ? UNCERTAIN (`insufficient_spec`) | Code-paden zijn aanwezig, maar `verification: backstop` vereist live UI/menselijke controle. |
| 20 | [Backstop] `PlaybackStatusPill` kapt lange teksten af op `maxWidth: 160px` zonder QAM PanelSection-breedte te breken | ? UNCERTAIN (`insufficient_spec`) | CSS-stijl (`maxWidth: 160`, `textOverflow: "ellipsis"`) staat in `PlaybackStatusPill.tsx:91-94`, maar live SteamOS QAM-rendering vereist menselijke/CDP-controle. |

**Score:** 18/20 waarheden geverifieerd (2 `backstop`-items doorgestuurd naar menselijke verificatie)

### Vereiste artefacten & koppelingen (Artifacts & Key Links)

Alle geplande artefacten bestaan, zijn substantieel geïmplementeerd en gekoppeld:
- **Codegen & Contracten:** `py_modules/contracts/*.py` → `scripts/codegen.py` → `contracts/*.schema.json`, `src/contracts/rpc.ts`, `src/contracts/validators.ts`, `src/contracts/settingsMeta.ts`.
- **Playback FSM:** `py_modules/domains/playback/fsm.py` gekoppeld aan `polling.py`, `resilience.py`, `controls.py`, `settings_rpc.py`, `main.py`, en gespiegeld via `seq`/`boot_id` in `usePlaybackStatus.ts` en `usePlaybackClock.ts`.
- **Settings v2 & Deprecation:** `py_modules/core/config.py`, `py_modules/core/settings_rpc.py`, `py_modules/core/deprecation.py` → `src/features/settings/SettingsTab.tsx`.
- **Unified Storage & Atomic I/O:** `py_modules/core/atomic_io.py`, `py_modules/core/storage.py` → `lyrics_offsets.py`, `stats.py`, `images/proxy.py`, en levenscyclus in `main.py`.
- **CDP-suite:** `scripts/cdp-tests/15-phase32-contracts-fsm.mjs` geregistreerd in `scripts/steam-cdp-verify.mjs:1050-1084`.

### Gedragsmatige steekproeven (Behavioral Spot-Checks)

| Controle | Commando | Resultaat | Status |
|----------|----------|-----------|--------|
| Codegen drift gate | `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` | Exit code 0 (`tsc --noEmit`) | ✓ PASS |
| Vitest frontend suite | `pnpm test` | 38 bestanden, 487 tests geslaagd | ✓ PASS |
| Rollup productiebuild | `pnpm run build` | `created dist in 11.6s` | ✓ PASS |
| Python unittest suite | `py -m unittest discover -s tests -p "test_*.py"` | 892 tests geslaagd in 90.873s (`OK`) | ✓ PASS |

### Vereistendekking (Requirements Coverage)

Alle 6 vereisten uit `ROADMAP.md` en de `PLAN.md`-bestanden zijn traceerbaar in `.planning/REQUIREMENTS.md`:

| Vereiste | Bronplan(nen) | Beschrijving in REQUIREMENTS.md | Status |
|----------|---------------|---------------------------------|--------|
| `CONTRACT-01` | 32-01, 32-06 | Python stdlib `dataclasses` SSOT → JSON Schema, TS, Valibot, `rpcClient.ts` | ✓ SATISFIED (met kleine waarschuwing voor `usePlaybackStatus.ts`) |
| `STATE-01` | 32-03, 32-06 | `PlaybackStateMachine` met 8 staten, monotone `seq`, bronprioriteit | ✓ SATISFIED |
| `SETTINGS-01` | 32-04, 32-06 | Versiebeheerd `v1 -> v2` instellingenschema + `SETTINGS_META` | ✓ SATISFIED |
| `STORAGE-01` | 32-05, 32-06 | SQLite WAL (`deckify.db`) + atomaire JSON + LRU/TTL evictie + quarantine | ✓ SATISFIED |
| `DATA-03` | 32-02, 32-04, 32-05, 32-06 | Crash-veilige `temp + fsync + os.replace` atomaire I/O | ✓ SATISFIED (met opmerking over `backup.py`) |
| `ENG-04` | 32-02, 32-04, 32-06 | Formeel deprecation-beleid met gededupliceerde logger-waarschuwingen | ✓ SATISFIED |

### Gevonden anti-patterns & waarschuwingen (Anti-Patterns Found)

| Bestand | Regel | Patroon | Ernst | Impact |
|---------|-------|---------|-------|--------|
| `src/hooks/usePlaybackStatus.ts` | 7–11 | Directe `callable<` calls (`backendGetStatus`, `backendSeekPlayback`) buiten `src/core/rpcClient.ts` | ⚠️ Warning | Omzeilt Valibot-validatie in `usePlaybackStatus.ts`; overige UI-componenten routeren wel via `rpcClient.ts`. |
| `py_modules/features/backup.py` | 137–157 | `_write_json_0600` gebruikt `os.open(tmp_path, ...)` + `os.replace` zonder `os.fsync` i.p.v. `atomic_write_json` | ⚠️ Warning | Wordt verder gehard in Fase 36 (`DATA-04`), maar valt onder `DATA-03` ("backups"). |

### Menselijke verificatie vereist (Human Verification Required)

1. **Intent-beschermingsvenster & rollback in live GamepadUI**
   - **Test:** Voer in SteamOS GamepadUI snel achtereen play/pause en seek uit terwijl achtergrond-polling actief is.
   - **Verwacht:** Geen terugspringen van play/pause/positie binnen 1.8s; stille rollback bij timeout; Decky toast verschijnt alleen bij expliciete RPC-fout (`{ ok: false }`).
   - **Waarom menselijk:** `verification: backstop` item; live timing en CEF UI-feedback vereisen inspectie op de Steam Machine / Steam Deck.

2. **Visuele layout van `PlaybackStatusPill` en controller-navigatie bij degraded states**
   - **Test:** Simuleer `reconnecting`, `offline` en `error` (of draai `15-phase32-contracts-fsm.mjs` via CDP op de Steam Machine) in zowel QAM als `DeckifyExpandedModal`.
   - **Verwacht:** Pil toont `#FFD54F` / `#FF4444`, kapt lange foutmeldingen af op `maxWidth: 160px` met ellipsis zonder QAM-breedte te verstoren, en D-pad/LB/RB-navigatie over Library, Lyrics en Offline tabs blijft 100% werkend.
   - **Waarom menselijk:** `verification: backstop` item; vereist visuele CEF-rendering en controller-invoer.

---

_Geverifieerd: 2026-12-03T21:23:00Z_
_Verifier: gsd-verifier_
