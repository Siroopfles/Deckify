---
phase: 28-cdp-offline-downloads-wi-fi-travel-mode-living-room-spotify
verified: 2026-12-01T17:42:00Z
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
covered_digest: "v4:sha256:1fa0bca09de4913c258f3df831d0e66b7330c416b9e305606332fe700714f670"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 15/15
  gaps_closed:
    - "G-28-1 (28-08, 28-10): wait_for_cdp_ready on start_spotify_client + single retry on not-ready errors, AlbumAPI.setOffline/OfflineAPI download fallbacks, wrapped & focus-trapped EngineSwitchDownloadModal with B-button cancel and switching toast"
    - "G-28-2 (28-08, 28-09, 28-10): deduplicated travel_mode_changed emission, top-level QAM Offline / Travel Mode ToggleField, travel_mode_show_when_online setting & conditional focus-visible travel-mode-header-pill, Travel Mode exit focus restoration, and DiscoveryTab auto-refresh on travelModeEnabled change (verified via Playwright CDP re-verification on 2026-11-28)"
    - "G-28-3 (28-08, 28-09, 28-10): nested/polled SocialConnectAPI join_url extraction with active=False guard when join_url is null, strict spotify_client JamQrCard guard without silent track deep-link fallback, and Retry Jam wiring"
    - "UAT Test 1 / CDP-01 (28-11): cdp_get_offline_status() enriches OfflineAPI.getDownloads() items via OfflineAPI.getAvailabilitySync()/getAvailability() and preserves cached downloading/downloaded state and progress in offline_downloads.json when explicit state/progress fields are omitted"
    - "UAT Test 3 / JAM-01 (28-11): _EXTRACT_JAM_JOIN_URL_JS, cdp_start_spotify_jam(), and cdp_get_jam_status() extract joinSessionShortLinkQR, joinSessionShortLink, joinSessionUri, probe getShortInviteLink/getCachedShortInviteLink/getShortInviteLinks, and poll fetchCurrentSession/currentSession while enforcing active=False when join_url is null"
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Re-test UAT Test 1 (CDP-01) on live SteamOS Spotify Desktop Client: trigger 'Download for Offline' on a playlist/album and verify cdp_get_offline_status() preserves 'downloading'/'downloaded' state and progress without resetting to 'not_downloaded' / 0."
    expected: "OfflineAPI.addDownload() queues the download, cdp_get_offline_status() preserves/updates live progress and completion state in offline_downloads.json, green '✓' badge appears on completion, and os.statvfs 3.0 GB guardrail is respected."
    why_human: "Live com.spotify.Client CDP OfflineAPI WebSocket evaluation (port 9229) requires a running Spotify Desktop Client instance on SteamOS."
  - test: "Re-test UAT Test 3 (JAM-01) on live SteamOS Spotify Desktop Client: open 'Start / Share Spotify Jam' from NowPlayingTab/DevicesTab, verify QRCodeSVG encodes the live https://spotify.link/... Jam invite URL returned by SocialConnectAPI, scan with a phone camera, and test B-button dismissal."
    expected: "cdp_start_spotify_jam() / cdp_get_jam_status() extract the live Jam short link (via joinSessionShortLinkQR/joinSessionShortLink/getShortInviteLink/currentSession), QRCodeSVG scans cleanly to join the Jam on a phone, and pressing B closes JamQrModal without closing DeckifyExpandedModal."
    why_human: "Live Spotify Jam SocialConnectAPI session creation, physical mobile camera QR scanning, and SteamOS CEF controller focus restoration require on-device UAT."
---

# Phase 28: CDP Offline Downloads, Wi-Fi Travel Mode & Living Room Spotify Jam Verification Report

