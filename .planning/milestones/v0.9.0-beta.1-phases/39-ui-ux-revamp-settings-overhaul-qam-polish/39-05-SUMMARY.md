---
phase: 39-ui-ux-revamp-settings-overhaul-qam-polish
plan: "05"
subsystem: ui
tags: [onboarding, wizard, folder-picker, modal, focus-guard, vitest]
requires:
  - phase: 39-02
    provides: "Phase 39 onboarding.* and folderPicker.* i18n keys across all 9 locales"
  - phase: 39-03
    provides: "SettingsTab onLaunchOnboarding prop under Settings > General > Run Setup Wizard"
  - phase: 39-04
    provides: "FolderPickerModal, movePlaylistToFolder helper, and CollectionActionModal.onMoveToFolder"
provides:
  - "Centered 4-step OnboardingWizardModal with step indicator, Skip for now, and Finish persistence"
  - "Unit tests for OnboardingWizardModal (src/features/onboarding/OnboardingWizardModal.test.tsx)"
  - "DeckifyExpandedModal overlay mounts for OnboardingWizardModal and FolderPickerModal with blocked focus guards"
  - "Exported shouldAutoShowOnboarding helper ensuring wizard auto-opens once only when loaded, incomplete, and unauthenticated"
affects: [39-06]
tech-stack:
  added: []
  patterns:
    - "Auto-open onboarding check gated on loaded status + !onboarding_completed + !authenticated via one-shot ref"
    - "Both renderDeckifyModalBundle and renderBundleTvSection include showOnboarding and folderPickerCollection in blocked"
key-files:
  created:
    - src/features/onboarding/OnboardingWizardModal.tsx
    - src/features/onboarding/OnboardingWizardModal.test.tsx
  modified:
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/app/modal/DeckifyExpandedModal.tabs.test.tsx
    - src/app/modal/DeckifyExpandedModal.test.tsx
key-decisions:
  - "Used DeckifyPillButton with flow-children='horizontal' containers in OnboardingWizardModal for guaranteed SteamOS controller focusHalo visibility."
  - "Derived playlistId via col.id || col.uri.split(':').pop() || '' when opening FolderPickerModal from CollectionActionItem."
  - "Used status.volume (the actual StatusResponse field) rather than volume_percent for initialVolume."
patterns-established:
  - "Wizard overlays write onboarding_completed = true on both Skip for now and Finish before closing."
requirements-completed: [UI-03, UI-05]
status: complete
completed: 2026-12-13
plan_head_before: edba9e3
plan_head_after: d10ce62
commits: 2
---

# Phase 39 Plan 05: First-Run Onboarding Wizard & Modal Overlay Wiring Summary

**Implemented the 4-step `OnboardingWizardModal` (`UI-03`) and wired both `OnboardingWizardModal` and `FolderPickerModal` (`UI-05`) into `DeckifyExpandedModal` with `blocked` D-pad focus guards and intact L1/R1 tab cycling.**

## Performance

- **Completed:** 2026-12-13
- **Tasks:** 2/2 completed
- **Commits:** 2 (`c658f46`, `d10ce62`)
- **Verification:** `vitest run` 57/57 files (607/607 tests) passed, `tsc --noEmit` passed, `eslint src/` 0 errors (29 warnings), Rollup build succeeded cleanly with 0 TS warnings.

## Accomplishments

- **Task 1 (`c658f46`) — `OnboardingWizardModal.tsx` & unit tests:**
  - Built a centered 4-step wizard (`Language & Theme` -> `Spotify Login` -> `Playback Engine` -> `Audio Defaults` + Done summary) using semantic `--deckify-accent` styling, zero external image URLs, and `flow-children="horizontal"` button rows for Steam Deck controller navigation.
  - Wired Step 1 locale selector (`useTranslation().setUiLanguage` + `rpcClient.setSetting("ui_language", ...)`) and `Dynamic Album Glow` toggle (`rpcClient.setSetting("accent_theme", ...)`).
  - Wired Step 2 auth status display (`onboarding.loggedInReady`) and login trigger delegating to `onStartLogin` or `rpcClient.startOAuth("qr")`.
  - Wired Step 3 engine cards (`librespot` vs `spotify_client`) persisted via `rpcClient.setSetting("audio_backend", ...)`.
  - Wired Step 4 default volume stepper (`rpcClient.setVolume`), audio quality (`96`/`160`/`320`/`lossless` via `rpcClient.setSetting("audio_quality", ...)`), auto-ducking toggle (`rpcClient.setSetting("auto_ducking", ...)`), and chosen-settings summary.
  - Both `"Skip for now"` (present on all steps) and `"Finish"` persist `onboarding_completed = true` via `rpcClient.setSetting("onboarding_completed", true)` before closing.
  - Added 5 unit tests in `src/features/onboarding/OnboardingWizardModal.test.tsx`.
