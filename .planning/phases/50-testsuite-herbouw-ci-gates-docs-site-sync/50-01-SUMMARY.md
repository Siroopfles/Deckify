---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 01
subsystem: testing
tags: [coverage, ratchet, vitest, jsdom, testing-library, eslint, ci]
requires: []
provides:
  - "Single Python coverage config source (pyproject.toml with branch = true, fail_under = 83)"
  - "Per-layer Python coverage ratchet script + JSON config (core/contracts/domains locked >= 95.0)"
  - "jsdom 31.3.0 + @testing-library/react 16.3.3 + @testing-library/dom 10.4.2 test harness"
  - "Real React 18.3.1 RTL spike test (SilentBanner.test.tsx, 13/13 green)"
  - "ESLint cap lowered from 122 to 118 (0 errors, 118 warnings)"
affects:
  - "50-03..50-19 (all subsequent coverage ratchet, RTL migration, and ESLint cap plans)"
tech-stack:
  added:
    - "jsdom@31.3.0 (devDependency)"
    - "@testing-library/react@16.3.3 (devDependency)"
    - "@testing-library/dom@10.4.2 (devDependency)"
    - "react@18.3.1 (devDependency, exact)"
    - "react-dom@18.3.1 (devDependency, exact)"
    - "coverage==7.18.0 (requirements-dev.txt)"
    - "pytest-cov==7.0.0 (moved from ci.yml to requirements-dev.txt)"
  patterns:
    - "Per-layer Python coverage ratchet via scripts/check_coverage_ratchet.py + scripts/coverage_ratchet.json"
    - "Per-file // @vitest-environment node pragma for legacy node-mock tests pending RTL migration"
    - "DeckifyPillButton replacing styled DialogButton without onGamepadFocus"
key-files:
  created:
    - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-BASELINE.md"
    - "scripts/check_coverage_ratchet.py"
    - "scripts/coverage_ratchet.json"
    - "tests/unit/test_check_coverage_ratchet.py"
    - "src/test/setup.ts"
  modified:
    - "pyproject.toml"
    - "requirements-dev.txt"
    - "vitest.config.ts"
    - "package.json"
    - "pnpm-lock.yaml"
    - ".github/workflows/ci.yml"
    - "src/app/overlay/SilentBanner.test.tsx"
    - "src/features/settings/SettingsTab.test.tsx"
    - "src/core/steamMenu.test.tsx"
    - "src/app/overlay/DeckifyOverlayWrapper.tsx"
    - "src/app/qam/QamQrLoginPanel.tsx"
    - "src/app/qam/QuickAccessMenu.tsx"
    - "src/app/qam/qamSnapshotHelpers.ts"
    - "src/features/library/LikedSongsTab.tsx"
    - "src/features/library/SearchTab.tsx"
    - "src/features/playback/DevicesTab.tsx"
    - "src/features/playback/LyricsTab.tsx"
    - "src/features/settings/LatencyCalibrationModal.tsx"
    - "src/features/settings/settingsAudioCards.tsx"
    - "src/features/settings/settingsIntegrationCards.tsx"
    - "src/features/settings/settingsPlaybackCards.tsx"
    - "src/features/soundtracks/GameEqModal.tsx"
    - "src/index.tsx"
    - "src/shared/components/InteractiveRow.tsx"
    - "src/shared/components/TrackFilterSortBar.tsx"
  deleted:
    - ".coveragerc"
decisions:
  - "Consolidated Python coverage exclusively into pyproject.toml with branch = true and fail_under = 83 (ratchet start value)."
  - "Locked core, contracts, and domains ratchet floors at >= 95.0 per D-02 even though combined (line+branch) baseline is 87.15% (core) and 87.13% (domains)."
  - "Kept jsdom as default Vitest environment with per-file // @vitest-environment node on 10 legacy tests pending plans 50-09..50-11."
  - "Pinned react@18.3.1 and react-dom@18.3.1 as exact devDependencies to resolve react/jsx-dev-runtime and match Steam Deck React 18."
metrics:
  completed: "2026-12-21"
  tasks: 3
  commits: 2
status: complete
actuals:
  tasks: 3
  commits: 2
  plan_head_before: "666f426"
  plan_head_after: "04235e4"
---

# Phase 50 Plan 01: Tracer — Coverage Baseline, Config Consolidation & jsdom/RTL Harness Summary

**Geconsolideerde coverage-config (`pyproject.toml` met `branch = true`, `.coveragerc` verwijderd), per-laag Python-ratchet, `jsdom`/`@testing-library/react`-harness met echte React 18.3.1 `SilentBanner`-spike (13/13 groen) en ESLint-cap verlaagd naar 118 (0 errors, 118 warnings; 74/74 Vitest-bestanden, 844/844 tests groen).**

## Checkpoint Approval (Task 2 — T-50-SC)

- De gebruiker heeft expliciet goedkeuring gegeven voor:
  1. `jsdom@31.3.0`, `@testing-library/react@16.3.3`, `@testing-library/dom@10.4.2` als npm devDependencies.
  2. Alle Python dev dependencies uit `requirements-dev.txt` (inclusief exact gepinde `coverage==7.18.0` en `pytest-cov==7.0.0` verplaatst uit `ci.yml`).
  3. Het echt fixen van de ESLint warnings in `src/` (van 153 terug naar `<= 118`) zodat `.github/workflows/ci.yml` cap `118` groen is.

