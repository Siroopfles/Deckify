---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 14
subsystem: ops-shell-hardening
tags: [shell, security, install, uninstall, deploy, fake-home, ops-11]
status: complete
requires:
  - 50-13
provides:
  - "install.sh with set -eu, tar symlink/hardlink/special-entry rejection, and staging re-check"
  - "uninstall.sh with set -eu, plugin.json marker check, and orphaned librespot cleanup"
  - "deploy.sh with parametrized DECK_USER/DECK_DIR, no hardcoded deck:deck or 192.168 IP, and pipefail-safe settings parsing"
  - "Fake-HOME/stubbed unit tests for install.sh, uninstall.sh, and deploy.sh"
affects:
  - 50-15
tech-stack:
  added: []
  patterns:
    - "Fake-HOME and stubbed PATH binaries in pytest unittest suites for shell scripts"
    - "POSIX sh set -eu with variable-captured tar listings (no fake pipefail)"
    - "Staging extraction re-check against symlinks, hardlinks, and special files (TOCTOU mitigation)"
key-files:
  created:
    - tests/unit/test_install_script.py
    - tests/unit/test_deploy_script.py
  modified:
    - install.sh
    - uninstall.sh
    - deploy.sh
    - tests/unit/test_uninstall.py
key-decisions:
  - "Captured tar -tzf and tar -tvzf output into variables in install.sh so tar failures fail fast under set -eu without relying on non-POSIX pipefail."
  - "Rejected all l/h/b/c/p/s archive entries via tar -tvzf and re-checked the staged extraction directory for symlinks, hardlinks (-links +1), and special files before the atomic swap."
  - "Required a non-symlink Deckify plugin.json marker before uninstall.sh runs rm -rf on INSTALL_DIR; when INSTALL_DIR is already absent during --purge, only CACHE_DIR and fixed purge targets are removed."
  - "Defaulted DECK_DIR to /home/${DECK_USER} in deploy.sh and quoted DECK_USER via printf '%q' for remote chown and WARN output."
commits: 3
plan_head_before: 9cf0f42c7975d326e1f307176ec122bb9b4fc357
plan_head_after: 7e65028e5fc875ad3dd23f9a6482194630f71f62
actuals:
  tokens: 7917
  tasks: 3
  commits: 3
metrics:
  duration: ~4m
  completed: 2026-12-21
---

# Phase 50 Plan 14: Shell-hardening restgaps (install, uninstall, deploy) Summary

**Hardened `install.sh`, `uninstall.sh`, and `deploy.sh` restgaps under `set -eu` / `set -euo pipefail`, tar link/special-entry rejection with staging re-check, Deckify marker validation with orphaned librespot cleanup, and parametrized `DECK_USER`/`DECK_DIR`, proven with fake-HOME and stubbed-SSH unit tests.**

## Accomplishments

### Task 1: `install.sh` restgaps (`07c3903`)
- Switched POSIX `sh` flags from `set -e` to `set -eu` (no non-POSIX `pipefail` faking).
- Added `HOME` validation (must be absolute and not `/`) and guarded `cleanup()` variables with `:-`.
- Removed unused `CURRENT_USER` / `CURRENT_GROUP` variables.
- Extended pre-extract archive checks: captured `tar -tzf` (rejecting absolute and `..` paths) and `tar -tvzf` (explicitly rejecting `l` symlink, `h` hardlink, and `b`/`c`/`p`/`s` special entries).
- Added post-extract staging re-check (mitigating TOCTOU between listing and extraction): verifies `Deckify` and `Deckify/plugin.json` are not symlinks and that no symlink, special file, or hardlink (`-links +1`) exists in `$STAGE_DIR` before swapping into `$INSTALL_DIR`.
- Added `tests/unit/test_install_script.py` (fake-HOME + stubbed `curl`/`sudo`/`pgrep`, 7 tests + 11 subtests).

### Task 2: `uninstall.sh` restgaps (`d283664`)
- Switched POSIX `sh` flags from `set -e` to `set -eu` and guarded `$1` with `${1:-}`.
- Tightened `HOME` validation to reject `..`, `/./`, and trailing `/.` segments.
- Added Deckify marker check before `rm -rf`: when `$INSTALL_DIR` exists, requires a non-symlink directory containing a non-symlink `plugin.json` with `"name": "Deckify"`. If absent during `--purge`, skips `$INSTALL_DIR` and purges only `$CACHE_DIR` and fixed Deckify data/settings paths.
- Added orphaned Deckify `librespot` cleanup (`pgrep -f` + `sudo pkill -TERM -f` with wait/KILL fallback) before removing files.
- Extended `tests/unit/test_uninstall.py` with fake-HOME cases for missing/wrong marker, symlink marker, `..` in `HOME`, and orphaned `librespot` process cleanup (11 tests + 6 subtests).

