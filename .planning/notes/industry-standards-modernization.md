---
title: Industry Standards Modernization Scope (Complete 51-Pillar Specification)
date: 2026-12-03
context: Captured from /gsd-explore sessions after v0.7 Phase 28 completion
status: authoritative-brief
---

# Industry Standards Modernization Scope (Complete 51-Pillar Specification)

> **AGENT DIRECTIVE — READ CAREFULLY:**
> This document is the **authoritative, non-abbreviated specification** for Deckify's industry-standards modernization milestone.
> Downstream agents (`gsd-project-researcher`, `gsd-research-synthesizer`, `gsd-roadmapper`, `gsd-planner`, `gsd-executor`, `gsd-verifier`) **MUST NOT** summarize away, omit, merge, or silently drop any of the **51 pillars** or any guardrail below.

---

## 1. Mission & Non-Negotiable Principles

1. **Goal:** Conduct a comprehensive, full-stack research session benchmarking Deckify against modern industry standards across all **51 pillars**, and translate the findings into a prioritized GSD roadmap with concrete, verifiable phases.
2. **Zero Feature Loss (HARD REQUIREMENT):**
   - **ALL existing user-facing features MUST be preserved.** Do NOT remove `eco`, `soundtrack`, `romanize`/`cjk_tables`, `spectrum`, `equalizer`, `dock`, `cdp_bridge`, `mpris`, `lyrics_offsets`, `backup`, `stats`, `chords`, `SilentBanner`, `TvSplitView`, or any playback/library/podcast/radio/offline/travel feature.
   - Instead of removing features, **split and encapsulate them** into clean, well-bounded domain modules/plugins with explicit interfaces and optional runtime kill-switches.
3. **Full Internal Refactor Freedom:**
   - Internal architecture, directory/folder layout, settings schema/format (with explicit versioned migration or clean schema definition), and UI component hierarchy MAY be completely redesigned from the ground up to meet the highest industry standards.
4. **Dead Code Elimination Only:**
   - Only truly unused functions, dead branches, duplicated helpers, and obsolete compatibility shims may be removed—never active user-facing capabilities.

---

## 2. Hard Platform Invariants (NEVER VIOLATE)

Any proposed architecture, refactor, or code change MUST preserve these SteamOS / Decky Loader / CEF invariants:

1. **SteamOS User Space:** Runs as `deck` (UID 1000) on SteamOS 3.5–3.7+ (Steam Deck handheld 1280x800 and SteamOS-based Steam Machine 1080p/4K). No root-only assumptions or destructive system modifications.
2. **Steam CEF Content Security Policy (CSP):** Steam GamepadUI CEF blocks external image URLs (`https://i.scdn.co/`). All cover art MUST be proxied/cached locally and delivered as Base64 Data URIs (`data:image/...`) or an equivalent CSP-compliant local mechanism.
3. **GamepadUI Spatial Navigation:** Controller focus relies on `@decky/ui` spatial navigation. Horizontal button groups MUST use `flow-children="horizontal"` (never `flow-children="row"`, which causes vertical focus jumps). Modals and overlays MUST trap focus cleanly and restore focus on close.
4. **Process Environment Isolation:** Decky Loader's bundled Python libraries conflict with SteamOS system libraries. `os.environ.pop("LD_LIBRARY_PATH", None)` (or equivalent clean env sanitization) is MANDATORY before launching any subprocess (`librespot`, `spotifyd`, `pactl`, etc.).
5. **Decky Loader Module Sandbox:** In Decky Loader runtime, `main.py` executes with `__name__ == "_"`. `sys.modules[__name__]` raises `KeyError`; ALWAYS use `sys.modules.get(__name__)` with a safe fallback.
6. **Remote Directory Cleanliness:** NEVER place duplicate Python module trees under `bin/` (e.g., `bin/py_modules`), as `bin/` in `sys.path` shadows primary plugin modules.
7. **PipeWire / PulseAudio UI Stream Isolation:** Steam GamepadUI interface click sounds run under `steamwebhelper` with application name `"Chromium"`. Any sink-input inspection or manipulation MUST explicitly ignore `steamwebhelper` and `Chromium` streams so `module-stream-restore` never mutes Steam UI sounds.
8. **Spotify Rate-Limit Discipline:** Continuous polling of heavy endpoints (recently played, library, queue) is forbidden; polling must be adaptive/bounded and strictly prioritized.

