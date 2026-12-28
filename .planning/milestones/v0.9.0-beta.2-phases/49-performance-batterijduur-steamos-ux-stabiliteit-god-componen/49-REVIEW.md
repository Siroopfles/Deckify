---
phase: 49-performance-batterijduur-steamos-ux-stabiliteit-god-componen
reviewed: 2026-12-20T17:45:00Z
depth: deep
files_reviewed: 136
diff_base: f36ad0d19f0ec61bb2b8dedd5e87851be5c74487
slices:
  - name: "Slice 1 — Backend Core, Integrations & RPC Mixins"
    files: 32
    critical: 2
    warning: 6
    info: 4
  - name: "Slice 2 — Backend Domains, Features & Python Tests"
    files: 35
    critical: 4
    warning: 14
    info: 6
  - name: "Slice 3 — Frontend App, Core, Stores, Shared & CDP Scripts"
    files: 38
    critical: 3
    warning: 9
    info: 5
  - name: "Slice 4 — Frontend Features & Phase 49 Vitest Tests"
    files: 31
    critical: 0
    warning: 15
    info: 12
findings:
  critical: 9
  warning: 44
  info: 27
  total: 80
status: issues_found
---

# Phase 49 Deep Code Review Report

**Phase:** 49 — Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits  
**Reviewed:** 2026-12-20T17:45:00Z  
**Depth:** `deep` (cross-file import graphs, call chains, concurrency, security, error handling, SteamOS/Deckify invariants, Spotify rate limits, and test quality)  
**Diff Base:** `f36ad0d19f0ec61bb2b8dedd5e87851be5c74487..HEAD`  
**Files Reviewed:** 136 (100% of phase scope, split across 4 parallel deep review slices)  
**Status:** `issues_found`

## Summary

| Severity | Count |
|----------|-------|
| Critical (`CR`) | 9 |
| Warning (`WR`) | 44 |
| Info (`IN`) | 27 |
| **Total** | **80** |

### Top Systemic Themes
1. **Spotify Rate-Limit & CircuitBreaker Safety (`CR-01`, `CR-02`, `CR-04`, `WR-04`, `WR-08`, `WR-09`, `WR-14`):** `Retry-After` on HTTP 429 is clamped to 60s (violating `docs/SPOTIFY_RATE_LIMITS.md`), non-429/5xx 4xx errors permanently wedge `CircuitBreaker._half_open_in_flight = True`, and sequential fallback loops swallow `SpotifyRateLimitError` without checking `is_rate_limit_breaker_open()`.
2. **Incomplete Phase 49 Guard & Schema Propagation (`CR-03`, `CR-05`, `CR-06`, `WR-01`, `WR-07`, `WR-18`, `WR-25`):** `discovery_mixes.json` v1/v2 mismatch between `playlists.py` and `discovery.py`; `_validate_playlist_id` imported but never called in `playlists_crud.py`; 8 MiB FLAC guard in `local_music/__init__.py` bypassed by `scanner.py`; `_dirty_bookmark` leaks across profile switches; `set_pa_volume_percent` skips `LD_LIBRARY_PATH` stripping and `timeout=`.
3. **Single-Channel Notification Router (D-13) Bypassed (`CR-07`, `CR-08`, `WR-37`):** 5 rollback handlers in `modalDrilldowns.ts` call both `notifyToast` and `emitBanner`; `handleTrackMetadataNotification` bypasses `notification_channels.track_change`; `setNotificationChannel` mutates in-memory store before RPC succeeds.
4. **React 19 / SteamOS GamepadUI Safety (`CR-09`, `WR-27`, `WR-31`, `WR-38`, `WR-39`, `WR-44`):** In-place mutation of React children array & `element.type` in `steamMenu.tsx`; `useEscapeAndRestoreFocus` re-runs on inline `onCancel` arrows; `OAuthQrModal` lacks Gamepad B (`onCancelButton`/`vgp_oncancel`); nested interactive buttons inside `InteractiveRow`.
5. **Systematic Circular Runtime Imports from God-Component Splits (`WR-21`, `WR-30`, `IN-10`):** Bidirectional runtime cycles remain across `modal*`, `qam*`, `tv*`, `NowPlaying*`, `Playlists*`, `Search*`, `LocalMusic*`, `Soundtracks*`, and `settings*`.
6. **Weak/Misleading Assertions (`WR-29`, `WR-20`, `IN-27`):** `27-phase49-perf-ux.mjs` hardcodes `lyricsCheck.ok = true` and queries a missing `[data-deckify-overlay="true"]` attribute; several Phase 49 backend/frontend tests skip real caller paths or rely on `readFileSync` substring checks.

