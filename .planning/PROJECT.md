# Deckify

## What This Is

Deckify is an open-source Spotify client and Decky Loader plugin for Valve's Steam Deck and SteamOS-based Steam Machines. It allows users to control Spotify playback directly inside SteamOS GamepadUI with controller navigation, Quick Access Menu controls, an overlay HUD, and a full-screen modal for browsing playlists, albums, artists, library, and podcasts.

## Core Value

Rock-solid Spotify playback and responsive, reliable controller navigation on Steam Deck and Steam Machine without UI lag, broken images, or desynchronized playback states.

## Current State

- **Current Version:** v0.9.0-beta.2 — Audit Remediation & 1.0 Hardening (shipped & archived 2026-12-29, tag `v0.9.0-beta.2`, Phases 46–50.1.1, `override_closeout`)
- **Previous Baseline:** v0.9.0-beta.1 — UI/UX Revamp, Settings Overhaul & Next-Gen Features (shipped & archived 2026-12-15, tag `v0.9.0-beta.1`, Phases 39–45.1)
- **Audit Baseline:** Principal-level code audit (`Deckify Complete Audit Report.md`) scored **4.9 / 10** overall across 12 maps (272 findings), largely remediated in `v0.9.0-beta.2` with remaining gaps explicitly tracked in `MILESTONES.md`.

## Current Milestone: v0.9.0-beta.3 Auth Persistence, Deep Audit Fixes & Full App UI/UX Revamp

**Goal:** Fix all critical auth/deploy-persistence, backend, audio, and contract regressions surfaced by the 2026-12-29 deep codebase audit, complete unfinished listening features, and deliver a cohesive, sleek full-app UI/UX visual overhaul across Steam Deck and Steam Machine.

**Target features:**
- **Auth, OAuth QR & Deploy Persistence (`APP-05` + reload fix):** Persist `scopes_version` in `SettingsV2`, sync `ProfileManager` on `purpose="login"`, persist/restore `spotify_client_id` per profile, clear `tokens.json` on logout/wipe, extract shared `OAuthQrModal` (with `isSafeQrLandingUrl` + `pending_client_id`) for QAM/Onboarding/AccountsCard, subscribe frontend to `oauth_complete`/`auth_expired`, fix Onboarding `accent_theme` enum values.
- **Critical Silent Breakages & Audio/PipeWire Hardening:** Add all 22 missing `DEFAULT_SETTINGS` validators in `settings_rpc_groups.py`, fix `CutsceneDetector` (`control_playback`, manual-pause cancellation, live settings hook, `Corked: yes` multi-stream filtering), fix `TaskSupervisor` `.plugin` lookup & `register_process()`, fix `runuser` PID/killpg teardown & 100% `VolumeFader` baseline, fix `EqualizerManager` (`spotify_client` routing, `_lock`, BT restore) & `BluetoothProfileManager` RPCs, add `has_acp5x`/`effective_latency_offset_ms` to `StatusResponseSchema`, and eliminate sync SQLite event-loop blocking & Spotify/NetEase rate-limit gaps.
- **Listening Features Completion & Upgrades:** Clickable Now Playing & Sidebar Context Jump (Artist / Album / Active Playlist or Show), NetEase `klyric` karaoke & `tlyric` translation end-to-end (Valibot schema, modal wiring, smooth active-line highlight, overlay translation, optional NetEase enrichment), and Podcast Chapters upgrade (`useClockPosition`, stricter timestamp parser, prev/next chapter skip, durations, `html_description` strip).
- **Controller UX, Modals & Performance:** Systemic `vgp_oncancel` fixes (9 sub-modals + 4 top-level overlays + `inert={blocked}` + `SteamMenuPositionPickerModal` `<ModalRoot>`/`grid`), `imagePipeline.ts` shared-promise abort poisoning fix, consolidate 3 `get_status` poll loops onto shared store architecture (removing/activating dead `src/core/stores/`), optimize 60 FPS rAF gamepad polling, coalesce EQ slider RPCs, fix `LatencyCalibrationModal` controller focus/click, and finish QAM/modal i18n coverage.
- **Full-App UI/UX Visual Revamp:** Unified, sleek visual design system across the entire app (QAM `999.1`, Sidebar, Now Playing, Library tabs, Lyrics, TV Split-View, Settings, Modals, and In-Game Overlay) preserving dynamic album-art accent theming, CSS Loader compatibility, and SteamOS GamepadUI focus ergonomics.
- **CI Gates, File-Size & Release Hygiene:** Fix 3 live-broken CI gates (`check_test_parity.py` baseline path, split `lifecycle.py` < 800L, fix 9 `ruff` errors), deduplicate CI pytest 8x -> 1x (`--from-json`), align `release.yml` to Node 22 + full gates, bump versions to `0.9.0-beta.3`, clean up 3 stale pending todos, and run live Steam Machine CDP verification across all `beta.3` changes.

