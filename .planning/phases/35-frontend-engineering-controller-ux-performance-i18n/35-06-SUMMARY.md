---
phase: 35-frontend-engineering-controller-ux-performance-i18n
plan: 06
subsystem: docs-ci-cdp
tags: [docs, ci, bundle-budget, cdp, i18n, performance]
requires:
  - phase: 35-frontend-engineering-controller-ux-performance-i18n
    provides: VirtualList, ErrorBoundary, semantic --deckify-* tokens, 9-language i18n, and ActionLegendBar from 35-01..35-05
provides:
  - Synchronized v0.8.0-beta.3 documentation across README.md, README_JP.md, README_ZH.md, and site/index.html
  - CI docs-sync gate (scripts/check-docs-sync.mjs) and 1.50 MB bundle budget gate (scripts/check-bundle-budget.mjs)
  - Modular Phase 35 CDP verification suite (scripts/cdp-tests/16-phase35-frontend-ux.mjs) bundled into scripts/steam-cdp-verify.mjs
affects: [ci, release, steam-machine-verification]
tech-stack:
  added: []
  patterns:
    - "CI gate scripts in scripts/check-*.mjs invoked via package.json scripts and .github/workflows/ci.yml"
    - "Modular CDP verification suite in scripts/cdp-tests/16-phase35-frontend-ux.mjs compiled by build-cdp-bundle.mjs"
key-files:
  created:
    - scripts/check-docs-sync.mjs
    - scripts/check-bundle-budget.mjs
    - scripts/cdp-tests/16-phase35-frontend-ux.mjs
  modified:
    - README.md
    - README_JP.md
    - README_ZH.md
    - site/index.html
    - package.json
    - .github/workflows/ci.yml
    - scripts/steam-cdp-verify.mjs
key-decisions:
  - "Resolved relative asset links in site/index.html against both site/ and repository root in check-docs-sync.mjs to match deploy-pages.yml staging layout"
  - "Enforced 1,572,864 byte (1.50 MB) single-bundle cap on dist/index.js (measured 1,197,456 bytes / 1.142 MB)"
patterns-established:
  - "Every PR/push in ci.yml build job runs pnpm run build, pnpm run check:bundle, and pnpm run check:docs"
requirements-completed: [PERF-01, I18N-01, UI-01, UI-02, UX-01, UX-03]
duration: 4min
completed: 2026-12-06
status: complete
commits: 3
plan_head_before: 2cf5e472ffab6ad6ba27c9be473794b56294a25c
plan_head_after: 7e96ac1454d6f3ba9e672f1f408876d9c8a02446
actuals:
  tokens: 27761
  tasks: 3
  commits: 3
---

# Phase 35 Plan 06: Docs Sync, CI Bundle/Docs Gates & Phase 35 CDP Suite Summary

**Synchronized all 4 documentation files to v0.8.0-beta.3, locked in 1.50 MB bundle budget and docs-sync CI gates, and bundled the Phase 35 CDP verification suite (`16-phase35-frontend-ux.mjs`)**

## Performance

- **Duration:** 4 min
- **Started:** 2026-12-06T17:53:17Z
- **Completed:** 2026-12-06T17:57:00Z
- **Tasks:** 3
- **Files modified:** 10

## Accomplishments
- Updated `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` to `v0.8.0-beta.3`, covering 9-language UI localization, 60fps virtualized lists, CSS Loader semantic theming, SteamOS 3.5+, and Spotify Premium requirements.
- Created `scripts/check-docs-sync.mjs` to validate canonical `package.json` version parity (and optional `plugin.json.version` if defined), core sections, and relative link/image existence across all 4 documentation targets.
- Created `scripts/check-bundle-budget.mjs` enforcing `dist/index.js <= 1,572,864` bytes (`1.50 MB`), wired `check:bundle` and `check:docs` into `package.json` and `.github/workflows/ci.yml`, and verified `dist/index.js` at `1,197,456` bytes (`1.142 MB`).
- Created `scripts/cdp-tests/16-phase35-frontend-ux.mjs` and bundled it into `scripts/steam-cdp-verify.mjs` via `scripts/build-cdp-bundle.mjs` to verify `--deckify-*` tokens, `ActionLegendBar`, `VirtualList` `[data-virtual-index]` rows without hardcoded Steam CSS classes, `DeckifyOverlay` `pointer-events: none`, ErrorBoundary health, and screenshots.

## Task Commits

Each task was committed atomically:

1. **Task 1: Update README*.md and site/index.html to v0.8.0-beta.3 and create check-docs-sync.mjs** - `144e8ac` (docs)
2. **Task 2: Create check-bundle-budget.mjs and wire bundle + docs gates into package.json and ci.yml** - `68fed95` (ci)
3. **Task 3: Create and bundle Phase 35 CDP verification module (16-phase35-frontend-ux.mjs)** - `7e96ac1` (test)

## Files Created/Modified
- `README.md` - Updated to `v0.8.0-beta.3` with Phase 35 features and `check:bundle` / `check:docs` checks
- `README_JP.md` - Synchronized Japanese README to `v0.8.0-beta.3` and full feature parity
- `README_ZH.md` - Synchronized Simplified Chinese README to `v0.8.0-beta.3` and full feature parity
- `site/index.html` - Added `v0.8.0-beta.3` version markers and Phase 35 feature cards in EN/ZH/JA
- `scripts/check-docs-sync.mjs` - Automated docs version, core section, and relative link/image integrity gate
- `scripts/check-bundle-budget.mjs` - Automated `1.50 MB` (`1,572,864` bytes) bundle size gate for `dist/index.js`
- `package.json` - Added `check:bundle` and `check:docs` scripts
- `.github/workflows/ci.yml` - Wired `pnpm run check:bundle` and `pnpm run check:docs` into `build` job
- `scripts/cdp-tests/16-phase35-frontend-ux.mjs` - Phase 35 modular CDP verification suite
- `scripts/steam-cdp-verify.mjs` - Regenerated CDP bundle containing `16-phase35-frontend-ux` (9 suites total)

## Decisions Made
- Resolved relative asset paths in `site/index.html` against both `site/` and repo root inside `scripts/check-docs-sync.mjs` because `.github/workflows/deploy-pages.yml` copies `site/index.html` and `assets/` into `_site/`.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- All 6 plans of Phase 35 are complete; ready for live Steam Machine CDP verification (`scripts/steam-machine-test.ps1 -Build` + `steam-cdp-verify.mjs`) and `/gsd-verify-work 35`.

## Self-Check: PASSED
- `scripts/check-docs-sync.mjs`, `scripts/check-bundle-budget.mjs`, `scripts/cdp-tests/16-phase35-frontend-ux.mjs`, `scripts/steam-cdp-verify.mjs` exist on disk.
- Commits `144e8ac`, `68fed95`, `7e96ac1` verified in git history.
