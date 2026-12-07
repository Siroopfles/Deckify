---
phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
plan: 05
subsystem: verification
tags: [cdp, compatibility, canary, steamos, decky-loader, powershell, bash]
requires:
  - phase: 37-02
    provides: Unified verification pyramid and CDP/Playwright test conventions
provides:
  - Automated CDP selector-fallback and Steam/Decky compatibility checks (18-compat-selectors.mjs)
  - Rebuilt bundled CDP verifier (scripts/steam-cdp-verify.mjs)
  - Explicit SteamOS / Decky Loader / Handheld vs. Steam Machine / CDP compatibility matrix (docs/COMPATIBILITY.md)
  - Non-destructive live Steam Machine canary wrappers (scripts/steam-machine-test.sh and scripts/steam-machine-test.ps1)
affects: [release-gates, cdp-verification, steamos-compatibility]
tech-stack:
  added: []
  patterns: [snapshot-restore-canary, cdp-selector-fallback, preflight-verify-only]
key-files:
  created:
    - scripts/cdp-tests/18-compat-selectors.mjs
    - docs/COMPATIBILITY.md
    - scripts/steam-machine-test.sh
    - scripts/steam-machine-test.ps1
  modified:
    - scripts/steam-cdp-verify.mjs
    - .gitignore
key-decisions:
  - "Removed obsolete scripts/steam-machine-test.* ignore rule from .gitignore so the planned Bash and PowerShell canary wrappers are tracked in git."
  - "Implemented --verify-only / -VerifyOnly offline preflight mode in both canary wrappers to validate bundle readiness, .gitignore, and syntax without requiring a live Steam Machine SSH connection."
patterns-established:
  - "Canary wrappers snapshot remote settings.json before any changes and restore it unconditionally in trap EXIT / finally."
  - "CDP target discovery checks regex/substring fallbacks across QuickAccess_uid2/QuickAccess, Steam Big Picture Mode, and SharedJSContext."
metrics:
  duration: 2m
  completed: 2026-12-07
status: complete
commits: 3
plan_head_before: a583fa25c2e9f9290c6687e97561bf2638dd8e4c
plan_head_after: 6fe3eb5459a22f1d8165a1072e288ea874e3d7a7
actuals:
  tokens: 6322
  tasks: 3
  commits: 3
requirements-completed: [COMPAT-01, ENG-05]
---

# Phase 37 Plan 05: Compatibility Matrix, CDP Selector Resilience & Live Steam Machine Canary Summary

**Delivered the SteamOS/Decky/CDP compatibility matrix (`COMPAT-01`), automated CDP selector-resilience suite (`18-compat-selectors.mjs`), and snapshot-protected live Steam Machine canary wrappers (`ENG-05`) in Bash and PowerShell.**

## Performance

- **Duration:** 2 min
- **Started:** 2026-12-07T15:38:37Z
- **Completed:** 2026-12-07T15:40:49Z
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments

- Created `scripts/cdp-tests/18-compat-selectors.mjs` verifying Stable vs. Beta Steam Client CDP target discovery (`QuickAccess_uid2`/`QuickAccess`, `Steam Big Picture Mode`, `SharedJSContext`), QAM DOM & React `__reactProps$`/`__reactFiber$` fallback presence, zero `flow-children="row"` attributes in rendered Deckify QAM nodes, Base64-only `<img>` CSP compliance, and zero console/page errors; rebuilt `scripts/steam-cdp-verify.mjs` via `pnpm run cdp:bundle`.
- Documented the explicit compatibility matrix in `docs/COMPATIBILITY.md` covering SteamOS 3.5–3.7+, Decky Loader `v3.3.x` / `v4.0.0-pre*`, Handheld vs. Steam Machine form factors, Steam Client Stable vs. Beta CDP selectors, and Steam-update/Decky-breakage mitigations.
- Created `scripts/steam-machine-test.sh` and `scripts/steam-machine-test.ps1` with `BatchMode=yes` `ConnectTimeout=5` SSH, pre-run `settings.json` snapshot/restore in `trap EXIT` / `finally`, `plugin_loader` active healthcheck wait before opening the CDP tunnel, `artifacts/canary/<timestamp>/` log + screenshot capture, and `--verify-only` / `-VerifyOnly` offline preflight checks.

## Task Commits

Each task was committed atomically:

1. **Task 1: Create scripts/cdp-tests/18-compat-selectors.mjs and rebuild steam-cdp-verify.mjs** - `3e977e6` (`test(37-05): add 18-compat-selectors CDP suite and rebuild bundle`)
2. **Task 2: Document explicit compatibility matrix in docs/COMPATIBILITY.md** - `7f9863d` (`docs(37-05): add SteamOS/Decky/CDP compatibility matrix`)
3. **Task 3: Create non-destructive live Steam Machine canary scripts (steam-machine-test.sh and .ps1)** - `6fe3eb5` (`chore(37-05): add non-destructive live Steam Machine canary wrappers`)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Removed obsolete `scripts/steam-machine-test.*` rule from `.gitignore`**
- **Found during:** Task 3 (`git add scripts/steam-machine-test.sh scripts/steam-machine-test.ps1`)
- **Issue:** `.gitignore` contained `scripts/steam-machine-test.*` (line 51), preventing the planned canary scripts from being staged and committed.
- **Fix:** Removed `scripts/steam-machine-test.*` from `.gitignore` and committed the updated `.gitignore` alongside the canary scripts.
- **Files modified:** `.gitignore`
- **Commit:** `6fe3eb5`

## Threat Surface Scan

No new unmitigated threat surface introduced beyond the plan's threat model (`T-37-11`, `T-37-12`). `artifacts/` remains gitignored in `.gitignore`, and both canary wrappers enforce `BatchMode=yes` `ConnectTimeout=5` SSH and `settings.json` snapshot restoration in `trap EXIT` / `finally`.

## Self-Check: PASSED

- Verified `scripts/cdp-tests/18-compat-selectors.mjs`, `scripts/steam-cdp-verify.mjs`, `docs/COMPATIBILITY.md`, `scripts/steam-machine-test.sh`, and `scripts/steam-machine-test.ps1` exist on disk.
- Verified commits `3e977e6`, `7f9863d`, and `6fe3eb5` are ancestors of `HEAD`.
- Verified `pnpm run cdp:bundle`, `bash -n scripts/steam-machine-test.sh`, and `bash scripts/steam-machine-test.sh --verify-only` all exited 0.
