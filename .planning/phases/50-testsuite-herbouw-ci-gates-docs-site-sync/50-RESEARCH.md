# Phase 50: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync - Research

**Researched:** 2026-12-20
**Domain:** Testsuite-herbouw (pytest/Vitest), coverage-gates 100%, CI-gates, shell-hardening, statische site + CSP, live CDP-verificatie
**Confidence:** HIGH voor huidige stand in de repo (tree `fd75e404` gelezen); MEDIUM voor aanpak/volgorde; package-versies geverifieerd op registry op onderzoeksdatum

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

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

### Deferred Ideas (OUT OF SCOPE)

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
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| TEST-04 | 0 echte E2E-tests: statische file-greps, tautologieën, gemockte unittests | §Huidige stand TEST-04/06/07; theater-herschrijfaanpak met mapping-tabel per bestand |
| TEST-05 | VCR test kale `urlopen`, skipt stil zonder vcrpy | §VCR: echte clients geïdentificeerd; vcrpy staat al gepind in requirements-dev.txt |
| TEST-06 | Kill-switch/fuzz/listener-cleanup tests assert-en niks/het verkeerde | §Theater; RTL-migratie maakt listener-cleanup echt assert-baar |
| TEST-07 | 876 patches op `._private` + century coverage-padding | §Theater + pragma-/mock-beleid |
| TEST-08 | Coverage sluit Python-lagen + 4/6 src-lagen uit | §Coverage 100%: laag-inventaris met bestandstellingen |
| TEST-09 | Compliance negeert `_root`/subprocess; geen file-size/import-layering; ESLint warn | §Gates |
| TEST-10 | Echte sleeps zonder fake clock; 47 FE-tests mocken react handmatig | §jsdom/RTL + fake-clock patroon |
| TEST-11 | `.tsx`-test in Python-map buiten tsc/eslint | Verplaatsing naar `src/` (D-03); tsconfig include=`src` bevestigd |
| TEST-12 | Cross-test imports, sys.modules-mutaties, no-assert/stale skips, dubbele FE-tests | conftest-stand gelezen; §Theater |
| TEST-13 | Verouderde testnaam, hardcoded manifest-mock, SettingsTab.test 3188r, console.log fuzz | D-05 split-per-sectie aanpak |
| OPS-09 | Verkeerde verplichte CI-checknaam; SECURITY.md verouderd; interne bestanden in root | Checknaam is in ci.yml al gefixt, docs/branch-protection.md niet; root-kandidaten geïdentificeerd |
| OPS-10 | Top-level security-events; ongepinde tools; non-blocking Codacy; geen ShellCheck; cap 122; .coveragerc fail_under uit | Per punt geverifieerd wat nog open staat vs al gefixt in Phase 47/48/49 |
| OPS-11 | install/uninstall/deploy zwaktes, hardcoded LAN-IP/`deck:deck` | Scripts gelezen: grotendeels al gehardend; resterende gaps benoemd |
| OPS-12 | Site root-fallback/dode plugin.json-check; check_test_parity gaten; bench_suite dummy | parity-script gelezen, gaten bevestigd in code |
| OPS-13 | Site mist CSP, inline onclick/innerHTML, dood Web Dashboard; Node-drift; spotifyd-fantoom | site/index.html gelezen (528r); dashboard+CSP aanpak |
| OPS-14 | Node-drift, __pycache__ in release, rollup-musl drift, legacy moduleResolution, .pyc, generate_licenses pipes/CRLF, rel=noopener | tsconfig `moduleResolution: "node"` bevestigd; rest = executor-checklist |
| P46-FU-03 | Live Steam Machine deploy/CDP, 46-VALIDATION uit draft, /gsd-secure-phase 46 | CDP-harness bestaat (`scripts/steam-machine-test.sh`); twee-laags aanpak D-12 |
</phase_requirements>


<architectural_responsibility_map>
## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Python unit/integration/VCR tests | Backend (pytest, offline) | — | Pure-stdlib runtime; echte clients tegen cassettes, geen netwerk |
| Frontend component/hook tests | Browser/Client (jsdom) | — | React-lifecycle in DOM-simulatie; geen echte Steam CEF |
| Coverage-gates 100% | CI | Test-config (`.coveragerc`/`pyproject.toml`, `vitest.config.ts`) | Eén bron van waarheid in config, CI voert alleen uit |
| CI-gates (ShellCheck/Codacy/file-size/layering/compliance) | CI + repo-scripts | — | Scripts in `scripts/` zodat lokaal == CI |
| Shell-hardening install/uninstall/deploy | OS/shell op SteamOS | Release-pipeline | Draait als root/deck op device; checksum tegen release-assets |
| Statisch Web Dashboard + CSP | CDN/Static (GitHub Pages) | — | Geen runtime-koppeling met plugin (D-09); build-time data |
| CDP smoke (blocking) / canary (nightly) | Hardware (Steam Machine) | CI/self-hosted of handmatige gate | Echte CEF/QAM alleen op device te bewijzen |
| P46-FU-03 closeout | Hardware + planning-docs | Security-review | Live check + VALIDATION-promotie + secure-phase |
</architectural_responsibility_map>

<research_summary>
## Summary

Phase 50 is geen greenfield maar een herbouw-op-bestaande-basis: de audit-claims
(TEST-04..13, OPS-09..14) zijn deels al ingehaald door Phase 47/48/49. Geverifieerd
in tree `fd75e404`: `vcrpy==9.4.2` staat al gepind in `requirements-dev.txt`
[VERIFIED: requirements-dev.txt], de CI-job heet al `Python Verification Pyramid`
[VERIFIED: .github/workflows/ci.yml:74], Node is overal 22 in ci.yml, Bandit/Semgrep/
pip-audit/pytest-cov zijn gepind, en install/uninstall/deploy zijn al substantieel
gehardend (checksum+traversal+trap in install.sh, input-validatie in deploy.sh).
De planner moet dus per requirement eerst "nog open vs al gefixt" vastleggen en
alleen de resterende gap plannen — anders wordt werk dubbel gedaan of, erger,
een werkende hardening teruggedraaid.

Wat wél volledig open staat en de kern van de fase is: (1) coverage-scope —
CI meet Python alleen over `core+contracts+domains` met `--cov-fail-under=95`
[VERIFIED: .github/workflows/ci.yml:104] en Vitest alleen over `src/core/**` +
`src/contracts/**` met thresholds 95 en `environment: "node"`
[VERIFIED: vitest.config.ts]; jsdom/@testing-library ontbreken volledig in
package.json [VERIFIED: package.json devDependencies]. (2) Test-theater:
`tests/e2e/test_e2e_requirements.py` (1939 regels, 152 test-methodes, file-greps
via `read_text`) en `tests/unit/test_century_coverage.py` (719 regels) bestaan nog
ongewijzigd; VCR-tests roepen kale `urllib.request.urlopen` aan in plaats van de
echte clients [VERIFIED: tests/integration/test_vcr_spotify.py]. (3) Gates:
Codacy draait met `max-allowed-issues: 2147483647` (non-blocking)
[VERIFIED: .github/workflows/codacy.yml], ESLint-cap is `--max-warnings=122`
[VERIFIED: .github/workflows/ci.yml:33], er is geen ShellCheck-job, geen
file-size budget, geen import-layering, en `check_decky_compliance.py` (117 regels)
controleert alleen manifest/package/lockfile/LICENSE en kijkt niet naar
`flags: ["_root"]` in plugin.json [VERIFIED: plugin.json] of subprocess-patronen.

**Primary recommendation:** Plan in waves van fundering naar gate: eerst
test-infra (jsdom/RTL harness, fake clock, VCR-tegen-echte-clients, parity-fix),
dan theater-herschrijving + coverage-uitbreiding per laag-groep met ratchet
(95 → 100 per laag, pas aan het eind één harde 100%-gate), parallel daaraan
ESLint-cap-afbouw en gates-in-scripts, en als laatste docs/site/shell-restgaps
plus de twee-laags CDP-verificatie met P46-FU-03-closeout. Elke gate wordt eerst
als script in `scripts/` gebouwd (lokaal draaibaar, met eigen tests) en pas
daarna blokkerend in CI aangezet.
</research_summary>

## Huidige Stand per Requirement-gebied (bewijs uit tree/paths)

### Coverage-config: drie bronnen, onderling inconsistent
- `.coveragerc`: `source = py_modules, main`, `omit = tests/*, */node_modules/*`,
  **geen `fail_under`** in `[report]`; `exclude_lines` bevat o.a.
  `pragma: no cover`, `def __repr__`, `raise NotImplementedError`,
  `if __name__ == .__main__.:`, `except ImportError:` [VERIFIED: .coveragerc].
