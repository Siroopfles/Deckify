---
status: diagnosed
trigger: "g-26-10-missing-daily-mixes-on-repeat: DiscoveryTab Made For You carousel populates all core mixes (Daylist, Discover Weekly, Release Radar, Daily Mixes, On Repeat)"
created: 2026-11-26T19:33:27Z
updated: 2026-11-26T19:36:00Z
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
  status: diagnosed
---

## Current Focus
<!-- OVERWRITE on each update - reflects NOW -->

hypothesis: Confirmed — Daily Mixes and On Repeat are missing from Made For You when spotify_client is active due to an AND-gate of: (1) Pathfinder home query in cdp_fetch_discovery_mixes failing/returning empty on Spotify 1.2.95.453, (2) cdp_fetch_discovery_mixes's SearchAPI fallback omitting query/types and failing to unwrap searchV2/data.searchV2 responses, and (3) Plan 26-14 (ca3b215) disabling _search_missing_core_mixes when cdp_active is True.
test: Diagnosed via code inspection and comparison with working cdp_search_spotify in py_modules/cdp_bridge.py
expecting: N/A (find_root_cause_only)
next_action: Return ROOT CAUSE FOUND to caller

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected: DiscoveryTab's Made For You carousel populates core mixes (Daylist, Discover Weekly, Release Radar, Daily Mixes, On Repeat) without Blend or editorial clutter
actual: User reported: "Daylist en discover weekly en release radar zie ik de rest niet" (Daily Mixes and On Repeat are missing)
errors: None reported
reproduction: Test 1 in UAT (Phase 26, after gap-closure plans 26-12 and 26-14)
timeline: Discovered during UAT

## Eliminated
<!-- APPEND only - prevents re-investigating -->

- hypothesis: Frontend DiscoveryTab.tsx filters or slices out Daily Mixes / On Repeat from feed.made_for_you
  evidence: DiscoveryTab.tsx lines 414 and 590 map over all of feed.made_for_you without slicing or filtering; _sort_algorithmic_mixes in rpc_library.py slices to [:15] which accommodates all ~10 core mixes.
  timestamp: 2026-11-26T19:34:30Z

## Evidence
<!-- APPEND only - facts discovered -->

- timestamp: 2026-11-26T19:34:00Z
  checked: py_modules/cdp_bridge.py lines 839-888 (cdp_fetch_discovery_mixes)
  found: RecentlyPlayedAPI.getContexts() and RootlistAPI.getContents() only return recently played contexts and followed/saved library playlists (explaining why Daylist, Discover Weekly, and Release Radar appear if followed or recently played, while non-followed Daily Mixes and On Repeat do not).
  implication: Non-followed core mixes depend on Pathfinder(home) or SearchAPI fallback in cdp_fetch_discovery_mixes, or _search_missing_core_mixes in rpc_library.py.

- timestamp: 2026-11-26T19:34:30Z
  checked: py_modules/cdp_bridge.py lines 890-945 vs lines 1176-1230 and 26-UAT.md
  found: cdp_fetch_discovery_mixes queries https://api-partner.spotify.com/pathfinder/v1/query with operationName='home' and hardcoded sha256Hash='3782a4e26466d66eb035e67d0b0245e3d199b885e6a408446c496215a0214536'. In the same UAT run, cdp_fetch_browse_categories (which also uses TokenProvider + Cosmos.post + pathfinder/v1/query with a hardcoded sha256Hash) returned 0 categories (G-26-14). Legacy HomeAPI and GraphQL services do not exist on Spotify 1.2.95.453.
  implication: Pathfinder home query yields 0 mixes (e.g. PersistedQueryNotFound or Cosmos.post failure), leaving missingCore() non-empty and falling through to SearchAPI.

- timestamp: 2026-11-26T19:34:45Z
  checked: py_modules/cdp_bridge.py lines 986-1017 vs working cdp_search_spotify at lines 2267-2363
  found: Working cdp_search_spotify calls searchApi.search({ query: q, searchTerm: q, limit, offset, types: typesStr.split(',') }) and unwraps root = res?.searchV2 || res?.data?.searchV2 || res || {}; rawPlaylists = root?.playlists?.items || []. By contrast, cdp_fetch_discovery_mixes calls searchApi.search({ searchTerm: q, limit: 10 }) (missing query and types) and unwraps res?.playlists?.items || res?.playlists || res?.results?.playlists?.items || res?.items || [] (missing searchV2 / data.searchV2 and item.data unwrapping).
  implication: The SearchAPI fallback inside cdp_fetch_discovery_mixes always extracts 0 playlists on Spotify 1.2.95.453.

- timestamp: 2026-11-26T19:35:00Z
  checked: git show ca3b215 (Plan 26-14) on py_modules/rpc_library.py line 2080
  found: Plan 26-14 changed _fetch_made_for_you_section from `if cdp_active or (not web_mixes and not cached_mixes):` to `if not cdp_active and (not web_mixes and not cached_mixes):`, disabling the Python Web API _search_missing_core_mixes fallback whenever cdp_active is True.
  implication: Because both CDP Pathfinder(home) and CDP SearchAPI fallback return nothing for Daily Mix / On Repeat, and Web API _search_missing_core_mixes is now skipped when cdp_active is True, Daily Mixes and On Repeat are completely missing.

## Resolution
<!-- OVERWRITE as understanding evolves -->

root_cause: "Three compounding defects (AND-gate): (1) cdp_fetch_discovery_mixes's Pathfinder 'home' query (hardcoded sha256Hash via Cosmos.post/TokenProvider) returns no sections on Spotify 1.2.95.453 (same failure mode as G-26-14 browse categories), leaving non-followed Daily Mixes and On Repeat missing after RecentlyPlayedAPI/RootlistAPI; (2) cdp_fetch_discovery_mixes's SearchAPI fallback passes { searchTerm: q, limit: 10 } without query/types and fails to unwrap res.searchV2.playlists.items / res.data.searchV2.playlists.items (unlike working cdp_search_spotify); and (3) Plan 26-14 (ca3b215) disabled _search_missing_core_mixes in rpc_library.py whenever cdp_active is True."
fix:
verification:
files_changed: []
