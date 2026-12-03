---
phase: 30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin
plan: 04
subsystem: testing
tags: [cdp, playwright, steam-machine, deduplication, stats-01, stats-02]

requires:
  - phase: 30-03
    provides: "Deck Wrapped (STATS-01) and Profile Backup & Restore (STATS-02) UI & CDP suite 11"
provides:
  - "Centralized CDP test helpers on ctx in scripts/cdp-tests/_bootstrap.mjs"
  - "Deduplicated 11-suite CDP test modules (01-qam.mjs through 11-stats-and-backup.mjs)"
  - "Rebuilt self-contained scripts/steam-cdp-verify.mjs bundle"
affects: [steam-machine-verification, cdp-tests]

tech-stack:
  added: []
  patterns:
    - "Shared ctx.* browser-evaluate helpers in _bootstrap.mjs for React-props clicking, text/image/focus checks, and search input filling"

key-files:
  created: []
  modified:
    - scripts/cdp-tests/_bootstrap.mjs
    - scripts/cdp-tests/01-qam.mjs
    - scripts/cdp-tests/02-tabs-and-dpad.mjs
    - scripts/cdp-tests/03-search-and-options.mjs
    - scripts/cdp-tests/04-settings-and-tv-card.mjs
    - scripts/cdp-tests/05-tv-split-view.mjs
    - scripts/cdp-tests/06-playlists-drilldown.mjs
    - scripts/cdp-tests/07-options-and-queue.mjs
    - scripts/cdp-tests/08-eq-and-overlay.mjs
    - scripts/cdp-tests/09-discovery-and-library.mjs
    - scripts/cdp-tests/10-controller-focus-audit.mjs
    - scripts/cdp-tests/11-stats-and-backup.mjs
    - scripts/steam-cdp-verify.mjs

key-decisions:
  - "Extracted clickQamButtonByText and dismissQamOverlay internally in _bootstrap.mjs and exposed 13 reusable ctx.* helpers (including clickByBounds for TvSplitView play button)"
  - "Guarded Playlists Back button click against matching 'Back to Steam (B)' by matching exact 'Back' before substring '← Back' / 'Back to Playlists'"

patterns-established:
  - "CDP test modules never inline __reactProps, HTMLInputElement.prototype.value setters, or focus-halo loops; all DOM/React interactions go through ctx.* helpers"

requirements-completed: [STATS-01, STATS-02]

duration: 4min
completed: 2026-12-02
status: complete
commits: 3
plan_head_before: ff7b19285ff80c1b7a5148e266580432b2bff65b
plan_head_after: b707e300d1d9c0c379cf21796aa7b7e8b8d35390
---

# Phase 30 Plan 04: CDP Test Suite Deduplication Summary

**Centralized all `__reactProps` clicking, QAM/modal navigation, search input filling, body-text/image checks, and focus-halo auditing into `scripts/cdp-tests/_bootstrap.mjs` across all 11 CDP verification suites**

## Performance

- **Duration:** 4 min
- **Started:** 2026-12-02T18:47:10Z
- **Completed:** 2026-12-02T18:50:40Z
- **Tasks:** 3
- **Files modified:** 13

## Accomplishments

- Extracted shared `ctx.*` helpers into `scripts/cdp-tests/_bootstrap.mjs`: `dismissQamOverlay`, `openModalTab`, `clickButtonByText`, `clickAllByText`, `hasButtonByText`, `clickBySelector`, `clickByBounds`, `clickFirstContentItem`, `fillSearchInput`, `checkBodyText`, `countBrokenImages`, `enterTvSplitView`, and `auditTestIdFocus`, while deduplicating internal QAM button clicks via `clickQamButtonByText`.
- Refactored `01-qam.mjs` through `06-playlists-drilldown.mjs` onto `ctx.*` helpers with zero `__reactProps` or `HTMLInputElement.prototype.value` boilerplate and 100% preserved assertions/return shapes (including all 15 tabs in `02-tabs-and-dpad.mjs`).
- Refactored `07-options-and-queue.mjs` through `11-stats-and-backup.mjs` (preserving `STATS-01` Deck Wrapped and `STATS-02` Profile Backup & Restore checks) and regenerated `scripts/steam-cdp-verify.mjs` from all 11 suites.

## Task Commits

Each task was committed atomically:

1. **Task 1: Extract shared CDP helpers into scripts/cdp-tests/_bootstrap.mjs** - `cdb77e1` (refactor)
2. **Task 2: Refactor CDP suites 01-qam.mjs through 06-playlists-drilldown.mjs** - `279681f` (refactor)
3. **Task 3: Refactor CDP suites 07-options-and-queue.mjs through 11-stats-and-backup.mjs and rebuild bundle** - `b707e30` (refactor)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Added `clickByBounds` helper and guarded Playlists Back button matching**
- **Found during:** Tasks 1 & 2 (`05-tv-split-view.mjs` and `06-playlists-drilldown.mjs`)
- **Issue:** `05-tv-split-view.mjs` toggled playback via bounding-rect size (`52..62px`) with inline `__reactProps` click, and naive `includes("Back")` in `06-playlists-drilldown.mjs` could match `"Back to Steam (B)"`.
- **Fix:** Added `clickByBounds(rootSelector, minWidth, maxWidth, waitMs)` on `ctx` in `_bootstrap.mjs` and matched exact `"Back"` before `"← Back"` / `"Back to Playlists"` in `06-playlists-drilldown.mjs`.
- **Files modified:** `scripts/cdp-tests/_bootstrap.mjs`, `scripts/cdp-tests/05-tv-split-view.mjs`, `scripts/cdp-tests/06-playlists-drilldown.mjs`
- **Commits:** `cdb77e1`, `279681f`

## Verification

- `node --check scripts/cdp-tests/_bootstrap.mjs` & `01`–`06` & `scripts/steam-cdp-verify.mjs`: PASSED
- `node scripts/build-cdp-bundle.mjs`: PASSED (generated `scripts/steam-cdp-verify.mjs` from all 11 suites)
- `Select-String -Path scripts/cdp-tests/[0-9][0-9]-*.mjs -Pattern "__reactProps|HTMLInputElement\.prototype\.value"`: 0 matches
- `pnpm run lint`: PASSED (0 errors)
- `pnpm run typecheck`: PASSED (0 errors)
- `pnpm test -- --run`: PASSED (32 test files, 432 tests passed)
- `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly`: PASSED (`PASS=7 WARN=2 FAIL=0`, `plugin_loader=active`, port `9229` listening)
- Live Playwright MCP `browser_run_code_unsafe` (`scripts/steam-cdp-verify.mjs`): Skipped — Playwright MCP browser profile (`mcp-chrome-0c2d972`) was locked by another active session (`Browser is already in use`).

## Self-Check: PASSED

- All 13 modified files exist on disk (`scripts/cdp-tests/_bootstrap.mjs`, `01`–`11`, `scripts/steam-cdp-verify.mjs`).
- All 3 task commits (`cdb77e1`, `279681f`, `b707e30`) are verified ancestors of `HEAD`.

---
*Phase: 30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin*
*Completed: 2026-12-02*
