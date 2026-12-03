---
title: Industry Standards Modernization Scope (30-Pillar Blueprint)
date: 2026-12-03
context: Captured from /gsd-explore sessions after v0.7 Phase 28 completion
---

# Industry Standards Modernization Scope (30-Pillar Blueprint)

## Goal

Run a comprehensive, full-stack research session to benchmark Deckify against modern industry standards and translate the findings into a prioritized GSD roadmap with concrete improvement phases.

## Core Principle: Zero Feature Loss, Clean Modularization

- **Keep all current features** (including `eco`, `soundtrack`, `romanize`/`cjk_tables`, `spectrum`, `equalizer`, `dock`, `cdp_bridge`, `mpris`, etc.).
- **Eliminate dead code and monoliths:** Split oversized files and the flat 25+ module `py_modules/` directory into clean, well-bounded domain modules/plugins with explicit interfaces.

## Observed Codebase Hotspots (Line Counts)

- `py_modules/cdp_bridge.py` (3,142 lines)
- `main.py` (2,778 lines)
- `src/components/DeckifyExpandedModal.tsx` (2,759 lines)
- `py_modules/rpc_library.py` (2,525 lines)
- `src/index.tsx` (2,145 lines)
- `py_modules/rpc_playback.py` (1,639 lines)
- `py_modules/mpris.py` (1,425 lines)
- Heavy coupled test suites: `src/index.test.tsx` (2,409 lines), `src/components/DeckifyExpandedModal.test.tsx` (2,036 lines)

## 30 Pillars in Scope

### Architecture, Contracts & State
1. **Domain Architecture, Modularization & Dead-Code Cleanup (Python + TypeScript)**
2. **End-to-End Type Safety & Python ↔ TypeScript RPC Contracts**
3. **Playback State Machine (Single Source of Truth)**
4. **Schema-Driven Settings UI & Versioned Migrations**
5. **Feature Flags & Subsystem Kill-Switches**
6. **Unified Local Storage, Caching & Eviction (SQLite / Atomic Stores)**

### Resilience, Audio & SteamOS Runtime
7. **Error Handling, Resilience & Circuit Breakers**
8. **Adaptive Polling & Spotify Rate-Limit Budget (Token Bucket / Priority Queue)**
9. **IPC Backpressure, Debouncing & Request Cancellation (`AbortController`)**
10. **Sleep/Wake, Concurrency & Graceful Lifecycle (`asyncio` Supervision)**
11. **Self-Healing Watchdogs (Corrupt Config, Stale Locks, `librespot` Respawn)**
12. **Native Audio & System Integration (PipeWire / D-Bus / MPRIS)**
13. **Audio DSP, Latency, ReplayGain & Buffer Tuning**
14. **Multi-Device Spotify Connect Handoff**

### Security, Privacy & Governance
15. **Security, OAuth/PKCE Lifecycle (RFC 8252) & SteamOS Permissions**
16. **SAST & Secret Scanning (`bandit`, `semgrep`, `gitleaks`)**
17. **Privacy-by-Design, Log Redaction & Local Data Governance**
18. **Architecture Decision Records (ADRs) & Open-Source Governance (`CONTRIBUTING.md`, `SECURITY.md`)**

### UI/UX, Performance & Compatibility
19. **UI/UX, 10-Foot TV UI, Accessibility (a11y) & Controller Ergonomics**
20. **CSS Loader / Theme Compatibility & Visual Regression via CDP**
21. **Steam Deck Performance, Bundle Splitting & Resource Footprint**
22. **Memory & GC Profiling (Embedded CEF + Python)**
23. **Internationalization (i18n) & Documentation/Site Sync (`README*`, `site/index.html`)**

### Testing, DX, CI/CD & Release
24. **Modular Test Pyramid (Unit, RPC Contract, Integration, CDP E2E)**
25. **Chaos, Fault-Injection & 24h Soak Testing**
26. **Property-Based Testing / Fuzzing for Parsers (`hypothesis`, `fast-check`)**
27. **Offline VCR / Sanitized Fixture Replay**
28. **SteamOS & Steam Client Stable/Beta Compatibility Matrix**
29. **Unified DX, Hermetic Builds, Fast Inner-Dev Loop & TSX/i18n Linting (`pyproject.toml`, `ruff`, `mypy`/`pyright`, strict `tsconfig`)**
30. **Decky Store Compliance, Supply-Chain Security, Diagnostics Bundle & Release Automation**

## Constraints & Freedom

- **Full overhaul permitted:** Internal architecture, settings schema/format, and UI structure may all be refactored or redesigned from the ground up to reach the highest industry standard.
- **Hard platform boundaries remain:** SteamOS `deck` user space (UID 1000), Steam CEF Content Security Policy (no direct external image URLs), Decky Loader plugin runtime constraints, and SteamOS GamepadUI controller navigation.
