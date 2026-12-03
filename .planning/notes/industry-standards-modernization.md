---
title: Industry Standards Modernization Scope
date: 2026-12-03
context: Captured from /gsd-explore session after v0.7 Phase 28 completion
---

# Industry Standards Modernization Scope

## Goal

Run a comprehensive, full-stack research session to benchmark Deckify against modern industry standards and translate the findings into a prioritized GSD roadmap with concrete improvement phases.

## Four Pillars in Scope

1. **Architecture, Code Quality & Error Handling (Python + TypeScript)**
   - Modularity, separation of concerns, strict typing, structured error handling, state synchronization, and elimination of monolithic files/patterns.
2. **Security, OAuth/Token Management & SteamOS Permissions**
   - PKCE/OAuth token lifecycle, secure local credential storage in `deck` user space, subprocess/PipeWire isolation, CSP compliance, and input/IPC validation.
3. **UI/UX, Controller Navigation & SteamOS GamepadUI Standards**
   - Spatial navigation reliability (`flow-children`), focus management/traps, component design consistency, accessibility, responsiveness, and SteamOS GamepadUI conventions.
4. **Testing, CI/CD, Observability & Release Process**
   - Unit/integration/E2E (CDP) test coverage, automated CI/CD gates, structured logging/diagnostics, and reproducible build/release workflows.

## Constraints & Freedom

- **Full overhaul permitted:** Internal architecture, settings schema/format, and UI structure may all be refactored or redesigned from the ground up to reach the highest industry standard.
- **Hard platform boundaries remain:** SteamOS `deck` user space (UID 1000), Steam CEF Content Security Policy (no direct external image URLs), Decky Loader plugin runtime constraints, and SteamOS GamepadUI controller navigation.
