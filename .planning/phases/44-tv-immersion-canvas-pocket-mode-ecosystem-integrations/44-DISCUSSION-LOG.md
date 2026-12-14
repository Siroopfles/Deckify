# Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-14
**Phase:** 44-TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations
**Areas discussed:** TV Corner Mini-HUD & Spotify Canvas, Pocket Mode & Input Lock, Wake-on-LAN & Home Assistant Webhook/MQTT, Spotify Flatpak 1-Click Installer

---

## TV Corner Mini-HUD & Spotify Canvas

| Option | Description | Selected |
|--------|-------------|----------|
| Uitbreiden van DeckifyOverlay.tsx | Compacte tv-corner modus (altijd zichtbaar/docked-only optie, extra grote tekst, 1-klik toggle) | ✓ |
| Aparte nieuwe overlay-component | Aparte component naast DeckifyOverlay.tsx | |
| Alleen binnen TvSplitView.tsx | Picture-in-Picture hoekweergave | |

**User's choice:** (Recommended) Uitbreiden van DeckifyOverlay.tsx met een compacte tv-corner modus

| Option | Description | Selected |
|--------|-------------|----------|
| Automatisch aan bij docked/TV-modus | Via instelling te overriden, handmatig uit/aan via QAM en Settings | ✓ |
| Altijd handmatig | Alleen via QAM / Settings / chord (nooit automatisch) | |
| Alleen bij verlaten TvSplitView | Automatisch wanneer TvSplitView wordt verlaten terwijl muziek speelt | |

**User's choice:** (Recommended) Automatisch aan bij docked/TV-modus (via instelling te overriden), handmatig uit/aan via QAM en Settings

| Option | Description | Selected |
|--------|-------------|----------|
| Standaard UIT, NowPlayingTab & TvSplitView | Opt-in in Settings, niet in de in-game HUD | ✓ (gecombineerd) |
| Standaard AAN op TV/docked | UIT op handheld | |
| Overal incl. DeckifyOverlay HUD | Inclusief DeckifyOverlay HUD (hogere GPU/batterijlast) | ✓ (gecombineerd) |

**User's choice:** `1 en 3` — standaard UIT (opt-in) in Settings, beschikbaar in `NowPlayingTab`, `TvSplitView` én optioneel in `DeckifyOverlay` HUD.

| Option | Description | Selected |
|--------|-------------|----------|
| Lokale proxy/cache of directe CDP stream-URL | Automatische fallback naar statische album art bij fout of Eco-Mode | ✓ |
| Strikte cache-first op schijf | Geen directe video-stream in CEF | |
| Jij kiest | Beste balans tussen CSP-veiligheid en vloeiende playback | |

**User's choice:** (Recommended) Alleen via lokale proxy/cache of directe CDP stream-URL met automatische fallback naar statische album art bij fout of Eco-Mode

---

## Pocket Mode & Input Lock

| Option | Description | Selected |
|--------|-------------|----------|
| OLED zwart overlay + backlight dimmen | Met automatische herstel-snapshot bij verlaten | ✓ |
| Alleen zwart overlay | Zonder systeemhelderheid aan te raken | |
| Alleen systeemhelderheid/DPMS | Zonder UI-overlay | |

**User's choice:** (Recommended) Volledig zwart OLED-vriendelijk overlay-scherm + schermhelderheid verlagen (met automatische herstel-snapshot bij verlaten)

| Option | Description | Selected |
|--------|-------------|----------|
| QAM, NowPlayingTab en chord | Standaard ongebonden controller chord in chords.ts | ✓ |
| Alleen QAM en chord | Zonder NowPlayingTab knop | |
| Automatisch na inactiviteitstimer | Op batterij naast handmatige knop | |

**User's choice:** (Recommended) Via een optionele knop in QAM, een knop in NowPlayingTab en een instelbare controller chord in chords.ts (standaard ongebonden)

| Option | Description | Selected |
|--------|-------------|----------|
| Input-catch overlay + hold-to-unlock | Bijv. 2s Y of B+A ingedrukt houden; volume/skip chords blijven werken | ✓ |
| Vaste Steam+B of power-knop | Alleen vaste hardware-combinatie | |
| Korte dubbele druk | Minder bescherming tegen per ongeluk indrukken | |

**User's choice:** (Recommended) Ingang locken via een transparant fullscreen input-catch overlay met hold-to-unlock (bijv. 2s Y of B+A ingedrukt houden) terwijl volume/skip chords blijven werken

| Option | Description | Selected |
|--------|-------------|----------|
| Handheld aanbevolen, overal beschikbaar | Nooit automatisch activeren tijdens game of docked | ✓ |
| Alleen handheld Steam Deck | Verbergen op Steam Machine | |
| Alle systemen zonder beperking | Geen onderscheid | |

