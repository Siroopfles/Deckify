# Requirements: Deckify (`v0.2-beta` Industry Standards Modernization & Beta Readiness)

**Defined:** 2026-12-03
**Core Value:** Rock-solid Spotify playback and responsive, reliable controller navigation on Steam Deck and Steam Machine without UI lag, broken images, or desynchronized playback states.
**Baseline Rule:** **Zero Feature Loss** â€” All existing user-facing capabilities (`eco`, `soundtrack`, `romanize`/`cjk_tables`, `spectrum`, `equalizer`, `dock`, `cdp_bridge`, `mpris`, `lyrics_offsets`, `backup`, `stats`, `chords`, `SilentBanner`, `TvSplitView`, playback, library, podcasts, radio, offline/travel, jam) MUST be preserved.

## v0.2-beta Requirements

Requirements for `v0.2-beta` across all **51 pillars** (Groups Aâ€“I) and **Group J (GitHub Environment)**. Each maps 1:1 to a roadmap phase.

### Group A: Architecture, Contracts & State (Pillars 1â€“6)

- [x] **ARCH-01**: *(Pillar 51)* Repository uses a clean, extensible domain layout (`py_modules/{contracts,core,domains,integrations,features}/`, `src/{contracts,core,app,features,shared}/`, `contracts/`, `tests/{unit,contract,integration,e2e}/`, `docs/adr/`) keeping Decky root entrypoints (`main.py`, `plugin.json`, `dist/index.js`, `bin/librespot`) intact and free of `bin/py_modules/`.
- [x] **ARCH-02**: *(Pillar 1)* All 7 monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`) are decomposed into domain packages using `AppContext` DI (eliminating `common._MAIN_MODULE` and wildcard imports) with verified dead-code removal and 100% feature parity.
- [x] **ARCH-03**: *(Pillar 5)* All optional/volatile subsystems (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`, `input_chords`, `sleep_timer`) register via `FeatureRegistry` with runtime kill-switches so any subsystem can be disabled without degrading core playback.
- [x] **CONTRACT-01**: *(Pillar 2)* Python stdlib `dataclasses` in `py_modules/contracts/` serve as the single source of truth, generating `contracts/*.schema.json`, TypeScript types (`src/contracts/rpc.ts`), Valibot runtime validators, and a unified `src/core/rpcClient.ts` replacing scattered `callable()` bindings.
- [x] **STATE-01**: *(Pillar 3)* An explicit finite `PlaybackStateMachine` (`idle`, `connecting`, `buffering`, `playing`, `paused`, `reconnecting`, `offline`, `error`) reconciles `librespot --onevent`, CDP, Spotify Web API, and optimistic UI updates deterministically via monotonic sequence numbers and source priority.
- [x] **SETTINGS-01**: *(Pillar 4)* A versioned settings schema (`v1 -> v2`) defines types, bounds, defaults, and descriptions driving both backend sanitization and QAM/Modal UI controls without drift.
- [x] **STORAGE-01**: *(Pillar 6)* Scattered JSON state and file caches consolidate into SQLite WAL (`deckify.db`) for stats/offsets/queue/cache metadata plus atomic JSON for `settings.json` and `tokens.json`, with bounded LRU/TTL eviction and corruption recovery.

### Group B: Resilience, Audio & SteamOS Runtime (Pillars 7â€“14)

