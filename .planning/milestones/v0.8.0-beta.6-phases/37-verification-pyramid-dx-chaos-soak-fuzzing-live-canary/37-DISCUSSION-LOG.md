# Phase 37: Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-07
**Phase:** 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
**Areas discussed:** Testpiramide, Monoliet-opsplitsing & Offline VCRs, DX, pyproject.toml, Custom ESLint & Hot-Reload, Fuzzing, Chaos, 24h Soak, Mutation & Benchmarks, Compatibiliteitsmatrix & Live Steam Machine Canary

---

## Testpiramide, Monoliet-opsplitsing & Offline VCRs

| Option | Description | Selected |
|--------|-------------|----------|
| Frontend splitsen per feature/laag + legacy tests/test_*.py stapsgewijs indelen in tests/{unit,contract,integration,e2e}/ | Lage regressiekans, behoudt alle assertions | ✓ |
| Frontend splitsen + alle ~40 legacy tests/test_*.py in één keer verplaatsen | Hogere kans op import-breakage | |
| Alleen frontend-monolieten splitsen | Legacy Python-tests blijven ongeorganiseerd | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| Lichtgewicht pure-stdlib Python/TS VCR-replay + opnamescript | Geen extra dev-dependencies | |
| vcrpy (dev-dependency) voor Python + MSW (msw/node) voor Vitest frontend | Standaard VCR/HTTP-mock tooling met token-scrubbing | ✓ |
| Alleen handgeschreven mock-JSON fixtures | Geen record/replay scrubber | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| Assertion/case-parity check bij opsplitsing + minimale coverage-drempel in CI op core-modules | Strenge kwaliteitsborging | ✓ |
| Parity check bij opsplitsing, maar coverage alleen als rapport | Geen harde CI-fail | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| Unit + Contract standaard bij pre-commit/snelle run; volledige piramide (incl. Integration + E2E) in CI en via test:all | Houdt lokale iteratie snel | ✓ |
| Alle 4 lagen altijd draaien bij pre-commit, lokaal en CI | Trage pre-commit | |
| Jij beslist | Agent discretion | |

**User's choice:** Stapsgewijze opsplitsing, `vcrpy` + `msw`, **95% coverage-drempel** op core-modules (aangescherpt door gebruiker van 80% naar 95%), en snelle `unit + contract` lokaal vs. volledige piramide in CI.
**Notes:** Gebruiker vroeg verduidelijking over wat VCR-fixtures zijn alvorens optie 2 (`vcrpy` + `msw`) te kiezen.

---

## DX, pyproject.toml, Custom ESLint & Hot-Reload

| Option | Description | Selected |
|--------|-------------|----------|
| Ruff als harde error op alles; mypy strict op core/ & contracts/ en soepeler op legacy modules | Pragmatische invoering zonder honderden legacy mypy-errors | ✓ |
| Ruff én mypy --strict als harde error op de volledige Python-codebase | Alles direct strict | |
| Ruff en mypy voorlopig alleen als waarschuwing in CI | Geen harde gate | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| Alle 3 de custom TSX-regels (missing i18n keys, flow-children='row', raw <img>) als harde error | Vangt GamepadUI focus- en CSP-bugs direct | ✓ |
| flow-children='row' en raw <img> als error, missing i18n keys als warning | Minder streng op i18n | |
| Alle 3 als warning | Geen harde gate | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| pytest als primaire runner in pyproject.toml en package.json | Draait bestaande unittest + nieuwe pytest/hypothesis tests | ✓ |
| unittest behouden voor test:python en pytest als apart script | Twee losse runners | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| Cross-platform watch+SSH sync script (pnpm run dev:sync) met debounced upload + gerichte plugin_loader restart | Snelle dev-iteratie | ✓ |
| Eenvoudige file-watcher wrapper rond bestaande deploy.sh | Minder fijnmazig | |
| Jij beslist | Agent discretion | |

**User's choice:** Alle aanbevolen opties gekozen.

---

## Fuzzing, Chaos, 24h Soak, Mutation & Benchmarks

| Option | Description | Selected |
|--------|-------------|----------|
| Snelle fuzzing (100 runs) + chaos-tests op elke PR; diepe fuzzing (5000+ runs) + 24u Steam Machine soak als nightly/pre-release gate | Snelle PRs, diepe release-certificatie | ✓ |
| Fuzzing en chaos alleen bij release-tags/nightly draaien | Geen PR-dekking | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| >= 80% mutation score op kritieke core-modules als nightly/release gate + lokaal script | Voorkomt trage PRs | ✓ |
| >= 80% als harde PR-gate op gewijzigde core-modules | Langere PR-tijd | |
| Mutation testing alleen als informatief rapport | Geen harde gate | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| Ruime absolute plafonds op PRs + relatieve baseline-vergelijking (<= 20% regressie) met PR-summary tabel | Voorkomt false positives door runner-ruis | ✓ |
| Strikte fail op elke PR bij > 10% vertraging | Gevoelig voor CI-ruis | |
| Alleen benchmark-rapportage naar CI-artifact | Geen regressie-gate | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| Strikte lek-drempels: RSS/heap groei < 10% na warm-up, FD/handle delta <= +5, 0 uncaught TaskSupervisor crashes | Harde garantie tegen geheugen-/handle-lekken | ✓ |
| Alleen basisstabiliteit: proces blijft 24 uur draaien zonder crash/OOM | Minder gevoelig voor trage lekken | |
| Jij beslist | Agent discretion | |

**User's choice:** Alle aanbevolen opties gekozen.

---

## Compatibiliteitsmatrix & Live Steam Machine Canary

| Option | Description | Selected |
|--------|-------------|----------|
| Pre-run state/settings snapshot + automatische teardown-restore en alleen read-only of omkeerbare UI/CDP-checks | Volledig niet-destructief | ✓ |
| Apart geïsoleerd Spotify/SteamOS test-account zonder restore | Vereist apart account | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| Altijd logs + CDP screenshots opslaan in gitignored artifacts/canary/<timestamp>/; exit 0 vereist vóór elke release tag (.ps1 + .sh wrappers) | Volledige traceerbaarheid + harde release gate | ✓ |
| Alleen logs/screenshots bewaren wanneer de canary faalt | Minder bewijs bij groene runs | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| docs/COMPATIBILITY.md matrix (incl. Decky/Steam-update mitigaties) + geautomatiseerde CDP selector-fallback tests in scripts/cdp-tests/ | Levende documentatie + geautomatiseerde checks | ✓ |
| Alleen een statische compatibiliteitstabel in README.md | Geen automatische selector-verificatie | |
| Jij beslist | Agent discretion | |

| Option | Description | Selected |
|--------|-------------|----------|
| scripts/cdp-tests/*.mjs -> cdp:bundle -> steam-cdp-verify.mjs, aangeroepen door steam-machine-test.ps1/.sh na SSH-deploy & healthcheck | Hergebruik bestaande modulaire CDP-pipeline | ✓ |
| steam-machine-test.ps1/.sh draaien alleen CDP-tests zonder deploy/healthcheck-stap | Handmatige deploy nodig | |
| Jij beslist | Agent discretion | |

**User's choice:** Alle aanbevolen opties gekozen.

---

## the agent's Discretion

- Exacte submap-indeling van individuele legacy `tests/test_*.py` bestanden binnen `tests/{unit,contract,integration,e2e}/` en exacte `tests/fixtures/vcr/` mapstructuur.
- Exacte absolute micro-benchmark plafonds naast de `<= 20%` relatieve regressie-drempel.

## Deferred Ideas

Geen — alle onderwerpen bleven binnen de scope van Phase 37.
