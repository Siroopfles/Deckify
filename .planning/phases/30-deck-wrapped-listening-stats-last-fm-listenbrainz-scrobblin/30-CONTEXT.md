# Phase 30: "Deck Wrapped" Listening Stats, Last.fm / ListenBrainz Scrobbling & Profile Backup - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver `STATS-01` and the Profile Backup portion of `STATS-02` (Last.fm / ListenBrainz scrobbling was explicitly **skipped** by the user during discussion):
1. **"Deck Wrapped" / Listening Stats (`StatsTab.tsx`):** A dedicated listening analytics view displaying total listening time, top music tracks and artists, separate podcast show/episode stats, and **Top Game + Soundtrack Pairings** (including a *"SteamOS / No Game"* entry for non-gaming listening), recorded via monotonic wall-clock playback duration (`accumulated_play_ms`) correlated with `active_game_app_id`.
2. **1-Click JSON Profile Backup & Restore:** Export and import timestamped, secret-redacted JSON profile backups (`~/.config/deckify/backups/`) containing all Deckify settings, game soundtrack & per-game EQ profiles, custom 10-band EQ presets, per-track lyric offsets, pinned playlists, playlist folders, chord bindings, and local Deck Wrapped listening stats — with Replace vs Merge restore options and strict exclusion of OAuth tokens and runtime-only state.

</domain>

<decisions>
## Implementation Decisions

### Deck Wrapped & StatsTab UX (`STATS-01`)
- **D-01:** Place the **"Deck Wrapped"** (`StatsTab`) navigation entry under the **Library** section in `Sidebar.tsx` (alongside Discovery, Playlists, and Recently Played), and add `"stats"` to `ViewMode` in `src/types.ts`.
- **D-02:** Provide a horizontal **Week / Month / All Time** filter bar (`flow-children="horizontal"`) at the top of `StatsTab.tsx`, backed by daily-bucketed local JSON persistence so time-windowed aggregations remain fast and accurate.
- **D-03:** Make `StatsTab.tsx` cards and rows interactive: pressing `A` on a top track or game-pairing track plays it immediately (with `X` opening `TrackActionModal`), pressing `A` on a top artist opens the Artist detail view, and **Top Game + Soundtrack Pairings** display the Steam/Non-Steam game name and local grid artwork (reusing `SoundtrackManager` VDF/grid cache).
- **D-04:** Track both music and podcasts via monotonic wall-clock playback duration (`accumulated_play_ms`, immune to seek-bar scrubbing), **separated cleanly** in `StatsTab.tsx` (e.g., dedicated Music Top Tracks/Artists sections vs Podcast Shows/Episodes breakdown, plus combined total listening time).
- **D-05:** Include **"SteamOS / No Game"** as a dedicated card/entry in *Top Game + Soundtrack Pairings* alongside active Steam and Non-Steam games (`active_game_app_id`) so users can see how much they listen outside of games.
- **D-06:** Include a **"Reset Stats"** button in `StatsTab.tsx` (and/or `SettingsTab.tsx`) guarded by a confirmation modal with initial controller focus on **"Cancel"**.
- **D-07:** Provide an **opt-out toggle** (`stats_tracking_enabled`, default `true`) in `SettingsTab.tsx` (and/or `StatsTab.tsx`) so users can disable local listening stats tracking at any time (immediately halting `accumulated_play_ms` recording without deleting existing stats unless they choose Reset Stats).

### Last.fm & ListenBrainz Scrobbling (`STATS-02` Scrobbling — Skipped)
- **D-08:** **Skipped by user decision.** Last.fm and ListenBrainz scrobbling (and the offline scrobble retry queue) are excluded from Phase 30 scope because Last.fm already provides native cloud Spotify linking. Phase 30 focuses exclusively on **Deck Wrapped (`StatsTab`)** and **JSON Profile Backup/Restore**.

### Profile Backup & Restore UX (`STATS-02`)
- **D-09:** Store timestamped JSON backups (`deckify-backup-YYYYMMDD-HHMMSS.json`) in `~/.config/deckify/backups/`, with a controller-friendly backup manager in `SettingsTab.tsx` offering 1-click **"Create Backup"** and a selectable list of existing backups to **Restore** or **Delete**.
- **D-10:** When restoring a backup JSON, open a confirmation modal (initial focus on **"Cancel"**) showing the backup timestamp and contents summary, and offer a **Replace vs Merge** choice (Replace overwrites backed-up settings/stats cleanly; Merge merges game profiles, custom EQ presets, lyric offsets, pinned playlists, and stats into the current configuration).
- **D-11:** Include **Deck Wrapped listening stats** in the JSON profile backup alongside Deckify settings, `game_audio_profiles`, custom 10-band EQ presets (`eq_custom_bands`), per-track lyric offsets, `pinned_playlists`, `playlist_folders`, and `gamepad_chord_bindings`.
- **D-12:** Enforce **strict secret redaction** on export and **safe live reload** on import: strip `access_token`, `refresh_token`, `spotify_client_id`, and runtime-only `active_game_override_snapshot`; validate/clamp all imported fields through `py_modules/common.py` sanitizers; check target-device path validity (e.g., warn and fall back if `offline_storage_path` does not exist on the target Steam Deck / Steam Machine); and apply EQ, chords, and theme live without requiring a Decky Loader restart.

