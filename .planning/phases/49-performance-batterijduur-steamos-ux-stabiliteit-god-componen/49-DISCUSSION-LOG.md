# Phase 49: Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits - Discussion Log

**Date:** 2026-12-20
**Status:** Complete (all gray areas resolved, synced with `49-CONTEXT.md`)

## Round 1 — Hoofdlijnen (D-01 t/m D-09)

### 1. Volgorde & wave-indeling (142 items + `P46-FU-01`)
- **Opties:**
  - *(Recommended)* Eén Fase 49 met strikte prioriteitswaves (CRITICAL → IPC/battery → HIGH/MEDIUM → god-splits → LOW)
  - Opsplitsen in 49A en 49B
  - Alleen CRITICAL + HIGH items
- **Keuze:** Eén Fase 49 met strikte prioriteitswaves (**D-01**).
- **Follow-up (`P46-FU-01` & `ROADMAP.md`):** `P46-FU-01` meenemen in de DOM/library-wave en ontbrekende `### Phase 49:` detailsectie toevoegen aan `.planning/ROADMAP.md` (**D-02**, **D-03**).

### 2. God-component splits & bestandsgrenzen (frontend)
- **Opties:**
  - *(Recommended)* Splits grote UI/god-files (`src/index.tsx`, `DeckifyExpandedModal.tsx`, `SettingsTab`/features) met re-export barrels
  - Alleen `src/index.tsx` en `SettingsTab`
  - Minimale splits alleen voor re-render isolatie
- **Keuze:** Grote UI/god-files splitsen met backwards-compatible re-export barrels (**D-04**).
- **Bestandsgrootte:** Zachte richtlijn ~400–700 regels per nieuwe domeinmodule, geen kunstmatige micro-files (**D-05**).

### 3. Performance, batterijduur & Canvas/IPC pauzeregels
- **Hoogfrequente hooks (`usePlaybackClock`, `useSpectrumBands`, `voiceLevel`):**
  - Gebruiker vroeg: *"Is beide beter?"*
  - **Keuze (bevestigd):** Combineer leaf-component isolatie én adaptieve throttle (normaal op AC/TV, lager op batterij/eco, 0 Hz zodra uit/verborgen; `usePlaybackClock` leaf-isolatie + `1 Hz` tekst-update) (**D-06**).
- **Canvas `<video>`, `backdropFilter`, `SetComposition(1)`:**
  - **Keuze:** Pauzeer `<video>` en schakel `backdropFilter` uit bij pauze/`opacity:0`/hidden/eco; stop 500ms `SetComposition(1)` loop zodra idle of hidden (**D-07**).

### 4. UX & verificatie
- **`findLocalDeckDevice` (`APP-16`):** Strikte no-hijack regel — nooit terugvallen op een willekeurig ander actief apparaat; toon duidelijke melding (**D-08**).
- **Verificatie-aanpak:** Modulaire CDP-tests uitbreiden + rate-limit-veilige live Steam Machine verificatie zonder zware Spotify API-polls (**D-09**).

## Round 2 — Aanvullende gray areas (D-10 t/m D-17)

### 5. Backend-monoliths (`monolith-decomposition-inventory.md`)
- **Keuze:** Controleer tijdens planning welke bestanden (`cdp_bridge.py`, `main.py`, `rpc_library.py`, `rpc_playback.py`, `mpris.py`) nog >700 regels zijn en splits alleen wat nog echt te groot is, met re-export compatibiliteit (**D-10**).

### 6. Volume-cap (`DOM-20`)
- **Keuze:** Harde bovengrens op **100%** (voorkomt clipping en speaker-/gehoorpieken) (**D-11**).

### 7. Lyrics karaoke + romanisatie (`APP-20`)
- **Keuze:** Beide tegelijk ondersteunen (karaoke-highlight op hoofdlijn + romanisatie eronder) (**D-12**).

### 8. Notificatie-deduplicatie (`FE-CORE-19`)
- **Keuze:** Gebruiker koos *"1 en 2"* — maximaal één kanaal per event (nooit tegelijk toast én silent banner), én configureerbaar per meldingstype in Instellingen (**D-13**).

### 9. Multi-gamepad (`SH-01` / `INT-19`)
- **Keuze:** Controller-ID tracken per event; laatste actieve input mag activeren, maar een andere controller reset lopende triggers nooit (**D-14**).

### 10. `Add Account` OAuth QR (`APP-05`)
- **Keuze:** Hergebruik de bestaande OAuth QR-modal (**D-15**).

### 11. Destructieve acties in SafeMode & Storage (`FE-FEAT-19`)
- **Keuze:** Altijd bevestigingsmodal + standaardfocus op veilige knop (`Cancel`) bij SafeMode-reset en Voice-model verwijdering (**D-16**).

### 12. LRCLIB breaker (`INT-30` / `DOM-29`) & EQ-only gameprofiel (`FEAT-23`)
- **Keuze:** Eigen circuit breaker voor LRCLIB (los van Spotify 429) + EQ-only gameprofiel negeert dode `"pause"` en gebruikt `keep_playing` (**D-17**).
