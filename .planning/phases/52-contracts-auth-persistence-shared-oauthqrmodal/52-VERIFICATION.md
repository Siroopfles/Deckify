---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
verified: 2026-12-31T02:04:00Z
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
covered_digest: "v4:sha256:639e0e312c72fae12360a0386ae6e82345e44d95f85ca050b6d2bb2beccd5430"
behavior_unverified: 0
overrides_applied: 0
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
**Verified:** 2026-12-31T02:04:00Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Deploying/restarting keeps user logged in: `scopes_version` persists in `SettingsV2` synced with `ProfileManager`, `purpose="login"` updates `profiles/<active>/tokens.json` and emits `profiles_changed`, and per-profile `spotify_client_id` restores cleanly on startup and profile switch. | ✓ VERIFIED | `py_modules/contracts/settings.py:352` (`scopes_version: int = 0`), `py_modules/integrations/spotify/oauth_server.py:385,406,464` (`_resolve_active_client_id`, `profiles_changed`), `py_modules/integrations/spotify/oauth_profiles.py:133,216-217,252`, `tests/unit/test_auth_persistence_p52.py` (6/6 passed), `tests/unit/test_settings_v2_migration.py` (10/10 passed). |
| 2 | Logout, `invalid_grant`/`invalid_client`, or removing last profile clears legacy `tokens.json` and active profile tokens via `clear_tokens()`; `factory_reset` clears `_token_expires_at` and `_token_retry_at`; legacy `default` profiles backfill metadata without duplicates and refresh valid `_refresh_token` entries when `_access_token` is missing. | ✓ VERIFIED | `py_modules/core/config.py:240` (`clear_tokens`), `py_modules/core/privacy.py:272-273` (`_token_expires_at = 0`, `_token_retry_at = 0`), `py_modules/integrations/spotify/oauth_server.py:222,591-632`, `py_modules/rpc/settings_mixin.py:303,435-436`, `py_modules/integrations/spotify/oauth_profiles.py:300-342`, `tests/unit/test_privacy_reset.py` (5/5 passed), `tests/unit/test_auth_persistence_p52.py`. |
| 3 | QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal`, and `AccountsCard` all launch the single shared `OAuthQrModal` enforcing `isSafeQrLandingUrl`, `pending_client_id` confirmation, `.catch()` handling, and error toasts (`APP-05`). | ✓ VERIFIED | `src/shared/utils/oauthUrl.ts` (`isSafeQrLandingUrl`), `src/shared/components/OAuthQrModal.tsx` (lines 6, 127, 160-161, 239, 307, 366, 552), wired in `src/app/qam/QuickAccessMenu.tsx:7,365,431,445,688`, `src/features/settings/AccountsCard.tsx:16,501`, `src/features/onboarding/OnboardingWizardModal.tsx:8,514`. `OAuthQrModal.test.tsx` (5/5), `QuickAccessMenu.test.tsx`, `AccountsCard.test.tsx` (6/6), `OnboardingWizardModal.test.tsx` all passed. |
| 4 | On mount/reload UI shows loading state (`authenticated === null`) rather than flashing unauthenticated QR prompt, reacts live to `oauth_complete` and `auth_expired` events, and `OnboardingWizardModal` reads/writes valid `AccentThemeMode` enum values (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`). | ✓ VERIFIED | `src/app/qam/QuickAccessMenu.tsx:139,634-651` (`useState<boolean | null>(null)`, `authExpiredToastShownRef`, `"Sessie verlopen — log opnieuw in"`), `src/app/qam/QamQrLoginPanel.tsx:563-566` (`qam-auth-loading-skeleton`), `src/features/onboarding/OnboardingWizardModal.tsx:419` (`"dynamic_album"` / `"spotify_green"`), `src/app/modal/modalTabRenderer.tsx:364` (defensive legacy mapping). |
| 5 | `StatusResponseSchema` regenerated via `scripts/codegen.py` exposes `has_acp5x` and `effective_latency_offset_ms`, so `Deck Speakers` auto-hides on Steam Machine (including `GameEqModal`) and active BT latency propagates live without `v.strictObject` failures. | ✓ VERIFIED | `py_modules/contracts/playback.py:137-138`, `src/contracts/validators.ts:124-125`, `src/contracts/types.ts:548-549`, `py_modules/core/settings_rpc.py:64,255-268`, `py_modules/domains/playback/volume.py:259,447-479`, `src/app/modal/modalTabRenderer.tsx:312` → `src/features/soundtracks/SoundtracksTab.tsx:35,423,434,473,492,669,703` → `src/features/soundtracks/GameEqModal.tsx:55,274,280,283,613,627,639,657,705`. `test_codegen_contracts.py` (7/7), `test_core_settings_rpc_cov.py` (7/7), `GameEqModal.test.tsx` (13/13), `SettingsTab.audio.test.tsx` (11/11) all passed. |

**Score:** 5/5 truths verified (0 present, behavior-unverified)

### Specific Scope & Invariant Checks

