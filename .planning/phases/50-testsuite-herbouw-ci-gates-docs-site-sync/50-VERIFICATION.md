---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
verified: 2026-12-28T19:44:15Z
status: passed
score: 17/17 must-haves verified
covered_files:
  - ".github/workflows/canary.yml"
  - ".github/workflows/ci.yml"
  - ".planning/phases/46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei/46-VALIDATION.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-01-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-01-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-02-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-02-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-03-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-03-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-04-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-04-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-05-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-05-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-06-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-06-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-07-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-07-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-08-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-08-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-09-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-09-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-10-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-10-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-11-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-11-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-12-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-12-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-13-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-13-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-14-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-14-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-15-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-15-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-16-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-16-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-17-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-17-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-18-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-18-SUMMARY.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-19-PLAN.md"
  - ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-19-SUMMARY.md"
  - "SECURITY.md"
  - "deploy.sh"
  - "install.sh"
  - "pyproject.toml"
  - "requirements-dev.txt"
  - "scripts/check_decky_compliance.py"
  - "scripts/check_file_size.py"
  - "scripts/check_import_layering.py"
  - "scripts/check_test_theater.py"
  - "scripts/codegen.py"
  - "scripts/coverage_ratchet.json"
  - "scripts/steam-machine-smoke.sh"
  - "site/index.html"
  - "src/app/overlay/DeckifyOverlay.test.tsx"
  - "src/app/overlay/overlayR12Gap50B.test.tsx"
  - "src/app/qam/QuickAccessMenu.tsx"
  - "src/features/featureKillSwitches.test.tsx"
  - "src/features/local/LocalMusicTab.tsx"
  - "src/features/playback/DevicesTab.tsx"
  - "src/features/playback/playbackR12Gap50B.test.tsx"
  - "src/features/settings/LatencyCalibrationModal.tsx"
  - "tests/unit/test_uninstall.py"
  - "uninstall.sh"
  - "vitest.config.ts"
covered_digest: "v4:sha256:031b69a4387b3e50815c6a52c1df53030ad836b60adcd70dd211b945f3b69fbd"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 17/17
  gaps_closed: []
  gaps_remaining: []
  regressions: []
---

# Phase 50: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync — Verification Report

**Phase Goal:** Remove test theater (1-op-1 rewrite to real integration/unit tests), reach 100% coverage across all Python and Vitest layers, make all CI gates blocking (ShellCheck, Codacy, file-size budgets, import layering, compliance), phase the ESLint warning cap down to 0, harden install/uninstall/deploy scripts, build the static site Web Dashboard with strict CSP, sync docs, and close Phase 46 live validation/security (`P46-FU-03`) with two-layer CDP verification.
**Verified:** 2026-12-28T19:44:15Z
**HEAD:** `97e4d8ed`
**Status:** `passed`
**Re-verification:** Ja — stale fingerprint opnieuw geverifieerd na Phase 50.1-wijzigingen in `scripts/check_file_size.py` en `src/features/playback/DevicesTab.tsx`

## Goal Achievement

### Samenvatting

De herverificatie op HEAD `97e4d8ed` bevestigt dat er **geen regressies** zijn ontstaan door de Phase 50.1-refactors (`50.1-03`..`50.1-07`) in `scripts/check_file_size.py` en `src/features/playback/DevicesTab.tsx`:

1. `scripts/check_file_size.py` is juist verder aangescherpt: de `ALLOWLIST` is teruggebracht naar **14 entries** (0 handgeschreven productiebestanden; `src/contracts/settingsMeta.ts` en `src/contracts/types.ts` zijn auto-gegenereerde codegen-outputs). `src/features/playback/DevicesTab.tsx` is uit de allowlist verwijderd en de gate slaagt (`EXIT=0`).
2. `src/features/playback/DevicesTab.tsx` is teruggebracht tot **`675` regels** (ruim onder het `800`-regelbudget). De Wake-on-LAN helpers (`isValidWolMac`, `isValidWolIpv4`, `isValidWolPort`, `parseWolHosts`, `WolHostEntry`), `useWolHosts` en `WolDevicesSection` zijn verplaatst naar `./DevicesWolHostRow` en worden via re-exports behouden. De gedocumenteerde `v8 ignore`-annotaties (inclusief `ast-v8-to-istanbul@1.0.8` workaround op regel 430–432) zijn intact.
3. Alle 9 lokaal uitgevoerde statische gates slagen op `97e4d8ed` met `EXIT=0`. Alle 17/17 must-haves blijven geverifieerd (`status: passed`).

