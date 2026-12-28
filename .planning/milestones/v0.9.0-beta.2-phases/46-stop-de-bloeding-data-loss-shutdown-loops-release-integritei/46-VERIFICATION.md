---
phase: 46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei
verified: 2026-12-15T18:23:00Z
status: passed
score: 27/27 must-haves verified
behavior_unverified: 0
overrides_applied: 0
re_verification: false
deferred_notes:
  - "DOM-05 (46-01): save_cleaner_snapshot persists all items before DELETE batches; because storage has no snapshot-update API, a mid-batch partial failure leaves un-deleted items in the snapshot (the RPC response exposes partial=True and removed_count)."
  - "FE-CORE-10 (46-02 / D-06): Broad migration of the 131 invokeOk bypasses is intentionally deferred to Phase 48/49."
  - "46-01: tests/unit/test_features.py requires PYTHONPATH=tests/unit due to a pre-existing bare import (from test_token_refresh import main)."
---

# Phase 46: Stop de Bloeding — Data-Loss, Shutdown, Loops & Release-Integriteit Verification Report

**Phase Goal:** Stop de meest destructieve audit-bevindingen (27 items uit `Deckify Complete Audit Report.md`): destructieve RPC-contractswaps, permanent dataverlies & crashes, oneindige re-render/RPC-loops, lockout-/UX-traps en release-/CI-integriteit.
**Verified:** 2026-12-15T18:23:00Z
**Branch:** `gsd/phase-46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei` (`92d14ae..010772c`)
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths & Requirement Coverage (27/27 Verified)

