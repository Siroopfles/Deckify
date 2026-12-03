---
phase: 28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify
verified: 2026-12-03T08:15:00Z
status: passed
score: 16/16 must-haves verified
covered_files:
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-01-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-01-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-02-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-02-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-03-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-03-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-04-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-04-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-05-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-05-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-06-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-06-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-07-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-07-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-08-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-08-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-09-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-09-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-10-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-10-SUMMARY.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-11-PLAN.md"
  - ".planning/phases/28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify/28-11-SUMMARY.md"
  - "main.py"
  - "py_modules/cdp_bridge.py"
  - "py_modules/common.py"
  - "py_modules/engine.py"
  - "py_modules/resilience.py"
  - "py_modules/rpc_library.py"
  - "src/components/DeckifyExpandedModal.tsx"
  - "src/components/common/CollectionActionModal.tsx"
  - "src/components/common/JamQrModal.test.tsx"
  - "src/components/common/JamQrModal.tsx"
  - "src/components/common/OfflineStatusUI.tsx"
  - "src/components/tabs/AlbumsTab.tsx"
  - "src/components/tabs/DevicesTab.tsx"
  - "src/components/tabs/DiscoveryTab.tsx"
  - "src/components/tabs/LikedSongsTab.tsx"
  - "src/components/tabs/LyricsTab.tsx"
  - "src/components/tabs/NowPlayingTab.tsx"
  - "src/components/tabs/PlaylistsTab.tsx"
  - "src/components/tabs/PodcastsTab.tsx"
  - "src/components/tabs/SearchTab.tsx"
  - "src/components/tabs/SettingsTab.tsx"
  - "src/index.tsx"
  - "src/types.ts"
  - "tests/test_cdp_bridge.py"
  - "tests/test_offline_downloads.py"
  - "tests/test_travel_mode.py"
covered_digest: "v4:sha256:e24cd430b0b878e4e674b86f5b8e3b2dcec5e80040d4f081732cb2fd4b4bfe82"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 16/16
  gaps_closed:
    - "G-28-1 (28-08, 28-10): wait_for_cdp_ready on start_spotify_client + single retry on not-ready errors, AlbumAPI.setOffline/OfflineAPI download fallbacks, wrapped & focus-trapped EngineSwitchDownloadModal with B-button cancel and switching toast"
    - "G-28-2 (28-08, 28-09, 28-10): deduplicated travel_mode_changed emission, top-level QAM Offline / Travel Mode ToggleField, travel_mode_show_when_online setting & conditional focus-visible travel-mode-header-pill, Travel Mode exit focus restoration, and DiscoveryTab auto-refresh on travelModeEnabled change (verified via Playwright CDP re-verification on 2026-11-28)"
    - "G-28-3 (28-08, 28-09, 28-10): nested/polled SocialConnectAPI join_url extraction with active=False guard when join_url is null, strict spotify_client JamQrCard guard without silent track deep-link fallback, and Retry Jam wiring"
    - "UAT Test 1 / CDP-01 (28-11): cdp_get_offline_status() enriches OfflineAPI.getDownloads() items via OfflineAPI.getAvailabilitySync()/getAvailability() and preserves cached downloading/downloaded state and progress in offline_downloads.json when explicit state/progress fields are omitted (Playwright CDP UAT Test 1 passed 2026-11-29)"
    - "UAT Test 3 / JAM-01 (28-11): _EXTRACT_JAM_JOIN_URL_JS, cdp_start_spotify_jam(), and cdp_get_jam_status() extract joinSessionShortLinkQR, joinSessionShortLink, joinSessionUri, probe getShortInviteLink/getCachedShortInviteLink/getShortInviteLinks, and poll fetchCurrentSession/currentSession while enforcing active=False when join_url is null (Playwright CDP UAT Test 3 passed 2026-11-29)"
  gaps_remaining: []
  regressions: []
---

# Phase 28: CDP Offline Downloads, Wi-Fi Travel Mode & Living Room Spotify Jam Verification Report