- `pyproject.toml` `[tool.coverage.report]` heeft wél `fail_under = 95` en
  dezelfde source/omit/exclude_lines [VERIFIED: pyproject.toml]. Dubbele config:
  welke wint hangt af van coverage.py's config-zoekvolgorde en van de
  `--cov`-flags in CI; de planner moet dit als één bron consolideren
  (aanbeveling: alleen `pyproject.toml`, `.coveragerc` verwijderen óf omgekeerd,
  maar niet beide) en `fail_under = 100` zetten passend bij D-02. Welke file
  coverage.py feitelijk leest als beide bestaan is [ASSUMED] — executor
  verifieert met `coverage debug config` vóór de consolidatie.
- CI overschrijft alles toch: `--cov=py_modules/core --cov=py_modules/contracts
  --cov=py_modules/domains --cov-fail-under=95` [VERIFIED: ci.yml:104]. Dus
  `features` (27 .py), `integrations` (26 .py), `rpc` (6 .py) en `main.py`
  (352 regels) vallen buiten de gate, precies zoals TEST-08 zegt. Python-lagen
  totaal (paths.txt): contracts 7, core 32, domains 28, features 27,
  integrations 26, rpc 6 = 126 modules + `main.py`.
- Vitest: `environment: "node"`, `maxWorkers: 1`, `fileParallelism: false`,
  coverage provider v8, `include: ["src/core/**", "src/contracts/**"]`,
  thresholds lines/functions/statements 95, **geen branches-threshold**
  [VERIFIED: vitest.config.ts]. src-lagen (niet-test bestanden): app 19,
  contracts 5, core 25, features 50, i18n 11, shared 31, plus root
  `index.tsx`/`utils.ts` en `src/test/` (4, test-infra). De "6 lagen" uit D-02
  zijn app/contracts/core/features/i18n/shared; planner beslist expliciet of
  root-bestanden en `src/test/**` meetellen (aanbeveling: root wél,
  `src/test/**` als test-infra uitsluiten met motivatie — dat is geen
  productiecode). Er zijn 73 bestaande `src/**/*.test.{ts,tsx}` bestanden.
- Stand bij aanvang volgens CONTEXT: Python ~91,6% / Vitest ~92,6% tegen
  95%-drempel, rood by design. Niet opnieuw gemeten in dit onderzoek (geen
  volledige suite-run in de werkmap); planner plant een baseline-meting als
  eerste taak per laag.

### Test-theater en test-infra (TEST-04/06/07/10/12)
- `tests/e2e/test_e2e_requirements.py`: 1939 regels, 152 `def test_`, leest
  bronbestanden met `read_text` en assert substrings [VERIFIED: grep in tree].
- `tests/unit/test_century_coverage.py`: 719 regels, importeert `main` via
  `sys.path.insert` op de testmap zelf en patcht internals
  (`plugin._token_refresh_lock`, `_access_token`, `_sse` MagicMock)
  [VERIFIED: head van bestand]. Let op: REQUIREMENTS noemt 692 regels; tree
  zegt 719 — audit-getallen zijn indicatief, executor telt opnieuw.
- `tests/conftest.py` (75 regels) is al gemoderniseerd: repo-root op
  `sys.path`, decky-stub als `SimpleNamespace` vóór import, autouse fixture die
  `sys.modules['decky']`/`main.decky`/`decky_shim.decky` snapshot en herstelt
  [VERIFIED: tests/conftest.py]. Cross-test imports (TEST-12) zijn hiermee deels
  opgelost; resterende `from test_token_refresh import main`-plekken moet de
  executor inventariseren.
- `tests/unit/featureKillSwitches.test.tsx` staat nog in de Python-testmap
  [VERIFIED: paths.txt]; `tsconfig.json` heeft `"include": ["src"]` en legacy
  `"moduleResolution": "node"` [VERIFIED: tsconfig.json] — verplaatsing naar
  `src/` (D-03) brengt hem onder tsc/eslint; moduleResolution is OPS-14-scope.
- package.json scripts: `test: vitest run`, `test:python: pytest tests/unit
  tests/contract`, `test:coverage` draait vitest + `coverage run -m pytest
  tests/unit tests/contract` (dus zonder integration/e2e!) [VERIFIED:
  package.json]. CI draait wél unit+contract+integration+e2e. Lokale en CI-scope
  moeten gelijkgetrokken worden, anders is 100% lokaal niet reproduceerbaar.
- Bestaande echte integratietest als voorbeeld: `tests/integration/
  test_oauth_socket_e2e.py` (CONTEXT canonical refs). Verder aanwezig:
  hypothesis, mutmut, fast-check, msw in dev-deps [VERIFIED: package.json,
  requirements-dev.txt] — fuzz/mutation-infra bestaat al, niet opnieuw bouwen.

### VCR (TEST-05)
- `vcrpy==9.4.2` staat al gepind in `requirements-dev.txt`, samen met
  pytest==9.2.0, pytest-asyncio==1.5.0, hypothesis, mutmut, coverage>=7.18.0
  (ongepind bovengrens!), pyyaml>=6.0.4 [VERIFIED: requirements-dev.txt].
  D-04's "verplichte dev-dependency" is dus al deels waar; wat ontbreekt is dat
  de tests niet stil skippen: `tests/fixtures/vcr/__init__.py` vangt
  `ImportError` af (`HAS_VCR=False`, `deckify_vcr=None`) en beide VCR-tests
  gebruiken `@unittest.skipUnless(HAS_VCR, ...)` [VERIFIED: beide bestanden].
  Fix: harde import (fail = error), skipUnless verwijderen.
- De replay-tests testen kale `urllib.request.urlopen` tegen
  `https://api.spotify.com/v1/me/player` resp. LRCLIB, niet de eigen clients
  [VERIFIED: tests/integration/test_vcr_spotify.py, test_vcr_lrclib.py].
  Cassettes bestaan al en zijn gescrubd: `tests/fixtures/vcr/python/
  spotify_playback_state.yaml`, `lrclib_synced_lyrics.yaml`; scrub-logica
  (`_scrub_response`, filter_headers, filter_post_data_parameters,
  record_mode="none") is degelijk en herbruikbaar [VERIFIED:
  tests/fixtures/vcr/__init__.py].
- Echte HTTP-clients om tegen te testen (uit paths + gelezen koppen):
  `py_modules/integrations/spotify/client.py` (`_spotify_api_request`,
  `_urlopen_no_redirect` met eigen opener + SSL-context, rate-limit scheduler),
  `py_modules/integrations/spotify/lyrics_client.py` (`_http_lrclib_request`,
  NetEase-fetch), `py_modules/integrations/images/proxy.py`,
  `py_modules/features/ha_emitter.py` (Home Assistant), plus
  `integrations/spotify/auth.py`/`oauth_server.py` en CDP-client
  (`integrations/cdp/client.py`, websocket-achtig — geen VCR-kandidaat).
  Belangrijk detail: clients bouwen een eigen opener via
  `urllib.request.build_opener(...)` in plaats van kale `urlopen`
  [VERIFIED: client.py:38-40]; vcrpy patcht op http.client-niveau en vangt
  ook opener-verkeer [ASSUMED — executor bewijst dit met één spike-test vóór
  de volledige herschrijving; als vcrpy de custom opener mist, is de fallback
  een injecteerbare transport-seam in de client, geen mock van urlopen].

### CI-gates (TEST-09, OPS-09/10)
- ci.yml (289 regels): jobs ESLint (`--max-warnings=122`), TypeScript, Vitest
  (`vitest run --coverage` + aparte fuzz-run), Python Verification Pyramid,
  Gitleaks, SAST (Bandit+Semgrep, gepind, HIGH/ERROR-gate blokkerend, SARIF
  upload `continue-on-error`), Dependency Audits, Decky Compliance & Licenses,
  Micro-Benchmarks, Nightly Deep Fuzz & Mutation, Build (bundle-budget +
  docs-sync check). Actions zijn op SHA gepind [VERIFIED: ci.yml].
- Al gefixt t.o.v. audit: checknaam `Python Verification Pyramid` (OPS-09 deels),
  Node 22 overal in ci.yml, bandit/semgrep/pip-audit/pytest-cov gepind.
  Nog open: top-level `permissions: contents: read + security-events: write`
  [VERIFIED: ci.yml:12-14] (moet per-job gescoped; SAST-job heeft het al
  job-level), ESLint-cap 122, geen ShellCheck, geen file-size, geen
  import-layering, Codacy non-blocking (`max-allowed-issues: 2147483647`,
  alleen op main/PR-naar-main + wekelijkse cron) [VERIFIED: codacy.yml].
- `docs/branch-protection.md` noemt nog `Python Unit Tests` als verplichte
  check [VERIFIED: docs/branch-protection.md] — dat is de echte OPS-09-rest:
  doc én GitHub-ruleset moeten naar de huidige jobnamen. Ruleset aanpassen is
  een handmatige GitHub-actie buiten de repo; planner plant dit als
  checkpoint:human-verify met exacte checknamenlijst, niet als code-taak.
