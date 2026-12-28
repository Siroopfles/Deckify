# Phase 50: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-20
**Phase:** 50-Testsuite-Herbouw, CI-Gates, Docs & Site-Sync
**Areas discussed:** Testsuite-herbouw & coverage-drempels (TEST-04..13), CI-gates, ESLint & repo-hygiëne (TEST-09, OPS-09, OPS-10), Docs, site/index.html & shell-scripts (OPS-11..14), Live verificatie & P46-FU-03 scope

> Discuss-provenance (eerlijk genoteerd): de discuss is gestart in Antigravity
> (`/gsd-discuss-phase 50`, Gemini Helium) op 2026-12-20, maar de 5-uurlijkse
> quota liep op halverwege gebied 1. De discuss is daarna afgemaakt met
> Kippie/Muse in de Deckify-chat, met dezelfde vier gebieden. Beslissingen
> D-01 t/m D-05 komen uit het Antigravity-deel, D-06 t/m D-12 uit het
> Muse-deel, D-13 [informational] is een processtap. Opties hieronder zijn
> letterlijk zoals aangeboden; waar het Antigravity-transcript de niet-gekozen
> opties niet toont, staat dat er eerlijk bij in plaats van verzonnen opties.

---

## Gebiedsselectie (Antigravity)

| Option | Description | Selected |
|--------|-------------|----------|
| Testsuite-herbouw & coverage-drempels (TEST-04..13) | Verwijderen test-theater, RTL/jsdom vs. lichte mock-harness, en nieuwe coverage-drempels bij uitbreiding naar alle modules | ✓ |
| CI-gates, ESLint & repo-hygiëne (TEST-09, OPS-09, OPS-10) | Blokkerende gates (ShellCheck, Codacy, --max-warnings=0, file-size budgets) en omgang met interne audit/GSD-bestanden in repo-root | ✓ |
| Docs, site/index.html & shell-scripts (OPS-11..14) | "Web Dashboard"-sectie en CSP op site/index.html, install/uninstall/deploy hardening en spotifyd/LAN-IP opschoning | ✓ |
| Live verificatie & P46-FU-03 scope | Combineren van Phase 46 validation/secure closeout, Node 20→22, en Steam Machine CDP/canary-verificatie | ✓ |

**User's choice:** Alle vier de gebieden bespreken, te beginnen met Testsuite-herbouw & coverage-drempels.

---

## Testsuite-herbouw & coverage-drempels (TEST-04..13) — Antigravity-deel

| Option | Description | Selected |
|--------|-------------|----------|
| Herschrijf elk theater-bestand 1-op-1 naar echte integratie-/unit-tests | Hoogste dekking maar veel extra werk in Phase 50 | ✓ |

**User's choice:** Herschrijf elk theater-bestand 1-op-1 naar echte integratie-/unit-tests.
**Notes:** Niet-gekozen opties staan niet in het bewaarde Antigravity-transcript en zijn daarom niet gereconstrueerd. Betreft test_e2e_requirements.py, test_century_coverage.py, statische file-greps en tautologieën. → D-01.

**User's choice (vrije tekst):** "Ik wil eigenlijk naar 100% alles" — op de vraag welke coverage-drempels CI moet afdwingen zodra Python (features, integrations, rpc, main.py) en Vitest (alle 6 src/-lagen) volledig meetellen.
**Notes:** Vastgelegd als 100% over alle lagen, alleen expliciet gemotiveerde `# pragma: no cover` / `/* v8 ignore */` voor onbereikbare platform-code. → D-02.

| Option | Description | Selected |
|--------|-------------|----------|
| (Recommended) Voer jsdom + @testing-library/react in voor component-/hook-tests en verplaats featureKillSwitches.test.tsx naar src/ | Echte React-lifecycle i.p.v. index-gebaseerde mocks | ✓ |

**User's choice:** jsdom + @testing-library/react invoeren, featureKillSwitches.test.tsx naar src/.
**Notes:** Niet-gekozen opties staan niet in het bewaarde transcript. Betreft de 47 frontend-tests die react handmatig mocken. → D-03.

| Option | Description | Selected |
|--------|-------------|----------|
| (Recommended) Herschrijf VCR-tests tegen Deckify's echte HTTP-clients, zet vcrpy als verplichte dev-dependency in requirements-dev.txt (geen stille skips) en splits SettingsTab.test.tsx per sectie | VCR (TEST-05) + 3188-regelige SettingsTab.test.tsx (TEST-13) in één vraag | ✓ |

**User's choice:** VCR herschrijven tegen echte HTTP-clients, vcrpy verplichte dev-dependency, SettingsTab.test.tsx splitsen per sectie.
**Notes:** Niet-gekozen opties staan niet in het bewaarde transcript; quota liep direct na deze keuze op. → D-04 en D-05.

---

## CI-gates, ESLint & repo-hygiëne (TEST-09, OPS-09, OPS-10) — Muse-deel

