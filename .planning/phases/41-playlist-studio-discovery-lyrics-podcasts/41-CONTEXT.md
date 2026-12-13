# Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts - Context

**Gathered:** 2026-12-13
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver Phase 41 inside Deckify (`LIB-01`..`LIB-05`):
- **Playlist Duplicate & Dead-Track Cleaner (`LIB-01`):** Always guarded by a confirmation modal; automated/manual tests MUST create and use a dedicated test playlist only.
- **In-Playlist Search, Sort & Filter (`LIB-02`):** Client-side search, sort (title, artist, date added, duration), and filter bar for `PlaylistsTab` and `LikedSongsTab`.
- **Audio Features Badges & Filter (`LIB-03`):** BPM, Energy, and Key badges on `NowPlayingTab` plus tempo/energy filtering inside playlists.
- **Smart Shuffle & Release Radar / New Drops (`LIB-04`):** 24h no-repeat Smart Shuffle per profile, plus a Release Radar / New Drops section scanning followed artists.
- **Podcast Chapters & NetEase `klyric`/`tlyric` (`LIB-05`):** Podcast episode chapter markers on the seekbar with chapter jump list, and NetEase karaoke/translated lyrics rendering with zero extra network requests.

Out of scope for Phase 41: Audio DSP 2.0 / EQ (`DSP-01`..`DSP-05`), Offline Voice Search (`VOICE-01`), TV Mini-HUD / Spotify Canvas (`ECO-01`..`ECO-06`), Safe Mode (`SAFE-01`).

</domain>

<decisions>
## Implementation Decisions

### Playlist Duplicate & Dead-Track Cleaner (`LIB-01`)
- **D-01:** Match **exact Spotify URI/ID** by default, with an optional **`"Fuzzy match"` toggle** inside the cleaner modal that also flags tracks with the same title + artist + duration (±2s) (e.g. album vs. single releases).
- **D-02:** Provide a compact toggle inside the cleaner preview modal letting the user choose whether to keep the **First (oldest position)** or **Newest** copy when deduplicating.
- **D-03:** Place **dead / unplayable tracks** (`is_playable === false`, null/missing track entries, region-locked) in a **separate tab/section** inside the same cleaner modal, **unchecked by default** with a warning badge so they are never silently removed alongside duplicates.
- **D-04:** Launch the cleaner from **`CollectionActionModal`** for editable playlists (`is_editable === true`) only. Always show a preview + confirmation modal before mutating Spotify, and save a **removed URIs/positions snapshot in SQLite** to offer a **one-time `"Undo"` toast** immediately after cleaning. — **Reversibility:** costly — adds a new playlist-mutation RPC and SQLite snapshot recovery path; undo restores removed items sequentially using Spotify snapshot IDs.
- **D-05:** Hard safety rule: automated and manual tests for `LIB-01` MUST create and operate exclusively on a **dedicated test playlist**, never modifying a user's real playlists.

### In-Playlist Search, Sort & Filter (`LIB-02`)
- **D-06:** Render a **compact inline filter bar** in `PlaylistsTab` and `LikedSongsTab`: search field with **no autofocus** (Steam OSK opens only when pressing `A`) + **`Clear (X)`** button + sort dropdown (**Default / Title / Artist / Date Added / Duration**) with ascending/descending toggle. Operates **client-side** on already-loaded tracks to avoid Spotify HTTP 429 rate limits.
- **D-07:** **Reset search text** whenever switching to a different playlist; **remember sort order per session** (in-memory) so switching playlists never shows a confusing empty filtered view while keeping the user's preferred sort order.

### BPM, Energy & Key Badges and Filter (`LIB-03`)
- **D-08:** Display compact **BPM, Energy, and Key badges** on `NowPlayingTab` gated by a **Settings toggle**. Support **both standard musical Key notation (e.g. `E maj`) and Camelot notation (e.g. `12B`)** via a Settings toggle.
- **D-09:** Data source waterfall cached in **SQLite**:
  1. Primary: Spotify `/v1/audio-features`
  2. Optional **external fallback** (e.g. ReccoBeats / GetSongBPM via pure-stdlib HTTP with timeout, cached in SQLite, gated by a **Settings toggle** so privacy-conscious users can disable external lookups) when Spotify returns HTTP 403 or empty for Dev-Mode apps
  3. If all sources fail/return nothing, hide badges gracefully without errors.
