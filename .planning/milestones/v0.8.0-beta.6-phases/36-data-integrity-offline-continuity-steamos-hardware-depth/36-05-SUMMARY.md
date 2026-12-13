---
phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
plan: 05
subsystem: rpc-and-settings-ui
tags: [rpc, chords, backup-ui, cache-quota, offline-outbox, steamos-mode, i18n]

requires:
  - phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
    provides: "Offline outbox (36-01), SettingsV2 + PrefetchCoordinator + StorageService coalescing (36-02), Backup v2 + SHA-256 (36-03), SteamOSModeDetector (36-04)"
provides:
  - "Phase 36 RPCs in main.py (get_cache_usage, clear_all_cache, preview_profile_backup, get_steamos_mode, updated backup source/allow_unverified)"
  - "Coalesced storage/stats flushes on sleep, unload, pause, and track_change + PrefetchCoordinator scheduling"
  - "Desktop Mode chord pausing in ControllerInputWatcher with desktop_chords_opt_in override"
  - "Hard-reserved vs soft-conflict chord collision registry in src/core/chords.ts + ChordBindingsCard warning"
  - "BackupManagerCard two-stage preview, Merge/Overwrite, ~/Downloads toggle, and Import Anyway override"
  - "SettingsTab 250-1024 MB cache-quota slider, live usage, Clear Cache, desktop_chords_opt_in, and Offline Sync Queue"
affects: [36-06, verification, settings-ui]

actuals:
  tasks: 3
  commits: 0

tech-stack:
  added: []
  patterns:
    - "Two-stage backup restore modal with Cancel default focus on checksum/version mismatch and explicit Import Anyway unlock"
    - "Hard-reserved vs soft-conflict chord validation separating critical SteamOS lockouts from non-blocking plugin/OS warnings"

key-files:
  created:
    - src/core/chords.test.ts
  modified:
    - main.py
    - py_modules/core/config.py
    - py_modules/core/settings_rpc.py
    - py_modules/core/subsystems.py
    - py_modules/domains/playback/controls.py
    - py_modules/domains/playback/polling.py
    - py_modules/domains/playback/queue.py
    - py_modules/integrations/steam/input_watch.py
    - tests/test_input_watch.py
    - src/core/chords.ts
    - src/features/settings/ChordBindingsCard.tsx
    - src/features/settings/BackupManagerCard.tsx
    - src/features/settings/SettingsTab.tsx
    - src/i18n/locales/en.ts
    - src/i18n/locales/nl.ts
    - src/i18n/locales/de.ts
    - src/i18n/locales/fr.ts
    - src/i18n/locales/es.ts
    - src/i18n/locales/ja.ts
    - src/i18n/locales/zh-CN.ts
    - src/i18n/locales/ko.ts
    - src/i18n/locales/pt-BR.ts

key-decisions:
  - "Removed early GUIDE_BUTTON_IDS abort during chord recording in ChordBindingsCard.tsx so soft-conflict combos (e.g., STEAM + X, SELECT + START) can be recorded and validated on release, while hard-reserved combos (STEAM, QAM, STEAM+B, STEAM+L1, STEAM+R1) remain blocked by validateChordBinding."
  - "Added Phase 36 i18n keys across all 9 locale files so TranslationDictionary remains strictly typed without fallback gaps."

patterns-established:
  - "Safety-first mismatch override: RestoreBackupConfirmModal focuses Cancel on checksum/version mismatch and requires clicking Import Anyway before Merge/Overwrite actions unlock."

requirements-completed: [DATA-01, DATA-04, DATA-05, PLAT-01, PLAT-02]

coverage:
  - id: D1
    description: "Phase 36 RPCs, coalescing flushes, prefetch scheduling, and Desktop Mode chord gating"
    requirement: "PLAT-01"
    verification:
      - kind: unit
        ref: "tests/test_input_watch.py#test_desktop_mode_pauses_chords_unless_opt_in"
        status: unknown
    human_judgment: true
    rationale: "Subagent shell execution blocked (fork/exec /root/.local/bin/agy: operation not permitted); orchestrator must run unit tests"
  - id: D2
    description: "Hard-reserved vs soft-conflict chord collision registry and ChordBindingsCard warning"
    requirement: "PLAT-02"
    verification:
      - kind: unit
        ref: "src/core/chords.test.ts"
        status: unknown
    human_judgment: true
    rationale: "Subagent shell execution blocked in sandbox; orchestrator must run Vitest"
  - id: D3
    description: "BackupManagerCard preview/Merge/Overwrite/Import-Anyway UI and SettingsTab quota slider + outbox"
    requirement: "DATA-04"
    verification:
      - kind: other
        ref: "pnpm run typecheck; pnpm run lint"
        status: unknown
    human_judgment: true
    rationale: "Subagent shell execution blocked in sandbox; orchestrator must run typecheck and lint"

duration: 15min
completed: 2026-12-07
status: complete
---

# Phase 36 Plan 05: RPC Wiring, Chord Collisions & Settings/Backup UI Summary

