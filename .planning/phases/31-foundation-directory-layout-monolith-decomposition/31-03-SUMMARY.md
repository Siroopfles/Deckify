---
phase: 31-foundation-directory-layout-monolith-decomposition
plan: 03
subsystem: infra
tags: [architecture, python, cdp, mpris, monolith-decomposition, shims]

# Dependency graph
requires:
  - phase: 31-01
    provides: Domain directory skeleton, py_modules/core/ modules, AppContext DI, and FeatureRegistry
provides:
  - Relocated standalone backend modules under py_modules/{features,domains/audio,integrations/{spotify,images,steam}}/
  - Decomposed py_modules/integrations/cdp/ package (client, cache, player, library, discovery, offline)
  - Decomposed py_modules/integrations/mpris/ package (dbus_wire, service, worker) with 3-level _PLUGIN_ROOT resolution
  - Transitional sys.modules[__name__] alias shims and _CdpBridgeProxy forwarding proxy at legacy py_modules/*.py paths
  - Subprocess root-resolution unit test in tests/unit/test_mpris_worker_root.py
affects:
  - 31-04
  - 31-05
  - 31-06
  - phase-32-contracts

# Actuals
actuals:
  tokens: 250976
  tasks: 3
  commits: 3
commits: 3
plan_head_before: 97771a213ea4b77afbd88aab00045f5e3da655e5
plan_head_after: db5ebbbcd1bf5b0728afc34c1878fd4271d021b2

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "sys.modules[__name__] = importlib.import_module(...) module-alias shims for 1:1 relocated modules"
    - "_CdpBridgeProxy(types.ModuleType) __setattr__ forwarding proxy for split multi-submodule packages"
    - "Path(__file__).resolve().parents[3] deterministic plugin-root resolution for 3-level nested worker subprocesses"

key-files:
  created:
    - py_modules/features/eco.py
    - py_modules/features/soundtrack.py
    - py_modules/features/equalizer.py
    - py_modules/features/dock.py
    - py_modules/features/spectrum.py
    - py_modules/features/romanize.py
    - py_modules/features/cjk_tables.py
    - py_modules/features/stats.py
    - py_modules/features/backup.py
    - py_modules/domains/audio/__init__.py
    - py_modules/domains/audio/engine.py
    - py_modules/domains/audio/device.py
    - py_modules/integrations/spotify/__init__.py
    - py_modules/integrations/spotify/client.py
    - py_modules/integrations/spotify/auth.py
    - py_modules/integrations/images/__init__.py
    - py_modules/integrations/images/proxy.py
    - py_modules/integrations/steam/__init__.py
    - py_modules/integrations/steam/vdf_parser.py
    - py_modules/integrations/steam/input_watch.py
    - py_modules/integrations/steam/system.py
    - py_modules/integrations/cdp/__init__.py
    - py_modules/integrations/cdp/client.py
    - py_modules/integrations/cdp/cache.py
    - py_modules/integrations/cdp/player.py
    - py_modules/integrations/cdp/library.py
    - py_modules/integrations/cdp/discovery.py
    - py_modules/integrations/cdp/offline.py
    - py_modules/integrations/mpris/__init__.py
    - py_modules/integrations/mpris/dbus_wire.py
    - py_modules/integrations/mpris/service.py
    - py_modules/integrations/mpris/worker.py
    - tests/unit/test_mpris_worker_root.py
  modified:
    - py_modules/eco.py
    - py_modules/soundtrack.py
    - py_modules/equalizer.py
    - py_modules/dock.py
    - py_modules/spectrum.py
    - py_modules/romanize.py
    - py_modules/cjk_tables.py
    - py_modules/stats.py
    - py_modules/backup.py
    - py_modules/engine.py
    - py_modules/device.py
    - py_modules/spotify.py
    - py_modules/auth.py
    - py_modules/images.py
    - py_modules/vdf_parser.py
    - py_modules/input_watch.py
    - py_modules/system.py
    - py_modules/cdp_bridge.py
    - py_modules/mpris.py

key-decisions:
  - "Used _CdpBridgeProxy(types.ModuleType) with __setattr__ forwarding in py_modules/cdp_bridge.py so unittest.mock.patch targets on legacy py_modules.cdp_bridge propagate to the owning submodule (e.g. DISCOVERY_MIXES_CACHE_FILE in cache.py)."
  - "Preserved legacy py_modules/mpris.py --worker CLI entrypoint alongside py_modules/integrations/mpris/worker.py while updating MprisBridge to spawn worker.py."

patterns-established:
  - "1:1 Module Relocation Shim: sys.modules[__name__] = importlib.import_module(target) keeps mock.patch targets identical."
  - "Split-Package Forwarding Proxy: _CdpBridgeProxy forwards attribute writes to owning submodules without wildcard imports."
  - "3-Level Subprocess Root Resolution: Path(__file__).resolve().parents[3] in py_modules/integrations/mpris/worker.py."

requirements-completed:
  - ARCH-01
  - ARCH-02
  - ARCH-03

coverage:
  - id: D1
    description: "All 17 standalone feature, audio, and integration modules relocated into py_modules/{features,domains/audio,integrations}/ with sys.modules[__name__] alias shims."
    requirement: "ARCH-01"
    verification:
      - kind: unit
        ref: "py -m unittest tests/test_eco.py tests/test_images.py tests/test_soundtrack.py tests/test_equalizer.py tests/test_dock.py tests/test_stats.py tests/test_backup.py tests/test_spectrum.py tests/test_romanize.py -v"
        status: pass
    human_judgment: false
  - id: D2
    description: "py_modules/cdp_bridge.py (3,314 lines) decomposed into py_modules/integrations/cdp/{client,cache,player,library,discovery,offline}.py with zero wildcard imports and preserved _strip_html/_safe_image_url sanitization."
    requirement: "ARCH-02"
    verification:
      - kind: unit
        ref: "py -m unittest tests/test_offline_downloads.py tests/test_e2e_requirements.py tests/test_cdp_bridge.py tests/test_discovery.py tests/test_cdp_browse_dom_fallback.py tests/test_playlist_management.py -v"
        status: pass
    human_judgment: false
  - id: D3
    description: "py_modules/mpris.py (1,545 lines) decomposed into py_modules/integrations/mpris/{dbus_wire,service,worker}.py with verified 3-level _PLUGIN_ROOT resolution in tests/unit/test_mpris_worker_root.py."
    requirement: "ARCH-03"
    verification:
      - kind: unit
        ref: "py -m unittest tests/unit/test_mpris_worker_root.py tests/test_mpris.py -v"
        status: pass
    human_judgment: false

# Metrics
duration: 8min
completed: 2026-12-03
status: complete
---

# Phase 31 Plan 03: Relocate Standalone Modules & Decompose CDP / MPRIS Monoliths Summary

**Relocated all 17 standalone backend modules into `py_modules/{features,domains/audio,integrations}/`, decomposed `cdp_bridge.py` (3,314 lines) into 6 focused `cdp/` submodules, and decomposed `mpris.py` (1,545 lines) into `mpris/{dbus_wire,service,worker}.py` with verified 3-level `_PLUGIN_ROOT` resolution**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-03T17:30:26Z
- **Completed:** 2026-12-03T17:38:31Z
- **Tasks:** 3
- **Files modified:** 52

## Accomplishments
- Relocated 17 standalone modules (`eco`, `soundtrack`, `equalizer`, `dock`, `spectrum`, `romanize`, `cjk_tables`, `stats`, `backup`, `engine`, `device`, `spotify`, `auth`, `images`, `vdf_parser`, `input_watch`, `system`) into `py_modules/{features,domains/audio,integrations}/` with updated internal imports and `sys.modules[__name__]` alias shims at all legacy paths.
- Decomposed `py_modules/cdp_bridge.py` into `py_modules/integrations/cdp/{client,cache,player,library,discovery,offline}.py` with zero wildcard imports, preserved `_strip_html` and `_safe_image_url` sanitization, and a `_CdpBridgeProxy` forwarding shim at `py_modules/cdp_bridge.py`.
- Decomposed `py_modules/mpris.py` into `py_modules/integrations/mpris/{dbus_wire,service,worker}.py` using `Path(__file__).resolve().parents[3]` for `_PLUGIN_ROOT` and added `tests/unit/test_mpris_worker_root.py`, keeping all 858 Python `unittest` tests green.

## Task Commits

Each task was committed atomically:

1. **Task 1: Relocate standalone feature, audio, and integration modules with sys.modules alias shims** - `0ebd1a2` (refactor)
2. **Task 2: Decompose cdp_bridge.py (3,314 lines) into py_modules/integrations/cdp/ with transitional shim** - `aa7a183` (refactor)
3. **Task 3: Decompose mpris.py (1,545 lines) into py_modules/integrations/mpris/ and verify --worker _PLUGIN_ROOT** - `db5ebbb` (refactor)

## Files Created/Modified
- `py_modules/features/{eco,soundtrack,equalizer,dock,spectrum,romanize,cjk_tables,stats,backup}.py` - Relocated feature modules
- `py_modules/domains/audio/{__init__,engine,device}.py` - Relocated audio engine and device/TLS modules
- `py_modules/integrations/spotify/{__init__,client,auth}.py` - Relocated Spotify API/lyrics client and OAuth PKCE module
- `py_modules/integrations/images/{__init__,proxy}.py` - Relocated base64 image proxy
- `py_modules/integrations/steam/{__init__,vdf_parser,input_watch,system}.py` - Relocated Steam VDF, controller input watcher, and system helpers
- `py_modules/integrations/cdp/{__init__,client,cache,player,library,discovery,offline}.py` - Decomposed CDP integration package
- `py_modules/integrations/mpris/{__init__,dbus_wire,service,worker}.py` - Decomposed MPRIS D-Bus integration package
- `py_modules/*.py` (19 legacy paths) - Transitional `sys.modules[__name__]` alias shims and `_CdpBridgeProxy` forwarding shim
- `tests/unit/test_mpris_worker_root.py` - Subprocess verification for 3-level `_PLUGIN_ROOT` resolution

## Decisions Made
- Used `_CdpBridgeProxy(types.ModuleType)` with `__setattr__` forwarding in `py_modules/cdp_bridge.py` so `unittest.mock.patch` targets on `py_modules.cdp_bridge` propagate to the owning submodule (`cache.DISCOVERY_MIXES_CACHE_FILE`, `offline.cdp_set_offline_download`, etc.).
- Preserved `--worker` CLI handling in legacy `py_modules/mpris.py` while updating `MprisBridge` in `service.py` to launch `py_modules/integrations/mpris/worker.py`.

## Deviations from Plan

None - plan executed as specified.

## Issues Encountered
- Running `unittest` with direct file paths (`tests/test_*.py`) without `tests` on `PYTHONPATH` failed to import `test_token_refresh` in `test_soundtrack.py`/`test_equalizer.py`/`test_dock.py`; setting `PYTHONPATH=".;tests"` resolved this cleanly, matching `py -m unittest discover -s tests -p "test_*.py"`.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- All standalone backend modules, `cdp_bridge.py`, and `mpris.py` are cleanly decomposed into `py_modules/{features,domains/audio,integrations}/`.
- Ready for `31-04` (`main.py`, `rpc_playback.py`, `rpc_library.py` decomposition).

## Self-Check: PASSED
- Key created files verified on disk (`py_modules/integrations/cdp/{client,cache,player,library,discovery,offline}.py`, `py_modules/integrations/mpris/{dbus_wire,service,worker}.py`, `tests/unit/test_mpris_worker_root.py`).
- Commits `0ebd1a2`, `aa7a183`, `db5ebbb` verified in git history; full 858-test Python `unittest` suite passed.

---
*Phase: 31-foundation-directory-layout-monolith-decomposition*
*Completed: 2026-12-03*
