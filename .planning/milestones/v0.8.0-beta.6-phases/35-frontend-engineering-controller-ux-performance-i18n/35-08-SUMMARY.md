---
phase: 35-frontend-engineering-controller-ux-performance-i18n
plan: 08
subsystem: i18n
tags: [i18n, react, sidebar, settings, qam, vitest]
requirements-completed: [I18N-01]
dependency_graph:
  requires: [35-07]
  provides: [live-i18n-sidebar-settings-qam, startup-ui-language-sync]
  affects: [src/core/pluginRuntime.tsx, src/components/common/Sidebar.tsx, src/features/settings/SettingsTab.tsx, src/app/qam/QuickAccessMenu.tsx]
tech-stack:
  added: []
  patterns: [useTranslation-reactive-subscription, locale-parity-typecheck]
key-files:
  created: []
  modified:
    - src/contracts/types.ts
    - src/core/pluginRuntime.tsx
    - src/i18n/locales/en.ts
    - src/i18n/locales/nl.ts
    - src/i18n/locales/de.ts
    - src/i18n/locales/es.ts
    - src/i18n/locales/fr.ts
    - src/i18n/locales/ja.ts
    - src/i18n/locales/ko.ts
    - src/i18n/locales/pt-BR.ts
    - src/i18n/locales/zh-CN.ts
    - src/components/common/Sidebar.tsx
    - src/features/settings/SettingsTab.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - src/components/common/Sidebar.test.tsx
    - src/components/tabs/SettingsTab.test.tsx
    - src/i18n/i18n.test.ts
    - src/index.test.tsx
decisions:
  - "Skipped DeckifyExpandedModal.tsx hintText translation per Wave 1 (35-07) removal of legacy controller-hint-bar; ActionLegendBar already uses t('legends.*')."
  - "Kept English canonical labels for ecoMode, dockAudio, and mprisControls in en.ts and pinned SettingsTab.test.tsx / index.test.tsx to setUiLanguage('en') in beforeEach so tests are deterministic regardless of host OS navigator.language."
metrics:
  duration: 6min
  completed: "2026-12-06"
status: complete
gap_ids: [G-35-2]
commits: 2
plan_head_before: de37c1bea650e5abac29f1f674354694183f3e68
plan_head_after: 31c1c143720832e81df8ea55685f980918b6a84e
---

# Phase 35 Plan 08: Live i18n Wiring & Startup Language Sync Summary

Wired reactive `useTranslation()` across `Sidebar.tsx`, `SettingsTab.tsx`, and `QuickAccessMenu.tsx`, added all missing translation keys across 9 locales, and synchronized `status.settings.ui_language` in `pluginRuntime.tsx` so language selection updates the entire Deckify UI immediately and persists across restarts.

## Tasks Completed

1. **Task 1: Add missing i18n keys across all 9 locales and sync `ui_language` in `pluginRuntime.tsx`** (`79fdfb9`)
   - Extended `en.ts`, `nl.ts`, `de.ts`, `es.ts`, `fr.ts`, `ja.ts`, `ko.ts`, `pt-BR.ts`, and `zh-CN.ts` with `tabs.*` (`sectionPlayback`, `sectionLibrary`, `sectionControl`, `backToSteam`, `deckWrapped`), `settings.*` (`pageTitle`, `playbackEngine`, `audioQuality`, `normalisationGainType`, `ecoMode`, `spectrumVisualizer`, `enableSpectrumVisualizer`, `travelMode`, `dockAudio`, `autoResume`, `autoResumeWake`, `mprisControls`, `autoSwitchDock`, `respectBt`, `pauseUndock`, `autoPauseAudioDisconnect`, `dockToasts`, `enableEcoMode`, `inactivitySleep`, `sleepOfficialClient`, `enableMpris`, `autoStartMprisProxy`), `qam.switching`, and `legends.hint*` keys.
   - Added `ui_language?: string` to `EngineSettings` in `src/contracts/types.ts` and wired `syncNotificationSettings()` in `src/core/pluginRuntime.tsx` to call `setUiLanguage(settings.ui_language)`.

2. **Task 2: Wire `useTranslation()` into `Sidebar`, `SettingsTab`, and `QuickAccessMenu`** (`31c1c14`)
   - Updated `src/components/common/Sidebar.tsx` to translate all 3 section headers, 15 navigation tabs, and `Back to Steam (B)` via `useTranslation()`.
   - Updated `src/features/settings/SettingsTab.tsx` to translate `pageTitle`, section headings, and core toggle/dropdown labels via `t("settings.*")` / `translate("settings.*")`.
   - Updated `src/app/qam/QuickAccessMenu.tsx` to translate `Offline / Travel Mode` and `Switch to Deck` / `Switching…`.
   - Added unit tests in `Sidebar.test.tsx`, `SettingsTab.test.tsx`, and `i18n.test.ts` verifying Dutch (`"nl"`) rendering and `syncNotificationSettings({ ui_language: "nl" })`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added `ui_language?: string` to `EngineSettings` in `src/contracts/types.ts`**
- **Found during:** Task 1 (`pnpm typecheck`)
- **Issue:** `Partial<EngineSettings>` in `pluginRuntime.tsx` lacked `ui_language`, causing `TS2339`.
- **Fix:** Added `ui_language?: string;` to `EngineSettings`.
- **Files modified:** `src/contracts/types.ts`
- **Commit:** `79fdfb9`

**2. [Rule 1 - Bug] Pinned `SettingsTab.test.tsx` and `src/index.test.tsx` default locale to `"en"` in `beforeEach`**
- **Found during:** Task 2 verification
- **Issue:** With `ui_language` defaulting to `"auto"`, `detectSteamLocale()` fell back to host `navigator.language` (`nl-NL`), causing English-asserting tests in `SettingsTab.test.tsx` and `src/index.test.tsx` to receive Dutch strings.
- **Fix:** Added `beforeEach(() => { setUiLanguage("en"); })` in both test files (while the dedicated `"nl"` test explicitly switches to `"nl"` and restores `"auto"`).
- **Files modified:** `src/components/tabs/SettingsTab.test.tsx`, `src/index.test.tsx`
- **Commit:** `31c1c14`

**Note from Wave 1 (`35-07`):** Skipped `hintText` translation in `src/app/modal/DeckifyExpandedModal.tsx` because `35-07` removed the legacy `controller-hint-bar` and `ActionLegendBar` already translates via `t("legends.*")`.

## Verification

- `pnpm test`: 46 test files passed, 540 tests passed
- `pnpm typecheck`: passed (0 errors)
- `pnpm lint`: passed (0 errors)
- `pnpm build`: passed
- `pnpm cdp:bundle`: passed
- `pnpm check:bundle`: passed (`dist/index.js` = 1,218,601 bytes / 1.162 MB <= 1.50 MB)

## Self-Check: PASSED
- `35-08-SUMMARY.md` created on disk
- Commits `79fdfb9` and `31c1c14` verified in git history
