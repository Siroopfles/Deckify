---
phase: 33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening
verified: 2026-12-06T12:32:00Z
status: passed
score: 16/16 must-haves verified
covered_files:
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-01-PLAN.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-01-SUMMARY.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-02-PLAN.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-02-SUMMARY.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-03-PLAN.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-03-SUMMARY.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-04-PLAN.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-04-SUMMARY.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-05-PLAN.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-05-SUMMARY.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-06-PLAN.md"
  - ".planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-06-SUMMARY.md"
  - "main.py"
  - "py_modules/contracts/common.py"
  - "py_modules/contracts/playback.py"
  - "py_modules/contracts/settings.py"
  - "py_modules/core/circuit_breaker.py"
  - "py_modules/core/process.py"
  - "py_modules/core/resilience.py"
  - "py_modules/core/settings_rpc.py"
  - "py_modules/core/supervisor.py"
  - "py_modules/domains/audio/engine.py"
  - "py_modules/domains/audio/lifecycle.py"
  - "py_modules/domains/playback/polling.py"
  - "py_modules/features/dock.py"
  - "py_modules/integrations/cdp/client.py"
  - "py_modules/integrations/spotify/client.py"
  - "src/app/modal/DeckifyExpandedModal.tsx"
  - "src/app/qam/QuickAccessMenu.tsx"
  - "src/components/common/PlaybackStatusPill.tsx"
  - "src/contracts/types.ts"
  - "src/core/coalesce.ts"
  - "src/core/pluginRuntime.tsx"
  - "src/core/rpcClient.ts"
  - "src/features/library/AlbumsTab.tsx"
  - "src/features/library/ArtistsTab.tsx"
  - "src/features/library/DiscoveryTab.tsx"
  - "src/features/library/LikedSongsTab.tsx"
  - "src/features/library/PlaylistsTab.tsx"
  - "src/features/library/SearchTab.tsx"
  - "src/features/playback/LyricsTab.tsx"
  - "src/features/playback/NowPlayingTab.tsx"
  - "src/features/settings/SettingsTab.tsx"
  - "src/hooks/usePlaybackClock.ts"
  - "src/index.tsx"
covered_digest: "v4:sha256:e20cdb1cc3b4ef08ea9784fdc47bc451939906469a52519f762e7958f8eb0b11"
behavior_unverified: 0
overrides_applied: 0
---

# Fase 33: Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening — Verificatierapport

**Fase-doel:** Alle externe I/O, daemon-levenscycli en PipeWire/Connect-audiorouting onderbrengen in uniforme foutenveloppen, token-bucket rate limiting, `TaskGroup`-supervisie en deterministische audio-guardrails.
**Geverifieerd:** 2026-12-06T12:32:00Z
**Status:** passed
**Herverificatie:** Nee — initiële verificatie

## Doelbereik

### Waarneembare Waarheden (Roadmap Success Criteria & Plan Must-Haves)

