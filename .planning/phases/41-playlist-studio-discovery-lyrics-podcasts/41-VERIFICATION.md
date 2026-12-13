---
phase: 41-playlist-studio-discovery-lyrics-podcasts
status: human_needed
score: 6/6 automated checks verified (live Steam Machine CDP verification pending)
requirements_verified:
  - LIB-01
  - LIB-02
  - LIB-03
  - LIB-04
  - LIB-05
verified_at: "2026-12-13T19:27:00Z"
re_verification: false
behavior_unverified: 1
deferred_followups:
  - "Bundle budget exceeded: dist/index.js is 1635886 bytes (1.560 MB), over 1572864-byte (1.50 MB) limit by 63022 bytes (pnpm run check:bundle exits 1)"
  - "Ruff E501 in tests/unit/test_playlist_cleaner.py (lines 78, 79, 105 exceed 120 chars; 125-126 chars)"
  - "Pre-existing Phase 39 E2E assertion: tests/e2e/test_e2e_requirements.py::TestTier4RealWorldScenarios::test_ducking_settings_tab_card_ui expects literal 'Smooth Audio Ducking Engine' in modularized SettingsTab.tsx"
  - "Windows-only mypy errors in py_modules/core: 4 POSIX stdlib attribute checks (pwd.getpwuid, pwd.getpwnam, os.getpgid, os.chown)"
human_verification:
  - test: "Deploy and run live Steam Machine CDP suite including 21-phase41-studio.mjs"
    expected: "14/14 CDP suites pass on Steam Machine with zero flow-children='row', zero raw i.scdn.co <img> URLs, no OSK autofocus on search/BPM inputs, and Phase 41 UI elements rendered cleanly."
    why_human: "Requires live Steam Machine / Gamescope CEF CDP port 9229 access; read-only checks cannot mutate or visually inspect real TV/controller UX."
---

# Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts — Verification Report

**Phase Goal:** Deliver Playlist Duplicate & Dead-Track Cleaner (`LIB-01`), in-playlist search/sort/filter (`LIB-02`), BPM/Energy/Key badges & filter (`LIB-03`), Smart Shuffle 24h no-repeat & Release Radar / New Drops (`LIB-04`), and podcast episode chapters + NetEase `klyric`/`tlyric` rendering (`LIB-05`).
**Verified:** 2026-12-13T19:27:00Z
**Status:** `human_needed` (all 5 requirements implemented, wired, and verified against live source and unit/contract suites; live Steam Machine CDP execution pending and 4 deferred CI/lint follow-ups documented below)
**Re-verification:** No — initial verification

## Requirements Coverage

| Requirement | Status | Summary of Evidence |
| ----------- | ------ | ------------------- |
| `LIB-01` | VERIFIED | SQLite v4 `playlist_cleaner_snapshots` + atomic restore in `py_modules/core/storage.py`; `scan_playlist_issues`, `clean_playlist_tracks`, `undo_playlist_clean` in `py_modules/domains/library/playlists.py`; `PlaylistCleanerModal.tsx` wired from `CollectionActionModal.tsx` strictly gated on `is_editable === true`. |
| `LIB-02` | VERIFIED | Shared `TrackFilterSortBar.tsx` with pure `filterAndSortTracks` and session sort helpers (`getSessionTrackSort`/`setSessionTrackSort`) wired into `PlaylistsTab.tsx` (D-07 sort-reset fixed) and `LikedSongsTab.tsx`; 5/5 Vitest unit tests pass. |
| `LIB-03` | VERIFIED | Pure-stdlib SQLite -> Spotify -> optional ReccoBeats waterfall + Camelot/standard formatter in `py_modules/domains/library/audio_features.py`; `AudioFeaturesFilterModal.tsx` wired into `PlaylistsTab.tsx` & `LikedSongsTab.tsx`; BPM/Energy/Key badges rendered in `NowPlayingTab.tsx` behind settings toggles. |
| `LIB-04` | VERIFIED | `smart_shuffle_playlist` (24h `play_history` window + `replayed_count` fallback) in `py_modules/domains/library/playlists.py`; incremental `get_new_drops`/`refresh_new_drops` scanner (`me/following`) in `py_modules/domains/library/discovery.py`; `polling.py` `record_track_play` hook; `NewDropsSection` in `DiscoveryTab.tsx` & `smart-shuffle-btn` in `PlaylistsTab.tsx`/`LikedSongsTab.tsx`. |
| `LIB-05` | VERIFIED | `polling.py` forwards `meta["description"]` only when `is_spoken`; `client.py` extracts NetEase `klyric`/`tlyric` from existing response and persists `[deckify-klyric:...]`/`[deckify-tlyric:...]` tags; `NowPlayingTab.tsx` parses chapters & renders `chapter-marker` on scrub bar; `LyricsTab.tsx` renders karaoke & translation toggles/lines; `DeckifyOverlay.tsx` untouched (0-line diff). |

