---
phase: 19-per-game-eq-volume-profiles
verified: 2026-12-03T08:03:02Z
status: human_needed
score: 12/13 must-haves verified
covered_files:
  - .planning/phases/19-per-game-eq-volume-profiles/19-01-PLAN.md
  - .planning/phases/19-per-game-eq-volume-profiles/19-01-SUMMARY.md
  - .planning/phases/19-per-game-eq-volume-profiles/19-02-PLAN.md
  - .planning/phases/19-per-game-eq-volume-profiles/19-02-SUMMARY.md
  - .planning/phases/19-per-game-eq-volume-profiles/19-03-PLAN.md
  - .planning/phases/19-per-game-eq-volume-profiles/19-03-SUMMARY.md
  - .planning/phases/19-per-game-eq-volume-profiles/19-04-PLAN.md
  - .planning/phases/19-per-game-eq-volume-profiles/19-04-SUMMARY.md
  - .planning/phases/19-per-game-eq-volume-profiles/19-05-PLAN.md
  - .planning/phases/19-per-game-eq-volume-profiles/19-05-SUMMARY.md
  - main.py
  - py_modules/common.py
  - py_modules/equalizer.py
  - py_modules/soundtrack.py
  - py_modules/volume.py
  - src/components/DeckifyExpandedModal.tsx
  - src/components/common/EqBandFaders.tsx
  - src/components/common/InteractiveRow.tsx
  - src/components/tabs/GameEqModal.tsx
  - src/components/tabs/SettingsTab.tsx
  - src/components/tabs/SoundtracksTab.tsx
  - src/components/tabs/soundtrackUtils.ts
  - src/index.tsx
  - src/types.ts
covered_digest: "v4:sha256:f4f740e1eec4f9f2e38e8c3e43d3a258155886fbddcee370810388c4d5a8a4ee"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 12/13
  gaps_closed:
    - "Stale verification digest refreshed after Phases 20-30 modified 12 of the 14 Phase 19 covered source files (all Phase 19 truths, artifacts, key links, prohibitions, and regression tests remain green)"
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Verify live PipeWire filter-chain transition and pactl sink-input fade on Steam Deck hardware (non-inferable backstop)"
    reason: insufficient_spec
    expected: "Launching and exiting Steam/Non-Steam games (including rapid game switches and mid-game GameEqModal pw-cli previews) transitions deckify_eq_sink and pactl set-sink-input-volume smoothly with no audible clicks, pops, or steamwebhelper/Chromium UI sound interference (re-confirming prior 19-UAT.md Test 1 pass on current codebase)."
    why_human: "Non-inferable backstop truth (verification: backstop): pipewire, pw-cli, and pactl binaries are SteamOS-only and mocked in Windows unit tests; live Steam Deck audio verification is required."
  - test: "Verify SteamOS GamepadUI Navigation, Layout & Visual Verification (1280x800) on current codebase"
    expected: "SoundtracksTab renders explicit Volume Override and Custom Ducking Level ToggleFields gating dedicated full-width SliderField rows without layout jumping or vertical letter-stacking, compact DialogButtons respect width: 'auto', and trimmed app_name backfill displays cleanly; GameEqModal inherits native ModalRoot surface with zero horizontal scroll, focuses body preset row on open instead of top-right Close, and navigates two 4-item preset rows -> 10-band EqBandFaders -> footer via D-pad with MAINTAIN_X alignment; SettingsTab renders Active Game EQ Override on a dedicated full-width banner row below the Equalizer header; QAM displays GAME VOL / DUCKED pills, live effective_volume, and quick-bind passes verified display_name on exact appid match; two-step Delete Game Profile confirmation works cleanly."
    why_human: "SteamOS GamepadUI CSS (.DialogButton width: 100%, ModalRoot surface), FocusNavController MAINTAIN_X D-pad spatial traversal, live Router.MainRunningApp bridge, and 1280x800 visual layout cannot be exercised in headless Vitest shallow-JSX mocks."
  - test: "Verify crash recovery (active_game_override_snapshot + eq.pid) and Sleep Timer _sleep_locked priority on Steam Deck hardware"
    expected: "Killing/restarting Decky Loader mid-game verifies /proc/{pid}/cmdline for pipewire before terminating eq.pid and restores global EQ (including tearing down deckify_eq_sink when global is flat) and un-ducked baseline on Plugin._main(); exiting a game while a Sleep Timer fade is active restores global EQ and clears snapshot without un-ducking or resuming pre-game playback (re-confirming prior 19-UAT.md Test 3 pass on current codebase)."
    why_human: "Requires real SteamOS /proc/{pid}/cmdline lifecycle, PulseAudio/PipeWire daemon state, and Decky Loader plugin restart behavior."
