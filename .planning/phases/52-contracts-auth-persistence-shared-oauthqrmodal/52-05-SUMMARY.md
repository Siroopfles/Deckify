---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
plan: 05
subsystem: auth-ui
tags: [oauth, qr, qam, onboarding, accounts, events, accent-theme, vitest]
requires:
  - 52-01
  - 52-04
provides:
  - Shared OAuthQrModal wiring across QAM, AccountsCard, and OnboardingWizardModal
  - QAM authenticated: boolean | null loading skeleton (no unauthenticated QR flash)
  - Live oauth_complete and deduplicated auth_expired event subscriptions
  - Valid AccentThemeMode enum persistence with defensive legacy read mapping
affects:
  - src/app/qam/QuickAccessMenu.tsx
  - src/app/qam/QamQrLoginPanel.tsx
  - src/features/settings/AccountsCard.tsx
  - src/features/onboarding/OnboardingWizardModal.tsx
  - src/app/modal/modalTabRenderer.tsx
tech-stack:
  added: []
  patterns:
    - Single shared OAuthQrModal across all login/re-auth/add-account entry points (D-06)
    - Ref-based toast deduplication for auth_expired until re-authentication (D-11)
    - Defensive enum mapping on read for legacy accent_theme values (D-12)
key-files:
  created: []
  modified:
    - src/app/qam/QuickAccessMenu.tsx
    - src/app/qam/QamQrLoginPanel.tsx
    - src/features/settings/AccountsCard.tsx
    - src/features/onboarding/OnboardingWizardModal.tsx
    - src/app/modal/modalTabRenderer.tsx
    - src/app/qam/QuickAccessMenu.test.tsx
    - src/app/qam/qamR12Gap50A.test.tsx
    - src/app/qam/qamR12Gap50B.test.tsx
    - src/app/appR4Gap50.test.tsx
    - src/app/tv/tvR16Gap50.test.tsx
    - src/features/featuresMiscR3Gap50.test.tsx
    - src/features/onboarding/OnboardingWizardModal.test.tsx
    - src/features/onboarding/onboardingSniperR23.test.tsx
    - src/features/onboarding/onboardingLocalR8Gap50.test.tsx
    - src/features/playback/playbackMiscR6Gap50.test.tsx
    - src/features/settings/AccountsCard.test.tsx
    - src/features/settings/settingsGap50A.test.tsx
    - src/features/settings/settingsR8Gap50.test.tsx
    - src/features/settings/settingsR13Gap50B.test.tsx
    - src/features/settings/settingsCardsR5Gap50.test.tsx
    - src/phase49Critical.test.ts
key-decisions:
  - Kept the isSafeQrLandingUrl re-export in src/app/qam/QuickAccessMenu.tsx and src/app/qam/QamQrLoginPanel.tsx for backward compatibility.
  - Reset authExpiredToastShownRef on both oauth_complete events and successful auth status polling.
  - Combined all Task 1–3 code and test updates into one atomic commit (19c10248) passing the full gitleaks, eslint, typecheck, and 62-file vitest related pre-commit hook.
metrics:
  tasks: 3
  commits: 1
  completed_date: "2026-12-31"
status: complete
actuals:
  tasks: 3
  commits: 1
  plan_head_before: "168ba33952efc9f45d4f1419ac6d1d2661246c68"
  plan_head_after: "19c10248"
---

# Phase 52 Plan 05: Consumer Wiring, Live Auth Events & `AccentThemeMode` Summary

Wired all three OAuth QR entry points (QAM, `AccountsCard`, and `OnboardingWizardModal`) onto the shared `src/shared/components/OAuthQrModal.tsx`, switched QAM `authenticated` state to `boolean | null` with a subtle loading skeleton, added live `oauth_complete` / deduplicated `auth_expired` event listeners, and fixed `AccentThemeMode` enum writes/reads.

## What Was Built

