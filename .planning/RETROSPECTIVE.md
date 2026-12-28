# Project Retrospective

*A living document updated after each milestone. Lessons feed forward into future planning.*

## Milestone: v0.5 — In-Game Flow & Music Discovery

**Shipped:** 2026-11-15
**Phases:** 8 (Phases 6–12, including 11.1) | **Plans:** 22 | **Tasks:** 51

### What Was Built
- **Smooth Audio Ducking Engine & Voice Awareness (Phase 6, 11.1, 12):** Local PipeWire `VolumeFader` with cosine easing, `VoiceActivityDetector` with silence hold hysteresis, custom attenuation/fade/hold `SliderField`s, and QAM `DUCKED` badge.
- **Game-Specific Soundtracks (Phase 7, 12):** VDF parser with unsigned 32-bit CRC32 AppID normalization, `SoundtrackManager` with 3.5s launch / 3.0s exit debounce, pre-game state snapshot & restore, `SoundtracksTab` + `PlaylistPickerModal`, and Non-Steam local grid cover base64 proxying.
- **Controller L2/R2 Ergonomics & Trigger Navigation (Phase 8, 11.1, 12):** Modal-scoped `TriggerController` with 0.75/0.25 Schmidt hysteresis, 600ms accumulated ±10s playback seeking, DOM-queried ±15 / A–Z library fast-paging across all 9 list tabs, and virtual GamepadUI focus detection.
- **QAM Pinned Playlists & Quick In-Game Switch (Phase 9, 12):** Non-evicting 4-item pinned playlist persistence, engine-waking `quick_play_pinned` RPC, and focus-tracked `PinnedPill` strip in Steam QAM.
- **In-Game HUD Overlay 2.0 (Phase 10, 12):** Discrete `setTimeout` event-scheduled synced lyrics row in Gamescope HUD, configurable auto-hide duration (3–15s) & lyrics latency offset (-2000..+2000ms), `autoHide === false` pause-flicker guard, and 48x48 base64 notification cover + toast sound toggle.
- **Home & Discovery Hub Tab (Phase 11):** Controller-first `DiscoveryTab` with Top Tracks, Top Artists, Made For You, and New Releases, backed by TTL-cached `get_discovery_feed` and a global HTTP 429 exponential-backoff circuit breaker.
- **Codebase & Planning Hygiene (Phase 12):** Resolved all 20 pending todos, archived 3 debug sessions, hardened `play_tracks` 404 librespot auto-wake, and unified Sidebar/NowPlaying/Podcasts/Recent UX.

### What Worked
- **100% local PipeWire volume control:** Avoiding Spotify Web API volume stepping eliminated rate-limit risk and network latency for audio ducking.
- **DOM-queried uniform fast-paging:** Querying `[data-deckify-list-item="true"]` inside `contentPaneRef` let all 9 list tabs share one scroll+focus mechanism without per-tab rewrites.
- **Pre-commit verification gate:** Running `tsc --noEmit` and Vitest on every commit caught regressions immediately.
- **Dedicated tech-debt & todo closure phases (11.1, 12):** Sweeping cross-phase integration gaps and open todos before milestone close kept the final audit 100% clean.

### What Was Inefficient
- **UAT gap closures needed across Phases 7, 8, 9, 10:** SteamOS GamepadUI focus quirks (`document.activeElement` staying on `document.body`, `SliderField` B-button bubble-phase cancel, Steam CEF CSP image rules) required follow-up gap-closure plans after initial on-device testing.
- **ROADMAP.md heading drift:** Appended phases (11.1, 12) landed under the Backlog section instead of the active milestone section, requiring manual reorganization before `milestone.complete` could parse the v0.5 window.

### Patterns Established
- **Modal-scoped controller input:** Always scope `FocusNavController` and trigger listeners to open modals and suppress them when child modals (`PlaylistPickerModal`, `TrackActionModal`) open.
- **Steam CEF CSP compliance:** All external artwork (Spotify CDN, Steam CDN, Non-Steam local grids) must be proxied/cached as base64 data URIs via `DeckifyImage` / `get_image`.
- **Optimistic UI + `settings_changed` sync:** Merge partial `get_status()` payloads non-destructively and sync `SettingsTab` via `localSettings` + `settings_changed` events to prevent QAM snap-back.

