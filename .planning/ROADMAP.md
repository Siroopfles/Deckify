# Roadmap: Deckify

## Milestones

- ✅ **v0.4: Stability, Polish & Refactoring** — Phases 1-5 (shipped 2026-11-12) — [Full Archive](.planning/milestones/v0.4-ROADMAP.md)
- ✅ **v0.5: In-Game Flow & Music Discovery** — Phases 6-12 (shipped 2026-11-15) — [Full Archive](.planning/milestones/v0.5-ROADMAP.md)
- ✅ **v0.6: Audio DSP, Docked Flow & System Resilience** — Phases 13-18.1 (shipped 2026-11-18) — [Full Archive](.planning/milestones/v0.6-ROADMAP.md)
- ✅ **v0.7: Studio, Living Room TV, Offline Travel & Ultimate Immersion** — Phases 19-30.1 (shipped 2026-12-03) — [Full Archive](.planning/milestones/v0.7-ROADMAP.md)
- ✅ **v0.8.0-beta.6: Industry Standards Modernization & Beta Readiness** — Phases 31-37.4.1 (shipped 2026-12-13) — [Full Archive](.planning/milestones/v0.8.0-beta.6-ROADMAP.md)
- ✅ **v0.8.0-beta.7: CI Strict Quality Gates & PR #29 Closure** — Phase 38 (shipped 2026-12-13) — [Full Archive](.planning/milestones/v0.8.0-beta.7-ROADMAP.md)

## Phases

<details>
<summary>✅ v0.4: Deckify Stability, Polish & Refactoring (Phases 1-5) — SHIPPED 2026-11-12</summary>

- [x] **Phase 1: Architecture & Monolith Decoupling** — Decoupled monolithic `DeckifyExpandedModal.tsx` and `main.py` into modular, isolated submodules with zero regressions.
- [x] **Phase 2: Artwork & Image Pipeline Stabilization** — Base64 image caching & concurrency throttling queue bypassing Steam CEF CSP domain restrictions.
- [x] **Phase 3: Live Playback Ticker & Gamepad Seekbar Scrubbing** — Monotonic playback clock ticker (`usePlaybackClock`), drift gating, and debounced seekbar scrubbing.
- [x] **Phase 4: Queue Navigation & Live State Synchronization** — Queue direct track selection with explicit sliced URIs sequence and Now Playing card.
- [x] **Phase 5: In-Game HUD Overlay Restoration** — Gamescope floating overlay with `pointerEvents: "none"`, auto-hide timer, pause grace, progress bar, and direct QAM controls.

*Archived in:* [.planning/milestones/v0.4-ROADMAP.md](.planning/milestones/v0.4-ROADMAP.md)

</details>

<details>
<summary>✅ v0.5: In-Game Flow & Music Discovery (Phases 6-12) — SHIPPED 2026-11-15</summary>

- [x] **Phase 6: Smooth Audio Ducking Engine & PipeWire Fader** (2/2 plans) — Local non-blocking PipeWire volume fader for game transitions and active voice chat dipping (completed 2026-11-12)
- [x] **Phase 7: Game-Specific Soundtracks (appId Linking & Lifecycle Automation)** (3/3 plans) — Bind Spotify playlists/albums to Steam games with auto-play and state restore (completed 2026-11-14)
- [x] **Phase 8: Controller L2/R2 Ergonomics & Trigger Navigation** (5/5 plans) — Blind ±10s seeking and virtualized library fast-page navigation via analog triggers (completed 2026-11-14)
- [x] **Phase 9: QAM Pinned Playlists & Quick In-Game Switch** (3/3 plans) — Instant 2-second playlist switching pills in the Quick Access Menu mini-player (completed 2026-11-15)
- [x] **Phase 10: In-Game HUD Overlay 2.0 (Live Synced Lyrics)** (3/3 plans) — Micro-footprint discrete event-scheduled synced lyrics line in Gamescope HUD (completed 2026-11-15)
- [x] **Phase 11: Home & Discovery Hub Tab** (2/2 plans) — Dedicated Discovery tab in Expanded Modal with Top Tracks, Top Artists, and algorithmic mixes (completed 2026-11-15)
- [x] **Phase 11.1: Address tech debt: v0.5 integration & metadata cleanup** (1/1 plan) — Fixed game-exit ducking debounce, PlaylistPickerModal suppression, and audit metadata (completed 2026-11-15)
- [x] **Phase 12: Resolve open todos & polish** (3/3 plans) — Resolved all 20 pending todos and archived 3 resolved debug sessions across playback, HUD/ducking, Non-Steam covers, and UX (completed 2026-11-15)

