---
phase: 30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin
verified: 2026-12-03T07:40:45Z
status: passed
score: 8/8 must-haves verified
covered_files:
  - .planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-01-PLAN.md
  - .planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-01-SUMMARY.md
  - .planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-02-PLAN.md
  - .planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-02-SUMMARY.md
  - .planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-03-PLAN.md
  - .planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-03-SUMMARY.md
  - .planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-04-PLAN.md
  - .planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-04-SUMMARY.md
  - main.py
  - py_modules/backup.py
  - py_modules/common.py
  - py_modules/stats.py
  - scripts/cdp-tests/02-tabs-and-library.mjs
  - scripts/cdp-tests/06-settings-eq-and-backup.mjs
  - scripts/cdp-tests/_bootstrap.mjs
  - scripts/steam-cdp-verify.mjs
  - src/components/DeckifyExpandedModal.tsx
  - src/components/common/Sidebar.tsx
  - src/components/tabs/BackupManagerCard.tsx
  - src/components/tabs/SettingsTab.tsx
  - src/components/tabs/StatsTab.tsx
  - src/types.ts
covered_digest: "v4:sha256:4c8e9c3c0352c5db58c15ad2666c0d614e209333223c0e35475871fabc1e2399"
behavior_unverified: 0
overrides_applied: 0
---

# Phase 30: "Deck Wrapped" Listening Stats & Profile Backup Verification Report

**Phase Goal:** Users can explore local "Deck Wrapped" listening analytics correlated with the Steam games they play, and export or import a secret-redacted 1-click JSON backup of their complete Deckify configuration and listening stats. *(Last.fm / ListenBrainz scrobbling was explicitly excluded per `30-CONTEXT.md` D-08.)*
**Verified:** 2026-12-03T07:40:45Z
**Status:** passed
**Re-verification:** Yes — refreshed verification after post-review fixes (`612a426`, `45ee013`), CDP suite consolidation (`208ee76`), and live UAT completion (`e7e6f19` / `30-UAT.md`).

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Monotonic wall-clock listening analytics (`StatsTracker`) records music vs podcasts separately, attributes non-game playback to `"SteamOS / No Game"` (`app_id=0`), clamps per-tick delta to `MAX_TICK_DELTA_MS=60_000`, enforces `PLAY_COUNT_THRESHOLD_MS=10_000`, and persists daily `YYYY-MM-DD` buckets with `0o600` atomic writes. | ✓ VERIFIED | `py_modules/stats.py` (`StatsTracker`, `record_tick`, `on_playback_stopped`, `flush`, `get_stats`), wired in `main.py` lines 241, 301-303, 2531-2532, 2582-2583, 2862-2872; `tests/test_stats.py` passes. |
| 2 | User can opt out via `stats_tracking_enabled` (default `True`) without deleting existing stats, and reset stats via `reset_listening_stats`. | ✓ VERIFIED | `py_modules/common.py` lines 204 & 506; `main.py` lines 1655-1663; `src/components/tabs/SettingsTab.tsx` lines 2589-2592; `src/components/tabs/StatsTab.tsx` (`ResetStatsConfirmModal` with `Cancel` initial focus). |
| 3 | User can open `"Deck Wrapped"` under Library in `Sidebar.tsx` (`ViewMode` `"stats"`) and inspect Week / Month / All Time filters, Hero Summary cards, separated Music Tracks/Artists vs Podcast Shows/Episodes, and Top Game + Soundtrack Pairings (`"SteamOS / No Game"` included) with `A`/`X` interactive actions. | ✓ VERIFIED | `src/types.ts` lines 14, 31, 622-688; `src/components/common/Sidebar.tsx` line 132; `src/components/DeckifyExpandedModal.tsx` lines 52, 2543-2544; `src/components/tabs/StatsTab.tsx` (813 lines, with `612a426` guard on empty `artist.id`); `StatsTab.test.tsx` (5/5), `Sidebar.test.tsx` (5/5), & `DeckifyExpandedModal.test.tsx` (45/45) pass. |
| 4 | `ProfileBackupManager` exports secret-redacted timestamped JSON backups (`deckify-backup-YYYYMMDD-HHMMSS.json`, `0o600`) stripping `access_token`, `refresh_token`, `token_expires_at`, `spotify_client_id`, `active_game_override_snapshot`, and `spotify_folder_tree`, while including settings, `game_audio_profiles`, `eq_custom_bands`, `lyrics_offsets`, `pinned_playlists`, `playlist_folders`, `gamepad_chord_bindings`, and `listening_stats`. | ✓ VERIFIED | `py_modules/backup.py` (`REDACTED_SETTING_KEYS`, `create_backup`), `main.py` lines 1665-1683; `tests/test_backup.py` passes. |
| 5 | `ProfileBackupManager.restore_backup` supports `replace` and `merge` modes, enforces `BACKUP_FILENAME_RE` + `os.path.realpath` containment + symlink rejection, validates/clamps imported fields, falls back missing `offline_storage_path` with warning, preserves local auth tokens, and reloads EQ/settings live. | ✓ VERIFIED | `py_modules/backup.py` lines 171-180 & 297-397; `main.py` lines 1696-1769. |
| 6 | `BackupManagerCard.tsx` in `SettingsTab.tsx` provides 1-click `Create Backup`, selectable backup list with `Restore` (Replace vs Merge confirmation modal, `Cancel` initial focus) and `Delete` (confirmation modal, `Cancel` initial focus), and surfaces restore warnings + `refreshStatus()`. | ✓ VERIFIED | `src/components/tabs/BackupManagerCard.tsx` (with `45ee013` cleanup); `src/components/tabs/SettingsTab.tsx` lines 23, 2635; `SettingsTab.test.tsx` (54/54) passes. |
| 7 | Last.fm / ListenBrainz scrobbling (`STATS-02` scrobbling portion) is intentionally excluded per `30-CONTEXT.md` D-08. | ✓ VERIFIED | `30-CONTEXT.md` D-08 explicitly scopes Phase 30 to Deck Wrapped (`STATS-01`) and JSON Profile Backup/Restore (`STATS-02` backup portion). |
| 8 | CDP test suite deduplicated into `scripts/cdp-tests/_bootstrap.mjs` across consolidated screen-flow suites (`01-qam.mjs`..`06-settings-eq-and-backup.mjs`, including `Deck Wrapped` in `02-tabs-and-library.mjs` and `Profile Backup & Restore` in `06-settings-eq-and-backup.mjs`) with zero inline `__reactProps` / `HTMLInputElement.prototype.value` boilerplate, and `scripts/steam-cdp-verify.mjs` rebuilt & syntax-checked. | ✓ VERIFIED | `Select-String` on `scripts/cdp-tests/[0-9][0-9]-*.mjs` returned 0 matches; `node scripts/build-cdp-bundle.mjs` generated `scripts/steam-cdp-verify.mjs` from 6 suites; `node --check scripts/steam-cdp-verify.mjs` exited 0; live CDP UAT (`30-UAT.md`) passed 5/5. |

