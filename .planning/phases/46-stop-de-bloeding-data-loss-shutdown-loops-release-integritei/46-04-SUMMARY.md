---
phase: 46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei
plan: 04
subsystem: infra
tags: [ci, release, gitleaks, stryker, codegen, gitignore]
requires: []
provides:
  - "Non-mutating codegen contract drift verification in tests/unit/test_codegen_contracts.py"
  - "Tag-faithful release packaging and SLSA attestation in .github/workflows/release.yml"
  - "Valid Stryker mutation target path src/shared/utils/playback.ts"
  - "Strict .gitleaks.toml without broad ^tests/ or ^\\.planning/ directory allowlists"
  - "Untracked runtime settings.json (local file preserved) and hardened .gitignore"
affects:
  - release-pipeline
  - secret-scanning
  - mutation-testing
  - contract-codegen
tech-stack:
  added: []
  patterns:
    - "Isolated tempfile drift testing without mutating ROOT"
    - "Post-release changelog commit ordering to preserve exact tag checkout for packaging and SLSA provenance"
key-files:
  created: []
  modified:
    - tests/unit/test_codegen_contracts.py
    - .github/workflows/release.yml
    - stryker.config.json
    - .gitleaks.toml
    - .gitignore
decisions:
  - "Moved 'Commit CHANGELOG.md back to main' after the GitHub Release upload step in .github/workflows/release.yml so packaging and SLSA attestation run on the exact tagged checkout."
  - "Removed runtime settings.json from git tracking via git rm --cached settings.json while keeping the local copy on disk and ignoring settings.json, .env.*, *.pem, and *.key."
  - "Removed broad ^tests/ and ^\\.planning/ allowlists from .gitleaks.toml, keeping only ^pnpm-lock\\.yaml$ and ^THIRD_PARTY_LICENSES$."
metrics:
  duration: 2min
  completed: "2026-12-15"
status: complete
actuals:
  tokens: 2160
  tasks: 2
  commits: 2
plan_head_before: d2d2a157a47d2cae0b52fd89654d971ebec8ecd2
plan_head_after: 6a64f5d6a2526dc56a5d39318ce74d269d213c04
---

# Phase 46 Plan 04: CI, Release, Codegen & Hygiene Integrity Summary

Restored non-mutating codegen drift checks, tag-faithful release packaging/SLSA attestation, valid Stryker mutation targeting, strict Gitleaks scanning, and untracked runtime `settings.json`.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Fix `test_codegen_contracts.py` so `--check` verifies committed files without self-overwriting (`TEST-01`) | `0a676ba` | `tests/unit/test_codegen_contracts.py` |
| 2 | Fix release tag checkout, Stryker path, Gitleaks allowlists, and untrack `settings.json` (`OPS-01`, `OPS-02`, `OPS-07`) | `6a64f5d` | `.github/workflows/release.yml`, `stryker.config.json`, `.gitleaks.toml`, `.gitignore`, `settings.json` (untracked via `--cached`) |

## Verification Results

- `py -m pytest tests/unit/test_codegen_contracts.py -x` — **2 passed** (no committed files mutated)
- Pre-commit pytest hook on Task 1 — **51 passed**
- `py scripts/run_mutation_gates.py --check-config` — **passed** (`min_score=80.0%`)
- `OPS-01/02/07` verification script — **passed** (`OPS-01/02/07 OK`)
  - `git ls-files -- settings.json` is empty
  - `Test-Path settings.json` is `True`
  - `.gitignore` contains `settings.json`, `.env.*`, `*.pem`, and `*.key`
  - `.gitleaks.toml` has neither `^tests/` nor `^\.planning/` allowlists
  - `.github/workflows/release.yml` runs `git checkout -B main origin/main` after archive assembly, SLSA attestation, and GitHub Release upload
- Pre-commit `gitleaks` hook passed on both commits with the updated `.gitleaks.toml`

## Deviations from Plan

None - plan executed exactly as written.

## Known Stubs

None.

## Self-Check: PASSED

- `tests/unit/test_codegen_contracts.py`: FOUND (no `codegen.write_all()` on `ROOT`)
- `.github/workflows/release.yml`: FOUND (`Commit CHANGELOG.md back to main` moved after release upload)
- `stryker.config.json`: FOUND (`src/shared/utils/playback.ts`)
- `.gitleaks.toml`: FOUND (only `pnpm-lock.yaml` and `THIRD_PARTY_LICENSES` allowlisted)
- `.gitignore`: FOUND (`settings.json`, `.env.*`, `*.pem`, `*.key` present)
- Local `settings.json`: FOUND on disk, NOT tracked in git
- Commits `0a676ba`, `6a64f5d`: FOUND on current branch