### Hard Platform Invariants Check
- **Pure-stdlib Python:** Verified across reviewed core/integration modules.
- **`LD_LIBRARY_PATH` stripping:** Present in `mpris/worker_manager.py`, **missing** in `py_modules/domains/playback/volume.py:100-131` (`WR-15`).
- **Steam CEF CSP Proxy:** `_safe_image_url` and `imagePipeline.ts` enforce strict allowlists; minor inconsistencies in `DeckifyOverlayWrapper.tsx` (`WR-24`), `discovery_releases.py` (`WR-10`), `discovery.py`/`soundtrack.py` (`IN-07`).
- **PipeWire `steamwebhelper` isolation:** Not explicitly filtered in `set_pa_volume_percent` (`WR-15`).
- **Spotify Web API Rate Limits:** **Violated** by `CR-01`, `CR-02`, `CR-04`, `WR-09`, `WR-14`.

---

## Critical Issues (`CR-01` – `CR-09`)

### CR-01: `Retry-After` silently clamped to 60s in Spotify API 429 handler
- **Slice:** 1 (`py_modules/integrations/spotify/client.py:382-385`)
- **Issue:** `cooldown = min(_BREAKER_MAX_SECONDS, max(retry_after, exp_backoff))` clamps server-provided `Retry-After` down to `60.0s`. In Spotify Development Mode, `Retry-After` can exceed 20 hours (live incident: `73430.0s`). Hammering the API every 60s escalates penalties and violates `docs/SPOTIFY_RATE_LIMITS.md`.
- **Fix:** Cap only `exp_backoff`, never `retry_after`:
  ```python
  exp_backoff = min(_BREAKER_MAX_SECONDS, _BREAKER_BASE_SECONDS * (2 ** min(_BREAKER_FAILURES - 1, 6)))
  cooldown = max(retry_after, exp_backoff)
  ```

### CR-02: `CircuitBreaker` permanently wedges in `half_open` on 4xx `HTTPError`
- **Slice:** 1 (`py_modules/integrations/spotify/client.py:396-400`, `py_modules/integrations/spotify/lyrics_client.py:435-451`, `py_modules/core/circuit_breaker.py:72-86`)
- **Issue:** When `allow_request()` transitions `open -> half_open`, it sets `_half_open_in_flight = True`. Non-429/non-5xx `HTTPError` responses (`400`, `401`, `403`, `404`) call neither `record_success()` nor `record_failure()`, permanently wedging `spotify_api` or `lrclib` until plugin restart.
- **Fix:** Treat non-429/non-5xx `HTTPError` responses as upstream-reachable (`breaker.record_success()`) and guard `half_open` probes against `CancelledError` / unexpected exits via a `release_probe()` helper in `finally`.

### CR-03: Cross-profile schema mismatch on `discovery_mixes.json` (v1 flat vs v2 per-profile)
- **Slice:** 2 (`py_modules/domains/library/playlists.py:113-184` vs `py_modules/domains/library/discovery.py:50-86`)
- **Issue:** `discovery.py` writes v2 per-profile `{"version": 2, "profiles": {"<uid>": {"mixes": [...]}}}`, while `playlists.py` (`_refresh_cached_mix_tracks`, `_get_cached_mix_tracks`, `_get_cached_mix_meta`) still reads/writes flat top-level `disk_cache["mixes"]`. Breaks offline/403 mix fallback and leaks data across profiles.
- **Fix:** Route all `discovery_mixes.json` reads/writes in `playlists.py` through shared profile-scoped helpers operating on `disk_cache["profiles"][profile_key]["mixes"]` (with v1 read migration).

