# Phase 30: "Deck Wrapped" Listening Stats & Profile Backup - Research

**Researched:** 2026-12-02
**Domain:** Local monotonic listening analytics (SteamOS GamepadUI + Python backend) & secret-redacted JSON profile backup/restore
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Place the **"Deck Wrapped"** (`StatsTab`) navigation entry under the **Library** section in `Sidebar.tsx` (alongside Discovery, Playlists, and Recently Played), and add `"stats"` to `ViewMode` in `src/types.ts`.
- **D-02:** Provide a horizontal **Week / Month / All Time** filter bar (`flow-children="horizontal"`) at the top of `StatsTab.tsx`, backed by daily-bucketed local JSON persistence so time-windowed aggregations remain fast and accurate.
- **D-03:** Make `StatsTab.tsx` cards and rows interactive: pressing `A` on a top track or game-pairing track plays it immediately (with `X` opening `TrackActionModal`), pressing `A` on a top artist opens the Artist detail view, and **Top Game + Soundtrack Pairings** display the Steam/Non-Steam game name and local grid artwork (reusing `SoundtrackManager` VDF/grid cache).
- **D-04:** Track both music and podcasts via monotonic wall-clock playback duration (`accumulated_play_ms`, immune to seek-bar scrubbing), **separated cleanly** in `StatsTab.tsx` (e.g., dedicated Music Top Tracks/Artists sections vs Podcast Shows/Episodes breakdown, plus combined total listening time).
- **D-05:** Include **"SteamOS / No Game"** as a dedicated card/entry in *Top Game + Soundtrack Pairings* alongside active Steam and Non-Steam games (`active_game_app_id`) so users can see how much they listen outside of games.
- **D-06:** Include a **"Reset Stats"** button in `StatsTab.tsx` (and/or `SettingsTab.tsx`) guarded by a confirmation modal with initial controller focus on **"Cancel"**.
- **D-07:** Provide an **opt-out toggle** (`stats_tracking_enabled`, default `true`) in `SettingsTab.tsx` (and/or `StatsTab.tsx`) so users can disable local listening stats tracking at any time (immediately halting `accumulated_play_ms` recording without deleting existing stats unless they choose Reset Stats).
- **D-08:** **Skipped by user decision.** Last.fm and ListenBrainz scrobbling (and the offline scrobble retry queue) are excluded from Phase 30 scope because Last.fm already provides native cloud Spotify linking. Phase 30 focuses exclusively on **Deck Wrapped (`StatsTab`)** and **JSON Profile Backup/Restore**.
- **D-09:** Store timestamped JSON backups (`deckify-backup-YYYYMMDD-HHMMSS.json`) in `~/.config/deckify/backups/`, with a controller-friendly backup manager in `SettingsTab.tsx` offering 1-click **"Create Backup"** and a selectable list of existing backups to **Restore** or **Delete**.
- **D-10:** When restoring a backup JSON, open a confirmation modal (initial focus on **"Cancel"**) showing the backup timestamp and contents summary, and offer a **Replace vs Merge** choice (Replace overwrites backed-up settings/stats cleanly; Merge merges game profiles, custom EQ presets, lyric offsets, pinned playlists, and stats into the current configuration).
- **D-11:** Include **Deck Wrapped listening stats** in the JSON profile backup alongside Deckify settings, `game_audio_profiles`, custom 10-band EQ presets (`eq_custom_bands`), per-track lyric offsets, `pinned_playlists`, `playlist_folders`, and `gamepad_chord_bindings`.
- **D-12:** Enforce **strict secret redaction** on export and **safe live reload** on import: strip `access_token`, `refresh_token`, `spotify_client_id`, and runtime-only `active_game_override_snapshot`; validate/clamp all imported fields through `py_modules/common.py` sanitizers; check target-device path validity (e.g., warn and fall back if `offline_storage_path` does not exist on the target Steam Deck / Steam Machine); and apply EQ, chords, and theme live without requiring a Decky Loader restart.

### the agent's Discretion
- Exact backend storage schema and daily-bucket compaction/retention strategy for `~/.config/deckify/listening_stats.json` (or `DECKY_PLUGIN_SETTINGS_DIR/listening_stats.json`).
- Exact minimum play-duration threshold (if any) for incrementing play counts vs accumulating `accumulated_play_ms` on every played second, and exact debounce/flush interval for persisting stats atomically to disk.
- Exact visual layout of `StatsTab.tsx` hero summary cards, podcast breakdown section, and Backup Manager modal/card in `SettingsTab.tsx`.

