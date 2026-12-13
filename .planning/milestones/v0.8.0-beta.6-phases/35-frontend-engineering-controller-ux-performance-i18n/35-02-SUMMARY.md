---
phase: 35-frontend-engineering-controller-ux-performance-i18n
plan: 02
status: complete
subsystem: ui
tags: [css-tokens, theming, focus-ring, controller-legend, banner-bus, deduplication]
requires: []
provides:
  - semantic-css-tokens
  - ActionLegendBar
  - bannerBus-dedup
affects:
  - DeckifyExpandedModal
  - DeckifyOverlay
  - TvSplitView
  - InteractiveRow
tech-stack:
  added: []
  patterns:
    - "Semantic --deckify-* CSS custom properties mapped to SteamOS --gp* variables with dark-theme fallbacks"
    - "4000ms per-key notification deduplication with critical > normal > low priority preemption"
key-files:
  created:
    - src/core/styles.ts
    - src/shared/components/ActionLegendBar.tsx
    - src/shared/components/ActionLegendBar.test.tsx
    - src/core/bannerBus.test.ts
  modified:
    - src/core/themeBus.ts
    - src/components/common/InteractiveRow.tsx
    - src/core/bannerBus.ts
    - src/components/SilentBanner.test.tsx
    - src/core/pluginRuntime.tsx
decisions:
  - "Scoped themeBus.ts CSS variable updates strictly to --deckify-accent, --deckify-accent-rgb, --deckify-accent-transition, and --deckify-focus-ring so CSS Loader background/surface variables are never overwritten."
  - "Passed replace: true in pluginRuntime.tsx notifyMessage so explicit user-initiated chord confirmations always display immediately while duplicate background/track-change banners deduplicate within 4000ms."
metrics:
  duration: 4min
  completed: "2026-12-06"
actuals:
  tokens: 5396
  tasks: 3
  commits: 3
commits: 3
plan_head_before: b207ca708839ccfdba17b1530909aa917b2131c3
plan_head_after: 9ff717b37f3aa06ab73774aeddebb94c52e7b2c3
requirements-completed: [UI-01, UI-02, UX-05]
---

# Phase 35 Plan 02: Semantic CSS Tokens, Controller Legend & Banner Deduplication Summary

Centralized SteamOS/CSS Loader semantic `--deckify-*` CSS tokens (`src/core/styles.ts`), WCAG-compliant `--deckify-focus-ring` in `InteractiveRow.tsx`, standardized `ActionLegendBar` controller hints, and 4s key-deduplicated priority preemption in `bannerBus.ts` + `notifyToast`.

## Tasks Completed

| Task | Name | Commit | Key Files |
|------|------|--------|-----------|
| 1 | Create semantic CSS token sheet (`styles.ts`) and integrate with `themeBus.ts` | `7c854e5` | `src/core/styles.ts`, `src/core/themeBus.ts` |
| 2 | Create `ActionLegendBar` and upgrade `InteractiveRow` focus ring | `ba9cf55` | `src/shared/components/ActionLegendBar.tsx`, `src/shared/components/ActionLegendBar.test.tsx`, `src/components/common/InteractiveRow.tsx` |
| 3 | Add ~4s key deduplication and priority preemption to `bannerBus.ts` and `notifyToast` | `9ff717b` | `src/core/bannerBus.ts`, `src/core/bannerBus.test.ts`, `src/components/SilentBanner.test.tsx`, `src/core/pluginRuntime.tsx` |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Preserve immediate feedback for explicit chord actions in `notifyMessage`**
- **Found during:** Task 3 (pre-commit full Vitest run)
- **Issue:** `src/index.test.tsx` (4 Phase 20 chord tests) triggers repeated `notifyMessage` calls with identical text within 0ms (e.g., `⏭ Next`, `♥ Liked: Starlight` rollback), which were suppressed by the new 4000ms `bannerBus` key deduplication.
- **Fix:** Updated `notifyMessage` in `src/core/pluginRuntime.tsx` to pass `replace: true` to `emitBanner`, ensuring explicit user-initiated chord confirmations always surface while background/track-change notifications still deduplicate.
- **Files modified:** `src/core/pluginRuntime.tsx`
- **Commit:** `9ff717b`

**2. [Rule 3 - Blocking] Updated `SilentBanner.test.tsx` non-null assertions for `emitBanner` return type**
- **Found during:** Task 3
- **Issue:** Changing `emitBanner` return type from `BannerPayload` to `BannerPayload | null` caused `tsc --noEmit` strict-null errors on `first.id`, `second.id`, and `afterReset.id` in `src/components/SilentBanner.test.tsx`.
- **Fix:** Added non-null assertions (`!`) on those three test assertions.
- **Files modified:** `src/components/SilentBanner.test.tsx`
- **Commit:** `9ff717b`

## Verification

- `pnpm run typecheck` (`tsc --noEmit`): 0 errors
- `pnpm run lint` (`eslint src/`): 0 errors
- `pnpm vitest run src/shared/components/ActionLegendBar.test.tsx src/components/common/InteractiveRow.test.tsx src/core/bannerBus.test.ts src/components/SilentBanner.test.tsx src/utils/accentTheme.test.ts`: 5 test files, 29 tests passed
- Full suite (`pnpm vitest run` during pre-commit): 42 test files, 514 tests passed
- `pnpm run build` (`rollup -c` during pre-commit): `dist/index.js` built cleanly

## Self-Check: PASSED

- `src/core/styles.ts`: FOUND
- `src/shared/components/ActionLegendBar.tsx`: FOUND
- `src/shared/components/ActionLegendBar.test.tsx`: FOUND
- `src/core/bannerBus.ts`: FOUND
- `src/core/bannerBus.test.ts`: FOUND
- Commits `7c854e5`, `ba9cf55`, `9ff717b`: ALL FOUND in `HEAD` history