---

## 3. Observed Codebase Hotspots (Verified Baseline)

Measured line counts in the repository that MUST be addressed during decomposition:

- **Backend Monoliths & Flat Modules:**
  - `py_modules/cdp_bridge.py` — 3,142 lines
  - `main.py` — 2,778 lines
  - `py_modules/rpc_library.py` — 2,525 lines
  - `py_modules/rpc_playback.py` — 1,639 lines
  - `py_modules/mpris.py` — 1,425 lines
  - `py_modules/resilience.py` — 959 lines
  - `py_modules/spotify.py` — 748 lines
  - `py_modules/equalizer.py` — 655 lines
  - `py_modules/common.py` — 624 lines
  - `py_modules/soundtrack.py` — 613 lines
  - `py_modules/volume.py` — 569 lines
  - `py_modules/engine.py` — 544 lines
  - `py_modules/stats.py` — 499 lines
  - `py_modules/dock.py` — 436 lines
  - `py_modules/input_watch.py` — 423 lines
  - `py_modules/backup.py` — 367 lines
  - `py_modules/romanize.py` — 349 lines
  - `py_modules/cjk_tables.py` — 337 lines
  - `py_modules/spectrum.py` — 290 lines
  - `py_modules/vdf_parser.py` — 277 lines
  - `py_modules/eco.py` — 242 lines
  - `py_modules/images.py` — 171 lines
  - `py_modules/device.py` — 141 lines
  - `py_modules/system.py` — 130 lines
  - `py_modules/lyrics_offsets.py` — 81 lines
  - `py_modules/auth.py` — 21 lines
- **Frontend Monoliths & Partial Extractions:**
  - `src/components/DeckifyExpandedModal.tsx` — 2,759 lines
  - `src/index.tsx` — 2,145 lines
  - `src/components/TvSplitView.tsx` — 668 lines
  - `src/types.ts` — 635 lines
  - `src/components/DeckifyOverlay.tsx` — 435 lines
  - `src/chords.ts` — 425 lines
  - `src/components/SilentBanner.tsx` — 206 lines
  - `src/steamMenu.tsx` — 172 lines
  - Note: `src/hooks/` and `src/utils/` exist as partial extractions that were never completed across the codebase.
- **Coupled / Oversized Test & Script Files:**
  - `src/index.test.tsx` — 2,409 lines
  - `src/components/DeckifyExpandedModal.test.tsx` — 2,036 lines
  - `scripts/steam-cdp-verify.mjs` — 922 lines
  - `src/components/DeckifyOverlay.test.tsx` — 797 lines

---

## 4. Complete 51-Pillar Specification

### Group A: Architecture, Contracts & State (Pillars 1–6)

1. **Domain Architecture, Modularization & Dead-Code Cleanup (Python + TypeScript)**
   - Decompose `main.py`, `cdp_bridge.py`, `rpc_library.py`, `rpc_playback.py`, `mpris.py`, `DeckifyExpandedModal.tsx`, and `src/index.tsx` into cohesive domain packages.
   - Separate UI presentation from state management and RPC transport (`src/hooks/`, `src/services/`).
   - Define a clean internal feature-module registration pattern so optional/secondary features (`eco`, `soundtrack`, `romanize`/`cjk_tables`, `spectrum`, `equalizer`, `dock`, `cdp_bridge`, `mpris`) attach cleanly without bloating `Plugin` or `index.tsx`.
   - Identify and remove dead code, duplicated helpers, and obsolete shims without losing any feature.

