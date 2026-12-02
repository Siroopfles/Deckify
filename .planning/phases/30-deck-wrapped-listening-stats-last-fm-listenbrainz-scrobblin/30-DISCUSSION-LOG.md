# Phase 30: "Deck Wrapped" Listening Stats, Last.fm / ListenBrainz Scrobbling & Profile Backup - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-02
**Phase:** 30-"Deck Wrapped" Listening Stats, Last.fm / ListenBrainz Scrobbling & Profile Backup
**Areas discussed:** Deck Wrapped & StatsTab UX, Last.fm & ListenBrainz Auth & Rules (Skipped), Profile Backup & Restore UX, Stats Edge Cases

---

## Deck Wrapped & StatsTab UX

### Sidebar Placement
| Option | Description | Selected |
|--------|-------------|----------|
| Under Library (Recommended) | Groups Deck Wrapped alongside Discovery, Playlists, and Recently Played in Sidebar.tsx | ✓ |
| Under Control | Groups Listening Stats next to Soundtracks and Settings in Sidebar.tsx | |
| Inside DiscoveryTab as a sub-view | Keeps Sidebar unchanged, though ROADMAP specifies a dedicated StatsTab.tsx | |
| You decide | Agent discretion | |

**User's choice:** Under Library (Recommended)

### Time Windows
| Option | Description | Selected |
|--------|-------------|----------|
| Week / Month / All Time pills (Recommended) | Horizontal filter bar at the top of StatsTab (7 days, 30 days, All Time) backed by daily buckets in local JSON | ✓ |
| All Time + This Session | Simpler toggle between lifetime totals and current SteamOS session | |
| All Time only | Minimalist single summary view without date bucketing | |
| You decide | Agent discretion | |

**User's choice:** Week / Month / All Time pills (Recommended)

### Interactivity
| Option | Description | Selected |
|--------|-------------|----------|
| Interactive cards + track actions (Recommended) | Top Tracks/Pairings play on A (with X for TrackActionModal); Top Artists open Artist detail view; Game pairings show game name + grid icon | ✓ |
| Read-only summary cards | Displays top tracks, artists, and game pairings without click-to-play or drill-down actions | |
| You decide | Agent discretion | |

**User's choice:** Interactive cards + track actions (Recommended)

### Reset Controls
| Option | Description | Selected |
|--------|-------------|----------|
| Reset Stats button with confirmation modal (Recommended) | Allows clearing local listening history from StatsTab (or SettingsTab) with Cancel focused first | ✓ |
| No reset button | Stats accumulate permanently unless files are manually deleted | |
| You decide | Agent discretion | |

**User's choice:** Reset Stats button with confirmation modal (Recommended)

---

## Last.fm & ListenBrainz Scrobbling

| Option | Description | Selected |
|--------|-------------|----------|
| Keep both Last.fm & ListenBrainz, collapsed & opt-in | Disabled by default so zero clutter or double-scrobbling unless enabled | |
| ListenBrainz only (skip Last.fm) | Much simpler (single user token, no API key/secret setup) while keeping the offline retry queue | |
| Skip scrobbling completely | Focus Phase 30 purely on Deck Wrapped (StatsTab) + JSON Profile Backup/Restore | ✓ |

**User's choice:** Skip scrobbling completely
**Notes:** User noted Last.fm already supports linking Spotify directly in the cloud and decided scrobbling is not needed in Phase 30.

---

## Profile Backup & Restore UX

### Backup File Management
| Option | Description | Selected |
|--------|-------------|----------|
| Timestamped backups + controller list in SettingsTab (Recommended) | 1-click "Create Backup" saves deckify-backup-YYYYMMDD-HHMMSS.json to ~/.config/deckify/backups/, and SettingsTab lists available backups to Restore or Delete | ✓ |
| Single latest backup file | Always overwrites ~/.config/deckify/backups/deckify-backup.json with 1-click Export and 1-click Import | |
| You decide | Agent discretion | |

**User's choice:** Timestamped backups + controller list in SettingsTab (Recommended)

### Import Behavior
| Option | Description | Selected |
|--------|-------------|----------|
| Overwrite settings with confirmation modal | Selecting a backup opens a confirmation modal, then restores all backed-up settings cleanly | |
| Offer Replace vs Merge on import | Adds a choice to either overwrite everything or merge game profiles/presets/playlists into current settings | ✓ |
| You decide | Agent discretion | |

**User's choice:** Offer Replace vs Merge on import

### Backup Contents
| Option | Description | Selected |
|--------|-------------|----------|
| Include Deck Wrapped stats alongside settings/profiles/EQ/offsets (Recommended) | One backup preserves everything minus OAuth tokens/client_id | ✓ |
| Settings & profiles only (exclude listening stats) | Keeps backups small and config-only; listening stats stay local to the device | |
| You decide | Agent discretion | |

**User's choice:** Include Deck Wrapped stats alongside settings/profiles/EQ/offsets (Recommended)

### Secret Redaction & Live Reload
| Option | Description | Selected |
|--------|-------------|----------|
| Strict secret redaction + live reload + path/sink safety check (Recommended) | Strips access_token, refresh_token, spotify_client_id, and active_game_override_snapshot; validates/clamps via common.py; warns & falls back if offline_storage_path doesn't exist; applies EQ/chords/theme immediately | ✓ |
| Basic overwrite + restart prompt | Restores JSON and asks user to reload Decky Loader | |
| You decide | Agent discretion | |

**User's choice:** Strict secret redaction + live reload + path/sink safety check (Recommended)

---

## Stats Edge Cases (Podcasts, Skips, Non-Game Listening)

**User's choices:**
- Count both music and podcasts, **separated cleanly** inside Deck Wrapped (music vs podcasts).
- Show **"SteamOS / No Game"** as a dedicated card in *Top Game + Soundtrack Pairings*.
- Provide an **opt-out toggle** (`stats_tracking_enabled`) so users can disable local Deck Wrapped tracking at any time.
- Requested a separate future feature to open Spotify's official seasonal Wrapped (captured in Deferred Ideas).

---

## the agent's Discretion

- Backend JSON schema, daily-bucket compaction, and disk flush cadence for listening stats.
- Minimum play-duration threshold (if any) for incrementing play counts vs accumulating `accumulated_play_ms`.
- Visual layout details for `StatsTab.tsx` and the Backup Manager UI in `SettingsTab.tsx`.

## Deferred Ideas

- Official Spotify Wrapped launcher / viewer (separate future feature/phase).
- Last.fm & ListenBrainz scrobbling with offline retry queue (skipped by user).
