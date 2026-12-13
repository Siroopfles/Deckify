# Phase 39: UI/UX Revamp, Settings Overhaul & QAM Polish - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-13
**Phase:** 39-UI/UX Revamp, Settings Overhaul & QAM Polish
**Areas discussed:** SettingsTab navigatie & zoekbalk, Cache & Storage dashboard, First-Run Onboarding Wizard, QAM-polish & Steam Menu Y-switch, Move to Folder UI, Decky Loader Steam-update onderzoek, OSK-focus & i18n

---

## SettingsTab navigatie & zoekbalk

| Option | Description | Selected |
|--------|-------------|----------|
| Categorie-pills bovenaan (1 categorie tegelijk) | Overzichtelijk voor controller/D-pad, minder focus-scrollen en makkelijker op te delen in losse subcomponenten | ✓ |
| Inklapbare accordeons per categorie | Alle categorie-titels zichtbaar in één verticale lijst | |
| Linkerkolom sub-tabs (2-koloms layout zoals Steam Settings) | Neemt horizontale ruimte weg op het Deck-scherm | |

**User's choice:** Categorie-pills bovenaan (1 categorie tegelijk)
**Notes:** Groepering op basis van 6 categorieën (`General`, `Playback & Engine`, `Audio & DSP`, `Appearance & HUD`, `Controls & Chords`, `System & Storage`); agent mag uitbreiden op basis van echte kaarten. Zoeken gaat over alle categorieën tegelijk (negeert actieve pill, toont categorie-label). Laatste categorie in-memory per sessie. L1/R1 (LB/RB) schakelt tussen pills + D-pad links/rechts (conflicten eerst checken). Opsplitsen in losse categorie-componenten onder `src/features/settings/`.

---

## Cache & Storage dashboard

| Option | Description | Selected |
|--------|-------------|----------|
| Per-cache directe Clear-knop + Confirm Modal alleen voor 'Clear All' en 'Offline / Spotify Client Cache' | Snel voor kleine caches, veilig voor grote downloads | ✓ |
| Bevestigingsmodal voor elke Clear-actie | Extra veilig tegen per ongeluk drukken | |
| Geen modals, alleen directe knoppen + toast | Risicovoller voor offline cache | |

**User's choice:** Per-cache directe Clear-knop met toast; Confirm Modal voor `Clear All` en `Offline / Spotify Client Cache`
**Notes:** Uitgebreide grafische weergave + vrije schijfruimte op `/home/deck` (`os.statvfs`). Categorieën: Image cache, Lyrics (`.lrc`) cache, Spotify client/engine cache, en read-only Offline Downloads samenvatting. Lazy berekenen bij openen van `System & Storage` + handmatige Refresh-knop.

---

## First-Run Onboarding Wizard

| Option | Description | Selected |
|--------|-------------|----------|
| Auto-show bij eerste keer (geen flag + niet ingelogd) + knop in Settings > General | Makkelijk opnieuw te starten | ✓ |
| Alleen bij verse installatie zonder settings.json | Nooit op bestaande installs | |
| Optionele banner bovenaan QAM | Extra UI in QAM | |

**User's choice:** Auto-show bij eerste keer + knop `Run Setup Wizard` in `Settings > General`
**Notes:** 4 stappen (`Taal & Thema` → `Spotify Login` → `Playback Engine` → `Audio Defaults`). Altijd mogen overslaan (`Skip for now` → `onboarding_completed=true`). Gerenderd in de Expanded Modal als gecentreerde wizard-kaart met stap-indicator.

---

## QAM-polish & Steam Menu Y-switch

| Option | Description | Selected |
|--------|-------------|----------|
| Visuele refresh met behoud van alle huidige controls (Steamcord-geïnspireerd) | Strakkere spacing, consistentere sectie-kaarten, scherpere transportknoppen, compacte pinned pills | ✓ |
| Alleen subtiele CSS-tweaks | Zonder layout-aanpassingen | |
| Grotere herindeling van QAM | Secties inklappen/verplaatsen | |

**User's choice:** Visuele refresh met behoud van alle huidige controls; Steam Menu `Y`-knop opent een compact keuzelijstje/dropdown met posities `1–9` (i.p.v. 1 stap per druk).

---

## Move to Folder UI

**User's choice:** Knop `"Move to Folder..."` in `CollectionActionModal` opent compacte picker met bestaande mappen + `"Root (No Folder)"` + `"+ New Folder"`.

---

## Decky Loader Steam-update onderzoek (UI-06)

**User's choice:** Live onderzoek (read-only SSH/logs) en todo afsluiten + compacte read-only Decky Loader / CEF health-regel in `System & Storage`.

---

## Steam Deck On-Screen Keyboard & Search focus

**User's choice:** Geen autofocus op het zoekveld; OSK pas openen na expliciete `A`-druk op de zoekbalk, met `Clear` (`X`) knop zodra er tekst staat.

---

## i18n

**User's choice:** Alle 9 ondersteunde locales direct bijwerken (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) via het typed `TranslationKey` systeem.

---

## the agent's Discretion
- Exacte indeling van kleinere settings-velden over de 6+ categorieën.
- Exacte L1/R1 conflict-afhandeling na inspectie van `DeckifyExpandedModal`.
- Concrete CSS-waarden voor spacing/typografie in QAM-polish binnen bestaande semantic CSS tokens.

## Deferred Ideas
Geen — alles bleef binnen de scope van Phase 39.
