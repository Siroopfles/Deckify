---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
verified: 2026-12-31T11:57:55Z
verified_head: c8acd54d4527b05127fbdc69527986ed5d025505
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
covered_digest: "v4:sha256:6e1520ef888a5de1ad9f382579cea5abf6e29608ffa52663d1f29146d3ca8d49"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 5/5
  previous_digest: "v4:sha256:639e0e312c72fae12360a0386ae6e82345e44d95f85ca050b6d2bb2beccd5430"
  reason: "Phase 53 modified covered files py_modules/core/lifecycle_orchestrator.py and py_modules/domains/playback/volume.py"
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
**Verified:** 2026-12-31T11:57:55Z
**Verified HEAD:** `c8acd54d4527b05127fbdc69527986ed5d025505`
**Status:** passed
**Re-verification:** Yes — re-verified after Phase 53 modified `py_modules/core/lifecycle_orchestrator.py` and `py_modules/domains/playback/volume.py`

## Re-Verification Diff Audit (vs `2d84918e`)

Only two Phase 52 covered files changed between `2d84918e` and `c8acd54d4527b05127fbdc69527986ed5d025505`:

| File | Commit | Change Summary | Impact on Phase 52 |
|------|--------|----------------|--------------------|
| `py_modules/core/lifecycle_orchestrator.py` | `a01a7906` (53-05) | `_watchdog_tick` line 239 removed the `dock_auto_switch_enabled` gate so dock switcher watchdog stays active whenever `dock_sw is not None`. | None — Phase 52 auth/`scopes_version`/`client_id` logic untouched. |
| `py_modules/domains/playback/volume.py` | `55a9cc12` (53-02) | `set_pa_volume_percent` now uses `_build_deck_command`, `shell=False`, `resolve_spotify_sink_input_ids`, and checks `result.returncode`. | None — Phase 52 `has_acp5x` / `effective_latency_offset_ms` / `deck_speakers -> flat` fallback logic untouched. |

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Deploying/restarting keeps user logged in: `scopes_version` persists in `SettingsV2` synced with `ProfileManager`, `purpose="login"` updates `profiles/<active>/tokens.json` and emits `profiles_changed`, and per-profile `spotify_client_id` restores cleanly on startup and profile switch. | ✓ VERIFIED | `py_modules/contracts/settings.py:352` (`scopes_version: int = 0`), `py_modules/integrations/spotify/oauth_server.py:385,406,464` (`_resolve_active_client_id`, `profiles_changed`), `py_modules/integrations/spotify/oauth_profiles.py:133,216-217,252`. Re-verified: `tests/unit/test_auth_persistence_p52.py` (6/6 passed), `tests/unit/test_settings_v2_migration.py` (passed). |
| 2 | Logout, `invalid_grant`/`invalid_client`, or removing last profile clears legacy `tokens.json` and active profile tokens via `clear_tokens()`; `factory_reset` clears `_token_expires_at` and `_token_retry_at`; legacy `default` profiles backfill metadata without duplicates and refresh valid `_refresh_token` entries when `_access_token` is missing. | ✓ VERIFIED | `py_modules/core/config.py:240` (`clear_tokens`), `py_modules/core/privacy.py:272-273` (`_token_expires_at = 0`, `_token_retry_at = 0`), `py_modules/integrations/spotify/oauth_server.py:222,591-632`, `py_modules/rpc/settings_mixin.py:303,435-436`, `py_modules/integrations/spotify/oauth_profiles.py:300-342`. Re-verified: `tests/unit/test_privacy_reset.py` (5/5 passed), `tests/unit/test_auth_persistence_p52.py`. |
| 3 | QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal`, and `AccountsCard` all launch the single shared `OAuthQrModal` enforcing `isSafeQrLandingUrl`, `pending_client_id` confirmation, `.catch()` handling, and error toasts (`APP-05`). | ✓ VERIFIED | Unchanged since `2d84918e`. `src/shared/utils/oauthUrl.ts` (`isSafeQrLandingUrl`), `src/shared/components/OAuthQrModal.tsx`, wired in `QuickAccessMenu.tsx`, `AccountsCard.tsx`, `OnboardingWizardModal.tsx`. |
| 4 | On mount/reload UI shows loading state (`authenticated === null`) rather than flashing unauthenticated QR prompt, reacts live to `oauth_complete` and `auth_expired` events, and `OnboardingWizardModal` reads/writes valid `AccentThemeMode` enum values (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`). | ✓ VERIFIED | Unchanged since `2d84918e`. `QuickAccessMenu.tsx:139,634-651`, `QamQrLoginPanel.tsx:563-566`, `OnboardingWizardModal.tsx:419`, `modalTabRenderer.tsx:364`. |
| 5 | `StatusResponseSchema` regenerated via `scripts/codegen.py` exposes `has_acp5x` and `effective_latency_offset_ms`, so `Deck Speakers` auto-hides on Steam Machine (including `GameEqModal`) and active BT latency propagates live without `v.strictObject` failures. | ✓ VERIFIED | Re-verified: `test_codegen_contracts.py` (7/7 passed), `test_core_settings_rpc_cov.py` (7/7 passed), `test_volume.py` (passed), `codegen:check` (0 drifted files). |