*Archived in:* [.planning/milestones/v0.5-ROADMAP.md](.planning/milestones/v0.5-ROADMAP.md)

</details>

<details>
<summary>✅ v0.6: Audio DSP, Docked Flow & System Resilience (Phases 13-18.1) — SHIPPED 2026-11-18</summary>

- [x] **Phase 13: Like Button 403 Fix & Sink-Input Guardrails** (2/2 plans) — Migrated track liking to `/v1/me/library` with CDP fallback and isolated sink-input routing strictly to Deckify streams (completed 2026-11-16)
- [x] **Phase 14: Gentle Sleep Timer Fade-Out** (2/2 plans) — Smoothly ramp playback volume to 0% over a configurable fade-out window before pausing and restoring baseline volume (completed 2026-11-17)
- [x] **Phase 15: Real PipeWire Biquad Equalizer** (2/2 plans) — Isolated `pipewire -c` `filter-chain` DSP equalizer with 7 presets and live 10-band ISO custom sliders (completed 2026-11-17)
- [x] **Phase 16: Automatic Docked Audio-Switching** (2/2 plans) — Automatic USB-DAC/HDMI sink hotplug switching for Deckify streams with `bit_perfect_clock` management (completed 2026-11-17)
- [x] **Phase 17: Event-Driven librespot & Suspend/Wi-Fi Resilience** (2/2 plans) — Local `--onevent` Unix socket push updates, relaxed fallback polling, and unified suspend/Wi-Fi bookmark recovery (completed 2026-11-17)
- [x] **Phase 18: MPRIS2 D-Bus Bridge** (2/2 plans) — Registered `org.mpris.MediaPlayer2.deckify` on UID 1000 user D-Bus for Bluetooth headset AVRCP playback and metadata (completed 2026-11-18)
- [x] **Phase 18.1: Address tech debt: v0.6 undock clock & audit metadata** (2/2 plans, INSERTED) — Preserved `bit_perfect_clock` on undock when lossless, closed `SLEEP-01` frontmatter gap, and promoted Phases 14–18 Nyquist validation (completed 2026-11-18)

*Archived in:* [.planning/milestones/v0.6-ROADMAP.md](.planning/milestones/v0.6-ROADMAP.md)

</details>

<details>
<summary>✅ v0.7: Studio, Living Room TV, Offline Travel & Ultimate Immersion (Phases 19-30.1) — SHIPPED 2026-12-03</summary>