- **[src/app/qam/QuickAccessMenu.tsx](file:///root/Deckify/src/app/qam/QuickAccessMenu.tsx):**
  - Switched `authenticated` from `boolean` (`false`) to `boolean | null` (`null`) (`D-10`).
  - Added `authExpiredToastShownRef` and live `addEventListener` / `removeEventListener` handlers for `oauth_complete` (sets `authenticated = true`, clears `needsReauth`/`qrUrl`/`pendingClientId`, resets dedup ref, refreshes status) and `auth_expired` (sets `authenticated = false` immediately with one deduplicated `"Sessie verlopen — log opnieuw in"` toast) (`D-11`).
  - Replaced fire-and-forget `rpcClient.startOAuth("qr", "add_account")` calls on `__add_account__` and `qam-add-account-btn` with opening the shared `<OAuthQrModal purpose="add_account" ... />` (`D-06`).
  - Preserved the `isSafeQrLandingUrl` re-export.
- **[src/app/qam/QamQrLoginPanel.tsx](file:///root/Deckify/src/app/qam/QamQrLoginPanel.tsx):**
  - Updated `QamAuthAndAlertsProps.authenticated` to `boolean | null` and rendered `data-testid="qam-auth-loading-skeleton"` while `authenticated === null` so the unauthenticated QR prompt never flashes on mount/reload (`D-10`).
- **[src/features/settings/AccountsCard.tsx](file:///root/Deckify/src/features/settings/AccountsCard.tsx):**
  - Removed the local bare `OAuthQrModal` definition, `useQrModalCancel`, and `QRCodeSVG` import.
  - Wired `<OAuthQrModal open purpose="add_account" initialLandingUrl={data.oauthQrUrl} title={t("accounts.addAccount")} showToast={showToast} ... />` from `../../shared/components/OAuthQrModal` (`D-06`).
  - Extracted `AccountsCardHeader` to satisfy ESLint `max-lines-per-function: 80`.
- **[src/features/onboarding/OnboardingWizardModal.tsx](file:///root/Deckify/src/features/onboarding/OnboardingWizardModal.tsx):**
  - Fixed `handleToggleDynamicGlow` to write `"dynamic_album"` / `"spotify_green"` instead of legacy `"dynamic"` / `"spotify"` (`D-12`).
  - Wired `handleLoginClick` to wrap `onStartLogin` with error handling or open `<OAuthQrModal open purpose="login" ... />` (`D-06`).
  - Extracted `useOnboardingActions` to satisfy ESLint `max-lines-per-function: 80`.
- **[src/app/modal/modalTabRenderer.tsx](file:///root/Deckify/src/app/modal/modalTabRenderer.tsx):**
  - Updated `initialDynamicGlow` to defensively map current and legacy values: `settings?.accent_theme === "dynamic_album" || settings?.accent_theme === "dynamic"` (`D-12`).
- **Tests updated (16 test files total):**
  - Added/extended assertions for `AUTH-06`, `AUTH-07`, and `AUTH-08` in `QuickAccessMenu.test.tsx`, `AccountsCard.test.tsx`, `OnboardingWizardModal.test.tsx`, and `onboardingSniperR23.test.tsx`.
  - Updated `qamR12Gap50B.test.tsx` (`makeQamState`) and legacy test assertions across `qamR12Gap50A.test.tsx`, `appR4Gap50.test.tsx`, `tvR16Gap50.test.tsx`, `featuresMiscR3Gap50.test.tsx`, `onboardingLocalR8Gap50.test.tsx`, `playbackMiscR6Gap50.test.tsx`, `settingsGap50A.test.tsx`, `settingsR8Gap50.test.tsx`, `settingsR13Gap50B.test.tsx`, `settingsCardsR5Gap50.test.tsx`, and `phase49Critical.test.ts` to match the shared `OAuthQrModal` (`data-testid="oauth-qr-modal"`), `startOAuth("qr", "login" | "add_account")`, and valid `AccentThemeMode` enum values.

## Commits

- `19c10248`: `feat(52-05): wire shared OAuthQrModal, auth events, and AccentThemeMode` (21 files changed, +279/-111)

## Deviations from Plan

- **[Rule 1 - Quality Gate / Existing Tests]** Updated 11 additional existing test files (plus `qamR12Gap50B.test.tsx`'s `makeQamState` fixture) that asserted on the removed local `accounts-oauth-qr-modal` test IDs, legacy `"spotify"`/`"dynamic"` accent theme values, or old 1-arg `startOAuth("qr")` calls.
- **[Rule 1 - Quality Gate / ESLint]** Extracted `AccountsCardHeader` and `useOnboardingActions` and destructured `s` fields before `useEffect` in `QuickAccessMenu.tsx` to satisfy `max-lines-per-function` (80) and `react-hooks/exhaustive-deps`.
- Combined Tasks 1–3 into one atomic commit (`19c10248`) to avoid running the full 62-file `vitest related` pre-commit hook three times.

## Verification Results

- `pnpm run typecheck` — PASS (0 errors)
- `node ./node_modules/eslint/bin/eslint.js` (via lint-staged on all 21 staged files) — PASS (0 errors, 0 warnings)
- `pnpm run build` — PASS (`dist/` built in 49.7s)
- `pnpm run check:bundle` — PASS (`dist/index.js` is `1791260 bytes` / `1749.28 KB` / `1.708 MB` <= `1.75 MB`)
- `python3 scripts/check_file_size.py` — PASS
- `gitleaks` (pre-commit hook) — PASS (0 leaks)
- `vitest related` (pre-commit hook, 62/62 affected test files) — PASS (**526/526 tests**)

## Self-Check: PASSED

- All modified files exist on disk.
- Commit `19c10248` is an ancestor of `HEAD` on `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits`.
- Zero new npm dependencies, zero known stubs.
