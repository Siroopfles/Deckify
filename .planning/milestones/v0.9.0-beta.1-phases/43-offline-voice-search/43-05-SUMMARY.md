---
phase: 43-offline-voice-search
plan: 05
subsystem: frontend-ui
tags: [voice-search, search-tab, qam, chords, silent-banner, settings, storage-dashboard, cdp]
status: complete
requires:
  - 43-02
  - 43-03
  - 43-04
provides:
  - "Canonical voice_search_* settings key alignment in VoiceSearchService and unit tests"
  - "SearchTab push-to-talk mic button, inline Listening/Processing status bar with live RMS meter, dimmed unavailable fallback, and local offline badge"
  - "QuickAccessMenu compact push-to-talk button and non-focus-stealing SilentBanner voice_search chord handler in pluginRuntime"
  - "ControlsChordsCategory Voice Search setup card (opt-in OFF toggle, engine status, binary path, tiny/base/small selector with warning, language & mic dropdowns, privacy note)"
  - "StorageDashboardCard voice_models row with disk usage and delete action"
  - "Read-only CDP verification suite scripts/cdp-tests/23-phase43-voice-search.mjs bundled into scripts/steam-cdp-verify.mjs"
affects: []
tech-stack:
  added: []
  patterns:
    - "useVoiceSearch hook with lazy getVoiceSearchStatus(), voice_search_state/voice_search_level subscriptions, and clean unmount teardown"
    - "Non-focus-stealing chord feedback via notifyMessage() -> SilentBanner (pointerEvents: 'none')"
    - "All horizontal button/pill/status groups use flow-children='horizontal' (zero flow-children='row')"
key-files:
  created:
    - scripts/cdp-tests/23-phase43-voice-search.mjs
  modified:
    - py_modules/features/voice/service.py
    - tests/unit/test_voice_search_service.py
    - src/features/library/SearchTab.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - src/core/pluginRuntime.tsx
    - src/features/settings/ControlsChordsCategory.tsx
    - src/features/settings/StorageDashboardCard.tsx
    - src/features/library/SearchTab.test.tsx
    - src/features/settings/SettingsTab.test.tsx
    - src/core/pluginRuntime.test.tsx
    - src/app/qam/QuickAccessMenu.test.tsx
    - scripts/steam-cdp-verify.mjs
decisions:
  - "Bundled the Wave 2 canonical voice_search_* settings key alignment and Tasks 1–3 into a single atomic feat(43-05) commit (14dd7a4) to avoid repeating the ~4.5 minute full pre-commit hook."
  - "Wired the voice_search chord action directly inside executeChordAction in src/core/pluginRuntime.tsx (using notifyMessage with BannerTone 'neutral'/'accent' which renders via SilentBanner with pointerEvents: 'none')."
  - "Added FaMicrophone, FaMicrophoneSlash, and FaStop mocks to src/core/pluginRuntime.test.tsx and src/app/qam/QuickAccessMenu.test.tsx so QamTransportRow renders cleanly across all Vitest suites."
metrics:
  duration: ~12m
  completed: 2026-12-14
plan_head_before: a350308dba0a6092e3778d2531497d1423671ba4
plan_head_after: 14dd7a44282834ee8604529f1ede3f1d0b0b9b37
commits: 1
actuals:
  tokens: 10973
  tasks: 3
  commits: 1
requirements_completed:
  - VOICE-01
---

# Phase 43 Plan 05: Voice Search UI, Tests & CDP Module Summary

Delivered all Phase 43 user-facing entry points, live feedback UI, Settings setup card, `StorageDashboardCard` `voice_models` row, Wave 2 canonical `voice_search_*` key alignment, unit/component tests, and read-only CDP test module (`23-phase43-voice-search.mjs`), passing the full CI/pre-commit gate (`61/61` Vitest files, `1117` pytest tests, `codegen:check`, `tsc --noEmit`, `eslint`, `rollup -c`, and `check:bundle`).

## Tasks Completed