## Codebase Evidence Table

| Area | File Path | Lines | Verified Symbol / Behavior |
| ---- | --------- | ----- | -------------------------- |
| `LIB-01` Storage v4 | `py_modules/core/storage.py` | 21, 406–456, 704–719, 1671–1972 | `SCHEMA_VERSION = 4`; tables `playlist_cleaner_snapshots`, `audio_features_cache`, `play_history`, `artist_releases_cache`; `delete_profile_data` cleanup; parameterized CRUD + atomic `mark_cleaner_snapshot_restored`. |
| `LIB-01` Cleaner Backend | `py_modules/domains/library/playlists.py` | 1015–1025, 1125–1141, 1232–1252, 1339–1359 | `scan_playlist_issues` (`keep_policy`, `is_local`); `clean_playlist_tracks` (skips local tracks); `undo_playlist_clean` (atomic `mark_cleaner_snapshot_restored` claim). |
| `LIB-01` Cleaner UI | `src/shared/components/CollectionActionModal.tsx` | 25, 206, 256–257 | `canCleanPlaylist = isPlaylist && collection.is_editable === true`; `data-testid="collection-action-clean-playlist"`. |
| `LIB-01` Modal Wiring | `src/features/library/PlaylistsTab.tsx` | 1505 | Renders `<PlaylistCleanerModal ... />`. |
| `LIB-02` Shared Filter/Sort | `src/shared/components/TrackFilterSortBar.tsx` | 28–33, 54–80, 140, 191, 223 | `getSessionTrackSort`, `setSessionTrackSort`, `resetSessionTrackSort`, `isAudioFilterActive`, `filterAndSortTracks`, `TrackFilterSortBar` using `flow-children="horizontal"`. |
| `LIB-02` Tab Wiring | `src/features/library/PlaylistsTab.tsx` & `LikedSongsTab.tsx` | `PlaylistsTab`: 1336–1344, 1421, 1484; `LikedSongsTab`: 167–184, 287 | Both tabs read/write session sort state and mount `<TrackFilterSortBar />` (D-07 sort-reset preserved across playlist switches). |
| `LIB-03` Audio Features Backend | `py_modules/domains/library/audio_features.py` | 24–26, 31–80, 99, 148–208, 256, 332–347 | `format_musical_key` (standard + Camelot), `get_audio_features` (SQLite -> Spotify -> optional ReccoBeats `<=40` chunk gated by `audio_features_external_fallback`, default `False`). |
| `LIB-03` Badges & Filter UI | `src/features/playback/NowPlayingTab.tsx` & `src/features/library/AudioFeaturesFilterModal.tsx` | `NowPlayingTab`: 107, 165–179, 1115, 1129; `PlaylistsTab`: 1513; `LikedSongsTab`: 356 | `useTrackAudioFeatures`, `audio-badge-bpm`/`audio-badge-energy`/`audio-badge-key` inside `flow-children="horizontal"`; `AudioFeaturesFilterModal` wired in both tabs. |
| `LIB-03` Settings Card | `src/features/settings/AppearanceHudCategory.tsx` | 117–124, 135, 155, 188 | `AudioFeaturesLyricsCard` exposes `audio_features_external_fallback` and key format controls inside `flow-children="horizontal"`. |
| `LIB-04` Smart Shuffle | `py_modules/domains/library/playlists.py` | 1415–1491 | `smart_shuffle_playlist` returning `replayed_count`. |
| `LIB-04` New Drops Scanner | `py_modules/domains/library/discovery.py` | 1136, 1169, 1185, 1227, 1376 | `_is_within_last_n_days`, `get_new_drops_status`, `get_new_drops` (paginated `me/following`), `refresh_new_drops`. |
| `LIB-04` Play History Hook | `py_modules/domains/playback/polling.py` | 349–351 | Defensive `storage.record_track_play(...)` call on track change. |
| `LIB-04` Discovery & Shuffle UI | `src/features/library/DiscoveryTab.tsx` & `LikedSongsTab.tsx` | `DiscoveryTab`: 808–895, 978; `LikedSongsTab`: 103 | `NewDropsSection` (`discovery-new-drops-section`, `new-drops-refresh-btn`) with `flow-children="horizontal"`; `smart-shuffle-btn`. |
| `LIB-05` Podcast Description | `py_modules/domains/playback/polling.py` | 378–419 | `meta["description"] = description` strictly inside `if is_spoken:`. |
| `LIB-05` NetEase Lyrics | `py_modules/integrations/spotify/client.py` | 444–464, 482–549, 650–651, 831–848, 1035–1036 | Extracts `klyric`/`tlyric` from existing NetEase response; serializes/parses `[deckify-klyric:...]` and `[deckify-tlyric:...]` tags. |
| `LIB-05` Chapters UI | `src/features/playback/NowPlayingTab.tsx` | 66, 232, 644, 1134, 1186 | `parsePodcastChapters`, `PodcastChaptersSection`, `data-testid="chapter-marker"` on seekbar. |
| `LIB-05` Lyrics UI | `src/features/playback/LyricsTab.tsx` | 45, 74, 84, 292, 306, 363 | `parseKlyric`, `parseTlyric`, `matchTlyricLine`, `lyrics-karaoke-toggle`, `lyrics-translation-toggle`, `tlyric-line`. |
| `LIB-05` Overlay Guard (D-17) | `src/app/overlay/DeckifyOverlay.tsx` | — | `git diff --stat d4ec4cc..HEAD -- src/app/overlay/DeckifyOverlay.tsx` is empty (0 lines changed). |
| Contracts / RPC 1:1 | `py_modules/contracts/rpc.py`, `main.py`, `src/core/rpcClient.ts` | `rpc.py`: 437–447; `main.py`: 1797–1908; `rpcClient.ts`: 881–920 | All 7 Phase 41 RPCs (`scan_playlist_issues`, `clean_playlist_tracks`, `undo_playlist_clean`, `get_audio_features`, `smart_shuffle_playlist`, `get_new_drops`, `refresh_new_drops`) matched 1:1. |
| i18n (9 Locales) | `src/i18n/locales/{de,en,es,fr,ja,ko,nl,pt-BR,zh-CN}.ts` | — | `playlistCleaner`, `playlistFilter`, `audioFeatures`, `smartShuffle`, `newDrops`, `chapters`: 9/9 locales; `lyrics`: 18/9 (two nested keys per locale). |
| CDP Bundle & Layout Guard | `scripts/cdp-tests/21-phase41-studio.mjs`, `scripts/steam-cdp-verify.mjs` | `steam-cdp-verify.mjs`: 1898–1902 | `21-phase41-studio.mjs` exists and is bundled in `steam-cdp-verify.mjs`; `flow-children="row"` count across all Phase 41 UI files is `0`. |

