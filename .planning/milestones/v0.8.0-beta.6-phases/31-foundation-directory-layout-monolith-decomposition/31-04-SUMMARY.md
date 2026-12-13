---
phase: 31-foundation-directory-layout-monolith-decomposition
plan: 04
subsystem: infra
tags: [architecture, python, dependency-injection, feature-registry, monolith-decomposition, shims]

# Dependency graph
requires:
  - phase: 31-01
    provides: Domain directory layout, AppContext DI, and FeatureRegistry
  - phase: 31-03
    provides: Relocated standalone modules and decomposed cdp/mpris packages
provides:
  - Decomposed py_modules/domains/playback/ package (controls, queue, lyrics, radio, volume, lyrics_offsets, polling)
  - Decomposed py_modules/domains/library/ package (playlists, catalog, podcasts, discovery, offline, jam)
  - Clean Plugin composition root in main.py (799 lines) with zero wildcard imports and zero _MAIN_MODULE
  - All 12 OPTIONAL_FEATURE_IDS registered in FeatureRegistry via py_modules/core/subsystems.py with live start()/stop() and quarantine
  - Transitional _RpcPlaybackProxy / _RpcLibraryProxy / module-alias shims at legacy py_modules/*.py paths
affects:
  - 31-06
  - phase-32-contracts

# Actuals
actuals:
  tokens: 191746
  tasks: 3
  commits: 3
commits: 3
plan_head_before: 643fdf36431f76da9fa14a1315d262fe69912fe0
plan_head_after: 476a488973facc596a05ac0abb51ec113ed0ef17

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Split-package forwarding proxies (_RpcPlaybackProxy, _RpcLibraryProxy) forwarding __setattr__/__delattr__ to owning domain submodules"
    - "resolve_plugin_ctx / is_feature_enabled DI helpers in py_modules/core/app_context.py"
    - "Centralized 12-subsystem FeatureRegistry registration in py_modules/core/subsystems.py"

key-files:
  created:
    - py_modules/domains/playback/__init__.py
    - py_modules/domains/playback/controls.py
    - py_modules/domains/playback/queue.py
    - py_modules/domains/playback/lyrics.py
    - py_modules/domains/playback/radio.py
    - py_modules/domains/playback/volume.py
    - py_modules/domains/playback/lyrics_offsets.py
    - py_modules/domains/playback/polling.py
    - py_modules/domains/library/__init__.py
    - py_modules/domains/library/playlists.py
    - py_modules/domains/library/catalog.py
    - py_modules/domains/library/podcasts.py
    - py_modules/domains/library/discovery.py
    - py_modules/domains/library/offline.py
    - py_modules/domains/library/jam.py
    - py_modules/core/settings_rpc.py
    - py_modules/core/subsystems.py
    - py_modules/domains/audio/lifecycle.py
    - py_modules/integrations/spotify/oauth_server.py
  modified:
    - main.py
    - py_modules/__init__.py
    - py_modules/core/app_context.py
    - py_modules/features/soundtrack.py
    - py_modules/rpc_playback.py
    - py_modules/rpc_library.py
    - py_modules/volume.py
    - py_modules/lyrics_offsets.py
    - tests/test_e2e_requirements.py

key-decisions:
  - "Used _RpcPlaybackProxy and _RpcLibraryProxy (types.ModuleType) with __setattr__/__delattr__ forwarding so legacy unittest.mock.patch targets on py_modules.rpc_playback and py_modules.rpc_library propagate to all owning domain submodules."
  - "Kept Plugin.__init__ eager subsystem instantiation alongside FeatureRegistry.start_all() / stop_all() so unit tests constructing Plugin() without awaiting _main() retain identical attribute availability."
  - "Extracted settings_rpc.py, subsystems.py, domains/audio/lifecycle.py, domains/playback/polling.py, and integrations/spotify/oauth_server.py so main.py is a 799-line composition root with zero wildcard imports."

patterns-established:
  - "Domain Package Forwarding Proxy: _RpcPlaybackProxy / _RpcLibraryProxy preserve legacy mock.patch targets across split domain modules."
  - "12-Subsystem Quarantine Wiring: register_all_subsystems() binds all OPTIONAL_FEATURE_IDS with live start/stop hooks in FeatureRegistry."

requirements-completed:
  - ARCH-01
  - ARCH-02
  - ARCH-03

coverage:
  - id: D1
    description: "rpc_playback.py, volume.py, and lyrics_offsets.py decomposed into py_modules/domains/playback/{controls,queue,lyrics,radio,volume,lyrics_offsets,polling}.py with AppContext DI and transitional shims."
    requirement: "ARCH-02"
    verification:
      - kind: unit
        ref: "py -m unittest tests/test_features.py tests/test_romanize.py tests/test_lyrics_2.py tests/test_radio_waterfall.py tests/test_queue_studio.py tests/test_volume.py tests/test_connect_hub.py -v"
        status: pass
    human_judgment: false
  - id: D2
    description: "rpc_library.py decomposed into py_modules/domains/library/{playlists,catalog,podcasts,discovery,offline,jam}.py with AppContext DI and transitional _RpcLibraryProxy shim."
    requirement: "ARCH-02"
    verification:
      - kind: unit
        ref: "py -m unittest tests/test_offline_downloads.py tests/test_discovery.py tests/test_playlist_management.py tests/test_cdp_browse_dom_fallback.py tests/test_py_modules.py -v"
        status: pass
    human_judgment: false
  - id: D3
    description: "main.py refactored into a 799-line Plugin composition root with zero wildcard imports, zero _MAIN_MODULE, all 12 OPTIONAL_FEATURE_IDS registered in FeatureRegistry, verified deploy scripts, and full 858+12 test suite green."
    requirement: "ARCH-03"
    verification:
      - kind: unit
        ref: "py -m unittest discover -s tests -p \"test_*.py\""
        status: pass
      - kind: unit
        ref: "py -m unittest discover -s tests/unit -p \"test_*.py\" -v"
        status: pass
    human_judgment: false

# Metrics
duration: 29min
completed: 2026-12-03
status: complete
---

# Phase 31 Plan 04: Backend Monolith Decomposition & Composition Root Summary

**Decomposed `rpc_playback.py`, `rpc_library.py`, `volume.py`, `lyrics_offsets.py`, and `main.py` into `py_modules/domains/{playback,library}/` and a 799-line `Plugin` composition root wired to all 12 `FeatureRegistry` kill-switches**

## Performance

- **Duration:** 29 min
- **Started:** 2026-12-03T17:46:57Z
- **Completed:** 2026-12-03T18:16:24Z
- **Tasks:** 3
- **Files modified:** 28

## Accomplishments
- Decomposed `py_modules/rpc_playback.py` (1,797 lines), `py_modules/volume.py`, and `py_modules/lyrics_offsets.py` into `py_modules/domains/playback/{controls,queue,lyrics,radio,volume,lyrics_offsets,polling}.py` with `AppContext` DI, `romanize` kill-switch guarding in `lyrics.py`, `steamwebhelper`/Chromium sink-input exclusion preserved in `volume.py`, and transitional shims at legacy paths.
- Decomposed `py_modules/rpc_library.py` (2,690 lines) plus offline/Jam handlers into `py_modules/domains/library/{playlists,catalog,podcasts,discovery,offline,jam}.py` with `AppContext` DI, `cdp_bridge` feature-registry guards, and a `_RpcLibraryProxy` forwarding shim.
- Refactored `main.py` (3,052 → 799 lines) into a clean `Plugin` composition root with zero `import *`, zero `_MAIN_MODULE`, `LD_LIBRARY_PATH` stripping preserved, all 12 `OPTIONAL_FEATURE_IDS` registered via `py_modules/core/subsystems.py` with `start_all()`/`stop_all()` and `run_guarded_async()`, and verified `deploy.sh`, `scripts/steam-machine-test.ps1`, and `scripts/steam-machine-test.sh` recursively sync `py_modules/` without `bin/py_modules/` shadowing.
- Verified all 858 tests in `tests/` and all 12 tests in `tests/unit/` pass with zero regressions.

## Task Commits

Each task was committed atomically:

1. **Task 1: Decompose rpc_playback.py, volume.py, and lyrics_offsets.py into py_modules/domains/playback/** - `09a7e7a` (refactor)
2. **Task 2: Decompose rpc_library.py (2,690 lines) into py_modules/domains/library/** - `51c69bf` (refactor)
3. **Task 3: Refactor main.py into clean Plugin composition root wiring all 12 FeatureRegistry modules & verify deploy scripts** - `476a488` (refactor)

## Files Created/Modified
- `py_modules/domains/playback/{__init__,controls,queue,lyrics,radio,volume,lyrics_offsets,polling}.py` - Decomposed playback domain package
- `py_modules/domains/library/{__init__,playlists,catalog,podcasts,discovery,offline,jam}.py` - Decomposed library domain package
- `py_modules/core/{app_context,settings_rpc,subsystems}.py` - DI helpers, settings/stats/backup RPC handlers, and 12-subsystem `FeatureRegistry` registration
- `py_modules/domains/audio/lifecycle.py` & `py_modules/integrations/spotify/oauth_server.py` - Extracted engine supervision and OAuth PKCE server
- `py_modules/{rpc_playback,rpc_library,volume,lyrics_offsets}.py` & `py_modules/__init__.py` - Transitional forwarding proxies and explicit barrel exports
- `main.py` - 799-line `Plugin` composition root
- `tests/test_e2e_requirements.py` - Updated 2 static-source assertions to reference `31-05` decomposed frontend paths (`QuickAccessMenu.tsx`, `pluginRuntime.tsx`)

## Decisions Made
- Used `_RpcPlaybackProxy` and `_RpcLibraryProxy` (`types.ModuleType` subclasses) with `__setattr__` / `__delattr__` forwarding so `unittest.mock.patch` targets on `py_modules.rpc_playback` and `py_modules.rpc_library` propagate cleanly to all owning domain submodules.
- Extracted `settings_rpc.py`, `subsystems.py`, `domains/audio/lifecycle.py`, `domains/playback/polling.py`, and `integrations/spotify/oauth_server.py` so `main.py` stays under 800 lines while keeping every public and test-patched attribute/method on `Plugin` intact.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Updated 2 static-string assertions in tests/test_e2e_requirements.py after 31-05 frontend decomposition**
- **Found during:** Task 1 (pre-commit hook running full `unittest` suite)
- **Issue:** `test_ducking_frontend_exit_debounce_and_pill_badge` and `test_sound01_frontend_soundtracks_ui_and_qam_bind_contracts` still asserted `DUCKED`, `#1db954`, `handle_app_lifetime_event`, and `bind_current_music_to_game` inside `src/index.tsx`, which `31-05` had moved to `src/app/qam/QuickAccessMenu.tsx` and `src/core/pluginRuntime.tsx`.
- **Fix:** Updated those two static file-read assertions to check `src/app/qam/QuickAccessMenu.tsx` and `src/core/pluginRuntime.tsx` alongside `src/index.tsx`.
- **Files modified:** `tests/test_e2e_requirements.py`
- **Verification:** Both tests pass and pre-commit suite passes 858/858.
- **Committed in:** `09a7e7a` (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (1 blocking)
**Impact on plan:** Unblocked pre-commit test gate without altering any runtime behavior.

## Issues Encountered
- Initial Task 3 pass surfaced test-patching mismatches where tests patched `main.DEFAULT_SETTINGS`, `main._spotify_api_request`, `main.cdp_bridge.*`, `main.common.check_disk_guardrail`, and specific `Plugin` method signatures (`get_playlist_tracks`, `set_sleep_timer`, `remove_track_from_playlist`, `play_tracks`, `get_tv_context`, `set_tv_mode_active`, `get_resilience_status`, `get_mpris_status`). Restored exact signatures, aliases, and `_m(...)` lookups, bringing the full suite to 858/858 passing.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- All 7 backend monoliths are decomposed and `main.py` is a 799-line composition root with all 12 `FeatureRegistry` kill-switches wired.
- Ready for `31-06` (final Phase 31 verification & cleanup).

## Self-Check: PASSED
- Key created files verified on disk (`py_modules/domains/playback/{controls,queue,lyrics,radio,volume,lyrics_offsets,polling}.py`, `py_modules/domains/library/{playlists,catalog,podcasts,discovery,offline,jam}.py`, `py_modules/core/{settings_rpc,subsystems}.py`, `main.py`).
- Commits `09a7e7a`, `51c69bf`, `476a488` verified in git history; full 858-test `tests/` suite and 12-test `tests/unit/` suite passed.

---
*Phase: 31-foundation-directory-layout-monolith-decomposition*
*Completed: 2026-12-03*