**Score:** 8/8 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `py_modules/stats.py` | `StatsTracker` monotonic analytics | ✓ VERIFIED | Wired in `main.py`, tested by `tests/test_stats.py` |
| `py_modules/backup.py` | `ProfileBackupManager` secret-redacted backup/restore | ✓ VERIFIED | Wired in `main.py`, tested by `tests/test_backup.py` |
| `py_modules/common.py` | `stats_tracking_enabled` default & load | ✓ VERIFIED | Lines 204 & 506 |
| `main.py` | 6 stats/backup RPCs + `_poll_playback` hook | ✓ VERIFIED | Lines 241-242, 301-303, 1635-1778, 2531-2532, 2582-2583, 2862-2872 |
| `src/types.ts` | `"stats"` in `ViewMode` / `ALL_MODES` + stats/backup types | ✓ VERIFIED | Lines 14, 31, 389, 493, 622-688 |
| `src/components/common/Sidebar.tsx` | `"Deck Wrapped"` entry under Library | ✓ VERIFIED | Line 132 |
| `src/components/tabs/StatsTab.tsx` | Deck Wrapped UI + `ResetStatsConfirmModal` | ✓ VERIFIED | 813 lines, wired in `DeckifyExpandedModal.tsx` |
| `src/components/DeckifyExpandedModal.tsx` | `mode === "stats"` routing to `<StatsTab />` | ✓ VERIFIED | Lines 52, 2543-2544 |
| `src/components/tabs/BackupManagerCard.tsx` | Backup list + Create/Restore/Delete modals | ✓ VERIFIED | Wired in `SettingsTab.tsx` |
| `src/components/tabs/SettingsTab.tsx` | `stats_tracking_enabled` toggle + `<BackupManagerCard />` | ✓ VERIFIED | Lines 23, 2589-2592, 2635 |
| `scripts/cdp-tests/_bootstrap.mjs`, `02-tabs-and-library.mjs`, `06-settings-eq-and-backup.mjs`, `scripts/steam-cdp-verify.mjs` | Shared CDP helpers + Deck Wrapped / Backup suites | ✓ VERIFIED | Bundled into `scripts/steam-cdp-verify.mjs` (6 suites), syntax-checked |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `main.py` | `py_modules/stats.py:StatsTracker` | `record_tick`, `on_playback_stopped`, `flush`, `get_stats`, `reset` | ✓ WIRED | Verified in `main.py` poll loop, `_unload`, and RPCs |
| `py_modules/backup.py:ProfileBackupManager` | `py_modules/common.py` | `_sanitize_pinned_playlists`, `_sanitize_chord_bindings`, `DECK_HOME`, `DEFAULT_SETTINGS` | ✓ WIRED | Verified in `py_modules/backup.py` |
| `src/components/tabs/StatsTab.tsx` | `main.py` | `callable` `get_listening_stats`, `reset_listening_stats` | ✓ WIRED | Verified in `StatsTab.tsx` and `StatsTab.test.tsx` |
| `src/components/DeckifyExpandedModal.tsx` | `src/components/tabs/StatsTab.tsx` | `mode === "stats"` conditional render | ✓ WIRED | Lines 2543-2544 |
| `src/components/tabs/BackupManagerCard.tsx` | `main.py` | `callable` `create_profile_backup`, `list_profile_backups`, `restore_profile_backup`, `delete_profile_backup` | ✓ WIRED | Verified in `BackupManagerCard.tsx` and `SettingsTab.test.tsx` |
| `src/components/tabs/SettingsTab.tsx` | `src/components/tabs/BackupManagerCard.tsx` | `<BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />` | ✓ WIRED | Line 2635 |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|-------------------|--------|
| `StatsTab.tsx` | `stats` | `get_listening_stats(timeRange)` → `StatsTracker.get_stats()` | Yes (`listening_stats.json` daily buckets + `vdf_parser` game catalog) | ✓ FLOWING |
| `BackupManagerCard.tsx` | `backups` | `list_profile_backups()` → `ProfileBackupManager.list_backups()` | Yes (`~/.config/deckify/backups/*.json`) | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Python stats & backup unit suites | `py -3 -m unittest tests/test_stats.py tests/test_backup.py -q` | Ran 13 tests in 0.327s — OK | ✓ PASS |
| Full Python unit suite | `py -3 -m unittest discover -s tests -p "test_*.py" -q` | Ran 846 tests in 144.998s — OK | ✓ PASS |
| Full Vitest suite | `pnpm test -- --run` | 36 test files, 475 tests passed | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` | Exit 0 (0 errors) | ✓ PASS |
| ESLint | `pnpm run lint` | Exit 0 (0 errors, 1138 warnings) | ✓ PASS |
| CDP bundle build & syntax check | `node scripts/build-cdp-bundle.mjs; node --check scripts/steam-cdp-verify.mjs` | Generated from 6 suites, syntax OK | ✓ PASS |
| CDP boilerplate deduplication check | `Select-String -Path scripts/cdp-tests/[0-9][0-9]-*.mjs -Pattern "__reactProps|HTMLInputElement\.prototype\.value"` | 0 matches | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| `STATS-01` | `30-01`, `30-02`, `30-03`, `30-04` | Dedicated "Deck Wrapped" / Listening Stats view (`StatsTab.tsx`) with total listening time, top tracks/artists, separated podcasts, and Top Game + Soundtrack Pairings via monotonic `accumulated_play_ms` correlated with `active_game_app_id`. | ✓ SATISFIED | `py_modules/stats.py`, `src/components/tabs/StatsTab.tsx`, `tests/test_stats.py`, `StatsTab.test.tsx`, `30-UAT.md` (Tests 1-3 passed). |
| `STATS-02` | `30-01`, `30-03`, `30-04` | Export/import (Replace or Merge) a secret-redacted 1-click JSON backup of Deckify settings, game soundtrack profiles, custom EQ presets, pinned playlists, and listening stats. *(Scrobbling excluded per D-08 and moved to `SCROBBLE-01` backlog in `REQUIREMENTS.md`.)* | ✓ SATISFIED | `py_modules/backup.py`, `src/components/tabs/BackupManagerCard.tsx`, `tests/test_backup.py`, `SettingsTab.test.tsx`, `30-UAT.md` (Tests 4-5 passed). |

### Anti-Patterns Found

None in Phase 30 files (`TBD`, `FIXME`, `XXX`, `TODO`, `HACK`, `PLACEHOLDER` scan returned 0 matches across `py_modules/stats.py`, `py_modules/backup.py`, `src/components/tabs/StatsTab.tsx`, `src/components/tabs/BackupManagerCard.tsx`, `scripts/cdp-tests/_bootstrap.mjs`, `scripts/cdp-tests/02-tabs-and-library.mjs`, and `scripts/cdp-tests/06-settings-eq-and-backup.mjs`).

### Human Verification Required

None — `30-UAT.md` already verified all 5 live SteamOS GamepadUI / CDP user flows (5/5 passed, 0 issues).

---

_Verified: 2026-12-03T07:40:45Z_
_Verifier: the agent (gsd-verifier)_
