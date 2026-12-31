# Phase 53: Backend Silent Breakages & Audio/PipeWire Hardening - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-31
**Phase:** 53-Backend Silent Breakages & Audio/PipeWire Hardening
**Areas discussed:** CutsceneDetector & multi-stream filtering, TaskSupervisor & socket/volume hardening, EQ, Preamp & Bluetooth-precedentie, Validators & event-loop/breaker hygiëne

---

## CutsceneDetector & multi-stream filtering

### Multi-stream `Corked: yes/no` filtering

| Option | Description | Selected |
|--------|-------------|----------|
| Skip `Corked: yes` en monitor eerste actieve stream | Schakel over als die stream corked/verdwijnt | ✓ |
| Skip `Corked: yes` met fallback | Val terug op de eerste niet-uitgesloten stream als alle streams corked zijn | |
| Meerdere parallelle `parec`-streams | Monitor altijd het volledige lijst-gemiddelde | |

**User's choice:** (Aanbevolen) Skip Corked: yes en monitor eerste actieve stream; schakel over als die stream corked/verdwijnt
**Notes:** Geen aanvullende opmerkingen.

### Mid-game toggle van `cutscene_auto_pause_enabled`

| Option | Description | Selected |
|--------|-------------|----------|
| Live starten/stoppen | Zonder geforceerde auto-resume bij stop | ✓ |
| Alleen live stoppen | Starten pas bij volgende game-launch | |

**User's choice:** (Aanbevolen) Live starten/stoppen zodra de setting wijzigt tijdens een lopende game (zonder geforceerde auto-resume bij stop)
**Notes:** Geen aanvullende opmerkingen.

### `notify_manual_playback_change`

| Option | Description | Selected |
|--------|-------------|----------|
| Alleen bij handmatige pause/play-actie | Via UI/RPC/chord, niet bij eigen cutscene-pauze | ✓ |
| Altijd wissen buiten 2s-venster | Bij elke overgang naar paused buiten 2s na trigger | |

**User's choice:** (Aanbevolen) Alleen wissen bij handmatige pause/play-actie via UI/RPC/chord, niet bij eigen cutscene-pauze
**Notes:** Geen aanvullende opmerkingen.

---

## TaskSupervisor & socket/volume hardening

### Procesgroep-teardown

| Option | Description | Selected |
|--------|-------------|----------|
| SIGTERM -> SIGKILL met logging | Korte wacht na SIGTERM, daarna SIGKILL, log bij fout | ✓ |
| Direct SIGKILL | Minimaliseert unload-vertraging | |

**User's choice:** (Aanbevolen) SIGTERM naar procesgroep (kort wachten) gevolgd door SIGKILL, met fout-loggen als getpgid/killpg faalt
**Notes:** Geen aanvullende opmerkingen.

### `LibrespotEventServer` socket-reparatie

| Option | Description | Selected |
|--------|-------------|----------|
| Altijd `0o600` + `_chown_deck_socket()` | Na bind én bij elke watchdog-herstart; fail-closed loggen | ✓ |
| Alleen bij initiële startup chownen | Bij watchdog-herstart alleen chmod `0o600` | |

**User's choice:** (Aanbevolen) Altijd 0o600 + _chown_deck_socket() na bind én bij elke watchdog-herstart; fail-closed loggen als chown faalt
**Notes:** Geen aanvullende opmerkingen.

### `VolumeFader` baseline

| Option | Description | Selected |
|--------|-------------|----------|
| Centrale 100%-baseline overal | Systeem-/sink-volume als cap; oude ~67% bug verwijderen | ✓ |
| Alleen ducking-targets normaliseren | Bestaande volume-slider schaling ongemoeid laten | |

**User's choice:** (Aanbevolen) Centrale 100%-baseline overal (gebaseerd op huidige systeem-/sink-volume als cap), oude ~67% effective_volume bug verwijderen
**Notes:** Geen aanvullende opmerkingen.

---

## EQ, Preamp & Bluetooth-precedentie

### `set_eq_preamp` en `clear_preview()`