- **D-10:** Inside playlists (`PlaylistsTab` / `LikedSongsTab`), provide an **extended filter modal** with **BPM min/max controls** and an **Energy slider**, plus a Reset button and coverage count (showing how many loaded tracks have cached audio-features available).

### Smart Shuffle & Release Radar / New Drops (`LIB-04`)
- **D-11:** Add a dedicated **`"Smart Shuffle"`** button/toggle alongside normal Shuffle. It shuffles the playlist tracks in Deckify excluding tracks played by the active **`profile_id`** within the last **24 hours** (tracked in SQLite) and sends the resulting URI sequence to Spotify — works identically on `librespot` and official Spotify client.
- **D-12:** Short-playlist fallback: play unplayed tracks from the last 24h first; once exhausted, fill the remainder sorted **least-recently-played (oldest first)** with a brief toast so playback never stalls.
- **D-13:** Add a new **`"New Drops"`** section in **`DiscoveryTab`** alongside the existing CDP Release Radar mix. Lazy-fetched with a manual **Refresh** button, showing albums and singles released in the last **30 days**.
- **D-14:** Scan **all followed artists** (paginated `/me/following?type=artist`, **no hard cap**) incrementally in the background using the existing **`TokenBucketScheduler`** (background priority, respecting HTTP 429 `Retry-After` and the `spotify_api` circuit breaker). Cache results per `artist_id` + `profile_id` in **SQLite** with a **6-hour TTL**, and display a subtle progress indicator (e.g. `45/120 artists checked`) while scanning. — **Reversibility:** costly — introduces incremental background pagination state and per-artist SQLite cache schema.

### Podcast Chapters & NetEase `klyric`/`tlyric` (`LIB-05`)
- **D-15:** Parse podcast episode **chapters locally from the existing episode description** (regex timestamps like `00:00 Intro`, `12:34 Topic` — zero extra API calls). Render subtle **vertical markers on `ProgressScrubBar`**, display the **current chapter name**, and add a **collapsible clickable chapter list** in `NowPlayingTab` to jump directly to any chapter. Existing Phase 24 L2/R2 ±15s skip behavior stays intact.
- **D-16:** Parse NetEase **`klyric`** (word-by-word karaoke timing) and **`tlyric`** (translated lyrics) directly from the **existing NetEase API response (0 extra network requests)** and persist them alongside the local `.lrc`/JSON cache.
- **D-17:** Render `klyric` karaoke highlight and `tlyric` dual-line translation inside **`LyricsTab` and TV Split-View only** — keep the in-game **`DeckifyOverlay` HUD unchanged** to preserve its micro-footprint and 60/90 FPS framing.
- **D-18:** Provide compact **Karaoke** and **Translation** toggles in `LyricsTab` (usable alongside or instead of existing CJK romanization). Default the **Translation (`tlyric`) toggle to OFF**; once toggled by the user, persist the preference across sessions/settings.

