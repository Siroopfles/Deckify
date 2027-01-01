---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
verified: 2027-01-01T03:27:24Z
verified_head: 58cd86295253ca497ea0ba24771fbe81902f3fd0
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
covered_digest: "v4:sha256:bb914389f032d63bec6ffeec51cecbb4021f6f258f4517dc495bd93e36da227a"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 5/5
  previous_digest: "v4:sha256:9b305d00fb0f90561891d6a912cc2499b5b799b4be01cea4219e21d1623f420c"
  reason: "Phase 56 modified 4 covered frontend files (QamQrLoginPanel.tsx, QuickAccessMenu.test.tsx, QuickAccessMenu.tsx, SoundtracksTab.tsx)"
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
**Verified:** 2027-01-01T03:27:24Z
**Verified HEAD:** `58cd86295253ca497ea0ba24771fbe81902f3fd0`
**Status:** passed
**Re-verification:** Yes — re-verified after Phase 56 modified 4 covered frontend files (`src/app/qam/QamQrLoginPanel.tsx`, `src/app/qam/QuickAccessMenu.test.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/features/soundtracks/SoundtracksTab.tsx`).

## Re-Verification Diff Audit (vs `35a150c2` / `9954f851`)

Only 4 Phase 52 covered files changed between `35a150c27b736f09bd0fea5014820231df144f5b` and `58cd86295253ca497ea0ba24771fbe81902f3fd0` (`git diff --stat`: 4 files changed, 94 insertions(+), 81 deletions(-)):

| File | Change Summary | Impact on Phase 52 |
|------|----------------|--------------------|
| `src/app/qam/QamQrLoginPanel.tsx` | Replaced inline `QAM_CARD_STYLE` and flex/opacity styles with CSS utility classes (`deckify-qam-card`, `deckify-flex-col`, `deckify-flex-row`, `deckify-section-label`, `deckify-muted`) and theme tokens (`--deckify-border`, `--deckify-surface`, `--deckify-accent-text`, `--deckify-text`). | None — `PendingClientIdBanner`, `data-testid="qam-pending-client-id-banner"`, `data-testid="qam-auth-loading-skeleton"`, `aria-busy="true"`, `isSafeQrLandingUrl`, and `useQamEventSubscriptions` untouched. |
| `src/app/qam/QuickAccessMenu.tsx` | Replaced inline card/flex/muted styles with CSS utility classes and theme tokens, added promoted `QamOpenDeckifyCta` (`data-testid="qam-open-deckify-cta"`), and removed redundant `<>...</>` fragment around `<QamSecondaryControls>`. | None — `isSafeQrLandingUrl` re-export, `authenticated: boolean | null` state, `oauth_complete` / `auth_expired` event handling, and `OAuthQrModal` wiring untouched. |
| `src/app/qam/QuickAccessMenu.test.tsx` | Added 1 test: `"renders promoted Open Deckify CTA while playing and uses 2-row transport controls without blur()"`. | None — existing AUTH-07 loading skeleton & `auth_expired`/`oauth_complete` tests untouched; 10/10 passed. |
| `src/features/soundtracks/SoundtracksTab.tsx` | Replaced inline flex/badge/truncate/muted styles with CSS utility classes (`deckify-flex-between`, `deckify-flex-row`, `deckify-badge`, `deckify-truncate`, `deckify-muted`) and theme tokens in `renderTabHeader`, `renderGameBadges`, and `renderGameHeader`. | None — `hasAcp5x` threading to `GameEqModal` untouched. |

All backend auth files, contract schemas/generated files, `OAuthQrModal.tsx`, `AccountsCard.tsx`, and `OnboardingWizardModal.tsx` had zero changes since `35a150c27b736f09bd0fea5014820231df144f5b`.

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Deploying/restarting keeps user logged in: `scopes_version` persists in `SettingsV2` synced with `ProfileManager`, `purpose="login"` updates `profiles/<active>/tokens.json` and emits `profiles_changed`, and per-profile `spotify_client_id` restores cleanly on startup and profile switch. | ✓ VERIFIED | Backend auth files untouched since `35a150c2` (previously verified with `tests/unit/test_auth_persistence_p52.py` passing). |
| 2 | Logout, `invalid_grant`/`invalid_client`, or removing last profile clears legacy `tokens.json` and active profile tokens via `clear_tokens()`; `factory_reset` clears `_token_expires_at` and `_token_retry_at`; legacy `default` profiles backfill metadata without duplicates and refresh valid `_refresh_token` entries when `_access_token` is missing. | ✓ VERIFIED | Backend auth/privacy files untouched since `35a150c2` (previously verified with `tests/unit/test_auth_persistence_p52.py` passing). |
| 3 | QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal`, and `AccountsCard` all launch the single shared `OAuthQrModal` enforcing `isSafeQrLandingUrl`, `pending_client_id` confirmation, `.catch()` handling, and error toasts (`APP-05`). | ✓ VERIFIED | `OAuthQrModal.tsx`, `AccountsCard.tsx`, `OnboardingWizardModal.tsx` untouched; `QamQrLoginPanel.tsx` diff is CSS-only; `src/shared/components/OAuthQrModal.test.tsx` passed (5/5). |
| 4 | On mount/reload UI shows loading state (`authenticated === null`) rather than flashing unauthenticated QR prompt, reacts live to `oauth_complete` and `auth_expired` events, and `OnboardingWizardModal` reads/writes valid `AccentThemeMode` enum values (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`). | ✓ VERIFIED | `QuickAccessMenu.tsx` and `QamQrLoginPanel.tsx` diffs are CSS/CTA-only; `src/app/qam/QuickAccessMenu.test.tsx` passed (10/10), including both AUTH-07 tests. |
| 5 | `StatusResponseSchema` regenerated via `scripts/codegen.py` exposes `has_acp5x` and `effective_latency_offset_ms`, so `Deck Speakers` auto-hides on Steam Machine (including `GameEqModal`) and active BT latency propagates live without `v.strictObject` failures. | ✓ VERIFIED | Contracts and `modalTabRenderer.tsx` untouched; `SoundtracksTab.tsx` diff is CSS-only; `pnpm run codegen:check` passed (0 drifted files). |