- [x] **Phase 19: Per-Game EQ & Volume Profiles** (5/5 plans) — Ephemeral per-game 10-band PipeWire EQ presets and target volume/ducking overrides with crash-resilient baseline restoration (completed 2026-11-22)
- [x] **Phase 20: 100% Silent HUD Toasts & Extended In-Game Quick-Chords** (7/7 plans) — Silent 3.5s `SilentBanner` track-change notifications and configurable in-game controller quick-chords (completed 2026-11-22)
- [x] **Phase 21: Dynamic Album-Art Accent Themes & Handheld Battery Eco-Mode** (6/6 plans) — WCAG-clamped (`L >= 55%`) album-art accent themes and automated battery Eco-Mode power governor (completed 2026-11-22)
- [x] **Phase 22: Spotify Connect Hub 2.0 & Native Crossfade** (5/5 plans) — Auto-waking 1-click *"Pull Playback to Steam Deck"*, device icons/engine badges, remote volume, and `0–12s` native crossfade (completed 2026-11-22)
- [x] **Phase 23: Lyrics 2.0 — Offline .lrc Cache, Per-Track Sync Nudge & CJK Romanization** (5/5 plans) — Local `.lrc` cache, persistent per-track `-0.5s`/`+0.5s` sync nudging, and pure-Python Romaji/Pinyin/Korean romanization (completed 2026-11-22)
- [x] **Phase 24: Podcast & Audiobook Power Suite** (8/8 plans) — `0.5x`–`2.0x` playback speed with music `1.0x` reset, `-15s`/`+15s` smart-skip, draggable `ProgressScrubBar`, and *All*/*Unplayed*/*In Progress* filters (completed 2026-11-23)
- [x] **Phase 25: Universal Artist/Album Drill-Down, Instant Radio & Search 2.0** (5/5 plans) — Artist/Album drill-down with `B` backstack, 3-tier Song/Artist Radio, history pills, 12 Gaming & Mood tiles, and Podcast/Episode search (completed 2026-11-24)
- [x] **Phase 26: Unified CDP Platform Bridge & Deep Discovery 2.0** (23/23 plans) — Unified `py_modules/cdp_bridge.py` (`Platform.Registry`) unlocking *Daylist*, *Discover Weekly*, *Release Radar*, *Daily Mixes*, *Your Blends*, and AI DJ across both engines (completed 2026-11-28)
- [x] **Phase 27: Interactive Queue Studio & Controller Playlist Management** (13/13 plans) — Controller Grab/Move Mode in `QueueTab` with `_rowKey` focus lock and full playlist CRUD + track curation in `PlaylistsTab` (completed 2026-12-03)
- [x] **Phase 28: CDP Offline Downloads, Wi-Fi Travel Mode & Living Room Spotify Jam** (11/11 plans) — `OfflineAPI` downloads with 3.0 GB `os.statvfs` guardrail, automatic Travel Mode after 10s wake grace, and `QRCodeSVG` Spotify Jam sharing (completed 2026-12-03)
- [x] **Phase 29: 10-Foot Docked TV Split-View Mode & PipeWire Spectrum Visualizer** (3/3 plans) — 50/50 TV Split-View with 10-foot karaoke lyrics, queue preview, and `<100ms`-terminated 16-band `parec` visualizer (completed 2026-12-02)
- [x] **Phase 30: "Deck Wrapped" Listening Stats & Profile Backup** (4/4 plans) — Local listening analytics (*Top Game + Soundtrack Pairings*) and secret-redacted 1-click JSON profile backup/restore (completed 2026-12-03)
- [x] **Phase 30.1: Address tech debt: v0.7 metadata and hardware UAT** (3/3 plans, INSERTED) — Closed v0.7 audit metadata gaps, eliminated Phase 19 ESLint focus warnings, and completed live Steam Machine CDP/SSH/hardware UAT (completed 2026-12-03)

*Archived in:* [.planning/milestones/v0.7-ROADMAP.md](.planning/milestones/v0.7-ROADMAP.md)

</details>

<details>
<summary>✅ v0.8.0-beta.6: Industry Standards Modernization & Beta Readiness (Phases 31-37.4.1) — SHIPPED 2026-12-13</summary>

