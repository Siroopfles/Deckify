---
phase: 51-ci-gate-recovery-preemptive-backend-splits
plan: 02
subsystem: ci-gates
tags: [ci, parity, ruff, test-theater, todos]
provides:
  - durable scripts/test_parity_baseline.json baseline outside .planning/phases/
  - wrapped resilience_bookmarks.py:290 signature (<= 120 chars)
  - empty ALLOWLIST_CONSOLE_LOG in scripts/check_test_theater.py
  - archived stale todos in .planning/todos/done/ (20 -> 23)
  - zero ruff errors repo-wide verified with ruff 0.17.7
affects: [51-03, release-workflow]
tech-stack:
  added: []
  patterns: [durable-ci-baseline, single-archive-dir]
key-files:
  created:
    - scripts/test_parity_baseline.json
  modified:
    - scripts/check_test_parity.py
    - tests/unit/test_check_test_parity.py
    - py_modules/core/resilience_bookmarks.py
    - scripts/check_test_theater.py
    - py_modules/domains/audio/lifecycle.py
    - py_modules/domains/playback/local_player.py
    - py_modules/features/backup.py
    - py_modules/features/equalizer.py
    - py_modules/features/soundtrack.py
    - py_modules/integrations/cdp/discovery.py
    - py_modules/integrations/cdp/player.py
    - py_modules/integrations/spotify/oauth_html.py
    - py_modules/integrations/spotify/oauth_server.py
key-decisions:
  - "Archived all 3 stale todos into existing .planning/todos/done/ (20 -> 23 files) rather than creating a duplicate .planning/todos/completed/ directory (D-09 reconciliation)."
  - "Installed static ruff 0.17.7 binary (aarch64-unknown-linux-musl) into /usr/local/bin/ruff matching requirements-dev.txt so Task 4 could be executed and verified directly."
patterns-established:
  - "CI baselines live directly under scripts/ alongside bench_baseline.json and coverage_ratchet.json."
requirements-completed: [CI-02, CI-05]
completed: 2026-12-30
---

# Phase 51 Plan 02: CI Gate Recovery & Stale Todo Archive Summary

**Recovered `check_test_parity.py` with a durable baseline in `scripts/test_parity_baseline.json`, wrapped `resilience_bookmarks.py:290` under 120 chars, emptied `ALLOWLIST_CONSOLE_LOG`, archived all 3 stale todos into `.planning/todos/done/`, and fixed all 9 remaining `ruff` errors to achieve `ruff check .` exit 0.**

## Accomplishments

- **Task 1 (`6d5afd66`):** Relocated `DEFAULT_BASELINE` in `scripts/check_test_parity.py` to `scripts/test_parity_baseline.json`, updated `tests/unit/test_check_test_parity.py`, and generated a fresh snapshot (`python=(2564/2564 cases, 12682/12682 assertions)`, `vitest=(1654/1654 cases, 8774/8774 assertions)`).
- **Task 2 (`80e41920`):** Wrapped `async def _invoke_play_tracks` in `py_modules/core/resilience_bookmarks.py:290` across multiple lines (`<= 120` chars) preserving `# pragma: no cover -- overridden` on the `def` line; removed stale `"src/core/fuzz.test.ts": 1` from `ALLOWLIST_CONSOLE_LOG` in `scripts/check_test_theater.py`.
- **Task 3 (`d0466857`):** Archived all 3 stale todos via `git mv` into `.planning/todos/done/` (`20 -> 23` files, `.planning/todos/pending/` empty) with resolved/superseded frontmatter notes.
- **Task 4 (`450d33b0`):** Installed `ruff 0.17.7` static binary at `/usr/local/bin/ruff` (matching `requirements-dev.txt`). Ran `ruff check --fix . && ruff check .`: **9 errors found, 9 fixed, 0 remaining (`All checks passed!`)**. Re-verified `check_file_size.py` and `check_import_layering.py` (both exit 0; `lifecycle.py` 535 lines, `oauth_server.py` 630 lines).

## Task Commits

1. **Task 1:** `6d5afd66` — relocate `check_test_parity.py` default baseline to `scripts/test_parity_baseline.json`
2. **Task 2:** `80e41920` — wrap `resilience_bookmarks.py` E501 and remove stale `fuzz.test.ts` allowlist entry
3. **Task 3:** `d0466857` — archive 3 stale todos to `.planning/todos/done/`
4. **Task 4:** `450d33b0` — auto-fix 9 `ruff` errors (`F401`/`I001`/`UP012`) with `ruff 0.17.7`

## Verification

- `python3 scripts/check_test_parity.py` → exit `0`
- `python3 -m pytest tests/unit/test_check_test_parity.py` → `5 passed in 0.41s`
- `python3 scripts/check_test_theater.py` → `Test theater gate (6 checks) PASSED.`
- `ruff check .` → `All checks passed!` (exit `0`)
- `python3 scripts/check_file_size.py` → `File-size budget check passed.` (exit `0`)
- `python3 scripts/check_import_layering.py` → `Import-layering check passed.` (exit `0`)
- Pre-commit hook on `450d33b0` → `gitleaks` no leaks found, `bandit` passed, `55 passed in 21.66s`

## Deviations from Plan

- **D-09 reconciliation:** Used the existing `.planning/todos/done/` archive directory (20 existing files → 23) instead of creating a duplicate `.planning/todos/completed/` directory.
- **Task 4 unblocked locally:** User requested installing `ruff`; installed the official `0.17.7` `aarch64-unknown-linux-musl` binary to `/usr/local/bin/ruff` and ran the auto-fix and check directly.

## Self-Check: PASSED