**Wired Phase 36 backend RPCs, lifecycle coalescing flushes, prefetch triggers, and Desktop Mode chord gating, and implemented chord collision warnings, two-stage backup preview/override UI, cache-quota slider, and offline outbox management across all 9 locales**

## Performance

- **Duration:** ~15 min
- **Completed:** 2026-12-07
- **Tasks:** 3
- **Files modified:** 23 (1 created, 22 modified)

## Accomplishments
- Registered `get_steamos_mode`, `preview_profile_backup`, `get_cache_usage`, and `clear_all_cache` `@rpc_safe` endpoints in `main.py`, updated backup RPCs for `source` (`backups` / `downloads`) and `allow_unverified`, and wired `StorageService.flush_all_coalesced` + `StatsTracker.flush` into `_on_deck_sleep`, `_unload`, pause, and track change alongside `PrefetchCoordinator` scheduling (`D-05`–`D-13`).
- Updated `ControllerInputWatcher` in `py_modules/integrations/steam/input_watch.py` to pause chord emission in `desktop` mode unless `desktop_chords_opt_in` is enabled, while preserving built-in `hidraw` and external `evdev` controller support in GamepadUI/TV (`D-15`).
- Extended `src/core/chords.ts` with `HARD_RESERVED_CHORDS` rejection (`STEAM`, `QAM`, `STEAM+B`, `STEAM+L1`, `STEAM+R1`) and `SOFT_CONFLICT_SHORTCUTS` non-blocking warnings, added `src/core/chords.test.ts`, and rendered conflict warnings via `useTranslation()` in `ChordBindingsCard.tsx` (`D-15`).
- Upgraded `BackupManagerCard.tsx` with `backups/` vs `~/Downloads` source toggle, `preview_profile_backup` summary/diff modal, `Merge`/`Overwrite` buttons (`flow-children="horizontal"`), and checksum/version mismatch warning with **Cancel** default focus and explicit **Import Anyway** override (`D-09`–`D-12`).
- Updated `SettingsTab.tsx` with the `250–1024 MB` `cache_quota_mb` slider, live usage readout, **Clear Cache** button, `desktop_chords_opt_in` toggle, and **Offline Sync Queue** management card (`D-03`, `D-04`, `D-08`, `D-15`).

## Task Commits

Changes are left unstaged in the working tree because `run_command` failed in this subagent sandbox (`fork/exec /root/.local/bin/agy: operation not permitted`). The orchestrator should run verification tests and commit the changes.

## Files Created/Modified
- `src/core/chords.test.ts` - Unit tests for hard-reserved rejection and soft-conflict warnings.
- `main.py`, `py_modules/core/config.py`, `py_modules/core/settings_rpc.py`, `py_modules/core/subsystems.py` - Phase 36 RPCs, `DEFAULT_SETTINGS` additions, and settings validation.
- `py_modules/domains/playback/controls.py`, `py_modules/domains/playback/polling.py`, `py_modules/domains/playback/queue.py` - Lifecycle coalesced flushes and background `PrefetchCoordinator` triggers.
- `py_modules/integrations/steam/input_watch.py`, `tests/test_input_watch.py` - Desktop Mode chord gating and unit test.
- `src/core/chords.ts`, `src/features/settings/ChordBindingsCard.tsx` - Hard-reserved vs soft-conflict chord validation and warning banner.
- `src/features/settings/BackupManagerCard.tsx`, `src/features/settings/SettingsTab.tsx` - Two-stage backup preview/override modal, cache-quota slider, Desktop Mode chords toggle, and Offline Sync Queue UI.
- `src/i18n/locales/{en,nl,de,fr,es,ja,zh-CN,ko,pt-BR}.ts` - Phase 36 UI strings across all 9 locales.

## Decisions Made
- Removed the early `GUIDE_BUTTON_IDS` abort during chord recording in `ChordBindingsCard.tsx` so soft-conflict combinations (e.g. `STEAM + X`, `SELECT + START`) can be captured and validated on release while hard-reserved combos remain blocked.
- Added all new UI strings to all 9 locale dictionaries so `TranslationDictionary` remains type-safe.

## Deviations from Plan
- Added `cache_quota_mb`, `tv_layout_override`, and `desktop_chords_opt_in` to `DEFAULT_SETTINGS` in `py_modules/core/config.py` and `settings_rpc.py` (Rule 2 - missing critical validation for `set_setting` to accept the new `SettingsV2` keys).
- Added new i18n keys to all 9 `src/i18n/locales/*.ts` files so `useTranslation()` compiles cleanly under TypeScript.

## Issues Encountered
- `run_command` failed with `fork/exec /root/.local/bin/agy: operation not permitted` in this subagent sandbox; tests (`tests/test_input_watch.py`, `src/core/chords.test.ts`, `pnpm run typecheck`, `pnpm run lint`) remain for the orchestrator to execute.

## Next Phase Readiness
- Orchestrator should run:
  - `python3 -m unittest tests/test_input_watch.py tests/unit/test_resilience_phase33.py -q`
  - `pnpm test -- src/core/chords.test.ts`
  - `pnpm run typecheck && pnpm run lint`

---
*Phase: 36-data-integrity-offline-continuity-steamos-hardware-depth*
*Completed: 2026-12-07*
