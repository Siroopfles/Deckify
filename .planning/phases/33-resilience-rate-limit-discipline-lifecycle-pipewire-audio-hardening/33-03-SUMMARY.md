---
phase: 33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening
plan: 03
subsystem: resilience
tags: [rate-limiter, token-bucket, circuit-breaker, task-supervisor, rpc-safe, polling]
requires:
  - phase: 33-01
    provides: CircuitBreaker, @rpc_safe, redact_secrets, cleanup_stale_runtime_files, quarantine_corrupt_json
  - phase: 33-02
    provides: TaskSupervisor, terminate_process_tree
provides:
  - Priority-aware TokenBucketScheduler (PRIORITY_USER, PRIORITY_POLL, PRIORITY_BACKGROUND) in py_modules/integrations/spotify/client.py
  - spotify_api and lrclib CircuitBreaker integration in outgoing HTTP requests
  - Open-breaker / Retry-After polling pause with preserved track metadata and StatusResponse.device_name
  - TaskSupervisor lifecycle in main.py _main/_unload, startup self-heal, periodic watchdog, and @rpc_safe on all public Plugin RPCs
affects: [playback-polling, spotify-client, plugin-lifecycle, rpc-envelope]
tech-stack:
  added: []
  patterns: [priority-token-bucket-heapq, circuit-breaker-polling-pause, task-group-supervision, rpc-safe-decorator]
key-files:
  created:
    - tests/unit/test_rate_limiter_scheduler.py
  modified:
    - py_modules/integrations/spotify/client.py
    - py_modules/domains/playback/polling.py
    - py_modules/core/settings_rpc.py
    - main.py
    - tests/test_spotify.py
    - tests/test_plugin_lifecycle.py
key-decisions:
  - "TokenBucketScheduler reserves 3 burst tokens exclusively for PRIORITY_USER (capacity=15, refill=2.5/s, max_wait_s=0.5) using threading.Condition + heapq"
  - "Polling loop pauses Spotify Web API GET /me/player when spotify_api breaker is open and waits for remaining_cooldown_s() while --onevent push remains active"
  - "All 102+ public RPC methods on Plugin in main.py are decorated with @rpc_safe and _main/_unload supervise background tasks via TaskSupervisor"
requirements-completed: [RESIL-01, RESIL-02, RESIL-05]
status: complete
commits: 3
plan_head_before: c3073fcbfae662a6ad6b088b3544f6baff1af0f2
plan_head_after: 46bd96325c9da3e2a0a381ccf700af1c77d332ee
actuals:
  tokens: 15430
  tasks: 3
  commits: 3
duration: 10min
completed: 2026-12-04
---

# Phase 33 Plan 03: Priority Rate-Limit Scheduler, Polling Pause, & Lifecycle Supervision Summary

**Priority-aware `TokenBucketScheduler` (`RESIL-02`), `spotify_api`/`lrclib` `CircuitBreaker` wiring (`RESIL-01`), open-breaker polling pause + `StatusResponse.device_name`, and `main.py` `TaskSupervisor` + `@rpc_safe` lifecycle hardening (`RESIL-04`, `RESIL-05`).**

## Performance

- **Duration:** ~10 min
- **Completed:** 2026-12-04
- **Tasks:** 3
- **Files modified:** 7 (1 created, 6 modified)

## Accomplishments

1. **Priority-Aware `TokenBucketScheduler` & Circuit Breakers (`6af075f`)**
   - Replaced the flat `deque` sliding-window pacer in `py_modules/integrations/spotify/client.py` with `TokenBucketScheduler` (`capacity=15`, `refill_rate=2.5/s`, `reserved_user_tokens=3`, `max_wait_s=0.5` for `PRIORITY_USER`) backed by `threading.Condition` + `heapq`.
   - Added `_infer_request_priority` so playback control endpoints (`/me/player/play`, `/pause`, `/seek`, `/next`, `/previous`, `/volume`, `/repeat`, `/shuffle`, `PUT /me/player`) use `PRIORITY_USER=0`, `GET /me/player` uses `PRIORITY_POLL=1`, and lyrics/stats/covers/library use `PRIORITY_BACKGROUND=2`.
   - Wired `get_breaker("spotify_api")` into `_spotify_api_request` (honoring `Retry-After` via `open_for`) and `get_breaker("lrclib")` into `_http_lrclib_request`.

