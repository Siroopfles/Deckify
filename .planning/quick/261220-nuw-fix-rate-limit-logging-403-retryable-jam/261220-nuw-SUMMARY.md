---
quick_id: 261220-nuw
slug: fix-rate-limit-logging-403-retryable-jam
status: complete
date: 2026-12-20
---

# Quick Task 261220-nuw Summary

Fixed the observability blind spots, `JamQrModal` `Escape` bug, `403` retry loop, `26-phase48` false-green tabs, and log-watcher truncation notice.

## Changes

1. **Spotify 429 & breaker transition logging (`py_modules/integrations/spotify/client.py`)**
   - Logged `WARNING` on HTTP 429 with `method`, `endpoint`, `retry_after`, `cooldown`, and `failures`.
   - Logged `INFO` once when the circuit breaker closes after prior failures.

2. **Non-retryable `401`/`403` on `get_search_browse_categories` (`py_modules/domains/library/discovery.py`)**
   - Returned `retryable: False` on `urllib.error.HTTPError` with status `401` or `403` and logged clearly (`not retrying`).
   - Updated `tests/unit/test_discovery.py::test_get_search_browse_categories` expectation to `retryable: False`.

3. **`JamQrModal` `Escape` listener on real BPM `ownerDocument` (`src/shared/components/JamQrModal.tsx`)**
   - Bound capture-phase `keydown` listener to `modalContainerRef.current?.ownerDocument` and `doc.defaultView` (Steam Big Picture Mode window rather than `SharedJSContext`), guarded with optional chaining for mocked unit-test documents.

4. **Real tab names & heading assertions (`scripts/cdp-tests/26-phase48-contracts-i18n.mjs`)**
   - Replaced invalid `"Home"` / `"Library"` tabs with `"Discovery"` / `"Playlists"` alongside `"Search"` and `"Settings"`, asserting headings actually match.
   - Updated General pill selector to check `[data-testid="settings-category-pill-general"]` first.
   - Rebuilt `scripts/steam-cdp-verify.mjs`.

5. **Log watcher truncation notice (`scripts/steam-log-watch.ps1`)**
   - Added earliest `PluginLoader` journal timestamp notice vs marker timestamp so rotated journal windows are immediately visible.

## Live Verification Findings (`deck@192.168.178.208`)

- `05-tv-split-view`: **`jamModalCheck`: `{ tested: true, jamOpened: true, jamClosed: true, stayedInTv: true }`** — `Escape` now closes the Jam QR modal cleanly inside Steam Big Picture Mode!
- `26-phase48-contracts-i18n`: **9/9 `PASS`** across real tabs (`Discovery` 3249ch / 39 imgs, `Playlists` 683ch / 8 imgs, `Search` 669ch, `Settings` 1184ch).
- **Root cause of persistent rate-limit uncovered immediately by new `client.py` logging:**
  - `Spotify API 429 rate limit on GET artists/70Br15VVrsqFPeSvvgG5Jg/albums (retry_after=73430.0s, cooldown=60.0s, failures=1) — circuit breaker opened`
  - **Follow-up bug uncovered:** 0.36s later, an already in-flight `GET me/following` succeeded and prematurely closed the breaker (`Spotify API circuit breaker closed after GET me/following (previous_failures=1)`), allowing `GET artists/70Br15VVrsqFPeSvvgG5Jg/albums` to fire again 6s later and hit `retry_after=73424.0s`!
- Follow-up note: `steam-log-watch.ps1` still matches `eco_timeout_minutes` inside massive `settings_changed` JSON payloads in `plugin_loader` journal (`TIMEOUT=4` false positives).