| Option | Description | Selected |
|--------|-------------|----------|
| Afbouwen: cap omlaag per plan tot 0 | ESLint --max-warnings per plan verlagen vanaf cap 122 / 118 warnings, zodat elke split meetbaar iets oplevert en CI nooit lang rood staat | ✓ |
| In één keer naar --max-warnings=0 | Alle 118 warnings in Phase 50 wegwerken, ook als splits naar voren gehaald moeten worden | |

**User's choice:** Afbouwen: cap omlaag per plan tot 0. → D-06.

| Option | Description | Selected |
|--------|-------------|----------|
| Alles blokkerend: ShellCheck, Codacy, file-size, layering | ShellCheck, Codacy, file-size budgets en import-layering allemaal als harde gate | ✓ |
| ShellCheck + compliance blokkerend, Codacy rapporterend | Gates die Deckify-invarianten bewaken zijn hard, Codacy blijft advies | |

**User's choice:** Alles blokkerend: ShellCheck, Codacy, file-size, layering. → D-07.

| Option | Description | Selected |
|--------|-------------|----------|
| Verplaatsen naar docs/internal/, niks verwijderen | Interne AI/GSD/audit-bestanden uit repo-root verplaatsen, geschiedenis intact | ✓ |
| Verwijderen uit repo, geschiedenis blijft in git | Schoonste root, inhoud alleen nog in git-geschiedenis | |

**User's choice:** Verplaatsen naar docs/internal/, niks verwijderen. → D-08.

---

## Docs, site & shell-scripts (OPS-11..14) — Muse-deel

| Option | Description | Selected |
|--------|-------------|----------|
| Web Dashboard-sectie verwijderen van de site | Site belooft alleen wat Deckify echt doet, CSP strak | |
| Web Dashboard echt bouwen in fase 50 | Dode sectie alsnog echt bouwen | ✓ |

**User's choice:** Web Dashboard echt bouwen in fase 50.

| Option | Description | Selected |
|--------|-------------|----------|
| Statisch dashboard op de site: status, releases, docs | Projectstatus, releases, changelog, docs, CI-badges; geen nieuwe runtime-code | ✓ |
| Web-UI vanuit de plugin: Deckify bedienen via browser | HTTP-server in _root-plugin, auth/CSP/threat-model nodig | |

**User's choice:** Statisch dashboard op de site: status, releases, docs. → D-09.
**Notes:** Plugin-web-UI expliciet uitgesloten; dat hoort in een eigen fase met threat-model.

| Option | Description | Selected |
|--------|-------------|----------|
| Volledig hardenen: checksum, traversal, pipefail, geen LAN-IP/creds | install.sh/uninstall.sh/deploy.sh allemaal volledig hardenen | ✓ |
| Alleen kritiek: hardcoded creds en LAN-IP eruit | Rest van de scripts laten zoals het is | |

**User's choice:** Volledig hardenen: checksum, traversal, pipefail, geen LAN-IP/creds. → D-10.

---

## Live verificatie & P46-FU-03 scope — Muse-deel

| Option | Description | Selected |
|--------|-------------|----------|
| P46-FU-03 meenemen in fase 50 | Hele hardening-lijn in één fase afsluiten | ✓ |
| P46-FU-03 naar fase 51 | Past thematisch bij UAT/verification-closure fase | |

**User's choice:** P46-FU-03 meenemen in fase 50. → D-11.

| Option | Description | Selected |
|--------|-------------|----------|
| CDP-smoke: deploy, plugin laadt, QAM rendert, screenshot | Snel, herhaalbaar, vangt blanke-QAM-bugs | ✓ |
| Volledige canary: smoke + playback + OAuth + overlay | Meer bewijs, meer onderhoud/flakiness | ✓ |

**User's choice:** "Allebei? kan dat" — beide lagen: smoke als blokkerende gate, volledige canary als niet-blokkerende/nightly check. → D-12.

---

## Agent's Discretion

- Exacte volgorde/waves van de plannen, file-size budget-waarden per laag, en welke Codacy-regels gemotiveerd uitgesloten worden (zolang D-02, D-06 en D-07 overeind blijven).
- Vanzelfsprekende CI-hygiëne, niet apart besproken: verplichte CI-checknaam fixen, `security-events: write` scopen, CI-tools pinnen, `.coveragerc` fail_under passend bij D-02.
- Vanzelfsprekende docs/site-sync, niet apart besproken: SECURITY.md/CHANGELOG/README/ADR-sync, Node 22 overal, spotifyd-fantoomrefs verwijderen, site root-fallback en dode plugin.json-check repareren, check_test_parity-gaten en bench_suite dummy-meting aanpakken.
- Metadata-sync van STATE.md (Phase 47/47.5 UAT/merge) als processtap: D-13 [informational] in CONTEXT.md.

## Deferred Ideas

- Plugin-web-UI / LAN-bediening van Deckify via de browser — eigen fase met threat-model als het ooit gewenst is.
- Spotify geïmporteerde lokale audio streamen — backlog-idee voor na v0.9.0-beta.2.
- Reviewed todo, bewust niet gevouwen: "Monolith decomposition and dead-code inventory" (todo.match-phase 50, score 0.2; Phase 49-scope).
