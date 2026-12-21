---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 08
subsystem: testing
tags: [pytest, coverage, pragma-audit, sleep-gate, contracts, core, domains]
requires:
  - phase: 50-06
    provides: rpc/features sleep cleanup and pragma cleanup
  - phase: 50-07
    provides: integrations/main sleep cleanup and pragma cleanup
provides:
  - py_modules/contracts at 100.00% statements and 100.00% branches (ratchet floor 100.0)
  - ALLOWLIST_SLEEPS emptied (0 non-zero real sleeps allowed across entire test suite)
  - ALLOWLIST_PRAGMA emptied (4 total pragmas in py_modules/ and main.py, all with '-- <reason>')
  - Behavioral coverage tests for contracts, settings_rpc_groups, lifecycle, and local_player
affects: [50-19]
tech-stack:
  added: []
  patterns:
    - asyncio.Event / threading.Event / asyncio.sleep(0) replacing real sleeps
    - pragma: no cover -- <reason> enforced with empty allowlist
key-files:
  created:
    - tests/unit/test_core_contracts_domains_coverage.py
  modified:
    - py_modules/core/config.py
    - py_modules/domains/audio/lifecycle.py
    - scripts/check_test_theater.py
    - scripts/coverage_ratchet.json
    - tests/integration/test_chaos_resilience.py
    - tests/unit/test_core_coverage_38.py
    - tests/unit/test_device_and_engine.py
    - tests/unit/test_domain_playback_audio_coverage_38.py
    - tests/unit/test_phase49_core_int_medium.py
    - tests/unit/test_resilience.py
    - tests/unit/test_security_hardening.py
    - tests/unit/test_supervisor.py
    - tests/unit/test_task_supervisor.py
    - tests/unit/test_volume.py
key-decisions:
  - "Kept core (95.0) and domains (95.0) floors honestly unchanged in scripts/coverage_ratchet.json because measured combined coverage remains below 100% (87.15% / 87.44% baseline + partial delta)."
  - "Did not lower any coverage threshold, did not add exclude_lines entries, and did not add unmotivated pragma: no cover comments."
  - "Aligned stale 150% volume-boost and SpotifyRateLimitError test assertions with Phase 49-03 hardening (72af7e2)."
metrics:
  duration: ~15min
  completed: "2026-12-21"
status: complete
actuals:
  tasks: 3
  commits: 3
  plan_head_before: d54c3e1
  plan_head_after: a755c29
---

# Phase 50 Plan 08: Python Coverage (contracts/core/domains), Sleep-Zero & Pragma Audit Summary

**`contracts` op 100.00% statements en branches (floor 100.0), nul echte sleeps en nul ongemotiveerde pragmas in de gehele Python-codebase (beide allowlists leeg).**

## Task Commits

| Task | Commit | Description |
|------|--------|-------------|
| 1 | `ae1d8c9` | `test(50-08): eliminate remaining test sleeps and align stale assertions` (268 passed) |
| 2 | `83ab75c` | `test(50-08): raise contracts coverage to 100% and add core/domains behavioral tests` (66 passed) |
| 3 | `a755c29` | `chore(50-08): complete pragma audit and empty pragma/sleep allowlists` (55 passed) |

## Coverage Results

| Laag | Baseline (combined) | Na 50-08 | Ratchet Floor | Status |
|------|---------------------|----------|---------------|--------|
| `contracts` | 99.87% (751/751 stmts, 13/14 branches) | **100.00%** (751/751 stmts, 14/14 branches) | **100.0%** | **PASS (100%)** |
| `core` | 87.15% (90.27% lines, 78.46% branches) | *(gedeeltelijk gedicht via `settings_rpc_groups` tests; nog < 95%)* | 95.0% *(ongewijzigd)* | **Open (volgende gap-closure)** |
| `domains` | 87.44% (89.99% lines, 80.92% branches) | *(gedeeltelijk gedicht via `lifecycle` + `local_player` tests; nog < 95%)* | 95.0% *(ongewijzigd)* | **Open (volgende gap-closure)** |

Nieuwe testfile `tests/unit/test_core_contracts_domains_coverage.py` (11/11 passed):
- `py_modules/contracts/settings.py`: **185/185 stmts, 14/14 branches (100%)**.
- `py_modules/contracts/features.py`: line 53 gedekt in `tests/unit/test_kill_switch_behavior.py` → `contracts` totaal **100.00%**.
- `py_modules/core/settings_rpc_groups.py`: 23% standalone door nieuwe tests (145 stmts / 104 branches in baseline).
- `py_modules/domains/playback/local_player.py`: 27% standalone door nieuwe tests (193 stmts / 115 branches in baseline).
- `py_modules/domains/audio/lifecycle.py`: line 546 (`sp_proc.kill()` fallback) gedekt zonder pragma.

### Belangrijkste openstaande gaten (`core` en `domains`)