---

# Phase 19: Per-Game EQ & Volume Profiles Verification Report

**Phase Goal:** Users can assign a custom 10-band PipeWire EQ preset and target volume/ducking level to individual games in `SoundtracksTab` that activate automatically on game launch and cleanly restore the global audio baseline on game exit or crash recovery.
**Verified:** 2026-12-03T08:03:02Z
**Status:** human_needed
**Re-verification:** Yes — re-verification after subsequent milestone phases (Phases 20–30) modified 12 of the 14 covered source files (`main.py`, `py_modules/common.py`, `py_modules/soundtrack.py`, `py_modules/volume.py`, `src/components/DeckifyExpandedModal.tsx`, `src/components/common/EqBandFaders.tsx`, `src/components/common/InteractiveRow.tsx`, `src/components/tabs/GameEqModal.tsx`, `src/components/tabs/SettingsTab.tsx`, `src/components/tabs/SoundtracksTab.tsx`, `src/index.tsx`, `src/types.ts`), invalidating the prior `2026-11-19T18:18:56Z` digest.

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | **SC-1 (ROADMAP):** User can select and bind a per-game 10-band EQ preset and target volume/ducking level to any Steam or Non-Steam game profile in `SoundtracksTab`. | ✓ VERIFIED | `SoundtracksTab.tsx` renders `EQ Preset Override` (`EQ_OVERRIDE_OPTIONS`), conditional `Edit Game EQ` -> `GameEqModal`, explicit `Volume Override` `ToggleField` -> dedicated `SliderField` (`0..100%`), explicit `Custom Ducking Level` `ToggleField` -> dedicated `SliderField` (`0..95%`), and `SoundtrackManager` (`py_modules/soundtrack.py`) persists all fields. Verified by `SoundtracksTab.test.tsx` (27/27) & `test_soundtrack.py` (55/55). |
| 2 | **SC-2 (ROADMAP):** Launching a game with an assigned audio profile automatically applies the ephemeral EQ and volume/ducking override without overwriting the user's persistent global `eq_preset` or baseline volume on disk. | ✓ VERIFIED | `SoundtrackManager._run_launch` (`py_modules/soundtrack.py`) invokes `apply_active_audio_profile()` in atomic order (EQ -> `active_game_override_snapshot` -> clear `_cached_sink_input_id` -> `VolumeFader.apply_game_override`) without mutating `settings["eq_preset"]`/`eq_custom_bands`. `VolumeFader` (`py_modules/volume.py`) computes target locally respecting overrides, ducking, and `_sleep_locked`. Verified by `test_soundtrack.py` (55/55), `test_equalizer.py` (35/35), & `test_volume.py` (72/72). |
| 3 | **SC-3 (ROADMAP):** Exiting the game (or restarting the plugin after an unexpected crash/reboot via `active_game_override_snapshot`) restores the user's global EQ preset and volume baseline while respecting any active Sleep Timer fade-out priority lock (`_sleep_locked`). | ✓ VERIFIED | `SoundtrackManager._run_exit` restores global EQ first (`clear_ephemeral_override`), clears `active_game_override_snapshot`, invalidates `_cached_sink_input_id`, skips `clear_game_override` and playback restore when `_sleep_locked is True`, and preserves `_pre_game_snapshot` across A→B switches. `Plugin._main()` (`main.py`) runs `cleanup_stale_process()` and recovers stale `active_game_override_snapshot`. Verified by `test_soundtrack.py` (55/55), `test_equalizer.py` (35/35), & `test_volume.py` (72/72). |
| 4 | `EqualizerManager` isolates `_ephemeral_preset`/`_ephemeral_bands` and `_preview_active` from global settings, serializes throttled `pw-cli` flushes, preserves active game EQ on `librespot` restart, cleans stale `eq.pid`, and exposes validated `preview_eq_bands`/`clear_eq_preview` RPCs. | ✓ VERIFIED | `py_modules/equalizer.py` + `main.py` (`preview_eq_bands`, `clear_eq_preview`, `start_librespot`). Verified by `test_equalizer.py` (35/35). |
| 5 | `VolumeFader` computes sink-input volume 100% locally via PipeWire with zero `set_volume` calls in `SoundtrackManager`, guards `fade_to` task replacement monotonically, combines ceiling (`0..100`), ducking (`0..95`, min factor `0.05`), and `voice` VAD min-dip; QAM displays live `effective_volume` and `"DUCKED"` / `"GAME VOL"` pills; ducking triggers post-debounce with pending `_exit_task` guard. | ✓ VERIFIED | `py_modules/volume.py`, zero `set_volume` in `py_modules/soundtrack.py`, `main.py`, `src/index.tsx`. Verified by `test_volume.py` (72/72), `test_soundtrack.py` (55/55), and `src/index.test.tsx` (41/41). |
| 6 | Boundary sanitization and idempotency invariants: exact numeric bounds (`0..100`, `0..95`, `-12.0..+12.0` 2-decimal rounding, positive `int` snapshot `app_id`, rejecting `bool`/`NaN`/`±Inf`) and idempotent repeat calls on ephemeral EQ, preview, `set_ducking(False, 'game')`, and `clear_game_override`. | ✓ VERIFIED | `py_modules/common.py`, `py_modules/equalizer.py`, `main.py`, `py_modules/soundtrack.py`, `py_modules/volume.py`. Verified by `test_equalizer.py` (35/35), `test_volume.py` (72/72), and `test_soundtrack.py` (55/55). |
| 7 | `EqBandFaders` shares 10 ISO faders across `SettingsTab` and `GameEqModal` with forwarded `aria-label` on `InteractiveRow`; `GameEqModal` handles seeding, error recovery, and `isRunningGame`-aware `clear_eq_preview` (including async save failure/mid-edit exit safety). | ✓ VERIFIED | `EqBandFaders.tsx`, `InteractiveRow.tsx`, `GameEqModal.tsx`. Verified by `GameEqModal.test.tsx` (13/13) and `SettingsTab.test.tsx` (54/54). |
| 8 | `SoundtracksTab` renders D-11 subtitles, conditional `Edit Game EQ` button, two-step `Delete Game Profile` confirmation, immediate running-game hot-apply (`refresh_active_overrides`), unmount flush (`flushPendingSaves`), empty/loading/error/truncation states, and `DeckifyExpandedModal` wires `runningAppId`/global baselines with modal trigger suppression. | ✓ VERIFIED | `soundtrackUtils.ts`, `SoundtracksTab.tsx`, `DeckifyExpandedModal.tsx`. Verified by `SoundtracksTab.test.tsx` (27/27) and `test_soundtrack.py` (55/55). |
| 9 | `Plugin.get_status()` exposes `active_game_app_id` and `active_game_override` while excluding `active_game_override_snapshot` from `settings`, and `Plugin.set_setting` rejects external writes to `active_game_override_snapshot` and strips `_INTERNAL_SETTING_KEYS` from response & `settings_changed`. | ✓ VERIFIED | `main.py`. Verified by `test_soundtrack.py` (55/55). |
| 10 | **Gap Closure `19-05` + `IN-06` (`SoundtracksTab`):** Renders explicit full-width `ToggleField`s for `Volume Override` (`80` <-> `null`) and `Custom Ducking Level` (disabled when `ducking_override === false`, `fallbackDucking` <-> `null`) gating dedicated-row `SliderField`s only when enabled, removes inline `Clear Volume Override`/`Use Global Ducking` buttons, sets `width: 'auto'` on compact `DialogButton`s, trims and backfills empty `app_name` from `game.name` ignoring whitespace-only names, and preserves `useState` slots `0..6`. | ✓ VERIFIED | `SoundtracksTab.tsx`. Verified by `SoundtracksTab.test.tsx` (27/27) with 0 ESLint errors. |
| 11 | **Gap Closure `19-05` + `IN-06` (`GameEqModal` + `EqBandFaders`):** Inherits native `ModalRoot` surface, constrains container (`width: '100%'`, `maxWidth: 'min(680px, 88vw)'`, `maxHeight: '82vh'`, `overflowY: 'auto'`, `overflowX: 'hidden'`, `boxSizing: 'border-box'`, `padding: 12`), wraps header in `Focusable[flow-children='horizontal']` with `width: 'auto'` on `Close`, splits `Copy from Preset` + `Reset to Flat` (`width: 'auto', minWidth: 0, flex: 1`) into two non-wrapping 4-item `MAINTAIN_X` rows aligned with `EqBandFaders` and footer (`width: 'auto', flex: 1`), and focuses body via `preferredFocus` + `requestAnimationFrame`. | ✓ VERIFIED | `EqBandFaders.tsx`, `GameEqModal.tsx`. Verified by `GameEqModal.test.tsx` (13/13) with 0 ESLint errors. |
| 12 | **Gap Closure `19-05` + `WR-08` + `WR-09` (QAM + `SoundtrackManager` + `SettingsTab`):** QAM `handleQuickBind` (`src/index.tsx:1158-1176`) requires exact `mainAppId === activeGameAppId` before forwarding trimmed `Router.MainRunningApp.display_name` (rejecting `undefined`/missing/empty/`0`/`"0"`/`NaN`), `SoundtrackManager` offloads cold `vdf_parser.get_installed_games()` via `run_in_executor` in `_resolve_app_name_async`, unbound launches (`profile is None`) skip VDF completely, `save_profile_async` & `Plugin.save_game_soundtrack_profile` (with sync fallback) avoid duplicate scans, `apply_active_audio_profile` self-heals legacy `app_name: ""` profiles, and `SettingsTab` renders `Active Game EQ Override` on a dedicated full-width banner row below the Equalizer header. | ✓ VERIFIED | `src/index.tsx:1158-1176`, `main.py`, `py_modules/soundtrack.py`, `SettingsTab.tsx`. Verified by `src/index.test.tsx` (41/41), `tests/test_soundtrack.py` (55/55), and `SettingsTab.test.tsx` (54/54). |
| 13 | **Non-inferable Backstop (`19-01`):** Live PipeWire filter-chain transition and `pactl` sink-input fade execute without audible clicks or `steamwebhelper` interference during concurrent game launch/exit on Steam Deck. | ⚠️ INSUFFICIENT_SPEC (abstained) | Tagged `verification: backstop`. Automated tests in this session run on Windows with mocked `pipewire`/`pw-cli`/`pactl` subprocesses; covered source files changed in Phases 20–30 since `19-UAT.md` (`2026-11-19`). Abstained per Step 3 item 5b (`reason: insufficient_spec`) and routed to Human Verification. |