- `check_decky_compliance.py` controleert plugin.json (name/author/api_version/
  publish), package.json, pnpm-lock header, LICENSE, afwezigheid
  `bin/py_modules` — maar leest `flags` niet en scant geen subprocess
  [VERIFIED: scripts/check_decky_compliance.py]. plugin.json bevat
  `"flags": ["_root"]` [VERIFIED: plugin.json]. Er bestaat al
  `tests/unit/test_decky_compliance.py` om uit te breiden.
- `check_test_parity.py` (142 regels): telt Python-tests onder `tests/` en
  Vitest-tests onder `src/`; gaten bevestigd in code: `tests/*.test.tsx`
  (featureKillSwitches) wordt niet meegeteld, `it.skip` telt mee als test
  (regex accepteert `.skip`), baseline is Phase 37
  (`.planning/milestones/v0.8.0-beta.6-phases/37-.../test-parity-baseline.json`)
  [VERIFIED: scripts/check_test_parity.py]. Na D-01/D-03 moet de baseline
  opnieuw gesnapshot worden met motivatie, anders blokkeert parity de
  theater-herschrijving (minder, maar echte tests).
- ESLint-config: warn-regels zijn complexity(15), max-depth(4),
  max-lines-per-function(80), max-params(4), no-unused-vars, no-explicit-any,
  no-empty, plus een no-restricted-syntax warn voor DialogButton-styling;
  react-hooks en custom deckify-regels zijn al error; testbestanden hebben
  no-explicit-any en max-lines-per-function uit [VERIFIED: eslint.config.js].
  Cap-afbouw 122→0 (D-06) betekent dus vooral complexity/lines-warnings
  wegwerken door splits, niet regels uitzetten.

### Shell-scripts (OPS-11)
- `install.sh` (186r, POSIX sh): `set -e` (geen `-u`/pipefail — pipefail bestaat
  niet in POSIX sh), release-tag + verplichte SHA-256-verificatie tegen
  SHA256SUMS.txt, ref-validatie tegen traversal/charset, `curl --proto '=https'`,
  mktemp + trap cleanup, tar-listing check op absolute/`..`-paden vóór extractie,
  staging-dir + backup [VERIFIED: install.sh]. Al sterk; resterend: `set -eu`
  waar mogelijk, ShellCheck-clean, symlinks/hardlinks in tarball expliciet
  afwijzen (nu alleen padnamen), TOCTOU tussen listing-check en extractie
  benoemen/mitigeren.
- `uninstall.sh` (65r, POSIX sh): `set -e`, HOME-validatie, trap herstart
  plugin_loader, `rm -rf --` op vaste paden [VERIFIED: uninstall.sh].
  Resterend: geen `set -u`, geen bevestiging dat paden echt Deckify-paden zijn
  vóór rm -rf (bijv. marker-bestand check), verweesde librespot-check uit audit
  verifiëren.
- `deploy.sh` (180r, bash): al `set -euo pipefail`, input-validatie tegen
  SSH/SCP-injectie, %q-quoting van remote paden, defaults
  `steamdeck.local`/`deck` [VERIFIED: deploy.sh:1-72]. Audit-claims
  "pipefail-crash & hardcoded deck:deck & LAN-IP" zijn deels verouderd:
  `192.168.1.50` staat alleen nog als voorbeeld in de usage-comment (regel 7),
  `chown -R deck:deck` staat nog in de remote mkdir-fallback (regel 130) en in
  een WARN-tekst (regel 148). Resterend: user/dir parametriseren in plaats van
  hardcoded `deck`, voorbeeld-IP uit comment, ShellCheck-clean.
- Extra shell in scope voor ShellCheck-gate: `scripts/steam-machine-test.sh`,
  `scripts/steam-soak-test.sh`, `.husky/pre-commit` [VERIFIED: paths.txt].
  PowerShell-scripts (`*.ps1`) vallen buiten ShellCheck; planner beslist
  expliciet of die meedoen (aanbeveling: nee, apart benoemen).

### Docs/site (OPS-09/12/13/14)
- Root-kandidaten voor `docs/internal/` (D-08), uit paths.txt root-lijst:
  `Deckify Complete Audit Report.md`, `deckify_tech_debt_audit_gsd.md`,
  `GEMINI.md`. Dat zijn de interne AI/audit-bestanden. Blijven in root:
  README's, SECURITY.md, CHANGELOG.md, CONTRIBUTING, CODE_OF_CONDUCT, SUPPORT,
  LICENSE/NOTICE/THIRD_PARTY_LICENSES, plugin.json, configs, scripts.
  Let op: CONTEXT canonical_refs verwijst naar `Deckify Complete Audit
  Report.md` in root; na verplaatsing moeten alle verwijzingen (planning-docs,
  scripts, README) mee — executor grept repo-breed op de drie bestandsnamen
  vóór de move en gebruikt `git mv`. `.agents/skills/*` en `.planning/` zijn
  geen root-bestanden en vallen buiten D-08 zoals besloten.
- `SECURITY.md` (49r): vermeldt nog `v0.2-beta` als supported en een
  `_root`-claim ("Only the read-only controller chord listener uses _root")
  die tegen plugin.json `flags: ["_root"]` schuurt [VERIFIED: SECURITY.md,
  plugin.json]. Sync met echte stand (versie uit package.json 0.8.0-beta.6 /
  milestone v0.9.0-beta.2, privilege-split eerlijk beschrijven).
- `site/index.html` (528r, één bestand): geen CSP-meta, inline `onclick=`
  (o.a. regels 196-198, 209, 299), `el.innerHTML=t[k]` voor i18n (regel 507),
  dode Web Dashboard-sectie met `assets/dashboard.jpg` (regel 285), i18n-
  dictionary inline in script [VERIFIED: grep site/index.html].
  `deploy-pages.yml` kopieert alleen `site/index.html` + `assets/` +
  install/uninstall.sh naar `_site` [VERIFIED: deploy-pages.yml] — dashboard-
  data moet dus build-time gegenereerd of statisch ingebakken worden; er is
  geen build-stap voor de site behalve kopieren.
- OPS-12/14 restpunten (root-fallback, dode plugin.json-check in site,
  bench_suite dummy, __pycache__/.pyc in release, rollup-musl drift,
  generate_licenses pipes/CRLF, rel=noopener zonder noreferrer) zijn in dit
  onderzoek niet allemaal afzonderlijk geverifieerd; planner zet ze als
  checklist-taken met "verifieer eerst of het nog bestaat" per item.
  `@rollup/rollup-linux-x64-musl` staat in devDependencies [VERIFIED:
  package.json]; `moduleResolution: "node"` bevestigd [VERIFIED: tsconfig.json].

### CDP / hardware (D-12, P46-FU-03)
- Bestaande harness: `scripts/steam-machine-test.sh` (276r, `set -euo pipefail`,
  SSH CDP-tunnel 18080→127.0.0.1:8080, draait `scripts/steam-cdp-verify.mjs`,
  screenshots+logs naar `artifacts/canary/<timestamp>/`, trap-cleanup,
  settings-restore) plus 20+ `scripts/cdp-tests/*.mjs` scenario's en
  `scripts/build-cdp-bundle.mjs` [VERIFIED: paths.txt, steam-machine-test.sh].
  De verifier draait via een lokale runner die Playwright verwacht
  (foutmelding regel 247) — Playwright staat niet in package.json
  [VERIFIED: package.json], dus de canary is nu afhankelijk van een
  handmatige/browser-MCP route. Dat is het belangrijkste gat voor een
  herhaalbare smoke-gate.
- `46-VALIDATION.md` en `46-VERIFICATION.md` bestaan in
  `.planning/phases/46-stop-de-bloeding-.../` [VERIFIED: paths.txt];
  promotie uit draft + `/gsd-secure-phase 46` zijn processtappen na de live
  check (D-11), geen code.

<standard_stack>
## Standard Stack

Bestaande stack blijft; Phase 50 voegt alleen test-harness toe. Versies hieronder
zijn op 2026-12-20 op de registry geverifieerd (`npm view` / `pip index`);
executor pint exact in lockfile/requirements en her-verifieert bij installatie.

### Core (nieuw)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| jsdom | 31.3.0 [VERIFIED: npm registry] | DOM-environment voor Vitest (`environment: "jsdom"`) | Door D-03 besloten; Vitest bundelt geen DOM, jsdom is de referentie-implementatie |
| @testing-library/react | 16.3.3 [VERIFIED: npm registry] | Component/hook rendering + queries, echte React-lifecycle | Door D-03 besloten; peer react ^18\|\|^19, @testing-library/dom ^10 |
| @testing-library/dom | 10.4.2 [VERIFIED: npm registry] | Peer-dep van RTL (queries) | Verplicht mee-installeren, anders peer-conflict in pnpm |

