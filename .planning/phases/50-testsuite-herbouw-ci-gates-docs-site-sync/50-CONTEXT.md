# Phase 50: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync - Context

**Gathered:** 2026-12-20
**Status:** Ready for planning

<domain>
## Phase Boundary

Alle 16 Phase 50 audit-items (`TEST-04`..`TEST-13`, `OPS-09`..`OPS-14`) plus
`P46-FU-03` (Phase 46 validation/security closeout):
- Test-theater verwijderen en de testsuite herbouwen naar echte
  integratie-/unit-tests (`TEST-04`..`TEST-08`, `TEST-10`..`TEST-13`)
- Coverage-gates uitbreiden naar alle Python- en Vitest-lagen (`TEST-08`)
- CI-gates blokkerend maken: ShellCheck, Codacy, file-size budgets,
  import-layering, aangescherpte `check_decky_compliance.py`, ESLint
  `--max-warnings` afbouwen naar 0 (`TEST-09`, `OPS-09`, `OPS-10`)
- Shell-scripts hardenen en docs/site synchroniseren, inclusief een statisch
  Web Dashboard op de site (`OPS-11`..`OPS-14`)
- Live Steam Machine verificatie in twee lagen + Phase 46 closeout
  (`P46-FU-03`)

Nieuwe features vallen buiten deze fase, met één expliciete uitzondering: het
statische Web Dashboard op de site (D-09). Een plugin-web-UI / LAN-bediening
is expliciet géén onderdeel (eigen fase + threat-model nodig). Deckify blijft
een gratis hobbyproject.

</domain>

<decisions>
## Implementation Decisions

### Testsuite-herbouw & coverage-drempels (`TEST-04`..`TEST-13`)
- **D-01:** Test-theater wordt 1-op-1 herschreven naar echte tests, niet
  verwijderd: elk theater-bestand (`test_e2e_requirements.py`,
  `test_century_coverage.py`, statische file-greps, tautologieën, kill-switch/
  fuzz/listener-cleanup tests die niks of het verkeerde assert-en) krijgt een
  echte integratie-/unit-test die hetzelfde gedrag bewijst. Hoogste dekking,
  bewust meer werk in Phase 50.
- **D-02:** Coverage-doel is **100%** over alle lagen: Python inclusief
  `features`, `integrations`, `rpc` en `main.py` (nu uitgesloten, 19 modules
  met 0 tests), Vitest over alle 6 `src/`-lagen (nu alleen `src/core/**` +
  `src/contracts/**`). Alleen expliciet gemotiveerde `# pragma: no cover` /
  `/* v8 ignore */` voor echt onbereikbare platform-code (bijv. SteamOS-only
  branches). Geen stille uitsluitingen; elke ignore draagt een reden in de code.
  — **Reversibility:** costly — 100% als harde gate maakt elke toekomstige
  wijziging test-plichtig; drempels verlagen is daarna een bewuste beslissing,
  geen stille aanpassing.
- **D-03:** Frontend test-harness moderniseren met **jsdom +
  @testing-library/react** voor component-/hook-tests; de 47 frontend-tests
  die nu `react` handmatig mocken migreren naar echte React-lifecycle in plaats
  van index-gebaseerde mocks. `featureKillSwitches.test.tsx` verhuist uit de
  Python-testmap naar `src/` zodat hij onder tsc/eslint valt (`TEST-11`). — **Reversibility:** costly — alle 47 frontend-tests migreren naar jsdom/RTL; terugdraaien betekent de hele harness en gemigreerde tests opnieuw ombouwen.
- **D-04:** VCR-tests worden herschreven tegen Deckify's echte HTTP-clients
  (niet kale `urlopen`); `vcrpy` wordt verplichte dev-dependency in
  `requirements-dev.txt` zodat tests nooit stil skippen bij ontbrekende
  dependency (`TEST-05`).
- **D-05:** `SettingsTab.test.tsx` (3188 regels) wordt gesplitst per sectie
  (`TEST-13`); console.log in fuzz-tests en hardcoded manifest-mocks worden in
  dezelfde ronde opgeruimd.

### CI-gates, ESLint & repo-hygiëne (`TEST-09`, `OPS-09`, `OPS-10`)
- **D-06:** ESLint `--max-warnings` wordt per plan afgebouwd van de huidige
  cap 122 (118 echte warnings, vooral max-lines/complexity) naar **0**. Elke
  plan-stap verlaagt de cap meetbaar; niet in één keer naar 0 forceren, zodat
  CI nooit lang rood staat en god-component-splits (Phase 49) zichtbaar
  meetellen.
- **D-07:** **Alle gates blokkerend:** ShellCheck, Codacy (van non-blocking
  naar blocking), file-size budgets, import-layering, en een aangescherpte
  `check_decky_compliance.py` die `_root`-gebruik en subprocess-patronen echt
  controleert in plaats van negeert. Codacy-ruis wordt in de fase opgeruimd of
  expliciet gemotiveerd uitgesloten, niet de gate verzwakt. — **Reversibility:** costly — Codacy blocking maakt elke toekomstige PR afhankelijk van Codacy-regels/ruis; terug naar non-blocking verzwakt de gate die deze fase juist hard maakt.
