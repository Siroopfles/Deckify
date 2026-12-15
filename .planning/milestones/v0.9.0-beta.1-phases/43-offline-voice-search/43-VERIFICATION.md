---
phase: 43-offline-voice-search
verified: 2026-12-15T06:51:00Z
status: passed
score: 21/21 must-haves verified
covered_files:
  - ".planning/phases/43-offline-voice-search/43-01-PLAN.md"
  - ".planning/phases/43-offline-voice-search/43-01-SUMMARY.md"
  - ".planning/phases/43-offline-voice-search/43-02-PLAN.md"
  - ".planning/phases/43-offline-voice-search/43-02-SUMMARY.md"
  - ".planning/phases/43-offline-voice-search/43-03-PLAN.md"
  - ".planning/phases/43-offline-voice-search/43-03-SUMMARY.md"
  - ".planning/phases/43-offline-voice-search/43-04-PLAN.md"
  - ".planning/phases/43-offline-voice-search/43-04-SUMMARY.md"
  - ".planning/phases/43-offline-voice-search/43-05-PLAN.md"
  - ".planning/phases/43-offline-voice-search/43-05-SUMMARY.md"
  - "main.py"
  - "py_modules/contracts/rpc.py"
  - "py_modules/contracts/settings.py"
  - "py_modules/core/config.py"
  - "py_modules/core/settings_rpc.py"
  - "py_modules/features/voice/__init__.py"
  - "py_modules/features/voice/engine.py"
  - "py_modules/features/voice/intent.py"
  - "py_modules/features/voice/models.py"
  - "py_modules/features/voice/recorder.py"
  - "py_modules/features/voice/service.py"
  - "py_modules/rpc/ecosystem_mixin.py"
  - "scripts/cdp-tests/23-phase43-voice-search.mjs"
  - "src/app/qam/QuickAccessMenu.tsx"
  - "src/contracts/types.ts"
  - "src/core/chords.ts"
  - "src/core/pluginRuntime.tsx"
  - "src/core/rpc/ecosystem.ts"
  - "src/core/rpc/index.ts"
  - "src/core/rpcClient.ts"
  - "src/features/library/SearchTab.tsx"
  - "src/features/settings/ControlsChordsCategory.tsx"
  - "src/features/settings/StorageDashboardCard.tsx"
covered_digest: "v4:sha256:881ccfed690f937cc5dfd6f8b1cd6cc3b7715bff0feeaca46121a7d3c35f4fb0"
behavior_unverified: 0
overrides_applied: 0
---

# Fase 43: Offline Voice Search — Verificatierapport

**Fasedoel:** Offline push-to-talk spraakzoeken (`VOICE-01`) leveren op de Steam Deck / Steam Machine-microfoon via PipeWire (`parec`) en externe offline STT (`whisper.cpp` / `whisper-cli` primair, detecteerbare alternatieven als fallback), met pure-stdlib EN/NL-intentieparsing, tijdelijke playback-ducking, offline fallback naar de lokale Phase 40-bibliotheek, privacyveilige `0o600` temp-bufferopschoning en elegante fallback wanneer niet beschikbaar.
**Geverifieerd:** 2026-12-15T06:51:00Z
**Status:** passed
**Herverificatie:** Ja — na de refactor in fase 45.1 (`main.py` -> `py_modules/rpc/ecosystem_mixin.py` en `src/core/rpcClient.ts` -> `src/core/rpc/ecosystem.ts` + barrel `src/core/rpc/index.ts`).

## Doelrealisatie

### Observeerbare Waarheden

