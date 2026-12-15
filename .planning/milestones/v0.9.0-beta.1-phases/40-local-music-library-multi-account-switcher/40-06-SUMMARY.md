---
phase: 40-local-music-library-multi-account-switcher
plan: 06
subsystem: cdp-verification-and-quality-gate
tags: [cdp, verification, coverage, local-music, multi-account, steam-linking, read-only]
requires:
  - 40-05
provides:
  - Isolated, non-destructive Phase 40 CDP verification module (scripts/cdp-tests/20-phase40-local-multi.mjs)
  - Regenerated canonical CDP bundle (scripts/steam-cdp-verify.mjs) with 13/13 suites
  - rpcClient.ts Phase 40 wrapper coverage restoring 95%+ frontend coverage threshold without relaxing gates
affects:
  - scripts/cdp-tests/20-phase40-local-multi.mjs
  - scripts/steam-cdp-verify.mjs
  - src/core/rpcClient.test.ts
key-decisions:
  - "Kept 20-phase40-local-multi.mjs strictly read-only for real user tokens/profiles (never clicks Remove/Switch/Add/Re-auth) and isolated optional dummy MP3/FLAC fixtures in /tmp/deckify-phase40-cdp with guaranteed cleanup inside finally."
  - "Added unit test coverage for all 15 Phase 40 RPC wrappers in src/core/rpcClient.test.ts instead of relaxing the 95% Vitest coverage threshold."
  - "Did not deploy to or mutate the live Steam Machine and did not modify .planning/STATE.md or .planning/ROADMAP.md."
metrics:
  tasks: 1
  files: 3
  completed_date: "2026-12-13"
status: complete
plan_head_before: f4dbcb065b866143b5d38fdb2c81ca9499202020
actuals:
  tasks: 1
  commits: 1
requirements_completed:
  - LOCAL-01
  - MULTI-01
---

# Phase 40 Plan 06: CDP Verification Module & Full Quality Gate Summary

Created the isolated, strictly non-destructive Phase 40 live Steam Machine CDP verification module (`scripts/cdp-tests/20-phase40-local-multi.mjs`), regenerated `scripts/steam-cdp-verify.mjs` (`13/13` suites), restored the 95% frontend coverage threshold by adding unit tests for all 15 Phase 40 `rpcClient.ts` wrappers, and ran the full Phase 40 verification gate.

## Commits

- `84fa915` — `test(40-06): add Phase 40 CDP verification module and rpcClient wrapper coverage`

## What Was Built

1. **`scripts/cdp-tests/20-phase40-local-multi.mjs`** (`LOCAL-01`, `MULTI-01`, `D-27`, `D-28`):
   - Follows the exact modular export contract (`export const name = "20-phase40-local-multi"; export async function run(ctx)`).
   - **Local Music UI checks (`LOCAL-01`)**: opens the `"Local"` sidebar tab, asserts `[data-testid="local-filter-all"]`, `albums`, `artists`, `folders` exist, `flow-children="row"` count is strictly `0`, `[data-testid="local-search-input"]` has no `autofocus` and is not focused on entry, zero raw `https://i.scdn.co/` or `file://` image URLs, and clean empty-state or populated track list rendering.
   - **Optional fixture cleanup**: supports external runner hooks (`globalThis.__DECKIFY_STAGE_PHASE40_FIXTURES__` / `__DECKIFY_CLEANUP_PHASE40_FIXTURES__`) targeting `/tmp/deckify-phase40-cdp` with guaranteed cleanup in `finally`.
   - **Read-only Multi-Account & Steam Linking checks (`MULTI-01`, `D-28`)**: navigates to `Settings > General`, asserts `[data-testid="accounts-card"]` and `[data-testid="local-music-folders-card"]` are mounted with zero forbidden image URLs and zero `flow-children="row"`; navigates to `System & Storage`, asserts `[data-testid="storage-dashboard-card"]` and conditional `[data-testid="storage-profile-breakdown"]` visibility (`tabular-nums` when 2+ profiles exist, hidden when `< 2`); checks QAM root read-only without clicking Remove, Switch, Re-auth, or Add Account.