**Score:** 12/13 must-haves verified (0 failed, 0 behavior-unverified, 1 non-inferable `backstop` abstained with `reason: insufficient_spec`)

### Advisory (New Scope, Unevidenced)

None — all Step 7 debt-marker and stub checks across the 14 covered Phase 19 source files are clean with 0 blockers (`Select-String` returned only legitimate `placeholder` UI text attributes).

### Required Artifacts

| Artifact | Expected | Status | Details |
| --- | --- | --- | --- |
| `py_modules/common.py` | `EQ_PID_FILE`, `active_game_override_snapshot` default & load sanitizer | ✓ VERIFIED | `verify.artifacts` passed |
| `py_modules/equalizer.py` | 3-layer `EqualizerManager`, `_eq_seq` throttle serialization, `/proc` `eq.pid` check | ✓ VERIFIED | `verify.artifacts` passed |
| `py_modules/volume.py` | Unified local `VolumeFader` overrides, `_sleep_locked` guard, `_fade_seq`, `_compute_boost_target`, `has_game_override` | ✓ VERIFIED | `verify.artifacts` passed |
| `py_modules/soundtrack.py` | Extended schema/sanitizer, `_resolve_known_app_name`, `_match_vdf_game_name`, async `_resolve_app_name_async`, `save_profile_async`, unbound VDF skip, sequenced launch/exit, zero `set_volume` | ✓ VERIFIED | `verify.artifacts` passed; zero `set_volume` calls confirmed |
| `main.py` | Boot crash recovery, `_validate_eq_bands`, preview RPCs, `save_game_soundtrack_profile` async offload + sync fallback, post-debounce ducking, filtered settings emits | ✓ VERIFIED | `verify.artifacts` passed |
| `src/types.ts` | Phase 19 TypeScript contracts | ✓ VERIFIED | `verify.artifacts` passed |
| `src/components/tabs/soundtrackUtils.ts` | EQ labels/options, D-11 subtitle formatter, immutable setters, `normalizeProfiles` backfill | ✓ VERIFIED | `verify.artifacts` passed |
| `src/components/common/InteractiveRow.tsx` | Forwards `aria-label` prop to `<Focusable>` | ✓ VERIFIED | `verify.artifacts` passed |
| `src/components/common/EqBandFaders.tsx` | Shared 10-band ISO fader renderer (`flow-children="horizontal"`, `MAINTAIN_X`) | ✓ VERIFIED | `verify.artifacts` passed |
| `src/components/tabs/GameEqModal.tsx` | Native `ModalRoot` surface, `overflowX: "hidden"`, two 4-item `MAINTAIN_X` rows, `useBodyInitialFocus`, `width: "auto"` buttons | ✓ VERIFIED | `verify.artifacts` passed |
| `src/components/tabs/GameEqModal.test.tsx` | Vitest suite for `GameEqModal` | ✓ VERIFIED | `verify.artifacts` passed; 13/13 tests passed |
| `src/components/tabs/SettingsTab.tsx` | `renderEqBandFaders`, dedicated full-width `Active Game EQ Override` banner row + caption, event listener | ✓ VERIFIED | `verify.artifacts` passed |
| `src/components/tabs/SoundtracksTab.tsx` | Explicit Volume/Ducking `ToggleField`s gating dedicated `SliderField`s, `width: "auto"` on compact `DialogButton`s, trimmed `patchProfileAppName` & `backfillProfileAppNames`, `useState` slots `0..6`, unmount flush | ✓ VERIFIED | `verify.artifacts` passed |
| `src/components/DeckifyExpandedModal.tsx` | Passes `runningAppId`, global EQ/ducking props & modal suppression | ✓ VERIFIED | `verify.artifacts` passed |
| `src/index.tsx` | QAM `hasGameOverride` subscription, `GAME VOL` / `DUCKED` volume display, `handleQuickBind` exact `mainAppId === activeGameAppId` guard & `display_name` forwarding | ✓ VERIFIED | `verify.artifacts` passed |

