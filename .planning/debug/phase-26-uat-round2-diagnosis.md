---
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
  status: unknown
---

# Phase 26 UAT Round 2 — Root Cause Diagnosis

**Diagnosed:** 2026-11-26  
**Target Environment:** Steam Machine (`deck@192.168.178.208`, Official Spotify Client `1.2.95.453` on CDP port `9229`, Deckify plugin)  
**UAT File:** [26-UAT.md](file:///C:/Users/djdje/Deckify/.planning/phases/26-unified-cdp-platform-bridge-deep-discovery-2-0/26-UAT.md)

---

## Summary of Live Steam Machine Findings

1. **Spotify `1.2.95.453` `Platform.Registry` (94 services) lacks `HomeAPI`, `SearchAPI`, `BrowseAPI`, `RadioAPI`, and `GraphQL`:**
   - `getService('HomeAPI')`, `getService('SearchAPI')`, `getService('BrowseAPI')`, `getService('RadioAPI')`, and `getService('GraphQL')` all return `null` on the live client.
   - Available services include `PlayerAPI`, `PlaylistAPI`, `RootlistAPI`, `RecentlyPlayedAPI` (`getContexts()` returned 48 items including Release Radar, Discover Weekly, Daylist, DJ), `TokenProvider` (`loadToken()` returns a live client token), `Cosmos`, and `RequestBuilder`.
2. **Live `cdp_fetch_station_radio_uris` works:**
   - `PlaylistAPI.getContents('spotify:station:track:...')` returned 30 valid `spotify:track:` URIs on the Steam Machine. Song Radio failure is a `play_tracks` / device-activation bug, not radio resolution.
3. **Live `GET /v1/me/player/devices` shows `is_active: false` on `SteamMachine` and `PLAYER: null`:**
   - When `SteamMachine` is inactive, `PUT /v1/me/player/play` without `device_id` returns `404`, triggering `auto_transfer_and_play` (`play: True`), which is followed by a `0.5s` sleep and a swallowed `except Exception: pass` in `play_tracks`.

---

## Detailed Root Causes

### G-26-4 — Made For You only shows Daylist and Discover Weekly (missing Release Radar, Daily Mixes, On Repeat)
- **Symptom:** DiscoveryTab Made For You carousel only shows Daylist and Discover Weekly.
- **Root Cause:** `cdp_fetch_discovery_mixes` (`py_modules/cdp_bridge.py:693-898`) queries `HomeAPI`, `GraphQL`, `RootlistAPI`, and `SearchAPI`. On Spotify `1.2.95.453`, `HomeAPI`, `GraphQL`, and `SearchAPI` are all `null` in `Platform.Registry`, so only `RootlistAPI.getContents()` returns playlists (only the 2 mixes followed in the user's library). The Web API fallback `_search_missing_core_mixes` (`py_modules/rpc_library.py:1961-2012`) calls `/v1/search?type=playlist`, which no longer returns personalized algorithmic playlists. Meanwhile `RecentlyPlayedAPI.getContexts()` and `TokenProvider.loadToken()` (for Spotify Pathfinder/GraphQL) are unused.
- **Files:** `py_modules/cdp_bridge.py:693-898`, `py_modules/rpc_library.py:1961-2012`.

### G-26-5 — Daylist description contains raw `<a href="...">` HTML tags
- **Symptom:** Daylist description displays raw HTML anchor tags (`Here’s some <a href="spotify:playlist:...">bass</a>, ...`).
- **Root Cause:** Spotify's `PlaylistAPI.getMetadata` / `RecentlyPlayedAPI` / Web API returns HTML `<a>` tags inside Daylist's `description`. Neither backend (`py_modules/cdp_bridge.py:740,877`, `py_modules/rpc_library.py:259-260,315-316`) nor frontend (`src/components/tabs/PlaylistsTab.tsx:665`, `src/components/tabs/DiscoveryTab.tsx:581`) strips HTML tags from playlist `description` / `subtitle`.
- **Files:** `py_modules/cdp_bridge.py:740,877`, `py_modules/rpc_library.py:259-260,315-316`, `src/components/tabs/PlaylistsTab.tsx:665`, `src/components/tabs/DiscoveryTab.tsx:581`.

### G-26-6 — DJ X interlude shows default image/text, missing "Welcome" / "Up next" / vibe info
- **Symptom:** During AI DJ playback, user sees the DJ X image with default text instead of "Welcome" / "Up next" / vibe details.
- **Root Cause:**
  1. `main.py:_poll_playback` (`lines 2352-2412`) only calls `_cdp_get_player_state()` when Web API `GET /me/player` returns `item is None`.
  2. Live `PlayerAPI.getState()` on `spotify:playlist:37i9dQZF1EYkqdzj48dyYq` returned `item: null` with `context.metadata.is_context_loading: "true"`, and `cdp_get_player_state` (`py_modules/cdp_bridge.py:544-549`) only checks `state.item?.metadata?.title` and `state.item?.metadata?.subtitle`, falling back to hardcoded `'DJ X'` / `'Spotify AI DJ'` (`main.py:2393-2394`) whenever those keys are absent.
- **Files:** `py_modules/cdp_bridge.py:516-577`, `main.py:2352-2439`.

### G-26-7 — Switching to `librespot` shows no DiscoveryTab change and Daylist playback gives `Restriction violated`
- **Symptom:** Switching backend to `librespot` leaves DiscoveryTab unchanged, and attempting to play Daylist fails / shows `Restriction violated`.
- **Root Cause:**
  1. `DiscoveryTab.tsx` (`lines 380-386`) does not re-fetch `get_discovery_feed` when `audio_backend` changes, and `_DISCOVERY_CACHE` (`py_modules/rpc_library.py:2400`) is keyed without `audio_backend`.
  2. After switching to `librespot`, the new `librespot` Connect device is not yet active (`is_active: false`). `play_tracks` (`py_modules/rpc_playback.py:752-803`) calls `PUT /v1/me/player/play` without `device_id`, receives `404`, and calls `auto_transfer_and_play` (`py_modules/rpc_playback.py:43-66`) with `play: True` — attempting to resume the prior restricted cloud context (DJ X / algorithmic playlist) on `librespot` — then sleeps `0.5s` and swallows any retry error (`except Exception: pass` at line 800). Subsequent control/play calls on that context or `context_uri` return `403 Restriction violated`.
- **Files:** `src/components/tabs/DiscoveryTab.tsx:380-386`, `py_modules/rpc_library.py:2400-2426`, `py_modules/rpc_playback.py:43-66,709-806`.

### G-26-8 — Song Radio fails to start due to `play_tracks` / inactive device playback bug
- **Symptom:** Song Radio does not start on `spotify_client`.
- **Root Cause:** Live CDP test confirmed `cdp_fetch_station_radio_uris` (`py_modules/cdp_bridge.py:901-985`) succeeds via `PlaylistAPI.getContents('spotify:station:track:...')` and returns 30 track URIs. However, `start_radio` (`py_modules/rpc_playback.py:1559`) calls `play_tracks(plugin, uris=final_uris)` without `device_id`. When `SteamMachine` has `is_active: false`, `PUT /v1/me/player/play` returns `404`, triggering `auto_transfer_and_play` (`play: True` on previous context) followed by a `0.5s` sleep and a silent `except Exception: pass` (`py_modules/rpc_playback.py:794-802`), which masks the `me/player/play` failure and prevents the radio URIs from playing.
- **Files:** `py_modules/rpc_playback.py:43-66,709-806,1559`.

### G-26-9 — SearchTab optional Browse Categories are missing/empty
- **Symptom:** SearchTab renders the 12 hardcoded Mood tiles, but optional Browse Categories below are empty/missing.
- **Root Cause:** `cdp_fetch_browse_categories` (`py_modules/cdp_bridge.py:988-1063`) queries `getService('BrowseAPI')` and `getService('HomeAPI')`. Neither service exists in Spotify `1.2.95.453` `Platform.Registry` (both return `null`), so `cdp_fetch_browse_categories` always returns `[]`.
- **Files:** `py_modules/cdp_bridge.py:988-1063`, `py_modules/rpc_library.py:2472-2483`.
