---
phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
plan: 01
subsystem: database
tags: [sqlite, offline-outbox, lww-compaction, travel-mode, replay]

requires:
  - phase: 32-contracts-state-storage
    provides: "StorageService SQLite WAL (deckify.db) and SessionBookmarkManager"
provides:
  - "SQLite schema v2 migration adding offline_mutation_outbox table and CRUD/compaction helpers"
  - "OfflineOutboxManager, LWW compaction, and idempotent replay with 403/404/410 isolation"
  - "Offline queuing hooks for likes/unlikes, playlist add/remove, and lyrics offsets"
  - "offline_outbox_ready event emission on reconnect or Travel Mode disable without auto-replay"
affects: [36-02, offline-ui, qam, settings]

tech-stack:
  added: []
  patterns:
    - "Parameterized SQLite outbox with explicit mutation_type allowlist and MAX_OUTBOX_ROWS=1000 bound"
    - "LWW compaction cancelling opposite toggle pairs (like/unlike, playlist add/remove) and collapsing lyrics offsets"
    - "Permanent HTTP 403/404/410 failure isolation into status='failed' while keeping transient 429/5xx pending"

key-files:
  created:
    - tests/unit/test_offline_outbox.py
  modified:
    - py_modules/core/storage.py
    - py_modules/domains/library/offline.py
    - py_modules/domains/library/playlists.py
    - py_modules/domains/playback/controls.py
    - py_modules/domains/playback/lyrics.py
    - py_modules/domains/playback/lyrics_offsets.py
    - py_modules/core/resilience.py
    - main.py

key-decisions:
  - "Wired toggle_like_track in py_modules/domains/playback/controls.py (where the handler lives) using lazy imports to avoid circular import between playback and library packages."
  - "Exposed get_offline_outbox_state, replay_offline_mutations, clear_offline_outbox, and dismiss_failed_outbox_items RPCs on Plugin in main.py."

patterns-established:
  - "Offline Outbox Pattern: Queue when is_offline_or_travel_mode(plugin) is True; compact LWW before replay; never auto-replay silently."

requirements-completed: [DATA-01]

coverage:
  - id: D1
    description: "SQLite schema v2 offline_mutation_outbox table, CRUD, bounded queue, and LWW compaction"
    requirement: "DATA-01"
    verification:
      - kind: unit
        ref: "tests/unit/test_offline_outbox.py#TestOfflineOutboxSchemaAndCompaction"
        status: pass
    human_judgment: false
  - id: D2
    description: "Offline queuing across likes/unlikes, playlist edits, and lyrics offsets + 403/404/410 isolation + offline_outbox_ready event"
    requirement: "DATA-01"
    verification:
      - kind: unit
        ref: "tests/unit/test_offline_outbox.py#TestOfflineOutboxReplayAndWiring"
        status: pass
    human_judgment: false

duration: 15min
completed: 2026-12-07
status: complete
---

# Phase 36 Plan 01: Offline Mutation Outbox Summary

**SQLite v2 `offline_mutation_outbox` with LWW compaction, permanent 403/404/410 isolation, and offline queuing across likes, playlists, and lyrics offsets**

## Performance

- **Duration:** 15 min
- **Completed:** 2026-12-07T06:58:00Z
- **Tasks:** 2
- **Files modified:** 9 (1 created, 8 modified)

## Accomplishments
- Bumped `StorageService` to `SCHEMA_VERSION = 2` with idempotent `offline_mutation_outbox` table + `idx_outbox_status_created` index, `MAX_OUTBOX_ROWS = 1000` bound, and `ALLOWED_OUTBOX_MUTATION_TYPES` allowlist (`py_modules/core/storage.py`).
- Implemented `OfflineOutboxManager`, LWW compaction (cancelling opposite `like_track`/`unlike_track` and `playlist_add`/`playlist_remove` pairs, collapsing `lyrics_offset` updates), `replay_offline_mutations()` with HTTP `403`/`404`/`410` isolation, and `notify_outbox_ready_if_pending()` emitting `offline_outbox_ready` without auto-replaying (`py_modules/domains/library/offline.py`).
- Wired offline/Travel Mode queuing into `toggle_like_track` (`py_modules/domains/playback/controls.py`), `add_track_to_playlist`/`remove_track_from_playlist` (`py_modules/domains/library/playlists.py`), `set_track_lyrics_offset` (`py_modules/domains/playback/lyrics.py` + `lyrics_offsets.py`), and reconnect / Travel Mode disable hooks (`py_modules/core/resilience.py`, `main.py`).