| # | Waarheid | Status | Bewijs |
| --- | --- | --- | --- |
| 1 | Elke publieke RPC op `Plugin` in `main.py` retourneert bij onafgehandelde uitzonderingen `{ ok: False, data: None, error: { code, message, retryable } }` zonder de Decky event loop te laten crashen, met secret-redactie (`RESIL-01`). | ✓ VERIFIED | `py_modules/core/circuit_breaker.py` (`@rpc_safe`, `rpc_envelope`, `redact_secrets`) + `py_modules/contracts/common.py` (`RpcError.retryable`, `RpcEnvelope`) + `@rpc_safe` op publieke RPC's in `main.py`; `tests/unit/test_resilience_phase33.py` slaagt. |
| 2 | `CircuitBreaker` (`spotify_api`, `lrclib`, `steam_cdp`) schakelt `closed -> open -> half_open -> closed` met equal jitter (`0.8..1.2`) en `Retry-After`-ondersteuning (`RESIL-01`, `D-01`). | ✓ VERIFIED | `py_modules/core/circuit_breaker.py` (`CircuitBreaker`, `get_breaker`), gekoppeld in `py_modules/integrations/spotify/client.py` (`spotify_api`, `lrclib`) en `py_modules/integrations/cdp/client.py` (`steam_cdp`). |
| 3 | Contractuitbreidingen (`RpcError.retryable`, `StatusResponse.device_name`, `AudioSettings.auto_pause_on_sink_loss`, `AudioSettings.normalisation_gain_type`) zijn zonder drift gegenereerd naar JSON Schema, TS, Valibot en `SETTINGS_META` (`D-07`, `D-10`, `D-12`). | ✓ VERIFIED | `py scripts/codegen.py --check` slaagt met `0 drifted files`; `tests/unit/test_codegen_contracts.py` en `tests/unit/test_settings_v2_migration.py` slagen. |
| 4 | `TokenBucketScheduler` (`PRIORITY_USER=0`, `PRIORITY_POLL=1`, `PRIORITY_BACKGROUND=2`, 3 gereserveerde user-tokens) geeft gebruikersacties strikt voorrang boven achtergrondverzoeken (`RESIL-02`, `D-03`). | ✓ VERIFIED | `py_modules/integrations/spotify/client.py` (`TokenBucketScheduler`, `_infer_request_priority`); `tests/unit/test_rate_limiter_scheduler.py` slaagt. |
| 5 | Bij actieve `Retry-After` of open `spotify_api`-breaker pauzeert `_poll_playback` / `_poll_api_loop` Web API-polling tot het backoff-venster verloopt terwijl `librespot --onevent` actief blijft (`RESIL-02`, `D-02`). | ✓ VERIFIED | `py_modules/domains/playback/polling.py` (`is_rate_limit_breaker_open()`, `remaining_cooldown_s()`); geverifieerd via `tests/test_spotify.py` en `tests/unit/test_rate_limiter_scheduler.py`. |
| 6 | `TaskSupervisor` (`asyncio.TaskGroup`) met per-taak exception-quarantaine en `terminate_process_tree` (`SIGTERM -> wait -> SIGKILL` op procesgroepen) garandeert deterministische `_unload` en `sleep`/`wake` zonder zombietaken of -processen (`RESIL-04`). | ✓ VERIFIED | `py_modules/core/supervisor.py` (`TaskSupervisor`, `terminate_process_tree`) gekoppeld in `main.py` (`_main`, `_unload`) en `py_modules/core/process.py` (`spawn_deck_subprocess_env`); `tests/unit/test_task_supervisor.py` slaagt. |
| 7 | Non-blocking startup self-heal verwijdert verlopen lock/PID/`.tmp`-bestanden en zet corrupte JSON-bestanden in quarantaine; periodieke watchdogs herstellen met begrensde backoff (`RESIL-05`). | ✓ VERIFIED | `py_modules/core/resilience.py` (`cleanup_stale_runtime_files`, `quarantine_corrupt_json`, `compute_watchdog_backoff`), aangeroepen in `main.py` (`_main`, `_periodic_watchdog`); `tests/test_resilience.py` slaagt. |
| 8 | Snelle D-pad/trigger-bursts voor seek/volume (`220ms` trailing) en `next`/`prev` (`150ms` step-accumulator) werken optimistisch en zonder RPC-stormen (`RESIL-03`, `D-04`, `D-06`). | ✓ VERIFIED | `src/core/coalesce.ts` (`createTrailingCoalescer`, `createStepAccumulator`), `src/hooks/usePlaybackClock.ts` (`220ms`, `lastSeekTime` per tap), `src/app/qam/QuickAccessMenu.tsx`, `src/app/modal/DeckifyExpandedModal.tsx`; `src/core/coalesce.test.ts` & `src/hooks/usePlaybackClock.test.ts` slagen. |
| 9 | Dynamische views (`SearchTab`, `DiscoveryTab`, `LyricsTab`, `PlaylistsTab`, `AlbumsTab`, `ArtistsTab`, `LikedSongsTab`) annuleren lopende verzoeken via `AbortController` en onderdrukken `AbortError` stilzwijgend (`RESIL-03`, `D-05`). | ✓ VERIFIED | Alle 7 tab-bestanden gebruiken `AbortController`, `withAbortSignal` en `isAbortError` + `src/core/rpcClient.ts` (`invokeValidatedWithSignal`). |
| 10 | Bij wegvallen van een actieve BT/HDMI/USB-sink pauzeert Deckify direct (indien `auto_pause_on_sink_loss=True`) en emitteert `"Audio output disconnected — paused"` (`PLAT-05`, `D-07`). | ✓ VERIFIED | `py_modules/features/dock.py` (`_handle_sink_transitions`, `audio_sink_event`) + `src/core/pluginRuntime.tsx` / `src/index.tsx`; `tests/test_dock.py` slaagt. |
| 11 | Bij nieuw/herverbonden audio-sink bindt Deckify in gepauzeerde staat en emitteert `"Audio output connected ({sink_name}) — press Play to resume"` zonder onverwacht auto-resume (`AUDIO-01`, `D-08`). | ✓ VERIFIED | `py_modules/features/dock.py` (`_handle_sink_transitions` met `not self._is_plugin_playing() or paused_on_sink_loss`); `tests/test_dock.py` slaagt. |
| 12 | `pactl subscribe` draait met watchdog-restart en `steamwebhelper`/`Chromium` deny-list wordt strikt afgedwongen (`AUDIO-01`, `D-09`). | ✓ VERIFIED | `py_modules/domains/audio/engine.py` (`_is_denied_ui_stream`, `_is_valid_sink_name`) en `py_modules/features/dock.py` (`_monitor_loop` met begrensde backoff); `tests/test_device_and_engine.py` slaagt. |
| 13 | `librespot` start met `--normalisation-gain-type` uit `SettingsV2` (`"track"` standaard) en `start_new_session=True`; 10-band EQ en crossfade gebruiken `SettingsV2` zonder PipeWire quantum-latentie (`AUDIO-02`, `D-12`). | ✓ VERIFIED | `py_modules/domains/audio/lifecycle.py` (regels 328-360); `tests/test_equalizer.py` en `tests/test_crossfade.py` slagen. |
| 14 | `PlaybackStatusPill` toont `"Reconnecting…"` (`#FFD54F`) bij open breaker / `Retry-After` zonder toast-spam; `toaster.toast` vuurt uitsluitend bij expliciete gebruikersacties met `{ ok: false }` (`RESIL-01`, `D-01`). | ✓ VERIFIED | `src/components/common/PlaybackStatusPill.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/app/modal/DeckifyExpandedModal.tsx`; `src/components/common/PlaybackStatusPill.test.tsx` slaagt. |
| 15 | Bij externe Spotify Connect-overname (`device_scope === "remote"`) tonen QAM en `NowPlayingTab` passief `"Playing on {device_name}"` en een `"Switch to Deck"`-CTA terwijl Play/Pause/Seek remote blijven bedienen (`AUDIO-03`, `D-10`, `D-11`). | ✓ VERIFIED | `py_modules/core/settings_rpc.py` (`device_name`), `src/app/qam/QuickAccessMenu.tsx`, `src/features/playback/NowPlayingTab.tsx`, `src/components/common/PlaybackStatusPill.tsx`; `tests/test_connect_hub.py` en `src/components/tabs/NowPlayingTab.test.tsx` slagen. |
| 16 | `SettingsTab` ontsluit `auto_pause_on_sink_loss` en `normalisation_gain_type` via `SETTINGS_META` met fout-terugrol (`PLAT-05`, `D-07`, `D-12`). | ✓ VERIFIED | `src/features/settings/SettingsTab.tsx` (regels 1508-1520, 1763-1772); `src/components/tabs/SettingsTab.test.tsx` slaagt. |