## Requirements

### Validated

<!-- Shipped and confirmed capabilities from prior milestones -->

- ✓ Steam Decky Loader plugin integration with frontend-backend RPC via `@decky/api` — existing
- ✓ Spotify OAuth2 authentication flow via local redirect handler — existing
- ✓ Headless background playback engines support (`librespot` / `spotifyd`) — existing
- ✓ Full-screen modal structure with standalone tab views and shared components — shipped in v0.4 (Phase 1)
- ✓ Backend modularization into focused submodules in `py_modules/` — shipped in v0.4 (Phase 1)
- ✓ Base64 image caching & concurrency throttling queue bypassing Steam CEF CSP — shipped in v0.4 (Phase 2)
- ✓ Live monotonic playback clock ticker (`usePlaybackClock`) with drift gating — shipped in v0.4 (Phase 3)
- ✓ D-pad controller seekbar scrubbing with focus halo and post-seek suppression — shipped in v0.4 (Phase 3)
- ✓ Queue direct track selection with sliced URIs sequence & Now Playing elevation — shipped in v0.4 (Phase 4)
- ✓ In-game HUD overlay with gamescope mounting, `pointerEvents: "none"`, 6s auto-hide, 3.5s pause grace, 2px progress bar, and direct QAM controls — shipped in v0.4 (Phase 5)
- ✓ Smooth Audio Ducking & Voice/Steamcord Awareness — PipeWire VolumeFader with cosine easing, VAD silence hold, and custom attenuation/fade sliders — shipped in v0.5 (Phases 6, 11.1, 12)
- ✓ Game-Specific Soundtracks (`appId` linking) — VDF/CRC32 AppID normalization, 3.5s/3.0s debounce, pre-game state snapshot & restore, Non-Steam local grid covers — shipped in v0.5 (Phases 7, 12)
- ✓ L2/R2 Controller Trigger Seeking & Fast List Skipping — Modal-scoped Schmidt hysteresis (0.75/0.25), 600ms seek accumulation, ±15/A-Z list paging, and controller focus hardening — shipped in v0.5 (Phases 8, 11.1, 12)
- ✓ Quick Access Menu Pinned Playlists — Up to 4 non-evicting pinned playlists as QAM pills with engine-waking <2s playback switching — shipped in v0.5 (Phases 9, 12)
- ✓ In-Game Overlay 2.0 (Live Synced Lyrics) — Discrete `setTimeout` event-scheduled synced lyrics line in Gamescope HUD with configurable auto-hide & latency offset — shipped in v0.5 (Phases 10, 12)
- ✓ Home / Discovery Hub Tab — Controller-first Discovery tab with Top Tracks, Top Artists, Made For You, New Releases, TTL caching, and HTTP 429 circuit breaker — shipped in v0.5 (Phase 11)
- ✓ Spotify Library 403 Fix & Sink-Input Guardrails (`LIB-01`, `LIB-02`) — Migrated `/v1/me/library` & 40-URI `/v1/me/library/contains` with CDP `LibraryAPI` 403 fallback, plus centralized `resolve_spotify_sink_input_ids` allowlist/deny-list routing — shipped in v0.6 (Phase 13)
- ✓ Gentle Sleep Timer Fade-Out (`SLEEP-01`) — Smooth volume ramp-down via `VolumeFader` with `"sleep"` priority lock before pause and baseline restore — shipped in v0.6 (Phase 14)
- ✓ Real PipeWire Biquad Equalizer (`EQ-01`, `EQ-02`) — Isolated `pipewire -c` 10-band biquad `filter-chain` DSP with 7 presets, live `pw-cli` updates, and `SettingsTab` sliders — shipped in v0.6 (Phase 15)
- ✓ Automatic Docked Audio-Switching (`DOCK-01`, `DOCK-02`) — `pactl subscribe` hotplug watcher for USB-DAC/HDMI sinks with `bit_perfect_clock` management and lossless undock preservation — shipped in v0.6 (Phases 16, 18.1)
- ✓ Event-Driven `librespot` & Suspend/Wi-Fi Resilience (`RESIL-01`, `RESIL-02`) — `<5ms` `--onevent` `AF_UNIX` push updates, 20s/3s adaptive polling, and unified wake-lock `SessionBookmarkManager` — shipped in v0.6 (Phase 17)
- ✓ MPRIS2 D-Bus Bridge (`MPRIS-01`) — Pure-Python UID 1000 `org.mpris.MediaPlayer2.deckify` service with BlueZ `mpris-proxy` supervision for Bluetooth headsets — shipped in v0.6 (Phase 18)
- ✓ Per-Game EQ & Volume Profiles (`GAME-01`) — Ephemeral per-game 10-band PipeWire EQ presets and local `VolumeFader` ceiling/ducking overrides with crash-resilient baseline restoration — shipped in v0.7 (Phase 19)
- ✓ 100% Silent HUD Toasts & Extended In-Game Quick-Chords (`TOAST-01`, `CHORD-01`) — Silent 3.5s `DeckifyOverlay` track-change banner with independent corner positioning, optional Web Audio chime, and passive `hidraw`/`evdev` + `SteamClient.Input` quick-chords — shipped in v0.7 (Phase 20)
- ✓ Dynamic Album-Art Accent Themes & Handheld Battery Eco-Mode (`THEME-01`, `ECO-01`) — WCAG-clamped (`L >= 55%`) cover-art accent extraction across modal, QAM, and HUD, plus `PowerGovernor` battery Eco-Mode with idle engine sleep and transparent wake-on-play — shipped in v0.7 (Phase 21)
- ✓ Spotify Connect Hub 2.0 & Native Crossfade (`CONNECT-01`, `RADIO-02`) — 1-click auto-waking *"Pull Playback to Steam Deck"*, host hardware detection (Steam Deck vs Steam Machine), engine badges, remote Connect volume, and Official Spotify Client CDP crossfade (`0–12s`) — shipped in v0.7 (Phase 22)
- ✓ Lyrics 2.0: Offline `.lrc` Cache, Per-Track Sync Nudge & CJK Romanization (`LYRICS-01`, `LYRICS-02`) — Local `.lrc` disk cache (`~/.cache/deckify/lyrics/`), persistent per-track `-0.5s`/`+0.5s` sync offsets synced live with `DeckifyOverlay`, and zero-dependency pure-Python Romaji/Pinyin/Korean romanization — shipped in v0.7 (Phase 23)
- ✓ Podcast & Audiobook Power Suite (`POD-01`, `POD-02`) — `0.5x`–`2.0x` CDP episode playback speed with automatic `1.0x` music reset and `preferred_podcast_speed` restore, `-15s`/`+15s` smart-skip transport & L2/R2 triggers, controller-selectable & touch-draggable `ProgressScrubBar`, show episode drill-down with resume progress bars, and *All*/*Unplayed*/*In Progress* filtering — shipped in v0.7 (Phase 24)
- ✓ Universal Artist/Album Drill-Down, Instant Radio & Search 2.0 (`RADIO-01`, `SEARCH-01`, `SEARCH-02`) — Full Artist/Album detail views with `B`-button `navigationHistoryRef` backstack restoration, Dev-Mode-resilient 3-tier Song/Artist/Album Radio with multi-artist synthesis, Search 2.0 idle screen (persisted history pills with X/Y delete + 12 Gaming & Mood tiles), and 7 Podcasts/Episodes search filters — shipped in v0.7 (Phase 25)
- ✓ Unified CDP Platform Bridge & Deep Discovery 2.0 (`DISC-04`) — Unified `py_modules/cdp_bridge.py` (`Platform.Registry` on port 9229) unlocking *Daylist*, *Discover Weekly*, *Release Radar*, *Daily Mixes*, *Your Blends*, and AI DJ with local disk cache fallback for `librespot` — shipped in v0.7 (Phase 26)
- ✓ Interactive Queue Studio & Controller Playlist Management (`QUEUE-03`, `PL-01`) — Controller Grab/Move Mode in `QueueTab` (with `_rowKey` focus lock, CDP `PlayerAPI`, and URI-slice fallback) plus full playlist CRUD and track reordering in `PlaylistsTab` — shipped in v0.7 (Phase 27)
- ✓ CDP Offline Downloads, Wi-Fi Travel Mode & Living Room Spotify Jam (`CDP-01`, `CDP-02`, `JAM-01`) — `OfflineAPI` downloads with `os.statvfs` 3.0 GB disk guardrail, automatic Travel Mode after 10s wake grace window, and scannable `QRCodeSVG` Spotify Jam sharing — shipped in v0.7 (Phase 28)
- ✓ 10-Foot Docked TV Split-View Mode & PipeWire Spectrum Visualizer (`TV-01`, `TV-02`) — 50/50 TV Split-View with 10-foot dual-line karaoke lyrics, queue preview, and `<100ms`-terminated 16-band `parec` PipeWire visualizer — shipped in v0.7 (Phase 29)
- ✓ "Deck Wrapped" Listening Stats & Profile Backup (`STATS-01`, `STATS-02`) — Local listening analytics with Top Game + Soundtrack pairings (`accumulated_play_ms`) and secret-redacted 1-click JSON profile backup/restore (Replace & Merge) — shipped in v0.7 (Phase 30)
- ✓ Architecture, Domain Layout & Monolith Decomposition (`ARCH-01`–`ARCH-03`, `GOV-01`) — Domain packages, `AppContext` DI, 12 `FeatureRegistry` kill-switches, all 7 monoliths decomposed with zero feature loss, and 5 MADR ADRs (`docs/adr/0001`–`0005`) — shipped in v0.8.0-beta.6 (Phases 31, 37.4)
- ✓ Contracts, Playback FSM, SettingsV2 & Unified Storage (`CONTRACT-01`, `STATE-01`, `SETTINGS-01`, `STORAGE-01`, `DATA-03`, `ENG-04`) — Pure-stdlib dataclass SSOT generating JSON Schema/TS/Valibot, 100% `rpcClient.ts` migration, deterministic `PlaybackStateMachine`, `v1 -> v2` settings migration with `DeprecationRegistry`, and SQLite WAL `deckify.db` + atomic JSON I/O — shipped in v0.8.0-beta.6 (Phases 32, 37.1–37.3)
- ✓ Resilience, Rate-Limit Discipline, Lifecycle & Audio Hardening (`RESIL-01`–`RESIL-05`, `AUDIO-01`–`AUDIO-03`, `PLAT-05`) — Uniform `{ ok, data, error }` `@rpc_safe` envelopes, `TokenBucketScheduler`, circuit breakers, `AbortController` coalescing, `TaskSupervisor`, and `steamwebhelper`-isolated PipeWire/Connect sink-loss auto-pause — shipped in v0.8.0-beta.6 (Phases 33, 37.2)
- ✓ Security, Privacy, Decky Store Compliance & GitHub Environment (`SEC-01`–`SEC-02`, `PRIV-01`, `REL-01`, `ENG-03`, `GH-01`–`GH-04`) — Path-traversal guards, `0o600` OAuth tokens & `127.0.0.1` binds, `RedactingFilter`, Factory Reset, Diagnostics Zip, SAST (`bandit`/`semgrep`/`gitleaks`), `THIRD_PARTY_LICENSES`, community health files, and SHA-pinned CI/SLSA release workflows — shipped in v0.8.0-beta.6 (Phases 34, 37.4.1)
- ✓ Frontend Engineering, Controller UX, Performance & i18n (`UI-01`–`UI-02`, `PERF-01`–`PERF-02`, `I18N-01`, `UX-01`–`UX-05`) — Focus-pinned `@tanstack/react-virtual` lists, `DeckifyErrorBoundary`, semantic CSS Loader tokens, `bannerBus` deduplication, 9-locale typed `useTranslation()`, docs-sync check, and `<= 1.50 MB` bundle budget — shipped in v0.8.0-beta.6 (Phases 35, 37.4)
- ✓ Data Integrity, Offline Continuity & SteamOS Hardware Depth (`DATA-01`, `DATA-02`, `DATA-04`, `DATA-05`, `PLAT-01`–`PLAT-04`) — SQLite offline mutation outbox, battery-aware N+1 prefetch, SHA-256 Backup v2, SSD write coalescing/quotas, Game/Desktop/Headless mode detection, chord collision warnings, and `vdf_parser.py` hysteresis — shipped in v0.8.0-beta.6 (Phase 36)
- ✓ Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary (`TEST-01`–`TEST-04`, `COMPAT-01`, `DX-01`, `ENG-01`, `ENG-02`, `ENG-05`) — Modular test pyramid, offline VCR/MSW cassettes, `hypothesis`/`fast-check` fuzzing, chaos & 24h soak harness, scoped mutation gates, `pyproject.toml`/ESLint AST guardrails, `docs/COMPATIBILITY.md`, and 11/11 live Steam Machine CDP canary — shipped in v0.8.0-beta.6 (Phase 37)
- ✓ Audit Remediation & 1.0 Hardening (`v0.9.0-beta.2`, Phases 46–50.1.1, `override_closeout`) — Fixed critical data-loss/shutdown/loop bugs, hardened `_root`/OAuth/SSRF/injection paths, bumped `@decky/ui` 5 / `@decky/api` 1.2 (code level), unified SSOT codegen + `SettingsV2` + `useSyncExternalStore` i18n (`get_locale` 15s timeout), removed `invokeOk`, decomposed monoliths (backend & frontend), replaced test theater with real RTL/pytest/FakeClock/VCR suites, tightened CI gates & live 2-layer CDP verification — shipped in v0.9.0-beta.2 (2026-12-29)

