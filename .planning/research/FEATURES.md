# Feature Research

**Domain:** SteamOS / Decky Loader Spotify Client Modernization, Architecture & Beta Readiness (`v0.2-beta`)
**Researched:** 2026-12-03
**Confidence:** HIGH (codebase baseline, Decky Store specs, GitHub standards verified) / MEDIUM (ecosystem runtime benchmarks)

---

## Non-Negotiable Baseline: Zero-Feature-Loss Preservation Map

Deckify v0.7 is already feature-complete across 30 shipped phases. Modernization for `v0.2-beta` **MUST preserve 100% of existing user-facing features** by encapsulating them into bounded domain/feature modules with explicit interfaces and runtime kill-switches—never by removing capabilities:

| Existing Feature | Current Location(s) | Target Domain / Feature Module | Runtime Kill-Switch |
|------------------|---------------------|--------------------------------|---------------------|
| Core Playback & Queue Studio | `py_modules/rpc_playback.py`, `src/components/DeckifyExpandedModal.tsx` | `backend/domains/playback/`, `frontend/features/playback/` | Always On (Core) |
| Library, Discovery, Search 2.0 & Radio | `py_modules/rpc_library.py`, `py_modules/spotify.py` | `backend/domains/library/`, `frontend/features/library/` | Always On (Core) |
| Podcasts & Audiobook Suite | `py_modules/rpc_playback.py`, `py_modules/cdp_bridge.py` | `backend/domains/podcasts/`, `frontend/features/podcasts/` | Always On (Core) |
| Offline Downloads & Travel Mode | `py_modules/cdp_bridge.py`, `py_modules/resilience.py` | `backend/domains/offline/`, `frontend/features/offline/` | `flags.offline_sync` |
| Spotify Jam (QR Sharing) | `py_modules/cdp_bridge.py`, `qrcode.react` | `backend/features/jam/`, `frontend/features/jam/` | `flags.jam` |
| Eco Mode (`eco`) | `py_modules/eco.py` | `backend/features/eco/` | `flags.eco` |
| Game Soundtracks (`soundtrack`) | `py_modules/soundtrack.py`, `py_modules/vdf_parser.py` | `backend/features/soundtrack/` | `flags.soundtrack` |
| Lyrics, Offsets & CJK Romanization (`romanize`, `cjk_tables`, `lyrics_offsets`) | `py_modules/romanize.py`, `py_modules/cjk_tables.py`, `py_modules/lyrics_offsets.py` | `backend/features/lyrics/`, `frontend/features/lyrics/` | `flags.lyrics_romanize` |
| PipeWire Spectrum Visualizer (`spectrum`) | `py_modules/spectrum.py` | `backend/features/spectrum/`, `frontend/features/spectrum/` | `flags.spectrum` |
| 10-Band Biquad Equalizer (`equalizer`) | `py_modules/equalizer.py` | `backend/features/equalizer/`, `frontend/features/equalizer/` | `flags.equalizer` |
| Dock Auto-Switching (`dock`) | `py_modules/dock.py` | `backend/features/dock/` | `flags.dock_autoswitch` |
| Unified CDP Platform Bridge (`cdp_bridge`) | `py_modules/cdp_bridge.py` | `backend/integrations/cdp_bridge/` | `flags.cdp_bridge` |
| MPRIS2 D-Bus Bridge (`mpris`) | `py_modules/mpris.py` | `backend/integrations/mpris/` | `flags.mpris` |
| Profile Backup & Restore (`backup`) | `py_modules/backup.py` | `backend/domains/storage/backup.py` | `flags.backup` |
| Deck Wrapped Stats (`stats`) | `py_modules/stats.py` | `backend/features/stats/`, `frontend/features/stats/` | `flags.stats` |
| Global Quick Chords (`chords`) | `src/chords.ts`, `py_modules/input_watch.py` | `backend/features/chords/`, `frontend/features/chords/` | `flags.chords` |
| Silent HUD Banner (`SilentBanner`) | `src/components/SilentBanner.tsx`, `src/components/DeckifyOverlay.tsx` | `frontend/features/overlay/` | `flags.silent_banner` |
| 10-Foot TV Split-View (`TvSplitView`) | `src/components/TvSplitView.tsx` | `frontend/features/tv_view/` | `flags.tv_split_view` |

---

## Feature Landscape by Group (All 51 Pillars + GitHub Environment)

### Group A: Architecture, Contracts & State (Pillars 1–6)

#### Table Stakes (Group A)
| Pillar | Feature | Why Expected | Complexity | Notes |
|--------|---------|--------------|------------|-------|
| **Pillar 1** | **Domain Architecture & Monolith Decomposition** | 2,000–3,100+ LOC monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`) cause merge conflicts, regression cascades, and untestable coupling. | HIGH | Split into cohesive domain/feature packages (`<400` LOC per file); remove genuinely dead helpers/shims with zero feature loss. |
| **Pillar 2** | **End-to-End Type-Safe Python ↔ TS RPC Contracts** | Untyped `call_plugin_method` strings and duplicated `types.ts` interfaces drift silently on refactors. | MEDIUM | Single source of truth (Pydantic/dataclasses → JSON Schema → generated TS types + runtime boundary validation). |
| **Pillar 3** | **Explicit Playback State Machine (SSOT)** | Ad-hoc boolean flags (`isPlaying`, `isBuffering`, `isOffline`) desync between Spotify Web API, `librespot`, MPRIS, and optimistic UI. | HIGH | Deterministic FSM (`idle`, `connecting`, `buffering`, `playing`, `paused`, `reconnecting`, `offline`, `error`) with explicit transition guards. |
| **Pillar 4** | **Schema-Driven Settings & Versioned Migrations** | QAM/Modal sliders and `settings.json` keys currently duplicate defaults, bounds, and validation logic. | MEDIUM | Versioned schema (`v1 -> v2`) with min/max bounds, defaults, and deterministic migration runner. |
| **Pillar 5** | **Runtime Feature Flags & Subsystem Kill-Switches** | A Steam Client update breaking `cdp_bridge` or a PipeWire glitch in `spectrum` must not crash core playback. | LOW | Per-subsystem circuit-breaker kill-switches (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`) surfaced in Settings/Diagnostics. |
| **Pillar 6** | **Unified Local Storage, Caching & Eviction** | Scattered JSON files (`settings`, `stats`, `lyrics_offsets`, `backup`) and unbounded disk caches risk corruption and bloat. | MEDIUM | Unified persistence layer (SQLite for stats/cache/queue + atomic JSON for user-editable config) with LRU/TTL eviction. |

