# Project Research Summary

**Project:** Deckify (`v0.2-beta` Industry Standards Modernization)
**Domain:** SteamOS / Decky Loader Spotify Client Plugin (Python 3.11+ Backend + React 19 / TypeScript CEF Frontend)
**Researched:** 2026-12-03
**Confidence:** HIGH

## Executive Summary

Deckify is a feature-complete SteamOS Decky Loader plugin (30 shipped phases across `v0.7`) that runs a dual-process architecture inside Valve's GamepadUI: a React 19 / `@decky/ui` frontend inside Steam's Chromium Embedded Framework (CEF) and a Python 3.11+ backend inside Decky's `plugin_loader`, bridged by `@decky/api` RPC. While functionally rich, the codebase has accumulated 7 major monoliths (1,545–3,314 LOC each), implicit `common._MAIN_MODULE` global coupling, 100+ scattered inline `callable()` bindings, unversioned JSON persistence, and minimal open-source/CI governance. Experts build production Decky plugins by keeping the Python runtime 100% pure stdlib (zero compiled C-extensions), compiling the frontend into a single `dist/index.js` bundle, and isolating volatile OS/client integrations behind strict domain boundaries and runtime kill-switches.

The recommended modernization approach executes a **zero-feature-loss** structural transformation across all **51 pillars** and **GitHub environment setup** while strictly enforcing Deckify's **8 Hard Platform Invariants**. Rather than rewriting from scratch or dropping secondary capabilities (`eco`, `soundtrack`, `romanize`/`cjk_tables`, `spectrum`, `equalizer`, `dock`, `cdp_bridge`, `mpris`, `lyrics_offsets`, `backup`, `stats`, `chords`, `SilentBanner`, `TvSplitView`), we reorganize `py_modules/` and `src/` into clean domain, integration, and feature-module packages; introduce build-time JSON Schema codegen (`contracts/`) driving pure-Python + Valibot/TS contracts; replace ad-hoc playback flags with a deterministic `PlaybackStateMachine` (SSOT); and consolidate scattered JSON caches into SQLite (WAL mode) plus atomic JSON config.

The primary risks are SteamOS-specific runtime traps that local unit tests mask: breaking the `deck` (UID 1000) vs. `_root` permission split, leaking Decky's `LD_LIBRARY_PATH` into child processes, triggering `KeyError: '_'` via `sys.modules[__name__]`, breaking CEF's Content Security Policy or single-bundle loader, dropping `@decky/ui` spatial focus in virtualized lists, muting `steamwebhelper`/`Chromium` UI sounds in PipeWire, and causing HTTP 429 storms or split-brain playback states. We mitigate these by centralizing process/audio/image/RPC boundaries, enforcing custom ESLint and `bandit`/`semgrep` guardrails in CI, and gating every milestone on live Steam Machine verification (`scripts/steam-machine-test.ps1` + `scripts/steam-cdp-verify.mjs`).

## Key Findings

### Recommended Stack

Deckify's stack is governed by two hard sandbox rules: **zero compiled C-extensions in the shipped Python runtime** (no `pydantic-core`, `orjson`, or Cython D-Bus bindings on SteamOS) and **a single-file frontend bundle** (`dist/index.js` via `@decky/rollup`, no `manualChunks` or network `React.lazy`). Heavy analysis, codegen, and fuzzing tools live exclusively in dev/CI dependencies. See [STACK.md](file:///C:/Users/djdje/Deckify/.planning/research/STACK.md).

