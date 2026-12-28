# Phase 49: Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits - Context

**Gathered:** 2026-12-20
**Status:** Ready for planning

<domain>
## Phase Boundary

Alle 142 Phase 49 audit-items uit `.planning/REQUIREMENTS.md` plus `P46-FU-01` (mid-batch `clean_playlist_tracks` undo-snapshot trim):
- Elimineer 4–60 Hz re-render- en IPC-stormen (`usePlaybackClock`, `useSpectrumBands`, `voiceLevel`, `SetComposition(1)`, Canvas `<video>`, `backdropFilter: blur`, 3s/4s pollers)
- Los alle resterende backend- en frontend-races, crashes, resource-leaks en edge cases op (`CORE-06/08/10`, `RPC-08..10`, `INT-04..41`, `DOM-08..37`, `FEAT-12..30`, `FE-CORE-05..28`, `APP-05..29`, `FE-FEAT-03..25`, `SH-01..15`)
- Verbeter SteamOS/Steam Deck audio-, lyrics-, gamepad- en multi-device-UX (`findLocalDeckDevice`, `Add Account` OAuth QR, `SafeMode`, `TRITON_0X42_B0_BITS`, multi-gamepad thrashing)
- Splits de grote UI-/god-componenten (`src/index.tsx`, `src/components/DeckifyExpandedModal.tsx`, `SettingsTab`/features) met backwards-compatible re-export barrels

</domain>

<decisions>
## Implementation Decisions

### Volgorde, Wave-indeling & Scope (`142 items + P46-FU-01`)
- **D-01:** Eén Fase 49 met strikte prioriteitswaves: eerst alle 13 CRITICAL items (`INT-04..09`, `FE-CORE-05`, `APP-05/06/10`, `FE-FEAT-03/04/05`, `SH-01`), daarna de IPC-/batterij-stormfixes en HIGH-items, vervolgens MEDIUM-items (`CORE`, `RPC`, `INT`, `DOM`, `FEAT`, `FE-CORE`, `APP`, `FE-FEAT`, `SH`), daarna de god-component splits, en als laatste de LOW-items.
- **D-02:** `P46-FU-01` (snapshot-update API in `storage` zodat een mid-batch DELETE-fout in `clean_playlist_tracks` niet-verwijderde items uit de opgeslagen undo-snapshot trimt) wordt meegenomen in de `DOM`/library-wave.
- **D-03:** De ontbrekende `### Phase 49:` detailsectie wordt toegevoegd aan `.planning/ROADMAP.md` zodat alle GSD-tools Fase 49 volledig kunnen parsen en routeren.

### God-Component Splits & Bestandsgrenzen
- **D-04:** De grote UI-/god-files uit de audit (`src/index.tsx`, `src/components/DeckifyExpandedModal.tsx`, `SettingsTab`/features) worden in Fase 49 opgesplitst in logische domeinmodules met backwards-compatible re-export barrels zodat bestaande imports en tests intact blijven. — **Reversibility:** costly — verplaatst veel componenten en state-grenzen tussen bestanden.
- **D-05:** Nieuwe opgesplitste domeinmodules hanteren een zachte richtlijn van ~400–700 regels per bestand, zonder kunstmatige micro-files.
- **D-10:** Voor de backend-monoliths uit `monolith-decomposition-inventory.md` (`py_modules/cdp_bridge.py`, `main.py`, `py_modules/rpc_library.py`, `py_modules/rpc_playback.py`, `py_modules/mpris.py`): controleer tijdens planning welke bestanden nog >700 regels zijn en splits alleen wat nog echt te groot is (met re-export compatibiliteit).

### Performance, Batterijduur & Canvas/IPC Pauzeregels (`APP-06`, `APP-10`, `APP-14`, `APP-18`, `APP-23`, `FE-FEAT-13`)
- **D-06:** Combineer **leaf-component isolatie** én **adaptieve throttle** voor hoogfrequente hooks:
  - `usePlaybackClock`, `useSpectrumBands` en `voiceLevel` worden verplaatst naar leaf-components zodat `root`, `QAM`, `DeckifyExpandedModal` en `SettingsTab` niet meer op elke tick re-renderen.
  - `useSpectrumBands` en `voiceLevel` gebruiken adaptieve throttling (normaal op netstroom/TV, lager op batterij/eco, en 0 Hz zodra visualizer/overlay uit of verborgen is).
  - `usePlaybackClock` gebruikt leaf-isolatie met `1 Hz` tekst-updates en soepele balk-interpolatie.
- **D-07:** Canvas `<video>` wordt gepauzeerd en `backdropFilter: blur` wordt uitgeschakeld bij pauze, `opacity: 0`, verborgen view of eco-mode. De 500ms `SetComposition(1)` IPC-loop stopt zodra de overlay idle of verborgen is (`APP-10`, `APP-23`).