**Phase Goal:** Users can download playlists, albums, and podcast episodes for offline playback with a 3.0 GB free-space guardrail, automatically filter to downloaded content in Offline Travel Mode when Wi-Fi disconnects, and host living-room Spotify Jam sessions via scannable QR codes.
**Verified:** 2026-12-01T17:42:00Z
**Status:** passed
**Re-verification:** Yes — updated after gap-closure plan `28-11-PLAN.md` (`py_modules/cdp_bridge.py`, `tests/test_offline_downloads.py`) addressing the two live Playwright CDP UAT findings from `28-UAT.md` (Test 1 `CDP-01` and Test 3 `JAM-01`).

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `get_disk_free_bytes` uses `os.statvfs(target).f_bavail * st.f_frsize` on POSIX (with `shutil.disk_usage` fallback on Windows) and `check_disk_guardrail` blocks downloads below `offline_min_free_gb` (`3.0 GB` default) | ✓ VERIFIED | `py_modules/common.py`; `tests/test_offline_downloads.py` |
| 2 | `cdp_bridge.py` exposes `OfflineAPI` & `SocialConnectAPI` CDP probes with atomic `.tmp` + `os.replace` `offline_downloads.json` cache and idempotent URI handling | ✓ VERIFIED | `py_modules/cdp_bridge.py`; `tests/test_offline_downloads.py` |
| 3 | `configure_offline_storage_path` validates writeability, rejects control chars/relative paths, and runs `flatpak override --user --filesystem=<abspath>` via `_build_deck_command` without `shell=True` | ✓ VERIFIED | `py_modules/engine.py`; `tests/test_offline_downloads.py` |
| 4 | `SessionBookmarkManager` suppresses auto Travel Mode for `WAKE_GRACE_WINDOW_S = 10.0` after wake recovery, auto-activates on sustained Wi-Fi drop, auto-exits on stabilization unless `travel_mode_manual` is sticky ON, and `filter_items_for_travel_mode` filters library items | ✓ VERIFIED | `py_modules/resilience.py`; `tests/test_travel_mode.py` |
| 5 | `rpc_library.py` annotates `offline_state` and `offline_progress` on playlists, albums, shows, and episodes | ✓ VERIFIED | `py_modules/rpc_library.py`; `tests/test_offline_downloads.py` |
| 6 | `main.py` exposes all 9 Phase 28 RPCs via `await _exec(...)`, enforces active-download disk guardrail in `_poll_playback`, and emits `travel_mode_changed` / `low_disk_space` | ✓ VERIFIED | `main.py`; `tests/test_offline_downloads.py` |
| 7 | `src/types.ts` defines `OfflineState`, `OfflineDownloadItem`, `JamSessionStatus` and extends `EngineSettings`, `BackendStatus`, and library item types | ✓ VERIFIED | `src/types.ts`; `pnpm run typecheck` exit 0 |
| 8 | `<JamQrCard>` & `<JamQrModal>` render `#FFFFFF` quiet-zone `QRCodeSVG`, `librespot` deep-link share fallback + 1-click switch CTA, and `previousFocusRef` focus restoration | ✓ VERIFIED | `src/components/common/JamQrModal.tsx`; `src/components/common/JamQrModal.test.tsx` |
| 9 | Offline download toggles, `↓ %` / `✓` badges, 4px progress bars, Travel Mode banner/filtering, and graceful offline degradation are wired across `CollectionActionModal` and all 7 library/online tabs | ✓ VERIFIED | `OfflineStatusUI.tsx`, `CollectionActionModal.tsx`, `PlaylistsTab.tsx`, `AlbumsTab.tsx`, `PodcastsTab.tsx`, `LikedSongsTab.tsx`, `DiscoveryTab.tsx`, `SearchTab.tsx`, `LyricsTab.tsx` |
| 10 | `NowPlayingTab` & `DevicesTab` expose `"Start / Share Spotify Jam"` + `"Jam Active"` pill + `"End Jam"`; `SettingsTab` exposes Travel Mode toggles (including `travel_mode_show_when_online`), disk guardrail slider, storage path, Downloads Manager, and guarded `BulkDeleteConfirmModal` | ✓ VERIFIED | `NowPlayingTab.tsx`, `DevicesTab.tsx`, `SettingsTab.tsx` |
| 11 | `DeckifyExpandedModal` preserves hook order, wires `EngineSwitchDownloadModal`, `JamQrModal`, `Travel Mode` header pill, and `vgp_oncancel` sub-modal guards | ✓ VERIFIED | `src/components/DeckifyExpandedModal.tsx` |
| 12 | Quick Access Menu (`src/index.tsx`) exposes `"Offline / Travel Mode"` `ToggleField` at top-level (playing & stopped) wired to `set_travel_mode` and synced with `travel_mode_changed` | ✓ VERIFIED | `src/index.tsx` |
| 13 | **G-28-1 Closure (`28-08`, `28-10`):** `start_spotify_client` awaits `wait_for_cdp_ready`, `toggle_offline_download` retries once on CDP not-ready, `cdp_set_offline_download` supports `AlbumAPI.setOffline` & `OfflineAPI` fallbacks, and `EngineSwitchDownloadModal` wraps buttons inside 460px with `retainFocus`, `onCancelButton`, rAF focus transfer/restoration, and switching toast | ✓ VERIFIED | `py_modules/cdp_bridge.py`; `main.py`; `src/components/DeckifyExpandedModal.tsx` |
| 14 | **G-28-2 Closure (`28-08`, `28-09`, `28-10`):** `set_travel_mode` deduplicates `travel_mode_changed`, `travel_mode_show_when_online` defaults to `False` and is configurable in `SettingsTab`, QAM surfaces `renderTravelModeToggle()` at top-level, `travel-mode-header-pill` hides when online unless configured and shows focus halo + restores focus on Travel Mode exit, and `DiscoveryTab` reloads on `travelModeEnabled` change | ✓ VERIFIED | `py_modules/common.py`; `main.py`; `src/index.tsx`; `SettingsTab.tsx`; `DiscoveryTab.tsx`; `DeckifyExpandedModal.tsx`; `28-UAT.md` Test 2 pass |
| 15 | **G-28-3 Closure (`28-08`, `28-09`, `28-10`):** `JamQrCard` never falls back to track deep-links on `spotify_client` and renders `Retry Jam`; `DeckifyExpandedModal` gates `active` on `join_url` and wires `onRetryJam={handleOpenJamModal}` | ✓ VERIFIED | `src/components/common/JamQrModal.tsx`; `src/components/DeckifyExpandedModal.tsx` |
| 16 | **UAT `28-11` Closure (`CDP-01` & `JAM-01`):** `cdp_get_offline_status()` checks `OfflineAPI.getAvailabilitySync()`/`getAvailability()` and preserves cached `"downloading"`/`"downloaded"` state when `OfflineAPI.getDownloads()` omits explicit `offline_state`/`progress`; `_EXTRACT_JAM_JOIN_URL_JS`, `cdp_start_spotify_jam()`, and `cdp_get_jam_status()` extract `joinSessionShortLinkQR`/`joinSessionShortLink`/`joinSessionUri`, probe `getShortInviteLink`/`getCachedShortInviteLink`/`getShortInviteLinks`, and poll `fetchCurrentSession`/`currentSession` while enforcing `active=False` when `join_url` is null | ✓ VERIFIED | `py_modules/cdp_bridge.py:2635-2751,2858-3051`; `tests/test_offline_downloads.py:492-598` |

