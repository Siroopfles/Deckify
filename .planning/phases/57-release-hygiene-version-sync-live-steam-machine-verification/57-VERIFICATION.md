---
phase: 57-release-hygiene-version-sync-live-steam-machine-verification
verified: 2027-01-01T03:38:30Z
status: passed
score: 4/4 must-haves verified
gaps: []
---

# Phase 57: Release Hygiene, Version Sync & Live Steam Machine Verification — Verification Report

**Phase Goal:** All version manifests and docs align on `0.9.0-beta.3`, every automated CI gate passes, and the Steam Machine CDP bundle & live verification checklist are ready for hardware execution.
**Verified:** 2027-01-01T03:38:30Z
**Status:** passed
**Branch:** `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits` (HEAD `a7930c86`)
**Requirements:** CI-04, CI-06

## Goal Achievement

### Locked Decisions & Observable Truths

| # | Truth / Decision | Status | Evidence |
|---|------------------|--------|----------|
| 1 | **D-02 / CI-04:** Version manifests, localized READMEs, `SECURITY.md`, `site/`, and `CHANGELOG.md` are synchronized to `0.9.0-beta.3` / `0.9.0b3` with no stale active references. | ✓ VERIFIED | `package.json` = `0.9.0-beta.3`, `pyproject.toml` = `0.9.0b3`, `site/dashboard-data.json` = `0.9.0-beta.3` (`generated_at: 2027-01-01T00:00:00Z`), `site/index.html` has 7 occurrences of `0.9.0-beta.3`, `README.md` / `README_JP.md` / `README_ZH.md` / `SECURITY.md` contain `v0.9.0-beta.3`, `CHANGELOG.md` has `## [0.9.0-beta.3] - 2027-01-01` covering Phases 51–56, and `git grep` confirmed zero stale `0.8.0-beta.6` / `0.8.0b6` references in active manifests/docs. |
| 2 | **D-03:** Required automated repository CI gates pass locally. | ✓ VERIFIED | `pnpm run check:docs`, `pnpm run check:bundle` (`1834633` bytes / `1.750 MB <= 1835008` bytes), `pnpm run codegen:check` (0 drifted files), `python3 scripts/check_file_size.py`, `python3 scripts/check_import_layering.py`, and `node --check scripts/steam-cdp-verify.mjs` all exited `0`. |
| 3 | **D-01 / CI-06:** Modular CDP verification bundle is offline-verified and `57-STEAM-MACHINE-CHECKLIST.md` covers all 7 required live hardware checks. | ✓ VERIFIED | `node --check scripts/steam-cdp-verify.mjs` passed and `node scripts/build-cdp-bundle.mjs --list` lists 21 suites ending in `50-phase50-feature-smoke`. `57-STEAM-MACHINE-CHECKLIST.md` includes copy-paste commands for all 7 D-01 checks: (1) zero-relogin auth persistence, (2) shared `OAuthQrModal`, (3) `deck:deck 0o600` event socket ownership/permissions, (4) zero orphan PIDs, (5) `ModalRoot` + 3x3 position picker grid + computed focus rings, (6) `--deckify-surface-hover` contrast & no double-wrapped focus rings, (7) `DeckifyOverlay` computed `pointer-events: none` passthrough. |
| 4 | **D-04:** Local commit only — no `v0.9.0-beta.3` git tag created and no push performed. | ✓ VERIFIED | `git tag -l "v0.9.0-beta.3"` returned empty output; no tag exists locally. |

**Score:** 4/4 must-haves verified

## Direct Verification Command Results

