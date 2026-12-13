---
phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
plan: 02
subsystem: testing
tags: [vitest, unittest, test-pyramid, assertion-parity, coverage]
requires:
  - phase: 37-01
    provides: Pyramid directories (tests/{unit,contract,integration,e2e}/) and modular app structure
provides:
  - AST/regex test-case and assertion parity gate (scripts/check_test_parity.py)
  - Vitest configuration with >= 95% core coverage thresholds (vitest.config.ts)
  - Feature-owned frontend test suites replacing src/index.test.tsx and src/components/DeckifyExpandedModal.test.tsx
  - Pyramid-organized legacy Python test suites under tests/{unit,contract,integration,e2e}/
affects: [ci-gates, verification-pyramid, coverage-thresholds]
tech-stack:
  added: [vitest.config.ts]
  patterns: [assertion-parity-baseline, feature-owned-test-suites, pyramid-test-layout]
key-files:
  created:
    - scripts/check_test_parity.py
    - vitest.config.ts
    - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/test-parity-baseline.json
    - src/app/qam/QuickAccessMenu.test.tsx
    - src/app/overlay/DeckifyOverlayWrapper.test.tsx
    - src/core/pluginRuntime.test.tsx
    - src/app/modal/DeckifyExpandedModal.test.tsx
    - src/app/modal/DeckifyExpandedModal.tabs.test.tsx
  modified:
    - src/chords.test.ts
    - src/components/SilentBanner.test.tsx
    - src/components/tabs/ChordBindingsCard.test.tsx
    - src/components/tabs/SettingsTab.test.tsx
    - tests/unit/test_app_context.py
    - tests/unit/test_connect_hub.py
    - tests/unit/test_uninstall.py
    - tests/contract/test_chord_settings.py
    - tests/contract/test_plugin_api.py
    - tests/integration/test_cdp_bridge.py
    - tests/integration/test_input_watch.py
    - tests/integration/test_mpris.py
    - tests/integration/test_spotify.py
    - tests/e2e/test_e2e_requirements.py
decisions:
  - "Split DeckifyExpandedModal.test.tsx tab-integration blocks into src/app/modal/DeckifyExpandedModal.tabs.test.tsx so modal-level React/Decky mocks do not collide with standalone tab unit tests in src/components/tabs/."
  - "Use sys.modules.setdefault('decky', ...) in tests/unit/test_app_context.py so unittest discover shares a single decky mock instance across all unit test modules."
metrics:
  duration: 36m 24s
  completed: 2026-12-07
status: complete
commits: 3
plan_head_before: 1a565aff253c006f10a4cc796121129885b560ea
plan_head_after: 57539b5ced673c628f983a2cc7682b09a1ac8eae
actuals:
  tokens: 48000
  tasks: 3
  commits: 3
requirements-completed: [TEST-01]
---

# Phase 37 Plan 02: Verification Pyramid & Test Monolith Split Summary

**Decomposed frontend test monoliths (`src/index.test.tsx`, `src/components/DeckifyExpandedModal.test.tsx`) and 47 legacy Python root tests into the modular verification pyramid with 100% assertion parity (`988/988` Python cases, `542/542` Vitest cases) and `>= 95%` core coverage thresholds in `vitest.config.ts`.**

## Performance

- **Duration:** 36m 24s
- **Started:** 2026-12-07T14:00:05Z
- **Completed:** 2026-12-07T14:36:29Z
- **Tasks:** 3
- **Files modified:** 60+ (created 8, deleted 2 monoliths, moved 47 legacy Python suites, updated 5 drifted test assertions)

## Accomplishments

