---
quick_id: 261220-nuw
slug: fix-rate-limit-logging-403-retryable-jam
type: execute
wave: 1
depends_on: []
files_modified:
  - py_modules/integrations/spotify/client.py
  - py_modules/domains/library/discovery.py
  - src/shared/components/JamQrModal.tsx
  - scripts/cdp-tests/26-phase48-contracts-i18n.mjs
  - scripts/steam-log-watch.ps1
  - scripts/steam-cdp-verify.mjs
---

# Quick Plan 261220-nuw: Fix rate-limit logging, 403 retryable, JamQrModal Escape, phase48 CDP tabs, and log watcher

1. **Spotify 429 & breaker transition logging (`py_modules/integrations/spotify/client.py`)**
   - Log `WARNING` when `e.code == 429` with `method`, `endpoint`, `retry_after`, `cooldown`, and `failures`.
   - Log `INFO` once when the circuit breaker recovers after prior failures.

2. **Non-retryable `401`/`403` on `get_search_browse_categories` (`py_modules/domains/library/discovery.py`)**
   - Return `retryable: False` on `HTTPError` 401/403 so the UI stops retrying forbidden endpoints.

3. **`JamQrModal` `Escape` listener on the real BPM `ownerDocument` (`src/shared/components/JamQrModal.tsx`)**
   - Bind capture-phase `keydown` listener to `modalContainerRef.current?.ownerDocument` (Steam Big Picture Mode window, not `SharedJSContext`).

4. **Real tab names & heading assertions in `scripts/cdp-tests/26-phase48-contracts-i18n.mjs`**
   - Switch `["Home", "Library", "Search", "Settings"]` to `["Discovery", "Playlists", "Search", "Settings"]`.
   - Assert each tab's actual heading changed (no silent false-PASS when stuck on Settings).
   - Use `[data-testid="settings-category-pill-general"]`.
   - Rebuild `scripts/steam-cdp-verify.mjs`.

5. **Log watcher truncation check (`scripts/steam-log-watch.ps1`)**
   - Detect when `journalctl -u plugin_loader` earliest line is significantly later than the marker timestamp (journal rotation) and emit a clear warning note.
