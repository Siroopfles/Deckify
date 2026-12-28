---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 09
status: complete
subsystem: frontend-tests-lint
tags: [vitest, rtl, jsdom, eslint, kill-switches, test-theater]
requires: ["50-01", "50-02"]
provides:
  - "src/features/featureKillSwitches.test.tsx (moved from tests/unit/ under tsc + eslint + RTL)"
  - "src/test/deckyUiMock.tsx (documented @decky/ui test-double boundary, T-50-18)"
  - "RTL-migrated tests across src/app, src/shared, and src/i18n with zero manual react mocks"
  - "ESLint --max-warnings lowered from 118 to 95 (94 actual warnings)"
affects: ["50-10", "50-11", "50-12"]
tech-stack:
  added: []
  patterns:
    - "Shared createDeckyUiMock() test-double boundary for @decky/ui primitives only; real React 18 + jsdom + RTL"
key-files:
  created:
    - src/test/deckyUiMock.tsx
  modified:
    - src/features/featureKillSwitches.test.tsx
    - src/test/setup.ts
    - src/core/chords.test.ts
    - scripts/check_test_theater.py
    - .github/workflows/ci.yml
    - src/shared/components/InteractiveRow.tsx
    - .planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-PARITY-BASELINE.json
  deleted:
    - tests/unit/featureKillSwitches.test.tsx
    - src/chords.test.ts
decisions:
  - "Added src/test/deckyUiMock.tsx as the single documented @decky/ui test-double boundary (T-50-18) so tests never mock react or jsx-runtime."
  - "Merged non-duplicate test cases from root src/chords.test.ts into src/core/chords.test.ts before removing the root duplicate (TEST-12)."
  - "Forwarded aria-disabled in InteractiveRow to Focusable after the real RTL FolderPickerModal test surfaced the missing prop."
  - "Fixed pre-existing TS2322 visualizerStyle='bars' -> 'left_bars' in featureKillSwitches.test.tsx once moved under tsc."
metrics:
  tasks: 3
  commits: 3
  plan_head_before: defc30e1b32a6760d1bf3285c6e54199e17bb93d
  plan_head_after: f90790e50b7665b75364ab5c8dad08a4585b5075
  completed: 2026-12-21
---

# Phase 50 Plan 09: RTL-migratie batch 1 (app, shared, i18n), featureKillSwitches & ESLint cap 95 Summary

Alle handmatige `vi.mock("react", ...)` mocks in `src/app/`, `src/shared/`, `src/i18n/` en `featureKillSwitches.test.tsx` zijn vervangen door echte React 18 + jsdom + `@testing-library/react` tests (netto **-4.458 regels** fake-React harness verwijderd), `featureKillSwitches.test.tsx` staat nu onder `tsc`/`eslint` in `src/features/`, `src/chords.test.ts` is samengevoegd met `src/core/chords.test.ts` en verwijderd, en het aantal ESLint-warnings is echt verlaagd van **118 naar 94** (CI-cap: **95**).

## Commits

- `1bff877` — `test(50-09): move featureKillSwitches.test.tsx to src/ and migrate to RTL`
- `9e0d0b5` — `test(50-09): migrate app, shared, and i18n tests to RTL and dedupe chords.test.ts`
- `f90790e` — `refactor(50-09): reduce ESLint warnings from 118 to 94 and lower CI cap to 95`

## Task Results

### Task 1: `featureKillSwitches.test.tsx` verplaatsen en assert fixen (TEST-11, TEST-06, D-03)
- Verplaatst met `git mv` van `tests/unit/featureKillSwitches.test.tsx` naar `src/features/featureKillSwitches.test.tsx`.
- Gedeelde `@decky/ui` test-double toegevoegd in `src/test/deckyUiMock.tsx` (T-50-18) en gedocumenteerd in `src/test/setup.ts`.
- Kill-switch assertions gefixt:
  - `system_storage` categorie controleert dat `BackupManagerCard` wél rendert als `backup` aan staat en wordt weggelaten als `backup` uit staat.
  - `controls_chords` categorie controleert dat `ChordBindingsCard` wél rendert als `input_chords` aan staat en wordt weggelaten als `input_chords` uit staat.
- Pre-existing typefout (`visualizerStyle="bars"` i.p.v. `"left_bars"`) opgelost zodra `tsc` het bestand meenam.
- `50-PARITY-BASELINE.json` opnieuw gesnapshottet (`python: 124/1608/7921`, `vitest: 73/745/3661`).

### Task 2: `app`/`shared`/`i18n` react-mock tests migreren naar RTL (TEST-10, TEST-12, D-03)
- Alle **20** resterende testbestanden in `src/app/`, `src/shared/` en `src/i18n/` gemigreerd naar echte React 18 lifecycle + RTL (`render`, `renderHook`, `act`, `fireEvent`, `screen`), inclusief `removeEventListener`/unregister cleanup-assertions.
- Niet-dubbele testcases uit `src/chords.test.ts` samengevoegd in `src/core/chords.test.ts`; root-duplicaat `src/chords.test.ts` verwijderd.
- Alle **21** gemigreerde paden verwijderd uit `ALLOWLIST_REACT_MOCK` in `scripts/check_test_theater.py`.
- `python3 scripts/check_test_theater.py` → **PASSED (6 checks)**.

### Task 3: ESLint-warnings afbouwen en cap naar 95 (D-06)
- `--max-warnings` in `.github/workflows/ci.yml` verlaagd van **118** naar **95**.
- Geen enkele ESLint-regel uitgezet in `eslint.config.js`.