**User's choice:** (Recommended) Alleen op handheld/batterij aanbevolen maar overal beschikbaar; nooit automatisch activeren als een game draait of docked is

---

## Wake-on-LAN & Home Assistant Webhook/MQTT

| Option | Description | Selected |
|--------|-------------|----------|
| Pure-stdlib UDP magic packet zender | Naam + MAC + broadcast IP/poort, met status/ping check en knop in DevicesTab/Settings | ✓ |
| Simpel enkel MAC-adres veld | Zonder ping/status check | |
| Volledige companion REST-API | Tussen twee Deckify-instanties | |

**User's choice:** (Recommended) Pure-stdlib UDP magic packet zender voor geconfigureerde MAC-adressen (naam + MAC + broadcast IP/poort) met status/ping check en knop in DevicesTab/Settings

| Option | Description | Selected |
|--------|-------------|----------|
| Beide: HTTP POST Webhook & MQTT 3.1.1 | Pure-stdlib Python, geen paho-mqtt | ✓ |
| Alleen HTTP POST Webhook | Simpelst | |
| Alleen MQTT publisher | Home Assistant entities | |

**User's choice:** (Recommended) Beide ondersteunen via pure-stdlib Python: HTTP POST Webhook (JSON) én minimale MQTT 3.1.1 TCP publisher (zonder paho-mqtt)

| Option | Description | Selected |
|--------|-------------|----------|
| Play/Pause/Stop, track, volume, game | Met debounce & optionele privacy-redaction | ✓ |
| Alleen play/pause en track-change | Minimale events | |
| Alles incl. 1s progress-ticks | Veel netwerkverkeer | |

**User's choice:** (Recommended) Play/Pause/Stop, track-change (titel/artiest/album/duur), volume-change en actieve game start/stop (met debounce & optionele privacy-redaction)

| Option | Description | Selected |
|--------|-------------|----------|
| Standaard UIT, LAN/RFC1918/localhost | Optionele bearer token / MQTT user+pass (0o600, nooit gelogd/Diagnostics Zip) | ✓ |
| Ook publieke HTTPS-endpoints | Zonder waarschuwing | |
| Zonder authenticatievelden | Alleen lokaal vertrouwd netwerk | |

**User's choice:** (Recommended) Standaard UIT (opt-in), alleen lokaal/LAN netwerk (RFC1918/localhost standaard) met optionele bearer token / MQTT user+pass (0o600, nooit gelogd of in Diagnostics Zip)

---

## Spotify Flatpak 1-Click Installer

| Option | Description | Selected |
|--------|-------------|----------|
| UID 1000 `--user` install | `flatpak install --user -y flathub com.spotify.Client` zonder sudo/root, LD_LIBRARY_PATH gestript | ✓ |
| System-wide `--system` | Vereist hogere rechten/polkit | |
| Alleen detectie + commando | Geen in-app installatie | |

**User's choice:** (Recommended) Als UID 1000 user `deck` via `flatpak install --user -y flathub com.spotify.Client` (zonder sudo/root, met LD_LIBRARY_PATH gestript)

| Option | Description | Selected |
|--------|-------------|----------|
| Live geparsede voortgangsbalk + annuleer | Status, download %, snelheid/stap + automatische her-check | ✓ |
| Simpele spinner | Alleen eindmelding | |
| Ruwe terminal-log altijd open | Altijd uitgeklapt | |

**User's choice:** (Recommended) Live geparsede Flatpak stdout/stderr voortgangsbalk (status, download %, snelheid/stap) + annuleerknop en automatische her-check na afloop

| Option | Description | Selected |
|--------|-------------|----------|
| Settings > Playback & Engine + Onboarding | Wanneer `com.spotify.Client` niet gevonden wordt | ✓ |
| Alleen Settings > Playback & Engine | Niet in Onboarding | |
| Alleen melding/banner bij CDP | Pas bij inschakelen CDP | |

**User's choice:** (Recommended) In Settings > Playback & Engine (bij engine/Spotify client setup) én in de First-Run Onboarding Wizard wanneer `com.spotify.Client` niet gevonden wordt

---

## Agent's Discretion
- Exact CSS layout, corner padding, and font sizes for `tv-corner` mode in `DeckifyOverlay.tsx`.
- Exact hold-to-unlock duration (`2000ms`), backlight target floor, and sysfs/brightnessctl fallback order for Pocket Mode.
- Exact MQTT 3.1.1 packet framing/QoS 0 reconnect backoff and Home Assistant payload field naming.
- Exact `flatpak` stdout/stderr regex parsing for download progress percentage and Flathub remote check handling.
- Exact placement of Wake-on-LAN and Webhook/MQTT cards within existing `SettingsTab` categories.

## Deferred Ideas
None — discussion stayed within phase scope.