| Option | Description | Selected |
|--------|-------------|----------|
| `_lock` + actieve banden behouden (`game > BT > globaal`) | `clear_preview()` herstelt BT-profiel boven globaal | ✓ |
| Globale preset-banden hertoepassen | Als er geen expliciete game/BT-override is opgeslagen | |

**User's choice:** (Aanbevolen) set_eq_preamp onder _lock past alleen preamp aan en behoudt de actieve banden (game > BT > globaal); clear_preview() herstelt het actieve BT-profiel boven globaal
**Notes:** Geen aanvullende opmerkingen.

### `DockAudioSwitcher` watchdog

| Option | Description | Selected |
|--------|-------------|----------|
| Altijd actief voor sink-loss/BT | Sink auto-switch alleen als `dock_auto_switch_enabled=true` | ✓ |
| Watchdog stoppen | BT-profielen via aparte polling-timer | |

**User's choice:** (Aanbevolen) Watchdog blijft altijd draaien voor sink-loss auto-pause en BT-profielen, maar voert sink auto-switch alleen uit als dock_auto_switch_enabled=true
**Notes:** Geen aanvullende opmerkingen.

### `EqualizerManager` her-routing

| Option | Description | Selected |
|--------|-------------|----------|
| Bij elke start/herstart | Automatisch her-routen naar `deckify_eq_sink` met korte retry | ✓ |
| Alleen bij initiële start | Niet tijdens watchdog-herstart van `spotify_client` | |

**User's choice:** (Aanbevolen) Bij elke start/herstart van spotify_client of EQ automatisch her-routen naar deckify_eq_sink (met korte retry als sink nog spawnt)
**Notes:** Geen aanvullende opmerkingen.

---

## Validators & event-loop/breaker hygiëne

### 22 ontbrekende settings-validators

| Option | Description | Selected |
|--------|-------------|----------|
| Strikte type/bereik/enum-validatie | + blocking contract-test tegen `DEFAULT_SETTINGS` | ✓ |
| Basis-typevalidatie | Bereikcontrole later per feature toevoegen | |

**User's choice:** (Aanbevolen) Strikt type/bereik/enum-validatie voor alle 22 ontbrekende keys in settings_rpc_validators.py + blocking contract-test tegen DEFAULT_SETTINGS
**Notes:** Geen aanvullende opmerkingen.

### NetEase `CircuitBreaker`

| Option | Description | Selected |
|--------|-------------|----------|
| Eigen `CircuitBreaker("netease_api")` | Aparte open/cooldown-state, los van `spotify_api` | ✓ |
| Gedeelde lyrics-breaker | Voor LRCLIB + NetEase samen | |

**User's choice:** (Aanbevolen) Eigen CircuitBreaker("netease_api") met aparte open/cooldown-state zodat NetEase-fouten nooit spotify_api beïnvloeden
**Notes:** Geen aanvullende opmerkingen.

### Synchrone SQLite/disk/DMI-offloading

| Option | Description | Selected |
|--------|-------------|----------|
| Alle SQLite/disk/DMI naar `asyncio.to_thread` | + caching voor statische DMI-waarden (`has_acp5x`) | ✓ |
| Alleen zware writes | Snelle reads synchroon laten | |

**User's choice:** (Aanbevolen) Verplaats synchrone SQLite/disk-operaties en DMI-reads naar asyncio.to_thread met caching voor statische DMI-waarden (zoals has_acp5x)
**Notes:** Geen aanvullende opmerkingen.

---

## the agent's Discretion

- Exacte korte wachttijden voor `SIGTERM -> SIGKILL` binnen `TaskSupervisor` en retry-backoff voor `deckify_eq_sink` routing.
- Exacte faaldrempel en cooldown-duur van `CircuitBreaker("netease_api")`.
- Indeling en naamgeving van de nieuwe completeness contract-test in `tests/`.

## Deferred Ideas

- Handmatige custom preamp-UI-override in `SettingsTab` (`999.2` UI-gedeelte).
- Frontend-consolidatie, controller UX, `useVgpOnCancel` en modal-isolatie (Phase 54).
