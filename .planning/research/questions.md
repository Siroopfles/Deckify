# Research Questions: Industry Standards Modernization

Captured: 2026-12-03 (via `/gsd-explore`)
Context: Full-stack benchmark of Deckify against industry standards, with **zero feature loss** and full freedom to refactor internal architecture, settings format, and UI structure within SteamOS/Decky Loader constraints.

## 1. Domain Architecture, Monolith Decomposition & Dead-Code Cleanup

- How should the largest monoliths (`py_modules/cdp_bridge.py` 3,142 lines, `main.py` 2,778 lines, `src/components/DeckifyExpandedModal.tsx` 2,759 lines, `py_modules/rpc_library.py` 2,525 lines, `src/index.tsx` 2,145 lines, `py_modules/rpc_playback.py` 1,639 lines, `py_modules/mpris.py` 1,425 lines) and the flat 25+ `py_modules/` directory be decomposed into clean domain modules/plugins without losing any existing features?
- What is the cleanest plugin/feature-module pattern in Python + React so optional/secondary features (`eco`, `soundtrack`, `romanize`/`cjk_tables`, `spectrum`, `equalizer`, `dock`, `cdp_bridge`, `mpris`) register cleanly without bloating core `Plugin` or `index.tsx`?
- Where does dead code, duplicated logic, or obsolete fallback code exist across Python and TypeScript?

## 2. End-to-End Type Safety & Python ↔ TypeScript RPC Contracts

- What is the best industry-standard pattern for typed RPC contracts between a Python backend and TypeScript frontend in a Decky plugin (e.g., Pydantic/dataclass schemas generating TypeScript types or JSON Schema, runtime payload validation, versioned settings migration)?
- How should `main.py` and `src/` share a single source of truth for RPC method names, request/response shapes, and error envelopes?

## 3. Error Handling, Resilience & Tooling Modernization

- What is the industry-standard approach for resilient async error handling, retry/backoff policies (especially for Spotify Web API 429s and network drops), and graceful degradation without crashing the Decky event loop?
- Which modern static-analysis and build-tooling gates should be adopted (`ruff`, `mypy`/`pyright` strictness, `tsconfig` strict flags, Rollup bundle-splitting / lazy-loading tabs in GamepadUI)?

## 4. Security, OAuth/Token Management & SteamOS Permissions

- How does Deckify's current OAuth PKCE flow, token refresh, and local token/secret storage compare against OAuth 2.0 for Native Apps (RFC 8252) and OWASP desktop/embedded guidelines?
- Are there any privilege, file-permission, subprocess injection, or IPC validation gaps in `main.py`, `py_modules/engine.py`, `py_modules/device.py`, or deployment scripts?
- How should local HTTP/proxy/CDP endpoints and cached assets (`~/.cache/deckify/images/`) be hardened against local tampering or path traversal?

## 5. UI/UX, Controller Navigation & SteamOS GamepadUI Standards

- What are the best practices for `@decky/ui` spatial navigation (`flow-children`, focus restoration, modal focus trapping) and React 19 performance in Steam CEF?
- Where do current components (`DeckifyExpandedModal.tsx`, `DeckifyOverlay.tsx`, `TvSplitView.tsx`, QAM sidebar) diverge from SteamOS GamepadUI design patterns, accessibility, or responsive layout standards (handheld 1280x800 vs. living-room TV 1080p/4K)?
- How should UI state, optimistic updates, and image/lyrics caching be architected to eliminate UI lag and playback desynchronization?

## 6. Steam Deck Performance & Resource Footprint

- What is the current JS bundle size, memory footprint, background task CPU usage, and polling cadence on Steam Deck, and what targets/budgets should be enforced?
- How should image caching, lyrics caching, and background timers (volume, MPRIS, spectrum, eco, CDP) be bounded and scheduled to minimize battery/CPU impact?

## 7. Testing, CI/CD & Observability

- How should the current tests (including large coupled suites like `src/index.test.tsx` 2,409 lines and `DeckifyExpandedModal.test.tsx` 2,036 lines) evolve into a modular test pyramid (unit, RPC contract tests, mocked Spotify/PipeWire integration tests, and automated CDP E2E tests)?
- What CI/CD pipeline (GitHub Actions: `ruff`, `mypy`/`pyright`, `eslint`, `vitest`, `unittest`, bundle verification, security scanning, automated release packaging) should be established?
- How can observability (structured logging, log rotation, correlation IDs across RPC calls, redacted sensitive fields, and self-diagnostic health checks) be standardized for easier debugging on Steam Deck / Steam Machine?