**Core technologies:**
- **Python 3.11+ stdlib + `sqlite3` (WAL) + Atomic JSON:** Pure-Python runtime (`dataclasses`, `asyncio.TaskGroup`, `ctypes`, `socket`+`struct` D-Bus) guarantees zero ABI breakage across Decky Python 3.11–3.14 while replacing scattered JSON caches with ACID transactions.
- **TypeScript 5.9.3 + React 19 + `@decky/ui` (`4.11.1`) / `@decky/api` (`1.1.3`):** Existing frontend core, tightened with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` and wrapped in a single typed `rpcClient.ts`.
- **Valibot (`^1.0.0`) & `@tanstack/react-virtual` (`^3.13.x`):** Minimal runtime additions to `dist/index.js`—Valibot (`~1.4 kB` gzipped vs Zod `~4–14 kB`) validates RPC/settings payloads, and TanStack Virtual (`useFlushSync: false`) delivers 60fps virtualized 1,000+ track lists.
- **Custom Typed `useTranslation()` Hook (`~1 kB`) + `Intl`:** Replaces `i18next` (`~15 kB`) with compile-time key safety and CI missing-key checks.
- **Dev/CI Quality & Security Toolchain (`pyproject.toml`):** `ruff` (`^0.17.6`), `mypy` (`^2.4.1`), `pytest` + `pytest-asyncio` + `pytest-cov`, `hypothesis` (`^6.170.27`), `fast-check` (`^4.11.0`), `mutmut` (`^3.10.0`), `@stryker-mutator/vitest-runner` (`^10.1.1`), `bandit`, `semgrep`, `gitleaks`, `pip-audit`, `pnpm audit`, `git-cliff`, and `actions/attest-build-provenance`.

### Expected Features

The modernization scope encompasses **51 pillars** across Groups A–I plus **Group J (Full GitHub Environment & Community Setup)**, all governed by a non-negotiable **Zero-Feature-Loss** baseline preserving all 18+ existing user-facing capabilities behind bounded modules and runtime kill-switches. See [FEATURES.md](file:///C:/Users/djdje/Deckify/.planning/research/FEATURES.md).

**Must have (table stakes for `v0.2-beta`):**
- **Group A & I Core (Pillars 1–6, 48, 51):** Monolith decomposition into `py_modules/{contracts,core,domains,integrations,features}/` and `src/{contracts,core,app,features,shared}/`; end-to-end typed RPCs; deterministic Playback FSM; schema-driven settings (`v1 -> v2`); subsystem kill-switches; unified SQLite + atomic JSON storage; license attribution.
- **Group B Core (Pillars 7–10, 12):** Structured `{ ok, data, error }` envelopes + circuit breakers; token-bucket Spotify rate-limit priority queue; frontend `AbortController` / debouncing; `TaskGroup` sleep/wake lifecycle; PipeWire `steamwebhelper` isolation.
- **Group C & J (Pillars 15–18 + Group J):** OAuth/PKCE & `_root` least-privilege audit; `bandit`/`semgrep`/`gitleaks` SAST; log redaction + 1-click Factory Reset; ADRs; full `.github/` community health files, issue/PR templates, Dependabot, and branch rulesets.
- **Group D/E/H Core (Pillars 19, 24, 27, 29, 30, 43, 50):** Spatial nav (`flow-children="horizontal"`) + 10-foot TV UI; React Error Boundaries; modular unit/contract/VCR/CDP test pyramid; `pyproject.toml` + custom ESLint rules; Decky Store compliance + 1-click Diagnostics Zip; live Steam Machine canary.

**Should have (differentiators & `v0.3-rc` hardening):**
- **Zero-Poll Event-First Mode (Pillar 8):** `librespot --onevent` (`<5ms` `AF_UNIX` push) dropping idle Web API polling near zero.
- **Audio DSP, Connect Handoff & Watchdogs (Pillars 11, 13, 14, 40):** Self-healing watchdogs, ReplayGain/buffer tuning, external Connect yield/reclaim, zero-sink auto-pause.
- **UI/UX Polish, Virtualization, CSS Loader & i18n (Pillars 20–23, 41–42, 44–45):** 60fps focus-pinned virtualized lists, semantic CSS vars + dynamic album accent, CEF/Python GC profiling, typed i18n, `bannerBus.ts` toast deduplication.
- **Offline Continuity, Quotas & SteamOS Depth (Pillars 31–32, 34–39):** Offline mutation outbox, N+1 prefetch, checksummed `backup.py`, SSD wear-leveling quotas, Game/Desktop parity, chord conflict checks, `vdf_parser.py` hysteresis, Dock TV hot-swap.
- **Advanced Verification (Pillars 25–26, 28, 47, 49):** Chaos/24h soak tests, `hypothesis`/`fast-check` fuzzing, Steam Beta CDP matrix, CI perf benchmarks, formal deprecation policy.

**Defer (`v1.0+` — P3):**
- **Mutation Testing Gates (Pillar 46):** Scope `mutmut` and Stryker to critical core modules (FSM, OAuth, rate limiter, parsers) in nightly/release gates rather than blocking every PR.
- **Post-Beta Feature Backlog:** `SCROBBLE-01`, `LOCAL-01`, `VOICE-01`, `MULTI-01` (enabled cleanly by Pillar 51's plug-and-play `features/` layout).

### Architecture Approach

Deckify will keep Decky's required root entrypoints (`main.py` <250 LOC, `plugin.json`, `dist/index.js`, `bin/librespot`) while organizing all Python code directly under `py_modules/` (avoiding build-time copy drift and respecting Invariant #6) and all TypeScript under `src/`. An explicit `AppContext` DI container and `FeatureRegistry` replace `common._MAIN_MODULE`, while a single `src/core/rpcClient.ts` replaces 100+ scattered `callable()` bindings. See [ARCHITECTURE.md](file:///C:/Users/djdje/Deckify/.planning/research/ARCHITECTURE.md).

**Major components:**
1. **`py_modules/contracts/` & `contracts/`:** Single source of truth (stdlib `dataclasses` → JSON Schema → generated TS types, Valibot schemas, and pure-Python validators) + versioned settings schema.
2. **`py_modules/core/` & `py_modules/domains/`:** `AppContext`, `TaskSupervisor`, `FeatureRegistry` (with kill-switches), `PlaybackStateMachine`, `Storage` (SQLite WAL + atomic JSON), `Resilience` (token-bucket + circuit breakers), and domain services (`library`, `playlist`, `queue`, `discovery`, `radio`, `search`, `connect`, `lyrics`).
3. **`py_modules/integrations/` & `py_modules/features/`:** Isolated external boundaries (`cdp/` split into transport + 5 domain adapters, `engine/`, `pipewire/sink_router.py`, `dbus/wire_codec.py`, `image_proxy.py`) and kill-switchable `FeatureModule` packages (`mpris`, `equalizer`, `dock`, `soundtrack`, `eco`, `spectrum`, `romanize`, `stats`, `backup`, `input_chords`, `lyrics_offsets`, `sleep_timer`).
4. **`src/{core,app,features,shared}/`:** `rpcClient.ts`, `playbackStore.ts`, `settingsStore.ts`, `bannerBus.ts`, `themeBus.ts`, `i18n.ts`, top-level Decky surfaces (`qam/`, `modal/`, `overlay/`, `tv/`), feature-sliced tabs, and shared primitives (`DeckifyImage.tsx`, `VirtualList.tsx`, `ErrorBoundary.tsx`).

**8 Hard Platform Invariants (Enforced Architecturally):**
1. **UID 1000 `deck` user space** via centralized `core/paths.py` & `core/process.py` (`runuser -u deck` + `os.chown`).
2. **Steam CEF CSP** via `DeckifyImage.tsx` + `image_proxy.py` Base64 Data URIs + ESLint ban on raw `<img src="http...">`.
3. **GamepadUI spatial navigation** via `flow-children="horizontal"` ESLint rule + focus-pinned `VirtualList` + modal focus trap/restore.
4. **`LD_LIBRARY_PATH` stripping** at `main.py` top and inside `core/process.py` for every child/worker process.
5. **`__name__ == "_"` sandbox** via `sys.modules.get(__name__)` and `AppContext` DI (zero `common._MAIN_MODULE`).
6. **No `bin/py_modules/`** enforced by `deploy.sh` and CI packaging checks.
7. **`steamwebhelper` / `Chromium` PipeWire isolation** enforced in `pipewire/sink_router.py` hard deny-list.
8. **Spotify rate-limit discipline** enforced by `core/resilience.py` token-bucket priority queue + `--onevent` push.

### Critical Pitfalls

1. **Breaking `deck` (UID 1000) vs. `_root` Split & `mpris.py --worker` Paths** — Centralize all UID-1000 execution and `os.chown` in `core/process.py`; keep `"_root"` in `plugin.json` unless `input_watch.py` is migrated off `hidraw`; test `mpris.py --worker` standalone in CI.
2. **Silent Feature Loss via `common._MAIN_MODULE` Removal** — Build a complete Feature Parity & RPC Inventory Matrix before moving files; replace wildcard imports with `AppContext` and migrate all 846 Python + 475 Vitest tests without deleting assertions.
3. **Decky Sandbox & C-Extension Traps (`__name__ == "_"`, `LD_LIBRARY_PATH`, `pydantic-core`)** — Keep runtime Python 100% pure stdlib, pop `LD_LIBRARY_PATH` in `main.py` and every worker env, and assert `bin/` contains only native binaries.
4. **CEF CSP Bypass, Rollup Chunking Failures & Virtualized Focus Loss** — Route all images through `DeckifyImage.tsx`, keep single-bundle `dist/index.js` (`inlineDynamicImports: true`) with deferred tab mounting, and use focus-pinned overscan in `VirtualList.tsx`.
5. **`steamwebhelper` UI-Sound Muting & Playback FSM Split-Brain / 429 Storms** — Route all sink-input lookups through `sink_router.py` deny-listing `steamwebhelper`/`Chromium`; enforce monotonic `seq` + `source_priority` (`onevent > cdp > web_api > optimistic`) + post-seek suppression windows in `PlaybackFSM`.

See [PITFALLS.md](file:///C:/Users/djdje/Deckify/.planning/research/PITFALLS.md) for the full pitfall-to-phase mapping and "Looks Done But Isn't" checklist.

## Implications for Roadmap

Based on dependencies, architectural boundaries, and pitfall prevention, the modernization maps cleanly into **7 sequential phases** covering all **51 pillars** and **Group J**:

### Phase 1: Foundation, Directory Layout & Monolith Decomposition
**Rationale:** Directory structure (Pillar 51) and monolith decomposition (Pillar 1) must land first so every subsequent contract, state-machine, resilience, and test change goes into its permanent home without merge churn.
**Delivers:** Target `py_modules/` + `src/` + `contracts/` + `tests/` + `docs/adr/` layout; `AppContext` DI container; `FeatureRegistry` with runtime kill-switches; centralized `core/process.py` (`LD_LIBRARY_PATH` + UID 1000); decomposed modules for all 7 monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`) with 100% zero feature loss; initial ADRs.
**Addresses:** Pillars 1, 5, 18, 51.
**Avoids:** Pitfalls 1, 2, 3 (UID 1000 split, `common._MAIN_MODULE` feature loss, `--worker` breakage, `LD_LIBRARY_PATH`, `__name__ == "_"`).