#### Differentiators (Group A)
| Pillar | Feature | Value Proposition | Complexity | Notes |
|--------|---------|-------------------|------------|-------|
| **Pillar 1** | **Declarative Feature-Module Registry** | New features (`scrobble`, `local_files`) register lifecycle hooks (`on_load`, `on_unload`, `on_game_start`) without editing `main.py` or `src/index.tsx`. | MEDIUM | Clean internal plugin-within-a-plugin pattern. |
| **Pillar 2** | **Runtime Contract Drift Detector in CI** | Fails PRs immediately if Python RPC signatures and generated TS client diverge. | LOW | Automated `codegen --check` step in CI. |
| **Pillar 4** | **Auto-Generated Settings Controls** | Settings UI renders bounds/labels/descriptions directly from the backend schema, eliminating UI/backend drift. | MEDIUM | Preserves custom UI widgets where needed (EQ sliders, chord picker). |

#### Anti-Features (Group A)
| Pillar | Feature | Why Requested | Why Problematic | Alternative |
|--------|---------|---------------|-----------------|-------------|
| **Pillar 1** | **Microservices / Multi-Process Plugin Split** | "Clean isolation per feature" | Spawning separate Python processes per feature exhausts Steam Deck RAM and complicates Decky `_unload`. | In-process modular packages with `asyncio` supervision. |
| **Pillar 2** | **gRPC / Protobuf Codegen** | "Industry standard RPC" | Decky Loader mandates `@decky/api` WebSocket/HTTP bridge; gRPC adds heavy C-extensions that clash with `LD_LIBRARY_PATH`. | JSON Schema + Pydantic/TS codegen over `@decky/api`. |
| **Pillar 6** | **Encrypting All Local Caches with Hardware Keyring** | "Maximum security" | SteamOS GamepadUI has no interactive keyring unlock prompt; breaks headless startup. | Encrypt/restrict only OAuth tokens (`0600`), keep caches plain with TTLs. |

---

### Group B: Resilience, Audio & SteamOS Runtime (Pillars 7–14)

#### Table Stakes (Group B)
| Pillar | Feature | Why Expected | Complexity | Notes |
|--------|---------|--------------|------------|-------|
| **Pillar 7** | **Structured Error Envelopes & Circuit Breakers** | Unhandled exceptions crash RPC calls; silent failures confuse users. | MEDIUM | Standard `{ success, data, error: { code, message, retryable } }` envelope; exponential backoff with jitter + circuit breakers for Spotify/LRCLIB/CDP. |
| **Pillar 8** | **Adaptive Polling & Spotify Rate-Limit Budget** | Background polling must never starve user skip/like/search actions or trigger HTTP 429 bans. | MEDIUM | Token-bucket + priority queue where user actions preempt polling and honor `Retry-After`. |
| **Pillar 9** | **IPC Backpressure, Debouncing & Request Cancellation** | Held D-pad/trigger inputs flood Python RPC with redundant volume/seek/tab calls. | LOW | Debounce/coalesce rapid inputs; cancel stale in-flight fetches via `AbortController`. |
| **Pillar 10** | **Structured Concurrency & Sleep/Wake Lifecycle** | Unmanaged `asyncio.create_task` leaks timers and leaves zombie `librespot`/`pactl` processes across Steam Deck sleep/wake or plugin reload. | HIGH | `asyncio.TaskGroup` / tracked task registry, deterministic `_unload` teardown, unified sleep/wake + Wi-Fi/BT state transitions. |
| **Pillar 11** | **Self-Healing Watchdogs** | Corrupt JSON, stale PID/lockfiles, or crashed `librespot` require manual plugin restarts today. | MEDIUM | Non-blocking startup & periodic health checks with bounded auto-recovery. |
| **Pillar 12** | **Native PipeWire/D-Bus Integration & UI Stream Isolation** | Repeated `pactl` subprocess spawning adds latency/CPU overhead; `steamwebhelper`/`Chromium` streams must never be muted. | HIGH | Minimize `pactl` spawns via long-lived `pactl subscribe` / native D-Bus/MPRIS async bindings in UID 1000 while enforcing UI-sound allowlist/deny-list. |
| **Pillar 13** | **Audio DSP, Latency, ReplayGain & Buffer Tuning** | Audio crackling on OLED/LCD Deck or inconsistent track loudness degrades listening experience. | MEDIUM | Tuned `librespot` flags, PipeWire quantum/buffer defaults, ReplayGain normalization, `equalizer.py` biquad stability, and crossfade parity. |
| **Pillar 14** | **Multi-Device Spotify Connect Handoff** | Switching playback to phone/desktop causes `librespot` and Deckify UI to fight over active state. | MEDIUM | Deterministic yield/reclaim protocol reconciling Connect active-device events with local engine state. |

#### Differentiators (Group B)
| Pillar | Feature | Value Proposition | Complexity | Notes |
|--------|---------|-------------------|------------|-------|
| **Pillar 8** | **Zero-Poll Event-First Mode** | Uses `librespot --onevent` (`<5ms` `AF_UNIX` push) + CDP WebSocket events to drop idle Web API polling near zero. | MEDIUM | Preserves battery and eliminates 429s during long sessions. |
| **Pillar 12** | **Zero-Glitch Dock/BT Hot-Swap** | Seamless transition between handheld speakers, USB-C DAC, HDMI TV, and Bluetooth LDAC/AAC without resetting `bit_perfect_clock`. | MEDIUM | Already partially shipped; harden with state-machine guards. |

#### Anti-Features (Group B)
| Pillar | Feature | Why Requested | Why Problematic | Alternative |
|--------|---------|---------------|-----------------|-------------|
| **Pillar 12** | **Restarting System `pipewire.service`** | "Apply EQ globally" | Kills game audio and Steam UI sounds mid-session. | Isolated per-app `pipewire -c` `filter-chain` (already used). |
| **Pillar 8** | **1-Second Web API Polling** | "Instant UI sync" | Triggers Spotify 429 rate-limit bans and drains handheld battery. | Event-driven `--onevent` push + 20s/3s adaptive fallback. |

---

### Group C: Security, Privacy & Governance (Pillars 15–18)