### Deferred Ideas (OUT OF SCOPE)
- **Official Spotify Wrapped Launcher / Viewer:** A separate, accessible entry to open Spotify's seasonal official Wrapped experience (e.g., via CDP / QR / deep-link), kept distinct from local Deck Wrapped stats as its own future feature/phase.
- **Last.fm & ListenBrainz Scrobbling + Offline Retry Queue:** Explicitly skipped from Phase 30 by user request (Last.fm already supports cloud Spotify linking).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| STATS-01 | User can browse a dedicated *"Deck Wrapped" / Listening Stats* view (`StatsTab.tsx`) displaying total listening time, top tracks/artists on Steam Deck, and **Top Game + Soundtrack Pairings** tracked via monotonic wall-clock playback duration (`accumulated_play_ms`) correlated with `active_game_app_id`. | `py_modules/stats.py` monotonic accumulator hooked into `main.py:_poll_playback`, `SoundtrackManager._active_game_app_id`, `vdf_parser.get_installed_games()` grid artwork, daily-bucketed `listening_stats.json`, `StatsTab.tsx` under `Library` in `Sidebar.tsx`. |
| STATS-02 | *(Scoped per D-08 to Profile Backup)* Export or import a secret-redacted 1-click JSON backup of all Deckify settings, game soundtrack profiles, custom EQ presets, per-track lyric offsets, pinned playlists, and local Deck Wrapped listening stats. *(Last.fm / ListenBrainz scrobbling skipped per D-08.)* | `py_modules/backup.py` managing `DECK_HOME/.config/deckify/backups/deckify-backup-YYYYMMDD-HHMMSS.json`, secret redaction (`_INTERNAL_SETTING_KEYS` + `spotify_client_id`), Replace vs Merge import with `py_modules/common.py` sanitizers, path validation, and live reload. |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Steam CEF Content Security Policy:** Steam GamepadUI blocks direct external image URLs (`https://i.scdn.co/`, `https://cdn.cloudflare.steamstatic.com/`). All external cover art and Steam grid URLs in `StatsTab.tsx` MUST render via `DeckifyImage` (`get_image` base64 proxy), while Non-Steam local grid covers already resolve to `data:image/...;base64,...` URIs via `vdf_parser.py` [VERIFIED: py_modules/vdf_parser.py:201,246-253,292].
- **SteamOS GamepadUI Navigation:** Horizontal filter bars and action button rows MUST use `<Focusable flow-children="horizontal">` with `width: "auto"` / `minWidth: "auto"` / `flexShrink: 0` on `DialogButton`s (`flow-children="row"` causes vertical focus jumps). Confirmation modals MUST focus `"Cancel"` initially and restore focus on `B` (`vgp_oncancel` + `onCancelButton`).
- **Decky Loader Sandbox & Root Execution:** Decky Loader runs `main.py` as `root` with `__name__ == "_"`. Always resolve `~/.config/deckify/` via `DECK_HOME` (`os.path.join(DECK_HOME, ".config", "deckify", ...)`), never `os.path.expanduser("~")`, and use `sys.modules.get(__name__)` with fallback.
- **No New External Dependencies:** Zero new npm or pip packages (`v0.7` roadmap constraint) [VERIFIED: .planning/STATE.md:234].
- **Live Steam Machine Verification:** After building, verify via `scripts/steam-machine-test.ps1 -Build` and add a modular CDP test suite (`scripts/cdp-tests/11-stats-and-backup.mjs`, plus `"Deck Wrapped"` in `02-tabs-and-dpad.mjs`) bundled via `node scripts/build-cdp-bundle.mjs`.

## Summary

Phase 30 delivers two cohesive, zero-dependency subsystems: local **"Deck Wrapped" listening analytics** (`STATS-01`) and **1-click secret-redacted JSON Profile Backup & Restore** (`STATS-02`, with Last.fm / ListenBrainz scrobbling explicitly excluded per D-08).

In the backend, `main.py:_poll_playback` already tracks exact playback state transitions (`_poll_play_state`, `_poll_track_id`, `_track_meta` with `media_type` distinguishing music tracks from `"episode"`/`"chapter"`/`"audiobook"`, and `self._soundtrack_manager._active_game_app_id`). Hooking a new `StatsTracker` (`py_modules/stats.py`) into `_poll_playback` and `_unload` lets Deckify accumulate `accumulated_play_ms` using `time.monotonic()` deltas whenever `is_playing` is `True` and `stats_tracking_enabled` is `True`. Storing stats in daily `YYYY-MM-DD` buckets in `DECK_HOME/.config/deckify/listening_stats.json` makes Week (7d), Month (30d), and All Time aggregations instantaneous without keeping unbounded raw event logs.

