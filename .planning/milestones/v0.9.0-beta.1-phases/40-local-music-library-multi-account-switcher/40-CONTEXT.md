# Phase 40: Local Music Library & Multi-Account Switcher - Context

**Gathered:** 2026-12-13
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver Phase 40 inside Deckify (`LOCAL-01`, `MULTI-01`):
- **Local Music Library (`LOCAL-01`):** Pure-stdlib MP3/FLAC file library browser (`~/Music`, `~/.local/share/Steam/steamapps/music/`, and user-configured extra folders) with ID3v2/ID3v1 and FLAC Vorbis/PICTURE metadata parsing, Base64 cover-art proxy caching, and a local PipeWire audio player integrated with `PlaybackStateMachine`, EQ, game-ducking, and Sleep Timer.
- **Multi-Account Switcher (`MULTI-01`):** Isolated multi-account Spotify profile switcher (up to 5 unique Spotify `user_id` profiles) in `SettingsTab > General` and `QuickAccessMenu`, with seamless `tokens.json` migration, hybrid per-profile/shared data isolation, and safe profile switching/removal.

Out of scope for Phase 40: Playlist Duplicate Cleaner (`LIB-01`), in-playlist BPM/energy badges (`LIB-03`), Audio DSP 2.0 (`DSP-01`..`DSP-05`), or additional local formats beyond MP3/FLAC.

</domain>

<decisions>
## Implementation Decisions

### Local Music: Playback Engine & Behavior (`LOCAL-01`)
- **D-01:** Play local MP3/FLAC files via a **local PipeWire subprocess player** with **mutual auto-pause** with Spotify (starting a local track pauses Spotify; starting Spotify pauses the local track). — **Reversibility:** costly — introduces a second playback backend coordinated with `PlaybackStateMachine` and Spotify controls.
- **D-02:** Full Deckify integration via **`PlaybackStateMachine`** (`NowPlayingTab`, `QuickAccessMenu`, `DeckifyOverlay`, MPRIS), previous/next within the active folder/list, and seeking when supported by the selected player binary (otherwise read-only progress bar).
- **D-03:** Automatic player binary detection on SteamOS (`mpv` → `ffplay` → `gst-launch-1.0` / `paplay`/`pw-play` fallback). If no decoder is available for a format, display a clear toast/error without crashing.
- **D-04:** Strictly **MP3 & FLAC** in Phase 40 using a **pure-stdlib** ID3v2/ID3v1 + FLAC Vorbis/PICTURE parser (no PyPI packages like `mutagen`). Fallback to filename/folder name when tags are missing; for cover art check embedded art first, then `folder.jpg` / `cover.jpg` / `cover.png` in the same directory.
- **D-05:** Auto-advance within the active folder/list respecting `shuffle` and `repeat` (`off` / `context` / `track`), without automatically resuming Spotify at the end of the local list.
- **D-06:** Route the local player through the same **`steamwebhelper`-safe PipeWire sink-input isolation** so Deckify's PipeWire Equalizer, game-ducking, and Sleep Timer fade-out apply automatically.
- **D-07:** On **suspend/wake** and **plugin unload**, save the local playback position in the existing suspend-bookmark and pause cleanly without auto-resuming on wake.
- **D-08:** **Lazy scan** on opening the tab plus a manual **Refresh** button, cached in **SQLite** with `mtime`/size validation so large libraries load instantly. Skip corrupt files and ignore symlinks resolving outside configured music directories.

### Local Music: UI, Folders & Cover Art (`LOCAL-01`)
- **D-09:** Dedicated Sidebar tab **`"Local"`** (`LocalMusicTab.tsx`), usable even when Spotify is offline or logged out.
- **D-10:** Scan **`~/Music`** and **`~/.local/share/Steam/steamapps/music/`** by default, plus a user-configurable list of extra folders in `Settings` (e.g. microSD card paths under `/run/media/...`).
- **D-11:** Group tracks via horizontal filter pills at the top: **`All Tracks` / `Albums` / `Artists` / `Folders`** (`flow-children="horizontal"`), plus a compact search bar with **no autofocus**.
- **D-12:** Show a clear **empty-state card** listing scanned folders, a **`"Scan / Refresh"`** button, and a button to jump directly to the folder settings in `Settings`.
- **D-13:** Reuse the existing **image cache proxy** (`IMAGE_CACHE_DIR` with LRU eviction) for extracted local covers, hashed on disk, capping individual embedded covers at **2 MB** (oversized embedded covers are skipped in favor of the placeholder).
- **D-14:** During local playback, Play/Pause/Prev/Next/Seek/Volume quick-chords work identically; **Like (`X` / chord)** is gracefully disabled with a short toast (`"Not available for local files"`); **Options (`Y`)** opens local actions (*Play Next*, *Reveal Path*, *Refresh Metadata*).

