---
phase: 34-security-privacy-decky-store-compliance-github-environment
plan: 06
subsystem: infra
tags: [github-actions, ci, release, gitleaks, bandit, semgrep, sarif, git-cliff, slsa, sha256]
requires:
  - phase: 34-03
    provides: "scripts/check_decky_compliance.py and install.sh SHA256SUMS.txt verification"
  - phase: 34-04
    provides: ".gitleaks.toml, .bandit.yaml, .semgrep.yml, scripts/generate_licenses.py"
  - phase: 34-05
    provides: "Community health docs, CODEOWNERS (@Siroopfles), Issue Forms, PR template, dependabot.yml"
provides:
  - "SHA-pinned CI workflow (.github/workflows/ci.yml) with gitleaks, bandit/semgrep SARIF, pip-audit/pnpm audit, Decky compliance, and license drift checks"
  - "Automated release workflow (.github/workflows/release.yml) with git-cliff ([skip ci]), cargo-license + THIRD_PARTY_LICENSES/NOTICE, SHA256SUMS.txt, and SLSA build provenance"
  - "cliff.toml and docs/branch-protection.md targeting Siroopfles/Deckify"
  - "tests/unit/test_github_env.py (TestGitHubEnvironment)"
affects: [ci, release, security, github-governance]
tech-stack:
  added: [gitleaks-action, bandit, semgrep, upload-sarif, pip-audit, git-cliff-action, attest-build-provenance]
  patterns: [sha-pinned-actions, sarif-security-tab, skip-ci-changelog-commit-back, slsa-attestation]
key-files:
  created:
    - cliff.toml
    - docs/branch-protection.md
    - tests/unit/test_github_env.py
  modified:
    - .github/workflows/ci.yml
    - .github/workflows/release.yml
decisions:
  - "Pinned all GitHub Actions in ci.yml and release.yml to full 40-character commit SHAs resolved via git ls-remote"
  - "Targeted Siroopfles/Deckify fork across cliff.toml, release.yml, and docs/branch-protection.md with [skip ci] on CHANGELOG.md commit-back"
  - "Added cargo metadata --format-version 1 JSON fallback in build-librespot if cargo-license is unavailable"
metrics:
  duration: 4min
  completed: 2026-12-06
status: complete
actuals:
  tasks: 2
  commits: 2
  plan_head_before: 6d87178
  plan_head_after: 08780b4
requirements-completed: [GH-03, GH-04, SEC-02, REL-01, ENG-03]
---

# Phase 34 Plan 06: CI Security/Compliance Gates & Automated SLSA Release Pipeline Summary

**Upgraded `.github/workflows/ci.yml` and `.github/workflows/release.yml` with SHA-pinned SAST, secret scanning, dependency audits, Decky Store compliance, license bundling, `git-cliff` (`cliff.toml`), `SHA256SUMS.txt`, SLSA provenance, `docs/branch-protection.md`, and `tests/unit/test_github_env.py` targeting `Siroopfles/Deckify`.**

## Performance

- **Duration:** ~4 min
- **Started:** 2026-12-06T13:08:56Z
- **Completed:** 2026-12-06T13:13:00Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- Upgraded `.github/workflows/ci.yml` with `secret-scan` (`gitleaks/gitleaks-action` failing on all findings), `sast` (`bandit` and `semgrep` uploading SARIF via `github/codeql-action/upload-sarif` and failing on `HIGH`/`ERROR`), `dependency-audit` (`pnpm audit --audit-level=high` and `pip-audit`), and `compliance` (`scripts/check_decky_compliance.py --check` and `scripts/generate_licenses.py --check`), with all actions pinned to 40-char commit SHAs.
- Created `cliff.toml` (Conventional Commits changelog config) and `docs/branch-protection.md` documenting `Siroopfles/Deckify` `main` rulesets and release-bot/App bypass for `CHANGELOG.md` commit-back.
- Upgraded `.github/workflows/release.yml` with `id-token: write` / `attestations: write`, `check_decky_compliance.py --check --tag`, `cargo-license` export (with `cargo metadata` fallback) + `THIRD_PARTY_LICENSES`/`NOTICE` bundling, `orhun/git-cliff-action` `CHANGELOG.md` commit-back with `[skip ci]`, `SHA256SUMS.txt` covering `Deckify.tar.gz`, `Deckify-${TAG}.zip`, and `bin/librespot`, and `actions/attest-build-provenance`.
- Created `tests/unit/test_github_env.py` (`TestGitHubEnvironment`, 6 tests) via TDD validating all `GH-01`..`GH-04` files, SHA pins, `[skip ci]`, and `Siroopfles/Deckify` fork targeting.

## Task Commits

1. **Task 1: Upgrade .github/workflows/ci.yml with SAST, secret scan, dependency audits, SARIF, compliance, and license checks** - `aa67ac3` (`ci`)
2. **Task 2: Upgrade .github/workflows/release.yml with git-cliff, SHA256SUMS.txt, SLSA provenance, licenses, cliff.toml, branch protection docs, and test_github_env.py** - `08780b4` (`ci`)

## Files Created/Modified

- `.github/workflows/ci.yml` - SHA-pinned CI workflow with `gitleaks`, `bandit`, `semgrep`, SARIF upload, `pnpm audit`, `pip-audit`, `check_decky_compliance.py --check`, and `generate_licenses.py --check`
- `.github/workflows/release.yml` - SHA-pinned release workflow with `git-cliff`, `[skip ci]`, `cargo-license`, `THIRD_PARTY_LICENSES`/`NOTICE`, `SHA256SUMS.txt`, and `actions/attest-build-provenance`
- `cliff.toml` - `git-cliff` Conventional Commits configuration targeting `Siroopfles/Deckify`
- `docs/branch-protection.md` - `Siroopfles/Deckify` `main` branch ruleset and release-bot bypass documentation
- `tests/unit/test_github_env.py` - Automated validation of `GH-01`..`GH-04` files, SHA pins, `[skip ci]`, and fork targeting

## Decisions Made

- Pinned every `uses:` reference in `ci.yml` and `release.yml` to its full 40-character peeled commit SHA resolved via `git ls-remote`.
- Targeted `Siroopfles/Deckify` in `cliff.toml`, `release.yml`, and `docs/branch-protection.md` (with zero references to `adv-inn/Deckify`).
- Added a `cargo metadata --format-version 1` JSON transformation fallback in `build-librespot` so `scripts/generate_licenses.py --rust-licenses` always receives valid crate metadata even if `cargo-license` cannot be installed.

## Deviations from Plan

None - plan executed exactly as written.

## Verification

- `py -m unittest tests/unit/test_github_env.py -v`: 6/6 tests passed.
- Full backend suite (run in Task 2 pre-commit hook): `Ran 974 tests in 96.998s — OK`.
- Full frontend suite (`pnpm test`): `Test Files 40 passed (40)`, `Tests 507 passed (507)`.

## Self-Check: PASSED

- `.github/workflows/ci.yml`: FOUND
- `.github/workflows/release.yml`: FOUND
- `cliff.toml`: FOUND
- `docs/branch-protection.md`: FOUND
- `tests/unit/test_github_env.py`: FOUND
- Commits `aa67ac3` and `08780b4`: FOUND