### Key Lessons
1. Test GamepadUI virtual focus (`.gpfocus` / `vgp_onbuttondown`) early on real Steam Deck hardware, as desktop browser focus behavior (`document.activeElement`) differs significantly.
2. Keep `ROADMAP.md` milestone phase headings and inserted/added phases strictly inside the active milestone section so automated archival tools can slice the milestone cleanly.
3. Discrete `setTimeout` scheduling for HUD lyrics preserves 60/90 FPS without continuous React re-renders.

### Cost Observations
- Timeline: 3 days (2026-11-12 → 2026-11-15), 163 commits, 250 files changed (+34,450 / -1,142 lines)
- Notable: High velocity (~6–12 min average per plan) with 152 Vitest tests and 458 Python `unittest` tests passing at milestone close.

---

## Milestone: v0.6 — Audio DSP, Docked Flow & System Resilience

**Shipped:** 2026-11-18
**Phases:** 7 (Phases 13–18.1) | **Plans:** 14 | **Tasks:** 26

### What Was Built
- **Spotify Library 403 Fix & Sink-Input Guardrails (Phase 13):** Migrated `toggle_like_track` and `check_tracks_liked` to `/v1/me/library` and 40-URI `/v1/me/library/contains` with CDP `LibraryAPI` 403 fallback, and centralized `resolve_spotify_sink_input_ids()` with `steamwebhelper`/`Chromium` deny-list + allowlist routing.
- **Gentle Sleep Timer Fade-Out (Phase 14):** Priority-locked `"sleep"` fade-out in `VolumeFader` with configurable 5–120s ramp-down, 1.2s PipeWire drain, baseline restoration, and deterministic mid-fade cancellation.
- **Real PipeWire Biquad Equalizer (Phase 15):** Isolated `pipewire -c` 10-band ISO `filter-chain` DSP (`EqualizerManager`) with 7 presets, `flat` true bypass, `~75ms` `pw-cli` coalescing, automatic negative preamp headroom, and `SettingsTab` 10-band sliders.
- **Automatic Docked Audio-Switching (Phases 16, 18.1):** `DockAudioSwitcher` (`pactl subscribe` + 1.8s debounce, USB-DAC > HDMI priority, Bluetooth/manual-override precedence, `bit_perfect_clock` management with lossless handheld preservation on undock).
- **Event-Driven `librespot` & Suspend/Wi-Fi Resilience (Phase 17):** `<5ms` `--onevent` `AF_UNIX` push server, 400ms debounced Web API enrichment, 20s/3s adaptive polling, and unified wake-lock `SessionBookmarkManager` with 4s Wi-Fi grace window.
- **MPRIS2 D-Bus Bridge (Phase 18):** Pure-Python stdlib D-Bus wire-protocol `MprisBridge` (`org.mpris.MediaPlayer2.deckify`) under UID 1000 with BlueZ `mpris-proxy` supervision and Bluetooth headset AVRCP controls/metadata.

### What Worked
- **Stream-isolated PipeWire child process:** Running `pipewire -c` as an isolated child process for the 10-band biquad EQ avoided restarting system PipeWire and kept game/Steam UI audio uninterrupted.
- **Pure-Python D-Bus & POSIX shell `--onevent`:** Zero C-extension dependencies avoided Decky Loader `LD_LIBRARY_PATH` conflicts, and the `<5ms` POSIX `sh` emitter prevented blocking `librespot`'s audio loop.
- **Post-milestone tech-debt phase (18.1) & re-verification:** Catching the undock `bit_perfect_clock` reset, `SLEEP-01` frontmatter omission, and Nyquist validation drafts before close kept the final milestone closeout 100% verified.

### What Was Inefficient
- **Shared-file staleness across sequential phases:** Later phases modifying shared files (`main.py`, `py_modules/common.py`, `SettingsTab.tsx`) caused earlier phases' `VERIFICATION.md` fingerprints to go stale, requiring a dedicated re-verification pass at milestone close.
- **Inserted phase placement in ROADMAP.md:** Appended/inserted Phase 18.1 landed under `## Backlog & Future Milestones`, requiring manual cleanup during roadmap reorganization.

### Patterns Established
- **Centralized PipeWire sink-input resolution:** All stream moves and volume faders route through `resolve_spotify_sink_input_ids` with explicit `steamwebhelper`/`Chromium` deny-listing.
- **Single-lock wake recovery:** Consolidate suspend (`PrepareForSleep`), process monitor, and Wi-Fi drop recovery behind one `asyncio.Lock` and cooldown to prevent dual-restart races.
- **Event-driven UI sync:** Push `librespot_event`, `dock_audio_switched`, and `mpris_status` updates to the frontend while relaxing background Web API polling.

