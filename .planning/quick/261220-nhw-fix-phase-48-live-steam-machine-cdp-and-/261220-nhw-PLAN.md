---
quick_id: 261220-nhw
slug: fix-phase-48-live-steam-machine-cdp-and-
type: execute
wave: 1
depends_on: []
files_modified:
  - src/app/modal/DeckifyExpandedModal.tsx
  - src/app/qam/QuickAccessMenu.tsx
  - py_modules/domains/library/discovery.py
  - py_modules/domains/library/catalog.py
  - py_modules/domains/library/podcasts.py
  - py_modules/domains/library/playlists.py
  - py_modules/domains/playback/controls.py
  - py_modules/domains/playback/queue.py
  - scripts/steam-log-watch.ps1
  - scripts/cdp-tests/03-search-and-options.mjs
  - scripts/cdp-tests/05-tv-split-view.mjs
  - scripts/cdp-tests/15-phase32-contracts-fsm.mjs
  - scripts/cdp-tests/16-phase35-frontend-ux.mjs
  - scripts/cdp-tests/20-phase40-local-multi.mjs
  - scripts/steam-cdp-verify.mjs
  - .planning/phases/48-contract-codegen-i18n-unificatie/48-UAT.md
---

# Quick Plan 261220-nhw: Fix Phase 48 live Steam Machine CDP & log-diff issues

## Tasks

1. **Remove `tv_layout_override` deprecation warning**
   - Update `DeckifyExpandedModal.tsx` (`handleEnterTvMode`, `handleExitTvMode`) and `QuickAccessMenu.tsx` (`handleSelectTvOverride`) to write `overlay.tv_layout_override` instead of flat `tv_layout_override`.
   - Keep backend `resolve_setting_key` legacy migration intact.

2. **Prevent Spotify rate-limit bursts & handle open circuit breaker gracefully**
   - In `py_modules/domains/library/discovery.py`: short-circuit `get_search_browse_categories` and `get_browse_category_playlists` when `is_rate_limit_breaker_open()` is True before calling `_ensure_token()` / `_spotify_api_request()`, log at `DEBUG` instead of `WARNING`, and return `retryable: False, rate_limited: True` when breaker is open.
   - In `catalog.py`, `podcasts.py`, `playlists.py`, `discovery.py` (`search_spotify`), `controls.py` (`play_tracks`), and `queue.py` (`get_queue`): catch `SpotifyRateLimitError` explicitly, log at `DEBUG` (not `ERROR`), and return `{"ok": False, "error": str(e), "rate_limited": True}` so open circuit breakers fail fast without spamming `[ERROR]` / `RPC_FAIL`.

3. **Clean up `scripts/steam-log-watch.ps1` false positives**
   - Add `Deckify loaded, settings:` and `Killing stale librespot` to `$noisePattern`.

4. **Make remaining CDP suites resilient & fast under 120s budget**
   - In `05-tv-split-view.mjs`: avoid calling `ensurePlaybackStarted()` + second `enterTvSplitView()` when idle/rate-limited; check `tvLayout.mounted` and report `SKIP` for live spectrum playback when idle, and capture `ctx.getPageSnapshot()`.
   - In `03-search-and-options.mjs`, `15-phase32-contracts-fsm.mjs`, `16-phase35-frontend-ux.mjs`, and `20-phase40-local-multi.mjs`: capture `ctx.getPageSnapshot()` and return clear `SKIP` reasons when target data is absent due to idle/rate-limited state instead of ambiguous `FAIL`s.
   - Rebuild `scripts/steam-cdp-verify.mjs` via `node scripts/build-cdp-bundle.mjs`.

5. **Verify locally and live on Steam Machine**
   - Run `pnpm run typecheck`, targeted `vitest` / `pytest`, and `node --check` on edited `.mjs` files.
   - Build & deploy to `deck@192.168.178.208`, run `scripts/steam-log-watch.ps1` around `scripts/steam-cdp-verify.mjs` (via Playwright MCP / SSH tunnel if available), verify `0` deprecation warnings and `0` false-positive log categories.
   - Update `48-UAT.md` if relevant.
