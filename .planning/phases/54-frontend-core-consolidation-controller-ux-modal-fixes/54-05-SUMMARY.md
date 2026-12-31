---
phase: 54-frontend-core-consolidation-controller-ux-modal-fixes
plan: 05
subsystem: frontend-ux-i18n
tags: [eq-coalescing, latency-calibration, focus-halo, dpad-navigation, i18n, 9-locales]
status: complete
requires:
  - 54-01
  - 54-04
provides:
  - Optimistic + 120ms coalesced EQ/preamp slider RPC writes with unified 4-part sync signature
  - Auto-focused, controller-navigable LatencyCalibrationModal with Web Audio synthetic click bursts
  - High-contrast focus halo on VolumeBar
  - Clean single-stop D-pad focus on EpisodeRow (nested focusable removed)
  - 9-locale i18n migration for QAM idle/auth/error strings and modal travel-mode/engine-switch dialogs
affects:
  - src/features/settings/settingsAudioCards.tsx
  - src/features/settings/LatencyCalibrationModal.tsx
  - src/features/playback/NowPlayingControlsLeaf.tsx
  - src/features/library/PodcastsTab.tsx
  - src/app/qam/QuickAccessMenu.tsx
  - src/app/modal/modalOverlays.tsx
  - src/i18n/locales/*.ts
  - py_modules/assets/locales/*.json
key_files:
  created: []
  modified:
    - src/features/settings/settingsAudioCards.tsx
    - src/features/settings/settingsCardsR6Gap50.test.tsx
    - src/features/settings/settingsR15Gap50.test.tsx
    - src/features/settings/settingsR4Gap50.test.tsx
    - src/features/settings/settingsR7Gap50B.test.tsx
    - src/features/settings/LatencyCalibrationModal.tsx
    - src/features/settings/LatencyCalibrationModal.test.tsx
    - src/features/playback/NowPlayingControlsLeaf.tsx
    - src/features/library/PodcastsTab.tsx
    - src/features/library/libraryR12Gap50C.test.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - src/app/qam/QuickAccessMenu.test.tsx
    - src/app/modal/modalOverlays.tsx
    - src/i18n/locales/en.ts
    - src/i18n/locales/de.ts
    - src/i18n/locales/es.ts
    - src/i18n/locales/fr.ts
    - src/i18n/locales/ja.ts
    - src/i18n/locales/ko.ts
    - src/i18n/locales/nl.ts
    - src/i18n/locales/pt-BR.ts
    - src/i18n/locales/zh-CN.ts
    - py_modules/assets/locales/en.json
    - py_modules/assets/locales/de.json
    - py_modules/assets/locales/es.json
    - py_modules/assets/locales/fr.json
    - py_modules/assets/locales/ja.json
    - py_modules/assets/locales/ko.json
    - py_modules/assets/locales/nl.json
    - py_modules/assets/locales/pt-BR.json
    - py_modules/assets/locales/zh-CN.json
requirements: [UX-05, UX-06]
completed: 2026-12-31
---

# Phase 54 Plan 05: Slider Coalescing, Latency Calibration, Focus UX & 9-Locale i18n Summary

EQ/preamp sliders now coalesce trailing RPC writes at 120ms under a unified 4-part sync signature, `LatencyCalibrationModal` auto-focuses with controller cancel support and dual-pulse Web Audio click bursts, `VolumeBar` renders a visible focus halo, `EpisodeRow` removes its nested focusable, and in-scope QAM/modal strings are migrated across all 9 locales and exported JSON assets.

## Changes Made

### Task 1: EQ & preamp slider coalescing (`src/features/settings/settingsAudioCards.tsx`)
- Added `EQ_WRITE_COALESCE_MS = 120` and `buildEqSyncSig(preset, bands, mode, db)` returning `${preset}:${bands.join(",")}:${mode}:${db}`.
- Applied `buildEqSyncSig` consistently across `applyEqSync`, `handleBandChange`, `handleSelectPreset`, `handlePreampModeChange`, and `handlePreampDbChange`.
- Updated `handleBandChange` and `handlePreampDbChange` to apply optimistic React state/ref updates immediately and schedule a single trailing `setTimeout(..., EQ_WRITE_COALESCE_MS)` for `rpcClient.setEqBands` / `rpcClient.setEqPreamp("manual", ...)`.
- Added unmount cleanup `useEffect` clearing pending band and preamp timers.
- Kept `settingsAudioCards.tsx` under the 800-line budget (791 lines).

### Task 2: Controller UX fixes
- **`src/features/settings/LatencyCalibrationModal.tsx` & `.test.tsx`**:
  - Wired `useVgpOnCancel(modalPanelRef, onClose, isOpen)` and wrapped modal contents in `<Focusable flow-children="column" onCancelButton={onClose}>`.
  - Auto-focused `[data-testid="latency-tap-btn"]` on open via `requestAnimationFrame` with cleanup.
  - Upgraded `playClickTone` to synthesize a two-pulse transient click burst (`triangle` 1050Hz + `sine` 1680Hz within ~45ms) via Web Audio API while keeping safe fallback handling.
  - Updated existing `Focusable` test expectation for the outer column wrapper and added a unit test verifying auto-focus, `vgp_oncancel` close, and dual-oscillator click burst scheduling.
- **`src/features/playback/NowPlayingControlsLeaf.tsx`**:
  - Added `focused` state to `VolumeBar`, wired `onGamepadFocus` / `onGamepadBlur` / `onFocus` / `onBlur`, and applied `focusHalo(focused)` to the `role="slider"` `<Focusable>` element.
- **`src/features/library/PodcastsTab.tsx`**:
  - Removed the nested `<OfflineDownloadButton>` inside `EpisodeRow`'s `<InteractiveRow>` while keeping `<OfflineBadge>` and progress bar intact (`onToggleOfflineDownload` prop kept as `_onToggleOfflineDownload` for compatibility).

### Task 3: 9-locale i18n migration
- **`src/app/qam/QuickAccessMenu.tsx`**: migrated `QamIdleCard` (`qam.idleTitle`, `qam.idleBody`), `auth_expired` toast (`qam.sessionExpiredToast`, replacing hardcoded Dutch), and `showActionError` (`qam.actionFailedToast`).
- **`src/app/modal/modalOverlays.tsx`**: migrated travel mode pill (`modal.travelModeOn`, `modal.travelMode`) and engine-switch download dialog (`modal.engineSwitchTitle`, `modal.engineSwitchBody`, `modal.engineSwitchStay`, `modal.engineSwitchConfirm`). Extracted `EngineSwitchDialogContent` FC inside `renderModalEngineSwitchDialog` so all existing callers and tests work without signature changes.
- Added all 10 new keys across all 9 locale source files (`src/i18n/locales/*.ts`) and regenerated `py_modules/assets/locales/*.json` via `python3 scripts/codegen.py`.
- Updated `src/app/qam/QuickAccessMenu.test.tsx` to assert the English `auth_expired` toast string (`"Session expired — please sign in again"`).

## Deviations from Plan

### Auto-fixed Issues
1. **[Rule 3 - Blocking] Regenerated `py_modules/assets/locales/*.json` via `scripts/codegen.py`**
   - **Found during:** Verification (`src/i18n/i18n.test.ts`).
   - **Issue:** `i18n.test.ts` verifies key parity against the generated `py_modules/assets/locales/*.json` assets, not just `src/i18n/locales/*.ts`.
   - **Fix:** Ran `python3 scripts/codegen.py`, which updated only the 9 locale JSON files.
2. **[Rule 1 - Bug] Updated `QuickAccessMenu.test.tsx` assertion for migrated `auth_expired` toast**
   - **Found during:** Verification (`src/app/qam/QuickAccessMenu.test.tsx`).
   - **Issue:** Test asserted the removed hardcoded Dutch string `"Sessie verlopen — log opnieuw in"`.
   - **Fix:** Updated the assertion to `"Session expired — please sign in again"`.
3. **[Rule 3 - Blocking] Wrapped `renderModalEngineSwitchDialog` body in `EngineSwitchDialogContent` FC**
   - **Issue:** Multiple existing test files call `renderModalEngineSwitchDialog(...)` without a `t` argument.
   - **Fix:** Returning `<EngineSwitchDialogContent {...props} />` allows calling `useTranslation()` inside without breaking any caller or test signature.
4. **[Rule 1 - Bug] Updated 5 legacy gap50 tests for coalescing & flattened EpisodeRow**
   - **Found during:** `.husky/pre-commit` full affected vitest run (142/147 passed).
   - **Issue:** Four EQ tests (`settingsCardsR6Gap50`, `settingsR15Gap50`, `settingsR4Gap50`, `settingsR7Gap50B`) asserted immediate RPC calls without waiting for the 120ms coalescing timer, and `libraryR12Gap50C` clicked the removed nested `Remove Download` button inside `EpisodeRow`.
   - **Fix:** Awaited 150ms for the trailing coalescing timer in the 4 EQ tests and updated `libraryR12Gap50C` to assert `queryByRole("button", { name: "Remove Download" }) === null`.

## Verification

- `npx vitest run src/features/settings/LatencyCalibrationModal.test.tsx src/features/playback/NowPlayingTab src/features/library/PodcastsTab src/app/modal/DeckifyExpandedModal.test.tsx` — **PASSED** (11/11 modal, 9/9 latency calibration, all NowPlayingTab & PodcastsTab suites green)
- `npx vitest run src/i18n/i18n.test.ts src/app/qam/QuickAccessMenu.test.tsx` — **PASSED** (17/17: 8/8 i18n parity, 9/9 QAM)
- `npm run typecheck` — **PASSED** (exit 0)
- `npx eslint` on all 16 modified TS/TSX files — **PASSED** (exit 0)
- `python3 scripts/check_file_size.py` — **PASSED**
- `python3 scripts/check_import_layering.py` — **PASSED**

## Self-Check: PASSED
