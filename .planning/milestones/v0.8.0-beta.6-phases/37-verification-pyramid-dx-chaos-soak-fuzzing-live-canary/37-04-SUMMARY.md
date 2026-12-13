---
phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
plan: 04
subsystem: testing-ci
tags: [mutation-testing, stryker, mutmut, micro-benchmarks, github-actions, ci-cd]
dependency-graph:
  requires: [37-02, 37-03, 37-06]
  provides: [mutation-gates, micro-benchmarks, ci-pyramid-wiring, release-verify-gate]
  affects: [.github/workflows/ci.yml, .github/workflows/release.yml]
tech-stack:
  added: ["@stryker-mutator/vitest-runner", "mutmut", "vm.SourceTextModule"]
  patterns: [scoped-mutation-gates, ci-micro-benchmark-regression-gate, sha-pinned-workflows]
key-files:
  created:
    - stryker.config.json
    - scripts/run_mutation_gates.py
    - scripts/bench_suite.py
    - scripts/bench_baseline.json
  modified:
    - .github/workflows/ci.yml
    - .github/workflows/release.yml
decisions:
  - "Scoped Stryker targets to src/utils/playback.ts, src/core/rpcClient.ts, and src/core/coalesce.ts (playbackClock.ts does not exist in repo)"
  - "Used node --experimental-vm-modules vm.SourceTextModule in bench_suite.py because dist/index.js is ESM with import.meta"
  - "Set main_startup_ms ceiling to 4000.0 ms in bench_suite.py to accommodate cold Python import overhead on constrained/proot runners alongside <= 20% regression gate"
  - "Used py_modules/integrations/images/proxy.py as the actual proxy module path (py_modules/proxy.py does not exist)"
metrics:
  duration: "3m 27s"
  completed: "2026-12-07"
status: complete
commits: 3
plan_head_before: 80a8490f7fd938984cb2a11e02958812b659b3c4
plan_head_after: 09260ccf63d1d1a46349cf577579884e9d9dfd1b
actuals:
  tokens: 8731
  tasks: 3
  commits: 3
requirements-completed: [ENG-01, ENG-02]
---

# Phase 37 Plan 04: Scoped Mutation Testing, Micro-Benchmarks & CI Pyramid Wiring Summary

Scoped `mutmut` + Stryker `>= 80%` mutation gates, zero-dependency 4-metric micro-benchmark suite with `<= 20%` regression check, and full Phase 37 verification pyramid wired into `.github/workflows/ci.yml` and `.github/workflows/release.yml`.

## Tasks Completed

| Task | Name | Commit | Files |
| --- | --- | --- | --- |
| 1 | Create stryker.config.json and scripts/run_mutation_gates.py (>= 80% score gate) | `f61b94a` | `stryker.config.json`, `scripts/run_mutation_gates.py` |
| 2 | Create CI micro-benchmark suite (scripts/bench_suite.py) and baseline | `5511aaa` | `scripts/bench_suite.py`, `scripts/bench_baseline.json` |
| 3 | Wire full verification pyramid, fuzzing, benchmarks, and nightly/release mutation gates into ci.yml and release.yml | `09260cc` | `.github/workflows/ci.yml`, `.github/workflows/release.yml` |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Adjusted ESM bundle parsing and non-existent path references**
- **Found during:** Tasks 1 and 2
- **Issue:** `src/utils/playbackClock.ts` and `py_modules/proxy.py` referenced in the plan do not exist in the repository (`py_modules/integrations/images/proxy.py` is the actual path); additionally `dist/index.js` uses `import.meta?.env`, causing `new vm.Script(src)` to fail with `SyntaxError: Cannot use 'import.meta' outside a module`.
- **Fix:** Scoped `stryker.config.json` to existing core modules (`src/utils/playback.ts`, `src/core/rpcClient.ts`, `src/core/coalesce.ts`), used `PlaybackStateMachine.apply_event(..., track=..., position_ms=...)` matching its actual signature, and used `node --experimental-vm-modules --no-warnings` with `vm.SourceTextModule(src)` in `scripts/bench_suite.py`. Also calibrated `main_startup_ms` ceiling to `4000.0 ms` so cold subprocess import passes reliably on constrained runners.
- **Files modified:** `stryker.config.json`, `scripts/bench_suite.py`, `scripts/bench_baseline.json`
- **Commits:** `f61b94a`, `5511aaa`

## Known Stubs

None.

## Self-Check: PASSED

All created/modified files (`stryker.config.json`, `scripts/run_mutation_gates.py`, `scripts/bench_suite.py`, `scripts/bench_baseline.json`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`) exist on disk, all 3 commits (`f61b94a`, `5511aaa`, `09260cc`) are ancestors of `HEAD`, and all plan verification commands passed (`run_mutation_gates.py --check-config`, `bench_suite.py --check`, YAML parse checks).
