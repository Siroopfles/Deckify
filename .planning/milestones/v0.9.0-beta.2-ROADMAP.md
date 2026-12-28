# Roadmap: Deckify

## Milestones

- ✅ **v0.4: Stability, Polish & Refactoring** — Phases 1-5 (shipped 2026-11-12) — [Full Archive](.planning/milestones/v0.4-ROADMAP.md)
- ✅ **v0.5: In-Game Flow & Music Discovery** — Phases 6-12 (shipped 2026-11-15) — [Full Archive](.planning/milestones/v0.5-ROADMAP.md)
- ✅ **v0.6: Audio DSP, Docked Flow & System Resilience** — Phases 13-18.1 (shipped 2026-11-18) — [Full Archive](.planning/milestones/v0.6-ROADMAP.md)
- ✅ **v0.7: Studio, Living Room TV, Offline Travel & Ultimate Immersion** — Phases 19-30.1 (shipped 2026-12-03) — [Full Archive](.planning/milestones/v0.7-ROADMAP.md)
- ✅ **v0.8.0-beta.6: Industry Standards Modernization & Beta Readiness** — Phases 31-37.4.1 (shipped 2026-12-13) — [Full Archive](.planning/milestones/v0.8.0-beta.6-ROADMAP.md)
- ✅ **v0.8.0-beta.7: CI Strict Quality Gates & PR #29 Closure** — Phase 38 (shipped 2026-12-13) — [Full Archive](.planning/milestones/v0.8.0-beta.7-ROADMAP.md)
- ✅ **v0.9.0-beta.1: UI/UX Revamp, Settings Overhaul & Next-Gen Features** — Phases 39-45.1 (shipped 2026-12-15) — [Full Archive](.planning/milestones/v0.9.0-beta.1-ROADMAP.md)
- 🚧 **v0.9.0-beta.2: Audit Remediation & 1.0 Hardening** — Phases 46-51 (in progress)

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

<details>
<summary>✅ v0.9.0-beta.1: UI/UX Revamp, Settings Overhaul & Next-Gen Features (Phases 39-45.1) — SHIPPED 2026-12-15</summary>

- [x] **Phase 39: UI/UX Revamp, Settings Overhaul & QAM Polish** (5/5 plans) — Categorized/searchable `SettingsTab`, Cache & Storage dashboard, First-Run Onboarding Wizard, Steam Menu `Y` switch, Move-to-Folder UI, and QAM styling polish (`UI-01`..`UI-06`).
- [x] **Phase 40: Local Music Library & Multi-Account Switcher** (6/6 plans) — Pure-stdlib MP3/FLAC library browser (`~/Music` & Steam soundtracks) with Base64 cover-art proxy, plus isolated multi-account Spotify profile switcher (`LOCAL-01`, `MULTI-01`). (completed 2026-12-13)
- [x] **Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts** (6/6 plans) — Playlist Duplicate & Dead-Track Cleaner, in-playlist search/sort/filter, BPM/Energy/Key badges, Smart Shuffle, Release Radar / New Drops, podcast chapters, and NetEase `klyric`/`tlyric` (`LIB-01`..`LIB-05`).
- [x] **Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking** (5/5 plans) — EQ preamp + `TV / Soundbar` preset, per-device Bluetooth Audio Profiles, Auto-Mute, Cutscene Auto-Pause, and Live Audio Latency Calibration Helper (`DSP-01`..`DSP-05`).
- [x] **Phase 43: Offline Voice Search** (5/5 plans) — Offline push-to-talk voice search (`"Play Synthwave"`) on Steam Deck microphone with local-only processing and graceful fallback (`VOICE-01`). (completed 2026-12-14)
- [x] **Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations** (6/6 plans) — TV Corner Mini-HUD, Spotify Canvas via CDP, Pocket Mode, Wake-on-LAN, Webhook/MQTT (Home Assistant), and 1-click Spotify Flatpak installer (`ECO-01`..`ECO-06`).
- [x] **Phase 45: Safe Mode Recovery, Layout Portability & Live Verification** (5/5 plans) — Diagnostic-gated Safe Mode Recovery Toggle, Per-Device Layout Export/Import, and live Steam Machine CDP/SSH verification (`SAFE-01`, `SAFE-02`, `LIVE-01`). (completed 2026-12-14)
- [x] **Phase 45.1: Address tech debt: v0.9.0-beta.1 TV lyrics, metadata & cleanup** (8/8 plans, INSERTED) — Bugfixes, localization, `sys.modules.get("main")` removal, and cleanup (completed 2026-12-15)