**Score:** 16/16 waarheden geverifieerd (0 aanwezig-maar-onbewezen gedrag)

### Vereiste Artifacten

| Artifact | Verwacht | Status | Details |
| --- | --- | --- | --- |
| `py_modules/core/circuit_breaker.py` | `CircuitBreaker`, `rpc_safe`, `rpc_envelope`, `redact_secrets`, `get_breaker` | ✓ VERIFIED | 244 regels, pure stdlib, 3 singleton-breakers (`spotify_api`, `lrclib`, `steam_cdp`), volledig gekoppeld. |
| `py_modules/core/supervisor.py` | `TaskSupervisor`, `terminate_process_tree` | ✓ VERIFIED | 262 regels, `asyncio.TaskGroup` + `os.killpg` met `getpgid(pid) == pid`-guard, gekoppeld in `main.py`. |
| `py_modules/core/resilience.py` | `cleanup_stale_runtime_files`, `quarantine_corrupt_json`, `compute_watchdog_backoff` | ✓ VERIFIED | Aanwezig, gekoppeld in `main.py` `_main` en `_periodic_watchdog`, getest in `tests/test_resilience.py`. |
| `py_modules/integrations/spotify/client.py` | `TokenBucketScheduler`, `PRIORITY_USER/POLL/BACKGROUND`, `spotify_api`/`lrclib` breakers | ✓ VERIFIED | Volledig geïmplementeerd en gekoppeld; getest in `tests/unit/test_rate_limiter_scheduler.py` & `tests/test_spotify.py`. |
| `py_modules/domains/playback/polling.py` | Breaker/Retry-After pauze in `_poll_playback` en `_poll_api_loop` | ✓ VERIFIED | Pauzeert Web API-polling bij open breaker, houdt `--onevent` actief. |
| `py_modules/features/dock.py` | Sink-loss auto-pause, gepauzeerde reconnect-binding, `audio_sink_event`, watchdog | ✓ VERIFIED | `_handle_sink_transitions` vóór `dock_auto_switch_enabled` early-return; `tests/test_dock.py` slaagt. |
| `py_modules/domains/audio/engine.py` | `_is_denied_ui_stream`, `_is_valid_sink_name` | ✓ VERIFIED | Deny-list (`steamwebhelper`, `chromium`) vóór allowlist-matching; `tests/test_device_and_engine.py` slaagt. |
| `py_modules/domains/audio/lifecycle.py` | `normalisation_gain_type` (`"track"` standaard) & `start_new_session=True` | ✓ VERIFIED | Regels 328-360 geverifieerd; `tests/test_equalizer.py` slaagt. |
| `src/core/coalesce.ts` | `createTrailingCoalescer`, `createStepAccumulator`, `isAbortError`, `withAbortSignal` | ✓ VERIFIED | 136 regels, gekoppeld in `QuickAccessMenu`, `DeckifyExpandedModal`, `usePlaybackClock`, 7 tabs; 8 tests in `coalesce.test.ts` slagen. |
| `src/components/common/PlaybackStatusPill.tsx` | `"Reconnecting…"` (`#FFD54F`) & `"Playing on {deviceName}"` | ✓ VERIFIED | Gekoppeld en getest in `PlaybackStatusPill.test.tsx`. |

