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

## 3. Error Handling, Resilience & Circuit Breakers

- What is the industry-standard approach for resilient async error handling, retry/backoff policies (especially for Spotify Web API 429s and network drops), and graceful degradation without crashing the Decky event loop?
- How should automatic circuit breakers protect the app when upstream services (Spotify Web API, LRCLIB, Steam CEF CDP) are degraded or unreachable?

## 4. Sleep/Wake, Concurrency & Graceful Lifecycle

- How should background `asyncio` tasks, timers, and subprocesses (`librespot`, `pactl`) be supervised so `_unload`, plugin reloads, and Steam Deck sleep/resume cycles leave zero zombie processes or leaked listeners?
- What state-machine pattern best handles Steam Deck sleep/wake transitions and Wi-Fi/Bluetooth reconnects?

## 5. Native Audio & System Integration (PipeWire / D-Bus / MPRIS)

- Can repeated `pactl` subprocess calls be replaced or minimized via native PipeWire/PulseAudio or D-Bus/MPRIS async bindings in SteamOS `deck` user space?
- How can hot-plug audio switching (Dock/HDMI, Bluetooth, USB) and `steamwebhelper`/`Chromium` UI-sound isolation be made deterministic?

## 6. Security, OAuth/Token Management & SteamOS Permissions

- How does Deckify's current OAuth PKCE flow, token refresh, and local token/secret storage compare against OAuth 2.0 for Native Apps (RFC 8252) and OWASP desktop/embedded guidelines?
- Are there any privilege, file-permission, subprocess injection, or IPC validation gaps in `main.py`, `py_modules/engine.py`, `py_modules/device.py`, or deployment scripts?
- How should local HTTP/proxy/CDP endpoints and cached assets (`~/.cache/deckify/images/`) be hardened against local tampering or path traversal?

## 7. Unified Local Storage, Caching & Eviction

- Should scattered JSON state files (`backup.py`, `stats.py`, `lyrics_offsets.py`, settings) and file caches (images, lyrics) be unified under a schema-versioned storage layer (e.g., SQLite + atomic JSON config) with bounded LRU/TTL eviction?

## 8. UI/UX, 10-Foot UI, Accessibility (a11y) & Controller Ergonomics

- What are the best practices for `@decky/ui` spatial navigation (`flow-children`, focus restoration, modal focus trapping) and React 19 performance in Steam CEF?
- Where do current components (`DeckifyExpandedModal.tsx`, `DeckifyOverlay.tsx`, `TvSplitView.tsx`, QAM sidebar) diverge from SteamOS GamepadUI design patterns, 10-foot TV UI legibility (contrast, font scaling, button-hint legends), and accessibility standards?
- How should UI state, optimistic updates, and image/lyrics caching be architected to eliminate UI lag and playback desynchronization?

## 9. Steam Deck Performance & Resource Footprint

- What is the current JS bundle size, memory footprint, background task CPU usage, and polling cadence on Steam Deck, and what budgets/targets should be enforced?
- How should Rollup bundle-splitting / lazy-loading and background task scheduling be structured to minimize battery and CPU impact?

## 10. Internationalization (i18n) & Documentation/Site Sync

- What lightweight i18n architecture fits a `@decky/ui` React plugin (e.g., typed translation keys, locale detection from SteamOS/Decky), and how should `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` stay synchronized?

## 11. Testing, Unified DX, Observability & Diagnostics Bundle

- How should the current tests (including large coupled suites like `src/index.test.tsx` 2,409 lines and `DeckifyExpandedModal.test.tsx` 2,036 lines) evolve into a modular test pyramid (unit, RPC contract tests, mocked Spotify/PipeWire integration tests, and automated CDP E2E tests)?
- How should Python/TS project tooling be standardized (`pyproject.toml` with `ruff`, `mypy`/`pyright`, `pytest`, strict `tsconfig`, GitHub Actions CI)?
- How can observability (structured logging, log rotation, correlation IDs across RPC calls, redacted sensitive fields, and a one-click anonymized Support/Diagnostics Bundle export) be standardized?

## 12. Decky Store Compliance, Packaging, Supply-Chain Security & Release Automation

- What is required for full Decky Plugin Store compliance (`plugin.json`, `install.sh`/`uninstall.sh` idempotency, binary download/checksum verification for `librespot`/`spotifyd`)?
- What supply-chain and release automation practices should be adopted (`pnpm audit`, `pip-audit`, license checks, Conventional Commits, automated `CHANGELOG.md` and GitHub Release packaging)?
