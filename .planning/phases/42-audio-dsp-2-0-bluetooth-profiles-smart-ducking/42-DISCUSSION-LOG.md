# Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-14
**Phase:** 42-Audio DSP 2.0, Bluetooth Profiles & Smart Ducking
**Areas discussed:** Equalizer Preamp & TV Preset (DSP-01), Bluetooth Audio Profiles (DSP-02), Auto-Mute & Cutscene Auto-Pause (DSP-03/04), Audio Latency Calibration (DSP-05), Extra edge cases

---

## Equalizer Preamp & TV Preset (DSP-01)

| Option | Description | Selected |
|--------|-------------|----------|
| Auto/Handmatig toggle met slider (-12 tot +6 dB) | Standaard Auto (`-max(bands)`), overridebaar met eigen dB-waarde | ✓ |
| Offset-slider bovenop Auto (-6 tot +6 dB) | Auto-headroom blijft altijd actief als basis | |
| Alleen handmatige slider (-12 tot +6 dB) | Vervangt automatische preamp volledig | |

**User's choice:** Auto/Handmatig toggle met slider (-12 tot +6 dB)

| Option | Description | Selected |
|--------|-------------|----------|
| Zachte waarschuwing bij clipping-risico | Toon warning-badge zodra `preamp + max(band) > 0 dB`, sta waarde wel toe | ✓ |
| Harde veiligheidsclamp op 0 dB totaal | Blokkeer waarden waarbij `preamp + max(band) > 0 dB` | |

**User's choice:** Zachte waarschuwing bij clipping-risico

| Option | Description | Selected |
|--------|-------------|----------|
| Automatisch verbergen op non-acp5x & TV/Soundbar altijd tonen | `Deck Speakers` alleen bij `acp5x`; `TV / Soundbar` altijd beschikbaar | ✓ |
| Deck Speakers vervangen door TV/Soundbar op non-acp5x | Zelfde plek in preset-lijst wisselt op basis van hardware | |
| Beide presets altijd tonen | Altijd zichtbaar ongeacht hardware | |

**User's choice:** Automatisch verbergen op non-acp5x & TV/Soundbar altijd tonen

| Option | Description | Selected |
|--------|-------------|----------|
| Globaal + overschrijfbaar per Bluetooth-profiel | Simpel in Settings én bruikbaar in DSP-02 profielen | ✓ |
| Globaal + per-game EQ + per Bluetooth-profiel | Volledige vrijheid op alle 3 niveaus | |
| Alleen globaal in Settings > Audio & DSP | Houdt GameEqModal en BT-profielen eenvoudiger | |

**User's choice:** Globaal + overschrijfbaar per Bluetooth-profiel

---

## Bluetooth Audio Profiles (DSP-02)

| Option | Description | Selected |
|--------|-------------|----------|
| EQ (preset/bands + preamp), doelvolume én latency-offset | Alles voor het apparaat op één plek, gekoppeld aan DSP-01 en DSP-05 | ✓ |
| EQ (preset/bands + preamp) en doelvolume | Latency-offset apart globaal houden | |
| Alleen EQ-preset/bands | Volume handmatig laten zoals het staat | |

**User's choice:** EQ (preset/bands + preamp), doelvolume én latency-offset

| Option | Description | Selected |
|--------|-------------|----------|
| Per-game EQ heeft voorrang op Bluetooth-profiel | Bluetooth geldt als basis; game-EQ overschrijft tijdelijk | ✓ |
| Bluetooth-profiel heeft voorrang op per-game EQ | Koptelefoon-karakteristiek weegt zwaarder dan game | |
| Keuze-toggle in Settings | Gebruiker bepaalt zelf de prioriteit | |

**User's choice:** Per-game EQ heeft voorrang op Bluetooth-profiel

| Option | Description | Selected |
|--------|-------------|----------|
| Koppelen op genormaliseerd Bluetooth MAC/sink-prefix | Herkent apparaat ook bij A2DP/headset profielwissel | ✓ |
| Koppelen op exacte PipeWire sink-naam | Breekt als codec-suffix verandert | |

**User's choice:** Koppelen op genormaliseerd Bluetooth MAC/sink-prefix

| Option | Description | Selected |
|--------|-------------|----------|
| Auto-herstel baseline bij disconnect + korte toast | Onthoud laatste globale EQ/volume en toon notificatie | ✓ |
| Laatste actieve EQ/volume laten staan | Geen automatisch herstel bij loskoppelen | |

**User's choice:** Auto-herstel baseline bij disconnect + korte toast

---

## Auto-Mute & Cutscene Auto-Pause (DSP-03/04)

| Option | Description | Selected |
|--------|-------------|----------|
| Smooth fade-to-mute via `_duck_reasons` | Muziek loopt zachtjes door en komt vloeiend terug | ✓ |
| Echt pauzeren / hervatten | Extra Spotify API-calls bij vaak overlay openen | |