For Profile Backup (`py_modules/backup.py`), all user configuration already lives in `SETTINGS_FILE` (`settings.json`, including `game_audio_profiles`, `eq_custom_bands`, `pinned_playlists`, `playlist_folders`, `gamepad_chord_bindings`), `LYRICS_OFFSETS_FILE` (`lyrics_offsets.json`), and `listening_stats.json`. Exporting strips `_INTERNAL_SETTING_KEYS` (`access_token`, `refresh_token`, `token_expires_at`, `active_game_override_snapshot`) plus `spotify_client_id`, and importing validates/clamps every field through existing `py_modules/common.py` sanitizers, `_validate_eq_bands`, `SoundtrackManager._sanitize_profile`, and `lyrics_offsets.set_track_offset` before triggering live EQ/theme/chord/status reload.

**Primary recommendation:** Implement `py_modules/stats.py` and `py_modules/backup.py` as self-contained, thread-safe, atomic-JSON modules wired to `main.py` RPCs, and build `StatsTab.tsx` + `BackupManagerCard` (in `SettingsTab.tsx`) reusing `InteractiveRow`, `DeckifyImage`, `vdf_parser.get_installed_games()`, and `DeckifyExpandedModal`'s existing playback/artist/action callbacks.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Monotonic playback time & game correlation | API / Backend (`py_modules/stats.py`, `main.py`) | — | `_poll_playback` & `SoundtrackManager._active_game_app_id` run continuously in Python even when UI modal is closed |
| Daily-bucketed stats persistence & aggregation | Database / Storage (`listening_stats.json`) | API / Backend (`py_modules/stats.py`) | Atomic `0o600` JSON writes via `_exec` off the asyncio event loop |
| Steam/Non-Steam game name & grid artwork lookup | API / Backend (`vdf_parser.py`, `SoundtrackManager`) | Browser / Client (`DeckifyImage`) | Local VDF/grid files live on host filesystem; Steam CDN URLs require backend `get_image` base64 proxy |
| Deck Wrapped UI, time-range filter, interactive rows | Browser / Client (`StatsTab.tsx`, `Sidebar.tsx`) | — | Controller-navigable React UI reusing `onPlayTrack`, `onOpenActions`, `onOpenArtist`, `onOpenShow` |
| Secret-redacted JSON export/import & sanitization | API / Backend (`py_modules/backup.py`, `common.py`) | Database / Storage (`backups/*.json`) | Secrets (`access_token`, `refresh_token`, `spotify_client_id`) must never leave backend or enter backups |
| Backup Manager UI & Replace/Merge confirmation | Browser / Client (`SettingsTab.tsx`) | — | Confirmation modals with `Cancel` initial focus and `refreshStatus()` live reload |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Python stdlib (`time`, `json`, `os`, `datetime`, `threading`, `re`) | 3.11+ / 3.14 | Monotonic accumulator, atomic JSON persistence, date bucketing, backup sanitization | Zero external dependencies; matches existing `py_modules/lyrics_offsets.py` and `py_modules/common.py` [VERIFIED: py_modules/lyrics_offsets.py:1-10] |
| React + `@decky/ui` + `@decky/api` | React 19.x / 4.11.1 / 1.1.3 | `StatsTab.tsx`, `BackupManagerCard`, `Focusable`, `DialogButton`, `callable` RPCs | Project UI standard [VERIFIED: package.json:30,47] |
| `react-icons/fa` | 5.5.0 | Sidebar & tab icons (`FaChartBar` / `FaTrophy` / `FaDownload` / `FaUpload` / `FaTrash`) | Already bundled in dependencies [VERIFIED: package.json:49] |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `py_modules/vdf_parser.py` | internal | `get_installed_games()` for Steam & Non-Steam game names and `icon_url` grid covers | Resolving `active_game_app_id` in Top Game + Soundtrack Pairings [VERIFIED: py_modules/vdf_parser.py:297-302] |
| `py_modules/lyrics_offsets.py` | internal | `load_track_offsets()` / `set_track_offset()` for `lyrics_offsets.json` | Including/restoring per-track lyric offsets in profile backups [VERIFIED: py_modules/lyrics_offsets.py:50-70] |

**Installation:** No new packages required (`0` new npm or pip dependencies).

## Package Legitimacy Audit

No external packages are installed in Phase 30 (zero new npm/pip dependencies per milestone architecture [VERIFIED: .planning/STATE.md:234]).

## Architecture Patterns

### System Architecture Diagram