### Supporting (bestaand, hergebruiken)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| vitest + @vitest/coverage-v8 | ^5.1.0 in package.json | FE test runner + v8 coverage | Alle src-lagen; thresholds naar 100 |
| pytest / pytest-asyncio / hypothesis / mutmut | gepind in requirements-dev.txt | Python tests, fuzz, mutation | Theater-herschrijving, fake-clock |
| vcrpy | 9.4.2 gepind (registry latest 10.0.0 [VERIFIED: PyPI]) | HTTP-cassettes tegen echte clients | TEST-05; niet upgraden zonder reden, pin blijft |
| msw | ^3.0.9 in package.json | FE netwerk-mocking op fetch-niveau | rpcClient/component tests zonder echte backend |
| fast-check | ^4.11.0 | FE property/fuzz | Bestaande fuzz.test.ts |
| ShellCheck | CI-tool, versie te pinnen door executor | Shell-lint gate | D-07; zie Package Audit |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| jsdom | happy-dom 21.0.4 [VERIFIED: npm registry] | Sneller/lichter, maar D-03 beslist jsdom; happy-dom alleen als jsdom een aantoonbare blokkade geeft (dan als afwijking rapporteren, niet stil wisselen) |
| RTL queries | handmatige react-mock (status quo) | Precies het theater dat TEST-10/D-03 weghalen |
| vcrpy cassettes | lokale HTTP-testserver (stdlib) | Server is ook echt verkeer, maar cassettes bestaan al en zijn gescrubd; server alleen als aanvulling voor oauth-socket-achtige flows |
| Codacy blocking via max-allowed-issues | eigen SARIF-drempel-script | Codacy-action exit-code is de simpelste gate; eigen script alleen als ruis onbeheersbaar blijkt |

**Installation:**
```bash
pnpm add -D jsdom @testing-library/react @testing-library/dom
# vcrpy staat al in requirements-dev.txt; geen nieuwe Python-deps nodig
```
Geen `@testing-library/jest-dom`/`user-event` toevoegen tenzij een plan het
concreet nodig heeft: elke extra dev-dep is supply-chain-oppervlak en de
bestaande tests gebruiken plain `expect`. Als een plan ze wél introduceert:
zelfde legitimacy-check + pinning als hieronder. [ASSUMED: RTL zonder
jest-dom is voldoende voor de 47 migraties; executor bevestigt per plan.]
</standard_stack>

## Package Legitimacy Audit

Seam `gsd-tools query package-legitimacy check` gedraaid op 2026-12-20, plus
`npm view` (versie, time.created, repository, postinstall, peers) en
`pip index versions vcrpy`. Namen jsdom/@testing-library/react komen uit de
locked decision D-03 (CONTEXT), niet uit websearch; @testing-library/dom is
peer-dep daarvan; happy-dom is alleen als alternatief beoordeeld.

| Package | Registry | Age (created) | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|---------------|-----------|-------------|---------|-------------|
| jsdom | npm | 2011-11-21 [VERIFIED: npm view] | ~179M/wk (seam) | github.com/jsdom/jsdom | SUS (seam: "too-new" = laatste publish 2026-12-13) | Approved met checkpoint — zie noot |
| @testing-library/react | npm | 2019-05-30 [VERIFIED: npm view] | ~109M/wk (seam) | github.com/testing-library/react-testing-library | OK | Approved |
| @testing-library/dom | npm | 2019-05-30 [VERIFIED: npm view] | ~135M/wk (seam) | github.com/testing-library/dom-testing-library | OK | Approved |
| happy-dom | npm | 2019-09-15 [VERIFIED: npm view] | ~42M/wk (seam) | github.com/capricorn86/happy-dom | OK | Niet installeren (alternatief, D-03 = jsdom) |
| vcrpy | PyPI | lang bestaand, 9.4.2 gepind in repo; latest 10.0.0 [VERIFIED: PyPI] | onbekend (seam) | github.com/kevin1024/vcrpy | SUS (seam: "too-new" laatste publish + unknown-downloads) | Al aanwezig; pin behouden, geen nieuwe install |
| shellcheck | CI-tool (geen npm/PyPI) | — | — | github.com/koalaman/shellcheck [ASSUMED] | Niet via seam te checken | Planner/executor: pin versie + SHA-256 van release-binary of gepinde action-SHA, verifieer bron vóór gebruik |

**Noot bij SUS-verdicts:** beide SUS-flags komen van de seam-heuristiek
"laatste publish is recent" op pakketten die 7–15 jaar bestaan met tientallen
miljoenen downloads/week en een bekend source-repo; geen postinstall-scripts
[VERIFIED: npm view scripts.postinstall leeg]. Dat is een false positive van
de heuristiek, geen slopsquat-signaal. Protocol-conform: planner zet toch één
`checkpoint:human-verify` vóór de jsdom-installatie (package-naam + versie +
repo bevestigen) en documenteert de uitkomst; daarna normaal doorgaan.
**Packages removed due to [SLOP] verdict:** none.
**Packages flagged as suspicious [SUS]:** jsdom, vcrpy (beide false-positive
"too-new", zie noot; checkpoint alleen voor de nieuwe jsdom-install).

Versie-pinning: pnpm-lockfile pint transitief; executor gebruikt
`pnpm add -D` met exacte versies uit de tabel (of nieuwer na her-verificatie)
en commit lockfile mee. Python: `coverage>=7.18.0` en `pyyaml>=6.0.4` zijn de
enige ongepinde dev-deps [VERIFIED: requirements-dev.txt] — pinnen past bij
OPS-10 "CI-tools pinnen". pytest-cov wordt in CI los geïnstalleerd
(`pytest-cov==7.0.0` [VERIFIED: ci.yml:94]) en staat niet in
requirements-dev.txt; verplaats naar requirements-dev.txt zodat lokaal == CI.

## Aanpak per Gebied

### 1. Coverage 100% realistisch plannen (D-02, TEST-08)
100% in één plan is onplanbaar; plan per laag-groep met ratchet:
1. **Baseline-taak eerst:** meet per laag het huidige percentage (Python:
   `coverage run -m pytest tests/unit tests/contract tests/integration tests/e2e`
   + report per module; Vitest: tijdelijk include=alle lagen, thresholds uit).
   Zonder baseline is geen enkele plan-grootte te schatten. CONTEXT-stand
   (~91,6%/~92,6% over de oude, smallere scope) zegt niets over de nieuwe scope.
2. **Config-consolidatie vóór uitbreiding:** één coverage-config
   (pyproject.toml), `branch = true` aanzetten [ASSUMED: branch coverage staat
   nu nergens aan — niet in .coveragerc/pyproject gevonden; D-02 "100%" zonder
   branch-coverage is zwakker dan bedoeld, planner beslist expliciet en legt
   vast], Vitest thresholds inclusief `branches: 100`, `perFile: true`
   overwegen zodat één groot bestand geen gaten in kleine bestanden maskeert.
3. **Laag-volgorde Python:** rpc (6 modules, dunne mixins) → features (27) →
   integrations (26, incl. VCR-werk) → main.py (352r, entrypoint) als laatste
   vóór de gate-flip. core/contracts/domains zitten al in de gate maar moeten
   van 95 naar 100 — apart plan, want dat is bestaande-code-gaten dichten.
4. **Laag-volgorde Vitest:** i18n (11) → shared (31) → app (19) → features (50,
   grootste, incl. SettingsTab-split D-05) → root-bestanden. core/contracts
   95→100 apart.
5. **Ratchet, geen big-bang:** elk plan verhoogt de gate voor zijn laag naar
   100 zodra die laag klaar is (per-laag thresholds in Vitest via
   `thresholds` per glob [ASSUMED: Vitest ondersteunt per-glob thresholds —
   executor verifieert in geïnstalleerde versie; fallback: aparte
   coverage-runs per laag in CI]; Python via aparte `--cov`-runs per laag of
   `coverage report --fail-under` per module-groep). Pas het laatste plan zet
   de totale gate op 100 en verwijdert de per-laag tussenstappen. Zo staat CI
   nooit lang rood (zelfde filosofie als D-06).
6. **Pragma-beleid (hard):** elke `# pragma: no cover` / `/* v8 ignore next */`
   draagt een reden op dezelfde regel (`# pragma: no cover -- SteamOS-only:
   ...`), alleen voor echt onbereikbare platform-/defensieve code. Een
   grep-gate in CI telt pragmas en faalt op pragma zonder `-- reden`.
   Bestaande `exclude_lines` (repr/NotImplementedError/__main__/ImportError)
   expliciet herbevestigen of schrappen — dat zijn verkapte uitsluitingen.
   `main.py` entrypoint: `Plugin`-klasse is testbaar via conftest-stub;
   alleen de echte Decky-bootstrap-regels mogen pragma krijgen, met reden.
