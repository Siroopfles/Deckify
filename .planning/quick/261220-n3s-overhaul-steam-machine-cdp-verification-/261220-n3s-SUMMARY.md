---
quick_id: 261220-n3s
slug: overhaul-steam-machine-cdp-verification-
date: 2026-12-20
status: complete
commits: []
---

# Quick Task 261220-n3s Summary: CDP Verification Suite Overhaul

## What Changed
- **`scripts/cdp-tests/_bootstrap.mjs`**:
  - Added `withTimeout()` wrapper and `pingTarget()` CDP liveness probe so no single CDP evaluation or target disconnect can hang the runner.
  - Added suite-attributed `console.error`, `console.warning`, `pageerror`, and `[Deckify RPC] Validation failed` / `RpcError` capture across `bpm`, `qam`, and `shared`.
  - Added `getPageSnapshot()` capturing scope, viewport, horizontal overflow, headings, buttons, inputs, image load/broken counts, `flow-children="row"`, leaked raw i18n keys, `NaN`/`undefined`/`[object Object]` leaks, and timestamps.
  - Added `checkAssertion()` and richer `ensurePlaybackStarted()` diagnostics (`attemptedTabs`, `deviceFound`, `initialTime`, `afterTime`, `reason`).
- **`scripts/build-cdp-bundle.mjs`**:
  - Added per-suite watchdog timeout (`suiteTimeoutMs`, default `30000ms`), global run budget (`runBudgetMs`, default `120000ms`), and pre-suite CDP liveness ping before each suite.
  - Added `PASS` / `FAIL` / `SKIP` status classification, per-suite duration, aggregated `allErrors` & `allWarnings`, `pageSnapshots`, and human-readable `formattedReport` while preserving all existing JSON keys.
- **`scripts/cdp-tests/01-qam.mjs`**:
  - Distinguished UI bugs (`FAIL`) from idle target state (`SKIP` when no playback is active) with explicit `checks[]` and QAM snapshot.
- **`scripts/cdp-tests/26-phase48-contracts-i18n.mjs`**:
  - Fixed `G-48-2`: opened `Settings -> General` (`settings-cat-general`) instead of `Appearance & HUD` and checked the real `[data-testid="ui-language-section"]` / `[data-testid="ui-language-dropdown"]` elements.
  - Captured structured snapshots on QAM, Home, Library, Search, Settings, General, and Appearance tabs.
- **`scripts/steam-cdp-verify.mjs`**:
  - Rebuilt full 19/19 suite bundle.

## Live Verification (`deck@192.168.178.208`, `--only 01,26`)
- `PASS 26-phase48-contracts-i18n (12.7s) [9/9]` — verified live `UI Language` under Settings -> General, `0` raw i18n keys, `0` leaks, `0` RPC validation warnings, `0` console errors, `0` page errors.
- Watchdog successfully interrupted hanging `01-qam` at `30.0s` (`WATCHDOG Error: TIMEOUT after 30000ms during suite:01-qam`), saved failure screenshot, continued cleanly to suite 26, and produced the full `formattedReport` with 7 page snapshots.
