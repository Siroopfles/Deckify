---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
verified: 2027-01-01T21:07:46Z
verified_head: 1382168b4c2c2abf8cf6f3a291245de232b128bb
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
covered_digest: "v4:sha256:cd47c7aeb5da4c939a64dc71dc2228de58943c6f92a1add486cd85e1617f4747"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 5/5
  previous_head: 58cd86295253ca497ea0ba24771fbe81902f3fd0
  previous_digest: "v4:sha256:bb914389f032d63bec6ffeec51cecbb4021f6f258f4517dc495bd93e36da227a"
  reason: "9 covered files changed since 58cd8629 (additive lyrics_translation_scale contract/codegen updates, modalTabRenderer.tsx translationScale threading, and mock-seam lint comments in test_auth_persistence_p52.py)"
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
**Verified:** 2027-01-01T21:07:46Z
**Verified HEAD:** `1382168b4c2c2abf8cf6f3a291245de232b128bb`
**Status:** passed
**Re-verification:** Yes — re-verified after 9 covered files changed since `58cd86295253ca497ea0ba24771fbe81902f3fd0` (additive `lyrics_translation_scale` overlay setting across contracts/codegen, `readTranslationScale` helper and `translationScale` threading in `src/app/modal/modalTabRenderer.tsx`, and `# -- mock internal seam` lint comments in `tests/unit/test_auth_persistence_p52.py`).

## Re-Verification Diff Audit (vs `58cd86295253ca497ea0ba24771fbe81902f3fd0`)

9 Phase 52 covered files changed between `58cd86295253ca497ea0ba24771fbe81902f3fd0` and `1382168b4c2c2abf8cf6f3a291245de232b128bb` (`git diff --stat`: 9 files changed, 43 insertions(+), 11 deletions(-)):

| File | Change Summary | Impact on Phase 52 |
|------|----------------|--------------------|
| `contracts/settings.schema.json` | Additive `lyrics_translation_scale` (`number`) property under `OverlaySettings`. | None — no existing auth or playback schema fields altered. |
| `py_modules/contracts/settings.py` | Additive `lyrics_translation_scale: Annotated[float, FieldMeta(min=0.75, max=1.4, step=0.05, ...)] = 1.0` on `OverlaySettings`. | None — `scopes_version`, auth fields, and playback contracts untouched. |
| `py_modules/core/default_settings_gen.py` | Additive `"lyrics_translation_scale": 1.0` in `DEFAULT_SETTINGS`. | None — existing default auth/settings keys untouched. |
| `src/app/modal/modalTabRenderer.tsx` | Added `readTranslationScale()` helper (clamps `lyrics_translation_scale` to `[0.75, 1.4]`, default `1.0`) and passed `translationScale` into `renderTvSplitSection` and `renderModalMediaTabs`. | None — `hasAcp5x` threading, auth flow, and modal routing untouched. |
| `src/contracts/rpc.ts` | Additive `lyrics_translation_scale?: number` on `OverlaySettings`. | None — `StatusResponse` (`has_acp5x`, `effective_latency_offset_ms`) untouched. |
| `src/contracts/settingsMeta.ts` | Additive `"overlay.lyrics_translation_scale"` metadata entry in `OVERLAY_SETTINGS_META`. | None — existing metadata entries untouched. |
| `src/contracts/types.ts` | Additive `lyrics_translation_scale?: number` on `EngineSettings`. | None — existing settings/auth/status types untouched. |
| `src/contracts/validators.ts` | Additive `lyrics_translation_scale: v.optional(v.pipe(v.number(), v.finite(), v.minValue(0.75), v.maxValue(1.4)))` on `OverlaySettingsSchema`. | None — `StatusResponseSchema` and `v.strictObject` contracts for AUDIO-07 untouched. |
| `tests/unit/test_auth_persistence_p52.py` | Added `# -- mock internal seam` lint comments on 9 `patch.object(...)` lines. | None — zero test logic or assertion changes; AUTH-01..05 assertions intact. |

