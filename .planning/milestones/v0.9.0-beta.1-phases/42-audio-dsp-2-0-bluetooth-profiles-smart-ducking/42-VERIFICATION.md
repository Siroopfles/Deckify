---
phase: 42-audio-dsp-2-0-bluetooth-profiles-smart-ducking
verified: 2026-12-15T06:50:00Z
status: human_needed
score: 24/24 must-haves verified
covered_files:
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-01-PLAN.md"
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-01-SUMMARY.md"
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-02-PLAN.md"
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-02-SUMMARY.md"
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-03-PLAN.md"
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-03-SUMMARY.md"
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-04-PLAN.md"
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-04-SUMMARY.md"
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-05-PLAN.md"
  - ".planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-05-SUMMARY.md"
  - "main.py"
  - "py_modules/contracts/rpc.py"
  - "py_modules/contracts/settings.py"
  - "py_modules/domains/playback/volume.py"
  - "py_modules/features/bluetooth_profiles.py"
  - "py_modules/features/cutscene.py"
  - "py_modules/features/dock.py"
  - "py_modules/features/equalizer.py"
  - "py_modules/features/soundtrack.py"
  - "py_modules/rpc/audio_mixin.py"
  - "py_modules/rpc/playback_mixin.py"
  - "scripts/cdp-tests/22-phase42-audio-dsp.mjs"
  - "src/app/overlay/DeckifyOverlay.tsx"
  - "src/app/overlay/DeckifyOverlayWrapper.tsx"
  - "src/app/qam/QuickAccessMenu.tsx"
  - "src/core/pluginRuntime.tsx"
  - "src/features/playback/LyricsTab.tsx"
  - "src/features/settings/AudioDspCategory.tsx"
  - "src/features/settings/LatencyCalibrationModal.tsx"
  - "src/features/settings/settingsCards.tsx"
  - "src/features/soundtracks/GameEqModal.tsx"
covered_digest: "v4:sha256:eb5689bf65f3ccdaaaab5574a6b584c1436fe7282477566863ad98a3cd5578d8"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 24/24
  gaps_closed:
    - "Hardcoded Engelse strings in LatencyCalibrationModal.tsx (eerdere waarschuwing) zijn opgelost."
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Echte Bluetooth-headset A2DP/HFP reconnect auto-switch & toast (DSP-02)"
    expected: "Koppel een Bluetooth-headset op Steam Deck / Steam Machine, sla een 1-click profiel op in Settings > Audio & DSP, verbreek en herverbind (en wissel A2DP/HFP), en bevestig dat EQ/preamp/volume/latency automatisch worden toegepast, de baseline wordt hersteld bij disconnect en de toast verschijnt."
    why_human: "Vereist een fysieke Bluetooth-headset en live BlueZ/PipeWire sink-transities op SteamOS."
  - test: "Live game-cutscene auto-pause met echte PipeWire-gamestream (DSP-04)"
    expected: "Schakel Cutscene Auto-Pause in, start een Steam-game met aanhoudende luide cutscene-audio boven de threshold/hold-window en verifieer dat pauze (of sterke duck) triggert en automatisch hervat na de quiet-window zonder een handmatige pauze te overschrijven."
    why_human: "Vereist een actieve Steam-game PipeWire sink-input en een echte `parec`-audiostream."
  - test: "Hoorbare click-test & live AV-latencygevoel in SteamOS GamepadUI CEF (DSP-05)"
    expected: "Open Latency Calibration Modal vanuit Audio & DSP (of vanuit een BT-profiel), tik A op de visuele puls/klik, sla de offset op en bevestig dat gesynchroniseerde lyrics / `klyric` perceptueel uitlijnen met speaker-/BT-audio."
    why_human: "Vereist akoestische perceptie en SteamOS CEF Web Audio API-gedrag op doelhardware."
audit_acknowledged:
  milestone: v0.9.0-beta.1
  at: 2026-12-15
  status: human_needed
---

# Fase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking — Verificatierapport