**Phase Goal:** Users can download playlists, albums, and podcast episodes for offline playback with a 3.0 GB free-space guardrail, automatically filter to downloaded content in Offline Travel Mode when Wi-Fi disconnects, and host living-room Spotify Jam sessions via scannable QR codes.
**Verified:** 2026-12-03T08:15:00Z
**Status:** passed
**Re-verification:** Yes — refreshed stale verification fingerprint after subsequent milestone edits to shared backend/frontend files (`main.py`, `py_modules/common.py`, `py_modules/engine.py`, `py_modules/resilience.py`, `py_modules/rpc_library.py`, `src/components/DeckifyExpandedModal.tsx`, `src/components/tabs/DiscoveryTab.tsx`, `src/components/tabs/SettingsTab.tsx`, `src/types.ts`). All Phase 28 symbols, wiring, unit tests, and completed `28-UAT.md` live SteamOS Playwright CDP checks remain intact.

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `get_disk_free_bytes` uses `os.statvfs(target).f_bavail * st.f_frsize` on POSIX (with `shutil.disk_usage` fallback on Windows) and `check_disk_guardrail` blocks downloads below `offline_min_free_gb` (`3.0 GB` default) | ✓ VERIFIED | `py_modules/common.py:636-680`; `tests/test_offline_downloads.py` |
| 2 | `cdp_bridge.py` exposes `OfflineAPI` & `SocialConnectAPI` CDP probes with atomic `.tmp` + `os.replace` `offline_downloads.json` cache and idempotent URI handling | ✓ VERIFIED | `py_modules/cdp_bridge.py`; `tests/test_offline_downloads.py` |
| 3 | `configure_offline_storage_path` validates writeability, rejects control chars/relative paths, and runs `flatpak override --user --filesystem=<abspath>` via `_build_deck_command` without `shell=True` | ✓ VERIFIED | `py_modules/engine.py:522-595`; `tests/test_offline_downloads.py` |
| 4 | `SessionBookmarkManager` suppresses auto Travel Mode for `WAKE_GRACE_WINDOW_S = 10.0` after wake recovery, auto-activates on sustained Wi-Fi drop, auto-exits on stabilization unless `travel_mode_manual` is sticky ON, and `filter_items_for_travel_mode` filters library items | ✓ VERIFIED | `py_modules/resilience.py:25,499-550`; `tests/test_travel_mode.py` |
| 5 | `rpc_library.py` annotates `offline_state` and `offline_progress` on playlists, albums, shows, and episodes | ✓ VERIFIED | `py_modules/rpc_library.py:49,136,1155,1190,1302,1362`; `tests/test_offline_downloads.py` |
| 6 | `main.py` exposes all 9 Phase 28 RPCs via `await _exec(...)`, enforces active-download disk guardrail in `_poll_playback`, and emits `travel_mode_changed` / `low_disk_space` | ✓ VERIFIED | `main.py:1931-2085`; `tests/test_offline_downloads.py` |
| 7 | `src/types.ts` defines `OfflineState`, `OfflineDownloadItem`, `JamSessionStatus` and extends `EngineSettings`, `BackendStatus`, and library item types | ✓ VERIFIED | `src/types.ts:84-174,382,488-491`; `pnpm run typecheck` exit 0 |
| 8 | `<JamQrCard>` & `<JamQrModal>` render `#FFFFFF` quiet-zone `QRCodeSVG`, `librespot` deep-link share fallback + 1-click switch CTA, and `previousFocusRef` focus restoration | ✓ VERIFIED | `src/components/common/JamQrModal.tsx`; `src/components/common/JamQrModal.test.tsx` (11/11 passed) |
| 9 | Offline download toggles, `↓ %` / `✓` badges, 4px progress bars, Travel Mode banner/filtering, and graceful offline degradation are wired across `CollectionActionModal` and all 7 library/online tabs | ✓ VERIFIED | `OfflineStatusUI.tsx`, `CollectionActionModal.tsx`, `PlaylistsTab.tsx`, `AlbumsTab.tsx`, `PodcastsTab.tsx`, `LikedSongsTab.tsx`, `DiscoveryTab.tsx`, `SearchTab.tsx`, `LyricsTab.tsx` |
| 10 | `NowPlayingTab` & `DevicesTab` expose `"Start / Share Spotify Jam"` + `"Jam Active"` pill + `"End Jam"`; `SettingsTab` exposes Travel Mode toggles (including `travel_mode_show_when_online`), disk guardrail slider, storage path, Downloads Manager, and guarded `BulkDeleteConfirmModal` | ✓ VERIFIED | `NowPlayingTab.tsx`, `DevicesTab.tsx`, `SettingsTab.tsx:396,531,605,665,755,2571` |
| 11 | `DeckifyExpandedModal` preserves hook order, wires `EngineSwitchDownloadModal` (`pendingEngineSwitchDownload`), `JamQrModal`, `Travel Mode` header pill, and `vgp_oncancel` sub-modal guards | ✓ VERIFIED | `src/components/DeckifyExpandedModal.tsx:287-338,749-775,2275-2288,2702-2860` |
| 12 | Quick Access Menu (`src/index.tsx`) exposes `"Offline / Travel Mode"` `ToggleField` at top-level (playing & stopped) wired to `set_travel_mode` and synced with `travel_mode_changed` | ✓ VERIFIED | `src/index.tsx:1101-1118,1351,1822,1855` |
| 13 | **G-28-1 Closure (`28-08`, `28-10`):** `start_spotify_client` awaits `wait_for_cdp_ready`, `toggle_offline_download` retries once on CDP not-ready, `cdp_set_offline_download` supports `AlbumAPI.setOffline` & `OfflineAPI` fallbacks, and `EngineSwitchDownloadModal` wraps buttons inside 460px with `retainFocus`, `onCancelButton`, rAF focus transfer/restoration, and switching toast | ✓ VERIFIED | `py_modules/cdp_bridge.py`; `main.py`; `src/components/DeckifyExpandedModal.tsx:2784-2860` |
| 14 | **G-28-2 Closure (`28-08`, `28-09`, `28-10`):** `set_travel_mode` deduplicates `travel_mode_changed`, `travel_mode_show_when_online` defaults to `False` and is configurable in `SettingsTab`, QAM surfaces `renderTravelModeToggle()` at top-level, `travel-mode-header-pill` hides when online unless configured and shows focus halo + restores focus on Travel Mode exit, and `DiscoveryTab` reloads on `travelModeEnabled` change | ✓ VERIFIED | `py_modules/common.py:197,505`; `main.py:1175,2029`; `src/index.tsx:1351`; `SettingsTab.tsx:665,2571`; `DiscoveryTab.tsx:347-442`; `DeckifyExpandedModal.tsx:2275-2288`; `28-UAT.md` Test 2 pass |
| 15 | **G-28-3 Closure (`28-08`, `28-09`, `28-10`):** `JamQrCard` never falls back to track deep-links on `spotify_client` and renders `Retry Jam`; `DeckifyExpandedModal` gates `active` on `join_url` and wires `onRetryJam={handleOpenJamModal}` | ✓ VERIFIED | `src/components/common/JamQrModal.tsx`; `src/components/DeckifyExpandedModal.tsx:2763-2779` |
| 16 | **UAT `28-11` Closure (`CDP-01` & `JAM-01`):** `cdp_get_offline_status()` checks `OfflineAPI.getAvailabilitySync()`/`getAvailability()` and preserves cached `"downloading"`/`"downloaded"` state when `OfflineAPI.getDownloads()` omits explicit `offline_state`/`progress`; `_EXTRACT_JAM_JOIN_URL_JS`, `cdp_start_spotify_jam()`, and `cdp_get_jam_status()` extract `joinSessionShortLinkQR`/`joinSessionShortLink`/`joinSessionUri`, probe `getShortInviteLink`/`getCachedShortInviteLink`/`getShortInviteLinks`, and poll `fetchCurrentSession`/`currentSession` while enforcing `active=False` when `join_url` is null | ✓ VERIFIED | `py_modules/cdp_bridge.py`; `tests/test_offline_downloads.py`; `28-UAT.md` Tests 1 & 3 pass (2026-11-29) |

