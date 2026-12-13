# Phase 32: Contracts, Playback FSM, Settings Schema & Unified Storage - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-03
**Phase:** 32-contracts-playback-fsm-settings-schema-unified-storage
**Areas discussed:** Contract-generatie & RPC-validatie, PlaybackStateMachine & Bronprioriteit, Settings v1 -> v2 & Deprecation Policy, SQLite WAL & Crash-veilige Opslag, Settings-driven UI Controls, SQLite WAL Concurrency & Shutdown Checkpointing, Remote Spotify Connect State in de FSM

---

## Contract-generatie & RPC-validatie

| Option | Description | Selected |
|--------|-------------|----------|
| Strikt in dev/tests, warn + pass-through in productie (Aanbevolen) | Valibot gooit fouten in Vitest/dev, maar logt en geeft data door in GamepadUI zodat onverwachte Spotify-velden de UI nooit crashen | ✓ |
| Altijd strikt afwijzen | Elke schema-afwijking faalt als een gestructureerde RPC-fout | |
| Alleen valideren op kritieke endpoints | Valibot alleen afdwingen op state/settings/auth RPC's | |

| Option | Description | Selected |
|--------|-------------|----------|
| Handmatig script + pre-commit/CI drift-check (Aanbevolen) | `pnpm run codegen` genereert bestanden; Husky pre-commit en CI verifiëren met `--check` dat er geen drift is | ✓ |
| Automatisch bij elke pnpm build | Rollup build draait altijd eerst Python-codegen | |
| Alleen handmatig bij contractwijzigingen | Geen automatische check in pre-commit | |

| Option | Description | Selected |
|--------|-------------|----------|
| rpcClient.ts als kern + dunne re-exports in pluginRuntime.tsx (Aanbevolen) | `callable()` bindings verhuizen naar `rpcClient.ts`; `pluginRuntime.tsx` behoudt re-exports voor backwards-compat | |
| Directe big-bang vervanging overal | Vervang alle imports in elke tab, hook en test direct | |
| Jij beslist | Kies de schoonste migratie-aanpak | ✓ |

| Option | Description | Selected |
|--------|-------------|----------|
| Passthrough / looseObject voor externe Spotify-objecten, strikt voor interne state (Aanbevolen) | PlaybackState en Settings strikt; Track/Playlist/Device behouden extra velden | |
| Strikt op alle contracten | Onbekende velden worden altijd gestript of afgewezen | |
| Jij beslist | Kies de beste schema-striktheid | ✓ |

**User's choice:** Strikt dev / warn+pass-through prod; `pnpm run codegen` + `--check` gate; agent's discretion voor migratie en looseObject/strikt split.
**Notes:** Pure-stdlib Python `dataclasses` blijven verplicht vanwege Decky Loader platform constraint.

---

## PlaybackStateMachine & Bronprioriteit

| Option | Description | Selected |
|--------|-------------|----------|
| Backend-SSOT (Python) + dunne frontend-mirror (Aanbevolen) | Python bezit de FSM (`librespot --onevent`, CDP, Web API); UI stuurt intents en spiegelt state | ✓ |
| Gedeelde dubbele FSM (Python + TypeScript) | Beide kanten draaien dezelfde FSM-regels | |
| Frontend-SSOT (TypeScript) | React UI beheert de FSM | |

| Option | Description | Selected |
|--------|-------------|----------|
| Engine-afhankelijke prioriteit (Aanbevolen) | `librespot`: `--onevent` > Web API > CDP; `spotify_client`: CDP > Web API; plus beschermingsvenster voor actieve user-intents | ✓ |
| Vaste hiërarchie | Altijd `librespot --onevent` > `CDP` > `Spotify Web API` | |
| Laatste timestamp wint | Meest recente update wint altijd | |

| Option | Description | Selected |
|--------|-------------|----------|
| Kort optimistisch venster (~1.5s–2s) + stille rollback bij timeout, toast alleen bij echte fout (Aanbevolen) | Voorkomt knipperen; rolt terug en toont toast alleen bij echte RPC-fout | |
| Strikt afwachten op backend | Geen optimistische UI-update | |
| Jij beslist | Kies de beste UX voor GamepadUI | ✓ |

| Option | Description | Selected |
|--------|-------------|----------|
| Duidelijke status-pill in QAM/Modal + non-blocking (Aanbevolen) | Compacte badge ("Offline" / "Verbinding herstellen...") terwijl offline caches/lyrics/library navigeerbaar blijven | ✓ |
| Volledig scherm / blokkerende overlay bij error/offline | Blokkeert playback-controls | |
| Alleen toast-meldingen | Geen vaste status-indicator in UI | |

**User's choice:** Backend-SSOT + dunne frontend-mirror, engine-afhankelijke prioriteit, non-blocking status-pill, agent's discretion voor optimistisch venster.

---

## Settings v1 -> v2 & Deprecation Policy

| Option | Description | Selected |
|--------|-------------|----------|
| Geneste domein-secties (Aanbevolen) | `schema_version: 2` met `audio`, `overlay`, `playback`, `features`, `chords`, `soundtracks` | ✓ |
| Platte structuur behouden | Alleen `schema_version: 2` toevoegen zonder nesting | |
| Hybride | Bestaande keys plat, nieuwe opties genest | |

| Option | Description | Selected |
|--------|-------------|----------|
| Eager migratie + automatische backup settings.json.v1.bak (Aanbevolen) | Migreer bij startup atomair naar `v2` en bewaar `.v1.bak` | ✓ |
| In-memory migreren, pas wegschrijven bij eerste wijziging | Lazy upgrade bij eerste save | |
| Eager overschrijven zonder backup | Direct vervangen door `v2` | |