### Key Link Verification

| From | To | Via | Status | Details |
| --- | --- | --- | --- | --- |
| `py_modules/soundtrack.py` | `py_modules/equalizer.py` | `apply_ephemeral_preset` / `clear_ephemeral_override` | ✓ WIRED | `verify.key-links` passed |
| `py_modules/soundtrack.py` | `py_modules/volume.py` | `apply_game_override` / `clear_game_override` + `_cached_sink_input_id = None` | ✓ WIRED | `verify.key-links` passed |
| `py_modules/soundtrack.py` | `py_modules/vdf_parser.py` | `_resolve_app_name_async` (`run_in_executor`) & `_resolve_app_name` -> `vdf_parser.get_installed_games()` | ✓ WIRED | `verify.key-links` passed |
| `main.py` | `py_modules/soundtrack.py` | `save_game_soundtrack_profile` / `delete_game_soundtrack_profile` -> `refresh_active_overrides`; `handle_app_lifetime_event` -> `handle_app_lifecycle` | ✓ WIRED | `verify.key-links` passed |
| `main.py` | `py_modules/equalizer.py` | `_main()` `cleanup_stale_process`, `start_librespot` `has_ephemeral_override`, `preview_eq_bands`/`clear_eq_preview` | ✓ WIRED | `verify.key-links` passed |
| `src/components/tabs/SoundtracksTab.tsx` | `src/components/tabs/soundtrackUtils.ts` | `EQ_OVERRIDE_OPTIONS`, `formatGameProfileSubtitle`, setters | ✓ WIRED | `verify.key-links` passed |
| `src/components/tabs/SoundtracksTab.tsx` | `src/components/tabs/GameEqModal.tsx` | `showModal(<GameEqModal .../>)` + `onPickerOpenChange` + `saveImmediate` | ✓ WIRED | `verify.key-links` passed |
| `src/components/tabs/GameEqModal.tsx` | `src/components/common/EqBandFaders.tsx` | `renderEqBandFaders`, `normalizeEqBands`, `EQ_PRESET_CURVES`, `MAINTAIN_X` alignment | ✓ WIRED | `verify.key-links` passed |
| `src/components/tabs/SettingsTab.tsx` | `src/components/common/EqBandFaders.tsx` | Direct call `renderEqBandFaders(...)` | ✓ WIRED | `verify.key-links` passed |
| `src/components/DeckifyExpandedModal.tsx` | `src/components/tabs/SoundtracksTab.tsx` | `runningAppId`, `globalEqPreset`, `globalEqCustomBands`, `globalDuckingPct`, `onPickerOpenChange` | ✓ WIRED | `verify.key-links` passed |
| `src/index.tsx` | `py_modules/volume.py` | `get_ducking_state` / `ducking_state_changed` -> `hasGameOverride`, `effectiveVolume`, `GAME VOL` | ✓ WIRED | `verify.key-links` passed |
| `src/index.tsx` | `py_modules/soundtrack.py` | `handleQuickBind` extracts `Router.MainRunningApp`, enforces `mainAppId === activeGameAppId`, calls `backendBindCurrentMusicToGame(activeGameAppId, runningAppName)` | ✓ WIRED | Single-line `verify.key-links` regex missed multi-line extraction; manually verified at `src/index.tsx:1158-1176` |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| --- | --- | --- | --- |
| Phase 19 Python suites (`equalizer`, `volume`, `soundtrack`) | `py -3 -m unittest discover -s tests -p "test_equalizer.py"` / `"test_volume.py"` / `"test_soundtrack.py"` | `35 OK` (2.803s), `72 OK` (3.443s), `55 OK` (8.831s) — `162/162` passed | ✓ PASS |
| Targeted Phase 19 Vitest suites | `pnpm test -- --run src/components/tabs/SoundtracksTab.test.tsx src/components/tabs/GameEqModal.test.tsx src/components/tabs/SettingsTab.test.tsx src/index.test.tsx` | `SoundtracksTab.test.tsx`: 27, `GameEqModal.test.tsx`: 13, `SettingsTab.test.tsx`: 54, `src/index.test.tsx`: 41 — `135/135` passed | ✓ PASS |
| Full regression & build suite (orchestrator-verified on current codebase) | `py -3 -m unittest discover -s tests -p "test_*.py"`, `pnpm test -- --run`, `pnpm run typecheck`, `pnpm run lint`, `pnpm run build` | `846` Python OK, `36 files / 475` Vitest passed, `0` typecheck errors, `0` lint errors, Rollup `dist` created in `11.7s` | ✓ PASS |
| ESLint check on Phase 19 UI files | `pnpm exec eslint --max-warnings=0 src/components/tabs/SoundtracksTab.tsx src/components/tabs/GameEqModal.tsx src/components/common/EqBandFaders.tsx` | `0` errors (`10` `no-restricted-syntax` warnings on `<DialogButton>` without `onGamepadFocus` from a later repo lint rule) | ℹ️ INFO |
| Zero `set_volume` in `SoundtrackManager` | `Select-String -Path "py_modules/soundtrack.py" -Pattern "set_volume"` | No matches | ✓ PASS |

