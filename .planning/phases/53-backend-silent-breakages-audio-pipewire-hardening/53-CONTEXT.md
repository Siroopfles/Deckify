# Phase 53: Backend Silent Breakages & Audio/PipeWire Hardening - Context

**Gathered:** 2026-12-31
**Status:** Ready for planning

<domain>
## Phase Boundary

Stille backend-regressies herstellen en audio/PipeWire/procesbeheer verharden (`AUDIO-01` t/m `AUDIO-06`, `AUDIO-08`, plus `999.2` preamp `_lock` en band-preservatie): alle 22 ontbrekende settings-validators herstellen, `CutsceneDetector` asynchroon en multi-stream-safe maken, `TaskSupervisor` procesgroep-reaping en `LibrespotEventServer` UID-1000 `deck` socket-permissies afdwingen, `VolumeFader` op een consistente 100%-baseline zetten, `EqualizerManager`/`BluetoothProfileManager`/`DockAudioSwitcher` hardening, event-loop offloading en NetEase `CircuitBreaker`-isolatie.

</domain>

<decisions>
## Implementation Decisions

### `CutsceneDetector` & multi-stream filtering (`AUDIO-02`)
- **D-01:** `resolve_game_sink_input_ids` slaat `Corked: yes`-streams over en monitort de eerste actieve uncorked game-stream; als die stream corked of verdwijnt, herselecteert de monitor-loop de volgende actieve stream.
- **D-02:** `CutsceneDetector` start en stopt live mid-game zodra `cutscene_auto_pause_enabled` wijzigt, zonder geforceerde auto-resume bij stoppen/game-exit.
- **D-03:** `notify_manual_playback_change` wist `_paused_by_cutscene` uitsluitend bij expliciete handmatige pause/play-acties (UI/RPC/chord), nooit bij de eigen pause van `CutsceneDetector`.
- **D-04:** `CutsceneDetector` draait asynchroon via `asyncio.create_subprocess_exec` (`start_new_session=True`) met procesgroep-opruiming via `os.killpg` en pauzeert/hervat via `control_playback("pause"|"play")`.

### `TaskSupervisor`, socket-reparatie & `VolumeFader` (`AUDIO-03`, `AUDIO-04`)
- **D-05:** `TaskSupervisor._resolve_supervisor()` herkent zowel `_plugin` als `plugin`; alle langlevende child-processen (`librespot`, `spotify_client`, `kwin_wayland`, `equalizer`, `cutscene`, `mpris-proxy`) registreren via `register_supervised_process()`. Teardown stuurt eerst `SIGTERM` naar de procesgroep (korte wacht) en daarna `SIGKILL`, en logt fouten als `getpgid`/`killpg` faalt. — **Reversibility:** costly — raakt lifecycle-beheer van 6 backend-subprocessen.
- **D-06:** `LibrespotEventServer` dwingt altijd `0o600` + `_chown_deck_socket()` af na bind én bij elke watchdog-herstart; als `chown` faalt wordt dit fail-closed gelogd.
- **D-07:** `set_pa_volume_percent()` gebruikt de gecentraliseerde allowlist + `_build_deck_command`; `VolumeFader` gebruikt overal een consistente `100%`-baseline (gebaseerd op het huidige systeem-/sink-volume als cap) waarmee de oude ~67% `effective_volume`-bug verdwijnt.

### EQ, Preamp & Bluetooth-precedentie (`AUDIO-05`, `AUDIO-06`, `999.2`)
- **D-08:** `set_eq_preamp` draait onder `_lock` en past uitsluitend de preamp aan met behoud van de actieve banden (precedentie: `game > BT > globaal`). `clear_preview()` herstelt het actieve BT-profiel boven globaal. — **Reversibility:** costly — legt de band-/profielprecedentie vast tussen `EqualizerManager`, `GameEqModal` en `BluetoothProfileManager`.
- **D-09:** `BluetoothProfileManager`-RPC's lezen `_active_prefix` (in plaats van `_active_bt_prefix`) en geven bij validatiefouten `{ ok: false, error }` terug.
- **D-10:** `DockAudioSwitcher`-watchdog blijft altijd actief voor sink-loss auto-pause en BT-profielen, maar voert sink auto-switch alleen uit wanneer `dock_auto_switch_enabled` waar is.
- **D-11:** `EqualizerManager` routeert `spotify_client` bij elke start of herstart (van `spotify_client` of EQ) automatisch terug naar `deckify_eq_sink`, met een korte retry als de sink nog aan het spawnen is.

### Validators & event-loop/breaker hygiëne (`AUDIO-01`, `AUDIO-08`)
- **D-12:** Alle 22 ontbrekende `DEFAULT_SETTINGS`-keys krijgen strikte type-, bereik- en enum-validators in `py_modules/core/settings_rpc_validators.py`, bewaakt door een blocking completeness contract-test tegen `DEFAULT_SETTINGS`.
- **D-13:** NetEase krijgt een eigen geïsoleerde `CircuitBreaker("netease_api")` met aparte open/cooldown-state zodat NetEase-fouten `spotify_api` nooit beïnvloeden.
- **D-14:** Synchrone SQLite-/disk-operaties en DMI-reads worden verplaatst naar `asyncio.to_thread`, met caching voor statische DMI-waarden (zoals `has_acp5x`). `podcasts.py` en `catalog.py` vangen `SpotifyRateLimitError` schoon af binnen Dev Mode-limieten, en PipeWire sink-name regexes worden gelijkgetrokken tussen `engine.py` en `equalizer_config.py`.

