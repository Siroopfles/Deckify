---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 07
subsystem: testing
tags: [pytest, coverage, integrations, main, fake-clock, ratchet, test-theater]
requires:
  - phase: 50-03
    provides: offline VCR cassettes and helper
  - phase: 50-05
    provides: core/domains test infrastructure
  - phase: 50-06
    provides: FakeClock fixture and rpc/features ratchet progress
provides:
  - 100.00% line and branch coverage on main.py with ratchet floor 100.0
  - Zero real sleeps across all 6 test files owned by plan 50-07
  - Upward ratchet on py_modules/integrations (78.0 -> 81.0, ~82.02% combined)
  - New behavior tests in tests/unit/test_integrations_layer_coverage.py
affects:
  - 50-08
  - 50-19
tech-stack:
  added: []
  patterns:
    - importlib.util.spec_from_file_location + patch.dict(sys.modules, {"decky": None}) for testing import fallback without sys.modules mutation
    - FakeClock / asyncio.Event / threading.Event replacing real sleeps in integration & unit tests
key-files:
  created:
    - tests/unit/test_main_entrypoint_coverage.py
    - tests/unit/test_integrations_layer_coverage.py
  modified:
    - main.py
    - scripts/coverage_ratchet.json
    - scripts/check_test_theater.py
    - tests/integration/test_mpris.py
    - tests/integration/test_spotify.py
    - tests/unit/test_final_coverage.py
    - tests/unit/test_multi_account_oauth.py
    - tests/unit/test_py_modules.py
    - tests/unit/test_rate_limiter_scheduler.py
key-decisions:
  - "Do not fake 100% on py_modules/integrations via bogus pragmas or lowered thresholds; ratchet truthfully from 78.0 to 81.0 based on measured ~82.02% combined coverage and list the remaining 13 modules explicitly."
  - "Preserve Spotify client.py Retry-After honoring (docs/SPOTIFY_RATE_LIMITS.md) and update stale test_429_breaker_capped_at_60s assertion instead of weakening backoff."
status: complete
actuals:
  tasks: 3
  commits: 4
  plan_head_before: fcdaf03
  plan_head_after: edfacaa
completed: 2026-12-21
---

# Phase 50 Plan 07: Python Coverage Integrations & Main Entrypoint Summary

**`main.py` op 100,00% lines & branches (ratchet 100.0), alle 6 `50-07`-sleep-bestanden sleep-vrij met geschrompelde allowlists, en `py_modules/integrations` opgetrokken van 78,94% naar ~82,02% combined (ratchet 78.0 → 81.0).**

## Per-Laag Dekkingsresultaten (Task 3)

| Laag | Baseline Combined | Huidig Resultaat | Ratchet Floor (`scripts/coverage_ratchet.json`) | Opmerking |
|------|-------------------|------------------|-------------------------------------------------|-----------|
| `main` | 88.84% (92.46% lines / 67.65% branches) | **100.00%** (199/199 lines, 34/34 branches) | **100.0** | `main.py:28` pragma voorzien van `-- Decky Loader sys.path bootstrap` |
| `rpc` | 62.89% | *(reeds in 50-06 op 100.0 gezet)* | **100.0** | ongewijzigd |
| `features` | 79.75% | *(nog niet op 100.0 in 50-06)* | **79.0** | ongewijzigd |
| `integrations` | 78.94% (82.47% lines / 69.67% branches) | **~82.02%** (85.60% lines / 72.63% branches, union-meting) | **81.0** | opgetrokken zonder valse pragmas; 13 grote modules nog onder 100% |

### Per-Module Resultaten in `tests/unit/test_integrations_layer_coverage.py`
- `py_modules/integrations/spotify/auth.py`: **100.00%** (0 miss lines, 0 miss branches)
- `py_modules/integrations/steam/system.py`: **98.08%** (0 miss lines, 1 miss branch; fixed-argv + `shell=False` + `LD_LIBRARY_PATH` stripped)
- `py_modules/integrations/cdp/canvas.py`: **96.95%**
- `py_modules/integrations/cdp/cache.py`: **95.42%**
- `py_modules/integrations/steam/mode.py`: **95.31%**
- `py_modules/integrations/cdp/client.py`: **95.21%**
- `py_modules/integrations/mpris/worker.py`: **85.71%** (was **0.00%**)

