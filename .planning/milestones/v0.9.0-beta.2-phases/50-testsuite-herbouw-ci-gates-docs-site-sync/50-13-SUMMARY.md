---
phase: 50
plan: 13
subsystem: ci-gates
tags: [compliance, ast, file-size, import-layering, test-09, ops-10]
status: complete
requires:
  - 50-01
  - 50-02
provides:
  - "scripts/check_decky_compliance.py with flags._root allowlist and Hard Platform Invariants AST scan"
  - "scripts/check_file_size.py with per-layer budgets and shrinking allowlist (41 baseline entries)"
  - "scripts/check_import_layering.py with AST layering and Tarjan SCC cycle baseline (15 upward pairs, 7 SCCs)"
affects:
  - 50-15
tech-stack:
  added: []
  patterns:
    - "AST-based static compliance and layering gates with motivated shrinking allowlists"
    - "Tarjan SCC file-level cycle detection (subset-only shrinking baseline)"
key-files:
  created:
    - scripts/check_file_size.py
    - tests/unit/test_check_file_size.py
    - scripts/check_import_layering.py
    - tests/unit/test_check_import_layering.py
  modified:
    - scripts/check_decky_compliance.py
    - tests/unit/test_decky_compliance.py
key-decisions:
  - "50-13: Legacy subprocess calls missing explicit shell=False are pinned in a shrinking per-file count allowlist (6 files); shell=True and string commands are never allowlisted"
  - "50-13: File-size budgets separate production and test layers at 800 lines (600 ts:root, 400 py:other) with 41 baseline allowlist entries"
  - "50-13: Import-layering encodes contracts (0) -> core (1) -> domains/features/integrations (2) -> rpc (3) -> main (4) and tracks 15 upward pairs + 7 file-level Tarjan SCCs"
  - "50-13: TS eslint no-restricted-imports intentionally deferred to plan 50-15 to avoid racing with wave-2 ESLint-cap reductions"
plan_head_before: 54d2d5728ff48f149e168bf2ee389d4c85245326
plan_head_after: a2260fa1d9ee11546e7ecc46d575043668f2fb3d
commits: 3
actuals:
  tokens: 14902
  tasks: 3
  commits: 3
duration: 4m
completed: 2026-12-21
---

# Phase 50 Plan 13: Gate-scripts (compliance, file-size, import-layering) Summary

Drie blokkerende gate-scripts gebouwd en voorzien van eigen positieve/negatieve unit-test fixtures (TEST-09, OPS-10, D-07), klaar voor CI-activering in plan 50-15.

## Completed Tasks

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | `check_decky_compliance.py` aanscherpen: `flags/_root`, AST-scan en 8 PR-invarianten | `0e2bd12` | `scripts/check_decky_compliance.py`, `tests/unit/test_decky_compliance.py` |
| 2 | `scripts/check_file_size.py` met per-laag budgetten en krimpende allowlist | `7c10b6f` | `scripts/check_file_size.py`, `tests/unit/test_check_file_size.py` |
| 3 | `scripts/check_import_layering.py` AST import-grafiek en Tarjan SCC cyclus-gate | `a2260fa` | `scripts/check_import_layering.py`, `tests/unit/test_check_import_layering.py` |

## Verification Results

- `python3 -m pytest tests/unit/test_decky_compliance.py -q && python3 scripts/check_decky_compliance.py` -> **16 passed, 3 subtests passed**; `Decky Store compliance check passed.`
- `python3 -m pytest tests/unit/test_check_file_size.py -q && python3 scripts/check_file_size.py` -> **7 passed**; `File-size budget check passed.`
- `python3 -m pytest tests/unit/test_check_import_layering.py -q && python3 scripts/check_import_layering.py` -> **7 passed**; `Import-layering check passed.`
- Pre-commit hooks (gitleaks + pytest) passed op alle 3 commits zonder `--no-verify`.

## Key Measurements

- **Hard Platform Invariants:**
  - 0 non-stdlib top-level imports in `main.py` / `py_modules/`.
  - 0 `os.system`, `eval`, `exec` of `shell=True` calls.
  - 0 `sys.modules[__name__]` indexeringen.
  - 6 legacy bestanden met exact gemeten `missing shell=False` tellingen op `LEGACY_SUBPROCESS_MISSING_SHELL_ALLOWLIST` (never allows `shell=True` or string commands).
  - 0 directe `https?://i.scdn.co/` URL's en 0 `flow-children="row"` in `src/` (comments uitgezonderd); `pointerEvents: "none"` aanwezig in `src/app/overlay/DeckifyOverlay.tsx`.
  - Invarianten (7) `steamwebhelper`/Chromium PipeWire-isolatie en (8) Spotify rate-limit-discipline zijn in de script-docstring expliciet gekoppeld aan hun owning tests en `docs/SPOTIFY_RATE_LIMITS.md`.
- **File-size baseline:** 41 bestanden boven budget vastgepind op actueel regelaantal (12 Python prod, 11 Python test, 12 TS prod, 6 TS test).
- **Import-layering baseline:** 15 unieke `(file, src_layer, tgt_layer)` opwaartse pairs (alle in `py_modules/core/*` orchestrators) en 7 Tarjan file-level SCC's vastgepind.

## Deviations from Plan

None - plan executed exactly as written. (Note: TS `eslint no-restricted-imports` intentionally deferred to plan 50-15 per plan specification.)

## Known Stubs

None.

## Self-Check: PASSED

- `scripts/check_decky_compliance.py` FOUND
- `tests/unit/test_decky_compliance.py` FOUND
- `scripts/check_file_size.py` FOUND
- `tests/unit/test_check_file_size.py` FOUND
- `scripts/check_import_layering.py` FOUND
- `tests/unit/test_check_import_layering.py` FOUND
- Commits `0e2bd12`, `7c10b6f`, `a2260fa` FOUND on HEAD
