---
phase: 38-ci-strict-quality-gates-and-pr-29-closure
plan: 01
subsystem: ci-quality-gates
tags: [ci, ruff, bandit, test-parity, cjk]
status: complete
requires: []
provides:
  - Updated DEFAULT_BASELINE in scripts/check_test_parity.py pointing to archived v0.8.0-beta.6 baseline
  - Full-severity Bandit SARIF upload in .github/workflows/ci.yml (no -ll filter)
  - Safe pactl resolution via shutil.which in py_modules/domains/playback/volume.py (zero B607)
  - Losslessly deduplicated HANZI_PINYIN in py_modules/features/cjk_tables.py (0 duplicate keys)
  - Restored full ruff lint config in pyproject.toml (select E, F, I, UP, B, SIM; zero ignores)
affects: [CI-01, CI-04, CI-05]
key-files:
  modified:
    - scripts/check_test_parity.py
    - .github/workflows/ci.yml
    - py_modules/domains/playback/volume.py
    - py_modules/features/cjk_tables.py
    - pyproject.toml
    - main.py
    - py_modules/core/config.py
    - py_modules/integrations/mpris/service.py
decisions:
  - Resolved pactl B607 sites in volume.py using shutil.which("pactl") or "/usr/bin/pactl" (no test asserted literal "pactl" argv[0]).
  - Preserved all intentional re-export / mock-target imports in main.py (inline # noqa: E402, F401), config.py, and mpris/service.py (explicit X as X aliases) so zero runtime/test attributes were lost.
  - Wrapped embedded JS/SQL/shell lines inside triple-quoted strings rather than appending # noqa: E501 inside string contents.
metrics:
  completed: 2026-12-13
  tasks: 3
actuals:
  tasks: 3
  commits: 3
---

# Phase 38 Plan 01: Mechanical CI Config & Strict Ruff Gate Summary

Restored the mechanical CI gates and full `ruff` rule set (`E`, `F`, `I`, `UP`, `B`, `SIM`) with zero temporary ignores: updated the archived v0.8.0-beta.6 test-parity baseline path, removed `-ll` from the Bandit SARIF upload and resolved all 3 `B607` `pactl` calls in `volume.py`, deduplicated all 44 duplicate key occurrences in `cjk_tables.py` (`HANZI_PINYIN`), and fixed all 963 `ruff` errors so `ruff check .` exits 0 cleanly.

## Commits

| Task | Name | Commit | Key Files |
|------|------|--------|-----------|
| 1 | Update test-parity baseline path | `b1a3951` | `scripts/check_test_parity.py` |
| 2 | Remove Bandit `-ll` filter and resolve `B607` sites | `23cfb76` | `.github/workflows/ci.yml`, `py_modules/domains/playback/volume.py` |
| 3 | Deduplicate `cjk_tables.py`, remove ruff ignores, pass `ruff check .` | `1964e9f` | `py_modules/features/cjk_tables.py`, `pyproject.toml`, `main.py`, `py_modules/**`, `tests/**` |

## Verification Results

- `python scripts/check_test_parity.py`: **PASSED** — `python=(1017/988 cases, 4693/4570 assertions), vitest=(557/542 cases, 2958/2916 assertions)`.
- `python -m bandit -r py_modules main.py -c .bandit.yaml --severity-level high`: **PASSED** — `High: 0, Medium: 0, Low: 98` (down from 101 LOW; all 3 `B607` in `volume.py` cleared).
- `HANZI_PINYIN` AST verification: **PASSED** — removed 44 duplicate key occurrences, 666 unique keys, exact identical key→value mapping.
- `python -m ruff check .` (with `ruff==0.17.6`, zero `ignore` and zero `per-file-ignores` in `pyproject.toml`): **PASSED** — `All checks passed!`.
- `pytest tests/unit tests/contract tests/integration`: **PASSED** — 889 passed, 12 skipped, 0 failed (887 passed + 2 `test_mpris.py` failures fixed by restoring `mpris/service.py` re-exports, then `test_mpris.py` 12/12 passed; pre-commit hook on `1964e9f` ran 832 passed, 8 skipped, 0 failed + `codegen:check` 0 drifted files + `gitleaks` no leaks).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Restored re-export/mock-target imports stripped by `ruff --fix` (`F401`)**
- **Found during:** Task 3 pytest verification
- **Issue:** `ruff check --fix` removed `F401` re-exports from `py_modules/core/config.py`, `main.py`, and `py_modules/integrations/mpris/service.py`, breaking imports in `engine.py`, `test_mpris.py`, and `patch.object(main, ...)` test hooks.
- **Fix:** Restored explicit `X as X` re-export aliases in `py_modules/core/config.py` and `py_modules/integrations/mpris/service.py`, and kept `main.py`'s facade/shim imports with inline `# noqa: E402, F401`. Also added barrel symbols to `__all__` in the 4 `__init__.py` files.
- **Commit:** `1964e9f`

**2. [Rule 1 - Bug] Avoided `# noqa: E501` inside Python 3.12+ multiline f-string JS bodies**
- **Found during:** Task 3 `E501` cleanup
- **Issue:** `tokenize` did not flag multiline f-string interiors as multiline strings, initially placing `# noqa: E501` inside 7 embedded JS lines in `lifecycle.py`, `library.py`, and `offline.py`.
- **Fix:** Removed those comments and cleanly wrapped all 7 JS lines plus the remaining 24 JS/SQL/shell lines in `cdp/discovery.py`, `cdp/library.py`, `cdp/player.py`, `resilience.py`, `storage.py`, and `spotify/client.py`.
- **Commit:** `1964e9f`

## Known Stubs

None.

## Self-Check: PASSED

- All 3 commits verified on `gsd/phase-37.4.1-address-tech-debt-audit-metadata-unused-rpc-methods`: `b1a3951`, `23cfb76`, `1964e9f`.
- All Plan 38-01 acceptance checks (`check_test_parity.py`, `bandit --severity-level high`, `ruff check .`) exit 0.
- `git status --short` clean except for this SUMMARY.md.
