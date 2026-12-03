---
status: diagnosed
trigger: "Investigate issue: g-27-9-queue-drop-audio-stutter - Dropping a reordered track in QueueTab commits the new queue order without causing an audio stutter on the currently playing track"
created: 2026-11-26T19:58:54Z
updated: 2026-11-26T20:00:00Z
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
  status: diagnosed
---

## Current Focus
<!-- OVERWRITE on each update - reflects NOW -->

hypothesis: "Dropping a reordered track in QueueTab invokes backend reorder_queue_track, which falls back to _mutate_queue_via_uri_slice (PUT /v1/me/player/play with current_track_uri and position_ms) whenever CDP PlayerAPI reorderQueue fails or is unavailable, restarting the active playback stream and causing an audio stutter."
test: "Traced handleReorderQueueTrack -> reorder_queue_track -> cdp_reorder_queue / _mutate_queue_via_uri_slice"
expecting: "Confirmed in code"
next_action: "Return ROOT CAUSE FOUND diagnosis to caller"

```yaml
reasoning_checkpoint:
  hypothesis: "Dropping a reordered track in QueueTab calls reorder_queue_track, which falls back to _mutate_queue_via_uri_slice (PUT me/player/play with current_track_uri and position_ms) whenever cdp_reorder_queue fails (empty uid/target_uid from get_queue, unsupported PlayerAPI.reorderQueue, or context tracks) or spotify_client CDP is not running, restarting playback and causing an audio stutter."
  confirming_evidence:
    - "src/components/DeckifyExpandedModal.tsx:1268-1273: handleReorderQueueTrack calls backendReorderQueueTrack(fromIndex, toIndex, nextTracks)."
    - "py_modules/rpc_playback.py:583-593: reorder_queue_track calls cdp_bridge.cdp_reorder_queue(src_idx, dst_idx, uid, target_uid) and if used_cdp is False falls back to _mutate_queue_via_uri_slice(plugin, token, mutated)."
    - "py_modules/rpc_playback.py:495-536: _mutate_queue_via_uri_slice fetches GET me/player and issues PUT me/player/play with { uris: [current_track_uri, *upcoming_uris], position_ms: current_position_ms }, which restarts playback of the currently playing track."
    - "py_modules/cdp_bridge.py:1481-1525: cdp_reorder_queue does not resolve uid/target_uid from PlayerAPI.getQueue()/getState() (unlike cdp_remove_from_queue updated in 27-09), and get_queue (rpc_playback.py:439) returns uid='' from Spotify Web API; if PlayerAPI.reorderQueue expects {uid} objects, is absent, or fails on context tracks, cdp_reorder_queue returns ok: False and triggers _mutate_queue_via_uri_slice."
  falsification_test: "If cdp_reorder_queue succeeded without calling _mutate_queue_via_uri_slice, PUT me/player/play would never be called and no stream restart / audio stutter would occur."
  fix_rationale: "Resolve queue track uids and reorder via CDP PlayerAPI (or removeFromQueue + addToQueue / PlayerAPI queue manipulation without PUT me/player/play) when possible, and avoid calling PUT me/player/play on the active track unless no non-interrupting path exists."
  blind_spots: "Did not run live against the Spotify Desktop client on SteamOS to observe whether PlayerAPI.reorderQueue exists or rejects numeric indices/context tracks; also noted secondary bug that DeckifyExpandedModal.tsx:1273 passes already-reordered nextTracks to reorder_queue_track which re-applies pop(src_idx)/insert(dst_idx)."
  candidate_causes:
    - "code: reorder_queue_track unconditionally falls back to _mutate_queue_via_uri_slice (PUT me/player/play), and cdp_reorder_queue lacks uid resolution / non-interrupting fallback."
    - "environment/API: Spotify Web API has no queue-reorder endpoint (only PUT me/player/play which restarts the current track) and GET me/player/queue omits internal uids."
  and_gate: "yes — requires both (1) cdp_reorder_queue failing or CDP unavailable (empty uids from get_queue, missing PlayerAPI.reorderQueue, or context tracks) AND (2) reorder_queue_track falling back to _mutate_queue_via_uri_slice which calls PUT me/player/play."
```

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected: Pressing A drops the grabbed track at its new position and commits the new queue order without interrupting or stuttering the currently playing track
actual: User reported: "Yes werkt in que slepen werkt alleen als ik iets neerzet hapert heel de muziek ff | Selecteion is nice heb nog niet gehad dat zomaar een track ging spelen"
errors: None reported
reproduction: Test 1 in UAT (Phase 27, after gap-closure plans 27-09..27-11)
timeline: Discovered during UAT