```text
  [Spotify Poll / Librespot]          [SoundtrackManager]
             │                                 │
   is_playing, track_meta,             _active_game_app_id
   media_type (track/episode)           (int | None -> "0")
             │                                 │
             └──────────────┬──────────────────┘
                            ▼
            StatsTracker (py_modules/stats.py)
            - time.monotonic() delta (clamped)
            - stats_tracking_enabled guard
            - debounced flush + _unload() flush
                            │
                            ▼
       ~/.config/deckify/listening_stats.json
       (daily YYYY-MM-DD buckets: music, podcasts, games)
                            │
        ┌───────────────────┴───────────────────┐
        ▼                                       ▼
  get_listening_stats(range)          ProfileBackupManager (py_modules/backup.py)
  + vdf_parser.get_installed_games()  - Export: settings + offsets + stats (REDACT secrets)
        │                             - Import: Replace vs Merge + sanitize + live reload
        ▼                                       │
  StatsTab.tsx (Library -> Deck Wrapped)        ▼
  - Week / Month / All Time pills     ~/.config/deckify/backups/deckify-backup-*.json
  - Music vs Podcasts vs Game Pairings        ▲
  - Play (A) / Options (X) / Artist (A)       │
                                      SettingsTab.tsx (BackupManagerCard)
```

### Recommended Project Structure
```text
py_modules/
├── stats.py                # StatsTracker, daily buckets, aggregation, reset
└── backup.py               # Profile backup export, list, delete, restore (Replace/Merge)
src/components/tabs/
├── StatsTab.tsx            # Deck Wrapped view (Week/Month/All Time, Music, Podcasts, Game Pairings)
└── BackupManagerCard.tsx   # SettingsTab backup list + Create/Restore/Delete + Replace/Merge modal
tests/
├── test_stats.py           # Unit tests for monotonic accumulator, bucketing, reset, opt-out
└── test_backup.py          # Unit tests for redaction, path traversal, Replace/Merge, sanitizers
src/components/tabs/
└── StatsTab.test.tsx       # Vitest tests for StatsTab rendering, filters, interactive callbacks
scripts/cdp-tests/
└── 11-stats-and-backup.mjs # Live Steam Machine CDP verification for Deck Wrapped & Backup Manager
```

### Pattern 1: Monotonic Wall-Clock Listening Accumulator (`py_modules/stats.py`)
**What:** Track listening duration using `time.monotonic()` deltas rather than `progress_ms`, so seek-bar scrubbing, fast-forwarding, or podcast `1.5x` speed changes never inflate or corrupt listening time.
**When to use:** Called from `main.py:_poll_playback` on every poll cycle (and on track change / stop / `_unload`).
**How it works:**
- Maintain in-memory state: `_last_tick_mono: float | None`, `_last_track_key: str | None`, `_last_meta: dict | None`, `_last_app_id: int | None`, `_dirty: bool`, `_last_flush_mono: float`.
- When `stats_tracking_enabled` is `False` (D-07): immediately clear `_last_tick_mono = None` and return without recording.
- When `is_playing` is `True` and `track_id` is non-empty:
  - If `_last_tick_mono is not None` and `_last_track_key == current_track_key`:
    - Compute `delta_ms = int((now_mono - _last_tick_mono) * 1000)`.
    - Clamp `delta_ms` to `[0, MAX_TICK_DELTA_MS]` (e.g., `60_000` ms = 60s) so a Steam Deck suspend/resume gap between polls never records hours of phantom listening!
    - Attribute `delta_ms` to today's local date bucket (`datetime.now().strftime("%Y-%m-%d")`), separated into:
      - `music` (`tracks` keyed by `track_id`, `artists` keyed by `artist_id or artist_name`) vs `podcasts` (`episodes` keyed by `track_id`, `shows` keyed by `show_name` / `show_id`) based on `media_type in ("episode", "chapter", "audiobook")` or URI prefix `spotify:episode:`/`spotify:chapter:` [VERIFIED: main.py:2608-2610].
      - `games` keyed by `str(active_game_app_id)` when `active_game_app_id` is an `int`, or `"0"` (representing `"SteamOS / No Game"` per D-05). Store `total_ms` and per-track/context play time under each game so Top Game + Soundtrack Pairings can show both total game listening time and the top track/soundtrack played during that game.
  - Increment `play_count` once per track session after accumulating at least `PLAY_COUNT_THRESHOLD_MS` (e.g., `10_000` ms = 10s of actual monotonic playback) so rapid track skipping does not inflate play counts.
- Flush dirty stats atomically (`_save_json_atomic` with `0o600` permissions) every `30s` (`FLUSH_INTERVAL_S = 30.0`), on track/play-state stop transitions, and in `Plugin._unload()`.

