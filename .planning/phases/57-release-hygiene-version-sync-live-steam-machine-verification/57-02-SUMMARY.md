---
phase: "57"
plan: "02"
subsystem: release-hygiene
tags:
  - cdp-bundle
  - steam-machine
  - ci-gates
  - verification
requires:
  - "57-01"
provides:
  - "Rebuilt offline-verified scripts/steam-cdp-verify.mjs (21/21 suites)"
  - "Copy-paste 57-STEAM-MACHINE-CHECKLIST.md covering all 7 D-01 hardware checks"
  - "Full local CI gate sweep results for v0.9.0-beta.3"
affects:
  - scripts/steam-cdp-verify.mjs
  - .planning/phases/57-release-hygiene-version-sync-live-steam-machine-verification/57-STEAM-MACHINE-CHECKLIST.md
tech-stack:
  added: []
  patterns: []
key-files:
  created:
    - .planning/phases/57-release-hygiene-version-sync-live-steam-machine-verification/57-STEAM-MACHINE-CHECKLIST.md
    - .planning/phases/57-release-hygiene-version-sync-live-steam-machine-verification/57-02-SUMMARY.md
  modified:
    - scripts/steam-cdp-verify.mjs
decisions:
  - "Left pre-existing tests/unit drift/hang untouched per scope boundary (not caused by Phase 57 version sync); documented exact failing/hanging test IDs for follow-up."
  - "Did not execute live SSH, git commit, git add, git tag, or git push."
status: complete
---

# Phase 57 Plan 02: CDP Bundle Rebuild, Hardware Checklist & CI Gate Sweep Summary

Rebuilt and offline-verified `scripts/steam-cdp-verify.mjs` from all 21 `scripts/cdp-tests/*.mjs` suites, authored the turnkey copy-paste `57-STEAM-MACHINE-CHECKLIST.md` covering all 7 D-01 live Steam Machine checks, and executed the local CI gate sweep. All static, contract, typecheck, docs-sync, bundle-budget, and `tests/contract` gates passed; `tests/unit` hit pre-existing failures and a hang in `test_features_gap50_a2.py`.

## Tasks Completed

1. **Task 1 — Modular CDP Bundle Rebuild & Offline Check**
   - `node scripts/build-cdp-bundle.mjs` → exited `0` (`Generated scripts/steam-cdp-verify.mjs from 21/21 suites`).
   - `node scripts/build-cdp-bundle.mjs --list` → exited `0` (21 suites registered: `01-qam` through `50-phase50-feature-smoke`).
   - `node --check scripts/steam-cdp-verify.mjs` → exited `0`.
   - `bash scripts/steam-machine-test.sh --verify-only` → exited `0` (`[PASS] Target=deck@steamdeck.local (port 22), bundle=scripts/steam-cdp-verify.mjs, gitignore=ok`).
2. **Task 2 — Copy-Paste Live Steam Machine Checklist**
   - Created `.planning/phases/57-release-hygiene-version-sync-live-steam-machine-verification/57-STEAM-MACHINE-CHECKLIST.md` covering pre-flight snapshot, `steam-machine-test.sh` / `steam-machine-smoke.sh` / `steam-cdp-verify.mjs` commands, all 7 D-01 checks (zero-relogin auth persistence, shared `OAuthQrModal`, `deck:deck 0o600` event socket, zero orphan PIDs, `ModalRoot` + 3x3 picker grid + computed focus rings, `--deckify-surface-hover` contrast & no double-wrapped focus rings, `DeckifyOverlay` computed `pointer-events: none` passthrough), and rollback/log diagnostics.
   - Verify grep checks (`OAuthQrModal`, `0o600`, `pointer-events`, `deckify-surface-hover`) → exited `0` (`Checklist OK`).
3. **Task 3 — Local Automated CI Gate Sweep**

| Gate | Command | Status | Result |
|------|---------|--------|--------|
| File size | `python3 scripts/check_file_size.py` | PASS | `File-size budget check passed.` |
| Import layering | `python3 scripts/check_import_layering.py` | PASS | `Import-layering check passed.` |
| Test parity | `python3 scripts/check_test_parity.py` | PASS | `python=(2604/2564 cases, 12922/12682 assertions), vitest=(1728/1654 cases, 9094/8774 assertions).` |
| Ruff lint | `ruff check .` | PASS | `All checks passed!` |
| Contract codegen | `pnpm run codegen:check` | PASS | `Contract check passed (0 drifted files).` |
| TypeScript | `pnpm run typecheck` | PASS | `tsc --noEmit` exited `0` |
| Docs sync | `pnpm run check:docs` | PASS | `Docs sync check PASSED: version 0.9.0-beta.3, 7 files verified, site CSP/dashboard checks passed, all core sections and relative links valid.` |
| Bundle budget | `pnpm run check:bundle` | PASS | `dist/index.js is 1834633 bytes (1791.63 KB / 1.750 MB) <= 1835008 bytes (1.75 MB).` |
| Pytest contract | `python3 -m pytest tests/contract -q --tb=short` | PASS | `97 passed in 9.95s` |
| Pytest unit | `python3 -m pytest tests/unit tests/contract -q` | FAIL / HANG | Multiple pre-existing failures before 27% + hang >180s at index 751 (`tests/unit/test_features_gap50_a2.py::TestCutsceneGaps::test_monitor_loop_trigger_release_and_stop`) |

*(Full 206-file `pnpm test` suite was intentionally skipped per dispatch instructions; no live SSH, `git add`, `git commit`, `git tag`, `git push`, `STATE.md`, or `ROADMAP.md` changes were performed.)*

## Issues Found (Pre-existing, Out of Scope for Phase 57)

1. **`tests/unit/test_core_gap50_b.py::test_privacy_factory_reset_and_diagnostic_helpers`** (line 171):
   - Failed with `AssertionError: assert 999 == 0` on `plugin._token_expires` (the namespace also carries `_token_expires_at=0`).
   - Run output: `python3 -m pytest tests/unit -x --tb=short -q` → `1 failed, 197 passed, 29 subtests passed in 45.98s`.
2. **`tests/unit/test_features_gap50_a2.py::TestCutsceneGaps::test_monitor_loop_trigger_release_and_stop`**:
   - Hung during the full `python3 -m pytest tests/unit tests/contract -q` run (>180s with no progress past 27% / test #751, with ~19 failures already observed earlier in the run).
   - Confirmed isolated repro: `timeout 15 python3 -m pytest tests/unit/test_features_gap50_a2.py -q --tb=short` → `EXIT=124` (stopped on the 4th test).

## Self-Check: PASSED

- `scripts/steam-cdp-verify.mjs`: FOUND (rebuilt & `node --check` passed; unchanged relative to HEAD if already up to date).
- `.planning/phases/57-release-hygiene-version-sync-live-steam-machine-verification/57-STEAM-MACHINE-CHECKLIST.md`: FOUND.
- `.planning/phases/57-release-hygiene-version-sync-live-steam-machine-verification/57-02-SUMMARY.md`: FOUND.
- No git commit / tag / push performed; `STATE.md` and `ROADMAP.md` untouched by 57-02.