### CR-04: `SpotifyRateLimitError` swallowed in `recently-played` fallback loop without breaker check
- **Slice:** 2 (`py_modules/domains/library/discovery_mixes.py:553-570`)
- **Issue:** Inside `_fetch_made_for_you_section`, the loop issues up to 12+ sequential `GET playlists/{pl_id}` requests without checking `is_rate_limit_breaker_open()` and catches `except Exception as _exc:`, swallowing `SpotifyRateLimitError`. Violates `docs/SPOTIFY_RATE_LIMITS.md` checklist #3/#4.
- **Fix:** Check `if is_rate_limit_breaker_open(): break` before each call and `except SpotifyRateLimitError: break` before `except Exception`.

### CR-05: `_validate_playlist_id` imported but unused in `playlists_crud.py` (URL path injection)
- **Slice:** 2 (`py_modules/domains/library/playlists_crud.py:72-74, 94, 299-303, 424, 456, 495, 577`)
- **Issue:** `_validate_playlist_id` is wrapped/imported but never called; all 5 CRUD handlers use unvalidated `_normalize_playlist_id` directly in `f"playlists/{pid}/..."` Spotify URL paths.
- **Fix:** Replace `_normalize_playlist_id` with `_validate_playlist_id` and return `{"ok": False, "error": "Invalid playlist_id"}` when `None`.

### CR-06: 8 MiB FLAC metadata block guard bypassed during `LocalMusicScanner.scan()`
- **Slice:** 2 (`py_modules/features/local_music/scanner.py:12, 184` & `py_modules/features/local_music/__init__.py:31-67`)
- **Issue:** `MAX_FLAC_BLOCK_BYTES` (8 MiB) and `_has_oversized_flac_block` live in `local_music/__init__.py`, but `scanner.py` imports `parse_audio_metadata` directly from `.metadata`, completely bypassing the guard during library scans.
- **Fix:** Move `MAX_FLAC_BLOCK_BYTES` and `_has_oversized_flac_block` into `py_modules/features/local_music/metadata.py`.

### CR-07: Dual-channel notification rollbacks bypass `dispatchNotification` (violates D-13)
- **Slice:** 3 (`src/app/modal/modalDrilldowns.ts:451-452, 470-471, 513-514, 529-530, 547-548`)
- **Issue:** Five rollback handlers (`queue-reorder-error`, `queue-remove-error`, `like-error`, `repeat-error`, `shuffle-error`) call both `notifyToast(...)` and `emitBanner(...)` unconditionally, ignoring user channel preferences and emitting duplicate notifications.
- **Fix:** Route all 5 rollback error notifications exclusively through `dispatchNotification({ type: "playback_error", ... })`.

### CR-08: `handleTrackMetadataNotification` ignores `notification_channels.track_change` (violates D-13)
- **Slice:** 3 (`src/core/pluginRuntime.tsx:365-390`)
- **Issue:** Hardcodes `silentBannerEnabled !== false ? "silent_banner" : "toast"` instead of reading `getNotificationChannel("track_change")`. When `silent_banner_enabled === false`, calls `showTrackToaster(...)` directly (bypassing `dispatchNotification`, dedup, and `"off"` preference), and resolves artwork even when track-change notifications are disabled.
- **Fix:** Read `getNotificationChannel("track_change")` first, return immediately on `"off"`, and route both `"silent_banner"` and `"toast"` through `dispatchNotification`.

### CR-09: In-place mutation of React children array & element `.type` in `steamMenu.tsx`
- **Slice:** 3 (`src/core/steamMenu.tsx:149-151, 191`)
- **Issue:** Despite comment `// Clone without mutating the original items array in-place (FE-CORE-12)`, lines 150–151 clear and mutate `items` in-place, and line 191 mutates `element.type = innerWrapper` directly. In React 19 strict/frozen element trees this can throw `TypeError` or corrupt sibling renders.
- **Fix:** Return a cloned parent element tree via `cloneElement` with updated `children` instead of mutating `items` or `element.type` in-place.

---

## Warnings (`WR-01` – `WR-44`)