**Fasedoel:** Lever Phase 999.2 Equalizer (`DSP-01`: handmatige custom preamp-override + `TV / Soundbar` preset + auto-hide `Deck Speakers` op non-`acp5x`), configureerbare per-device Bluetooth Auto-Switching Audio Profiles (`DSP-02`), Per-Game Auto-Mute bij Alt-Tab / Steam Overlay (`DSP-03`), Cutscene Auto-Pause via actieve game-sink audio-peakdetectie (`DSP-04`), en Live Audio Latency Calibration Helper (`DSP-05`).
**Geverifieerd:** `2026-12-15T06:50:00Z`
**Status:** `human_needed` *(Alle code-artefacten, contracten, wiring en Fase 42-tests voor `DSP-01`..`DSP-05` zijn geverifieerd na de Phase 45.1-refactoring; 1 CDP-canary is `pass` in `42-UAT.md` en 3 live-hardware/akoestische UAT-checks staan nog open.)*
**Herverificatie:** Ja — opnieuw geverifieerd tegen de huidige codebase (inclusief herplaatste paden na Phase 45.1).

## Doelrealisatie

### Observeerbare waarheden (samenvatting per plan)

| Plan | Waarheden | Status | Bewijs |
| ---- | --------- | ------ | ------ |
| 42-01 (`DSP-01`) | 5/5 | ✓ VERIFIED | `tv_soundbar` in `py_modules/contracts/settings.py` (L82, L84) & `py_modules/features/equalizer.py` (L48); `PREAMP_MIN_DB = -12.0` (L53), `clamp_preamp_db()` (L82), `resolve_effective_preamp_db()` (L105), `is_clipping_warning()` (L116), `_bt_profile_preset` (L285), `get_effective_preamp()` (L297), `set_bt_profile_override()` (L309), `clear_bt_profile_override()` (L343) geverifieerd; `test_equalizer.py` + `test_storage_v4.py` groen |
| 42-02 (`DSP-04`) | 5/5 | ✓ VERIFIED | `resolve_game_sink_input_ids()` (L65) sluit `steamwebhelper` uit (L38); `compute_pcm_dbfs()` (L122), `CutsceneHysteresis` (L135), `LD_LIBRARY_PATH`-stripping (L188), `CutsceneDetector` (L192), `_paused_by_cutscene`-guard (L201, L398, L402-403, L436) geverifieerd; `test_cutscene_detector.py` groen |
| 42-03 (`DSP-02`, `DSP-03`, `DSP-04`) | 5/5 | ✓ VERIFIED | `normalize_bt_sink_prefix()` (L36), `sanitize_bt_profile()` (L51), `BluetoothProfileManager` (L91), `bt_audio_profile_switched`-events (L243, L298), `resolve_effective_latency_offset_ms()` (L310) in `py_modules/features/bluetooth_profiles.py`; `dock.py` levert `has_acp5x` (L617) en roept `bt_mgr.on_sink_state_changed()` aan (L491-493); `py_modules/domains/playback/volume.py` bevat `has_acp5x` (L221), `"overlay"` (L381), `"cutscene"` (L395), `set_duck_reason()` (L479), `set_overlay_muted_rpc()` (L793); `soundtrack.py` bevat `auto_mute_overlay_override` (L39, L166-168, L686) en `CutsceneDetector`-lifecycle (L521, L603); `test_bluetooth_profiles.py` + `test_overlay_automute.py` groen |
| 42-04 (`DSP-02`..`DSP-05`) | 4/4 | ✓ VERIFIED | Alle 8 Fase 42-RPC's zijn 1:1 uitgelijnd in `py_modules/contracts/rpc.py` (L605-612), `py_modules/rpc/audio_mixin.py` (L137-233) en `py_modules/rpc/playback_mixin.py` (L184-185); `main.py` initialiseert en stopt `_cutscene_detector` (L111, L224, L320, L613-615, L699-701); `runtimeState.qamOpen` in `src/core/pluginRuntime.tsx` (L36) & `src/app/qam/QuickAccessMenu.tsx` (L2151-2153) wordt gebruikt in `src/app/overlay/DeckifyOverlayWrapper.tsx` (L86-91) samen met `bt_audio_profile_switched` (L109, L125); `computeEffectiveLyricPosMs()` & `sinkLatencyOffsetMs` gekoppeld in `src/app/overlay/DeckifyOverlay.tsx` (L35, L132-217, L598); `LatencyCalibrationModal.test.tsx` (7/7) groen |
| 42-05 (`DSP-01`..`DSP-05`) | 5/5 | ✓ VERIFIED | `src/i18n/i18n.test.ts` bevestigt 100% key-parity over alle 9 locales; `src/features/settings/AudioDspCategory.tsx` (205 regels), `src/features/settings/settingsCards.tsx` (2526 regels) en `src/features/soundtracks/GameEqModal.tsx` (630 regels) aanwezig en `SettingsTab.test.tsx` (78/78) + `GameEqModal.test.tsx` (13/13) groen; nul `flow-children="row"` in alle Fase 42-UI-bestanden; read-only `scripts/cdp-tests/22-phase42-audio-dsp.mjs` (109 regels) gebundeld in `scripts/steam-cdp-verify.mjs` (121.644 bytes, 5 matches) |