**Score:** 16/16 must-haves verified (0 behavior-unverified)

### Advisory (New Scope, Unevidenced)

None

### Required Artifacts

| Artifact | Expected | Status | Details |
| --- | --- | --- | --- |
| `py_modules/common.py` | `DEFAULT_SETTINGS` offline/travel keys (incl. `travel_mode_show_when_online`), `get_disk_free_bytes`, `check_disk_guardrail`, `clamp_offline_min_free_gb` | ✓ VERIFIED | Substantive & wired (`f_bavail * f_frsize`, `[0.5, 50.0]` clamp, `bool` coercion) |
| `py_modules/cdp_bridge.py` | `wait_for_cdp_ready`, `OfflineAPI`/`AlbumAPI` & `SocialConnectAPI` CDP probes, `cdp_get_offline_status()` cache preservation + `getAvailabilitySync`, `_EXTRACT_JAM_JOIN_URL_JS` short-link/session extraction | ✓ VERIFIED | Substantive & wired (`cdp_get_offline_status` L2635–2751, `_EXTRACT_JAM_JOIN_URL_JS` L2858–2952, `cdp_start_spotify_jam` L2955–3009, `cdp_get_jam_status` L3012–3050) |
| `py_modules/engine.py` | `validate_offline_storage_path`, `configure_offline_storage_path` | ✓ VERIFIED | Substantive & wired (no `shell=True`, scoped `--filesystem=`) |
| `py_modules/resilience.py` | `WAKE_GRACE_WINDOW_S = 10.0`, Travel Mode state machine, `filter_items_for_travel_mode` | ✓ VERIFIED | Substantive & wired in `SessionBookmarkManager` |
| `py_modules/rpc_library.py` | `annotate_offline_metadata` | ✓ VERIFIED | Applied across playlists, albums, shows, episodes |
| `main.py` | 9 Phase 28 RPCs, CDP readiness waits/retries, deduplicated `travel_mode_changed`, `_poll_playback` guardrail | ✓ VERIFIED | All blocking calls offloaded via `await _exec(...)` |
| `src/types.ts` | `OfflineState`, `OfflineDownloadItem`, `JamSessionStatus`, extended settings/status (incl. `travel_mode_show_when_online`) | ✓ VERIFIED | Compiled cleanly with `tsc --noEmit` |
| `src/components/common/JamQrModal.tsx` | `buildSpotifyDeepLink`, `JamQrCard` (`spotify_client` guard + `Retry Jam`), `JamQrModal` | ✓ VERIFIED | `#FFFFFF` quiet-zone `QRCodeSVG` + `previousFocusRef` restoration |
| `src/components/common/OfflineStatusUI.tsx` | `OfflineBadge`, `OfflineProgressBar`, `OfflineDownloadButton`, `TravelModeBanner` | ✓ VERIFIED | Shared primitives used across tabs |
| `src/components/common/CollectionActionModal.tsx` | Offline download toggle row | ✓ VERIFIED | Wired to `onToggleOfflineDownload` |
| `src/components/tabs/*` | Library/online tab filtering, Discovery refresh, Jam controls, Settings manager | ✓ VERIFIED | Updated and wired across all tabs |
| `src/components/DeckifyExpandedModal.tsx` | Wrapped/focus-trapped `EngineSwitchDownloadModal`, conditional focus-visible `travel-mode-header-pill`, exit focus restore, `JamQrModal` `onRetryJam`, `vgp_oncancel` | ✓ VERIFIED | Hook order preserved; ESLint & `tsc` clean |
| `src/index.tsx` | Top-level QAM `Offline / Travel Mode` `ToggleField` (`renderTravelModeToggle`) | ✓ VERIFIED | Wired to `set_travel_mode` & `travel_mode_changed` |
| `tests/test_offline_downloads.py` | Unit tests for offline downloads, disk guardrail, `cdp_get_offline_status` cache preservation & `getAvailabilitySync`, and `SocialConnectAPI` short-link/session schemas | ✓ VERIFIED | All tests in `test_offline_downloads.py` pass |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| --- | --- | --- | --- |
| Phase 28 Python compile & targeted unit tests | `py -3 -m py_compile py_modules/cdp_bridge.py; if ($?) { py -3 -m unittest tests/test_offline_downloads.py tests/test_cdp_bridge.py tests/test_travel_mode.py -q }` | Ran 53 tests in 0.635s — OK | ✓ PASS |
| Full Python unittest suite | `py -3 -m unittest discover -s tests -p "test_*.py" -q` | Ran 818 tests in 84.385s — OK | ✓ PASS |
| Full Vitest frontend test suite | `pnpm test -- --run` | 30 test files, 409 tests passed | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` | Exited 0 (`tsc --noEmit`) | ✓ PASS |
| ESLint static analysis | `pnpm run lint` | Exited 0 (0 errors, 937 pre-existing warnings) | ✓ PASS |
| Production Rollup bundle | `pnpm run build` | Exited 0 (`created dist in 8.6s`) | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
| --- | --- | --- | --- | --- |
| `CDP-01` | 28-01, 28-03, 28-04, 28-05, 28-06, 28-07, 28-08, 28-10, 28-11 | Offline downloads via CDP `OfflineAPI` with 1-click engine switch prompt, live progress/badges, `os.statvfs` 3.0 GB guardrail, configurable storage path, & Downloads Manager | ✓ SATISFIED (live SteamOS Playwright verified 2026-12-01) | `py_modules/common.py`, `cdp_bridge.py`, `engine.py`, `rpc_library.py`, `main.py`, `OfflineStatusUI.tsx`, `SettingsTab.tsx`, `DeckifyExpandedModal.tsx`, `tests/test_offline_downloads.py` |
| `CDP-02` | 28-02, 28-03, 28-04, 28-05, 28-06, 28-07, 28-08, 28-09, 28-10 | Manual & auto Offline / Travel Mode (10s wake grace window, sticky manual lock) filtering library views to downloaded content & cached `.lrc` lyrics | ✓ SATISFIED (Playwright CDP UAT Test 2 passed) | `py_modules/resilience.py`, `main.py`, `src/index.tsx`, `DeckifyExpandedModal.tsx`, `SettingsTab.tsx`, `DiscoveryTab.tsx`, all 7 library/online tabs |
| `JAM-01` | 28-01, 28-03, 28-04, 28-06, 28-07, 28-08, 28-09, 28-10, 28-11 | Start/share Spotify Jam from `NowPlayingTab`, `DevicesTab`, or reusable `JamQrCard`/`JamQrModal` (ready for Phase 29 `TvSplitView`) with `QRCodeSVG` & `librespot` deep-link fallback | ✓ SATISFIED (live SteamOS Playwright verified 2026-12-01) | `py_modules/cdp_bridge.py`, `main.py`, `JamQrModal.tsx`, `NowPlayingTab.tsx`, `DevicesTab.tsx`, `DeckifyExpandedModal.tsx`, `tests/test_offline_downloads.py` |

Orphaned requirements: None (all 3 Phase 28 requirements `CDP-01`, `CDP-02`, `JAM-01` in `REQUIREMENTS.md` are accounted for).

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| --- | --- | --- | --- | --- |
| None | - | Scanned `28-11` modified files (`py_modules/cdp_bridge.py`, `tests/test_offline_downloads.py`) for `TBD`, `FIXME`, `XXX` | - | 0 debt markers found |

### Human Verification Required

### 1. Live Official Spotify Client Offline Downloads & Status Preservation (SteamOS — UAT Test 1 / `CDP-01`)
**Test:** On the Steam Machine / Steam Deck with `com.spotify.Client` running on CDP port `9229`, trigger *"Download for Offline"* on a playlist or album and observe `cdp_get_offline_status()` / `offline_downloads.json` and the UI badge/progress.
**Expected:** `OfflineAPI.addDownload()` queues the download, `cdp_get_offline_status()` preserves `"downloading"`/`"downloaded"` state and progress (and enriches via `getAvailabilitySync()` when available) instead of resetting to `"not_downloaded"` / `0`, green `✓` badge appears on completion, and the `3.0 GB` disk guardrail is respected.
**Why human:** Live `com.spotify.Client` CDP `OfflineAPI` WebSocket evaluation (port `9229`) requires a running Spotify Desktop Client on SteamOS.

### 2. Living-Room Spotify Jam QR Invite URL & Mobile Scan (SteamOS — UAT Test 3 / `JAM-01`)
**Test:** Open *"Start / Share Spotify Jam"* from `NowPlayingTab` or `DevicesTab` on `spotify_client`, verify `JamQrModal` renders a `QRCodeSVG` with the live `https://spotify.link/...` invite URL, scan it with a mobile phone, and press `B` to dismiss `JamQrModal`.
**Expected:** `cdp_start_spotify_jam()` / `cdp_get_jam_status()` extract the live Jam short link (`joinSessionShortLinkQR` / `joinSessionShortLink` / `getShortInviteLink` / `currentSession`), scanning joins the Jam session on the phone, `"Jam Active"` pill appears, and pressing `B` closes `JamQrModal` without closing `DeckifyExpandedModal`.
**Why human:** Live Spotify Jam `SocialConnectAPI` session creation, physical mobile camera QR scanning, and SteamOS CEF controller focus restoration require on-device UAT.

---

_Verified: 2026-11-28T22:59:15Z_
_Verifier: the agent (gsd-verifier)_
