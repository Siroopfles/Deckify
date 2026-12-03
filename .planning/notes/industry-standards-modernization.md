---
title: Industry Standards Modernization Scope
date: 2026-12-03
context: Captured from /gsd-explore sessions after v0.7 Phase 28 completion
---

# Industry Standards Modernization Scope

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

## 12 Pillars in Scope

1. **Domain Architecture, Modularization & Dead-Code Cleanup (Python + TypeScript)**
   - Decompose monoliths into cohesive domain layers/plugins, remove dead code, and decouple UI presentation from state/RPC logic.
2. **End-to-End Type Safety & RPC Contracts**
   - Typed schema/contract validation and shared type generation between Python backend RPC methods and TypeScript frontend callers.
3. **Error Handling, Resilience & Circuit Breakers**
   - Structured error envelopes, retry/backoff policies (Spotify 429s, network drops), automatic circuit breakers for upstream APIs, and event-loop safety.
4. **Sleep/Wake, Concurrency & Graceful Lifecycle**
   - Structured `asyncio` task supervision, sleep/resume and network-reconnect state machines, clean `_unload` teardown, and zero zombie processes (`librespot`/`pactl`).
5. **Native Audio & System Integration (PipeWire / D-Bus / MPRIS)**
   - Reduce `pactl` subprocess overhead, evaluate native PipeWire/D-Bus async bindings, reliable hot-plug switching, and guaranteed Steam UI (`steamwebhelper`/`Chromium`) sound isolation.
6. **Security, OAuth/Token Management & SteamOS Permissions**
   - PKCE/OAuth token lifecycle (RFC 8252), secure local credential storage in `deck` user space, subprocess/IPC validation, and CSP compliance.
7. **Unified Local Storage, Caching & Eviction**
   - Consolidate scattered JSON files/caches (`backup.py`, `stats.py`, `lyrics_offsets.py`, image/lyrics caches) into versioned, schema-validated storage (e.g., SQLite/atomic stores) with bounded cache eviction.
8. **UI/UX, 10-Foot UI, Accessibility (a11y) & Controller Ergonomics**
   - Spatial navigation reliability (`flow-children`), focus restoration/traps, consistent button-hint legends (A/B/X/Y/LB/RB), contrast/typography scaling for handheld (1280x800) vs. 4K TV (10-foot UI), and GamepadUI conventions.
9. **Steam Deck Performance & Resource Footprint**
   - Bundle size optimization / code splitting, polling frequency tuning, bounded memory/disk caches, and background CPU/battery impact.
10. **Internationalization (i18n) & Documentation/Site Sync**
    - Multi-language UI support (i18n framework) and keeping `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` in sync.
11. **Testing, Unified DX, Observability & Diagnostics Bundle**
    - Modular test pyramid (unit, RPC contract, integration, automated CDP E2E), `pyproject.toml` (`ruff`, `mypy`/`pyright`, `pytest`), strict `tsconfig`, structured logging with log rotation/redaction, and one-click anonymized Diagnostics/Support Bundle export.
12. **Decky Store Compliance, Packaging, Supply-Chain Security & Release Automation**
    - `plugin.json` / Decky Store compliance, clean `install.sh`/`uninstall.sh`/upgrade lifecycle, binary checksum verification (`librespot`/`spotifyd`), dependency auditing (`pnpm audit`, `pip-audit`), Conventional Commits, and automated semantic releases (`CHANGELOG.md`).

## Constraints & Freedom

- **Full overhaul permitted:** Internal architecture, settings schema/format, and UI structure may all be refactored or redesigned from the ground up to reach the highest industry standard.
- **Hard platform boundaries remain:** SteamOS `deck` user space (UID 1000), Steam CEF Content Security Policy (no direct external image URLs), Decky Loader plugin runtime constraints, and SteamOS GamepadUI controller navigation.
