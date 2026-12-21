---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 05
subsystem: testing
tags: [pytest, test-theater, coverage, private-patch-ratchet, conftest, seams]
requires:
  - phase: 50-02
    provides: scripts/check_test_theater.py en 50-THEATER-MAPPING.md
provides:
  - Assert-dragende gedragstests in tests/unit/test_core_behavior.py en tests/unit/test_domains_behavior.py
  - Centrale decky-stub in tests/conftest.py met DECKY_PLUGIN_LOG_DIR en DECKY_PLUGIN_VERSION
  - Gedeelde helper tests/helpers/__init__.py (make_decky_stub)
  - Private-patch ratchet contracttest in tests/unit/test_private_patch_seams.py
affects: [50-06, 50-07, 50-08]
tech-stack:
  added: []
  patterns:
    - Centrale conftest-stub zonder redundant sys.modules-gedrag per testbestand
    - Krimpen-only theater-allowlists met exacte repo-tellingen geborgd door pytest
key-files:
  created:
    - tests/unit/test_core_behavior.py
    - tests/unit/test_domains_behavior.py
    - tests/helpers/__init__.py
    - tests/unit/test_private_patch_seams.py
  modified:
    - tests/conftest.py
    - scripts/check_test_theater.py
    - py_modules/domains/playback/controls.py
    - .planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-THEATER-MAPPING.md
    - tests/unit/test_app_context.py
    - tests/unit/test_backup.py
    - tests/unit/test_connect_hub.py
    - tests/unit/test_core_coverage_38.py
    - tests/unit/test_device_and_engine.py
    - tests/unit/test_images.py
    - tests/unit/test_lyrics_2.py
    - tests/unit/test_pinned_playlists.py
    - tests/unit/test_py_modules.py
    - tests/unit/test_rate_limiter_scheduler.py
    - tests/unit/test_stats.py
    - tests/unit/test_supervisor.py
    - tests/unit/test_token_refresh.py
    - tests/unit/test_vdf_parser.py
    - tests/unit/test_voice_search_service.py
  deleted:
    - tests/unit/test_century_coverage.py
key-decisions:
  - "Pre-existing test_429_breaker_capped_at_60s / retry_after / volume / soundtrack failures niet buiten scope aangepast; de 5 betreffende bestanden blijven in ALLOWLIST_SYS_MODULES met eigenaar-plan 50-06/50-07/50-08."
  - "Ontbrekende power_gov = getattr(plugin, '_power_governor', None) in play_tracks() hersteld (Rule 1 bugfix)."
metrics:
  duration: 13m
  completed_date: "2026-12-21"
status: complete
actuals:
  tokens: 24014
  tasks: 3
  commits: 3
  plan_head_before: 281add8f1d22560976dd8fecbd016db0e6580c7e
  plan_head_after: bd330933e6439b55335055aabd2038498dedfdef
---

# Phase 50 Plan 05: Century-coverage, private-patches en cross-test imports opruimen Summary

`test_century_coverage.py` (719 regels) gesplitst naar assert-dragende laagtests (`test_core_behavior.py`, `test_domains_behavior.py`), 11 redundante `sys.modules` `decky`-stubs gecentraliseerd in `tests/conftest.py`, alle 7 no-assert tests plus 2 stale `skipTest`-guards opgelost, en de private-patch ratchet geborgd met `test_private_patch_seams.py`.

## Taken & Commits

| Task | Omschrijving | Commit |
|------|--------------|--------|
| 1 | `test_century_coverage.py` gesplitst naar `test_core_behavior.py` en `test_domains_behavior.py`, verwijderd + mapping bijgewerkt | `dde0cff` |
| 2 | `decky`-stub gecentraliseerd in `tests/conftest.py`, `tests/helpers/__init__.py` toegevoegd, 11 `sys.modules`-mutaties verwijderd, 7 no-assert tests + 2 stale skips gefikst, `ALLOWLIST_NO_ASSERT` geleegd | `337e4ab` |
| 3 | `tests/unit/test_private_patch_seams.py` toegevoegd om private-patch ratchet, cross-test imports, `sys.modules` en no-assert checks te borgen | `bd33093` |

## Meetbare afbouw (TEST-07 / TEST-12)

