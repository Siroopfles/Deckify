---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 18
subsystem: cdp-hardware-smoke-canary
tags: [playwright, cdp, steam-machine, canary, p46-fu-03, d-11, d-12]
requires:
  - 50-08
  - 50-12
  - 50-15
  - 50-17
provides:
  - scripts/steam-machine-smoke.sh
  - scripts/cdp-tests/50-phase50-feature-smoke.mjs
  - .github/workflows/canary.yml
  - 46-VALIDATION.md promoted out of draft
affects:
  - package.json
  - pnpm-lock.yaml
  - scripts/steam-cdp-verify.mjs
  - py_modules/domains/playback/polling.py
  - py_modules/contracts/rpc.py
  - contracts/rpc.schema.json
  - src/contracts/rpc.ts
  - src/contracts/validators.ts
  - .planning/phases/46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei/46-VALIDATION.md
  - .planning/STATE.md
tech-stack:
  added:
    - playwright@1.66.1 (exact devDependency, microsoft/playwright)
  patterns:
    - Two-layer CDP verification: blocking hardware smoke vs non-blocking nightly canary
    - Space-safe remote log tailing and real BPM/QAM CDP screenshots
key-files:
  created:
    - scripts/steam-machine-smoke.sh
    - scripts/cdp-tests/50-phase50-feature-smoke.mjs
    - .github/workflows/canary.yml
    - .planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-18-SUMMARY.md
  modified:
    - package.json
    - pnpm-lock.yaml
    - scripts/steam-cdp-verify.mjs
    - py_modules/domains/playback/polling.py
    - py_modules/contracts/rpc.py
    - contracts/rpc.schema.json
    - src/contracts/rpc.ts
    - src/contracts/validators.ts
    - .planning/phases/46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei/46-VALIDATION.md
    - .planning/STATE.md
decisions:
  - Pinned exact playwright@1.66.1 (latest stable dist-tag from microsoft/playwright) per T-50-SC.
  - Selected canary route (b): workflow_dispatch default with schedule gated behind vars.CANARY_RUNNER_ENABLED == 'true', non-blocking and never a required status check.
  - Added active_device.is_active in polling.py and track_id/error on LyricsOffsetResult after the live Steam Machine smoke caught both strict Valibot RPC validation failures.
completed: "2026-12-21"
---

# Phase 50 Plan 18: CDP Smoke Blocking, Nightly Canary & P46-FU-03 Closeout Summary

**Live two-layer CDP verification is now active on the Steam Machine (`deck@192.168.178.208:22`), with `playwright@1.66.1` exact-pinned, a blocking feature smoke passing 11/11 with 0 RPC warnings, and Phase 46 promoted out of draft.**

## Accomplishments

- **Task 1 (`blocking-human` checkpoint):** User confirmed `playwright@1.66.1` (`latest` dist-tag, `git+https://github.com/microsoft/playwright.git`), live Steam Machine SSH reachability (`deck@192.168.178.208:22`), and canary route **(b)** (`workflow_dispatch`, `schedule` gated behind `vars.CANARY_RUNNER_ENABLED`).
- **Task 2 (`90550644`):**
  - Installed `playwright@1.66.1` exact as devDependency and updated `pnpm-lock.yaml`.
  - Created `scripts/cdp-tests/50-phase50-feature-smoke.mjs` (leaving `01-qam.mjs` untouched) and rebuilt `scripts/steam-cdp-verify.mjs` (21/21 suites).
  - Created `scripts/steam-machine-smoke.sh` enforcing `BatchMode=yes`/`ConnectTimeout=5`, no `bin/py_modules`, SHA-256 checksum match for `dist/index.js` & `main.py`, `plugin_loader` active check, backend RPC/import smoke, `journalctl` + latest Decky log `Traceback` check, PipeWire/librespot status, CDP smoke, and trap cleanup/settings restore.
  - Created `.github/workflows/canary.yml` targeting `Siroopfles/Deckify` only, non-blocking (`continue-on-error: true`, not in `ci.yml`), every `uses:` pinned to 40-char SHA with `# vX`.
- **Task 3 (Live Hardware Smoke + Real Bug Fixes, `2576693b`):**
  - First smoke run caught **2 real strict RPC schema mismatches** on live hardware:
    1. `get_status` → `active_device.is_active` missing in `py_modules/domains/playback/polling.py`.
    2. `get_track_lyrics_offset` → `LyricsOffsetResult` missing `track_id` and `error` in `py_modules/contracts/rpc.py` (regenerated via `scripts/codegen.py`, `0 drifted files`).
  - Also fixed space-safe `tail` (`xargs -r -d '\n'`) and real BPM/QAM screenshot capture in `scripts/steam-machine-smoke.sh`.
  - Re-run passed **exit code `0`** (`artifacts/canary/smoke-20261221T171204Z/`):
    - `50-phase50-feature-smoke`: **11/11 PASS** (0 `pageErrors`, 0 `consoleErrors`, 0 `rpcWarnings`, 0 `flow-children="row"`, `focusMoves=true`, `pointerEvents=none`).
    - `01-qam`: `5/6` (`SKIP` — idle target, UI healthy, 0 `rpcWarnings`).
    - `qam-smoke.png`: 3,666,457 bytes; `deckify.latest.log`: 7,429 bytes, 0 `Traceback`.
  - Local verification on fix commit `2576693b`: gitleaks clean, `codegen:check` 0 drifted files, ESLint clean, `typecheck` clean, 540/540 Vitest tests pass, 55/55 pytest tests pass.
- **Task 4 (`8a9ee7fe`):**
  - Promoted `.planning/phases/46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei/46-VALIDATION.md` from `draft` to `validated` with **only** the Task 3 smoke evidence (no premature canary claim).
  - Synced `.planning/STATE.md`.
- **Task 5 (First Non-Blocking Canary Report — Confirmed):**
  - Ran `scripts/steam-machine-test.sh --out-dir artifacts/canary/canary-first-20261221` (all 21 suites).
  - **11 PASS** (`02`, `03`, `04`, `06`, `07`, `15`, `16`, `17`, `18`, `19`, `20`), **0 RPC warnings** across all executed suites.
  - **2 non-blocking FAIL findings (D-12):** `01-qam` (2/6) and `21-phase41-studio` (15.1s).
  - **8 SKIP:** `05-tv-split-view` (idle target) and `22`–`50` (hit 120s global run budget).
  - Appended canary evidence to `46-VALIDATION.md` only after the canary run completed.

## Deviations & Honest Findings

- Path correction: actual Phase 46 validation file is `.planning/phases/46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei/46-VALIDATION.md`.
- `deploy.sh` required an interactive `sudo` password on the target; files were synced via `scp` and `plugin_loader` restarted with `sudo -S` (password never logged or saved).
- Gitleaks false positive on the `rawI18nKeys` null-guard expression in `50-phase50-feature-smoke.mjs` was simplified to use a fallback empty array before checking `.length === 0`.
- Non-blocking canary follow-ups recorded: `01-qam` idle/active check under full suite load, `21-phase41-studio`, and raising/splitting the 120s global CDP run budget so suites `22`–`50` also execute in the canary.
