---
status: diagnosed
trigger: "g-27-10-queue-remove-hang-stutter: Removing a single track from QueueTab causes the app / audio playback to hang/stutter briefly"
created: 2026-11-26T20:00:04Z
updated: 2026-11-26T20:03:00Z
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
  status: diagnosed
---

## Current Focus
<!-- OVERWRITE on each update - reflects NOW -->

hypothesis: "remove_queue_track (and clear_queue on context playback) falls back to _mutate_queue_via_uri_slice, which issues PUT /v1/me/player/play with {uris: [current_track_uri, *upcoming_uris], position_ms}, restarting the currently playing track from position_ms and causing the audio/playback stutter and brief hang."
test: "Traced remove_queue_track, cdp_remove_from_queue, clear_queue, and _mutate_queue_via_uri_slice in py_modules/rpc_playback.py and py_modules/cdp_bridge.py"
expecting: "Confirmed in source code"
next_action: "Return ROOT CAUSE FOUND to caller"

```yaml
reasoning_checkpoint:
  hypothesis: "remove_queue_track falls back to _mutate_queue_via_uri_slice (PUT me/player/play with current_track_uri + position_ms) whenever cdp_bridge.is_spotify_client_running(plugin) is False or cdp_remove_from_queue fails on context tracks (futureTracks/future) because PlayerAPI.removeFromQueue only mutates user-added nextTracks; PUT me/player/play restarts the active track and playback pipeline, causing the brief hang/audio stutter."
  confirming_evidence:
    - "py_modules/rpc_playback.py:631-639: remove_queue_track calls _mutate_queue_via_uri_slice(plugin, token, mutated) whenever used_cdp is False."
    - "py_modules/cdp_bridge.py:1385-1431: cdp_remove_from_queue collects both nextTracks and futureTracks/future, calls playerApi.removeFromQueue([item]), and returns ok: False ('removeFromQueue did not shrink next_tracks') when afterUpcoming.length >= beforeUpcoming.length — which always happens for context tracks in futureTracks/future because PlayerAPI.removeFromQueue only removes from nextTracks."
    - "py_modules/rpc_playback.py:495-539: _mutate_queue_via_uri_slice calls GET me/player and then PUT me/player/play with {uris: [current_track_uri, *upcoming_uris], position_ms: current_position_ms}, restarting the active track."
    - "py_modules/rpc_playback.py:666-673: clear_queue also invokes _mutate_queue_via_uri_slice(plugin, token, []) whenever has_context is True or used_cdp is False."
  falsification_test: "If remove_queue_track did not call PUT me/player/play (e.g., when removing a user-added nextTracks item via CDP where cdp_remove_from_queue succeeds), no playback restart or audio stutter occurs."
  fix_rationale: "Avoiding PUT me/player/play on the active track (e.g., handling context-track suppression/removal without restarting the current track, or deferring context replacement until track transition / using non-restarting queue mutation) eliminates the playback restart and stutter."
  blind_spots: "Did not run live on Steam Deck hardware; also note QueueTab.tsx:305 unmounts the focused ✕ InteractiveRow immediately on click without explicitly shifting focus to an adjacent row."
  candidate_causes:
    - "code: py_modules/rpc_playback.py:remove_queue_track / _mutate_queue_via_uri_slice restarting playback via PUT me/player/play"
    - "environment: Audio backend (librespot vs spotify_client) and Spotify PlayerAPI limitation where removeFromQueue only affects nextTracks, not context futureTracks"
  and_gate: "yes — requires both (1) cdp_remove_from_queue failing or being unavailable (librespot backend, or context track in futureTracks/future) AND (2) remove_queue_track falling back to _mutate_queue_via_uri_slice (PUT me/player/play with position_ms) which restarts the currently playing track."
```

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected: Activating the inline ✕ button on an upcoming track (or Y -> "Remove from Queue") removes only that single track instance without hanging the app or stuttering playback
actual: User reported: "Remove queue laat ook heel de app even hangen haperen maar ja als queue weg is is die weg das goed"
errors: None reported
reproduction: Test 2 in UAT (Phase 27, after gap-closure plan 27-09)
started: Discovered during UAT

