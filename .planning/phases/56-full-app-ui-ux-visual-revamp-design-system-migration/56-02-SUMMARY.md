---
phase: "56-full-app-ui-ux-visual-revamp-design-system-migration"
plan: "02"
subsystem: "ui-qam-sidebar-modal-shell"
tags: ["ui", "qam", "sidebar", "modal", "design-system", "focus-ring"]
requires: ["56-01"]
provides: ["UI-02", "UI-03"]
affects: ["src/app/qam/*", "src/shared/components/Sidebar.tsx", "src/app/modal/*"]
status: complete
key-files:
  created: []
  modified:
    - src/app/qam/QuickAccessMenu.tsx
    - src/app/qam/QamControlsLeaf.tsx
    - src/app/qam/QamPinnedQueueSection.tsx
    - src/app/qam/QamQrLoginPanel.tsx
    - src/app/qam/QuickAccessMenu.test.tsx
    - src/app/qam/qamGap50.test.tsx
    - src/shared/components/Sidebar.tsx
    - src/shared/components/Sidebar.test.tsx
decisions:
  - "Promoted QamOpenDeckifyCta directly inside QuickAccessMenu below the Now Playing/Idle card so 'Open Deckify (Full Screen)' is always visible regardless of playback state (idle or playing)."
  - "Kept required inline layout properties in Sidebar.tsx alongside .deckify-* classes so jsdom unit assertions remain accurate while CSS classes drive visual theming."
  - "Deferred modal shell inline-style container edits inside modalOverlays.tsx to Plan 56-05 (Wave 3) per plan boundary; modalTabRenderer.tsx and DeckifyExpandedModal.tsx contain no inline style regressions."
---

# Phase 56 Plan 02: QAM, Sidebar & Expanded Modal Shell Summary

Revamped the Quick Access Menu (QAM) to a compact ~300px layout with 2-row transport controls, an always-visible promoted `"Open Deckify (Full Screen)"` CTA, zero `.blur()` calls, and fixed `--deckify-focus-ring` usage; aligned `Sidebar.tsx` to SteamOS dark-slate tokens and `.deckify-*` utility classes with crisp active tab indicators.

## Files Modified

- `src/app/qam/QuickAccessMenu.tsx` — Added always-visible `QamOpenDeckifyCta` (`data-testid="qam-open-deckify-cta"`) rendered in both idle and playing states; migrated repeated inline styles in `renderQamDjInterludeBar`, `QamQuarantineBanner`, `QamEcoQuickActions`, and `QamIdleCard` to `.deckify-*` classes (`.deckify-qam`, `.deckify-qam-card`, `.deckify-qam-cta`, `.deckify-tabular`, `.deckify-flex-row`, `.deckify-flex-col`, `.deckify-flex-between`, `.deckify-muted`); removed redundant fragment inside `DeckifyErrorBoundary` to stay under `max-lines-per-function` (79/80 lines).
- `src/app/qam/QamControlsLeaf.tsx` — Removed `blurAnd` wrapper and all `.blur?.()` calls so gamepad focus is preserved across button presses; split `QamTransportRow` into clean 2-row transport controls (`qam-transport-primary`: Prev / Play-Pause / Next; `qam-transport-secondary`: Shuffle / Repeat / Like / Voice); migrated inline styles to `.deckify-qam`, `.deckify-qam-transport`, `.deckify-flex-row`, `.deckify-flex-between`, `.deckify-badge`, and `.deckify-tabular`; removed duplicate `openRow` from `QamSecondaryControls` and unused `openExpandedView` import.
- `src/app/qam/QamPinnedQueueSection.tsx` — Fixed double-wrapped `border: "1px solid var(--deckify-focus-ring, #fff)"` to use `var(--deckify-accent, #1DB954)` / `var(--deckify-border)` while `focusHalo(focused)` handles the 2px outline; migrated `PinnedPill`, `QAM_CARD_STYLE`, and `QamOfflineOutboxCard` to `.deckify-pill`, `.deckify-qam-card`, `.deckify-flex-col`, `.deckify-flex-row`, `.deckify-muted`, and `.deckify-truncate`.
- `src/app/qam/QamQrLoginPanel.tsx` — Migrated `QamTvLayoutOverride`, `QamEcoSleepBanner`, `PendingClientIdBanner`, and loading skeleton to `.deckify-qam-card`, `.deckify-section-label`, `.deckify-flex-col`, `.deckify-flex-row`, and `.deckify-muted` with semantic dark-slate CSS tokens.
- `src/app/qam/QuickAccessMenu.test.tsx` — Added assertion verifying the promoted `"Open Deckify (Full Screen)"` CTA is visible while playing, 2-row transport containers render, and clicking Play/Pause does not invoke `.blur()`.
- `src/app/qam/qamGap50.test.tsx` — Updated isolated `QamSecondaryControls` idle-state assertion now that `"Open Deckify (Full Screen)"` is rendered at the `QuickAccessMenu` level by `QamOpenDeckifyCta`.
- `src/shared/components/Sidebar.tsx` — Migrated to `.deckify-sidebar`, `.deckify-sidebar-item`, `.deckify-sidebar-item-active` (with 3px left accent indicator bar and `data-active`), `.deckify-section-label`, `.deckify-card`, `.deckify-badge`, `.deckify-btn`, `.deckify-btn-ghost`, `.deckify-flex-row`, `.deckify-flex-col`, and `.deckify-truncate`.
- `src/shared/components/Sidebar.test.tsx` — Added assertions for `data-active="true"`, `.deckify-sidebar-item-active`, `.deckify-sidebar`, and `.deckify-card` on the mini-player.

## Verification Results

- `grep -rn "\.blur" src/app/qam/ --exclude="*.test.*"` → **0 matches**
- `grep -rn "solid var(--deckify-focus-ring" src/app/qam/ --exclude="*.test.*"` → **0 matches**
- `python3 scripts/check_file_size.py` → **PASS**
- `python3 scripts/check_import_layering.py` → **PASS**
- `npx eslint` on all plan files → **PASS** (0 errors, 0 warnings)
- `npm run typecheck` (`tsc --noEmit`) → **PASS**
- `npx vitest run src/app/qam/ src/shared/components/Sidebar.test.tsx src/app/modal/DeckifyExpandedModal.test.tsx` → 8/10 files passed (69/71 tests); after updating `src/app/qam/qamGap50.test.tsx` and re-running with sibling Wave 2 `InteractiveRow.tsx` update in place:
  - `npx vitest run src/app/qam/qamGap50.test.tsx src/shared/components/Sidebar.test.tsx` → **2/2 files, 15/15 tests PASS**

## Deviations

1. **[Rule 1 - Lint fix]** Removing the redundant `<>...</>` fragment inside `DeckifyErrorBoundary` in `QuickAccessMenu.tsx` brought `renderQamSections` from 81 lines down to 79 lines to satisfy `max-lines-per-function`.
2. **[Rule 3 - Test alignment]** Updated `src/app/qam/qamGap50.test.tsx:318` because `QamSecondaryControls` no longer duplicates `"Open Deckify (Full Screen)"` (now always rendered via `QamOpenDeckifyCta` inside `QuickAccessMenu`).
3. **Note on `modalTabRenderer.tsx` / `DeckifyExpandedModal.tsx`**: Neither file had inline style objects to migrate; all modal shell container styles live in `src/app/modal/modalOverlays.tsx` (owned by Plan `56-05` in Wave 3), which was left untouched per plan scope.
4. **No git commit**: Per orchestrator instructions, no `git add` or `git commit` was run (sibling executor `56-03` running in parallel).
