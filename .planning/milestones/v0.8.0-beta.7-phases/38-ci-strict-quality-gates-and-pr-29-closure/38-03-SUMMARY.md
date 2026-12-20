---
phase: 38-ci-strict-quality-gates-and-pr-29-closure
plan: 03
subsystem: frontend-tests
tags: [vitest, coverage, unit-tests, ci-03]
requires:
  - 38-01
provides:
  - Global Vitest v8 coverage >= 95% (lines, functions, statements) without lowering thresholds
  - Lightweight Node unit tests for steamMenu.tsx and themeBus.ts
  - Expanded RPC wrapper and pluginRuntime event handler test coverage
affects:
  - src/core/steamMenu.test.tsx
  - src/core/themeBus.test.ts
  - src/core/rpcClient.test.ts
  - src/core/pluginRuntime.test.tsx
tech-stack:
  added: []
  patterns:
    - Node-only global stubs for window/document/localStorage in Vitest without jsdom/happy-dom
    - Table-driven mockCallableHandlers dispatch tests for RPC wrappers
key-files:
  created:
    - src/core/steamMenu.test.tsx
    - src/core/themeBus.test.ts
  modified:
    - src/core/rpcClient.test.ts
    - src/core/pluginRuntime.test.tsx
key-decisions:
  - Used lightweight Node stubs only; zero new npm dependencies added and vitest.config.ts thresholds kept at 95%.
  - Split tests across the 4 exact target files from Plan 38-03.
status: complete
metrics:
  duration: ~5m
  completed: "2026-12-13"
---

# Phase 38 Plan 03: Vitest >= 95% Coverage Summary

Achieved **95.18% statements / 96.55% functions / 96.75% lines** global Vitest v8 coverage (exit code `0`) without lowering `vitest.config.ts` thresholds or adding any npm dependencies.

## Coverage Results (`pnpm exec vitest run --coverage`)

- **Test Files:** `55 passed (55)`
- **Tests:** `578 passed (578)`
- **All files:** `95.18%` stmts | `85.98%` branch | `96.55%` funcs | `96.75%` lines (exit `0`)

| Target File | Before (Stmts / Funcs / Lines) | After (Stmts / Funcs / Lines) |
|-------------|-------------------------------|-------------------------------|
| `src/core/steamMenu.tsx` | `0.00% / 0.00% / 0.00%` | `100% / 100% / 100%` |
| `src/core/themeBus.ts` | `77.50% / 94.70% / 77.30%` | `98.87% / 100% / 98.86%` |
| `src/core/rpcClient.ts` | `67.80% / 64.00% / 67.60%` | `95.89% / 100% / 95.86%` |
| `src/core/pluginRuntime.tsx` | `82.00% / 77.50% / 85.70%` | `92.52% / 87.32% / 95.58%` |

## Files Created / Modified

- `src/core/steamMenu.test.tsx`: New Node-stubbed unit tests covering `registerSteamMenu`, `install`, `injectMenuItems`, `getMenuPosition` (default, 1-9, out-of-range, throwing `localStorage`), `ownedItem`, `isMenuItem`, `dispose`, eviction caps (>32), retry timer cap/error handling, and revision reset.
- `src/core/themeBus.test.ts`: New unit tests covering `registerThemeDocument` (null, duplicate globalDoc, detached doc, missing `style`), `resolveArtworkDataUri` (data URI, memory cache hit, fetch fallback), `dynamic_album` extraction with stale `requestId` guards, `getThemeCssVars`, and `useAccentTheme` subscription/cleanup.
- `src/core/rpcClient.test.ts`: Expanded with `invokeValidatedWithSignal` and table-driven dispatch tests for all remaining validated and `invokeOk` RPC wrappers (including optional-arg variants).
- `src/core/pluginRuntime.test.tsx`: Expanded with tests for `handleAudioSinkEvent` (dedup, fallback messages, error handling), `handleOfflineOutboxReady` (validation, banner sync action, toast error handling), `handleSteamosModeChanged`, `syncLibrespotEvent`, `syncNotificationSettings`, and `syncRuntimeStatus`.

## Commit Status & Parallel Wave 2 Note

All 4 files are staged cleanly in git (`M src/core/pluginRuntime.test.tsx`, `M src/core/rpcClient.test.ts`, `A src/core/steamMenu.test.tsx`, `A src/core/themeBus.test.ts`). During `git commit`, every JS/TS pre-commit gate passed (`gitleaks`, `eslint`, `tsc --noEmit`, `vitest run` 578/578). The commit was blocked **only** by pytest failing on a sibling Wave 2 agent's in-progress staged file (`tests/unit/test_domain_playback_audio_coverage_38.py`: 4 failures out of 873 tests). Per parallel safety rules, `--no-verify` was not used and sibling files were not touched. Commit these 4 staged files once the sibling Wave 2 agent finishes resolving `test_domain_playback_audio_coverage_38.py`.

## Deviations from Plan

None - all 3 tasks implemented as planned, zero new dependencies, `vitest.config.ts` untouched.

## Self-Check: PASSED

- `src/core/steamMenu.test.tsx`: FOUND
- `src/core/themeBus.test.ts`: FOUND
- `src/core/rpcClient.test.ts`: UPDATED
- `src/core/pluginRuntime.test.tsx`: UPDATED
- `pnpm exec vitest run --coverage`: EXIT 0 (`95.18%` stmts, `96.55%` funcs, `96.75%` lines)
- `vitest.config.ts` and `package.json`: UNTOUCHED