| Check | Command | Exit | Result |
|-------|---------|------|--------|
| Version sync audit | `node -e ...` across `package.json`, `pyproject.toml`, `site/*`, `CHANGELOG.md`, `SECURITY.md`, `README*.md` | 0 | All aligned on `0.9.0-beta.3` / `0.9.0b3` |
| Stale version audit | `git grep -n "0\.8\.0-beta\.6\|0\.8\.0b6" -- package.json pyproject.toml README.md README_JP.md README_ZH.md SECURITY.md docs/COMPATIBILITY.md` | 0 | No stale refs in active manifests/docs |
| Docs sync gate | `pnpm run check:docs` | 0 | `Docs sync check PASSED: version 0.9.0-beta.3, 7 files verified, site CSP/dashboard checks passed, all core sections and relative links valid.` |
| Bundle budget gate | `pnpm run check:bundle` | 0 | `Bundle budget PASSED: dist/index.js is 1834633 bytes (1791.63 KB / 1.750 MB) <= 1835008 bytes (1.75 MB).` |
| Contract codegen gate | `pnpm run codegen:check` | 0 | `Contract check passed (0 drifted files).` |
| File-size gate | `python3 scripts/check_file_size.py` | 0 | `File-size budget check passed.` |
| Import-layering gate | `python3 scripts/check_import_layering.py` | 0 | `Import-layering check passed.` |
| CDP bundle syntax | `node --check scripts/steam-cdp-verify.mjs` | 0 | `node --check PASSED` |
| Git tag check | `git tag -l "v0.9.0-beta.3"` | 0 | Empty (no tag created) |

### Additional Gates Recorded in `57-02-SUMMARY.md` (not re-run here)

- `python3 scripts/check_test_parity.py`: PASS
- `ruff check .`: PASS
- `pnpm run typecheck`: PASS
- `python3 -m pytest tests/contract -q --tb=short`: PASS (`97 passed in 9.95s`)
- `bash scripts/steam-machine-test.sh --verify-only`: PASS

## Requirements Coverage

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| CI-04 | `57-01-PLAN.md` | ✓ SATISFIED | All active manifests, localized READMEs, `SECURITY.md`, `site/index.html`, `site/dashboard-data.json`, and `CHANGELOG.md` updated to `0.9.0-beta.3` / `0.9.0b3`; `pnpm run check:docs` passes. |
| CI-06 | `57-02-PLAN.md` | ✓ SATISFIED | Offline-verified `scripts/steam-cdp-verify.mjs` bundle and turnkey `57-STEAM-MACHINE-CHECKLIST.md` covering all 7 D-01 hardware checks ready for user execution. |

## Non-Blocking Follow-Up Items

### 1. Pre-existing `tests/unit` Findings (Out of Scope for Phase 57)

As documented in `57-02-SUMMARY.md`, these pre-existing unit-test issues are unrelated to Phase 57's version sync, changelog, and release-hygiene changes and are recorded as non-blocking follow-up items:

- **`tests/unit/test_core_gap50_b.py::test_privacy_factory_reset_and_diagnostic_helpers`** (line 171): `AssertionError: assert 999 == 0` on `plugin._token_expires` (namespace also carries `_token_expires_at=0`).
- **`tests/unit/test_features_gap50_a2.py::TestCutsceneGaps::test_monitor_loop_trigger_release_and_stop`**: hangs during pytest execution (`timeout 15 python3 -m pytest tests/unit/test_features_gap50_a2.py -q --tb=short` exited `124`).

### 2. Deferred Hardware Execution (Per D-01)

- Live Steam Machine SSH/CDP execution (the 7 hardware checks) is intentionally deferred to the user via [57-STEAM-MACHINE-CHECKLIST.md](file:///data/data/com.termux/files/home/Deckify/.planning/phases/57-release-hygiene-version-sync-live-steam-machine-verification/57-STEAM-MACHINE-CHECKLIST.md), per locked decision D-01.

## Gaps Summary

No blocking gaps found. All Phase 57 release-hygiene, version-sync, CI-gate, CDP-bundle, and checklist deliverables are verified on branch `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits` (HEAD `a7930c86`).

---

_Verified: 2027-01-01T03:38:30Z_
_Verifier: the agent (gsd-verifier)_
