# Requirements: Deckify — Milestone v0.9.0-beta.3

**Defined:** 2026-12-29
**Core Value:** Rock-solid Spotify playback and responsive, reliable controller navigation on Steam Deck and Steam Machine without UI lag, broken images, or desynchronized playback states.
**Milestone:** v0.9.0-beta.3 — Auth Persistence, Deep Audit Fixes & Full App UI/UX Revamp

## v0.9.0-beta.3 Requirements

Requirements committed to `v0.9.0-beta.3`. Each requirement maps to exactly one roadmap phase starting at **Phase 51**.

### Auth, OAuth QR & Deploy Persistence (`AUTH`)

- [x] **AUTH-01**: User stays signed in across every deploy / `plugin_loader` restart because `scopes_version` is persisted in `SettingsV2` (`py_modules/contracts/settings.py`) and synchronized with the active `ProfileManager` profile.
- [x] **AUTH-02**: Re-authenticating via `purpose="login"` updates `ProfileManager` (`profiles/<active>/tokens.json`) and emits `profiles_changed`, so stale profile tokens never overwrite a fresh login on restart.
- [x] **AUTH-03**: `spotify_client_id` is stored per profile and restored on startup and profile switch, with `_ensure_token` preferring the active profile's `spotify_client_id`.
- [x] **AUTH-04**: Logout, `invalid_grant`/`invalid_client` token wipes, and removing the last profile explicitly clear both legacy `tokens.json` and active profile tokens via `clear_tokens()` (no zombie tokens); `factory_reset` resets `_token_expires_at` and `_token_retry_at`.
- [x] **AUTH-05**: `backfill_me_metadata()` runs for legacy-migrated `default` profiles so re-auth / Add Account does not create duplicate profiles; a missing `_access_token` with a valid `_refresh_token` triggers refresh and starts polling.
- [x] **AUTH-06**: QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal` (`onStartLogin`), and `AccountsCard` share a single `OAuthQrModal` (`src/shared/components/OAuthQrModal.tsx`) enforcing `isSafeQrLandingUrl`, `pending_client_id` confirmation, `.catch()` handling, and error toasts (`APP-05`).
- [x] **AUTH-07**: Frontend subscribes to `oauth_complete` and `auth_expired` events and tracks loading state (`authenticated === null`) instead of flashing the unauthenticated QR prompt on mount/reload.
- [x] **AUTH-08**: `OnboardingWizardModal` reads and writes valid `AccentThemeMode` enum values (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`) instead of invalid `"dynamic"` / `"spotify"`.

### Silent Breakages & Audio/PipeWire Hardening (`AUDIO`)

- [x] **AUDIO-01**: All 22 missing `DEFAULT_SETTINGS` keys have strict validators in `settings_rpc_validators.py` (guarded by a completeness contract test), allowing cutscene, overlay auto-mute, karaoke/translation, audio-feature, normalisation, onboarding, and language settings to persist via `set_setting()`.
- [x] **AUDIO-02**: `CutsceneDetector` pauses/resumes via `control_playback("pause"|"play")`, respects manual pause (`notify_manual_playback_change`), toggles live mid-game, filters `Corked: yes` multi-stream game audio, and runs asynchronously via `asyncio.create_subprocess_exec` + `start_new_session=True` + `os.killpg` teardown.
- [x] **AUDIO-03**: `TaskSupervisor._resolve_supervisor()` recognizes both `_plugin` and `plugin`, and all long-lived child processes (`librespot`, `spotify_client`, `kwin_wayland`, `equalizer`, `cutscene`, `mpris-proxy`) register via `register_supervised_process()` for clean process-group reaping.
- [x] **AUDIO-04**: `LibrespotEventServer` restores UID-1000 `deck` ownership (`0o600` + `_chown_deck_socket()`) on every startup/watchdog restart; `set_pa_volume_percent()` uses the centralized allowlist + `_build_deck_command`; `VolumeFader` uses a consistent `100%` baseline (fixing the ~67% `effective_volume` bug).
- [x] **AUDIO-05**: `EqualizerManager` routes `spotify_client` into `deckify_eq_sink` on start/restart, acquires `_lock` in `set_eq_preamp` while preserving active game/BT bands, and restores BT profiles after `clear_preview()`.
- [x] **AUDIO-06**: `BluetoothProfileManager` RPCs read `_active_prefix` instead of `_active_bt_prefix` and propagate validation errors as `{ ok: false, error }`; `DockAudioSwitcher` watchdog stays active for sink-loss auto-pause and BT profiles even when `dock_auto_switch_enabled` is false.
- [x] **AUDIO-07**: `StatusResponseSchema` (SSOT codegen) includes `has_acp5x` and `effective_latency_offset_ms`, so `Deck Speakers` hides automatically on Steam Machine (including `GameEqModal`) and active BT latency propagates live.
- [x] **AUDIO-08**: Synchronous SQLite/disk operations and DMI reads move off the asyncio event loop; `podcasts.py`/`catalog.py` handle `SpotifyRateLimitError` cleanly within Dev Mode limits; NetEase gains its own `CircuitBreaker`; PipeWire sink-name regexes match across `engine.py` and `equalizer_config.py`.