7. **Flakiness-bewaking:** 100%-gate + echte sleeps (TEST-10: 52 sleep-calls)
   is een flaky-combinatie. Fake clock (monkeypatch `time.time`/`asyncio.sleep`
   of injecteerbare klok) is onderdeel van de laag-plannen, niet een apart
   "later". Vitest `maxWorkers: 1` + jsdom maakt de suite trager; meet
   suite-duur per plan en rapporteer; parallelisatie pas verhogen als
   Windows-host-freeze-comment in vitest.config.ts dat toelaat.

### 2. jsdom/RTL-migratie (D-03, TEST-10/11/13)
- **Harness-plan eerst (Wave 0):** jsdom+RTL installeren, `environment: "jsdom"`
  alleen voor component-tests — pure-logica tests (core/contracts/i18n) op
  `node` houden via per-file `// @vitest-environment node` of Vitest
  projects/workspace-split [ASSUMED: per-file environment-comment werkt in
  Vitest 5 — executor verifieert]. Setup-file in `src/test/` (bestaat al met
  o.a. deckyManifestMock) met: RTL `cleanup()` in afterEach (nodig omdat
  globals uit staan — geen `globals: true` in config [VERIFIED:
  vitest.config.ts]), stubs voor APIs die jsdom mist (matchMedia,
  ResizeObserver, IntersectionObserver, AudioContext voor chime) [ASSUMED:
  standaard jsdom-gaten; executor inventariseert welke de 47 tests raken].
- **Decky UI-componenten:** `@decky/ui` componenten renderen in jsdom is het
  grootste onbekende risico; spike met één echte tab-component vóór de
  bulk-migratie. Fallback als @decky/ui in jsdom breekt: mock alleen de
  @decky/ui primitiven (niet react zelf) via een gedeelde test-double in
  `src/test/`, gedocumenteerd als bewuste grens.
- **Migratiepatroon per test:** index-gebaseerde state-mock → `render()` +
  queries op rol/tekst + `fireEvent`/act; assert op DOM-output en
  callback-aanroepen, niet op interne state-indices. Listener-cleanup tests
  (TEST-06) worden: mount → unmount → assert dat listener verwijderd is
  (spy op removeEventListener of gedrag na unmount).
- **SettingsTab-split (D-05):** eerst migreren naar RTL, dan splitsen per
  sectie (of omgekeerd als split de migratie kleiner maakt — planner kiest,
  maar niet beide tegelijk in één commit). Gedeelde render-helper per sectie
  in `src/test/` of naast de test; parity-baseline na split opnieuw snapshotten.
- `featureKillSwitches.test.tsx` verhuist naar `src/` (plek bij de
  feature-registry code die hij test), valt dan onder tsc/eslint/vitest;
  kill-switch assert fixen (TEST-06: checkt nu altijd GeneralCategory).

### 3. VCR tegen echte clients (D-04, TEST-05)
- Harde vcrpy-import, `HAS_VCR`-skipmechanisme verwijderen uit
  `tests/fixtures/vcr/__init__.py` en beide testbestanden.
- Spike eerst: bewijs dat vcrpy het verkeer van `_urlopen_no_redirect`
  (custom opener) onderschept. Daarna herschrijven: Spotify-cassette door
  `client._spotify_api_request(...)` (of de publieke wrapper erboven) en
  LRCLIB-cassette door `lyrics_client._http_lrclib_request(...)`; assert op
  geparste return-waarden + error-paden (401/429/rate-limit), niet op ruwe
  HTTP-status. Cassette-matching op method+URL; Authorization-header blijft
  gefilterd. Nieuwe cassettes alleen handmatig geconstrueerd/gescrubd
  committen, nooit live opgenomen met echte tokens; `record_mode="none"`
  blijft.
- Uitbreiding alleen waar echte clients bestaan: images/proxy en ha_emitter
  zijn kandidaten voor eigen cassettes of lokale testserver; CDP-client niet
  (geen HTTP). OAuth-server heeft al socket-e2e als voorbeeld.

### 4. Theater-herschrijving (D-01, TEST-04/06/07/12)
- **Mapping-tabel als plan-artefact:** elk theater-bestand/test → echte test
  die hetzelfde gedrag bewijst, of expliciete "gedrag bestaat niet meer /
  wordt elders bewezen door X" met verwijzing. 1-op-1 betekent gedrag-dekking
  behouden, niet test-aantal behouden; parity-baseline wordt daarna bewust
  opnieuw gezet (zie check_test_parity-fix).
- File-greps (`assertIn` op brontekst) → gedragstests tegen de module die de
  tekst beschrijft; waar de grep een echte invariant bewaakte (bijv.
  "geen shell=True in py_modules") → verplaats naar compliance/layering-gate
  als AST-check in `scripts/`, met eigen tests. Dat is de enige legitieme
  vorm van statische check: als gate, niet als unit-test.
- Tautologieën/no-assert tests: herschrijven naar assert op echte output of,
  als het gedrag al elders bewezen is, verwijderen mét mapping-verwijzing
  (D-01 zegt herschrijven, niet verwijderen — afwijking alleen met motivatie
  in de mapping-tabel).
- `._private`-patches (TEST-07): vervang door publieke seams (constructor-
  injectie, settings-fixture, fake transport) waar dat kan; waar patchen van
  internals onvermijdelijk is (entrypoint-glue), documenteer waarom in de test.
  Century-coverage bestand wordt per module-groep uitgesplitst naar de
  laag-plannen van §1 in plaats van één padding-bestand.
- Cross-test imports en sys.modules-mutaties: conftest is de enige plek die
  stubs installeert; tests importeren productiecode, nooit andere tests.

### 5. Gates (D-07, TEST-09, OPS-10)
Elke gate: eerst script in `scripts/` + eigen tests, dan CI-job blokkerend.
- **ShellCheck:** job die alle `*.sh` + `.husky/pre-commit` checkt, gepinde
  versie (binary + SHA-256 of action op SHA, consistent met bestaande
  pinning). Eerst warnings inventariseren en fixen/annoteren
  (`# shellcheck disable=SCxxxx -- reden`), dan blokkerend. POSIX sh vs bash
  per bestand respecteren (install/uninstall zijn `#!/bin/sh`).