### Probe Execution

N/A — No probe scripts (`scripts/*/tests/probe-*.sh`) declared or implied for Phase 19.

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| --- | --- | --- | --- | --- |
| `GAME-01` | 19-01, 19-02, 19-03, 19-04, 19-05 | Bind per-game 10-band PipeWire EQ preset & volume/ducking overrides in `SoundtracksTab`, activate ephemerally on launch, restore global baseline on exit/crash recovery without mutating persistent settings or interrupting `_sleep_locked` | ? NEEDS HUMAN (automated checks green; backstop & SteamOS UI hardware check pending on post-Phase 30 codebase) | Code + `162` Phase 19 Python tests (`846` full suite) + `135` Phase 19-touched Vitest tests (`475` full suite) + `tsc --noEmit` + `eslint` (0 errors) + Rollup build verified; live SteamOS PipeWire hardware audio behavior (`insufficient_spec` backstop) and `1280x800` GamepadUI layout/D-pad verification queued for Steam Deck confirmation. |

Orphaned requirements mapped to Phase 19 in `.planning/REQUIREMENTS.md`: None (only `GAME-01` is mapped to Phase 19).

### Prohibitions Verification

| # | Prohibition | Verification Tier | Status | Evidence |
| --- | --- | --- | --- | --- |
| 1 | MUST NOT overwrite or mutate persistent global `eq_preset` or `eq_custom_bands` on disk when activating, hot-applying, or previewing a per-game EQ override (`19-01`) | `test` | ✓ VERIFIED | Enforced in `py_modules/equalizer.py`; tested in `tests/test_equalizer.py` (`35/35`). |
| 2 | MUST NOT invoke Spotify Web API `PUT /v1/me/player/volume` (`self.plugin.set_volume`) during `SoundtrackManager` game launch or game exit transitions (`19-01`) | `test` | ✓ VERIFIED | Zero `set_volume` occurrences in `py_modules/soundtrack.py`; tested in `tests/test_soundtrack.py` (`55/55`). |
| 3 | MUST NOT allow `VolumeFader` game exit teardown, crash recovery, or live override updates to un-duck or restore pre-game playback while `VolumeFader._sleep_locked` is `True` (`19-01`) | `test` | ✓ VERIFIED | Enforced in `py_modules/volume.py`, `py_modules/soundtrack.py`, `main.py`; tested in `tests/test_volume.py` (`72/72`) & `tests/test_soundtrack.py` (`55/55`). |
| 4 | MUST NOT expose `active_game_override_snapshot` in `get_status().settings` or allow untrusted `set_setting('active_game_override_snapshot', ...)` mutations (`19-02`) | `test` | ✓ VERIFIED | Enforced in `main.py`; tested in `tests/test_soundtrack.py` (`55/55`). |
| 5 | MUST NOT mutate or overwrite persistent global `eq_preset` or `eq_custom_bands` when previewing or saving curves inside `GameEqModal` (`19-03`) | `test` | ✓ VERIFIED | Enforced in `GameEqModal.tsx` & `SoundtracksTab.tsx`; tested in `GameEqModal.test.tsx` (`13/13`) & `SoundtracksTab.test.tsx` (`27/27`). |