### Multi-Account: Data Isolation & Migration (`MULTI-01`)
- **D-15:** **Hybrid isolation** — **Per profile:** OAuth tokens (`0o600`), profile metadata (`display_name`, avatar, optional local `nickname`), liked cache, recently played, pinned playlists, search history, playlist folders, stats, and SQLite namespace (including the offline mutation outbox). **Shared (device-level):** audio/EQ settings, game soundtracks, local music library, chords, language/theme. — **Reversibility:** one-way — changing the profile storage/namespace layout after release requires migrating existing user tokens, caches, and outbox rows.
- **D-16:** **Seamless automatic migration** of existing `tokens.json` into the first/active profile on startup (preserving `0o600` permissions and backup) so current users are never logged out. — **Reversibility:** costly — alters on-disk token layout referenced by `config.py` and `privacy.py`.
- **D-17:** Deduplicate by unique Spotify **`user_id`** (re-authorizing the same account updates the existing profile in place); cap at **5 profiles**.
- **D-18:** Profile removal is guarded by a **confirmation modal**; removing the active profile deletes that profile's tokens/caches and automatically switches to the next valid profile (or login screen if none remain).
- **D-19:** **Factory Reset** clears all profiles and caches; **`backup.py` / Diagnostics Zip** export shared settings only and **always redact all profile tokens** (no secrets in exports).
- **D-20:** Namespace the **offline mutation outbox** by `profile_id` so queued offline mutations stay tied to the right account and sync only when that profile is active and online.
- **D-21:** `StorageDashboardCard` continues to show **total usage per category**, adding a subtle **per-profile breakdown only when 2+ profiles exist** so single-account users see no extra clutter.

### Multi-Account: Switcher UI & Engine Transition (`MULTI-01`)
- **D-22:** Compact **profile dropdown in QAM** (shown when 2+ profiles exist, or with `+ Add Account`) plus a full **Accounts management card in `Settings > General`** (Base64-proxied avatar, Switch, Re-auth, Remove, optional local nickname).
- **D-23:** On profile switch: **pause current Spotify playback**, clear in-memory API/library caches, swap backend token & reset `PlaybackStateMachine`, and refresh UI state — without hard-killing `librespot`/`spotify_client` unless required for auth.
- **D-24:** Add extra accounts by reusing the existing **QR / OAuth PKCE flow** in an **`"Add Account"`** mode; commit the new profile atomically only after `/me` succeeds (existing active session stays untouched on cancel or error).
- **D-25:** Show a short toast (`"Switched to {name}"`) and disabled state while switching; display Spotify `display_name` with an optional user-editable local `nickname`.