**Score:** 5/5 truths verified (0 present, behavior-unverified)

### Specific Scope & Invariant Checks

| Check | Status | Evidence |
|-------|--------|----------|
| `klyric`/`tlyric` NOT prematurely added to `LyricsResultSchema` | ✓ VERIFIED | `test_status_response_optional_phase52_fields_and_lyrics_boundary` PASSED |
| `isSafeQrLandingUrl` still re-exported from `QamQrLoginPanel.tsx` | ✓ VERIFIED | Unchanged since `2d84918e` |
| `hasAcp5x` flows `modalTabRenderer.tsx` → `SoundtracksTab.tsx` → `GameEqModal.tsx` | ✓ VERIFIED | Unchanged since `2d84918e` |
| `src/features/settings/settingsAudioCards.tsx` stayed untouched | ✓ VERIFIED | No changes in `2d84918e..c8acd54d` |

### Advisory (New Scope, Unevidenced)

None.

### Repository Checks & Test Runs (Re-Verification at `c8acd54d`)

| Command | Result | Status |
|---------|--------|--------|
| `python3 scripts/check_file_size.py` | `File-size budget check passed.` | ✓ PASS |
| `python3 scripts/check_import_layering.py` | `Import-layering check passed.` | ✓ PASS |
| `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| `pytest tests/contract/test_codegen_contracts.py tests/unit/test_auth_persistence_p52.py tests/unit/test_core_settings_rpc_cov.py tests/unit/test_privacy_reset.py tests/unit/test_settings_v2_migration.py tests/unit/test_volume.py tests/unit/test_dock_watchdog.py -v` | `113 passed in 14.50s` | ✓ PASS |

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
| `src/shared/components/OAuthQrModal.tsx` | 513 (prior run stderr) | React warning for JSX `vgp_oncancel` prop | ℹ️ Info | Pre-existing repo pattern tracked for systemic replacement by imperative `useVgpOnCancel` in Phase 54 (`UX-01`). |

No `TBD`, `FIXME`, or `XXX` debt markers found in Phase 52 implementation files.

### Deferred Items (Scheduled for Later Phases)

| # | Item | Addressed In | Evidence |
|---|------|-------------|----------|
| 1 | Zero-relogin persistence after live Steam Machine deploy / `plugin_loader` restart | Phase 57 | `CI-06` in `REQUIREMENTS.md` & `ROADMAP.md` |
| 2 | Live Steam Machine GamepadUI verification that `Deck Speakers` is hidden | Phase 57 | `CI-06` & `52-VALIDATION.md` Manual-Only Verifications |

### Gaps Summary

No gaps or regressions found. Phase 53's edits to `py_modules/core/lifecycle_orchestrator.py` and `py_modules/domains/playback/volume.py` are orthogonal to Phase 52 contracts and all targeted tests and repository gates passed at `c8acd54d4527b05127fbdc69527986ed5d025505`.

---

_Verified: 2026-12-31T11:57:55Z_
_Verifier: the agent (gsd-verifier)_
