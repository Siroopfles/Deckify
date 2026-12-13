---
phase: 35-frontend-engineering-controller-ux-performance-i18n
plan: 07
subsystem: ui
tags: [cef, css-tokens, themeBus, action-legend-bar, controller-ux]
status: complete
gap_closure: true
gap_ids: [G-35-1]
requirements: [UI-02, UX-01]
requirements-completed: [UI-02, UX-01]
requires:
  - phase: 35-frontend-engineering-controller-ux-performance-i18n
    provides: semantic CSS tokens (styles.ts), themeBus, ActionLegendBar
provides:
  - Multi-window Steam CEF ownerDocument injection via ensureDeckifyStyles(targetDoc?) and registerThemeDocument(doc?)
  - QAM and Modal root ownerDocument registration on mount with unmount cleanup
  - ActionLegendBar B (Back) hint in now_playing and default list branches without redundant legacy controller-hint-bar
affects: [QuickAccessMenu, DeckifyExpandedModal, themeBus, styles]
tech-stack:
  added: []
  patterns:
    - "Multi-window CEF Document registry in themeBus with disconnected-doc pruning (doc.defaultView === null)"
    - "Single unified ActionLegendBar footer in DeckifyExpandedModal"
key-files:
  created: []
  modified:
    - src/core/styles.ts
    - src/core/themeBus.ts
    - src/utils/accentTheme.test.ts
    - src/app/qam/QuickAccessMenu.tsx
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/components/DeckifyExpandedModal.test.tsx
decisions:
  - "Prune disconnected CEF documents (doc.defaultView === null or missing documentElement) during themeBus sync while preserving globalThis.document for stubbed unit tests"
  - "Remove redundant legacy <div data-testid='controller-hint-bar'>{hintText}</div> so only <ActionLegendBar items={legendItems} data-testid='deckify-action-legend-bar' /> renders at the modal footer"
metrics:
  duration: 5min
  completed: 2026-12-06
plan_head_before: 1519ba916ac268b81035f034ea907ca7204cfb4c
plan_head_after: d5eedb174327db842d0f0bbd64131e21f3973d94
commits: 2
---

# Phase 35 Plan 07: Multi-Window CEF CSS Tokens & ActionLegendBar Gap Closure Summary

Multi-window Steam CEF `ownerDocument` CSS token/style injection via `ensureDeckifyStyles(targetDoc)` and `registerThemeDocument(doc)`, plus unified `ActionLegendBar` with `B` (`legends.back`) hint and removal of the redundant legacy `controller-hint-bar`.

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Support multi-window CEF ownerDocument injection in styles.ts and themeBus.ts | `7b44652` | `src/core/styles.ts`, `src/core/themeBus.ts`, `src/utils/accentTheme.test.ts` |
| 2 | Register ownerDocument in QuickAccessMenu and DeckifyExpandedModal, add B hint to ActionLegendBar, and remove redundant controller-hint-bar | `d5eedb1` | `src/app/qam/QuickAccessMenu.tsx`, `src/app/modal/DeckifyExpandedModal.tsx`, `src/components/DeckifyExpandedModal.test.tsx` |

## Deviations from Plan

### User-Requested UI Fix (In-Scope)
- **Removed redundant legacy footer bar:** Per user report of two bars rendering at the bottom of `DeckifyExpandedModal`, removed `<div data-testid="controller-hint-bar">{hintText}</div>` and unused `hintText` from `src/app/modal/DeckifyExpandedModal.tsx`, leaving `<ActionLegendBar items={legendItems} data-testid="deckify-action-legend-bar" />` as the sole footer bar. Updated `src/components/DeckifyExpandedModal.test.tsx` assertions (including Phase 26 search hint tests and `showHints` toggle coverage) to assert `deckify-action-legend-bar` and absence of `controller-hint-bar`.

## Verification Results

- `pnpm test` (via pre-commit hook & targeted runs): **46 test files passed, 537 tests passed** (including `src/utils/accentTheme.test.ts` with 8 tests and `src/components/DeckifyExpandedModal.test.tsx` with 46 tests).
- `pnpm typecheck`: exited 0 (`tsc --noEmit`).
- `pnpm lint`: exited 0 (`eslint src/` — 0 errors).
- `pnpm build`: exited 0 (`rollup -c` -> `dist/index.js`).

## Known Stubs

None.

## Self-Check: PASSED

- `src/core/styles.ts` exists and exports `ensureDeckifyStyles(targetDoc?: Document | null)`.
- `src/core/themeBus.ts` exists and exports `registerThemeDocument`.
- `src/app/qam/QuickAccessMenu.tsx` registers `qamRootRef.current?.ownerDocument`.
- `src/app/modal/DeckifyExpandedModal.tsx` registers `el.ownerDocument` in `attachNav`, includes `B` (`legends.back`) in `now_playing` and default list `legendItems`, and renders only `ActionLegendBar`.
- Commits `7b44652` and `d5eedb1` are present in `HEAD` history (`1519ba91..d5eedb17`).