- [x] **Phase 31: Foundation, Directory Layout & Monolith Decomposition** (6/6 plans) — Domain package layout, `AppContext` DI, `FeatureRegistry` kill-switches, decomposition of all 7 monoliths with zero feature loss, and initial ADRs (completed 2026-12-03)
- [x] **Phase 32: Contracts, Playback FSM, Settings Schema & Unified Storage** (6/6 plans) — Code-generated Python/TS/Valibot RPC contracts, deterministic `PlaybackStateMachine` SSOT, `v1 -> v2` settings schema & deprecation policy, and SQLite WAL + atomic JSON storage (completed 2026-12-03)
- [x] **Phase 33: Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening** (6/6 plans) — Uniform `{ ok, data, error }` envelopes, token-bucket priority scheduler + `--onevent` push, `AbortController`, `TaskGroup` sleep/wake supervision, and `steamwebhelper`-isolated PipeWire/Connect routing (completed 2026-12-06)
- [x] **Phase 34: Security, Privacy, Decky Store Compliance & GitHub Environment** (9/9 plans) — OAuth/PKCE & `_root` least-privilege audit, SAST/secret scanning, log redaction + Factory Reset + Diagnostics Zip, Decky Store metadata, license attribution, and full `.github/` automation (completed 2026-12-06)
- [x] **Phase 35: Frontend Engineering, Controller UX, Performance & i18n** (8/8 plans) — Focus-pinned `@tanstack/react-virtual` lists, React Error Boundaries, CSS Loader semantic theming, bundle/memory budgets, `bannerBus` deduplication, and typed `useTranslation()` i18n (completed 2026-12-07)
- [x] **Phase 36: Data Integrity, Offline Continuity & SteamOS Hardware Depth** (6/6 plans) — SQLite offline mutation outbox, battery-safe N+1 prefetch, checksummed `backup.py`, SSD wear-leveling quotas, Game/Desktop/TV mode transitions, chord collision checks, and `vdf_parser.py` hysteresis (completed 2026-12-07)
- [x] **Phase 37: Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary** (9/9 plans) — Modular unit/contract/VCR/CDP test pyramid, `pyproject.toml` + custom ESLint guardrails, `hypothesis`/`fast-check` fuzzing, chaos & 24h soak, compatibility matrix, CI benchmarks, scoped mutation gates, and live Steam Machine canary (completed 2026-12-07)
- [x] **Phase 37.1: Address tech debt: v0.8.0-beta.6 version sync, rpcClient migration & cleanup** (7/7 plans, INSERTED) — Aligned metadata on `v0.8.0-beta.6`, fixed `privacy.py` storage reset, migrated all 106 `callable()` sites to `rpcClient.ts`, and backfilled `SUMMARY.md`/`VALIDATION.md` (completed 2026-12-07)
- [x] **Phase 37.2: Close gap: Plugin.get_deprecation_warnings, watchdog sync call & metadata** (1/1 plan, INSERTED) — Exposed `Plugin.get_deprecation_warnings`, fixed `dock_sw.start()` watchdog call, and closed remaining audit warnings (completed 2026-12-07)
- [x] **Phase 37.3: Close gap: rpcClient toggle_like and set_native_mix RPC names** (1/1 plan, INSERTED) — Aligned `toggleLike`/`setNativeMix` wire names 1:1 with `RPC_SPECS` and `main.Plugin` (completed 2026-12-08)
- [x] **Phase 37.4: Address tech debt: ESLint warnings & transitional shims** (5/5 plans, INSERTED) — Eliminated all production ESLint warnings and removed all 25 backend + 29 frontend transitional shims (completed 2026-12-13)
- [x] **Phase 37.4.1: Address tech debt: audit metadata & unused RPC methods** (2/2 plans, INSERTED) — Redacted `settings_rpc.get_settings`, privatized internal methods, removed unused RPCs, and backfilled audit metadata (completed 2026-12-13)

*Archived in:* [.planning/milestones/v0.8.0-beta.6-ROADMAP.md](.planning/milestones/v0.8.0-beta.6-ROADMAP.md)

</details>

<details>
<summary>✅ v0.8.0-beta.7: CI Strict Quality Gates & PR #29 Closure (Phase 38) — SHIPPED 2026-12-13</summary>

- [x] **Phase 38: CI Strict Quality Gates & PR #29 Closure** (7/7 plans) — Restored strict `ruff`/`mypy`/coverage/SAST gates, fixed 2 CI-only Hypothesis fuzz failures, aligned GitHub Ruleset `28869787` (`Python Verification Pyramid`), and merged PR #29 into `main` (completed 2026-12-13)

*Archived in:* [.planning/milestones/v0.8.0-beta.7-ROADMAP.md](.planning/milestones/v0.8.0-beta.7-ROADMAP.md)

