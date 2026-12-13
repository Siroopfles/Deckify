---
phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
plan: 02
subsystem: database
tags: [settings-v2, codegen, prefetch, battery, ssd-coalescing, cache-quota]

requires:
  - phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
    provides: "StorageService SQLite WAL schema v2 and SettingsV2 codegen pipeline"
provides:
  - "SettingsV2 fields cache_quota_mb (250-1024 MB, default 500, step 64), tv_layout_override, and desktop_chords_opt_in with regenerated contracts"
  - "read_battery_capacity_pct sysfs reader in eco.py and battery-aware N+1 / N+2 PrefetchCoordinator using PRIORITY_BACKGROUND"
  - "StorageService SSD write coalescing (COALESCE_FLUSH_INTERVAL_S=45s, pause/track_change/sleep/unload flushes), get_cache_usage, clear_all_cache, and dynamic cache_quota_mb eviction"
affects: [36-04, 36-05, 36-06, settings-ui, tv-layout, chords]

actuals:
  tasks: 3
  commits: 0

tech-stack:
  added: []
  patterns:
    - "In-memory dirty write-coalescing buffer flushed at 45s or on lifecycle hooks (pause, track_change, sleep, unload)"
    - "Safe cache file unlinking via resolve_safe_cache_path containment check (T-36-09)"
    - "Battery-aware prefetch depth (0 on <20% / Eco-on-battery / offline, 1 on battery >=20%, 2 on AC / Steam Machine) at PRIORITY_BACKGROUND"

key-files:
  created:
    - py_modules/domains/playback/prefetch.py
    - tests/unit/test_prefetch_battery.py
    - tests/unit/test_storage_coalescing.py
  modified:
    - py_modules/contracts/settings.py
    - contracts/settings.schema.json
    - src/contracts/settingsMeta.ts
    - src/contracts/validators.ts
    - src/contracts/rpc.ts
    - py_modules/features/eco.py
    - py_modules/core/storage.py
    - py_modules/features/stats.py

key-decisions:
  - "Added optional cache_root parameter to StorageService.__init__ (defaulting to CACHE_DIR + db parent) so T-36-09 safe-path containment works in both production and isolated temp-dir unit tests."
  - "Kept existing immediate touch_cache_entry / save_session_bookmark / set_queue_metadata methods intact while adding queue_coalesced_write / maybe_flush_coalesced / flush_all_coalesced so existing storage tests remain backward-compatible."

patterns-established:
  - "Prefetch Guard Pattern: Always check is_rate_limit_breaker_open() and compute_prefetch_depth() before acquiring TokenBucketScheduler(priority=PRIORITY_BACKGROUND)."

requirements-completed: [DATA-02, DATA-05]

coverage:
  - id: D1
    description: "SettingsV2 extended with cache_quota_mb (250-1024, step 64, default 500), tv_layout_override, and desktop_chords_opt_in via codegen"
    requirement: "DATA-05"
    verification:
      - kind: unit
        ref: "tests/unit/test_codegen_contracts.py"
        status: pass
    human_judgment: false
  - id: D2
    description: "Battery-aware N+1 / N+2 cover art and LRCLIB lyrics prefetching at PRIORITY_BACKGROUND, pausing below 20% battery or Eco Mode on battery"
    requirement: "DATA-02"
    verification:
      - kind: unit
        ref: "tests/unit/test_prefetch_battery.py"
        status: pass
    human_judgment: false
  - id: D3
    description: "SSD write coalescing (45s periodic + pause/track_change/sleep/unload immediate flush) and dynamic cache_quota_mb eviction + clear_all_cache"
    requirement: "DATA-05"
    verification:
      - kind: unit
        ref: "tests/unit/test_storage_coalescing.py"
        status: pass
    human_judgment: false

duration: 8min
completed: 2026-12-07
status: complete
---

# Phase 36 Plan 02: SettingsV2 Extensions, Battery-Aware Prefetching & SSD Write Coalescing Summary

**Extended `SettingsV2` via `codegen`, implemented battery-aware N+1/N+2 `PrefetchCoordinator` at `PRIORITY_BACKGROUND`, and added `StorageService` 45s write coalescing and dynamic `cache_quota_mb` eviction**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-07T07:13:18Z
- **Completed:** 2026-12-07T07:21:00Z
- **Tasks:** 3
- **Files modified:** 11 (3 created, 8 modified)

