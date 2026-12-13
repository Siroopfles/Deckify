---
phase: 32-contracts-playback-fsm-settings-schema-unified-storage
plan: 06
subsystem: integration
tags: [app-context, storage-wal, playback-fsm, settings-meta, status-pill, cdp, deprecation]

requires:
  - phase: 32-contracts-playback-fsm-settings-schema-unified-storage
    plan: 03
    provides: PlaybackStateMachine in py_modules/domains/playback/fsm.py
  - phase: 32-contracts-playback-fsm-settings-schema-unified-storage
    plan: 04
    provides: SettingsV2, SETTINGS_META, v1->v2 migration, and DeprecationRegistry
  - phase: 32-contracts-playback-fsm-settings-schema-unified-storage
    plan: 05
    provides: StorageService SQLite WAL in py_modules/core/storage.py
provides:
  - AppContext convenience accessors and main.py startup/shutdown lifecycle for StorageService, PlaybackStateMachine, and DeprecationRegistry
  - seq/boot_id-ordered usePlaybackStatus and 1.8s-aligned usePlaybackClock with silent rollback
  - Non-blocking PlaybackStatusPill for degraded FSM states in QuickAccessMenu and DeckifyExpandedModal
  - SETTINGS_META-driven SettingsTab controls and dev-only deprecation banner
  - Modular Phase 32 CDP verification suite (15-phase32-contracts-fsm.mjs)
affects: [phase-33-resilience, phase-35-frontend]

actuals:
  tokens: 10750
  tasks: 3
  commits: 3
plan_head_before: 932cfde553b965dcf8127b66633b7384cf49783c
plan_head_after: d7b8d139e712dd8bdd44dd7f6af6b583417c5513

tech-stack:
  added: []
  patterns:
    - "Composition-root lifecycle: StorageService.initialize() + migrate_legacy_json() + evict_cache() in _main, PRAGMA wal_checkpoint(TRUNCATE) via _close_storage() in _unload/_uninstall"
    - "seq/boot_id monotonic guard (shouldAcceptSeq) in frontend playback hooks preventing out-of-order rubberbanding"
    - "Non-blocking PlaybackStatusPill (#FFD54F / #FF4444) inside flow-children='horizontal' containers with 160px ellipsis truncation"

key-files:
  created:
    - src/components/common/PlaybackStatusPill.tsx
    - scripts/cdp-tests/15-phase32-contracts-fsm.mjs
  modified:
    - py_modules/core/app_context.py
    - main.py
    - src/contracts/types.ts
    - src/hooks/usePlaybackStatus.ts
    - src/hooks/usePlaybackClock.ts
    - src/app/qam/QuickAccessMenu.tsx
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/features/settings/SettingsTab.tsx
    - scripts/steam-cdp-verify.mjs

key-decisions:
  - "Aligned PlaybackClockController default suppressServerWindowMs to 1800ms (DEFAULT_INTENT_PROTECTION_MS) to match backend PlaybackStateMachine's 1.8s intent protection window."
  - "Extracted _close_storage() helper in main.py so both _unload and _uninstall cleanly checkpoint SQLite WAL and clear AppContext.services['storage']."
  - "Mounted PlaybackStatusPill in QuickAccessMenu and DeckifyExpandedModal header pill bar without any blocking overlay or inert attribute."

patterns-established:
  - "SETTINGS_META SSOT clamping: SettingsTab reads min/max/step/default/options from src/contracts/settingsMeta.ts via getSettingMeta/clampFromMeta."

requirements-completed:
  - CONTRACT-01
  - STATE-01
  - SETTINGS-01
  - STORAGE-01
  - DATA-03
  - ENG-04

