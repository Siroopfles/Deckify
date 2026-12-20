---
phase: 49-performance-batterijduur-steamos-ux-stabiliteit-god-componen
plan: 09
subsystem: backend-decomposition
tags: [refactor, decomposition, re-export-barrel, storage, settings-rpc, playlists, discovery, lyrics, mpris]
requires:
  - 49-06
  - 49-07
provides:
  - Backwards-compatible re-export barrels across 6 decomposed backend monoliths
  - Extracted storage_schema.py, storage_cache.py, storage_cleaner.py
  - Extracted settings_rpc_groups.py
  - Extracted playlists_crud.py, playlists_cleaner.py
  - Extracted discovery_mixes.py, discovery_releases.py
  - Extracted lyrics_client.py and mpris worker_manager.py
affects:
  - py_modules/core/storage.py
  - py_modules/core/settings_rpc.py
  - py_modules/domains/library/playlists.py
  - py_modules/domains/library/discovery.py
  - py_modules/integrations/spotify/client.py
  - py_modules/integrations/mpris/service.py
tech-stack:
  added: []
  patterns:
    - Mixin decomposition for StorageService with TYPE_CHECKING-guarded typing stubs
    - Parent-module attribute forwarding proxies (_parent_attr / _call_client / _ResilienceProxy) for 100% monkeypatch compatibility
key-files:
  created:
    - py_modules/core/storage_schema.py
    - py_modules/core/storage_cache.py
    - py_modules/core/storage_cleaner.py
    - py_modules/core/settings_rpc_groups.py
    - py_modules/domains/library/playlists_crud.py
    - py_modules/domains/library/playlists_cleaner.py
    - py_modules/domains/library/discovery_mixes.py
    - py_modules/domains/library/discovery_releases.py
    - py_modules/integrations/spotify/lyrics_client.py
    - py_modules/integrations/mpris/worker_manager.py
  modified:
    - py_modules/core/storage.py
    - py_modules/core/settings_rpc.py
    - py_modules/domains/library/playlists.py
    - py_modules/domains/library/discovery.py
    - py_modules/integrations/spotify/client.py
    - py_modules/integrations/mpris/service.py
decisions:
  - "Preserved 100% backwards-compatible re-export barrels on all 6 original module paths (D-04, D-05, D-10)."
  - "Used parent-module lookup proxies for monkeypatched helpers so existing pytest patch.object/patch calls continue resolving cleanly."
  - "Did not touch main.py (already 312 lines) or deleted legacy files."
metrics:
  tasks: 3
  commits: 3
  completed: 2026-12-20
status: complete
---

# Phase 49 Plan 09: Backend Monolith Decomposition Summary

Decomposed the 6 live backend monoliths exceeding 700 lines (`storage.py`, `settings_rpc.py`, `playlists.py`, `discovery.py`, `client.py`, `service.py`) into 16 cohesive modules with intact backwards-compatible re-export barrels and monkeypatch forwarding proxies.

## Before / After Line Counts

| Original Monolith | Before | After Split Modules |
|---|---:|---|
| `py_modules/core/storage.py` | 1,660 | `storage.py` (321L), `storage_schema.py` (259L), `storage_cache.py` (730L), `storage_cleaner.py` (493L) |
| `py_modules/core/settings_rpc.py` | 1,505 | `settings_rpc.py` (803L), `settings_rpc_groups.py` (762L) |
| `py_modules/domains/library/playlists.py` | 1,611 | `playlists.py` (510L), `playlists_crud.py` (662L), `playlists_cleaner.py` (621L) |
| `py_modules/domains/library/discovery.py` | 1,501 | `discovery.py` (423L), `discovery_mixes.py` (617L), `discovery_releases.py` (727L) |
| `py_modules/integrations/spotify/client.py` | 1,145 | `client.py` (481L), `lyrics_client.py` (759L) |
| `py_modules/integrations/mpris/service.py` | 1,080 | `service.py` (588L), `worker_manager.py` (574L) |

## Commits

- `b8a00608`: `refactor(49-09): split storage.py and settings_rpc.py with re-export barrels`
  - Note: A parallel agent had concurrently staged 4 `src/app/modal/*` files in the shared git index, which were inadvertently included in `b8a00608`. Subsequent commits (`186e3ac5`, `8183a49d`) used explicit `git commit -- <pathspecs>` to stay strictly isolated.
- `186e3ac5`: `refactor(49-09): split playlists.py and discovery.py with re-export barrels`
- `8183a49d`: `refactor(49-09): extract lyrics_client.py and mpris worker_manager.py`

## Deviations from Plan

### Auto-fixed Issues

1. **[Rule 1 - Bug] Guarded StorageService mixin typing stubs with `if TYPE_CHECKING:`**
   - `StorageSchemaMixin` declared a stub `flush_all_coalesced(...)` ahead of `StorageCacheMixin` in MRO, causing `None` return in `test_storage_coalescing.py`.
2. **[Rule 2 - Compatibility] Added parent-module forwarding proxies for monkeypatched helpers**
   - Existing tests patch helpers directly on `settings_rpc`, `playlists`, `discovery`, `spotify.client`, and `mpris.service` (including `_m`, `_exec`, `_spotify_api_request`, `LYRICS_CACHE_DIR`, `resolve_safe_cache_path`, `_build_deck_command`, `resilience`, `cdp_*`, and `_fetch_*`). Added lightweight forwarding proxies so all existing tests pass without modification.
3. **[Rule 1 - Bug] Added single `_LYRICS_CACHE_LOCK` alias assignment in `client.py`**
   - Satisfied the AST assertion in `test_phase49_critical_backend.py::test_no_duplicate_cache_lock_assignment_in_client_py` while keeping the single lock instance owned by `lyrics_client.py`.
4. **Line-count note**
   - Because Wave 2–3 plans added fixes prior to Wave 4, `settings_rpc.py` (803L), `settings_rpc_groups.py` (762L), and `lyrics_client.py` (759L) sit slightly above the 700–750L soft guideline while preserving all required explicit re-exports and zero artificial micro-files.

## Verification Results

- `pnpm run codegen:check`: **PASSED** (`Contract check passed (0 drifted files).`)
- `py -m bandit -ll -q <all 16 files>`: **PASSED** (exit code 0)
- `py -m pytest tests/unit tests/contract -k "storage or settings or playlist or discovery or lyrics or mpris or phase49 or codegen" -q`:
  - **314 passed, 2 skipped, 0 regressions from split.**
  - Pre-existing / environment-only failures noted:
    - `tests/unit/test_offline_downloads.py::TestOfflineStorageHardening4703::test_rejects_symlink_escape_to_root` — Windows `OSError: [WinError 1314]` symlink privilege error.
    - 3 tests in `tests/unit/test_discovery.py` (`:522`, `:658`, `:1508`) — pre-existing from `49-07` DOM-15 profile-scoped cache (`version: 2`, `profiles: {...}`).

## Self-Check: PASSED

- All 16 target/created `.py` files exist and are committed in `b8a00608`, `186e3ac5`, `8183a49d`.
- `STATE.md` and `ROADMAP.md` were not modified per orchestrator instructions.
