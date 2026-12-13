---
phase: "38"
slug: "ci-strict-quality-gates-and-pr-29-closure"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-13"
---

# Phase 38 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `vitest` 5.1.0 + `@vitest/coverage-v8` 5.1.0 / `pytest` + `pytest-cov` |
| **Config file** | `vitest.config.ts` (`environment: "node"`, 95% global threshold on `lines`/`functions`/`statements`), `pyproject.toml` (`fail_under = 95`) |
| **Quick run command** | `pnpm exec vitest run --coverage` / `python -m pytest tests/unit tests/contract --cov=py_modules/core --cov=py_modules/contracts --cov=py_modules/domains` |
| **Full suite command** | `pnpm exec vitest run --coverage` + `ruff check .` + `mypy --platform linux py_modules/contracts py_modules/core` + `python scripts/check_test_parity.py` + `pytest tests/unit tests/contract tests/integration tests/e2e --cov=py_modules/core --cov=py_modules/contracts --cov=py_modules/domains --cov-fail-under=95` + `pytest -m "fuzz or chaos"` + `bandit -r py_modules main.py -c .bandit.yaml --severity-level high` |
| **Estimated runtime** | ~120 seconds |

---

## Sampling Rate

- **After every task commit:** Run the relevant gate (`ruff check .`, `mypy --platform linux`, `vitest run --coverage`, or `check_test_parity.py`)
- **After every plan wave:** Run all local gates for completed requirements
- **Before `/gsd-verify-work`:** Full local suite + all 18 non-skipped PR #29 GitHub Actions checks must be green
- **Max feedback latency:** 120 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 38-01-01 | 01 | 1 | CI-04 | T-38-01 | Parity check resolves archived v0.8.0-beta.6 baseline | integration | `python scripts/check_test_parity.py` | ✅ | ⬜ pending |
| 38-01-02 | 01 | 1 | CI-05 | T-38-02 | Full Bandit SARIF (no `-ll`) uploaded; `B607`/`B603`/`B110` triaged without weakening | security | `bandit -r py_modules main.py -c .bandit.yaml --severity-level high` | ✅ | ⬜ pending |
| 38-01-03 | 01 | 1 | CI-01 | T-38-SC-01 | Lossless dedup of 44 duplicate keys in `HANZI_PINYIN`; full `ruff` ruleset with zero ignores | static | `ruff check .` | ✅ | ⬜ pending |
| 38-02-01 | 02 | 2 | CI-02 | T-38-SC-02 | Scoped strict mypy flags on `contracts` & `core` (139 errors resolved, 0 leak) | static | `mypy --platform linux py_modules/contracts py_modules/core` | ✅ | ⬜ pending |
| 38-03-01 | 03 | 2 | CI-03 | T-38-SC-03 | Global Vitest coverage `>= 95%` (`lines`, `functions`, `statements`) | unit | `pnpm exec vitest run --coverage` | ❌ W0 | ⬜ pending |
| 38-05-01 | 05 | 2 | CI-04 | T-38-SC-05 | Library domain offline unit tests (`playlists`, `offline`, `discovery`, `podcasts`, `catalog`) | unit | `pytest tests/unit/test_library_coverage.py` | ❌ W0 | ⬜ pending |
| 38-06-01 | 06 | 2 | CI-04 | T-38-SC-06 | Playback/audio domain offline unit tests (`controls`, `polling`, `queue`, `radio`, `engine`, `volume`, `prefetch`, `lyrics`) | unit | `pytest tests/unit/test_playback_audio_coverage.py` | ❌ W0 | ⬜ pending |
| 38-04-01 | 04 | 3 | CI-04 | T-38-SC-04 | Legacy e2e path tests updated; `core` unit tests; pytest coverage `>= 95%` & fuzz/chaos pass | integration | `pytest tests/unit tests/contract tests/integration tests/e2e --cov=py_modules/core --cov=py_modules/contracts --cov=py_modules/domains --cov-fail-under=95` | ✅ | ⬜ pending |
| 38-07-01 | 07 | 4 | CI-01..CI-05 | T-38-12, T-38-13 | All 7 local strict gates pass; safe push to `origin`; all 18 non-skipped PR #29 checks green | CI | `gh pr view 29 -R Siroopfles/Deckify --json state,mergeable,statusCheckRollup` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/core/steamMenu.test.tsx` — covers `src/core/steamMenu.tsx` (currently 0/119 stmts, 0/17 funcs, 0/101 lines)
- [ ] `src/core/themeBus.test.ts` — covers `src/core/themeBus.ts` (currently 69/89 stmts, 18/19 funcs, 68/88 lines)
- [ ] Install `ruff==0.17.6` in local Python dev environment to run `ruff check .` before pushing

---

## Manual-Only Verifications

All phase behaviors have automated verification.

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 120s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