### Multi-Account: Steam User Linking (`MULTI-01`)
- **D-28:** Each Spotify profile can optionally be **linked to a Steam user account** registered on the Steam Deck / Steam Machine (discovered read-only from Steam's `loginusers.vdf` — e.g. `SteamID64`, `PersonaName`, `AccountName`, and `MostRecent` — reusing existing VDF parsing helpers where available). In `Settings > General` (Accounts management card), users can pick a Steam account to link/unlink per profile (1:1 mapping: linking a Steam user already bound to another Spotify profile moves the link cleanly). When Deckify detects a different active Steam user on startup or user-switch (via `loginusers.vdf` / Steam client info), it **automatically switches** to the linked Spotify profile (with a toast) if one exists; unlinked Steam users leave the current profile unchanged.

### Internationalization & Live Verification
- **D-26:** Add all new Phase 40 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()`.
- **D-27:** Add an isolated CDP verification module under `scripts/cdp-tests/` testing local music UI with temporary dummy MP3/FLAC fixtures in `/tmp` (cleaned up afterwards) and read-only multi-account checks without disturbing real user tokens.

### Agent's Discretion
- Exact SQLite table schema and indexes for local track metadata and per-profile namespacing.
- Exact `mpv` / `ffplay` / `gst-launch-1.0` IPC flags for pause/seek/position reporting.
- Exact visual styling of `LocalMusicTab.tsx` and the Accounts card using existing semantic CSS tokens (`--deckify-accent`, etc.).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase Requirements & Roadmap
- `.planning/ROADMAP.md` — Phase 40 scope (`LOCAL-01`, `MULTI-01`)
- `.planning/REQUIREMENTS.md` — Traceability and definitions for `LOCAL-01` and `MULTI-01`

### Project Constraints & Standards
- `GEMINI.md` — Hard platform invariants (pure-stdlib Python, Steam CEF CSP Base64 proxy, `flow-children="horizontal"`, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire isolation, live Steam Machine CDP verification rules)

### Prior Phase Context
- `.planning/phases/39-ui-ux-revamp-settings-overhaul-qam-polish/39-CONTEXT.md` — Decomposed `SettingsTab` categories (`GeneralCategory.tsx`, `SystemStorageCategory.tsx`), `StorageDashboardCard`, and 9-locale i18n convention

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/core/config.py` — Manages `TOKENS_FILE` (`tokens.json`), `0o600` atomic token writes, and `v1 -> v2` migration patterns.
- `py_modules/core/privacy.py` — Factory reset teardown, redaction rules, and `export_diagnostics_zip`.
- `py_modules/core/storage.py` — SQLite WAL `StorageService` with `quick_check` quarantine, LRU/TTL eviction, and `cache_quota_mb`.
- `py_modules/domains/playback/fsm.py` — Deterministic `PlaybackStateMachine` SSOT for active playback state.
- `py_modules/integrations/images/proxy.py` — Base64 image proxy and `IMAGE_CACHE_DIR` LRU cache.
- `py_modules/integrations/spotify/oauth_server.py` & `auth.py` — Existing QR / OAuth PKCE server and token lifecycle.
- `src/features/settings/GeneralCategory.tsx` & `StorageDashboardCard.tsx` — Phase 39 settings category and storage dashboard integration points.
- `src/app/qam/QuickAccessMenu.tsx` — QAM panel for the compact profile switcher dropdown.

### Established Patterns
- All horizontal pill/button groups MUST use `flow-children="horizontal"` (never `"row"`).
- All frontend RPC calls go through `src/core/rpcClient.ts` (aligned 1:1 with `RPC_SPECS` and `main.Plugin`).
- All external subprocesses must strip `LD_LIBRARY_PATH` (`os.environ.pop("LD_LIBRARY_PATH", None)`).
- All PipeWire sink-input queries must explicitly exclude `steamwebhelper` and `Chromium`.

### Integration Points
- `py_modules/domains/playback/` — Local audio player manager, `PlaybackStateMachine` source arbitration, and suspend-bookmark hooks.
- `py_modules/core/config.py` & `py_modules/core/storage.py` — Multi-account profile registry, `tokens.json` migration, and `profile_id` namespacing.
- `src/app/modal/DeckifyExpandedModal.tsx` & `src/app/sidebar/` — Register `"Local"` tab (`LocalMusicTab.tsx`).
- `src/core/rpcClient.ts` & `py_modules/contracts/rpc.py` — Typed RPC contracts for local library scanning/playback and profile management.

</code_context>

<specifics>
## Specific Ideas

- Reuse existing Deckify UI patterns (empty states, filter pills, confirmation modals, toast feedback) so `LocalMusicTab` and the Multi-Account switcher feel native to the Phase 39 UI overhaul.
- Keep `StorageDashboardCard` clean for single-account users by showing per-profile breakdowns only when 2+ profiles exist.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 40-Local Music Library & Multi-Account Switcher*
*Context gathered: 2026-12-13*