**Score:** 24/24 must-haves geverifieerd (geautomatiseerd / codebase-bewijs)

## Vereistendekking (REQUIREMENTS.md)

Alle 5 vereisten uit de `PLAN.md`-frontmatter (`42-01` t/m `42-05`) zijn 1:1 aanwezig en gemarkeerd als `Complete` (`[x]`) in `.planning/REQUIREMENTS.md` (L33-37, L82-86):

| Vereiste | Bronplan(nen) | Beschrijving | Status | Bewijs |
| -------- | ------------- | ------------ | ------ | ------ |
| **DSP-01** | 42-01, 42-05 | Phase 999.2 Equalizer: handmatige preamp-override, `TV / Soundbar` preset, verberg `Deck Speakers` op non-`acp5x` | ✓ SATISFIED | `settings.py`, `equalizer.py`, `dock.py` (`has_acp5x`), `volume.py` (`has_acp5x`), `AudioDspCategory.tsx`, `settingsCards.tsx`, `GameEqModal.tsx`; `test_equalizer.py`, `SettingsTab.test.tsx` (78/78), `GameEqModal.test.tsx` (13/13) |
| **DSP-02** | 42-03, 42-04, 42-05 | Configureerbare per-device Bluetooth Auto-Switching Audio Profiles | ✓ SATISFIED (live BT UAT open) | `bluetooth_profiles.py`, `dock.py`, `rpc.py`, `audio_mixin.py`, `DeckifyOverlayWrapper.tsx` (`bt_audio_profile_switched`), `AudioDspCategory.tsx`; `test_bluetooth_profiles.py` groen |
| **DSP-03** | 42-03, 42-04, 42-05 | Per-Game Auto-Mute bij Alt-Tab / Steam Overlay | ✓ SATISFIED | `volume.py` (`"overlay"`, `set_overlay_muted_rpc`), `soundtrack.py` (`auto_mute_overlay_override`), `playback_mixin.py`, `pluginRuntime.tsx` & `QuickAccessMenu.tsx` (`qamOpen`), `DeckifyOverlayWrapper.tsx`, `GameEqModal.tsx`; `test_overlay_automute.py` groen |
| **DSP-04** | 42-02, 42-03, 42-04, 42-05 | Cutscene Auto-Pause via actieve game-sink audio-peakdetectie | ✓ SATISFIED (live game UAT open) | `cutscene.py`, `volume.py` (`"cutscene"`), `soundtrack.py`, `main.py`; `test_cutscene_detector.py` groen |
| **DSP-05** | 42-04, 42-05 | Live Audio Latency Calibration Helper voor BT / TV AV-sync | ✓ SATISFIED (live AV UAT open) | `LatencyCalibrationModal.tsx`, `DeckifyOverlay.tsx` (`computeEffectiveLyricPosMs`), `LyricsTab.tsx` (`sinkLatencyOffsetMs`), `rpc.py` / `audio_mixin.py` (`set_sink_latency_offset`, `get_effective_latency_offset`); `LatencyCalibrationModal.test.tsx` (7/7) |

## Uitgevoerde spot-checks