**Score:** 5/5 truths verified (0 present, behavior-unverified)

### Specific Scope & Invariant Checks

| Check | Status | Evidence |
|-------|--------|----------|
| `StatusResponseSchema` still exposes optional `has_acp5x` & `effective_latency_offset_ms` | ✓ VERIFIED | Contracts untouched since `35a150c2`; `pnpm run codegen:check` passed (0 drifted files). |
| `isSafeQrLandingUrl` still re-exported from `QamQrLoginPanel.tsx` via `QuickAccessMenu.tsx` | ✓ VERIFIED | Diff did not touch exports in either file. |
| `hasAcp5x` flows `modalTabRenderer.tsx` → `SoundtracksTab.tsx` → `GameEqModal.tsx` | ✓ VERIFIED | `SoundtracksTab.tsx` diff only altered JSX `className`/`style` in header/badge helpers. |
| `PendingClientIdBanner` & `qam-auth-loading-skeleton` preserved | ✓ VERIFIED | Both `data-testid`s and `aria-busy="true"` remain intact in `QamQrLoginPanel.tsx`. |

### Advisory (New Scope, Unevidenced)

None.

### Repository Checks & Test Runs (Re-Verification at `58cd8629`)

| Command | Result | Status |
|---------|--------|--------|
| `npx vitest run src/app/qam/QuickAccessMenu.test.tsx src/shared/components/OAuthQrModal.test.tsx` | `Test Files 2 passed (2), Tests 15 passed (15)` (10 `QuickAccessMenu`, 5 `OAuthQrModal`) | ✓ PASS |
| `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| `python3 scripts/check_file_size.py` | `File-size budget check passed.` | ✓ PASS |
| `python3 scripts/check_import_layering.py` | `Import-layering check passed.` | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| AUTH-01 | 52-01, 52-02 | ✓ SATISFIED | `SettingsV2.scopes_version` + `ProfileManager` sync (unchanged) |
| AUTH-02 | 52-02 | ✓ SATISFIED | `purpose="login"` updates `ProfileManager` + emits `profiles_changed` (unchanged) |
| AUTH-03 | 52-02 | ✓ SATISFIED | `_resolve_active_client_id` prefers active profile `spotify_client_id` (unchanged) |
| AUTH-04 | 52-02 | ✓ SATISFIED | `clear_tokens()` wired into logout, revocation, last-profile removal; `factory_reset` resets timers (unchanged) |
| AUTH-05 | 52-02 | ✓ SATISFIED | `backfill_active_profile_metadata()` + refresh when `_access_token` missing (unchanged) |
| AUTH-06 | 52-04, 52-05 | ✓ SATISFIED | Shared `OAuthQrModal` with `useVgpOnCancel`; `OAuthQrModal.test.tsx` 5/5 passed |
| AUTH-07 | 52-05 | ✓ SATISFIED | `authenticated: boolean | null` + `oauth_complete` & deduplicated localized `auth_expired`; `QuickAccessMenu.test.tsx` 10/10 passed |
| AUTH-08 | 52-05 | ✓ SATISFIED | Valid `AccentThemeMode` enum write in `OnboardingWizardModal.tsx` (unchanged) |
| AUDIO-07 | 52-01, 52-03 | ✓ SATISFIED | `has_acp5x` & `effective_latency_offset_ms` in `StatusResponseSchema`; `codegen:check` 0 drift |

### Anti-Patterns Found

None. No `TBD`, `FIXME`, or `XXX` debt markers introduced in the 4 modified files.

### Deferred Items (Scheduled for Later Phases)

| # | Item | Addressed In | Evidence |
|---|------|-------------|----------|
| 1 | Zero-relogin persistence after live Steam Machine deploy / `plugin_loader` restart | Phase 57 | `CI-06` in `REQUIREMENTS.md` & `ROADMAP.md` |
| 2 | Live Steam Machine GamepadUI verification that `Deck Speakers` is hidden | Phase 57 | `CI-06` & `52-VALIDATION.md` Manual-Only Verifications |

### Gaps Summary

No gaps or regressions found. Phase 56's CSS utility/token refactors, promoted `QamOpenDeckifyCta`, redundant fragment removal, and new `QuickAccessMenu.test.tsx` test preserve all 5 Phase 52 must-haves. All focused checks and tests passed at `58cd86295253ca497ea0ba24771fbe81902f3fd0`.

---

_Verified: 2027-01-01T03:27:24Z_
_Verifier: the agent (gsd-verifier)_