### the agent's Discretion
- Exact backend storage schema and daily-bucket compaction/retention strategy for `~/.config/deckify/listening_stats.json` (or `DECKY_PLUGIN_SETTINGS_DIR/listening_stats.json`).
- Exact minimum play-duration threshold (if any) for incrementing play counts vs accumulating `accumulated_play_ms` on every played second, and exact debounce/flush interval for persisting stats atomically to disk.
- Exact visual layout of `StatsTab.tsx` hero summary cards, podcast breakdown section, and Backup Manager modal/card in `SettingsTab.tsx`.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Roadmap & Requirements
- `.planning/ROADMAP.md` — Phase 30 goal, dependencies, and success criteria
- `.planning/REQUIREMENTS.md` — `STATS-01` and `STATS-02` requirement definitions

### Existing Settings, Soundtrack, Sidebar & Modal Implementation
- `py_modules/common.py` — `DEFAULT_SETTINGS`, `_load_settings`, `_save_settings`, `_sanitize_*` validators, and `DECKY_PLUGIN_SETTINGS_DIR`
- `py_modules/soundtrack.py` — `SoundtrackManager`, `_active_game_app_id`, VDF game name & grid artwork resolution
- `main.py` — Playback polling loop (`_poll_api_loop`), `LibrespotEventServer` event hooks, `get_status`, and settings RPCs
- `src/components/common/Sidebar.tsx` — Sidebar navigation groups (`Library`, `Control`) and `SidebarBtn`
- `src/components/DeckifyExpandedModal.tsx` — `ViewMode` tab routing, `TrackActionModal` / Artist drill-down handlers
- `src/components/tabs/SettingsTab.tsx` — Settings cards, confirmation modal patterns, and `vgp_oncancel` focus restoration
- `src/types.ts` — `ViewMode`, `DeckifySettings`, `StatusResponse`, `TrackItem`, `GameAudioProfile`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/soundtrack.py`: `SoundtrackManager` already tracks `_active_game_app_id`, resolves Steam & Non-Steam game names from VDFs (`_resolve_app_name`), and resolves local grid cover artwork.
- `py_modules/common.py`: Atomic JSON persistence (`_save_settings`) and sanitization helpers (`_sanitize_chord_bindings`, `_sanitize_pinned_playlists`, `_validate_eq_bands` in `main.py`).
- `src/components/common/InteractiveRow.tsx` & `DeckifyImage.tsx`: Controller-safe list rows with `focusHalo` and Base64 CSP image proxy.
- `src/components/DeckifyExpandedModal.tsx`: Existing `onPlayTrack`, `onOpenActions` (`TrackActionModal`), and Artist drill-down callbacks that `StatsTab.tsx` can reuse directly.

### Established Patterns
- Monotonic wall-clock tracking (`time.monotonic()`) avoids seek-bar scrubbing distortion and system clock jumps.
- Horizontal filter pills and action bars in GamepadUI MUST use `<Focusable flow-children="horizontal">` with `width: "auto"` / `flexShrink: 0`.
- Destructive or overwrite confirmation modals focus **"Cancel"** initially and restore focus on `B` (`vgp_oncancel`).
- Blocking file I/O in Python RPCs runs off the asyncio event loop via `await _exec(...)`.

### Integration Points
- `main.py` & new `py_modules/stats.py` (or `stats.py` + `backup.py`): Monotonic playback accumulator hooked into playback state transitions and `_poll_api_loop`, plus RPCs (`get_listening_stats`, `reset_listening_stats`, `create_profile_backup`, `list_profile_backups`, `restore_profile_backup`, `delete_profile_backup`).
- `src/components/tabs/StatsTab.tsx`, `src/components/common/Sidebar.tsx`, `src/components/DeckifyExpandedModal.tsx`, `src/components/tabs/SettingsTab.tsx`, and `src/types.ts`.

</code_context>

<specifics>
## Specific Ideas

- User specifically requested:
  - Count both music and podcasts in Deck Wrapped, **separated cleanly** in the UI rather than mixing podcast episodes into Top Music Tracks/Artists.
  - Include **"SteamOS / No Game"** as its own card in *Top Game + Soundtrack Pairings* so non-gaming listening is visible.
  - Skip Last.fm and ListenBrainz scrobbling completely in Phase 30.
  - Offer **Replace vs Merge** on JSON profile backup restore, and include Deck Wrapped listening stats in backups.

</specifics>

<deferred>
## Deferred Ideas

- **Official Spotify Wrapped Launcher / Viewer:** A separate, accessible entry to open Spotify's seasonal official Wrapped experience (e.g., via CDP / QR / deep-link), kept distinct from local Deck Wrapped stats as its own future feature/phase.
- **Last.fm & ListenBrainz Scrobbling + Offline Retry Queue:** Explicitly skipped from Phase 30 by user request (Last.fm already supports cloud Spotify linking).

### Reviewed Todos (not folded)
- `2026-11-21-investigate-decky-loader-breakage-after-steam-update.md` — Keyword match on `steam, deck, deckify`; unrelated to Phase 30 Deck Wrapped Listening Stats & Profile Backup.

</deferred>

---

*Phase: 30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin*
*Context gathered: 2026-12-02*
