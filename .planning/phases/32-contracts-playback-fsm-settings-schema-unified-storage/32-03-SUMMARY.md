---
phase: 32-contracts-playback-fsm-settings-schema-unified-storage
plan: 03
subsystem: playback
tags: [fsm, state-machine, librespot, polling, resilience, threading]

requires:
  - phase: 32-contracts-playback-fsm-settings-schema-unified-storage
    provides: PlaybackState, FsmState, DeviceScope, and StatusResponse contracts in py_modules/contracts/playback.py
provides:
  - Thread-safe PlaybackStateMachine in py_modules/domains/playback/fsm.py with 8 states, monotonic seq, and per-boot boot_id
  - Engine-dependent source priority (onevent > web_api > cdp for librespot; cdp > web_api for spotify_client)
  - 1.8s user-intent protection window with unexpired intent merging and early onevent/cdp confirmation
  - Explicit device_scope ("local" vs "remote") and degraded-state recovery (reconnecting, offline, error)
  - Full backend routing through polling.py, resilience.py, controls.py, settings_rpc.py, and main.py
affects: [32-05, 32-06]

actuals:
  tokens: 52560
  tasks: 2
  commits: 2
plan_head_before: d21109f5d735bac1738ecdb0382f06ea6096f677
plan_head_after: 7e1895ef85a773e4016c7df47995e14bd2bb392f

tech-stack:
  added: []
  patterns:
    - "Thread-safe RLock PlaybackStateMachine as backend SSOT registered in AppContext.services['playback_fsm']"
    - "User-intent protection window (1.8s) with unexpired intent merging (e.g. pause + seek)"

key-files:
  created:
    - py_modules/domains/playback/fsm.py
    - tests/unit/test_playback_fsm.py
  modified:
    - main.py
    - py_modules/domains/playback/polling.py
    - py_modules/core/resilience.py
    - py_modules/domains/playback/controls.py
    - py_modules/core/settings_rpc.py

key-decisions:
  - "Excluded user_intent from the 5.0s source_freshness_s priority window so user intents expire strictly after their 1.8s ttl_s"
  - "Merged unexpired target_state and target_position_ms across back-to-back user intents (e.g., pause followed by seek) so neither protection window clobbers the other"
  - "Kept polling.py's {'event': 'stopped'} payload keys intact while feeding fsm.apply_event(...) so legacy plugin_advanced tests remain compatible and get_status merges FSM fields"

patterns-established:
  - "get_playback_fsm(plugin_or_ctx) helper resolves AppContext.services['playback_fsm'] with fallback to _ctx or _playback_fsm"

requirements-completed:
  - STATE-01

coverage:
  - id: D1
    description: "PlaybackStateMachine owns the 8 authoritative states with monotonic seq, boot_id, source priority, 1.8s intent window, and device_scope"
    requirement: "STATE-01"
    verification:
      - kind: unit
        ref: "tests/unit/test_playback_fsm.py"
        status: pass
    human_judgment: false
  - id: D2
    description: "polling.py, resilience.py, controls.py, settings_rpc.py, and main.py route playback events, intents, and status snapshots through PlaybackStateMachine"
    requirement: "STATE-01"
    verification:
      - kind: unit
        ref: "tests/unit/test_playback_fsm.py#TestPlaybackFsmIntegration"
        status: pass
      - kind: unit
        ref: "py -m unittest discover -s tests -p 'test_*.py' (877 tests)"
        status: pass
    human_judgment: false

duration: 10min
completed: 2026-12-03
status: complete
---

# Phase 32 Plan 03: Backend PlaybackStateMachine & Event Routing Summary

**Backend-authoritative `PlaybackStateMachine` (`STATE-01`) with 8 FSM states, monotonic `seq`, per-boot `boot_id`, engine-dependent source priority, 1.8s user-intent protection, and `device_scope` (`local`/`remote`), wired into `resilience.py`, `polling.py`, `controls.py`, `settings_rpc.py`, and `main.py`.**

## Performance