### Active

- **Auth, OAuth QR & Deploy Persistence (`APP-05` + reload fix):** `scopes_version` in `SettingsV2`, `ProfileManager` sync on `purpose="login"`, per-profile `spotify_client_id` persistence/restore, `clear_tokens()` on logout/wipe, `backfill_me_metadata` deduplication, shared `OAuthQrModal` (`isSafeQrLandingUrl` + `pending_client_id`) for QAM/Onboarding/AccountsCard, `oauth_complete`/`auth_expired` frontend listeners, and Onboarding `accent_theme` enum fix.
- **Critical Silent Breakages & Audio/PipeWire Hardening:** 22 missing `DEFAULT_SETTINGS` validators in `settings_rpc_groups.py`, `CutsceneDetector` (`control_playback`, manual-pause cancellation, live settings hook, `Corked: yes` filter, `asyncio.create_subprocess_exec`), `TaskSupervisor` `.plugin` lookup & `register_process()`, `runuser` PID/killpg teardown & 100% `VolumeFader` baseline, `EqualizerManager` (`spotify_client` routing, `_lock`, BT restore), `BluetoothProfileManager` RPCs, `has_acp5x`/`effective_latency_offset_ms` in `StatusResponseSchema`, and async SQLite/rate-limit hygiene.
- **Listening Features Completion & Upgrades:** Clickable Now Playing & Sidebar Context Jump, NetEase `klyric`/`tlyric` end-to-end (Valibot schema, modal wiring, smooth highlight, overlay translation, optional enrichment), Overlay `get_lyrics` seconds fix, and Podcast Chapters upgrade.
- **Controller UX, Modals & Performance:** Systemic `vgp_oncancel` fixes (9 sub-modals + 4 top-level overlays + `inert={blocked}` + `SteamMenuPositionPickerModal` `<ModalRoot>`/`grid`), `imagePipeline.ts` abort isolation, shared status store consolidating 3 poll loops, rAF gamepad polling optimization, EQ slider coalescing, `LatencyCalibrationModal` controller focus/click fix, and QAM/modal i18n completion.
- **Full-App UI/UX Visual Revamp:** Unified design tokens & sleek visual overhaul across QAM (`999.1`), Sidebar, Now Playing, Library tabs, Lyrics, TV Split-View, Settings, Modals, and In-Game Overlay (preserving CSS Loader compatibility, dynamic album-art accent, and SteamOS GamepadUI focus ergonomics).
- **CI Gates, File-Size & Release Hygiene:** Fix `check_test_parity.py` baseline path, split `lifecycle.py` (<800L) & fix 9 `ruff` errors, CI pytest 8x -> 1x (`--from-json`), `release.yml` Node 22 + full gates, version sync to `0.9.0-beta.3`, clean up 3 stale pending todos, and live Steam Machine CDP verification of all `beta.3` changes.
- **Carried forward to `v1.0 RC` (non-blocking for `beta.3`):** Remaining legacy `DEF-01`..`DEF-08` hardware UAT items, Phase 47 31-item hardware checklist, Phase 47.5 Decky 3.3.1 backward-compat check, and stale Phase 48 verification fingerprint (except items directly resolved in `beta.3` such as `LatencyCalibrationModal`, Cutscene, EQ `has_acp5x`, and Auth QR).