| # | Req ID | Plan | Truth / Requirement | Status | Evidence |
|---|--------|------|---------------------|--------|----------|
| 1 | `CORE-02` | 46-01 | `factory_reset()` calls `stop_librespot` and wipes `_access_token`, `_refresh_token`, `_token_expires` from RAM | ✓ VERIFIED | `py_modules/core/privacy.py`: `_stop_librespot` = False, `stop_librespot` = True, `plugin._tokens = {}` = False, `_access_token = None` / `_refresh_token = None` / `_token_expires = 0` = True; `test_privacy_reset.py` passes |
| 2 | `RPC-01` | 46-01 | `_get_soundtrack_manager()` preserves existing `_bt_profile_manager` and `_cutscene_detector` singletons | ✓ VERIFIED | `py_modules/rpc/ecosystem_mixin.py:60-67` guards all three managers independently; `test_ecosystem_managers.py` passes |
| 3 | `DOM-05` | 46-01 | `clean_playlist_tracks` rejects missing/invalid/bool/negative positions, dedupes `(uri, position)`, and saves snapshot pre-DELETE | ✓ VERIFIED | `py_modules/domains/library/playlists.py:1259-1315` validates `pos_val`, deduplicates via `seen_keys`, and calls `save_cleaner_snapshot` before first DELETE; `test_playlist_cleaner.py` passes (see Deferred Notes for partial-failure snapshot limitation) |
| 4 | `DOM-06` | 46-01 | `undo_playlist_clean` restores in ascending position order and marks snapshot restored only after POSTs succeed | ✓ VERIFIED | `py_modules/domains/library/playlists.py:1395-1444` sorts ascending and calls `mark_cleaner_snapshot_restored` after the POST loop completes |
| 5 | `DOM-07` | 46-01 | `scan_playlist_issues` sends `market=from_token` and fetches top-level `snapshot_id` | ✓ VERIFIED | `py_modules/domains/library/playlists.py:1036-1075` fetches `playlists/{pid}?fields=snapshot_id` and passes `"market": "from_token"` on both paging calls |
| 6 | `FEAT-03` | 46-01 | All `_poll_updated_at` writers use `monotonic_now()` matching `sleep_timer.py` and `resilience.py` | ✓ VERIFIED | Live scan of `py_modules/**/*.py`: only `resilience.py:363`, `local_player.py:305`, `polling.py:233,285` write `_poll_updated_at`, all using `monotonic_now()` |
| 7 | `FE-CORE-01` | 46-02 | `reorderPlaylistTracks` matches Python 5-arg signature | ✓ VERIFIED | `src/core/rpc/library.ts:106-115` matches `py_modules/rpc/library_mixin.py:reorder_playlist_tracks(playlist_id, range_start, insert_before, snapshot_id="", track_uri="")` |
| 8 | `FE-CORE-02` | 46-02 | `reorderQueueTrack` matches Python 4-arg signature | ✓ VERIFIED | `src/core/rpc/playback.ts:97-103` matches `py_modules/rpc/playback_mixin.py:reorder_queue_track(from_index, to_index, track_uid="", upcoming_tracks=None)` |
| 9 | `FE-CORE-03` | 46-02 | `setSleepTimer` aligns verbatim with `(minutes, shutdownOnFinish, endOfTrack)` | ✓ VERIFIED | `src/core/rpc/playback.ts:175-180` matches `py_modules/rpc/playback_mixin.py:set_sleep_timer(minutes=None, shutdown_on_finish=False, end_of_track=False)` |
| 10 | `FE-CORE-04` | 46-02 | `restoreProfileBackup` names 4th param `allowUnverified = false` (never `dryRun`) | ✓ VERIFIED | `src/core/rpc/settings.ts:170-176` matches `py_modules/rpc/settings_mixin.py:restore_profile_backup(..., allow_unverified=False)` |
| 11 | `FE-CORE-10` | 46-02 | `startRadio` tuple labels aligned; `invokeValidated` redacts `.input` payloads & enforces `DEFAULT_RPC_TIMEOUT_MS`; `withAbortSignal` settled guard | ✓ VERIFIED | `src/core/rpc/playback.ts:124-127` matches Python; `src/core/rpc/base.ts:120-180` has `redactIssues` + `DEFAULT_RPC_TIMEOUT_MS` + post-await `if (settled) return;` guard (`d2d2a15`); `src/core/coalesce.ts:119-156` has `settled` guard and listener cleanup |
| 12 | `FE-FEAT-07` | 46-02 | Backup preview/restore never aliases `dryRun` to `allow_unverified` | ✓ VERIFIED | `src/core/rpc/settings.ts:170-176` passes explicit `allowUnverified` (default `false`); `rpcClient.test.ts` passes |
| 13 | `FE-FEAT-08` | 46-02 | Sleep Timer Power-Off toggle preserves `end_of_track` and never starts a hidden 30m timer | ✓ VERIFIED | `src/features/settings/settingsCards.tsx` uses `pendingSleepShutdownPref` with no hardcoded `: 30` fallback; `SettingsTab.test.tsx` (82/82) passes |
| 14 | `FE-CORE-06` | 46-03 | `createStoreHook` caches `(snapshot, selector, selected)` for referential stability | ✓ VERIFIED | `src/core/stores/storeFactory.ts:81-120` uses `useRef` cache + `areSelectedEqual`; `storeFactory.test.ts` (5/5) passes |
| 15 | `SH-02` | 46-03 | `useTranslation()` memoizes `t`, `formatPlural`, and returned handle by locale | ✓ VERIFIED | `src/i18n/index.ts:330-370` uses module-level `localeCallbacksCache` and `translationHandleCache` `Map`s (preserving compatibility with 17 minimal `vi.mock("react")` test suites); `i18n/index.test.ts` (2/2) passes |
| 16 | `APP-01` | 46-03 | `DeckifyExpandedModal` no longer calls `closeModalRef.current?.()` unconditionally on unmount | ✓ VERIFIED | Regex scan confirms no unconditional `closeModalRef.current?.()` in unmount cleanup; `DeckifyExpandedModal.test.tsx` (37/37) passes |
| 17 | `APP-02` | 46-03 | `loadLikedTracks` reads `likedTracksLengthRef.current` instead of closing over `likedTracksLength` | ✓ VERIFIED | `likedTracksLengthRef` present in `src/app/modal/DeckifyExpandedModal.tsx`; `DeckifyExpandedModal.test.tsx` (37/37) passes |
| 18 | `APP-04` | 46-03 | `QuickAccessMenu` memoizes `QamProfileSwitcher` `onSwitched` via `useCallback` | ✓ VERIFIED | `handleProfileSwitched = useCallback` present and no inline `onSwitched={() =>` remains; `QuickAccessMenu.test.tsx` passes |
| 19 | `TEST-01` | 46-04 | `test_codegen_contracts.py` no longer overwrites `ROOT` before running `--check` | ✓ VERIFIED | `tests/unit/test_codegen_contracts.py:52-74` runs `--check` directly against `ROOT` and calls `codegen.write_all(root=tmp_root)` only inside `tempfile.TemporaryDirectory()` |
| 20 | `OPS-01` | 46-04 | `release.yml` never runs `git checkout -B main origin/main` before packaging or SLSA attestation | ✓ VERIFIED | Byte offset check: `pkg=5643`, `att=7017`, `checkout=7947` (`checkout_after_both=True`) |
| 21 | `OPS-02` | 46-04 | `stryker.config.json` targets `src/shared/utils/playback.ts` | ✓ VERIFIED | `stryker.config.json` contains `src/shared/utils/playback.ts` (not `src/utils/playback.ts`); `py scripts/run_mutation_gates.py --check-config` passed (`min_score=80.0%`) |
| 22 | `OPS-07` | 46-04 | `.gitleaks.toml` removes broad `^tests/` & `^\.planning/` allowlists; `settings.json` untracked (local copy preserved); `.gitignore` hardened | ✓ VERIFIED | `^tests/` and `^\.planning/` absent from `.gitleaks.toml`; `git ls-files -- settings.json` is empty while local `settings.json` exists; `.gitignore` includes `settings.json`, `.env.*`, `*.pem`, `*.key` |
| 23 | `APP-07` | 46-05 | Pocket Mode dual unlock (2s touch-hold w/ `pointerId`+`setPointerCapture` + 2s gamepad `L1+R1` hold + keyboard fallback) with visible hint/progress | ✓ VERIFIED | `src/app/overlay/PocketModeOverlay.tsx` implements `setPointerCapture`/`releasePointerCapture`, `BUMPER_LEFT`+`BUMPER_RIGHT`, `pocket-mode-gamepad-hint`, and progress ring; `PocketModeOverlay.test.tsx` (10/10) passes |
| 24 | `APP-08` | 46-05 | `DeckifyOverlayWrapper` keeps Gamescope `SetComposition(1)` active when `pocketModeActive` is `true` | ✓ VERIFIED | `src/app/overlay/DeckifyOverlayWrapper.tsx:437-442` derives `pocketModeActive` before `useGamescopeNotificationComposition(anyHudVisible)` with `\|\| pocketModeActive`; `DeckifyOverlayWrapper.test.tsx` (10/10) passes |
| 25 | `APP-09` | 46-05 | Pocket Mode resets hold progress on `visibilitychange`, `blur`, `pointercancel`, and tick delta `> 500ms` | ✓ VERIFIED | `src/app/overlay/PocketModeOverlay.tsx:15,103,357-369` implements `SUSPEND_DELTA_THRESHOLD_MS = 500`, `visibilitychange`, `blur`, and `onPointerCancel` with `pointerId` guard |
| 26 | `FE-FEAT-01` | 46-05 | `PlaylistCleanerModal` rejects invalid/missing positions (no `?? 0` fallback) and deduplicates by `${position}:${uri}` | ✓ VERIFIED | `src/features/library/PlaylistCleanerModal.tsx:54-134` defines `parseValidPosition` and `collectSelectedCleanerItems` using `Set<string>` keyed by `${validPos}:${uri}`; `PlaylistCleanerModal.test.tsx` (4/4) passes |
| 27 | `FE-FEAT-06` | 46-05 | `OnboardingWizardModal` sets initial focus, handles `Escape`/`onCancelButton`, and restores focus on unmount | ✓ VERIFIED | `src/features/onboarding/OnboardingWizardModal.tsx` implements `useOnboardingFocusRestore`, `vgp_oncancel`, `Escape` listener, and `onCancelButton={onClose}`; `OnboardingWizardModal.test.tsx` (8/8) passes |

