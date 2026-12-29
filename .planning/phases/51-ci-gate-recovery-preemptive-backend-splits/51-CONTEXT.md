# Phase 51: CI Gate Recovery & Preemptive Backend Splits - Context

**Gathered:** 2026-12-29
**Status:** Ready for planning

<domain>
## Phase Boundary

Alle repository CI-gates weer schoon, deterministisch en zonder dubbel werk laten draaien, alle 9 live `ruff`-fouten oplossen, de verouderde allowlist-entry en 3 stale todos opruimen, en de 3 backend-modules rondom de 800-regelgrens eenrichtings- en cyclusvrij opsplitsen (`lifecycle.py`, `settings_rpc_groups.py`, `oauth_server.py`) zodat latere `v0.9.0-beta.3`-phases veilig op schone modules kunnen bouwen.

</domain>

<decisions>
## Implementation Decisions

### Backend-splits & re-export-compatibiliteit (`CI-01`)
- **D-01:** Houd de diff zo klein mogelijk met nul nieuwe Tarjan SCC-cycli door expliciete eenrichtingsimports + re-exports in de 3 bronmodules te behouden:
  - `py_modules/domains/audio/lifecycle.py` (804 regels → onder 800) importeert/re-exporteert uit `py_modules/domains/audio/spotify_client_lifecycle.py`
  - `py_modules/core/settings_rpc_groups.py` (699 regels) importeert/re-exporteert uit `py_modules/core/settings_rpc_validators.py`
  - `py_modules/integrations/spotify/oauth_server.py` (718 regels) importeert/re-exporteert uit `py_modules/integrations/spotify/oauth_profiles.py`
- **D-02:** Bestaande `rpc/`-callers en `unittest.mock.patch`-targets blijven ongewijzigd; waar tests direct op de bronmodule patchen, wordt een minimale forwarding-shim behouden zodat geen enkele bestaande test breekt.

### Test-parity baseline & code-kwaliteitsgates (`CI-02`, `CI-05`)
- **D-03:** Verplaats de default baseline van `scripts/check_test_parity.py` van het gearchiveerde `.planning/phases/50-.../50-PARITY-BASELINE.json` naar `scripts/test_parity_baseline.json` (naast `scripts/bench_baseline.json` en `scripts/coverage_ratchet.json`) en genereer een vers `--snapshot` op basis van de huidige test-tellingen.
- **D-04:** Los alle 9 live `ruff`-fouten op (8 auto-fixable `I001`/`UP012` + 1 `E501` in `py_modules/core/resilience_bookmarks.py:290`).
- **D-05:** Verwijder de verouderde `"src/core/fuzz.test.ts": 1` entry uit `ALLOWLIST_CONSOLE_LOG` in `scripts/check_test_theater.py` (er staan geen `console.log`-aanroepen meer in `src/core/fuzz.test.ts`).

### CI- & release-workflows (`CI-03`)
- **D-06:** Dedupliceer `.github/workflows/ci.yml`: vervang de 7 losse `python3 scripts/check_coverage_ratchet.py --layer <X>` aanroepen (na de initiële `pytest --cov`-run) door één enkele run met `--all --from-json` op basis van de JSON-coverage-output.
- **D-07:** Upgrade `.github/workflows/release.yml` op alle 3 jobs van `node-version: 20` naar `node-version: 22` en maak de volledige verificatiegates blokkerend: `codegen:check`, `typecheck`, `ruff`, `check_file_size.py`, `check_import_layering.py`, `check_test_parity.py`, `check_test_theater.py`, `pytest` coverage `--all --from-json`, Vitest en bundle check.
- **D-08:** SSH canary in `.github/workflows/release.yml` blijft draaien als `bash scripts/steam-machine-test.sh --verify-only` tenzij de vereiste SSH-secrets in de environment aanwezig zijn (secret-gated live canary).

### Stale todos opschonen (`CI-05`)
- **D-09:** Verplaats alle 3 stale todos uit `.planning/todos/pending/` naar `.planning/todos/completed/` met een korte resolved/superseded notitie als archief:
  - `2026-11-21-investigate-decky-loader-breakage-after-steam-update.md` (al `status: resolved`)
  - `industry-standards-research-milestone.md` (superseded door v0.8/v0.9 milestones)
  - `monolith-decomposition-inventory.md` (afgerond in Phases 31 en 50.1)

### the agent's Discretion
- Exacte keuze welke hulpfuncties/validators/profile-helpers per bronmodule verhuizen naar de nieuwe sibling-module, zolang `check_file_size.py` en `check_import_layering.py` slagen met ruime headroom onder 800 regels en nul nieuwe SCC-cycli.
- Exacte opmaak/volgorde van stappen en caching binnen `.github/workflows/ci.yml` en `.github/workflows/release.yml`, zolang alle gates deterministisch en eenmalig draaien.

