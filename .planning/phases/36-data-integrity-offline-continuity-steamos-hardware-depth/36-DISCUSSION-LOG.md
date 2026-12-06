# Phase 36: Data Integrity, Offline Continuity & SteamOS Hardware Depth - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-06
**Phase:** 36-Data Integrity, Offline Continuity & SteamOS Hardware Depth
**Areas discussed:** Offline Mutatie-wachtrij & Conflictresolutie, Batterij-bewuste Prefetch & SSD Wear-Leveling, Draagbare Backups (Deck ↔ Steam Machine), SteamOS Modes, TvSplitView, Chords & Game Hysteresis

---

## Offline Mutatie-wachtrij & Conflictresolutie

### Q1: Welke gebruikersacties moeten offline of in Travel Mode worden opgeslagen in de SQLite-mutatiewachtrij?
| Option | Description | Selected |
|--------|-------------|----------|
| Likes, playlist-edits (toevoegen/verwijderen) en lyrics-offsets | Dekt alle user-mutaties uit DATA-01 zonder tijdelijke afspeelstate te vervuilen. | ✓ |
| Alleen likes en lyrics-offsets | Slaat playlist-edits offline over om complexe merge-conflicten te vermijden. | |
| Alles inclusief wachtrij-wijzigingen (queue add/reorder) | Probeert ook de wachtrij bij reconnect naar Spotify te pushen. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Likes, playlist-edits (toevoegen/verwijderen) en lyrics-offsets.

### Q2: Hoe moet de wachtrij worden afgespeeld zodra de verbinding hersteld is (of Travel Mode uitgaat)?
| Option | Description | Selected |
|--------|-------------|----------|
| Automatisch op de achtergrond via TokenBucketScheduler | Synchroniseert stil zodra internet terug is en toont alleen een samenvattende banner/toast. | |
| Vraag eerst om bevestiging | Toont een melding "X offline wijzigingen synchroniseren?" voordat de wachtrij wordt afgespeeld. | ✓ |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Vraag eerst om bevestiging.

### Q3: Waar moet de synchronisatie-bevestiging verschijnen en wat gebeurt er als de gebruiker deze wegklikt?
| Option | Description | Selected |
|--------|-------------|----------|
| Banner/Toast met snelle Sync-knop + beheer in QAM/Settings | Als de gebruiker niet direct reageert, blijft de wachtrij veilig staan voor handmatige sync of wissen. | ✓ |
| Bevestigingsmodal zodra Deckify/QAM wordt geopend | Vraagt direct om te synchroniseren of de wachtrij te negeren. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Banner/Toast met snelle Sync-knop + beheer in QAM/Settings.

### Q4: Hoe moeten conflicten en permanente API-fouten bij replay worden afgehandeld?
| Option | Description | Selected |
|--------|-------------|----------|
| Mutaties compacteren (Like+Unlike heffen elkaar op) + Last-Write-Wins, en permanente 403/404-fouten isoleren | Voorkomt dat één verwijderde playlist de hele wachtrij blokkeert en meldt mislukte items apart. | ✓ |
| Replay pauzeren bij de eerste fout | Stopt verdere synchronisatie tot de gebruiker het probleem oplost of overslaat. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Mutaties compacteren + Last-Write-Wins, en permanente 403/404-fouten isoleren.

---

## Batterij-bewuste Prefetch & SSD Wear-Leveling

### Q1: Hoeveel nummers vooruit in de wachtrij moeten Base64 cover art en LRCLIB-lyrics worden geprefetcht?
| Option | Description | Selected |
|--------|-------------|----------|
| N+1 op batterij, N+2 op netstroom / Steam Machine | Minimale batterij- en rate-limitbelasting onderweg, maar wel directe cover art & lyrics bij skippen. | ✓ |
| Altijd strikt N+1 | Altijd maximaal 1 nummer vooruit prefetchen. | |
| N+3 vooruit | Grotere buffer voor snel skippen, maar meer achtergrondverzoeken. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** N+1 op batterij, N+2 op netstroom / Steam Machine.

### Q2: Bij welke batterij- of Eco-drempel moet achtergrond-prefetching pauzeren?
| Option | Description | Selected |
|--------|-------------|----------|
| Pauzeer onder 20% batterij of wanneer Eco Mode actief is (tenzij op netstroom) | Beschermt de Steam Deck-batterij onderweg; op netstroom/Steam Machine altijd actief. | ✓ |
| Pauzeer alleen wanneer Eco Mode actief is | Negeert batterijpercentage als Eco Mode uit staat. | |
| Pauzeer onder 15% batterij | Iets ruimere marge op batterij. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Pauzeer onder 20% batterij of wanneer Eco Mode actief is (tenzij op netstroom).