- **Task 2 (`d10ce62`) — `DeckifyExpandedModal.tsx` overlay mounts & focus guard:**
  - Exported `shouldAutoShowOnboarding(status)` and wired a one-shot `useEffect` in `useModalUiState` that auto-opens `OnboardingWizardModal` only when `status` has loaded, `!status.settings?.onboarding_completed`, and `!status.authenticated`.
  - Passed `onLaunchOnboarding={() => core.ui.setShowOnboarding(true)}` in `buildEngineTabProps` for `Settings > General > Run Setup Wizard`.
  - Added `folderPickerCollection` state in `useModalDrilldownState` and wired `CollectionActionModal.onMoveToFolder` to close the action modal and open `FolderPickerModal`.
  - Mounted both `<FolderPickerModal />` (calling `movePlaylistToFolder`, `loadFolders()`, and `showToast(...)`) and `<OnboardingWizardModal />` inside `renderBundleOverlays`.
  - Added `core.ui.showOnboarding` and `core.drill.folderPickerCollection` to `blocked` in both `renderDeckifyModalBundle` and `renderBundleTvSection`.
  - Preserved L1/R1 `cycleMode` bindings completely untouched.
  - Extended `src/app/modal/DeckifyExpandedModal.tabs.test.tsx` with `shouldAutoShowOnboarding` coverage.

## Task Commits

1. **Task 1:** `c658f46` (`feat(39-05): add 4-step OnboardingWizardModal and unit tests`)
2. **Task 2:** `d10ce62` (`feat(39-05): mount OnboardingWizardModal and FolderPickerModal in DeckifyExpandedModal`)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed `CollectionActionItem.id` optionality and `StatusResponse.volume` property name**
- **Found during:** Task 2 Rollup build output
- **Issue:** `col.id` is `string | undefined` on `CollectionActionItem`, and `StatusResponse` defines `volume: number | null` rather than `volume_percent`.
- **Fix:** Derived `playlistId` via `col.id || col.uri.split(":").pop() || ""` and read `core.playback.status?.volume` for `initialVolume`.
- **Commit:** `d10ce62`

**2. [Rule 3 - Blocking] Shifted positional `stateValues[17]` -> `stateValues[18]` in `DeckifyExpandedModal.test.tsx`**
- **Found during:** Task 2 pre-commit full Vitest run
- **Issue:** Adding `folderPickerCollection` state inside `useModalDrilldownState` shifted the existing positional `stateValues[17]` slot used by the album pin badge test in `src/app/modal/DeckifyExpandedModal.test.tsx:1058`.
- **Fix:** Updated the test to assign `stateValues[18] = [pinnedAlbum]`.
- **Commit:** `d10ce62`

**3. [Rule 1 - Bug] Used `vi.waitFor` for async Skip/Finish handler assertions in `OnboardingWizardModal.test.tsx`**
- **Found during:** Task 1 Vitest run
- **Issue:** `onClick={() => void handleSkip()}` returns `undefined`, so `await onClick()` resolved before the async `setSetting` chain completed.
- **Fix:** Wrapped async assertions in `await vi.waitFor(...)`.
- **Commit:** `c658f46`

## Known Stubs

None.

## Self-Check: PASSED

- Created files exist: `src/features/onboarding/OnboardingWizardModal.tsx`, `src/features/onboarding/OnboardingWizardModal.test.tsx`.
- Commits exist in HEAD history: `c658f46`, `d10ce62`.
- Verification passed: 57/57 Vitest test files (607/607 tests), `tsc --noEmit`, `eslint src/` (0 errors), Rollup build.
- `STATE.md` and `ROADMAP.md` were not modified by this executor.