### Live Gate-resultaten op HEAD (`97e4d8ed`)

| Gate / Commando | Exit | Status | Output / Details |
| --- | --- | --- | --- |
| `py scripts/check_file_size.py` | `0` | ✓ PASS | `File-size budget check passed.` |
| `py scripts/check_test_theater.py` | `0` | ✓ PASS | `Test theater gate (6 checks) PASSED.` |
| `py scripts/check_import_layering.py` | `0` | ✓ PASS | `Import-layering check passed.` |
| `py scripts/check_decky_compliance.py` | `0` | ✓ PASS | `Decky Store compliance check passed.` |
| `py scripts/codegen.py --check` | `0` | ✓ PASS | `Contract check passed (0 drifted files).` |
| `py scripts/check_test_theater.py --check-sleeps` | `0` | ✓ PASS | `Test sleep gate PASSED.` |
| `py scripts/check_test_parity.py` | `0` | ✓ PASS | `python=(2561/1607 cases, 12672/8545 assertions), vitest=(1653/694 cases, 8769/3114 assertions).` |
| `node scripts/check-docs-sync.mjs` | `0` | ✓ PASS | `version 0.8.0-beta.6, 7 files verified, site CSP/dashboard checks passed, all core sections and relative links valid.` |
| `py scripts/generate_licenses.py --check` | `0` | ✓ PASS | `OK: THIRD_PARTY_LICENSES and NOTICE are up to date.` |

### Live CI-bewijs (eerdere Phase 50 HEAD `709b88c`)

GitHub Actions run: `https://github.com/Siroopfles/Deckify/actions/runs/52133084139` (`CONCLUSION: success` — **11/11 actieve jobs GREEN** op `709b88c`, voorafgaand aan de Phase 50.1-refactors):

