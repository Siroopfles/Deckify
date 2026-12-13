# Roadmap: Deckify

## Milestones

- ✅ **v0.4: Stability, Polish & Refactoring** — Phases 1-5 (shipped 2026-11-12) — [Full Archive](.planning/milestones/v0.4-ROADMAP.md)
- ✅ **v0.5: In-Game Flow & Music Discovery** — Phases 6-12 (shipped 2026-11-15) — [Full Archive](.planning/milestones/v0.5-ROADMAP.md)
- ✅ **v0.6: Audio DSP, Docked Flow & System Resilience** — Phases 13-18.1 (shipped 2026-11-18) — [Full Archive](.planning/milestones/v0.6-ROADMAP.md)
- ✅ **v0.7: Studio, Living Room TV, Offline Travel & Ultimate Immersion** — Phases 19-30.1 (shipped 2026-12-03) — [Full Archive](.planning/milestones/v0.7-ROADMAP.md)
- 🚧 **v0.8.0-beta.6: Industry Standards Modernization & Beta Readiness** — Phases 31-37.1 (in progress)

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

### 🚧 v0.8.0-beta.6: Industry Standards Modernization & Beta Readiness (In Progress)

**Milestone Goal:** Benchmark Deckify against modern industry standards across all 51 pillars and Group J, decompose remaining monoliths with zero feature loss, enforce all 8 Hard Platform Invariants, and achieve rock-solid Beta readiness.

- [x] **Phase 31: Foundation, Directory Layout & Monolith Decomposition** — Domain package layout, `AppContext` DI, `FeatureRegistry` kill-switches, decomposition of all 7 monoliths with zero feature loss, and initial ADRs. (completed 2026-12-03)
- [x] **Phase 32: Contracts, Playback FSM, Settings Schema & Unified Storage** — Code-generated Python/TS/Valibot RPC contracts, deterministic `PlaybackStateMachine` SSOT, `v1 -> v2` settings schema & deprecation policy, and SQLite WAL + atomic JSON storage. (completed 2026-12-03)
- [x] **Phase 33: Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening** — Uniform `{ ok, data, error }` envelopes, token-bucket priority scheduler + `--onevent` push, `AbortController`, `TaskGroup` sleep/wake supervision, and `steamwebhelper`-isolated PipeWire/Connect routing. (completed 2026-12-06)
- [x] **Phase 34: Security, Privacy, Decky Store Compliance & GitHub Environment** — OAuth/PKCE & `_root` least-privilege audit, SAST/secret scanning, log redaction + Factory Reset + Diagnostics Zip, Decky Store metadata, license attribution, and full `.github/` automation. (completed 2026-12-06)
- [x] **Phase 35: Frontend Engineering, Controller UX, Performance & i18n** — Focus-pinned `@tanstack/react-virtual` lists, React Error Boundaries, CSS Loader semantic theming, bundle/memory budgets, `bannerBus` deduplication, and typed `useTranslation()` i18n. (completed 2026-12-07)
- [x] **Phase 36: Data Integrity, Offline Continuity & SteamOS Hardware Depth** — SQLite offline mutation outbox, battery-safe N+1 prefetch, checksummed `backup.py`, SSD wear-leveling quotas, Game/Desktop/TV mode transitions, chord collision checks, and `vdf_parser.py` hysteresis. (completed 2026-12-07)
- [x] **Phase 37: Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary** — Modular unit/contract/VCR/CDP test pyramid, `pyproject.toml` + custom ESLint guardrails, `hypothesis`/`fast-check` fuzzing, chaos & 24h soak, compatibility matrix, CI benchmarks, scoped mutation gates, and live Steam Machine canary. (completed 2026-12-07)
- [x] **Phase 37.1: Address tech debt: v0.8.0-beta.6 version sync, rpcClient migration & cleanup** (completed 2026-12-07)
- [x] **Phase 37.2: Close gap: Plugin.get_deprecation_warnings, watchdog sync call & metadata** (completed 2026-12-07)
- [x] **Phase 37.3: Close gap: rpcClient toggle_like and set_native_mix RPC names** (completed 2026-12-08)
- [x] **Phase 37.4: Address tech debt: ESLint warnings & transitional shims** (completed 2026-12-13)

## Phase Details

