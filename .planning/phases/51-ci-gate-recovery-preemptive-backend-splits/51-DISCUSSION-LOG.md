# Phase 51: CI Gate Recovery & Preemptive Backend Splits - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-29
**Phase:** 51-CI Gate Recovery & Preemptive Backend Splits
**Areas discussed:** Backend-splits & re-export-compatibiliteit, Test-parity baseline-locatie & snapshot, Release-workflow gates & SSH canary, Stale todos afhandelen

---

## Backend-splits & re-export-compatibiliteit

| Option | Description | Selected |
|--------|-------------|----------|
| (Recommended) Behoud expliciete re-exports | Behoud expliciete re-exports in de 3 bronmodules (en minimale forwarding shim voor `mock.patch` indien nodig); callers blijven voorlopig ongewijzigd | |
| Migreer alle interne callers direct | Migreer alle interne callers direct naar de nieuwe modules zonder re-exports in de oude bestanden | |
| Jij beslist | Kies wat de kleinste diff en nul nieuwe SCC-cycli geeft | ✓ |

**User's choice:** Jij beslist (kies wat de kleinste diff en nul nieuwe SCC-cycli geeft)
**Notes:** Vastgelegd als expliciete re-exports met eenrichtingsimports (`lifecycle.py` → `spotify_client_lifecycle.py`, `settings_rpc_groups.py` → `settings_rpc_validators.py`, `oauth_server.py` → `oauth_profiles.py`) zodat `rpc/`-callers en `unittest.mock.patch`-targets heel blijven zonder nieuwe SCC-cycli.

---

## Test-parity baseline-locatie & snapshot

| Option | Description | Selected |
|--------|-------------|----------|
| (Recommended) `scripts/test_parity_baseline.json` + vers `--snapshot` | Plaats naast `bench_baseline.json` en `coverage_ratchet.json` en maak een vers snapshot op basis van huidige test-tellingen | ✓ |
| `.github/baselines/test_parity_baseline.json` + vers `--snapshot` | Losse baselines-map onder `.github/` | |
| Herstel oude Phase 50 baseline uit git history | Zoek de oude `50-PARITY-BASELINE.json` terug uit history/archive | |

**User's choice:** (Recommended) Plaats in `scripts/test_parity_baseline.json` en maak een vers `--snapshot` op basis van de huidige test-tellingen
**Notes:** Sluit aan bij bestaande baseline-conventie in `scripts/`.

---

## Release-workflow gates & SSH canary

| Option | Description | Selected |
|--------|-------------|----------|
| (Recommended) Node 22 + volledige gates + secret-gated SSH canary | `codegen:check`, `typecheck`, `ruff`, `check_file_size`, `check_import_layering`, `check_test_parity`, `check_test_theater`, pytest coverage `--all --from-json`, Vitest, bundle check; SSH canary blijft `--verify-only` tenzij SSH-secrets aanwezig zijn | ✓ |
| Node 22 + volledige gates + altijd `--verify-only` | Nooit live SSH vanuit `release.yml` | |
| Node 22 + minimale extra gates | Alleen huidige verify-job + `ruff` + `check_file_size`; SSH canary optioneel secret-gated | |

**User's choice:** (Recommended) Node 22 + volledige verificatiegates; SSH canary blijft `--verify-only` tenzij SSH-secrets aanwezig zijn
**Notes:** Alle 3 jobs in `.github/workflows/release.yml` gaan van `node-version: 20` naar `node-version: 22`.

---

## Stale todos afhandelen

| Option | Description | Selected |
|--------|-------------|----------|
| (Recommended) Verplaats alle 3 naar `.planning/todos/completed/` | Archiveer met korte resolved/superseded notitie | ✓ |
| Verplaats naar `.planning/todos/done/` | Aansluiten bij bestaande `done`-map | |
| Verwijder permanent uit git | Verwijder alle 3 bestanden uit `.planning/todos/pending/` | |

**User's choice:** (Recommended) Verplaats alle 3 stale todos naar `.planning/todos/completed/` (met korte resolved/superseded notitie) als archief
**Notes:** Inclusief `monolith-decomposition-inventory.md` die door `todo.match-phase` werd gematcht (score 0.4).

---

## the agent's Discretion

- Backend-splits: kleinste diff + nul nieuwe SCC-cycli (ingevuld met expliciete eenrichtingsimports en re-exports + minimale forwarding shims waar tests op de bronmodule patchen).
- Exacte functieverdeling per split en workflow-stapvolgorde/caching in `ci.yml` en `release.yml`.

## Deferred Ideas

Geen.