### Phase 2: Contracts, Playback FSM, Settings Schema & Unified Storage
**Rationale:** Once modules have clean boundaries, establishing the cross-language RPC contract (Pillar 2), canonical Playback FSM (Pillar 3), settings schema (Pillar 4), and crash-safe SQLite/atomic JSON storage (Pillars 6, 33) creates the typed backbone required by resilience and frontend phases.
**Delivers:** `py_modules/contracts/` codegen emitting `contracts/*.schema.json`, `src/contracts/rpc.ts`, Valibot guards, and pure-Python validators (`codegen --check` in CI); deterministic `PlaybackStateMachine` + frontend `playbackStore.ts`; `settings.json` `v1 -> v2` migration + deprecation policy; SQLite WAL database + `temp + fsync + os.replace` atomic writer.
**Addresses:** Pillars 2, 3, 4, 6, 33, 49.
**Avoids:** Pitfalls 4, 8 (runtime C-extensions in Decky sandbox, playback split-brain, corrupt JSON on power loss).

### Phase 3: Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening
**Rationale:** With contracts and FSM in place, wrap all external I/O (Spotify Web API, LRCLIB, CDP, `librespot`, PipeWire) in uniform error envelopes, rate-limit budgets, `TaskGroup` supervision, and audio-routing invariants.
**Delivers:** `{ ok, data, error }` RPC envelopes + circuit breakers; token-bucket priority queue + `--onevent` event-first mode; frontend `AbortController` / input coalescing; `asyncio.TaskGroup` sleep/wake lifecycle + self-healing watchdogs; `pipewire/sink_router.py` (`steamwebhelper` isolation), `librespot`/DSP/ReplayGain/EQ tuning, multi-device Connect handoff, and zero-sink auto-pause.
**Addresses:** Pillars 7, 8, 9, 10, 11, 12, 13, 14, 40.
**Avoids:** Pitfalls 7, 8 (muting Steam UI clicks, HTTP 429 storms, zombie `librespot`/`pactl` processes across sleep/wake).

