---
phase: 41-playlist-studio-discovery-lyrics-podcasts
plan: 06
subsystem: testing
tags: [cdp, playwright, verification, qa, phase41]
requires:
  - 41-04
  - 41-05
provides:
  - scripts/cdp-tests/21-phase41-studio.mjs
  - scripts/steam-cdp-verify.mjs
affects:
  - scripts/steam-cdp-verify.mjs
tech-stack:
  added: []
  patterns:
    - Read-only modular Steam Machine CDP verification (D-05, D-20, T-41-09)
key-files:
  created:
    - scripts/cdp-tests/21-phase41-studio.mjs
    - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-06-SUMMARY.md
  modified:
    - scripts/steam-cdp-verify.mjs
decisions:
  - Kept scripts/cdp-tests/21-phase41-studio.mjs strictly read-only on real user playlists and never triggers playlist mutations (D-05, D-20).
  - Left out-of-scope files untouched (bundle budget limit, tests/unit/test_playlist_cleaner.py E501 lines, pre-existing e2e test string lookup, Windows-only mypy POSIX attr errors) and recorded them as deferred findings.
metrics:
  completed: "2026-12-13"
  tasks: 2
  commits: 2
status: complete
actuals:
  tasks: 2
  commits: 1
requirements_completed:
  - LIB-01
  - LIB-02
  - LIB-03
  - LIB-04
  - LIB-05
---

# Phase 41 Plan 06: CDP Verification Suite & Full Gate Summary

Added the strictly read-only Phase 41 modular CDP suite `scripts/cdp-tests/21-phase41-studio.mjs`, rebuilt `scripts/steam-cdp-verify.mjs` (14/14 suites), and ran the complete Phase 41 verification gate.

## Completed Tasks

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Create `scripts/cdp-tests/21-phase41-studio.mjs` and rebuild CDP bundle (D-20) | `2df95cb` | `scripts/cdp-tests/21-phase41-studio.mjs`, `scripts/steam-cdp-verify.mjs` |
| 2 | Run full Phase 41 verification gate | _(verification only)_ | `41-06-SUMMARY.md` |

## What Was Built

- **`scripts/cdp-tests/21-phase41-studio.mjs`**: Modular CDP verification suite following `20-phase40-local-multi.mjs` conventions (`export const name = "21-phase41-studio"`, `export async function run(ctx)`).
  - Strictly read-only on real user playlists (D-05, D-20, T-41-09); never invokes `clean_playlist_tracks` or clicks Remove.
  - Verifies DOM invariants across `LikedSongsTab`, `PlaylistsTab`, `DiscoveryTab`, `NowPlayingTab`, `LyricsTab`, and Settings `AppearanceHudCategory` (`appearance_hud`):
    - Zero `flow-children="row"` attributes.
    - Zero raw `https://i.scdn.co/` URLs in `<img src>`.
    - No `autoFocus` or entry focus on `playlist-search-input` or BPM inputs.
    - Presence checks for Phase 41 test IDs: `playlist-search-input`, `playlist-sort-select`, `playlist-audio-filter-btn`, `smart-shuffle-btn`, `discovery-new-drops-section`, `new-drops-refresh-btn`, `lyrics-karaoke-toggle`, `lyrics-translation-toggle`, `audio-features-lyrics-card`, `settings-key-format-standard`, `settings-key-format-camelot`, and read-only `collection-action-clean-playlist` inspection when `CollectionActionModal` is visible.
- **`scripts/steam-cdp-verify.mjs`**: Rebuilt cleanly via `node scripts/build-cdp-bundle.mjs` (14/14 suites including `20-phase40-local-multi.mjs` and `21-phase41-studio.mjs`).

## Verification Gate Results

| Check | Command | Exit | Result |
| ----- | ------- | ---- | ------ |
| CDP Bundle Rebuild | `node scripts/build-cdp-bundle.mjs` | 0 | 14/14 suites bundled (includes `21-phase41-studio.mjs`) |
| Rollup Build | `pnpm run build` | 0 | `created dist in 12.7s` |
| Bundle Budget | `pnpm run check:bundle` | 1 | **FAILED**: `dist/index.js` is `1635886` bytes (`1597.54 KB` / `1.560 MB`), exceeding `1572864` bytes (`1.50 MB`) by `63022` bytes |
| TypeScript Check | `pnpm run typecheck` | 0 | Passed (0 errors) |
| ESLint | `pnpm run lint` | 0 | Passed (0 errors, 63 warnings) |
| Contract Codegen | `pnpm run codegen:check` | 0 | `Contract check passed (0 drifted files).` |
| Ruff (source) | `py -m ruff check py_modules/ main.py` | 0 | `All checks passed!` |
| Ruff (incl. Phase 41 unit tests) | `py -m ruff check py_modules main.py tests/unit/test_*.py` | 1 | 3 `E501` line-length errors in `tests/unit/test_playlist_cleaner.py` (lines 78, 79, 105) |
| Mypy (`contracts`, `core`) | `py -m mypy py_modules/contracts py_modules/core` | 1 | 4 Windows-only `attr-defined` errors (`pwd.getpwuid`/`getpwnam`, `os.getpgid`, `os.chown`) |
| Vitest | `pnpm exec vitest run` | 0 | 60 passed (60), 621 passed (621) |
| Pytest (unit + contract) | `py -m pytest tests/unit tests/contract -q` | 0 | 997 passed, 11 skipped, 2 warnings |
| Pytest (full suite) | `py -m pytest -q` | 1 | 1 failed, 1205 passed, 15 skipped, 2 warnings (`tests/e2e/test_e2e_requirements.py::TestTier4RealWorldScenarios::test_ducking_settings_tab_card_ui`) |
| D-17 Overlay Invariant | `git diff --stat d4ec4cc..HEAD -- src/app/overlay/DeckifyOverlay.tsx` | 0 | Zero diff |

## Deviations from Plan

None in owned files (`scripts/cdp-tests/21-phase41-studio.mjs`, `scripts/steam-cdp-verify.mjs`).

## Deferred Issues (Outside Plan 41-06 Owned Files)

1. **Bundle budget exceeded (`pnpm run check:bundle`)**: `dist/index.js` is `1635886` bytes (`1.560 MB`), over the `1572864`-byte (`1.50 MB`) ceiling by `63022` bytes. Needs either bundle trimming or an approved budget bump in `scripts/check-bundle-budget.mjs`.
2. **Ruff `E501` in `tests/unit/test_playlist_cleaner.py`**: Lines 78, 79, and 105 exceed 120 chars (125-126 chars).
3. **Pre-existing E2E assertion (`tests/e2e/test_e2e_requirements.py::TestTier4RealWorldScenarios::test_ducking_settings_tab_card_ui`)**: Asserts literal `"Smooth Audio Ducking Engine"` in `src/features/settings/SettingsTab.tsx`, which was modularized into category components in Phase 39.
4. **Mypy on Windows (`py_modules/core`)**: 4 POSIX-only stdlib attribute errors (`pwd.getpwuid`, `pwd.getpwnam`, `os.getpgid`, `os.chown`) expected on non-Linux hosts.

## Self-Check: PASSED

- `scripts/cdp-tests/21-phase41-studio.mjs` exists and is committed (`2df95cb`).
- `scripts/steam-cdp-verify.mjs` rebuilt with `21-phase41-studio.mjs` and committed (`2df95cb`).
- `STATE.md`, `ROADMAP.md`, and unrelated Phase 40 working-tree files were left untouched.