2. **Open-Breaker Polling Pause & `device_name` Surfacing (`09f8031`)**
   - Updated `_poll_playback` and `_poll_api_loop` in `py_modules/domains/playback/polling.py` to skip Spotify Web API `me/player` polls when `is_rate_limit_breaker_open()` is `True`, log once per open window, reflect `"reconnecting"` in `PlaybackStateMachine` without clearing `_track_meta`, and wait for `remaining_cooldown_s()`.
   - Updated `get_status` in `py_modules/core/settings_rpc.py` to populate `device_name` from `PlaybackStateMachine.snapshot()` (falling back to `_active_device["name"]`).

3. **`TaskSupervisor`, Startup Self-Heal, Watchdog, & `@rpc_safe` (`46bd963`)**
   - Instantiated and started `TaskSupervisor` in `main.py` `_main`, ran non-blocking startup self-heal (`cleanup_stale_runtime_files` and `quarantine_corrupt_json` on the bookmark file), and spawned `_periodic_cache_eviction` and `_periodic_watchdog` (45s liveness checks with `compute_watchdog_backoff`) plus `_monitor_process` and `_poll_api_loop` under `TaskSupervisor`.
   - Wired `await self._supervisor.shutdown(timeout=5.0)` into `_unload` for deterministic task and process-group teardown.
   - Decorated every public RPC method on `Plugin` in `main.py` (excluding `_main`, `_unload`, `_migration`, `_uninstall`, and `_`-prefixed helpers) with `@rpc_safe`.

## Task Commits

1. **Task 1:** `6af075f` — `feat(33-03): add TokenBucketScheduler and wire spotify_api/lrclib CircuitBreakers`
2. **Task 2:** `09f8031` — `feat(33-03): pause polling on open breaker and surface device_name in get_status`
3. **Task 3:** `46bd963` — `feat(33-03): wire TaskSupervisor, startup self-heal, watchdog, and @rpc_safe in main.py`

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Updated `py_modules/core/settings_rpc.py` for `StatusResponse.device_name`**
- **Found during:** Task 2
- **Issue:** `main.py:Plugin.get_status` delegates to `py_modules/core/settings_rpc.py:get_status`, which was not listed in `files_modified` in the plan.
- **Fix:** Added `device_name` extraction from `fsm_snap.get("device_name")` (with `_active_device` fallback) in `py_modules/core/settings_rpc.py`.
- **Commit:** `09f8031`

**2. [Rule 1 - Bug] Updated `tests/test_spotify.py` for `TokenBucketScheduler` and `sys.modules["main"]` preservation**
- **Found during:** Task 1
- **Issue:** `test_sliding_window_pacer_caps_burst` referenced removed `_RATE_WINDOW`/`_RATE_LOCK` attributes, and `with patch.dict("sys.modules", {"decky": ...})` stripped `main` from `sys.modules` after import, breaking `polling._m` lookups in `test_poll_playback_skips_when_breaker_open_or_cdp_idle`.
- **Fix:** Updated `test_sliding_window_pacer_caps_burst` to test `TokenBucketScheduler` pacing and switched `decky` mock setup to `sys.modules.setdefault`.
- **Commit:** `6af075f`

## Verification

- `py -m unittest tests/unit/test_rate_limiter_scheduler.py tests/test_spotify.py tests/test_plugin_lifecycle.py tests/unit/test_task_supervisor.py` — 35 tests passed (`OK`).
- Full pre-commit test suite on Task 3 commit (`46bd963`) — 916 tests passed (`OK`).

## Self-Check: PASSED

- All created/modified files exist on disk (`tests/unit/test_rate_limiter_scheduler.py`, `py_modules/integrations/spotify/client.py`, `py_modules/domains/playback/polling.py`, `py_modules/core/settings_rpc.py`, `main.py`, `tests/test_spotify.py`, `tests/test_plugin_lifecycle.py`).
- All 3 commits (`6af075f`, `09f8031`, `46bd963`) are ancestors of `HEAD`.