### Phase 31: Foundation, Directory Layout & Monolith Decomposition
**Goal**: Establish the extensible domain directory layout (`py_modules/{contracts,core,domains,integrations,features}/`, `src/{contracts,core,app,features,shared}/`), `AppContext` DI, `FeatureRegistry` kill-switches, and decompose all 7 monoliths with zero feature loss and initial ADRs.
**Depends on**: Nothing (first phase of `v0.8.0-beta.6`, continuing from `v0.7` Phase 30.1)
**Requirements**: ARCH-01, ARCH-02, ARCH-03, GOV-01
**Success Criteria** (what must be TRUE):
  1. Deckify builds and runs inside SteamOS GamepadUI with all root entrypoints (`main.py`, `plugin.json`, `dist/index.js`, `bin/librespot`) intact and zero `bin/py_modules/` shadowing.
  2. Every capability from the 7 decomposed monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`) operates with 100% feature parity using `AppContext` DI instead of `common._MAIN_MODULE` or wildcard imports.
  3. Disabling any optional subsystem (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`, `input_chords`, `sleep_timer`) via `FeatureRegistry` runtime kill-switches cleanly isolates that feature without degrading core playback.
  4. Architecture Decision Records in `docs/adr/` document all core platform invariants (Base64 CSP proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` isolation, CDP bridge, `__name__ == "_"`).
**Plans:** 6/6 plans executed

Plans:
**Wave 1**
- [x] 31-01-PLAN.md — Core directory layout, AppContext DI, FeatureRegistry & sleep_timer tracer
- [x] 31-02-PLAN.md — MADR Architecture Decision Records (docs/adr/0001-0005)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 31-03-PLAN.md — Backend standalone relocation & cdp_bridge/mpris monolith decomposition
- [x] 31-05-PLAN.md — Frontend contracts/core/shared extraction & src/index.tsx decomposition

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 31-04-PLAN.md — Backend rpc_playback/rpc_library/main.py decomposition & 12-module wiring
- [x] 31-06-PLAN.md — Frontend features/ tabs, DeckifyExpandedModal & SettingsTab kill-switches

### Phase 32: Contracts, Playback FSM, Settings Schema & Unified Storage
**Goal**: Establish type-safe Python ↔ TypeScript RPC contracts, a deterministic `PlaybackStateMachine` SSOT, versioned schema-driven settings (`v1 -> v2`), and crash-safe SQLite WAL + atomic JSON persistence.
**Depends on**: Phase 31
**Requirements**: CONTRACT-01, STATE-01, SETTINGS-01, STORAGE-01, DATA-03, ENG-04
**Success Criteria** (what must be TRUE):
  1. Running the contract generator from `py_modules/contracts/` produces `contracts/*.schema.json`, `src/contracts/rpc.ts`, and Valibot guards, and all frontend RPC calls route through `src/core/rpcClient.ts` with zero drift.
  2. Rapidly alternating playback sources (`librespot --onevent`, CDP, Spotify Web API, and optimistic actions) resolves deterministically in `PlaybackStateMachine` without rubberbanding or split-brain state.
  3. Existing `v1` `settings.json` files migrate automatically to `v2` on startup with deprecated keys emitting structured warnings and preserving all user preferences.
  4. Stats, lyrics offsets, queue metadata, and cache indices persist in SQLite WAL (`deckify.db`), while `settings.json` and `tokens.json` survive simulated power-loss via `temp + fsync + os.replace` atomic writes.
**Plans**: 6/6 plans complete
- [x] 32-01-PLAN.md
- [x] 32-02-PLAN.md
- [x] 32-03-PLAN.md
- [x] 32-04-PLAN.md
- [x] 32-05-PLAN.md
- [x] 32-06-PLAN.md

### Phase 33: Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening
**Goal**: Wrap all external I/O, daemon lifecycles, and PipeWire/Connect audio routing in uniform error envelopes, token-bucket rate limiting, `TaskGroup` supervision, and deterministic audio guardrails.
**Depends on**: Phase 32
**Requirements**: RESIL-01, RESIL-02, RESIL-03, RESIL-04, RESIL-05, AUDIO-01, AUDIO-02, AUDIO-03, PLAT-05
**Success Criteria** (what must be TRUE):
  1. Every RPC endpoint returns a uniform `{ ok, data, error }` envelope and never crashes the Decky event loop, while Spotify Web API, LRCLIB, and CDP calls respect circuit breakers, `Retry-After` headers, and user-action preemption.
  2. Rapid D-pad/trigger bursts are coalesced and cancelled cleanly via `AbortController`, and `_unload` / `sleep` / `wake` transitions leave zero zombie `librespot` or `pactl` processes.
  3. Dock/HDMI/BT/USB audio hot-plug switching, 10-band EQ, ReplayGain, and crossfade operate without muting or altering `steamwebhelper` or `Chromium` UI sounds, and unplugged/missing sinks trigger clean auto-pause and recovery.
  4. External Spotify Connect devices taking over or yielding playback hand off cleanly without state fights, and watchdogs auto-recover from corrupt caches or crashed `librespot` daemons.
**Plans:** 6/6 plans complete

Plans:
**Wave 1**
- [x] 33-01-PLAN.md — Contracts (RpcError.retryable, RpcEnvelope, StatusResponse.device_name, SettingsV2 audio fields), codegen, CircuitBreaker & @rpc_safe
- [x] 33-02-PLAN.md — TaskSupervisor (asyncio.TaskGroup + process-group cleanup) & non-blocking startup/watchdog self-heal

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 33-03-PLAN.md — TokenBucketScheduler priority queue, 429/breaker polling pause, LRCLIB breaker & main.py TaskSupervisor wiring
- [x] 33-04-PLAN.md — PipeWire sink-loss auto-pause, paused reconnect binding, steamwebhelper isolation & librespot ReplayGain/EQ tuning
- [x] 33-05-PLAN.md — Frontend coalescing (220ms seek/vol, 150ms next/prev) & AbortController cancellation across dynamic tabs

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 33-06-PLAN.md — PlaybackStatusPill, passive remote Connect ("Switch to Deck"), SettingsTab guardrails & audio_sink_event toasts

### Phase 34: Security, Privacy, Decky Store Compliance & GitHub Environment
**Goal**: Harden OAuth/PKCE, least-privilege execution, SAST/secret scanning, privacy controls, Decky Store packaging, license attribution, and full GitHub open-source automation.
**Depends on**: Phase 31
**Requirements**: SEC-01, SEC-02, PRIV-01, REL-01, ENG-03, GH-01, GH-02, GH-03, GH-04
**Success Criteria** (what must be TRUE):
  1. OAuth tokens (`0600` perms), `127.0.0.1`/`AF_UNIX` binds, path-traversal guards, `_root` privilege boundaries, and `bandit`/`semgrep`/`gitleaks` SAST checks pass in Husky hooks and CI with zero secret leaks in logs.
  2. Users can trigger a 1-click "Factory Reset / Clear All Local Data" (and `uninstall.sh` cleanup) and export a 1-click anonymized Diagnostics Zip with all tokens/secrets redacted.
  3. Decky Store compliance (`plugin.json`/`package.json` version sync, SHA-256 `librespot` checksums, `install.sh`/`uninstall.sh`), `pip-audit`/`pnpm audit`, and `THIRD_PARTY_LICENSES`/`NOTICE` checks pass in CI.
  4. GitHub community health files (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `CODEOWNERS`), Issue/PR templates, `dependabot.yml`, upgraded `ci.yml`, and `release.yml` (`git-cliff` + `SHA256SUMS.txt` + SLSA provenance) are active.
**Plans:** 9/9 plans complete

Plans:
- [x] 34-08-PLAN.md

**Wave 1**
- [x] 34-01-PLAN.md — Path-traversal & inner-symlink guards (`paths.py`, `proxy.py`, `lyrics.py`, `backup.py`)
- [x] 34-02-PLAN.md — Privacy, Structured Rotating Logging (`RedactingFilter`) & `uninstall.sh` (`--purge`)
- [x] 34-07-PLAN.md — OAuth/PKCE bind/timeout hardening (`127.0.0.1` / `mode='qr'`) & `_root` subprocess audit

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 34-03-PLAN.md — Diagnostics Zip (`0o600`), Factory Reset UI/RPC, `install.sh` checksums & Decky Store compliance
- [x] 34-04-PLAN.md — SAST/Secret Scanning (`bandit`, `semgrep`, `gitleaks`), `.husky/pre-commit` & `THIRD_PARTY_LICENSES`

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 34-05-PLAN.md — GitHub Community Health, CODEOWNERS, Issue/PR Templates & Dependabot

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 34-06-PLAN.md — CI Security/Compliance Gates (`ci.yml`) & SLSA Release Pipeline (`release.yml`, `cliff.toml`, `branch-protection.md`)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 34-08-PLAN.md — AI GitHub Workflow Skill (`.agents/skills/github-workflow/SKILL.md`), Fork Safety (`Siroopfles/Deckify`) & Validation Tests
- [x] 34-09-PLAN.md — Gap Closure (`G-34-2`): Fix `upload-artifact@v4` stripped paths in `release.yml` & regression test in `test_github_env.py`

### Phase 35: Frontend Engineering, Controller UX, Performance & i18n
**Goal**: Deliver 60fps virtualized GamepadUI navigation, crash-isolated Error Boundaries, CSS Loader semantic theming, memory/bundle budgets, and typed localization.
**Depends on**: Phase 32
**Requirements**: UI-01, UI-02, PERF-01, PERF-02, I18N-01, UX-01, UX-02, UX-03, UX-04, UX-05
**Success Criteria** (what must be TRUE):
  1. Playlists and Liked Songs with 1,000+ tracks scroll at 60fps via `@tanstack/react-virtual` (`useFlushSync: false`) without losing D-pad spatial focus, while supporting touch and keyboard/mouse input alongside `flow-children="horizontal"` navigation.
  2. React Error Boundaries isolate `DeckifyOverlay`, `TvSplitView`, modal tabs, and QAM sections so an individual panel failure never crashes Steam UI, while `bannerBus.ts` deduplicates gameplay notifications.
  3. Semantic SteamOS CSS variables replace hardcoded colors/z-indexes for CSS Loader compatibility, skeleton loaders/optimistic rollbacks eliminate layout shift, and single-bundle `dist/index.js` + RAM/GC budgets stay within targets across multi-hour sessions.
  4. Typed `useTranslation()` respects SteamOS/Decky locale, and CI verifies `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` remain synchronized.
**Plans:** 8/8 plans complete

Plans:
**Wave 1**
- [x] 35-01-PLAN.md — Package legitimacy gate, VirtualList tracer (`useFlushSync: false` + QueueTab), DeckifyErrorBoundary & SkeletonLoader
- [x] 35-02-PLAN.md — Semantic CSS Loader tokens (`styles.ts` / `themeBus.ts`), ActionLegendBar, focus ring & `bannerBus` deduplication
- [x] 35-03-PLAN.md — `SettingsV2.ui_language` + codegen, typed `useTranslation()` (9 locales) & frontend/backend LRU+TTL cache bounds
- [x] 35-07-PLAN.md — Gap Closure (`G-35-1`): Multi-window CEF `ownerDocument` CSS token injection & `ActionLegendBar` `B` hint

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 35-04-PLAN.md — Roll out VirtualList, SkeletonLoader, touch/mouse parity (`•••` + right-click) & sub-modal focus restoration across 7 library tabs
- [x] 35-08-PLAN.md — Gap Closure (`G-35-2`): Full `useTranslation()` wiring (`Sidebar`, `SettingsTab`, `QAM`, `hintText`) & `pluginRuntime` `ui_language` sync

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 35-05-PLAN.md — App shell integration: deferred tab mounting, 1Hz clock leaf isolation, ErrorBoundaries, optimistic rollbacks & i18n wiring

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 35-06-PLAN.md — Docs sync (`README*.md`, `site/index.html`), CI bundle-budget (`<= 1.50 MB`) & docs-sync gates, and Phase 35 CDP suite (`16-phase35-frontend-ux.mjs`)
**UI hint**: yes

### Phase 36: Data Integrity, Offline Continuity & SteamOS Hardware Depth
**Goal**: Harden offline Travel Mode mutation replay, battery-aware prefetching, portable checksummed backups, SSD wear-leveling quotas, and SteamOS hardware/mode transitions.
**Depends on**: Phase 32, Phase 33
**Requirements**: DATA-01, DATA-02, DATA-04, DATA-05, PLAT-01, PLAT-02, PLAT-03, PLAT-04
**Success Criteria** (what must be TRUE):
  1. Likes, playlist edits, and lyrics offsets made while offline or in Travel Mode queue in SQLite and replay idempotently on reconnect without data loss, while next-in-queue cover art and lyrics prefetch within rate and battery limits.
  2. Checksummed, schema-versioned `backup.py` archives export from Steam Deck and import cleanly onto Steam Machine (and vice versa), while disk quotas and write coalescing bound SSD writes.
  3. Deckify detects GamepadUI vs. Desktop Mode vs. headless Steam Machine, transitions `TvSplitView` vs. handheld layouts cleanly on Dock/HDMI-CEC changes, and avoids chord collisions with SteamOS shortcuts.
  4. Game launches, exits, and Non-Steam VDF shortcuts trigger soundtrack/profile switches without flapping during rapid Proton/launcher transitions.
**Plans**: 6/6 plans complete

Plans:
**Wave 1**
- [x] 36-01-PLAN.md — SQLite v2 offline mutation outbox, LWW compaction, and 403/404/410 failure isolation (`DATA-01`)
- [x] 36-03-PLAN.md — Backup v2 SHA-256 checksums, Steam Deck ↔ Steam Machine hardware preservation, Merge/Overwrite & `~/Downloads` (`DATA-04`)
- [x] 36-04-PLAN.md — SteamOS mode detector (`gamepadui`/`desktop`/`headless`), `soundtrack.py` symmetric hysteresis & `vdf_parser.py` hardening (`PLAT-01`, `PLAT-03`)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 36-02-PLAN.md — `SettingsV2` + `codegen`, battery-aware N+1/N+2 prefetching, SSD write coalescing & cache-quota eviction (`DATA-02`, `DATA-05`)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 36-05-PLAN.md — Backend RPCs, sleep/unload flushes, Desktop Mode chord gating, chord collision warnings & Settings/Backup UI (`DATA-01`, `DATA-04`, `DATA-05`, `PLAT-01`, `PLAT-02`)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 36-06-PLAN.md — Reconnect `bannerBus` sync prompt, QAM outbox/TV override, state-preserving `TvSplitView` transitions, 9-locale i18n & CDP suite (`DATA-01`, `PLAT-01`, `PLAT-02`, `PLAT-04`)
**UI hint**: yes

### Phase 37: Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary
**Goal**: Complete the modular test pyramid, unify contributor DX and custom lint guardrails, and certify `v0.8.0-beta.6` via offline VCRs, fuzzing, chaos/24h soak, mutation gates, and live Steam Machine canary runs.
**Depends on**: Phase 33, Phase 34, Phase 35, Phase 36
**Requirements**: TEST-01, TEST-02, TEST-03, TEST-04, COMPAT-01, DX-01, ENG-01, ENG-02, ENG-05
**Success Criteria** (what must be TRUE):
  1. All unit, contract, integration, and E2E tests run in a modular `tests/` + `scripts/cdp-tests/` pyramid with deterministic offline VCR fixtures for Spotify Web API, LRCLIB, and Steam CDP in seconds.
  2. `pyproject.toml` (`ruff`, `mypy`, `pytest`), strict `tsconfig.json`, and custom ESLint rules (banning `flow-children="row"`, raw `<img>`, missing i18n keys) pass with zero errors.
  3. `hypothesis` and `fast-check` property fuzzing, fault-injection chaos tests, a 24-hour Steam Machine memory/handle soak test, CI micro-benchmarks, and scoped `mutmut`/Stryker mutation gates pass on core modules.
  4. The SteamOS/Decky/CDP compatibility matrix is verified and `scripts/steam-machine-test.ps1`/`.sh` + `scripts/steam-cdp-verify.mjs` exit 0 with captured logs and screenshots on the live Steam Machine.
**Plans**: 9/9 plans complete

Plans:
**Wave 1**
- [x] 37-01-PLAN.md — DX Foundation: pyproject.toml, requirements-dev.txt, custom ESLint AST rules, raw img migration, and dev-watch.mjs
- [x] 37-07-PLAN.md — Gap Closure: StorageService cache_quota_mb init fix, soak PID matching & canary Playwright preflight
- [x] 37-08-PLAN.md — Gap Closure: Modal overflowX, DevicesTab nowrap, TvSplitView testid & CDP suite alignment + bundle rebuild
- [x] 37-09-PLAN.md — Gap Closure: DockAudioSwitcher.on_tv_mode_changed, DevicesTab/SoundtracksTab overflow & nowrap, live 11/11 CDP canary

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 37-02-PLAN.md — Modular Test Pyramid, Monolith Splitting with Assertion Parity, and vitest.config.ts (>= 95% Core Coverage)
- [x] 37-03-PLAN.md — Property-Based Fuzzing (hypothesis + fast-check), Chaos Fault-Injection, and 24h Soak Harness
- [x] 37-06-PLAN.md — Deterministic Offline VCR/MSW Cassettes (Spotify, LRCLIB, Steam CDP) and Fast Pre-Commit Wiring

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 37-04-PLAN.md — Scoped Mutation Gates (mutmut + Stryker), CI Micro-Benchmarks, and CI/Release Workflow Integration
- [x] 37-05-PLAN.md — Compatibility Matrix (docs/COMPATIBILITY.md), CDP Selector Resilience, and Live Steam Machine Canary

## Progress

**Execution Order:**
Phases execute in numeric order with parallel opportunities where dependencies allow: 31 → 32 / 34 → 33 / 35 → 36 → 37

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 1-5 | v0.4 | 7/7 | Complete | 2026-11-12 |
| 6-12 | v0.5 | 22/22 | Complete | 2026-11-15 |
| 13-18.1 | v0.6 | 14/14 | Complete | 2026-11-18 |
| 19-30.1 | v0.7 | 98/98 | Complete | 2026-12-03 |
| 31. Foundation, Directory Layout & Monolith Decomposition | v0.8.0-beta.6 | 6/6 | Complete | 2026-12-03 |
| 32. Contracts, Playback FSM, Settings Schema & Unified Storage | v0.8.0-beta.6 | 6/6 | Complete    | 2026-12-03 |
| 33. Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening | v0.8.0-beta.6 | 6/6 | Complete    | 2026-12-06 |
| 34. Security, Privacy, Decky Store Compliance & GitHub Environment | v0.8.0-beta.6 | 9/9 | Complete    | 2026-12-06 |
| 35. Frontend Engineering, Controller UX, Performance & i18n | v0.8.0-beta.6 | 8/8 | Complete | 2026-12-07 |
| 36. Data Integrity, Offline Continuity & SteamOS Hardware Depth | v0.8.0-beta.6 | 6/6 | Complete    | 2026-12-07 |
| 37. Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary | v0.8.0-beta.6 | 9/9 | Complete    | 2026-12-07 |

---

## Backlog & Future Milestones

See [.planning/IDEAS.md](.planning/IDEAS.md) for the full **Deckify Master Feature & Upgrade Plan**:
- **LOCAL-01**: Local MP3/FLAC file library browser (`/home/deck/Music`) integrated alongside Spotify library tabs.
- **VOICE-01**: Offline push-to-talk voice search (`"Play Synthwave"`) on Steam Deck microphone.
- **MULTI-01**: Multi-account Spotify profile switcher in `SettingsTab` for shared family Steam Decks.
- **SCROBBLE-01**: Built-in **Last.fm** and **ListenBrainz** scrobbling (50% / 4-minute rule with offline retry queue — deferred from v0.7 Phase 30 per `30-CONTEXT.md` D-08).

### Phase 37.1: Address tech debt: v0.8.0-beta.6 version sync, rpcClient migration & cleanup (INSERTED)

**Goal:** Close all `v0.8.0-beta.6` milestone audit tech-debt items: align version/roadmap metadata on `v0.8.0-beta.6`, fix `StorageService` re-initialization on factory reset (`privacy.py`), migrate all 106 remaining frontend `callable()` sites to Valibot-validated `src/core/rpcClient.ts`, and complete `SUMMARY.md` / `VALIDATION.md` audit metadata.
**Requirements**: CONTRACT-01, PRIV-01, REL-01, DEBT-01, DEBT-02
**Depends on:** Phase 37
**Plans:** 7/7 plans complete

Plans:
**Wave 1**
- [x] 37.1-01-PLAN.md — `privacy.py` `had_storage` reset fix + test, `v0.8.0-beta.6` version/roadmap sync & `pnpm install`

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 37.1-02-PLAN.md — End-to-end RPC contract tracer (`rpc.py` + `codegen` + `rpcClient.ts`) & 4 core/hook/pipeline migrations

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 37.1-03-PLAN.md — Migrate 9 smaller feature files from raw `callable()` to `rpcClient.*`

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 37.1-04-PLAN.md — Migrate `SettingsTab.tsx` (24) & `DeckifyExpandedModal.tsx` (49), rebuild bundle & full gate verification

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 37.1-05-PLAN.md — Backfill 8 Phase 33 & Phase 34 `SUMMARY.md` `requirements-completed` IDs
- [x] 37.1-06-PLAN.md — Backfill 11 Phase 35 & Phase 37 `SUMMARY.md` `requirements-completed` IDs

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 37.1-07-PLAN.md — Run full verification suite & promote Phases 31, 32, 36, 37, 37.1 `VALIDATION.md`

### Phase 37.2: Close gap: Plugin.get_deprecation_warnings, watchdog sync call & metadata (INSERTED)

**Goal:** Close all remaining milestone `v0.8.0-beta.6` integration blockers and audit warnings (`Plugin.get_deprecation_warnings` exposure, synchronous `dock_sw.start()` watchdog call + `_monitor_loop` `_running` reset, `factory_reset` `_ctx.services["storage"]` rebind, `clearOfflineOutbox` parameter alignment, and `pyproject.toml` `0.8.0b6` version sync).
**Requirements**: CONTRACT-01, SETTINGS-01, ENG-04, RESIL-04, RESIL-05, AUDIO-01, PRIV-01, ARCH-02, DATA-01
**Depends on:** Phase 37.1
**Plans:** 1/1 plans complete

Plans:
- [x] 37.2-01-PLAN.md — Expose `Plugin.get_deprecation_warnings`, fix `DockAudioSwitcher` watchdog sync call & `_running` reset, and close remaining audit warnings (`privacy.py`, `rpcClient.ts`, `pyproject.toml`)

### Phase 37.3: Close gap: rpcClient toggle_like and set_native_mix RPC names (INSERTED)

**Goal:** Align `src/core/rpcClient.ts` (`toggleLike`, `setNativeMix`) and `py_modules/contracts/rpc.py` (`RPC_SPECS`) to canonical `main.Plugin` methods (`toggle_like_track`, `set_native_playlist_mix`), enforce 1:1 wire-name parity via cross-layer contract tests, update affected Vitest mocks, and rebuild `dist/index.js`.
**Requirements**: CONTRACT-01, UI-01
**Depends on:** Phase 37
**Plans:** 1/1 plans complete

Plans:
- [x] 37.3-01-PLAN.md — Align `rpcClient` (`toggleLike`, `setNativeMix`) and `RPC_SPECS` to canonical `toggle_like_track` / `set_native_playlist_mix`, add cross-layer contract test, update Vitest mocks, and rebuild `dist/index.js`

### Phase 37.4: Address tech debt: ESLint warnings & transitional shims (INSERTED)

**Goal:** Eliminate all production ESLint warnings (363 across 46 `src/` files + `scripts/codegen.py` unused `eslint-disable`), scope test-mock ESLint overrides cleanly in `eslint.config.js`, and remove all backend (`py_modules/*.py`) and frontend (`src/`) transitional shims while preserving `py_modules/core/decky_shim.py` and `V1_TO_V2_MAP`.
**Requirements**: ARCH-01, ARCH-02, CONTRACT-01, DX-01, UI-01, REL-01
**Depends on:** Phase 37
**Plans:** 5/5 plans complete

Plans:
**Wave 1**
- [x] 37.4-01-PLAN.md — Migrate Python production/test imports & `mock.patch` targets and delete 25 transitional `py_modules/*.py` shims
- [x] 37.4-02-PLAN.md — Fix `scripts/codegen.py` unused `eslint-disable`, add `eslint.config.js` test override, and clear ESLint warnings in `src/{core,index,app/overlay,app/tv,hooks,utils,shared,components/common}`

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 37.4-03-PLAN.md — Eliminate all 118 ESLint warnings in `QuickAccessMenu.tsx` and `DeckifyExpandedModal.tsx`
- [x] 37.4-04-PLAN.md — Eliminate all ~126 ESLint warnings across `src/features/{settings,playback,library,soundtracks,stats}/`

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 37.4-05-PLAN.md — Remove frontend transitional shims, consolidate `src/shared/`, rebuild `dist/index.js`, and run full verification gate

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
