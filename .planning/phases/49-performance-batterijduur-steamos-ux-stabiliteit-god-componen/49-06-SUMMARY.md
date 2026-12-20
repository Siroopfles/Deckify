---
phase: 49-performance-batterijduur-steamos-ux-stabiliteit-god-componen
plan: 06
subsystem: backend-core-integrations
tags: [circuit-breaker, lrclib, sqlite, lifecycle, hidraw, vdf, cdp, mpris, security]
requires:
  - phase: 49-03
    provides: Wave 2 backend integration baseline
provides:
  - Overflow-safe CircuitBreaker backoff and dedicated LRCLIB breaker helper (CORE-06, D-17)
  - Lock-guarded SqliteDatabase.require_conn() (CORE-08) and ordered TaskSupervisor shutdown on _uninstall (CORE-10)
  - Graceful LRCLIB 429 fallback, safe='' URL quoting, scheduler acquire False handling (INT-30, D-17)
  - Hardened input_watch FD lifecycle, per-report-id baseline suppression, ordered batch emit, reused path reopen (INT-31)
  - Single DRM probe per snapshot, non-KDE desktop classification, broad battery probe guard (INT-32)
  - Extended binary VDF types, case-insensitive lookups, non-string appname guard, S_ISREG check (INT-33)
  - SVG data URI block, single-pass _strip_html, bare '<' handling, Jam URL validation/cleanup, accurate mix/queue results, offset-aware pagination, batched getAvailability (INT-34..INT-36)
  - Non-blocking MPRIS worker stdout writes, proper D-Bus error names, CanSeek PropertiesChanged, accurate bus_unavailable status (INT-37)
affects:
  - py_modules/core/
  - py_modules/integrations/spotify/
  - py_modules/integrations/steam/
  - py_modules/integrations/cdp/
  - py_modules/integrations/mpris/
key-files:
  created:
    - tests/unit/test_phase49_core_int_medium.py
  modified:
    - py_modules/core/circuit_breaker.py
    - py_modules/core/db.py
    - py_modules/core/lifecycle_orchestrator.py
    - py_modules/integrations/spotify/client.py
    - py_modules/integrations/steam/input_watch.py
    - py_modules/integrations/steam/mode.py
    - py_modules/integrations/steam/vdf_parser.py
    - py_modules/integrations/cdp/client.py
    - py_modules/integrations/cdp/library.py
    - py_modules/integrations/cdp/offline.py
    - py_modules/integrations/cdp/player.py
    - py_modules/integrations/mpris/service.py
    - py_modules/integrations/mpris/worker.py
status: complete
completed: 2026-12-20
actuals:
  tasks: 3
  commits: 3
---

# Phase 49 Plan 06: Core & Integration MEDIUM Hardening Summary

Hardened Deckify's core circuit breaker/DB/lifecycle primitives and Spotify/Steam/CDP/MPRIS integrations against overflow crashes, TOCTOU races, shutdown leaks, cross-service breaker coupling, FD leaks, binary VDF gaps, and protocol edge cases (`CORE-06`, `CORE-08`, `CORE-10`, `INT-30..INT-37`, `D-17`).

## Commits

- `667b3943`: `fix(49-06): harden CircuitBreaker overflow, DB require_conn lock, and uninstall shutdown order`
- `fda3f8a7`: `fix(49-06): isolate LRCLIB 429, harden input_watch, mode probes, and binary VDF parser`
- `716e4404`: `fix(49-06): harden CDP & MPRIS edge cases and add phase 49-06 regression tests`

## Verification

- `py -m pytest tests/unit/test_phase49_core_int_medium.py -q` -> **19 passed** (0.82s)
- Targeted existing regressions (`mpris`, `input_watch`, `vdf`, `cdp`, `lyrics`, `steamos_mode`, `circuit_breaker`, `db`, `lifecycle`) -> **138 passed, 1 skipped, 2 Windows-only `os.symlink` privilege errors (`WinError 1314`)** in `tests/unit/test_vdf_parser.py`
- `py -m bandit -q -c pyproject.toml ...` on modified files -> **0 High, 0 Medium** (8 pre-existing Low advisories)

## Deviations from Plan

### File Location Alignment (Rule 3)
1. **INT-32 (`system.py` -> `mode.py`):** `py_modules/integrations/steam/system.py` only contains `shutdown_system()` and sleep-timer delegation; the DRM probe (`probe_drm_connected()`), `SteamOSModeDetector.snapshot()`, and `_resolve_has_battery()` live in sibling `py_modules/integrations/steam/mode.py`, which was updated accordingly.
2. **INT-34 / INT-36 (`cdp/client.py` and `cdp/library.py`):** `_safe_image_url` and `_strip_html` reside in `py_modules/integrations/cdp/client.py`, and pagination (`cdp_get_saved_tracks` / `cdp_get_playlist_tracks`) resides in `py_modules/integrations/cdp/library.py`. Both sibling modules were updated directly.

## Self-Check: PASSED

- All 3 task commits exist on branch `gsd/phase-49-performance-batterijduur-steamos-ux-stabiliteit-god-componen`.
- `tests/unit/test_phase49_core_int_medium.py` exists and passes (19/19).
- Zero Medium/High bandit findings on modified files.
