---
phase: 33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening
plan: 06
subsystem: ui
tags: [resilience, spotify-connect, coalescing, settings-meta, audio-sink, vitest]
requires:
  - phase: 33-03
    provides: "Spotify Web API rate-limit discipline, circuit breaker, and device_scope/device_name FSM state"
  - phase: 33-04
    provides: "PipeWire sink-loss auto-pause, audio_sink_event emission, and normalisation_gain_type"
  - phase: 33-05
    provides: "createTrailingCoalescer and createStepAccumulator utilities in src/core/coalesce.ts"
provides:
  - "PlaybackStatusPill circuit-breaker 'Reconnecting…' (#FFD54F) and passive 'Playing on {deviceName}' indicator"
  - "Coalesced volume (220ms) and next/prev (150ms) controls, 'Switch to Deck' CTA, and user-only error toasts in QuickAccessMenu and NowPlayingTab"
  - "SettingsTab controls for auto_pause_on_sink_loss and normalisation_gain_type bound to SETTINGS_META with error revert"
  - "Deduplicated audio_sink_event toast listener in src/core/pluginRuntime.tsx and src/index.tsx"
affects: [phase-34, qam, now-playing, settings-ui, connect-handoff]
tech-stack:
  added: []
  patterns:
    - "Passive Spotify Connect handoff: remote Play/Pause/Seek + explicit 'Switch to Deck' CTA"
    - "User-initiated-only error toasts; background 429/breaker states surface solely via PlaybackStatusPill"
key-files:
  created: []
  modified:
    - src/components/common/PlaybackStatusPill.tsx
    - src/components/common/PlaybackStatusPill.test.tsx
    - src/contracts/types.ts
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - src/features/playback/NowPlayingTab.tsx
    - src/components/tabs/NowPlayingTab.test.tsx
    - tests/test_connect_hub.py
    - src/features/settings/SettingsTab.tsx
    - src/components/tabs/SettingsTab.test.tsx
    - src/core/pluginRuntime.tsx
    - src/index.tsx
decisions:
  - "Used PlaybackStateMachine.apply_event('web_api', ..., is_local_device=False) in tests/test_connect_hub.py to verify passive remote device_scope and device_name tracking."
  - "Extended StatusResponse and EngineSettings in src/contracts/types.ts with device_name, normalisation_gain_type, and auto_pause_on_sink_loss while keeping generated DevicesResult strict."
  - "Reused SettingsTab's showToast prop in updateSetting for failed set_setting revert feedback instead of importing toaster directly, preserving existing Vitest @decky/api mocks."
metrics:
  duration: 12min
  completed: "2026-12-06"
  status: complete
  commits: 3
  plan_head_before: 44d501114cb6c35f0cdf652512cd813843290ccf
  plan_head_after: 23d389764317000a0dbd19cefffd3940b5e4dabb
actuals:
  tokens: 10730
  tasks: 3
  commits: 3
requirements-completed: [RESIL-01, RESIL-03, AUDIO-03, PLAT-05]
---

# Phase 33 Plan 06: Frontend Resilience & Connect Handoff Integration Summary

**Circuit-breaker `Reconnecting…` pill, passive `Playing on {deviceName}` Connect handoff with `"Switch to Deck"` CTA, coalesced QAM/modal controls, `SETTINGS_META`-bound audio guardrails, and deduplicated `audio_sink_event` notifications**

## Performance

- **Duration:** 12 min
- **Completed:** 2026-12-06
- **Tasks:** 3
- **Files modified:** 12

## Accomplishments
- Updated `PlaybackStatusPill.tsx` and `PlaybackStatusPill.test.tsx` to render `"Reconnecting…"` (`#FFD54F`) during circuit-breaker / Retry-After states and passive `"Playing on {deviceName}"` indicators (`maxWidth: 160`, `textOverflow: "ellipsis"`, `flow-children="horizontal"`).
- Wired `createTrailingCoalescer(220)` for volume stepping and `createStepAccumulator(150)` for next/previous track taps in `QuickAccessMenu.tsx` and `DeckifyExpandedModal.tsx`, added passive remote Connect banners with an explicit `"Switch to Deck"` CTA in `QuickAccessMenu.tsx` and `NowPlayingTab.tsx`, restricted `toaster.toast` errors to explicit user-initiated `{ ok: false }` actions, and extended `tests/test_connect_hub.py`.
- Added `auto_pause_on_sink_loss` (`ToggleField`) and `normalisation_gain_type` (`DropdownItem`) bound to `SETTINGS_META` in `SettingsTab.tsx` with automatic state revert + error toast on failed `set_setting` calls, and registered a deduplicated `"audio_sink_event"` toast listener in `src/core/pluginRuntime.tsx` and `src/index.tsx`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Update PlaybackStatusPill for circuit-breaker 'Reconnecting…' and passive 'Playing on {device_name}' indicator** - `d3bb91f` (feat)
2. **Task 2: Wire coalesced volume/next/prev, 'Switch to Deck' CTA, and user-only error toasts in QuickAccessMenu and NowPlayingTab** - `baaa6ec` (feat)
3. **Task 3: Wire SettingsTab audio guardrails (SETTINGS_META) and audio_sink_event toast listener in pluginRuntime.tsx** - `23d3897` (feat)

