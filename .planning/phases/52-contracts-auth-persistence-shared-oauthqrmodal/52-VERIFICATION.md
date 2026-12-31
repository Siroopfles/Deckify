---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
verified: 2026-12-31T15:54:41Z
verified_head: 56ce9830fac125156e6c778303c9f33f8b1d2c5b
status: passed
score: 5/5 must-haves verified
covered_files:
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-01-PLAN.md"
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-01-SUMMARY.md"
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-02-PLAN.md"
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-02-SUMMARY.md"
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-03-PLAN.md"
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-03-SUMMARY.md"
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-04-PLAN.md"
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-04-SUMMARY.md"
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-05-PLAN.md"
  - ".planning/phases/52-contracts-auth-persistence-shared-oauthqrmodal/52-05-SUMMARY.md"
  - "contracts/playback.schema.json"
  - "contracts/settings.schema.json"
  - "py_modules/contracts/playback.py"
  - "py_modules/contracts/settings.py"
  - "py_modules/core/config.py"
  - "py_modules/core/default_settings_gen.py"
  - "py_modules/core/lifecycle_orchestrator.py"
  - "py_modules/core/privacy.py"
  - "py_modules/core/settings_rpc.py"
  - "py_modules/domains/playback/volume.py"
  - "py_modules/integrations/spotify/oauth_profiles.py"
  - "py_modules/integrations/spotify/oauth_server.py"
  - "py_modules/rpc/settings_mixin.py"
  - "scripts/check_file_size.py"
  - "src/app/appR4Gap50.test.tsx"
  - "src/app/modal/modalTabRenderer.tsx"
  - "src/app/qam/QamQrLoginPanel.tsx"
  - "src/app/qam/QuickAccessMenu.test.tsx"
  - "src/app/qam/QuickAccessMenu.tsx"
  - "src/app/qam/qamR12Gap50A.test.tsx"
  - "src/app/qam/qamR12Gap50B.test.tsx"
  - "src/app/tv/tvR16Gap50.test.tsx"
  - "src/contracts/rpc.ts"
  - "src/contracts/settingsMeta.ts"
  - "src/contracts/types.ts"
  - "src/contracts/validators.ts"
  - "src/features/featuresMiscR3Gap50.test.tsx"
  - "src/features/onboarding/OnboardingWizardModal.test.tsx"
  - "src/features/onboarding/OnboardingWizardModal.tsx"
  - "src/features/onboarding/onboardingLocalR8Gap50.test.tsx"
  - "src/features/onboarding/onboardingSniperR23.test.tsx"
  - "src/features/playback/playbackMiscR6Gap50.test.tsx"
  - "src/features/settings/AccountsCard.test.tsx"
  - "src/features/settings/AccountsCard.tsx"
  - "src/features/settings/settingsCardsR5Gap50.test.tsx"
  - "src/features/settings/settingsGap50A.test.tsx"
  - "src/features/settings/settingsR13Gap50B.test.tsx"
  - "src/features/settings/settingsR8Gap50.test.tsx"
  - "src/features/soundtracks/GameEqModal.test.tsx"
  - "src/features/soundtracks/SoundtracksTab.tsx"
  - "src/phase49Critical.test.ts"
  - "src/shared/components/OAuthQrModal.test.tsx"
  - "src/shared/components/OAuthQrModal.tsx"
  - "src/shared/utils/oauthUrl.ts"
  - "tests/contract/test_codegen_contracts.py"
  - "tests/unit/test_auth_persistence_p52.py"
  - "tests/unit/test_core_settings_rpc_cov.py"
  - "tests/unit/test_privacy_reset.py"
  - "tests/unit/test_settings_v2_migration.py"