- [x] **RESIL-01**: *(Pillar 7)* All RPC endpoints return uniform `{ ok, data, error: { code, message, retryable } }` envelopes without crashing the Decky event loop, backed by exponential backoff with jitter and circuit breakers for Spotify Web API, LRCLIB, and Steam CDP.
- [x] **RESIL-02**: *(Pillar 8)* A token-bucket priority-queue scheduler ensures user-initiated actions preempt background polling, honors `Retry-After` headers, and maximizes `librespot --onevent` push updates to prevent HTTP 429 bans.
- [x] **RESIL-03**: *(Pillar 9)* Frontend D-pad/trigger bursts (seeking, volume stepping, rapid tab/scroll navigation) are debounced, coalesced, and cancelled cleanly via `AbortController`.
- [x] **RESIL-04**: *(Pillar 10)* `asyncio.TaskGroup` / tracked task supervision guarantees deterministic `_unload` teardown and clean `sleep`/`wake`, Wi-Fi, and Bluetooth transitions with zero zombie `librespot`/`pactl` processes or leaked timers.
- [x] **RESIL-05**: *(Pillar 11)* Non-blocking startup and periodic watchdogs auto-recover from corrupt config/cache files, stale lockfiles, and crashed `librespot` daemons with bounded backoff.
- [x] **AUDIO-01**: *(Pillar 12)* Native PipeWire/PulseAudio (`pulsectl` ABI spike or persistent `pactl subscribe` / `pw-mon`) and UID 1000 D-Bus/MPRIS integration handle Dock/HDMI/BT/USB hot-plug switching deterministically while strictly deny-listing `steamwebhelper` and `Chromium` streams.
- [x] **AUDIO-02**: *(Pillar 13)* `librespot` flags, PipeWire quantum/buffer settings, ReplayGain normalization, 10-band EQ (`equalizer.py`), and crossfade behavior are benchmarked and tuned for latency, fidelity, and battery efficiency.
- [x] **AUDIO-03**: *(Pillar 14)* Multi-device Spotify Connect handoff yields or reclaims active playback cleanly when external devices (phone, desktop, smart speaker) take over without split-brain state fights.

### Group C: Security, Privacy & Governance (Pillars 15â€“18)