| Task | Description | Commit | Files |
|------|-------------|--------|-------|
| Integration Fix | Align `VoiceSearchService` and `test_voice_search_service.py` to canonical `voice_search_model`, `voice_search_binary_path`, `voice_search_language`, and `voice_search_mic_source` keys | `14dd7a4` | `py_modules/features/voice/service.py`, `tests/unit/test_voice_search_service.py` |
| 1 | Add `SearchTab` push-to-talk mic button + inline Listening/Processing status bar with RMS meter + offline fallback badge; add `QuickAccessMenu` compact mic button and non-stealing `SilentBanner` `voice_search` chord handler; extend `SearchTab.test.tsx` | `14dd7a4` | `src/features/library/SearchTab.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/core/pluginRuntime.tsx`, `src/features/library/SearchTab.test.tsx`, `src/core/pluginRuntime.test.tsx`, `src/app/qam/QuickAccessMenu.test.tsx` |
| 2 | Add `VoiceSearchSettingsCard` (`controls-voice-search`) in `ControlsChordsCategory` and `voice_models` row with delete action in `StorageDashboardCard`; extend `SettingsTab.test.tsx` | `14dd7a4` | `src/features/settings/ControlsChordsCategory.tsx`, `src/features/settings/StorageDashboardCard.tsx`, `src/features/settings/SettingsTab.test.tsx` |
| 3 | Add read-only CDP suite `scripts/cdp-tests/23-phase43-voice-search.mjs`, regenerate `scripts/steam-cdp-verify.mjs`, and pass full verification gate | `14dd7a4` | `scripts/cdp-tests/23-phase43-voice-search.mjs`, `scripts/steam-cdp-verify.mjs` |

## Verification

- `pnpm run cdp:bundle` -> **16/16 suites generated** (`23-phase43-voice-search.mjs` included)
- `python3 -m pytest tests/contract/test_plugin_api.py -q` -> **40 passed, 1 warning in 2.81s**
- `pnpm exec vitest run src/features/library/SearchTab.test.tsx src/features/settings/SettingsTab.test.tsx` -> **98/98 passed** (26 `SearchTab`, 72 `SettingsTab`)
- `pnpm run codegen:check` -> **Contract check passed (0 drifted files)**
- `pnpm run typecheck` -> **passed (0 errors)**
- `pnpm exec eslint` (staged TS/TSX files) -> **passed (0 errors)**
- `pnpm run build` -> **created `dist` in 31.6s**
- `pnpm run check:bundle` -> **PASSED (`dist/index.js` is 1,754,205 bytes / 1.673 MB <= 1.75 MB)**
- Pre-commit hook on `14dd7a4`:
  - `gitleaks` -> **no leaks found**
  - `eslint` (9 staged TS/TSX files) -> **passed**
  - `tsc --noEmit` -> **passed**
  - `vitest run` -> **61/61 test files passed (637/637 tests)**
  - `rollup -c` -> **created `dist` in 47.7s**
  - `pytest` (full suite) -> **1117 passed, 6 skipped, 2 warnings, 107 subtests passed**

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added `voice_search` chord dispatch in `src/core/pluginRuntime.tsx`**
- **Found during:** Task 1 inspection of chord handling
- **Issue:** `executeChordAction` in `src/core/pluginRuntime.tsx` handles all `ChordActionId` cases and did not yet include `voice_search` or a `source === "chord"` `voice_search_state` listener for `SilentBanner`.
- **Fix:** Added `case "voice_search":` invoking `rpcClient.startVoiceSearch("chord")` and emitting non-blocking `notifyMessage()` calls (`"accent"` / `"neutral"`), which render via `SilentBanner` (`pointerEvents: "none"`).
- **Files modified:** `src/core/pluginRuntime.tsx`
- **Commit:** `14dd7a4`

**2. [Rule 3 - Blocking] Added missing icon mocks in QAM & runtime test files**
- **Found during:** Pre-commit full Vitest run
- **Issue:** `src/core/pluginRuntime.test.tsx` and `src/app/qam/QuickAccessMenu.test.tsx` mocked `react-icons/fa` explicitly and lacked `FaMicrophone`, `FaMicrophoneSlash`, and `FaStop`.
- **Fix:** Added the 3 icon mocks to both test files.
- **Files modified:** `src/core/pluginRuntime.test.tsx`, `src/app/qam/QuickAccessMenu.test.tsx`
- **Commit:** `14dd7a4`

### Notes

- When running `tests/unit/test_voice_search.py` and `tests/contract/test_plugin_api.py` together in a single short pytest invocation, `test_poll_playback_emits_live_dj_x_interlude_metadata` failed once, but passed standalone (`40/40`) and in the full suite (`1117/1117`).
- Unrelated modified files (`settings.json`, `.planning/STATE.md`, `.planning/config.json`, `.planning/state.json`) were left untouched and unstaged.

## Self-Check: PASSED

- All 13 modified/created files verified present and committed in `14dd7a4`.
- Commit `14dd7a4` verified ancestor of `HEAD`.
- Zero `flow-children="row"` across all new UI elements and tests.
- Opt-in default `voice_search_enabled` remains `false`.
- Zero new packages installed.