### Key-Link Verificatie

| Van | Naar | Via | Status | Details |
| --- | --- | --- | --- | --- |
| `py_modules/contracts/*.py` | `src/contracts/validators.ts` | `scripts/codegen.py --check` | ✓ WIRED | 0 drifted files. |
| `py_modules/integrations/cdp/client.py` | `py_modules/core/circuit_breaker.py` | `get_breaker("steam_cdp")` | ✓ WIRED | Regel 105 in `cdp/client.py`. |
| `py_modules/integrations/spotify/client.py` | `py_modules/core/circuit_breaker.py` | `get_breaker("spotify_api")` & `get_breaker("lrclib")` | ✓ WIRED | Regels 218 & 688 in `spotify/client.py`. |
| `py_modules/domains/playback/polling.py` | `py_modules/integrations/spotify/client.py` | `is_rate_limit_breaker_open()` | ✓ WIRED | Regels 50 & 538 in `polling.py`. |
| `main.py` | `py_modules/core/supervisor.py` & `circuit_breaker.py` | `TaskSupervisor` & `@rpc_safe` | ✓ WIRED | `TaskSupervisor` in `_main`/`_unload`; `@rpc_safe` op alle publieke RPC-methoden. |
| `src/core/pluginRuntime.tsx` & `src/index.tsx` | `py_modules/features/dock.py` | `addEventListener("audio_sink_event")` | ✓ WIRED | Deduplicatie (`2000ms`) + `toaster.toast` in `pluginRuntime.tsx`. |

### Vereistendekking (REQUIREMENTS.md)

