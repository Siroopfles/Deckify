# Phase 45: Safe Mode Recovery, Layout Portability & Live Verification - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-14
**Phase:** 45-Safe Mode Recovery, Layout Portability & Live Verification
**Areas discussed:** Safe Mode trigger & scope (SAFE-01), Safe Mode UX & herstel (SAFE-01), Layout Export/Import scope (SAFE-02), Live verificatie & CI-matrix (LIVE-01)

---

## Safe Mode trigger & scope (SAFE-01)

| Option | Description | Selected |
|--------|-------------|----------|
| Begeleide diagnostische toggle (handmatig bevestigen) | Safe Mode draait eerst diagnostische checks op FeatureRegistry, CDP 9229, PipeWire, SQLite/settings & recent error log, markeert alleen aantoonbaar falende modules als verdacht, en schakelt ze pas uit na bevestiging door de gebruiker. | ✓ |
| Alleen read-only diagnose + losse kill-switch knoppen | Geen bulk 'Activeer Safe Mode' actie; de gebruiker klikt zelf per verdachte module op uitschakelen in Modules & Advanced. | |
| Automatisch uitschakelen bij opstartcrash | Als Deckify bij startup een defecte module detecteert, wordt deze direct en persistent uitgezet in settings.json zonder eerst om bevestiging te vragen. | |

**User's choice:** Begeleide diagnostische toggle (handmatig bevestigen)

| Option | Description | Selected |
|--------|-------------|----------|
| Geblokkeerd met uitleg + optionele 'Geavanceerde override' | Toon duidelijk dat er geen module-fouten zijn gevonden en adviseer niet blind alles uit te zetten, maar bied desnoods een uitklapbare handmatige override-sectie voor power-users. | ✓ |
| Strikt geblokkeerd (geen disable) | Als geen enkele check een oorzaak vindt, kan Safe Mode niets uitschakelen en toont het alleen het gezonde rapport plus 'Export Diagnostics Zip'. | |
| Altijd alle optionele modules uitschakelen | Ook bij een gezond rapport mag één klik alle 12 optional features tijdelijk uitzetten. | |

**User's choice:** Geblokkeerd met uitleg + optionele 'Geavanceerde override'

---

## Safe Mode UX & herstel (SAFE-01)

| Option | Description | Selected |
|--------|-------------|----------|
| System & Storage kaart + subtiele QAM-waarschuwing bij quarantine | Primaire UI in SystemStorageCategory (naast PrivacyDiagnosticsCard / Modules & Advanced); bij een daadwerkelijk gequarantined module in FeatureRegistry toont de QAM een compacte banner met link naar Safe Mode. | ✓ |
| Alleen in System & Storage (SettingsTab) | Houd de QAM volledig rustig en zet diagnose + herstel alleen bij Modules & Advanced / Privacy & Diagnostics. | |
| Ook als blokkerende popup bij het openen van de modal | Toon automatisch een modal-dialoog zodra er een gequarantined module is. | |

**User's choice:** System & Storage kaart + subtiele QAM-waarschuwing bij quarantine

| Option | Description | Selected |
|--------|-------------|----------|
| Persoonlijke pre-Safe-Mode snapshot + 1-klik herstel | Sla de exacte feature_kill_switches van vóór Safe Mode op; bij 'Verlaat Safe Mode' kan de gebruiker alle destijds actieve modules in één keer herstellen of ze per stuk weer aanzetten. | ✓ |
| Alles weer inschakelen (reset naar default true) | Bij het verlaten van Safe Mode worden alle 12 optional features automatisch op true gezet. | |
| Geen snapshot, alleen handmatig per toggle | De gebruiker zet zelf via Modules & Advanced één voor één weer aan wat nodig is. | |

**User's choice:** Persoonlijke pre-Safe-Mode snapshot + 1-klik herstel

---

## Layout Export/Import scope (SAFE-02)

| Option | Description | Selected |
|--------|-------------|----------|
| Uitbreiding van bestaande BackupManagerCard / backup.py v2 | Hergebruik SHA-256 checksum, secret redaction en atomic writes; voeg een dedicated 'Layout & Device Profile' export/import modus toe naast de volledige backup. | ✓ |
| Volledig losse module & aparte kaart in System & Storage | Schrijf een nieuw layout_portability.py bestand los van backup.py v2 met eigen JSON-formaat en UI-kaart. | |
| Alleen een extra checkbox op de bestaande backup-export | Geen aparte import-preview of modus; alleen een filter-vinkje tijdens exporteren. | |

**User's choice:** Uitbreiding van bestaande BackupManagerCard / backup.py v2

| Option | Description | Selected |
|--------|-------------|----------|
| UI/layout + apparaatprofiel met veilige hardware-filter | Exporteert overlay/TV Mini-HUD, TV Split-View, theme/accent, Steam Menu-positie, chord-bindings, pinned playlists & taal; audio sink/offline pad/tokens/secrets worden nooit blind overschreven (alleen optioneel meegenomen met preview-bevestiging). | ✓ |
| Strikt alleen visuele layout-keys | Alleen HUD-positie, TV-modus, accent/theme, taal en Steam Menu-positie (zonder chords of pinned playlists). | |
| Alles inclusief hardware-specifieke audio sinks & dock-instellingen | Overschrijf direct dock_target_sink, EQ en offline pad bij import (risico op mismatch tussen Steam Deck en Steam Machine). | |

**User's choice:** UI/layout + apparaatprofiel met veilige hardware-filter

---

## Live verificatie & CI-matrix (LIVE-01)

| Option | Description | Selected |
|--------|-------------|----------|
| Nieuwe modulaire CDP-module 25-phase45-safe-mode-layout.mjs + volledige bundle-run | Voeg een read-only CDP-test toe voor Safe Mode diagnostiek & Layout export/import preview, herbouw scripts/cdp-bundle.mjs en draai de volledige suite tegen de Steam Machine (met duidelijke skip-reden als een optionele service ontbreekt). | ✓ |
| Alleen de nieuwe Phase 45 CDP-test + SSH smoke checks | Draai niet de eerdere 01..24 modules opnieuw om tijd te besparen. | |
| Alleen offline unit tests en CI-gates (live Steam Machine uitstellen) | Verifieer niet live op de Steam Machine in deze fase. | |

**User's choice:** Nieuwe modulaire CDP-module 25-phase45-safe-mode-layout.mjs + volledige bundle-run

| Option | Description | Selected |
|--------|-------------|----------|
| Read-only PASS/SKIP met expliciete reden | Hardware-/service-afhankelijke checks (bijv. mic, Bluetooth, Flatpak install, destructive cleaner) blijven read-only op de Steam Machine en rapporteren SKIP + reden in plaats van vals groen of destructieve acties. | ✓ |
| Hard falen als een optionele service ontbreekt | Ook als een externe service niet geïnstalleerd is, moet LIVE-01 rood worden. | |
| Destructieve tests toestaan op live data | Laat tests direct playlists aanpassen of Flatpak herinstalleren op de Steam Machine. | |

**User's choice:** Read-only PASS/SKIP met expliciete reden

---

## Agent's Discretion

- Exact diagnostic check thresholds (recent log lines scanned, error-pattern heuristics linking errors to `OPTIONAL_FEATURE_IDS`).
- Exact JSON envelope discriminator field name inside `backup.py` v2 while keeping full backward compatibility with full-profile backups.
- Exact visual layout of Safe Mode diagnostic rows, collapsible override section, and Layout import preview table.
- Exact `SKIP` reason wording inside `25-phase45-safe-mode-layout.mjs`.

## Deferred Ideas

None — discussion stayed within phase scope.