coverage:
  - id: D1
    description: "AppContext and main.py wire StorageService (initialize, migrate_legacy_json, periodic evict_cache, _unload wal_checkpoint(TRUNCATE)), PlaybackStateMachine, and DeprecationRegistry"
    requirement: "STORAGE-01"
    verification:
      - kind: unit
        ref: "py -m unittest discover -s tests -p 'test_*.py' (892 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "usePlaybackStatus and usePlaybackClock enforce seq/boot_id ordering and 1.8s intent protection with silent rollback; PlaybackStatusPill renders non-blocking degraded status in QAM and Modal"
    requirement: "STATE-01"
    verification:
      - kind: unit
        ref: "pnpm test (38 files, 487 tests)"
        status: pass
      - kind: other
        ref: "pnpm run lint && pnpm run typecheck && pnpm run build"
        status: pass
    human_judgment: false
  - id: D3
    description: "SettingsTab consumes SETTINGS_META bounds/options and displays dev-only deprecation banner; Phase 32 CDP suite bundled into scripts/steam-cdp-verify.mjs"
    requirement: "SETTINGS-01"
    verification:
      - kind: other
        ref: "pnpm run codegen:check"
        status: pass
      - kind: automated_ui
        ref: "scripts/cdp-tests/15-phase32-contracts-fsm.mjs (live Steam CEF CDP verification pending deploy)"
        status: unknown
    human_judgment: false

duration: 10min
completed: 2026-12-03
status: complete
---

# Phase 32 Plan 06: End-to-End Backend Lifecycle & Frontend UI Wiring Summary

**Wired `StorageService`, `PlaybackStateMachine`, `SettingsV2`, and `DeprecationRegistry` into `AppContext`/`main.py`, enforced `seq`/`boot_id` ordering with a non-blocking `PlaybackStatusPill` in QAM/Modal, bound `SettingsTab` controls to `SETTINGS_META`, and bundled `15-phase32-contracts-fsm.mjs`.**

## Performance

- **Duration:** 10 min
- **Started:** 2026-12-03T20:07:18Z
- **Completed:** 2026-12-03T20:17:25Z
- **Tasks:** 3
- **Files modified:** 11

## Accomplishments
- Added `storage`, `playback_fsm`, and `deprecations` accessors to `AppContext` (`py_modules/core/app_context.py`) and wired `StorageService` startup (`initialize`, `migrate_legacy_json`, `evict_cache`, periodic eviction task) and shutdown (`_close_storage` running `PRAGMA wal_checkpoint(TRUNCATE)` in `_unload` and `_uninstall`) in `main.py`.
- Updated `usePlaybackStatus.ts` and `usePlaybackClock.ts` with `shouldAcceptSeq`, `deriveFsmState`, `DEFAULT_INTENT_PROTECTION_MS` (`1800ms`), `device_scope`, and silent rollback on timeout, and created `src/components/common/PlaybackStatusPill.tsx` mounted in `QuickAccessMenu.tsx` and `src/app/modal/DeckifyExpandedModal.tsx`.
- Bound `SettingsTab.tsx` sliders and audio quality options to `SETTINGS_META`, added the dev-only `#FFD54F` deprecation banner (`get_deprecation_warnings`), and added `scripts/cdp-tests/15-phase32-contracts-fsm.mjs` rebuilt into `scripts/steam-cdp-verify.mjs`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Wire StorageService, PlaybackStateMachine, SettingsV2 migration, and DeprecationRegistry into AppContext and main.py** - `38be535` (feat)
2. **Task 2: Mirror FSM seq/device_scope in playback hooks and add non-blocking PlaybackStatusPill in QAM & Modal** - `420c4de` (feat)
3. **Task 3: Drive SettingsTab controls from SETTINGS_META, add dev deprecation banner, and create CDP verification module** - `d7b8d13` (feat)