### Backend Core, Integrations & RPC (Slice 1)
- **WR-01** (`py_modules/core/storage_cache.py:55-60, 130-141`, `storage_schema.py:86-90`): `_dirty_bookmark` does not capture `profile_id` at enqueue time, and `set_active_profile_id()` does not flush before switching — leaks bookmarks across profiles within the 45s coalesce window.
- **WR-02** (`py_modules/core/storage.py:21, 307`, `storage_schema.py:52-66`): Mutable global `_ACTIVE_STORAGE` re-exported by value in `storage.py` causes split-state and breaks monkeypatching. Remove from direct exports or delegate via `__getattr__`.
- **WR-03** (`py_modules/integrations/mpris/worker.py:29-39`, `worker_manager.py:473-478, 558-573`): Unlocked concurrent `stdout` writes in worker executor threads and unlocked `stdin.write()+drain()` in `MprisBridge` risk NDJSON interleaving. Add `threading.Lock` and `asyncio.Lock`.
- **WR-04** (`py_modules/integrations/spotify/client.py:337-342, 378-385`): `if not breaker.is_open():` checked outside `_BREAKER_LOCK` lets an in-flight 200 OK wipe `_BREAKER_FAILURES` after a concurrent 429; `_BREAKER_FAILURES` also drifts from `CircuitBreaker._failures`.
- **WR-05** (`py_modules/integrations/cdp/player.py:873-883`): `_validate_jam_join_url` only checks `startswith("https://")`. Parse with `urlsplit`, reject whitespace/control chars, and allowlist Spotify hostnames.
- **WR-06** (`settings_rpc_groups.py:29-38`, `mpris/worker_manager.py:38`, `spotify/lyrics_client.py:48-62`): Partial monkeypatch forwarding gaps after splits (`decky`, `_exec`, `safe_mode`, `equalizer`, value-re-exported constants).

### Backend Domains, Features & Tests (Slice 2)
- **WR-07** (`py_modules/domains/library/discovery_releases.py:249-280`): In-memory `_DISCOVERY_CACHE` keys omit profile ID, leaking feeds across account switches for up to 4 hours.
- **WR-08** (`py_modules/domains/library/discovery_releases.py:548-612`): `refresh_new_drops` wipes cached artists #9..N after the 8-artist live fetch cap, and `me/following` `while True:` pagination lacks a max-page cap.
- **WR-09** (`py_modules/domains/library/discovery_releases.py:165-169, 202-215`): `_impl__fetch_new_releases_section` swallows `SpotifyRateLimitError` via `except Exception` and omits `is_rate_limit_breaker_open()` before `search?q=tag:new`.
- **WR-10** (`py_modules/domains/library/discovery_releases.py:442-470`): `get_browse_category_playlists` misses `retryable: False` on 401/403, `rate_limited: True` on 429, and returns raw image URLs instead of `_image_url(images)`.
- **WR-11** (`py_modules/domains/library/discovery.py:157-170`): Redundant retry in `search_spotify` with identical `min(final_limit, 10)` wastes API quota on 400/403.
- **WR-12** (`py_modules/domains/library/discovery.py:67-86`): Unsynchronized read-modify-write in `_save_profile_discovery_mixes_cache` risks lost updates across concurrent profile writes.
- **WR-13** (`py_modules/domains/library/playlists_cleaner.py:495-525`): Partial failure (>100 items) in `undo_playlist_clean` leaves already-restored chunk 1 in the snapshot, duplicating tracks on retry.
- **WR-14** (`playlists_cleaner.py:282-286, 513`, `catalog.py:293-330, 432-440`, `discovery.py:303`): Multiple handlers fail to catch `SpotifyRateLimitError` explicitly and propagate `rate_limited: True` (including `asyncio.gather(..., return_exceptions=True)` in `get_artist_all_tracks`).
- **WR-15** (`py_modules/domains/playback/volume.py:100-131`): `set_pa_volume_percent` does not strip `LD_LIBRARY_PATH`, omits `subprocess.run(..., timeout=)`, does not validate `sink_input_id.isdigit()`, and does not ignore `steamwebhelper`/`Chromium` streams.
- **WR-16** (`py_modules/features/sleep_timer.py:216-229`): Cancelled stale sleep timer calls `fader.release_sleep_lock(0.5, wait=False)` outside `if gen == self._generation:`, potentially releasing a new active timer's lock.
- **WR-17** (`py_modules/domains/playback/local_player.py:331-366`): `_send_mpv_ipc` sets `sock.settimeout(timeout)` once before the loop, allowing interleaved events to overshoot `deadline`.
- **WR-18** (`py_modules/domains/library/catalog.py:349-360, 391`): `get_artist_info` and `get_artist_all_tracks` use `urllib.parse.quote(clean_id, safe="")` (allows `".."`) instead of `_validate_spotify_id(artist_id)`.
- **WR-19** (`py_modules/features/romanize.py:381-394`): Two-pointer scan in `align_romalrc_to_lines` assumes `synced_lines` is sorted ascending; use `bisect_left` or reset on out-of-order timestamps.
- **WR-20** (`tests/unit/test_phase49_features_high.py:214-243`, `test_phase49_backend_high.py:205-233, 283-315`): Regression tests exercise isolated helpers rather than real caller paths (`LocalMusicScanner.scan()`, `playlists_crud.*`, `_DISCOVERY_CACHE`, `set_pa_volume_percent`).