### Key Lessons
1. Always guard undock/restore paths against user-configured handheld preferences (e.g., preserving `bit_perfect_clock` when `audio_quality == "lossless"`).
2. Re-verify or batch-refresh `VERIFICATION.md` fingerprints after shared-file edits in multi-phase milestones so `init.manager` reports clean readiness at closeout.
3. Never use C-extension bindings (`dbus-python`, `PyGObject`) in Decky Loader plugins; pure-Python stdlib protocols under UID 1000 are portable and conflict-free.

### Cost Observations
- Timeline: 3 days (2026-11-16 → 2026-11-18), 128 files changed (+24,046 / -1,380 lines since `v0.5`)
- Notable: Zero regressions at closeout with 547 Python `unittest` tests and 175 Vitest tests passing.

---

## Milestone: v0.7 — Studio, Living Room TV, Offline Travel & Ultimate Immersion

**Shipped:** 2026-12-03
**Phases:** 13 (Phases 19–30.1) | **Plans:** 98 | **Tasks:** 171

### What Was Built
- **Per-Game EQ & Volume Profiles, Silent HUD Toasts & Quick-Chords (Phases 19–20):** 3-layer ephemeral PipeWire EQ & local `VolumeFader` overrides with crash recovery, 3.5s `SilentBanner` bypassing Steam's UI toaster chime, and passive `hidraw`/`evdev` + `SteamClient.Input` quick-chords.
- **Dynamic Album-Art Accent Themes, Eco-Mode & Connect Hub 2.0 (Phases 21–22):** WCAG-clamped (`L >= 55%`) cover-art accent themes across Modal/QAM/HUD, `PowerGovernor` battery Eco-Mode with idle engine sleep, 1-click auto-waking *"Pull Playback to Steam Deck"*, and CDP Crossfade (`0–12s`).
- **Lyrics 2.0, Podcast Power Suite & Universal Drill-Down / Search 2.0 (Phases 23–25):** Local `.lrc` cache with `-0.5s`/`+0.5s` sync nudges and pure-Python CJK romanization, `0.5x`–`2.0x` podcast speed + `-15s`/`+15s` smart-skip + draggable `ProgressScrubBar`, Artist/Album `B`-backstack, 3-tier Radio, and Search 2.0.
- **Unified CDP Platform Bridge, Queue Studio & Playlist CRUD (Phases 26–27):** `py_modules/cdp_bridge.py` (`Platform.Registry`) unlocking *Daylist*, *Discover Weekly*, *Release Radar*, *Daily Mixes*, *Your Blends*, and AI DJ across both engines, plus controller Grab/Move Mode in `QueueTab` and full playlist CRUD in `PlaylistsTab`.
- **CDP Offline Downloads, Travel Mode & Spotify Jam (Phase 28):** `OfflineAPI` downloads with `os.statvfs` 3.0 GB guardrail, automatic Travel Mode after 10s wake grace, and `QRCodeSVG` Spotify Jam sharing.
- **10-Foot TV Split-View, Spectrum Visualizer, Deck Wrapped & Backups (Phases 29–30, 30.1):** 50/50 TV Split-View with 10-foot karaoke lyrics and `<100ms`-terminated 16-band `parec` visualizer, local *"Deck Wrapped"* stats (`StatsTracker`), secret-redacted JSON profile backup/restore (`ProfileBackupManager`), and automated modular Steam Machine CDP backstops.

### What Worked
- **Unified `cdp_bridge.py` (`Platform.Registry`):** Consolidating Spotify Client CDP probes behind a single 4.0s-timeout bridge with local JSON caches unlocked algorithmic mixes, `OfflineAPI`, `PlayerAPI`, `PlaylistAPI`, and `SocialConnectAPI` while keeping `librespot` parity.
- **Modular Steam Machine CDP suite (`scripts/cdp-tests/`):** Extracting `_bootstrap.mjs` across 11 modular Playwright CDP suites made live SteamOS GamepadUI verification repeatable and fast.
- **Hook-slot preservation & `InteractiveRow` discipline:** Keeping `useState` hook slot indices stable in `DeckifyExpandedModal` and `QuickAccessMenu` prevented React runtime errors across 13 rapid phases.

