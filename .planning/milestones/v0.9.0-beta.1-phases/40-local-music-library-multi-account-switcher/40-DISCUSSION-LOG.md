# Phase 40: Local Music Library & Multi-Account Switcher - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-13
**Phase:** 40-Local Music Library & Multi-Account Switcher
**Areas discussed:** Lokale muziek: afspeel-engine & gedrag, Lokale muziek: UI-plek, mappen & metadata, Multi-Account: data-isolatie & instellingen, Multi-Account: switcher-UI & engine-wissel, Extra randgevallen (cover-art cache, quick-chords/Like, i18n & live verificatie)

---

## Lokale muziek: afspeel-engine & gedrag

### Vraag 1: Hoe wil je dat lokale MP3/FLAC-bestanden worden afgespeeld?
| Option | Description | Selected |
|--------|-------------|----------|
| Lokale PipeWire-speler met auto-pauze van Spotify | Speelt MP3/FLAC direct af via een systeemspeler (mpv/ffplay/pw-play) met Deckify volume/EQ, wederzijds auto-pauzeren | ✓ |
| Alleen via Spotify Desktop Client prefs | Schrijf ~/Music en steamapps/music naar Spotify prefs-bestand | |
| Alleen bladeren + overdragen naar Spotify | Toon bestanden en stuur spotify:local: URI waar mogelijk | |

**User's choice:** Lokale PipeWire-speler met auto-pauze van Spotify

### Vraag 2: Uitgebreidheid van afspeelbesturing
| Option | Description | Selected |
|--------|-------------|----------|
| Volledige Deckify-integratie | Via PlaybackStateMachine (NowPlaying, QAM, overlay, MPRIS), prev/next binnen lijst, seeken waar ondersteund | ✓ |
| Eenvoudige track-voor-track speler | Alleen play/pause, prev/next en read-only voortgangsbalk | |
| Volledige wachtrij met shuffle & repeat | Eigen lokale queue dwars door mappen | |

**User's choice:** Volledige Deckify-integratie

### Vraag 3: Audio-decoders/spelers op SteamOS
| Option | Description | Selected |
|--------|-------------|----------|
| Automatische binary-detectie met duidelijke melding | mpv -> ffplay -> gst-launch-1.0 / paplay/pw-play fallback; duidelijke toast bij ontbreken | ✓ |
| Alleen standaard SteamOS-tools | Beperk tot out-of-the-box tools | |
| Jij beslist | Op basis van live Steam Machine | |

**User's choice:** Automatische binary-detectie met duidelijke melding

### Vraag 4: Bestandsformaten en metadata-fallbacks
| Option | Description | Selected |
|--------|-------------|----------|
| Strikt MP3 & FLAC voor Phase 40 | Pure-stdlib ID3v2/ID3v1 + FLAC Vorbis/PICTURE parser; fallback bestandsnaam/mapnaam; embedded dan folder.jpg/cover.jpg/cover.png | ✓ |
| MP3 & FLAC + basis fallback OGG/WAV | Extra formaten zonder uitgebreide tag-parser | |
| Alleen MP3 & FLAC zonder folder.jpg-fallback | Alleen embedded album art | |

**User's choice:** Strikt MP3 & FLAC voor Phase 40

### Vraag 5: Einde van een lokale track
| Option | Description | Selected |
|--------|-------------|----------|
| Auto-advance binnen huidige map/lijst | Respecteert shuffle & repeat (off/context/track), zonder terug te springen naar Spotify | ✓ |
| Stop na elk individueel nummer | Handmatig volgende starten | |
| Altijd repeat-context | Automatisch herstarten aan einde | |

**User's choice:** Auto-advance binnen huidige map/lijst

### Vraag 6: PipeWire EQ, game-ducking & Sleep Timer
| Option | Description | Selected |
|--------|-------------|----------|
| Ja — zelfde PipeWire sink-input isolatie | steamwebhelper-veilig zodat EQ, game-ducking en sleep timer automatisch meewerken | ✓ |
| Alleen basisvolume | Geen EQ of ducking | |
| Jij beslist | Op basis van volume.py/equalizer.py | |

**User's choice:** Ja — zelfde PipeWire sink-input isolatie

### Vraag 7: Slaapstand (suspend/wake) & plugin-unload
| Option | Description | Selected |
|--------|-------------|----------|
| Opslaan + pauzeren bij suspend/unload | Lokale positie in bestaande suspend-bookmark, niet auto-hervatten na wake | ✓ |
| Automatisch doorspelen na wake | Direct verder spelen | |
| Geen suspend-bookmark | Alleen stoppen | |