### Frontend App, Core, Shared & Scripts (Slice 3)
- **WR-21** (`src/app/modal/*`, `src/app/qam/*`, `src/app/tv/*`): Bidirectional runtime circular imports across all 3 split directories (`modal*` 5-file cycle, `qam*` 4-file cycle, `tv*` 2-file cycle). Extract shared constants/helpers into leaf DAG modules.
- **WR-22** (`src/app/modal/modalTabRenderer.tsx:582-583`): `_setCurrentLineIndex` is never called; `currentLineIndex` stays `-1`, leaving scroll effect dead and TV/Lyrics receiving `-1`.
- **WR-23** (`src/app/qam/QuickAccessMenu.tsx:46-52`): `QamProgressLeaf` omits `playbackSpeed` when calling `usePlaybackClock`, causing 1.0x interpolation drift on podcasts playing at 1.25x–2x.
- **WR-24** (`src/app/overlay/DeckifyOverlayWrapper.tsx:302-307`): `useOverlayCanvasUrl` validates via `startsWith("https://")` instead of `isValidCanvasUrl(url)`.
- **WR-25** (`src/app/overlay/DeckifyOverlay.tsx:221-225`): `useOverlayActiveLyric` keeps scheduling `setTimeout` while `document.hidden` is true, waking on battery.
- **WR-26** (`src/shared/hooks/useGrabMoveOrder.ts:6-7, 74-95`): Module-level `pendingFocusRafId` and `pendingScrollRafId` shared across hook instances without unmount cleanup.
- **WR-27** (`src/shared/hooks/usePlaybackClock.ts:360-405`): Cleanup nulls `controllerRef.current = null`; React 19 Strict Mode double-effect remount can leave children subscribed to a destroyed controller.
- **WR-28** (`src/core/styles.ts:20, 130`): Invalid `--deckify-scale` CSS (`clamp(0.875, 1vw, 1.35)` mixes unitless numbers with `1vw`; `clamp(0.875rem, 1vw, 1.35rem)` conflicts with `calc(16px * var(--deckify-scale, 1))` in `TvSplitView.tsx:647`).
- **WR-29** (`scripts/cdp-tests/27-phase49-perf-ux.mjs:62-66, 176-181`): Hardcodes `lyricsCheck.ok = true` and queries `[data-deckify-overlay="true"]` (actual class is `.deckify-ingame-overlay` with no data attribute), allowing checks to silently pass.

