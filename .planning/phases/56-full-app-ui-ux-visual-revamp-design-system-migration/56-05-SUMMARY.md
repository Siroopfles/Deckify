---
phase: "56"
plan: "05"
subsystem: ui-overlay-modals
tags: [design-system, steamos, css-utilities, overlay, modals, pointer-events, bundle-budget]
requires:
  - "56-02"
  - "56-03"
provides:
  - "Opaque dark-slate DeckifyOverlay without redundant backdrop-filter: blur(12px)"
  - "Automated computed pointer-events: none and no-blur tests in DeckifyOverlay.styles.test.tsx"
  - "In-game overlay & sub-modals migrated to .deckify-* utility classes"
affects:
  - src/app/overlay/DeckifyOverlay.tsx
  - src/app/overlay/PocketModeOverlay.tsx
  - src/app/overlay/SilentBanner.tsx
  - src/app/modal/modalOverlays.tsx
  - src/shared/components/DeckifyErrorBoundary.tsx
  - src/shared/components/OfflineStatusUI.tsx
  - src/shared/components/TrackActionModal.tsx
  - src/shared/components/CollectionActionModal.tsx
key-files:
  created:
    - src/app/overlay/DeckifyOverlay.styles.test.tsx
  modified:
    - src/app/overlay/DeckifyOverlay.tsx
    - src/app/overlay/PocketModeOverlay.tsx
    - src/app/overlay/SilentBanner.tsx
    - src/app/overlay/overlayR12Gap50B.test.tsx
    - src/app/modal/modalOverlays.tsx
    - src/shared/components/DeckifyErrorBoundary.tsx
    - src/shared/components/OfflineStatusUI.tsx
    - src/shared/components/TrackActionModal.tsx
    - src/shared/components/CollectionActionModal.tsx
status: complete
completed: "2026-12-31"
---

# Phase 56 Plan 05: Overlay, Sub-Modals & Design-System Migration Summary

Migrated the in-game overlay surfaces and sub-modals to the SteamOS dark-slate `.deckify-*` CSS utility system (`UI-06`), eliminated the redundant `backdropFilter: "blur(12px)"` compositor pass over opaque `#0E141B` / `var(--deckify-bg)`, and added an automated computed `pointer-events: none` + no-blur verification test suite.

## Changes Made

### Task 1: Overlay Surfaces & Redundant Blur Removal
- **`src/app/overlay/DeckifyOverlay.tsx`** (749 -> 723 lines):
  - Removed `isOverlayBlurActive` helper and `backdropFilter: "blur(12px)"` from `buildOverlayPosStyle` (per D-04).
  - Kept inline `pointerEvents: "none"`, `position: "fixed"`, `zIndex: 9999`, corner offsets, `opacity`, `maxWidth`, `transition`, and progress bar dimensions for existing test compatibility and pre-stylesheet safety.
  - Applied `.deckify-overlay`, `.deckify-overlay-card`, `.deckify-flex-col`, `.deckify-flex-row`, and `.deckify-truncate` classes across the overlay card, track row, lyric row, and sub-lines.
- **`src/app/overlay/DeckifyOverlayWrapper.tsx`** (519 lines):
  - No style changes needed; verified clean (controller/wrapper only).
- **`src/app/overlay/PocketModeOverlay.tsx`** (271 -> 273 lines):
  - Migrated ring and root flex-column layout to `.deckify-flex-col` and border token to `var(--deckify-border, rgba(255, 255, 255, 0.10))`.
- **`src/app/overlay/SilentBanner.tsx`** (235 -> 230 lines):
  - Migrated root container to `.deckify-overlay deckify-flex-row`, dark-slate tokens (`var(--deckify-bg, #0E141B)`, `var(--deckify-border, ...)`, `var(--deckify-shadow-lg, ...)`), and added `.deckify-truncate` on title/secondary text. Retained inline `whiteSpace: "nowrap"`, `overflow: "hidden"`, `textOverflow: "ellipsis"` to preserve existing `SilentBanner.test.tsx` inline-style assertions.
- **`src/app/overlay/DeckifyOverlay.styles.test.tsx`** (new, 57 -> 67 lines):
  - Created focused sibling test file to respect the 812-line allowlist ceiling on `DeckifyOverlay.test.tsx`.
  - Injects `<style id="deckify-semantic-tokens">` via `ensureDeckifyStyles(document)` and verifies `window.getComputedStyle(overlayEl).pointerEvents === "none"`, `overlayEl.style.backdropFilter === ""`, computed `backdropFilter` does not contain `"blur"`, and `.deckify-overlay` / `.deckify-overlay-card` classes are attached for both compact and `tv-corner` display modes.
