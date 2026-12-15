# Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts — Research

**Researched:** 2026-12-13
**Domain:** Deckify Library / Discovery / Lyrics / Podcasts (`LIB-01`..`LIB-05`) — Pure-stdlib Python 3.11+ backend, SQLite WAL v4 schema, React 19 + `@decky/ui` frontend, 9-locale i18n, SteamOS CEF CDP verification
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Match **exact Spotify URI/ID** by default, with an optional **`"Fuzzy match"` toggle** inside the cleaner modal that also flags tracks with the same title + artist + duration (±2s) (e.g. album vs. single releases).
- **D-02:** Provide a compact toggle inside the cleaner preview modal letting the user choose whether to keep the **First (oldest position)** or **Newest** copy when deduplicating.
- **D-03:** Place **dead / unplayable tracks** (`is_playable === false`, null/missing track entries, region-locked) in a **separate tab/section** inside the same cleaner modal, **unchecked by default** with a warning badge so they are never silently removed alongside duplicates.
- **D-04:** Launch the cleaner from **`CollectionActionModal`** for editable playlists (`is_editable === true`) only. Always show a preview + confirmation modal before mutating Spotify, and save a **removed URIs/positions snapshot in SQLite** to offer a **one-time `"Undo"` toast** immediately after cleaning. — **Reversibility:** costly — adds a new playlist-mutation RPC and SQLite snapshot recovery path; undo restores removed items sequentially using Spotify snapshot IDs.
- **D-05:** Hard safety rule: automated and manual tests for `LIB-01` MUST create and operate exclusively on a **dedicated test playlist**, never modifying a user's real playlists.
- **D-06:** Render a **compact inline filter bar** in `PlaylistsTab` and `LikedSongsTab`: search field with **no autofocus** (Steam OSK opens only when pressing `A`) + **`Clear (X)`** button + sort dropdown (**Default / Title / Artist / Date Added / Duration**) with ascending/descending toggle. Operates **client-side** on already-loaded tracks to avoid Spotify HTTP 429 rate limits.
- **D-07:** **Reset search text** whenever switching to a different playlist; **remember sort order per session** (in-memory) so switching playlists never shows a confusing empty filtered view while keeping the user's preferred sort order.
- **D-08:** Display compact **BPM, Energy, and Key badges** on `NowPlayingTab` gated by a **Settings toggle**. Support **both standard musical Key notation (e.g. `E maj`) and Camelot notation (e.g. `12B`)** via a Settings toggle.
- **D-09:** Data source waterfall cached in **SQLite**:
  1. Primary: Spotify `/v1/audio-features`
  2. Optional **external fallback** (e.g. ReccoBeats / GetSongBPM via pure-stdlib HTTP with timeout, cached in SQLite, gated by a **Settings toggle** so privacy-conscious users can disable external lookups) when Spotify returns HTTP 403 or empty for Dev-Mode apps
  3. If all sources fail/return nothing, hide badges gracefully without errors.
