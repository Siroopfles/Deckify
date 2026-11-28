---
status: complete
phase: 26-unified-cdp-platform-bridge-deep-discovery-2-0
source: [26-VERIFICATION.md, 26-18-SUMMARY.md, 26-19-SUMMARY.md, 26-20-SUMMARY.md]
started: 2026-11-28T13:11:00Z
updated: 2026-11-28T22:29:43.146Z
---

## Current Test

[testing complete]

## Tests

### 1. Live Spotify Client Mix Discovery (Daily Mixes & On Repeat) + Librespot Cached & Daylist Playback
expected: Op de Steam Machine met `spotify_client` actief: DiscoveryTab "Made For You" toont nu ook Daily Mixes en On Repeat naast Daylist, Discover Weekly en Release Radar (zonder rauwe HTML-tags). Switch daarna naar `librespot`: DiscoveryTab toont " · Cached" subtitels bij gecachete mixen en Daylist speelt schoon af zonder `403 Restriction violated`.
result: issue
reported: "DiscoveryTab Made For You toont alleen Daylist, Discover Weekly en Release Radar; Daily Mixes en On Repeat ontbreken met spotify_client actief via CDP"
severity: major

### 2. SearchTab Live Browse Categories onder de 12 Gaming & Mood Tiles
expected: Op de Steam Machine met `spotify_client` actief (of na switchen van `librespot` naar `spotify_client`): open SearchTab zonder zoekopdracht; onder de 12 Gaming & Mood tiles verschijnen nu de live Browse Categories (via CDP of Web API fallback) en ze laden opnieuw bij terugkeer naar idle als ze eerder leeg waren.
result: issue
reported: "SearchTab toont geen live Browse Categories onder de 12 Gaming & Mood tiles; get_search_browse_categories geeft lege categories: [] terug"
severity: major

### 3. AI DJ Track-Return Sync & DJ X Interlude Voortgangsbalk
expected: Start Spotify AI DJ en bekijk NowPlayingTab, Quick Access Menu en DeckifyOverlay tijdens zowel een DJ X interlude als wanneer het volgende muzieknummer start: tijdens een DJ X interlude is de voortgangsbalk zichtbaar en loopt deze mee; zodra het muzieknummer begint verdwijnt de DJ X interlude-metadata direct zonder te blijven hangen.
result: pass

### 4. Steam Machine Boot / Wake Remote Phone Playback Guardrail
expected: Speel Spotify af op je telefoon en boot of wake de Steam Machine met Deckify actief; telefoon-playback loopt ongestoord door zonder pauze of ongewenste overname.
result: skipped
reason: "Deferred follow-up: Skipped per user request — requires physical phone playback + boot/wake"

## Summary

total: 4
passed: 1
issues: 2
pending: 0
skipped: 1

## Gaps

- gap_id: G-26-1
  truth: "DiscoveryTab Made For You toont ook Daily Mixes en On Repeat naast Daylist, Discover Weekly en Release Radar met spotify_client actief"
  status: resolved
  resolved_by: 26-21-PLAN.md
  resolved_at: 2026-11-28
  reason: "User reported: DiscoveryTab Made For You toont alleen Daylist, Discover Weekly en Release Radar; Daily Mixes en On Repeat ontbreken met spotify_client actief via CDP"
  severity: major
  test: 1
  root_cause: "cdp_fetch_discovery_mixes (py_modules/cdp_bridge.py ~L855) only uses service APIs (RecentlyPlayedAPI, RootlistAPI, Pathfinder home). On the live Spotify client these return 21 items (DJ, Release Radar, Discover Weekly, daylist, 17 Blends) but no Daily Mix or On Repeat. GraphQL.Definitions is empty on this client build, so the home/madeForYou fallbacks never run. The Spotify home DOM does render Daily Mix 1-6 (/playlist/37i9dQZF1E35qAHX6wIETA etc.), so the data is on the page. The Web API fallback _search_missing_core_mixes (rpc_library.py ~L2030) is skipped or fails under rate limiting (429 seen on Web API)."
  artifacts:
    - path: "py_modules/cdp_bridge.py"
      issue: "cdp_fetch_discovery_mixes has no DOM-scrape fallback for home shelves when service APIs and GraphQL return no Daily Mix / On Repeat"
    - path: "py_modules/rpc_library.py"
      issue: "_fetch_made_for_you_section depends on _search_missing_core_mixes (Web API search) as the only other source for the missing core mixes"
  missing:
    - "Add a DOM fallback in cdp_fetch_discovery_mixes: scrape home page a[href*='/playlist/'] links whose text matches Daily Mix N / On Repeat / Repeat Rewind (navigate to home first if needed) and push them as kind 'core'"
    - "Verify On Repeat visibility: the home DOM showed no On Repeat link, so it may only appear after navigating to the Made For You hub"
  debug_session: ""