### Folded Todos
- **Monolith decomposition and dead-code inventory** (`.planning/todos/pending/monolith-decomposition-inventory.md`, match-score 0.4): oorspronkelijk voor Phase 31; de 7 genoemde monolieten zijn al gesplitst in Phases 31 en 50.1. Wordt in Phase 51 samen met de andere 2 stale todos naar `.planning/todos/completed/` verplaatst (`CI-05`).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Roadmap & Requirements
- `.planning/ROADMAP.md` — Phase 51 scope, dependencies en success criteria
- `.planning/REQUIREMENTS.md` — `CI-01`, `CI-02`, `CI-03`, `CI-05`

### CI & Quality Gate Scripts
- `scripts/check_file_size.py` — 800-regelgrens per laag (`py:domains` e.a.)
- `scripts/check_import_layering.py` — import-layering en Tarjan SCC-cyclusdetectie
- `scripts/check_test_parity.py` — parity baseline (`DEFAULT_BASELINE` nu naar gearchiveerde Phase 50 map)
- `scripts/check_coverage_ratchet.py` — ondersteunt `evaluate_all_from_json` / `--all --from-json`
- `scripts/check_test_theater.py` — `ALLOWLIST_CONSOLE_LOG` met stale `src/core/fuzz.test.ts` entry
- `scripts/coverage_ratchet.json` & `scripts/bench_baseline.json` — bestaande conventie voor JSON-baselines in `scripts/`

### Workflows
- `.github/workflows/ci.yml` — pytest coverage + 7x losse coverage ratchet calls (lines 116–131)
- `.github/workflows/release.yml` — `node-version: 20` (lines 27, 99, 131), `verify`-job & `steam-machine-test.sh --verify-only`

### Backend Split Targets
- `py_modules/domains/audio/lifecycle.py` (804 regels, faalt budget) → `spotify_client_lifecycle.py`
- `py_modules/core/settings_rpc_groups.py` (699 regels) → `settings_rpc_validators.py`
- `py_modules/integrations/spotify/oauth_server.py` (718 regels) → `oauth_profiles.py`

### Stale Todos
- `.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`
- `.planning/todos/pending/industry-standards-research-milestone.md`
- `.planning/todos/pending/monolith-decomposition-inventory.md`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `scripts/check_coverage_ratchet.py`: heeft al `evaluate_all_from_json()` en `run_all_layers()`, dus alleen de CI-aanroep en JSON-report-flag in `pytest` hoeven worden aangepast.
- `scripts/coverage_ratchet.json` & `scripts/bench_baseline.json`: gevestigde plek voor gecontroleerde baseline-JSON's in `scripts/`.
- `.planning/todos/completed/`: bestaande archiefmap voor afgeronde todos.

### Established Patterns
- Forwarding shims / re-exports (zoals gebruikt in Phase 31 voor `cdp_bridge.py`, `rpc_playback.py`, `rpc_library.py`) behouden `unittest.mock.patch`-targets zonder alle callers in één commit te moeten aanpassen.
- Preemptieve splits (`settings_rpc_validators.py`, `oauth_profiles.py`) geven Phases 52 & 53 headroom onder de 800-regelgrens (bijv. voor de 22 ontbrekende settings-validators in `AUDIO-01`).

### Integration Points
- `py_modules/domains/audio/lifecycle.py` wordt aangeroepen door `main.py` en domein-lifecycle tests.
- `py_modules/core/settings_rpc_groups.py` wordt aangeroepen door `rpc/` settings-handlers; Phase 53 voegt hier de 22 missende validators aan toe in `settings_rpc_validators.py`.
- `py_modules/integrations/spotify/oauth_server.py` wordt gebruikt door OAuth-login en Phase 52 profile-sync.
- `scripts/steam-machine-test.sh --verify-only` wordt aangeroepen door `.github/workflows/release.yml` line 43.

</code_context>

<specifics>
## Specific Ideas

- Houd de `ruff`-fix voor `py_modules/core/resilience_bookmarks.py:290` (`E501`, 145 > 120 tekens) schoon zonder `# noqa` als wrapping leesbaar is.
- Zorg dat `check_file_size.py` ook in PowerShell/Windows én Linux CI hetzelfde resultaat geeft (Python telt totale regels inclusief lege regels).

</specifics>

<deferred>
## Deferred Ideas

Geen — de discussie bleef volledig binnen de scope van Phase 51.

</deferred>

---

*Phase: 51-CI Gate Recovery & Preemptive Backend Splits*
*Context gathered: 2026-12-29*