## Eliminated
<!-- APPEND only - prevents re-investigating -->

## Evidence
<!-- APPEND only - facts discovered -->

- timestamp: 2026-11-26T20:01:00Z
  checked: .planning/phases/27-interactive-queue-studio-controller-playlist-management/27-UAT.md (lines 15-26, 248-317)
  found: Both Test 1 (G-27-9, dropping reordered track) and Test 2 (G-27-10, removing/clearing queue) exhibit a brief hang/audio stutter after 27-09.
  implication: Both queue-mutation paths share the same underlying fallback mechanism (_mutate_queue_via_uri_slice).

- timestamp: 2026-11-26T20:01:30Z
  checked: py_modules/rpc_playback.py (lines 495-681)
  found: remove_queue_track (lines 599-643) calls cdp_bridge.cdp_remove_from_queue only when cdp_bridge.is_spotify_client_running(plugin) is True, and falls back to _mutate_queue_via_uri_slice(plugin, token, mutated) whenever used_cdp is False. _mutate_queue_via_uri_slice (lines 495-547) executes GET me/player followed by PUT me/player/play with {uris: [current_track_uri, *upcoming_uris], position_ms: current_position_ms} (and PUT me/player/pause if paused). clear_queue (lines 645-681) also calls _mutate_queue_via_uri_slice(plugin, token, []) whenever has_context is True or used_cdp is False.
  implication: Whenever the fallback runs, Spotify replaces the active playback context and restarts the currently playing track from position_ms, causing an audible stutter and brief hang.

- timestamp: 2026-11-26T20:02:00Z
  checked: py_modules/cdp_bridge.py (lines 1364-1436)
  found: cdp_remove_from_queue collects both nextTracks and futureTracks/future in beforeUpcoming, calls playerApi.removeFromQueue([item]), and checks afterUpcoming.length >= beforeUpcoming.length. Spotify PlayerAPI.removeFromQueue only removes user-added nextTracks, not context tracks in futureTracks/future, so removing a context track leaves afterUpcoming.length unchanged and returns ok: False ('removeFromQueue did not shrink next_tracks'). Also, get_queue (rpc_playback.py:417-449) fetches from Web API me/player/queue which never provides uid.
  implication: On spotify_client, removing any context track from QueueTab fails CDP verification and triggers the _mutate_queue_via_uri_slice fallback; on librespot/other backends, is_spotify_client_running is False so it always triggers _mutate_queue_via_uri_slice.

- timestamp: 2026-11-26T20:02:30Z
  checked: src/components/DeckifyExpandedModal.tsx (lines 1289-1327) and src/components/tabs/QueueTab.tsx (lines 291-311)
  found: handleRemoveQueueTrack optimistically calls setQueueTracks(remaining) before awaiting backendRemoveQueueTrack(index, track.uri || "", track.uid || "", prevTracks). On QueueTab, the inline ✕ button is an InteractiveRow inside the track row that unmounts immediately when setQueueTracks(remaining) runs.
  implication: Frontend optimistic update does not block on the backend, but the backend PUT me/player/play call restarts the audio stream and triggers playback state churn; unmounting the focused ✕ button also drops focus on that row.

## Resolution
<!-- OVERWRITE as understanding evolves -->

root_cause: "remove_queue_track (and clear_queue when a playback context is active) falls back to _mutate_queue_via_uri_slice (py_modules/rpc_playback.py:495-547), which issues GET me/player + PUT me/player/play with {uris: [current_track_uri, *upcoming_uris], position_ms: current_position_ms}, restarting the currently playing track and audio pipeline and causing the brief hang/stutter. This fallback triggers on all non-spotify_client backends (e.g., librespot) AND on spotify_client whenever a context track (in futureTracks/future) is removed, because Spotify's PlayerAPI.removeFromQueue only removes user-added nextTracks and cdp_remove_from_queue (py_modules/cdp_bridge.py:1364-1436) returns ok: False when total upcoming length does not shrink."
fix:
verification:
files_changed: []