- **Codacy blocking:** `max-allowed-issues` van 2147483647 naar een echte
  drempel (0 voor nieuwe issues; bestaande ruis eerst opruimen of gemotiveerd
  uitsluiten via Codacy-config in repo). Risico: Codacy draait alleen op
  main/PR-naar-main [VERIFIED: codacy.yml] — blocking op PR is de gate;
  uitbreiden naar gsd/**-branches is een planner-keuze. SARIF-upload blijft.
  Let op: Codacy-resultaten hangen af van externe dienst/config; een
  onbereikbare Codacy mag geen stille groene gate zijn — job faalt hard bij
  tool-fout.
- **File-size budgets:** script dat per laag een max-regels budget afdwingt
  met een expliciete allowlist voor bestaande god-files die per plan krimpt
  (ratchet: allowlist mag alleen kleiner). Budget-waarden zijn
  discretion (CONTEXT); startwaarden uit baseline-meting, niet uit de lucht.
  Testbestanden apart budgetteren (SettingsTab.test.tsx-split D-05).
- **Import-layering:** AST-script (Python) + eslint-regel of script (TS) dat
  laag-afhankelijkheden afdwingt. Eerst de bestaande import-grafiek meten en
  de bedoelde richting vastleggen (bijv. contracts ← core ← domains/features/
  integrations ← rpc ← main [ASSUMED: richting uit laag-namen; executor
  verifieert tegen echte imports en bestaande
  `tests/unit/test_architecture_layout.py`]) — gate zonder gemeten baseline
  wordt meteen rood op legacy-cycli.
- **Compliance aanscherpen:** `check_decky_compliance.py` uitbreiden met:
  `flags` lezen en `_root` alleen toestaan met expliciete allowlist/motivatie
  in script; AST-scan op subprocess-patronen (`shell=True`, string-commando's,
  ontbrekende argv-lijst) in `py_modules/`+`main.py`; eventueel
  `os.system`/`eval`/`exec` verbod. Uitbreiden van bestaande
  `tests/unit/test_decky_compliance.py` met positieve én negatieve fixtures.
- **ESLint-cap (D-06):** elk plan dat FE-code raakt verlaagt
  `--max-warnings` in ci.yml meetbaar; laatste plan zet 0 en overweegt
  warn-regels naar error te promoveren zodat de cap niet opnieuw nodig is.
  Cap-verlaging is een verplichte verify-stap per plan, geen bijzaak.
- **CI-hygiëne-rest:** top-level `security-events: write` verwijderen
  (job-level staat al in SAST; Codacy-workflow heeft eigen permissions),
  branch-protection doc + ruleset-checkpoint, coverage/pytest-cov pinning.

### 6. Shell-hardening restgaps (D-10, OPS-11)
Niet opnieuw bouwen wat Phase 47 al deed; plan alleen de gaps:
install.sh `set -eu` + tar symlink/hardlink-afwijzing + ShellCheck-clean;
uninstall.sh `set -eu` + pad-marker-check vóór rm -rf + librespot-restant;
deploy.sh `deck:deck` parametriseren (user uit DECK_USER), voorbeeld-LAN-IP
uit usage-comment, ShellCheck-clean. Elke wijziging krijgt een test:
bestaande `tests/unit/test_uninstall.py` als voorbeeld; shell-gedrag testen
via subprocess tegen een fake HOME/tmpdir, nooit tegen echte paden.
`curl | sh`-installatiepad op de site blijft bestaan; checksum-verificatie
in install.sh is de mitigatie en moet in SECURITY.md/site eerlijk beschreven
worden.

### 7. Site-dashboard + CSP (D-09, OPS-12/13)
- Statisch dashboard in `site/` (index.html uitbreiden of aparte
  dashboard-sectie/pagina): projectstatus, releases, changelog, docs-links,
  CI-badges. Data-bron build-time: deploy-pages workflow genereert een
  JSON/HTML-fragment uit repo-data (CHANGELOG.md, package.json versie) en/of
  GitHub API tijdens de Pages-build [ASSUMED: GitHub API in Pages-build is
  beschikbaar met GITHUB_TOKEN; rate-limit/auth-falen moet de build niet
  breken — fallback naar ingebakken laatste-bekende data]. Geen runtime-fetch
  naar api.github.com vanuit de browser als dat de CSP compliceert; badges
  als `<img>` van github.com zijn de enige externe origin, of badges ook
  build-time inbakken voor een `default-src 'self'` CSP.
- CSP via `<meta http-equiv="Content-Security-Policy">` (GitHub Pages zet
  geen custom headers [ASSUMED: bekende Pages-beperking; executor verifieert]):
  doel `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'`
  alleen als inline style onvermijdelijk is, liever alles extern.
  Daarvoor moeten inline `onclick` (→ addEventListener in extern JS-bestand),
  inline `<script>` i18n-dictionary (→ extern JS of JSON) en `innerHTML`
  voor i18n (→ textContent, met aparte behandeling voor de paar strings met
  markup) verdwijnen. Site-build in deploy-pages.yml uitbreiden om de nieuwe
  bestanden mee te kopieren; een check-script (uitbreiding van
  `scripts/check-docs-sync.mjs`) dat faalt op inline handlers/innerHTML/
  ontbrekende CSP.
- Dode `plugin.json`-check en root-fallback (OPS-12) in dezelfde ronde
  verifiëren/fixen; `rel="noopener noreferrer"` overal.

### 8. CDP twee lagen + P46-FU-03 (D-11/D-12)
- **Smoke (blocking):** deploy naar Steam Machine → plugin_loader actief →
  QAM rendert (selector-check) → screenshot als artefact. Hergebruik
  `steam-machine-test.sh` + cdp-tests `01-qam.mjs` als kern; maak een
  aparte smoke-entrypoint die alleen dit doet en snel faalt. "Blocking"
  betekent: blokkerend voor fase-afronding/merge-beslissing, niet voor elke
  CI-run op GitHub-hosted runners (hardware is daar niet beschikbaar) —
  planner legt expliciet vast waar de gate draait (handmatig met bewijs in
  VALIDATION, of self-hosted runner als die bestaat [ASSUMED: geen
  self-hosted runner bekend; executor/planner bevestigt]).
- **Canary (nightly, non-blocking):** volledige cdp-tests suite + playback/
  OAuth/overlay checks; resultaat als rapport/artefact, nooit CI-rood.
  Playwright-afhankelijkheid expliciet maken: óf gepind als dev-dep met
  legitimacy-check, óf de bestaande runner-route documenteren als
  handmatige stap. Stille afhankelijkheid van een niet-geïnstalleerde tool
  is precies het TEST-05-patroon dat deze fase uitroeit.
- **P46-FU-03 closeout-volgorde:** smoke+canary op huidige branch →
  bewijs (screenshots/logs) in 46-VALIDATION → draft-status eraf via
  `/gsd-validate-phase 46` → `/gsd-secure-phase 46` → STATE.md metadata-sync
  (D-13) in dezelfde afsluitronde.

<dont_hand_roll>
## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| DOM in tests | eigen DOM-stub / react-mock | jsdom + @testing-library/react | Lifecycle, events, cleanup zijn subtiel; mock-theater is TEST-10 |
| HTTP-opname/replay | eigen cassette-formaat of urlopen-mock | vcrpy (al gepind) + bestaande scrub-helper | Scrubbing/matching/record-modes bestaan al |
| Coverage-meting | eigen regel-teller | coverage.py / vitest v8 thresholds | Branch-coverage en per-file gates zijn ingebouwd |
| Shell-lint | grep op patronen | ShellCheck | Quoting/word-splitting-analyse is een vak apart |
| Import-grafiek | handmatige lijst | AST-script op basis van bestaande architecture-test | Grafiek verandert per commit; meten > onthouden |
| CSP/site-check | handmatig nakijken | check-script in `scripts/` + CI | Inline-handler regressie is anders onzichtbaar |
| Fake clock | echte sleeps verkorten | monkeypatch/injected clock, vi.useFakeTimers | Sleeps = flakiness onder 100%-gate |
</dont_hand_roll>

<common_pitfalls>
## Common Pitfalls

### Pitfall 1: 100%-gate wordt pragma-theater
**What goes wrong:** Gaten worden gedicht met `# pragma: no cover` zonder reden
of met assertion-loze branch-hits (precies test_century_coverage-patroon).
**How to avoid:** pragma-grep-gate met verplichte reden; mutation-gates
(bestaand: mutmut/stryker nightly) als kwaliteits-tegenwicht; review-check op
nieuwe pragmas per plan.
**Warning signs:** pragma-aantal groeit sneller dan test-aantal.

### Pitfall 2: Audit-claims zijn deels verouderd
**What goes wrong:** Planner plant werk dat Phase 47/48/49 al deed (vcrpy-pin,
checknaam, shell-hardening, Node 22) of draait hardening terug.
**How to avoid:** Per requirement eerst "nog open vs al gefixt" verifiëren in
de tree; dit onderzoek markeert de bekende gevallen.
**Warning signs:** Plan-taak zonder verwijzing naar huidige bestandsstand.

### Pitfall 3: Codacy-blocking op ruis
**What goes wrong:** Gate wordt rood op legacy-ruis of externe config-drift en
wordt onder tijdsdruk weer non-blocking gezet (D-07-reversibility).
**How to avoid:** Eerst issue-inventaris + opruimen/gemotiveerd uitsluiten in
repo-config, dan pas drempel zetten; tool-fout = job-fout, geen stille pass.
**Warning signs:** Uitsluitingen zonder motivatie; drempel >0 zonder plan om
naar 0 te gaan.

### Pitfall 4: jsdom ≠ Steam CEF
**What goes wrong:** Component-tests groen in jsdom, QAM blank op device
(layout, focus, @decky/ui gedrag verschillen).
**How to avoid:** jsdom-tests bewijzen logica/lifecycle; CDP-smoke (D-12)
blijft de render-gate. Nooit CDP vervangen door jsdom-dekking.
**Warning signs:** "Coverage 100% dus UI werkt"-redenering in verify-stappen.

### Pitfall 5: Hardware-canary maakt CI flaky
**What goes wrong:** Canary als verplichte check → rode CI door device-state.
**How to avoid:** D-12 strikt: smoke blocking op fase/merge-niveau, canary
nightly non-blocking met rapport; retry-beleid en artefacten vastleggen.
**Warning signs:** Canary in required status checks.

### Pitfall 6: Coverage-config drift (drie bronnen)
**What goes wrong:** .coveragerc, pyproject en CI-flags zeggen elk iets
anders; lokaal groen, CI rood (of omgekeerd).
**How to avoid:** Eén config-bron, CI zonder scope-overschrijvende flags,
`test:coverage` lokaal gelijk aan CI-scope.
**Warning signs:** `--cov=`-flags in ci.yml die afwijken van config-source.

### Pitfall 7: Parity-baseline blokkeert herbouw
**What goes wrong:** Theater vervangen door minder, echte tests faalt op
test-parity (Phase 37 baseline, telt it.skip mee, mist tests/*.test.tsx).
**How to avoid:** Parity-script eerst fixen (skip niet meetellen, juiste
bestands-scope), baseline per wave bewust opnieuw snapshotten met motivatie
in commit.
**Warning signs:** Executor voegt padding-tests toe om parity te halen.

### Pitfall 8: main.py entrypoint-coverage
**What goes wrong:** 100% op main.py forceert tests tegen Decky-bootstrap of
een grote pragma-blok.
**How to avoid:** Plugin-klasse via conftest-stub testen; alleen echte
bootstrap-regels pragma met reden; overweeg bootstrap naar een dunne
entrypoint-module te verplaatsen zodat de rest zonder pragma testbaar is
(alleen als dat geen gedrag verandert).
**Warning signs:** Pragma-blok >5 regels in main.py.
</common_pitfalls>

<code_examples>
## Code Examples

Patronen, geen copy-paste uit externe docs; executor past aan op bestaande
code en verifieert API's in de geïnstalleerde versies.

### Vitest jsdom + RTL setup (schets)
```ts
// vitest.config.ts — component-tests jsdom, logica-tests node per file
test: {
  environment: "jsdom",
  setupFiles: ["src/test/setup.ts"],
  coverage: {
    provider: "v8",
    include: ["src/app/**", "src/contracts/**", "src/core/**",
              "src/features/**", "src/i18n/**", "src/shared/**", "src/*.tsx"],
    thresholds: { lines: 100, functions: 100, statements: 100, branches: 100 },
  },
}
// src/test/setup.ts
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
afterEach(() => cleanup());
```

### VCR tegen echte client (schets)
```python
from tests.fixtures.vcr import deckify_vcr  # harde import, geen HAS_VCR
from py_modules.integrations.spotify import client

@deckify_vcr.use_cassette("spotify_playback_state.yaml")
def test_playback_state_via_real_client():
    result = client._spotify_api_request("GET", "/me/player", token="test")
    assert result["is_playing"] is True
```
Exacte functie-signatuur verifiëren in client.py vóór gebruik [ASSUMED:
schets, geen geverifieerde signatuur].

### Pragma met reden (beleid)
```python
if sys.platform == "win32":  # pragma: no cover -- Windows-only dev-pad, geen SteamOS
    ...
```
</code_examples>

## Runtime State Inventory

Refactor/move-fase, dus expliciet:

| Category | Items Found | Action Required |
|----------|-------------|-----------------|
| Stored data | Geen datamigratie; settings/tokens op device ongemoeid | Geen |
| Live service config | GitHub ruleset verplichte checks (`Python Unit Tests` in docs/branch-protection.md; echte ruleset buiten repo); Codacy project-config buiten repo | checkpoint:human-verify met exacte checknamen; Codacy-uitsluitingen in repo vastleggen |
| OS-registered state | plugin_loader systemd-service wordt door install/uninstall/deploy herstart; geen registratie-wijziging | Alleen gedrag behouden + testen met fake HOME |
| Secrets/env vars | Geen nieuwe secrets; cassette-scrubbing blijft; dashboard gebruikt hooguit GITHUB_TOKEN in Pages-build | Geen secret in site-output; scrub-test blijft |
| Build artifacts | `scripts/steam-cdp-verify.mjs` is gegenereerd (cdp:bundle, lint-staged); site `_site/` in Pages-build; release-zip __pycache__/.pyc (OPS-14) | Bundle regenereren na cdp-tests-wijziging; release-inhoud checken |

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node/pnpm (CI) | Vitest/ESLint/build | ✓ in CI | Node 22 [VERIFIED: ci.yml] | — |
| Python (CI) | pytest/coverage | ✓ in CI | 3.11 [VERIFIED: ci.yml] | — |
| jsdom/@testing-library | D-03 | ✗ nog te installeren | zie Package Audit | Geen — installatie is Wave 0 |
| vcrpy | TEST-05 | ✓ gepind | 9.4.2 | — |
| ShellCheck | D-07 | ✗ geen CI-job | te pinnen | Geen fallback; gate vereist tool |
| Codacy | D-07 | ✓ workflow bestaat | action op SHA gepind | Eigen SARIF-script alleen als Codacy onbruikbaar blijkt |
| Steam Machine + CDP | D-12/P46-FU-03 | Hardware, handmatig | — | Geen; smoke is fase-gate met bewijs |
| Playwright (CDP-runner) | canary | ✗ niet in package.json | — | Gepind toevoegen of handmatige route documenteren |

**Missing dependencies with no fallback:** jsdom/RTL-installatie (Wave 0),
ShellCheck-pinning, Steam Machine-toegang voor smoke/canary.
**Missing dependencies with fallback:** Playwright (documenteer of pin).

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | pytest 9.2.0 + pytest-asyncio (Python), Vitest ^5.1.0 + v8 coverage (FE) [VERIFIED: requirements-dev.txt, package.json] |
| Config file | pyproject.toml (pytest+coverage), vitest.config.ts; .coveragerc te consolideren |
| Quick run command | `python3 -m pytest tests/unit tests/contract -x -q` / `pnpm exec vitest run <pad>` |
| Full suite command | `python3 -m pytest tests/unit tests/contract tests/integration tests/e2e` + `pnpm exec vitest run --coverage` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| TEST-04 | Theater vervangen door gedragstests | unit/integration | volledige pytest+vitest suite; mapping-tabel review | ❌ Wave 0: mapping-tabel |
| TEST-05 | VCR via echte clients, geen stille skip | integration | `pytest tests/integration/test_vcr_*.py` | ✅ herschrijven |
| TEST-06 | Kill-switch/fuzz/cleanup assert echt | unit/component | vitest op verplaatste/gefixte tests | ❌ na verplaatsing |
| TEST-07 | Geen padding/private-patch-theater | unit + review | suite + grep-gate op nieuwe `._`-patches | ❌ grep-gate Wave 0 |
| TEST-08 | 100% alle lagen | coverage gate | coverage report fail_under=100; vitest thresholds 100 | ❌ config + baseline Wave 0 |
| TEST-09 | Compliance/file-size/layering gates | script-tests + CI | `pytest tests/unit/test_decky_compliance.py`; gate-scripts lokaal | Deels ✅ |
| TEST-10 | Fake clock; RTL i.p.v. react-mock | unit/component | suite-duur + grep op handmatige react-mock | ❌ harness Wave 0 |
| TEST-11 | featureKillSwitches onder tsc/eslint | typecheck/lint | `pnpm run typecheck`, eslint op bestand | ❌ na verplaatsing |
| TEST-12 | Geen cross-test imports/no-assert | grep-gate + suite | grep in tests/; parity-script | ❌ grep-gate Wave 0 |
| TEST-13 | SettingsTab-split, geen console.log/manifest-mock | component | vitest settings-map; grep console.log in fuzz | ❌ split |
| OPS-09 | Checknaam/docs/root-hygiëne | docs-check + human checkpoint | check-docs-sync; ruleset handmatig | Deels ✅ |
| OPS-10 | Permissions/pinning/Codacy/ShellCheck/cap | CI | workflow-runs groen met nieuwe gates | ❌ gates Wave 0/1 |
| OPS-11 | Shell-hardening gaps | unit (fake HOME) + ShellCheck | `pytest tests/unit/test_uninstall.py` + shellcheck | Deels ✅ |
| OPS-12 | Site/parity/bench fixes | script-tests | parity-script; bench run | Deels ✅ |
| OPS-13 | Dashboard + CSP, geen inline | site-check script | check op inline handler/innerHTML/CSP-meta | ❌ check Wave 0 |
| OPS-14 | Release/tsconfig/licenses hygiëne | build + checks | `pnpm run build`, generate_licenses --check | Deels ✅ |
| P46-FU-03 | Live CDP + validation/security closeout | hardware smoke/canary | steam-machine smoke-script; screenshot-artefact | Deels ✅ harness bestaat |

### Sampling Rate
- **Per task commit:** geraakte testbestanden + lint/typecheck van geraakte laag
- **Per wave merge:** volledige Python- + Vitest-suite met coverage van de
  lagen die in die wave op 100% zijn gezet; ESLint-cap verlaagd en groen
- **Phase gate:** volledige suite groen op 100%-gates, alle CI-gates
  blokkerend groen, CDP-smoke met screenshot-bewijs, canary-rapport aanwezig

### Wave 0 Gaps
- [ ] jsdom + @testing-library/react + @testing-library/dom installeren (checkpoint:human-verify, zie Package Audit) + `src/test/setup.ts`
- [ ] Coverage-baseline per laag meten en vastleggen (Python + Vitest)
- [ ] Coverage-config consolideren naar één bron; branch-coverage beslissing vastleggen
- [ ] Theater-mapping-tabel (bestand → echte test / gate / motivatie)
- [ ] check_test_parity fixen (skip-telling, scope) vóór herschrijvingen
- [ ] Grep-gates: pragma-zonder-reden, handmatige react-mock, cross-test imports, console.log in tests
- [ ] Gate-scripts skelet: file-size, import-layering, site-CSP-check (met eigen tests)
- [ ] VCR-spike: vcrpy onderschept custom-opener verkeer van echte clients

## Security Domain

Config: `security_asvs_level: 3`, `security_block_on: "low"` [VERIFIED:
.planning/config.json]. Deze fase raakt vooral supply-chain, shell en site.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V1 Architecture | ja | Geen plugin-web-UI (D-09); dashboard statisch, geen nieuwe aanvalsoppervlakte |
| V2 Authentication | indirect | OAuth-cassettes gescrubd; geen echte tokens in fixtures |
| V3 Session Management | nee | Geen sessie-wijziging |
| V4 Access Control | ja | `_root`-flag expliciet in compliance-gate; privilege-split ongewijzigd |
| V5 Input Validation | ja | Shell-inputvalidatie (deploy/install), tar-traversal, CSP tegen XSS op site |
| V6 Cryptography | ja | SHA-256 checksum-verificatie install; geen eigen crypto |
| V10 Malicious Code | ja | Gepinde deps/actions/tools, legitimacy-check, geen postinstall-verrassingen |
| V14 Configuration | ja | CI-permissions scopen, gates blokkerend, SECURITY.md eerlijk |

### Known Threat Patterns for deze stack
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Malafide release-tarball via curl\|sh | Tampering | Verplichte SHA-256 + https-only + traversal-check (bestaand, behouden/testen) |
| Tar symlink/hardlink escape bij extractie | Tampering/Elevation | Listing-check uitbreiden naar link-entries; staging-dir |
| rm -rf op verkeerd pad in uninstall | Denial of Service | HOME-validatie + marker-check + vaste paden |
| XSS via inline handler/innerHTML op site | Tampering | CSP + extern JS + textContent |
| Supply-chain via nieuwe dev-deps | Tampering | Legitimacy-audit, pinning, lockfile-review, geen postinstall |
| Token-lek via VCR-cassette | Information Disclosure | Scrub-helper + record_mode=none + cassette-review |
| CI-permission escalatie | Elevation | Per-job permissions, security-events alleen waar nodig |
| Subprocess shell-injectie in plugin | Elevation | Compliance AST-scan op shell=True/string-commando's |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | coverage.py config-voorrang bij .coveragerc+pyproject; executor verifieert met `coverage debug config` | Huidige stand | Verkeerde config verwijderd; mitigatie: consolidatie-taak verifieert eerst |
| A2 | Branch coverage staat nu uit; D-02 vereist expliciete beslissing | Aanpak §1 | 100% line-only is zwakker; planner legt keuze vast |
| A3 | Vitest per-glob thresholds en per-file environment-comment werken in v5 | Aanpak §1/§2 | Fallback: aparte runs per laag / projects-split |
| A4 | vcrpy onderschept custom-opener verkeer | VCR | Fallback: injecteerbare transport-seam; spike in Wave 0 |
| A5 | RTL zonder jest-dom/user-event volstaat voor 47 migraties | Standard Stack | Extra dev-dep nodig; zelfde audit+pinning |
| A6 | jsdom mist matchMedia/ResizeObserver e.d. die tests raken | Aanpak §2 | Setup-stubs inventariseren in harness-plan |
| A7 | Import-laagrichting contracts←core←domains/features/integrations←rpc←main | Aanpak §5 | Baseline-meting vóór gate; richting aanpassen aan echte grafiek |
| A8 | GitHub Pages: geen custom headers, CSP via meta; API in Pages-build met fallback | Aanpak §7 | Dashboard-data build-time inbakken als API-route faalt |
| A9 | Geen self-hosted runner; CDP-smoke is fase/merge-gate met bewijs | Aanpak §8 | Als runner bestaat: smoke als required check inrichten |
| A10 | ShellCheck upstream is koalaman/shellcheck; versie/SHA te pinnen door executor | Package Audit | Verkeerde bron = supply-chain risico; checkpoint vóór gebruik |
| A11 | Code-example signatuur `_spotify_api_request` is schets | Code Examples | Executor leest client.py en gebruikt echte signatuur |

## Open Questions (RESOLVED)

1. **Branch coverage aan of uit bij "100%"? (RESOLVED)**
   - Resolutie: aan. Plan 50-01 zet branch=true in pyproject.toml als enige
     configbron en legt de beslissing vast in 50-BASELINE.md; per-laag
     ratchet via scripts/coverage_ratchet.json plus benoemde CI-stappen
     (plannen 50-01/06/07/08), totale fail_under 100 in plan 50-19.
     Pragma alleen met reden op dezelfde regel, geborgd door de
     theater-gate uit plan 50-02.
2. **Waar draait de blokkerende CDP-smoke? (RESOLVED)**
   - Resolutie: blokkerende fase/merge-gate op de Steam Machine met
     screenshot-bewijs (plan 50-18 taak 3, checkpoint), geen
     GitHub-hosted CI-job. Canary-route expliciet in plan 50-18 taak 1/2:
     .github/workflows/canary.yml met schedule op een self-hosted runner
     met label steam-machine, of zonder runner handmatig-nachtelijk via
     workflow_dispatch met de schedule uitgeschakeld via
     vars.CANARY_RUNNER_ENABLED; nooit required check (D-12).
3. **Codacy-drempel en uitsluitingen? (RESOLVED)**
   - Resolutie: max-allowed-issues naar 0 voor nieuwe issues in plan
     50-15 taak 3, ruis opruimen of regels gemotiveerd uitsluiten via
     .codacy.yml in de repo, tool-fout faalt de job hard (D-07).
4. **File-size budget-waarden per laag? (RESOLVED)**
   - Resolutie: baseline-meting in plan 50-13 taak 2 tegen 50-BASELINE.md
     uit plan 50-01; budget is de huidige max per laag (productie en tests
     apart) met een alleen-krimpende allowlist als ratchet voor bestaande
     god-files.
5. **Playwright voor CDP-runner pinnen of handmatig documenteren? (RESOLVED)**
   - Resolutie: pinnen als devDependency met exacte versie in
     pnpm-lock.yaml, na het blocking-human legitimacy-checkpoint in plan
     50-18 taak 1 en installatie in auto-taak 2, zodat smoke en canary
     herhaalbaar zijn (T-50-SC).

## Sources

### Primary (HIGH confidence)
- Repo-tree `fd75e404` gelezen: 50-CONTEXT.md, REQUIREMENTS.md (Phase 50 +
  P46-FU-03), config.json, ci.yml, codacy.yml, deploy-pages.yml,
  .coveragerc, pyproject.toml, vitest.config.ts, package.json,
  requirements-dev.txt, eslint.config.js, tsconfig.json, plugin.json,
  check_decky_compliance.py, check_test_parity.py, tests/conftest.py,
  VCR-tests + fixtures-helper, install/uninstall/deploy.sh, site/index.html,
  SECURITY.md, docs/branch-protection.md, steam-machine-test.sh, koppen van
  spotify client/lyrics_client, main.py; paths.txt (1781 bestanden) voor
  laag-tellingen.
- npm registry (`npm view`): jsdom 31.3.0, @testing-library/react 16.3.3,
  @testing-library/dom 10.4.2, happy-dom 21.0.4 — versie/created/repo/peers.
- PyPI (`pip index versions vcrpy`): latest 10.0.0, 9.4.2 beschikbaar/gepind.
- gsd-tools package-legitimacy seam: verdicts + download-signalen.

### Secondary (MEDIUM confidence)
- Websearch naar Vitest+jsdom+RTL setup-patronen (setup-file, cleanup,
  per-file environment, jsdom-gaten) — alleen gebruikt als patroon-bevestiging,
  niet als package-bron; package-namen komen uit D-03.

### Tertiary (LOW confidence - needs validation)
- Alle [ASSUMED]-claims in Assumptions Log (A1–A11), elk met verificatie- of
  fallback-route voor planner/executor.

## Metadata

**Confidence breakdown:**
- Huidige stand: HIGH — direct uit tree/paths gelezen, met bestandsverwijzingen
- Standard stack: HIGH — registry-geverifieerd, locked decisions gevolgd
- Aanpak/volgorde: MEDIUM — wave/ratchet-advies, groottes hangen af van baseline-meting
- Pitfalls: HIGH — grotendeels uit audit + geverifieerde repo-stand

**Research date:** 2026-12-20
**Valid until:** 2027-01-19 (package-versies her-verifiëren bij installatie)

---
*Phase: 50-testsuite-herbouw-ci-gates-docs-site-sync*
*Research completed: 2026-12-20*
*Ready for planning: yes*