2. **End-to-End Type Safety & Python ↔ TypeScript RPC Contracts**
   - Establish a single source of truth for RPC method names, request schemas, response schemas, and structured error envelopes between Python and TypeScript.
   - Evaluate schema-driven codegen (e.g., Pydantic/dataclasses + JSON Schema → TypeScript types) and runtime payload validation on RPC boundaries.

3. **Playback State Machine (Single Source of Truth)**
   - Replace ad-hoc state synchronization with an explicit finite state machine (e.g., `idle`, `connecting`, `buffering`, `playing`, `paused`, `reconnecting`, `offline`, `error`) reconciling Spotify Web API, `librespot`, MPRIS, and UI optimistic updates deterministically.

4. **Schema-Driven Settings UI & Versioned Migrations**
   - Define a strongly-typed, versioned settings schema (bounds, defaults, descriptions, types) with deterministic migration logic (`v1 -> v2 -> ...`).
   - Drive or validate QAM and Modal settings controls directly from the schema so UI and backend cannot drift.

5. **Feature Flags & Subsystem Kill-Switches**
   - Provide runtime feature flags and graceful circuit-breaker kill-switches per subsystem (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`) so a broken upstream dependency or Steam update can be isolated without degrading core playback.

6. **Unified Local Storage, Caching & Eviction**
   - Consolidate scattered JSON persistence (`settings`, `backup.py`, `stats.py`, `lyrics_offsets.py`) and file caches (`~/.cache/deckify/images/`, lyrics cache) into a unified, schema-validated persistence layer (e.g., SQLite + atomic JSON config) with bounded LRU/TTL eviction and corruption recovery.

### Group B: Resilience, Audio & SteamOS Runtime (Pillars 7–14)

7. **Error Handling, Resilience & Circuit Breakers**
   - Standardize structured `{ success, data, error: { code, message, retryable } }` RPC envelopes—never crash the Decky event loop.
   - Implement exponential backoff with jitter for transient failures and automatic circuit breakers for Spotify Web API, LRCLIB, and Steam CEF CDP.

8. **Adaptive Polling & Spotify Rate-Limit Budget**
   - Implement a token-bucket / priority-queue scheduler for Spotify API requests so user-initiated actions (play/pause, skip, like, search, queue) always preempt background state polling and respect `Retry-After` headers to prevent HTTP 429 bans.

9. **IPC Backpressure, Debouncing & Request Cancellation**
   - Prevent RPC floods from held D-pad/trigger inputs (volume stepping, track seeking, rapid tab/scroll navigation) via debouncing, throttling, request coalescing, and `AbortController` cancellation.

10. **Sleep/Wake, Concurrency & Graceful Lifecycle**
    - Use structured `asyncio` task supervision (`TaskGroup` / tracked task registry) with deterministic cancellation on `_unload` and plugin reloads.
    - Handle Steam Deck suspend/resume (`sleep`/`wake`) and Wi-Fi/Bluetooth reconnect state transitions cleanly with zero zombie `librespot`/`pactl` processes and zero leaked listeners/timers.

11. **Self-Healing Watchdogs**
    - Run non-blocking startup and periodic health checks to auto-recover from corrupt config/cache files, stale lockfiles, or crashed `librespot` daemons (with bounded exponential backoff).

12. **Native Audio & System Integration (PipeWire / D-Bus / MPRIS)**
    - Evaluate replacing or minimizing repeated `pactl` subprocess spawning with native PipeWire/PulseAudio or D-Bus/MPRIS async bindings in `deck` user space.
    - Make hot-plug audio device switching (Dock/HDMI, Bluetooth, USB DAC) deterministic while strictly preserving `steamwebhelper`/`Chromium` UI-sound isolation.

13. **Audio DSP, Latency, ReplayGain & Buffer Tuning**
    - Benchmark `librespot` flags, PipeWire buffer/quantum settings, volume normalization (ReplayGain), `equalizer.py`, and crossfade behavior for optimal latency, battery life, and audio fidelity.

14. **Multi-Device Spotify Connect Handoff**
    - Handle external device takeovers (phone, desktop, smart speaker) cleanly so `librespot` and the Deckify UI yield or reclaim active playback deterministically without fighting over state.

### Group C: Security, Privacy & Governance (Pillars 15–18)

15. **Security, OAuth/PKCE Lifecycle & SteamOS Permissions**
    - Audit OAuth PKCE flow, token refresh, and local credential storage against OAuth 2.0 for Native Apps (RFC 8252) and OWASP desktop/embedded guidelines.
    - Audit all subprocess invocations (`engine.py`, `device.py`, `volume.py`, `deploy.sh`, `install.sh`), file permissions in `deck` user space, path-traversal guards on `~/.cache/deckify/images/`, and local HTTP/CDP boundaries.

16. **SAST & Secret Scanning**
    - Integrate automated static security analysis (`bandit`, `semgrep`) and secret scanning (`gitleaks`) in pre-commit hooks and CI to block unsafe `subprocess(shell=True)`, injection vectors, or committed secrets.

17. **Privacy-by-Design, Log Redaction & Local Data Governance**
    - Maintain a clear inventory of all locally stored user data, enforce automated CI checks verifying tokens/auth headers never appear in logs, enforce cache TTLs, and provide a one-click "Factory Reset / Clear All Local Data" action in UI and `uninstall.sh`.

18. **Architecture Decision Records (ADRs) & Open-Source Governance**
    - Document key architectural decisions as ADRs (e.g., why Base64 CSP image proxy, why `LD_LIBRARY_PATH` stripping, why `steamwebhelper` isolation, why CDP bridge).
    - Add standard open-source governance files: `CONTRIBUTING.md`, `SECURITY.md` (vulnerability disclosure policy), and issue/PR templates.

### Group D: UI/UX, Performance & Compatibility (Pillars 19–23)

19. **UI/UX, 10-Foot TV UI, Accessibility (a11y) & Controller Ergonomics**
    - Enforce `@decky/ui` spatial navigation (`flow-children="horizontal"`), strict modal focus trapping, and deterministic focus restoration on close.
    - Standardize controller button-hint legends (A/B/X/Y/LB/RB), contrast ratios, and typography/layout scaling across 7" handheld (1280x800) and living-room 1080p/4K TV (10-foot UI: `TvSplitView.tsx`).

20. **CSS Loader / Theme Compatibility & Visual Regression via CDP**
    - Replace hardcoded colors/z-indexes with SteamOS semantic CSS variables so CSS Loader user themes integrate cleanly.
    - Add automated visual regression screenshot checks via the modular CDP suite (`scripts/steam-cdp-verify.mjs`).

21. **Steam Deck Performance, Bundle Splitting & Resource Footprint**
    - Establish explicit budgets for `dist/index.js` bundle size, RAM usage, disk cache size, and background CPU/battery impact.
    - Evaluate Rollup code-splitting / lazy-loading for heavy modal tabs and optimize React 19 re-renders in Steam CEF.

22. **Memory & GC Profiling (Embedded CEF + Python)**
    - Profile and eliminate React closure leaks, detached DOM nodes in `DeckifyOverlay.tsx` / `DeckifyExpandedModal.tsx`, and unbounded Python in-memory structures during multi-hour sessions.

23. **Internationalization (i18n) & Documentation/Site Sync**
    - Introduce a lightweight, typed i18n framework in the React UI (respecting SteamOS/Decky locale) and automate/verify synchronization across `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html`.

### Group E: Testing, DX, CI/CD & Release (Pillars 24–30)

24. **Modular Test Pyramid (Unit, RPC Contract, Integration, CDP E2E)**
    - Break up coupled test monoliths (`src/index.test.tsx`, `DeckifyExpandedModal.test.tsx`) into focused unit tests, Python↔TS RPC contract tests, mocked PipeWire/Spotify integration tests, and the canonical modular CDP E2E suite (`scripts/cdp-tests/`).

25. **Chaos, Fault-Injection & 24h Soak Testing**
    - Add automated fault-injection tests (Spotify 429 bursts, mid-stream Wi-Fi drops, corrupt JSON/VDF/cache files, rapid sleep/wake cycles) and a 24-hour memory/handle soak test on the Steam Machine.

26. **Property-Based Testing / Fuzzing for Parsers**
    - Apply `hypothesis` (Python) and `fast-check` (TypeScript) to fuzz `vdf_parser.py`, `romanize.py`, `cjk_tables.py`, LRCLIB LRC timestamp parsers, and untrusted API/CDP payloads.

27. **Offline VCR / Sanitized Fixture Replay**
    - Maintain sanitized, recorded Spotify Web API, LRCLIB, and Steam CDP response fixtures so the entire test suite executes 100% offline, deterministically, in seconds.

28. **SteamOS & Steam Client Stable/Beta Compatibility Matrix**
    - Define and test against an explicit compatibility matrix covering SteamOS 3.5–3.7+, Decky Loader API versions, Handheld vs. Steam Machine, and Steam Client Stable vs. Beta (specifically protecting `cdp_bridge.py` DOM/CDP selectors against silent Steam updates).

29. **Unified DX, Hermetic Builds, Fast Inner-Dev Loop & Custom Linting**
    - Add `pyproject.toml` unifying `ruff`, `mypy`/`pyright`, `pytest`, and coverage settings alongside strict `tsconfig.json` and `eslint.config.js`.
    - Provide hermetic/reproducible dev tooling (pinned lockfiles / devcontainer), fast watch + SSH hot-reload inner-dev loop, and custom lint checks for missing i18n keys and invalid GamepadUI `flow-children` / focus attributes in TSX.

30. **Decky Store Compliance, Supply-Chain Security, Diagnostics Bundle & Release Automation**
    - Verify full Decky Plugin Store compliance (`plugin.json`, idempotent `install.sh`/`uninstall.sh`/upgrades, binary download/checksum verification for `librespot`/`spotifyd`).
    - Enforce `pnpm audit` / `pip-audit`, license compliance, Conventional Commits, automated `CHANGELOG.md` + GitHub Release packaging.
    - Build a one-click anonymized **Support / Diagnostics Bundle** export (redacted logs, sanitized config, engine/PipeWire/CDP status) and standardized structured logging with log rotation and RPC correlation IDs.

### Group F: Data Integrity, Offline & Sync (Pillars 31–35)

31. **Offline Mutation Queue & Conflict Resolution**
    - Queue user mutations (likes, playlist adds/removes, lyrics offset edits) while offline or in Travel Mode and replay them idempotently with deterministic conflict resolution upon reconnect.

32. **Deterministic Cache Warming & Prefetching**
    - Prefetch next-in-queue cover art (Base64) and lyrics (`LRCLIB`) in a battery-aware, rate-limit-safe manner without triggering Spotify 429s or excessive disk writes.

33. **Atomic File I/O & Crash-Safe Persistence**
    - Enforce `write-to-temp + fsync + os.replace` for all critical local files (tokens, settings, backups, stats, offsets) to prevent corruption during sudden Steam Deck power loss or crashes.

34. **Backup/Restore Integrity & Cross-Device Portability**
    - Make `backup.py` exports/imports schema-versioned and cryptographically checksummed so users can reliably migrate settings, pinned playlists, and offsets between Steam Deck and Steam Machine.

35. **Disk Space Quotas & SSD Wear-Leveling Discipline**
    - Enforce explicit disk-usage caps across all caches/logs and coalesce frequent writes (stats, playback position, offsets) in memory before flushing to protect Steam Deck eMMC/NVMe health.

### Group G: SteamOS, Hardware & Platform Depth (Pillars 36–40)

36. **SteamOS Game Mode vs. Desktop Mode Parity & Detection**
    - Reliably detect and adapt runtime behavior across GamepadUI (`gamescope-session`), Desktop Mode, and headless Steam Machine environments.

37. **Controller Input Profiles, Steam Input & Chord Conflict Avoidance**
    - Ensure global button chords (`chords.ts`, `input_watch.py`) never collide with SteamOS system shortcuts, in-game overlays, or other installed Decky plugins.

38. **Per-Game Profile & Soundtrack Automation Reliability**
    - Harden `soundtrack.py` and `vdf_parser.py` against Steam AppID changes, non-Steam shortcuts, and rapid game launch/exit transitions.

39. **Dock, HDMI-CEC & Display Resolution Hot-Swap**
    - Ensure instant, flicker-free layout transitions (`TvSplitView.tsx` vs. handheld view) when docking/undocking or changing external TV scaling.

40. **Headless / Zero-Audio-Sink Graceful Fallback**
    - Provide clean UX and safe engine behavior when no PipeWire audio sink is available (e.g., HDMI unplugged, Bluetooth headphones disconnected mid-track).

### Group H: Frontend Engineering & UX Polish (Pillars 41–45)

41. **Virtualization & Infinite Scroll Performance**
    - Implement windowed/virtualized list rendering for large Spotify libraries (1,000+ liked songs/playlists) in Steam CEF to keep controller scrolling locked at 60fps.

42. **Skeleton Loading, Optimistic UI & Zero-Layout-Shift (CLS)**
    - Standardize skeleton loading states, optimistic UI feedback with clean rollback on RPC failure, and fixed aspect-ratio containers so Base64 covers and lyrics load with zero layout shift.

43. **Error Boundary & Graceful Sub-Panel Isolation**
    - Wrap every major UI panel (`DeckifyOverlay`, `TvSplitView`, modal tabs, QAM sections) in React Error Boundaries so a crash in one panel never takes down the Quick Access Menu or Steam UI.

44. **Keyboard / Mouse / Touch Fallback Parity**
    - Ensure every interactive control also works cleanly via Steam Deck touchscreen and Desktop/TV mouse/keyboard without breaking GamepadUI spatial focus.

45. **Notification & Toast Fatigue Prevention**
    - Centralize notification/toast priority and deduplication (`bannerBus.ts` / Decky `toaster`) so transient network blips never spam the user mid-game.

### Group I: Engineering Excellence, Verification, Operations & Future-Proof Structure (Pillars 46–51)

46. **Mutation Testing & Branch-Coverage Gates**
    - Evaluate and integrate mutation testing (`mutmut` for Python, Stryker for TypeScript) on critical core logic (playback state machine, OAuth, rate limiter, VDF/LRC parsers) to verify test effectiveness beyond line coverage.

47. **Performance Regression Benchmarks in CI**
    - Add automated micro-benchmarks tracking plugin startup time (`_main`), RPC round-trip latency, Base64 image proxy throughput, and JS bundle parse time across commits.

48. **Dependency License & Attribution Automation**
    - Automate generation and CI verification of `THIRD_PARTY_LICENSES` / `NOTICE` files covering all Python packages, npm packages, and bundled/downloaded binaries (`librespot`, `spotifyd`).

49. **Structured Migration & Deprecation Policy**
    - Establish a formal deprecation lifecycle (structured warnings, grace periods, automated migration helpers) for internal APIs, CLI/deploy scripts, and settings keys.

50. **Automated Smoke-Test & Canary Verification on Live Target**
    - Standardize a non-destructive post-deploy smoke-test suite (`scripts/steam-machine-test.ps1`/`.sh` + `scripts/steam-cdp-verify.mjs`) with deterministic pass/fail exit codes and artifact capture (logs + screenshots) required before any release tag.

51. **Modern, Future-Proof Directory & Extensible Module Layout**
    - Reorganize the entire repository into a clean, intuitive, industry-standard folder hierarchy (e.g., separating `backend/core/`, `backend/domains/`, `backend/integrations/`, `backend/features/`, `frontend/app/`, `frontend/features/`, `frontend/shared/`, `contracts/`, `tests/unit|contract|integration|e2e/`, `docs/adr/`) so every file has one obvious home and **adding a new feature or integration in the future requires only adding a self-contained module without touching unrelated core files**.
