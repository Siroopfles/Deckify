# Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-13
**Phase:** 41-Playlist Studio, Discovery, Lyrics & Podcasts
**Areas discussed:** Playlist Cleaner (LIB-01), Zoek/Sort & Audio-Badges (LIB-02, LIB-03), Smart Shuffle & Release Radar (LIB-04), Podcast Chapters & NetEase Lyrics (LIB-05)

---

## Playlist Cleaner (LIB-01)

### Q1: Duplicate matching policy
| Option | Description | Selected |
|--------|-------------|----------|
| Exacte URI/ID + optionele 'Fuzzy match' toggle | Standaard alleen exacte dubbele Spotify track-ID's/URI's, met een schakelaar in de cleaner-modal om ook zelfde titel + artiest + duur (±2s) te markeren | ✓ |
| Alleen exacte track-ID/URI | Veiligst en snelst; laat album- en single-versies met rust | |
| Altijd exact + zelfde titel/artiest/duur (±2s) | Direct alle praktische duplicaten in één scan | |

**User's choice:** Exacte URI/ID + optionele 'Fuzzy match' toggle

### Q2: Which copy to keep
| Option | Description | Selected |
|--------|-------------|----------|
| Eerste (oudste) positie behouden | Behoudt de vroegste plek/toevoegdatum in de playlist | |
| Nieuwste kopie behouden | Behoudt de meest recent toegevoegde versie | |
| Keuze in modal (Eerste / Nieuwste) | Gebruiker kiest met een compacte toggle in de preview welke kopie blijft staan | ✓ |

**User's choice:** Keuze in modal (Eerste / Nieuwste)

### Q3: Dead / unplayable tracks handling
| Option | Description | Selected |
|--------|-------------|----------|
| Apart tab/sectie in dezelfde modal, standaard UITgevinkt | Alleen expliciet verwijderen met waarschuwing | ✓ |
| Standaard aangevinkt samen met duplicaten | Eén klik ruimt beide op na bevestiging | |
| Alleen markeren/exporteren, niet verwijderen | Handmatig in Spotify vervangen | |

**User's choice:** Apart tab/sectie in dezelfde modal, standaard UITgevinkt

### Q4: Entry point and Undo safety
| Option | Description | Selected |
|--------|-------------|----------|
| CollectionActionModal + snapshot in SQLite voor eenmalige 'Undo' toast | Start vanuit bewerkbare playlist menu, altijd preview + confirm-modal, tijdelijke Undo | ✓ |
| Alleen preview + confirm-modal (geen Undo-snapshot) | Direct definitief na bevestiging | |
| Zowel in CollectionActionModal als knop in playlist-header | Makkelijker vindbaar, drukker op 1280×800 | |

**User's choice:** CollectionActionModal + snapshot in SQLite voor eenmalige 'Undo' toast

---

## Zoek/Sort & Audio-Badges (LIB-02, LIB-03)

### Q1: Filter bar layout & loading
| Option | Description | Selected |
|--------|-------------|----------|
| Compacte filterbalk (geen autofocus) + client-side op geladen tracks | Zoekveld (OSK na A), Clear X, sorteer-dropdown asc/desc | ✓ |
| Verborgen achter een 'Filter' toggle-knop in de header | Ruimer, extra klik | |
| Automatisch de hele playlist volledig inladen bij sorteren | Nauwkeuriger bij 500+ tracks, 429-risico | |

**User's choice:** Compacte filterbalk (geen autofocus) + client-side op geladen tracks

### Q2: Persistence on playlist switch
| Option | Description | Selected |
|--------|-------------|----------|
| Zoektekst resetten bij wisselen; sorteervolgorde per sessie onthouden | Voorkomt lege gefilterde lijst bij wisselen | ✓ |
| Alles resetten naar standaard | Altijd voorspelbare volgorde | |
| Sorteervoorkeur opslaan per playlist in SQLite | Blijvende sortering tussen herstarts | |

**User's choice:** Zoektekst resetten bij wisselen; sorteervolgorde per sessie onthouden

### Q3: BPM/Energy/Key badges & 403 fallback
| Option | Description | Selected |
|--------|-------------|----------|
| Spotify audio-features + SQLite cache + subtiel verbergen bij 403 | Compacte badges op NowPlayingTab | ✓ |
| Camelot Key notatie gebruiken (bijv. '12B') | DJ-stijl notatie | ✓ |
| Externe fallback (bijv. ReccoBeats/GetSongBPM) bij 403 | Extra fallback voor Dev-Mode apps | ✓ |

**User's choice:** `1,2 en 3` (all three combined: Spotify primary + SQLite cache + graceful hide, both Standard & Camelot notation via toggle, optional toggleable external fallback)

### Q4: Playlist tempo/energy filter UI
| Option | Description | Selected |
|--------|-------------|----------|
| Compacte mood/tempo filter-pills | D-pad vriendelijk | |
| Exacte BPM-range presets | Negeert Energy | |
| Uitgebreide filter-modal met BPM min/max en Energy slider | Meest flexibel, meer klikken | ✓ |