- gap_id: G-26-2
  truth: "SearchTab toont live Browse Categories onder de 12 Gaming & Mood tiles via CDP of Web API fallback"
  status: resolved
  resolved_by: 26-22-PLAN.md
  resolved_at: 2026-11-28
  reason: "User reported: SearchTab toont geen live Browse Categories onder de 12 Gaming & Mood tiles; get_search_browse_categories geeft lege categories: [] terug"
  severity: major
  test: 2
  root_cause: "Every source in cdp_fetch_browse_categories (cdp_bridge.py ~L1328) returns nothing on the live client: GraphQL.Definitions is empty (no browseDef), BrowseAPI is absent (hasBrowseApi=false), and the Pathfinder/Web API calls get 429 or no parseable nodes. rpc_library.get_search_browse_categories (L2557) then falls back to Web API browse/categories, which also fails under rate limiting (errors only logged at debug level). The result is an empty list. The Spotify browse page does expose /genre/<id> links in the DOM."
  artifacts:
    - path: "py_modules/cdp_bridge.py"
      issue: "cdp_fetch_browse_categories has no DOM fallback; relies on APIs missing or rate-limited on this client build"
    - path: "py_modules/rpc_library.py"
      issue: "get_search_browse_categories swallows fallback failures at debug level and returns an empty list with ok True; the frontend cannot tell empty from error"
  missing:
    - "Add a DOM fallback: navigate the Spotify client to /search (browse all) and scrape a[href*='/genre/'] cards (name from text, id from href, image from child img)"
    - "Log fallback failures at info or warning level; return a retryable flag when categories are empty so the idle retry in SearchTab fires"
  debug_session: ""
- gap_id: G-26-3
  truth: "SearchTab toont alle live Spotify Browse Categories in een strakke UI en opent bij klikken de echte categorie-playlists (i.p.v. slechts 3 home-links en een tekstzoekopdracht)"
  status: resolved
  resolved_by: 26-23-PLAN.md
  resolved_at: 2026-11-28
  reason: "User reported: Ik kan nu al zeggen dat catogories werken maar dat ik er maar 3 zie dus niet alles en ik open niet echt de catogorie als ik er op druk kunnen we zorgen dat het allemaal wat sleeker en mooier en echt functioneel word"
  severity: major
  test: 2
  root_cause: "Two issues: (1) _BROWSE_CATEGORIES_DOM_JS in py_modules/cdp_bridge.py breaks on iteration i=0 as soon as categories.length > 0, before History.push('/search') renders /search, so it scrapes 3 stale home-page /genre/ links (edm_dance, 0JQ5DAqbMKFCuT8GwyTHgN, and junk track_id:'here') instead of the ~66 real /search category cards. (2) SearchTab.tsx BrowseCategoriesSection renders plain 0.08-alpha rows and wires onSelectCategory to ctrl.handleSelectTile({ query: cat.name }) (a plain text search) instead of fetching and opening the category's real playlists (/genre/<id>)."
  artifacts:
    - path: "py_modules/cdp_bridge.py"
      issue: "_BROWSE_CATEGORIES_DOM_JS exits before /search renders because Home already has 3 /genre/ links, and lacks a category-detail playlist scraper (cdp_fetch_category_playlists)"
    - path: "py_modules/rpc_library.py"
      issue: "No RPC method (get_browse_category_playlists) to fetch playlists for a selected category id via CDP /genre/<id> with Web API fallback"
    - path: "main.py"
      issue: "Needs RPC exposure for get_browse_category_playlists"
    - path: "src/components/tabs/SearchTab.tsx"
      issue: "BrowseCategoriesSection uses plain flat styling and triggers a text search instead of a real category drill-down view"
  missing:
    - "Wait for pathname === '/search' and full browse grid render (> 5 cards or settled) in _BROWSE_CATEGORIES_DOM_JS, and filter out non-category junk ids like 'track_id'"
    - "Add cdp_fetch_category_playlists(category_id) + get_browse_category_playlists RPC to scrape /genre/<id> playlists (with Web API fallback)"
    - "Upgrade BrowseCategoriesSection to sleek Spotify-style category tiles and open a real Category Drill-Down view in SearchTab with Back navigation and playable/openable playlists"
- gap_id: G-26-4
  truth: "Daily Mixes in DiscoveryTab tonen ook hun cover artwork (image_url) net als Daylist, Discover Weekly en Release Radar"
  status: resolved
  resolved_by: 26-23-PLAN.md
  resolved_at: 2026-11-28
  reason: "User reported: Ohja en daily mixes laden nu maar zonder image"
  severity: minor
  test: 1
  root_cause: "_HOME_MIXES_DOM_JS in py_modules/cdp_bridge.py only checks a.querySelector('img') and a.parentElement.querySelector('img'), which misses Spotify Home card cover images that live higher in the card container or in sibling elements (and doesn't fall back to PlaylistAPI.getMetadata for image_url)."
  artifacts:
    - path: "py_modules/cdp_bridge.py"
      issue: "_HOME_MIXES_DOM_JS image selector only checks a and a.parentElement instead of walking up to the card container / PlaylistAPI.getMetadata"
  missing:
    - "Walk up to the card container (e.g. closest('[data-testid], [role=\"group\"], article, li') or 2-3 parent levels) for img[src] and/or enrich missing image_url via PlaylistAPI.getMetadata in _HOME_MIXES_DOM_JS"
  debug_session: ""

## Deferred Follow-Ups

- test: 4
  idea: "Steam Machine boot/wake with active phone playback guardrail check (deferred per user request)"
  deferred_at: 2026-11-28
