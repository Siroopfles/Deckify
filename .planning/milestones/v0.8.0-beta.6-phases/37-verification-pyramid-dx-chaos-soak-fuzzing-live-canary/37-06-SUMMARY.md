---
phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
plan: 06
subsystem: testing
tags: [vcrpy, msw, offline-testing, token-scrubbing, pre-commit]
requires:
  - phase: 37-01
    provides: Modular test pyramid layout (tests/unit, tests/contract, tests/integration)
provides:
  - Shared vcrpy helper (deckify_vcr) with strict record_mode="none" and OAuth token scrubbing
  - Shared MSW Node server (createVcrServer) with onUnhandledFrame/onUnhandledRequest="error"
  - Sanitized YAML cassettes for Spotify Web API and LRCLIB
  - Offline Python + Vitest VCR integration suites
  - Fast unit + contract pre-commit hook wiring
affects: [tests/integration, src/test, .husky/pre-commit]
tech-stack:
  added: [msw/node, vcrpy (optional local fallback)]
  patterns: [offline-vcr-replay, recursive-token-scrubbing, unit-contract-pre-commit]
key-files:
  created:
    - tests/fixtures/vcr/__init__.py
    - tests/fixtures/vcr/python/spotify_playback_state.yaml
    - tests/fixtures/vcr/python/lrclib_synced_lyrics.yaml
    - src/test/mswServer.ts
    - src/test/msw-node.d.ts
    - src/test/vcr.test.ts
    - tests/integration/test_vcr_spotify.py
    - tests/integration/test_vcr_lrclib.py
  modified:
    - .husky/pre-commit
decisions:
  - Added src/test/msw-node.d.ts so TypeScript with moduleResolution=node resolves msw/node without altering tsconfig.json
  - Passed both onUnhandledFrame="error" (msw@3.0.9) and onUnhandledRequest="error" in createVcrServer().listen()
  - Guarded vcrpy HTTP replay tests with @unittest.skipUnless(HAS_VCR) so unittest discovery passes when vcrpy is absent locally
metrics:
  duration: 8m 39s
  completed: 2026-12-07
status: complete
commits: 3
plan_head_before: 587beb578b39b9ba864ad680f20b2819eeb566ba
plan_head_after: f206f47e38b34696e52d9afc6aab6f07cea398e0
actuals:
  tokens: 4803
  tasks: 3
  commits: 3
requirements-completed: [TEST-04]
---

# Phase 37 Plan 06: Offline VCR Cassettes & Pre-Commit Wiring Summary

**Deterministic offline `vcrpy` (`record_mode="none"`) and `msw/node` (`onUnhandledFrame`/`onUnhandledRequest: "error"`) integration suites with automatic OAuth token scrubbing, plus fast `unit` + `contract` pre-commit wiring.**

## Performance

- **Duration:** 8m 39s
- **Started:** 2026-12-07T15:21:45Z
- **Completed:** 2026-12-07T15:30:24Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- Created `tests/fixtures/vcr/__init__.py` with `deckify_vcr` (`record_mode="none"`, `filter_headers`, `filter_post_data_parameters`, and recursive `_scrub_response` for `access_token`, `refresh_token`, `client_secret`, and `Authorization`).
- Created `src/test/mswServer.ts` with `defaultHandlers` for Spotify Web API, Spotify OAuth token endpoint, LRCLIB, and Steam CDP `/json`, plus `scrubTokenPayload` and `createVcrServer()`.
- Created sanitized YAML cassettes (`spotify_playback_state.yaml`, `lrclib_synced_lyrics.yaml`) and offline integration suites (`tests/integration/test_vcr_spotify.py`, `tests/integration/test_vcr_lrclib.py`, `src/test/vcr.test.ts`).
- Wired `.husky/pre-commit` to run fast `tests/unit` + `tests/contract` layers by default (with `unittest` fallback when `pytest` is absent).

## Task Commits

1. **Task 1: Create offline vcrpy and msw/node scaffolding with strict token scrubbing** - `97c4aa8` (feat)
2. **Task 2: Add sanitized VCR cassettes and offline Python + Vitest integration tests** - `5ef182d` (test)
3. **Task 3: Wire .husky/pre-commit to fast unit + contract layers** - `f206f47` (chore)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added `src/test/msw-node.d.ts` ambient declaration for `msw/node`**
- **Found during:** Task 1 (`tsc --noEmit`)
- **Issue:** `tsconfig.json` uses `"moduleResolution": "node"`, which does not resolve package `exports` subpaths like `"msw/node"`.
- **Fix:** Added `src/test/msw-node.d.ts` declaring `SetupServer` and `setupServer` for `"msw/node"`, and updated `mswServer.ts` to use `SetupServer` (MSW v3 type name).
- **Files modified:** `src/test/msw-node.d.ts`, `src/test/mswServer.ts`
- **Commit:** `97c4aa8`, `5ef182d`

**2. [Rule 1 - Bug] Added `onUnhandledFrame: "error"` for `msw@3.0.9` runtime enforcement**
- **Found during:** Task 2 (`pnpm test -- src/test/vcr.test.ts`)
- **Issue:** `msw@3.0.9` renamed the `server.listen()` option from `onUnhandledRequest` to `onUnhandledFrame`, causing unrecorded `fetch()` calls to log a warning and hit the network instead of throwing.
- **Fix:** Passed both `onUnhandledFrame: "error"` and `onUnhandledRequest: "error"` in `createVcrServer().listen()`.
- **Files modified:** `src/test/mswServer.ts`, `src/test/msw-node.d.ts`
- **Commit:** `5ef182d`

## Verification & Local Environment Note

- `pnpm test -- src/test/vcr.test.ts`: 6/6 tests passed (including `onUnhandledFrame="error"` rejecting unrecorded requests).
- `pnpm run typecheck` and `pnpm exec eslint src/test/mswServer.ts src/test/vcr.test.ts`: exited 0.
- `python3 -m unittest tests/integration/test_vcr_spotify.py tests/integration/test_vcr_lrclib.py -v`: 4/4 cassette/scrubber tests passed; 4 `vcrpy` HTTP replay tests were skipped locally because `vcrpy` is not installed in the Termux Python environment (enabled in CI).
- `bash -n .husky/pre-commit`: exited 0.

## Self-Check: PASSED
