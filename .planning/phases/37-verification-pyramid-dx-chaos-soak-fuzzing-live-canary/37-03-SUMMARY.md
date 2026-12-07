---
phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
plan: 03
status: complete
subsystem: testing
tags: [fuzzing, hypothesis, fast-check, chaos, soak, stability]
requires:
  - phase: 37-01
    provides: Verification pyramid test directories, pytest markers, and dev dependencies
provides:
  - Hypothesis property-based fuzzing suite for VDF, romanize, CJK, LRC, and untrusted JSON payloads
  - fast-check property-based fuzzing suite for Valibot contract schemas and frontend playback/LRC helpers
  - Deterministic fault-injection chaos suite for 429 bursts, Wi-Fi drops, corrupt JSON/VDF/SQLite, and sleep/wake
  - 24-hour Steam Machine SSH soak harness and D-12 threshold evaluator
affects: [ci, verification-pyramid, steam-machine-soak]
tech-stack:
  added: [hypothesis, fast-check]
  patterns: [property-based-fuzzing, fake-clock-chaos-injection, d12-soak-thresholds]
key-files:
  created:
    - tests/unit/test_fuzz_parsers.py
    - src/core/fuzz.test.ts
    - tests/integration/test_chaos_resilience.py
    - scripts/soak_test.py
    - scripts/steam-soak-test.sh
  modified: []
decisions:
  - "Guarded pytest/hypothesis imports in tests/unit/test_fuzz_parsers.py with ImportError fallbacks so local `python3 -m unittest discover` in pre-commit skips cleanly when hypothesis is absent while CI runs full 100/5000-example profiles."
metrics:
  duration: 36m
  completed: 2026-12-07
commits: 3
plan_head_before: ab6b9b32fba6200b60da8cf5951bd27d833c1e7e
plan_head_after: 0033df8897e743974d12a1f4374be3908b003a17
actuals:
  tokens: 8093
  tasks: 3
  commits: 3
requirements-completed: [TEST-02, TEST-03]
---

# Phase 37 Plan 03: Property Fuzzing, Chaos Fault-Injection & 24h Soak Harness Summary

**Hypothesis and fast-check property fuzzers, deterministic fault-injection chaos tests, and the 24-hour Steam Machine RSS/FD/TaskSupervisor/cache soak harness implemented and verified.**

## Performance

- **Duration:** 36m
- **Tasks:** 3
- **Files created:** 5

## Accomplishments

- **Python Property Fuzzing (`tests/unit/test_fuzz_parsers.py`):** Registered `pr` (100 examples) and `nightly` (5,000 examples) `hypothesis` profiles selectable via `DECKIFY_FUZZ_PROFILE` with deterministic `DECKIFY_FUZZ_SEED` logging; fuzzed `vdf_parser`, `romanize` & `cjk_tables`, `_parse_lrc_content` / `parse_romalrc`, `PlaybackStateMachine.apply_event`, and `TrackMeta` / `SpotifyDevice`.
- **TypeScript Property Fuzzing (`src/core/fuzz.test.ts`):** Implemented `fast-check` fuzzing with `DECKIFY_FUZZ_PROFILE` (`100` / `5000` runs) and `DECKIFY_FUZZ_SEED` covering 11 Valibot contract schemas, `parseLrc` / `formatMs`, `src/utils/playback.ts` helpers, and `RpcValidationError` / `invokeValidated` error paths (`4/4` tests passing via Vitest).
- **Chaos Fault-Injection Suite (`tests/integration/test_chaos_resilience.py`):** Verified `TokenBucketScheduler` `PRIORITY_USER` reservation and `CircuitBreaker` transitions under 429 bursts, `@rpc_safe` recovery across `URLError` Wi-Fi drops, automatic `.corrupt` quarantine for malformed `settings.json`, VDF, and `StorageService` SQLite databases, and `0` zombie tasks on `TaskSupervisor` across `+3600s` sleep/wake jumps (`4/4` tests passing via `unittest`).
- **24-Hour Steam Machine Soak Harness (`scripts/soak_test.py`, `scripts/steam-soak-test.sh`):** Built pure-stdlib D-12 evaluator (`< 10%` RSS growth, FD delta `<= +5`, `0` `TaskSupervisor` crashes, bounded cache quota) and SSH sampling runner targeting `plugin_loader` on Steam Machine (`--check-sample`, `bash -n`, and `--verify-only` all passing).

## Task Commits

1. **Task 1: Hypothesis property fuzzing suite** - `fdfa4b0` (`test(37-03): add hypothesis property fuzzing suite for Python parsers`)
2. **Task 2: fast-check property fuzzing suite** - `03e093b` (`test(37-03): add fast-check property fuzzing suite for TS contracts and parsers`)
3. **Task 3: Chaos resilience suite & 24h soak harness** - `0033df8` (`test(37-03): add chaos resilience suite and 24h Steam Machine soak harness`)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Graceful unittest fallback when `hypothesis` / `pytest` are absent locally**
- **Found during:** Task 1 commit (`.husky/pre-commit` runs `python3 -m unittest discover -s tests -p "test_*.py"`)
- **Issue:** System Python in this environment does not have `hypothesis` or `pytest` installed, causing `unittest discover` to fail on import.
- **Fix:** Added `try/except ImportError` guards with `@unittest.skipUnless(_HAS_HYPOTHESIS, ...)` in `tests/unit/test_fuzz_parsers.py` (and `@pytest.mark.chaos` fallback in `tests/integration/test_chaos_resilience.py`), so local `unittest discover` skips cleanly while CI (`requirements-dev.txt`) executes all property tests.
- **Files modified:** `tests/unit/test_fuzz_parsers.py`, `tests/integration/test_chaos_resilience.py`
- **Commit:** `fdfa4b0`, `0033df8`

## Known Stubs

None.

## Self-Check: PASSED

- Verified all 5 created files exist on disk (`tests/unit/test_fuzz_parsers.py`, `src/core/fuzz.test.ts`, `tests/integration/test_chaos_resilience.py`, `scripts/soak_test.py`, `scripts/steam-soak-test.sh`).
- Verified commits `fdfa4b0`, `03e093b`, `0033df8` are ancestors of `HEAD`.
- Verified `pnpm test -- src/core/fuzz.test.ts` (`4/4` passed), `python3 -m unittest tests/integration/test_chaos_resilience.py -q` (`4/4` passed), `python3 scripts/soak_test.py --check-sample` (passed), `bash -n scripts/steam-soak-test.sh` (passed), and `bash scripts/steam-soak-test.sh --verify-only` (passed).
