---
phase: 51-ci-gate-recovery-preemptive-backend-splits
plan: 03
subsystem: infra
tags: [github-actions, ci, release, coverage-ratchet, node-22, canary]

requires:
  - phase: 51-ci-gate-recovery-preemptive-backend-splits
    provides: "Clean ruff check, test parity baseline, and preemptive backend splits under 800 lines (plans 51-01 and 51-02)"
provides:
  - "Single-pass pytest coverage ratchet evaluation (--all --from-json coverage/coverage.json) in .github/workflows/ci.yml"
  - "Node 22 release workflow (.github/workflows/release.yml) with full blocking verification gates and secret-gated SSH canary defaulting to --verify-only"
affects: [ci, release, phase-52, phase-53, phase-54, phase-55, phase-56]

actuals:
  tokens: 1253
  tasks: 2
  commits: 2
  plan_head_before: ffc652246fae648a15a5acb2ab79608b1bff3d16
  plan_head_after: 116b439771e8d26b0c89acb4fda0193854de4e73

tech-stack:
  added: []
  patterns:
    - "Single-pass coverage JSON handoff: pytest --cov-report=json:coverage/coverage.json -> check_coverage_ratchet.py --all --from-json coverage/coverage.json"
    - "Secret-gated live canary step in release.yml defaulting to offline --verify-only when SSH secrets/var are absent"

key-files:
  created: []
  modified:
    - .github/workflows/ci.yml
    - .github/workflows/release.yml

key-decisions:
  - "Kept all existing SHA-pinned GitHub Actions and LIBRESPOT_COMMIT/LIBRESPOT_TARBALL_SHA256 pins untouched across both workflows."
  - "Gated live SSH canary execution behind DECKIFY_CANARY_SSH_HOST, DECKIFY_CANARY_SSH_KEY, and vars.CANARY_RUNNER_ENABLED == 'true' in env vars without echoing secrets, defaulting to offline --verify-only."

patterns-established:
  - "Unified blocking verify gate parity between ci.yml and release.yml on Node 22."

requirements-completed: [CI-03]

coverage:
  - id: D1
    description: "Deduplicate pytest coverage ratchet in .github/workflows/ci.yml to a single --all --from-json coverage/coverage.json run"
    requirement: CI-03
    verification:
      - kind: other
        ref: "python3 YAML + assertion check on .github/workflows/ci.yml"
        status: pass
      - kind: unit
        ref: "python3 -m pytest tests/unit/test_check_coverage_ratchet.py -q"
        status: pass
    human_judgment: false
  - id: D2
    description: "Upgrade .github/workflows/release.yml to Node 22 across all 3 Node jobs with blocking verify gates and secret-gated SSH canary"
    requirement: CI-03
    verification:
      - kind: other
        ref: "python3 YAML + assertion check on .github/workflows/release.yml"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-30
status: complete
---

# Phase 51 Plan 03: CI & Release Workflow Recovery Summary

**Deduplicated pytest coverage ratchet in `ci.yml` to a single `--all --from-json coverage/coverage.json` pass and upgraded `release.yml` to Node 22 with full blocking verification gates and a secret-gated SSH canary defaulting to `--verify-only`.**

## Performance

- **Duration:** 4 min
- **Started:** 2026-12-30T12:51:35Z
- **Completed:** 2026-12-30T12:55:35Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- Replaced the 7 redundant `python3 scripts/check_coverage_ratchet.py --layer <X>` runs in `.github/workflows/ci.yml` with a single `--cov-report=json:coverage/coverage.json` flag on the pyramid run plus one `Coverage ratchet (all layers)` step invoking `--all --from-json coverage/coverage.json` (`coverage/` is already gitignored).
- Upgraded all 3 Node jobs (`verify`, `build-frontend`, `release`) in `.github/workflows/release.yml` from `node-version: 20` to `node-version: 22`.
- Replaced `pnpm run test:all` in `release.yml`'s `verify` job with explicit blocking steps (zero `continue-on-error`): `codegen:check`, `lint`, `typecheck`, `ruff check .`, `check_file_size.py`, `check_import_layering.py`, `check_test_parity.py`, `check_test_theater.py`, `check_test_theater.py --check-sleeps`, Vitest with coverage, pytest pyramid with `--cov-report=json:coverage/coverage.json`, `check_coverage_ratchet.py --all --from-json coverage/coverage.json`, `pnpm run build`, `pnpm run check:bundle`, and `run_mutation_gates.py --check-config`.
- Updated the `Verify live canary script and compatibility matrix` step in `release.yml` to run live `bash scripts/steam-machine-test.sh` only when `DECKIFY_CANARY_SSH_HOST`, `DECKIFY_CANARY_SSH_KEY`, and `vars.CANARY_RUNNER_ENABLED == 'true'` are present, defaulting to offline `bash scripts/steam-machine-test.sh --verify-only`.
- Verified both workflow YAML files parse cleanly, `check_coverage_ratchet.py --help` exposes `--all` and `--from-json`, and `tests/unit/test_check_coverage_ratchet.py` passes (6/6).

## Task Commits

Each task was committed atomically:

1. **Task 1: Deduplicate pytest coverage ratchet in .github/workflows/ci.yml** - `07f056b5` (ci)
2. **Task 2: Upgrade .github/workflows/release.yml to Node 22 with blocking gates and secret-gated canary** - `116b4397` (ci)

## Files Created/Modified
- `.github/workflows/ci.yml` - Emits `--cov-report=json:coverage/coverage.json` and replaces 7 `--layer` steps with 1 `--all --from-json coverage/coverage.json` step (+3/-15 lines).
- `.github/workflows/release.yml` - Updates all 3 `node-version: 20` entries to `22`, expands `verify` to explicit blocking gates, and secret-gates the live SSH canary behind env/var checks with `--verify-only` fallback (+35/-5 lines).

## Decisions Made
- Preserved every existing SHA-pinned action (`uses: ...@<sha>`) and `LIBRESPOT_COMMIT` / `LIBRESPOT_TARBALL_SHA256` pin untouched.
- Passed SSH canary secrets/var via step `env:` rather than inline expressions, avoiding credential exposure and ensuring release builds stay green when hardware secrets are absent.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Phase 51 plans `51-01`, `51-02`, and `51-03` are all complete. Ready for orchestrator state/roadmap update and phase verification.

## Self-Check: PASSED

- `.github/workflows/ci.yml` exists, parses as valid YAML (12 jobs), 0 `--layer` calls, 1 `--all --from-json coverage/coverage.json` call.
- `.github/workflows/release.yml` exists, parses as valid YAML (4 jobs), 0 `node-version: 20`, 3 `node-version: 22`, all required blocking gates present, 0 `continue-on-error` in `verify`, secret-gated canary defaults to `--verify-only`.
- `git merge-base --is-ancestor 07f056b5 HEAD` and `git merge-base --is-ancestor 116b4397 HEAD` verified.
- `python3 -m pytest tests/unit/test_check_coverage_ratchet.py -q`: 6 passed in 0.54s.
- Zero SHA-pinned actions or `LIBRESPOT_` pins modified.

---
*Phase: 51-ci-gate-recovery-preemptive-backend-splits*
*Completed: 2026-12-30*
