---
status: diagnosed
trigger: "Investigate issue: g-26-13-search-mood-tiles-empty - Clicking any of the 12 Gaming & Mood tiles in SearchTab returns matching search/category results"
created: 2026-11-26T19:38:18Z
updated: 2026-11-26T19:42:00Z
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
  status: diagnosed
---

## Current Focus
<!-- OVERWRITE on each update - reflects NOW -->

hypothesis: "CONFIRMED: Clicking a Gaming & Mood tile (or history pill) calls resetPaging() + setSearchQuery(tile.query) + runSearch(tile.query), then the post-render searchQuery useEffect calls resetPaging() a second time before checking skipNextDebounceRef, incrementing searchEpochRef.current and causing runSearch to discard its own in-flight results."
test: "Traced handleSelectTile, runSearch, and searchQuery useEffect in src/components/tabs/SearchTab.tsx and verified why SearchTab.test.tsx did not catch it."
expecting: "N/A — root cause confirmed (find_root_cause_only)"
next_action: "Return ROOT CAUSE FOUND to caller"
bug_class: "Bohrbug (deterministic React effect/ref race)"
candidate_causes:
  - "code: searchQuery useEffect in SearchTab.tsx calls resetPaging() unconditionally on query change before checking skipNextDebounceRef, invalidating the epoch captured by handleSelectTile's runSearch()"
  - "code/backend: search_spotify in py_modules/rpc_library.py returning empty results for mood queries (ruled out — backend search_spotify works for normal queries and user confirmed Load More / regular search works)"
  - "data/config: Gaming & Mood tile queries returning zero Spotify matches (ruled out — queries like 'synthwave', 'lofi beats', 'workout high energy' are broad terms)"
and_gate: "no — single deterministic frontend state/effect bug in useSearchController"

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected: Clicking any of the 12 Gaming & Mood tiles in SearchTab returns matching search/category results
actual: User reported: "De search 12 mood bars werken niet vinden niks"
errors: None reported
reproduction: Test 2 in UAT (Phase 26)
started: Discovered during UAT

## Eliminated
<!-- APPEND only - prevents re-investigating -->

## Evidence
<!-- APPEND only - facts discovered -->

- timestamp: 2026-11-26T19:39:00Z
  checked: "src/components/tabs/SearchTab.tsx (lines 777-929)"
  found: "In useSearchController, handleSelectTile (lines 920-927) sets skipNextDebounceRef.current = tile.query, calls resetPaging() (incrementing searchEpochRef.current to N+1), calls setSearchQuery(tile.query), and immediately calls void runSearch(tile.query) which captures epoch = N+1 before awaiting executeSearchQuery(...). When React commits the searchQuery change, the useEffect at lines 883-905 runs, detects queryChanged === true, and calls resetPaging() at line 892 BEFORE checking if (skipNextDebounceRef.current === searchQuery) at line 899. This increments searchEpochRef.current to N+2 while skipping the debounced search. When executeSearchQuery resolves, runSearch checks `if (searchEpochRef.current !== epoch || !outcome)` (line 829: N+2 !== N+1), sets loadingSearch=false, and returns without calling setResultsRef.current(outcome.res)."
  implication: "searchResults remains {} while searchQuery is set to tile.query and loadingSearch is false, so SearchResultsView renders 'No Results Found'."

- timestamp: 2026-11-26T19:40:00Z
  checked: "src/components/tabs/SearchTab.tsx (lines 913-919)"
  found: "handleSelectHistory has the exact same sequence (skipNextDebounceRef.current = q; resetPaging(); setSearchQuery(q); void runSearch(q);) and is affected by the same bug."
  implication: "Fixing the useEffect to check/skip before calling resetPaging() will fix both Gaming & Mood tiles, Browse Categories, and Recent Searches history pills."

- timestamp: 2026-11-26T19:41:00Z
  checked: "src/components/tabs/SearchTab.test.tsx (lines 35-53, 271-291, 493-519)"
  found: "Unit tests mock React's useRef as `() => ({ current: init })` (a fresh object on every render, not persisted across renders) and useEffect as synchronous execution during render, and never re-render with updated searchQuery while runSearch is in flight."
  implication: "Explains why the Vitest suite passed despite the deterministic production bug."

## Resolution
<!-- OVERWRITE as understanding evolves -->

root_cause: "In `useSearchController` (`src/components/tabs/SearchTab.tsx`), `handleSelectTile` (and `handleSelectHistory`) sets `skipNextDebounceRef.current`, calls `resetPaging()` (incrementing `searchEpochRef.current` to N+1), calls `setSearchQuery(tile.query)`, and immediately starts `void runSearch(tile.query)` (which captures `epoch = N+1` before awaiting `executeSearchQuery`). When React commits the `searchQuery` update, the `useEffect` at lines 883-905 calls `resetPaging()` at line 892 *before* checking `if (skipNextDebounceRef.current === searchQuery)` at line 899. That second `resetPaging()` increments `searchEpochRef.current` to N+2 while the `runSearch` request is still in flight, so when `executeSearchQuery` resolves, `runSearch` sees `searchEpochRef.current !== epoch` (line 829) and discards the results, leaving `searchResults` empty and rendering 'No Results Found'."
fix: ""
verification: ""
files_changed: []