## Files Created/Modified
- `py_modules/core/app_context.py` - Added `storage`, `playback_fsm`, and `deprecations` property accessors
- `main.py` - Wired `StorageService`, `DeprecationRegistry`, periodic cache eviction, and `_close_storage()` in `_unload`/`_uninstall`
- `src/contracts/types.ts` - Added `boot_id` and `error_message` optional fields to `StatusResponse`
- `src/hooks/usePlaybackStatus.ts` - Added `shouldAcceptSeq`, `deriveFsmState`, `fsmState`, `deviceScope`, `reason`, and `beginOptimisticIntent`
- `src/hooks/usePlaybackClock.ts` - Exported `DEFAULT_INTENT_PROTECTION_MS = 1800` aligned with backend FSM intent window
- `src/components/common/PlaybackStatusPill.tsx` - Non-blocking compact degraded FSM status pill (`reconnecting`, `offline`, `error`)
- `src/app/qam/QuickAccessMenu.tsx` - Enforced `shouldAcceptSeq` and mounted `PlaybackStatusPill`
- `src/app/modal/DeckifyExpandedModal.tsx` - Mounted `PlaybackStatusPill` in `flow-children="horizontal"` header pill bar
- `src/features/settings/SettingsTab.tsx` - Bound controls to `SETTINGS_META` and added dev-only `get_deprecation_warnings` banner
- `scripts/cdp-tests/15-phase32-contracts-fsm.mjs` - Modular Steam CEF CDP verification suite for Phase 32
- `scripts/steam-cdp-verify.mjs` - Rebuilt CDP bundle including `15-phase32-contracts-fsm.mjs`

## Decisions Made
- Aligned `PlaybackClockController` default `suppressServerWindowMs` to `1800ms` (`DEFAULT_INTENT_PROTECTION_MS`) to match `PlaybackStateMachine`'s 1.8s intent protection window.
- Extracted `_close_storage()` in `main.py` so both `_unload` and `_uninstall` cleanly checkpoint SQLite WAL (`PRAGMA wal_checkpoint(TRUNCATE)`) and clear `AppContext.services["storage"]`.
- Mounted `PlaybackStatusPill` in `QuickAccessMenu` and `DeckifyExpandedModal` header pill bars without any blocking overlay or `inert` attribute.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated `PlaybackStateMachine._audio_backend` directly in `main.py:_main` and added `boot_id`/`error_message` to `StatusResponse` in `src/contracts/types.ts`**
- **Found during:** Task 1 (`main.py` unittest run) and Task 2 (`tsc --noEmit`)
- **Issue:** `PlaybackStateMachine` stores `_audio_backend` as an attribute rather than exposing `set_audio_backend()`, and `src/contracts/types.ts` `StatusResponse` lacked `boot_id` and `error_message` (present in `src/contracts/rpc.ts`).
- **Fix:** Set `self._playback_fsm._audio_backend` with backend validation in `main.py:_main`, and added `boot_id?: string | null` and `error_message?: string | null` to `src/contracts/types.ts`.
- **Files modified:** `main.py`, `src/contracts/types.ts`
- **Verification:** `py -m unittest discover -s tests -p "test_*.py"` (892/892 passed) and `pnpm run typecheck` (0 errors).
- **Committed in:** `38be535` (Task 1) and `420c4de` (Task 2)

---

**Total deviations:** 1 auto-fixed (Rule 1 - interface alignment)
**Impact on plan:** Necessary for runtime and TypeScript correctness; zero scope creep.

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- All Phase 32 pillars (`CONTRACT-01`, `STATE-01`, `SETTINGS-01`, `STORAGE-01`, `DATA-03`, `ENG-04`) are wired end-to-end across Python backend and React frontend, ready for Phase 32 verification and Phase 33.

## Self-Check: PASSED
- Verified created files exist on disk (`src/components/common/PlaybackStatusPill.tsx`, `scripts/cdp-tests/15-phase32-contracts-fsm.mjs`, `scripts/steam-cdp-verify.mjs`).
- Verified commits `38be535`, `420c4de`, and `d7b8d13` are ancestors of `HEAD`.
- Verified `pnpm run codegen:check`, `pnpm run lint`, `pnpm run typecheck`, `pnpm test` (38 files, 487 tests), `pnpm run build`, and `py -m unittest discover -s tests -p "test_*.py"` (892 tests) all pass.

---
*Phase: 32-contracts-playback-fsm-settings-schema-unified-storage*
*Completed: 2026-12-03*