- **D-10:** Inside playlists (`PlaylistsTab` / `LikedSongsTab`), provide an **extended filter modal** with **BPM min/max controls** and an **Energy slider**, plus a Reset button and coverage count (showing how many loaded tracks have cached audio-features available).
- **D-11:** Add a dedicated **`"Smart Shuffle"`** button/toggle alongside normal Shuffle. It shuffles the playlist tracks in Deckify excluding tracks played by the active **`profile_id`** within the last **24 hours** (tracked in SQLite) and sends the resulting URI sequence to Spotify — works identically on `librespot` and official Spotify client.
- **D-12:** Short-playlist fallback: play unplayed tracks from the last 24h first; once exhausted, fill the remainder sorted **least-recently-played (oldest first)** with a brief toast so playback never stalls.
- **D-13:** Add a new **`"New Drops"`** section in **`DiscoveryTab`** alongside the existing CDP Release Radar mix. Lazy-fetched with a manual **Refresh** button, showing albums and singles released in the last **30 days**.
- **D-14:** Scan **all followed artists** (paginated `/me/following?type=artist`, **no hard cap**) incrementally in the background using the existing **`TokenBucketScheduler`** (background priority, respecting HTTP 429 `Retry-After` and the `spotify_api` circuit breaker). Cache results per `artist_id` + `profile_id` in **SQLite** with a **6-hour TTL**, and display a subtle progress indicator (e.g. `45/120 artists checked`) while scanning. — **Reversibility:** costly — introduces incremental background pagination state and per-artist SQLite cache schema.
- **D-15:** Parse podcast episode **chapters locally from the existing episode description** (regex timestamps like `00:00 Intro`, `12:34 Topic` — zero extra API calls). Render subtle **vertical markers on `ProgressScrubBar`**, display the **current chapter name**, and add a **collapsible clickable chapter list** in `NowPlayingTab` to jump directly to any chapter. Existing Phase 24 L2/R2 ±15s skip behavior stays intact.
- **D-16:** Parse NetEase **`klyric`** (word-by-word karaoke timing) and **`tlyric`** (translated lyrics) directly from the **existing NetEase API response (0 extra network requests)** and persist them alongside the local `.lrc`/JSON cache.
- **D-17:** Render `klyric` karaoke highlight and `tlyric` dual-line translation inside **`LyricsTab` and TV Split-View only** — keep the in-game **`DeckifyOverlay` HUD unchanged** to preserve its micro-footprint and 60/90 FPS framing.
- **D-18:** Provide compact **Karaoke** and **Translation** toggles in `LyricsTab` (usable alongside or instead of existing CJK romanization). Default the **Translation (`tlyric`) toggle to OFF**; once toggled by the user, persist the preference across sessions/settings.
- **D-19:** Add all new Phase 41 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()` and use `flow-children="horizontal"` for all horizontal button/pill groups.
- **D-20:** Add a modular CDP verification script under `scripts/cdp-tests/` covering Phase 41 UI elements safely (read-only checks on real library; any `LIB-01` cleaner mutation test strictly on a dedicated test playlist).

### Agent's Discretion
- Exact SQLite table names/indexes for audio-features cache, cleaner undo snapshots, smart-shuffle play history, and per-artist New Drops cache.
- Exact regex patterns and edge-case handling for parsing timestamps from podcast episode descriptions (`MM:SS`, `H:MM:SS`, leading/trailing separators).
- Exact visual styling of badges, chapter markers, and `klyric` word-progress highlight using existing semantic CSS tokens (`--deckify-accent`, etc.).

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| `LIB-01` | Playlist Duplicate & Dead-Track Cleaner (guarded by confirmation modal; tests use dedicated test playlist only) | `py_modules/domains/library/playlists.py` (`get_playlist_tracks` missing `is_playable`/`is_local`/`snapshot_id` & skips `t is None`; batch `DELETE /playlists/{id}/items` max 100 items), SQLite v4 `playlist_cleaner_snapshots`, `CollectionActionModal.tsx` |
| `LIB-02` | In-Playlist search, sort, and filter bar (title, artist, date added, duration) for `PlaylistsTab` and `LikedSongsTab` | `PlaylistsTab.tsx` already has sort chips/comparators but resets `trackSortBy` on playlist switch (line 1237) and lacks `Clear (X)` & asc/desc; `LikedSongsTab.tsx` has no filter/sort bar yet |
| `LIB-03` | BPM, Energy, and Key badges on `NowPlayingTab` plus tempo/energy filter inside playlists | Spotify `/v1/audio-features` (100 IDs, 403 Dev-Mode) → optional ReccoBeats `GET https://api.reccobeats.com/v1/audio-features?ids=...` (1–40 IDs, `content[].href`→Spotify ID), SQLite v4 `audio_features_cache`, Key/Camelot map, `NowPlayingTab.tsx` |
| `LIB-04` | Smart Shuffle (24h no-repeat window) and Release Radar / New Drops section from followed artists | SQLite v4 `play_history` (hooked at `polling.py:345`) + `artist_releases_cache` (`profile_id`, 6h TTL), `TokenBucketScheduler` `PRIORITY_BACKGROUND` in `client.py`, `discovery.py` + `DiscoveryTab.tsx` |
| `LIB-05` | Podcast episode chapters on seekbar & NetEase `klyric`/`tlyric` karaoke/translated lyrics without extra network requests | `polling.py:380-407` add `description` to `meta` when `is_spoken`; `client.py:794` already fetches `kv=-1&tv=-1&rv=-1` — persist `[deckify-klyric:...]` & `[deckify-tlyric:...]` in `.lrc`; `LyricsTab.tsx` & `NowPlayingTab.tsx` (`ProgressScrubBar`) |
</phase_requirements>

## Summary

Phase 41 builds cleanly on existing Deckify infrastructure with **zero new Python pip packages** and **zero new npm packages**. Every external API integration uses pure-stdlib `urllib.request`, every persistent cache/snapshot uses `StorageService` (`py_modules/core/storage.py`) bumped from `SCHEMA_VERSION = 3` to `4` with `profile_id` namespacing, and every frontend RPC goes through `py_modules/contracts/rpc.py` → `npm run codegen` → `src/core/rpcClient.ts`.

Four codebase discoveries directly shape the plan:
1. **NetEase already requests `klyric` and `tlyric`:** `py_modules/integrations/spotify/client.py:794` calls `https://music.163.com/api/song/lyric?os=pc&id={song_id}&lv=-1&kv=-1&tv=-1&rv=-1` and already serializes `[deckify-romalrc:<json>]` in `.lrc` cache files (`client.py:457-497`). Extending it to extract/persist `klyric` and `tlyric` genuinely requires **0 extra network requests**.
2. **`polling.py` drops podcast `description` and has the exact track-change hook:** `py_modules/domains/playback/polling.py:380-407` builds `meta` for `is_spoken` without `item.get("description")`. Including it powers local regex chapter parsing with **0 extra API calls**. Line `345` (`if track_id != self._poll_track_id:`) is the exact hook to record `play_history` for Smart Shuffle.
3. **`get_playlist_tracks` hides dead tracks:** `py_modules/domains/library/playlists.py:284-306` skips `if t is None: continue` and omits `is_playable`, `is_local`, and `snapshot_id`. A dedicated cleaner scan helper/flag must preserve those entries and track `position` indices.
4. **ReccoBeats fallback uses `content[].href` for Spotify ID mapping and caps batches at 40 IDs:** `GET https://api.reccobeats.com/v1/audio-features?ids=...` returns `{"content": [...]}` where `id` is a ReccoBeats UUID and `href` is `https://open.spotify.com/track/<spotify_id>`.

