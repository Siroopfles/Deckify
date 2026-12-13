---
phase: 32-contracts-playback-fsm-settings-schema-unified-storage
plan: 05
subsystem: database
tags: [sqlite, wal, storage, migration, quarantine, cache-eviction, stdlib, python]

# Dependency graph
requires:
  - phase: 32-contracts-playback-fsm-settings-schema-unified-storage
    plan: 02
    provides: atomic_write_json and quarantine_corrupt_file in py_modules/core/atomic_io.py
provides:
  - Unified StorageService (py_modules/core/storage.py) backed by SQLite WAL (deckify.db)
  - One-time .migrated.bak migration of legacy JSON state (listening_stats, lyrics_offsets, session_bookmark, discovery_mixes, offline_downloads)
  - Startup PRAGMA quick_check + corrupt DB quarantine (.corrupt.<ts>) and clean reinitialization
  - Shutdown PRAGMA wal_checkpoint(TRUNCATE) and bounded LRU/TTL cache_index eviction
  - StorageService integration in lyrics_offsets.py, stats.py, and images/proxy.py
affects: [32-06-wiring]

actuals:
  tokens: 18727
  tasks: 2
  commits: 2

commits: 2
plan_head_before: f4ca60adabe2ef5b157532e7a307677dbcde7a3a
plan_head_after: 065a704c87ffb68fca504f777a97964732901cba

tech-stack:
  added: []
  patterns:
    - "SQLite WAL (journal_mode=WAL, synchronous=NORMAL, busy_timeout=5000, foreign_keys=ON) guarded by threading.RLock()"
    - "Exclusively ?-parameterized SQL queries with pre-connect SQLite header check and PRAGMA quick_check quarantine"
    - "Optional storage parameter + get_active_storage() fallback preserving backward-compatible unit test hooks"

key-files:
  created:
    - py_modules/core/storage.py
    - tests/unit/test_storage_service.py
  modified:
    - py_modules/domains/playback/lyrics_offsets.py
    - py_modules/features/stats.py
    - py_modules/integrations/images/proxy.py

key-decisions:
  - "Added pre-connect 16-byte SQLite header verification in StorageService._connect_and_verify() so corrupt DBs with -wal/-shm sidecars are quarantined before sqlite3.connect() can unlink sidecar files."
  - "Used optional storage parameter plus process-wide get_active_storage() in lyrics_offsets.py, stats.py, and images/proxy.py while upgrading fallback JSON writes to atomic_write_json."

patterns-established:
  - "One-time idempotent JSON->SQLite migration: import inside transaction, then os.replace(src, f'{src}.migrated.bak'); quarantine corrupt legacy JSONs."
  - "Bounded cache_index eviction: purge TTL-expired entries first, then evict oldest last_accessed_at rows until total bytes <= budget, unlinking disk files."

requirements-completed: [STORAGE-01, DATA-03]

coverage:
  - id: D1
    description: "StorageService manages deckify.db in SQLite WAL mode with parameterized ? queries, startup PRAGMA quick_check corruption quarantine, .migrated.bak legacy JSON import, shutdown wal_checkpoint(TRUNCATE), and bounded LRU/TTL cache eviction (STORAGE-01, DATA-03)"
    requirement: "STORAGE-01"
    verification:
      - kind: unit
        ref: "tests/unit/test_storage_service.py#TestStorageService"
        status: pass
    human_judgment: false
  - id: D2
    description: "lyrics_offsets.py, stats.py, and images/proxy.py integrate with StorageService while preserving backward-compatible atomic JSON fallbacks and test hooks (STORAGE-01, DATA-03)"
    requirement: "DATA-03"
    verification:
      - kind: unit
        ref: "tests/unit/test_storage_service.py#TestStorageService.test_lyrics_offsets_roundtrip_via_storage"
        status: pass
      - kind: unit
        ref: "tests/unit/test_storage_service.py#TestStorageService.test_stats_tracker_roundtrip_via_storage"
        status: pass
      - kind: unit
        ref: "tests/unit/test_storage_service.py#TestStorageService.test_image_proxy_records_cache_index_and_evicts"
        status: pass
    human_judgment: false

duration: 6min
completed: 2026-12-03
status: complete
---

# Phase 32 Plan 05: Unified StorageService (SQLite WAL) Summary