### Audio, Lyrics, Notificaties & Hardware UX (`DOM-20`, `APP-05`, `APP-16`, `APP-20`, `FE-CORE-19`, `FE-FEAT-19`, `SH-01`, `INT-30`, `DOM-29`, `FEAT-23`)
- **D-08:** Strikte no-hijack regel voor `findLocalDeckDevice` (`APP-16`): mag nooit terugvallen op een willekeurig ander actief Spotify Connect-apparaat (TV/telefoon). Als het lokale Steam Deck-apparaat ontbreekt, toont Deckify een duidelijke melding in plaats van playback te kapen.
- **D-09:** Verificatie van Fase 49 combineert geautomatiseerde Vitest/pytest/build-checks met uitbreiding van de modulaire CDP-tests (`scripts/cdp-tests/`) en rate-limit-veilige live verificatie op de Steam Machine (zonder zware Spotify Web API-polls).
- **D-11:** Harde bovengrens voor `pactl`-volume is **100%** (`DOM-20`) — voorkomt clipping en speaker-/gehoorpieken.
- **D-12:** Lyrics karaoke en romanisatie werken **tegelijk** (`APP-20`): karaoke-highlight op de hoofdlijn met romanisatie eronder; karaoke mag romanisatie niet langer onderdrukken.
- **D-13:** Notificatie-deduplicatie (`FE-CORE-19`): elk event gaat via **maximaal één kanaal** (nooit tegelijk toast én silent banner voor hetzelfde event), én het voorkeurskanaal is per meldingstype configureerbaar in Instellingen (met zinnige default).
- **D-14:** Multi-gamepad handling (`SH-01` / `INT-19`): controller-ID wordt per event gevolgd — de laatste actieve controller mag activeren, maar een andere controller reset lopende triggers/states nooit.
- **D-15:** `Add Account` (`APP-05`) hergebruikt de bestaande OAuth QR-modal voor de multi-account auth-flow en gooit `landing_url` niet meer weg.
- **D-16:** Destructieve acties in SafeMode-reset en Storage Voice-model verwijdering (`FE-FEAT-19`) krijgen altijd een bevestigingsmodal met standaardfocus op de veilige knop (`Cancel`).
- **D-17:** LRCLIB krijgt een **eigen circuit breaker** (`INT-30`, `DOM-29`) los van de Spotify Web API breaker zodat een LRCLIB 429 Spotify niet blokkeert (en omgekeerd). EQ-only gameprofielen zonder playlists negeren de dode `"pause"`-optie en gebruiken `keep_playing` (`FEAT-23`).

### the agent's Discretion
- Exacte submodule-namen binnen de re-export barrels bij de god-component splits (zolang de ~400–700 regel richtlijn wordt gevolgd).
- Specifieke throttle-frequenties voor batterij/eco binnen `useSpectrumBands` en `voiceLevel` (bijv. 30–60 Hz AC/TV vs. ~15 Hz batterij).

### Folded Todos
- **`monolith-decomposition-inventory.md`** (`.planning/todos/pending/monolith-decomposition-inventory.md`): geeft de verantwoordelijkheden- en opsplitsingsinventaris voor `py_modules/cdp_bridge.py`, `main.py`, `src/components/DeckifyExpandedModal.tsx`, `py_modules/rpc_library.py`, `src/index.tsx`, `py_modules/rpc_playback.py` en `py_modules/mpris.py`.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Audit & Requirements
- `.planning/REQUIREMENTS.md` — Phase 49 sectie (142 items, regels 132–274) en `P46-FU-01` (regel 309)
- `.planning/ROADMAP.md` — Milestone `v0.9.0-beta.2` en `### Phase 49:` detailsectie
- `.planning/todos/pending/monolith-decomposition-inventory.md` — God-component inventaris
- `docs/SPOTIFY_RATE_LIMITS.md` — Verplichte rate-limit richtlijnen vóór elke Spotify Web API-aanpassing

### Prior Phase Context
- `.planning/phases/48-contract-codegen-i18n-unificatie/48-CONTEXT.md` — Afgeronde contract/codegen/i18n-beslissingen (SSOT, fail-closed `invokeValidated`, `useSyncExternalStore`, `SyncedLine.time_ms`)
- `.planning/phases/48-contract-codegen-i18n-unificatie/48-VERIFICATION.md` — Status van Fase 48 verificatie en openstaande playback-UAT items

### Verification & Hardware
- `.agents/skills/steam-machine-test/SKILL.md` — Veilige Steam Machine deploy & CDP-verificatie
- `scripts/build-cdp-bundle.mjs` & `scripts/steam-cdp-verify.mjs` — Canonieke modulaire CDP-testrunner

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/core/rpc/base.ts` & `src/core/rpc/validators.ts` — Fail-closed `invokeValidated()` en gedeelde client validators uit Fase 48
- `src/i18n/index.ts` — `useSyncExternalStore`-gebaseerde i18n runtime met EN-only static bundle
- `py_modules/contracts/` & `scripts/codegen.py` — SSOT codegen pipeline (moet `--check` groen blijven na splits/fixes)

### Established Patterns
- Steam CEF CSP vereist Base64 data URIs voor externe afbeeldingen (nooit directe `https://i.scdn.co/` URL's in `<img>`)
- GamepadUI horizontale button-groepen gebruiken altijd `flow-children="horizontal"` (nooit `"row"`)
- `os.environ.pop("LD_LIBRARY_PATH", None)` vóór subprocesses; PipeWire negeert `steamwebhelper`/`Chromium`

### Integration Points
- `src/index.tsx` <-> QAM / Overlay / global chords / `DeckifyExpandedModal`
- `py_modules/integrations/mpris/` <-> D-Bus reader loop & worker subprocess (`INT-05..09`, `INT-28`, `INT-37`)
- `py_modules/core/` & `py_modules/rpc/` <-> storage, circuit breaker, polling & `TaskSupervisor`

</code_context>

<specifics>
## Specific Ideas

- Houd tijdens live Steam Machine-verificatie rekening met Spotify Web API HTTP 429 (`retry_after`); gebruik rate-limit-veilige checks en mock/fixture-tests waar actieve playback ontbreekt.

</specifics>

<deferred>
## Deferred Ideas

- Testsuite-herbouw, verwijderen van test-theater, coverage gates en docs/site-sync horen bij **Phase 50**.
- Definitieve afsluiting van `v0.9.0-beta.1` deferred UAT/verificatie en playback-geblokkeerde UAT hoort bij **Phase 51** (of zodra actieve Spotify-playback zonder 429 beschikbaar is).

</deferred>

---

*Phase: 49-Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits*
*Context gathered: 2026-12-20*
