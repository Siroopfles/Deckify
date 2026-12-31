---
phase: 52
slug: contracts-auth-persistence-shared-oauthqrmodal
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-12-31
---

# Phase 52 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Backend framework** | `pytest` (`python3 -m pytest tests/unit tests/contract`) |
| **Frontend framework** | `vitest` (`pnpm vitest run`) |
| **Codegen drift check** | `pnpm run codegen:check` (`scripts/codegen.py --check`) |
| **File size & layering** | `python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py` |
| **Lint & typecheck** | `ruff check` + `pnpm run typecheck && pnpm run lint` |
| **Bundle budget** | `pnpm run check:bundle` (`dist/index.js <= 1.75 MB`) |
| **Quick run command** | `python3 -m pytest tests/contract/test_codegen_contracts.py tests/unit/test_settings_v2_migration.py tests/unit/test_auth_persistence_p52.py -x` |
| **Full phase gate** | `python3 -m pytest tests/unit tests/contract -x && pnpm vitest run && pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm run check:bundle && python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py` |
| **Estimated runtime** | ~45–90 seconds |

---

## Sampling Rate

- **After every task commit:** Run the task's targeted `<verify><automated>` command.
- **After every plan wave:** Run `python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py && pnpm run typecheck && pnpm run codegen:check`.
- **Before `/gsd-verify-work`:** Full phase gate must be green.
- **Max feedback latency:** 60 seconds per task check.

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------|-------------------|-------------|--------|
| 52-01-01 | 01 | 1 | AUTH-01, AUDIO-07 | T-52-01 | contract | `pnpm run codegen:check && pnpm run typecheck && python3 scripts/check_file_size.py` | yes | ⬜ pending |
| 52-01-02 | 01 | 1 | AUTH-01, AUDIO-07 | T-52-01 | unit/contract | `python3 -m pytest tests/contract/test_codegen_contracts.py tests/unit/test_settings_v2_migration.py -x` | yes | ⬜ pending |
| 52-02-01 | 02 | 2 | AUTH-04 | T-52-02 | unit | `python3 -m pytest tests/unit/test_privacy_reset.py tests/unit/test_multi_account_oauth.py -x && python3 scripts/check_import_layering.py` | yes | ⬜ pending |
| 52-02-02 | 02 | 2 | AUTH-01, AUTH-02, AUTH-03, AUTH-05 | T-52-03, T-52-04 | unit/integration | `python3 -m pytest tests/unit/test_profiles.py tests/unit/test_multi_account_oauth.py tests/integration/test_oauth_socket_e2e.py -x && python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py` | yes | ⬜ pending |
| 52-02-03 | 02 | 2 | AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05 | T-52-02, T-52-03, T-52-04 | unit | `python3 -m pytest tests/unit/test_auth_persistence_p52.py tests/unit/test_profiles.py tests/unit/test_multi_account_oauth.py tests/unit/test_privacy_reset.py -x` | ❌ W0 (created in 52-02 Task 3) | ⬜ pending |
| 52-03-01 | 03 | 2 | AUDIO-07 | T-52-05 | unit | `python3 -m pytest tests/unit/test_core_settings_rpc_cov.py -x && python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py` | yes | ⬜ pending |
| 52-03-02 | 03 | 2 | AUDIO-07 | T-52-05 | unit/component | `python3 -m pytest tests/unit/test_core_settings_rpc_cov.py tests/contract/test_codegen_contracts.py -x && pnpm vitest run src/features/settings/SettingsTab.audio.test.tsx src/features/soundtracks/GameEqModal.test.tsx` | yes | ⬜ pending |
| 52-04-01 | 04 | 2 | AUTH-06 | T-52-06, T-52-07 | component/security | `pnpm run typecheck && pnpm vitest run src/app/qam/qamGap50.test.tsx src/app/qam/qamR3Gap50.test.tsx src/app/qam/qamR12Gap50A.test.tsx src/app/appR7Gap50B.test.tsx src/phase49FrontendMedium.test.ts` | yes | ⬜ pending |
| 52-04-02 | 04 | 2 | AUTH-06 | T-52-06, T-52-07 | component | `pnpm vitest run src/shared/components/OAuthQrModal.test.tsx && python3 scripts/check_file_size.py` | ❌ W0 (created in 52-04 Task 2) | ⬜ pending |
| 52-05-01 | 05 | 3 | AUTH-06, AUTH-07 | T-52-08 | component | `pnpm vitest run src/app/qam/QuickAccessMenu.test.tsx src/app/qam/qamQrSniperR23.test.tsx src/app/qam/qamR12Gap50A.test.tsx && pnpm run typecheck` | yes | ⬜ pending |
| 52-05-02 | 05 | 3 | AUTH-06, AUTH-08 | T-52-08, T-52-09 | component | `pnpm vitest run src/features/settings/AccountsCard.test.tsx src/features/onboarding/OnboardingWizardModal.test.tsx src/features/onboarding/onboardingSniperR23.test.tsx && pnpm run typecheck && python3 scripts/check_file_size.py` | yes | ⬜ pending |
| 52-05-03 | 05 | 3 | AUTH-06, AUTH-07, AUTH-08 | T-52-08, T-52-09 | component/gate | `pnpm vitest run src/app/qam/QuickAccessMenu.test.tsx src/features/settings/AccountsCard.test.tsx src/features/onboarding/OnboardingWizardModal.test.tsx src/features/onboarding/onboardingSniperR23.test.tsx src/phase49FrontendMedium.test.ts && pnpm run typecheck && pnpm run lint && pnpm run check:bundle` | yes | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Requirements Coverage Matrix