### the agent's Discretion
- Exacte korte wachttijden voor `SIGTERM -> SIGKILL` binnen `TaskSupervisor` (binnen het bestaande shutdown-budget) en retry-backoff voor `deckify_eq_sink` routing.
- Exacte faaldrempel en cooldown-duur van `CircuitBreaker("netease_api")`.
- Indeling en naamgeving van de nieuwe completeness contract-test in `tests/`.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Roadmap & Requirements
- `.planning/ROADMAP.md` — Phase 53 scope, dependencies en success criteria
- `.planning/REQUIREMENTS.md` — `AUDIO-01` t/m `AUDIO-06`, `AUDIO-08`

### Backend Audio, Supervision & PipeWire
- `py_modules/core/settings_rpc_validators.py` — Phase 51 split voor strikte `set_setting()`-validators (`AUDIO-01`)
- `py_modules/features/cutscene.py` — `CutsceneDetector`, `resolve_game_sink_input_ids`, `_terminate_proc`, `notify_manual_playback_change` (`AUDIO-02`)
- `py_modules/core/supervisor.py` — `TaskSupervisor`, `_resolve_supervisor`, `register_supervised_process` (`AUDIO-03`)
- `py_modules/core/resilience.py` — `LibrespotEventServer` socket ownership & permissions (`AUDIO-04`)
- `py_modules/domains/playback/volume.py` — `set_pa_volume_percent` en `VolumeFader` 100%-baseline (`AUDIO-04`)
- `py_modules/features/equalizer.py` — `EqualizerManager`, `set_eq_preamp`, `clear_preview` (`AUDIO-05`)
- `py_modules/features/equalizer_config.py` — PipeWire sink-name regexes (`AUDIO-08`)
- `py_modules/domains/audio/engine.py` — PipeWire sink-name regexes (`AUDIO-08`)
- `py_modules/features/bluetooth_profiles.py` — `BluetoothProfileManager`, `_active_prefix` (`AUDIO-06`)
- `py_modules/rpc/audio_mixin.py` — `set_eq_preamp` RPC en `_active_bt_prefix` bug (`AUDIO-05`, `AUDIO-06`)
- `py_modules/features/dock.py` — `DockAudioSwitcher` watchdog (`AUDIO-06`)
- `py_modules/domains/library/podcasts.py` — `SpotifyRateLimitError` afhandeling (`AUDIO-08`)
- `py_modules/domains/library/catalog.py` — `SpotifyRateLimitError` afhandeling (`AUDIO-08`)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/core/settings_rpc_validators.py` — bestaande eenrichtingsmodule (Phase 51 split) voor strikte validators.
- `py_modules/core/process.py` — `_build_deck_command` voor veilige UID-1000 `deck`-subprocesses.
- `py_modules/core/supervisor.py` — `spawn_supervised` en `TaskSupervisor` (`_resolve_supervisor`, `register_supervised_process`).

### Established Patterns
- Pure-stdlib Python (geen nieuwe externe runtime dependencies).
- Privilege-drop naar UID-1000 `deck` met `LD_LIBRARY_PATH` stripped en `shell=False`.
- Re-exports in Phase 51-wrappers zodat bestaande test-monkeypatches en RPC-callers blijven werken.

### Integration Points
- `py_modules/rpc/audio_mixin.py` line 140 leest momenteel `getattr(mgr, "_active_bt_prefix", None)` terwijl `BluetoothProfileManager` line 99 `self._active_prefix` gebruikt.
- `py_modules/features/cutscene.py` roept nu `pause_playback`/`resume_playback` aan in plaats van `control_playback("pause"|"play")`.
- `py_modules/features/cutscene.py` gebruikt `start_new_session=True` maar `_terminate_proc` roept nog `proc.terminate()`/`proc.kill()` aan in plaats van `os.killpg`.

</code_context>

<specifics>
## Specific Ideas

- Verifieer multi-stream `Corked: yes/no` fixtures in unit tests tegen realistische Proton/Wwise/FMOD `pactl list sink-inputs` output.
- Bewaar de Phase 53 `999.2`-scope op backend `_lock`/band-preservatie; eventuele handmatige preamp-UI-override blijft buiten deze backend-fase.

</specifics>

<deferred>
## Deferred Ideas

- Handmatige custom preamp-UI-override in `SettingsTab` (`999.2` UI-gedeelte) — buiten Phase 53 backend-scope.
- Frontend-consolidatie, controller UX, `useVgpOnCancel` en modal-isolatie — blijft in **Phase 54**.

</deferred>

---

*Phase: 53-Backend Silent Breakages & Audio/PipeWire Hardening*
*Context gathered: 2026-12-31*