### Phase 4: Security, Privacy, Decky Store Compliance & GitHub Environment
**Rationale:** Hardening security, privacy, Decky Store metadata, and open-source GitHub governance completes all `v0.2-beta` release-gating requirements before frontend polish and advanced verification.
**Delivers:** OAuth/PKCE & `_root` least-privilege audit, `0600` token perms, `127.0.0.1`/`AF_UNIX` binds, SHA-256 `librespot` checksums, `plugin.json`/`package.json` version sync; `bandit`, `semgrep`, `gitleaks`, `pip-audit`, `pnpm audit` in Husky + CI; log redaction + 1-click Factory Reset + Diagnostics Zip; `THIRD_PARTY_LICENSES` automation; full `.github/` community files (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, Issue/PR templates, `dependabot.yml`, `CODEOWNERS`, `git-cliff` + SLSA attestation, branch rulesets).
**Addresses:** Pillars 15, 16, 17, 30, 48 + Group J (GitHub Environment).
**Avoids:** Security & governance leaks (tokens in logs/diagnostics, unverified binary downloads, missing CVE disclosure path).

### Phase 5: Frontend Engineering, Controller UX, Performance & i18n
**Rationale:** With `rpcClient.ts`, `playbackStore.ts`, and `settingsStore.ts` stable, refactor the UI layer for 60fps GamepadUI performance, crash isolation, CSS Loader compatibility, and localization.
**Delivers:** Per-panel React Error Boundaries; `bannerBus.ts` toast deduplication; strict `flow-children="horizontal"` + modal focus trap/restore + `TvSplitView` 10-foot scaling + touch/mouse parity; `@tanstack/react-virtual` (`useFlushSync: false`, focus-pinned overscan) + skeleton/zero-CLS loaders + optimistic rollback; SteamOS semantic CSS vars + dynamic album accent + CDP visual regression; single-bundle `dist/index.js` budget + deferred tab mounting + CEF/Python GC leak fixes; typed `useTranslation()` i18n + `README`/`site` sync.
**Addresses:** Pillars 19, 20, 21, 22, 23, 41, 42, 43, 44, 45.
**Avoids:** Pitfalls 5, 6 (CEF CSP image breakage, Rollup chunking failures, virtualized list focus loss, notification fatigue).