All backend auth implementation files (`oauth_server.py`, `oauth_profiles.py`, `privacy.py`, `settings_rpc.py`, `lifecycle_orchestrator.py`), `contracts/playback.schema.json`, `py_modules/contracts/playback.py`, `QamQrLoginPanel.tsx`, `QuickAccessMenu.tsx`, `OAuthQrModal.tsx`, `AccountsCard.tsx`, `OnboardingWizardModal.tsx`, and `SoundtracksTab.tsx` had zero changes since `58cd86295253ca497ea0ba24771fbe81902f3fd0`.

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Deploying/restarting keeps user logged in: `scopes_version` persists in `SettingsV2` synced with `ProfileManager`, `purpose="login"` updates `profiles/<active>/tokens.json` and emits `profiles_changed`, and per-profile `spotify_client_id` restores cleanly on startup and profile switch. | ✓ VERIFIED | Backend auth files untouched since `58cd8629`; `test_auth_persistence_p52.py` diff is lint-comments only; focused pytest suite passed (`35 passed`). |
| 2 | Logout, `invalid_grant`/`invalid_client`, or removing last profile clears legacy `tokens.json` and active profile tokens via `clear_tokens()`; `factory_reset` clears `_token_expires_at` and `_token_retry_at`; legacy `default` profiles backfill metadata without duplicates and refresh valid `_refresh_token` entries when `_access_token` is missing. | ✓ VERIFIED | Backend auth/privacy files untouched since `58cd8629`; `test_auth_persistence_p52.py` & `test_privacy_reset.py` passed within `35 passed`. |
| 3 | QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal`, and `AccountsCard` all launch the single shared `OAuthQrModal` enforcing `isSafeQrLandingUrl`, `pending_client_id` confirmation, `.catch()` handling, and error toasts (`APP-05`). | ✓ VERIFIED | `OAuthQrModal.tsx`, `AccountsCard.tsx`, `OnboardingWizardModal.tsx`, and `QamQrLoginPanel.tsx` untouched; `OAuthQrModal.test.tsx`, `AccountsCard.test.tsx`, `OnboardingWizardModal.test.tsx` passed within `5 passed (5), 43 passed (43)`. |
| 4 | On mount/reload UI shows loading state (`authenticated === null`) rather than flashing unauthenticated QR prompt, reacts live to `oauth_complete` and `auth_expired` events, and `OnboardingWizardModal` reads/writes valid `AccentThemeMode` enum values (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`). | ✓ VERIFIED | `QuickAccessMenu.tsx`, `QamQrLoginPanel.tsx`, and `OnboardingWizardModal.tsx` untouched; `QuickAccessMenu.test.tsx` and `OnboardingWizardModal.test.tsx` passed within `43 passed (43)`. |
| 5 | `StatusResponseSchema` regenerated via `scripts/codegen.py` exposes `has_acp5x` and `effective_latency_offset_ms`, so `Deck Speakers` auto-hides on Steam Machine (including `GameEqModal`) and active BT latency propagates live without `v.strictObject` failures. | ✓ VERIFIED | `playback.schema.json`/`playback.py` untouched; settings contract diff is strictly additive (`lyrics_translation_scale`); `test_codegen_contracts.py` passed and `GameEqModal.test.tsx` passed. |

**Score:** 5/5 truths verified (0 present, behavior-unverified)

### Specific Scope & Invariant Checks

| Check | Status | Evidence |
|-------|--------|----------|
| `StatusResponseSchema` still exposes optional `has_acp5x` & `effective_latency_offset_ms` | ✓ VERIFIED | Only `OverlaySettings` received additive `lyrics_translation_scale`; `test_codegen_contracts.py` passed. |
| `isSafeQrLandingUrl` still re-exported from `QamQrLoginPanel.tsx` via `QuickAccessMenu.tsx` | ✓ VERIFIED | Neither file changed since `58cd8629`. |
| `hasAcp5x` flows `modalTabRenderer.tsx` → `SoundtracksTab.tsx` → `GameEqModal.tsx` | ✓ VERIFIED | `modalTabRenderer.tsx` diff only adds `readTranslationScale` / `translationScale`; `GameEqModal.test.tsx` passed. |
| `PendingClientIdBanner` & `qam-auth-loading-skeleton` preserved | ✓ VERIFIED | `QamQrLoginPanel.tsx` untouched since `58cd8629`. |

