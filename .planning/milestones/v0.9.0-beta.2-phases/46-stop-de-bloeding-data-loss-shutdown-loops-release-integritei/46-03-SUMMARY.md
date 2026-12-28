---
phase: 46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei
plan: 03
subsystem: frontend-core-lifecycle
tags: [react, hooks, memoization, modal-lifecycle, qam, i18n, vitest]
requires:
  - phase: 46-02
    provides: RPC contract and backend stability fixes from wave 1
provides:
  - Referentially stable derived selector caching in createStoreHook
  - Locale-keyed memoized t, formatPlural, and return handle in useTranslation()
  - Safe DeckifyExpandedModal unmount without unconditional closeModal()
  - Ref-backed likedTracksLength pagination in loadLikedTracks
  - Memoized QamProfileSwitcher onSwitched callback in QuickAccessMenu
affects: [frontend-stores, i18n, expanded-modal, quick-access-menu]
tech-stack:
  added: []
  patterns:
    - "useRef tuple cache (snapshot, selector, selected) + shallow/array equality for useSyncExternalStore selectors"
    - "Module-level locale-keyed callback/handle cache in useTranslation() for zero-extra-hook-import Vitest mock compatibility"
    - "Ref-synchronized mutable length inside pagination useCallback"
key-files:
  created:
    - src/core/stores/storeFactory.test.ts
    - src/i18n/index.test.ts
  modified:
    - src/core/stores/storeFactory.ts
    - src/core/stores/stores.test.ts
    - src/i18n/index.ts
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/app/modal/DeckifyExpandedModal.test.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - src/app/qam/QuickAccessMenu.test.tsx
decisions:
  - "Cached useTranslation() t, formatPlural, and return object in module-level Maps keyed by locale / locale:uiLanguage instead of adding useCallback/useMemo imports, keeping 100% compatibility with 17 existing minimal vi.mock('react') test suites."
  - "In createStoreHook, keyed the fast-path ref cache on (snapshot, selector) and fell back to Object.is / shallow array / shallow plain-object equality so inline derived selectors stay referentially stable without returning stale values across prop-closure changes."
metrics:
  duration: 4m
  completed: 2026-12-15
requirements:
  - FE-CORE-06
  - SH-02
  - APP-01
  - APP-02
  - APP-04
status: complete
actuals:
  tasks: 2
  commits: 2
  plan_head_before: 4d148b01cd2cf0d46f6f77bd9fbeb44652f63338
  plan_head_after: 91b42e7fd967cc043f5da5f03c2288b3f2164672
---

# Phase 46 Plan 03: Render-Loop, Modal Unmount & QAM Stability Summary

**Stabilized store derived selectors, `useTranslation()` handles, modal unmount/pagination lifecycles, and QAM profile-switcher callbacks to stop infinite re-renders, double-close corruption, and clock-tick RPC churn.**

## Tasks Completed

| Task | Name | Commit | Key Files |
| ---- | ---- | ------ | --------- |
| 1 | Memoize `createStoreHook` derived selectors and `useTranslation()` callbacks/return value (`FE-CORE-06`, `SH-02`) | `c30fb19` | `src/core/stores/storeFactory.ts`, `src/core/stores/storeFactory.test.ts`, `src/core/stores/stores.test.ts`, `src/i18n/index.ts`, `src/i18n/index.test.ts` |
| 2 | Fix modal unmount double-close, liked-track pagination ref, and QAM inline `onSwitched` (`APP-01`, `APP-02`, `APP-04`) | `91b42e7` | `src/app/modal/DeckifyExpandedModal.tsx`, `src/app/modal/DeckifyExpandedModal.test.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/app/qam/QuickAccessMenu.test.tsx` |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Compatibility] Replaced `useCallback`/`useMemo` in `useTranslation()` with locale-keyed module caches**
- **Found during:** Task 1 (pre-commit hook ran 36 affected Vitest files)
- **Issue:** 17 existing test suites mock `"react"` minimally (`useState`, `useEffect` only) and threw `No "useCallback" export is defined on the "react" mock` / `No "useMemo" export is defined on the "react" mock`.
- **Fix:** Cached `{ t, formatPlural }` by `locale` and the returned handle by `${locale}:${uiLanguage}` in module-level `Map`s. Because `translate()`/`formatPlural()` look up `LOCALE_DICTIONARIES[locale]` dynamically, behavior is identical to `useCallback`/`useMemo` keyed on `[locale]` while remaining 100% compatible with minimal React mocks.
- **Files modified:** `src/i18n/index.ts`
- **Commit:** `c30fb19`

**2. [Rule 3 - Blocking] Added `useRef` and `useCallback` to `src/core/stores/stores.test.ts` React mock**
- **Found during:** Task 1 (pre-commit hook)
- **Issue:** `src/core/stores/stores.test.ts` mocked only `useSyncExternalStore` from `"react"`, causing `createStoreHook` to fail in that test file.
- **Fix:** Added minimal `useRef` and `useCallback` stubs to the mock in `src/core/stores/stores.test.ts`.
- **Files modified:** `src/core/stores/stores.test.ts`
- **Commit:** `c30fb19`

**3. [Rule 1 - Test Harness] Stabilized `useState` setters in `DeckifyExpandedModal.test.tsx` and added `useMemo`/dep-tracking `useCallback` in `QuickAccessMenu.test.tsx`**
- **Found during:** Task 2 verification
- **Issue:** `DeckifyExpandedModal.test.tsx`'s `useState` mock created a new setter function on every render, masking `useCallback` stability checks.
- **Fix:** Cached setters by hook index in `stateSetters` in `DeckifyExpandedModal.test.tsx`, and added `useMemo` + opt-in dep-tracking `useCallback` in `QuickAccessMenu.test.tsx`.
- **Files modified:** `src/app/modal/DeckifyExpandedModal.test.tsx`, `src/app/qam/QuickAccessMenu.test.tsx`
- **Commit:** `91b42e7`

## Verification Results

- **Targeted Vitest suite (6 files):** `pnpm test -- src/core/stores/storeFactory.test.ts src/core/stores/stores.test.ts src/i18n/index.test.ts src/i18n/i18n.test.ts src/app/modal/DeckifyExpandedModal.test.tsx src/app/qam/QuickAccessMenu.test.tsx` — **6/6 passed, 74/74 tests passed**
- **Pre-commit affected Vitest suites:** Task 1 commit ran **36/36 files (467/467 tests) passed**; Task 2 commit ran **6/6 files (100/100 tests) passed**
- **Typecheck:** `pnpm typecheck` (`tsc --noEmit`) — **0 errors**
- **Lint:** `pnpm lint` (`eslint src/`) — **0 errors** (124 pre-existing warnings)
- **Gitleaks / lint-staged:** passed on both commits

## Self-Check: PASSED

- Created/modified files exist on disk.
- Commits `c30fb19` and `91b42e7` are ancestors of `HEAD`.
- All 5 requirements (`FE-CORE-06`, `SH-02`, `APP-01`, `APP-02`, `APP-04`) verified by automated Vitest tests.