### Phase 6: Data Integrity, Offline Continuity & SteamOS Hardware Depth
**Rationale:** Builds on Phase 2's SQLite store and Phase 3's lifecycle/audio layers to harden offline travel workflows, SSD longevity, and SteamOS hardware edge cases.
**Delivers:** SQLite-backed offline mutation queue + conflict resolution; battery/rate-limit-safe N+1 cover & lyrics prefetching; checksummed portable `backup.py`; disk quotas + RAM write coalescing; Game Mode vs. Desktop Mode detector; conflict-checked chord registry; `vdf_parser.py` / per-game soundtrack hysteresis; Dock/HDMI-CEC `TvSplitView` hot-swap.
**Addresses:** Pillars 31, 32, 34, 35, 36, 37, 38, 39.
**Avoids:** Travel-mode data loss, eMMC/NVMe SSD wear from frequent position flushes, AppID soundtrack flapping, chord collisions.

### Phase 7: Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary
**Rationale:** Finalizes the modular test pyramid, unifies contributor DX, and adds high-rigor verification (fuzzing, chaos, 24h soak, mutation testing, benchmarks, live canary) to certify `v0.2-beta` and `v0.3-rc` readiness.
**Delivers:** Split `tests/{unit,contract,integration,e2e}/` with offline VCR fixtures; `pyproject.toml` (`ruff`, `mypy`, `pytest`) + strict `tsconfig.json` + custom ESLint rules (`flow-children`, raw `<img>`, i18n); `hypothesis` + `fast-check` parser fuzzing; fault-injection chaos + 24h Steam Machine soak test; SteamOS/Steam Beta CDP compatibility matrix; CI performance benchmarks; scoped `mutmut` + Stryker mutation gates; deterministic `steam-machine-test` + `steam-cdp-verify` release canary.
**Addresses:** Pillars 24, 25, 26, 27, 28, 29, 46, 47, 50.
**Avoids:** Pitfall 9 (silent Steam Beta `cdp_bridge` breakage), weak assertions in core FSM/parsers, unverified live releases.