*Archived in:* [.planning/milestones/v0.9.0-beta.1-ROADMAP.md](.planning/milestones/v0.9.0-beta.1-ROADMAP.md)

</details>

## Active Milestone: v0.9.0-beta.2 — Audit Remediation & 1.0 Hardening

Source: [Deckify Complete Audit Report.md](../docs/internal/Deckify%20Complete%20Audit%20Report.md) (272 findings across 12 maps, baseline **4.9 / 10**) + 8 deferred `v0.9.0-beta.1` UAT/verification items (`DEF-01`..`DEF-08`).
Full item-by-item tracking: [.planning/REQUIREMENTS.md](.planning/REQUIREMENTS.md) (**280** checkboxes, 0 missing).

- [x] **Phase 46: Stop de Bloeding — Data-Loss, Shutdown, Loops & Release-Integriteit** (27 items) — Fix destructive RPC contract swaps (`setSleepTimer`, `restoreProfileBackup`, `reorderPlaylistTracks`, `reorderQueueTrack`, `startRadio`), `release.yml`/`stryker.config.json`/`settings.json`/`test_codegen_contracts.py`, infinite loops (`useTranslation`, `onSwitched`, `closeModal`, `loadLikedTracks`, `createStoreHook`), `factory_reset`, `PlaylistCleanerModal`, `sleep_timer`, and Pocket Mode / Onboarding lockout traps. (completed 2026-12-15)
- [ ] **Phase 47: Security & `_root`-Hardening** (57 items) — Harden backend `_root` execution, SSRF/DNS-rebinding, command/path/SQL/CSS injection, symlink protection, OAuth CSRF/XSS, `local_player`, `equalizer`, `voice`, `ha_emitter`, `wol`, `backup`, default-deny `settings_rpc` validation, frontend URL/MIME allowlists, and shell/PowerShell/GitHub Actions supply-chain security.
- [ ] **Phase 47.5: Decky Loader 4 / @decky/ui 5-compatibiliteit** (INSERTED) — @decky/ui ^5.0.4 + @decky/api ^1.2.0 bump, export/props-verificatie en entry/tabs-patching-check uitgevoerd op code-niveau (2026-12-17, muse/phase-47-verify-47-01, zie phases/47.5-decky-ui-5/47.5-01-SUMMARY.md); hardware-UAT op Decky 4.0.0 + SteamOS 3.9.8 en Decky 3.3.1-bevestiging nog pending.
- [ ] **Phase 48: Contract-, Codegen- & i18n-Unificatie** (30 items) — Single Source of Truth codegen (`DEFAULT_SETTINGS` with all 23 missing `SettingsV2` keys, `default_factory()` in `settingsMeta.ts`, transitive `$ref`s in `rpc.schema.json`, `FieldMeta`/`int`/`finite` Valibot constraints, 6 `v.strictObject` responses, `RPC_SPECS` arities, TS types), `schemas.test.ts`, `useSyncExternalStore` i18n, and ESLint AST fixes.
- [ ] **Phase 49: Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits** (142 items) — Eliminate 4–60 Hz re-render/IPC storms (`usePlaybackClock`, `useSpectrumBands`, `voiceLevel`, `SetComposition`, pollers, Canvas video), fix remaining backend/frontend races & edge cases (`INT`, `DOM`, `FEAT`, `CORE`, `RPC`, `FE-CORE`, `APP`, `FE-FEAT`, `SH`), polish audio/lyrics/gamepad UX, and decompose god-components.
- [x] **Phase 50: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync** (16 items) — Remove test theater (`test_e2e_requirements.py`, VCR raw `urlopen`, tautological FE tests, 52 real sleeps), expand Python/Vitest coverage gates, tighten `check_decky_compliance.py` & `shellcheck`, and synchronize docs, `SECURITY.md`, `CHANGELOG.md`, ADRs, and `site/index.html`. (completed 2026-12-27)
- [x] **Phase 50.1: Monolith Decomposition & Dead-Code Cleanup** (completed 2026-12-28)
- [x] **Phase 50.1.1: Address v0.9.0-beta.2 tech debt** (completed 2026-12-28)
- [ ] **Phase 51: Deferred `v0.9.0-beta.1` UAT & Verification Closure** (8 items) — Execute and close `42-UAT.md`, `44-UAT.md`, `45-UAT.md`, and `39/41/42/44/45-VERIFICATION.md` (`DEF-01`..`DEF-08`) on the hardened codebase.