**Unified SQLite WAL `StorageService` (`deckify.db`) with startup corruption quarantine, one-time `.migrated.bak` JSON migration, shutdown `wal_checkpoint(TRUNCATE)`, bounded LRU/TTL cache eviction, and domain/feature wiring**

## Performance

- **Duration:** 6 min
- **Started:** 2026-12-03T20:00:11Z
- **Completed:** 2026-12-03T20:06:16Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments
- Implemented `StorageService` in `py_modules/core/storage.py` with SQLite WAL (`PRAGMA journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `foreign_keys=ON`), `threading.RLock()`, exclusively `?`-parameterized queries, and 6 schema tables (`schema_migrations`, `listening_stats_daily`, `lyrics_offsets`, `queue_metadata`, `session_bookmarks`, `cache_index`).
- Implemented startup `PRAGMA quick_check` + pre-connect SQLite header check that quarantines damaged `deckify.db` (+ `-wal`/`-shm`) to `.corrupt.<timestamp>` and reinitializes a fresh database cleanly, plus `close()` running `PRAGMA wal_checkpoint(TRUNCATE)`.
- Implemented idempotent `migrate_legacy_json(settings_dir)` importing `listening_stats.json`, `lyrics_offsets.json`, `session_bookmark.json`, `discovery_mixes.json`, and `offline_downloads.json` and renaming originals to `*.migrated.bak`.
- Implemented bounded `evict_cache()` (500 MB total / 50 MB images / 30d TTL) unlinking evicted files from disk, and wired `lyrics_offsets.py`, `stats.py`, and `images/proxy.py` to `StorageService` with `atomic_write_json` fallbacks.

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement StorageService (SQLite WAL, migrations, quarantine, bounded eviction) in py_modules/core/storage.py** - `a10e850` (feat)
2. **Task 2: Wire lyrics_offsets.py, stats.py, and images/proxy.py to StorageService** - `065a704` (feat)

## Files Created/Modified
- `py_modules/core/storage.py` - Unified SQLite WAL `StorageService` with migrations, quarantine, and bounded cache eviction
- `py_modules/domains/playback/lyrics_offsets.py` - Optional `storage` delegation + `atomic_write_json` fallback
- `py_modules/features/stats.py` - `StatsTracker` `StorageService` delegation + `atomic_write_json` fallback
- `py_modules/integrations/images/proxy.py` - `cache_index` tracking and bounded 50 MB / 30d TTL eviction when storage attached
- `tests/unit/test_storage_service.py` - 8 unit and integration tests covering WAL, quarantine, `.migrated.bak`, SQLi resistance, cache eviction, and domain round-trips

## Decisions Made
- Added a pre-connect 16-byte SQLite header check in `StorageService._connect_and_verify()` before calling `sqlite3.connect()`, because `sqlite3.connect()` + `PRAGMA journal_mode=WAL` on a corrupt DB file causes SQLite to delete `-wal`/`-shm` sidecar files on `close()` before quarantine can preserve them.
- Kept optional `storage: StorageService | None = None` parameters alongside `get_active_storage()` resolution so existing standalone unit tests (`test_images.py`, `test_stats.py`, `test_lyrics_2.py`) continue passing without modification.

## Deviations from Plan

None - plan executed as specified (with the pre-connect header check above added as part of Task 1 corruption quarantine).

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- `StorageService` (`py_modules/core/storage.py`) and all domain storage consumers are ready for Plan `32-06` (`main.py` startup initialization, `migrate_legacy_json` invocation, and `_unload` checkpointing).

## Self-Check: PASSED
- Verified `py_modules/core/storage.py`, `py_modules/domains/playback/lyrics_offsets.py`, `py_modules/features/stats.py`, `py_modules/integrations/images/proxy.py`, and `tests/unit/test_storage_service.py` exist on disk.
- Verified commits `a10e850` and `065a704` are ancestors of `HEAD`, `tests/unit/test_storage_service.py` (8 tests), `tests/unit` (46 tests), legacy `test_images.py`/`test_stats.py`/`test_lyrics_2.py` (26 tests), and the full 892-test pre-commit suite all pass.

---
*Phase: 32-contracts-playback-fsm-settings-schema-unified-storage*
*Completed: 2026-12-03*
