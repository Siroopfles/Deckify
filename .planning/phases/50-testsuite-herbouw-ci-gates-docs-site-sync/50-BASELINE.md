# Phase 50 Coverage & Config Baseline

**Datum:** 2026-12-21  
**Branch:** `gsd/phase-50-testsuite-herbouw-ci-gates-docs-site-sync`  
**Doel:** Vastgelegde uitgangsmeting per laag (D-02, TEST-08, T-50-03) voordat de ratchet-plannen (50-03 t/m 50-19) de vloeren richting 100% optrekken.

---

## 1. Config-bron Consolidatie (A1)

### Voor consolidatie
`python3 -m coverage debug config` toonde dat `.coveragerc` **als enige** werd gelezen en `pyproject.toml` `[tool.coverage]` stil overschaduwde:

| Veld | `.coveragerc` (oude effectieve waarde) | `pyproject.toml` (genegeerd) |
|------|----------------------------------------|------------------------------|
| `config_file` | `.coveragerc` | — |
| `branch` | `False` | `False` (niet ingesteld) |
| `fail_under` | `0.0` | `95` |

### Na consolidatie
`.coveragerc` is verwijderd uit de repository. `python3 -m coverage debug config` leest uitsluitend `pyproject.toml`:

| Veld | `pyproject.toml` (enige bron) |
|------|-------------------------------|
| `config_file` | `pyproject.toml` |
| `source` | `["py_modules", "main"]` |
| `branch` | `True` |
| `fail_under` | `83.0` (totale ratchet-startwaarde; harde 100 pas in plan 50-19) |
| Per-laag floors | `scripts/coverage_ratchet.json` (`core`, `contracts`, `domains` op `>= 95.0`) |

### `exclude_lines` audit (per regel gemotiveerd)

| Patroon | Status | Motivatie |
|---------|--------|-----------|
| `pragma: no cover` | behouden | Alleen toegestaan met expliciete reden in de code (gecontroleerd door `scripts/check_test_theater.py` uit 50-02). |
| `def __repr__` | behouden | Debug-weergave zonder businesslogica. |
| `raise AssertionError` | behouden | Onbereikbare verdedigingsassertions. |
| `raise NotImplementedError` | behouden | Abstracte interface-placeholders. |
| `if __name__ == .__main__.:` | behouden | CLI-entrypoint guards die in losse unit-tests niet direct als module worden uitgevoerd. |
| `except ImportError:` | behouden | Optionele platform-/SteamOS-importfallbacks (pure-stdlib omgeving). |

---

## 2. Python Per-Laag Baseline

**Commando:**
```bash
python3 -m pytest tests/unit tests/contract tests/integration tests/e2e \
  --cov=py_modules --cov=main --cov-branch --cov-report=json:/tmp/deckify_py_cov.json -q
```
**Omgeving:** Python 3.13.13 (Termux / aarch64), `pytest 9.2.0`, `coverage 7.18.0`, `pytest-cov 7.0.0`, `pytest-asyncio 1.5.0`, `vcrpy 9.4.2`.  
**Testresultaat:** 1618 passed, 43 failed, 6 skipped, 141 subtests passed (duur: 4m21s). De 43 failures zijn voornamelijk pre-existing theater-tests (`test_e2e_requirements.py`) en module-level/mocking failures die in plannen 50-03 t/m 50-08 worden opgelost.

| Laag | Bestanden | Lines | Line % | Branches | Branch % | Combined % | Ratchet Floor (`coverage_ratchet.json`) |
|------|-----------|-------|--------|----------|----------|------------|------------------------------------------|
| `contracts` | 7 | 751 / 751 | 100.00% | 13 / 14 | 92.86% | 99.87% | **99.8%** |
| `core` | 32 | 4938 / 5470 | 90.27% | 1544 / 1968 | 78.46% | 87.15% | **95.0%** *(vergrendeld ≥ 95 per D-02)* |
| `domains` | 28 | 6710 / 7485 | 89.65% | 2373 / 2940 | 80.71% | 87.13% | **95.0%** *(vergrendeld ≥ 95 per D-02)* |
| `features` | 27 | 5868 / 7044 | 83.30% | 1900 / 2696 | 70.47% | 79.75% | **79.0%** |
| `integrations` | 26 | 4014 / 4867 | 82.47% | 1293 / 1856 | 69.67% | 78.94% | **78.0%** |
| `rpc` | 6 | 851 / 1288 | 66.07% | 66 / 170 | 38.82% | 62.89% | **62.0%** |
| `main` | 1 | 184 / 199 | 92.46% | 23 / 34 | 67.65% | 88.84% | **88.0%** |
| `other` | 1 | 14 / 14 | 100.00% | 0 / 0 | 100.00% | 100.00% | *(niet apart geratchet)* |
| **TOTAL** | **128** | **23330 / 27118** | **86.03%** | **7212 / 9678** | **74.52%** | **83.00%** | **`fail_under = 83` in `pyproject.toml`** |

**Ratchet-beleid (D-02):** `core`, `contracts` en `domains` worden **nooit** onder de oude 95-norm gezet, ook al ligt de gemeten combined (lines + branches) baseline van `core` (87.15%) en `domains` (87.13%) onder 95% zodra branch-coverage aan staat. Dat gat wordt met echte tests gedicht in plannen 50-05 t/m 50-08.

---

## 3. Vitest Per-Laag Baseline

**Commando:** read-only Vitest baseline over alle zes `src/`-lagen plus root-bestanden (voorafgaand aan `jsdom`/RTL-migratie).  
**Testresultaat:** 74/74 testbestanden, 844/844 tests groen.

| Laag | Status in baseline | Opmerking |
|------|--------------------|-----------|
| `app` | opgenomen in `vitest.config.ts` `include` | Bulk RTL-migratie in plan 50-09 |
| `contracts` | opgenomen in `vitest.config.ts` `include` | Target 100% in plan 50-12 |
| `core` | opgenomen in `vitest.config.ts` `include` | Target 100% in plan 50-12 |
| `features` | opgenomen in `vitest.config.ts` `include` | Bulk RTL-migratie in plannen 50-10 en 50-11 |
| `i18n` | opgenomen in `vitest.config.ts` `include` | Target 100% in plan 50-12 |
| `shared` | opgenomen in `vitest.config.ts` `include` | Bulk RTL-migratie in plan 50-09 |
| `root` (`src/index.tsx`, `src/utils.ts`) | opgenomen in `vitest.config.ts` `include` | Target 100% in plan 50-12 |
| **TOTAL** | **73.79% lines / 60.86% branches** | `perFile: true`, ratchet-start drempels in `vitest.config.ts`: 70% lines/functions/statements, 55% branches |

---

## 4. Omgevingsafwijking (Termux)

- `hypothesis==6.173.3` faalt bij het bouwen op `aarch64-unknown-linux-android` omdat de build-dependency `maturin` geen ondersteunde `rustup` target triple vindt.
- `coverage==7.18.0`, `pytest-cov==7.0.0`, `pytest-asyncio==1.5.0`, `vcrpy==9.4.2`, `pytest==9.2.0` en `PyYAML==6.0.4` zijn alle succesvol geïnstalleerd en werken.
- Op GitHub Actions (`ubuntu-latest`, Python 3.11) blijft de volledige `requirements-dev.txt` inclusief `hypothesis==6.173.3` exact gepind.