| Req ID | Plans | Verification Focus |
|--------|-------|--------------------|
| AUTH-01 | 52-01, 52-02 | `scopes_version` in `SettingsV2` + `ProfileManager` precedence across startup/login/switch |
| AUTH-02 | 52-02 | `purpose="login"` updates `profiles/<active>/tokens.json` + emits `profiles_changed` |
| AUTH-03 | 52-02 | Per-profile `spotify_client_id` restored and preferred in `_ensure_token` |
| AUTH-04 | 52-02 | `clear_tokens()` wipes legacy + active profile tokens; `factory_reset` resets `_token_expires_at`/`_token_retry_at` |
| AUTH-05 | 52-02 | `backfill_me_metadata()` runs once on legacy `default`; missing `_access_token` with valid `_refresh_token` refreshes & starts polling |
| AUTH-06 | 52-04, 52-05 | Shared `OAuthQrModal` in QAM (`__add_account__`, `qam-add-account-btn`), `OnboardingWizardModal`, `AccountsCard` with `isSafeQrLandingUrl`, `pending_client_id`, `.catch()`, error toast |
| AUTH-07 | 52-05 | `oauth_complete` & deduplicated `auth_expired` events; `authenticated === null` skeleton (no QR flash) |
| AUTH-08 | 52-05 | `OnboardingWizardModal` reads/writes valid `AccentThemeMode` enum values (`dynamic_album` / `spotify_green` / `steamos_blue`) |
| AUDIO-07 | 52-01, 52-03 | `StatusResponseSchema` includes `has_acp5x` & `effective_latency_offset_ms`; `Deck Speakers` hidden in Settings + `GameEqModal` with `flat` fallback |

---

## Wave 0 Requirements

- [ ] `tests/unit/test_auth_persistence_p52.py` — created in `52-02` Task 3 (covers `AUTH-01`..`AUTH-05`).
- [ ] `src/shared/components/OAuthQrModal.test.tsx` — created in `52-04` Task 2 (covers `AUTH-06`).

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Zero-relogin persistence after live Steam Machine deploy / `plugin_loader` restart | AUTH-01..05 | Requires live SteamOS deployment (also covered in Phase 57 `CI-06`) | Deploy plugin, restart `plugin_loader`, confirm QAM opens directly to authenticated state without QR prompt |
| Steam Machine `Deck Speakers` hidden in live GamepadUI | AUDIO-07 | Hardware lacks `acp5x` sink | Open Settings EQ and `GameEqModal` on Steam Machine; verify `Deck Speakers` option is absent and active fallback is `flat` |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify commands
- [ ] Sampling continuity maintained across Waves 1–3
- [ ] Wave 0 test files accounted for
- [ ] No watch-mode flags
- [ ] All 9 requirements (`AUTH-01`..`AUTH-08`, `AUDIO-07`) mapped
- [ ] `nyquist_compliant: true` set in frontmatter after execution passes

**Approval:** pending