**Score:** 27/27 truths verified (0 present, behavior-unverified)

### Behavioral Spot-Checks

| Check | Command | Result | Status |
|-------|---------|--------|--------|
| Backend Phase 46 pytest suite (5 files) | `$env:PYTHONPATH="tests/unit"; py -m pytest tests/unit/test_privacy_reset.py tests/unit/test_ecosystem_managers.py tests/unit/test_playlist_cleaner.py tests/unit/test_features.py tests/unit/test_codegen_contracts.py -q` | 53 passed, 1 warning in 2.99s | ✓ PASS |
| Frontend Phase 46 Vitest suite (10 files) | `pnpm exec vitest run src/core/rpcClient.test.ts src/features/settings/SettingsTab.test.tsx src/core/stores/storeFactory.test.ts src/i18n/index.test.ts src/app/modal/DeckifyExpandedModal.test.tsx src/app/qam/QuickAccessMenu.test.tsx src/app/overlay/PocketModeOverlay.test.tsx src/app/overlay/DeckifyOverlayWrapper.test.tsx src/features/library/PlaylistCleanerModal.test.tsx src/features/onboarding/OnboardingWizardModal.test.tsx` | 10 passed (10), 193 passed (193) in 4.41s | ✓ PASS |
| Mutation gate config check | `py scripts/run_mutation_gates.py --check-config` | `Mutation gate config check passed (min_score=80.0%).` | ✓ PASS |
| Redacted validation warnings in live test stderr | Observed in Vitest `QuickAccessMenu.test.tsx` and `DeckifyOverlayWrapper.test.tsx` stderr | Warnings emit only `{ path, kind, expected, message }` with zero raw payload / `.input` values | ✓ PASS |
| Working tree cleanliness post-codegen test | `git status --short` | Only pre-existing `.planning/STATE.md`, `.planning/state.json`, and untracked `Deckify Complete Audit Report.md` | ✓ PASS |