### Pattern 2: Daily-Bucketed JSON Persistence & Aggregation
**What:** Store stats in `os.path.join(DECK_HOME, ".config", "deckify", "listening_stats.json")` using `{"version": 1, "days": {"YYYY-MM-DD": {...}}}`.
**Why:**
- `"week"` aggregates the last 7 calendar days (`today - 6 days .. today`).
- `"month"` aggregates the last 30 calendar days (`today - 29 days .. today`).
- `"all_time"` aggregates all days in `days` (plus an optional `"archive"` bucket if compacting days older than 365 days).
- Keeping `days` as a dict keyed by `"YYYY-MM-DD"` keeps individual day objects small, makes time-window filtering `O(days_in_window)` in Python, and merges cleanly during Backup Merge restore (`bucket[k] += imported[k]`).

### Pattern 3: Secret-Redacted Profile Backup & Restore (`py_modules/backup.py`)
**What:** Export and import `DECK_HOME/.config/deckify/backups/deckify-backup-YYYYMMDD-HHMMSS.json`.
**Key rules (D-09..D-12):**
1. **Strict Secret Redaction on Export:**
   - Start from `plugin._settings` and strip all `_INTERNAL_SETTING_KEYS` (`access_token`, `refresh_token`, `token_expires_at`, `active_game_override_snapshot` [VERIFIED: main.py:84-89]) PLUS `"spotify_client_id"` (D-12) and `"spotify_folder_tree"` (large transient cache).
   - Include: sanitized settings (including `game_audio_profiles`, `eq_custom_bands`, `pinned_playlists`, `playlist_folders`, `gamepad_chord_bindings`), `lyrics_offsets` (`lyrics_offsets.load_track_offsets()`), and `listening_stats` (`stats_tracker.export_data()`).
   - Include metadata header: `schema_version: 1`, `created_at` (ISO-8601), `deckify_version`, and `summary` (counts of game profiles, pinned playlists, lyric offsets, listening hours) so `list_profile_backups` can display a rich summary without parsing huge files on every render.
2. **Filename Security (Path Traversal Prevention):**
   - Validate `filename` in `restore_profile_backup` and `delete_profile_backup` against `^deckify-backup-\d{8}-\d{6}(?:-[A-Za-z0-9_-]+)?\.json$` (or `os.path.basename` + `os.path.realpath` prefix check inside `BACKUPS_DIR`) and reject symlinks (`O_NOFOLLOW` / `os.path.islink`).
3. **Replace vs Merge on Restore (D-10):**
   - **Replace:** Build new settings from `copy.deepcopy(DEFAULT_SETTINGS)` + imported settings (validated via `_load_settings_dict` / `common.py` sanitizers), **preserving** the current device's `access_token`, `refresh_token`, `token_expires_at`, `spotify_client_id`, and `active_game_override_snapshot`. Replace `lyrics_offsets.json` and `listening_stats.json` with imported data.
   - **Merge:** Keep current settings as base; merge `game_audio_profiles` (by `app_id` key), `pinned_playlists` (deduplicated by `uri`, capped at `MAX_PINNED_PLAYLISTS = 4`), `playlist_folders` (deduplicated by `id`), `gamepad_chord_bindings` (non-empty imported bindings merged without chord collisions via `_sanitize_chord_bindings`), `eq_custom_bands` (if imported is non-flat or current is flat, validated via `_validate_eq_bands`), `lyrics_offsets` (imported keys merged over current), and `listening_stats` (daily buckets summed per entity, taking `max` for `last_played_at`).
   - **Target-Device Path Validation (D-12):** Check `offline_storage_path`: if the imported path does not exist on the target filesystem (`not os.path.isdir(path)`), fall back to `SPOTIFY_CLIENT_CACHE_DIR` (or current valid path) and return a `warnings: [...]` list to the frontend so a toast/banner informs the user.
   - **Live Reload (D-12):** After saving `settings.json`, `lyrics_offsets.json`, and `listening_stats.json`:
     - Re-apply global EQ via `plugin._equalizer_manager` (if no active game override is running).
     - Emit `"settings_updated"` (or have frontend call `refreshStatus()` which updates `syncNotificationSettings` in `src/index.tsx:247-249` for chords, pinned playlists, and `accent_theme`, and `themeBus`).

