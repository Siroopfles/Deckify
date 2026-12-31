---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
verified: 2026-12-31T21:28:35Z
verified_head: 35a150c27b736f09bd0fea5014820231df144f5b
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
covered_digest: "v4:sha256:9b305d00fb0f90561891d6a912cc2499b5b799b4be01cea4219e21d1623f420c"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 5/5
  previous_digest: "v4:sha256:28e20b883ce0bab52abe5828cb2241160ea29dc928bab6c4bd4d57cedf3621f0"
  reason: "Phase 55 updated shared schema, generated contracts, file-size allowlist, and modalTabRenderer.tsx"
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
**Verified:** 2026-12-31T21:28:35Z
**Verified HEAD:** `35a150c27b736f09bd0fea5014820231df144f5b`
**Status:** passed
**Re-verification:** Yes — re-verified after Phase 55 updated shared schema, generated contracts, `scripts/check_file_size.py`, `src/app/modal/modalTabRenderer.tsx`, and `tests/contract/test_codegen_contracts.py`

## Re-Verification Diff Audit (vs `cb026566`)

Ten Phase 52 covered files changed between `cb026566` and `35a150c27b736f09bd0fea5014820231df144f5b`:

| File | Commit(s) | Change Summary | Impact on Phase 52 |
|------|-----------|----------------|--------------------|
| `contracts/settings.schema.json` | Phase 55 | Added `overlay_lyrics_translation_enabled` and `netease_enrichment_enabled` booleans. | None — `scopes_version`, `has_acp5x`, and `effective_latency_offset_ms` untouched. |
| `py_modules/contracts/settings.py` | Phase 55 | Added `overlay_lyrics_translation_enabled` and `netease_enrichment_enabled` defaults (`False`) to `OverlaySettings`. | None — Phase 52 `SettingsV2` auth fields untouched. |
| `py_modules/core/default_settings_gen.py` | Phase 55 | Regenerated defaults with `overlay_lyrics_translation_enabled: False` and `netease_enrichment_enabled: False`. | None — `codegen:check` passed (0 drifted files). |
| `src/contracts/rpc.ts` | Phase 55 | Regenerated with new overlay settings fields and `romalrc`/`klyric`/`tlyric` on `LyricsResult`. | None — `StatusResponse` fields (`has_acp5x`, `effective_latency_offset_ms`) preserved. |
| `src/contracts/settingsMeta.ts` | Phase 55 | Regenerated metadata entries for `overlay.overlay_lyrics_translation_enabled` and `overlay.netease_enrichment_enabled`. | None — `codegen:check` passed. |
| `src/contracts/types.ts` | Phase 55 | Regenerated `EngineSettings` with the two new overlay booleans. | None — `AccentThemeMode` and auth types untouched. |
| `src/contracts/validators.ts` | Phase 55 | Regenerated `OverlaySettingsSchema` and added `romalrc`, `klyric`, `tlyric` to `LyricsResultSchema`. | None — intentional Phase 55 addition (previously deferred by Phase 52 D-13); `StatusResponseSchema` unchanged. |
| `scripts/check_file_size.py` | Phase 55 | Bumped generated allowlist limits for `src/contracts/settingsMeta.ts` (984→994) and `src/contracts/types.ts` (830→832). | None — `check_file_size.py` passed. |
| `src/app/modal/modalTabRenderer.tsx` | Phase 55 | Added `karaokeEnabled`, `translationEnabled`, `klyricRaw`, `tlyricRaw`, and navigation handlers (`onOpenArtist`/`Album`/`Playlist`/`Show`). | None — `hasAcp5x` and `AccentThemeMode` logic untouched. |
| `tests/contract/test_codegen_contracts.py` | Phase 55 | Updated `test_status_response_optional_phase52_fields_and_lyrics_boundary` to assert `romalrc`/`klyric`/`tlyric` now exist on `LyricsResultSchema`. | None — still asserts `has_acp5x` and `effective_latency_offset_ms` on `StatusResponseSchema`; 13/13 pytest passed. |