</details>

## Active Milestone: v0.9.0-beta.1 — UI/UX Revamp, Settings Overhaul & Next-Gen Features

- [x] **Phase 39: UI/UX Revamp, Settings Overhaul & QAM Polish** — Categorized/searchable `SettingsTab`, Cache & Storage dashboard, First-Run Onboarding Wizard, Steam Menu `Y` switch, Move-to-Folder UI, Phase 999.1 QAM styling polish, and Decky Loader Steam-update investigation (`UI-01`..`UI-06`).
- [x] **Phase 40: Local Music Library & Multi-Account Switcher** — Pure-stdlib MP3/FLAC library browser (`~/Music` & Steam soundtracks) with Base64 cover-art proxy, plus isolated multi-account Spotify profile switcher (`LOCAL-01`, `MULTI-01`). (completed 2026-12-13)
- [x] **Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts** — Playlist Duplicate & Dead-Track Cleaner (confirm modal + dedicated test playlist), in-playlist search/sort/filter, BPM/Energy/Key badges, Smart Shuffle (24h no-repeat), Release Radar / New Drops, podcast chapters, and NetEase `klyric`/`tlyric` (`LIB-01`..`LIB-05`).
- [x] **Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking** — Phase 999.2 EQ (manual preamp + `TV / Soundbar` preset), per-device Bluetooth Auto-Switching Audio Profiles, Per-Game Auto-Mute on Alt-Tab/Overlay, Cutscene Auto-Pause, and Live Audio Latency Calibration Helper (`DSP-01`..`DSP-05`).
- [x] **Phase 43: Offline Voice Search** — Offline push-to-talk voice search (`"Play Synthwave"`) on Steam Deck microphone with local-only processing and graceful fallback (`VOICE-01`). (completed 2026-12-14)
- [x] **Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations** — TV Corner Mini-HUD, Spotify Canvas via CDP (with toggle), Pocket Mode, Wake-on-LAN / Steam Machine Companion, Webhook/MQTT (Home Assistant), and 1-click Spotify Flatpak installer (`ECO-01`..`ECO-06`).
- [x] **Phase 45: Safe Mode Recovery, Layout Portability & Live Verification** — Diagnostic-gated Safe Mode Recovery Toggle, Per-Device Layout Export/Import, and full live Steam Machine CDP/SSH verification (`SAFE-01`, `SAFE-02`, `LIVE-01`). (completed 2026-12-14)
- [x] **Phase 45.1: Address tech debt: v0.9.0-beta.1 TV lyrics, metadata & cleanup** (6/6 plans complete, completed 2026-12-15)

### Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts

**Goal:** Deliver Playlist Duplicate & Dead-Track Cleaner (`LIB-01`), in-playlist search/sort/filter (`LIB-02`), BPM/Energy/Key badges & filter (`LIB-03`), Smart Shuffle 24h no-repeat & Release Radar / New Drops (`LIB-04`), and podcast episode chapters + NetEase `klyric`/`tlyric` rendering (`LIB-05`).
**Depends on:** Phase 40
**Requirements:** LIB-01, LIB-02, LIB-03, LIB-04, LIB-05
**Plans:** 6 plans

### Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking

**Goal:** Deliver Phase 999.2 Equalizer (`DSP-01`: manual custom preamp override + `TV / Soundbar` preset + auto-hide `Deck Speakers` on non-`acp5x`), configurable per-device Bluetooth Auto-Switching Audio Profiles (`DSP-02`), Per-Game Auto-Mute on Alt-Tab / Steam Overlay (`DSP-03`), Cutscene Auto-Pause via active game sink audio-peak detection (`DSP-04`), and Live Audio Latency Calibration Helper (`DSP-05`).
**Depends on:** Phase 41
**Requirements:** DSP-01, DSP-02, DSP-03, DSP-04, DSP-05
**Plans:** 5/5 plans executed
- [x] 42-01-PLAN.md
- [x] 42-02-PLAN.md
- [x] 42-03-PLAN.md
- [x] 42-04-PLAN.md
- [x] 42-05-PLAN.md