| Option | Description | Selected |
|--------|-------------|----------|
| Gestructureerde logger-warnings (gededupliceerd, 1x per sessie/key) + optioneel dev-banner (Aanbevolen) | Vervuilt gameplay niet met toasts, wel zichtbaar in `decky.logger.warning` en diagnostics/CI | ✓ |
| Altijd ook een toast-melding in GamepadUI | Popup bij elke deprecated key | |
| Alleen documenteren in CHANGELOG/ADR | Geen runtime-warnings | |

| Option | Description | Selected |
|--------|-------------|----------|
| Ondersteunen tot en met v0.2-beta, verwijderen bij v1.0.0 (Aanbevolen) | Backwards-compatible t/m `v0.2-beta`, uitfaseren bij `v1.0.0` | ✓ |
| Alleen in Phase 32 ondersteunen, in Phase 37 opruimen | Korte overgangsperiode | |
| Onbeperkt ondersteunen | Geen sunset-versie | |

**User's choice:** Geneste domein-secties, eager migratie + `.v1.bak`, gededupliceerde logger-warnings, sunset bij `v1.0.0`.

---

## SQLite WAL & Crash-veilige Opslag

| Option | Description | Selected |
|--------|-------------|----------|
| In DECKY_PLUGIN_SETTINGS_DIR (Aanbevolen) | `deckify.db` naast `settings.json`; grote binaire caches onder `~/.cache/deckify/` | ✓ |
| In DECKY_PLUGIN_RUNTIME_DIR | Alles in runtime-map | |
| Gesplitst in 2 databases | Aparte DB in `SETTINGS_DIR` en `CACHE_DIR` | |

| Option | Description | Selected |
|--------|-------------|----------|
| Eenmalige migratie + hernoemen naar .migrated.bak (Aanbevolen) | Migreer bij startup en hernoem oude JSON-bestanden naar `.migrated.bak` | ✓ |
| Direct verwijderen na succesvolle commit | Geen `.bak` bestanden bewaren | |
| Dubbel blijven schrijven | Dual-write naar SQLite en JSON | |

| Option | Description | Selected |
|--------|-------------|----------|
| Quarantaine (.corrupt.<timestamp>) + herstel vanuit backup/defaults + eenmalige waarschuwing (Aanbevolen) | Verplaats corrupt bestand, herstel vanuit `.v1.bak`/defaults of schone DB | ✓ |
| Alleen stilzwijgend overschrijven | Geen `.corrupt`-kopie bewaren | |
| Opstarten blokkeren | Geen automatisch herstel | |

| Option | Description | Selected |
|--------|-------------|----------|
| Vaste budgetten (bijv. max 500MB / 30d TTL) + cleanup bij startup & periodiek (Aanbevolen) | Houdt writes snel en voorkomt onbegrensde SSD-groei | ✓ |
| Alleen opruimen bij elke write | Inline LRU | |
| Alleen handmatige Clear Cache-knop | Geen automatische evictie | |

**User's choice:** `deckify.db` in `SETTINGS_DIR`, `.migrated.bak`, corruptie-quarantaine + recovery, vaste budgetten + startup/periodieke cleanup.

---

## Settings-driven UI Controls

| Option | Description | Selected |
|--------|-------------|----------|
| Gegenereerde TS-metadata (`SETTINGS_META`) voor bounds/defaults + handmatige layout (Aanbevolen) | Codegen exporteert `min/max/step/default/options` naar TS; UI-layout blijft op maat | ✓ |
| Volledig schema-gegenereerd formulier | Generieke renderer bouwt hele SettingsTab | |
| Alleen backend-sanitizatie | UI behoudt hardcoded bounds | |

**User's choice:** Gegenereerde `SETTINGS_META` + handmatige GamepadUI layout.

---

## SQLite WAL Concurrency & Shutdown Checkpointing

| Option | Description | Selected |
|--------|-------------|----------|
| Gecentraliseerde StorageService via AppContext + thread-safe lock/busy_timeout + WAL checkpoint bij _unload (Aanbevolen) | Eén `StorageService` met `busy_timeout=5000` en `PRAGMA wal_checkpoint(TRUNCATE)` bij `_unload` | ✓ |
| Per-aanroep sqlite3.connect() | Elke module opent/sluit zelf | |
| Dedicated async writer-thread queue | Eén achtergrond-thread voor writes | |

**User's choice:** Gecentraliseerde `StorageService` via `AppContext` + `busy_timeout=5000` + `PRAGMA wal_checkpoint(TRUNCATE)` bij `_unload`.

---

## Remote Spotify Connect State in de FSM

| Option | Description | Selected |
|--------|-------------|----------|
| Normale playing/paused FSM-toestand + expliciet device_scope (`local` vs `remote`) veld (Aanbevolen) | Remote bediening en Pull Playback blijven werken; lokale audio-features herkennen remote scope | ✓ |
| Aparte remote toestand | Maakt `playing` strikt lokaal | |
| Geen onderscheid in FSM | Alleen via losse `get_devices` calls bijhouden | |

**User's choice:** Normale `playing`/`paused` toestand + `device_scope: "local" | "remote"`.

---

## the agent's Discretion
- Migratie van `src/core/pluginRuntime.tsx` `callable()`-bindings naar `src/core/rpcClient.ts` met tijdelijke re-exports om bestaande Vitest-tests groen te houden.
- Optimistisch UI-venster (~1.5s–2s) afgestemd op `usePlaybackClock`, met stille rollback bij timeout en toast alleen bij expliciete RPC-fout.

## Deferred Ideas
None — discussion stayed within phase scope.