### Pattern 4: Controller-Safe `StatsTab.tsx` & `DeckifyExpandedModal.tsx` Hook Ordering
- **CRITICAL (`DeckifyExpandedModal.tsx`):** Every prior phase in `STATE.md` notes: *append new `useState` hooks at the end of existing `useState` declarations* (or manage `StatsTab` local state inside `StatsTab.tsx`) so existing hook slot indices in `DeckifyExpandedModal.test.tsx` are never shifted! Keeping stats state (`timeRange`, `statsData`, `loading`, `showResetModal`) inside `StatsTab.tsx` completely avoids shifting `DeckifyExpandedModal`'s hook slots.
- **Interactive Rows (D-03):**
  - Top Music Tracks & Game-Pairing Tracks: use `InteractiveRow` with `onClick={() => onPlayTrack(track.uri)}` (`A` plays immediately), `onSecondaryAction` / `X` button opening `onOpenActions(track)` (`TrackActionModal`), and `onFocus={() => onFocusTrack(track)}`.
  - Top Artists: `onClick={() => onOpenArtist({ id: artist.id, name: artist.name, image_url: artist.image_url })}`.
  - Podcast Shows/Episodes: `onClick={() => onPlayTrack(ep.uri)}` / `onOpenShow` when `show_id` is available.
  - Game Pairings: render Steam/Non-Steam game artwork via `DeckifyImage` (Steam CDN URLs) or `<img>` directly for `data:image/...` URIs, with a fallback gamepad icon (`FaGamepad` / `FaSteam`) for `"SteamOS / No Game"` (`app_id === 0` or `null`).

### Anti-Patterns to Avoid
- **Using `os.path.expanduser("~/.config/deckify")`:** Decky runs as `root`; `~` resolves to `/root`. Always use `DECK_HOME` from `py_modules/common.py`.
- **Tracking `progress_ms` deltas:** Seek-bar scrubbing or podcast speed changes (`2.0x`) corrupt `progress_ms` deltas. Always use `time.monotonic()` wall-clock deltas clamped to a safe ceiling (`<= 60s`).
- **Using `flow-children="row"` for the Week/Month/All Time filter bar:** Causes vertical focus jumps in SteamOS GamepadUI. Always use `flow-children="horizontal"` with `width: "auto"` on buttons.
- **Exposing secrets in backups:** Never export `access_token`, `refresh_token`, `token_expires_at`, `spotify_client_id`, or `active_game_override_snapshot`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Steam & Non-Steam game names / grid art | Custom VDF parser | `py_modules/vdf_parser.get_installed_games()` + `SoundtrackManager._resolve_app_name()` | Already handles Steam `libraryfolders.vdf`, Non-Steam `shortcuts.vdf`, 30s caching, and `O_NOFOLLOW` local grid Base64 resolution [VERIFIED: py_modules/vdf_parser.py:221-302] |
| Base64 image proxy for Steam CDN covers | Custom `fetch` / `<img>` | `<DeckifyImage>` + backend `get_image` | Steam CEF CSP blocks external URLs (`i.scdn.co`, `cdn.cloudflare.steamstatic.com`) [VERIFIED: GEMINI.md] |
| Settings validation & clamping | Ad-hoc `if/else` in backup import | `py_modules/common._load_settings` / `_sanitize_pinned_playlists` / `_sanitize_chord_bindings` + `main._validate_eq_bands` | Already handles all edge cases, bounds, and types [VERIFIED: py_modules/common.py:238-320, main.py:92-104] |
| Lyric offset persistence | Direct JSON writes | `py_modules/lyrics_offsets.load_track_offsets` / `set_track_offset` | Already handles `[-10000, 10000]` clamping, `0ms` pruning, and thread-safe atomic writes [VERIFIED: py_modules/lyrics_offsets.py:50-70] |

## Common Pitfalls

### Pitfall 1: `prefetched_cdp_state` Early Return in `_poll_playback`
**What goes wrong:** In `main.py:2366-2374`, when `spotify_client` is running and `_poll_play_state != "playing"`, `_poll_playback` returns early if CDP says not playing. If `stats_tracker` only ticks after the Web API call, it misses the final delta when playback stops or pauses.
**How to avoid:** Call `stats_tracker.on_playback_stopped()` whenever `_poll_play_state` transitions from `"playing"` to `"paused"`/`None` (lines 2420, 2687) AND when `_poll_playback` returns early on 204/idle, and call `stats_tracker.flush()` in `Plugin._unload()`.

### Pitfall 2: Steam Deck Suspend/Resume Wall-Clock Jump
**What goes wrong:** `time.monotonic()` on Linux may or may not advance during S3/s2idle suspend depending on kernel clocksource, or a long network stall can produce a huge delta between two polls.
**How to avoid:** Clamp every single poll tick delta to `MAX_TICK_DELTA_MS = 60_000` (1 minute). If `delta_ms > MAX_TICK_DELTA_MS`, clamp or reset `_last_tick_mono` so suspend never creates phantom 8-hour listening sessions.

### Pitfall 3: `0o600` Permissions & Path Traversal on Backup Files
**What goes wrong:** User-supplied or corrupted `filename` passed to `restore_profile_backup` or `delete_profile_backup` could escape `~/.config/deckify/backups/`.
**How to avoid:** Enforce strict regex on `filename` (`^deckify-backup-\d{8}-\d{6}(?:-[A-Za-z0-9_-]+)?\.json$`), verify `os.path.realpath(target).startswith(os.path.realpath(backups_dir) + os.sep)`, reject symlinks, and write backups with `os.open(..., 0o600)`.

