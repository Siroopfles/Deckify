---
phase: 26-unified-cdp-platform-bridge-deep-discovery-2-0
plan: 18
subsystem: backend-cdp-discovery
tags: [cdp, discovery, librespot, daylist, browse-categories, gap-closure]
requires:
  - phase: 26-unified-cdp-platform-bridge-deep-discovery-2-0
    provides: Unified CDP Platform Bridge, Discovery 2.0 cache, and SearchTab Browse Categories
provides:
  - Hardened cdp_fetch_discovery_mixes (GraphQL.Definitions, ClientTokenAPI, BrowseAPI, Promise.allSettled SearchAPI + topResultsV2)
  - Hardened cdp_fetch_browse_categories (cardRepresentation parent uri/id preservation, GraphQL.Definitions, ClientTokenAPI)
  - Librespot cached algorithmic mix priority (' · Cached' subtitles + cached uris) and Daylist Web API 200 OK cache upsert
  - Live Web API get_playlist_tracks uris[] fallback in play_tracks on 403/404 and /v1/browse/categories fallback in get_search_browse_categories
affects: [DiscoveryTab, PlaylistsTab, SearchTab, Playback]
tech-stack:
  added: []
  patterns:
    - Parent URI/ID merge into cardRepresentation nodes in CDP browse extraction
    - Owner-gated core mix cache upsert on Web API 200 OK get_playlist_tracks
key-files:
  created: []
  modified:
    - py_modules/cdp_bridge.py
    - py_modules/rpc_library.py
    - py_modules/rpc_playback.py
    - tests/test_cdp_bridge.py
    - tests/test_discovery.py
decisions:
  - "Upsert core mixes in _refresh_cached_mix_tracks only when pid is Daylist (37i9dQZF1EP6YuccBxUcC1) or playlist_owner is 'spotify' to prevent user playlists containing 'Mix' from polluting discovery_mixes.json"
  - "Pass cached_raw before combined in _fetch_made_for_you_section on librespot so ' · Cached' subtitles and cached tracks/uris win over Web API me/playlists metadata"
  - "Import py_modules.rpc_library alongside rpc_playback in test_play_tracks_daylist_403_falls_back_to_live_get_playlist_tracks_uris to avoid sys.modules snapshot mismatch from module-level patch.dict"
metrics:
  duration: ~11m
  completed: 2026-11-28
status: complete
actuals:
  tasks: 3
  commits: 2
  plan_head_before: c0a4d4d1a0aa61369a31e273af0a6b2c2953f84a
  plan_head_after: 1818f4b
---

# Phase 26 Plan 18: UAT Round 4 Gap Closure (G-26-15, G-26-16, G-26-17 Backend) Summary

**Hardened Spotify 1.2.95.453 CDP discovery mix & browse category probing, preserved librespot `' · Cached'` subtitles and Daylist `uris[]` playback fallback, and added Web API `/v1/browse/categories` fallback.**

## Performance

- **Duration:** ~11 min
- **Tasks:** 3
- **Files modified:** 5

## Accomplishments

1. **G-26-15 & G-26-17 (`py_modules/cdp_bridge.py`)**:
   - Updated `cdp_fetch_discovery_mixes` (`timeout=8.0`) to resolve live `GraphQL.Definitions` (`home`, `madeForYou`, `browsePage`), attach `ClientTokenAPI` `client-token` headers, probe `BrowseAPI` Made For You (`0JQ5DAqbMKFHOzuVTgTizF`), and run missing `SearchAPI` queries (`Daily Mix 1`, `Daily Mix 2`, `On Repeat`, `Discover Weekly`, `Release Radar`, `Daylist`) concurrently via `Promise.allSettled` while unwrapping both `playlists.items` and `topResultsV2.itemsV2` / `topResults.items`.
   - Updated `cdp_fetch_browse_categories` (`timeout=6.0`) to merge parent `rawCard.uri` / `entry.uri` / `entry.content.uri` and `id` onto `cardRepresentation` before calling `pushCat(...)`, plus dynamic `GraphQL.Definitions` `browseAll`/`browseStart`/`browse` lookup and `ClientTokenAPI` header support.
2. **G-26-16 & G-26-17 Backend (`py_modules/rpc_library.py`, `py_modules/rpc_playback.py`)**:
   - Updated `_fetch_made_for_you_section` to pass `cached_raw + combined` into `_partition_discovery_mixes` and preserve `' · Cached'` on `cached_uris` matches when `cdp_active` is `False`.
   - Extended `_refresh_cached_mix_tracks` to upsert core Spotify mixes (including Daylist `37i9dQZF1EP6YuccBxUcC1`) when absent from `discovery_mixes.json`, and invoked it on `get_playlist_tracks`'s Web API 200 OK path.
   - Updated `play_tracks` to fall back to `rpc_library.get_playlist_tracks(plugin, pid, offset=0, fetch_all=False)` on 403/404 `context_uri` errors when `_resolve_cached_mix_uris` returns `[]`.
   - Updated `get_search_browse_categories` to fall back to Web API `GET /v1/browse/categories?limit=30` when CDP returns `[]`.
3. **Regression Tests (`tests/test_cdp_bridge.py`, `tests/test_discovery.py`)**:
   - Added 6 new unit tests covering all G-26-15, G-26-16, and G-26-17 backend behaviors.

## Task Commits

1. **Task 1 & 2:** `bb7b21c` — `fix(26-18): harden cdp_fetch_discovery_mixes and cdp_fetch_browse_categories` (`py_modules/cdp_bridge.py`, `py_modules/rpc_library.py`, `py_modules/rpc_playback.py`)
2. **Task 3 & owner-gating refinement:** `1818f4b` — `test(26-18): add regression tests for G-26-15, G-26-16, and G-26-17 backend fixes` (`py_modules/rpc_library.py`, `tests/test_cdp_bridge.py`, `tests/test_discovery.py`)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Gated `_refresh_cached_mix_tracks` auto-upsert on Spotify ownership**
- **Found during:** Full suite run (`tests/test_playlist_management.py::test_get_playlist_tracks_extracts_added_at`)
- **Issue:** A user-owned playlist named `"Liked Mix"` in `test_playlist_management.py` was classified as `core` and written to `discovery_mixes.json` when `_refresh_cached_mix_tracks` defaulted `owner` to `"spotify"`.
- **Fix:** Added `playlist_owner` parameter to `_refresh_cached_mix_tracks` and passed `data["owner"]["id"]` from `get_playlist_tracks`, restricting new-entry upsert to Daylist (`37i9dQZF1EP6YuccBxUcC1`) or `owner_id.lower() == "spotify"`.
- **Files modified:** `py_modules/rpc_library.py`
- **Commit:** `1818f4b`

## Verification

- `py -3 -m unittest tests.test_cdp_bridge tests.test_discovery tests.test_plugin_api tests.test_radio_waterfall tests.test_features -q` — **115 tests passed (OK)**
- `py -3 -m unittest discover -s tests -p "test_*.py" -q` — **795 tests passed (OK)**

## Self-Check: PASSED

- All 5 modified files exist and are committed in `bb7b21c` and `1818f4b`.
- Full Python test suite (`795` tests) passed after final edit.