### Frontend Features & Tests (Slice 4)
- **WR-30** (`src/features/{playback,library,local,soundtracks,settings}/*`): All 5 god-component splits introduced bidirectional runtime circular imports (`NowPlayingTab` ↔ `NowPlayingControlsLeaf`, `PlaylistsTab` ↔ `PlaylistDetailView`, `SearchTab` ↔ `VoiceSearchLeaf`, `LocalMusicTab` ↔ `LocalTrackList`, `SoundtracksTab` ↔ `SoundtrackProfileEditor`, `settingsAudioCards` ↔ `settingsSystemCards`, plus barrel coupling via `settingsCards.tsx`).
- **WR-31** (`src/features/settings/settingsSystemCards.tsx:33-59`): `useEscapeAndRestoreFocus` puts `onCancel` in `useEffect` deps; inline arrows cause effect teardown + focus restore flicker on every parent re-render. Store `onCancel` in a ref.
- **WR-32** (`src/features/library/PlaylistDetailView.tsx:82-86, 133`, `PlaylistsTab.tsx:825-835`): `usePlaylistFormSubmit` and `handleConfirmDelete` re-throw unexpected errors into `void` click handlers (unhandled promise rejections).
- **WR-33** (`src/features/local/LocalMusicTab.tsx:212-248`): Calls `loadLibrary("")` twice on mount (+ third time in `runScan`) with no sequence/abort guard — stale responses overwrite filtered search results.
- **WR-34** (`src/features/library/PlaylistsTab.tsx:854-872`): `handleSmartShuffle` lacks a playlist-switch/unmount guard and can apply `smartShuffleActive(true)` to the wrong playlist if resolved late.
- **WR-35** (`src/features/library/AudioFeaturesFilterModal.tsx:221-238`): Both Energy sliders reuse `audioFeatures.bpmMin` / `audioFeatures.bpmMax` copy-paste labels.
- **WR-36** (`src/features/settings/settingsSystemCards.tsx:496-504`): `handlePhase21Setting` omits optimistic rollback on RPC failure (unlike `updateSetting`).
- **WR-37** (`src/features/settings/settingsIntegrationCards.tsx:361-365`): `setNotificationChannel` mutates in-memory store and toasts success before `await updateSetting(...)` succeeds.
- **WR-38** (`src/features/settings/AccountsCard.tsx:167-186`): `OAuthQrModal` lacks `onCancelButton={onClose}` / `vgp_oncancel` so Gamepad **B** will not close it.
- **WR-39** (`settingsPlaybackCards.tsx:381-395`, `PlaylistsTab.tsx:303-325`, `LocalMusicTab.tsx:397-415`, `VoiceSearchLeaf.tsx:82-92`): Nested interactive controls inside `InteractiveRow` create invalid ARIA nesting and redundant GamepadUI focus stops.
- **WR-40** (`src/features/local/LocalMusicTab.tsx:326-340, 825-835`): Album drill-down filters solely by `tr.album`, merging unrelated artists sharing an album title.
- **WR-41** (`src/features/playback/NowPlayingTab.tsx:329-330`): `ProgressScrubBar` `commitSeek` closes over stale `livePositionMs` captured at `pointerDown`.
- **WR-42** (`src/features/playback/DevicesTab.tsx:672-676`): `useWolHosts.handleCheck` falls back to probing arbitrary display label `host.name` when no explicit host/IP is set.
- **WR-43** (`src/features/settings/settingsSystemCards.tsx:249-268`): `useOfflineOutboxActions` double-submit guard uses React state (`isSyncingOutbox`) instead of a `useRef`.
- **WR-44** (`src/features/library/SearchTab.tsx:1182-1197`): `voice-search-status-bar` uses `<Focusable onClick>` without `onActivate` / `<InteractiveRow>` for Gamepad **A** activation.

---

## Info (`IN-01` – `IN-27`)

### Slice 1 (Backend Core, Integrations & RPC)
- **IN-01** (`cdp/cache.py:15, 83-93`, `cdp/offline.py:295-296`): Non-reentrant `_OFFLINE_CACHE_LOCK` inconsistency (safe only while `load_offline_downloads_cache` stays unlocked; switch to `RLock`).
- **IN-02** (`settings_rpc_groups.py`, `settings_rpc.py`, `storage*.py`, `mpris/service.py`, `mpris/worker_manager.py`, `spotify/client.py`): Unused imports and E402 imports-after-`def` from Phase 49 splits.
- **IN-03** (`storage_cache.py:444-450`): Outbox compaction for `like_track`/`unlike_track` pairs assumes opposite starting server state; document inline.
- **IN-04** (`storage_cache.py:246-260`): Redundant `resolve_safe_cache_path` check in `_is_safe_cache_file`.