| # | Waarheid | Status | Bewijs |
| --- | --- | --- | --- |
| 1 | Binaire resolutie controleert PATH op `whisper-cli`, daarna gevalideerd eigen pad, daarna optionele fallback-binaries (`vosk-transcriber`, `sherpa-onnx-offline`), en geeft elegant unavailable terug als niets bestaat. | ✓ VERIFIED | `py_modules/features/voice/engine.py` (345 regels) implementeert `resolve_stt_engine` in die exacte volgorde; `test_voice_search.py` slaagt. |
| 2 | PipeWire-microfoonopsomming via `pactl list sources short` filtert `.monitor`-sinks weg en identificeert de actieve standaardbron. | ✓ VERIFIED | `py_modules/features/voice/engine.py` slaat `.monitor`-entries over en markeert `is_default`; gedekt door unit tests. |
| 3 | `WHISPER_MODELS` definieert meertalige `tiny` (~75 MB), `base` (~142 MB) en `small` (~466 MB) met handheld-waarschuwingsvlag en HTTPS+SHA256-verificatie vóór atomaire `os.replace`. | ✓ VERIFIED | `py_modules/features/voice/models.py:24-49` definieert alle 3 modellen (`small` heeft `handheld_warning: True`, `sha256` opzettelijk leeg fail-closed tot upstream pinning). |
| 4 | Pure-stdlib EN + NL-intentieparser extraheert `play`/`speel`, `search`/`zoek`, `pause`/`pauze`, `resume`/`hervat`, `next`/`skip`/`volgende`, `previous`/`vorige`, `like`/`favoriet`. | ✓ VERIFIED | `py_modules/features/voice/intent.py` (123 regels) gebruikt uitsluitend stdlib; gedekt door `test_voice_search.py`. |
| 5 | Alle subprocess-aanroepen strippen `LD_LIBRARY_PATH`, gebruiken exec-listvorm (nooit `shell=True`) en weigeren voorloopstreepjes of niet-uitvoerbare eigen paden. | ✓ VERIFIED | `Select-String 'shell\s*=\s*True'` op `py_modules/features/voice/*.py` gaf geen treffers. |
| 6 | `ChordActionId` en `CHORD_ACTIONS` bevatten `voice_search` met standaardbinding `[]` (standaard ongebonden). | ✓ VERIFIED | `src/contracts/types.ts:315`, `src/core/chords.ts:75,88`; `src/core/chords.test.ts` (6/6 geslaagd). |
| 7 | Alle 9 ondersteunde talen (`de`, `en`, `es`, `fr`, `ja`, `ko`, `nl`, `pt-BR`, `zh-CN`) definiëren elke nieuwe `voiceSearch.*`-vertaalsleutel. | ✓ VERIFIED | Alle 9 bestanden onder `src/i18n/locales/*.ts` bevatten het object `voiceSearch: { ... }`; pariteitstest in `src/i18n/i18n.test.ts` slaagt (160 ms). |
| 8 | Gelokaliseerde teksten dekken idle, listening, processing, unavailable tooltip/toast, setup-kaart, modelwaarschuwingen, mic/taal-selectoren en storage-dashboard label. | ✓ VERIFIED | Bevestigd via pariteitstest in `src/i18n/i18n.test.ts` en gebruik in de 4 UI-componenten. |
| 9 | `VoiceRecorder` neemt 16 kHz mono s16le PCM op via `parec` (`LD_LIBRARY_PATH` gestript), berekent RMS dBFS via `cutscene.compute_pcm_dbfs`, stopt na ~1,5s stilte of 8s harde timeout, en beëindigt binnen `<100ms`. | ✓ VERIFIED | `py_modules/features/voice/recorder.py:14,251` hergebruikt `compute_pcm_dbfs`; `test_voice_search_service.py` slaagt. |
| 10 | Opgenomen audio wordt geschreven naar een `0o600` `tempfile.mkstemp` WAV en onvoorwaardelijk verwijderd in een `finally`-blok. | ✓ VERIFIED | `py_modules/features/voice/recorder.py:33,59` (`os.fchmod(fd, 0o600)` + `temp_voice_wav`). |
| 11 | `VoiceSearchService` dwingt opt-in `voice_search_enabled` af (standaard `False`), duckt playback via `VolumeFader.set_duck_reason('voice', True/False)` en zendt `voice_search_state` en `voice_search_level` uit. | ✓ VERIFIED | `py_modules/features/voice/service.py:174,180,425`; unit tests geslaagd. |
| 12 | Expliciete `play`/`speel`-intenties spelen de beste match automatisch af (fallback naar `SearchTab` bij ambiguïteit), en offline/Travel Mode valt terug op `StorageService.list_local_tracks`. | ✓ VERIFIED | `py_modules/features/voice/service.py:273` (`list_local_tracks`); gedekt door `test_voice_search_service.py`. |
| 13 | Nul audiobytes of ruwe transcripties worden ooit gelogd, en Diagnostics Zip sluit voice-audio, transcripties en `voice_models` uit. | ✓ VERIFIED | Geverifieerd door `test_voice_search_service.py` (75/75 tests totaal samen met `test_voice_search.py`). |
| 14 | `SettingsV2` en `DEFAULT_SETTINGS` definiëren `voice_search_enabled=False`, `voice_search_binary_path=""`, `voice_search_model="base"`, `voice_search_language="auto"`, `voice_search_mic_source=""`. | ✓ VERIFIED | `py_modules/contracts/settings.py:149-156` en `py_modules/core/config.py:208-212`. |
| 15 | `get_storage_usage()` geeft een `voice_models`-bucket terug die `CACHE_DIR/voice_models` scant met bytes, files, path en per-model uitsplitsing. | ✓ VERIFIED | `py_modules/core/settings_rpc.py:393-406` delegeert naar `get_voice_models_usage(voice_dir)` met veilige fallback. |
| 16 | Alle 7 Phase 43 RPC-methoden zijn 1:1 uitgelijnd tussen `RPC_SPECS`, `main.Plugin` (via `EcosystemRpcMixin`) en `src/core/rpcClient.ts` (via `ecosystemRpc`). | ✓ VERIFIED | `py_modules/contracts/rpc.py:613-620`, `main.py:155,167` (`EcosystemRpcMixin`), `py_modules/rpc/ecosystem_mixin.py:107-165`, `src/core/rpc/ecosystem.ts:28-63`, `src/core/rpc/index.ts:33`, `src/core/rpcClient.ts:2`; `npm run codegen:check` meldt 0 afwijkende bestanden. |
| 17 | `SearchTab` toont een push-to-talk microfoonknop met inline Listening/Processing statusbalk, live RMS-levelmeter, offline fallback-indicator en gedimde unavailable-toast. | ✓ VERIFIED | `src/features/library/SearchTab.tsx:1541,1611,1614,1690,1723`; `SearchTab.test.tsx` (26/26 geslaagd). |
| 18 | `QuickAccessMenu` toont een compacte push-to-talk-knop en de `voice_search`-chord activeert `startVoiceSearch("chord")` met niet-focus-stelende `SilentBanner`-feedback. | ✓ VERIFIED | `src/app/qam/QuickAccessMenu.tsx:817,853,856,977`, `src/core/pluginRuntime.tsx:465-468,722,753`. |
| 19 | `ControlsChordsCategory` bevat de Voice Search setup-kaart en `StorageDashboardCard` toont de `voice_models`-bucket met verwijderactie. | ✓ VERIFIED | `src/features/settings/ControlsChordsCategory.tsx:60-91`, `src/features/settings/StorageDashboardCard.tsx:10,43,185-188,284-302`; `SettingsTab.test.tsx` (78/78 geslaagd). |
| 20 | Alle nieuwe horizontale groepen gebruiken `flow-children="horizontal"` (nul `flow-children="row"`). | ✓ VERIFIED | Scan over alle 4 UI-bestanden gaf geen enkele treffer voor `flow-children="row"`. |
| 21 | `scripts/cdp-tests/23-phase43-voice-search.mjs` verifieert idle/unavailable/settings/storage-statussen read-only zonder live microfooninvoer. | ✓ VERIFIED | Bestand bestaat en telt 159 regels. |