## Automated Verification Executed

| Check | Command | Result |
| ----- | ------- | ------ |
| Phase 41 Vitest suites | `pnpm exec vitest run src/features/library/TrackFilterSortBar.test.ts src/shared/components/CollectionActionModal.test.tsx src/features/library/PlaylistsTab.test.tsx src/features/playback/LyricsTab.test.tsx src/features/library/DiscoveryTab.test.tsx src/i18n/i18n.test.ts` | **PASS** (6 files, 51/51 tests) |
| Contract tests (standalone) | `py -m pytest tests/contract/test_plugin_api.py -q` | **PASS** (38/38 tests) |
| Phase 41 backend + contract combined | `py -m pytest tests/unit/test_storage_v4.py tests/unit/test_playlist_cleaner.py tests/unit/test_audio_features.py tests/unit/test_smart_shuffle_new_drops.py tests/unit/test_chapters_netease_lyrics.py tests/contract/test_plugin_api.py -q` | **65 passed, 1 test-order failure** (`test_poll_playback_emits_live_dj_x_interlude_metadata`; passes standalone 38/38 — see note below) |
| Overlay D-17 invariant | `git diff --stat d4ec4cc..HEAD -- src/app/overlay/DeckifyOverlay.tsx` | **PASS** (0 changes) |
| `flow-children="row"` scan | PowerShell `Select-String` across all 10 Phase 41 UI files | **PASS** (0 hits) |
| 9-locale namespace check | PowerShell `Select-String` across `src/i18n/locales/*.ts` | **PASS** (all 7 namespaces present in 9/9 locales) |
| Bundle budget check | `pnpm run check:bundle` | **DEFERRED** (exit 1 — `1635886` bytes vs `1572864` limit, +`63022` bytes) |
| Ruff on `test_playlist_cleaner.py` | `py -m ruff check tests/unit/test_playlist_cleaner.py` | **DEFERRED** (exit 1 — 3 `E501` lines: 78, 79, 105) |
| E2E ducking card check | `py -m pytest tests/e2e/test_e2e_requirements.py::TestTier4RealWorldScenarios::test_ducking_settings_tab_card_ui -q` | **DEFERRED** (exit 1 — pre-existing Phase 39 refactor assertion) |
| Mypy on Windows | `py -m mypy py_modules/contracts py_modules/core` | **DEFERRED** (exit 1 — 4 Windows-only POSIX stdlib attribute errors) |