## Tasks & Commits

| Task | Description | Commit |
|------|-------------|--------|
| 1 | Python baseline per laag in `50-BASELINE.md`, `.coveragerc` verwijderd, `pyproject.toml` als enige bron (`branch = true`, `fail_under = 83`), `scripts/check_coverage_ratchet.py`, `scripts/coverage_ratchet.json`, `tests/unit/test_check_coverage_ratchet.py`, exact pinning in `requirements-dev.txt` | `8a88141` |
| 2+3 | `jsdom@31.3.0` + RTL + `react@18.3.1` + `react-dom@18.3.1`, `vitest.config.ts`, `src/test/setup.ts`, `SilentBanner.test.tsx` gemigreerd naar RTL zonder `react`-mock, 10 legacy node-mock tests voorzien van `// @vitest-environment node`, ESLint warnings 153 → 118 (0 errors), `ci.yml` cap 118 + 7 per-laag ratchet-stappen | `04235e4` |

## Measured Baseline (`50-BASELINE.md`)

### Python (128 bestanden, 1618 passed / 43 failed / 6 skipped)
- `contracts`: 100.00% lines / 92.86% branches / **99.87% combined** (floor **99.8%**)
- `core`: 90.27% lines / 78.46% branches / **87.15% combined** (floor **95.0%** — vergrendeld ≥ 95 per D-02)
- `domains`: 89.65% lines / 80.71% branches / **87.13% combined** (floor **95.0%** — vergrendeld ≥ 95 per D-02)
- `features`: 83.30% lines / 70.47% branches / **79.75% combined** (floor **79.0%**)
- `integrations`: 82.47% lines / 69.67% branches / **78.94% combined** (floor **78.0%**)
- `rpc`: 66.07% lines / 38.82% branches / **62.89% combined** (floor **62.0%**)
- `main`: 92.46% lines / 67.65% branches / **88.84% combined** (floor **88.0%**)
- **TOTAL**: 86.03% lines / 74.52% branches / **83.00% combined**

### Vitest (74/74 bestanden, 844/844 tests)
- **TOTAL**: 73.79% lines / 60.86% branches (ratchet-start drempels in `vitest.config.ts`: 70% lines/functions/statements, 55% branches, `perFile: true`).

## Deviations from Plan

1. **[Rule 3 - Environment] Termux `hypothesis==6.173.3` build failure**: `maturin` faalt op `aarch64-unknown-linux-android` door ontbrekend Rust-target. `coverage==7.18.0`, `pytest-cov==7.0.0`, `pytest-asyncio==1.5.0`, `vcrpy==9.4.2`, `pytest==9.2.0` en `PyYAML==6.0.4` zijn alle succesvol geïnstalleerd; `requirements-dev.txt` behoudt `hypothesis==6.173.3` voor CI (`ubuntu-latest`).
2. **[Rule 3 - Blocking] `react@18.3.1` en `react-dom@18.3.1` als exacte devDependencies**: pnpm loste `react-dom` eerst automatisch op naar `19.3.1` (mismatch met `react@18.3.1`) en verborg `react/jsx-dev-runtime` door strikte node_modules-resolutie. Het exact pinnen van beide op `18.3.1` loste beide op en matcht Steam Deck React 18.
3. **[Rule 3 - Blocking] 10 legacy node-mock testbestanden**: kregen `// @vitest-environment node` omdat zij `globalThis.document` rechtstreeks overschrijven (read-only getter in jsdom). Ze worden in plannen 50-09 t/m 50-11 gemigreerd naar RTL.
4. **[Rule 1 - Fix] `SettingsTab.test.tsx` (2 assertions)**: zocht op `n.type === DialogButton`; uitgebreid met `n.type?.name === "DeckifyPillButton"` na de focus-accessibility upgrade in `settingsPlaybackCards.tsx` en `settingsIntegrationCards.tsx`.
5. **[Rule 3 - Commit consolidation] Task 2 + Task 3 gecombineerd in commit `04235e4`**: omdat husky's pre-commit hook bij elke wijziging aan `vitest.config.ts` alle 74 Vitest-bestanden (~10 min) draait.

## Verification Results

- `python3 -m coverage debug config`: leest uitsluitend `pyproject.toml`, `branch: True`, `fail_under: 83.0` ✅
- `python3 -m pytest tests/unit/test_check_coverage_ratchet.py -q`: **6 passed** ✅
- `python3 scripts/check_coverage_ratchet.py --all --from-json /tmp/deckify_py_cov.json`: 5 lagen PASS, `core`/`domains` FAIL by design tegen vergrendelde 95.0-vloer ✅
- `pnpm list --depth=0 jsdom @testing-library/react @testing-library/dom`: `jsdom 31.3.0`, `@testing-library/react 16.3.3`, `@testing-library/dom 10.4.2` ✅
- `pnpm exec vitest run src/app/overlay/SilentBanner.test.tsx`: **13/13 passed** (zonder `react`-mock) ✅
- `pnpm exec eslint src/ --max-warnings=118`: **0 errors, 118 warnings** (was 153) ✅
- `pnpm run typecheck`: **0 errors** ✅
- Volledige Vitest pre-commit suite op `04235e4`: **74/74 bestanden, 844/844 tests passed** ✅

## Self-Check: PASSED