### Git History Verified (`92d14ae..HEAD`)

All 5 plan commit groups are present on branch `gsd/phase-46-stop-de-bloeding-data-loss-shutdown-loops-release-integritei`:
- **46-01:** `875d7b2`, `3578f9f`, `29429b3`, `b0d1955`, `42e11e6`
- **46-02:** `780a365`, `59646cd`, `d2d2a15` (post-timeout late-warning guard + pending shutdown pref on End of Track)
- **46-03:** `c30fb19`, `91b42e7`, `010772c`
- **46-04:** `0a676ba`, `6a64f5d`, `9936772`
- **46-05:** `7e5e113`, `a022ff3`, `4d148b0`

### Deferred / Minor Notes (Non-Blocking)

1. **`DOM-05` pre-DELETE snapshot on partial batch failure (46-01):** Because `save_cleaner_snapshot` persists all requested items before executing DELETE batches and `storage` has no snapshot-update API, a mid-batch failure leaves un-deleted items in the snapshot (the RPC response exposes `partial: True` and `removed_count`). Follow-up: add a snapshot-prune/update API in a later phase.
2. **`FE-CORE-10` `invokeOk` bypasses (46-02 / D-06):** Migrating the 131 `invokeOk` bypasses is intentionally deferred to Phase 48/49.
3. **Pre-existing test import quirk (46-01):** `tests/unit/test_features.py` requires `PYTHONPATH=tests/unit` due to a bare `from test_token_refresh import main`.
4. **Live hardware note:** No live Steam Machine deploy/CDP check was run during this verification pass; all 27 requirements are verified by code inspection and automated unit tests.

### Gaps Summary

None. All 27 Phase 46 requirements and must-haves are implemented, wired, and verified against the live codebase and passing test suites.

---

_Verified: 2026-12-15T18:23:00Z_
_Verifier: the agent (gsd-verifier)_