### Phase 48: Contract-, Codegen- & i18n-Unificatie

**Goal:** Establish a Single Source of Truth across Python contracts, `scripts/codegen.py`, `SettingsV2`, `rpcClient`, and i18n — resolving all 30 Phase 48 audit requirements plus `P46-FU-02` (all 130 `invokeOk(` call sites / 137 total references).
**Requirements:** `CORE-01`, `CORE-03`, `RPC-03`, `RPC-04`, `RPC-05`, `CONT-01`, `CONT-02`, `CONT-03`, `CONT-04`, `CONT-06`, `CONT-07`, `CONT-09`, `CONT-10`, `CONT-11`, `CONT-12`, `CONT-13`, `CONT-14`, `CONT-15`, `CONT-16`, `CONT-17`, `CONT-18`, `FE-CORE-23`, `FE-CORE-25`, `FE-FEAT-09`, `SH-14`, `SH-16`, `SH-17`, `TEST-02`, `TEST-03`, `OPS-08`, `P46-FU-02`
**Depends on:** Phase 47
**Plans:** 5 plans (4 waves)

- [ ] `48-01-PLAN.md` (Wave 1) — `SettingsV2`, `DEFAULT_SETTINGS`, `CORE-03` v2 save, `SyncedLine.time_ms` (`D-15`), & `scripts/codegen.py` SSOT
- [ ] `48-02-PLAN.md` (Wave 2) — Backend RPC bugfixes (`RPC-03/04/05`), `RPC_SPECS` 1:1 parity, 6 strict response alignments (`D-13`), `CONT-15`, `test_codegen_contracts.py`
- [ ] `48-03-PLAN.md` (Wave 3) — Fail-closed `invokeValidated()` (`D-10`), all 130 `invokeOk(` migrations, `FE-CORE-23`, `FE-CORE-25` client validators
- [ ] `48-04-PLAN.md` (Wave 3) — i18n JSON codegen SSOT (`D-01`), unused key cleanup (`D-02`), `useSyncExternalStore` + EN-only lazy bundle + `setUiLanguage("auto")` preload, 6 UI `translate()` files (`D-04`), `SH-16`/`SH-17` hooks & utils
- [ ] `48-05-PLAN.md` (Wave 4) — `schemas.test.ts` (all 27 `v.strictObject` vs Python fixtures), `eslint-plugin-deckify.mjs` & `run_mutation_gates.py` (`OPS-08`), CI/pre-commit `codegen:check`, CDP module 26 + live Steam Machine verification (`D-20`)

### Phase 49: Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits

**Goal:** Eliminate 4–60 Hz re-render/IPC storms (`usePlaybackClock`, `useSpectrumBands`, `voiceLevel`, `SetComposition`, pollers, Canvas video), fix remaining backend/frontend races, leaks & edge cases (`CORE`, `RPC`, `INT`, `DOM`, `FEAT`, `FE-CORE`, `APP`, `FE-FEAT`, `SH`), polish audio/lyrics/gamepad UX, and decompose god-components (`src/index.tsx`, `DeckifyExpandedModal.tsx`, `SettingsTab`/features) — resolving all 142 Phase 49 audit requirements plus `P46-FU-01`.
**Requirements:** `CORE-06`, `CORE-08`, `CORE-10`, `RPC-08..10`, `INT-04..09`, `INT-12..13`, `INT-19..20`, `INT-23`, `INT-25..28`, `INT-30..41`, `DOM-08..09`, `DOM-12`, `DOM-14..15`, `DOM-17..37`, `FEAT-12`, `FEAT-14..15`, `FEAT-17`, `FEAT-20..30`, `FE-CORE-05`, `FE-CORE-07..09`, `FE-CORE-11..16`, `FE-CORE-18..22`, `FE-CORE-24`, `FE-CORE-26..28`, `APP-05..06`, `APP-10..21`, `APP-23..24`, `APP-26..29`, `FE-FEAT-03..05`, `FE-FEAT-10..25`, `SH-01`, `SH-06..13`, `SH-15`, `P46-FU-01`
**Depends on:** Phase 48
**Plans:** 12 plans (6 waves)

- [ ] `49-01-PLAN.md` (Wave 1) — Backend CRITICAL fixes (`INT-04..09`: `_CACHE_LOCK` split, D-Bus unmarshaller framing/depth, MPRIS async teardown & leaks)
- [ ] `49-02-PLAN.md` (Wave 1) — Frontend CRITICAL fixes (`FE-CORE-05`, `APP-05/06/10`, `FE-FEAT-03..05`, `SH-01`: multi-gamepad `vgp_onbuttonup`, `steamMenu` dispose, OAuth QR `landing_url`, spectrum leaf, idle `SetComposition(1)`, `useRef` abort, YRC parse, volume `0`)
- [ ] `49-03-PLAN.md` (Wave 2) — Backend Integrations & Domains HIGH (`INT-12/13/19/20/23/25..28`, `DOM-08/09/12/14/15/17..20`, hard 100% `pactl` cap `D-11`)
- [ ] `49-04-PLAN.md` (Wave 2) — Backend Features HIGH & Frontend Core/Shared HIGH (`FEAT-12/14/15/17`, `FE-CORE-07..09/11..13`, `SH-06..13`)
- [ ] `49-05-PLAN.md` (Wave 2) — App Surfaces & Frontend Features HIGH + storms (`APP-11..21/23..24`, `FE-FEAT-10..22`: `usePlaybackClock`/`voiceLevel` leaf isolation, video/blur pause, strict `findLocalDeckDevice`, dual karaoke+romanization, `Cancel`-first confirm modals)
- [ ] `49-06-PLAN.md` (Wave 3) — Backend Core & Integrations MEDIUM (`CORE-06/08/10`, `INT-30..37`, dedicated LRCLIB circuit breaker `D-17`)
- [ ] `49-07-PLAN.md` (Wave 3) — Backend Domains MEDIUM, `P46-FU-01` (`D-02`) & Features MEDIUM (`DOM-21..30`, `FEAT-20..27`, EQ-only `keep_playing` `D-17`)
- [ ] `49-08-PLAN.md` (Wave 3) — Frontend Core, App, Features & Shared MEDIUM (`FE-CORE-14..16/18..22/24/26`, `APP-26..28`, `FE-FEAT-23..24`, `SH-15`, single-channel notification dedup `D-13`)
- [ ] `49-09-PLAN.md` (Wave 4) — Backend >700-line monolith splits with re-export barrels (`storage.py`, `settings_rpc.py`, `playlists.py`, `discovery.py`, `client.py`, `service.py`, `D-04/D-05/D-10`)
- [ ] `49-10-PLAN.md` (Wave 4) — Frontend >700-line god-component splits with re-export barrels (`DeckifyExpandedModal.tsx`, `settingsCards.tsx`, `QuickAccessMenu.tsx`, P2 tabs, `D-04/D-05/D-06`)
- [ ] `49-11-PLAN.md` (Wave 5) — All LOW items (`RPC-08..10`, `INT-38..41`, `DOM-31..37`, `FEAT-28..30`, `FE-CORE-27..28`, `APP-29`, `FE-FEAT-25`)
- [ ] `49-12-PLAN.md` (Wave 6) — Modular CDP test `27-phase49-perf-ux.mjs`, `pnpm run cdp:bundle`, full offline verification pyramid & rate-limit-safe live Steam Machine check (`D-03/D-09`)