**Score:** 16/16 must-haves verified (0 behavior-unverified)

### Advisory (New Scope, Unevidenced)

None

### Required Artifacts

| Artifact | Expected | Status | Details |
| --- | --- | --- | --- |
| `py_modules/common.py` | `DEFAULT_SETTINGS` offline/travel keys (incl. `travel_mode_show_when_online`), `get_disk_free_bytes`, `check_disk_guardrail`, `clamp_offline_min_free_gb` | ✓ VERIFIED | Substantive & wired (`f_bavail * f_frsize`, `[0.5, 50.0]` clamp, `bool` coercion) |
| `py_modules/cdp_bridge.py` | `wait_for_cdp_ready`, `OfflineAPI`/`AlbumAPI` & `SocialConnectAPI` CDP probes, `cdp_get_offline_status()` cache preservation + `getAvailabilitySync`, `_EXTRACT_JAM_JOIN_URL_JS` short-link/session extraction | ✓ VERIFIED | Substantive & wired |
| `py_modules/engine.py` | `validate_offline_storage_path`, `configure_offline_storage_path` | ✓ VERIFIED | Substantive & wired (`L522-595`, no `shell=True`, scoped `--filesystem=`) |
| `py_modules/resilience.py` | `WAKE_GRACE_WINDOW_S = 10.0`, Travel Mode state machine, `filter_items_for_travel_mode` | ✓ VERIFIED | Substantive & wired (`L25`, `L499-550`) |
| `py_modules/rpc_library.py` | `annotate_offline_metadata` | ✓ VERIFIED | Applied across playlists, albums, shows, episodes (`L49,136,1155,1190,1302,1362`) |
| `main.py` | 9 Phase 28 RPCs, CDP readiness waits/retries, deduplicated `travel_mode_changed`, `_poll_playback` guardrail | ✓ VERIFIED | All blocking calls offloaded via `await _exec(...)` (`L1931-2085`) |
| `src/types.ts` | `OfflineState`, `OfflineDownloadItem`, `JamSessionStatus`, extended settings/status (incl. `travel_mode_show_when_online`) | ✓ VERIFIED | Compiled cleanly with `tsc --noEmit` (`L84-174,382,488-491`) |
| `src/components/common/JamQrModal.tsx` | `buildSpotifyDeepLink`, `JamQrCard` (`spotify_client` guard + `Retry Jam`), `JamQrModal` | ✓ VERIFIED | `#FFFFFF` quiet-zone `QRCodeSVG` + `previousFocusRef` restoration |
| `src/components/common/OfflineStatusUI.tsx` | `OfflineBadge`, `OfflineProgressBar`, `OfflineDownloadButton`, `TravelModeBanner` | ✓ VERIFIED | Shared primitives used across tabs |
| `src/components/common/CollectionActionModal.tsx` | Offline download toggle row | ✓ VERIFIED | Wired to `onToggleOfflineDownload` |
| `src/components/tabs/*` | Library/online tab filtering, Discovery refresh, Jam controls, Settings manager | ✓ VERIFIED | Updated and wired across all tabs |
| `src/components/DeckifyExpandedModal.tsx` | Wrapped/focus-trapped `EngineSwitchDownloadModal` (`pendingEngineSwitchDownload`), conditional focus-visible `travel-mode-header-pill`, exit focus restore, `JamQrModal` `onRetryJam`, `vgp_oncancel` | ✓ VERIFIED | Hook order preserved; ESLint & `tsc` clean |
| `src/index.tsx` | Top-level QAM `Offline / Travel Mode` `ToggleField` (`renderTravelModeToggle`) | ✓ VERIFIED | Wired to `set_travel_mode` & `travel_mode_changed` (`L1101-1118,1351,1822,1855`) |
| `tests/test_offline_downloads.py` | Unit tests for offline downloads, disk guardrail, `cdp_get_offline_status` cache preservation & `getAvailabilitySync`, and `SocialConnectAPI` short-link/session schemas | ✓ VERIFIED | All tests in `test_offline_downloads.py` pass |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| --- | --- | --- | --- |
| Phase 28 Python unit tests | `py -3 -m unittest tests/test_offline_downloads.py tests/test_cdp_bridge.py tests/test_travel_mode.py -q` | Ran 54 tests in 1.830s — OK | ✓ PASS |
| Phase 28 frontend JamQrModal tests | `pnpm test -- --run src/components/common/JamQrModal.test.tsx` | 1 test file, 11 tests passed | ✓ PASS |
| Full Python unittest suite | `py -3 -m unittest discover -s tests -p "test_*.py"` | 846 tests OK (verified by orchestrator on current codebase) | ✓ PASS |
| Full Vitest frontend test suite | `pnpm test -- --run` | 36 files, 475 tests passed (verified by orchestrator on current codebase) | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` | 0 errors (verified by orchestrator on current codebase) | ✓ PASS |
| ESLint static analysis | `pnpm run lint` | 0 errors (verified by orchestrator on current codebase) | ✓ PASS |
| Production Rollup bundle | `pnpm run build` | created `dist` in 11.7s (verified by orchestrator on current codebase) | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| --- | --- | --- | --- | --- |
| `CDP-01` | 28-01, 28-03, 28-04, 28-05, 28-06, 28-07, 28-08, 28-10, 28-11 | Offline downloads via CDP `OfflineAPI` with 1-click engine switch prompt, live progress/badges, `os.statvfs` 3.0 GB guardrail, configurable storage path, & Downloads Manager | ✓ SATISFIED (`28-UAT.md` Test 1 passed 2026-11-29) | `py_modules/common.py`, `cdp_bridge.py`, `engine.py`, `rpc_library.py`, `main.py`, `OfflineStatusUI.tsx`, `SettingsTab.tsx`, `DeckifyExpandedModal.tsx`, `tests/test_offline_downloads.py` |
| `CDP-02` | 28-02, 28-03, 28-04, 28-05, 28-06, 28-07, 28-08, 28-09, 28-10 | Manual & auto Offline / Travel Mode (10s wake grace window, sticky manual lock) filtering library views to downloaded content & cached `.lrc` lyrics | ✓ SATISFIED (`28-UAT.md` Test 2 passed 2026-11-28) | `py_modules/resilience.py`, `main.py`, `src/index.tsx`, `DeckifyExpandedModal.tsx`, `SettingsTab.tsx`, `DiscoveryTab.tsx`, all 7 library/online tabs |
| `JAM-01` | 28-01, 28-03, 28-04, 28-06, 28-07, 28-08, 28-09, 28-10, 28-11 | Start/share Spotify Jam from `NowPlayingTab`, `DevicesTab`, or reusable `JamQrCard`/`JamQrModal` (ready for Phase 29 `TvSplitView`) with `QRCodeSVG` & `librespot` deep-link fallback | ✓ SATISFIED (`28-UAT.md` Test 3 passed 2026-11-29) | `py_modules/cdp_bridge.py`, `main.py`, `JamQrModal.tsx`, `NowPlayingTab.tsx`, `DevicesTab.tsx`, `DeckifyExpandedModal.tsx`, `tests/test_offline_downloads.py` |

Orphaned requirements: None (all 3 Phase 28 requirements `CDP-01`, `CDP-02`, `JAM-01` in `REQUIREMENTS.md` are accounted for).

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| --- | --- | --- | --- | --- |
| None | - | Scanned `py_modules/*.py`, `src/*.ts`, `src/*.tsx`, `src/components/**/*.tsx` for `TBD`, `FIXME`, `XXX` | - | 0 debt markers found |

### Human Verification Required

None — all 3 live SteamOS Playwright CDP UAT scenarios (`CDP-01`, `CDP-02`, `JAM-01`) are recorded as passed in `28-UAT.md` (`status: complete`, `3/3 passed`, `0 pending`).

---

_Verified: 2026-12-03T08:15:00Z_
_Verifier: the agent (gsd-verifier)_
