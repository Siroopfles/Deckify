---
status: diagnosed
trigger: "g-26-14-browse-categories-missing: SearchTab renders live Browse Categories below the 12 Mood tiles when spotify_client is running"
created: 2026-11-26T19:39:19Z
updated: 2026-11-26T19:45:00Z
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
  status: diagnosed
---

## Current Focus
<!-- OVERWRITE on each update - reflects NOW -->

hypothesis: "cdp_fetch_browse_categories in py_modules/cdp_bridge.py silently returns [] on live Spotify 1.2.95.453 because the TokenProvider/Cosmos/fetch Pathfinder browseAll block fails or returns an unparsed shape (Cosmos response wrapper, missing client-token / stale sha256Hash, unparsed cardRepresentation) with silent catch(e){} and non-existent BrowseAPI/HomeAPI fallbacks"
test: "Static trace of SearchTab.tsx -> main.py -> rpc_library.py -> cdp_bridge.py -> tests/test_cdp_bridge.py + cross-reference with 26-UAT.md Test 1 & Test 2"
expecting: "Confirm exact failure points and rule out frontend wiring/rendering bugs"
next_action: "Return ROOT CAUSE FOUND to caller"

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected: SearchTab renders live Browse Categories below the 12 Mood tiles when spotify_client is running
actual: User reported: "Ik zie alleen de browse live catogories nog niet :("
errors: None reported
reproduction: Test 2 in UAT (Phase 26, after gap-closure plan 26-12)
timeline: Discovered during UAT

## Eliminated
<!-- APPEND only - prevents re-investigating -->

- hypothesis: "SearchTab.tsx fails to call get_search_browse_categories or BrowseCategoriesSection fails to render non-empty categories"
  evidence: "SearchTab.tsx:53-55 binds callable('get_search_browse_categories'), lines 1011-1028 call it on idle when !travelModeEnabled, lines 1082-1092 pass browseCategories to BrowseCategoriesSection, and SearchTab.test.tsx:564-593 verifies rendering when categories are non-empty. The section only returns null when categories.length === 0."
  timestamp: 2026-11-26T19:42:00Z

- hypothesis: "main.py or rpc_library.py is missing the get_search_browse_categories RPC wiring"
  evidence: "main.py:1549-1550 exposes Plugin.get_search_browse_categories delegating to rpc_library.get_search_browse_categories(self). rpc_library.py:2491-2502 checks is_spotify_client_running(plugin) and calls cdp_fetch_browse_categories via _exec."
  timestamp: 2026-11-26T19:42:00Z

## Evidence
<!-- APPEND only - facts discovered -->

- timestamp: 2026-11-26T19:40:00Z
  checked: "26-UAT.md Test 1 & Test 2"
  found: "In Test 1, only Daylist/Discover Weekly/Release Radar appeared (from RecentlyPlayedAPI/RootlistAPI), while Daily Mix/On Repeat (from Pathfinder 'home' query) were missing. In Test 2, SearchTab search & Load More worked via CDP, but Browse Categories (from Pathfinder 'browseAll' query) were missing."
  implication: "Both Pathfinder queries added in 26-12 (TokenProvider.loadToken + Cosmos.post / fetch to api-partner.spotify.com/pathfinder/v1/query) are failing silently on live Spotify 1.2.95.453."

- timestamp: 2026-11-26T19:41:00Z
  checked: "py_modules/cdp_bridge.py:1149-1282 (cdp_fetch_browse_categories)"
  found: "1) If Cosmos.post exists, it calls cosmos.post(...) without unwrapping {status, body} or JSON-string body, and if it throws or returns an error/wrapped object, catch(e){} swallows it without falling back to RequestBuilder or fetch. 2) Direct fetch('https://api-partner.spotify.com/pathfinder/v1/query') omits client-token and uses an unverified hardcoded sha256Hash ('3644f08c4f1d2e838e3d93f933104c51a995736e61a998448025d36d1d05b9df') for operationName 'browseAll'. 3) extractBrowseNodes does not unwrap cardRepresentation inside BrowseSectionContainerWrapper. 4) Legacy fallbacks BrowseAPI and HomeAPI do not exist in Spotify 1.2.95.453. 5) All errors are swallowed and {ok: true, categories: []} is returned."
  implication: "cdp_fetch_browse_categories returns [] on live Spotify 1.2.95.453, causing BrowseCategoriesSection to return null."

- timestamp: 2026-11-26T19:43:00Z
  checked: "tests/test_cdp_bridge.py:531-589 and 26-VERIFICATION.md:88"
  found: "Unit test test_discovery_mixes_and_browse_categories_use_1_2_95_services mocks eval_fn to return a hardcoded categories dict without executing the JS body or testing live Pathfinder/Cosmos payloads; 26-VERIFICATION.md:88 explicitly flagged live Pathfinder browseAll payloads as unverified."
  implication: "Explains why 775 unit tests passed while live Spotify 1.2.95.453 returned []."

- timestamp: 2026-11-26T19:44:00Z
  checked: "src/components/tabs/SearchTab.tsx:999-1028"
  found: "fetchedBrowseRef.current is set to true on first effect run and never reset if categories come back empty (e.g. if spotify_client CDP wasn't ready yet) or if backend switches."
  implication: "Secondary resilience issue: even after a transient empty response, SearchTab will not retry until unmounted and remounted."

## Resolution
<!-- OVERWRITE as understanding evolves -->

root_cause: "cdp_fetch_browse_categories in py_modules/cdp_bridge.py:1149-1282 silently returns [] on live Spotify 1.2.95.453 because its TokenProvider/Cosmos/fetch Pathfinder 'browseAll' probe fails silently (unwrapped/failing Cosmos.post with no fallback to RequestBuilder/fetch, raw fetch missing client-token and relying on an unverified hardcoded sha256Hash '3644f08c4f1d2e838e3d93f933104c51a995736e61a998448025d36d1d05b9df', extractBrowseNodes missing cardRepresentation unwrapping, and dead BrowseAPI/HomeAPI fallbacks), while SearchTab.tsx:1000-1028 latches fetchedBrowseRef on the first empty result without retry."
fix: ""
verification: ""
files_changed: []