### Phase 50: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync

**Goal:** Remove test theater (1-op-1 rewrite to real integration/unit tests), reach 100% coverage across all Python and Vitest layers, make all CI gates blocking (ShellCheck, Codacy, file-size budgets, import layering, compliance), phase the ESLint warning cap down to 0, harden install/uninstall/deploy scripts, build the static site Web Dashboard with strict CSP, sync docs, and close Phase 46 live validation/security (`P46-FU-03`) with two-layer CDP verification.
**Requirements:** `TEST-04`, `TEST-05`, `TEST-06`, `TEST-07`, `TEST-08`, `TEST-09`, `TEST-10`, `TEST-11`, `TEST-12`, `TEST-13`, `OPS-09`, `OPS-10`, `OPS-11`, `OPS-12`, `OPS-13`, `OPS-14`, `P46-FU-03`
**Depends on:** Phase 49
**Plans:** 19/19 plans complete (9 waves)
- [x] 50-01-PLAN.md
- [x] 50-02-PLAN.md
- [x] 50-03-PLAN.md
- [x] 50-04-PLAN.md
- [x] 50-05-PLAN.md
- [x] 50-06-PLAN.md
- [x] 50-07-PLAN.md
- [x] 50-08-PLAN.md
- [x] 50-09-PLAN.md
- [x] 50-10-PLAN.md
- [x] 50-11-PLAN.md
- [x] 50-12-PLAN.md
- [x] 50-13-PLAN.md
- [x] 50-14-PLAN.md
- [x] 50-15-PLAN.md
- [x] 50-16-PLAN.md
- [x] 50-17-PLAN.md
- [x] 50-18-PLAN.md
- [x] 50-19-PLAN.md

