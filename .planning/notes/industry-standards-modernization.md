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

## Pillars in Scope

1. **Domain Architecture, Modularization & Dead-Code Cleanup (Python + TypeScript)**
   - Decompose monoliths into cohesive domain layers/plugins, remove dead code, and decouple UI presentation from state/RPC logic.
2. **End-to-End Type Safety & RPC Contracts**
   - Typed schema/contract validation and shared type generation between Python backend RPC methods and TypeScript frontend callers.
3. **Error Handling & Resilience**
   - Structured error envelopes, retry/backoff policies (Spotify 429s, network drops), and event-loop safety.
4. **Security, OAuth/Token Management & SteamOS Permissions**
   - PKCE/OAuth token lifecycle, secure local credential storage in `deck` user space, subprocess/PipeWire isolation, CSP compliance, and input/IPC validation.
5. **UI/UX, Controller Navigation & SteamOS GamepadUI Standards**
   - Spatial navigation reliability (`flow-children`), focus management/traps, component design consistency, accessibility, responsiveness (handheld 1280x800 vs. TV 1080p/4K), and SteamOS GamepadUI conventions.
6. **Testing, CI/CD, Observability & Release Process**
   - Modular unit/integration/E2E (CDP) test pyramid, modern dev-tooling (`ruff`, `mypy`/`pyright`, strict `tsconfig`, bundle-splitting), automated CI/CD gates, structured logging/diagnostics, and reproducible builds.
7. **Steam Deck Performance & Resource Footprint**
   - Bundle size optimization, polling frequency tuning, image/memory cache bounds, and background CPU usage.

## Constraints & Freedom

- **Full overhaul permitted:** Internal architecture, settings schema/format, and UI structure may all be refactored or redesigned from the ground up to reach the highest industry standard.
- **Hard platform boundaries remain:** SteamOS `deck` user space (UID 1000), Steam CEF Content Security Policy (no direct external image URLs), Decky Loader plugin runtime constraints, and SteamOS GamepadUI controller navigation.