**Primary recommendation:** Migrate `StorageService` to `SCHEMA_VERSION = 4` first, wire typed RPC contracts + `SettingsV2` fields + `npm run codegen` in wave 1, then implement the 5 vertical slices (`LIB-01`..`LIB-05`) with 9-locale i18n, unit/contract tests (keeping ≥95% coverage), and a read-only-safe `scripts/cdp-tests/21-phase41-studio.mjs` suite.

## Project Constraints (from GEMINI.md)

- Pure-stdlib Python only (no new pip packages).
- Steam CEF CSP: never render raw external image URLs (`https://i.scdn.co/`); use `DeckifyImage` / backend Base64 proxy.
- GamepadUI navigation: horizontal pill/button groups MUST use `flow-children="horizontal"` (never `"row"`).
- Search inputs: **no autofocus** (Steam OSK opens only when pressing `A`).
- Spotify rate limits: keep `PlaylistsTab`/`LikedSongsTab` search/sort/filter strictly client-side; use `TokenBucketScheduler` (`PRIORITY_BACKGROUND`) and respect `spotify_api` circuit breaker for New Drops scanning.
- Keep `DeckifyOverlay` HUD unchanged for `LIB-05`.
- Preserve all CI gates: `ruff`, `mypy strict`, `vitest.config.ts` (95% on `src/core/**` and `src/contracts/**`), `pytest --cov-fail-under=95`, Bandit HIGH/CRITICAL.
- Never modify real user playlists in `LIB-01` tests — dedicated test playlist only.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Cleaner scan / batch delete / undo snapshot (`LIB-01`) | API / Backend (`playlists.py`, `storage.py`) | Browser / Client (`CollectionActionModal`, Cleaner Modal) | Mutates Spotify playlist & stores SQLite recovery snapshot |
| In-playlist search / sort / asc-desc (`LIB-02`) | Browser / Client (`PlaylistsTab`, `LikedSongsTab`) | — | Zero API calls on already-loaded tracks |
| Audio-features lookup, waterfall & cache (`LIB-03`) | API / Backend (`audio_features.py`, `storage.py`) | Browser / Client (`NowPlayingTab`, filter modal) | Respects privacy toggle, avoids CORS/CSP, caches in SQLite |
| Smart Shuffle history & queue order (`LIB-04`) | API / Backend (`polling.py`, `storage.py`, `controls.py`) | Browser / Client (`PlaylistsTab`, `NowPlayingTab`) | Per-`profile_id` 24h play history lives in SQLite |
| New Drops incremental scan (`LIB-04`) | API / Backend (`discovery.py`, `TokenBucketScheduler`) | Browser / Client (`DiscoveryTab`) | Rate-limit safe background pagination & 6h SQLite cache |
| Podcast chapter regex & seekbar markers (`LIB-05`) | Browser / Client (`NowPlayingTab`, `ProgressScrubBar`) | API / Backend (`polling.py` forwards `description`) | Local parsing from existing `/me/player` payload |
| NetEase `klyric` / `tlyric` parse & cache (`LIB-05`) | API / Backend (`client.py`, `lyrics.py`) | Browser / Client (`LyricsTab`, TV Split-View) | Piggybacks on existing NetEase response & `.lrc` cache |

## Standard Stack

No new packages are required for Phase 41. All dependencies are already installed in the repo:

- **Backend:** Python 3.11+ stdlib (`sqlite3`, `urllib.request`, `urllib.parse`, `re`, `json`, `random`, `time`, `threading`) `[VERIFIED: pyproject.toml:1-4]`
- **Frontend:** React 19.x, TypeScript 5.9.3, `@decky/ui` 4.11.1, `@decky/api` 1.1.3, `react-icons` 5.5.0, `valibot` 1.5.0 `[VERIFIED: package.json:58-65]`
- **Testing:** Vitest 5.1.0 (`src/core/**`, `src/contracts/**` 95% threshold) `[VERIFIED: vitest.config.ts:1-16]`, pytest + coverage (`fail_under = 95`) `[VERIFIED: pyproject.toml:19-24]`, ruff + mypy strict `[VERIFIED: pyproject.toml:34-65]`

## Package Legitimacy Audit

No external packages are added in Phase 41. Audit: **N/A (zero new installs).**

## Detailed Research Findings by Requirement

### 1. LIB-01 — Playlist Duplicate & Dead-Track Cleaner

**Existing code:**
- `py_modules/domains/library/playlists.py`:
  - `get_playlist_tracks` (lines 205–432) calls `playlists/{pid}/items` with fallback to `playlists/{pid}/tracks` and `playlists/{pid}`. Currently skips `if t is None: continue` (line 284) and drops `is_playable`, `is_local`, and `snapshot_id`.
  - `is_editable` is computed in `get_playlists` (lines 75–78): `False` when `owner_id == "spotify"`, else `bool(collaborative or (owner_id and current_user_id and owner_id == current_user_id))`.
  - `remove_track_from_playlist` (lines 918–991) sends `DELETE playlists/{pid}/items` with `{"items": [item_obj]}` and falls back to `DELETE playlists/{pid}/tracks` with `{"tracks": [item_obj]}`.
  - `add_track_to_playlist` (lines 435–494) adds a single URI via `POST playlists/{pid}/items` (fallback `/tracks`).
