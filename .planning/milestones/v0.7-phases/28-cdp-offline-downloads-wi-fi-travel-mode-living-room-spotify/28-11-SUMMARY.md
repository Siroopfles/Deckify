---
phase: 28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify
plan: 11
subsystem: cdp-bridge
tags: [cdp, offline-downloads, spotify-jam, social-connect, python, unittest]
status: complete
requires:
  - phase: 28-01
    provides: Offline downloads cache and OfflineAPI CDP integration
  - phase: 28-02
    provides: JamQrModal and SocialConnectAPI CDP Jam integration
provides:
  - OfflineAPI.getDownloads() state preservation and getAvailabilitySync() enrichment in cdp_get_offline_status()
  - SocialConnectAPI short-link and currentSession extraction in _EXTRACT_JAM_JOIN_URL_JS, cdp_start_spotify_jam(), and cdp_get_jam_status()
  - Unit tests covering live Desktop Client OfflineAPI and SocialConnectAPI schemas in tests/test_offline_downloads.py
affects: [28-UAT, offline-downloads, spotify-jam]
tech-stack:
  added: []
  patterns:
    - Preserve cached offline_state/progress when live OfflineAPI.getDownloads() omits explicit state/progress fields
    - Shared resolveSocialJoinUrl/fetchCurrentJamSession JS helpers in _EXTRACT_JAM_JOIN_URL_JS
key-files:
  created: []
  modified:
    - py_modules/cdp_bridge.py
    - tests/test_offline_downloads.py
decisions:
  - Preserve prev offline_state/progress in offline_downloads.json when OfflineAPI.getDownloads() omits state/progress and enrich via OfflineAPI.getAvailabilitySync()/getAvailability()
  - Centralize resolveSocialJoinUrl and fetchCurrentJamSession in _EXTRACT_JAM_JOIN_URL_JS so both cdp_start_spotify_jam and cdp_get_jam_status probe joinSessionShortLinkQR, joinSessionShortLink, joinSessionUri, getShortInviteLink, getCachedShortInviteLink, getShortInviteLinks, fetchCurrentSession, and currentSession
metrics:
  duration: ~4m
  completed: 2026-11-28
actuals:
  tokens: 4173
  tasks: 2
  commits: 1
plan_head_before: 7ee2303fdb463bbcb59ca63a07e32da5956828f3
plan_head_after: 956c83cb4c151fc3de94c7122b2acaa9d138f784
---

# Phase 28 Plan 11: Live CDP Offline Status & Jam Short-Link Extraction Summary

**Fixed `cdp_get_offline_status()` cache overwriting and added live `SocialConnectAPI` short-link/session extraction in `py_modules/cdp_bridge.py` with unit tests in `tests/test_offline_downloads.py`.**

## Performance

- **Duration:** ~4m
- **Started:** 2026-11-28T22:53:41Z
- **Completed:** 2026-11-28T22:57:10Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments

- Updated `cdp_get_offline_status()` in `py_modules/cdp_bridge.py` to enrich `OfflineAPI.getDownloads()` items lacking explicit `offline_state`/`progress` via `OfflineAPI.getAvailabilitySync()` / `getAvailability()`, and to preserve cached `"downloading"` / `"downloaded"` entries (or infer `"downloaded"`/`100` for uncached `getDownloads()` items) instead of resetting them to `"not_downloaded"` / `0`.
- Expanded `_EXTRACT_JAM_JOIN_URL_JS`, `cdp_start_spotify_jam()`, and `cdp_get_jam_status()` in `py_modules/cdp_bridge.py` to extract `joinSessionShortLinkQR`, `joinSessionShortLink`, `shortLink`, `joinLink`, and `joinSessionUri` (top-level and nested `.session`/`.data`), probe `getShortInviteLink`, `getCachedShortInviteLink`, and `getShortInviteLinks`, and poll `fetchCurrentSession()` / `currentSession` while keeping `active: False` when `join_url` is absent.
- Added unit tests in `tests/test_offline_downloads.py` covering `OfflineAPI.getDownloads()` without explicit state/progress, `getAvailabilitySync` enrichment, and `SocialConnectAPI` short-link / `currentSession` probing.

## Task Commits

1. **Task 1: Fix cdp_get_offline_status() state preservation/availability and SocialConnectAPI Jam invite URL extraction** — `956c83c` (`fix(28-11): preserve offline status cache and extract live Jam short links`)
2. **Task 2: Run full Phase 28 backend and frontend verification suite** — Verified all checks green (`818` Python tests, `409` Vitest tests, ESLint `0` errors, `tsc --noEmit`, `rollup -c`).

## Files Created/Modified

- `py_modules/cdp_bridge.py` — Updated `cdp_get_offline_status()`, `_EXTRACT_JAM_JOIN_URL_JS`, `cdp_start_spotify_jam()`, and `cdp_get_jam_status()`.
- `tests/test_offline_downloads.py` — Added `test_cdp_get_offline_status_preserves_cache_and_checks_availability_when_fields_omitted` and `test_cdp_jam_probes_short_links_and_current_session_schemas`.

## Deviations from Plan

None - plan executed exactly as written.

## Verification

- `py -3 -m py_compile py_modules/cdp_bridge.py` + `py -3 -m unittest tests/test_offline_downloads.py tests/test_cdp_bridge.py -q`: 42 tests passed.
- `py -3 -m unittest discover -s tests -p "test_*.py" -q`: 818 tests passed.
- `pnpm test -- --run`: 30 test files, 409 tests passed.
- `pnpm run lint`: 0 errors (937 pre-existing warnings).
- `pnpm run typecheck`: exited 0.
- `pnpm run build`: `dist/` built cleanly in 7.7s.

## Self-Check: PASSED

- `py_modules/cdp_bridge.py` modified and committed at `956c83c`.
- `tests/test_offline_downloads.py` modified and committed at `956c83c`.
- Commit `956c83c` is an ancestor of `HEAD`.