### What Was Inefficient
- **Spotify Client API drift & UAT rounds:** Spotify Desktop `1.2.95.453` changes and Development Mode Web API restrictions required multiple gap-closure rounds in Phases 26, 27, and 28.
- **Open debug sessions & stale verifier hashes:** Many diagnosed debug sessions remained in `.planning/debug/` instead of `.planning/debug/resolved/`, and shared-file edits in `30.1` marked earlier `VERIFICATION.md` hashes stale in `init.manager`, requiring `override_closeout` acknowledgment at milestone close.

### Patterns Established
- **CDP-first with `librespot` disk/URI fallback:** Every CDP-powered capability (algorithmic mixes, queue studio, offline downloads, Jam) degrades gracefully to local caches or Web API URI-slice fallbacks when `librespot` is active.
- **Ephemeral override isolation:** Per-game EQ/volume overrides and Sleep Timer locks use 3-layer ephemeral state + crash snapshots so persistent user settings on disk are never clobbered.
- **Strict modal-scoped DSP:** Heavy visualizers (`parec` 15 Hz) run strictly inside `TvSplitView` and terminate within `<100ms` on modal close, pause, or Eco-Mode activation.

### Key Lessons
1. Archive resolved `.planning/debug/` files immediately after gap-closure verification so `audit-open` stays clean.
2. Always guard Spotify Web API calls with rate-limit circuit breakers, short-TTL GET coalescing, and Development-Mode fallbacks (`limit <= 10`, no `market="from_token"`).
3. Test `FocusNavController` spatial navigation and `InteractiveRow` focus halos on live SteamOS GamepadUI via the modular CDP suite after every UI phase.

### Cost Observations
- Timeline: 15 days (2026-11-18 → 2026-12-03), 553 files changed (+116,013 / -5,849 lines since `v0.6`)
- Notable: 846 Python `unittest` tests, 475/475 Vitest tests across 36 files, 0 TypeScript errors, 0 ESLint errors at milestone close.

---

## Milestone: v0.8.0-beta.6 — Industry Standards Modernization & Beta Readiness

**Shipped:** 2026-12-13
**Phases:** 12 (Phases 31–37.4.1) | **Plans:** 66 | **Tasks:** 125