- `src/shared/components/CollectionActionModal.tsx` (lines 188–209): Already gates `"Edit Playlist Details"` on `isEditablePlaylist` (`collection.type === "playlist" && collection.is_editable !== false`). Add `"Clean Duplicates & Dead Tracks"` right alongside it for `isEditablePlaylist` only.

**Spotify Web API constraints `[CITED: developer.spotify.com]`:**
- `DELETE /v1/playlists/{id}/items` (preferred) / `/tracks` (legacy fallback) accepts a **maximum of 100 items per request**, optional `snapshot_id`.
- Note on duplicate positions: Spotify's `/items` endpoint may ignore or reject `positions` in some cases; when removing exact duplicates where the same URI appears multiple times, **prefer URI+position when supported**, otherwise remove occurrences safely by descending position batching or full-remove + re-add of the kept copy if needed — always track the returned `snapshot_id` sequentially across batches.
- Batch `POST /v1/playlists/{id}/items` (Undo restore) also has a **100-URI limit per request**; restore in chunks of 100 using the original `position` or appending if snapshot changed.
- Edge cases to handle in scan:
  - `item.get("item") or item.get("track")` is `None` (deleted/missing entry at index `pos`) → dead track.
  - `t.get("is_playable") is False` → dead / region-locked track.
  - `t.get("is_local") is True` or URI starts with `spotify:local:` → cannot be removed via Spotify Web API by URI reliably; flag as local/unplayable warning.
  - Fuzzy match key (when `fuzzy=True`, D-01): `(normalize_title(name), normalize_artist(artist), round_bucket)` matching exact title+artist with `abs(dur_a - dur_b) <= 2000` ms.
  - Keep policy (D-02): `"oldest"` keeps smallest `position` (first); `"newest"` keeps largest `position` (last).

**Recommended RPCs:**
- `scan_playlist_issues(playlist_id: str, fuzzy: bool = False, keep_policy: str = "oldest") -> dict`
- `clean_playlist_tracks(playlist_id: str, items_to_remove: list[dict], snapshot_id: str = "") -> dict` (writes SQLite undo snapshot row and returns `undo_id`)
- `undo_playlist_clean(undo_id: str) -> dict` (one-time restore, marks row `restored = 1` or deletes)

### 2. LIB-02 — In-Playlist Search, Sort & Filter

**Existing code:**
- `src/features/library/PlaylistsTab.tsx`:
  - Already defines `PlaylistTrackSort = "custom" | "title" | "artist" | "album" | "duration" | "added_at"` (line 294), `TRACK_SORT_CHIPS` (lines 309–316), and `TRACK_SORT_COMPARATORS` (lines 318–327).
  - Already renders `<TextField label="Filter tracks" ... />` (line 916), `track-meta-filter-bar` (lines 918–922), and `track-sort-bar` (line 923).
  - **Bug vs D-07:** `usePendingPlaylistEffects` (line 1237) calls `setTrackSortBy("custom")` whenever `activePlaylistId` changes! Remove that reset (or hoist sort + direction into a module-level in-memory session ref like `settingsRegistry.ts:38` does) so sort persists per session while `trackFilter` resets.
  - **Gaps vs D-06:** Missing explicit `Clear (X)` button beside the search input and missing an **ascending/descending direction toggle** (`"asc" | "desc"`). Verify no `autoFocus` prop on `TextField`.
- `src/features/library/LikedSongsTab.tsx` (lines 1–191):
  - Currently has **no** search input, no sort bar, and no filter bar — only `getVisibleLikedTracks` (travel mode filter) and `VirtualList`.
  - Extract a shared, reusable `<TrackFilterSortBar />` component (used by both `PlaylistsTab` and `LikedSongsTab`) with `flow-children="horizontal"` for the dropdown/pills + `Clear (X)` + `Asc/Desc` toggle + optional `Audio Filter` button (`LIB-03`).

### 3. LIB-03 — BPM, Energy & Key Badges & Filter

**Existing code:**
- `py_modules/integrations/spotify/client.py`:
  - `_spotify_api_request` (line 213) handles `TokenBucketScheduler`, circuit breaker `spotify_api`, 429 `Retry-After`, and short GET cache.
- `src/features/playback/NowPlayingTab.tsx` (lines 1–450+):
  - Displays track artwork, title/artist/album, `ProgressScrubBar`, transport controls. Place compact BPM / Energy / Key pill badges in a `flow-children="horizontal"` row directly under the track metadata (above `ProgressScrubBar`).