2. **`scripts/steam-cdp-verify.mjs`**:
   - Regenerated via `node scripts/build-cdp-bundle.mjs` from `13/13` suites including `20-phase40-local-multi.mjs`.
3. **`src/core/rpcClient.test.ts`**:
   - Added 20 assertions covering all 15 Phase 40 `rpcClient` wrappers (`scanLocalMusic`, `getLocalLibrary`, `playLocalTrack`, `controlLocalPlayback`, `queueLocalTrackNext`, `refreshLocalTrackMetadata`, `addLocalMusicFolder`, `removeLocalMusicFolder`, `getProfiles`, `switchProfile`, `removeProfile`, `renameProfile`, `getSteamUsers`, `linkProfileToSteamUser`, `notifyActiveSteamUser`), including default and explicit optional argument variants.

## Deviations from Plan

### Auto-fixed Issues

1. **[Rule 2 - Coverage Gate] Added Phase 40 `rpcClient` wrapper tests to restore 95% threshold**:
   - **Found during:** Full verification gate (`vitest run --coverage`)
   - **Issue:** Initial coverage run failed global 95% threshold (`94.04%` stmts, `91.61%` funcs) because `src/core/rpcClient.ts` dropped to `86.66%` stmts / `87.96%` funcs on the newly added Phase 40 wrappers (lines 821-851, 859-877).
   - **Fix:** Added focused dispatch tests for all 15 Phase 40 wrappers in `src/core/rpcClient.test.ts` (never relaxing any threshold).
   - **Result:** All files rose to **95.15% Stmts / 86.18% Branch / 96.12% Funcs / 96.66% Lines** (`rpcClient.ts`: 95.15% Stmts, 98.49% Funcs, 95.12% Lines).
   - **Commit:** `84fa915`

## Verification Results

- `node scripts/build-cdp-bundle.mjs`: **PASS** (`Generated scripts/steam-cdp-verify.mjs from 13/13 suites`)
- `pnpm run typecheck`: **PASS** (0 errors)
- `pnpm run codegen:check`: **PASS** (`Contract check passed (0 drifted files).`)
- `pnpm run lint`: **PASS** (0 errors, 41 warnings)
- `pnpm exec vitest run --coverage`: **PASS** (`59 passed (59)`, `616 passed (616)` — 95.15% Stmts / 96.12% Funcs / 96.66% Lines)
- `pnpm run build`: **PASS** (`created dist in 12.4s`)
- `pnpm run check:bundle`: **PASS** (`dist/index.js is 1508770 bytes (1473.41 KB / 1.439 MB) <= 1572864 bytes (1.50 MB)`)
- `py -m ruff check py_modules main.py`: **PASS** (`All checks passed!`)
- `py -m mypy --platform linux py_modules/core py_modules/contracts`: **PASS** (`Success: no issues found in 25 source files`; note: without `--platform linux` on Windows host, mypy reports 4 pre-existing POSIX-only attribute errors in `decky_shim.py`, `supervisor.py`, and `resilience.py`)
- `py -m pytest -q`: **1175 passed, 15 skipped, 1 failed** (pre-existing out-of-scope failure: `tests/e2e/test_e2e_requirements.py::TestTier4RealWorldScenarios::test_ducking_settings_tab_card_ui`, which asserts `"Smooth Audio Ducking Engine"` is literally inside `SettingsTab.tsx` after Phase 39 moved it to `AudioDspCategory.tsx`).

## Pre-existing / Deferred Issues

- `tests/e2e/test_e2e_requirements.py::TestTier4RealWorldScenarios::test_ducking_settings_tab_card_ui` (pre-existing Phase 39 refactor staleness; not modified as out of scope for Phase 40).
- On Windows hosts, `py -m mypy` requires `--platform linux` for POSIX-only `pwd`/`os.getpgid`/`os.chown` calls in `py_modules/core/`.

## Self-Check: PASSED

- `scripts/cdp-tests/20-phase40-local-multi.mjs` exists and is included in `scripts/steam-cdp-verify.mjs`.
- Commit `84fa915` verified on branch `gsd/phase-40-local-music-library-multi-account-switcher`.
- `.planning/STATE.md` and `.planning/ROADMAP.md` were NOT modified (left for orchestrator).