### Slice 2 (Backend Domains, Features & Tests)
- **IN-05** (`discovery*.py`, `playlists*.py`, `test_phase49_features_high.py`): Unused imports left over from splits (preserve monkeypatch targets).
- **IN-06** (`playlists_cleaner.py:390-401, 417-428`): Duplicate snapshot-trim block in `except HTTPError` and `except Exception`.
- **IN-07** (`discovery.py:216-226`, `soundtrack.py:22-35`): Ensure returned external `https://` image URLs pass through Deckify's base64 proxy before rendering in Steam CEF.
- **IN-08** (`catalog.py:322`): Loop variable `artist_id` shadows the function parameter.
- **IN-09** (`playlists_crud.py:306-352`): `_cleanup_deleted_playlist_refs` does not prune deleted IDs from cached `spotify_folder_tree`.
- **IN-10** (`discovery_mixes.py`, `discovery_releases.py`, `playlists_cleaner.py`, `playlists_crud.py`): Deferred runtime circular imports back into parent facade modules.

### Slice 3 (Frontend App, Core, Shared & Scripts)
- **IN-11** (`src/core/themeBus.ts:90-94`): Redundant `if/else` executing identical `registeredDocuments.delete(doc);`.
- **IN-12** (`src/core/chords.ts:8-10`): Stale JSDoc mentions legacy `SELECT/START` (13/14) though `GUIDE_BUTTON_IDS` only contains `[STEAM_GUIDE, STEAM_QUICK_MENU]` (27/28).
- **IN-13** (`src/core/stores/storeFactory.ts:22-23`): Domain field `"lastSyncedAt"` hardcoded in generic `shallowEqual`.
- **IN-14** (`src/app/qam/QamControlsLeaf.tsx:433-458`): `QamIdleSecondaryControls` duplicates the device `DropdownItem` JSX.
- **IN-15** (`TvSplitView.tsx:608-634`, `DeckifyOverlayWrapper.tsx:282-316`): Duplicate canvas URL fetch logic (extract `useTrackCanvasUrl`).

### Slice 4 (Frontend Features & Tests)
- **IN-16** (`NowPlayingControlsLeaf.tsx:380-405, 427-436`): Dead ternaries after `renderAiDjButton` early return and unused `onSwitchToDeck`/`switchingToDeck` props.
- **IN-17** (`NowPlayingControlsLeaf.tsx:311-325`): `VolumeBar` has no-op `onClick` and lacks Gamepad Left/Right support.
- **IN-18** (`NowPlayingTab.tsx:557-563`): `PodcastChaptersSection` uses polled `currentPositionMs` instead of clock subscription.
- **IN-19** (`SearchTab.tsx:1096-1101`): Discarded return value from `useVirtualListJump(...)`.
- **IN-20** (`SearchTab.tsx:1192`): `VoiceLevelMeter` never receives `ecoActive`.
- **IN-21** (`VoiceSearchLeaf.tsx`, `LocalTrackList.tsx`): Misleading filenames after incomplete splits.
- **IN-22** (`DevicesTab.tsx:570-600`): Empty remote device list renders blank container when only local device exists (`devicesCount === 1`).
- **IN-23** (`settingsPlaybackCards.tsx:289-290`): Module-level mutable `pendingSleepShutdownPref`.
- **IN-24** (`OnboardingWizardModal.tsx:218-286`): Wizard persists step changes immediately before Finish/Skip.
- **IN-25** (`StatsTab.tsx:766`): Unused `_showToast` prop.
- **IN-26** (`settingsAudioCards.tsx`, `settingsPlaybackCards.tsx`, `settingsIntegrationCards.tsx`): Redundant no-op `onGamepadFocus`/`onGamepadBlur` props.
- **IN-27** (`src/phase49Critical.test.ts`, `src/phase49AppFeaturesHigh.test.ts`): Heavy reliance on `readFileSync` substring assertions rather than behavioral tests.

---

## Detailed Slice Artifacts
Full per-slice evidence snippets and line-level analyses are preserved for this session at:
- `review_slice1.md` (BE Core/Int/RPC — 32 files)
- `review_slice2.md` (BE Dom/Feat/Tests — 35 files)
- `review_slice3.md` (FE App/Core/Shared/Scripts — 38 files)
- `review_slice4.md` (FE Features/Tests — 31 files)

---

_Reviewed: 2026-12-20T17:45:00Z_  
_Reviewer: antigravity (4 parallel gsd-code-reviewer slices)_  
_Depth: deep_
