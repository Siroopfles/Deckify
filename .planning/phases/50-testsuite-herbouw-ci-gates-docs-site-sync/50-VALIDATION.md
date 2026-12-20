---
phase: "50"
slug: "testsuite-herbouw-ci-gates-docs-site-sync"
status: draft
nyquist_compliant: false
wave_0_complete: false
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
| **Config file** | pyproject.toml (pytest+coverage), vitest.config.ts; .coveragerc te consolideren (Wave 0) |
| **Quick run command** | `python3 -m pytest tests/unit tests/contract -x -q` / `pnpm exec vitest run <pad>` |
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
| 50-01-01 | 01 | 1 | TEST-08 | — | N/A | coverage baseline | coverage report per laag | ❌ W0 | ⬜ pending |
| 50-01-02 | 01 | 1 | TEST-10 | T-50-SC | jsdom-install alleen na human-verify | install checkpoint | `pnpm exec vitest run src/test` | ❌ W0 | ⬜ pending |
| 50-02-01 | 02 | 1 | TEST-04 | — | N/A | mapping review | theater-mapping-tabel compleet | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

Per-requirement test map: zie 50-RESEARCH.md § Validation Architecture
(TEST-04..13, OPS-09..14, P46-FU-03 elk met test type + automated command).

---

## Wave 0 Requirements

- [ ] jsdom + @testing-library/react + @testing-library/dom installeren (checkpoint:human-verify, zie 50-RESEARCH.md Package Audit) + `src/test/setup.ts`
- [ ] Coverage-baseline per laag meten en vastleggen (Python + Vitest)
- [ ] Coverage-config consolideren naar één bron; branch-coverage beslissing vastleggen
- [ ] Theater-mapping-tabel (bestand → echte test / gate / motivatie)
- [ ] check_test_parity fixen (skip-telling, scope) vóór herschrijvingen
- [ ] Grep-gates: pragma-zonder-reden, handmatige react-mock, cross-test imports, console.log in tests
- [ ] Gate-scripts skelet: file-size, import-layering, site-CSP-check (met eigen tests)
- [ ] VCR-spike: vcrpy onderschept custom-opener verkeer van echte clients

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

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 600s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