### Phase Ordering Rationale

- **Dependency chain:** `Pillar 51 (Layout) -> Pillar 1 (Decomposition) -> Pillar 2 (Contracts) & Pillar 3 (FSM) -> Phase 3 (Resilience/Lifecycle) -> Phase 5/6 (Frontend/Platform) -> Phase 7 (Full Verification Pyramid)`.
- **Early risk elimination:** Phases 1–3 neutralize the highest-severity SteamOS pitfalls (`_root` vs UID 1000, `LD_LIBRARY_PATH`, `common._MAIN_MODULE`, `steamwebhelper` muting, 429 storms) before UI polish or new storage features are layered on top.
- **Beta gate alignment:** Completing Phases 1–4 (plus core parts of Phase 5 & 7) satisfies every `v0.2-beta` release gate; Phases 5–7 complete all `v0.3-rc` hardening and `v1.0+` engineering excellence pillars.

### Research Flags

Phases likely needing deeper research/spikes during planning:
- **Phase 3 (PipeWire Native Bindings):** Spike whether `pulsectl` (`ctypes` against `libpulse.so.0`) works cleanly across SteamOS 3.5–3.7+ under Decky's environment vs. keeping a persistent `pactl subscribe` / `pw-mon` stream.
- **Phase 4 (`_root` Flag Audit):** Verify whether `input_watch.py` (`hidraw`/`evdev`) can migrate to a non-root SteamInput/udev path or must retain `"_root"` in `plugin.json` for Decky Store submission.
- **Phase 5 (`@tanstack/react-virtual` + `@decky/ui`):** Verify exact focus-pinning mechanics between TanStack Virtual (`useFlushSync: false`) and Valve's `GamepadNavigation` focus tree on live Steam CEF.
- **Phase 7 (`cdp_bridge` Compatibility Matrix):** Establish baseline Steam Stable vs. Beta `Platform.Registry` selector probes on the live Steam Machine.