- [ ] `50-01-PLAN.md` (Wave 1) — Tracer-plan (Wave 1): bewijs de hele Phase 50-keten op één dunne laag — baseline-meting per laag, één coverage
- [ ] `50-02-PLAN.md` (Wave 1) — Leg de 1-op-1 theater-mapping vast (D-01), fix check_test_parity.py vóór de herschrijvingen en bouw de grep-ga
- [ ] `50-03-PLAN.md` (Wave 2) — Herschrijf de VCR-tests zodat ze Deckify's echte clients door cassettes rijden en nooit stil skippen (D-04, TE
- [ ] `50-04-PLAN.md` (Wave 3) — Vervang de 1939-regelige file-grep suite door echte integratie-/unit-tests die hetzelfde gedrag bewijzen (D-01
- [ ] `50-05-PLAN.md` (Wave 2) — Splits test_century_coverage.py per module-groep naar echte tests, vervang private-patches door publieke seams
- [ ] `50-06-PLAN.md` (Wave 4) — Breng py_modules/rpc (6 modules) en py_modules/features (27 modules) naar 100% lines en branches met echte tes
- [ ] `50-07-PLAN.md` (Wave 5) — Breng py_modules/integrations (26 modules) en main.py (352 regels) naar 100% met cassette- en stub-tests (D-02
- [ ] `50-08-PLAN.md` (Wave 6) — Dicht de bestaande gaten in de al-gemeten lagen core (32), contracts (7) en domains (28) tot 100% lines en bra
- [ ] `50-09-PLAN.md` (Wave 2) — Migreer de handmatige react-mock tests in app/shared/i18n naar jsdom/RTL en verhuis featureKillSwitches.test.t
- [ ] `50-10-PLAN.md` (Wave 3) — Migreer de resterende react-mock tests in src/features (zonder SettingsTab) naar RTL en breng de laag richting
- [ ] `50-11-PLAN.md` (Wave 4) — Splits de 3188-regelige SettingsTab.test.tsx per sectie, migreer naar RTL en ruim manifest-mock en testnaam op
- [ ] `50-12-PLAN.md` (Wave 7) — Breng alle resterende Vitest-lagen naar 100% lines/functions/statements/branches inclusief rpcClient-methodes 
- [ ] `50-13-PLAN.md` (Wave 2) — Bouw de drie ontbrekende gates als scripts met eigen tests vóór ze blokkerend in CI gaan (D-07, TEST-09).
- [ ] `50-14-PLAN.md` (Wave 3) — Sluit alleen de resterende gaps in de al deels gehardende shell-scripts en bewijs gedrag met fake-HOME tests (
- [ ] `50-15-PLAN.md` (Wave 5) — Zet ShellCheck, Codacy, file-size, layering en compliance blokkerend in CI, scope permissions per job en fix d
- [ ] `50-16-PLAN.md` (Wave 3) — Verplaats interne audit-bestanden naar docs/internal zonder iets te verwijderen en synchroniseer alle docs met
- [ ] `50-17-PLAN.md` (Wave 4) — Bouw de dode Web Dashboard-sectie echt als statisch dashboard met projectstatus, releases, changelog, docs en 
- [ ] `50-18-PLAN.md` (Wave 8) — Maak de CDP-verificatie twee-laags op de Steam Machine en sluit Phase 46 live af (D-11, D-12, P46-FU-03).
- [ ] `50-19-PLAN.md` (Wave 9) — Flip de totale coverage-gate naar hard 100% voor Python en Vitest, werk de laatste ESLint-warnings weg tot cap

## Backlog & Future Milestones

### Phase 50.1: Monolith Decomposition & Dead-Code Cleanup (INSERTED)

**Goal:** [Urgent work - to be planned]
**Requirements**: TBD
**Depends on:** Phase 50
**Plans:** 7/7 plans complete

Plans:
- [x] 50.1-01-PLAN.md
- [x] 50.1-02-PLAN.md
- [x] 50.1-03-PLAN.md
- [x] 50.1-04-PLAN.md
- [x] 50.1-05-PLAN.md
- [x] 50.1-06-PLAN.md
- [x] 50.1-07-PLAN.md
- [ ] TBD (run /gsd-plan-phase 50.1 to break down)

### Phase 50.1.1: Address v0.9.0-beta.2 tech debt (INSERTED)

**Goal:** Resolve all 6 non-blocking v0.9.0-beta.2 milestone audit tech-debt items (`TD-01`..`TD-06`) across TS RPC/i18n timeout & cast hygiene, CDP watchdog tuning, Steam Machine boot-warning cleanup, and Nyquist `VALIDATION.md` promotion for Phases 48 & 49.
**Requirements**: `TD-01`, `TD-02`, `TD-03`, `TD-04`, `TD-05`, `TD-06`
**Depends on:** Phase 50.1
**Plans:** 3/3 plans complete (2 waves)

Plans:
**Wave 1**
- [x] 50.1.1-01-PLAN.md (Wave 1) — TS RPC/i18n & boundary-cast hardening (`TD-01`, `TD-02`, `TD-03`)
- [x] 50.1.1-02-PLAN.md (Wave 1) — CDP watchdog/speed & boot-warning hygiene (`TD-04`, `TD-05`)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 50.1.1-03-PLAN.md (Wave 2) — Full verification pyramid, Nyquist promotion of `48-VALIDATION.md` & `49-VALIDATION.md`, and audit debt summary (`TD-06`)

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
