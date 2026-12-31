---
phase: 56-full-app-ui-ux-visual-revamp-design-system-migration
plan: "01"
subsystem: ui-design-system
tags: [theme, tokens, css-utilities, wcag, contrast, focus-ring]
requires: []
provides:
  - src/shared/theme/{tokens,utilities,index}.ts CSS Loader-compatible dark-slate design tokens and .deckify-* utilities
  - WCAG 2.x relative luminance, contrast ratio, and lightness-lifting accent helpers in src/shared/utils/accentTheme.ts
  - Fixed --deckify-surface-hover collision and SteamMenuPositionPickerModal double-wrapped focus ring
affects:
  - src/core/styles.ts
  - src/core/themeBus.ts
  - src/shared/components/SteamMenuPositionPickerModal.tsx
key-files:
  created:
    - src/shared/theme/tokens.ts
    - src/shared/theme/utilities.ts
    - src/shared/theme/index.ts
  modified:
    - src/shared/utils/accentTheme.ts
    - src/shared/utils/accentTheme.test.ts
    - src/core/styles.ts
    - src/core/themeBus.ts
    - src/core/themeBus.test.ts
    - src/shared/components/SteamMenuPositionPickerModal.tsx
    - src/shared/components/SteamMenuPositionPickerModal.test.tsx
decisions:
  - Decoupled --deckify-surface-hover (rgba(255, 255, 255, 0.12)) from --gpSystemLightGrey (reserved exclusively for --deckify-text-muted).
  - Lifted extracted album-art accents against #1A222C with >= 3.0:1 UI floor so they satisfy >= 3.0:1 on both #0E141B and #1A222C.
  - Added --deckify-accent-text synced by themeBus via ensureAccessibleAccent(..., "#1A222C", 4.5) for guaranteed text contrast.
status: complete
---

# Phase 56 Plan 01: Design-System Token Foundation & WCAG Accent Fixes Summary

CSS Loader-compatible SteamOS dark-slate tokens, reusable `.deckify-*` utility classes, WCAG 2.x contrast enforcement in `accentTheme.ts`, and core token/focus-ring bug fixes wired through `styles.ts` and `themeBus.ts`.

## Changes Made

### Created Files
- `src/shared/theme/tokens.ts` — Canonical SteamOS dark-slate CSS custom properties (`--deckify-bg`, `--deckify-surface`, `--deckify-surface-elevated`, `--deckify-surface-hover`, `--deckify-border`, `--deckify-text`, `--deckify-text-muted`, `--deckify-accent`, `--deckify-accent-rgb`, `--deckify-accent-text`, `--deckify-danger`, `--deckify-focus-ring`, spacing/radius/font/shadow scales, z-index tiers, responsive `--deckify-scale` media queries, `@keyframes deckify-skeleton-pulse`), and `getSemanticTokenVars()`.
- `src/shared/theme/utilities.ts` — Reusable `.deckify-*` utility stylesheet (`DECKIFY_UTILITY_CSS`) covering layout, typography, cards, rows, buttons, pills/chips/badges, tabs, sidebar, QAM, lyrics, now playing, TV split-view, equalizer, overlay, and modals.
- `src/shared/theme/index.ts` — Barrel export for `tokens.ts` and `utilities.ts`.

### Modified Files
- `src/shared/utils/accentTheme.ts` — Added `relativeLuminance`, `contrastRatio`, `ensureAccessibleAccent`, and exported dark-slate/WCAG constants (`DEFAULT_DARK_BG_HEX`, `DEFAULT_ELEVATED_BG_HEX`, `WCAG_TEXT_CONTRAST_MIN`, `WCAG_UI_CONTRAST_MIN`). Routed `extractAccentFromImageData` output through `ensureAccessibleAccent(..., "#1A222C", 3.0)`.
- `src/shared/utils/accentTheme.test.ts` — Added unit tests for `relativeLuminance`, `contrastRatio`, preset contrast (`>= 4.5:1` on `#0E141B` and `#1A222C`), HSL lightness lifting without hue collapse, and extracted deep-indigo accent contrast (`>= 3.0:1`).
- `src/core/styles.ts` — Composes `DECKIFY_CSS_TOKENS` from `DECKIFY_TOKEN_CSS` + `DECKIFY_UTILITY_CSS` and delegates `getSemanticThemeVars()` to `getSemanticTokenVars()`. Zero `--gpSystemLightGrey` references in `src/core/styles.ts`.
- `src/core/themeBus.ts` — Re-exports `DECKIFY_SURFACE_HOVER_VALUE` and `DECKIFY_TEXT_MUTED_VALUE` from `src/shared/theme/tokens.ts` and applies `--deckify-accent-text` using `ensureAccessibleAccent`.
- `src/core/themeBus.test.ts` — Updated `accentTheme` mock for new exports and added assertions confirming `--deckify-surface-hover` decoupling and `.deckify-*` utility injection.
- `src/shared/components/SteamMenuPositionPickerModal.tsx` — Removed redundant `2px solid` wrapper around `var(--deckify-focus-ring, ...)`, passing `var(--deckify-focus-ring, 2px solid #1DB954)` directly to `setFocusOutline`.
- `src/shared/components/SteamMenuPositionPickerModal.test.tsx` — Added focus/blur test asserting `--deckify-focus-ring` is not double-wrapped.

## Verification Results

- `npx vitest run src/shared/utils/accentTheme.test.ts src/core/themeBus.test.ts src/shared/components/SteamMenuPositionPickerModal.test.tsx` — **PASS** (3 test files, 21 tests passed).
- `npx eslint` on all 10 created/modified files — **PASS** (0 errors, 0 warnings; resolved 1 `no-useless-assignment` error in `src/shared/utils/accentTheme.ts` before final re-check).
- `npm run typecheck` (`tsc --noEmit`) — **PASS** (exit 0).
- `python3 scripts/check_file_size.py` — **PASS**.
- `python3 scripts/check_import_layering.py` — **PASS**.
- `grep -n "gpSystemLightGrey" src/core/styles.ts src/shared/theme/tokens.ts` — **PASS** (appears solely on `DECKIFY_TEXT_MUTED_VALUE` in `src/shared/theme/tokens.ts`).

## Deviations from Plan

- **[Rule 1 - Bug / Lint] Removed unused initial assignment in `ensureAccessibleAccent`** (`src/shared/utils/accentTheme.ts`): ESLint flagged `let candidate = color;` with `no-useless-assignment`; replaced with loop-scoped `const candidate`.
- **Git commit / STATE.md / ROADMAP.md**: Skipped per orchestrator instructions (orchestrator will commit all of Phase 56 after Wave 3).

## Deferred / Tracked for Next Plans

- Second double-wrapped `--deckify-focus-ring` site at `src/app/qam/QamPinnedQueueSection.tsx:89` is scheduled for Plan `56-02` (Wave 2).

## Self-Check: PASSED
- All 3 created files and 7 modified files verified on disk.
- No `git add`, `git commit`, `STATE.md`, or `ROADMAP.md` changes performed.