**User's choice:** Uitgebreide filter-modal met BPM min/max en Energy slider

---

## Smart Shuffle & Release Radar (LIB-04)

### Q1: Smart Shuffle activation & execution
| Option | Description | Selected |
|--------|-------------|----------|
| Client/backend-side shuffled queue + SQLite historie per profile_id | Aparte Smart Shuffle knop naast normale Shuffle | ✓ |
| Vervangt de normale Shuffle-knop automatisch | Eén knop voor beide | |
| Actieve queue live blijven bijsturen via next-track skipping | Extra API-calls / 429-risico | |

**User's choice:** Client/backend-side shuffled queue + SQLite historie per profile_id

### Q2: Short playlist fallback
| Option | Description | Selected |
|--------|-------------|----------|
| Langst-niet-afgespeelde tracks eerst als fallback + korte toast | Muziek stopt nooit | ✓ |
| Strikte 24u uitsluiting | Stopt zodra alles gespeeld is | |
| Automatisch resetten zodra >80% gespeeld is | Wist 24u-venster | |

**User's choice:** Langst-niet-afgespeelde tracks eerst als fallback + korte toast

### Q3: New Drops placement
| Option | Description | Selected |
|--------|-------------|----------|
| Nieuwe sectie 'New Drops' in DiscoveryTab + 6-uurs SQLite cache (lazy fetch) | Naast bestaande CDP Release Radar mix | ✓ |
| Vervang de bestaande CDP Release Radar kaart | Verliest Spotify mix | |
| Alleen tonen als fallback wanneer CDP offline is | Inconsistent overzicht | |

**User's choice:** Nieuwe sectie 'New Drops' in DiscoveryTab + 6-uurs SQLite cache (lazy fetch)

### Q4: Followed artists scan cap
| Option | Description | Selected |
|--------|-------------|----------|
| Top/meest recente 30 gevolgde artiesten | Snel en 429-veilig | |
| Max 50 gevolgde artiesten + voortgang | Completer | |
| Alleen 14 dagen, onbeperkt | Hoog 429-risico | |

**User's choice:** Free text — *"Ik wil eigenlijk gewoon alle gevolgde artiesten kan dat"*
**Notes:** Resolved via incremental background pagination using `TokenBucketScheduler` (background priority, HTTP 429 `Retry-After` & circuit breaker), per-artist SQLite cache (6h TTL), and a subtle progress indicator.

---

## Podcast Chapters & NetEase Lyrics (LIB-05)

### Q1: Podcast chapters source & UI
| Option | Description | Selected |
|--------|-------------|----------|
| Verticale markers op ProgressScrubBar + huidige hoofdstuknaam + opvouwbare hoofdstukkenlijst | Lokaal uit episode-description, 0 extra API calls | ✓ |
| Alleen verticale markers + tooltip tijdens scrubben | Compact, geen overzicht | |
| Markers + L2/R2 naar vorig/volgend hoofdstuk | Wijzigt bestaand ±15s gedrag | |

**User's choice:** Verticale markers op ProgressScrubBar + huidige hoofdstuknaam + opvouwbare hoofdstukkenlijst

### Q2: NetEase klyric/tlyric rendering
| Option | Description | Selected |
|--------|-------------|----------|
| Karaoke highlight (klyric) + dual-line vertaling (tlyric) met compacte toggles | 0 extra requests, naast/i.p.v. CJK-romanisatie | ✓ |
| Alleen vertaling op actieve regel | Minimalistisch | |
| Vertaling vervangt originele regel | Mist origineel | |

**User's choice:** Karaoke highlight (klyric) + dual-line vertaling (tlyric) met compacte toggles

### Q3: Scope of klyric/tlyric views
| Option | Description | Selected |
|--------|-------------|----------|
| Alleen in LyricsTab & TV Split-View (HUD ongewijzigd) | Beschermt in-game Gamescope HUD | ✓ |
| Ook optionele vertaalregel in HUD | Extra regel in compact HUD | |

**User's choice:** Alleen in LyricsTab & TV Split-View (HUD ongewijzigd)

### Q4: Default state of tlyric translation toggle
| Option | Description | Selected |
|--------|-------------|----------|
| Standaard UIT, voorkeur blijft behouden | Rustiger default, toggle-pill wanneer beschikbaar | ✓ |
| Standaard AAN wanneer tlyric aanwezig is | Direct zichtbaar | |

**User's choice:** Standaard UIT, voorkeur blijft behouden

---

## Agent's Discretion
- Exact SQLite table names/indexes for audio-features cache, cleaner undo snapshots, smart-shuffle play history, and per-artist New Drops cache.
- Exact regex patterns and edge-case handling for parsing timestamps from podcast episode descriptions.
- Exact visual styling of badges, chapter markers, and `klyric` word-progress highlight using existing semantic CSS tokens.

## Deferred Ideas
None — discussion stayed within phase scope.