### Task 3: `deploy.sh` restgaps (`7e65028`)
- Parametrized `DECK_DIR` default to `/home/${DECK_USER}` and added `Q_DECK_USER=$(printf '%q' "$DECK_USER")`.
- Replaced hardcoded `chown -R deck:deck` and `WARN:` `chown deck:deck` text with `${Q_DECK_USER}:${Q_DECK_USER}` and `${Q_PLUGIN_DIR}`.
- Removed example LAN IP `192.168.1.50` from the usage comment (replaced with `user@steamdeck.local`).
- Guarded `.vscode/settings.json` `grep`/`sed` pipelines with `|| true` so partial configs do not crash under `set -euo pipefail`.
- Added `tests/unit/test_deploy_script.py` covering parametrization, CLI overrides, partial `.vscode/settings.json`, injection rejection (13 subtests), and static checks against `192.168`/`deck:deck` (5 tests + 13 subtests).

## Verification Results

- `python3 -m pytest tests/unit/test_install_script.py -q && sh -n install.sh && bash -n install.sh` — **PASS** (7 passed, 11 subtests)
- `python3 -m pytest tests/unit/test_uninstall.py -q && sh -n uninstall.sh && bash -n uninstall.sh` — **PASS** (11 passed, 6 subtests)
- `python3 -m pytest tests/unit/test_deploy_script.py -q && bash -n deploy.sh && ! grep -q '192.168' deploy.sh && ! grep -q 'deck:deck' deploy.sh` — **PASS** (5 passed, 13 subtests)
- `bash scripts/steam-machine-test.sh --verify-only` (best-effort offline read-only preflight) — **PASS** (`Target=deck@steamdeck.local (port 22), bundle=scripts/steam-cdp-verify.mjs, gitignore=ok`)
- Note: `install.sh` and `uninstall.sh` were intentionally tested fake-HOME-only (no live run against real HOME or Steam Machine). `shellcheck` is not installed in this environment; the blocking ShellCheck gate belongs to Plan `50-15`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed stub `curl` pattern order in `tests/unit/test_install_script.py`**
- **Found during:** Task 1 test run
- **Issue:** In the fake `curl` script, `*/releases/*` matched download asset URLs before `*/Deckify.tar.gz` and `*/SHA256SUMS.txt`.
- **Fix:** Reordered the `case` arms so `*/Deckify.tar.gz` and `*/SHA256SUMS.txt` match before `*/releases/*`.
- **Files modified:** `tests/unit/test_install_script.py`
- **Commit:** `07c3903`

**2. [Rule 2 - Correctness] Guarded `.vscode/settings.json` `grep`/`sed` pipelines with `|| true` in `deploy.sh`**
- **Found during:** Task 3 implementation (documented in OPS-11 audit entry)
- **Issue:** Missing keys in `.vscode/settings.json` would exit non-zero under `set -euo pipefail`.
- **Fix:** Appended `|| true` to each key extraction pipeline in `deploy.sh` and added a regression test.
- **Files modified:** `deploy.sh`, `tests/unit/test_deploy_script.py`
- **Commit:** `7e65028`

## Threat Register Coverage

| Threat ID | Status | Evidence |
|-----------|--------|----------|
| T-50-29 | Mitigated | `install.sh` SHA-256 verification + `tar -tzf` path check + `tar -tvzf` link/special rejection + staging `find` re-check; verified by `test_install_script.py`. |
| T-50-30 | Mitigated | `uninstall.sh` `HOME` traversal check + non-symlink `plugin.json` marker check before `rm -rf` + orphaned `librespot` stop; verified by `test_uninstall.py`. |
| T-50-31 | Mitigated | `deploy.sh` strict input regex validation + `%q` quoting + `--` separators + parametrized `DECK_USER`/`DECK_DIR`; verified by `test_deploy_script.py`. |

## Self-Check: PASSED

- Created files exist: `tests/unit/test_install_script.py`, `tests/unit/test_deploy_script.py`
- Modified files exist: `install.sh`, `uninstall.sh`, `deploy.sh`, `tests/unit/test_uninstall.py`
- Commits present in HEAD history: `07c3903`, `d283664`, `7e65028`