## Accomplishments
- Added `cache_quota_mb` (250–1024 MB, step 64, default 500), `tv_layout_override` (`auto` | `tv` | `handheld`), and `desktop_chords_opt_in` (`False`) to `py_modules/contracts/settings.py` and regenerated `contracts/settings.schema.json`, `src/contracts/settingsMeta.ts`, `src/contracts/validators.ts`, and `src/contracts/rpc.ts` (`pnpm run codegen:check` passes with 0 drifted files).
- Added `read_battery_capacity_pct` to `py_modules/features/eco.py` and created `py_modules/domains/playback/prefetch.py` with `compute_prefetch_depth` and `PrefetchCoordinator` enforcing `PRIORITY_BACKGROUND`, circuit-breaker checks, and N+0/N+1/N+2 depth rules.
- Implemented `queue_coalesced_write`, `maybe_flush_coalesced` (`COALESCE_FLUSH_INTERVAL_S = 45.0`), `flush_all_coalesced` (invoked on `pause`, `track_change`, `sleep`, and `StorageService.close()` `"unload"`), `get_cache_usage`, `clear_all_cache` (with `resolve_safe_cache_path` containment), and dynamic `cache_quota_mb` eviction in `py_modules/core/storage.py`, plus `StatsTracker.flush(reason=...)` alignment in `py_modules/features/stats.py`.

## Files Created/Modified
- `py_modules/contracts/settings.py` - Added `cache_quota_mb`, `tv_layout_override`, and `desktop_chords_opt_in` fields.
- `contracts/settings.schema.json`, `src/contracts/settingsMeta.ts`, `src/contracts/validators.ts`, `src/contracts/rpc.ts` - Regenerated via `pnpm run codegen`.
- `py_modules/features/eco.py` - Added `read_battery_capacity_pct` sysfs reader.
- `py_modules/domains/playback/prefetch.py` - Added `compute_prefetch_depth` and `PrefetchCoordinator`.
- `py_modules/core/storage.py` - Added write-coalescing buffer, `get_cache_usage`, `clear_all_cache`, safe cache path containment, and dynamic `cache_quota_mb` eviction.
- `py_modules/features/stats.py` - Updated `StatsTracker.flush(reason=...)` to coordinate lifecycle flushes with `StorageService`.
- `tests/unit/test_prefetch_battery.py` - Unit tests for sysfs battery capacity reading, depth boundaries, breaker skip, and `PRIORITY_BACKGROUND`.
- `tests/unit/test_storage_coalescing.py` - Unit tests for 45s write coalescing, immediate lifecycle flushes, `cache_quota_mb` eviction, and `clear_all_cache` path safety.

## Decisions Made
- Added optional `cache_root` to `StorageService.__init__` so T-36-09 path containment is strictly enforced in both production (`CACHE_DIR`) and isolated temporary test directories.
- Kept existing immediate `touch_cache_entry`, `save_session_bookmark`, and `set_queue_metadata` APIs unchanged while adding `queue_coalesced_write` / `flush_all_coalesced` for coalesced paths.

## Deviations from Plan

None - plan executed as specified.

## Issues Encountered
- `pnpm run typecheck` reported pre-existing missing `node_modules` declarations in Termux (`valibot` and `@tanstack/react-virtual`), with zero TypeScript errors in the regenerated `settingsMeta.ts`, `types.ts`, or `rpc.ts` contracts.
- Changes are left unstaged in the working tree for the orchestrator to commit/push per sequential-mode instructions.

## User Setup Required

None - no external service configuration required.

## Self-Check: PASSED
- `pnpm run codegen:check`: passed (`Contract check passed (0 drifted files).`)
- `python3 -m unittest tests/unit/test_prefetch_battery.py tests/unit/test_storage_coalescing.py tests/unit/test_codegen_contracts.py tests/unit/test_settings_v2_migration.py tests/unit/test_storage_service.py -q`: 30 tests passed (`OK`).
- All 11 created/modified files verified on disk.

---
*Phase: 36-data-integrity-offline-continuity-steamos-hardware-depth*
*Completed: 2026-12-07*