covered_digest: "v4:sha256:28e20b883ce0bab52abe5828cb2241160ea29dc928bab6c4bd4d57cedf3621f0"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 5/5
  previous_digest: "v4:sha256:6e1520ef888a5de1ad9f382579cea5abf6e29608ffa52663d1f29146d3ca8d49"
  reason: "Phase 54 modified shared frontend files (modalTabRenderer.tsx, QuickAccessMenu.tsx, AccountsCard.tsx, OAuthQrModal.tsx, and related test files)"
  gaps_closed: []
  gaps_remaining: []
  regressions: []
deferred:
  - truth: "Zero-relogin persistence after live Steam Machine deploy / plugin_loader restart"
    addressed_in: "Phase 57"
    evidence: "REQUIREMENTS.md CI-06 & ROADMAP.md Phase 57: live Steam Machine CDP & SSH verification covering zero-relogin auth persistence across deploy/restart and shared OAuthQrModal"
  - truth: "Steam Machine Deck Speakers hidden in live GamepadUI"
    addressed_in: "Phase 57"
    evidence: "REQUIREMENTS.md CI-06 & 52-VALIDATION.md Manual-Only Verifications: live Steam Machine hardware lacks acp5x sink"
---

# Phase 52: Contracts, Auth Persistence & Shared OAuthQrModal Verification Report

**Phase Goal:** Users remain reliably signed in across deploys, restarts, and profile switches through a single authoritative auth flow, shared OAuth QR login experience, and regenerated SSOT RPC contracts.
**Verified:** 2026-12-31T15:54:41Z
**Verified HEAD:** `56ce9830fac125156e6c778303c9f33f8b1d2c5b`
**Status:** passed
**Re-verification:** Yes — re-verified after Phase 54 modified shared frontend files (`src/app/modal/modalTabRenderer.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/features/settings/AccountsCard.tsx`, `src/shared/components/OAuthQrModal.tsx`, and related tests)

## Re-Verification Diff Audit (vs `c8efd462`)

Seven Phase 52 covered files changed between `c8efd462` and `56ce9830fac125156e6c778303c9f33f8b1d2c5b`:

| File | Commit(s) | Change Summary | Impact on Phase 52 |
|------|-----------|----------------|--------------------|
| `src/app/modal/modalTabRenderer.tsx` | Phase 54 | Added `playlistPickerOpen` / `showAddToPlaylistModal` to overlay active checks and added state refs (`showOnboardingRef`, `folderPickerCollectionRef`, `showAddToPlaylistModalRef`, `playlistPickerOpenRef`). | None — `hasAcp5x` and `AccentThemeMode` logic untouched. |
| `src/app/qam/QuickAccessMenu.tsx` | Phase 54 | Migrated `refreshStatus` to shared `useStatusSync` with `subscribeStatusPollTick(() => syncQamAuthAndPending(...))` and migrated hardcoded Dutch toast `"Sessie verlopen — log opnieuw in"` to `t("qam.sessionExpiredToast")` (and action error toast to `t("qam.actionFailedToast", ...)`). | Positive/None — `authenticated === null` skeleton, `oauth_complete`, and deduplicated `auth_expired` event handling remain intact. |
| `src/app/qam/QuickAccessMenu.test.tsx` | Phase 54 | Updated toast assertion to match localized `t("qam.sessionExpiredToast")` English string. | None — AUTH-07 test still asserts deduplicated toast and `oauth_complete` restore. |
| `src/app/qam/qamR12Gap50A.test.tsx` | Phase 54 | Adjusted fake timer advance (`3100ms` -> `5100ms`) for updated polling cadence. | None — QR polling contract intact. |
| `src/features/settings/AccountsCard.tsx` | Phase 54 | Replaced JSX `vgp_oncancel` prop on `RemoveAccountConfirmModal` with imperative `useVgpOnCancel(modalRef, onCancel)`. | None — `OAuthQrModal` integration untouched. |
| `src/shared/components/OAuthQrModal.tsx` | Phase 54 | Replaced JSX `vgp_oncancel` prop and manual `addEventListener("vgp_oncancel")` with imperative `useVgpOnCancel(modalRef, () => onCloseRef.current(), active)`. | Positive — eliminates prior React warning for JSX `vgp_oncancel` while preserving cancel/Escape/focus restoration. |
| `src/phase49Critical.test.ts` | Phase 54 | Updated assertion to check `useStatusSync` delegation and `src/core/stores/statusSync.ts`. | None — unrelated to Phase 52 contracts. |

