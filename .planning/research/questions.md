# Research Questions: Industry Standards Modernization (Complete 30-Pillar Brief)

Captured: 2026-12-03 (via `/gsd-explore`)
Authoritative Scope Reference: `.planning/notes/industry-standards-modernization.md`

> **AGENT DIRECTIVE — DO NOT SKIP OR COMPRESS:**
> Every numbered question below corresponds 1:1 to one of the **30 pillars** in `.planning/notes/industry-standards-modernization.md`.
> Researchers and planners MUST address all 30 pillars explicitly, preserve **zero feature loss** (all existing features kept), and respect all **Hard Platform Invariants** (`deck` UID 1000, Steam CEF CSP Base64 image proxy, `flow-children="horizontal"`, `LD_LIBRARY_PATH` pop, `__name__ == "_"` fallback, no `bin/py_modules`, `steamwebhelper`/`Chromium` PipeWire isolation).

---

## Group A: Architecture, Contracts & State (Pillars 1–6)

1. **Domain Architecture, Monolith Decomposition & Dead-Code Cleanup:**
   - How should `py_modules/cdp_bridge.py` (3,142 lines), `main.py` (2,778), `src/components/DeckifyExpandedModal.tsx` (2,759), `py_modules/rpc_library.py` (2,525), `src/index.tsx` (2,145), `py_modules/rpc_playback.py` (1,639), `py_modules/mpris.py` (1,425), and the 25+ flat `py_modules/` be decomposed into clean domain packages (`core`, `playback`, `library`, `integrations`, `ui`) with **zero feature loss**?
   - What registration/plugin pattern cleanly isolates secondary features (`eco`, `soundtrack`, `romanize`/`cjk_tables`, `spectrum`, `equalizer`, `dock`, `cdp_bridge`, `mpris`) from core `Plugin` and `index.tsx`?
   - Which functions, branches, and duplicated helpers are genuinely dead code safe to remove?
2. **End-to-End Type Safety & Python ↔ TypeScript RPC Contracts:**
   - What schema/codegen architecture (e.g., Pydantic/dataclasses + JSON Schema → TypeScript types + runtime validation) provides a single source of truth for all RPC method names, request/response payloads, and error envelopes?
3. **Playback State Machine (Single Source of Truth):**
   - How should an explicit finite state machine (`idle`, `connecting`, `buffering`, `playing`, `paused`, `reconnecting`, `offline`, `error`) reconcile Spotify Web API, `librespot`, MPRIS, and optimistic UI updates without race conditions?
4. **Schema-Driven Settings UI & Versioned Migrations:**
   - How should a versioned settings schema (types, min/max bounds, defaults, descriptions, migrations) drive or validate QAM/Modal settings controls so UI and backend cannot drift?
