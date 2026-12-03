---
status: diagnosed
trigger: "g-26-12-ai-dj-playbackbar-missing: Playback progress bar is visible and updates during AI DJ 'Welcome' / 'Up next' interlude events"
created: 2026-11-26T19:36:59Z
updated: 2026-11-26T19:38:00Z
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
  status: diagnosed
---

## Current Focus
<!-- OVERWRITE on each update - reflects NOW -->

hypothesis: "Playback progress bar is hidden and never updates during AI DJ 'Welcome' / 'Up next' interludes because (1) py_modules/cdp_bridge.py:cdp_get_player_state() does not extract duration_ms or position_ms from PlayerAPI.getState(), and (2) main.py:_poll_playback() hardcodes duration_ms: 0 in interlude_meta and returns early at line 2424 before updating _poll_progress_ms/_poll_duration_ms/_last_event or emitting librespot_event 'playing' with position_ms/duration_ms; all three UI surfaces (NowPlayingTab, QAM in src/index.tsx, DeckifyOverlay) gate progress bar rendering on duration_ms > 0."
test: "Code inspection of cdp_bridge.py, main.py, NowPlayingTab.tsx, src/index.tsx, DeckifyOverlay.tsx, and usePlaybackStatus.ts"
expecting: "Confirmed across all layers"
next_action: "Return root cause diagnosis to caller (goal: find_root_cause_only)"
bug_class: "Bohrbug"
candidate_causes:
  - "code: cdp_get_player_state() omits duration_ms/position_ms extraction and main.py:_poll_playback() interlude branch hardcodes duration_ms: 0 and returns early before emitting playing position/duration"
  - "data: Spotify Web API /me/player returns item: None or currently_playing_type: 'unknown' without track duration during AI DJ interludes, requiring CDP PlayerAPI state"
and_gate: "yes — Web API /me/player often omits item/duration during AI DJ interludes (data), AND cdp_get_player_state() + main.py interlude handler fail to extract/propagate duration_ms and position_ms from CDP PlayerAPI.getState() and return early before updating playback progress state (code)"

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected: Playback progress bar is visible and updates during AI DJ 'Welcome' / 'Up next' interlude events
actual: User reported: "Ohja en geen playbackbar tijdens weclcome next up events"
errors: None reported
reproduction: Test 1 in UAT (Phase 26, during AI DJ Welcome / Up next interlude)
started: Discovered during UAT

## Eliminated
<!-- APPEND only - prevents re-investigating -->

## Evidence
<!-- APPEND only - facts discovered -->

- timestamp: 2026-11-26T19:37:15Z
  checked: py_modules/cdp_bridge.py:530-649 (cdp_get_player_state)
  found: Queries PlayerAPI.getState() via CDP and returns ok, is_playing, context_uri, track_uri, track_name, media_type, is_dj_interlude, image_url, title, subtitle — does NOT extract duration_ms or position_ms (e.g. state.duration, state.item?.duration?.milliseconds, state.positionAsOfTimestamp, state.timestamp).
  implication: Backend receives zero timing/duration data from CDP during AI DJ interludes.

- timestamp: 2026-11-26T19:37:15Z
  checked: main.py:2365-2425 (_poll_playback interlude branch)
  found: When is_dj_interlude_candidate and is_dj_ctx and (is_playing or cdp_dj_speaking), builds interlude_meta with hardcoded "duration_ms": 0 (line 2411), emits track_metadata and track_changed, and returns True early at line 2424. This skips lines 2437-2442 (_poll_progress_ms, _poll_duration_ms) and lines 2536-2545 (self._last_event and decky.emit("librespot_event", {"event": "playing", "position_ms": ..., "duration_ms": ...})).
  implication: get_status() returns duration_ms=0 and position_ms=0 (from stale _last_event), and frontend never receives playing position/duration updates during interludes.

- timestamp: 2026-11-26T19:37:28Z
  checked: src/components/tabs/NowPlayingTab.tsx:698-705, src/index.tsx:1617, src/components/DeckifyOverlay.tsx:438
  found: All three progress bar surfaces gate rendering on duration > 0: NowPlayingTab checks `track?.duration_ms && track.duration_ms > 0`, QAM checks `durationSec > 0`, DeckifyOverlay checks `showProgress && durationMs > 0`.
  implication: Because duration_ms is 0 during AI DJ interludes, the progress bar is completely hidden in NowPlayingTab, QAM, and Overlay.

## Resolution
<!-- OVERWRITE as understanding evolves -->

root_cause: "Two-part code + data gap during AI DJ interludes: (1) py_modules/cdp_bridge.py:cdp_get_player_state() does not extract duration_ms or position_ms from PlayerAPI.getState() (e.g., state.duration / state.item?.duration?.milliseconds and state.positionAsOfTimestamp + elapsed time since state.timestamp); and (2) main.py:_poll_playback() hardcodes 'duration_ms': 0 in interlude_meta (line 2411) and returns True early at line 2424, skipping _poll_progress_ms/_poll_duration_ms updates and skipping the 'playing' librespot_event emission (which updates _last_event.position_ms and _last_event.duration_ms for get_status() and frontend usePlaybackClock). Because all UI progress bars (NowPlayingTab.tsx:698, src/index.tsx:1617, DeckifyOverlay.tsx:438) require duration_ms > 0, the playback bar is completely hidden and never updates during AI DJ Welcome / Up next interludes."
fix: ""
verification: ""
files_changed: []
