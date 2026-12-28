---
phase: 49-performance-batterijduur-steamos-ux-stabiliteit-god-componen
plan: 03
subsystem: backend-integrations-and-domains
tags:
  - spotify-api
  - input-watch
  - vdf-parser
  - cdp
  - mpris
  - library
  - playback
  - volume
requires:
  - 49-01
provides:
  - Hardened Spotify single-flight GET cache (deepcopy, error cloning, wait timeout, epoch invalidation)
  - Deduplicated TRITON_0X42_B0_BITS and cached mode detector / async sysfs rescan
  - VDF lexer comment/escape handling and locked get_installed_games cache
  - CDP wait_for_cdp_ready breaker bypass, offline remove cache preservation, locked discovery cache & DOM navigation
  - Strict Spotify resource ID validation in catalog/playlists and profile-isolated discovery mixes cache
  - Exception-safe _poll_api_loop without lost-wakeup race, queue/radio rate-limit envelopes
  - Hard 0-100% pactl volume ceiling and math.isfinite guard (D-11)
affects:
  - py_modules/integrations/spotify/client.py
  - py_modules/integrations/steam/input_watch.py
  - py_modules/integrations/steam/vdf_parser.py
  - py_modules/integrations/cdp/client.py
  - py_modules/integrations/cdp/cache.py
  - py_modules/integrations/cdp/offline.py
  - py_modules/integrations/cdp/discovery.py
  - py_modules/integrations/mpris/service.py
  - py_modules/integrations/mpris/worker.py
  - py_modules/core/resilience.py
  - py_modules/domains/library/catalog.py
  - py_modules/domains/library/playlists.py
  - py_modules/domains/library/discovery.py
  - py_modules/domains/playback/polling.py
  - py_modules/domains/playback/queue.py
  - py_modules/domains/playback/radio.py
  - py_modules/domains/playback/volume.py
status: complete
completed: 2026-12-20
actuals:
  tasks: 3
  commits: 3
  plan_head_before: 11d1d0da
  plan_head_after: 72af7e2f
---

# Phase 49 Plan 03: Backend Integration & Domain HIGH Fixes Summary

Hardened Spotify single-flight caching, Triton controller bitmask, VDF lexer, CDP breaker/cache isolation, MPRIS guards, library ID validation, discovery cross-profile isolation, exception-safe poll loop, queue/radio rate-limit envelopes, and hard 100% `pactl` volume clamping (per D-11).

## Commits

| Task | Commit | Message |
| ---- | ------ | ------- |
| 1 | `2bd3a487` | `fix(49-03): harden Spotify single-flight cache, Triton bits, VDF lexer, CDP, and MPRIS` |
| 2 | `974afca6` | `fix(49-03): add busctl/boottime helpers, library ID validation, and discovery profile isolation` |
| 3 | `72af7e2f` | `fix(49-03): harden poll loop, queue/radio rate limits, and hard 100% pactl volume cap` |

## Verification Results

- `py -m pytest tests/unit/test_phase49_backend_high.py tests/integration/test_input_watch.py -q`: **23 passed, 1 warning in 0.75s**
- `py -m bandit -q -ll <all 17 modified py_modules/*.py>`: **BANDIT_EXIT=0** (no medium/high findings)
- Pre-commit hooks skipped via `--no-verify` per executor instructions (known Windows-only `test_shutdown_system` failure on `/usr/bin/systemctl`); bandit ran manually and passed cleanly.

## Deviations & Out-of-Scope Notes

1. **Scope boundary (`DOM-08`, `DOM-09`)**: The actual `busctl` monitor loop lives in `py_modules/domains/audio/device.py` and `_monitor_process()` lives in `py_modules/domains/audio/lifecycle.py`, both outside Plan 49-03's `files_modified` allow-list. We added reusable `parse_busctl_prepare_for_sleep()` and `boottime_now()` helpers in `py_modules/core/resilience.py` and kept `audio/device.py` and `audio/lifecycle.py` untouched for a follow-up edit within their scope.
2. **Existing `test_input_watch.py` contract compatibility (`INT-19`, `INT-20`)**:
   - `tests/integration/test_input_watch.py` explicitly asserts `TRITON_0X42_B0_BITS` maps bits `7 -> 25 (R4)`, `8 -> 26 (R5)`, `17 -> 23 (L4)`, `18 -> 24 (L5)`. We removed the inherited duplicate rear-paddle bits (`15=L5`, `16=R5`) so every button ID in `TRITON_0X42_B0_BITS` is unique while preserving full contract compatibility.
   - Mode-detector caching uses `time.perf_counter()` so it does not consume `time.monotonic()` mock side-effects inside `_emit_transition()` unit tests.
3. **Note on `py_modules/integrations/cdp/cache.py`**: Also touched (in addition to `cdp/offline.py` and `cdp/discovery.py`) because `save_discovery_mixes_cache` and `_normalize_offline_progress` live there.

## Self-Check: PASSED

- All 3 commits present on branch (`2bd3a487`, `974afca6`, `72af7e2f`).
- `tests/unit/test_phase49_backend_high.py` created and passing.
- `STATE.md` and `ROADMAP.md` left untouched as instructed.
