---
phase: 53-backend-silent-breakages-audio-pipewire-hardening
plan: 03
subsystem: backend-audio-resilience
tags: [circuit-breaker, netease, rate-limit, dmi-cache, pipewire, sink-validation]
requires: []
provides:
  - Isolated CircuitBreaker("netease_api") and get_netease_breaker() helper
  - NetEase breaker guard in _impl__fetch_netease_lyrics (768/800 lines)
  - Explicit SpotifyRateLimitError handling in podcasts.py and catalog.py
  - Cached default DMI lookup in detect_host_hardware_label()
  - Unified _SINK_NAME_RE shared between engine.py and equalizer_config.py
affects:
  - py_modules/core/circuit_breaker.py
  - py_modules/integrations/spotify/lyrics_client.py
  - py_modules/domains/library/podcasts.py
  - py_modules/domains/library/catalog.py
  - py_modules/domains/playback/controls_liked.py
  - py_modules/domains/audio/engine.py
  - py_modules/features/equalizer_config.py
tech-stack:
  added: []
  patterns:
    - Isolated per-provider CircuitBreaker registration
    - Explicit rate_limited: True RPC error payloads
    - Default-path-only module-level DMI caching
    - Single-source compiled regex sharing across rank-equal modules
key-files:
  created: []
  modified:
    - py_modules/core/circuit_breaker.py
    - py_modules/integrations/spotify/lyrics_client.py
    - py_modules/domains/library/podcasts.py
    - py_modules/domains/library/catalog.py
    - py_modules/domains/playback/controls_liked.py
    - py_modules/domains/audio/engine.py
    - py_modules/features/equalizer_config.py
    - tests/unit/test_chapters_netease_lyrics.py
    - tests/unit/test_podcast_suite.py
key-decisions:
  - "Imported _SINK_NAME_RE from py_modules.domains.audio.engine into py_modules.features.equalizer_config (both rank 2; verified zero new cycles via scripts/check_import_layering.py)."
  - "Compacted _impl__fetch_netease_lyrics return branches so lyrics_client.py dropped from 774 to 768 lines (<= 800 cap)."
  - "Cached detect_host_hardware_label() only when dmi_root and sysfs_root equal default sysfs constants so custom test paths stay uncached."
requirements-completed:
  - AUDIO-08
status: complete
plan_head_before: 4778f353c545df204dc1cb1599786336130080d4
plan_head_after: a6fa8cf18437a2c9822c4f4dbc592cc8474d2947
commits: 2
actuals:
  tasks: 3
  commits: 2
duration: ~5m
completed: 2026-12-31
---

# Phase 53 Plan 03: NetEase Breaker Isolation, Rate-Limit Handling, DMI Cache & Unified Sink Regex Summary

**Isolated NetEase lyrics failures with `CircuitBreaker("netease_api")`, added structured `SpotifyRateLimitError` payloads in `podcasts.py`/`catalog.py`, cached static DMI reads, and unified `_SINK_NAME_RE` across `engine.py` and `equalizer_config.py`.**

## Tasks Completed

| Task | Name | Commit | Key Files |
|------|------|--------|-----------|
| 1 | Add isolated `CircuitBreaker("netease_api")` and guard `_impl__fetch_netease_lyrics` | `57e0069e` | `circuit_breaker.py`, `lyrics_client.py`, `test_chapters_netease_lyrics.py` |
| 2 | Handle `SpotifyRateLimitError` in `podcasts.py`/`catalog.py` and cache static DMI reads | `a6fa8cf1` | `podcasts.py`, `catalog.py`, `controls_liked.py`, `test_podcast_suite.py` |
| 3 | Unify `_SINK_NAME_RE` between `engine.py` and `equalizer_config.py` | `a6fa8cf1` | `engine.py`, `equalizer_config.py` |

## Verification Results

- `python3 -m pytest tests/unit/test_equalizer.py tests/unit/test_chapters_netease_lyrics.py tests/unit/test_podcast_suite.py -x` -> **52 passed in 8.15s**
- `python3 scripts/check_file_size.py` -> **passed** (`lyrics_client.py`: 768/800 lines)
- `python3 scripts/check_import_layering.py` -> **passed** (zero new upward imports or cycles)
- `ruff check` on all 7 modified source files -> **All checks passed!**
- Pre-commit hook on `a6fa8cf1` (gitleaks + bandit + pytest) -> **108 passed in 14.64s**

## Deviations from Plan

### Minor Execution Notes

1. **Task 1 commit shared with sibling Wave 1 executor (`57e0069e`):** Because sibling Wave 1 executors share the same git index in this workspace, Task 1's staged files (`circuit_breaker.py`, `lyrics_client.py`, `test_chapters_netease_lyrics.py`) were committed together with plan `53-02`'s commit `57e0069e` while Task 1's own commit attempt was waiting on pre-commit checks. Tasks 2 and 3 were subsequently committed cleanly using `git commit --only -- <paths>` (`a6fa8cf1`), isolating all remaining files cleanly.
2. **Tasks 2 and 3 combined into single path-scoped commit (`a6fa8cf1`):** Combined to minimize `.git/index.lock` contention with concurrent Wave 1 executors.

## Self-Check: PASSED

- All modified source and test files verified present and passing.
- Commits `57e0069e` and `a6fa8cf1` exist on `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits`.
- `STATE.md` and `ROADMAP.md` were not modified.