- [x] **SEC-01**: *(Pillar 15)* OAuth/PKCE, token storage (`0600` perms), `_root` flag least-privilege audit, `core/process.py` subprocess calls, `~/.cache/deckify/images/` path-traversal guards, and `127.0.0.1`/`AF_UNIX` binds comply with RFC 8252 and OWASP desktop guidelines.
- [x] **SEC-02**: *(Pillar 16)* Automated SAST (`bandit`, `semgrep`) and secret scanning (`gitleaks`) run in Husky pre-commit hooks and GitHub CI to block `shell=True`, injection vectors, and leaked credentials.
- [x] **PRIV-01**: *(Pillar 17)* Local user data inventory, automated CI log-redaction tests (ensuring tokens/auth headers never log), cache TTLs, and a 1-click "Factory Reset / Clear All Local Data" action (UI + `uninstall.sh`) are enforced.
- [x] **GOV-01**: *(Pillar 18)* Architecture Decision Records (`docs/adr/` covering Base64 CSP proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` isolation, CDP bridge, and `__name__ == "_"`) are documented alongside open-source governance docs.

### Group D: UI/UX, Performance & Compatibility (Pillars 19â€“23)

- [x] **UI-01**: *(Pillar 19)* `@decky/ui` spatial navigation (`flow-children="horizontal"`), modal focus trapping/restoration, consistent A/B/X/Y/LB/RB legends, WCAG contrast, and 7" handheld (`1280x800`) vs. 1080p/4K TV (`TvSplitView`) scaling are standardized.
- [x] **UI-02**: *(Pillar 20)* Hardcoded colors/z-indexes are replaced with SteamOS semantic CSS variables for CSS Loader theme compatibility, verified by automated CDP visual regression screenshots.
- [x] **PERF-01**: *(Pillar 21)* Explicit budgets for single-bundle `dist/index.js` size, RAM, disk cache, and CPU/battery footprint are enforced with deferred tab mounting and React 19 re-render optimization.
- [x] **PERF-02**: *(Pillar 22)* React closure leaks, detached DOM nodes (`DeckifyOverlay`, `DeckifyExpandedModal`), and unbounded Python caches are profiled and eliminated across multi-hour sessions.
- [x] **I18N-01**: *(Pillar 23)* A lightweight typed `useTranslation()` i18n framework respects SteamOS/Decky locale, with automated CI checks keeping `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` synchronized.

### Group E: Testing, DX, CI/CD & Release (Pillars 24â€“30)

- [x] **TEST-01**: *(Pillar 24)* Coupled test monoliths (`src/index.test.tsx`, `DeckifyExpandedModal.test.tsx`) are refactored into a modular pyramid (`tests/{unit,contract,integration,e2e}/` + `scripts/cdp-tests/`) without losing existing assertions.
- [x] **TEST-02**: *(Pillar 25)* Automated fault-injection chaos tests (429 bursts, Wi-Fi drops, corrupt JSON/VDF/cache, rapid sleep/wake) and a 24-hour Steam Machine memory/handle soak test verify long-session stability.
- [x] **TEST-03**: *(Pillar 26)* Property-based fuzzing (`hypothesis` for Python, `fast-check` for TypeScript) covers `vdf_parser.py`, `romanize.py`, `cjk_tables.py`, LRC parsers, and untrusted API/CDP payloads.
- [x] **TEST-04**: *(Pillar 27)* Sanitized offline VCR fixtures for Spotify Web API, LRCLIB, and Steam CDP allow 100% deterministic offline test execution in seconds.
- [x] **COMPAT-01**: *(Pillar 28)* An explicit compatibility matrix covers SteamOS 3.5â€“3.7+, Decky Loader API, Handheld vs. Steam Machine, and Steam Client Stable vs. Beta CDP selectors.
- [x] **DX-01**: *(Pillar 29)* `pyproject.toml` (`ruff`, `mypy`, `pytest`, coverage) aligns with strict `tsconfig.json`, `eslint.config.js`, custom TSX lint rules (missing i18n keys, `flow-children="row"`, raw `<img>`), and fast watch+SSH hot-reload.
- [x] **REL-01**: *(Pillar 30)* Full Decky Plugin Store compliance (`plugin.json` / `package.json` version sync, idempotent `install.sh`/`uninstall.sh`, SHA-256 `librespot` checksums), `pnpm audit`/`pip-audit`, structured rotating logs with correlation IDs, and a 1-click anonymized Diagnostics Zip export are implemented.

### Group F: Data Integrity, Offline & Sync (Pillars 31â€“35)

- [x] **DATA-01**: *(Pillar 31)* User mutations made offline or in Travel Mode (likes, playlist edits, lyrics offsets) queue in SQLite and replay idempotently with deterministic conflict resolution on reconnect.
- [x] **DATA-02**: *(Pillar 32)* Next-in-queue Base64 cover art and LRCLIB lyrics prefetch deterministically in a battery-aware, rate-limit-safe manner.
- [x] **DATA-03**: *(Pillar 33)* All critical local persistence (`tokens`, `settings`, `backups`, `stats`, `offsets`, SQLite WAL) enforces `write-to-temp + fsync + os.replace` crash-safe atomic I/O.
- [x] **DATA-04**: *(Pillar 34)* `backup.py` exports/imports include schema versioning and SHA-256 checksums for reliable Steam Deck â†” Steam Machine portability.
- [x] **DATA-05**: *(Pillar 35)* Explicit disk-usage quotas and in-memory write coalescing protect Steam Deck eMMC/NVMe SSD longevity.

### Group G: SteamOS, Hardware & Platform Depth (Pillars 36â€“40)

- [x] **PLAT-01**: *(Pillar 36)* Deckify reliably detects and adapts to GamepadUI (`gamescope-session`), Desktop Mode, and headless Steam Machine environments.
- [x] **PLAT-02**: *(Pillar 37)* Global controller chords (`chords.ts`, `input_watch.py`) validate against SteamOS system shortcuts, game overlays, and other Decky plugins to prevent collisions.
- [x] **PLAT-03**: *(Pillar 38)* `soundtrack.py` and `vdf_parser.py` handle Steam AppID changes, non-Steam shortcuts, and rapid game launch/exit transitions without flapping.
- [x] **PLAT-04**: *(Pillar 39)* Dock/undock and HDMI-CEC resolution/scaling changes transition `TvSplitView.tsx` vs. handheld layouts instantaneously without flicker.
- [x] **PLAT-05**: *(Pillar 40)* When no PipeWire audio sink exists (HDMI unplugged, Bluetooth disconnected mid-track), Deckify auto-pauses/recovers cleanly with clear UX feedback.

### Group H: Frontend Engineering & UX Polish (Pillars 41â€“45)

- [x] **UX-01**: *(Pillar 41)* `@tanstack/react-virtual` (`useFlushSync: false`) with focus-pinned overscan renders 1,000+ track playlists/liked songs at 60fps in Steam CEF without D-pad focus loss.
- [x] **UX-02**: *(Pillar 42)* Standardized skeleton loading states, optimistic UI updates with RPC-failure rollback, and fixed aspect-ratio containers eliminate Cumulative Layout Shift (CLS).
- [x] **UX-03**: *(Pillar 43)* React Error Boundaries isolate `DeckifyOverlay`, `TvSplitView`, modal tabs, and QAM sections so a single panel error never crashes the Steam UI.
- [x] **UX-04**: *(Pillar 44)* Every interactive control supports Steam Deck touchscreen and Desktop/TV keyboard/mouse input alongside GamepadUI spatial focus.
- [x] **UX-05**: *(Pillar 45)* `bannerBus.ts` and Decky `toaster` deduplicate and prioritize notifications to prevent toast fatigue during active gameplay.

### Group I: Engineering Excellence, Verification & Operations (Pillars 46â€“50)

- [x] **ENG-01**: *(Pillar 46)* Mutation testing (`mutmut` for Python, `@stryker-mutator/vitest-runner` for TypeScript) gates critical core modules (Playback FSM, OAuth, rate limiter, VDF/LRC parsers).
- [x] **ENG-02**: *(Pillar 47)* Automated CI micro-benchmarks track plugin startup (`_main`), RPC latency, Base64 image proxy throughput, and JS bundle parse time across commits.
- [x] **ENG-03**: *(Pillar 48)* `THIRD_PARTY_LICENSES` / `NOTICE` generation and verification run automatically in CI covering Python, npm, and `librespot`/`spotifyd` binaries.
- [x] **ENG-04**: *(Pillar 49)* A formal deprecation policy governs internal APIs, CLI/deploy scripts, and settings keys with structured warnings and migration helpers.
- [x] **ENG-05**: *(Pillar 50)* Non-destructive live smoke-test and CDP canary (`scripts/steam-machine-test.ps1`/`.sh` + `scripts/steam-cdp-verify.mjs`) enforce deterministic pass/fail exit codes with log/screenshot capture before any release tag.

### Group J: Complete GitHub Environment & Open-Source Automation

- [x] **GH-01**: Repository community health and governance files (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`) are published and accurate.
- [x] **GH-02**: `.github/ISSUE_TEMPLATE/` (bug report with SteamOS/Decky/Hardware fields, feature request, `config.yml`) and `.github/PULL_REQUEST_TEMPLATE.md` (with 8-Invariant & zero-feature-loss checklist) are configured.
- [x] **GH-03**: `.github/dependabot.yml` (npm, pip, github-actions) and upgraded `.github/workflows/ci.yml` (unit/contract/VCR tests, `ruff`, `mypy`, `tsc`, `eslint`, `bandit`, `semgrep`, `gitleaks`, `pip-audit`, `pnpm audit`, license check, perf benchmarks) are active.
- [x] **GH-04**: `.github/workflows/release.yml` automates `git-cliff` `CHANGELOG.md` generation, `SHA256SUMS.txt`, SLSA build provenance (`actions/attest-build-provenance`), and Decky-compatible release ZIP packaging, paired with documented GitHub branch protection rulesets.