Backend files (`py_modules/**`), contracts (`contracts/*.schema.json`, `src/contracts/*`), and `scripts/check_file_size.py` had zero changes between `c8efd462` and `56ce9830`.

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Deploying/restarting keeps user logged in: `scopes_version` persists in `SettingsV2` synced with `ProfileManager`, `purpose="login"` updates `profiles/<active>/tokens.json` and emits `profiles_changed`, and per-profile `spotify_client_id` restores cleanly on startup and profile switch. | ✓ VERIFIED | Backend unchanged since `c8efd462` (previously verified via `test_auth_persistence_p52.py` 6/6 and `test_settings_v2_migration.py`). |
| 2 | Logout, `invalid_grant`/`invalid_client`, or removing last profile clears legacy `tokens.json` and active profile tokens via `clear_tokens()`; `factory_reset` clears `_token_expires_at` and `_token_retry_at`; legacy `default` profiles backfill metadata without duplicates and refresh valid `_refresh_token` entries when `_access_token` is missing. | ✓ VERIFIED | Backend unchanged since `c8efd462` (previously verified via `test_privacy_reset.py` 5/5 and `test_auth_persistence_p52.py`). |
| 3 | QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal`, and `AccountsCard` all launch the single shared `OAuthQrModal` enforcing `isSafeQrLandingUrl`, `pending_client_id` confirmation, `.catch()` handling, and error toasts (`APP-05`). | ✓ VERIFIED | `OAuthQrModal.tsx` now uses `useVgpOnCancel`; `AccountsCard.tsx` uses `useVgpOnCancel` on remove modal. Re-verified: `src/shared/components/OAuthQrModal.test.tsx` (5/5 passed). |
| 4 | On mount/reload UI shows loading state (`authenticated === null`) rather than flashing unauthenticated QR prompt, reacts live to `oauth_complete` and `auth_expired` events, and `OnboardingWizardModal` reads/writes valid `AccentThemeMode` enum values (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`). | ✓ VERIFIED | `QuickAccessMenu.tsx` preserves `authenticated === null`, `oauth_complete`, and deduplicated `auth_expired` (now localized via `t("qam.sessionExpiredToast")`). Re-verified: `src/app/qam/QuickAccessMenu.test.tsx` (9/9 passed). |
| 5 | `StatusResponseSchema` regenerated via `scripts/codegen.py` exposes `has_acp5x` and `effective_latency_offset_ms`, so `Deck Speakers` auto-hides on Steam Machine (including `GameEqModal`) and active BT latency propagates live without `v.strictObject` failures. | ✓ VERIFIED | `codegen:check` passed (0 drifted files); `src/app/modal/DeckifyExpandedModal.test.tsx` (11/11 passed); contracts & backend untouched since `c8efd462`. |

**Score:** 5/5 truths verified (0 present, behavior-unverified)

### Specific Scope & Invariant Checks

| Check | Status | Evidence |
|-------|--------|----------|
| `klyric`/`tlyric` NOT prematurely added to `LyricsResultSchema` | ✓ VERIFIED | Contracts unchanged since `c8efd462`; `codegen:check` passed (0 drifted files). |
| `isSafeQrLandingUrl` still re-exported from `QamQrLoginPanel.tsx` | ✓ VERIFIED | Unchanged since `c8efd462`. |
| `hasAcp5x` flows `modalTabRenderer.tsx` → `SoundtracksTab.tsx` → `GameEqModal.tsx` | ✓ VERIFIED | `modalTabRenderer.tsx` diff did not alter `hasAcp5x` threading. |
| `OAuthQrModal.tsx` JSX `vgp_oncancel` React warning resolved | ✓ VERIFIED | Replaced with `useVgpOnCancel` in Phase 54; `OAuthQrModal.test.tsx` passed with no `vgp_oncancel` warning. |