### Resterend Gat voor `integrations` 100% (eerlijk gedocumenteerd)
De volgende 13 grotere modules zitten nog onder 100% en vereisen een vervolg-pass voordat `integrations.floor` op `100.0` vergrendeld kan worden:
- `cdp/offline.py`, `cdp/library.py`, `cdp/player.py`, `cdp/discovery.py`
- `mpris/worker_manager.py`, `mpris/service.py`, `mpris/dbus_wire.py`
- `images/proxy.py`
- `spotify/client.py`, `spotify/lyrics_client.py`, `spotify/oauth_server.py`
- `steam/input_watch.py`, `steam/vdf_parser.py`

## Task Commits

| Commit | Beschrijving |
|--------|--------------|
| `6ed55bc` | `test(50-07): cover main.py entrypoint to 100% lines and branches` |
| `19a5afb` | `test(50-07): replace 50-07 sleeps with FakeClock/events and shrink allowlists` |
| `68f722e` | `test(50-07): add behavior tests for integrations layer modules` |
| `edfacaa` | `chore(50-07): ratchet integrations coverage floor from 78.0 to 81.0` |

## Verificatie

- `python3 -m pytest tests/unit/test_main_entrypoint_coverage.py --cov=main --cov-branch --cov-fail-under=100 -q` → **12 passed, 100.00%**
- `python3 scripts/check_test_theater.py` → **Test theater gate (6 checks) PASSED.**
- `python3 scripts/check_test_theater.py --check-sleeps` → **Test sleep gate PASSED.**
- `tests/unit/test_integrations_layer_coverage.py` + 16 integratie-/unit-suites → **222 passed, 40 subtests passed, 0 failed**
- Alle commits geslaagd door `.husky/pre-commit` (gitleaks, bandit, pytest) zonder `--no-verify`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed stale `worker_manager` patch target in `tests/integration/test_mpris.py`**
- **Found during:** Task 1 verificatie
- **Issue:** `test_mpris_proxy_supervision_external_vs_managed` patchte `mpris.shutil`, `mpris._exec` en `mpris.subprocess`, maar deze wonen na decompositie in `py_modules.integrations.mpris.worker_manager`.
- **Fix:** Patch-targets verlegd naar `py_modules.integrations.mpris.worker_manager`.
- **Commit:** `19a5afb`

**2. [Rule 1 - Bug] Fixed stale `Retry-After` assertion in `tests/integration/test_spotify.py`**
- **Found during:** Task 1 pre-commit
- **Issue:** `test_429_breaker_capped_at_60s` verwachtte `retry_after <= 60.0` bij header `Retry-After: 999`, terwijl `client.py` bewust `cooldown = max(retry_after, exp_backoff)` doet conform `docs/SPOTIFY_RATE_LIMITS.md`.
- **Fix:** Assertion geüpdatet naar `retry_after >= 999.0` (server-directed `Retry-After` wordt nooit ingekort); tevens redundante `decky`-stub verwijderd en allowlist-entry opgeruimd.
- **Commit:** `19a5afb`

**3. [Rule 1 - Bug] Fixed missing `busctl` executable mock in `tests/unit/test_final_coverage.py`**
- **Found during:** Task 1 pre-commit
- **Issue:** `test_device_suspend_monitor_edge_cases` patchte `os.path.exists` i.p.v. `os.path.isfile` + `os.access`, waardoor de test op Termux zonder `/usr/bin/busctl` vroegtijdig terugkeerde.
- **Fix:** `os.path.isfile` en `os.access` gepatcht.
- **Commit:** `19a5afb`

## Known Stubs / Deferred Issues

- `py_modules/integrations/` staat op ~82.02% combined (ratchet `81.0`), nog niet op de D-02-eindnorm `100.0`.
- `py_modules/features/` ratchet staat op `79.0` (niet in dit plan aangepast).
- `tests/unit/test_private_patch_seams.py` heeft nog 1 vooraf bestaande mismatch voor het in 50-04 verwijderde `tests/e2e/test_e2e_requirements.py` (`test_rate_limiter_scheduler.py` is in dit plan wel bijgewerkt van 3 → 2).

## Self-Check: PASSED

- `tests/unit/test_main_entrypoint_coverage.py` aanwezig en groen (100% op `main.py`).
- `tests/unit/test_integrations_layer_coverage.py` aanwezig en groen (18 tests).
- Commits `6ed55bc`, `19a5afb`, `68f722e`, `edfacaa` aanwezig op `gsd/phase-50-testsuite-herbouw-ci-gates-docs-site-sync`.
- `check_test_theater.py` en `check_test_theater.py --check-sleeps` beide PASSED.