### Anti-Patterns Found

Debt markers (`TBD`/`FIXME`/`XXX`/`TODO`/`HACK`/`PLACEHOLDER`) and stub scan: 0 found across all 14 Phase 19 covered source files.

### Human Verification Required

### 1. Live PipeWire Filter-Chain & Sink-Input Hardware Audio (Abstained `backstop` — `reason: insufficient_spec`)

**Test:** Launch a Steam or Non-Steam game on Steam Deck with a configured EQ preset (including `Custom` 10-band curve) and `Volume Override` / `Ducking Attenuation Override`; perform rapid game switches (Game A → Game B within 3s) and live `GameEqModal` slider previews mid-game, then exit the game.
**Expected:** `deckify_eq_sink` (`pipewire -c`), `pw-cli set-param`, and `pactl set-sink-input-volume` transitions execute cleanly without audible clicks, audio corking, or `steamwebhelper`/`Chromium` UI sound muting (re-confirming prior `19-UAT.md` Test 1 pass on the current codebase).
**Why human / insufficient_spec:** Tagged `verification: backstop` (`19-01-PLAN.md`). Host PipeWire/PulseAudio binaries do not exist in the Windows test environment and are mocked in all unit tests; real SteamOS audio hardware behavior requires direct Steam Deck verification.