### Advisory (New Scope, Unevidenced)

None.

### Repository Checks & Test Runs (Re-Verification at `56ce9830`)

| Command | Result | Status |
|---------|--------|--------|
| `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| `python3 scripts/check_file_size.py` | `File-size budget check passed.` | ✓ PASS |
| `python3 scripts/check_import_layering.py` | `Import-layering check passed.` | ✓ PASS |
| `npx vitest run src/app/qam/QuickAccessMenu.test.tsx src/shared/components/OAuthQrModal.test.tsx src/app/modal/DeckifyExpandedModal.test.tsx` | `Test Files 3 passed (3), Tests 25 passed (25)` | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| AUTH-01 | 52-01, 52-02 | ✓ SATISFIED | `SettingsV2.scopes_version` + `ProfileManager` sync (unchanged) |
| AUTH-02 | 52-02 | ✓ SATISFIED | `purpose="login"` updates `ProfileManager` + emits `profiles_changed` (unchanged) |
| AUTH-03 | 52-02 | ✓ SATISFIED | `_resolve_active_client_id` prefers active profile `spotify_client_id` (unchanged) |
| AUTH-04 | 52-02 | ✓ SATISFIED | `clear_tokens()` wired into logout, revocation, last-profile removal; `factory_reset` resets timers (unchanged) |
| AUTH-05 | 52-02 | ✓ SATISFIED | `backfill_active_profile_metadata()` + refresh when `_access_token` missing (unchanged) |
| AUTH-06 | 52-04, 52-05 | ✓ SATISFIED | Shared `OAuthQrModal` with `useVgpOnCancel`; `OAuthQrModal.test.tsx` 5/5 passed |
| AUTH-07 | 52-05 | ✓ SATISFIED | `authenticated: boolean | null` + `oauth_complete` & deduplicated localized `auth_expired`; `QuickAccessMenu.test.tsx` 9/9 passed |
| AUTH-08 | 52-05 | ✓ SATISFIED | Valid `AccentThemeMode` enum write in `OnboardingWizardModal.tsx` (unchanged) |
| AUDIO-07 | 52-01, 52-03 | ✓ SATISFIED | `has_acp5x` & `effective_latency_offset_ms` in `StatusResponseSchema`; `codegen:check` 0 drift; `DeckifyExpandedModal.test.tsx` 11/11 passed |

### Anti-Patterns Found

None. The prior `ℹ️ Info` React warning for JSX `vgp_oncancel` in `src/shared/components/OAuthQrModal.tsx` was resolved in Phase 54. No `TBD`, `FIXME`, or `XXX` debt markers found in Phase 52 implementation files.

### Deferred Items (Scheduled for Later Phases)

| # | Item | Addressed In | Evidence |
|---|------|-------------|----------|
| 1 | Zero-relogin persistence after live Steam Machine deploy / `plugin_loader` restart | Phase 57 | `CI-06` in `REQUIREMENTS.md` & `ROADMAP.md` |
| 2 | Live Steam Machine GamepadUI verification that `Deck Speakers` is hidden | Phase 57 | `CI-06` & `52-VALIDATION.md` Manual-Only Verifications |

### Gaps Summary

No gaps or regressions found. Phase 54's edits to shared frontend files (`modalTabRenderer.tsx`, `QuickAccessMenu.tsx`, `AccountsCard.tsx`, `OAuthQrModal.tsx`) preserve all Phase 52 contracts and resolved the prior `vgp_oncancel` React warning. All focused Vitest suites and repository checks passed at `56ce9830fac125156e6c778303c9f33f8b1d2c5b`.

---

_Verified: 2026-12-31T15:54:41Z_
_Verifier: the agent (gsd-verifier)_