## Future Requirements

Deferred to post-Beta (`v1.0+`) once the Pillar 51 modular `features/` architecture is complete:

- **SCROBBLE-01**: Last.fm / ListenBrainz scrobbling integration as a self-contained `features/scrobble` module
- **LOCAL-01**: Local audio file playback module (`features/local_files`)
- **VOICE-01**: Voice-chat / Discord ducking integrations beyond PipeWire VAD
- **MULTI-01**: Multi-account Spotify profile switching

## Out of Scope

| Feature | Reason |
|---------|--------|
| Rewriting `librespot`/`spotifyd` engines from scratch | Existing Connect daemons are stable and battle-tested |
| Non-SteamOS platforms (Windows/macOS desktop client) | Deckify is dedicated to Steam Deck, Steam Machine, and SteamOS GamepadUI |
| Shipping compiled Python C-extensions (e.g., `pydantic-core`, `orjson`, `PyGObject`) | Decky Loader ships source files directly across Python 3.11â€“3.14 with incompatible `LD_LIBRARY_PATH` |
| Multi-chunk Rollup splitting (`manualChunks` / network `React.lazy`) | `@decky/rollup` injects a single `dist/index.js` script into Steam CEF |
| Removing any existing `v0.7` (`v0.1-beta`) user-facing feature | Hard Zero-Feature-Loss invariant â€” encapsulate and add kill-switches instead |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| ARCH-01 | Phase 31 | Complete |
| ARCH-02 | Phase 31 | Complete |
| ARCH-03 | Phase 31 | Complete |
| GOV-01 | Phase 31 | Complete |
| CONTRACT-01 | Phase 32 | Complete |
| STATE-01 | Phase 32 | Complete |
| SETTINGS-01 | Phase 32 | Complete |
| STORAGE-01 | Phase 32 | Complete |
| DATA-03 | Phase 32 | Complete |
| ENG-04 | Phase 32 | Complete |
| RESIL-01 | Phase 33 | Complete |
| RESIL-02 | Phase 33 | Complete |
| RESIL-03 | Phase 33 | Complete |
| RESIL-04 | Phase 33 | Complete |
| RESIL-05 | Phase 33 | Complete |
| AUDIO-01 | Phase 33 | Complete |
| AUDIO-02 | Phase 33 | Complete |
| AUDIO-03 | Phase 33 | Complete |
| PLAT-05 | Phase 33 | Complete |
| SEC-01 | Phase 34 | Complete |
| SEC-02 | Phase 34 | Complete |
| PRIV-01 | Phase 34 | Complete |
| REL-01 | Phase 34 | Complete |
| ENG-03 | Phase 34 | Complete |
| GH-01 | Phase 34 | Complete |
| GH-02 | Phase 34 | Complete |
| GH-03 | Phase 34 | Complete |
| GH-04 | Phase 34 | Complete |
| UI-01 | Phase 35 | Complete |
| UI-02 | Phase 35 | Complete |
| PERF-01 | Phase 35 | Complete |
| PERF-02 | Phase 35 | Complete |
| I18N-01 | Phase 35 | Complete |
| UX-01 | Phase 35 | Complete |
| UX-02 | Phase 35 | Complete |
| UX-03 | Phase 35 | Complete |
| UX-04 | Phase 35 | Complete |
| UX-05 | Phase 35 | Complete |
| DATA-01 | Phase 36 | Complete |
| DATA-02 | Phase 36 | Complete |
| DATA-04 | Phase 36 | Complete |
| DATA-05 | Phase 36 | Complete |
| PLAT-01 | Phase 36 | Complete |
| PLAT-02 | Phase 36 | Complete |
| PLAT-03 | Phase 36 | Complete |
| PLAT-04 | Phase 36 | Complete |
| TEST-01 | Phase 37 | Complete |
| TEST-02 | Phase 37 | Complete |
| TEST-03 | Phase 37 | Complete |
| TEST-04 | Phase 37 | Complete |
| COMPAT-01 | Phase 37 | Complete |
| DX-01 | Phase 37 | Complete |
| ENG-01 | Phase 37 | Complete |
| ENG-02 | Phase 37 | Complete |
| ENG-05 | Phase 37 | Complete |

**Coverage:**
- 0.2-beta requirements: 55 total (all 51 pillars + 4 GitHub environment requirements)
- Mapped to phases: 55
- Unmapped: 0

---
*Requirements defined: 2026-12-03*
*Last updated: 2026-12-03 after v0.2-beta roadmap creation*
