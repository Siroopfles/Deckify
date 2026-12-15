---
phase: 41-playlist-studio-discovery-lyrics-podcasts
plan: 01
status: complete
subsystem: storage-library-backend
tags: [sqlite, migration, v4, playlist-cleaner, smart-shuffle, profile-isolation]
dependency_graph:
  requires: []
  provides:
    - sqlite-schema-v4
    - playlist-cleaner-backend
    - smart-shuffle-backend
  affects:
    - py_modules/core/storage.py
    - py_modules/domains/library/playlists.py
requirements:
  - LIB-01
tech_stack:
  added: []
  patterns:
    - parameterized-sqlite-crud-with-profile-id-isolation
    - atomic-one-time-undo-claim
    - batched-spotify-delete-with-snapshot-chaining
files_modified:
  - py_modules/core/storage.py
  - py_modules/domains/library/playlists.py
  - tests/unit/test_storage_v4.py
  - tests/unit/test_playlist_cleaner.py
  - tests/unit/test_offline_outbox.py
  - tests/unit/test_storage_v3_profiles.py
decisions:
  - "Relaxed v3 schema assertions in test_offline_outbox.py and test_storage_v3_profiles.py from == 3 to >= 3 because SCHEMA_VERSION is now 4."
  - "Sorted clean_playlist_tracks removals descending by position so earlier batches do not shift later indices."
  - "Committed Tasks 2 and 3 together in one commit since both modify playlists.py and test_playlist_cleaner.py."
metrics:
  duration: "~7m"
  completed: "2026-12-13"
commits: 2
plan_head_before: "5586201a999c1fd2382727ecf951fd8a02521265"
plan_head_after: "614a19e84df39af97555f0f1b302fff7f755eb47"
actuals:
  tasks: 3
  commits: 2
requirements_completed:
  - LIB-01
---

# Phase 41 Plan 01: SQLite v4 Storage & LIB-01 Playlist Cleaner Summary

Migrated `StorageService` from SQLite schema v3 to v4 with the four Phase 41 tables (`playlist_cleaner_snapshots`, `audio_features_cache`, `play_history`, `artist_releases_cache`) and implemented the `LIB-01` playlist duplicate/dead-track cleaner (`scan_playlist_issues`, `clean_playlist_tracks`, `undo_playlist_clean`) plus the `LIB-04` `smart_shuffle_playlist` helper.

## Tasks Completed

| Task | Description | Commit | Key Files |
|------|-------------|--------|-----------|
| 1 | SQLite v3→v4 migration, CRUD helpers, profile isolation, Wave 0 tests | `88175f0` | `py_modules/core/storage.py`, `tests/unit/test_storage_v4.py`, `tests/unit/test_offline_outbox.py`, `tests/unit/test_storage_v3_profiles.py` |
| 2 & 3 | `LIB-01` cleaner (`scan_playlist_issues`, `clean_playlist_tracks`, `undo_playlist_clean`) + `smart_shuffle_playlist` + Wave 0 tests | `614a19e` | `py_modules/domains/library/playlists.py`, `tests/unit/test_playlist_cleaner.py` |

## What Was Built

### SQLite Schema v4 (`py_modules/core/storage.py`)
- Bumped `SCHEMA_VERSION` from `3` to `4` with an additive `if current_version < 4:` migration creating:
  - `playlist_cleaner_snapshots` (indexed on `(profile_id, playlist_id, created_at)`)
  - `audio_features_cache` (supports negative caching with `found = 0`)
  - `play_history` (indexed with `idx_play_history_profile_time` and `idx_play_history_profile_uri`)
  - `artist_releases_cache` (`PRIMARY KEY (profile_id, artist_id)`)
- Added thread-safe, strictly parameterized CRUD methods under `self._lock` scoping profile-bound tables via `self._resolve_profile_id(profile_id)`:
  - `save_cleaner_snapshot`, `get_cleaner_snapshot`, `mark_cleaner_snapshot_restored` (atomic `restored = 0 -> 1` claim)
  - `get_cached_audio_features`, `upsert_audio_features`
  - `record_track_play`, `get_recent_play_history`
  - `get_cached_artist_releases`, `upsert_artist_releases`
