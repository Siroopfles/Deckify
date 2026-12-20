---
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
plan: 04
subsystem: contracts-rpc-chords-i18n
tags: [contracts, codegen, rpc, main.py, chords, i18n, eco-01, eco-02, eco-03, eco-04, eco-05, eco-06]
requires:
  - "44-01"
  - "44-02"
  - "44-03"
provides:
  - Phase 44 SettingsV2 fields and DEFAULT_SETTINGS (opt-in defaults for Canvas and HA emitter)
  - 13 typed Phase 44 RPC methods aligned 1:1 across RPC_SPECS, main.Plugin, and src/core/rpcClient.ts
  - Startup Pocket Mode crash-recovery hook in Plugin._main()
  - Unbound pocket_mode controller chord registered end-to-end (backend + frontend + runtime event)
  - Full 9-locale i18n parity for tvMiniHud, canvas, pocketMode, wol, haEmitter, and flatpakInstaller
affects:
  - py_modules/core/config.py
  - py_modules/contracts/settings.py
  - py_modules/contracts/library.py
  - py_modules/contracts/rpc.py
  - main.py
  - src/contracts/types.ts
  - src/contracts/rpc.ts
  - src/contracts/settingsMeta.ts
  - src/contracts/validators.ts
  - src/core/rpcClient.ts
  - src/core/chords.ts
  - src/core/pluginRuntime.tsx
  - src/i18n/locales/*.ts
tech-stack:
  added: []
  patterns:
    - "@rpc_safe handlers with lazy service getters matching Phase 43 VoiceSearchService pattern"
    - "0o600 HA credential persistence via save_ha_secrets (zero logging, boolean-only status flags)"
    - "Custom window event deckify:pocket_mode_toggle for modal-independent chord dispatch"
key-files:
  created: []
  modified:
    - py_modules/core/config.py
    - py_modules/contracts/settings.py
    - py_modules/contracts/library.py
    - py_modules/contracts/rpc.py
    - main.py
    - contracts/library.schema.json
    - contracts/settings.schema.json
    - src/contracts/types.ts
    - src/contracts/rpc.ts
    - src/contracts/settingsMeta.ts
    - src/contracts/validators.ts
    - src/core/rpcClient.ts
    - src/core/chords.ts
    - src/core/chords.test.ts
    - src/core/pluginRuntime.tsx
    - src/chords.test.ts
    - src/features/settings/ChordBindingsCard.test.tsx
    - tests/contract/test_chord_settings.py
    - src/i18n/locales/en.ts
    - src/i18n/locales/nl.ts
    - src/i18n/locales/de.ts
    - src/i18n/locales/fr.ts
    - src/i18n/locales/es.ts
    - src/i18n/locales/ja.ts
    - src/i18n/locales/zh-CN.ts
    - src/i18n/locales/ko.ts
    - src/i18n/locales/pt-BR.ts
decisions:
  - Kept Task 1 and Task 2 combined in commit b12d9b5 due to shared edits in py_modules/core/config.py and generated contracts, verified alongside Task 3 commit dfb5380.
  - Updated existing chord test expectations in src/chords.test.ts, src/features/settings/ChordBindingsCard.test.tsx, and tests/contract/test_chord_settings.py to account for the new pocket_mode action (10 total actions, 31 inline DialogButtons).
metrics:
  completed: "2026-12-14"
  tasks: 3
  files: 27
status: complete
actuals:
  tasks: 3
  commits: 2
plan_head_before: 138980f0e272fed5ee9e80f79b7deaa9a8d90b3e
plan_head_after: dfb5380d28e1bc2c806a593b549b8d0e6e83df66
---

# Phase 44 Plan 04: Contracts, RPC Wiring, Chord & i18n Summary

**Wired all Phase 44 Wave 1 backend modules into SettingsV2, typed RPC contracts, `main.py` handlers with startup Pocket Mode recovery, `rpcClient.ts`, the unbound `pocket_mode` chord, and all 9 i18n locales.**

## Accomplishments

- **Task 1 — SettingsV2, `RPC_SPECS`, codegen, `main.py`, and `rpcClient.ts` (`ECO-01`..`ECO-06`):**
  - Added opt-in defaults to `py_modules/core/config.py:DEFAULT_SETTINGS` and typed fields to `py_modules/contracts/settings.py` (`OverlaySettings`: `tv_mini_hud_mode`, `tv_mini_hud_always_visible`, `canvas_enabled`, `canvas_overlay_enabled`; `FeaturesSettings`: `wol_hosts`, `ha_enabled`, `ha_webhook_url`, `ha_mqtt_host`, `ha_mqtt_port`, `ha_mqtt_topic`, `ha_allow_non_local`, `ha_privacy_redact`).
  - Registered all 13 Phase 44 RPC methods in `py_modules/contracts/rpc.py:RPC_SPECS`, implemented matching `@rpc_safe` handlers in `main.py:Plugin`, and added typed wrappers in `src/core/rpcClient.ts`.
  - Instantiated `PocketModeService`, `HomeAssistantEmitter`, and `FlatpakInstallerService` on `Plugin` and added `restore_if_stale()` crash-recovery call inside `Plugin._main()`.
  - Ensured `save_ha_secrets` never logs credentials and `get_ha_status` returns boolean presence flags only (`has_webhook_token`, `has_mqtt_credentials`).
  - Regenerated contracts with `python3 scripts/codegen.py` (`pnpm run codegen:check` reports 0 drifted files).
- **Task 2 — Unbound `pocket_mode` controller chord (`ECO-03`):**
  - Added `"pocket_mode"` (default `[]` unbound) across `py_modules/core/config.py` (`CHORD_ACTION_IDS`, `DEFAULT_CHORD_BINDINGS`), `py_modules/contracts/library.py` (`ChordBindingsMap`), `src/contracts/types.ts` (`ChordActionId`), `src/core/chords.ts` (`CHORD_ACTIONS`, `DEFAULT_CHORD_BINDINGS`), and `src/core/pluginRuntime.tsx` (`executeChordAction` dispatching `deckify:pocket_mode_toggle`).
  - Added test coverage in `src/core/chords.test.ts` and updated affected chord assertions in `src/chords.test.ts`, `src/features/settings/ChordBindingsCard.test.tsx`, and `tests/contract/test_chord_settings.py`.
- **Task 3 — 9-locale i18n parity (`D-16`):**
  - Added complete `tvMiniHud`, `canvas`, `pocketMode`, `wol`, `haEmitter`, and `flatpakInstaller` namespaces across `en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, and `pt-BR`.

## Commits

- `b12d9b5`: `feat(44-04): wire Phase 44 settings, RPC contracts, main.py, rpcClient, and pocket_mode chord`
- `dfb5380`: `feat(44-04): add Phase 44 i18n keys across all 9 locales`

## Verification Results

- `pnpm run codegen:check` — passed (0 drifted files)
- `python3 -m pytest tests/contract/test_plugin_api.py -x` — 40 passed
- `python3 -m pytest tests/contract/test_chord_settings.py -x` — 8 passed
- `pnpm exec vitest run src/chords.test.ts src/core/chords.test.ts src/features/settings/ChordBindingsCard.test.tsx src/i18n/i18n.test.ts` — 4 test files, 27 passed
- Full pre-commit suite on `dfb5380`: `gitleaks` (no leaks), `eslint` (pass), `tsc --noEmit` (pass), `vitest run` (61/61 files, 638/638 tests passed), `rollup -c` (built `dist` in 42.3s)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated existing chord count/map test assertions for `pocket_mode`**
- **Found during:** Task 2 verification / pre-commit hook
- **Issue:** `src/chords.test.ts`, `src/features/settings/ChordBindingsCard.test.tsx`, and `tests/contract/test_chord_settings.py` asserted the previous 9-action (or 8-action Python) chord registry and button counts (28 inline buttons instead of 31).
- **Fix:** Updated those test expectations to include `pocket_mode: []` and the new row/button counts.
- **Files modified:** `src/chords.test.ts`, `src/features/settings/ChordBindingsCard.test.tsx`, `tests/contract/test_chord_settings.py`
- **Commit:** `b12d9b5`

**2. [Note] Combined Task 1 & Task 2 commit**
- Tasks 1 and 2 both modified `py_modules/core/config.py` and generated contract files (`src/contracts/rpc.ts`, `src/contracts/validators.ts`), so they were committed together in `b12d9b5` while Task 3 was committed separately in `dfb5380`.

## Self-Check: PASSED

- All 27 modified files verified present and committed.
- Commits `b12d9b5` and `dfb5380` verified on branch `gsd/phase-44-tv-immersion-canvas-pocket-mode-ecosystem-integrations`.
- Unrelated modified files (`.planning/ROADMAP.md`, `.planning/STATE.md`, `.planning/state.json`, `settings.json`) left untouched.