### Listening Features Completion & Upgrades (`FEAT`)

- [x] **FEAT-01**: User can jump from `NowPlayingTab` directly to Artist, Album, and active Playlist/Show context via separate D-pad focusable chips (on-demand fetch with zero hover prefetch, preserving `navigationHistoryRef` backstack).
- [x] **FEAT-02**: `Sidebar` mini-player provides direct, focus-safe context jump / navigation to Now Playing and its context while preserving `Y` for `TrackActionModal`.
- [x] **FEAT-03**: `LyricsResultSchema` (SSOT codegen) accepts `klyric` and `tlyric`; `modalDataHelpers.ts` and `modalTabRenderer.tsx` wire both fields and persisted karaoke/translation toggles into `LyricsTab` and `TvSplitView`.
- [x] **FEAT-04**: Active `klyric` line animates smoothly on the source line only (line-level fade for translation/romanization, rAF suspended in Eco/hidden state), and `DeckifyOverlay` supports an optional translation line via discrete `setTimeout` while passing `duration_sec` in seconds (not ms) to `get_lyrics`.
- [x] **FEAT-05**: Opt-in NetEase enrichment (cached in `.lrc` disk cache, guarded by `CircuitBreaker` and duration sanity check, skipped in Travel Mode) populates `klyric`/`tlyric` when LRCLIB returns synced lyrics without them.
- [x] **FEAT-06**: Podcast Chapters use a strict timestamp parser (no mid-sentence false positives), HTML tag/entity stripping on `html_description`, live `useClockPosition` active highlight, calculated durations, 3s-smart Prev/Next chapter skip, and zero-API chapter preview badges in `PodcastsTab`.

### Controller UX, Modals & Performance (`UX`)

- [x] **UX-01**: Imperative `useVgpOnCancel` hook replaces all 10 broken JSX `vgp_oncancel` props across 8 files; `handleModalCancelEvent` and trigger suppression cover `folderPickerCollection`, `showOnboarding`, `playlistPickerOpen`, `showAddToPlaylistModal`, `jamModalOpen`, and `pendingEngineSwitchDownload`.
- [x] **UX-02**: Main modal layout applies React-18-safe `inertProps(blocked)` when overlays are open; `FolderPickerModal` receives initial focus and focus restoration; `SteamMenuPositionPickerModal` is extracted with `<ModalRoot>` and 3 explicit `flow-children="horizontal"` rows.
- [x] **UX-03**: `imagePipeline.ts` isolates shared `imgPending` promises from the first caller's `AbortSignal`; closing the modal no longer wipes the global `imgMemoryCache`.
- [x] **UX-04**: The 3 parallel `get_status` poll loops (`DeckifyOverlayWrapper`, `QuickAccessMenu`, `usePlaybackStatus`) consolidate onto `src/core/stores/` via a single ref-counted `statusSync.ts` + Decky event bridge (with `mountedRef` guards).
- [x] **UX-05**: `useTriggerNavigation.ts` throttles/pauses rAF polling when idle or `document.hidden`; EQ and preamp sliders use trailing coalescing with a consistent 4-part sync signature; `NowPlayingTab` uses `isValidCanvasUrl` and fires `enterPocketMode` once; `modalDrilldowns.ts` adds sequence/unmount guards and `try/catch` (no `"[object Object]"` toasts).
- [x] **UX-06**: `LatencyCalibrationModal` has working auto-focus, controller navigation, and audible click playback (`42-UAT` bug); `VolumeBar` has a visible focus halo; `EpisodeRow` avoids nested focusables; hardcoded English QAM/modal strings are migrated to 9-locale `useTranslation()`.