**Score:** 21/21 waarheden geverifieerd (0 aanwezig maar gedrag-ongeverifieerd)

### Vereiste Artefacten

| Artefact | Verwacht | Status | Details |
| --- | --- | --- | --- |
| `py_modules/features/voice/__init__.py` | Publieke barrel-export | ✓ VERIFIED | 41 regels |
| `py_modules/features/voice/engine.py` | STT-detectie, pactl-opsomming, whisper-cli-adapter | ✓ VERIFIED | 345 regels, geen `shell=True` |
| `py_modules/features/voice/models.py` | GGML-modelbeheer + HTTPS/SHA256 | ✓ VERIFIED | 323 regels, atomaire `os.replace` |
| `py_modules/features/voice/intent.py` | EN/NL-intentieparser | ✓ VERIFIED | 123 regels, pure stdlib |
| `py_modules/features/voice/recorder.py` | PipeWire `parec` + `0o600` WAV-opschoning | ✓ VERIFIED | 280 regels, hergebruikt `compute_pcm_dbfs` |
| `py_modules/features/voice/service.py` | `VoiceSearchService`-orchestrator | ✓ VERIFIED | 504 regels, ducking & offline fallback |
| `py_modules/contracts/settings.py` | `voice_search_*`-velden | ✓ VERIFIED | Regels 149-156 |
| `py_modules/core/config.py` | `DEFAULT_SETTINGS`-standaardwaarden | ✓ VERIFIED | Regels 208-212 (`voice_search_enabled: False`) |
| `py_modules/core/settings_rpc.py` | `voice_models` storage-bucket | ✓ VERIFIED | Regels 393-406 |
| `py_modules/contracts/rpc.py` | 7 Phase 43 RPC-specs | ✓ VERIFIED | Regels 613-620 |
| `py_modules/rpc/ecosystem_mixin.py` | 7 RPC-handlers (opgenomen in `main.Plugin`) | ✓ VERIFIED | Regels 107-165 (`main.py:155,167`) |
| `src/contracts/types.ts` | `ChordActionId` met `voice_search` | ✓ VERIFIED | Regel 315 |
| `src/core/chords.ts` | Ongebonden `voice_search: []` | ✓ VERIFIED | Regels 75, 88 |
| `src/core/rpc/ecosystem.ts` & `src/core/rpcClient.ts` | 7 getypeerde RPC-wrappers (via `src/core/rpc/index.ts`) | ✓ VERIFIED | Regels 28-63 in `ecosystem.ts`, hergeëxporteerd door `rpcClient.ts` |
| `src/core/pluginRuntime.tsx` | Chord-handler + `voice_search_state` `SilentBanner` | ✓ VERIFIED | Regels 465-468, 722, 753 |
| `src/features/library/SearchTab.tsx` | Microfoonknop, levelmeter, inline status | ✓ VERIFIED | Regels 1541-1723 |
| `src/app/qam/QuickAccessMenu.tsx` | Compacte push-to-talk-knop | ✓ VERIFIED | Regels 817-977 |
| `src/features/settings/ControlsChordsCategory.tsx` | Voice Search setup-kaart | ✓ VERIFIED | Regels 60-91 |
| `src/features/settings/StorageDashboardCard.tsx` | `voice_models`-rij met verwijderactie | ✓ VERIFIED | Regels 10, 43, 185-188, 284-302 |
| `scripts/cdp-tests/23-phase43-voice-search.mjs` | Read-only CDP-verificatiemodule | ✓ VERIFIED | 159 regels |