| Regel | Voor | Na | Delta |
|-------|-----:|---:|------:|
| `max-lines-per-function` | 76 | ~64 | -12 |
| `complexity` | 39 | ~29 | -10 |
| `max-params` | 3 | 1 | -2 |
| **Totaal warnings** | **118** | **94** | **-24** |
| **Errors** | **0** | **0** | **0** |

Refactors:
- `src/shared/components/TrackFilterSortBar.tsx`: `isWithinRange` omgezet naar options-object.
- `src/shared/components/FolderPickerModal.tsx`: `validateMoveRequest` geëxtraheerd uit `movePlaylistToFolder`.
- `src/shared/components/CollectionActionModal.tsx`: `renderPlaylistActionRows` geëxtraheerd.
- `src/shared/components/JamQrModal.tsx`: `useJamModalEscapeKey` geëxtraheerd.
- `src/shared/hooks/useGrabMoveOrder.ts`: `usePendingRafCleanup` en `useGrabRefs` geëxtraheerd.
- `src/shared/hooks/usePlaybackClock.ts`: `applyConfig` en `handleSuppressionWindow` geëxtraheerd uit `updateOptions`.
- `src/shared/hooks/usePlaybackStatus.ts`: `useOptimisticIntent` geëxtraheerd.
- `src/shared/hooks/useTriggerNavigation.ts`: `attachVgpAndKeyListeners` geëxtraheerd.
- `src/app/overlay/DeckifyOverlay.tsx`: `renderOverlayArtwork`, `getLyricRowMetrics`, `getCornerOffsets`, `isOverlayBlurActive` geëxtraheerd.
- `src/app/overlay/DeckifyOverlayWrapper.tsx`: `applyOverlayTiming` geëxtraheerd.
- `src/app/modal/DeckifyExpandedModal.tsx`: `useModalTransportCoalescers`, `applyArtistResponses`, `loadArtistDetails` geëxtraheerd.
- `src/app/modal/modalDrilldowns.ts`: `runOptimisticQueuePlay` geëxtraheerd.
- `src/app/modal/modalTabRenderer.tsx`: `renderFolderPickerOverlay` en `renderOnboardingOverlay` geëxtraheerd.
- `src/app/qam/QamPinnedQueueSection.tsx`: `executeStartOAuthQr`, `executeConfirmPendingClientId`, `executeQuickPlayPinned` geëxtraheerd.
- `src/app/qam/QamQrLoginPanel.tsx`: `getQrLoginPrompt`, `getBookmarkDescription`, `PendingClientIdBanner` geëxtraheerd.
- `src/app/tv/SpectrumVisualizerLeaf.tsx`: `renderTvArtworkOrCanvas` geëxtraheerd.
- `src/app/overlay/DeckifyOverlayWrapper.test.tsx` & `src/app/qam/QuickAccessMenu.test.tsx`: `callable` `if`-ketens vervangen door `rpcMap` lookups.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Missing `aria-disabled` forwarding in `InteractiveRow`**
- **Found during:** Task 2 (`FolderPickerModal` RTL test)
- **Issue:** `InteractiveRow` accepteerde en stuurde `aria-disabled` niet door naar `<Focusable>`, waardoor read-only native folders geen `aria-disabled="true"` in de DOM kregen.
- **Fix:** `"aria-disabled"?: boolean` toegevoegd aan `InteractiveRowProps` en doorgestuurd naar `<Focusable>`.
- **Commit:** `9e0d0b5`

**2. [Rule 1 - Bug] Pre-existing type mismatch `visualizerStyle="bars"` in `featureKillSwitches.test.tsx`**
- **Found during:** Task 1 (`pnpm run typecheck`)
- **Issue:** `TvVisualizerStyle` staat `"left_bars" | "bottom_strip" | "mirrored_bars"` toe; `"bars"` werd eerder genegeerd omdat de test in `tests/unit/` buiten `tsconfig.json` stond.
- **Fix:** Gewijzigd naar `"left_bars"`.
- **Commit:** `1bff877`

**3. [Rule 3 - Blocking] Literal source assertion in `src/phase49AppFeaturesHigh.test.ts:208`**
- **Found during:** Task 1 pre-commit hook (`vitest related`)
- **Issue:** `phase49AppFeaturesHigh.test.ts` controleerde letterlijk op `const blurEnabled = isVisible && isPlaying && !ecoActive && !animationsSuspended && !isDocHidden;` in `DeckifyOverlay.tsx`.
- **Fix:** Exacte expressie behouden binnen de geëxtraheerde `isOverlayBlurActive` helper zodat zowel ESLint-complexity als `phase49AppFeaturesHigh.test.ts` groen zijn.
- **Commit:** `f90790e`

## Verification

- `pnpm run typecheck` → **0 errors**
- `pnpm exec eslint src/ --max-warnings=95` → **0 errors, 94 warnings**
- `python3 scripts/check_test_theater.py` → **PASSED (6 checks)**
- `vitest` (pre-commit hook Commit 1): **73/73 files, 796/796 tests PASSED**
- `pytest` (pre-commit hook Commit 1): **55/55 passed**
- `vitest related` (pre-commit hook Commit 2): **37/37 files, 494/494 tests PASSED**
- `vitest related` (pre-commit hook Commit 3): **26/26 files, 310/310 tests PASSED**

## Self-Check: PASSED