#### Table Stakes (Group C)
| Pillar | Feature | Why Expected | Complexity | Notes |
|--------|---------|--------------|------------|-------|
| **Pillar 15** | **OAuth/PKCE & SteamOS Least-Privilege Audit** | `plugin.json` currently declares `"flags": ["_root"]` despite running user-space PipeWire/D-Bus; subprocesses and cache paths need hardening. | MEDIUM | Audit against RFC 8252 & OWASP; drop `_root` if unnecessary (or document strict justification), enforce `0600` token perms, path-traversal guards on `~/.cache/deckify/images/`, and `shell=False` everywhere. |
| **Pillar 16** | **Automated SAST & Secret Scanning** | Prevents accidental `subprocess(shell=True)`, command injection, or leaked Spotify client secrets/tokens in PRs. | LOW | `bandit`, `semgrep`, and `gitleaks` in `.husky/pre-commit` and GitHub Actions CI. |
| **Pillar 17** | **Privacy-by-Design, Log Redaction & Factory Reset** | OAuth tokens or auth headers in `decky.logger` or diagnostics bundles are a severe privacy leak. | LOW | Automated CI log-redaction tests, explicit local data inventory + TTLs, and 1-click "Factory Reset / Clear All Local Data" in UI & `uninstall.sh`. |
| **Pillar 18** | **ADRs & Open-Source Governance Files** | Contributors lack context on SteamOS quirks (`LD_LIBRARY_PATH`, CSP proxy, `steamwebhelper` isolation) and vulnerability reporting. | LOW | `docs/adr/` for key architectural decisions + `CONTRIBUTING.md`, `SECURITY.md` (CVE disclosure), and issue/PR templates. |

#### Differentiators (Group C)
| Pillar | Feature | Value Proposition | Complexity | Notes |
|--------|---------|-------------------|------------|-------|
| **Pillar 17** | **Zero-Trust Redacted Diagnostics Exporter** | Users can attach logs to bug reports safely with guaranteed scrubbing of tokens, usernames, and local paths. | LOW | Built into Support/Diagnostics bundle (links to Pillar 30). |

#### Anti-Features (Group C)
| Pillar | Feature | Why Requested | Why Problematic | Alternative |
|--------|---------|---------------|-----------------|-------------|
| **Pillar 15** | **Hardcoded Shared OAuth Client Secret** | "Easier setup" | Violates RFC 8252 for native apps; any user can extract it from repo. | Pure PKCE flow without client secret (or user-provided Client ID). |

---

### Group D: UI/UX, Performance & Compatibility (Pillars 19–23)

#### Table Stakes (Group D)
| Pillar | Feature | Why Expected | Complexity | Notes |
|--------|---------|--------------|------------|-------|
| **Pillar 19** | **Controller Ergonomics, a11y & 10-Foot TV UI** | Broken D-pad focus (`flow-children="row"` instead of `"horizontal"`), missing focus restoration, or tiny text on 4K TVs ruins usability. | MEDIUM | Strict `@decky/ui` spatial nav, modal focus trap + deterministic `B`-button restoration, WCAG contrast, A/B/X/Y/LB/RB legends, 7" 1280x800 & 1080p/4K `TvSplitView` scaling. |
| **Pillar 20** | **CSS Loader Theme Compatibility & CDP Visual Regression** | Hardcoded hex colors and z-indexes clash with popular SteamOS CSS Loader themes. | MEDIUM | Adopt SteamOS semantic CSS variables (`--gpColor-*`, `--decky-*`); run automated CDP visual regression screenshots in `scripts/steam-cdp-verify.mjs`. |
| **Pillar 21** | **Performance Budgets & Rollup Bundle Splitting** | Monolithic `dist/index.js` slows QAM mount time and increases CEF memory pressure. | MEDIUM | Explicit budgets (bundle size, RAM, disk cache, idle CPU/battery); lazy-load heavy modal tabs (Lyrics, Stats, Settings, Equalizer). |
| **Pillar 22** | **Memory & GC Profiling (CEF + Python)** | Multi-hour gaming sessions suffer if React closures, detached HUD DOM nodes, or Python caches leak memory. | MEDIUM | Periodic heap/RSS profiling across 4h+ sessions; fix detached DOM listeners in `DeckifyOverlay` & `DeckifyExpandedModal`. |
| **Pillar 23** | **Typed i18n & Docs/Site Synchronization** | Non-English Steam Deck users see hardcoded English UI strings; `README_JP.md`/`README_ZH.md`/`site/index.html` drift from `README.md`. | MEDIUM | Lightweight typed i18n dictionary synced with SteamOS/Decky locale + CI check for missing keys and doc/site version parity. |

#### Differentiators (Group D)
| Pillar | Feature | Value Proposition | Complexity | Notes |
|--------|---------|-------------------|------------|-------|
| **Pillar 20** | **Theme-Aware Dynamic Album Accent** | Blends WCAG-clamped (`L >= 55%`) album art accents smoothly over SteamOS CSS variables without breaking CSS Loader themes. | LOW | Enhances existing `THEME-01` feature. |

#### Anti-Features (Group D)
| Pillar | Feature | Why Requested | Why Problematic | Alternative |
|--------|---------|---------------|-----------------|-------------|
| **Pillar 21** | **Heavy Runtime CSS-in-JS / Animation Libraries (e.g., Framer Motion)** | "Slick animations" | Bloats `dist/index.js` and drops Gamescope frame pacing on handheld APUs. | Native CSS transitions + `transform`/`opacity` GPU compositing. |

---

### Group E: Testing, DX, CI/CD & Release (Pillars 24–30)

#### Table Stakes (Group E)
| Pillar | Feature | Why Expected | Complexity | Notes |
|--------|---------|--------------|------------|-------|
| **Pillar 24** | **Modular Test Pyramid** | Coupled 2,000+ line test files (`src/index.test.tsx`, `DeckifyExpandedModal.test.tsx`) are slow and brittle. | HIGH | Split into unit (`tests/unit/`), Python↔TS contract (`tests/contract/`), mocked PipeWire/Spotify integration (`tests/integration/`), and modular CDP E2E (`scripts/cdp-tests/`). |
| **Pillar 25** | **Chaos, Fault-Injection & 24h Soak Testing** | Unit tests pass while real-world 429 bursts, Wi-Fi drops, corrupt JSON, and 24h sessions fail. | MEDIUM | Automated fault-injection suite + 24h Steam Machine soak test monitoring RSS, FDs, and child processes. |
| **Pillar 26** | **Property-Based Testing / Fuzzing for Parsers** | Hand-written parsers (`vdf_parser.py`, `romanize.py`, `cjk_tables.py`, LRC timestamps, CDP payloads) crash on malformed inputs. | MEDIUM | `hypothesis` (Python) + `fast-check` (TS) fuzzing in CI. |
| **Pillar 27** | **Offline VCR / Sanitized Fixture Replay** | Tests must run 100% offline in CI without live Spotify credentials or network access. | LOW | Sanitized recorded fixtures for Spotify Web API, LRCLIB, and Steam CDP. |
| **Pillar 28** | **SteamOS & Steam Client Compatibility Matrix** | Silent Steam Client Beta updates break `cdp_bridge.py` DOM/Registry selectors. | MEDIUM | Track SteamOS 3.5–3.7+, Decky API, Handheld vs. Steam Machine, and Steam Stable vs. Beta with selector canary checks. |
| **Pillar 29** | **Unified DX, Hermetic Builds & Custom Linting** | Fragmented tooling slows contributors; invalid `flow-children="row"` or missing i18n keys slip into commits. | MEDIUM | `pyproject.toml` (`ruff`, `mypy`/`pyright`, `pytest`), strict `tsconfig.json`, devcontainer/pinned lockfiles, watch+SSH hot-reload, custom ESLint rules for `flow-children` & i18n. |
| **Pillar 30** | **Decky Store Compliance, Supply-Chain Security & Diagnostics Bundle** | `plugin.json` / `package.json` mismatches, unverified `librespot` downloads, or lack of logs block Decky Store acceptance and support. | MEDIUM | Fix `package.json` version drift (`0.4.0` -> `0.2.0-beta`), checksum-verify `librespot`/`spotifyd` binaries, run `pnpm audit`/`pip-audit`, Conventional Commits + `CHANGELOG.md`, rotating structured logs with correlation IDs, and 1-click anonymized Diagnostics Bundle. |