### 2. SteamOS GamepadUI Navigation, Layout & Visual Verification (`1280x800`)

**Test:** Open `DeckifyExpandedModal` → `Soundtracks` tab on Steam Deck. Expand a Steam game and a Non-Steam shortcut; toggle `Volume Override` and `Custom Ducking Level` ON/OFF and drag both dedicated sliders; select `EQ Preset Override: Custom`, open `Edit Game EQ`, verify modal open focus/surface/scroll and navigate Preset Row 1 -> Preset Row 2 (`Reset to Flat`) -> 10-band faders -> `Discard Changes`/`Save Game EQ` via D-pad; inspect `SettingsTab` (`Active Game EQ Override` banner row) and QAM (`GAME VOL` / `DUCKED` pills, live volume slider, and quick-bind title propagation); test two-step `Delete Game Profile`.
**Expected:** `SoundtracksTab` `ToggleField`s gate dedicated full-width `SliderField` rows with zero layout jumps or vertical letter-stacking, all compact `DialogButton`s fit at `width: "auto"`, and trimmed `app_name` backfill populates clean game names; `GameEqModal` inherits native `ModalRoot` chrome with zero horizontal scroll, focuses body preset row on open instead of top-right `Close`, and D-pad Down preserves horizontal column alignment (`MAINTAIN_X`); `SettingsTab` renders `Active Game EQ Override: {Resolved Game Name} ({Preset})` on its own full-width row below the Equalizer header; QAM displays `GAME VOL` / `DUCKED`, live `effective_volume`, and binds accurate titles via `Router.MainRunningApp`.
**Why human:** SteamOS `.DialogButton` CSS defaults, `ModalRoot` dialog styling, `FocusNavController` spatial D-pad traversal, live `Router.MainRunningApp` bridge, and `1280x800` visual layout cannot be verified via headless Vitest JSX mocks.