### Pitfall 4: `DeckifyExpandedModal.tsx` Hook Slot Shifting & `SettingsTab.tsx` Complexity
**What goes wrong:** Adding `useState` hooks in the middle of `DeckifyExpandedModal.tsx` breaks existing Vitest hook-slot tests; adding large JSX blocks directly into `SettingsTab.tsx` triggers ESLint complexity/line-count warnings.
**How to avoid:** Keep `StatsTab.tsx` self-contained (fetching via `callable` RPCs on mount/range change) and extract `BackupManagerCard.tsx` as its own component imported into `SettingsTab.tsx`.

## Code Examples

### Backend: Monotonic Stats Tick (`py_modules/stats.py`)
```python
def record_tick(
    self,
    *,
    is_playing: bool,
    track_id: str,
    track_meta: dict | None,
    active_game_app_id: int | None,
    game_name: str = "",
    enabled: bool = True,
) -> None:
    if not enabled or not is_playing or not track_id:
        self._last_tick_mono = None
        self._last_track_key = None
        return
    now = time.monotonic()
    if self._last_tick_mono is not None and self._last_track_key == track_id:
        delta_ms = int((now - self._last_tick_mono) * 1000)
        delta_ms = max(0, min(delta_ms, MAX_TICK_DELTA_MS))
        if delta_ms > 0:
            self._accumulate(delta_ms, track_id, track_meta or {}, active_game_app_id, game_name)
    self._last_tick_mono = now
    self._last_track_key = track_id
```

### Frontend: Horizontal Filter Bar (`StatsTab.tsx`)
```tsx
<Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, flexShrink: 0 }}>
  {(["week", "month", "all_time"] as const).map((range) => (
    <DialogButton
      key={range}
      onClick={() => setTimeRange(range)}
      style={{
        width: "auto",
        minWidth: "auto",
        padding: "6px 14px",
        fontSize: 12,
        background: timeRange === range ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.08)",
        color: timeRange === range ? "#000" : "#fff",
        fontWeight: timeRange === range ? 700 : 500,
      }}
    >
      {range === "week" ? "Week" : range === "month" ? "Month" : "All Time"}
    </DialogButton>
  ))}
</Focusable>
```

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Python Framework | `unittest` (Python 3.11+ / 3.14 stdlib) |
| TypeScript Framework | `Vitest` `5.1.0` (`package.json`) [VERIFIED: package.json:14,44] |
| Python Quick Run | `py -3 -m unittest tests/test_stats.py tests/test_backup.py` |
| Vitest Quick Run | `pnpm test -- --run src/components/tabs/StatsTab.test.tsx` |
| Full Suite Command | `py -3 -m unittest discover -s tests -p "test_*.py" && pnpm test -- --run && pnpm run typecheck && pnpm run lint` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| STATS-01 | Monotonic `accumulated_play_ms` accumulation, seek immunity, suspend clamp, music/podcast separation, game pairing (`app_id` + `"SteamOS / No Game"`), daily-bucket aggregation (`week`/`month`/`all_time`), opt-out, reset | Python unit | `py -3 -m unittest tests/test_stats.py` | ❌ Wave 0 |
| STATS-01 | `StatsTab.tsx` renders Week/Month/All Time pills, separated Music vs Podcasts, SteamOS / No Game pairing, interactive play/actions/artist callbacks, Reset confirmation modal (initial Cancel focus) | Vitest unit | `pnpm test -- --run src/components/tabs/StatsTab.test.tsx` | ❌ Wave 0 |
| STATS-01 | Sidebar includes `"Deck Wrapped"` (`"stats"`) under Library | Vitest unit | `pnpm test -- --run src/components/common/Sidebar.test.tsx` | ✅ (extend) |
| STATS-02 | Backup export redacts `access_token`, `refresh_token`, `token_expires_at`, `spotify_client_id`, `active_game_override_snapshot`; Replace vs Merge restore; sanitizer clamping; `offline_storage_path` fallback warning; filename traversal rejection | Python unit | `py -3 -m unittest tests/test_backup.py` | ❌ Wave 0 |
| STATS-02 | `BackupManagerCard` / `SettingsTab` Create, Restore (Replace vs Merge modal, Cancel focus), Delete backup flows & `stats_tracking_enabled` toggle | Vitest unit | `pnpm test -- --run src/components/tabs/SettingsTab.test.tsx` | ✅ (extend) |
| STATS-01, STATS-02 | Live Steam Machine GamepadUI verification (15 tabs D-pad focus + Deck Wrapped & Backup Manager UI/RPCs) | CDP E2E | `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` | ❌ Wave 0 (`11-stats-and-backup.mjs`) |