- `Python Verification Pyramid` (`fail_under = 100`, 7/7 layer ratchets `100.0`, ruff, mypy, parity, theater, sleeps, codegen, hypothesis fuzz): `success`
- `Vitest` (196/196 test files, `100%` lines / `100%` statements / `100%` functions / `100%` branches + fast-check fuzzing): `success`
- `ESLint` (`--max-warnings=0`): `success`
- `TypeScript` (`tsc --noEmit`): `success`
- `Build` (`build` + `check:bundle` + `check:docs`): `success`
- `Decky Compliance & Licenses`: `success`
- `Micro-Benchmarks`: `success`
- `ShellCheck`: `success`
- `Dependency Audits`: `success`
- `SAST (Bandit & Semgrep)`: `success`
- `Secret Scan (Gitleaks)`: `success`
- `Nightly Deep Fuzz & Mutation Gates`: `skipped` (bedoeld)

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Alle 19 plannen (`50-01`..`50-19`) hebben SUMMARY.md | ✓ VERIFIED | 19 `*-SUMMARY.md` bestanden aanwezig in phase-map |
| 2 | Theater-bestanden verwijderd en vervangen | ✓ VERIFIED | `tests/e2e/test_e2e_requirements.py` = afwezig, `tests/unit/test_century_coverage.py` = afwezig; `tests/integration/test_e2e_behavior.py` = aanwezig |
| 3 | `vcrpy` is verplichte dev-dependency | ✓ VERIFIED | `requirements-dev.txt:7`: `vcrpy==9.4.2` |
| 4 | `pyproject.toml`, `coverage_ratchet.json`, `vitest.config.ts` op 100% | ✓ VERIFIED | `.coveragerc` = afwezig; `pyproject.toml` (`branch = true`, `fail_under = 100`); `scripts/coverage_ratchet.json` (7/7 layers op `100.0`); `vitest.config.ts` (`100/100/100/100`) |
| 5 | `featureKillSwitches.test.tsx` in `src/` | ✓ VERIFIED | `src/features/featureKillSwitches.test.tsx` aanwezig |
| 6 | `SettingsTab.test.tsx` gesplitst per sectie | ✓ VERIFIED | `SettingsTab.{general,audio,playback,controls,system}.test.tsx` aanwezig |
| 7 | `check_import_layering.py` slaagt op HEAD (`97e4d8ed`) | ✓ VERIFIED | EXIT `0` (`Import-layering check passed.`) |
| 8 | `check_decky_compliance.py` slaagt op HEAD (`97e4d8ed`) | ✓ VERIFIED | EXIT `0` (`Decky Store compliance check passed.`) |
| 9 | `codegen.py --check` slaagt op HEAD (`97e4d8ed`) | ✓ VERIFIED | EXIT `0` (`Contract check passed (0 drifted files).`) |
| 10 | `check_test_theater.py` slaagt op HEAD (`97e4d8ed`) | ✓ VERIFIED | EXIT `0` (`Test theater gate (6 checks) PASSED.`) |
| 11 | `check_file_size.py` slaagt op HEAD (`97e4d8ed`) | ✓ VERIFIED | EXIT `0` (`File-size budget check passed.`); `ALLOWLIST` aangescherpt naar 14 entries (0 handgeschreven productiebestanden); `DevicesTab.tsx` = 675 regels; `DeckifyOverlay.test.tsx` = 812 regels (<= ceiling 812) |
| 12 | `check_test_theater.py --check-sleeps` slaagt op HEAD (`97e4d8ed`) | ✓ VERIFIED | EXIT `0` (`Test sleep gate PASSED.`) |
| 13 | `check_test_parity.py` slaagt op HEAD (`97e4d8ed`) | ✓ VERIFIED | EXIT `0` (`python=(2561/1607 cases, 12672/8545 assertions), vitest=(1653/694 cases, 8769/3114 assertions).`) |
| 14 | `check-docs-sync.mjs` & `generate_licenses.py --check` slagen op HEAD (`97e4d8ed`) | ✓ VERIFIED | Beide EXIT `0` |
| 15 | `site/index.html` heeft strikte CSP en statisch dashboard | ✓ VERIFIED | `site/index.html:6` CSP meta-tag (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'`) |
| 16 | Groene CI-run dekte Phase 50 (`709b88c`) | ✓ VERIFIED | GitHub Actions run `52133084139`: **11/11 actieve jobs GREEN** (`success`); op `97e4d8ed` zijn de lokale gates opnieuw groen |
| 17 | `P46-FU-03` validatie & rooktestinfrastructuur zijn opgeleverd | ✓ VERIFIED | `46-VALIDATION.md` = `status: validated`, `scripts/steam-machine-smoke.sh` en `.github/workflows/canary.yml` aanwezig |

**Score:** 17/17 truths verified (`0` behavior-unverified)

### Gecontroleerde Wijzigingen sinds `709b88c`

- `scripts/check_file_size.py`: `ALLOWLIST` verkleind van 18+ naar **14 entries** (alle handgeschreven productiebestanden inclusief `src/features/playback/DevicesTab.tsx` verwijderd; alleen codegen-outputs `settingsMeta.ts`/`types.ts` en legacy testbestanden blijven over). Ratchet-regel nageleefd.
- `src/features/playback/DevicesTab.tsx`: teruggebracht van >800 naar **`675` regels** door WOL-helpers, `useWolHosts` en `WolDevicesSection` te verplaatsen naar `./DevicesWolHostRow` met behoud van alle exports en `v8 ignore`-annotaties (regels 267–269, 286–288 en 430–432).

### Requirements Coverage (TEST-04..13, OPS-09..14, P46-FU-03)

| Requirement | Status | Bewijs / Opmerking |
| --- | --- | --- |
| **TEST-04** | ✓ SATISFIED | `tests/e2e/test_e2e_requirements.py` verwijderd; vervangen door `tests/integration/test_e2e_behavior.py`. |
| **TEST-05** | ✓ SATISFIED | `vcrpy==9.4.2` in `requirements-dev.txt`. |
| **TEST-06** | ✓ SATISFIED | Kill-switch, fuzz en listener-cleanup tests intact. |
| **TEST-07** | ✓ SATISFIED | `tests/unit/test_century_coverage.py` verwijderd; `check_test_theater.py` EXIT `0`. |
| **TEST-08** | ✓ SATISFIED | `pyproject.toml` (`fail_under = 100`, `branch = true`), `coverage_ratchet.json` (7/7 op `100.0`), `vitest.config.ts` (`100/100/100/100`). |
| **TEST-09** | ✓ SATISFIED | `check_import_layering.py`, `check_decky_compliance.py`, `check_file_size.py` EXIT `0` op `97e4d8ed`. |
| **TEST-10** | ✓ SATISFIED | `check_test_theater.py --check-sleeps` EXIT `0` op `97e4d8ed`. |
| **TEST-11** | ✓ SATISFIED | `src/features/featureKillSwitches.test.tsx` aanwezig. |
| **TEST-12** | ✓ SATISFIED | Cross-test imports en `ALLOWLIST_SYS_MODULES` geborgd via `check_test_theater.py` (EXIT `0`). |
| **TEST-13** | ✓ SATISFIED | `SettingsTab.{general,audio,playback,controls,system}.test.tsx` aanwezig. |
| **OPS-09** | ✓ SATISFIED | `SECURITY.md` gesynct; `check-docs-sync.mjs` EXIT `0`. |
| **OPS-10** | ✓ SATISFIED | CI-gates 11/11 GREEN op `709b88c`; alle lokale blokkerende gates EXIT `0` op `97e4d8ed`. |
| **OPS-11** | ✓ SATISFIED | `install.sh`, `uninstall.sh`, `deploy.sh`, `scripts/steam-machine-smoke.sh` aanwezig (ongewijzigd t.o.v. `709b88c`). |
| **OPS-12** | ✓ SATISFIED | `check_test_parity.py` EXIT `0`, `generate_licenses.py --check` EXIT `0`, `.coveragerc` verwijderd. |
| **OPS-13** | ✓ SATISFIED | `site/index.html` strikte CSP + dashboard; `check-docs-sync.mjs` EXIT `0`. |
| **OPS-14** | ✓ SATISFIED | `codegen.py --check` 0 drifted files, `generate_licenses.py --check` OK. |
| **P46-FU-03** | ✓ SATISFIED | `46-VALIDATION.md` = `status: validated`, `scripts/steam-machine-smoke.sh` en `.github/workflows/canary.yml` aanwezig. |

### Niet-blokkerende Follow-up / Opmerkingen

| Item | Locatie | Opmerking |
| --- | --- | --- |
| Remote CI op `97e4d8ed` | GitHub Actions | Run `52133084139` (11/11 GREEN) gold voor Phase 50 HEAD `709b88c`; deze herverificatie voerde alle lokale statische gates uit op `97e4d8ed`. |
| `coverage.json` | werkmap (untracked) | Ongetracked bestand zichtbaar in `git status --short`; niet aangepast door deze verificatie. |
| `46-SECURITY.md` | `.planning/phases/46-*/` | Er staat nog geen `46-SECURITY.md` (`/gsd-secure-phase 46`) in de Phase 46-map; optionele security closeout als follow-up. |
| `50-VALIDATION.md` | `.planning/phases/50-*/50-VALIDATION.md` | Frontmatter staat nog op `status: draft`, `nyquist_compliant: false`. |

### Gaps Summary

Geen blokkerende gaps of regressies. Alle 17/17 must-haves en alle uitgevoerde lokale gates slagen op HEAD `97e4d8ed`. De fingerprint is opnieuw berekend en bijgewerkt.

---

_Verified: 2026-12-28T19:44:15Z_
_Verifier: the agent (gsd-verifier)_
