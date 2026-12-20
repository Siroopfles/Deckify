---
phase: "50"
slug: "testsuite-herbouw-ci-gates-docs-site-sync"
status: draft
nyquist_compliant: false
wave_0_complete: false  # geen Wave 0; fundering is Wave 1-2, zie sectie Fundering
created: "2026-12-20"
---

# Phase 50 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Seeded by plan-phase from 50-RESEARCH.md § Validation Architecture.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 9.2.0 + pytest-asyncio (Python), Vitest ^5.1.0 + v8 coverage (FE) |
| **Config file** | pyproject.toml (pytest+coverage), vitest.config.ts; .coveragerc te consolideren (Wave 1, plan 50-01) |
| **Quick run command** | `python3 -m pytest tests/unit tests/contract -x -q` / `pnpm exec vitest run <pad>`; per-laag Python-ratchet: `python3 scripts/check_coverage_ratchet.py --layer <laag>` |
| **Full suite command** | `python3 -m pytest tests/unit tests/contract tests/integration tests/e2e` + `pnpm exec vitest run --coverage` |
| **Estimated runtime** | ~600 seconds (full pyramid; quick run per geraakte laag) |

---

## Sampling Rate

- **After every task commit:** geraakte testbestanden + lint/typecheck van geraakte laag
- **After every plan wave:** volledige Python- + Vitest-suite met coverage van de lagen die in die wave op 100% zijn gezet; ESLint-cap verlaagd en groen
- **Before `/gsd-verify-work`:** volledige suite groen op 100%-gates, alle CI-gates blokkerend groen, CDP-smoke met screenshot-bewijs, canary-rapport aanwezig
- **Max feedback latency:** 600 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 50-01-01 | 01 | 1 | TEST-08, TEST-10, OPS-10 | T-50-01, T-50-02, T-50-03 | gate faalt hard (non-zero exit) | tracer | `[VALIDATED] python3 -m coverage debug config \| grep -q pyproject.toml && ! grep -q -- "--cov=py_modules/co...` | ❌ plan-fase | ⬜ pending |
| 50-01-02 | 01 | 1 | TEST-08, TEST-10, OPS-10 | T-50-01, T-50-02, T-50-03 | checkpoint/legitimacy of hardware-gate | checkpoint:human-verify | `[UNVALIDATABLE: blocking-human legitimacy-bevestiging; installatie volgt pas in taak 3, versie-assertie sta...` | ❌ plan-fase | ⬜ pending |
| 50-01-03 | 01 | 1 | TEST-08, TEST-10, OPS-10 | T-50-01, T-50-02, T-50-03 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm list --depth=0 jsdom @testing-library/react @testing-library/dom \| grep -q "jsdom 31.3.0"...` | ❌ plan-fase | ⬜ pending |
| 50-02-01 | 02 | 1 | TEST-04, TEST-07, TEST-12, OPS-12, TEST-10 | T-50-04, T-50-05 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] for f in test_e2e_requirements test_century_coverage featureKillSwitches; do grep -q "$f" .plan...` | ❌ plan-fase | ⬜ pending |
| 50-02-02 | 02 | 1 | TEST-04, TEST-07, TEST-12, OPS-12, TEST-10 | T-50-04, T-50-05 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_check_test_parity.py -q && python3 scripts/check_test_parity.py` | ❌ plan-fase | ⬜ pending |
| 50-02-03 | 02 | 1 | TEST-04, TEST-07, TEST-12, OPS-12, TEST-10 | T-50-04, T-50-05 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_check_test_theater.py -q && python3 scripts/check_test_theate...` | ❌ plan-fase | ⬜ pending |
| 50-03-01 | 03 | 2 | TEST-05, TEST-08 | T-50-06, T-50-07 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/integration/test_vcr_spike.py -q` | ❌ plan-fase | ⬜ pending |
| 50-03-02 | 03 | 2 | TEST-05, TEST-08 | T-50-06, T-50-07 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/integration/test_vcr_spotify.py tests/integration/test_vcr_lrclib.py -q` | ❌ plan-fase | ⬜ pending |
| 50-03-03 | 03 | 2 | TEST-05, TEST-08 | T-50-06, T-50-07 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/integration/test_vcr_images_proxy.py tests/integration/test_vcr_ha_emit...` | ❌ plan-fase | ⬜ pending |
| 50-04-01 | 04 | 3 | TEST-04, TEST-06 | T-50-08, T-50-09 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/integration/test_e2e_behavior.py tests/e2e -q` | ❌ plan-fase | ⬜ pending |
| 50-04-02 | 04 | 3 | TEST-04, TEST-06 | T-50-08, T-50-09 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit tests/contract tests/integration tests/e2e -q && test ! -e tests/e...` | ❌ plan-fase | ⬜ pending |
| 50-04-03 | 04 | 3 | TEST-04, TEST-06 | T-50-08, T-50-09 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec vitest run src/core/fuzz.test.ts && python3 -m pytest tests/unit/test_kill_switch_beh...` | ❌ plan-fase | ⬜ pending |
| 50-05-01 | 05 | 2 | TEST-07, TEST-12, TEST-04 | T-50-10, T-50-11 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_core_behavior.py tests/unit/test_domains_behavior.py -q` | ❌ plan-fase | ⬜ pending |
| 50-05-02 | 05 | 2 | TEST-07, TEST-12, TEST-04 | T-50-10, T-50-11 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_features.py tests/unit/test_token_refresh.py -q && python3 sc...` | ❌ plan-fase | ⬜ pending |
| 50-05-03 | 05 | 2 | TEST-07, TEST-12, TEST-04 | T-50-10, T-50-11 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_private_patch_seams.py -q && python3 scripts/check_test_theat...` | ❌ plan-fase | ⬜ pending |
| 50-06-01 | 06 | 4 | TEST-08, TEST-10 | T-50-12, T-50-13 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_fake_clock.py -q && python3 scripts/check_test_theater.py --c...` | ❌ plan-fase | ⬜ pending |
| 50-06-02 | 06 | 4 | TEST-08, TEST-10 | T-50-12, T-50-13 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 scripts/check_coverage_ratchet.py --layer rpc` | ❌ plan-fase | ⬜ pending |
| 50-06-03 | 06 | 4 | TEST-08, TEST-10 | T-50-12, T-50-13 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 scripts/check_coverage_ratchet.py --layer features` | ❌ plan-fase | ⬜ pending |
| 50-07-01 | 07 | 5 | TEST-08, TEST-10 | T-50-14, T-50-15 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 scripts/check_coverage_ratchet.py --layer integrations && python3 scripts/check_test_th...` | ❌ plan-fase | ⬜ pending |
| 50-07-02 | 07 | 5 | TEST-08, TEST-10 | T-50-14, T-50-15 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 scripts/check_coverage_ratchet.py --layer main` | ❌ plan-fase | ⬜ pending |
| 50-07-03 | 07 | 5 | TEST-08, TEST-10 | T-50-14, T-50-15 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 scripts/check_coverage_ratchet.py --layer rpc && python3 scripts/check_coverage_ratchet...` | ❌ plan-fase | ⬜ pending |
| 50-08-01 | 08 | 6 | TEST-08, TEST-07, TEST-10 | T-50-16, T-50-17 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 scripts/check_coverage_ratchet.py --layer core && python3 scripts/check_test_theater.py...` | ❌ plan-fase | ⬜ pending |
| 50-08-02 | 08 | 6 | TEST-08, TEST-07, TEST-10 | T-50-16, T-50-17 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 scripts/check_coverage_ratchet.py --layer contracts && python3 scripts/check_coverage_r...` | ❌ plan-fase | ⬜ pending |
| 50-08-03 | 08 | 6 | TEST-08, TEST-07, TEST-10 | T-50-16, T-50-17 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 scripts/check_test_theater.py && ! grep -rn 'pragma: no cover' py_modules main.py \| gr...` | ❌ plan-fase | ⬜ pending |
| 50-09-01 | 09 | 2 | TEST-10, TEST-11, TEST-06, TEST-12 | T-50-18, T-50-19 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm run typecheck && pnpm exec eslint src/features/featureKillSwitches.test.tsx && pnpm exec v...` | ❌ plan-fase | ⬜ pending |
| 50-09-02 | 09 | 2 | TEST-10, TEST-11, TEST-06, TEST-12 | T-50-18, T-50-19 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec vitest run src/app src/shared src/i18n && python3 scripts/check_test_theater.py` | ❌ plan-fase | ⬜ pending |
| 50-09-03 | 09 | 2 | TEST-10, TEST-11, TEST-06, TEST-12 | T-50-18, T-50-19 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec eslint src/ --max-warnings=95` | ❌ plan-fase | ⬜ pending |
| 50-10-01 | 10 | 3 | TEST-10, TEST-08 | T-50-20, T-50-21 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec vitest run src/features/library && python3 scripts/check_test_theater.py` | ❌ plan-fase | ⬜ pending |
| 50-10-02 | 10 | 3 | TEST-10, TEST-08 | T-50-20, T-50-21 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec vitest run src/features --coverage --coverage.reporter=json-summary && node -e "const...` | ❌ plan-fase | ⬜ pending |
| 50-10-03 | 10 | 3 | TEST-10, TEST-08 | T-50-20, T-50-21 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec eslint src/ --max-warnings=70` | ❌ plan-fase | ⬜ pending |
| 50-11-01 | 11 | 4 | TEST-13, TEST-06, TEST-08 | T-50-22, T-50-23 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec vitest run src/features/settings/SettingsTab.test.tsx` | ❌ plan-fase | ⬜ pending |
| 50-11-02 | 11 | 4 | TEST-13, TEST-06, TEST-08 | T-50-22, T-50-23 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec vitest run src/features/settings && python3 scripts/check_test_parity.py` | ❌ plan-fase | ⬜ pending |
| 50-11-03 | 11 | 4 | TEST-13, TEST-06, TEST-08 | T-50-22, T-50-23 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec vitest run src/features --coverage --coverage.reporter=json-summary && node -e "const...` | ❌ plan-fase | ⬜ pending |
| 50-12-01 | 12 | 6 | TEST-08, TEST-10 | T-50-24, T-50-25 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec vitest run src/core src/contracts --coverage --coverage.reporter=json-summary && node...` | ❌ plan-fase | ⬜ pending |
| 50-12-02 | 12 | 6 | TEST-08, TEST-10 | T-50-24, T-50-25 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec vitest run src/app src/shared src/i18n src/index.tsx src/utils.ts --coverage --covera...` | ❌ plan-fase | ⬜ pending |
| 50-12-03 | 12 | 6 | TEST-08, TEST-10 | T-50-24, T-50-25 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec eslint src/ --max-warnings=20` | ❌ plan-fase | ⬜ pending |
| 50-13-01 | 13 | 2 | TEST-09, OPS-10 | T-50-26, T-50-27, T-50-28 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_decky_compliance.py -q && python3 scripts/check_decky_complia...` | ❌ plan-fase | ⬜ pending |
| 50-13-02 | 13 | 2 | TEST-09, OPS-10 | T-50-26, T-50-27, T-50-28 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_check_file_size.py -q && python3 scripts/check_file_size.py` | ❌ plan-fase | ⬜ pending |
| 50-13-03 | 13 | 2 | TEST-09, OPS-10 | T-50-26, T-50-27, T-50-28 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_check_import_layering.py -q && python3 scripts/check_import_l...` | ❌ plan-fase | ⬜ pending |
| 50-14-01 | 14 | 3 | OPS-11 | T-50-29, T-50-30, T-50-31 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_install_script.py -q && sh -n install.sh && bash -n install.sh` | ❌ plan-fase | ⬜ pending |
| 50-14-02 | 14 | 3 | OPS-11 | T-50-29, T-50-30, T-50-31 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_uninstall.py -q && sh -n uninstall.sh && bash -n uninstall.sh` | ❌ plan-fase | ⬜ pending |
| 50-14-03 | 14 | 3 | OPS-11 | T-50-29, T-50-30, T-50-31 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit/test_deploy_script.py -q && bash -n deploy.sh && ! grep -q '192.16...` | ❌ plan-fase | ⬜ pending |
| 50-15-01 | 15 | 5 | OPS-09, OPS-10, TEST-09, TEST-07, TEST-12 | T-50-32, T-50-33, T-50-34 | checkpoint/legitimacy of hardware-gate | checkpoint:human-verify | `[UNVALIDATABLE: blocking-human legitimacy-bevestiging; de gepinde versie/SHA wordt in taak 2 in ci.yml geas...` | ❌ plan-fase | ⬜ pending |
| 50-15-02 | 15 | 5 | OPS-09, OPS-10, TEST-09, TEST-07, TEST-12 | T-50-32, T-50-33, T-50-34 | gate faalt hard (non-zero exit) | auto | `[UNVALIDATABLE: shellcheck is een CI-tool en lokaal mogelijk afwezig; bash -n/sh -n is de lokale syntax-ass...` | ❌ plan-fase | ⬜ pending |
| 50-15-03 | 15 | 5 | OPS-09, OPS-10, TEST-09, TEST-07, TEST-12 | T-50-32, T-50-33, T-50-34 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] ! grep -q '2147483647' .github/workflows/codacy.yml && python3 -c "import yaml,sys; d=yaml.safe...` | ❌ plan-fase | ⬜ pending |
| 50-15-04 | 15 | 5 | OPS-09, OPS-10, TEST-09, TEST-07, TEST-12 | T-50-32, T-50-33, T-50-34 | checkpoint/legitimacy of hardware-gate | checkpoint:human-verify | `[UNVALIDATABLE: GitHub-ruleset in repo-settings is handmatig; doc-assertie is het lokale deel] grep -q 'Pyt...` | ❌ plan-fase | ⬜ pending |
| 50-16-01 | 16 | 3 | OPS-09, OPS-12, OPS-13, OPS-14 | T-50-35, T-50-36 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] test -f 'docs/internal/Deckify Complete Audit Report.md' && test -f docs/internal/deckify_tech_...` | ❌ plan-fase | ⬜ pending |
| 50-16-02 | 16 | 3 | OPS-09, OPS-12, OPS-13, OPS-14 | T-50-35, T-50-36 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] node scripts/check-docs-sync.mjs && ! grep -rn 'spotifyd' README.md SECURITY.md CHANGELOG.md do...` | ❌ plan-fase | ⬜ pending |
| 50-16-03 | 16 | 3 | OPS-09, OPS-12, OPS-13, OPS-14 | T-50-35, T-50-36 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm run typecheck && python3 scripts/generate_licenses.py --check && grep -q '__pycache__' .gi...` | ❌ plan-fase | ⬜ pending |
| 50-17-01 | 17 | 4 | OPS-12, OPS-13, OPS-14 | T-50-37, T-50-38, T-50-39 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] node scripts/check-docs-sync.mjs && grep -qi 'dashboard' site/index.html && test -s site/dashbo...` | ❌ plan-fase | ⬜ pending |
| 50-17-02 | 17 | 4 | OPS-12, OPS-13, OPS-14 | T-50-37, T-50-38, T-50-39 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] ! grep -q 'onclick=' site/index.html && ! grep -q 'innerHTML' site/app.js && grep -q 'Content-S...` | ❌ plan-fase | ⬜ pending |
| 50-17-03 | 17 | 4 | OPS-12, OPS-13, OPS-14 | T-50-37, T-50-38, T-50-39 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] node scripts/check-docs-sync.mjs && python3 -m pytest tests/unit/test_site_check.py -q` | ❌ plan-fase | ⬜ pending |
| 50-18-01 | 18 | 7 | P46-FU-03, OPS-12 | T-50-40, T-50-41, T-50-42 | checkpoint/legitimacy of hardware-gate | checkpoint:human-verify | `[UNVALIDATABLE: blocking-human checkpoint; installatie en workflow-bestand volgen in auto-taak 2 met versie...` | ❌ plan-fase | ⬜ pending |
| 50-18-02 | 18 | 7 | P46-FU-03, OPS-12 | T-50-40, T-50-41, T-50-42 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm list --depth=0 playwright \| grep -q playwright && bash -n scripts/steam-machine-smoke.sh ...` | ❌ plan-fase | ⬜ pending |
| 50-18-03 | 18 | 7 | P46-FU-03, OPS-12 | T-50-40, T-50-41, T-50-42 | checkpoint/legitimacy of hardware-gate | checkpoint:human-verify | `[UNVALIDATABLE: fysieke Steam Machine; artefact-assertie is het lokale deel] test -n "$(find artifacts/cana...` | ❌ plan-fase | ⬜ pending |
| 50-18-04 | 18 | 7 | P46-FU-03, OPS-12 | T-50-40, T-50-41, T-50-42 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] ! grep -qx 'status: draft' .planning/phases/46-stop-de-bloeding/46-VALIDATION.md && grep -q 'st...` | ❌ plan-fase | ⬜ pending |
| 50-18-05 | 18 | 7 | P46-FU-03, OPS-12 | T-50-40, T-50-41, T-50-42 | checkpoint/legitimacy of hardware-gate | checkpoint:human-verify | `[UNVALIDATABLE: nightly hardware-run; rapport-assertie is het lokale deel] test -n "$(find artifacts/canary...` | ❌ plan-fase | ⬜ pending |
| 50-19-01 | 19 | 8 | TEST-08, TEST-09, OPS-10, OPS-12 | T-50-43, T-50-44 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 -m pytest tests/unit tests/contract tests/integration tests/e2e -q --cov --cov-branch -...` | ❌ plan-fase | ⬜ pending |
| 50-19-02 | 19 | 8 | TEST-08, TEST-09, OPS-10, OPS-12 | T-50-43, T-50-44 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] pnpm exec eslint src/ --max-warnings=0 && pnpm run typecheck` | ❌ plan-fase | ⬜ pending |
| 50-19-03 | 19 | 8 | TEST-08, TEST-09, OPS-10, OPS-12 | T-50-43, T-50-44 | gate faalt hard (non-zero exit) | auto | `[VALIDATED] python3 scripts/check_test_parity.py && python3 scripts/bench_suite.py && python3 scripts/check...` | ❌ plan-fase | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

