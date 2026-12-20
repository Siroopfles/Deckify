---
phase: 39-ui-ux-revamp-settings-overhaul-qam-polish
verified: 2026-12-13T15:56:00Z
status: human_needed
score: 6/6 must-haves verified
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Visual layout and spacing check of the refreshed QuickAccessMenu on GamepadUI"
    expected: "Tighter spacing, consistent translucent QAM_CARD_STYLE surfaces, crisp transport buttons with semantic --deckify-accent tint, and compact pinned playlist pills inspired by native Decky/Steamcord hierarchy with no clipping or focus loss."
    why_human: "Visual aesthetic polish and controller feel require eyes on the live Steam Machine / Steam Deck GamepadUI screen."
  - test: "Run modular CDP suite 19-phase39-ui-revamp on the live Steam Machine"
    expected: "Qam accent token check, Settings 6-category horizontal pill bar without search autoFocus, and lazy System & Storage dashboard + Decky/CEF health row all pass live under Steam CEF CDP (port 9229)."
    why_human: "scripts/cdp-tests/19-phase39-ui-revamp.mjs is compiled into scripts/steam-cdp-verify.mjs but was not executed against the live Steam Machine during verification."
audit_acknowledged:
  milestone: v0.9.0-beta.1
  at: 2026-12-15
  status: human_needed
---

# Phase 39: UI/UX Revamp, Settings Overhaul & QAM Polish Verification Report

**Phase Goal:** Deliver categorized/searchable `SettingsTab`, Cache & Storage dashboard, First-Run Onboarding Wizard, Steam Menu `Y`-button live position switch, `"Move to Folder..."` UI, Phase 999.1 QAM UX/styling polish, and Decky Loader Steam-update investigation (`UI-01`..`UI-06`).
**Verified:** 2026-12-13T15:56:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| - | ----- | ------ | -------- |
| 1 | `UI-01`: 6-category `SettingsTab` with search registry and extracted `settingsCards` exists and is wired | ✓ VERIFIED | `src/features/settings/settingsRegistry.ts` defines all 6 categories (`general`, `playback_engine`, `audio_dsp`, `appearance_hud`, `controls_chords`, `system_storage`) with session memory and `filterSettingsEntries`. `src/features/settings/SettingsTab.tsx` renders `flow-children="horizontal"` pill bar, search `TextField` without `autoFocus`, clear button, cross-category search results with category labels, and L2/R2 category cycling preserving L1/R1 for `DeckifyExpandedModal`. `SettingsTab.test.tsx` (67/67 tests) passes. |
| 2 | `UI-02`: `StorageDashboardCard`, safe cache clearing RPCs, and `DeckyHealthRow` exist and are wired | ✓ VERIFIED | `StorageDashboardCard.tsx` and `DeckyHealthRow.tsx` are mounted in `SystemStorageCategory.tsx`. Backend RPCs `get_storage_usage`, `clear_image_cache`, `clear_spotify_cache`, and `get_decky_health` exist in `py_modules/core/settings_rpc.py`, are exposed in `main.py`, and are called via `src/core/rpcClient.ts`. Storage scans use `follow_symlinks=False` and clearing uses `resolve_safe_cache_path`. `get_decky_health` is strictly read-only. `tests/unit/test_storage_dashboard.py` passes (2 symlink tests skipped on Windows). |
| 3 | `UI-03`: 4-step `OnboardingWizardModal` and `onboarding_completed` setting exist and are mounted in `DeckifyExpandedModal` | ✓ VERIFIED | `onboarding_completed: bool = False` is declared in `py_modules/contracts/settings.py` and `src/contracts/settingsMeta.ts` (`codegen:check`: 0 drifted files). `src/features/onboarding/OnboardingWizardModal.tsx` implements all 4 steps and persists `onboarding_completed = true` on Skip/Finish. `DeckifyExpandedModal.tsx` exports `shouldAutoShowOnboarding`, wires `onLaunchOnboarding`, mounts `<OnboardingWizardModal />`, and includes `showOnboarding` in `blocked` focus guards. `OnboardingWizardModal.test.tsx` (5/5) passes. |
| 4 | `UI-04`: Steam Menu `Y`-button live position picker (1–9) exists and is wired in `steamMenu.tsx` and `index.tsx` | ✓ VERIFIED | `src/core/steamMenu.tsx` exports `getMenuPosition()` / `setMenuPosition()` (clamped 1–9, fallback 3, `DECKIFY_MENU_POSITION` in `localStorage`) and reads `getMenuPosition()` dynamically inside `injectMenuItems`. `src/index.tsx` registers `secondaryLabel` and `onSecondary` opening `SteamMenuPositionPickerModal` with a 3×3 `flow-children="horizontal"` grid. `src/core/steamMenu.test.ts` (9/9) and `steamMenu.test.tsx` (6/6) pass. |
| 5 | `UI-05`: `"Move to Folder"` + `FolderPickerModal` + read-only native folder guard exist and are wired in `CollectionActionModal` and `DeckifyExpandedModal` | ✓ VERIFIED | `CollectionActionModal.tsx` renders `"Move to Folder"` only when `isPlaylist && onMoveToFolder`. `FolderPickerModal.tsx` exports `isReadOnlyNativeFolder` and `movePlaylistToFolder`, blocking mutation of native Spotify folders. `DeckifyExpandedModal.tsx` tracks `folderPickerCollection`, mounts `<FolderPickerModal />`, and includes `folderPickerCollection` in `blocked` focus guards. `CollectionActionModal.test.tsx` (9/9) passes. |
| 6 | `UI-06`: `QuickAccessMenu` semantic CSS token polish, no `i.scdn.co` or `flow-children="row"`, bundle <= 1.50 MB, Decky investigation recorded, CDP suite built | ✓ VERIFIED | `src/app/qam/QuickAccessMenu.tsx` applies `QAM_CARD_STYLE`, `data-deckify-qam-transport="true"`, and semantic tokens (`--deckify-accent`, `--deckify-accent-rgb`, `--deckify-focus-ring`). Guardrail grep across Phase 39 TSX files finds 0 `i.scdn.co` URLs and 0 `flow-children="row"` attributes (only a code comment in `SettingsTab.tsx:282`). `npm run check:bundle` PASSED (`1402107 bytes` / `1.337 MB <= 1.50 MB`). `2026-11-21-investigate-decky-loader-breakage-after-steam-update.md` is marked `status: resolved` with factual read-only SSH findings (`v4.0.0-pre2`, `plugin_loader` active, ports `9229`/`8080` listening). `scripts/cdp-tests/19-phase39-ui-revamp.mjs` is compiled into `scripts/steam-cdp-verify.mjs`. |

