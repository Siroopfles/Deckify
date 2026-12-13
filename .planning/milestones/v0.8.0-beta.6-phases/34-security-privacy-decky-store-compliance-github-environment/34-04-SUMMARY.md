---
phase: 34-security-privacy-decky-store-compliance-github-environment
plan: 04
subsystem: security-sast-licensing
tags: [gitleaks, bandit, semgrep, husky, licenses, notice, sast]
dependency_graph:
  requires:
    - 34-01
    - 34-07
  provides:
    - SAST and secret-scanning configs (.gitleaks.toml, .bandit.yaml, .semgrep.yml)
    - Graceful pre-commit SAST/secret hooks (.husky/pre-commit)
    - Automated THIRD_PARTY_LICENSES and NOTICE generator with --check drift detection
  affects:
    - .github/workflows/ci.yml
    - .github/workflows/release.yml
tech-stack:
  added:
    - Gitleaks configuration (.gitleaks.toml)
    - Bandit configuration (.bandit.yaml)
    - Semgrep custom ruleset (.semgrep.yml)
    - Pure-stdlib license generator (scripts/generate_licenses.py)
  patterns:
    - Graceful local pre-commit fallback when optional SAST binaries are absent
    - Deterministic OS-independent license table generation excluding local paths
key-files:
  created:
    - .gitleaks.toml
    - .bandit.yaml
    - .semgrep.yml
    - scripts/generate_licenses.py
    - THIRD_PARTY_LICENSES
    - NOTICE
    - tests/unit/test_sast_configs.py
    - tests/unit/test_license_check.py
  modified:
    - .husky/pre-commit
decisions:
  - "Excluded local filesystem paths from THIRD_PARTY_LICENSES so generated output is identical on Windows and Linux CI."
  - "Kept .bandit.yaml skips=[] (B602/B104 active) and scoped .gitleaks.toml allowlist strictly to tests/, pnpm-lock.yaml, .planning/, and THIRD_PARTY_LICENSES."
metrics:
  duration: 7min
  completed_date: "2026-12-06"
requirements:
  - SEC-02
  - ENG-03
status: complete
commits: 3
plan_head_before: 2d5e52c307671ff12154fbd403b7dd05ede3392b
plan_head_after: 15135dca10fb0cc93e474956354380dec378861a
actuals:
  tokens: 6386
  tasks: 3
  commits: 3
requirements-completed: [SEC-02, ENG-03]
---

# Phase 34 Plan 04: SAST, Secret Scanning & Automated License Attribution Summary

**Configured Gitleaks, Bandit, and Semgrep SAST rulesets with graceful `.husky/pre-commit` hooks, and implemented deterministic `THIRD_PARTY_LICENSES` / `NOTICE` generation with CI `--check` drift detection.**

## Performance

- **Duration:** 7 min
- **Started:** 2026-12-06T12:59:27Z
- **Completed:** 2026-12-06T13:06:00Z
- **Tasks:** 3
- **Files:** 9 (8 created, 1 modified)

## Tasks Completed

1. **Task 1: Create `.gitleaks.toml`, `.bandit.yaml`, and `.semgrep.yml` SAST/secret configs** (`0b5fad4`)
   - `.gitleaks.toml` extends default gitleaks rules and allowlists `tests/` fake fixtures, `pnpm-lock.yaml`, `.planning/`, and `THIRD_PARTY_LICENSES`.
   - `.bandit.yaml` excludes `tests`, `.planning`, `node_modules`, and `dist` while keeping `skips: []` (B602/B104 active).
   - `.semgrep.yml` enforces `ERROR`-severity rules banning `subprocess.*(..., shell=True, ...)` in Python and `dangerouslySetInnerHTML` in TypeScript/TSX.
   - Added `tests/unit/test_sast_configs.py` validating TOML/YAML structure.

2. **Task 2: Update `.husky/pre-commit` to run `gitleaks` and `bandit` with graceful missing-binary warning** (`ed5261a`)
   - Preserved `HAS_CONTRACTS`, `HAS_FRONTEND`, and `HAS_PYTHON` checks.
   - Added `gitleaks protect --staged --config .gitleaks.toml` and staged `.py` `bandit -q -c .bandit.yaml` checks, printing clear warnings when either binary is absent locally.
   - Extended `tests/unit/test_sast_configs.py` to verify `.husky/pre-commit` behavior.

3. **Task 3: Create `scripts/generate_licenses.py` and generate `THIRD_PARTY_LICENSES` and `NOTICE`** (`15135dc`)
   - Implemented pure-stdlib `scripts/generate_licenses.py` running `pnpm licenses list --json --prod` (`shell=False`, cross-platform `pnpm`/`pnpm.cmd` lookup), optional `--rust-licenses <json>` for `cargo license --json`, and `--check` drift detection.
   - Generated `THIRD_PARTY_LICENSES` and `NOTICE` in the repository root.
   - Added `tests/unit/test_license_check.py` (6 tests) covering deterministic rendering, Rust crate attributions, `NOTICE` content, and `--check` drift detection.

## Deviations from Plan

None - plan executed exactly as written.

## Verification

- `py -m unittest tests/unit/test_sast_configs.py tests/unit/test_license_check.py -v`: Ran 10 tests, OK.
- `py scripts/generate_licenses.py --check`: Exited 0 (`OK: THIRD_PARTY_LICENSES and NOTICE are up to date.`).
- Full Python unittest suite ran via `.husky/pre-commit` on each commit (961 → 962 → 968 tests passing).

## Self-Check: PASSED

- Created/modified files verified on disk: `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml`, `.husky/pre-commit`, `scripts/generate_licenses.py`, `THIRD_PARTY_LICENSES`, `NOTICE`, `tests/unit/test_sast_configs.py`, `tests/unit/test_license_check.py`.
- Commits verified in git history: `0b5fad4`, `ed5261a`, `15135dc`.