- **Duration:** 10 min
- **Started:** 2026-12-03T19:39:30Z
- **Completed:** 2026-12-03T19:49:14Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments
- Implemented thread-safe `PlaybackStateMachine` in `py_modules/domains/playback/fsm.py` with `VALID_FSM_STATES`, `SOURCE_PRIORITY_LIBRESPOT` (`onevent > web_api > cdp`), `SOURCE_PRIORITY_CLIENT` (`cdp > web_api`), `record_user_intent`, `apply_event`, `snapshot`, and `to_contract`.
- Registered `playback_fsm` in `main.py:_init_app_context` (`AppContext.services["playback_fsm"]`) and routed `LibrespotEventServer.process_payload` (`resilience.py`), `_poll_playback` (`polling.py`), `control_playback` & `seek_playback` (`controls.py`), and `get_status` (`settings_rpc.py`) through it.
- Added 8 deterministic unit and integration tests in `tests/unit/test_playback_fsm.py` and verified all 877 Python tests pass.

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement PlaybackStateMachine in py_modules/domains/playback/fsm.py** - `1568132` (feat)
2. **Task 2: Route polling.py, resilience.py, and playback RPCs through PlaybackStateMachine** - `7e1895e` (feat)

## Files Created/Modified
- `py_modules/domains/playback/fsm.py` - Thread-safe `PlaybackStateMachine`, source priority tables, intent window, `device_scope`, and `get_playback_fsm` helper
- `tests/unit/test_playback_fsm.py` - Unit tests for all 8 FSM states, priority matrices, intent protection, `device_scope`, degraded recovery, and `resilience`/`controls`/`settings_rpc` integration
- `main.py` - Registers `PlaybackStateMachine` in `AppContext.services["playback_fsm"]`
- `py_modules/core/resilience.py` - Feeds normalized `librespot --onevent` events into `PlaybackStateMachine` and enriches `librespot_event` with `seq`, `boot_id`, `state`, `device_scope`
- `py_modules/domains/playback/polling.py` - Feeds Web API and CDP playback snapshots and network errors into `PlaybackStateMachine` with `device_scope`
- `py_modules/domains/playback/controls.py` - Records 1.8s user intents in `control_playback` and `seek_playback`
- `py_modules/core/settings_rpc.py` - Merges authoritative `PlaybackStateMachine` snapshot (`state`, `seq`, `boot_id`, `device_scope`, `error_message`) into `get_status`

## Decisions Made
- Excluded `user_intent` from the 5.0s `source_freshness_s` priority window so user-initiated intents expire strictly after their 1.8s `ttl_s`.
- Merged unexpired `target_state` and `target_position_ms` across back-to-back user intents so `pause` followed immediately by `seek` preserves both protections.
- Preserved `{"event": "stopped"}` payload shape in `polling.py` while still updating `PlaybackStateMachine` so existing `test_plugin_advanced` assertions remain compatible.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Located `control_playback`/`seek_playback` in `controls.py` and `get_status` in `settings_rpc.py`**
- **Found during:** Task 2
- **Issue:** Plan referenced `py_modules/domains/playback/rpc_playback.py`, which was decomposed in Phase 31 into `py_modules/domains/playback/controls.py` and `py_modules/core/settings_rpc.py`.
- **Fix:** Applied the `record_user_intent` hooks in `py_modules/domains/playback/controls.py` and the `snapshot()` merge in `py_modules/core/settings_rpc.py`.
- **Files modified:** `py_modules/domains/playback/controls.py`, `py_modules/core/settings_rpc.py`
- **Verification:** `tests/unit/test_playback_fsm.py` integration tests pass.
- **Committed in:** `7e1895e`

---

**Total deviations:** 1 auto-fixed (Rule 1 - Phase 31 module path alignment)
**Impact on plan:** Necessary to target the active Phase 31 modules; zero scope creep.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Backend `PlaybackStateMachine` (`STATE-01`) is active and ready for frontend mirroring in Plan 32-05 (`usePlaybackStatus` / `usePlaybackClock` + degraded status pill).

## Self-Check: PASSED
- Verified created files exist on disk (`py_modules/domains/playback/fsm.py`, `tests/unit/test_playback_fsm.py`).
- Verified commits `1568132` and `7e1895e` are ancestors of `HEAD`.
- Verified `py -m unittest tests/unit/test_playback_fsm.py -v` (8/8), `py -m unittest discover -s tests/unit -p "test_*.py"` (31/31), and full pre-commit suite (877/877) pass.

---
*Phase: 32-contracts-playback-fsm-settings-schema-unified-storage*
*Completed: 2026-12-03*
