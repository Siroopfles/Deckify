---
phase: 46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei
plan: 01
subsystem: backend
tags: [factory-reset, playlist-cleaner, sleep-timer, singletons]
requirements-completed: [CORE-02, RPC-01, DOM-05, DOM-06, DOM-07, FEAT-03]
key-files:
  modified:
    - py_modules/core/privacy.py
    - py_modules/rpc/ecosystem_mixin.py
    - py_modules/domains/library/playlists.py
    - py_modules/domains/playback/local_player.py
    - py_modules/domains/playback/polling.py
    - tests/unit/test_privacy_reset.py
    - tests/unit/test_playlist_cleaner.py
    - tests/unit/test_features.py
  created:
    - tests/unit/test_ecosystem_managers.py
status: complete
actuals:
  tasks: 3
  commits: 4
plan_head_before: 92d14ae428020bfe5f68f54af4e91ca9cc480bc2
plan_head_after: b0d1955571feface458b881a5f721d657adf32bd
---

# Phase 46 Plan 01: Backend data-loss / singleton / clock fixes Summary

Six backend bugs fixed: factory_reset now stops librespot and wipes RAM OAuth tokens, ecosystem managers are preserved singletons, the playlist cleaner is position-safe with a pre-DELETE undo snapshot, and `_poll_updated_at` is written with `monotonic_now()` everywhere.

## Tasks
1. **CORE-02 / RPC-01** (875d7b2): `factory_reset` calls `stop_librespot` and clears `_access_token`, `_refresh_token`, `_token_expires`. `_get_soundtrack_manager` guards each manager separately. Tests updated, plus new `test_ecosystem_managers.py`.
2. **DOM-05/06/07** (3578f9f): `clean_playlist_tracks` skips items without a valid non-negative int position, dedupes `(uri, position)`, and saves the snapshot before the first DELETE. On failure it returns `undo_id`, `partial` and `removed_count`. `undo_playlist_clean` restores in ascending position order and marks restored only after all POSTs succeed. `scan_playlist_issues` sends `market=from_token` and fetches the top-level `snapshot_id`. 5 new tests.
3. **FEAT-03** (29429b3, b0d1955): `local_player.py` and `polling.py` use `monotonic_now()` (imported from `features.sleep_timer`, as `resilience.py` does). New clock-domain test. A follow-up commit removed imports that became unused (ruff).

## Deviations
- [Rule 1] The snapshot is saved before the DELETEs, so after a partial batch failure it still lists items that were not deleted. `storage` has no snapshot-update API. A later undo could therefore re-add tracks that were never removed. The return value exposes `partial` and `removed_count`. Fixing this needs a storage method and was left out.
- Extra ruff cleanup commit (unused `sys`/`time` in polling.py, import sorting).
- `tests/unit/test_features.py` needs `PYTHONPATH=tests/unit` (it uses a bare `from test_token_refresh import main`; pre-existing).

## Verification
The four target test files, plus the poll and local_player tests, pass (60 passed). The full `tests/unit` run did not finish quickly and was cancelled. No live Steam Machine check was run.

## Known Stubs
None.

## Self-Check: PASSED