| Vereiste | Bronplan(nen) | Beschrijving | Status | Bewijs |
| --- | --- | --- | --- | --- |
| `RESIL-01` | 33-01, 33-03, 33-06 | Uniforme `{ ok, data, error: { code, message, retryable } }` RPC-enveloppen, jittered backoff & 3-domein circuit breakers | ✓ SATISFIED | `circuit_breaker.py`, `@rpc_safe` in `main.py`, `PlaybackStatusPill.tsx`, `test_resilience_phase33.py` |
| `RESIL-02` | 33-03 | Token-bucket priority-queue scheduler met `Retry-After` en `--onevent` push-behoud | ✓ SATISFIED | `TokenBucketScheduler` in `spotify/client.py`, pauze in `polling.py`, `test_rate_limiter_scheduler.py` |
| `RESIL-03` | 33-05, 33-06 | Frontend D-pad/trigger coalescing (`220ms`/`150ms`) & `AbortController` in dynamische views | ✓ SATISFIED | `coalesce.ts`, `usePlaybackClock.ts`, `QuickAccessMenu.tsx`, 7 tabs, `coalesce.test.ts` |
| `RESIL-04` | 33-02, 33-03 | `asyncio.TaskGroup`-supervisie (`TaskSupervisor`) & zombie-vrije procesgroep-teardown | ✓ SATISFIED | `supervisor.py`, `process.py`, `_main`/`_unload` in `main.py`, `test_task_supervisor.py` |
| `RESIL-05` | 33-02, 33-03 | Non-blocking startup self-heal & periodieke watchdogs met begrensde backoff | ✓ SATISFIED | `resilience.py`, `_main` & `_periodic_watchdog` in `main.py`, `test_resilience.py` |
| `AUDIO-01` | 33-04 | `pactl subscribe` hot-plug met watchdog & strikte `steamwebhelper`/`Chromium` deny-list | ✓ SATISFIED | `dock.py`, `engine.py`, `test_dock.py`, `test_device_and_engine.py` |
| `AUDIO-02` | 33-04 | `librespot` ReplayGain (`"track"`), 10-band EQ & crossfade zonder PipeWire quantum-latentie | ✓ SATISFIED | `lifecycle.py`, `settings.py`, `test_equalizer.py`, `test_crossfade.py` |
| `AUDIO-03` | 33-06 | Passieve Spotify Connect handoff (`"Playing on {device}"`) & expliciete `"Switch to Deck"`-CTA | ✓ SATISFIED | `settings_rpc.py`, `PlaybackStatusPill.tsx`, `QuickAccessMenu.tsx`, `NowPlayingTab.tsx`, `test_connect_hub.py` |
| `PLAT-05` | 33-04, 33-06 | Auto-pause bij sink-loss (`auto_pause_on_sink_loss=True`) & herstelmeldingen | ✓ SATISFIED | `dock.py`, `settings.py`, `SettingsTab.tsx`, `pluginRuntime.tsx`, `test_dock.py` |

Geen verweesde vereisten gevonden (alle 9 ID's uit `REQUIREMENTS.md` voor Fase 33 zijn afgedekt door de plannen 33-01 t/m 33-06).

### Gedragsmatige Controles (Behavioral Spot-Checks)

| Controle | Commando | Resultaat | Status |
| --- | --- | --- | --- |
| Contract codegen drift check | `py scripts/codegen.py --check` | `Contract check passed (0 drifted files).` (exit 0) | ✓ PASS |
| Volledige Python testsuite | `py -m unittest discover -s tests -p "test_*.py"` | `Ran 925 tests in 100.361s — OK` (exit 0) | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` (`tsc --noEmit`) | Exit 0, geen typefouten | ✓ PASS |
| Volledige Vitest testsuite | `pnpm test` (`vitest run`) | `Test Files 40 passed (40), Tests 507 passed (507)` (exit 0) | ✓ PASS |
| ESLint controle | `pnpm run lint` (`eslint src/`) | Exit 0 (`0 errors`) | ✓ PASS |

### Anti-Patroon Scan

| Bestand | Patroon | Ernst | Impact |
| --- | --- | --- | --- |
| Alle gewijzigde `.tsx`-bestanden | `flow-children="row"` | — | 0 treffers |
| Alle gewijzigde `.py`-bestanden | `TBD`, `FIXME`, `XXX`, `shell=True` | — | 0 treffers |

### Samenvatting

Alle 4 succescriteria uit `ROADMAP.md`, alle 9 vereisten (`RESIL-01`–`RESIL-05`, `AUDIO-01`–`AUDIO-03`, `PLAT-05`), alle 16 plan-`must_haves` en alle gebruikersbeslissingen (`D-01`–`D-12`) uit `33-CONTEXT.md` zijn aantoonbaar geïmplementeerd, gekoppeld en geverifieerd in de codebase zonder regressies.

---

_Geverifieerd: 2026-12-06T12:32:00Z_
_Verifier: de agent (gsd-verifier)_
