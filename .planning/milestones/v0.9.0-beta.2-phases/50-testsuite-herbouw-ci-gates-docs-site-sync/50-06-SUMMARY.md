---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 06
subsystem: testing
tags: [pytest, fake-clock, coverage, rpc, features, theater-gate]
requires:
  - phase: 50-01
    provides: coverage_ratchet.json and check_coverage_ratchet.py
  - phase: 50-04
    provides: e2e behavior migration
  - phase: 50-05
    provides: core/domains behavior cleanup
provides:
  - FakeClock context manager and fake_clock pytest fixture in tests/conftest.py
  - Zero non-zero sleeps across all 10 rpc/features test files (TEST-10)
  - 100.00% line and branch coverage for py_modules/rpc (floor raised to 100.0)
  - Targeted features-layer coverage tests lifting wol.py (98.12%), sleep_timer.py (96.04%), pocket_mode.py (95.39%), local_music/__init__.py (92.59%), voice/intent.py (91.67%)
affects: [50-07, 50-08, 50-19]
key-files:
  created:
    - tests/unit/test_fake_clock.py
    - tests/unit/test_rpc_layer_coverage.py
    - tests/unit/test_features_layer_coverage.py
  modified:
    - tests/conftest.py
    - scripts/check_test_theater.py
    - scripts/coverage_ratchet.json
    - py_modules/features/wol.py
    - py_modules/features/sleep_timer.py
    - tests/unit/test_cutscene_detector.py
    - tests/unit/test_dock.py
    - tests/unit/test_equalizer.py
    - tests/unit/test_features.py
    - tests/unit/test_ha_emitter.py
    - tests/unit/test_phase49_features_high.py
    - tests/unit/test_soundtrack.py
    - tests/unit/test_spectrum.py
    - tests/unit/test_voice_search.py
    - tests/unit/test_voice_search_service.py
decisions:
  - "FakeClock supports both auto_advance=True (simple drop-in) and auto_advance=False (deterministic manual advance), and patches time.time, time.monotonic, time.sleep, time.clock_gettime, and asyncio.sleep."
  - "py_modules/rpc achieved 100.00% lines and branches (1288 stmts, 170 branches) and its ratchet floor in scripts/coverage_ratchet.json is raised from 62.0 to 100.0."
  - "py_modules/features floor stays at 79.0 (honest measured 79.27% combined across all 27 feature tests; 2,000+ uncovered items across the remaining large feature modules are documented for follow-up rather than faked with unreasoned pragmas)."
metrics:
  tasks: 3
  commits: 3
  completed: "2026-12-21"
status: complete
---

# Phase 50 Plan 06: FakeClock, Sleep Migration & RPC/Features Coverage Summary

**FakeClock fixture ingevoerd en alle 29 non-zero sleeps in rpc/features-tests verwijderd (37.49s → 23.76s), `py_modules/rpc` op 100.00% lines + branches gebracht (ratchet floor → 100.0), en gerichte tests toegevoegd voor `py_modules/features` (78.61% → 79.27%).**

## Tasks Completed

| Task | Description | Commit | Result |
|------|-------------|--------|--------|
| 1 | FakeClock fixture in `tests/conftest.py`, `test_fake_clock.py`, migratie van alle 29 non-zero sleeps in 10 rpc/features-testbestanden, pragma-fix in `wol.py`, shrinking allowlists in `check_test_theater.py` | `db0aee1` | 373 passed (hooks), `check_test_theater.py` & `--check-sleeps` PASSED |
| 2 | `tests/unit/test_rpc_layer_coverage.py` (alle 6 `py_modules/rpc` modules) + ratchet floor `rpc`: `62.0` → `100.0` | `867667e` | 1288/1288 stmts, 170/170 branches = **100.00%**, 72 passed (hooks) |
| 3 | `tests/unit/test_features_layer_coverage.py` voor 5 features-modules met `FakeClock` | `a98609a` | 64 passed (hooks), 501/501 feature-tests groen |

## Suite Duration (Task 1 — 10 migrated test files)

- **Voor migratie:** `37.49s` (310 passed, 3 pre-existing failures)
- **Na migratie:** `23.76s` (310 passed, 3 pre-existing failures — daarna alle 3 gefixt in `db0aee1`)
- **Winst:** `-13.73s` (`-36.6%`)

## Coverage Results

### `py_modules/rpc` (6 modules) — **100.00% (Ratchet floor: 100.0)**
- `__init__.py`: 6/6 stmts, 0/0 branches — **100%**
- `audio_mixin.py`: 183/183 stmts, 20/20 branches — **100%**
- `ecosystem_mixin.py`: 232/232 stmts, 18/18 branches — **100%**
- `library_mixin.py`: 363/363 stmts, 68/68 branches — **100%**
- `playback_mixin.py`: 190/190 stmts, 14/14 branches — **100%**
- `settings_mixin.py`: 314/314 stmts, 50/50 branches — **100%**

### `py_modules/features` (27 modules) — **79.27% combined (Ratchet floor behouden op 79.0)**
Verbeterde modules door `tests/unit/test_features_layer_coverage.py`:
- `wol.py`: 91.08% → **98.12%**
- `sleep_timer.py`: 84.16% → **96.04%**
- `pocket_mode.py`: 84.79% → **95.39%**
- `local_music/__init__.py`: 92.59%
- `voice/intent.py`: 91.67%

## Deviations & Follow-up Items

1. **[Rule 1 - Bug]** `py_modules/features/sleep_timer.py`: `set_timer(minutes=0)` verhoogde `self._generation` vóór `_cancel_active_task()`, waardoor `release_sleep_lock(0.5, wait=False)` bij annulering midden in een fade werd overgeslagen. Gefixt in `db0aee1`.
2. **[Rule 1 - Bug]** `tests/unit/test_phase49_features_high.py`: `mgr._end` gebruikte `time.monotonic()` in plaats van `monotonic_now()` (`CLOCK_BOOTTIME`), waardoor de worker direct afsloot op Linux/Android. Gefixt in `db0aee1`.
3. **[Rule 1 - Bug]** `tests/unit/test_soundtrack.py::test_bind_current_music_appends_and_resolves_name`: verwachtte `image: ""` terwijl de mock `images: [{"url": "https://i.scdn.co/image/boss"}]` teruggaf. Gefixt in `db0aee1`.
4. **Remaining gap (honest reporting):** De volledige `py_modules/features`-laag (27 modules, 7.047 stmts / 2.698 branches) is in deze sessie naar 79.27% getild. De resterende openstaande gaps zitten vooral in de grote modules (`cutscene.py`, `dock.py`, `eco.py`, `equalizer.py`, `ha_emitter.py`, `local_music/metadata.py`, `romanize.py`, `safe_mode.py`, `soundtrack.py`, `spectrum.py`, `stats.py`, `voice/models.py`, `voice/recorder.py`, `voice/service.py`, `backup.py`). De ratchet-floor voor `features` blijft daarom eerlijk op `79.0` tot een vervolgslag deze modules verder naar 100% trekt.

## Verification

- `python3 -m pytest tests/unit/test_fake_clock.py -q` → **5 passed in 0.34s**
- `python3 scripts/check_test_theater.py --check-sleeps` → **PASSED**
- `python3 scripts/check_test_theater.py` → **PASSED (6 checks)**
- `python3 -m pytest tests/unit/test_rpc_layer_coverage.py --cov=py_modules/rpc --cov-branch` → **100.00% (17 passed)**
- `python3 -m pytest <28 feature test files> --cov=py_modules/features --cov-branch` → **501 passed, 79.27% combined**

## Self-Check: PASSED