Phases with standard, well-documented patterns (can skip `/gsd-plan-phase --research-phase`):
- **Phase 1 (Monolith Decomposition & ADRs):** AST/module boundaries are already mapped 1:1 in `ARCHITECTURE.md`.
- **Phase 2 (Contracts, FSM & SQLite/Atomic JSON):** Pure-Python `dataclasses` codegen, FSM, and SQLite WAL patterns are fully specified.
- **Phase 6 (Offline Queue, Quotas & Mode Detection):** Standard outbox, LRU quota, and env-detection patterns.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Verified against `package.json`, `rollup.config.js`, `tsconfig.json`, and Decky Loader sandbox constraints; versions confirmed on PyPI/npm/GitHub Marketplace. |
| Features | HIGH | Directly mapped 1:1 to all 51 pillars + Group J in `.planning/notes/industry-standards-modernization.md` and current `v0.7` feature set. |
| Architecture | HIGH | Grounded in direct AST/LOC inspection of all 7 monoliths and verified against all 8 Hard Platform Invariants. |
| Pitfalls | HIGH | Derived directly from observed codebase patterns (`common._MAIN_MODULE`, `plugin.json` `_root`, `pactl` targets, `cdp_bridge.py`) and live SteamOS constraints. |

**Overall confidence:** HIGH

### Gaps to Address

- **`pulsectl` vs. persistent `pactl subscribe`:** Needs a quick live SteamOS 3.5–3.7+ ABI spike in Phase 3 before committing to `ctypes` `libpulse.so.0` bindings.
- **`_root` flag in `plugin.json`:** Needs explicit verification in Phase 4 on whether `hidraw`/`evdev` chord watching requires `"_root"` or has a viable non-root alternative for Decky Store approval.
- **Steam Client Beta `Platform.Registry` drift:** Needs live CDP selector canary checks in Phase 7 to keep `cdp/` adapters resilient across Steam Client updates.

## Sources

### Primary (HIGH confidence)
- Repository baseline & AST inspection: `main.py`, `py_modules/*.py`, `src/*.tsx`, `plugin.json`, `package.json`, `tsconfig.json`, `eslint.config.js`, `rollup.config.js`, `.github/workflows/*.yml`
- Authoritative specification: [industry-standards-modernization.md](file:///C:/Users/djdje/Deckify/.planning/notes/industry-standards-modernization.md) (51 pillars, Zero-Feature-Loss rule, 8 Hard Platform Invariants)
- Research outputs: [STACK.md](file:///C:/Users/djdje/Deckify/.planning/research/STACK.md), [FEATURES.md](file:///C:/Users/djdje/Deckify/.planning/research/FEATURES.md), [ARCHITECTURE.md](file:///C:/Users/djdje/Deckify/.planning/research/ARCHITECTURE.md), [PITFALLS.md](file:///C:/Users/djdje/Deckify/.planning/research/PITFALLS.md)
- Official tool docs: TanStack Virtual (`v3.x` React 19 `useFlushSync`), StrykerJS (`@stryker-mutator/vitest-runner >=10.1.1`), Valibot, PyPI (`ruff`, `mypy`, `hypothesis`, `mutmut`, `pulsectl`), npm (`fast-check`), GitHub Actions (`gitleaks-action@v3`, `bandit-action@v1`, `gh-action-pip-audit@v1.1.0`, `git-cliff-action@v4`)

### Secondary (MEDIUM confidence)
- Decky Loader Plugin Store submission guidelines (`deckbrew.xyz` / SteamDeckHomebrew)
- OAuth 2.0 for Native Apps (RFC 8252) & OWASP Desktop/Embedded Security Guidelines
- GitHub Community Health Files & Dependabot best practices (`docs.github.com`)

---
*Research completed: 2026-12-03*
*Ready for roadmap: yes*
