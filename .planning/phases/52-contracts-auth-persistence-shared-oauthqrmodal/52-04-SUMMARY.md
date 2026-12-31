---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
plan: 04
subsystem: auth-ui
tags: [oauth, qr, security, modal, react, vitest]
requires: []
provides:
  - src/shared/utils/oauthUrl.ts
  - src/shared/components/OAuthQrModal.tsx
  - src/shared/components/OAuthQrModal.test.tsx
affects:
  - src/app/qam/QamQrLoginPanel.tsx
tech-stack:
  added: []
  patterns:
    - Forwarding re-export for backward-compatible URL validator extraction
    - Decomposed hook/subcomponent structure inside OAuthQrModal respecting ESLint complexity and line-count limits
key-files:
  created:
    - src/shared/utils/oauthUrl.ts
    - src/shared/components/OAuthQrModal.tsx
    - src/shared/components/OAuthQrModal.test.tsx
  modified:
    - src/app/qam/QamQrLoginPanel.tsx
key-decisions:
  - Kept isSafeQrLandingUrl re-export in src/app/qam/QamQrLoginPanel.tsx so QuickAccessMenu and all existing security tests continue passing untouched (D-06).
  - Scoped background getPendingClientId / fallback polling errors to console.debug to prevent toast spam, while explicit user actions and startOAuth failures always surface inline error + retry + toast (D-08).
metrics:
  tasks: 2
  commits: 1
  completed_date: "2026-12-31"
status: complete
actuals:
  tasks: 2
  commits: 1
---

# Phase 52 Plan 04: Shared `OAuthQrModal` & `isSafeQrLandingUrl` Summary

Extracted `isSafeQrLandingUrl` into `src/shared/utils/oauthUrl.ts` with a backward-compatible forwarding re-export in `src/app/qam/QamQrLoginPanel.tsx`, and implemented the single shared `src/shared/components/OAuthQrModal.tsx` with unit tests ready for Wave 3 wiring (`52-05`).

## What Was Built

- **[src/shared/utils/oauthUrl.ts](file:///root/Deckify/src/shared/utils/oauthUrl.ts):** Shared `isSafeQrLandingUrl(raw: unknown): boolean` validator allowing only `https:`, `http://127.0.0.1`, and `http://localhost` while rejecting backslashes, control characters, embedded credentials, `javascript:`, and `data:`.
- **[src/app/qam/QamQrLoginPanel.tsx](file:///root/Deckify/src/app/qam/QamQrLoginPanel.tsx):** Replaced local `isSafeQrLandingUrl` implementation with `export { isSafeQrLandingUrl } from "../../shared/utils/oauthUrl";`.
- **[src/shared/components/OAuthQrModal.tsx](file:///root/Deckify/src/shared/components/OAuthQrModal.tsx):** Single shared modal supporting:
  - `open`, `purpose` (`"login" | "add_account"`), `initialLandingUrl`, `title`, `onClose`, `onSuccess`, and `showToast` props.
  - Strict `isSafeQrLandingUrl` validation on both `initialLandingUrl` and `rpcClient.startOAuth("qr", purpose)` responses before rendering `<QRCodeSVG>`.
  - Inline error box with Retry button (`data-testid="oauth-qr-retry-btn"`) and error toast on any QR/RPC failure (`D-08`).
  - Inline `pending_client_id` confirmation step (`flow-children="horizontal"`) calling `confirmPendingClientId` / `rejectPendingClientId` with `.catch()` + error toast (`D-07`).
  - Live `oauth_complete` event subscription plus bounded fallback polling (`getAuthStatus` for login, `getProfiles` delta for `add_account`) with short success toast and auto-close (`D-09`).
  - Controller cancel safety (`vgp_oncancel`, `onCancelButton`, Escape fallback, and focus restore).
- **[src/shared/components/OAuthQrModal.test.tsx](file:///root/Deckify/src/shared/components/OAuthQrModal.test.tsx):** 5 unit tests covering unsafe URL rejection, inline `pending_client_id` confirm/reject, `startOAuth` error/retry/toast handling, `oauth_complete` auto-close, and fallback polling auto-close.

## Commits

- `f9ce4736`: `feat(52-04): extract isSafeQrLandingUrl and add shared OAuthQrModal` (includes Task 1 + Task 2 to avoid redundant pre-commit hook runs during parallel wave execution).

## Deviations from Plan

- **[Rule 1 - Quality Gate]** Decomposed `OAuthQrModal.tsx` into cohesive hooks (`useOAuthModalCancel`, `usePendingClientId`, `useOAuthCompletion`, `useQrLandingUrl`) and subcomponents (`QrErrorBox`, `PendingClientIdBox`, `QrModalBody`) to satisfy repository ESLint rules (`max-lines-per-function: 80`, `complexity: 15`, `max-depth: 4`, `max-params: 4`).
- Combined Task 1 and Task 2 into one atomic commit (`f9ce4736`) to reduce `.git/index.lock` contention and duplicate `vitest related` hook runs with parallel Wave 2 executors.

## Verification Results

- `pnpm run typecheck` — PASS
- `node ./node_modules/eslint/bin/eslint.js src/shared/utils/oauthUrl.ts src/app/qam/QamQrLoginPanel.tsx src/shared/components/OAuthQrModal.tsx src/shared/components/OAuthQrModal.test.tsx` — PASS (0 errors, 0 warnings)
- `python3 scripts/check_file_size.py` — PASS
- `pnpm vitest run src/shared/components/OAuthQrModal.test.tsx` — PASS (5/5 tests)
- `pnpm vitest run src/app/qam/qamGap50.test.tsx src/app/qam/qamR3Gap50.test.tsx src/app/qam/qamR12Gap50A.test.tsx src/app/appR7Gap50B.test.tsx src/phase49FrontendMedium.test.ts` — PASS (5/5 files, 41/41 tests)
- Pre-commit hook `vitest related` — PASS (18/18 affected test files, 161/161 tests)

## Self-Check: PASSED

- All created/modified files exist on disk.
- Commit `f9ce4736` is an ancestor of `HEAD`.
- Zero known stubs, zero new npm dependencies.