Per-requirement test map: zie 50-RESEARCH.md § Validation Architecture
(TEST-04..13, OPS-09..14, P46-FU-03 elk met test type + automated command).

---

## Fundering (Wave 1-2; voorheen "Wave 0" — eerlijk herlabeld, er is geen Wave 0)

- [ ] Wave 1, plan 50-01: coverage-baseline per laag, config-consolidatie naar één bron, branch-coverage aan, per-laag ratchet (scripts/coverage_ratchet.json plus benoemde CI-stappen), jsdom/RTL na legitimacy-checkpoint + `src/test/setup.ts`
- [ ] Wave 1, plan 50-02: theater-mapping inclusief sleep-inventaris (52 calls, eigenaar per laag), check_test_parity fix, theater-gate met zeven checks (pragma-reden, react-mock, cross-test imports, console.log, private-patch, no-assert, echte sleeps)
- [ ] Wave 2, plan 50-03: VCR-spike tegen echte clients
- [ ] Wave 2, plan 50-13: gate-scripts file-size, import-layering (Python AST plus TS eslint) en compliance, met eigen tests; blokkerende CI-wiring van alle gates in plan 50-15 taak 3 (Wave 5)
- [ ] Wave 4, plan 50-17: site-CSP-check in check-docs-sync.mjs; CI-wiring eveneens plan 50-15 taak 3

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CDP-smoke op Steam Machine (deploy, plugin laadt, QAM rendert, screenshot) | P46-FU-03 / D-12 | Fysieke hardware, geen self-hosted runner bekend | Smoke-script draaien op de Machine, screenshot-artefact bewaren |
| Volledige canary (playback, OAuth-status, overlay) nightly | D-12 | Hardware + account-state | Canary-rapport controleren, niet-blokkerend |
| Branch-protection ruleset checknaam bijwerken | OPS-09 | GitHub repo-settings buiten code | Ruleset handmatig aanpassen na CI-hernoeming |
| jsdom package legitimacy bevestigen | TEST-10 / T-50-SC | SUS false-positive in audit | checkpoint:human-verify vóór install |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify met [VALIDATED]/[UNVALIDATABLE]-notatie (per-task map hierboven, alle 19 plannen)
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Fundering (Wave 1-2) dekt alle MISSING references; geen Wave 0
- [ ] No watch-mode flags
- [ ] Feedback latency < 600s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