- Extended `delete_profile_data` to clear profile-scoped rows in the three new profile tables while leaving shared `audio_features_cache` and other profiles intact.

### Playlist Cleaner & Smart Shuffle (`py_modules/domains/library/playlists.py`)
- `scan_playlist_issues(plugin, playlist_id, fuzzy=False, keep_policy="oldest")`: paginates `/items` (with `/tracks` fallback) without skipping `None` entries, preserves `position`, `is_playable`, `is_local`, and `snapshot_id`, detects exact URI/ID duplicates and optional fuzzy duplicates (±2000 ms), respects `oldest`/`newest` keep policy, and separates `dead_tracks` with `selected: False`.
- `clean_playlist_tracks(plugin, playlist_id, items_to_remove, snapshot_id="")`: validates `playlist_id` against `^[A-Za-z0-9_-]{1,64}$`, filters out local tracks, deletes in descending-position batches of ≤100 items with `/tracks` fallback, chains returned `snapshot_id`s, saves a SQLite undo snapshot, and returns `{ok, undo_id, removed_count, snapshot_id}`.
- `undo_playlist_clean(plugin, undo_id)`: validates `undo_id` against `^[A-Fa-f0-9]{8,32}$`, atomically claims one-time restore via `mark_cleaner_snapshot_restored`, restores removed URIs in chunks of ≤100 via `POST /items` (fallback `/tracks`), and rejects double-undo.
- `smart_shuffle_playlist(plugin, playlist_id, track_uris=None, window_s=86400, play=False)`: excludes tracks played within `window_s` for the active profile, shuffles fresh tracks with `random.shuffle` (`# nosec B311`), appends recent tracks oldest-first for short playlists, and optionally dispatches `PUT me/player/play`.

## Verification

- `py -m pytest tests/unit/test_storage_v4.py tests/unit/test_playlist_cleaner.py -x` — **15 passed**
- `py -m ruff check py_modules/core/storage.py py_modules/domains/library/playlists.py` — **All checks passed!**
- Pre-commit hooks (`gitleaks`, `bandit`, full pytest suite) on both commits — **982 passed, 11 skipped, 0 failed**

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated legacy `SCHEMA_VERSION == 3` assertions in two existing unit tests**
- **Found during:** Task 1 pre-commit pytest run (`task-32`)
- **Issue:** `tests/unit/test_offline_outbox.py` (`assertEqual(SCHEMA_VERSION, 3)` and `SELECT MAX(version)`) and `tests/unit/test_storage_v3_profiles.py` (`assert SCHEMA_VERSION == 3`) failed directly due to bumping `SCHEMA_VERSION` to `4`.
- **Fix:** Relaxed those assertions to `>= 3`.
- **Files modified:** `tests/unit/test_offline_outbox.py`, `tests/unit/test_storage_v3_profiles.py`
- **Commit:** `88175f0`

**2. [Rule 2 - Security/Lint] Annotated parameterized SQL `IN ({placeholders})` queries for Bandit B608 & fixed Ruff SIM105**
- **Found during:** Pre-commit Bandit scan on `storage.py` and Ruff check on `playlists.py`
- **Fix:** Added `# nosec B608 - placeholders are generated '?' tokens only` on the three safe parameterized `IN` queries in `storage.py`, and replaced `try/except/pass` with `contextlib.suppress(TypeError, ValueError)` in `playlists.py`.
- **Commits:** `88175f0`, `614a19e`

## Known Stubs

None.

## Self-Check: PASSED

- `py_modules/core/storage.py`: exists and committed (`88175f0`)
- `py_modules/domains/library/playlists.py`: exists and committed (`614a19e`)
- `tests/unit/test_storage_v4.py`: exists and committed (`88175f0`)
- `tests/unit/test_playlist_cleaner.py`: exists and committed (`614a19e`)
- Unrelated Phase 40 working-tree files left untouched.