## Eliminated
<!-- APPEND only - prevents re-investigating -->

## Evidence
<!-- APPEND only - facts discovered -->

- timestamp: 2026-11-26T19:59:10Z
  checked: .planning/phases/27-interactive-queue-studio-controller-playlist-management/27-UAT.md
  found: Similar audio stutter in Test 2 (G-27-7) was caused by remove_queue_track falling back to _mutate_queue_via_uri_slice (PUT me/player/play with current_track_uri + position_ms). Plan 27-09 updated cdp_remove_from_queue and cdp_clear_queue, not cdp_reorder_queue.
  implication: reorder_queue_track likely still hits _mutate_queue_via_uri_slice on drop.

- timestamp: 2026-11-26T19:59:20Z
  checked: src/components/DeckifyExpandedModal.tsx:1268-1287 and src/hooks/useGrabMoveOrder.ts:153-165
  found: commitGrab calls onCommit(startIdx, endIdx, current) where current is already reordered; handleReorderQueueTrack calls backendReorderQueueTrack(fromIndex, toIndex, nextTracks).
  implication: Frontend only makes one RPC call (reorder_queue_track) on drop; any audio stutter comes from backend reorder_queue_track. (Secondary observation: rpc_playback.py:579-581 re-applies pop(src_idx)/insert(dst_idx) on the already-reordered nextTracks.)

- timestamp: 2026-11-26T19:59:25Z
  checked: py_modules/rpc_playback.py:495-596 and py_modules/cdp_bridge.py:1481-1525
  found: reorder_queue_track calls cdp_bridge.cdp_reorder_queue(src_idx, dst_idx, uid, target_uid) if spotify_client is running, and if used_cdp is False falls back to _mutate_queue_via_uri_slice(plugin, token, mutated). _mutate_queue_via_uri_slice executes PUT me/player/play with uris=[current_track_uri, *upcoming_uris] and position_ms=current_position_ms, restarting playback. Meanwhile cdp_reorder_queue receives empty uid/target_uid (because get_queue at rpc_playback.py:439 returns uid="" from Web API) and does not look up uids from PlayerAPI.getQueue()/getState().
  implication: Whenever cdp_reorder_queue fails (or on librespot), PUT me/player/play restarts the currently playing track from a slightly stale position_ms, causing the audible stutter on drop.

## Resolution
<!-- OVERWRITE as understanding evolves -->

root_cause: "reorder_queue_track (py_modules/rpc_playback.py:583-593) falls back to _mutate_queue_via_uri_slice (PUT /v1/me/player/play with current_track_uri and position_ms) whenever cdp_reorder_queue fails (e.g. empty uid/target_uid from Web API get_queue, unsupported PlayerAPI.reorderQueue, or context tracks) or when spotify_client CDP is not running; PUT /v1/me/player/play restarts playback of the currently playing track at a slightly stale position_ms, causing an audible audio stutter on drop. (Additionally, DeckifyExpandedModal.tsx:1273 passes already-reordered nextTracks into reorder_queue_track, which re-applies pop(src_idx)/insert(dst_idx).)"
fix: ""
verification: ""
files_changed: []