**Score:** 6/6 must-haves verified (automated checks passed; 2 human-verification items pending)

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Phase 39 frontend unit/i18n tests | `pnpm vitest run src/features/settings/SettingsTab.test.tsx src/features/onboarding/OnboardingWizardModal.test.tsx src/core/steamMenu.test.ts src/shared/components/CollectionActionModal.test.tsx src/i18n/i18n.test.ts` | 6/6 test files, 101/101 tests passed | ✓ PASS |
| Contract codegen drift check | `npm run codegen:check` | Contract check passed (0 drifted files) | ✓ PASS |
| Bundle size budget | `npm run check:bundle` | `1402107 bytes` (`1.337 MB <= 1.50 MB`) | ✓ PASS |
| Storage dashboard & plugin API tests | `py -3 -m pytest tests/unit/test_storage_dashboard.py tests/contract/test_plugin_api.py -q` | 36 passed, 2 skipped, 1 pre-existing failure (`test_poll_playback_emits_live_dj_x_interlude_metadata` — untouched by Phase 39) | ⚠️ NOTE |
| CSP & `flow-children="row"` scan | `Select-String` across Phase 39 TSX files | 0 violations (only comment in `SettingsTab.tsx:282`) | ✓ PASS |
| CDP suite compiled | `Select-String` in `scripts/steam-cdp-verify.mjs` | `19-phase39-ui-revamp` present at lines 1388–1496 | ✓ PASS |

### Human Verification Required

1. **Visual layout and spacing check of `QuickAccessMenu` (`UI-06`)**: Inspect the live Steam Machine / Steam Deck QAM screen to confirm visual hierarchy, contrast with semantic `--deckify-accent` tokens, crisp transport buttons, and compact pinned playlist pills with zero clipping or controller focus issues.
2. **Execute live CDP verification suite (`19-phase39-ui-revamp`)**: Run the bundled `scripts/steam-cdp-verify.mjs` against the live Steam Machine (`127.0.0.1:9229`) after deploying Phase 39 to confirm runtime rendering of the 6-category `SettingsTab`, search input (no autoFocus), lazy `StorageDashboardCard`, and `DeckyHealthRow`.

### Gaps Summary

No blocking Phase 39 code gaps found. All 6 requirements (`UI-01`..`UI-06`) exist, are substantive, and are properly wired end-to-end. One unrelated contract test (`PluginApiTests.test_poll_playback_emits_live_dj_x_interlude_metadata`) failed under the local global Python 3.14 environment (missing `pytest-asyncio` / pre-existing DJ X interlude assertion; `git show c6b9549 -- main.py` confirms Phase 39 only added the 4 new RPC wrappers to `main.py`). Overall status is `human_needed` pending live Steam Machine visual and CDP checks.

---

_Verified: 2026-12-13T15:56:00Z_
_Verifier: the agent (gsd-verifier)_