**User's choice:** Opslaan + pauzeren bij suspend/unload

### Vraag 8: Scannen en cachen
| Option | Description | Selected |
|--------|-------------|----------|
| Lazy scan + Refresh + SQLite cache | mtime/size-check; corrupte bestanden overslaan; symlinks buiten geconfigureerde mappen negeren | ✓ |
| Alleen scannen bij opstarten | Zonder SQLite-cache | |
| Altijd live scannen | Zonder cache | |

**User's choice:** Lazy scan + Refresh + SQLite cache

---

## Lokale muziek: UI-plek, mappen & metadata

### Vraag 1: Waar in de UI?
| Option | Description | Selected |
|--------|-------------|----------|
| Eigen Sidebar-tab "Local" (LocalMusicTab.tsx) | Direct bereikbaar, ook offline/uitgelogd | ✓ |
| Sub-sectie binnen PlaylistsTab | Minder tabs maar minder vindbaar | |
| Alleen in Settings | Te ver weggestopt | |

**User's choice:** Eigen Sidebar-tab "Local" (LocalMusicTab.tsx)

### Vraag 2: Extra muziekmappen
| Option | Description | Selected |
|--------|-------------|----------|
| Ja — standaard + extra custom mappen | ~/Music, steamapps/music + extra paden in Settings | ✓ |
| Alleen vaste standaardmappen | Geen extra mapbeheer | |
| Standaard + toggles zonder vrije paden | Beperkt aan/uit | |

**User's choice:** Ja — standaard + extra custom mappen

### Vraag 3: Groepering binnen Local-tabblad
| Option | Description | Selected |
|--------|-------------|----------|
| Filterpills All Tracks / Albums / Artists / Folders + zoekbalk | Horizontal flow-children + geen autofocus | ✓ |
| Platte lijst gegroepeerd op mapnaam | Eenvoudiger | |
| Alleen Albums en Folders | Zonder Artists/All Tracks | |

**User's choice:** Filterpills All Tracks / Albums / Artists / Folders + zoekbalk

### Vraag 4: Lege staat
| Option | Description | Selected |
|--------|-------------|----------|
| Empty-state kaart met Refresh + Settings-knop | Toont gescande mappen | ✓ |
| Simpele tekstmelding | Zonder knoppen | |
| Tabblad verbergen bij 0 bestanden | Niet zichtbaar | |

**User's choice:** Empty-state kaart met Refresh + Settings-knop

---

## Multi-Account: data-isolatie & instellingen

### Vraag 1: Data-isolatie
| Option | Description | Selected |
|--------|-------------|----------|
| Hybride isolatie | Per profiel: tokens, metadata, caches, pinned, search history, folders, stats, SQLite/outbox; gedeeld: audio/EQ, soundtracks, local music, chords, taal/thema | ✓ |
| Strikt alleen auth & caches | Rest gedeeld | |
| Volledig aparte settings.json | Alles per profiel | |

**User's choice:** Hybride isolatie

### Vraag 2: Migratie bestaand tokens.json
| Option | Description | Selected |
|--------|-------------|----------|
| Naadloze automatische migratie | Bij eerste start naar eerste profiel (0o600 + backup), zonder opnieuw inloggen | ✓ |
| Pas migreren bij tweede account | Uitgesteld | |
| Alleen nieuwe accounts in profielenmap | Aparte opslag | |

**User's choice:** Naadloze automatische migratie

### Vraag 3: Verwijderen van profiel
| Option | Description | Selected |
|--------|-------------|----------|
| Bevestigingsmodal + auto-switch | Wis tokens/cache en schakel naar volgend geldig profiel (of login-scherm) | ✓ |
| Blokkeer verwijderen van actief profiel | Eerst wisselen | |
| Zonder check verwijderen | Altijd uitloggen | |

**User's choice:** Bevestigingsmodal + auto-switch

### Vraag 4: Factory Reset & Backup/Diagnostics
| Option | Description | Selected |
|--------|-------------|----------|
| Factory Reset wist alles + tokens altijd redacted | Backups bevatten gedeelde settings zonder secrets | ✓ |
| Factory Reset wist alleen actief profiel | Aparte knop voor alles | |
| Jij beslist | Volg Phase 34 privacy.py | |

**User's choice:** Factory Reset wist alles + tokens altijd redacted