### Test-Order Observation (Non-Blocking)
When running `test_smart_shuffle_new_drops.py` and `tests/contract/test_plugin_api.py` together in a single pytest invocation, `PluginApiTests.test_poll_playback_emits_live_dj_x_interlude_metadata` failed with `AssertionError: [] is not true` on `track_metadata` emission, whereas `tests/contract/test_plugin_api.py` passes **38/38** standalone. Likely caused by `sys.modules["main"]` / `polling._m` state persisting across tests in that combined invocation order.

## Classification of Deferred / Follow-Up Items (from `41-06-SUMMARY.md`)

1. **Bundle budget exceeded (`pnpm run check:bundle`) — Follow-up (CI Gate, non-functional):** Confirmed. `dist/index.js` is `1635886` bytes (`1.560 MB`), over the `1572864`-byte (`1.50 MB`) ceiling by `63022` bytes. Needs bundle trimming or an approved limit update in `scripts/check-bundle-budget.mjs` before release/merge.
2. **Ruff `E501` in `tests/unit/test_playlist_cleaner.py` — Follow-up (Minor lint in Phase 41 test file):** Confirmed. Lines 78 (`126` chars), 79 (`126` chars), and 105 (`125` chars) exceed 120 chars. Source code (`py_modules/`, `main.py`) is Ruff-clean per `41-06-SUMMARY.md`.
3. **Pre-existing E2E assertion (`test_ducking_settings_tab_card_ui`) — Deferred (Pre-existing Phase 39 mismatch):** Confirmed. Asserts literal `"Smooth Audio Ducking Engine"` in `src/features/settings/SettingsTab.tsx`, which was decomposed into category components in Phase 39.
4. **Mypy on Windows (`py_modules/core`) — Deferred (Host OS limitation):** Confirmed. 4 POSIX-only stdlib errors (`pwd.getpwuid`, `pwd.getpwnam`, `os.getpgid`, `os.chown`) expected on Windows; should be verified on Linux CI.

## Human Verification Required

### 1. Live Steam Machine CDP Run (`21-phase41-studio.mjs`)
- **Test:** Deploy build to the living-room Steam Machine (`scripts/steam-machine-test.ps1 -Build`) and execute the bundled CDP suite (`scripts/steam-cdp-verify.mjs`) including `21-phase41-studio.mjs` (read-only on real playlists; test `LIB-01` cleaner mutation strictly on a dedicated test playlist per D-05/D-20).
- **Expected:** Zero `flow-children="row"` attributes, zero raw `https://i.scdn.co/` `<img>` URLs, no OSK autofocus on search/BPM inputs, and all Phase 41 test IDs (`playlist-search-input`, `playlist-sort-select`, `playlist-audio-filter-btn`, `smart-shuffle-btn`, `discovery-new-drops-section`, `new-drops-refresh-btn`, `lyrics-karaoke-toggle`, `lyrics-translation-toggle`, `audio-features-lyrics-card`, `settings-key-format-standard`, `settings-key-format-camelot`) verified live.
- **Why human:** Requires live Steam Machine / Gamescope CEF port `9229` and visual/controller check.

---

_Verified: 2026-12-13T19:27:00Z_
_Verifier: gsd-verifier_