- **D-08:** Interne AI/GSD/audit-bestanden verdwijnen uit de repo-root door ze
  te **verplaatsen naar `docs/internal/`**; er wordt niks verwijderd, de
  geschiedenis blijft intact (`OPS-09`).
### Docs, site & shell-scripts (`OPS-11`..`OPS-14`)
- **D-09:** De dode "Web Dashboard"-sectie op de site wordt **echt gebouwd als
  statisch dashboard**: projectstatus, releases, changelog, docs en
  CI-badges. Expliciet **geen** plugin-web-UI en geen LAN-bediening van
  Deckify via de browser — dat zou een HTTP-server in een `_root`-plugin zijn
  en hoort in een eigen fase met threat-model, niet in Phase 50. De site
  krijgt een strakke CSP; inline `onclick`/`innerHTML` verdwijnen (`OPS-13`). — **Reversibility:** costly — een gebouwd dashboard is publiek zichtbare site-inhoud met eigen onderhoud; verwijderen of vervangen raakt site-structuur, links en badges.
- **D-10:** `install.sh`, `uninstall.sh` en `deploy.sh` worden **volledig
  gehardend**: checksum-verificatie, traversal-bescherming,
  `set -euo pipefail`, traps, en geen hardcoded LAN-IP of `deck:deck`
  credentials meer (`OPS-11`). `install.sh` bouwt voort op de Phase 47
  release-tag + SHA-256 default (D-09 daar); uninstall/deploy worden nu
  meegenomen.
### Live verificatie & Phase 46 closeout (`P46-FU-03`)
- **D-11:** `P46-FU-03` wordt **meegenomen in Phase 50** (niet doorgeschoven
  naar 51): live Steam Machine deploy/CDP-check voor Phase 46,
  `46-VALIDATION.md` uit draft halen en `/gsd-secure-phase 46` draaien, zodat
  de hele hardening-lijn in één fase wordt afgesloten.
- **D-12:** CDP-verificatie op de Steam Machine in **twee lagen**:
  (a) **smoke als blokkerende gate** — deploy, plugin laadt, QAM rendert,
  screenshot als bewijs; vangt de "blanke QAM"-klasse bugs en is snel en
  herhaalbaar; (b) **volledige canary als niet-blokkerende/nightly check** —
  smoke plus playback start, OAuth-status en overlay zichtbaar — zodat
  hardware-flakiness de gewone CI nooit rood zet.

### Agent's Discretion
- Exacte volgorde/waves van de plannen, file-size budget-waarden per laag, en
  welke Codacy-regels gemotiveerd uitgesloten worden, zijn plan-fase keuzes
  zolang D-02 (100%), D-06 (cap naar 0) en D-07 (alles blokkerend) overeind
  blijven.
- Vanzelfsprekende CI-hygiëne (niet apart besproken): verplichte
  CI-checknaam fixen, `security-events: write` scopen in plaats van top-level,
  CI-tools pinnen (consistent met de Phase 47 Actions-pinning), en
  `.coveragerc` krijgt een `fail_under` passend bij D-02 (`OPS-09`, `OPS-10`).
- Vanzelfsprekende docs/site-sync (niet apart besproken): `SECURITY.md` (nu
  verouderd/misleidend), `CHANGELOG.md`, README's en ADR's synchroniseren met
  de echte stand; Node 22 overal (geen 20/22-drift);
  `spotifyd`-fantoomreferenties verwijderen; site root-fallback en dode
  `plugin.json`-check repareren; `check_test_parity` gaten en `bench_suite`
  dummy-meting aanpakken (`OPS-12`..`OPS-14`).

### Process steps and multi-rule decisions
- **D-13 [informational]:** Metadata-sync als klein meeneempunt: `STATE.md`
  op de Phase 49-branch meldt `current_phase: 49` / `status: executing`,
  maar `stopped_at` en de Session Continuity wijzen nog naar Phase 48;
  dat wordt in deze fase rechtgezet.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Audit & Requirements
- `Deckify Complete Audit Report.md` — bronrapport; Phase 50 dekt 16 items
- `.planning/REQUIREMENTS.md` — `TEST-04`..`TEST-13`, `OPS-09`..`OPS-14`,
  `P46-FU-03` met exacte omschrijvingen en ernst
- `.planning/ROADMAP.md` — milestone `v0.9.0-beta.2`, Phase 50:
  "Testsuite-Herbouw, CI-Gates, Docs & Site-Sync" (16 items)

### Testsuite & CI
- `tests/unit/test_e2e_requirements.py`, `tests/unit/test_century_coverage.py`
  — theater-bestanden uit D-01
- `tests/conftest.py` — gedeelde decky-shim (cross-test imports zijn in de
  Phase 47-ronde al deels gefixt, `TEST-12`)
