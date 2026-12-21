---
phase: 50
plan: 04
subsystem: testing
tags: [e2e-migration, test-theater, fuzzing, kill-switch, test-04, test-06, test-13]
status: complete
requires:
  - 50-02
  - 50-05
  - 50-13
provides:
  - "tests/integration/test_e2e_behavior.py replacing tests/e2e/test_e2e_requirements.py (21 behavior tests, 0 real sleeps, 0 sys.modules mutations)"
  - "tests/unit/test_kill_switch_behavior.py verifying per-feature FeatureRegistry isolation and quarantine"
  - "src/core/fuzz.test.ts feeding real fuzzed untrusted payloads into invokeValidated with console.log removed"
  - "50-THEATER-MAPPING.md updated with final status for all test_e2e_requirements.py rules"
affects:
  - 50-10
  - 50-11
  - 50-14
  - 50-15
tech-stack:
  added: []
  patterns:
    - "Event-loop yield predicate helper (_wait_for_predicate) replacing real asyncio.sleep in async integration tests"
    - "Hoisted mutable mock return container in Vitest property-based fuzz tests"
key-files:
  created:
    - tests/integration/test_e2e_behavior.py
    - tests/unit/test_kill_switch_behavior.py
  modified:
    - src/core/fuzz.test.ts
    - .planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-THEATER-MAPPING.md
  deleted:
    - tests/e2e/test_e2e_requirements.py
key-decisions:
  - "50-04: Combined Task 1 and Task 2 into one atomic commit (9b56de4) because pre-commit pytest failed on pre-existing brittle grep test_r10_gamepad_x_button_toggles_focused_track_like inside tests/e2e/test_e2e_requirements.py; removing it enabled green hooks without --no-verify"
  - "50-04: Kept CI/release YAML grep rules in 50-THEATER-MAPPING.md explicitly marked verwezen-naar-50-13 (open) per acceptance criteria (50-13 covers compliance/file-size/import-layering, not YAML workflow assertions)"
  - "50-04: Enforced HTTPS allowlist acceptance and HTTP rejection (http://img.jpg -> None) in R5 artist image_url test to reflect Phase 47 security hardening"
plan_head_before: 657062374ab9e0c54f60636605e5a9f809eec072
plan_head_after: e67be8b89966f47f6c9d66c0d1568bdb332b9252
commits: 2
actuals:
  tokens: 13800
  tasks: 3
  commits: 2
duration: 8m
completed: 2026-12-21
---

# Phase 50 Plan 04: `test_e2e_requirements.py` Herscheven & TEST-06 Fixes Summary

De 1939-regelige file-grep suite `tests/e2e/test_e2e_requirements.py` is vervangen door echte gedragstests in `tests/integration/test_e2e_behavior.py` en verwijderd (TEST-04, D-01); de kill-switch en `invokeValidated` fuzz-defecten zijn opgelost en `console.log` is verwijderd uit `src/core/fuzz.test.ts` (TEST-06, TEST-13).

## Completed Tasks

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 & 2 | `test_e2e_requirements.py` herschrijven naar gedragstests (core/contracts/domains + features/integrations/rpc/main) en verwijderen | `9b56de4` | `tests/integration/test_e2e_behavior.py`, `tests/e2e/test_e2e_requirements.py` (verwijderd), `50-THEATER-MAPPING.md` |
| 3 | Kill-switch isolatie, echte untrusted fuzzing en `console.log` verwijdering | `e67be8b` | `src/core/fuzz.test.ts`, `tests/unit/test_kill_switch_behavior.py` |

## Verification Results

- `python3 -m pytest tests/unit/test_kill_switch_behavior.py tests/integration/test_e2e_behavior.py tests/e2e -q` -> **25 passed in 6.05s**
- `test ! -e tests/e2e/test_e2e_requirements.py` -> **PASSED**
- `python3 scripts/check_test_theater.py` -> **Test theater gate (6 checks) PASSED.**
- `python3 scripts/check_test_theater.py --check-sleeps` -> **Test sleep gate PASSED.**
- `python3 scripts/check_file_size.py` -> **File-size budget check passed.**
- `pnpm exec vitest run src/core/fuzz.test.ts` -> **4 passed** (met echte untrusted payloads i.p.v. `null`)
- `! grep -q "console.log" src/core/fuzz.test.ts` -> **PASSED**
- Pre-commit hooks (gitleaks, eslint, `tsc --noEmit`, vitest, pytest) -> **PASSED** zonder `--no-verify` (commit 1: 76 passed; commit 2: 4 vitest + 59 pytest passed)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Pre-commit pytest faalde op bestaand theater in `tests/e2e/test_e2e_requirements.py`**
- **Found during:** Task 1 commit
- **Issue:** `test_r10_gamepad_x_button_toggles_focused_track_like` (brittle file-grep op `DeckifyExpandedModal.tsx`) en `test_r5_search_spotify_artists_payload_structure` (`http://img.jpg`) faalden in het oude bestand, waardoor een tussentijdse commit van Task 1 niet door de pre-commit hook kwam zonder `--no-verify`.
- **Fix:** Task 1 en Task 2 samengevoegd tot één atomaire commit (`9b56de4`) waarin `tests/e2e/test_e2e_requirements.py` direct volledig is vervangen door `tests/integration/test_e2e_behavior.py` en verwijderd.
- **Files modified:** `tests/integration/test_e2e_behavior.py`, `tests/e2e/test_e2e_requirements.py`, `50-THEATER-MAPPING.md`
- **Commit:** `9b56de4`

**2. [Rule 1 - Bug] R5 artist `image_url` test verwachtte onveilige `http://` URL**
- **Found during:** Task 1 verificatie
- **Issue:** Na Phase 47 security hardening accepteert `_image_url` alleen HTTPS allowlist URL's en retourneert `None` voor `http://img.jpg`.
- **Fix:** `test_r5_search_categories_likes_limits_and_boundaries` test nu beide: geldige `https://i.scdn.co/image/artist.jpg` wordt geaccepteerd én onveilige `http://img.jpg` wordt afgewezen (`None`).
- **Commit:** `9b56de4`

**3. [Rule 3 - Note] `featureKillSwitches.test.tsx` reeds verhuisd in plan 50-09**
- Plan `50-09` (reeds op `HEAD`) heeft `tests/unit/featureKillSwitches.test.tsx` verhuisd naar `src/features/featureKillSwitches.test.tsx`, gemigreerd naar RTL en de ESLint-cap verlaagd van `118` naar `95`. Dit plan voegt de Python-kant (`tests/unit/test_kill_switch_behavior.py`) toe.

## Known Stubs

None.

## Self-Check: PASSED

- `tests/integration/test_e2e_behavior.py` FOUND
- `tests/unit/test_kill_switch_behavior.py` FOUND
- `tests/e2e/test_e2e_requirements.py` DELETED
- `src/core/fuzz.test.ts` updated (0 `console.log`, real untrusted fuzzing)
- Commits `9b56de4` and `e67be8b` FOUND on HEAD