| Check | Status | Evidence |
|-------|--------|----------|
| `klyric`/`tlyric` NOT prematurely added to `LyricsResultSchema` | ✓ VERIFIED | `grep` confirmed zero occurrences in `py_modules/contracts/playback.py` and `src/contracts/validators.ts` (lines 507–516 strictly unchanged). Deferred to Phase 55. |
| `isSafeQrLandingUrl` still re-exported from `QamQrLoginPanel.tsx` | ✓ VERIFIED | `src/app/qam/QamQrLoginPanel.tsx:184` (`export { isSafeQrLandingUrl } from "../../shared/utils/oauthUrl";`) and `src/app/qam/QuickAccessMenu.tsx:20`. |
| `hasAcp5x` flows `modalTabRenderer.tsx` → `SoundtracksTab.tsx` → `GameEqModal.tsx` | ✓ VERIFIED | Confirmed at `modalTabRenderer.tsx:312`, `SoundtracksTab.tsx:35,423,434,473,492,669,703`, `GameEqModal.tsx:55,274,280,283,613,627,639,657,705`. |
| `src/features/settings/settingsAudioCards.tsx` stayed untouched | ✓ VERIFIED | `git log --oneline 6178e5bf..HEAD -- src/features/settings/settingsAudioCards.tsx` returned empty. |

### Repository Checks & Test Runs

| Command | Result | Status |
|---------|--------|--------|
| `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| `python3 scripts/check_file_size.py` | `File-size budget check passed.` | ✓ PASS |
| `python3 scripts/check_import_layering.py` | `Import-layering check passed.` | ✓ PASS |
| `python3 scripts/check_test_parity.py` | `python=(2572/2564 cases, 12744/12682 assertions), vitest=(1665/1654 cases, 8822/8774 assertions)` | ✓ PASS |
| `ruff check py_modules tests` | `All checks passed!` | ✓ PASS |
| `pytest` (7 targeted Phase 52 suites) | `89 passed in 12.38s` | ✓ PASS |
| `vitest run` (10 targeted Phase 52 suites) | `10 passed (10), 82 passed (82) in 57.64s` | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| AUTH-01 | 52-01, 52-02 | ✓ SATISFIED | `SettingsV2.scopes_version` + `ProfileManager` sync + `test_auth_persistence_p52.py` |
| AUTH-02 | 52-02 | ✓ SATISFIED | `purpose="login"` updates `ProfileManager` + emits `profiles_changed` |
| AUTH-03 | 52-02 | ✓ SATISFIED | `_resolve_active_client_id` prefers active profile `spotify_client_id` |
| AUTH-04 | 52-02 | ✓ SATISFIED | `clear_tokens()` wired into logout, revocation, last-profile removal; `factory_reset` resets `_token_expires_at` & `_token_retry_at` |
| AUTH-05 | 52-02 | ✓ SATISFIED | `backfill_active_profile_metadata()` + refresh when `_access_token` missing and `_refresh_token` valid |
| AUTH-06 | 52-04, 52-05 | ✓ SATISFIED | Shared `OAuthQrModal` in QAM, `AccountsCard`, `OnboardingWizardModal` with `isSafeQrLandingUrl`, `pending_client_id`, `.catch()`, error toast |
| AUTH-07 | 52-05 | ✓ SATISFIED | `authenticated: boolean | null` skeleton + `oauth_complete` & deduplicated `auth_expired` events |
| AUTH-08 | 52-05 | ✓ SATISFIED | Valid `AccentThemeMode` enum write in `OnboardingWizardModal.tsx` + defensive legacy read mapping in `modalTabRenderer.tsx` |
| AUDIO-07 | 52-01, 52-03 | ✓ SATISFIED | `has_acp5x` & `effective_latency_offset_ms` in `StatusResponseSchema`, `get_status()`, silent `deck_speakers -> flat` fallback, `GameEqModal` prop threading |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `src/shared/components/OAuthQrModal.tsx` | 513 (via test stderr) | React warning for JSX `vgp_oncancel` prop | ℹ️ Info | Pre-existing repo pattern tracked for systemic replacement by imperative `useVgpOnCancel` in Phase 54 (`UX-01`). |

No `TBD`, `FIXME`, or `XXX` debt markers found in any Phase 52 implementation file.

### Deferred Items (Scheduled for Later Phases)

| # | Item | Addressed In | Evidence |
|---|------|-------------|----------|
| 1 | Zero-relogin persistence after live Steam Machine deploy / `plugin_loader` restart | Phase 57 | `CI-06` in `REQUIREMENTS.md` & `ROADMAP.md` |
| 2 | Live Steam Machine GamepadUI verification that `Deck Speakers` is hidden | Phase 57 | `CI-06` & `52-VALIDATION.md` Manual-Only Verifications |

### Gaps Summary

No gaps found. All 5 roadmap success criteria, all 9 requirements (`AUTH-01`..`AUTH-08`, `AUDIO-07`), and all repository quality gates passed cleanly.

---

_Verified: 2026-12-31T02:04:00Z_
_Verifier: the agent (gsd-verifier)_