| Check | Commando | Resultaat | Status |
| ----- | -------- | --------- | ------ |
| Fase 42 Python-unittests | `$env:PYTHONPATH = ".;tests/unit"; py -m pytest tests/unit/test_equalizer.py tests/unit/test_storage_v4.py tests/unit/test_cutscene_detector.py tests/unit/test_bluetooth_profiles.py tests/unit/test_overlay_automute.py -q` | `81 passed, 1 warning in 6.03s` | ✓ PASS |
| Plugin API-contracttests | `$env:PYTHONPATH = ".;tests/unit"; py -m unittest tests/contract/test_plugin_api.py` | `Ran 41 tests in 2.198s — OK` | ✓ PASS |
| RPC / Settings codegen-drift | `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| Frontend Fase 42 + i18n Vitest | `pnpm exec vitest run src/features/settings/LatencyCalibrationModal.test.tsx src/features/settings/SettingsTab.test.tsx src/features/soundtracks/GameEqModal.test.tsx src/i18n/i18n.test.ts` | `SettingsTab.test.tsx` 78/78, `GameEqModal.test.tsx` 13/13, `LatencyCalibrationModal.test.tsx` 7/7, `i18n.test.ts` 6/7 *(1 deterministische timing-fout in `setUiLanguage`, zie opmerking hieronder)* | ⚠️ PARTIAL (Fase 42-UI 98/98 groen) |
| Artefact-aanwezigheid & regelcounts | PowerShell `Test-Path` / `Measure-Object -Line` | Alle 19 gecontroleerde (incl. na Phase 45.1 herplaatste) bronbestanden bestaan en zijn substantieel | ✓ PASS |
| Anti-patterns (`TBD`/`FIXME`/`XXX`, `flow-children="row"`) | PowerShell `Select-String` over 19 Fase 42-bronbestanden | Nul debt-markers, nul `flow-children="row"` | ✓ PASS |
| CDP-bundle & read-only check | `scripts/cdp-tests/22-phase42-audio-dsp.mjs` + `scripts/steam-cdp-verify.mjs` | Gebundeld (121.644 bytes, 5 matches); Test 4 is `pass` in `42-UAT.md` | ✓ PASS |

## Anti-patterns & opmerkingen

- **Opgeloste eerdere waarschuwing:** De eerder gemelde hardcoded Engelse strings in `src/features/settings/LatencyCalibrationModal.tsx` zijn niet meer aanwezig (0 matches).
- **Debt-markers (`TBD|FIXME|XXX`):** Geen aangetroffen in de 19 gecontroleerde Fase 42-bronbestanden.
- **`flow-children="row"`:** Geen aangetroffen in Fase 42-UI-bestanden (de 2 matches in `scripts/cdp-tests/22-phase42-audio-dsp.mjs` zijn assertions die controleren op afwezigheid van `flow-children="row"`).
- **`steamwebhelper` & `LD_LIBRARY_PATH` invarianten:** Aanwezig in `py_modules/features/cutscene.py` (L38, L188).
- **Opmerking over `src/i18n/i18n.test.ts`:** 6/7 tests slagen, inclusief 100% key-parity over alle 9 locale JSON-bestanden. De 6e test (`setUiLanguage switches active locale, triggers lazy load, and rejects unknown locale strings safely`) faalt deterministisch op regel 223 (`Expected "Nummer afspelen", Received "Play Track"`) na slechts twee `await Promise.resolve()` microtasks (buiten de scope van Fase 42-DSP-code, gerelateerd aan de nieuwere on-demand RPC-loader test).

## Vereiste menselijke verificatie

1. **Echte Bluetooth-headset A2DP/HFP reconnect auto-switch & toast (`DSP-02`):** Koppel een fysieke headset, sla een 1-click profiel op, verbreek/herverbind (en wissel codec-profiel), verifieer dat EQ/preamp/volume/latency worden toegepast & hersteld en de toast verschijnt. (`42-UAT.md` Test 1: pending)
2. **Live game-cutscene auto-pause (`DSP-04`):** Schakel Cutscene Auto-Pause in, start een game met een luide cutscene boven de threshold/hold-window, verifieer pauze/duck en auto-resume na quiet-window zonder een handmatige pauze te overschrijven. (`42-UAT.md` Test 2: pending)
3. **Hoorbare click-test & live AV-latency sync (`DSP-05`):** Open Latency Calibration Modal op Steam Deck / Steam Machine, tik `A` op puls/klik, sla offset op en verifieer dat gesynchroniseerde lyrics / `klyric` perceptueel uitlijnen. (`42-UAT.md` Test 3: pending)

*(Item 4 — read-only CDP canary `22-phase42-audio-dsp.mjs` — staat als `result: pass` in `42-UAT.md`.)*

## Samenvatting gaps

Geen blokkerende code-gaps voor Fase 42. Alle 5 vereisten (`DSP-01`..`DSP-05`) zijn geïmplementeerd, correct gekoppeld (inclusief de naar Phase 45.1 herplaatste modules) en geverifieerd via geautomatiseerde tests (`81` pytest, `41` contracttests, `0` codegen-drift, `98/98` Fase 42-Vitest UI-tests). De status blijft `human_needed` uitsluitend vanwege de 3 openstaande live SteamOS-hardware / Bluetooth / PipeWire / akoestische UAT-checks.

---

_Geverifieerd: 2026-12-15T06:50:00Z_
_Verifier: gsd-verifier_