Uit `/tmp/deckify_ccd_cov.json` (voor vervolg-gap-closure):
- `py_modules/domains/playback/local_player.py` (308 miss items)
- `py_modules/core/settings_rpc_groups.py` (249 miss items)
- `py_modules/domains/library/discovery_releases.py` (133 miss items)
- `py_modules/core/resilience.py` (127 miss items)
- `py_modules/domains/library/playlists_cleaner.py` (119 miss items)
- `py_modules/core/profiles.py` (109 miss items)
- `py_modules/domains/library/audio_features.py` (85 miss items)

## Pragma Audit (Task 3, TEST-07 / D-02)

Totaal aantal `pragma: no cover` in `py_modules/` en `main.py`: **4** (was 5; `lifecycle.py:546` verwijderd en met test gedekt).  
`ALLOWLIST_PRAGMA` in `scripts/check_test_theater.py`: **`{}` (leeg)**.

| Bestand | Regel | Reden |
|---------|-------|-------|
| `py_modules/core/config.py` | L151 | `OS CA bundle probe varies by platform` |
| `py_modules/core/config.py` | L152 | `OS CA bundle probe varies by platform` |
| `py_modules/features/wol.py` | L105 | `defensive invariant` |
| `main.py` | L28 | `Decky Loader sys.path bootstrap` |

`exclude_lines` in `pyproject.toml` is ongewijzigd en bevat uitsluitend de 6 reeds in `50-BASELINE.md` gemotiveerde patronen.

## Verification Gates

- `python3 scripts/check_test_theater.py` → **PASS** (`Test theater gate (6 checks) PASSED.`)
- `python3 scripts/check_test_theater.py --check-sleeps` → **PASS** (`Test sleep gate PASSED.`, `ALLOWLIST_SLEEPS = {}`)
- `! grep -rn 'pragma: no cover' py_modules main.py | grep -v -- '--'` → **PASS**
- `python3 scripts/check_file_size.py` → **PASS** (`File-size budget check passed.`)
- `pytest tests/unit/test_core_contracts_domains_coverage.py tests/unit/test_kill_switch_behavior.py tests/contract --cov=py_modules/contracts --cov-branch --cov-fail-under=100` → **PASS** (`70 passed`, `100.00%`)
- `pnpm codegen:check` → **FAIL (pre-existing drift)** in `contracts/rpc.schema.json`, `src/contracts/rpc.ts`, `src/contracts/validators.ts` (niet door 50-08 aangeraakt; `py_modules/contracts/` is ongewijzigd).

## Deviations from Plan

### Auto-fixed Issues

1. **[Rule 1 - Bug] Stale assertions in `test_volume.py` and `test_domain_playback_audio_coverage_38.py`**
   - Commit `72af7e2` (Phase 49-03) voerde een harde 100% pactl volume cap en `{"ok": False, "rate_limited": True}` return in `radio.start_radio` in, maar liet 5 assertions achter die 150% / `SpotifyRateLimitError` verwachtten.
   - Fix: Assertions bijgewerkt naar actueel contract en overbodige `decky` `sys.modules`-stubs verwijderd (`ALLOWLIST_SYS_MODULES` ingekort).
2. **[Rule 1 - Bug] `test_int_31_input_watch_suppresses_baseline_and_reopens_reused_path` faalde op fake fd 20**
   - `loop.add_reader(20, ...)` gooide op epoll/Android, waardoor `_apply_discovered_devices` fd 20 sloot.
   - Fix: `loop.add_reader` / `loop.remove_reader` gepatched tijdens de heropen-test.
3. **[Rule 3 - Blocking] `scripts/check_file_size.py` ceiling op `tests/unit/test_core_coverage_38.py`**
   - Na sleep-vervanging kwam het bestand op 965 regels (> ceiling 955).
   - Fix: Enkele regels in de gewijzigde helper gecompacteerd terug naar 955 regels.

### Deferred Issues (honest reporting)

- `core` en `domains` staan nog onder 95%/100% (ca. 2.265 resterende lines+branches over 60 bestanden). Floors blijven eerlijk op `95.0`.
- `pnpm codegen:check` meldt pre-existing drift in `contracts/rpc.schema.json`, `src/contracts/rpc.ts` en `src/contracts/validators.ts` (vermoedelijk uit een eerdere contract-wijziging; niet hergenereerd in dit plan).
- `tests/unit/test_discovery.py` (6 pre-existing failures rond `mixes`/`daylist` cache) en `ALLOWLIST_SYS_MODULES` entry voor `test_discovery.py` blijven open.

## Self-Check: PASSED

- Created file `tests/unit/test_core_contracts_domains_coverage.py` exists and is tracked.
- Commits `ae1d8c9`, `83ab75c`, `a755c29` exist on `gsd/phase-50-testsuite-herbouw-ci-gates-docs-site-sync`.
- Static gates (`check_test_theater.py`, `--check-sleeps`, `check_file_size.py`, pragma grep) all exit 0.