#### Differentiators (Group E)
| Pillar | Feature | Value Proposition | Complexity | Notes |
|--------|---------|-------------------|------------|-------|
| **Pillar 30** | **One-Click Support Diagnostics Zip** | Cuts GitHub issue triage time by 80% by bundling redacted logs, PipeWire sink state, CDP status, and settings schema version. | LOW | Triggered directly from Settings tab. |

#### Anti-Features (Group E)
| Pillar | Feature | Why Requested | Why Problematic | Alternative |
|--------|---------|---------------|-----------------|-------------|
| **Pillar 24** | **Live Spotify Account Integration in GitHub CI** | "Real E2E in cloud CI" | Requires storing live Premium credentials in CI, flakes on 429s, and violates Spotify ToS. | Offline VCR fixtures in GitHub CI + local Steam Machine canary (`scripts/steam-machine-test.ps1`). |

---

### Group F: Data Integrity, Offline & Sync (Pillars 31–35)

#### Table Stakes (Group F)
| Pillar | Feature | Why Expected | Complexity | Notes |
|--------|---------|--------------|------------|-------|
| **Pillar 31** | **Offline Mutation Queue & Conflict Resolution** | Likes, playlist edits, and lyrics offset tweaks made in Travel Mode are lost if not queued. | MEDIUM | Persistent idempotent outbox replayed on reconnect with last-write-wins / server-merge conflict handling. |
| **Pillar 32** | **Deterministic Cache Warming & Prefetching** | Next-track cover art and lyrics stutter on slow handheld Wi-Fi if fetched only on track change. | LOW | Prefetch N+1 queue cover art (Base64) & LRCLIB lyrics bounded by battery/Eco state and rate-limit budget. |
| **Pillar 33** | **Atomic File I/O & Crash-Safe Persistence** | Sudden Steam Deck battery drain or hard reboot mid-write corrupts JSON settings/tokens/stats. | LOW | Enforce `write-to-temp + fsync + os.replace` across all critical persistence paths. |
| **Pillar 34** | **Backup/Restore Integrity & Cross-Device Portability** | Migrating between Steam Deck and Steam Machine fails silently on schema mismatch or partial files. | LOW | Schema-versioned, SHA-256 checksummed JSON backups with Replace & Merge validation. |
| **Pillar 35** | **Disk Space Quotas & SSD Wear-Leveling Discipline** | Unbounded image/lyrics caches and per-second stats/position disk writes degrade Steam Deck eMMC/NVMe. | LOW | Hard disk quotas (e.g., 250 MB images, 50 MB lyrics, 20 MB logs) + in-memory write coalescing (flush every 30–60s or on pause/unload). |

#### Differentiators (Group F)
| Pillar | Feature | Value Proposition | Complexity | Notes |
|--------|---------|-------------------|------------|-------|
| **Pillar 31** | **Seamless Travel-Mode Continuity** | Users toggle likes/offsets on a flight and see them sync transparently when landing. | MEDIUM | Pairs with existing `OfflineAPI` Travel Mode. |

#### Anti-Features (Group F)
| Pillar | Feature | Why Requested | Why Problematic | Alternative |
|--------|---------|---------------|-----------------|-------------|
| **Pillar 35** | **Flushing Playback Position to Disk Every Second** | "Exact resume after crash" | Causes 3,600+ unnecessary SSD writes/hour on handheld eMMC/NVMe. | Coalesce in RAM; flush on pause, track change, sleep, and `_unload`. |

---

### Group G: SteamOS, Hardware & Platform Depth (Pillars 36–40)

#### Table Stakes (Group G)
| Pillar | Feature | Why Expected | Complexity | Notes |
|--------|---------|--------------|------------|-------|
| **Pillar 36** | **Game Mode vs. Desktop Mode Parity & Detection** | Behavior differs between `gamescope-session`, KDE Desktop Mode, and headless Steam Machine. | MEDIUM | Deterministic runtime environment detector adapting overlay mounting, display scaling, and input listeners. |
| **Pillar 37** | **Controller Input Profiles & Chord Conflict Avoidance** | Global chords (`chords.ts`, `input_watch.py`) must never hijack SteamOS system shortcuts or other Decky plugins. | MEDIUM | Conflict-checked chord registry with user-remappable bindings and active-game passthrough safety. |
| **Pillar 38** | **Per-Game Profile & Soundtrack Automation Reliability** | Proton launcher transitions and Non-Steam shortcut AppID changes cause soundtrack/EQ flapping. | MEDIUM | Hardened `vdf_parser.py` + hysteresis/debounce guards on game launch/exit. |
| **Pillar 39** | **Dock, HDMI-CEC & Display Resolution Hot-Swap** | Docking to a 4K TV or undocking to 800p handheld causes layout flicker or clipped `TvSplitView`. | LOW | Media-query + viewport observer triggering instant, flicker-free layout transitions. |
| **Pillar 40** | **Headless / Zero-Audio-Sink Graceful Fallback** | Unplugging HDMI or losing Bluetooth mid-track can stall `librespot` or confuse the user. | LOW | Detect zero-sink state, auto-pause cleanly, and surface non-intrusive sink-lost status. |

