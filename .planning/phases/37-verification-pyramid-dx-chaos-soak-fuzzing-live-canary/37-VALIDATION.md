---
phase: "37"
slug: "verification-pyramid-dx-chaos-soak-fuzzing-live-canary"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-07"
---

# Phase 37 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest `^5.1.0` (`package.json`) + `pytest` `9.2.0` (running both `unittest.TestCase` and `pytest` suites) |
| **Config file** | `pyproject.toml` (Python, Wave 0), `vitest.config.ts` (Frontend, Wave 0) |
| **Quick run command** | `pnpm test && python3 -m pytest tests/unit tests/contract` |
| **Full suite command** | `pnpm run test:all` |
| **Estimated runtime** | ~15 seconds (quick), ~60 seconds (full offline pyramid) |

---

## Sampling Rate

- **After every task commit:** Run `pnpm run lint && pnpm run typecheck && pnpm test && ruff check . && python3 -m pytest tests/unit tests/contract`
- **After every plan wave:** Run `pnpm run test:all`
- **Before `/gsd-verify-work`:** Full suite must be green + live Steam Machine canary exit 0
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 37-01-01 | 01 | 1 | DX-01 | T-37-02 | `pip-audit -r requirements-dev.txt` & pinned dev tooling | lint/static | `ruff check . && mypy py_modules/contracts py_modules/core && pnpm run lint && pnpm run typecheck` | ❌ W0 | ⬜ pending |
| 37-01-02 | 01 | 1 | TEST-01 | — | Assertion parity preserved across split | unit/parity | `python3 scripts/check_test_parity.py && pnpm run test:coverage` | ❌ W0 | ⬜ pending |
| 37-02-01 | 02 | 2 | TEST-04 | T-37-01 | VCR cassettes scrubbed of tokens; zero live network calls | integration | `python3 -m pytest tests/integration/test_vcr_*.py && pnpm test -- src/test/vcr.test.ts` | ❌ W0 | ⬜ pending |
| 37-03-01 | 03 | 2 | TEST-03 | T-37-03 | Fuzzing stresses VDF/LRC/romanize/Valibot input boundaries | fuzz | `python3 -m pytest tests/unit/test_fuzz_parsers.py && pnpm test -- src/core/fuzz.test.ts` | ❌ W0 | ⬜ pending |
| 37-03-02 | 03 | 2 | TEST-02 | — | Chaos fault injection & 24h soak criteria | integration/soak | `python3 -m pytest tests/integration/test_chaos_resilience.py` | ❌ W0 | ⬜ pending |
| 37-04-01 | 04 | 3 | ENG-01 | — | Scoped `mutmut` & Stryker mutation gates (>= 80%) | mutation | `pnpm run test:mutation` | ❌ W0 | ⬜ pending |
| 37-04-02 | 04 | 3 | ENG-02 | — | Micro-benchmarks within ceiling + <= 20% regression | benchmark | `python3 scripts/bench_suite.py --check` | ❌ W0 | ⬜ pending |
| 37-05-01 | 05 | 3 | COMPAT-01, ENG-05 | T-37-04 | Non-destructive canary snapshot/restore + CDP selector checks | cdp/live e2e | `node scripts/build-cdp-bundle.mjs && test -f docs/COMPATIBILITY.md && scripts/steam-machine-test.sh --verify-only` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `pyproject.toml` and `requirements-dev.txt`
- [ ] `vitest.config.ts` and `stryker.config.json`
- [ ] `scripts/eslint-plugin-deckify.mjs` (custom i18n key AST rule)
- [ ] `scripts/check_test_parity.py` (pre-split assertion baseline snapshot)
- [ ] `tests/fixtures/vcr/` and `src/test/mswServer.ts`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| 24-hour Steam Machine memory/handle soak test | TEST-02 | Requires 24h continuous execution on Steam Machine hardware | Run `scripts/steam-soak-test.sh --duration 24h` on target Steam Machine and verify `< 10%` RSS growth, FD delta `<= +5`, `0` TaskSupervisor crashes |
| Live Steam Machine canary run before `v0.8.0-beta.3` tag | ENG-05 | Requires live SteamOS + Decky Loader + Steam CEF CDP target | Run `scripts/steam-machine-test.sh` (or `.ps1`) against live Steam Machine and verify exit code 0 + `artifacts/canary/<timestamp>/` |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