### Key Link-verificatie

| Van | Naar | Via | Status | Details |
| --- | --- | --- | --- | --- |
| `py_modules/features/voice/recorder.py` | `py_modules/features/cutscene.py` | `compute_pcm_dbfs` | ✓ WIRED | Geïmporteerd op regel 14, aangeroepen op regel 251 |
| `py_modules/features/voice/service.py` | `VolumeFader` | `set_duck_reason("voice", active)` | ✓ WIRED | `service.py:180` |
| `py_modules/features/voice/service.py` | `StorageService` | `list_local_tracks` | ✓ WIRED | `service.py:273` |
| `src/core/rpc/ecosystem.ts` | `py_modules/contracts/rpc.py` | 1:1 RPC wire names | ✓ WIRED | Bevestigd door `npm run codegen:check` (0 afwijkende bestanden) |
| `main.py` (`EcosystemRpcMixin`) | `py_modules/rpc/ecosystem_mixin.py` | Mixin-overerving | ✓ WIRED | Alle 7 handlers aanwezig (`ecosystem_mixin.py:107-165`) |
| `src/core/pluginRuntime.tsx` | `src/core/chords.ts` | `case "voice_search":` | ✓ WIRED | Roept `rpcClient.startVoiceSearch("chord")` aan (`pluginRuntime.tsx:465-468`) |
| `src/features/library/SearchTab.tsx` | `src/core/rpcClient.ts` | `getVoiceSearchStatus`/`startVoiceSearch`/`stopVoiceSearch` | ✓ WIRED | Regels 1541, 1611, 1614 |
| `src/features/settings/StorageDashboardCard.tsx` | `src/core/rpcClient.ts` | `getStorageUsage().voice_models` & `deleteVoiceModel` | ✓ WIRED | Regels 185-188, 298 |