### Q3: Hoe moeten frequente SSD-writes in het geheugen worden gebundeld (write coalescing)?
| Option | Description | Selected |
|--------|-------------|----------|
| Batch-flush elke 30–60s + direct bij pauze, nummerwissel, sleep en _unload | Beperkt SSD-slijtage sterk en voorkomt dataverlies bij plotseling afsluiten. | ✓ |
| Alleen event-driven flushen bij pauze, nummerwissel, sleep en _unload | Geen periodieke timer-writes tijdens het afspelen. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Batch-flush elke 30–60s + direct bij pauze, nummerwissel, sleep en _unload.

### Q4: Moeten de schijfquota's voor SSD wear-leveling vaste defaults blijven of ook instelbaar zijn in SettingsTab?
| Option | Description | Selected |
|--------|-------------|----------|
| Veilige defaults + schijfgebruik-indicator & opschoonknop in Settings | Overzichtelijk en geen extra instellingsdrukte. | |
| Instelbare cache-presets in Settings (250 MB / 500 MB / 1 GB) | Handig voor 64 GB eMMC Steam Decks versus grotere NVMe-schijven. | |
| Volledig automatisch onder de motorkap zonder extra UI | Geen UI. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Instelbare cache-presets + free-text aanvulling: *"Wel slider nog bij die vorige"* → Instelbare cache-quota slider (`250 MB` – `1024 MB`, default `500 MB`) met schijfgebruik-indicator & opschoonknop in `SettingsTab`.

---

## Draagbare Backups (Deck ↔ Steam Machine)

### Q1: Wat moet er gebeuren met apparaatspecifieke instellingen bij een import tussen Steam Deck en Steam Machine?
| Option | Description | Selected |
|--------|-------------|----------|
| Lokale hardware-velden behouden | Audio sinks, cachepaden en apparaat-specifieke toggles blijven intact terwijl voorkeuren, EQ, chords, soundtracks, offsets en stats meeverhuizen. | ✓ |
| Alles uit de backup overnemen | Met automatische fallback als een audio sink niet bestaat. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Lokale hardware-velden behouden.

### Q2: Moet backup-import zowel Samenvoegen (Merge) als Vervangen (Overwrite) ondersteunen?
| Option | Description | Selected |
|--------|-------------|----------|
| Keuze bij import: Samenvoegen (Merge) vs. Vervangen (Overwrite) | Merge combineert soundtracks, offsets en stats; Vervangen herstelt exact de backup. | ✓ |
| Alleen Vervangen (Overwrite) met automatische pre-import veiligheidsbackup | Simpel en voorspelbaar. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** *"Recommended maar wel dat de gebruiker precies kan zien wat"* → Merge vs. Overwrite met een heldere preview vooraf van wat er precies wijzigt (plus pre-import veiligheidsbackup).

### Q3: Wat moet er gebeuren als een backupbestand een ongeldige SHA-256 checksum of een onbekende/nieuwere schema-versie heeft?
| Option | Description | Selected |
|--------|-------------|----------|
| Strikt blokkeren bij corrupte SHA-256 checksum of nieuwere onbekende schema-versie | Toont duidelijke foutmelding en raakt huidige data niet aan. | |
| Waarschuwing tonen bij checksum-fout maar een "Toch importeren"-knop aanbieden | Gebruiker kan na waarschuwing toch doorgaan. | ✓ |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Waarschuwing tonen bij checksum-fout maar een "Toch importeren"-knop aanbieden.

### Q4: Moeten game-soundtrackprofielen van games die (nog) niet op het doelapparaat geïnstalleerd zijn behouden blijven bij import?
| Option | Description | Selected |
|--------|-------------|----------|
| Bewaar alle game-profielen + ondersteun export/import via backups-map én ~/Downloads | Handig als de game later op het doelapparaat wordt geïnstalleerd. | ✓ |
| Importeer alleen game-profielen van games die lokaal geïnstalleerd zijn | Filtert niet-geïnstalleerde games weg. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Bewaar alle game-profielen + backups-map én ~/Downloads.

---

## SteamOS Modes, TvSplitView, Chords & Game Hysteresis

### Q1: Hoe moet Deckify schakelen tussen Handheld-weergave en TvSplitView bij dock/undock of HDMI-CEC resolutiewijzigingen?
| Option | Description | Selected |
|--------|-------------|----------|
| Automatisch schakelen naar TvSplitView bij Dock / extern scherm (>= 1080p) + handmatige override-knop in QAM/Modal | Snelle overgang zonder flikkeren, maar altijd zelf bij te sturen. | ✓ |
| Alleen handmatig wisselen | Geen automatische omschakeling. | |
| Volledig automatisch zonder handmatige toggle | Geen override-knop. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Automatisch schakelen naar TvSplitView bij Dock / extern scherm (>= 1080p) + handmatige override-knop in QAM/Modal.

### Q2: Hoe moet Deckify zich aanpassen wanneer het draait in Desktop Mode of op een headless Steam Machine i.p.v. GamepadUI?
| Option | Description | Selected |
|--------|-------------|----------|
| Volledige omgevingsdetectie (GamepadUI vs. Desktop Mode vs. Headless Steam Machine) | Past overlay/chords/scaling aan per modus terwijl Spotify Connect en MPRIS altijd beschikbaar blijven. | ✓ |
| Alleen overlay verbergen buiten GamepadUI | Verder niets aanpassen. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Volledige omgevingsdetectie (GamepadUI vs. Desktop Mode vs. Headless Steam Machine).