**User's choice:** Recommended, maar expliciet instelbaar als setting (`Fade-to-Mute` vs `Pause / Resume`).

| Option | Description | Selected |
|--------|-------------|----------|
| Standaard UIT, globale toggle + per-game override in `GameEqModal` | Veilig voor bestaande gebruikers en fijn af te stemmen | ✓ |
| Alleen per-game toggle | Geen globale setting | |
| Alleen globale toggle | Geldt voor alle games tegelijk | |

**User's choice:** Standaard UIT, globale toggle + per-game override in `GameEqModal`

| Option | Description | Selected |
|--------|-------------|----------|
| Standaard Pauzeren, met keuze tussen Pauzeren of Sterk Ducken | Flexibel | ✓ |
| Alleen Pauzeren | Geen keuzemenu | |
| Alleen Sterk Ducken | Nul kans op API-calls | |

**User's choice:** Standaard Pauzeren, met keuze tussen Pauzeren of Sterk Ducken

| Option | Description | Selected |
|--------|-------------|----------|
| Configureerbare drempel + hysterese + auto-resume | Voorkomt vals alarm bij korte explosies | ✓ |
| Handmatig hervatten na auto-pause | Gebruiker start zelf weer | |

**User's choice:** Configureerbare drempel + hysterese + auto-resume

---

## Audio Latency Calibration (DSP-05)

| Option | Description | Selected |
|--------|-------------|----------|
| Interactieve visuele puls + hoorbare klik-test (`A`-tap) + slider (-500..+500 ms) | Controller-vriendelijk én exact | ✓ |
| Alleen handmatige offset-slider (-500..+500 ms) | Geen pulse generator | |

**User's choice:** Interactieve visuele puls + hoorbare klik-test (`A`-tap) + slider (-500..+500 ms)

| Option | Description | Selected |
|--------|-------------|----------|
| Synced lyrics, karaoke (`klyric`) & HUD-timing + opslag op sink/profiel | Veilig zonder PipeWire-glitches | ✓ |
| PipeWire sink port-latency én lyrics/HUD-timing | Probeert ook systeem-AV-sync bij te sturen | |

**User's choice:** Synced lyrics, karaoke (`klyric`) & HUD-timing + opslag op sink/profiel

| Option | Description | Selected |
|--------|-------------|----------|
| Per sink / Bluetooth-profiel met globale fallback | Sluit direct aan op DSP-02 en HDMI/TV-sinks | ✓ |
| Alleen één globale latency-offset | Handmatig wisselen tussen speakers en BT/TV | |

**User's choice:** Per sink / Bluetooth-profiel met globale fallback

| Option | Description | Selected |
|--------|-------------|----------|
| Compacte kalibratiemodal vanuit `Settings > Audio & DSP` (en BT-profielen) | Ruimte voor visuele puls en `A`-tap timing | ✓ |
| Inline kaart direct in `AudioDspCategory.tsx` | Drukker scherm | |

**User's choice:** Compacte kalibratiemodal vanuit `Settings > Audio & DSP` (en BT-profielen)

---

## Extra Edge Cases

| Option | Description | Selected |
|--------|-------------|----------|
| Niet muten bij Deckify QAM/Expanded Modal | Muziek blijft hoorbaar tijdens muziek bedienen | ✓ |
| Altijd muten zodra een overlay/Alt-Tab actief is | Mute ook als je Deckify opent | |

**User's choice:** Niet muten bij Deckify QAM/Expanded Modal (advies overgenomen)

| Option | Description | Selected |
|--------|-------------|----------|
| `parec` peak-monitor alleen actief als game draait én DSP-04 aanstaat | Nul CPU/batterij-overhead buiten games | ✓ |
| Continu licht monitoren op default sink | Onnodig batterijverbruik | |

**User's choice:** `parec` peak-monitor alleen actief als game draait én DSP-04 aanstaat

| Option | Description | Selected |
|--------|-------------|----------|
| 1-klik "Sla huidig BT-apparaat op als profiel" | Kopieert huidige EQ/preamp/volume/offset | ✓ |
| Alleen handmatig nieuw profiel aanmaken | Extra stappen | |

**User's choice:** 1-klik "Sla huidig BT-apparaat op als profiel"

---

## the agent's Discretion
- Exact initial 10-band curve values for `TV / Soundbar` preset.
- Exact `parec` sampling window, default threshold, hysteresis durations, and duck attenuation %.
- Exact schema/storage placement for Bluetooth profiles and per-sink latency offsets.
- Exact click synthesis approach for the Latency Calibration Helper modal.

## Deferred Ideas
None — discussion stayed within phase scope.
