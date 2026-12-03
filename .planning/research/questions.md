# Research Questions: Industry Standards Modernization (30 Pillars)

Captured: 2026-12-03 (via `/gsd-explore`)
Context: Full-stack benchmark of Deckify against industry standards, with **zero feature loss** and full freedom to refactor internal architecture, settings format, and UI structure within SteamOS/Decky Loader constraints.

## A. Architecture, Contracts & State (Pillars 1–6)

1. **Monolith Decomposition:** How should `cdp_bridge.py` (3,142), `main.py` (2,778), `DeckifyExpandedModal.tsx` (2,759), `rpc_library.py` (2,525), `src/index.tsx` (2,145), `rpc_playback.py` (1,639), `mpris.py` (1,425), and the 25+ `py_modules/` be split into domain modules/plugins with zero feature loss and zero dead code?
2. **End-to-End RPC Type Safety:** What schema/codegen pattern (Pydantic/JSON Schema → TypeScript) gives a single source of truth for RPC methods, payloads, and error envelopes?
3. **Playback State Machine:** How should a formal SSOT state machine reconcile Spotify Web API, `librespot`, MPRIS, and optimistic UI updates?
4. **Schema-Driven Settings UI:** Can QAM/Modal settings controls be generated/validated from the typed settings schema with versioned migrations?
5. **Feature Flags & Kill-Switches:** How should optional/volatile subsystems (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`) support runtime isolation without breaking core playback?
6. **Unified Storage & Eviction:** Should scattered JSON files (`backup.py`, `stats.py`, `lyrics_offsets.py`) and image/lyrics caches move to a unified, schema-versioned store (e.g., SQLite + atomic config) with bounded LRU/TTL eviction?

## B. Resilience, Audio & SteamOS Runtime (Pillars 7–14)

7. **Resilience & Circuit Breakers:** What retry/backoff and circuit-breaker patterns protect the Decky event loop when Spotify Web API, LRCLIB, or CDP fail?
8. **Adaptive Polling & Rate-Limit Budget:** How should a token-bucket / priority queue ensure user actions preempt background polling and prevent HTTP 429 bans?
9. **IPC Backpressure & Debouncing:** How should rapid D-pad/trigger holds (volume, seek, tab switching) be throttled, debounced, and cancelled (`AbortController`)?
10. **Sleep/Wake & Task Supervision:** How should `asyncio` task groups, `_unload`, and sleep/resume/Wi-Fi reconnect state machines prevent zombie `librespot`/`pactl` processes and leaked listeners?
11. **Self-Healing Watchdogs:** What automated recovery handles corrupt settings, stale lockfiles, and `librespot` crashes?
12. **Native Audio Integration:** Can repeated `pactl` subprocesses be replaced/reduced via native PipeWire/PulseAudio or D-Bus/MPRIS async bindings while preserving `steamwebhelper`/`Chromium` isolation?
13. **Audio DSP & Buffer Tuning:** What `librespot` flags, PipeWire buffer settings, ReplayGain/normalization, equalizer, and crossfade defaults give optimal latency and quality?
14. **Multi-Device Connect Handoff:** How should external Spotify Connect takeovers (phone/desktop) be handled without UI/`librespot` focus wars?

## C. Security, Privacy & Governance (Pillars 15–18)

15. **OAuth & SteamOS Security:** How does Deckify's PKCE flow, token storage, subprocess handling, and local HTTP/CDP/cache surface compare against RFC 8252 and OWASP desktop/embedded standards?
16. **SAST & Secret Scanning:** How should `bandit`, `semgrep`, and `gitleaks` be wired into pre-commit and CI?
17. **Privacy-by-Design & Data Governance:** How do we guarantee zero token/secret leakage in logs, clear data retention/TTL, and a one-click "Factory Reset / Clear Local Data" flow?
18. **ADRs & Open-Source Governance:** What ADRs, `CONTRIBUTING.md`, and `SECURITY.md` templates should be established?

## D. UI/UX, Performance & Compatibility (Pillars 19–23)

19. **10-Foot UI, a11y & Controller Ergonomics:** How do we enforce `@decky/ui` spatial navigation (`flow-children`), focus traps/restoration, consistent button-hint legends, and 7" handheld vs. 4K TV legibility?
20. **CSS Loader Compatibility & Visual Regression:** How should semantic SteamOS CSS variables replace hardcoded styles, paired with automated CDP screenshot diffs?
21. **Performance & Bundle Budgets:** What JS bundle size, memory, and CPU budgets should be enforced via Rollup code-splitting and lazy-loaded tabs?
22. **Memory & GC Profiling:** How can detached DOM nodes in CEF overlays and Python memory growth be profiled during multi-hour sessions?
23. **i18n & Docs/Site Sync:** What typed i18n setup fits `@decky/ui`, and how should `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` stay synchronized?

## E. Testing, DX, CI/CD & Release (Pillars 24–30)

24. **Modular Test Pyramid:** How should monolithic tests (`src/index.test.tsx`, `DeckifyExpandedModal.test.tsx`) be refactored into unit, RPC contract, integration, and CDP E2E layers?
25. **Chaos & 24h Soak Testing:** What fault-injection (429 bursts, Wi-Fi drops, corrupt VDF/cache, rapid sleep/wake) and soak tests should run against Steam Machine?
26. **Property-Based Testing / Fuzzing:** How should `hypothesis` / `fast-check` fuzz `vdf_parser.py`, `romanize.py`, LRC parsers, and external API payloads?
27. **Offline VCR / Fixture Replay:** How should sanitized Spotify/LRCLIB/CDP fixtures enable 100% offline deterministic test runs?
28. **Compatibility Matrix:** How do we track and test SteamOS 3.5–3.7+, Decky Loader API, and Steam Client Stable vs. Beta (especially CDP DOM selectors)?
29. **Unified DX, Hermetic Builds & Custom Linting:** How should `pyproject.toml` (`ruff`, `mypy`/`pyright`, `pytest`), strict `tsconfig`, hermetic toolchains, fast SSH hot-reload, and TSX navigation/i18n lint rules be configured?
30. **Decky Store, Supply-Chain & Diagnostics:** What is needed for full Decky Store compliance (`plugin.json`, idempotent `install.sh`/`uninstall.sh`, binary checksums), `pnpm audit`/`pip-audit`, Conventional Commits + automated releases, and a one-click anonymized Diagnostics Bundle?
