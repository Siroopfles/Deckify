# Phase 43: Offline Voice Search - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-14
**Phase:** 43-Offline Voice Search
**Areas discussed:** Spraakherkennings-engine & setup, Push-to-talk activatie & UI, Commando-parsing & uitvoeractie, Microfoon, privacy & fallback

---

## Spraakherkennings-engine & setup

### Engine-keuze en detectie
| Option | Description | Selected |
|--------|-------------|----------|
| whisper.cpp primair + detecteerbare systeem-binaries | Gebruik externe whisper-cli/whisper.cpp (met optionele 1-klik model-download in Settings), herken ook geïnstalleerde alternatieven met nette fallback | ✓ |
| Alleen reeds geïnstalleerde systeem-binary detecteren | Deckify downloadt niets zelf; detecteert alleen PATH/opgegeven pad | |
| Alleen whisper.cpp met bundel/model-download | Strikt één engine met keuze uit tiny/base | |

**User's choice:** whisper.cpp primair + detecteerbare systeem-binaries

### Modelkeuze
| Option | Description | Selected |
|--------|-------------|----------|
| tiny (meertalig, ~75 MB) + base (~142 MB) | Snel op Steam Deck CPU, optie in Settings | |
| Alleen tiny.en (~75 MB) | Kleinst en snelst, alleen Engels | |
| tiny + base + small (~75 MB / ~142 MB / ~466 MB) | Meer keuze voor krachtigere hardware zoals Steam Machine, met waarschuwing over opslag/snelheid | ✓ |

**User's choice:** tiny + base + small (~75 MB / ~142 MB / ~466 MB)

### Binary-beheer
| Option | Description | Selected |
|--------|-------------|----------|
| Automatische detectie + handmatig pad + optionele SHA256-geverifieerde binary-installatie | Detecteer eerst PATH, eigen pad-instelling, optioneel veilige installatie of duidelijke instructie | ✓ |
| Alleen PATH + handmatig pad | Deckify downloadt nooit executable binaries | |

**User's choice:** Automatische detectie + handmatig pad + optionele SHA256-geverifieerde binary-installatie

---

## Push-to-talk activatie & UI

### Startlocaties
| Option | Description | Selected |
|--------|-------------|----------|
| SearchTab mic-knop + configureerbare chord (chords.ts) + compacte QAM-knop | Werkt in SearchTab en blind in-game via chord (standaard ongebonden) | ✓ |
| SearchTab mic-knop + configureerbare chord | Houdt QAM rustig | |
| Alleen mic-knop in SearchTab | Eenvoudigste UX | |

**User's choice:** SearchTab mic-knop + configureerbare chord (chords.ts) + compacte QAM-knop

### Stopgedrag & limiet
| Option | Description | Selected |
|--------|-------------|----------|
| Tap-to-toggle met stilte-stop & 8s harde limiet | 1x drukken om te luisteren, auto-stop na ~1.5s stilte of 8s | ✓ |
| Strikt handmatig starten & stoppen (max 10s) | Geen automatische stiltedetectie | |

**User's choice:** Tap-to-toggle met stilte-stop & 8s harde limiet

### Visuele feedback
| Option | Description | Selected |
|--------|-------------|----------|
| In-modal indicator + SilentBanner toast bij chord | Inline statusbalk met niveau in SearchTab; SilentBanner in-game | ✓ |
| Alleen modal/overlay popup | Open altijd een Voice Search overlay modal | |

**User's choice:** In-modal indicator + SilentBanner toast bij chord

---

## Commando-parsing & uitvoeractie

### Resultaatactie
| Option | Description | Selected |
|--------|-------------|----------|
| Slim onderscheid: "Play/Speel ..." speelt topresultaat direct af, losse zoekterm opent SearchTab | Auto-play bij expliciet play-commando met fallback naar SearchTab | ✓ |
| Altijd eerst SearchTab vullen met resultaten | Nooit ongevraagd iets afspelen | |

**User's choice:** Slim onderscheid: "Play/Speel ..." speelt topresultaat direct af, losse zoekterm opent SearchTab

### Ondersteunde commando's
| Option | Description | Selected |
|--------|-------------|----------|
| Play/Search + basis playback-controls (EN + NL) | play/speel, search/zoek, pause/pauze, resume/hervat, next/skip/volgende, previous/vorige, like/favoriet | ✓ |
| Alleen zoeken & afspelen | Alleen play/speel & search/zoek | |

**User's choice:** Play/Search + basis playback-controls (EN + NL)

### Audio ducking tijdens opname
| Option | Description | Selected |
|--------|-------------|----------|
| Ja, muziek tijdelijk ducken via _duck_reasons | Dempt/verlaagt Deckify-muziek zacht tijdens opname en herstelt direct | ✓ |
| Nee, muziek op huidig volume laten | Geen automatische volumedaling | |

**User's choice:** Ja, muziek tijdelijk ducken via _duck_reasons

### Offline fallback
| Option | Description | Selected |
|--------|-------------|----------|
| Ja, offline fallback naar Local Music library | Doorzoekt Fase 40 MP3/FLAC-bibliotheek als Spotify offline is | ✓ |
| Nee, alleen Spotify zoekopdrachten | Melding bij geen verbinding | |

**User's choice:** Ja, offline fallback naar Local Music library

---

## Microfoon, privacy & fallback

### Taalinstelling
| Option | Description | Selected |
|--------|-------------|----------|
| Auto / UI-taal met override in Settings | Whisper auto-detect of Deckify UI-taal met vaste override-dropdown | ✓ |
| Vast op Engels (en) | Maximale nauwkeurigheid voor Engelstalige titels | |
| Vast op Nederlands (nl) | Geoptimaliseerd voor Nederlandse commando's | |

**User's choice:** Auto / UI-taal met override in Settings

### Microfoonselectie
| Option | Description | Selected |
|--------|-------------|----------|
| Standaard PipeWire source + optionele dropdown in Settings | Via pactl list sources short voor headset/USB-mic | ✓ |
| Alleen standaard PipeWire microfoon | Volgt automatisch SteamOS-instelling | |

**User's choice:** Standaard PipeWire source + optionele dropdown in Settings

### Privacy & standaardstatus
| Option | Description | Selected |
|--------|-------------|----------|
| Standaard UIT (opt-in) + 0o600 tijdelijke buffer direct gewist | Geen audio/transcripties bewaard in logs of Diagnostics Zip | ✓ |
| Standaard AAN zodra engine + mic aanwezig zijn | Direct actief zonder extra toggle | |

**User's choice:** Standaard UIT (opt-in) + 0o600 tijdelijke buffer direct gewist

### Fallback zonder mic/engine
| Option | Description | Selected |
|--------|-------------|----------|
| Mic-knop gedimd met duidelijke tooltip/toast + setup-kaart in Settings | Rustige melding en link naar Voice Search-instellingen | ✓ |
| Mic-knop volledig verbergen | Alleen zichtbaar in Settings | |

**User's choice:** Mic-knop gedimd met duidelijke tooltip/toast + setup-kaart in Settings

---

## Agent's Discretion
- Exact silence-detection RMS threshold, `parec` format (`16 kHz` mono `s16le` WAV), and `<100ms` termination timings
- Exact `whisper.cpp` CLI flags and transcript cleanup
- Exact `SettingsTab` category placement and `StorageDashboardCard` bucket label
- Exact SHA256-pinned release URL/fallback handling for optional `whisper-cli` and model downloads

## Deferred Ideas
None — discussion stayed within phase scope.