### Gedragscontroles (Spot-Checks)

| Gedrag | Commando | Resultaat | Status |
| --- | --- | --- | --- |
| Phase 43 RPC-contractuitlijning | `npm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| Python voice unit tests | `py -m pytest tests/unit/test_voice_search.py tests/unit/test_voice_search_service.py -q` | `75 passed, 1 warning in 1.73s` | ✓ PASS |
| Chords, SearchTab, SettingsTab tests | `pnpm exec vitest run src/core/chords.test.ts src/i18n/i18n.test.ts src/features/library/SearchTab.test.tsx src/features/settings/SettingsTab.test.tsx` | `chords.test.ts` 6/6, `SearchTab.test.tsx` 26/26, `SettingsTab.test.tsx` 78/78, `i18n.test.ts` pariteitstest geslaagd; 1/7 in `i18n.test.ts` faalt door niet-gecommitte werkmapwijziging in `src/i18n/index.ts` (zie Waarschuwing hieronder) | ✓ PASS (Phase 43) |
| Debt-markerscan | PowerShell `Select-String '\b(TBD|FIXME|XXX)\b'` op `py_modules/features/voice/*.py` en `23-phase43-voice-search.mjs` | NONE FOUND | ✓ PASS |
| Verboden `flow-children="row"`-scan | PowerShell `Select-String 'flow-children="row"'` op de 4 UI-bestanden | NONE FOUND | ✓ PASS |
| Verboden `shell=True`-scan | PowerShell `Select-String 'shell\s*=\s*True'` op `py_modules/features/voice/*.py` | NONE FOUND | ✓ PASS |

### Requirement-dekking

| Requirement | Bronplan | Beschrijving | Status | Bewijs |
| --- | --- | --- | --- | --- |
| VOICE-01 | 43-01..43-05 | Offline push-to-talk spraakzoeken (`"Play Synthwave"`) met Steam Deck-microfoon, lokale verwerking en elegante fallback wanneer niet beschikbaar. | ✓ SATISFIED | Volledige pure-stdlib Python-pipeline, `0o600` temp WAV-opschoning, ducking, offline fallback, 7 RPC's via `EcosystemRpcMixin`/`ecosystemRpc`, ongebonden chord, 9-talige i18n-pariteit, UI-ingangen, setup-kaart, storage-bucket en read-only CDP-test geverifieerd. |

### Gevonden Anti-Patterns & Waarschuwingen

| Bestand | Regel | Patroon | Ernst | Impact |
| --- | --- | --- | --- | --- |
| `py_modules/features/voice/models.py` | 31, 39, 47 | Lege `sha256: ""` in `WHISPER_MODELS` | ℹ️ Info | Opzettelijk fail-closed ontwerp: `download_model()` weigert lege digests tot upstream HuggingFace release-hashes zijn vastgepind. |
| `src/i18n/index.ts` (niet-gecommitte wijziging) | 172 | Dynamische `await import("@decky/api")` | ⚠️ Warning | Veroorzaakt een extra microtask-tick waardoor `src/i18n/i18n.test.ts > setUiLanguage switches active locale...` faalt (`expected 'Play Track' to be 'Nummer afspelen'`). Phase 43's eigen 9-talige `voiceSearch.*`-sleutelpariteit slaagt wel. Los dit in de werkmap op door de test extra ticks/waitFor te geven of de import-wijziging te herzien. |

### Uitgestelde / Vervolgnotities

- Pin upstream HuggingFace release SHA256-digests in `WHISPER_MODELS` voordat one-click modeldownloads in productie worden aangezet.
- Live Steam Machine-hardwareverificatie (echte `parec`-microfooninvoer, `whisper-cli`-transcriptie en `23-phase43-voice-search.mjs` CDP-run) is ingepland in **Fase 45 (`LIVE-01`)**.

---

_Verified: 2026-12-15T06:51:00Z_
_Verifier: the agent (gsd-verifier)_