Auth backend files (`py_modules/core/config.py`, `lifecycle_orchestrator.py`, `privacy.py`, `settings_rpc.py`, `oauth_profiles.py`, `oauth_server.py`, `settings_mixin.py`) and shared auth UI files (`OAuthQrModal.tsx`, `QuickAccessMenu.tsx`, `AccountsCard.tsx`, `OnboardingWizardModal.tsx`) had zero changes between `cb026566` and `35a150c2`.

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Deploying/restarting keeps user logged in: `scopes_version` persists in `SettingsV2` synced with `ProfileManager`, `purpose="login"` updates `profiles/<active>/tokens.json` and emits `profiles_changed`, and per-profile `spotify_client_id` restores cleanly on startup and profile switch. | ✓ VERIFIED | Backend auth files untouched since `cb026566`; `tests/unit/test_auth_persistence_p52.py` passed within 13/13 pytest run. |
| 2 | Logout, `invalid_grant`/`invalid_client`, or removing last profile clears legacy `tokens.json` and active profile tokens via `clear_tokens()`; `factory_reset` clears `_token_expires_at` and `_token_retry_at`; legacy `default` profiles backfill metadata without duplicates and refresh valid `_refresh_token` entries when `_access_token` is missing. | ✓ VERIFIED | Backend auth/privacy files untouched since `cb026566`; `tests/unit/test_auth_persistence_p52.py` passed within 13/13 pytest run. |
| 3 | QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal`, and `AccountsCard` all launch the single shared `OAuthQrModal` enforcing `isSafeQrLandingUrl`, `pending_client_id` confirmation, `.catch()` handling, and error toasts (`APP-05`). | ✓ VERIFIED | Shared auth UI files untouched since `cb026566`; `src/shared/components/OAuthQrModal.test.tsx` passed (5/5). |
| 4 | On mount/reload UI shows loading state (`authenticated === null`) rather than flashing unauthenticated QR prompt, reacts live to `oauth_complete` and `auth_expired` events, and `OnboardingWizardModal` reads/writes valid `AccentThemeMode` enum values (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`). | ✓ VERIFIED | `QuickAccessMenu.tsx` and `OnboardingWizardModal.tsx` untouched since `cb026566`; `src/app/qam/QuickAccessMenu.test.tsx` passed (9/9). |
| 5 | `StatusResponseSchema` regenerated via `scripts/codegen.py` exposes `has_acp5x` and `effective_latency_offset_ms`, so `Deck Speakers` auto-hides on Steam Machine (including `GameEqModal`) and active BT latency propagates live without `v.strictObject` failures. | ✓ VERIFIED | `codegen:check` passed (0 drifted files); `tests/contract/test_codegen_contracts.py` passed within 13/13 pytest run; `modalTabRenderer.tsx` diff preserved `hasAcp5x` threading. |

**Score:** 5/5 truths verified (0 present, behavior-unverified)

### Specific Scope & Invariant Checks

| Check | Status | Evidence |
|-------|--------|----------|
| `StatusResponseSchema` still exposes optional `has_acp5x` & `effective_latency_offset_ms` | ✓ VERIFIED | Verified by `tests/contract/test_codegen_contracts.py` (passed). |
| Phase 52 D-13 boundary (`klyric`/`tlyric`) intentionally superseded by Phase 55 | ✓ VERIFIED | Phase 55 added `romalrc`/`klyric`/`tlyric` to `LyricsResultSchema` and updated `test_codegen_contracts.py` comment & assertions. |
| `isSafeQrLandingUrl` still re-exported from `QamQrLoginPanel.tsx` | ✓ VERIFIED | Unchanged since `cb026566`. |
| `hasAcp5x` flows `modalTabRenderer.tsx` → `SoundtracksTab.tsx` → `GameEqModal.tsx` | ✓ VERIFIED | `modalTabRenderer.tsx` diff did not alter `hasAcp5x` threading. |

### Advisory (New Scope, Unevidenced)

None.

### Repository Checks & Test Runs (Re-Verification at `35a150c2`)

| Command | Result | Status |
|---------|--------|--------|
| `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| `python3 scripts/check_file_size.py` | `File-size budget check passed.` | ✓ PASS |
| `python3 scripts/check_import_layering.py` | `Import-layering check passed.` | ✓ PASS |
| `python3 -m pytest tests/contract/test_codegen_contracts.py tests/unit/test_auth_persistence_p52.py -q` | `13 passed in 7.40s` | ✓ PASS |
| `npx vitest run src/app/qam/QuickAccessMenu.test.tsx src/shared/components/OAuthQrModal.test.tsx` | `Test Files 2 passed (2), Tests 14 passed (14)` | ✓ PASS |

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
| AUDIO-07 | 52-01, 52-03 | ✓ SATISFIED | `has_acp5x` & `effective_latency_offset_ms` in `StatusResponseSchema`; `codegen:check` 0 drift; `test_codegen_contracts.py` passed |

### Anti-Patterns Found

None. No `TBD`, `FIXME`, or `XXX` debt markers introduced in Phase 52 covered files.

### Deferred Items (Scheduled for Later Phases)

| # | Item | Addressed In | Evidence |
|---|------|-------------|----------|
| 1 | Zero-relogin persistence after live Steam Machine deploy / `plugin_loader` restart | Phase 57 | `CI-06` in `REQUIREMENTS.md` & `ROADMAP.md` |
| 2 | Live Steam Machine GamepadUI verification that `Deck Speakers` is hidden | Phase 57 | `CI-06` & `52-VALIDATION.md` Manual-Only Verifications |

### Gaps Summary

No gaps or regressions found. Phase 55's schema/contract additions (`overlay_lyrics_translation_enabled`, `netease_enrichment_enabled`, and the scheduled `romalrc`/`klyric`/`tlyric` fields on `LyricsResultSchema`), generated file-size allowlist bumps, and `modalTabRenderer.tsx` edits preserve all 5 Phase 52 must-haves. All focused checks and tests passed at `35a150c27b736f09bd0fea5014820231df144f5b`.

---

_Verified: 2026-12-31T21:28:35Z_
_Verifier: the agent (gsd-verifier)_