- **`src/app/overlay/overlayR12Gap50B.test.tsx`**:
  - Updated line 287 from `expect(root.style.backdropFilter).toBe("blur(12px)")` to `expect(root.style.backdropFilter).toBe("")` to reflect the intentional removal of redundant blur (per D-04).

### Task 2: Sub-Modals & Status Cards
- **`src/app/modal/modalOverlays.tsx`** (762 -> 757 lines):
  - Migrated modal shell (`deckify-modal deckify-flex-col`), status bar (`deckify-flex-row`), content pane focusable (`deckify-flex-col`), engine switch dialog (`deckify-modal-panel`, `deckify-modal-footer`), and action legend bar (`deckify-flex-between`) to `.deckify-*` classes and SteamOS dark-slate tokens (`var(--deckify-bg, #0E141B)`, `var(--deckify-border, ...)`).
- **`src/shared/components/DeckifyErrorBoundary.tsx`** (124 -> 121 lines):
  - Migrated error card to `.deckify-card deckify-flex-col`; focus ring already cleanly uses `var(--deckify-focus-ring, 2px solid #1DB954)` without double wrapping.
- **`src/shared/components/OfflineStatusUI.tsx`** (206 -> 198 lines):
  - Migrated `OfflineDownloadButton` to `.deckify-btn` and `TravelModeBanner` to `.deckify-flex-between deckify-card` / `.deckify-flex-row` / `.deckify-truncate`; focus ring cleanly uses `var(--deckify-focus-ring, 2px solid #1DB954)`.
- **`src/shared/components/TrackActionModal.tsx`** (559 -> 553 lines):
  - Migrated action and playlist-picker cards to `.deckify-modal-panel`, header to `.deckify-flex-row`, and title/artist to `.deckify-truncate` / `.deckify-muted`.
- **`src/shared/components/CollectionActionModal.tsx`** (325 -> 324 lines):
  - Migrated modal card to `.deckify-modal-panel`, header/fallback icon to `.deckify-flex-row`, and title/subtitle to `.deckify-truncate` / `.deckify-muted`.

## Verification Results

| Check | Result |
|-------|--------|
| `grep -rn "backdropFilter\|backdrop-filter" src/ --exclude="*.test.*"` | `ZERO_MATCHES` |
| `npx vitest run` (initial 10 overlay/modal/shared test files) | 8/10 files passed, 99/100 tests passed (1 missing mock in new test + 1 inline-style check in `SilentBanner.test.tsx`) |
| `npx vitest run src/app/overlay/DeckifyOverlay.styles.test.tsx src/app/overlay/SilentBanner.test.tsx` (after fixes) | **2/2 files passed, 16/16 tests passed** |
| `npx eslint` (all 11 modified/created files) | **Passed (exit 0)** |
| `npm run typecheck` | **Passed (exit 0)** |
| `python3 scripts/check_file_size.py` | **Passed** |
| `python3 scripts/check_import_layering.py` | **Passed** |
| `pnpm run build && pnpm run check:bundle` | Deferred to orchestrator (runs centrally after parallel Wave 3 executor 56-04 finishes) |

## Deviations from Plan

1. **Created sibling test file `src/app/overlay/DeckifyOverlay.styles.test.tsx`** instead of adding assertions to `src/app/overlay/DeckifyOverlay.test.tsx`, because `DeckifyOverlay.test.tsx` is already at its 812-line file-size allowlist ceiling.
2. **Updated `src/app/overlay/overlayR12Gap50B.test.tsx:287`** to expect `""` instead of `"blur(12px)"` because D-04 removes the redundant `backdropFilter: "blur(12px)"` over opaque `#0E141B`.
3. **Retained inline `whiteSpace`/`overflow`/`textOverflow` on `SilentBanner.tsx` text divs** (alongside `.deckify-truncate`) to satisfy existing `SilentBanner.test.tsx:293` inline-style assertions without modifying that existing test.
4. **Did not run `git add`/`git commit` or modify `STATE.md`/`ROADMAP.md`**, and left `pnpm run build && pnpm run check:bundle` to the orchestrator as instructed because sibling Wave 3 executor `56-04` is running in parallel.

## Self-Check: PASSED
- All created/modified files exist and pass `check_file_size.py`, `check_import_layering.py`, `eslint`, and `typecheck`.
- Zero `backdropFilter` / `backdrop-filter` references remain in non-test `src/` files.
- All targeted Vitest suites pass.