### 3. Mid-Game Crash Recovery & Sleep Timer `_sleep_locked` Priority on Hardware

**Test:** (a) While a game with active EQ & volume overrides is running, restart the Decky Loader plugin (`systemctl restart plugin_loader` or reload plugin) and observe audio baseline restoration on startup; (b) Start a Sleep Timer fade-out while a game is running, then exit the game before/during the fade.
**Expected:** (a) Orphan `pipewire -c` (`eq.pid`, verified via `/proc/{pid}/cmdline`) is cleaned up, `active_game_override_snapshot` clears, global `eq_preset` (including `flat` teardown) and un-ducked volume restore automatically unless the same game is still running; (b) Game exit restores global EQ and clears snapshot while `_sleep_locked` keeps volume faded/muted and does not resume pre-game playback (re-confirming prior `19-UAT.md` Test 3 pass on the current codebase).
**Why human:** Requires live OS process/cmdline cleanup (`eq.pid`), Decky plugin reload timing, and real Sleep Timer + PipeWire state interaction.

### Gaps Summary

No automated gaps or blockers remain against Phase 19 (`19-01`..`19-05`) must-haves or `GAME-01`:
- All 12 automated must-haves, 5 prohibitions, 15 artifacts, and 12 key links are verified on the current post-Phase 30 codebase (`162/162` Phase 19 Python tests, `135/135` Phase 19-touched Vitest tests, `846` full Python suite, `475` full Vitest suite, `tsc --noEmit`, `pnpm run lint`, and `pnpm run build` all green).
- Overall status is **`human_needed`** because the non-inferable `backstop` truth in `19-01-PLAN.md` requires live Steam Deck PipeWire/PulseAudio hardware verification (`reason: insufficient_spec`), and `1280x800` GamepadUI visual & D-pad spatial navigation and SteamOS `/proc/{pid}/cmdline` crash-recovery confirmation have not been re-run on the current codebase since `19-UAT.md` (`2026-11-19`).

---

_Verified: 2026-12-03T08:03:02Z_
_Verifier: the agent (gsd-verifier)_