### Phase 43: Offline Voice Search

**Goal:** Deliver offline push-to-talk voice search (`VOICE-01`) on Steam Deck / Steam Machine microphone via PipeWire (`parec`) and external offline STT (`whisper.cpp` / `whisper-cli` primary, detectable alternatives fallback), with pure-stdlib EN/NL intent parsing, temporary playback ducking, offline Phase 40 local-library fallback, privacy-safe `0o600` temp buffer cleanup, and graceful fallback when unavailable.
**Depends on:** Phase 42
**Requirements:** VOICE-01
**Plans:** 5/5 plans complete

Plans:
**Wave 1**
- [x] 43-01-PLAN.md — Voice core: pure-stdlib STT engine detection, model lifecycle & EN/NL intent parser
- [x] 43-02-PLAN.md — Unbound `voice_search` controller chord & `voiceSearch.*` i18n across all 9 locales

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 43-03-PLAN.md — PipeWire `parec` recorder, `VoiceSearchService` ducking, offline fallback & privacy guards
- [x] 43-04-PLAN.md — Settings schema, `voice_models` storage bucket & 1:1 RPC contract alignment

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 43-05-PLAN.md — UI entry points, Settings setup card, `StorageDashboardCard` & read-only CDP test

### Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations

**Goal:** Deliver TV Corner Mini-HUD (`ECO-01`), opt-in Spotify Canvas looping video artwork via CDP (`ECO-02`), OLED-friendly Pocket Mode with backlight snapshot restore and hold-to-unlock input lock (`ECO-03`), pure-stdlib Wake-on-LAN / Steam Machine Companion helper (`ECO-04`), opt-in local Webhook/MQTT event emitter for Home Assistant (`ECO-05`), and 1-click UID 1000 `deck` Spotify Flatpak installer with live progress & cancel (`ECO-06`).
**Depends on:** Phase 43
**Requirements:** ECO-01, ECO-02, ECO-03, ECO-04, ECO-05, ECO-06
**Plans:** 6 plans

Plans:
**Wave 1**
- [ ] 44-01-PLAN.md — Spotify Canvas CDP helper & OLED Pocket Mode backlight engine (`ECO-02`, `ECO-03`)
- [ ] 44-02-PLAN.md — Pure-stdlib Wake-on-LAN UDP sender, Home Assistant Webhook/MQTT 3.1.1 emitter & dual redaction (`ECO-04`, `ECO-05`)
- [ ] 44-03-PLAN.md — 1-click UID 1000 `deck` Spotify Flatpak installer with live progress & cancel (`ECO-06`)

**Wave 2** *(blocked on Wave 1 completion)*
- [ ] 44-04-PLAN.md — SettingsV2/RPC contracts, `main.py` wiring & startup recovery, `pocket_mode` chord & 9-locale i18n (`ECO-01`..`ECO-06`)

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 44-05-PLAN.md — TV Corner Mini-HUD, Spotify Canvas UI surfaces & `PocketModeOverlay` (`ECO-01`, `ECO-02`, `ECO-03`)
- [ ] 44-06-PLAN.md — Wake-on-LAN UI, Home Assistant Settings, Flatpak installer UI & read-only CDP test (`ECO-04`, `ECO-05`, `ECO-06`)

### Phase 45: Safe Mode Recovery, Layout Portability & Live Verification

**Goal:** Deliver diagnostic-gated Safe Mode Recovery (`SAFE-01`), Per-Device Layout Export/Import reusing `backup.py` v2 (`SAFE-02`), and full end-to-end read-only live Steam Machine CDP/SSH verification with green CI gates (`LIVE-01`).
**Depends on:** Phase 44
**Requirements:** SAFE-01, SAFE-02, LIVE-01
**Plans:** 5 plans

Plans:
**Wave 1**
- [ ] 45-01-PLAN.md — Pure-stdlib Safe Mode diagnostic runner & snapshot state machine (`SAFE-01`)
- [ ] 45-02-PLAN.md — Extend `backup.py` v2 with `scope="layout"` & protected local keys (`SAFE-02`)