### Sampling Rate
- **Per task commit:** Quick run for modified module (`py -3 -m unittest tests/test_stats.py` or `pnpm test -- --run <test_file>`)
- **Per wave merge:** Full suite (`py -3 -m unittest discover -s tests -p "test_*.py" && pnpm test -- --run && pnpm run typecheck && pnpm run lint`)
- **Phase gate:** Full suite green + `scripts/steam-machine-test.ps1 -Build` + CDP bundle verification before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `tests/test_stats.py` — covers `STATS-01` backend monotonic tracking, bucketing, game pairings, opt-out, reset
- [ ] `tests/test_backup.py` — covers `STATS-02` export redaction, path traversal guard, Replace/Merge, sanitizers, path fallback
- [ ] `src/components/tabs/StatsTab.test.tsx` — covers `STATS-01` UI rendering, filters, interactive callbacks, reset modal
- [ ] `scripts/cdp-tests/11-stats-and-backup.mjs` + `02-tabs-and-dpad.mjs` (`"Deck Wrapped"`) — covers live Steam Machine CDP verification

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | Existing Spotify PKCE flow untouched; backup strictly excludes auth tokens |
| V3 Session Management | no | No new sessions |
| V4 Access Control | yes | Backup files written `0o600`; strict filename allowlist & `os.path.realpath` containment inside `DECK_HOME/.config/deckify/backups/` |
| V5 Input Validation | yes | Imported backup JSON validated/clamped via `py_modules/common.py` sanitizers, `_validate_eq_bands`, `SoundtrackManager._sanitize_profile`, `lyrics_offsets` clamping, and `os.path.isdir` check on `offline_storage_path` |
| V6 Cryptography | yes | Strict secret redaction on export (`access_token`, `refresh_token`, `token_expires_at`, `spotify_client_id`, `active_game_override_snapshot`) |

### Known Threat Patterns for Python/JSON File Persistence

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Path traversal / symlink attack on `restore_profile_backup(filename)` / `delete_profile_backup(filename)` | Tampering / Info Disclosure | Strict regex `^deckify-backup-\d{8}-\d{6}(?:-[A-Za-z0-9_-]+)?\.json$`, `realpath` prefix check, reject `os.path.islink` |
| Accidental credential leakage in exported JSON | Information Disclosure | Explicit allowlist/denylist stripping `_INTERNAL_SETTING_KEYS` + `spotify_client_id` before `json.dump` |
| Malformed/oversized backup JSON DoS or out-of-range EQ/volume | Denial of Service / Tampering | Size cap (e.g., 10 MB), `json.loads` exception handling, `py_modules/common.py` & `_validate_eq_bands` clamping |

## Assumptions Log

*All key architectural claims, file paths, symbol names, and test runners were verified directly in the repository during this session. No unverified external claims require user confirmation.*

## Sources

### Primary (HIGH confidence)
- `30-CONTEXT.md` — Locked decisions D-01..D-12 and canonical references
- `py_modules/common.py` — `DECK_HOME`, `DEFAULT_SETTINGS`, `_load_settings`, `_save_settings`, `_sanitize_pinned_playlists`, `_sanitize_chord_bindings`
- `py_modules/soundtrack.py` & `py_modules/vdf_parser.py` — `_active_game_app_id`, `get_installed_games()`, Non-Steam local grid base64 resolution
- `py_modules/lyrics_offsets.py` — `LYRICS_OFFSETS_FILE`, `load_track_offsets`, `set_track_offset`
- `main.py` — `_INTERNAL_SETTING_KEYS`, `_validate_eq_bands`, `_poll_playback`, `get_status`, `_unload`
- `src/types.ts`, `src/components/common/Sidebar.tsx`, `src/components/DeckifyExpandedModal.tsx`, `src/components/tabs/SettingsTab.tsx`, `src/index.tsx`
- `package.json`, `scripts/cdp-tests/02-tabs-and-dpad.mjs`, `.agents/skills/steam-machine-test/SKILL.md`

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - zero new dependencies; all primitives verified in-repo
- Architecture: HIGH - exact hooks in `main.py:_poll_playback`, `SoundtrackManager`, `Sidebar.tsx`, `SettingsTab.tsx`, and `DeckifyExpandedModal.tsx` inspected
- Pitfalls: HIGH - derived from verified codebase patterns (`DECK_HOME`, `prefetched_cdp_state`, `flow-children="horizontal"`, hook-slot ordering)

**Research date:** 2026-12-02
**Valid until:** 2027-01-01 (stable internal architecture)