### Vraag 5: Duplicaat-accounts & maximum
| Option | Description | Selected |
|--------|-------------|----------|
| Unieke user_id + max 5 profielen | Her-autoriseren werkt bestaand profiel bij | ✓ |
| Onbeperkt zonder duplicaat-check | Geen limiet | |
| Max 2 profielen | Simpele A/B toggle | |

**User's choice:** Unieke user_id + max 5 profielen

### Vraag 6: Offline mutation outbox
| Option | Description | Selected |
|--------|-------------|----------|
| Namespace per profile_id | Synchroniseert zodra dat profiel actief & online is | ✓ |
| Verwijder bij wissel | Verlies offline wijzigingen | |
| Blokkeer profielwissel | Niet wisselen met outbox | |

**User's choice:** Namespace per profile_id

### Vraag 7: Storage Dashboard bij meerdere profielen
| Option | Description | Selected |
|--------|-------------|----------|
| Totaal + uitsplitsing bij 2+ profielen | Geen extra drukte bij 1 profiel | ✓ |
| Alleen totaalverbruik | Geen uitsplitsing | |
| Altijd per-profiel Clear knoppen | Ook bij 1 profiel | |

**User's choice:** Totaal + uitsplitsing bij 2+ profielen

---

## Multi-Account: switcher-UI & engine-wissel

### Vraag 1: UI-presentatie
| Option | Description | Selected |
|--------|-------------|----------|
| Compacte profiel-dropdown in QAM + Accounts-kaart in Settings > General | Avatar via Base64 proxy, Switch, Re-auth, Remove | ✓ |
| Horizontale profiel-pills in QAM | Meer verticale ruimte | |
| Alleen knop in QAM naar Settings | Geen live dropdown | |

**User's choice:** Compacte profiel-dropdown in QAM + Accounts-kaart in Settings > General

### Vraag 2: Technisch gedrag bij wissel
| Option | Description | Selected |
|--------|-------------|----------|
| Pauzeer Spotify + wis caches + token/FSM reset + UI refresh | Zonder engine hard te killen tenzij nodig voor auth | ✓ |
| Altijd engine hard herstarten | Langzamer maar verse sessie | |
| Alleen Web API-token wisselen | Muziek laten doorspelen | |

**User's choice:** Pauzeer Spotify + wis caches + token/FSM reset + UI refresh

### Vraag 3: Extra account toevoegen
| Option | Description | Selected |
|--------|-------------|----------|
| Bestaande QR / OAuth PKCE-flow in "Add Account"-modus | Atomisch opslaan na succesvolle /me | ✓ |
| Eerst uitloggen en opnieuw inloggen | Vervangt actief account | |
| Alleen desktopbrowser/localhost | Geen QR | |

**User's choice:** Bestaande QR / OAuth PKCE-flow in "Add Account"-modus

### Vraag 4: Feedback & labels
| Option | Description | Selected |
|--------|-------------|----------|
| Toast "Switched to {name}" + disabled state + optionele lokale nickname | Toont Spotify display_name | ✓ |
| Blocking spinner-modal | Blokkeert hele UI | |
| Stille wissel | Geen toast | |

**User's choice:** Toast "Switched to {name}" + disabled state + optionele lokale nickname

---

## Extra randgevallen

### Lokale cover-art caching
**User's choice:** Hergebruik `IMAGE_CACHE_DIR` (LRU), gehasht op schijf, max 2 MB per embedded cover (grotere covers negeren + placeholder).

### Quick-chords & Like-knop tijdens lokale muziek
**User's choice:** Play/Pause/Prev/Next/Seek/Volume werken identiek; Like (`X`/chord) disabled met toast (`"Not available for local files"`); `Y` toont lokale acties (*Play Next*, *Reveal Path*, *Refresh Metadata*).

### i18n & live Steam Machine verificatie
**User's choice:** Alle nieuwe teksten in alle 9 ondersteunde locales (`TranslationKey`); geïsoleerde `scripts/cdp-tests/` module met tijdelijke dummy MP3/FLAC in `/tmp` (opgeruimd na test) zonder echte gebruikerstokens te raken.

---

## Agent's Discretion
- Exact SQLite table schema and indexes for local track metadata and per-profile namespacing.
- Exact `mpv` / `ffplay` / `gst-launch-1.0` IPC flags for pause/seek/position reporting.
- Exact visual styling of `LocalMusicTab.tsx` and the Accounts card using existing semantic CSS tokens.

## Deferred Ideas
None.