**Wave 2** *(blocked on Wave 1 completion)*
- [ ] 45-03-PLAN.md — `SettingsV2`, `RPC_SPECS`, codegen, `main.py`, `rpcClient.ts` & 9-locale i18n (`SAFE-01`, `SAFE-02`)

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 45-04-PLAN.md — `SafeModeRecoveryCard`, QAM quarantine banner & `BackupManagerCard` Layout mode (`SAFE-01`, `SAFE-02`)

**Wave 4** *(blocked on Wave 3 completion)*
- [ ] 45-05-PLAN.md — Read-only `25-phase45-safe-mode-layout.mjs` CDP module, bundle rebuild, CI gates & live Steam Machine verification (`LIVE-01`)

## Backlog & Future Milestones

See [.planning/IDEAS.md](.planning/IDEAS.md) for the full **Deckify Master Feature & Upgrade Plan** (queued for **`v0.9.0-beta.1`**):
- **UI/UX Revamp & Settings Overhaul**: Categorized/searchable Settings, QOL revamp, live Steam Machine CDP verification.
- **LOCAL-01**: Local MP3/FLAC file library browser (`/home/deck/Music` & Steam soundtracks).
- **VOICE-01**: Offline push-to-talk voice search (`"Play Synthwave"`) on Steam Deck microphone.
- **MULTI-01**: Multi-account Spotify profile switcher in `SettingsTab` for shared family Steam Decks.
- **Playlist Duplicate & Dead-Track Cleaner**: Always with confirm modal; test on dedicated test playlist only.
- **Bluetooth Auto-Switching Audio Profiles**, **Diagnostic-Gated Safe Mode**, **TV Corner Mini-HUD**, **Spotify Canvas**, **Pocket Mode**, **Wake-on-LAN**, **Webhook/MQTT**, **Flatpak Installer**, **First-Run Onboarding Wizard**.

### Phase 45.1: Address tech debt: v0.9.0-beta.1 TV lyrics, metadata & cleanup (INSERTED)

**Goal:** [Urgent work - to be planned]
**Requirements**: TBD
**Depends on:** Phase 45
**Plans:** 7/8 plans executed

Plans:
- [x] 45.1-01-PLAN.md
- [x] 45.1-02-PLAN.md
- [x] 45.1-03-PLAN.md
- [x] 45.1-04-PLAN.md
- [x] 45.1-05-PLAN.md
- [x] 45.1-06-PLAN.md
- [x] 45.1-07-PLAN.md
- [ ] 45.1-08-PLAN.md
- [ ] TBD (run /gsd-plan-phase 45.1 to break down)

### Phase 999.1: Follow-up — Phase 09 deferred UAT follow-up: Test 2 (BACKLOG)

**Goal:** Resolve the UAT checkpoint deferred during Phase 09 verification
**Source phase:** 09
**Deferred at:** 2026-11-15 during /gsd-verify-work 09 session completion
**Follow-ups:**
- [ ] Test 2: QAM UX/styling verbeteren en ooit kijken naar hoe Steamcord is gemaakt en hoe zij dit aanpakken (deferred 2026-11-15)

### Phase 999.2: Follow-up — Phase 15 deferred UAT follow-up: Test 2 (BACKLOG)

**Goal:** Resolve the UAT checkpoint deferred during Phase 15 verification
**Source phase:** 15
**Deferred at:** 2026-11-16 during /gsd-verify-work 15 session completion
**Follow-ups:**
- [ ] Test 2: Preamp handmatig custom kunnen aanpassen in SettingsTab (naast of als override op automatische negatieve preamp) (deferred 2026-11-16)
- [ ] Steam Machine EQ preset: `TV / Soundbar` preset toevoegen en/of `Deck Speakers` automatisch vervangen/verbergen wanneer er geen Steam Deck `acp5x` interne speakers aanwezig zijn (deferred 2026-11-16)