| Categorie | Voor 50-05 | Na 50-05 | Delta |
|-----------|-----------|----------|-------|
| `tests/unit/test_century_coverage.py` | 1 bestand (719 r., 7 methods) | 0 (verwijderd) | -1 bestand |
| `ALLOWLIST_PRIVATE_PATCH` | 872 over 68 bestanden | 864 over 67 bestanden | -8 ongemotiveerde patches |
| `ALLOWLIST_NO_ASSERT` | 7 functies (6 bestanden) | 0 | -7 (100% opgelost) |
| `ALLOWLIST_SYS_MODULES` | 17 bestanden | 6 bestanden | -11 |
| Stale `skipTest` in `test_images.py` | 2 | 0 | -2 |

Resterende 6 `ALLOWLIST_SYS_MODULES`-entries zijn expliciet toegewezen:
- `tests/e2e/test_e2e_requirements.py` → plan 50-04
- `tests/unit/test_soundtrack.py` → plan 50-06 (pre-existing `test_bind_current_music_appends_and_resolves_name` failure)
- `tests/integration/test_spotify.py` → plan 50-07 (pre-existing `test_429_breaker_capped_at_60s` failure)
- `tests/unit/test_discovery.py` → plan 50-08 (pre-existing `retry_after` cap failure)
- `tests/unit/test_domain_playback_audio_coverage_38.py` → plan 50-08 (pre-existing volume/radio failures)
- `tests/unit/test_volume.py` → plan 50-08 (pre-existing `boost_pa_volume` failures)

## Verificatie

- `python3 -m pytest tests/unit/test_core_behavior.py tests/unit/test_domains_behavior.py -q` → **28 passed** (16.86s)
- `python3 -m pytest tests/unit/test_images.py tests/unit/test_token_refresh.py tests/unit/test_supervisor.py tests/unit/test_voice_search_service.py tests/unit/test_core_coverage_38.py -q` → **81 passed, 32 subtests passed** (5.79s)
- `python3 -m pytest tests/unit/test_py_modules.py tests/unit/test_private_patch_seams.py -q` → **40 passed, 75 subtests passed** (3.85s)
- `python3 scripts/check_test_theater.py` → **Test theater gate (6 checks) PASSED.**
- Pre-commit hooks: alle 3 commits zonder `--no-verify` geslaagd (Task 1: 83 passed; Task 2: 261 passed, 40 subtests passed; Task 3: 64 passed, 67 subtests passed).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Missing `power_gov` lookup in `py_modules/domains/playback/controls.py:play_tracks()`**
- **Found during:** Task 2 (`test_py_modules.py` pre-commit hook)
- **Issue:** `play_tracks()` referenced `power_gov` on 404 fallback without calling `getattr(plugin, "_power_governor", None)`, raising `NameError: name 'power_gov' is not defined` (every other function in `controls.py` defined it).
- **Fix:** Added `power_gov = getattr(plugin, "_power_governor", None)` before line 688.
- **Files modified:** `py_modules/domains/playback/controls.py`
- **Commit:** `337e4ab`

### Deferred Pre-existing Failures (buiten 50-05 scope)

- `tests/unit/test_features.py::DeckifyFeatureTests::test_sleep_timer_cancel_mid_fade_restores_half_second` (`release_sleep_lock` awaited 0 times) → plan 50-06
- `tests/unit/test_soundtrack.py::TestPluginRpc::test_bind_current_music_appends_and_resolves_name` → plan 50-06
- `tests/integration/test_spotify.py::TestSpotifyApiRateLimiterAndCache::test_429_breaker_capped_at_60s` (`999.0 != 60.0`) → plan 50-07
- `tests/unit/test_discovery.py::TestDiscoveryCacheAndResilience::test_circuit_breaker_exponential_backoff_retry_after_and_concurrency` (`120.5 != 60.0`) → plan 50-08
- `tests/unit/test_domain_playback_audio_coverage_38.py` en `tests/unit/test_volume.py` (`boost_pa_volume` / radio) → plan 50-08

## Self-Check: PASSED

Alle aangemaakte bestanden en commit-hashes (`dde0cff`, `337e4ab`, `bd33093`) bestaan en `tests/unit/test_century_coverage.py` is verwijderd.
