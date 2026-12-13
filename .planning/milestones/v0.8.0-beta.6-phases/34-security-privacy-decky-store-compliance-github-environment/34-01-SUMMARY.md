---
phase: 34-security-privacy-decky-store-compliance-github-environment
plan: 01
subsystem: security
tags: [sec-01, path-traversal, symlink-guard, cache, python-stdlib]
requires: []
provides:
  - "Symlink-root-preserving resolve_safe_cache_path helper in py_modules/core/paths.py"
  - "Path-traversal and inner-symlink guards across image proxy, lyrics cache, and backup storage"
affects:
  - py_modules/core/paths.py
  - py_modules/integrations/images/proxy.py
  - py_modules/integrations/spotify/client.py
  - py_modules/features/backup.py
  - tests/unit/test_paths_guard.py
tech-stack:
  added: []
  patterns:
    - "Pure-stdlib pathlib.Path.resolve() + is_relative_to() with pre-resolve is_symlink() rejection"
key-files:
  created:
    - py_modules/core/paths.py
    - tests/unit/test_paths_guard.py
  modified:
    - py_modules/integrations/images/proxy.py
    - py_modules/integrations/spotify/client.py
    - py_modules/features/backup.py
key-decisions:
  - "Resolved cache_root once per call to preserve SD-card symlinked ~/.cache/deckify while rejecting inner symlinks and traversal"
  - "Wired .lrc cache path guard into py_modules/integrations/spotify/client.py where _is_safe_lrc_path, _find_lrc_by_track_id, and _put_cached_lyrics reside"
patterns-established:
  - "All cache filename resolutions route through resolve_safe_cache_path(cache_dir, filename)"
requirements-completed: [SEC-01]
status: complete
commits: 2
plan_head_before: 4705c4643424ef659954d8cc62b712a00c369ef2
plan_head_after: 824bcddc4679b1c90cbb4a351e050143d21b3200
actuals:
  tokens: 4574
  tasks: 2
  commits: 2
metrics:
  duration: 6min
  completed: "2026-12-06"
---

# Phase 34 Plan 01: Path-Traversal & Symlink Guards Summary

**Symlink-root-preserving `resolve_safe_cache_path` guard enforced across image proxy, lyrics `.lrc` cache, and profile backup storage**

## Performance

- **Duration:** 6 min
- **Started:** 2026-12-06T12:28:34Z
- **Completed:** 2026-12-06T12:34:03Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- Created `py_modules/core/paths.py` exporting `resolve_safe_cache_path(cache_dir, filename)` using pure Python stdlib `pathlib.Path` to preserve symlinked cache roots (e.g. `~/.cache/deckify` on an SD card) while rejecting empty names, path separators, dot-segments, NUL bytes, inner symlinks (`is_symlink()`), and resolved escapes (`is_relative_to(cache_root)`).
- Wired `resolve_safe_cache_path` into `py_modules/integrations/images/proxy.py` (`_fetch_spotify_image`, `get_cached_image_file_uri`, and `follow_symlinks=False` in `_clean_image_cache_lru`).
- Wired `resolve_safe_cache_path` into `py_modules/integrations/spotify/client.py` (`_is_safe_lrc_path`, `_find_lrc_by_track_id`, `_put_cached_lyrics`) and `py_modules/features/backup.py` (`ProfileBackupManager._resolve_safe_backup_path`).
- Added 11 unit tests in `tests/unit/test_paths_guard.py` and verified all 36 targeted tests (`test_paths_guard.py`, `test_backup.py`, `test_lyrics_2.py`, `test_images.py`) plus the full 936-test pre-commit suite pass.

## Task Commits

Each task was committed atomically:

1. **Task 1: Create py_modules/core/paths.py and wire resolve_safe_cache_path into image proxy** - `cb32f05` (feat)
2. **Task 2: Wire resolve_safe_cache_path into lyrics cache and backup storage** - `824bcdd` (feat)

## Files Created/Modified

- `py_modules/core/paths.py` - Symlink-root-preserving `resolve_safe_cache_path` helper
- `py_modules/integrations/images/proxy.py` - Routed `.bin`/`.meta` cache paths through `resolve_safe_cache_path`
- `py_modules/integrations/spotify/client.py` - Routed `.lrc` cache path validation and lookup through `resolve_safe_cache_path`
- `py_modules/features/backup.py` - Delegated `ProfileBackupManager._resolve_safe_backup_path` to `resolve_safe_cache_path`
- `tests/unit/test_paths_guard.py` - Unit tests for symlinked root, inner symlink rejection, traversal rejection, and proxy/lyrics/backup integration

## Decisions Made

- `.lrc` disk cache path construction and `_is_safe_lrc_path` reside in `py_modules/integrations/spotify/client.py` (which `py_modules/domains/playback/lyrics.py` delegates to via `_exec`), so `resolve_safe_cache_path` was wired directly into `client.py`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Wired lyrics cache guard into `py_modules/integrations/spotify/client.py` instead of `py_modules/domains/playback/lyrics.py`**
- **Found during:** Task 2
- **Issue:** `py_modules/domains/playback/lyrics.py` is a thin RPC wrapper that delegates `.lrc` disk caching to `_fetch_lyrics_sync` / `_put_cached_lyrics` / `_find_lrc_by_track_id` in `py_modules/integrations/spotify/client.py`.
- **Fix:** Wired `resolve_safe_cache_path` into `_is_safe_lrc_path`, `_find_lrc_by_track_id`, and `_put_cached_lyrics` in `py_modules/integrations/spotify/client.py`.
- **Files modified:** `py_modules/integrations/spotify/client.py`
- **Verification:** `py -m unittest tests/unit/test_paths_guard.py tests/test_backup.py tests/test_lyrics_2.py tests/test_images.py -v` (36 tests OK)
- **Commit:** `824bcdd`

## Issues Encountered

None.

## Known Stubs

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `py_modules/core/paths.py` is ready for reuse across Diagnostics Zip export and Factory Reset cache cleanup in subsequent Phase 34 plans.

## Self-Check: PASSED

- `py_modules/core/paths.py` — FOUND
- `tests/unit/test_paths_guard.py` — FOUND
- `cb32f05` — FOUND (ancestor of HEAD)
- `824bcdd` — FOUND (ancestor of HEAD)