#### Differentiators (Group G)
| Pillar | Feature | Value Proposition | Complexity | Notes |
|--------|---------|-------------------|------------|-------|
| **Pillar 39** | **Automatic 10-Foot TV Mode on Dock** | Zero manual toggling when moving from couch handheld to living-room TV. | LOW | Combines `dock.py` detection with `TvSplitView.tsx`. |

#### Anti-Features (Group G)
| Pillar | Feature | Why Requested | Why Problematic | Alternative |
|--------|---------|---------------|-----------------|-------------|
| **Pillar 37** | **Intercepting Global L2/R2 During Gameplay** | "Skip/seek anytime with triggers" | Breaks aiming/driving in every running game. | Keep triggers strictly modal-scoped; use safe chords for in-game control. |

---

### Group H: Frontend Engineering & UX Polish (Pillars 41–45)

#### Table Stakes (Group H)
| Pillar | Feature | Why Expected | Complexity | Notes |
|--------|---------|--------------|------------|-------|
| **Pillar 41** | **Virtualization & Infinite Scroll Performance** | Rendering 1,000+ liked songs in flat DOM lags Steam CEF below 30fps during D-pad scrolling. | MEDIUM | Windowed list virtualization compatible with `@decky/ui` spatial focus (`scrollIntoView` + focus index preservation). |
| **Pillar 42** | **Skeleton Loading, Optimistic UI & Zero-CLS** | Async Base64 cover loading and track likes cause jarring layout jumps if containers lack fixed dimensions. | LOW | Fixed aspect-ratio cover boxes, skeleton placeholders, and optimistic UI with clean RPC-failure rollback. |
| **Pillar 43** | **Error Boundary & Graceful Sub-Panel Isolation** | An uncaught React error in Lyrics or Stats should never crash the entire Decky QAM or Steam UI. | LOW | Per-panel React Error Boundaries around `DeckifyOverlay`, `TvSplitView`, each modal tab, and QAM sections with 1-click retry. |
| **Pillar 44** | **Keyboard / Mouse / Touch Fallback Parity** | Handheld touchscreen taps and Desktop Mode mouse/keyboard users must be able to operate every control. | LOW | Dual pointer + `onOKButton` handlers that never break GamepadUI spatial focus. |
| **Pillar 45** | **Notification & Toast Fatigue Prevention** | Transient Wi-Fi blips or rate-limit retries spam `toaster` mid-game. | LOW | Centralized `bannerBus.ts` priority queue + deduplication window + silent HUD preference. |

#### Differentiators (Group H)
| Pillar | Feature | Value Proposition | Complexity | Notes |
|--------|---------|-------------------|------------|-------|
| **Pillar 41** | **60fps Controller-First Virtualized Library** | Instant A-Z / L2-R2 jumping across massive Spotify libraries without CEF jank. | MEDIUM | Preserves existing L2/R2 ±15/A-Z fast-skip ergonomics. |

#### Anti-Features (Group H)
| Pillar | Feature | Why Requested | Why Problematic | Alternative |
|--------|---------|---------------|-----------------|-------------|
| **Pillar 41** | **Virtualization That Unmounts Focused DOM Nodes Mid-Hold** | "Maximum memory savings" | Destroys `@decky/ui` spatial focus cursor, trapping the user at the top of the list. | Overscan buffer + focus-preserving virtualizer. |

---

### Group I: Engineering Excellence, Verification, Operations & Future-Proof Structure (Pillars 46–51)

#### Table Stakes (Group I)
| Pillar | Feature | Why Expected | Complexity | Notes |
|--------|---------|--------------|------------|-------|
| **Pillar 46** | **Mutation Testing & Branch-Coverage Gates** | High line coverage alone can hide weak assertions in critical logic. | MEDIUM | Apply `mutmut` (Python) and Stryker (TS) to FSM, OAuth, rate limiter, and parsers. |
| **Pillar 47** | **Performance Regression Benchmarks in CI** | Silent regressions in `_main` startup, RPC latency, Base64 proxy throughput, or bundle parse time go unnoticed. | LOW | Automated CI benchmark thresholds with PR comparison comments. |
| **Pillar 48** | **Dependency License & Attribution Automation** | GPL-3.0 compliance + Decky Store rules require accurate attribution for npm, PyPI, and `librespot`/`spotifyd` binaries. | LOW | Automated `THIRD_PARTY_LICENSES` / `NOTICE` generation and CI verification. |
| **Pillar 49** | **Structured Migration & Deprecation Policy** | Ad-hoc renames of settings keys, RPCs, or deploy flags break existing users and scripts. | LOW | Formal deprecation lifecycle (warnings, grace periods, migration helpers) documented in `docs/`. |
| **Pillar 50** | **Automated Smoke-Test & Canary Verification on Live Target** | Releases without live SteamOS verification risk shipping broken CEF/PipeWire integrations. | MEDIUM | Deterministic pass/fail exit codes + log/screenshot artifacts from `scripts/steam-machine-test.ps1`/`.sh` + `scripts/steam-cdp-verify.mjs` before tagging. |
| **Pillar 51** | **Modern, Future-Proof Directory & Extensible Module Layout** | Flat 26-file `py_modules/` and mixed `src/` hinder onboarding and cause cross-cutting edits for every new feature. | HIGH | Reorganize into `backend/{core,domains,integrations,features}/`, `frontend/{app,features,shared}/`, `contracts/`, `tests/{unit,contract,integration,e2e}/`, `docs/adr/` while keeping root `main.py`, `plugin.json`, `dist/index.js` Decky entry points intact. |

#### Differentiators (Group I)
| Pillar | Feature | Value Proposition | Complexity | Notes |
|--------|---------|-------------------|------------|-------|
| **Pillar 51** | **Plug-and-Play Feature Folders** | Future features (`SCROBBLE-01`, `LOCAL-01`, `VOICE-01`) drop into `backend/features/<name>/` + `frontend/features/<name>/` with zero core edits. | MEDIUM | Directly enables post-Beta backlog velocity. |

#### Anti-Features (Group I)
| Pillar | Feature | Why Requested | Why Problematic | Alternative |
|--------|---------|---------------|-----------------|-------------|
| **Pillar 46** | **Running Mutation Testing on All 70K LOC on Every Commit** | "100% mutation score everywhere" | Takes hours in CI and blocks developer velocity. | Scope `mutmut`/Stryker to critical core modules on nightly/release or changed-file runs. |

---

### Group J: Full GitHub Environment & Community Setup

Currently `.github/` contains only `workflows/{ci.yml, deploy-pages.yml, release.yml}`. A Beta-ready open-source repository requires:

#### Table Stakes (GitHub Environment)
| Item | Why Expected | Complexity | Notes |
|------|--------------|------------|-------|
| **Community Health Files** (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`) | Required for GitHub Community Profile 100% score and safe CVE reporting. | LOW | `SECURITY.md` enables GitHub Private Vulnerability Reporting; links to Pillar 18. |
| **Issue & PR Templates** (`.github/ISSUE_TEMPLATE/{bug_report.yml, feature_request.yml, config.yml}`, `.github/PULL_REQUEST_TEMPLATE.md`) | Forces structured bug reports (SteamOS version, Decky version, attached Diagnostics Bundle) and PR checklists (tests, zero-feature-loss, `flow-children` check). | LOW | YAML Issue Forms with dropdowns for Handheld vs. Steam Machine. |
| **`.github/dependabot.yml` & Secret/Code Scanning** | Automates npm, pip, and GitHub Actions security updates + `gitleaks` / CodeQL / `bandit` SARIF uploads to GitHub Security tab. | LOW | Links to Pillar 16 & Pillar 30. |
| **Branch Protection / Rulesets (`main`)** | Prevents accidental force-pushes or unreviewed commits bypassing CI gates. | LOW | Require passing `ci.yml` status checks and linear/conventional history. |
| **Release & Changelog Automation** (`.github/release.yml`, Release Please / Conventional Commits) | Auto-generates categorized release notes and Decky-installable `.zip` artifacts with SHA-256 checksums. | LOW | Aligns `plugin.json`, `package.json`, and git tags (`v0.2.0-beta`). |

#### Differentiators (GitHub Environment)
| Item | Value Proposition | Complexity | Notes |
|------|-------------------|------------|-------|
| **`.github/CODEOWNERS` & Auto-Labeler** | Automatically routes PRs touching `backend/integrations/mpris/` or `frontend/` and labels `security`, `steamos`, `ui`. | LOW | Scales contributor triage. |
| **GitHub Discussions + Roadmap Project Board** | Separates Q&A/feature ideas from actionable bug issues. | LOW | Referenced in `ISSUE_TEMPLATE/config.yml` & `SUPPORT.md`. |

#### Anti-Features (GitHub Environment)
| Item | Why Requested | Why Problematic | Alternative |
|------|---------------|-----------------|-------------|
| **Auto-Merging Major Dependabot PRs** | "Always latest" | Major `@decky/ui` or `rollup` bumps can silently break Steam CEF bundling. | Group patch/minor updates; require CI + human review for majors. |

---

## Complete 51-Pillar Mapping Verification Matrix

Every pillar from `.planning/notes/industry-standards-modernization.md` is accounted for 1:1 below:

| # | Pillar Name | Group | Classification | Priority | Zero-Feature-Loss / Invariant Note |
|---|-------------|-------|----------------|----------|------------------------------------|
| 1 | Domain Architecture, Modularization & Dead-Code Cleanup | A | Table Stakes | P1 | Splits 7 monoliths; preserves all 18+ features |
| 2 | End-to-End Type Safety & Python ↔ TS RPC Contracts | A | Table Stakes | P1 | Single schema source over `@decky/api` |
| 3 | Playback State Machine (Single Source of Truth) | A | Table Stakes | P1 | Deterministic FSM across API/librespot/MPRIS/UI |
| 4 | Schema-Driven Settings UI & Versioned Migrations | A | Table Stakes | P1 | `v1 -> v2` migration; preserves all settings |
| 5 | Feature Flags & Subsystem Kill-Switches | A | Table Stakes | P1 | Isolates optional subsystems cleanly |
| 6 | Unified Local Storage, Caching & Eviction | A | Table Stakes | P1 | Preserves CSP Base64 image & `.lrc` caches |
| 7 | Error Handling, Resilience & Circuit Breakers | B | Table Stakes | P1 | Structured error envelopes; never crash loop |
| 8 | Adaptive Polling & Spotify Rate-Limit Budget | B | Table Stakes | P1 | Enforces Spotify rate-limit discipline |
| 9 | IPC Backpressure, Debouncing & Request Cancellation | B | Table Stakes | P1 | Coalesces rapid D-pad/trigger RPCs |
| 10 | Sleep/Wake, Concurrency & Graceful Lifecycle | B | Table Stakes | P1 | `TaskGroup` + zero zombie processes |
| 11 | Self-Healing Watchdogs | B | Table Stakes | P2 | Auto-recovers corrupt files & crashed `librespot` |
| 12 | Native Audio & System Integration (PipeWire/D-Bus/MPRIS) | B | Table Stakes | P1 | Preserves `steamwebhelper`/`Chromium` isolation |
| 13 | Audio DSP, Latency, ReplayGain & Buffer Tuning | B | Table Stakes | P2 | Preserves 10-band EQ & crossfade |
| 14 | Multi-Device Spotify Connect Handoff | B | Table Stakes | P2 | Clean yield/reclaim on external takeovers |
| 15 | Security, OAuth/PKCE Lifecycle & SteamOS Permissions | C | Table Stakes | P1 | Audit `_root` flag; UID 1000 & `LD_LIBRARY_PATH` |
| 16 | SAST & Secret Scanning | C | Table Stakes | P1 | `bandit`, `semgrep`, `gitleaks` in CI & Husky |
| 17 | Privacy-by-Design, Log Redaction & Local Data Governance | C | Table Stakes | P1 | Token-free logs + 1-click Factory Reset |
| 18 | Architecture Decision Records (ADRs) & Open-Source Governance | C | Table Stakes | P1 | `docs/adr/` + GitHub governance files |
| 19 | UI/UX, 10-Foot TV UI, a11y & Controller Ergonomics | D | Table Stakes | P1 | Enforces `flow-children="horizontal"` & TV scaling |
| 20 | CSS Loader / Theme Compatibility & Visual Regression via CDP | D | Table Stakes | P2 | SteamOS CSS vars + CDP screenshots |
| 21 | Steam Deck Performance, Bundle Splitting & Resource Footprint | D | Table Stakes | P2 | Rollup lazy tabs + RAM/CPU/bundle budgets |
| 22 | Memory & GC Profiling (Embedded CEF + Python) | D | Table Stakes | P2 | Eliminates React closure & detached DOM leaks |
| 23 | Internationalization (i18n) & Documentation/Site Sync | D | Table Stakes | P2 | Typed i18n + README/site sync |
| 24 | Modular Test Pyramid (Unit, Contract, Integration, CDP E2E) | E | Table Stakes | P1 | Breaks up test monoliths (`src/index.test.tsx`, etc.) |
| 25 | Chaos, Fault-Injection & 24h Soak Testing | E | Table Stakes | P2 | 429 bursts, Wi-Fi drops, 24h Steam Machine soak |
| 26 | Property-Based Testing / Fuzzing for Parsers | E | Table Stakes | P2 | `hypothesis` + `fast-check` on VDF/LRC/CJK |
| 27 | Offline VCR / Sanitized Fixture Replay | E | Table Stakes | P1 | 100% offline deterministic CI suite |
| 28 | SteamOS & Steam Client Stable/Beta Compatibility Matrix | E | Table Stakes | P2 | Guards `cdp_bridge` against Steam Beta updates |
| 29 | Unified DX, Hermetic Builds, Fast Inner-Dev Loop & Custom Linting | E | Table Stakes | P1 | `pyproject.toml` + custom `flow-children`/i18n lint |
| 30 | Decky Store Compliance, Supply-Chain, Diagnostics & Release | E | Table Stakes | P1 | Checksums, `plugin.json` alignment, Support Zip |
| 31 | Offline Mutation Queue & Conflict Resolution | F | Table Stakes | P2 | Idempotent replay after Travel Mode |
| 32 | Deterministic Cache Warming & Prefetching | F | Table Stakes | P2 | Battery/rate-limit-safe N+1 cover & lyrics prefetch |
| 33 | Atomic File I/O & Crash-Safe Persistence | F | Table Stakes | P1 | `temp + fsync + os.replace` everywhere |
| 34 | Backup/Restore Integrity & Cross-Device Portability | F | Table Stakes | P2 | Versioned, SHA-256 checksummed `backup.py` |
| 35 | Disk Space Quotas & SSD Wear-Leveling Discipline | F | Table Stakes | P2 | Hard cache caps + RAM write coalescing |
| 36 | SteamOS Game Mode vs. Desktop Mode Parity & Detection | G | Table Stakes | P2 | Adapts `gamescope-session` vs. Desktop Mode |
| 37 | Controller Input Profiles, Steam Input & Chord Conflict Avoidance | G | Table Stakes | P2 | Safe `chords.ts` / `input_watch.py` registry |
| 38 | Per-Game Profile & Soundtrack Automation Reliability | G | Table Stakes | P2 | Hardens `soundtrack.py` & `vdf_parser.py` |
| 39 | Dock, HDMI-CEC & Display Resolution Hot-Swap | G | Table Stakes | P2 | Flicker-free `TvSplitView` transitions |
| 40 | Headless / Zero-Audio-Sink Graceful Fallback | G | Table Stakes | P2 | Clean auto-pause & UX when sink disappears |
| 41 | Virtualization & Infinite Scroll Performance | H | Table Stakes | P2 | 60fps focus-safe virtualized 1,000+ track lists |
| 42 | Skeleton Loading, Optimistic UI & Zero-Layout-Shift (CLS) | H | Table Stakes | P2 | Fixed aspect-ratio covers + optimistic rollback |
| 43 | Error Boundary & Graceful Sub-Panel Isolation | H | Table Stakes | P1 | Isolates HUD, QAM, TV view, and modal tabs |
| 44 | Keyboard / Mouse / Touch Fallback Parity | H | Table Stakes | P2 | Touchscreen & Desktop parity without focus loss |
| 45 | Notification & Toast Fatigue Prevention | H | Table Stakes | P2 | Deduplicated `bannerBus.ts` + silent HUD option |
| 46 | Mutation Testing & Branch-Coverage Gates | I | Differentiator | P3 | `mutmut` + Stryker on critical core logic |
| 47 | Performance Regression Benchmarks in CI | I | Table Stakes | P2 | Startup, RPC latency, proxy throughput, bundle size |
| 48 | Dependency License & Attribution Automation | I | Table Stakes | P1 | Automated `THIRD_PARTY_LICENSES` / `NOTICE` |
| 49 | Structured Migration & Deprecation Policy | I | Table Stakes | P2 | Formal deprecation & settings migration rules |
| 50 | Automated Smoke-Test & Canary Verification on Live Target | I | Table Stakes | P1 | Deterministic `steam-machine-test` + `steam-cdp-verify` |
| 51 | Modern, Future-Proof Directory & Extensible Module Layout | I | Table Stakes | P1 | Clean `backend/` + `frontend/` + `contracts/` + `tests/` |
| GH | Full GitHub Environment & Community Setup | J | Table Stakes | P1 | Community health files, templates, Dependabot, rulesets |

---

## Feature Dependencies

```
[Pillar 51: Target Directory Layout]
    └──enables──> [Pillar 1: Monolith Decomposition & Feature Registry]
                      ├──requires──> [Pillar 2: Python↔TS RPC Contracts]
                      │                  ├──enables──> [Pillar 4: Schema-Driven Settings]
                      │                  └──enables──> [Pillar 24: Contract & Unit Test Pyramid]
                      ├──requires──> [Pillar 3: Playback State Machine (SSOT)]
                      │                  └──enables──> [Pillar 10: Sleep/Wake TaskGroup Lifecycle]
                      │                  └──enables──> [Pillar 14: Connect Handoff]
                      └──requires──> [Pillar 5: Feature Flags & Kill-Switches]
                                         └──protects──> [cdp_bridge, spectrum, eco, soundtrack, mpris, equalizer]

[Pillar 6: Unified Storage & Pillar 33: Atomic File I/O]
    ├──enables──> [Pillar 31: Offline Mutation Queue]
    ├──enables──> [Pillar 34: Checksummed Backup/Restore]
    └──enables──> [Pillar 35: Disk Quotas & Wear-Leveling]

[Pillar 15/16/17: Security, SAST & Log Redaction] + [Pillar 30: Decky Store & Diagnostics] + [Group J: GitHub Setup]
    └──gates──> [v0.2-beta Public Release]
```

### Dependency Notes
- **Pillar 51 & Pillar 1 before everything else:** Reorganizing the directory layout and decomposing the 7 monoliths must happen first so all subsequent state-machine, contract, and test refactors land in their permanent homes.
- **Pillar 2 (Contracts) & Pillar 3 (FSM) unlock Group B & Group E:** Once RPC schemas and the Playback State Machine are explicit, resilience wrappers (Pillar 7), rate-limit budgets (Pillar 8), and contract tests (Pillar 24) become straightforward to implement.
- **Pillar 15 (`_root` audit) & Pillar 30 (`plugin.json` / `package.json` sync) gate Beta release:** Decky Store compliance and GitHub security hygiene cannot be deferred past `v0.2-beta`.

---

## MVP / Beta Readiness Definition (`v0.2-beta`)

### Launch With (`v0.2-beta` — P1 Must-Haves)
- [ ] **Directory & Monolith Decomposition (Pillars 1, 51)** — All 7 monoliths split cleanly with **zero feature loss** and intact Decky root entry points.
- [ ] **Contracts, FSM, Settings Schema & Kill-Switches (Pillars 2, 3, 4, 5)** — End-to-end typed RPCs, deterministic playback FSM, versioned settings migrations, and subsystem kill-switches.
- [ ] **Unified Atomic Storage & Error/Lifecycle Resilience (Pillars 6, 7, 8, 9, 10, 12, 33)** — Atomic file I/O, structured error envelopes, rate-limit priority queue, `TaskGroup` sleep/wake lifecycle, and PipeWire `steamwebhelper` isolation.
- [ ] **Security, SAST, Privacy, ADRs & GitHub Environment (Pillars 15, 16, 17, 18, 48, Group J)** — `_root` flag audit, `bandit`/`semgrep`/`gitleaks`, log redaction + Factory Reset, `THIRD_PARTY_LICENSES`, ADRs, and full `.github/` community health files, templates, and Dependabot.
- [ ] **Core Testing, DX, Store Compliance & Live Canary (Pillars 19, 24, 27, 29, 30, 43, 50)** — Modular unit/contract/VCR/CDP test pyramid, `pyproject.toml`, React Error Boundaries, Decky Store compliance, Diagnostics Bundle, and live Steam Machine canary pass.

### Add After Beta Validation (`v0.3-rc` — P2 Hardening & Polish)
- [ ] **Audio DSP, Connect Handoff & Watchdogs (Pillars 11, 13, 14)** — Self-healing watchdogs, ReplayGain/buffer tuning, external Connect handoff refinement.
- [ ] **UI Polish, Virtualization, CSS Loader, Bundle Splitting & i18n (Pillars 20, 21, 22, 23, 41, 42, 44, 45)** — 60fps virtualized lists, lazy-loaded tabs, CEF memory profiling, semantic CSS vars, typed i18n, touch/mouse parity.
- [ ] **Offline Queue, Prefetching, Quotas & SteamOS Platform Depth (Pillars 31, 32, 34, 35, 36, 37, 38, 39, 40)** — Offline mutation outbox, N+1 prefetch, SSD wear-leveling, Game/Desktop parity, chord conflict checks, zero-sink fallback.
- [ ] **Advanced Verification (Pillars 25, 26, 28, 47, 49)** — 24h soak & chaos tests, `hypothesis`/`fast-check` fuzzing, Steam Beta selector matrix, CI perf benchmarks, deprecation policy.

### Future Consideration (`v1.0+` — P3)
- [ ] **Mutation Testing Gates (Pillar 46)** — `mutmut` and Stryker integrated on core state machine/parsers.
- [ ] **Deferred Backlog Features** — `SCROBBLE-01` (Last.fm/ListenBrainz), `LOCAL-01` (Local FLAC/MP3), `VOICE-01`, `MULTI-01` (now trivial to drop into `backend/features/` + `frontend/features/` thanks to Pillar 51).

---

## Feature Prioritization Matrix

| Group / Scope | User Value | Implementation Cost | Priority |
|---------------|------------|---------------------|----------|
| Group A (Architecture, Contracts, FSM, Kill-Switches, Storage) | HIGH | HIGH | P1 |
| Group B (Resilience, Rate-Limit, Concurrency, PipeWire Isolation) | HIGH | HIGH | P1 |
| Group C (Security, SAST, Privacy, ADRs) + Group J (GitHub Setup) | HIGH | LOW–MEDIUM | P1 |
| Group E Core (Modular Test Pyramid, VCR, DX, Store Compliance, Canary) | HIGH | MEDIUM–HIGH | P1 |
| Group D Core (Spatial Nav, 10-Foot TV) + Group H Pillar 43 (Error Boundaries) | HIGH | LOW–MEDIUM | P1 |
| Group D Polish (CSS Loader, Bundle Split, GC, i18n) + Group H (Virtualization, CLS, Toast) | MEDIUM–HIGH | MEDIUM | P2 |
| Group F (Offline Queue, Prefetch, Checksummed Backup, Quotas) | MEDIUM | MEDIUM | P2 |
| Group G (Mode Parity, Chords, Soundtrack Hardening, Hot-Swap, Zero-Sink) | MEDIUM | MEDIUM | P2 |
| Group E/I Advanced (Chaos/Soak, Fuzzing, Perf CI, Deprecation Policy) | MEDIUM | MEDIUM | P2 |
| Group I Pillar 46 (Mutation Testing Gates) | LOW–MEDIUM | MEDIUM | P3 |

---

## Competitor & Ecosystem Feature Analysis

| Capability | Official Spotify Client | CLI Clients (`ncspot` / `spotify-tui`) | Top Decky Plugins (CSS Loader, Audio Loader) | Deckify (`v0.2-beta` Target) |
|------------|-------------------------|----------------------------------------|----------------------------------------------|------------------------------|
| Controller Spatial Navigation & QAM | Poor (mouse/desktop-first) | Keyboard-only | Native `@decky/ui` | Native `@decky/ui` + QAM pills + L2/R2 + `TvSplitView` |
| PipeWire Per-App EQ & Ducking | None | None | Global/UI sounds only | Isolated `pipewire -c` 10-band EQ + VAD ducking + `steamwebhelper` protection |
| Game-Aware Automation | None | None | Per-game profiles (some) | Per-game Soundtracks + EQ + Volume + Eco Mode |
| Steam CEF CSP & Offline Resilience | Native Electron | N/A | Local assets | Base64 image proxy + `.lrc` cache + `OfflineAPI` + mutation outbox |
| Open-Source Governance & CI | Closed source | Standard OSS CI | Decky Store compliant (`plugin.json`, no `_root` unless required) | Full GitHub health files, SAST, contract tests, Decky Store compliance, Diagnostics Zip |

---

## Sources

- Internal specifications: `.planning/PROJECT.md`, `.planning/notes/industry-standards-modernization.md`, `.planning/research/questions.md`
- Repository state: `plugin.json`, `package.json`, `.github/workflows/{ci.yml, deploy-pages.yml, release.yml}`
- Decky Loader Plugin Store submission & validation standards (`deckbrew.xyz` / SteamDeckHomebrew plugin database)
- GitHub Community Health Files & Dependabot documentation (`docs.github.com`)
- OAuth 2.0 for Native Apps (RFC 8252) & OWASP Desktop/Embedded Security Guidelines

---
*Feature research for: Deckify Industry Standards Modernization & Beta Readiness (`v0.2-beta`)*
*Researched: 2026-12-03*
