---
phase: 30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin
verified: 2026-12-02T19:52:00Z
status: human_needed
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
  - scripts/cdp-tests/11-stats-and-backup.mjs
  - scripts/cdp-tests/_bootstrap.mjs
  - src/components/DeckifyExpandedModal.tsx
  - src/components/common/Sidebar.tsx
  - src/components/tabs/BackupManagerCard.tsx
  - src/components/tabs/SettingsTab.tsx
  - src/components/tabs/StatsTab.tsx
  - src/types.ts
covered_digest: "v4:sha256:4afff907012470fd796292fd8141c4a1cd1ed89a85b8b13114220f291c56b2b2"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Live SteamOS GamepadUI visual & D-pad verification of Deck Wrapped (Library -> Deck Wrapped) and Profile Backup & Restore (Settings -> Profile Backup & Restore), plus executing scripts/steam-cdp-verify.mjs once Playwright MCP Chrome profile lock is clear."
    expected: "Deck Wrapped renders Week/Month/All Time pills, separated Music vs Podcasts, Top Game + Soundtrack Pairings (including SteamOS / No Game), and Reset Stats modal focuses Cancel initially; BackupManagerCard lists backups, creates/restores (Replace vs Merge)/deletes with Cancel-initial-focus modals; scripts/steam-cdp-verify.mjs passes all 11 suites."
    why_human: "Visual layout, 10-foot TV / Steam Deck controller feel, and live Steam CEF CDP browser execution (Playwright MCP profile lock on mcp-chrome-0c2d972) require live SteamOS GamepadUI / unblocked browser session."
---

# Phase 30: "Deck Wrapped" Listening Stats & Profile Backup Verification Report

**Phase Goal:** Users can explore local "Deck Wrapped" listening analytics correlated with the Steam games they play, and export or import a secret-redacted 1-click JSON backup of their complete Deckify configuration and listening stats. *(Last.fm / ListenBrainz scrobbling was explicitly skipped per `30-CONTEXT.md` D-08.)*
**Verified:** 2026-12-02T19:52:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Monotonic wall-clock listening analytics (`StatsTracker`) records music vs podcasts separately, attributes non-game playback to `"SteamOS / No Game"` (`app_id=0`), clamps per-tick delta to `MAX_TICK_DELTA_MS=60_000`, enforces `PLAY_COUNT_THRESHOLD_MS=10_000`, and persists daily `YYYY-MM-DD` buckets with `0o600` atomic writes. | ✓ VERIFIED | `py_modules/stats.py` (`StatsTracker`, `_accumulate_unlocked`, `_save_unlocked`), hooked in `main.py` lines 241, 301-303, 2504-2505, 2555-2556, 2835-2853; 7/7 tests pass in `tests/test_stats.py`. |
| 2 | User can opt out via `stats_tracking_enabled` (default `True`) without deleting existing stats, and reset stats via `reset_listening_stats`. | ✓ VERIFIED | `py_modules/common.py` lines 204 & 506; `main.py` lines 1653-1661 & 2851; `src/components/tabs/SettingsTab.tsx` lines 2580-2587; `src/components/tabs/StatsTab.tsx` (`ResetStatsConfirmModal` with `Cancel` initial focus). |
| 3 | User can open `"Deck Wrapped"` under Library in `Sidebar.tsx` (`ViewMode` `"stats"`) and inspect Week / Month / All Time filters, Hero Summary cards, separated Music Tracks/Artists vs Podcast Shows/Episodes, and Top Game + Soundtrack Pairings (`"SteamOS / No Game"` included) with `A`/`X` interactive actions. | ✓ VERIFIED | `src/types.ts` lines 14 & 31; `src/components/common/Sidebar.tsx` line 132; `src/components/DeckifyExpandedModal.tsx` lines 2543-2554; `src/components/tabs/StatsTab.tsx` (853 lines); `StatsTab.test.tsx` (5/5) & `Sidebar.test.tsx` (5/5) & `DeckifyExpandedModal.test.tsx` (34/34) pass. |
| 4 | `ProfileBackupManager` exports secret-redacted timestamped JSON backups (`deckify-backup-YYYYMMDD-HHMMSS.json`, `0o600`) stripping `access_token`, `refresh_token`, `token_expires_at`, `spotify_client_id`, `active_game_override_snapshot`, and `spotify_folder_tree`, while including settings, `game_audio_profiles`, `eq_custom_bands`, `lyrics_offsets`, `pinned_playlists`, `playlist_folders`, `gamepad_chord_bindings`, and `listening_stats`. | ✓ VERIFIED | `py_modules/backup.py` (`REDACTED_SETTING_KEYS`, `create_backup`, `_write_json_0600`), `main.py` lines 1663-1681; 6/6 tests pass in `tests/test_backup.py`. |
| 5 | `ProfileBackupManager.restore_backup` supports `replace` and `merge` modes, enforces `BACKUP_FILENAME_RE` + `os.path.realpath` containment + symlink rejection, validates/clamps imported fields, falls back missing `offline_storage_path` with warning, preserves local auth tokens, and reloads EQ/settings live. | ✓ VERIFIED | `py_modules/backup.py` lines 170-180 & 296-398; `main.py` lines 1694-1742 (`_exec`, `eq_mgr.apply_preset`, `decky.emit("settings_updated", safe_settings)`). |
| 6 | `BackupManagerCard.tsx` in `SettingsTab.tsx` provides 1-click `Create Backup`, selectable backup list with `Restore` (Replace vs Merge confirmation modal, `Cancel` initial focus) and `Delete` (confirmation modal, `Cancel` initial focus), and surfaces restore warnings + `refreshStatus()`. | ✓ VERIFIED | `src/components/tabs/BackupManagerCard.tsx` (635 lines); `src/components/tabs/SettingsTab.tsx` line 2590; `SettingsTab.test.tsx` (52/52) passes. |
| 7 | Last.fm / ListenBrainz scrobbling (`STATS-02` scrobbling portion) is intentionally excluded per `30-CONTEXT.md` D-08. | ✓ VERIFIED | `30-CONTEXT.md` D-08 explicitly scopes Phase 30 to Deck Wrapped (`STATS-01`) and JSON Profile Backup/Restore (`STATS-02` backup portion). |
| 8 | CDP test suite deduplicated into `scripts/cdp-tests/_bootstrap.mjs` across all 11 suites (`01-qam.mjs`..`11-stats-and-backup.mjs`) with zero inline `__reactProps` / `HTMLInputElement.prototype.value` boilerplate, and `scripts/steam-cdp-verify.mjs` rebuilt & syntax-checked. | ✓ VERIFIED | `Select-String` on `scripts/cdp-tests/[0-9][0-9]-*.mjs` returned 0 matches; `node scripts/build-cdp-bundle.mjs` generated `scripts/steam-cdp-verify.mjs` from 11 suites; `node --check scripts/steam-cdp-verify.mjs` exited 0. |