## Files Created/Modified
- `py_modules/core/storage.py` - Schema v2 `offline_mutation_outbox` table, CRUD, LWW compaction, and summary queries.
- `py_modules/domains/library/offline.py` - `OfflineOutboxManager`, `replay_offline_mutations`, `notify_outbox_ready_if_pending`, and Travel Mode disable notification.
- `py_modules/domains/playback/controls.py` - Offline/Travel Mode queuing in `toggle_like_track`.
- `py_modules/domains/library/playlists.py` - Offline/Travel Mode queuing in `add_track_to_playlist` and `remove_track_from_playlist`.
- `py_modules/domains/playback/lyrics_offsets.py` - `queue_offline` option in `set_track_offset`.
- `py_modules/domains/playback/lyrics.py` - Offline/Travel Mode check in `set_track_lyrics_offset`.
- `py_modules/core/resilience.py` - `notify_outbox_ready_if_pending()` call on Wi-Fi reconnect.
- `main.py` - Outbox RPCs (`get_offline_outbox_state`, `replay_offline_mutations`, `clear_offline_outbox`, `dismiss_failed_outbox_items`) and `_on_travel_mode_changed` hook.
- `tests/unit/test_offline_outbox.py` - Unit tests for schema v2 migration, LWW compaction, queuing, replay isolation, and `offline_outbox_ready` emission.

## Decisions Made
- Wired `toggle_like_track` in `py_modules/domains/playback/controls.py` (where the handler actually resides) using lazy imports of `py_modules.domains.library.offline` to avoid circular imports between `playback` and `library` domain packages.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Fixed circular import between `playback.controls` and `library.offline`**
- **Found during:** Task 2 verification
- **Issue:** Importing `py_modules.domains.library.offline` at module top-level in `controls.py` triggered a circular import through `py_modules/domains/library/__init__.py` -> `catalog.py` -> `controls.py`.
- **Fix:** Switched to lazy imports inside `toggle_like_track` (`controls.py`) and `set_track_lyrics_offset` (`lyrics.py`).
- **Files modified:** `py_modules/domains/playback/controls.py`, `py_modules/domains/playback/lyrics.py`
- **Verification:** `python3 -m unittest tests/unit/test_offline_outbox.py tests/unit/test_storage_service.py tests/test_resilience.py -q` passed (34 tests, 0 failures).

## Issues Encountered
- **Pre-commit hook blocked in Termux environment:** `.husky/pre-commit` runs the full `unittest discover -s tests -p "test_*.py"` whenever `.py` files are staged, which fails on 3 pre-existing Termux environment tests unrelated to Plan 36-01 (`tests/unit/test_sast_configs.py` missing `yaml`, `tests/test_uninstall.py` `/bin/sh` 10s timeout, `tests/unit/test_license_check.py` `pnpm licenses list` non-zero exit). Per sequential-mode instructions (`--no-verify` prohibited), changes remain in the working tree / staged for the orchestrator to commit or resolve the hook environment.

## Self-Check: PASSED
- `tests/unit/test_offline_outbox.py`, `tests/unit/test_storage_service.py`, `tests/test_resilience.py`: 34 tests passed (`OK`).
- All 9 modified/created files verified on disk.

---
*Phase: 36-data-integrity-offline-continuity-steamos-hardware-depth*
*Completed: 2026-12-07*