- **Task 1 (`5039388`):** Created `scripts/check_test_parity.py` (AST/regex test-case and assertion counter with `--snapshot` and `--check` modes), recorded the pre-split baseline in `test-parity-baseline.json` (`python`: 988 cases / 4570 assertions; `vitest`: 542 cases / 2916 assertions), and added `vitest.config.ts` enforcing `>= 95%` lines/functions/statements coverage on `src/core/**` and `src/contracts/**`.
- **Task 2 (`b9f4e86`):** Decomposed `src/index.test.tsx` (2,781 lines, 8 `describe` blocks) into `src/app/qam/QuickAccessMenu.test.tsx`, `src/app/overlay/DeckifyOverlayWrapper.test.tsx`, and `src/core/pluginRuntime.test.tsx`. Decomposed `src/components/DeckifyExpandedModal.test.tsx` (2,429 lines, 10 `describe` blocks) into `src/app/modal/DeckifyExpandedModal.test.tsx` and `src/app/modal/DeckifyExpandedModal.tabs.test.tsx`. Fixed pre-existing assertion drift in `chords.test.ts`, `ChordBindingsCard.test.tsx`, `SilentBanner.test.tsx`, and `SettingsTab.test.tsx` so `pnpm test` passes 51/51 suites (546/546 tests).
- **Task 3 (`57539b5`):** Organized all 47 legacy root `tests/test_*.py` files via `git mv` into `tests/unit/`, `tests/contract/`, `tests/integration/`, and `tests/e2e/`, updated relative `__file__` depths and `test_token_refresh` import paths, and stabilized `tests/unit/test_app_context.py` so `python3 -m unittest discover -s tests/unit -p "test_*.py" -q` passes 785/785 tests with 100% assertion parity (`4570/4570` Python assertions, `2917/2916` Vitest assertions).

## Task Commits

1. **Task 1 (tracer):** `5039388` — `feat(37-02): add assertion-parity script, baseline snapshot, and vitest.config.ts`
2. **Task 2:** `b9f4e86` — `refactor(37-02): split frontend test monoliths into feature-owned suites`
3. **Task 3:** `57539b5` — `refactor(37-02): organize legacy Python tests into pyramid subdirectories`

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Modal-level tab tests kept in `src/app/modal/DeckifyExpandedModal.tabs.test.tsx`**
- **Found during:** Task 2
- **Issue:** The 4 tab-related `describe()` blocks in `DeckifyExpandedModal.test.tsx` render `DeckifyExpandedModal` itself and rely on its hoisted `vi.mock` stubs for `./tabs/SearchTab` and `./tabs/LyricsTab`, which conflict with the standalone unit mocks in `src/components/tabs/{Search,Lyrics,Podcasts,Playlists}Tab.test.tsx`.
- **Fix:** Placed those 4 modal-tab integration blocks in `src/app/modal/DeckifyExpandedModal.tabs.test.tsx` alongside `src/app/modal/DeckifyExpandedModal.test.tsx`.
- **Commit:** `b9f4e86`

**2. [Rule 1 - Bug] Fixed pre-existing Vitest assertion drift and `unittest discover` shared `decky` mock**
- **Found during:** Tasks 2 and 3
- **Issue:** `chords.test.ts`, `ChordBindingsCard.test.tsx`, `SilentBanner.test.tsx`, `SettingsTab.test.tsx`, and two migrated `index.test.tsx` assertions had pre-existing drift against Phase 37-01 / earlier source changes (`DeckifyImage` migration, `HARD_RESERVED_CHORDS`, `RestoreBackupConfirmModal` 2nd arg). In Python, `tests/unit/test_app_context.py` used `patch.dict("sys.modules", {"decky": ...})` at import time, causing `py_modules` submodules to bind to a different `decky` mock than `main.decky` during `unittest discover`.
- **Fix:** Updated the drifted Vitest assertions and switched `tests/unit/test_app_context.py` to `sys.modules.setdefault("decky", ...)`.
- **Commits:** `b9f4e86`, `57539b5`

## Verification Results

- `python3 scripts/check_test_parity.py`: PASSED (`python=(988/988 cases, 4570/4570 assertions), vitest=(542/542 cases, 2917/2916 assertions)`)
- `pnpm test`: PASSED (51/51 test files, 546/546 tests)
- `python3 -m unittest discover -s tests/unit -p "test_*.py" -q`: PASSED (785/785 tests)

## Self-Check: PASSED

- All 8 created/baseline files verified on disk.
- All 3 task commits (`5039388`, `b9f4e86`, `57539b5`) verified in `HEAD` ancestry.