### Q3: Hoe moet Deckify omgaan met controller-chords die botsen met SteamOS-systeemshortcuts, game-overlays of andere Decky-plugins?
| Option | Description | Selected |
|--------|-------------|----------|
| Duidelijke conflictwaarschuwing tonen in ChordBindingsCard maar binding toch toestaan (behalve kritieke systeemcombo's) | Voorkomt verrassingen zonder gevorderde gebruikers te beperken. | ✓ |
| Alle conflicten strikt blokkeren | Blokkeert elke botsing. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Duidelijke conflictwaarschuwing tonen in ChordBindingsCard maar binding toch toestaan (behalve kritieke systeemcombo's).

### Q4: Welke hysteresis/debounce moet soundtrack.py & vdf_parser.py gebruiken bij snelle Proton-launcher-overgangen en Non-Steam shortcuts?
| Option | Description | Selected |
|--------|-------------|----------|
| Symmetrische hysteresis (~3s launch-bevestiging + ~3–5s exit-grace period) en stabiele Non-Steam VDF-caching | Voorkomt dat soundtrack/EQ gaat klapperen bij Proton- en third-party launchers. | ✓ |
| Korte debounce (~1s) voor directe wissel | Risico op kortstondig geflikker bij launchers. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Symmetrische hysteresis (~3s launch-bevestiging + ~3–5s exit-grace period) en stabiele Non-Steam VDF-caching.

### Q5: Wat moet er gebeuren als het scherm van Handheld naar TV (of terug) wisselt terwijl het Deckify-venster al open staat?
| Option | Description | Selected |
|--------|-------------|----------|
| Actieve tab, focus-positie en afspeelstatus behouden tijdens dock/undock-overgang tussen Handheld en TvSplitView | Naadloze state-preservatie. | ✓ |
| Bij resolutiewissel terugspringen naar NowPlaying | Reset view. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Actieve tab, focus-positie en afspeelstatus behouden.

### Q6: Hoe moet vdf_parser.py omgaan met Non-Steam shortcuts (bijv. Heroic/Lutris/Emulators) en AppID-verschillen?
| Option | Description | Selected |
|--------|-------------|----------|
| Normaliseer signed/unsigned 32-bit AppIDs, herlaad shortcuts.vdf bij mtime-wijziging, en gebruik titel/exe-matching als fallback | Voorkomt gemiste Non-Steam games bij Proton/Heroic/emulators. | ✓ |
| Alleen strikte unsigned 32-bit AppID-matching uit shortcuts.vdf | Strikter, minder fallback. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Normaliseer signed/unsigned 32-bit AppIDs, herlaad shortcuts.vdf bij mtime-wijziging, en gebruik titel/exe-matching als fallback.

### Q7: Hoe moeten globale controller-chords (input_watch.py) werken op externe controllers en in Desktop Mode?
| Option | Description | Selected |
|--------|-------------|----------|
| Ondersteun zowel Steam Deck-controls als externe USB/BT-controllers (DualSense/Xbox) in GamepadUI/TV, en pauzeer chords in Desktop Mode (tenzij opt-in) | Werkt vanaf de bank op Steam Machine, voorkomt ongelukken op desktop. | ✓ |
| Chords beperken tot de ingebouwde Steam Deck-controller | Geen externe controllers. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Ondersteun zowel Steam Deck-controls als externe USB/BT-controllers in GamepadUI/TV, en pauzeer chords in Desktop Mode (tenzij opt-in).

### Q8: Hoe moet Deckify zich gedragen op een headless Steam Machine of wanneer het HDMI-CEC-scherm uit staat?
| Option | Description | Selected |
|--------|-------------|----------|
| Detecteer headless / TV-uit status en beperk overbodige UI/CDP-polling terwijl librespot, MPRIS en Spotify Connect volledig blijven draaien | Bespaart CPU en voorkomt CEF/CDP-fouten. | ✓ |
| Geen aparte headless-optimalisatie; alles identiek laten draaien | Standaard polling. | |
| Laat jou maar kiezen | Agent discretion. | |

**User's choice:** Detecteer headless / TV-uit status en beperk overbodige UI/CDP-polling terwijl librespot, MPRIS en Spotify Connect volledig blijven draaien.

---

## Agent's Discretion
- Exacte SQLite-outbox kolomnamen, retry-backoff voor tijdelijke netwerkfouten, en exacte stapgrootte van de cache-quota slider (`250 MB` – `1024 MB`).
- Exacte `TvSplitView` dock/CEC-detectiesignalen en exacte 3–5s hysteresis-timers.

## Deferred Ideas
- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — Algemeen historisch onderzoek; buiten scope van Phase 36.