5. **Feature Flags & Subsystem Kill-Switches:**
   - How should runtime feature flags and graceful kill-switches isolate optional/volatile subsystems (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`) if an upstream API or Steam update breaks?
6. **Unified Local Storage, Caching & Eviction:**
   - Should scattered JSON state files (`settings`, `backup.py`, `stats.py`, `lyrics_offsets.py`) and file caches (`~/.cache/deckify/images/`, lyrics) be unified under a schema-validated persistence layer (e.g., SQLite + atomic JSON config) with bounded LRU/TTL eviction and corruption recovery?

## Group B: Resilience, Audio & SteamOS Runtime (Pillars 7–14)

7. **Error Handling, Resilience & Circuit Breakers:**
   - What structured `{ success, data, error: { code, message, retryable } }` envelope, exponential backoff with jitter, and circuit-breaker patterns best protect the Decky event loop against Spotify Web API, LRCLIB, and CDP failures?
8. **Adaptive Polling & Spotify Rate-Limit Budget:**
   - How should a token-bucket / priority-queue scheduler ensure user actions (skip, like, search, queue) preempt background polling and honor `Retry-After` to prevent HTTP 429 bans?
9. **IPC Backpressure, Debouncing & Request Cancellation:**
   - How should held D-pad/trigger inputs (volume stepping, track seeking, rapid tab switching) be debounced, throttled, coalesced, and cancelled via `AbortController`?
10. **Sleep/Wake, Concurrency & Graceful Lifecycle:**
    - How should `asyncio` task supervision (`TaskGroup`/registry), `_unload` teardown, and Steam Deck `sleep`/`wake` + Wi-Fi/Bluetooth reconnect state machines guarantee zero zombie `librespot`/`pactl` processes and zero leaked timers/listeners?
11. **Self-Healing Watchdogs:**
    - What non-blocking startup and periodic watchdogs should auto-recover from corrupt config/cache files, stale lockfiles, and crashed `librespot` processes?
12. **Native Audio & System Integration (PipeWire / D-Bus / MPRIS):**
    - Can repeated `pactl` subprocess calls be replaced or minimized via native PipeWire/PulseAudio or D-Bus/MPRIS async bindings in `deck` user space while strictly preserving `steamwebhelper`/`Chromium` UI-sound isolation and deterministic Dock/BT/USB hot-plug switching?
13. **Audio DSP, Latency, ReplayGain & Buffer Tuning:**
    - What `librespot` flags, PipeWire buffer/quantum settings, ReplayGain/normalization, `equalizer.py`, and crossfade settings optimize latency, audio fidelity, and battery life?
14. **Multi-Device Spotify Connect Handoff:**
    - How should external Spotify Connect takeovers (phone/desktop) be handled cleanly without `librespot` and UI fighting over active playback state?

## Group C: Security, Privacy & Governance (Pillars 15–18)

15. **Security, OAuth/PKCE Lifecycle & SteamOS Permissions:**
    - How do Deckify's PKCE flow, token refresh, local credential storage, subprocess calls (`engine.py`, `device.py`, `volume.py`, `deploy.sh`, `install.sh`), `~/.cache/deckify/images/` path handling, and local HTTP/CDP endpoints compare against RFC 8252 and OWASP desktop/embedded guidelines?
16. **SAST & Secret Scanning:**
    - How should `bandit`, `semgrep`, and `gitleaks` be configured in pre-commit hooks and CI to block unsafe `subprocess(shell=True)`, injection vectors, and leaked secrets?
17. **Privacy-by-Design, Log Redaction & Local Data Governance:**
    - How do we enforce automated CI verification that tokens/auth headers never appear in logs, define clear local data TTLs, and implement a one-click "Factory Reset / Clear All Local Data" flow in UI and `uninstall.sh`?
18. **ADRs & Open-Source Governance:**
    - What Architecture Decision Records (CSP proxy, `LD_LIBRARY_PATH`, `steamwebhelper` isolation, CDP bridge) and governance files (`CONTRIBUTING.md`, `SECURITY.md`, issue/PR templates) should be created?

## Group D: UI/UX, Performance & Compatibility (Pillars 19–23)

19. **UI/UX, 10-Foot TV UI, Accessibility (a11y) & Controller Ergonomics:**
    - How do we enforce `@decky/ui` spatial navigation (`flow-children="horizontal"`), modal focus trapping, deterministic focus restoration, consistent A/B/X/Y/LB/RB button legends, contrast ratios, and 7" handheld (1280x800) vs. 4K TV (`TvSplitView.tsx`) legibility?
20. **CSS Loader / Theme Compatibility & Visual Regression via CDP:**
    - How should SteamOS semantic CSS variables replace hardcoded colors/z-indexes for CSS Loader compatibility, paired with automated CDP visual regression screenshots?
21. **Steam Deck Performance, Bundle Splitting & Resource Footprint:**
    - What budgets for `dist/index.js` bundle size, RAM, disk cache, and background CPU/battery should be enforced, and how should Rollup code-splitting / lazy-loaded modal tabs be structured?
22. **Memory & GC Profiling (Embedded CEF + Python):**
    - How should React closure leaks, detached DOM nodes in `DeckifyOverlay.tsx` / `DeckifyExpandedModal.tsx`, and Python memory growth be profiled during multi-hour sessions?
23. **Internationalization (i18n) & Documentation/Site Sync:**
    - What typed i18n framework fits `@decky/ui` (respecting SteamOS/Decky locale), and how should `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` stay synchronized?

## Group E: Testing, DX, CI/CD & Release (Pillars 24–30)

24. **Modular Test Pyramid (Unit, RPC Contract, Integration, CDP E2E):**
    - How should coupled monolith tests (`src/index.test.tsx` 2,409 lines, `DeckifyExpandedModal.test.tsx` 2,036 lines) be refactored into unit, Python↔TS RPC contract, mocked PipeWire/Spotify integration, and modular CDP E2E (`scripts/cdp-tests/`) layers?
25. **Chaos, Fault-Injection & 24h Soak Testing:**
    - What automated fault-injection tests (Spotify 429 bursts, Wi-Fi drops, corrupt JSON/VDF/cache, rapid sleep/wake) and 24-hour Steam Machine soak tests should be built?
26. **Property-Based Testing / Fuzzing for Parsers:**
    - How should `hypothesis` (Python) and `fast-check` (TS) fuzz `vdf_parser.py`, `romanize.py`, `cjk_tables.py`, LRC timestamp parsers, and untrusted API/CDP payloads?
27. **Offline VCR / Sanitized Fixture Replay:**
    - How should sanitized Spotify, LRCLIB, and Steam CDP fixtures enable 100% offline, deterministic test execution in seconds?
28. **SteamOS & Steam Client Stable/Beta Compatibility Matrix:**
    - How do we track and test SteamOS 3.5–3.7+, Decky Loader API, Handheld vs. Steam Machine, and Steam Client Stable vs. Beta (especially guarding `cdp_bridge.py` DOM/CDP selectors)?
29. **Unified DX, Hermetic Builds, Fast Inner-Dev Loop & Custom Linting:**
    - How should `pyproject.toml` (`ruff`, `mypy`/`pyright`, `pytest`, coverage) align with strict `tsconfig.json`, `eslint.config.js`, hermetic lockfiles/devcontainer, fast watch+SSH hot-reload, and custom TSX lint rules (i18n keys, `flow-children` / focus attributes)?
30. **Decky Store Compliance, Supply-Chain Security, Diagnostics Bundle & Release Automation:**
    - What is required for full Decky Plugin Store compliance (`plugin.json`, idempotent `install.sh`/`uninstall.sh`/upgrades, binary checksum verification for `librespot`/`spotifyd`)?
    - How should `pnpm audit`, `pip-audit`, license checks, Conventional Commits, automated `CHANGELOG.md`/GitHub Releases, structured logging with correlation IDs/log rotation, and a one-click anonymized Diagnostics/Support Bundle export be implemented?