### Out of Scope

- **Last.fm / ListenBrainz scrobbling (`SCROBBLE-01`)** — permanently removed by user decision (2026-12-13).
- **Quick Mood / Session Timer Presets** — rejected during `v0.9.0-beta.1` brainstorm (2026-12-13).
- Rewriting the playback daemon from scratch — existing librespot/spotifyd integration works and should be preserved.
- Non-SteamOS platforms — Deckify is dedicated to Steam Deck, Steam Machine, and SteamOS GamepadUI.
- Video podcast streaming — Spotify video streaming is unsupported by headless Connect daemons.
- Spotify Web API volume stepping — causes severe HTTP 429 rate limits and 200ms latency; ducking is 100% local via PipeWire.
- Global L2/R2 hooks during active gameplay — triggers would interfere with in-game controls; trigger navigation is strictly scoped to the open modal.
- Continuous clock ticker in Gamescope HUD — frequent transparent DOM redraws degrade GPU framerates; HUD lyrics are discrete event-scheduled.

## Constraints

- **Steam CEF Content Security Policy**: Steam GamepadUI blocks direct external image URLs (`https://i.scdn.co/`), requiring internal proxying/base64 encoding.
- **SteamOS GamepadUI Navigation**: Controller focus relies on spatial navigation (`flow-children`, `@decky/ui`); focus traps or navigation loss degrade user experience.
- **SteamOS Environment**: Runs in the `deck` user space (UID 1000) on Steam Deck and SteamOS-based Steam Machines (SteamOS 3.5+).

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Refactor both frontend and backend monoliths | Both `DeckifyExpandedModal.tsx` and `main.py` created severe friction for fixing live state and image bugs | ✓ Shipped in Phase 1 |
| Concurrency-throttled base64 image queue with LRU cache | Steam CEF CSP blocks external CDN URLs; unthrottled RPC fetches starved threadpools | ✓ Shipped in Phase 2 |
| Monotonic clock interpolation with post-seek suppression | Eliminates seekbar rubberbanding and stutters while minimizing heavy polling RPCs | ✓ Shipped in Phase 3 |
| Sliced URIs sequence for queue selection | Spotify server expects remaining sequence when selecting offset in dynamic queues | ✓ Shipped in Phase 4 |
| Strict `pointerEvents: "none"` on gamescope HUD | In-game overlay must never intercept controller or touchscreen input from running games | ✓ Shipped in Phase 5 |
| 100% Local PipeWire sink-input volume fader with cosine easing | Eliminates Spotify Web API cloud latency, avoids 429 rate limits, and provides click-free smooth transitions | ✓ Shipped in Phase 6 |
| VDF parser with CRC32 AppID normalization & 3.5s/3.0s debounce | Prevents Non-Steam shortcut ID mismatches and Proton launcher flapping | ✓ Shipped in Phase 7 |
| Modal-scoped TriggerController with 0.75/0.25 Schmidt hysteresis & DOM fast-paging | Prevents analog trigger chatter and in-game interference while preserving D-pad focus | ✓ Shipped in Phase 8 |
| Non-evicting 4-item QAM pinned playlists with engine-waking `quick_play_pinned` | Enables <2s mid-game playlist switching directly from Steam QAM | ✓ Shipped in Phase 9 |
| Discrete `setTimeout` synced lyrics scheduler in Gamescope HUD | Preserves 60/90 FPS in games with zero continuous clock polling | ✓ Shipped in Phase 10 |
| Global HTTP 429 circuit breaker & section-isolated TTL caching for Discovery | Protects Spotify Web API quota while keeping Discovery navigation snappy | ✓ Shipped in Phase 11 |
| Auto-wake stopped librespot on `play_tracks` 404 & base64 Non-Steam grid covers | Fixes cold-start playback failures and Steam CEF CSP grid artwork blocking | ✓ Shipped in Phase 12 |
| `/v1/me/library` migration + centralized `resolve_spotify_sink_input_ids` | Fixes Spotify Web API 403 on track likes and isolates Deckify streams from `steamwebhelper`/game audio | ✓ Shipped in Phase 13 |
| Priority-locked `VolumeFader` sleep fade-out with drain & baseline restore | Prevents game/voice ducking from interrupting sleep fade-out and avoids muted next sessions | ✓ Shipped in Phase 14 |
| Isolated `pipewire -c` 10-band biquad `filter-chain` with `pw-cli` coalescing | Applies real-time EQ to Deckify only without restarting system PipeWire or crackling | ✓ Shipped in Phase 15 |
| `pactl subscribe` hotplug switcher with lossless `bit_perfect_clock` preservation | Routes Deckify streams to USB-DAC/HDMI docks automatically without hijacking game audio or resetting lossless handheld clocks | ✓ Shipped in Phases 16, 18.1 |
| `<5ms` `--onevent` `AF_UNIX` push server & single-lock `SessionBookmarkManager` | Eliminates tight Web API polling and dual-restart races on Steam Deck sleep/Wi-Fi recovery | ✓ Shipped in Phase 17 |
| Pure-Python stdlib D-Bus wire-protocol `MprisBridge` under UID 1000 | Avoids C-extension `LD_LIBRARY_PATH` conflicts in Decky Loader while enabling Bluetooth AVRCP | ✓ Shipped in Phase 18 |
| 3-layer ephemeral PipeWire EQ & local `VolumeFader` overrides | Keeps per-game EQ/volume overrides isolated from persistent global settings and Sleep Timer locks | ✓ Shipped in Phase 19 |
| `DeckifyOverlay` `SilentBanner` + passive `hidraw`/`evdev` chord watcher | Bypasses Steam's UI toaster chime and enables reliable in-game controller chords | ✓ Shipped in Phase 20 |
| Unified `cdp_bridge.py` (`Platform.Registry`) with local disk caches | Unlocks algorithmic mixes, `OfflineAPI`, `PlayerAPI`, and `SocialConnectAPI` while preserving `librespot` parity | ✓ Shipped in Phases 26–28 |
| Pure-Python stdlib CJK romanization + local `.lrc` cache | Avoids C-extension bloat in Decky PyInstaller sandbox while supporting offline and dual-line lyrics | ✓ Shipped in Phase 23 |
| Strictly modal-scoped 15 Hz `parec --monitor-stream` visualizer | Prevents GPU composition frame-pacing drops in AAA games and terminates within `<100ms` on exit | ✓ Shipped in Phase 29 |
| Secret-redacted JSON profile backups (`backups/`) & `StatsTracker` | Enables safe config portability and local game-soundtrack analytics (`SCROBBLE-01` deferred to backlog) | ✓ Shipped in Phase 30 |
| Domain packages with `AppContext` DI & 12 `FeatureRegistry` kill-switches | Eliminated monolith coupling and enabled fault-isolated subsystem toggles across 7 decomposed modules | ✓ Shipped in Phase 31 |
| Pure-stdlib dataclass contract SSOT + Valibot + `rpcClient.ts` | Eliminates Python↔TS RPC drift without C-extensions (`pydantic-core`), with 100% `callable()` migration | ✓ Shipped in Phases 32, 37.1, 37.3 |
| Backend-authoritative `PlaybackStateMachine` + SQLite WAL `StorageService` | Prevents split-brain rubberbanding across 4 sources and ensures crash-safe local persistence | ✓ Shipped in Phase 32 |
| `@rpc_safe` envelopes, `TokenBucketScheduler`, `TaskSupervisor` & `steamwebhelper` isolation | Prevents event-loop crashes, HTTP 429 bans, zombie daemons, and muted Steam UI sounds | ✓ Shipped in Phases 33, 37.2 |
| Remove all 25 backend + frontend transitional shims & zero production ESLint warnings | Leaves a clean domain architecture after decomposition with strict lint enforcement | ✓ Shipped in Phase 37.4 |
| Redact internal setting keys in `settings_rpc.get_settings` & privatize internal RPCs | Reduces public RPC attack surface and closes audit metadata gaps | ✓ Shipped in Phase 37.4.1 |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-29 after starting v0.9.0-beta.3 milestone*
