---
status: diagnosed
trigger: "Investigate issue: g-26-11-ai-dj-later-interludes — AI DJ interlude displays live DJ X 'Welcome' / 'Up next' / vibe title & subtitle updates reliably, including later interludes after several tracks"
created: 2026-11-26T19:35:12Z
updated: 2026-11-26T19:37:00Z
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
  status: diagnosed
---

## Current Focus
<!-- OVERWRITE on each update - reflects NOW -->

hypothesis: Confirmed — _poll_playback gates CDP PlayerAPI.getState() and _ai_dj_active on Spotify Web API GET /me/player fields that are absent/stale during AI DJ tracks and later interludes, compounded by narrow isDjInterlude/isDjContext/DOM-fallback conditions in cdp_get_player_state and missing ai_dj_state subscription in usePlaybackStatus.ts.
test: Code trace of main.py:_poll_playback, py_modules/cdp_bridge.py:cdp_get_player_state, src/hooks/usePlaybackStatus.ts, and src/components/tabs/NowPlayingTab.tsx
expecting: N/A (diagnosis complete)
next_action: Return ROOT CAUSE FOUND to parent orchestrator

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected: AI DJ playback shows DJ X interlude cover art & live Welcome / Up next / vibe title & subtitle updates reliably for all DJ interludes
actual: User reported: "Ik zie alleeen de dj mode is als de next up moment van de dj is werkt niet altijd voornamelijk die later na paar nummers is"
errors: None reported
reproduction: Test 1 in UAT (Phase 26, after gap-closure plan 26-12)
timeline: Discovered during UAT

## Eliminated
<!-- APPEND only - prevents re-investigating -->

## Evidence
<!-- APPEND only - facts discovered -->

- timestamp: 2026-11-26T19:35:30Z
  checked: main.py lines 2346-2452 (_poll_playback)
  found: |
    1. _poll_playback always queries Spotify Web API GET /me/player first and derives `is_dj_ctx = bool("37i9dQZF1EYkqdzj48dyYq" in ctx_uri or ctx_uri.startswith("spotify:dj:"))` from Web API `data["context"]["uri"]`.
    2. `is_dj_interlude_candidate` (lines 2354-2364) is only True if `item is None` OR (`is_dj_ctx` AND (`currently_playing_type == "unknown"` or `not item.get("id")` or `item_name_norm in ("", "dj", "dj x")`)).
    3. Line 2372 only calls `_cdp_get_player_state()` if `is_dj_interlude_candidate` AND `(is_dj_ctx or currently_playing_type == "unknown")`.
    4. When normal tracks play (or when Web API returns a stale previous `item` or non-empty `item.id`/name during a later interlude), execution falls through to lines 2443-2447 where `self._context_uri = ctx_uri` and `self._ai_dj_active` are unconditionally overwritten from Web API `ctx_uri`. When Web API returns `context: null` or a non-DJ context URI for tracks in an AI DJ vibe, `self._ai_dj_active` flips to False during tracks and only turns True during interludes where CDP is queried — directly matching the user's report ("Ik zie alleeen de dj mode is als de next up moment van de dj is").
    5. Because `self._ai_dj_active` is not preserved and `_cdp_get_player_state()` is gated behind `is_dj_interlude_candidate` + `(is_dj_ctx or currently_playing_type == "unknown")`, later interludes after several tracks are missed whenever Web API returns a stale `item`, a non-DJ `ctx_uri`, or `currently_playing_type != "unknown"`.
  implication: Primary root cause in backend polling/gating logic.

- timestamp: 2026-11-26T19:35:40Z
  checked: py_modules/cdp_bridge.py lines 530-650 (cdp_get_player_state)
  found: |
    1. `isDjContext` (line 547) uses strict `ctxUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq' || ctxUri.startsWith('spotify:dj:')` instead of substring match (unlike main.py).
    2. `isDjInterlude` (lines 550-554) requires `mediaType === 'unknown' || !trackUri || Boolean(itemMeta.is_dj_interlude) || String(ctxMeta.is_context_loading || '') === 'true'`. On later interludes `is_context_loading` is `'false'`, `itemMeta.is_dj_interlude` is not a native Spotify PlayerAPI field, and if `state.item` carries a segment `trackUri` / non-`unknown` `mediaType`, `isDjInterlude` evaluates to `false`.
    3. DOM scraping of `[data-testid="now-playing-widget"]` (lines 594-617) is skipped whenever both `title` and `subtitle` are already non-empty from `ctxMeta` / `state.item?.name` / `upNextText`, preventing live DOM updates when `ctxMeta` holds static strings.
  implication: Secondary contributing cause in CDP state extraction for later interludes.

- timestamp: 2026-11-26T19:35:50Z
  checked: src/hooks/usePlaybackStatus.ts and src/components/tabs/NowPlayingTab.tsx
  found: |
    `usePlaybackStatus.ts` subscribes to `librespot_event`, `track_metadata`, and `playback_speed_changed`, but does NOT subscribe to `ai_dj_state` emitted by `main.py` (lines 2399, 2430). `NowPlayingTab.tsx` reads `status?.ai_dj_active` and `status?.ai_dj_speaking`, so UI updates for DJ mode rely solely on the 1.5s `get_status` poll.
  implication: Contributes to missed/delayed DJ mode indicator updates on short interludes.

## Resolution
<!-- OVERWRITE as understanding evolves -->

root_cause: "AND-gate (code + external Spotify Web API / Client behavior): (1) main.py:_poll_playback unconditionally overwrites _context_uri and _ai_dj_active from Spotify Web API GET /me/player (which frequently omits/changes context.uri during AI DJ tracks and lags behind local client transitions), causing ai_dj_active to drop to False between interludes and only appear during interludes; (2) main.py:_poll_playback gates _cdp_get_player_state() behind is_dj_interlude_candidate and (is_dj_ctx or currently_playing_type == 'unknown'), so later interludes after several tracks never query CDP when Web API returns a stale previous track item, non-empty item.id/name, or non-DJ/null context; (3) cdp_bridge.py:cdp_get_player_state misses later interludes when state.item has a non-empty trackUri/mediaType or static ctxMeta title/subtitle suppresses DOM scraping, and uses strict ctxUri equality; (4) usePlaybackStatus.ts does not subscribe to the backend's ai_dj_state event."
fix:
verification:
files_changed: []