### Full-App UI/UX Visual Revamp (`UI`)

- [x] **UI-01**: Unified design-token system in `src/shared/theme/` + cleaned `src/core/styles.ts` (fixing `--deckify-surface-hover` / `--gpSystemLightGrey` collision and both double-wrapped `--deckify-focus-ring` sites), CSS Loader compatible, with `tabular-nums`, consistent spacing/radii/typography, and WCAG relative-luminance enforcement (`>= 4.5:1` text / `>= 3.0:1` UI) in `accentTheme.ts`.
- [x] **UI-02**: QAM visual & layout revamp (`999.1`): clean 2-row transport controls, promoted `"Open Deckify"` CTA even while playing, removal of `.blur()` on clicks, and crisp card layout inside ~300px sidebar width.
- [x] **UI-03**: Expanded Modal shell & `Sidebar` visual revamp with clear visual hierarchy, active tab indicators, high-contrast focus rings, and a refined Now Playing mini-widget.
- [x] **UI-04**: `NowPlayingTab`, `LyricsTab`, and `TvSplitView` (10-foot TV) visual revamp featuring clean album-art composition, integrated context chips, refined karaoke/translation typography, and responsive 1280x800 / 1080p / 4K layouts.
- [x] **UI-05**: Library, Search, Discovery, Queue, Local Music, Soundtracks, Devices, Stats, and Settings tabs (including `EqBandFaders` with larger touch/D-pad targets) visually aligned to the design system.
- [x] **UI-06**: `DeckifyOverlay` & all sub-modals visually refreshed, redundant `backdrop-filter: blur(12px)` over opaque `#0E141B` removed, computed `pointer-events: none` verified by test, and repeated inline styles migrated to `.deckify-*` classes so `dist/index.js <= 1.75 MB`.

### CI Gates, File-Size & Release Hygiene (`CI`)

- [x] **CI-01**: Split `py_modules/domains/audio/lifecycle.py` (804L) into `spotify_client_lifecycle.py` plus preemptive one-way splits for `settings_rpc_groups.py` (`settings_rpc_validators.py`) and `oauth_server.py` (`oauth_profiles.py`); `check_file_size.py` and `check_import_layering.py` pass with zero new SCC cycles.
- [x] **CI-02**: Relocate `check_test_parity.py`'s baseline JSON to a durable path outside `.planning/phases/` and fix all 9 live `ruff` errors.
- [x] **CI-03**: Deduplicate `ci.yml` pytest coverage from 8x to 1x (`--all --from-json`); align `release.yml` to Node 22, full verification gates, and gated SSH canary handling.
- [x] **CI-04**: Sync all version manifests and documentation to `0.9.0-beta.3` / `0.9.0b3` (`package.json`, `pyproject.toml`, `README*.md`, `CHANGELOG.md`, `site/`, `SECURITY.md`, `docs/COMPATIBILITY.md`).
- [x] **CI-05**: Clean up the 3 stale todos in `.planning/todos/pending/` and remove the stale `fuzz.test.ts` console-log allowlist entry in `scripts/check_test_theater.py`.
- [x] **CI-06**: Pass live Steam Machine CDP & SSH verification covering `v0.9.0-beta.3` changes (zero-relogin auth persistence across deploy/restart, shared `OAuthQrModal`, `deck:deck 0o600` event socket, zero orphan PIDs, `ModalRoot` / 3x3 grid / computed focus rings, overlay `pointer-events: none`, and modular CDP suite green).

## Future Requirements (v1.0 RC / v1.x)

Deferred items tracked for post-`beta.3` milestones:

- **RC-01**: Close remaining unimpacted legacy `DEF-01`..`DEF-08` hardware UAT items (`v0.9.0-beta.1`).
- **RC-02**: Execute Phase 47 31-item security/hardware UAT checklist on live hardware.
- **RC-03**: Confirm Decky `3.3.1` + Steam Stable backward compatibility for `@decky/ui` 5 (Phase 47.5).
- **RC-04**: Refresh stale Phase 48 verification fingerprint after `v0.9.0-beta.3` contract/i18n updates.
- **LYR-FUT-01**: Adaptive translation font-size slider for 10-foot TV distances (pending UAT feedback).
- **POD-FUT-01**: Podcasting 2.0 external RSS chapter artwork.

## Out of Scope

Explicit exclusions & anti-features for `v0.9.0-beta.3`:

| Feature | Reason |
|---------|--------|
| Last.fm / ListenBrainz scrobbling (`SCROBBLE-01`) | Permanently removed by user decision (2026-12-13). |
| New runtime npm/Python dependencies | `dist/index.js` has only `60.94 KB` headroom under `1.75 MB`; pure-stdlib Python invariant applies. |
| Widespread `backdrop-filter: blur()` on scrollable lists | Degrades Steam Deck handheld APU compositor frame pacing. |
| Continuous rAF/60 FPS clock ticker in `DeckifyOverlay` | Hurts in-game FPS; overlay lyrics remain strictly discrete `setTimeout`. |
| `dangerouslySetInnerHTML` for podcast `html_description` | XSS risk; strip HTML tags/entities purely as text. |
| Word-level karaoke fill on translated/romanized lines | Visually noisy and unsynced against `klyric` word timestamps; use line-level fade. |
| Global `L2`/`R2` chapter skipping during gameplay | Interferes with in-game triggers; strictly modal-scoped. |
| Forced playback auto-resume on game exit | Respects manual pause and avoids startling audio after closing a game. |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| AUTH-01 | Phase 52 | Complete |
| AUTH-02 | Phase 52 | Complete |
| AUTH-03 | Phase 52 | Complete |
| AUTH-04 | Phase 52 | Complete |
| AUTH-05 | Phase 52 | Complete |
| AUTH-06 | Phase 52 | Complete |
| AUTH-07 | Phase 52 | Complete |
| AUTH-08 | Phase 52 | Complete |
| AUDIO-01 | Phase 53 | Complete |
| AUDIO-02 | Phase 53 | Complete |
| AUDIO-03 | Phase 53 | Complete |
| AUDIO-04 | Phase 53 | Complete |
| AUDIO-05 | Phase 53 | Complete |
| AUDIO-06 | Phase 53 | Complete |
| AUDIO-07 | Phase 52 | Complete |
| AUDIO-08 | Phase 53 | Complete |
| FEAT-01 | Phase 55 | Complete |
| FEAT-02 | Phase 55 | Complete |
| FEAT-03 | Phase 55 | Complete |
| FEAT-04 | Phase 55 | Complete |
| FEAT-05 | Phase 55 | Complete |
| FEAT-06 | Phase 55 | Complete |
| UX-01 | Phase 54 | Complete |
| UX-02 | Phase 54 | Complete |
| UX-03 | Phase 54 | Complete |
| UX-04 | Phase 54 | Complete |
| UX-05 | Phase 54 | Complete |
| UX-06 | Phase 54 | Complete |
| UI-01 | Phase 56 | Complete |
| UI-02 | Phase 56 | Complete |
| UI-03 | Phase 56 | Complete |
| UI-04 | Phase 56 | Complete |
| UI-05 | Phase 56 | Complete |
| UI-06 | Phase 56 | Complete |
| CI-01 | Phase 51 | Complete |
| CI-02 | Phase 51 | Complete |
| CI-03 | Phase 51 | Complete |
| CI-04 | Phase 57 | Complete |
| CI-05 | Phase 51 | Complete |
| CI-06 | Phase 57 | Complete |

**Coverage:**
- v0.9.0-beta.3 requirements: 40 total (`AUTH` 8, `AUDIO` 8, `FEAT` 6, `UX` 6, `UI` 6, `CI` 6)
- Mapped to phases: 40
- Unmapped: 0

---
*Requirements defined: 2026-12-29*
*Last updated: 2026-12-29 after roadmap creation (Phases 51–57)*