**Score:** 8/8 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `py_modules/stats.py` | `StatsTracker` monotonic analytics | ✓ VERIFIED | 547 lines, wired in `main.py`, tested by `tests/test_stats.py` |
| `py_modules/backup.py` | `ProfileBackupManager` secret-redacted backup/restore | ✓ VERIFIED | 408 lines, wired in `main.py`, tested by `tests/test_backup.py` |
| `py_modules/common.py` | `stats_tracking_enabled` default & load | ✓ VERIFIED | Lines 204 & 506 |
| `main.py` | 6 stats/backup RPCs + `_poll_api_loop` hook | ✓ VERIFIED | Lines 241-242, 301-303, 1633-1752, 2835-2853 |
| `src/types.ts` | `"stats"` in `ViewMode` / `ALL_MODES` + stats/backup types | ✓ VERIFIED | Lines 14, 31, 389, 493 |
| `src/components/common/Sidebar.tsx` | `"Deck Wrapped"` entry under Library | ✓ VERIFIED | Line 132 |
| `src/components/tabs/StatsTab.tsx` | Deck Wrapped UI + `ResetStatsConfirmModal` | ✓ VERIFIED | 853 lines |
| `src/components/DeckifyExpandedModal.tsx` | `mode === "stats"` routing to `<StatsTab />` | ✓ VERIFIED | Lines 52, 2543-2554 |
| `src/components/tabs/BackupManagerCard.tsx` | Backup list + Create/Restore/Delete modals | ✓ VERIFIED | 635 lines |
| `src/components/tabs/SettingsTab.tsx` | `stats_tracking_enabled` toggle + `<BackupManagerCard />` | ✓ VERIFIED | Lines 23, 2574-2590 |
| `scripts/cdp-tests/_bootstrap.mjs` & `11-stats-and-backup.mjs` | Shared CDP helpers + Deck Wrapped / Backup suite | ✓ VERIFIED | Bundled into `scripts/steam-cdp-verify.mjs` |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Python stats & backup unit suites | `py -3 -m unittest tests/test_stats.py tests/test_backup.py -q` | Ran 13 tests in 0.158s — OK | ✓ PASS |
| Full Vitest suite | `pnpm test -- --run` | 32 test files, 432 tests passed | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` | Exit 0 (0 errors) | ✓ PASS |
| ESLint | `pnpm run lint` | Exit 0 (0 errors, 1076 pre-existing warnings) | ✓ PASS |
| CDP bundle build & syntax check | `node scripts/build-cdp-bundle.mjs; node --check scripts/steam-cdp-verify.mjs` | Generated from 11 suites, syntax OK | ✓ PASS |
| CDP boilerplate deduplication check | `Select-String -Path scripts/cdp-tests/[0-9][0-9]-*.mjs -Pattern "__reactProps|HTMLInputElement\.prototype\.value"` | 0 matches | ✓ PASS |

### Anti-Patterns Found

None in Phase 30 files (`TBD`, `FIXME`, `XXX`, `TODO`, `HACK`, `PLACEHOLDER` scan returned 0 matches across `py_modules/stats.py`, `py_modules/backup.py`, `src/components/tabs/StatsTab.tsx`, `src/components/tabs/BackupManagerCard.tsx`, `scripts/cdp-tests/_bootstrap.mjs`, and `scripts/cdp-tests/11-stats-and-backup.mjs`).

### Human Verification Required

1. **Live SteamOS GamepadUI Visual, D-Pad & CDP E2E Verification**
   - **Test:** Open Deckify in SteamOS GamepadUI (and run `scripts/steam-cdp-verify.mjs` via Playwright MCP once the `mcp-chrome-0c2d972` browser lock is released). Navigate to **Library → Deck Wrapped** and **Settings → Profile Backup & Restore**.
   - **Expected:** `Deck Wrapped` renders cleanly at 10-foot / Steam Deck scale with horizontal `Week` / `Month` / `All Time` pills, separated Music & Podcasts, `SteamOS / No Game` pairing card, and `Cancel`-focused `Reset Stats` modal. `BackupManagerCard` creates, restores (`Replace` vs `Merge`), and deletes backups with `Cancel`-focused modals. All 11 suites in `scripts/steam-cdp-verify.mjs` pass.
   - **Why human:** Visual layout, controller D-pad feel, and live Steam CEF CDP execution require a live GamepadUI / unblocked Playwright MCP browser session.

---

_Verified: 2026-12-02T19:52:00Z_
_Verifier: the agent (gsd-verifier)_