### Internationalization (i18n) & Live Verification
- **D-19:** Add all new Phase 41 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()` and use `flow-children="horizontal"` for all horizontal button/pill groups.
- **D-20:** Add a modular CDP verification script under `scripts/cdp-tests/` covering Phase 41 UI elements safely (read-only checks on real library; any `LIB-01` cleaner mutation test strictly on a dedicated test playlist).

### Agent's Discretion
- Exact SQLite table names/indexes for audio-features cache, cleaner undo snapshots, smart-shuffle play history, and per-artist New Drops cache.
- Exact regex patterns and edge-case handling for parsing timestamps from podcast episode descriptions (`MM:SS`, `H:MM:SS`, leading/trailing separators).
- Exact visual styling of badges, chapter markers, and `klyric` word-progress highlight using existing semantic CSS tokens (`--deckify-accent`, etc.).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase Requirements & Roadmap
- `.planning/ROADMAP.md` — Phase 41 scope (`LIB-01`..`LIB-05`)
- `.planning/REQUIREMENTS.md` — Traceability and definitions for `LIB-01`..`LIB-05`

### Project Constraints & Standards
- `GEMINI.md` — Hard platform invariants (pure-stdlib Python, Steam CEF CSP Base64 proxy, `flow-children="horizontal"`, `LD_LIBRARY_PATH` stripping, `steamwebhelper` isolation, Spotify rate-limit discipline, live Steam Machine CDP verification rules)

### Prior Phase Context
- `.planning/phases/39-ui-ux-revamp-settings-overhaul-qam-polish/39-CONTEXT.md` — Search bar no-autofocus / OSK rule, `CollectionActionModal` patterns, 9-locale i18n convention
- `.planning/phases/40-local-music-library-multi-account-switcher/40-CONTEXT.md` — SQLite `profile_id` namespacing for multi-account caches & history

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/domains/library/playlists.py` — Existing playlist CRUD, ownership/editability (`is_editable`), and track manipulation handlers.
- `py_modules/domains/library/discovery.py` — Existing Discovery hub backend logic and caching.
- `py_modules/domains/playback/lyrics.py` & `py_modules/integrations/spotify/client.py` — Existing lyrics waterfall (`_fetch_lyrics_sync`, `.lrc` cache) and Spotify Web API request helper.
- `py_modules/core/storage.py` — SQLite WAL `StorageService` with `quick_check` quarantine, LRU/TTL eviction, and `profile_id` namespacing from Phase 40.
- `py_modules/features/romanize.py` — Existing pure-Python CJK romanization integrated with `LyricsTab`.
- `src/features/library/PlaylistsTab.tsx`, `LikedSongsTab.tsx`, `DiscoveryTab.tsx`, `PodcastsTab.tsx` — Target UI tabs for Phase 41.
- `src/features/playback/NowPlayingTab.tsx` & `LyricsTab.tsx` — Target views for BPM/Energy/Key badges, podcast chapters, and `klyric`/`tlyric` rendering.
- `src/shared/components/CollectionActionModal.tsx` — Existing playlist action menu to host the `"Clean Duplicates & Dead Tracks"` entry.

### Established Patterns
- All horizontal pill/button groups MUST use `flow-children="horizontal"` (never `"row"`).
- All frontend RPC calls go through `src/core/rpcClient.ts` (aligned 1:1 with `RPC_SPECS` and `main.Plugin`).
- All external HTTP requests use pure-stdlib `urllib` with explicit timeouts and respect `TokenBucketScheduler` + circuit breakers.
- All user-facing strings must be defined across all 9 locales via `useTranslation()`.

### Integration Points
- `py_modules/core/storage.py` — New SQLite tables/methods for cleaner undo snapshots, audio-features cache, 24h smart-shuffle play history, and per-artist New Drops cache.
- `py_modules/contracts/rpc.py` & `src/core/rpcClient.ts` — Typed RPC contracts for cleaner scan/execute/undo, audio-features lookup, smart-shuffle queue generation, and New Drops incremental scan.
- `src/features/settings/` — Settings toggles for Audio Features badges, Key format (Standard vs Camelot), external audio-features fallback, and `tlyric` translation preference.

</code_context>

<specifics>
## Specific Ideas

- Never cap followed artists scanning for New Drops — use incremental background `TokenBucketScheduler` scanning with per-artist SQLite caching so large libraries still get full coverage safely.
- Keep `klyric`/`tlyric` strictly out of the in-game `DeckifyOverlay` HUD to protect Gamescope frame pacing.
- Always keep dead-track removal unchecked by default in the cleaner modal and provide a one-time Undo toast backed by a SQLite snapshot.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 41-Playlist Studio, Discovery, Lyrics & Podcasts*
*Context gathered: 2026-12-13*