**API Waterfall (D-09):**
1. **SQLite cache check** (`audio_features_cache` keyed by `track_id`). Return immediately on hit (including negative-cache sentinel with shorter TTL so repeated 404s don't spam APIs).
2. **Primary — Spotify `GET /v1/audio-features?ids=...`**: max **100 IDs per request** `[CITED: developer.spotify.com]`. Spotify Dev-Mode apps frequently receive **HTTP 403**; catch 403 cleanly and do not trip the `spotify_api` circuit breaker for 403.
3. **Optional Fallback — ReccoBeats `GET https://api.reccobeats.com/v1/audio-features?ids=ID_1,ID_2`** `[CITED: reccobeats.com]`:
   - Gated by Settings toggle (default **OFF** or explicit opt-in/toggle per D-09 — make the toggle clearly documented in Settings under `playback_engine` or `appearance_hud`).
   - **Max 40 IDs per request** (`1 <= ids <= 40`).
   - **Response mapping pitfall:** Returns `{"content": [{ "id": "<recco-uuid>", "href": "https://open.spotify.com/track/<spotify_id>", "tempo": 120.0, "energy": 0.68, "key": 5, "mode": 1, ... }]}`. Extract `spotify_id = href.rstrip("/").split("/")[-1]` when mapping back to Deckify tracks!
   - Pure-stdlib `urllib.request.urlopen` with explicit timeout (e.g. `5.0s`), validating `https://` scheme (for Bandit `B310`).
4. **Graceful empty:** If all sources fail or return nothing, hide badges silently with zero toast/error noise.

**Key & Camelot Notation Mapping:**
- `pitch_class` `0..11`: `["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]`
- `mode`: `1` = `maj`, `0` = `min` (e.g., `key=4, mode=1` → `E maj`)
- **Camelot Wheel** (exact standard mapping):
  - Major (`mode=1`, `B` suffix): `{0: "8B", 1: "3B", 2: "10B", 3: "5B", 4: "12B", 5: "7B", 6: "2B", 7: "9B", 8: "4B", 9: "11B", 10: "6B", 11: "1B"}`
  - Minor (`mode=0`, `A` suffix): `{0: "5A", 1: "12A", 2: "7A", 3: "2A", 4: "9A", 5: "4A", 6: "11A", 7: "6A", 8: "1A", 9: "8A", 10: "3A", 11: "10A"}`
  - Sanity check: D-08 cites `E maj` = `12B` → `key=4, mode=1` maps to `12B` ✓.

**Playlist Extended Filter Modal (D-10):**
- BPM min/max controls + Energy slider (`0`–`100%`) + Reset button + coverage count (`X / Y tracks cached`). Tracks without cached features should be handled cleanly (e.g., excluded only when a BPM/Energy constraint is actively non-default, while Reset restores all tracks).

### 4. LIB-04 — Smart Shuffle (24h no-repeat) & Release Radar / New Drops

**Existing code:**
- `py_modules/core/storage.py`: Currently `SCHEMA_VERSION = 3` (line 20). Uses `self._resolve_profile_id(profile_id)` (line 107) and WAL mode.
- `py_modules/domains/playback/polling.py`: Line 345 (`if track_id != self._poll_track_id:`) detects every track change across `librespot` and official Spotify client. Call `storage.record_track_play(track_id=track_id, track_uri=..., profile_id=...)` here (skipping spoken content if desired, or storing `media_type`).
- `py_modules/domains/library/discovery.py` & `src/features/library/DiscoveryTab.tsx`: Hosts `Made For You` (CDP Release Radar mix), `Your Blends`, `Top Tracks`, `Top Artists`, etc.
- `py_modules/integrations/spotify/client.py`: `TokenBucketScheduler` (lines 47–149) with `PRIORITY_BACKGROUND = 2` and `reserved_user_tokens = 3.0`.

**Smart Shuffle algorithm (D-11, D-12):**
1. Query `play_history` for the active `profile_id` and `track_uri`s in the playlist within the last `24 * 3600` seconds.
2. Partition tracks into:
   - `fresh`: not played in last 24h → shuffle uniformly with `random.shuffle`.
   - `recent`: played in last 24h → sort by `last_played_at ASC` (oldest first).
3. Concatenate `ordered = fresh + recent`. Return `{ "ok": True, "uris": [...], "fresh_count": len(fresh), "replayed_count": len(recent), "used_fallback": len(fresh) == 0 }`.
4. Dispatch ordered URIs via existing `play_tracks` (`PUT me/player/play` with `uris: [...]`) — note Spotify `PUT /me/player/play` works identically on `librespot` and official Spotify client. Cap URI array reasonably (e.g., 100 URIs per play call or current slice). Show a brief toast when `used_fallback` is True or when short playlist wraps.

**Release Radar / New Drops (D-13, D-14):**
- Paginate ALL followed artists via `GET /v1/me/following?type=artist&limit=50` using `cursors.after` until `after` is absent (no hard cap per D-14).
- For each artist whose `artist_releases_cache` row (`(profile_id, artist_id)`) is missing or older than **6 hours (`21600s`)**, call `GET /v1/artists/{artist_id}/albums?include_groups=album,single&limit=50` with `priority=PRIORITY_BACKGROUND`.
- Stop gracefully if `spotify_api` circuit breaker opens or `SpotifyRateLimitError` is raised; persist progress so the next scan resumes without re-fetching fresh artists.
- Filter releases to the last **30 days** (handling Spotify `release_date_precision` values `"day"`, `"month"`, `"year"`).
- Track scan status `{ "scanning": bool, "checked": int, "total": int, "rate_limited": bool }` returned by RPC so `DiscoveryTab` displays `45/120 artists checked`.

### 5. LIB-05 — Podcast Chapters & NetEase `klyric`/`tlyric`

**Podcast Chapters (D-15):**
- `py_modules/domains/playback/polling.py:380-407`: When `is_spoken` is True, include `"description": str(item.get("description") or item.get("html_description") or "")` in `meta` (and add optional `description: str | None = None` to `TrackMeta` in `py_modules/contracts/playback.py` — note `TrackMeta` already has `passthrough=True`).
- Local pure regex parser (zero extra API calls): match timestamps at line start or after whitespace/bullets/parens:
  - `(?:^|\n|\s)(?:\[|\()?((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\]|\))?\s*[-–—:|•]?\s*([^\n]+)`
  - Filter out invalid values (seconds >= 60, minutes >= 60 when hours present, start_ms >= duration_ms if duration known), deduplicate by `start_ms`, sort ascending.
  - Require at least **2 chapters** before showing markers/chapter list to avoid false positives from a single timestamp mention.
- `ProgressScrubBar` (`src/features/playback/NowPlayingTab.tsx:287`): accept optional `chapters?: PodcastChapter[]` prop, render subtle vertical tick markers positioned at `(ch.start_ms / duration_ms) * 100%` with `pointerEvents: "none"`.
- In `NowPlayingTab`: show current chapter name (binary/linear scan for last chapter with `start_ms <= livePositionMs`) and a collapsible clickable chapter list calling `onSeekPlayback(ch.start_ms)`. Existing L2/R2 ±15s skip behavior stays untouched.

**NetEase `klyric` / `tlyric` (D-16, D-17, D-18):**
- `py_modules/integrations/spotify/client.py:794` **already** requests `lv=-1&kv=-1&tv=-1&rv=-1`!
  - Extract:
    - `klyric = (l_data.get("klyric") or {}).get("lyric", "")`
    - `tlyric = (l_data.get("tlyric") or {}).get("lyric", "")`
  - Return both in `_fetch_netease_lyrics` and pass them through `_cache_and_return`.
  - Persist in `.lrc` cache alongside existing `[deckify-romalrc:...]` (`client.py:457-497`):
    - `[deckify-klyric:<json-string>]`
    - `[deckify-tlyric:<json-string>]`
  - Parse both back in `_parse_lrc_content`. Zero breaking changes to existing `.lrc` files!
- **NetEase `klyric` format:** Lines look like `[start_ms,duration_ms](offset_ms,word_dur_ms,0)word(offset_ms,word_dur_ms,0)word...` (or LRC-style fallback). Parse into `words: Array<{ text: string; startMs: number; durationMs: number }>`.
- **NetEase `tlyric` format:** Standard LRC timestamps `[mm:ss.xx]translated line`. Match to synced lines by nearest timestamp within tolerance (e.g. `±500ms`) or exact timestamp key.
- **UI scope (D-17, D-18):**
  - Render `klyric` word highlight and `tlyric` dual-line translation inside **`LyricsTab.tsx` and TV Split-View only**. Do **NOT** modify `DeckifyOverlay`!
  - Add compact **Karaoke** and **Translation** toggle pills in `LyricsNudgeToolbar` (`LyricsTab.tsx:59`, already `flow-children="horizontal"`).
  - Default **Translation (`tlyric`) toggle to `false` (OFF)** and persist via `SettingsV2` (`lyrics_translation_enabled: bool = False`, `lyrics_karaoke_enabled: bool = True`).

### 6. SQLite v4 Schema Additions (`py_modules/core/storage.py`)

Bump `SCHEMA_VERSION = 3` → `SCHEMA_VERSION = 4` with an `if current_version < 4:` migration block:

```sql
CREATE TABLE IF NOT EXISTS playlist_cleaner_snapshots (
    undo_id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL DEFAULT 'default',
    playlist_id TEXT NOT NULL,
    snapshot_id TEXT NOT NULL DEFAULT '',
    removed_items_json TEXT NOT NULL,
    restored INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS audio_features_cache (
    track_id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    bpm REAL,
    energy REAL,
    pitch_class INTEGER,
    mode INTEGER,
    found INTEGER NOT NULL DEFAULT 1,
    updated_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS play_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL DEFAULT 'default',
    track_id TEXT NOT NULL,
    track_uri TEXT NOT NULL,
    played_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_play_history_profile_time
    ON play_history (profile_id, played_at);
CREATE INDEX IF NOT EXISTS idx_play_history_profile_uri
    ON play_history (profile_id, track_uri, played_at);

CREATE TABLE IF NOT EXISTS artist_releases_cache (
    profile_id TEXT NOT NULL DEFAULT 'default',
    artist_id TEXT NOT NULL,
    artist_name TEXT NOT NULL DEFAULT '',
    releases_json TEXT NOT NULL,
    checked_at REAL NOT NULL,
    PRIMARY KEY (profile_id, artist_id)
);
```

### 7. Contracts, Codegen, Settings & i18n

- **SettingsV2** (`py_modules/contracts/settings.py`): Add:
  - `audio_features_badges_enabled: bool = True`
  - `audio_features_key_format: Literal["standard", "camelot"] = "standard"`
  - `audio_features_external_fallback: bool = False` (privacy-safe default OFF)
  - `lyrics_karaoke_enabled: bool = True`
  - `lyrics_translation_enabled: bool = False` (per D-18)
- **RPCs** (`py_modules/contracts/rpc.py`): Add `RpcMethodSpec` entries for:
  - `scan_playlist_issues`, `clean_playlist_tracks`, `undo_playlist_clean`
  - `get_audio_features`
  - `smart_shuffle_playlist`
  - `get_new_drops`, `refresh_new_drops`
  - Run `npm run codegen` to regenerate TypeScript contracts/validators; verify with `npm run codegen:check`.
  - Wire matching methods on `src/core/rpcClient.ts` and `main.Plugin` (1:1 alignment enforced by contract tests).
- **i18n** (`src/i18n/locales/`): All 9 locales (`en.ts`, `nl.ts`, `de.ts`, `fr.ts`, `es.ts`, `ja.ts`, `zh-CN.ts`, `ko.ts`, `pt-BR.ts`). `TranslationKey` is derived from `en.ts` via mapped types `[VERIFIED: src/i18n/types.ts:20-28]`.
- **CDP Verification** (`scripts/cdp-tests/`): Suites match `/^\d{2}-.*\.mjs$/` `[VERIFIED: scripts/build-cdp-bundle.mjs:39-42]`. Latest suite is `20-phase40-local-multi.mjs`. Add `scripts/cdp-tests/21-phase41-studio.mjs` and rebuild `scripts/steam-cdp-verify.mjs` via `node scripts/build-cdp-bundle.mjs`.

## Common Pitfalls

### Pitfall 1: ReccoBeats ID vs Spotify ID Mismatch
- **What goes wrong:** Caching ReccoBeats results under `item["id"]` stores a UUIDv4 instead of the Spotify track ID, resulting in 0% cache hits.
- **How to avoid:** Extract Spotify ID from `item["href"]` (`https://open.spotify.com/track/<id>`) and batch in chunks of **≤ 40** IDs (not 100).

### Pitfall 2: Treating Spotify HTTP 403 on `/v1/audio-features` as Circuit Breaker Failure
- **What goes wrong:** Dev-Mode apps always get 403 on `/v1/audio-features`; tripping `spotify_api` breaker would break playback polling.
- **How to avoid:** `_spotify_api_request` only records breaker failures on 429 and ≥500 (already true at `client.py:301-320`); catch `HTTPError` 403 in the audio-features module and proceed cleanly to fallback/empty.

### Pitfall 3: `PlaylistsTab` Resetting Sort Order on Playlist Switch
- **What goes wrong:** `PlaylistsTab.tsx:1237` currently calls `setTrackSortBy("custom")` in `useEffect([activePlaylistId])`, violating D-07.
- **How to avoid:** Keep `trackFilter` reset on playlist change, store `sortBy` + `sortDir` in session memory.

### Pitfall 4: Mutating Real User Playlists During Cleaner Tests
- **What goes wrong:** Running `LIB-01` tests against a user's real library can delete tracks permanently.
- **How to avoid:** Enforce D-05: create a dedicated temporary test playlist in live verification, test scan/clean/undo on it, then delete the test playlist.

### Pitfall 5: Auto-focusing Search Input Opens Steam OSK Immediately
- **What goes wrong:** Focus landing on `TextField` pops up the Steam keyboard on tab open.
- **How to avoid:** Never pass `autoFocus`; focus starts on list/header or buttons; OSK opens only when pressing `A` on the search field (D-06).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| API pacing & 429 backoff | Custom `sleep()` loops | `TokenBucketScheduler` (`client.py:47`) | Already prioritizes user playback over background scans |
| `.lrc` disk cache | Separate JSON sidecar system | `[deckify-klyric:...]` / `[deckify-tlyric:...]` tags in `_format_lrc_content` (`client.py:437`) | Mirrors existing `romalrc` pattern; keeps Cache Dashboard counts accurate |
| TypeScript RPC types | Hand-written interfaces | `py_modules/contracts/` + `npm run codegen` | Keeps Python ↔ TS 1:1 with strict Valibot validation |
| Virtualized lists | Plain `.map()` over large playlists | `VirtualList` + `useVirtualListJump` | Prevents CEF lag on 500+ track playlists |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Python Test Framework | `pytest` + `pytest-asyncio` (`asyncio_mode = "auto"`) |
| Python Config | `pyproject.toml` (`fail_under = 95`, `ruff`, `mypy strict` on `py_modules.contracts.*` & `py_modules.core.*`) |
| Python Quick Run | `python3 -m pytest tests/unit tests/contract -q` |
| Python Coverage Command | `python3 -m coverage run -m pytest tests/unit tests/contract && python3 -m coverage report -m` |
| TS Test Framework | `vitest` 5.1.0 (`environment: "node"`) |
| TS Config | `vitest.config.ts` (95% threshold on `src/core/**` and `src/contracts/**`) |
| TS Quick Run | `npx vitest run` |
| Build & Lint | `npm run codegen:check && npm run typecheck && npm run lint && npm run build && npm run check:bundle` |
| CDP Suite Build | `node scripts/build-cdp-bundle.mjs` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| `LIB-01` | Exact/fuzzy duplicate detection, keep oldest/newest, dead/null/local track detection, batch delete (≤100), SQLite undo snapshot & one-time restore | unit + contract | `python3 -m pytest tests/unit/test_playlist_cleaner.py -x` | ❌ Wave 0 |
| `LIB-02` | Client-side search, sort (default/title/artist/added_at/duration), asc/desc toggle, reset query on playlist switch, remember sort per session | unit (TS) | `npx vitest run src/features/library/TrackFilterSortBar.test.ts` | ❌ Wave 0 |
| `LIB-03` | Audio features waterfall (SQLite → Spotify → optional ReccoBeats 40-ID batch + `href` mapping), Key/Camelot conversion, graceful hide on 403/empty | unit (Py + TS) | `python3 -m pytest tests/unit/test_audio_features.py -x` | ❌ Wave 0 |
| `LIB-04` | Smart Shuffle 24h per-`profile_id` exclusion + oldest-first fallback; New Drops cursor pagination, 6h SQLite cache, 30-day filter, `TokenBucketScheduler` priority | unit (Py) | `python3 -m pytest tests/unit/test_smart_shuffle_new_drops.py -x` | ❌ Wave 0 |
| `LIB-05` | Podcast description timestamp chapter parser (`MM:SS`, `H:MM:SS`, >=2 chapters); NetEase `klyric`/`tlyric` extraction & `.lrc` cache round-trip | unit (Py + TS) | `python3 -m pytest tests/unit/test_chapters_netease_lyrics.py -x` | ❌ Wave 0 |
| `LIB-01..05` | SQLite v4 migration from v3 & `profile_id` isolation | unit (Py) | `python3 -m pytest tests/unit/test_storage_v4.py -x` | ❌ Wave 0 |
| `LIB-01..05` | 9-locale i18n parity & `TranslationKey` completeness | unit (TS) | `npx vitest run src/i18n/i18n.test.ts` | ✅ Existing |
| `LIB-01..05` | Live Steam Machine UI verification (read-only on real library) | CDP e2e | `node scripts/build-cdp-bundle.mjs --only 21` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** Targeted pytest or vitest test file for the task.
- **Per wave merge:** `python3 -m pytest tests/unit tests/contract -q && npx vitest run`
- **Phase gate:** Full suite green + `codegen:check` + `typecheck` + `lint` + `build` + `check:bundle` + CDP bundle built before `/gsd-verify-work`.

### Wave 0 Gaps
- [ ] `tests/unit/test_storage_v4.py` — SQLite v3→v4 migration & CRUD for 4 new tables
- [ ] `tests/unit/test_playlist_cleaner.py` — `LIB-01` scan/clean/undo unit tests
- [ ] `tests/unit/test_audio_features.py` — `LIB-03` waterfall, ReccoBeats `href` parsing, Camelot mapping
- [ ] `tests/unit/test_smart_shuffle_new_drops.py` — `LIB-04` Smart Shuffle + New Drops pagination & caching
- [ ] `tests/unit/test_chapters_netease_lyrics.py` — `LIB-05` `klyric`/`tlyric` parsing & `.lrc` cache round-trip
- [ ] `src/features/library/TrackFilterSortBar.test.ts` — `LIB-02` sort/filter/session-memory logic
- [ ] `scripts/cdp-tests/21-phase41-studio.mjs` — `D-20` modular CDP verification suite

## Security Domain

- **Input validation:** Validate `playlist_id`, `undo_id`, and `track_id` formats before constructing Spotify API paths or SQLite queries (always parameterized SQL `?`).
- **SSRF / URL scheme:** ReccoBeats HTTP requests use constant `https://api.reccobeats.com/v1/audio-features` URL with validated `https://` scheme (satisfies Bandit `B310`) and explicit `timeout=5`.
- **Privacy (D-09):** External audio-features fallback is gated by `audio_features_external_fallback` (default `False`) so no track IDs leave the device for third-party APIs without user opt-in.
- **No secrets logged:** Never log bearer tokens or Authorization headers.

## Sources

### Primary (HIGH confidence)
- Direct codebase reads: `py_modules/domains/library/playlists.py`, `py_modules/domains/library/discovery.py`, `py_modules/integrations/spotify/client.py`, `py_modules/domains/playback/polling.py`, `py_modules/domains/playback/lyrics.py`, `py_modules/core/storage.py`, `py_modules/contracts/rpc.py`, `py_modules/contracts/settings.py`, `py_modules/contracts/library.py`, `py_modules/contracts/playback.py`, `src/shared/components/CollectionActionModal.tsx`, `src/features/library/PlaylistsTab.tsx`, `src/features/library/LikedSongsTab.tsx`, `src/features/library/DiscoveryTab.tsx`, `src/features/playback/NowPlayingTab.tsx`, `src/features/playback/LyricsTab.tsx`, `src/features/settings/settingsRegistry.ts`, `src/i18n/types.ts`, `scripts/build-cdp-bundle.mjs`, `package.json`, `pyproject.toml`, `vitest.config.ts`.

### Secondary (MEDIUM confidence)
- Spotify Web API `/v1/playlists/{id}/items` (100-item limit, `snapshot_id`, `/tracks` deprecation, `/v1/audio-features` 403 restrictions) `[CITED: developer.spotify.com]`
- ReccoBeats API `GET https://api.reccobeats.com/v1/audio-features?ids=...` (1–40 IDs, `content[].href` Spotify ID mapping) `[CITED: reccobeats.com]`

## Metadata

**Confidence breakdown:**
- Standard Stack: HIGH (zero new packages; all tooling verified in repo)
- Architecture: HIGH (every integration point read directly from source)
- Pitfalls: HIGH (verified exact line-level quirks in `playlists.py`, `PlaylistsTab.tsx`, `polling.py`, `client.py`, and ReccoBeats response schema)

**Research date:** 2026-12-13
**Valid until:** 2027-01-12 (30 days; check ReccoBeats API if fallback behavior changes)