### What Was Built
- **Foundation, Domain Layout & Monolith Decomposition (Phases 31, 37.4):** Decomposed all 7 monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`) into domain packages under `AppContext` DI and 12 `FeatureRegistry` kill-switches, authored 5 MADR ADRs (`docs/adr/0001`–`0005`), and removed all transitional shims in Phase 37.4.
- **Contracts, Playback FSM, SettingsV2 & Unified Storage (Phases 32, 37.1, 37.3):** Pure-stdlib dataclass SSOT generating JSON Schema/TS/Valibot validators, 100% `rpcClient.ts` migration (106 `callable()` sites eliminated), backend-authoritative `PlaybackStateMachine`, `v1 -> v2` settings schema with `DeprecationRegistry`, and crash-safe SQLite WAL `deckify.db` + atomic JSON I/O.
- **Resilience, Rate-Limit Discipline & PipeWire/Audio Hardening (Phases 33, 37.2):** Uniform `{ ok, data, error }` `@rpc_safe` envelopes, priority-aware `TokenBucketScheduler`, circuit breakers, `AbortController` coalescing, `TaskSupervisor`, and `steamwebhelper`-isolated PipeWire/Connect sink-loss auto-pause.
- **Security, Privacy, Compliance & GitHub Environment (Phases 34, 37.4.1):** Path-traversal guards, `0o600` OAuth tokens & `127.0.0.1` binds, `RedactingFilter` rotating logs, Factory Reset, Diagnostics Zip, SAST (`bandit`/`semgrep`/`gitleaks`), `THIRD_PARTY_LICENSES`, community health files, SHA-pinned CI/SLSA release workflows, and `settings_rpc.get_settings` redaction.
- **Frontend Engineering, Controller UX, Performance & i18n (Phases 35, 37.4):** Focus-pinned `@tanstack/react-virtual` lists, `DeckifyErrorBoundary`, semantic CSS Loader tokens, `bannerBus` deduplication, 9-locale typed `useTranslation()`, docs-sync check, `<= 1.50 MB` bundle budget, and zero production ESLint warnings.
- **Data Integrity, Offline Continuity & SteamOS Hardware Depth (Phase 36):** SQLite offline mutation outbox, battery-aware N+1 prefetch, SHA-256 Backup v2, SSD write coalescing/quotas, Game/Desktop/Headless mode detection, chord collision warnings, and `vdf_parser.py` hysteresis.
- **Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary (Phase 37):** Modular test pyramid, offline VCR/MSW cassettes, `hypothesis`/`fast-check` fuzzing, chaos & 24h soak harness, scoped mutation gates, `pyproject.toml`/ESLint AST guardrails, `docs/COMPATIBILITY.md`, and 11/11 live Steam Machine CDP canary.

### What Worked
- **Pure-stdlib contracts & zero C-extensions:** Dataclass SSOT + `scripts/codegen.py` + Valibot caught drift across Python and TypeScript without breaking Decky Loader's sandboxed Python runtime.
- **Dedicated gap-closure & cleanup phases (37.1–37.4.1):** Eliminating raw `callable()` sites, fixing `RPC_SPECS` wire names, removing transitional shims, and clearing all ESLint warnings yielded a clean `v0.8.0-beta.6` release.
- **Live Steam Machine CDP canary:** Running the modular `scripts/cdp-tests/` suite caught real CEF overflow/wrapping and `DockAudioSwitcher` issues before tagging.

### What Was Inefficient
- **Stale `VERIFICATION.md` hashes & unarchived debug sessions:** Sequential phases editing shared files (`main.py`, `src/`) triggered stale verifier digests in `init.manager`, and 6 already-resolved audit items needed acknowledgment at closeout.
- **YAML frontmatter formatting in 6 SUMMARY files:** Unquoted colons in YAML block sequences triggered `summary-extract` warnings during milestone close.

### Patterns Established
- **Contract-first RPC (`py_modules/contracts/` → `rpcClient.ts`):** Every frontend RPC routes through Valibot-validated `rpcClient.*` with 1:1 wire-name parity verified by contract tests.
- **Kill-switch isolation:** Optional subsystems register with `FeatureRegistry` so failures quarantine cleanly without degrading core playback.
- **Zero transitional shims post-refactor:** Keep forwarding proxies strictly during migration, then delete them in a dedicated cleanup phase.

### Key Lessons
1. Always quote YAML frontmatter strings containing `: ` so automated summary extraction never skips entries.
2. Delete transitional re-export shims and resolve ESLint warnings before tagging a Beta milestone so the codebase starts the next cycle clean.
3. Run `scripts/steam-cdp-verify.mjs` after every cross-cutting UI/audio change to keep GamepadUI behavior locked in.

### Cost Observations
- Timeline: 10 days (2026-12-03 → 2026-12-13)
- Notable: 12/12 phases verified, 12/12 Nyquist compliant, 55/55 requirements satisfied, 6/6 E2E flows wired, 0 production ESLint warnings.

---

## Milestone: v0.9.0-beta.2 — Audit Remediation & 1.0 Hardening

**Shipped:** 2026-12-29 (`override_closeout`)
**Phases:** 8 (Phases 46–50.1.1) | **Plans:** 59 | **Tasks:** 37

### What Was Built
- **Stop de Bloeding (Phase 46):** Fixed destructive RPC contract swaps, data-loss bugs (`clean_playlist_tracks`/`undo_playlist_clean`), infinite render/RPC loops, sleep timer/Pocket Mode lockouts, and release/CI integrity issues.
- **Security & `_root`-Hardening (Phase 47 & 47.5):** Hardened `_build_deck_command` UID 1000 execution, `resolve_allowed_user_dir`, OAuth CSRF/nonce + `pending_client_id` offer/confirm, 0-arg `install_voice_binary`, SSRF/injection guards, and bumped `@decky/ui ^5.0.4` + `@decky/api ^1.2.0` (code level).
- **Contract, Codegen & i18n Unification (Phase 48):** Single Source of Truth codegen (`scripts/codegen.py`), `SettingsV2` v2-only persistence (131/131 keys), 1:1 `RPC_SPECS` parity across 178 `Plugin` callables, strict Valibot validators, and `useSyncExternalStore` i18n.
- **Performance, UX & God-Component Splits (Phase 49 & 50.1):** Leaf isolation for clock/spectrum/voice storms, strict `findLocalDeckDevice`, dual karaoke+romanization, and decomposed backend/frontend monoliths.
- **Testsuite Rebuild, CI Gates & Tech Debt (Phase 50 & 50.1.1):** Removed test theater, introduced `FakeClock`/RTL/VCR suites, made CI gates blocking (ruleset `28869787`), activated 2-layer live Steam Machine CDP verification, added 15s timeout to `get_locale`, removed `invokeOk`, and promoted `48`/`49` `VALIDATION.md`.

### What Worked
- **Blocking static gates:** `codegen.py --check`, `check_test_theater.py`, `check_import_layering.py`, `check_decky_compliance.py`, and `check_test_parity.py` kept regressions visible during large refactors.
- **Two-layer live CDP verification:** Running modular CDP suites on the live Steam Machine caught real timing and UX bugs (`21-phase41-studio`, `QuickAccess_uid2` target wait).

### What Was Inefficient
- **Shared-file drift & metadata lag:** `50.1.1-02` pushed `py_modules/domains/audio/lifecycle.py` to 804 lines (> 800 budget) and left Phase 48's digest stale; `REQUIREMENTS.md` checkboxes and `SUMMARY.md` `requirements-completed` fell out of sync across 283 items.
- **Unfinished hardware UAT & deferred items:** Phase 47 (31-item UAT), Phase 47.5 (`@decky/ui` 5 UAT), and Phase 51 (`DEF-01`..`DEF-08`) remained open at closeout (`override_closeout`).

### Patterns Established
- **Zero `invokeOk` production/test usage:** Every RPC goes through Valibot-validated `invokeValidated()` in `src/core/rpc/base.ts`.
- **Dynamic timeout-guarded lazy imports:** Avoid circular imports while preserving `RpcTimeoutError` guarantees (`src/i18n/index.ts`).

### Key Lessons
1. Run `check_file_size.py` after every late fix commit, not only during decomposition phases.
2. Audit cross-phase E2E flows (`APP-05` "Add Account" QR) whenever refactoring shared QAM/Onboarding components.

### Cost Observations
- Timeline: 14 days (2026-12-15 → 2026-12-29), 302 commits, 961 files changed (+203,649 / -66,828 lines)

---

## Cross-Milestone Trends

### Process Evolution

| Milestone | Phases | Plans | Key Change |
|-----------|--------|-------|------------|
| v0.4 | 5 | 7 | Modularized monoliths & stabilized core playback/HUD |
| v0.5 | 8 | 22 | Added automated milestone audit, Nyquist validation, and dedicated tech-debt/todo closure phases (11.1, 12) |
| v0.6 | 7 | 14 | Stream-isolated PipeWire DSP/docking, pure-Python D-Bus MPRIS2, `--onevent` push resilience, and 100% Nyquist compliance |
| v0.7 | 13 | 98 | Unified CDP Platform Bridge, TV Split-View + `parec` visualizer, Offline Travel Mode, Queue/Playlist Studio, Stats & Backups |
| v0.8.0-beta.6 | 12 | 66 | 51-pillar + Group J modernization: domain packages, codegen contracts, Playback FSM, SQLite WAL, resilience/PipeWire hardening, SAST/SLSA CI, i18n, test pyramid, shim removal & 11/11 live CDP canary |
| v0.9.0-beta.2 | 8 | 59 | Audit remediation: `_root`/security hardening, `@decky/ui` 5 code compat, SSOT codegen, `invokeOk` removal, test theater rebuild, blocking CI gates & monolith splits (`override_closeout`) |

### Cumulative Quality

| Milestone | Vitest Tests | Python Tests | Codebase LOC |
|-----------|--------------|--------------|--------------|
| v0.4 | 55 | 325 | — |
| v0.5 | 152 (16 files) | 458 | 13,995 TS + 5,776 Python |
| v0.6 | 175 (16 files) | 547 | 17,581 TS + 11,028 Python |
| v0.7 | 475 (36 files) | 846 | 48,477 TS + 22,105 Python |
| v0.8.0-beta.6 | 561+ (53 files) | 840+ | 60,896 TS + 30,725 Python |
| v0.9.0-beta.2 | 1,654 cases (parity) | 2,564 cases (parity) | — |

### Top Lessons (Verified Across Milestones)

1. SteamOS GamepadUI CEF enforces strict CSP and virtual focus semantics — always proxy images to base64 and verify controller focus paths explicitly.
2. Keep Spotify Web API polling strictly bounded with TTL caches and 429 circuit breakers; offload real-time controls (ducking, clock interpolation, HUD lyrics) to local PipeWire and discrete timers.
