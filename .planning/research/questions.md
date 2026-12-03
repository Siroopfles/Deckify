# Research Questions: Industry Standards Modernization

Captured: 2026-12-03 (via `/gsd-explore`)
Context: Full-stack benchmark of Deckify against industry standards, with full freedom to refactor internal architecture, settings format, and UI structure within SteamOS/Decky Loader constraints.

## 1. Architecture, Code Quality & Error Handling (Python + TypeScript)

- Where are the biggest structural bottlenecks, god-objects, or tight couplings in `main.py`, `py_modules/*.py`, `src/index.tsx`, and `src/components/*.tsx`?
- How should the Python backend and TypeScript frontend be structured using modern patterns (e.g., typed RPC contracts/schemas, state machines or store patterns, dependency injection, strict `mypy`/`pyright` + `tsconfig` strictness)?
- What is the industry-standard approach for resilient async error handling, retry/backoff policies (especially for Spotify Web API 429s and network drops), and graceful degradation without crashing the Decky event loop?
- If the settings format is redesigned, what schema validation and migration pattern (e.g., versioned JSON schema / Pydantic / Zod) best fits a Decky plugin?

## 2. Security, OAuth/Token Management & SteamOS Permissions

- How does Deckify's current OAuth PKCE flow, token refresh, and local token/secret storage compare against OAuth 2.0 for Native Apps (RFC 8252) and OWASP desktop/embedded guidelines?
- Are there any privilege, file-permission, subprocess injection, or IPC validation gaps in `main.py`, `py_modules/engine.py`, `py_modules/device.py`, or deployment scripts?
- How should local HTTP/proxy/CDP endpoints and cached assets (`~/.cache/deckify/images/`) be hardened against local tampering or path traversal?

## 3. UI/UX, Controller Navigation & SteamOS GamepadUI Standards

- What are the best practices for `@decky/ui` spatial navigation (`flow-children`, focus restoration, modal focus trapping) and React 19 performance in Steam CEF?
- Where do current components (`DeckifyExpandedModal.tsx`, `DeckifyOverlay.tsx`, QAM sidebar) diverge from SteamOS GamepadUI design patterns, accessibility, or responsive layout standards (handheld 1280x800 vs. living-room TV 1080p/4K)?
- How should UI state, optimistic updates, and image/lyrics caching be architected to eliminate UI lag and playback desynchronization?

## 4. Testing, CI/CD, Observability & Release Process

- What is the current test coverage and quality across Python (`unittest`) and TypeScript (`vitest`), and how should it evolve toward an industry-standard test pyramid (unit, contract/RPC tests, mocked Spotify/PipeWire integration tests, and automated CDP E2E tests)?
- What CI/CD pipeline (GitHub Actions: linting, type-checking, unit/integration tests, bundle verification, security scanning, automated release packaging) should be established?
- How can observability (structured logging, log rotation, correlation IDs across RPC calls, redacted sensitive fields, and self-diagnostic health checks) be standardized for easier debugging on Steam Deck / Steam Machine?