## Files Created/Modified
- `src/components/common/PlaybackStatusPill.tsx` - Degraded `"Reconnecting…"` and passive remote `"Playing on {deviceName}"` pill rendering
- `src/components/common/PlaybackStatusPill.test.tsx` - Unit tests for degraded, remote Connect, and `flow-children="horizontal"` rendering
- `src/contracts/types.ts` - Added `device_name`, `normalisation_gain_type`, and `auto_pause_on_sink_loss` optional fields
- `src/app/modal/DeckifyExpandedModal.tsx` - Coalesced next/prev/volume handlers, `"Switch to Deck"` handler, and user-only error toasts
- `src/app/qam/QuickAccessMenu.tsx` - Coalesced volume/track controls, passive remote Connect banner + `"Switch to Deck"` CTA, user-only error toasts
- `src/features/playback/NowPlayingTab.tsx` - Passive remote Connect banner + `"Switch to Deck"` CTA
- `src/components/tabs/NowPlayingTab.test.tsx` - Added `@decky/api` mock for `usePlaybackStatus` import
- `tests/test_connect_hub.py` - Verified passive remote `device_scope` handling and explicit `transfer_playback`
- `src/features/settings/SettingsTab.tsx` - Added `normalisation_gain_type` `DropdownItem`, `auto_pause_on_sink_loss` `ToggleField`, and `updateSetting` failure revert
- `src/components/tabs/SettingsTab.test.tsx` - Added `DropdownItem` mock and `auto_pause_on_sink_loss` assertion
- `src/core/pluginRuntime.tsx` - Added deduplicated `handleAudioSinkEvent` toast handler
- `src/index.tsx` - Subscribed/unsubscribed `"audio_sink_event"` listener on plugin mount/dismount

## Decisions Made
- Used `PlaybackStateMachine.apply_event("web_api", ..., is_local_device=False)` in `tests/test_connect_hub.py` to match the FSM API.
- Added `device_name`, `normalisation_gain_type`, and `auto_pause_on_sink_loss` to `src/contracts/types.ts` without altering codegen-managed `src/contracts/rpc.ts` / `DevicesResult`.
- Used `SettingsTab`'s `showToast` prop inside `updateSetting` for failed `set_setting` revert feedback so existing `@decky/api` test mocks remain compatible.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed FSM method name in `tests/test_connect_hub.py` and TS contract types**
- **Found during:** Task 2
- **Issue:** Partial resume draft called nonexistent `fsm.apply_poll(...)` and referenced `StatusResponse.device_name` / `DevicesResult.local_device_name` without typing.
- **Fix:** Updated test to call `fsm.apply_event("web_api", ...)`, added `device_name` to `StatusResponse` in `src/contracts/types.ts`, safely narrowed `local_device_name` reads, and mocked `@decky/api` in `NowPlayingTab.test.tsx`.
- **Files modified:** `tests/test_connect_hub.py`, `src/contracts/types.ts`, `src/app/modal/DeckifyExpandedModal.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/components/tabs/NowPlayingTab.test.tsx`
- **Commit:** `baaa6ec`

**2. [Rule 3 - Blocking] Updated `SettingsTab.test.tsx` mock and toggle list assertion**
- **Found during:** Task 3
- **Issue:** `SettingsTab.test.tsx` lacked a `DropdownItem` mock on `@decky/ui` and asserted the exact 4-item toggle label list in the Docked Audio-Switching card.
- **Fix:** Added `DropdownItem` to `@decky/ui` mock and updated the toggle list expectation to include `"Auto-Pause on Audio Disconnect"` with an `auto_pause_on_sink_loss` assertion.
- **Files modified:** `src/components/tabs/SettingsTab.test.tsx`
- **Commit:** `23d3897`

## Verification

- `py scripts/codegen.py --check` — passed (0 drifted files)
- `py -m unittest discover -s tests -p "test_*.py"` — 925 tests passed (`OK`)
- `pnpm run lint` — passed (0 errors)
- `pnpm run typecheck` — passed (`tsc --noEmit` exit 0)
- `pnpm test` — 40/40 test files passed (507/507 tests)
- `pnpm run build` — Rollup bundle `dist/` built cleanly

## Self-Check: PASSED

- All 12 modified files verified on disk.
- Commits `d3bb91f`, `baaa6ec`, and `23d3897` verified in `HEAD` ancestry.