### Advisory (New Scope, Unevidenced)

None.

### Repository Checks & Test Runs (Re-Verification at `1382168b`)

| Command | Result | Status |
|---------|--------|--------|
| `pytest tests/contract/test_codegen_contracts.py tests/unit/test_auth_persistence_p52.py tests/unit/test_core_settings_rpc_cov.py tests/unit/test_privacy_reset.py tests/unit/test_settings_v2_migration.py -q` | `35 passed in 25.03s` | ✓ PASS |
| `npx vitest run src/shared/components/OAuthQrModal.test.tsx src/features/settings/AccountsCard.test.tsx src/features/onboarding/OnboardingWizardModal.test.tsx src/features/soundtracks/GameEqModal.test.tsx src/app/qam/QuickAccessMenu.test.tsx --reporter=dot` | `5 passed (5), 43 passed (43) in 62.28s` | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| AUTH-01 | 52-01, 52-02 | ✓ SATISFIED | `SettingsV2.scopes_version` + `ProfileManager` sync (unchanged; tests passed) |
| AUTH-02 | 52-02 | ✓ SATISFIED | `purpose="login"` updates `ProfileManager` + emits `profiles_changed` (unchanged; tests passed) |
| AUTH-03 | 52-02 | ✓ SATISFIED | `_resolve_active_client_id` prefers active profile `spotify_client_id` (unchanged; tests passed) |
| AUTH-04 | 52-02 | ✓ SATISFIED | `clear_tokens()` wired into logout, revocation, last-profile removal; `factory_reset` resets timers (unchanged; tests passed) |
| AUTH-05 | 52-02 | ✓ SATISFIED | `backfill_active_profile_metadata()` + refresh when `_access_token` missing (unchanged; tests passed) |
| AUTH-06 | 52-04, 52-05 | ✓ SATISFIED | Shared `OAuthQrModal` with `useVgpOnCancel` (unchanged; `OAuthQrModal.test.tsx` passed) |
| AUTH-07 | 52-05 | ✓ SATISFIED | `authenticated: boolean | null` + `oauth_complete` & deduplicated localized `auth_expired` (unchanged; `QuickAccessMenu.test.tsx` passed) |
| AUTH-08 | 52-05 | ✓ SATISFIED | Valid `AccentThemeMode` enum write in `OnboardingWizardModal.tsx` (unchanged; tests passed) |
| AUDIO-07 | 52-01, 52-03 | ✓ SATISFIED | `has_acp5x` & `effective_latency_offset_ms` in `StatusResponseSchema` (unchanged; `test_codegen_contracts.py` & `GameEqModal.test.tsx` passed) |

### Anti-Patterns Found

None. No `TBD`, `FIXME`, or `XXX` debt markers introduced in the 9 modified files.

### Deferred Items (Scheduled for Later Phases)

| # | Item | Addressed In | Evidence |
|---|------|-------------|----------|
| 1 | Zero-relogin persistence after live Steam Machine deploy / `plugin_loader` restart | Phase 57 | `CI-06` in `REQUIREMENTS.md` & `ROADMAP.md` |
| 2 | Live Steam Machine GamepadUI verification that `Deck Speakers` is hidden | Phase 57 | `CI-06` & `52-VALIDATION.md` Manual-Only Verifications |

### Gaps Summary

No gaps or regressions found. All 9 files changed since `58cd86295253ca497ea0ba24771fbe81902f3fd0` are additive (`lyrics_translation_scale` across settings contracts/codegen and `readTranslationScale`/`translationScale` threading in `modalTabRenderer.tsx`) or lint-comment-only (`# -- mock internal seam` in `tests/unit/test_auth_persistence_p52.py`). All 5 Phase 52 must-haves remain verified at `1382168b4c2c2abf8cf6f3a291245de232b128bb`.

---

_Verified: 2027-01-01T21:07:46Z_
_Verifier: the agent (gsd-verifier)_