- `.github/workflows/ci.yml` — huidige gates; CI triggert op `main`,
  `muse/**`, `gsd/**` en PR's daarheen
- `scripts/check_decky_compliance.py` — aan te scherpen in D-07

### Voorgaande fases
- `.planning/phases/48-contract-codegen-i18n-unificatie/48-CONTEXT.md` —
  Phase 48 beslissingen (contract/codegen/i18n), compleet op deze branch
- `.planning/phases/49-performance-batterijduur-steamos-ux-stabiliteit-god-componen/49-CONTEXT.md`
  — Phase 49 beslissingen (performance/god-component splits), compleet op
  deze branch

### Docs, site & scripts
- `site/index.html` — dode "Web Dashboard"-sectie, geen CSP, inline
  `onclick`/`innerHTML` (D-09)
- `install.sh`, `uninstall.sh`, `deploy.sh` — hardening-scope D-10
- `SECURITY.md`, `CHANGELOG.md` — sync-scope (Agent's Discretion)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- Bestaande integratietest `tests/integration/test_oauth_socket_e2e.py`
  (Phase 47): echte socket-flow als voorbeeld voor D-01 herschrijvingen
- `tests/conftest.py` decky-stub: basis voor echte unit-tests zonder
  cross-test imports
- CDP-harness (`steam-machine-test` workflow / `scripts/`): basis voor de
  twee-laags verificatie in D-12
- Phase 47 pinning-patronen (Actions op SHA, librespot tarball SHA-256):
  hergebruiken voor CI-tool-pinning (Agent's Discretion)

### Established Patterns
- Stand bij aanvang (geverifieerd 2026-12-20): basis is
  `gsd/phase-49-performance-batterijduur-steamos-ux-stabiliteit-god-componen`
  head `d240acc9` (92 commits vóór `main` `9347473f`); Phase 47 + 47.5
  gemerged naar `main` (PR #30), hardware-UAT gedaan (47: 29 passed /
  2 skipped, 47.5: 12 passed), Phase 48 en 49 compleet op deze branch.
  Coverage nu Python ~91,6% / Vitest ~92,6%
  tegen 95%-drempel, rood by design; Vitest-scope alleen `src/core/**` +
  `src/contracts/**`, `.coveragerc` zonder `fail_under`, ESLint-cap
  `--max-warnings=122` met 118 warnings.
- `48-CONTEXT.md` en `49-CONTEXT.md` staan op deze branch (niet op `main`);
  plan-fase leest ze als echte paden, zie Canonical References.
- Pure-stdlib Python runtime; dev-dependencies (zoals `vcrpy`, D-04) alleen in
  `requirements-dev.txt`, nooit in `main.py`/`py_modules/`
- Atomaire commits met attribution; gates nooit stilletjes verlagen om CI
  groen te krijgen — rood by design tot de fase het oplost
- Deckify-invarianten blijven gelden: UID-1000 privilege-split,
  `shell=False` argv-lijsten, `LD_LIBRARY_PATH` strippen, Base64 image-proxy
  voor Steam CEF CSP, controller spatial navigation behouden

### Integration Points
- Coverage-config: `.coveragerc` + `vitest.config.ts` <-> CI-workflow gates
- Site (`site/index.html`) <-> GitHub releases/CI-badges voor het statische
  dashboard (D-09); geen runtime-koppeling met de plugin
- Shell-scripts <-> release-pipeline (checksum-verificatie D-10 sluit aan op
  Phase 47 `install.sh` D-09)

</code_context>

<specifics>
## Specific Ideas

- 100% coverage is een bewuste keuze ("Ik wil eigenlijk naar 100%
  alles"), geen audit-eis; ignores alleen met zichtbare motivatie in de code.
- Het Web Dashboard is statisch en informatief; zodra er ooit behoefte is aan
  Deckify bedienen via de browser, is dat een aparte fase met eigen
  threat-model vanwege het `_root`-plugin-oppervlak.
- Smoke blokkeert, canary informeert: hardware-flakiness mag nooit de gewone
  CI rood zetten (D-12).

</specifics>

<deferred>
## Deferred Ideas

- Plugin-web-UI / LAN-bediening van Deckify via de browser — eigen fase met
  threat-model als het ooit gewenst is (zie D-09).
- Spotify geïmporteerde lokale audio streamen — backlog-idee voor na
  v0.9.0-beta.2, geen Phase 50-scope.

### Reviewed Todos (not folded)
- "Monolith decomposition and dead-code inventory"
  (`.planning/todos/pending/monolith-decomposition-inventory.md`) — enige
  match uit `todo.match-phase 50` (score 0.2, alleen keyword "phase");
  bewust niet gevouwen: lage score en monolith/god-component-splits zijn
  Phase 49-scope, niet Phase 50. De andere 2 pending todos matchten niet.

</deferred>

---

*Phase: 50-Testsuite-Herbouw, CI-Gates, Docs & Site-Sync*
*Context gathered: 2026-12-20*
