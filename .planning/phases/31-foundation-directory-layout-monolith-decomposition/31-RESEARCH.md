# Phase 31: Foundation, Directory Layout & Monolith Decomposition - Research

**Researched:** 2026-12-03
**Domain:** Python 3.11–3.14 & TypeScript/React 19 Decky Loader plugin architecture, Dependency Injection, Feature Registry kill-switches, MADR ADRs
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Relocate **both** the 7 decomposed monoliths and the existing smaller standalone backend modules (`eco.py`, `soundtrack.py`, `equalizer.py`, `dock.py`, `stats.py`, `backup.py`, `spectrum.py`, `romanize.py`, `cjk_tables.py`, etc.) into `py_modules/{core,domains,integrations,features}/` in Phase 31 so the target directory layout is complete in one pass — **Reversibility:** `costly` — moving modules back touches imports across the entire backend and test suite.
- **D-02:** Preserve all Decky Loader root entrypoints (`main.py`, `plugin.json`, `dist/index.js`, `bin/librespot`) intact and keep `bin/` strictly free of `py_modules/` shadowing.
- **D-03:** Eliminate `common._MAIN_MODULE` and wildcard imports (`from ... import *`) completely in favor of explicit `AppContext` dependency injection.
- **D-04:** Apply **conservative, verified dead-code removal**: only remove demonstrably unused functions, dead branches, and duplicated helpers verified by static analysis and test coverage; preserve all active fallbacks and zero-feature-loss capabilities.
- **D-05:** Maintain temporary **thin re-export shims** at legacy import paths (e.g., `py_modules/cdp_bridge.py`, `py_modules/rpc_playback.py`, `src/components/DeckifyExpandedModal.tsx`) during decomposition so all existing `846` Python `unittest` and `475` Vitest tests remain green as a golden-master safety net; clean up shims once verified (either at the end of Phase 31 or in Phase 37 alongside `TEST-01`).
- **D-06:** Create the `tests/{unit,contract,integration,e2e}/` directory structure in Phase 31 and place **new** Phase 31 tests there, while leaving existing coupled test monoliths (`src/index.test.tsx`, `DeckifyExpandedModal.test.tsx`, etc.) intact until Phase 37 (`TEST-01`).
- **D-07:** Expose runtime kill-switches for all 12 optional/volatile subsystems (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`, `input_chords`, `sleep_timer`) **both** in `settings.json` (backend config) and as user-facing toggles under a *Modules / Advanced* section in `SettingsTab`.
- **D-08:** Toggling a kill-switch takes effect **live at runtime** via `start()` / `stop()` lifecycle hooks on `FeatureRegistry` without requiring a Decky plugin reload or restart.
- **D-09:** Use **fail-open + session quarantine** for optional subsystem crashes: wrap each feature's `start()`, `stop()`, and runtime hooks in isolated `try/except` boundaries; on crash, quarantine/disable only that feature for the session, log the error via `decky.logger.error`, expose the fault status in `FeatureRegistry` / `SettingsTab` (with an optional single toast notification), and keep core playback unaffected.
- **D-10:** Author initial ADRs in `docs/adr/` using the **full MADR format** (including Status, Date, Context & Problem Statement, Decision Drivers, Considered Options, Decision Outcome, Consequences, and Pros/Cons per option) covering all core platform invariants: Base64 CSP proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire isolation, CDP bridge (`Platform.Registry`), and Decky `__name__ == "_"` sandbox handling.

### the agent's Discretion
- **UI presentation for disabled modules:** Choose the cleanest SteamOS GamepadUI spatial-navigation behavior when an optional feature is disabled via kill-switch (e.g., hiding related tabs/widgets so no dead D-pad focus targets remain, while showing status/toggles in `SettingsTab`).

### Folded Todos
- **Monolith decomposition and dead-code inventory** (`.planning/todos/pending/monolith-decomposition-inventory.md`, `resolves_phase: 31`): Folded into Phase 31 as the starting responsibility/dependency/dead-code inventory for the 7 monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`).

</user_constraints>

## Project Constraints (from GEMINI.md)

- **Steam CEF Content Security Policy (CSP):** External image URLs (`https://i.scdn.co/`) are blocked in Steam GamepadUI; all cover art must be proxied/cached as Base64 Data URIs (`data:image/...`). [VERIFIED: GEMINI.md]
- **SteamOS GamepadUI Spatial Navigation:** Horizontal button groups MUST use `flow-children="horizontal"` (never `flow-children="row"`); styled `<DialogButton>` requires `onGamepadFocus`/`onGamepadBlur` or `DeckifyPillButton`; modals must trap and restore focus without dead D-pad targets. [VERIFIED: GEMINI.md, eslint.config.js:40-49]
- **SteamOS Environment & Pure-Stdlib Python:** Runs as `deck` (UID 1000) on SteamOS 3.5–3.7+. Do NOT ship compiled Python C-extensions; keep Python backend pure-stdlib. [VERIFIED: GEMINI.md, REQUIREMENTS.md:111]
- **Process Environment Isolation:** `os.environ.pop("LD_LIBRARY_PATH", None)` is mandatory before launching subprocesses (`librespot`, `spotifyd`, `pactl`). [VERIFIED: GEMINI.md, main.py:29, py_modules/common.py:42]
- **Decky Loader Module Sandbox:** `main.py` runs with `__name__ == "_"`; always use `sys.modules.get(__name__)`, never `sys.modules[__name__]`. [VERIFIED: GEMINI.md, main.py:72]
- **Remote Directory Cleanliness:** Never place duplicate `py_modules/` under `bin/`. [VERIFIED: GEMINI.md]
- **PipeWire `steamwebhelper` Isolation:** Sink-input inspection/manipulation must explicitly ignore `steamwebhelper` and `"Chromium"` streams. [VERIFIED: GEMINI.md]
- **Pre-commit Gate:** `.husky/pre-commit` enforces `lint-staged` (ESLint), `tsc --noEmit`, `vitest run`, `rollup -c`, and `unittest discover -s tests -p "test_*.py"`. [VERIFIED: .husky/pre-commit:1-19]
- **Live Steam Machine Verification:** Hardware verification uses `scripts/steam-machine-test.ps1` / `.sh` and `scripts/steam-cdp-verify.mjs` (`node scripts/build-cdp-bundle.mjs`). [VERIFIED: GEMINI.md, .agents/skills/steam-machine-test/SKILL.md]

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| ARCH-01 | Repository uses clean, extensible domain layout (`py_modules/{contracts,core,domains,integrations,features}/`, `src/{contracts,core,app,features,shared}/`, `contracts/`, `tests/{unit,contract,integration,e2e}/`, `docs/adr/`) keeping Decky root entrypoints (`main.py`, `plugin.json`, `dist/index.js`, `bin/librespot`) intact and free of `bin/py_modules/`. | Complete file-by-file relocation map from current flat `py_modules/` (26 files) and `src/` into domain packages, preserving root entrypoints and Rollup single-bundle `dist/index.js`. |
| ARCH-02 | All 7 monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`) are decomposed into domain packages using `AppContext` DI (eliminating `common._MAIN_MODULE` and wildcard imports) with verified dead-code removal and 100% feature parity. | Verified `_MAIN_MODULE` / `_get_main_attr` / `import *` inventory (only 4 call sites), per-monolith decomposition boundaries, and module-alias shim strategy keeping all 846 Python + 475 Vitest tests green. |
| ARCH-03 | All optional/volatile subsystems (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`, `input_chords`, `sleep_timer`) register via `FeatureRegistry` with runtime kill-switches so any subsystem can be disabled without degrading core playback. | `FeatureRegistry` lifecycle design (`register`, `start`, `stop`, `set_enabled`, session quarantine), `DEFAULT_SETTINGS["feature_kill_switches"]`, RPC endpoints, and `SettingsTab` *Modules / Advanced* UI integration. |
| GOV-01 | Architecture Decision Records (`docs/adr/` covering Base64 CSP proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` isolation, CDP bridge, and `__name__ == "_"`) are documented. | Full MADR template structure and exact codebase citations for all 5 ADRs (`0001`–`0005`) plus `docs/adr/README.md` index. |
</phase_requirements>

## Summary

Phase 31 establishes Deckify's target modular architecture without altering user-facing behavior (Zero Feature Loss). Currently, the backend consists of `main.py` (3,052 lines) [VERIFIED: filesystem] plus 26 flat files under `py_modules/`, coupled together via `from py_modules import *` (`main.py:39`) and `common._MAIN_MODULE = sys.modules.get(__name__)` (`main.py:72`). Similarly, the frontend is anchored by `src/index.tsx` (2,279 lines) and `src/components/DeckifyExpandedModal.tsx` (2,918 lines) [VERIFIED: filesystem], with partial extractions in `src/hooks/`, `src/utils/`, and `src/components/common/`.

Decomposing these 7 monoliths (`cdp_bridge.py` 3,314 lines, `main.py` 3,052 lines, `DeckifyExpandedModal.tsx` 2,918 lines, `rpc_library.py` 2,690 lines, `src/index.tsx` 2,279 lines, `rpc_playback.py` 1,797 lines, `mpris.py` 1,545 lines) [VERIFIED: filesystem] and relocating the remaining standalone modules into `py_modules/{contracts,core,domains,integrations,features}/` and `src/{contracts,core,app,features,shared}/` can be executed safely in waves using thin re-export / module-alias shims at legacy paths. Codebase inspection revealed that `common._MAIN_MODULE` and `_get_main_attr` are only used in 3 places (`common.py:571`, `common.py:592`, `resilience.py:621`) [VERIFIED: py_modules/common.py:570-599, py_modules/resilience.py:620-622], making replacement with an explicit `AppContext` DI container straightforward.

**Primary recommendation:** Build `py_modules/core/app_context.py` and `py_modules/core/feature_registry.py` first, relocate standalone modules with `sys.modules[__name__]` module-alias shims so `unittest.mock.patch` targets continue to work, then split the 7 monoliths one by one while keeping all 846 Python `unittest` and 475 Vitest tests green after every wave.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| `AppContext` DI & `FeatureRegistry` lifecycle | Backend Core (`py_modules/core/`) | Composition Root (`main.py`) | Owns subsystem wiring, `start()`/`stop()` kill-switches, and session quarantine |
| Core Playback, Queue, Lyrics, Volume | Backend Domain (`py_modules/domains/playback/`) | Frontend Features (`src/features/playback/`) | Spotify Connect/API control, PipeWire volume, and LRCLIB lookup belong in backend domain |
| Library, Playlists, Discovery, Podcasts, Jam | Backend Domain (`py_modules/domains/library/`) | Frontend Features (`src/features/library/`) | Pagination, caching, and CDP/Web API merging belong in backend domain |
| Audio Engine (`librespot`/Client) & Sinks | Backend Domain (`py_modules/domains/audio/`) | — | Process supervision (`LD_LIBRARY_PATH` stripped) and PipeWire sink routing |
| External Integrations (Spotify, Images, CDP, MPRIS, Steam) | Backend Integrations (`py_modules/integrations/`) | — | Isolates volatile external protocols (CEF CDP, D-Bus wire, VDF, evdev) |
| Optional Subsystems (12 kill-switched modules) | Backend Features (`py_modules/features/`) | Frontend Settings & Views (`src/features/settings/`) | Encapsulated behind `FeatureRegistry` so failures/disables never degrade playback |
| UI Shell, QAM, Modal, Overlay, TV Split | Frontend App (`src/app/`) | Frontend Shared (`src/shared/`) | React 19 / `@decky/ui` GamepadUI spatial navigation and focus management |
| Architecture Decision Records | Governance Docs (`docs/adr/`) | — | Captures SteamOS/CEF/Decky platform invariants in MADR format |

## Standard Stack

Phase 31 introduces **zero new external npm or PyPI dependencies** — it reorganizes existing pure-stdlib Python and TypeScript/React 19 code.

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Python stdlib | 3.11–3.14 | Backend runtime, `asyncio`, `dataclasses`, `unittest` | Pure-stdlib required by Decky Loader (`LD_LIBRARY_PATH` / no C-extensions) [VERIFIED: GEMINI.md, REQUIREMENTS.md:111] |
| TypeScript | 5.9.3 | Frontend static typing (`strict: true`) | Existing project compiler [VERIFIED: package.json:42, tsconfig.json:15] |
| React | 19.x | UI rendering via Decky Loader globals | Provided by SteamOS GamepadUI / Decky runtime [VERIFIED: GEMINI.md] |
| `@decky/ui` | 4.11.1 | SteamOS GamepadUI components & spatial nav | Official Decky UI library [VERIFIED: package.json:30] |
| `@decky/api` | 1.1.3 | `callable` / `addEventListener` RPC bridge | Official Decky RPC library [VERIFIED: package.json:47] |
| Rollup + `@decky/rollup` | 4.59.0 / 1.0.2 | Single-bundle ESM output `dist/index.js` | Required by Decky Loader [VERIFIED: package.json:29,41] |

### Supporting
| Library | Version | Purpose | When Used |
|---------|---------|---------|-----------|
| Vitest | 5.1.0 | Frontend unit & component testing | Every frontend change [VERIFIED: package.json:44] |
| ESLint + `typescript-eslint` | 10.0.1 / 8.56.0 | Complexity, `react-hooks`, and focus guards | Pre-commit & CI [VERIFIED: package.json:37,43, eslint.config.js] |
| `react-icons` | 5.5.0 | SVG icons | Existing UI tabs/modals [VERIFIED: package.json:49] |
| `qrcode.react` | 4.2.0 | OAuth & Jam QR codes | Existing auth/Jam UI [VERIFIED: package.json:48] |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Pure-stdlib `AppContext` dataclass | `dependency-injector` / `punq` | External PyPI deps complicate Decky Loader source-only deployment; stdlib dataclass DI has zero runtime overhead |
| Module-alias `sys.modules[__name__]` shims | Rewriting all 47 Python test files in Phase 31 | Rewriting 846-test suite in Phase 31 risks masking regressions; shims preserve golden-master safety until Phase 37 (`TEST-01`) |

**Installation:** No new packages required for Phase 31.

## Package Legitimacy Audit

No external packages are installed or added in Phase 31. All dependencies remain unchanged from `package.json` and Python stdlib.

## Architecture Patterns

### System Architecture Diagram

```text
+-------------------------------------------------------------------+
| SteamOS GamepadUI (CEF) -- dist/index.js (Single Rollup Bundle)   |
|  src/index.tsx (thin Decky entry) -> src/app/ (QAM, Modal, Overlay)|
|    -> src/features/* (Playback, Library, Settings/Modules, ...)   |
|    -> src/shared/* (DeckifyImage, Sidebar, hooks, buses)          |
+---------------------------------+---------------------------------+
                                  | @decky/api (callable / emit)
+---------------------------------v---------------------------------+
| Decky Loader Python Runtime -- main.py (Plugin Composition Root)  |
|  AppContext (DI container: settings, logger, exec, registry)      |
|  FeatureRegistry (12 kill-switches + fail-open session quarantine)|
+---+-------------------+-----------------------+-------------------+
    |                   |                       |
    v                   v                       v
py_modules/domains/  py_modules/integrations/  py_modules/features/
 - playback/          - spotify/ (API, PKCE)    - eco, soundtrack,
 - library/           - images/ (Base64 CSP)      equalizer, dock,
 - audio/             - cdp/ (CEF bridge)         spectrum, romanize,
                      - mpris/ (D-Bus wire)       stats, backup,
                      - steam/ (VDF, evdev)       sleep_timer
```

### Recommended Project Structure

**Backend (`py_modules/`):**
```text
py_modules/
├── __init__.py                 # Minimal barrel (transitional shims if needed)
├── contracts/                  # Phase 31: FeatureStatus/AppContext types (Phase 32 expands)
│   ├── __init__.py
│   └── features.py
├── core/                       # Infrastructure & DI (replaces common._MAIN_MODULE)
│   ├── __init__.py
│   ├── app_context.py          # AppContext DI container
│   ├── feature_registry.py     # FeatureRegistry: 12 kill-switches + quarantine
│   ├── config.py               # Constants, DEFAULT_SETTINGS, load/save_settings
│   ├── process.py              # _exec, _build_deck_command, LD_LIBRARY_PATH guard
│   ├── resilience.py           # LibrespotEventServer, SessionBookmarkManager
│   └── decky_shim.py           # Fallback decky logger/paths when outside Decky
├── domains/                    # Core business logic
│   ├── playback/               # From rpc_playback.py + volume.py + lyrics_offsets.py
│   │   ├── __init__.py
│   │   ├── controls.py         # play, pause, transfer, speed, like
│   │   ├── queue.py            # queue CRUD
│   │   ├── lyrics.py           # lyrics + offsets
│   │   ├── radio.py            # start_radio + cache
│   │   └── volume.py           # VolumeFader, VoiceActivityDetector
│   ├── library/                # From rpc_library.py
│   │   ├── __init__.py
│   │   ├── playlists.py        # playlists, tracks, CRUD, folders
│   │   ├── catalog.py          # albums, artists, liked, recent
│   │   ├── podcasts.py         # shows, episodes
│   │   ├── discovery.py        # browse, mixes, search
│   │   ├── offline.py          # offline downloads, travel mode
│   │   └── jam.py              # Spotify Jam
│   └── audio/                  # From engine.py + device.py
│       ├── __init__.py
│       ├── engine.py           # librespot / spotify-client process lifecycle
│       └── device.py           # PipeWire/pactl sinks, hostname, SuspendResumeMonitor
├── integrations/               # External protocols & OS bridges
│   ├── spotify/                # From spotify.py + auth.py
│   ├── images/                 # From images.py (Base64 CSP proxy)
│   ├── cdp/                    # From cdp_bridge.py (3,314 lines -> split)
│   │   ├── __init__.py
│   │   ├── client.py           # _REGISTRY_PREAMBLE_JS, WS/CDP transport, helpers
│   │   ├── player.py           # playback, speed, jam, radio URIs
│   │   ├── library.py          # playlists, folders, liked, shows
│   │   ├── discovery.py        # browse categories, mixes, search
│   │   ├── offline.py          # offline downloads cache & sync
│   │   └── cache.py            # discovery_mixes.json, offline_downloads.json
│   ├── mpris/                  # From mpris.py (1,545 lines -> split)
│   │   ├── __init__.py
│   │   ├── dbus_wire.py        # Pure-Python D-Bus binary wire codec
│   │   ├── service.py          # MprisBridge & Properties/Player handlers
│   │   └── worker.py           # --worker subprocess entrypoint (fix _PLUGIN_ROOT!)
│   └── steam/                  # From vdf_parser.py + input_watch.py
└── features/                   # Optional kill-switchable feature modules
    ├── eco.py                  # PowerGovernor
    ├── soundtrack.py           # SoundtrackManager
    ├── equalizer.py            # EqualizerManager
    ├── dock.py                 # DockAudioSwitcher
    ├── spectrum.py             # SpectrumAnalyzer
    ├── romanize.py             # CJK romanization
    ├── cjk_tables.py           # Static CJK lookup tables
    ├── stats.py                # StatsTracker
    ├── backup.py               # ProfileBackupManager
    └── sleep_timer.py          # Sleep timer task extracted from main.py
```

**Frontend (`src/`):**
```text
src/
├── index.tsx                   # Thin Decky definePlugin() composition root
├── contracts/                  # Placeholder/re-export of RPC types (Phase 32 expands)
│   └── types.ts                # Moved from src/types.ts (with shim at src/types.ts)
├── core/                       # Runtime buses, RPC helpers, chords, steamMenu
│   ├── bannerBus.ts
│   ├── themeBus.ts
│   ├── chords.ts
│   └── steamMenu.tsx
├── app/                        # Top-level UI shells
│   ├── qam/                    # QAM sidebar panel extracted from src/index.tsx
│   ├── modal/                  # DeckifyExpandedModal shell + tab router
│   ├── overlay/                # DeckifyOverlay + SilentBanner
│   └── tv/                     # TvSplitView
├── features/                   # Domain UI tabs & modals
│   ├── playback/               # NowPlayingTab, QueueTab, LyricsTab, DevicesTab
│   ├── library/                # PlaylistsTab, AlbumsTab, ArtistsTab, LikedSongsTab, PodcastsTab, RecentTab, SearchTab, DiscoveryTab
│   ├── soundtracks/            # SoundtracksTab, soundtrackUtils, GameEqModal
│   ├── stats/                  # StatsTab
│   └── settings/               # SettingsTab (incl. Modules / Advanced kill-switches), BackupManagerCard, ChordBindingsCard
└── shared/                     # Reusable UI primitives, hooks, utils
    ├── components/             # DeckifyImage, imagePipeline, Sidebar, InteractiveRow, TrackRowItem, EqBandFaders, Modals
    ├── hooks/                  # usePlaybackClock, usePlaybackStatus, useTriggerNavigation, useGrabMoveOrder
    └── utils/                  # playback, listNavigation, triggerController, accentTheme, chime
```

**Governance, Contracts & Tests:**
- `contracts/` — Root directory created (README/placeholder for Phase 32 JSON Schemas).
- `docs/adr/` — `README.md` + `0001-base64-csp-image-proxy.md` through `0005-decky-main-sandbox-name.md` in full MADR format.
- `tests/{unit,contract,integration,e2e}/` — Created in Phase 31 for all new Phase 31 tests (`AppContext`, `FeatureRegistry`, quarantine, kill-switch RPCs, module boundary imports), while existing `tests/test_*.py` remain untouched until Phase 37 (`TEST-01`).

### Pattern 1: `AppContext` Dependency Injection (Eliminating `_MAIN_MODULE` & `import *`)
**What:** Replace `common._MAIN_MODULE` (`main.py:72`) and `common._get_main_attr` (`common.py:548-555`) with an explicit `AppContext` dataclass created in `main.py:Plugin._main()` and passed to domain/feature constructors and RPC handlers.
**When to use:** All backend subsystem initialization and domain RPC functions.
**Notes from codebase inspection:**
- Currently `common._get_main_attr` is only called for `_save_settings` and `_exec` (in `common.py:571-574`, `common.py:592-598`, `resilience.py:621-622`) [VERIFIED: py_modules/common.py:570-599, py_modules/resilience.py:620-622].
- Passing `settings`, `save_settings`, `exec_fn`, `logger`, and `feature_registry` via `AppContext` eliminates all hidden global module-attribute lookups.

### Pattern 2: `FeatureRegistry` Runtime Kill-Switches & Fail-Open Quarantine
**What:** Central registry managing all 12 optional subsystems (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`, `input_chords`, `sleep_timer`).
**When to use:** Subsystem startup (`_main`), teardown (`_unload`), live toggling (`set_feature_enabled`), and runtime hook invocation.
**Key behaviors (per D-07, D-08, D-09):**
1. **Persistence:** `DEFAULT_SETTINGS["feature_kill_switches"]` stores `{feature_id: bool}` (all `True` by default) in `settings.json`.
2. **Live `start()` / `stop()`:** `set_feature_enabled(feature_id, enabled)` persists the flag and immediately awaits `stop()` or `start()` on the registered `FeatureHandle` without reloading the plugin.
3. **Fail-open + Session Quarantine:** Every `start()`, `stop()`, and `run_guarded(feature_id, fn)` wraps execution in `try/except`. On exception:
   - Marks `state = "quarantined"` and records `last_error` + `quarantined_at` for that session only (does not overwrite user's `settings.json` preference).
   - Logs via `decky.logger.error(...)`.
   - Emits a single session toast/event if not already notified, leaving core playback untouched.
4. **UI Integration (Agent's Discretion):** In `SettingsTab`, add a *Modules / Advanced* section listing all 12 modules with `ToggleField`s and fault/quarantine status badges. When a module is disabled or quarantined (e.g., `soundtrack`, `stats`, `equalizer`, `spectrum`), hide its dedicated tab/widget in `DeckifyExpandedModal` / `TvSplitView` so SteamOS GamepadUI D-pad navigation never lands on dead/non-functional focus targets.

### Pattern 3: MADR Architecture Decision Records (`docs/adr/`)
Per D-10, author 5 ADRs in full MADR format (`Status`, `Date`, `Context and Problem Statement`, `Decision Drivers`, `Considered Options`, `Decision Outcome`, `Consequences`, `Pros and Cons of the Options`):
1. `0001-base64-csp-image-proxy.md` — Proxying Spotify CDN cover art (`i.scdn.co`) as Base64 Data URIs to satisfy Steam CEF CSP (`py_modules/integrations/images/`).
2. `0002-ld-library-path-stripping.md` — Stripping Decky PyInstaller's `LD_LIBRARY_PATH` at import time before spawning `librespot`/`pactl`/`openssl` (`main.py:29`, `py_modules/core/process.py`).
3. `0003-steamwebhelper-pipewire-isolation.md` — Filtering out `steamwebhelper` / `"Chromium"` sink-inputs in PipeWire/PulseAudio inspection to prevent muting Steam UI click sounds.
4. `0004-spotify-cdp-platform-registry-bridge.md` — Using Spotify Client CEF CDP (`localhost:9229`) + `Platform.Registry` traversal for capabilities absent from Spotify Web API (folders, lossless/speed, offline, Jam, AI DJ).
5. `0005-decky-main-sandbox-name.md` — Using `sys.modules.get(__name__)` instead of `sys.modules[__name__]` because Decky Loader executes `main.py` with `__name__ == "_"`.

### Anti-Patterns to Avoid
- **Do NOT place `py_modules/` under `bin/`:** `main.py:34` inserts `bin/` into `sys.path`, which would shadow primary `py_modules/`.
- **Do NOT use `from ... import *`:** Prohibited by D-03; use explicit named imports.
- **Do NOT use `flow-children="row"`:** Causes vertical D-pad focus jumps in SteamOS GamepadUI; always use `flow-children="horizontal"`.
- **Do NOT split `dist/index.js` into multiple Rollup chunks:** `@decky/rollup` requires a single `dist/index.js` bundle.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Python DI framework | Custom metaclass/decorator magic | Simple `@dataclass` `AppContext` + explicit constructor args | Zero magic, mypy/IDE friendly, pure stdlib |
| Frontend bundle splitting | Custom Rollup multi-entry config | `@decky/rollup` single `dist/index.js` | Decky Loader only loads a single `dist/index.js` |
| Legacy test migration in Phase 31 | Rewriting all 47 Python + 36 TS test files | Module-alias shims (`sys.modules[__name__] = target`) + TS re-export shims | Keeps 1,321 existing tests as an untouched golden master (D-05, D-06) |

## Runtime State Inventory

> Phase 31 relocates Python modules and decomposes monoliths. Below is the explicit 5-category audit of runtime state on SteamOS / Steam Machine:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | `~/.config/deckify/settings.json` (or `/home/deck/homebrew/settings/Deckify/settings.json`), `~/.cache/deckify/images/`, `discovery_mixes.json`, `offline_downloads.json`, `stats.json`, `lyrics_offsets.json`, `session_bookmark.json` | **Code edit only (backwards-compatible):** `DEFAULT_SETTINGS` adds `feature_kill_switches` with all 12 modules defaulting to `True`; existing user settings load unchanged. No data migration required. |
| Live service config | Decky Loader `plugin_loader` systemd service loads `main.py` and `dist/index.js` from `/home/deck/homebrew/plugins/Deckify/` | **Deploy sync:** Ensure deploy/copy syncs new `py_modules/{contracts,core,domains,integrations,features}/` tree and removes any stale flat files if shims are later removed; keep `bin/py_modules/` absent. |
| OS-registered state | D-Bus MPRIS bus name `org.mpris.MediaPlayer2.deckify`, `librespot-event.sh` + `onevent.sock`, PID files (`librespot.pid`, `spotify_client.pid`, `eq.pid`) | **Code edit (path check):** `mpris.py` worker subprocess (`--worker`) computes `_PLUGIN_ROOT` via `os.path.dirname` — must be updated for new depth under `py_modules/integrations/mpris/` so subprocess `sys.path` still resolves plugin root. |
| Secrets/env vars | `access_token`, `refresh_token`, `token_expires_at`, `spotify_client_id` inside `settings.json`; `LD_LIBRARY_PATH` stripped at startup | **None:** Key names and `0o600` file permissions remain unchanged. |
| Build artifacts | `dist/index.js` (Rollup), `__pycache__/` directories, `scripts/steam-cdp-verify.mjs` | **Rebuild:** Run `pnpm run build` after frontend decomposition and ensure `deploy.sh` / `steam-machine-test` deploys clean `py_modules/` without stale `.pyc` shadowing. |

## Common Pitfalls

### Pitfall 1: `unittest.mock.patch` Fails Against Naive Re-Export Shims
**What goes wrong:** Existing tests use `patch("py_modules.eco.time.monotonic")`, `patch("py_modules.images._get_max_image_bytes")`, `patch("py_modules.engine._cdp_get_page_target")`, etc. [VERIFIED: tests/test_eco.py:180, tests/test_images.py:135, tests/test_century_coverage.py:146]. If `py_modules/eco.py` is a naive `from py_modules.features.eco import *` file, `patch()` modifies the shim's namespace instead of `py_modules.features.eco`'s `__globals__`, causing tests to fail!
**How to avoid:**
- For 1:1 relocated modules (`eco`, `images`, `engine`, `input_watch`, `spotify`, `soundtrack`, `equalizer`, `dock`, `stats`, `backup`, `spectrum`, `romanize`, `cjk_tables`, `vdf_parser`, `volume`, `device`, `system`, `lyrics_offsets`, `resilience`, `auth`), use a **module-alias shim**:
  ```python
  import importlib, sys
  sys.modules[__name__] = importlib.import_module("py_modules.features.eco")
  ```
  This binds `py_modules.eco` to the exact same module object as `py_modules.features.eco`, so `patch("py_modules.eco.X")` works 100% identically!
- For the 4 split backend modules (`cdp_bridge`, `rpc_playback`, `rpc_library`, `mpris`), either update the ~15 `patch()` call sites identified in `test_e2e_requirements.py:1812`, `test_eco.py:212`, `test_offline_downloads.py:406,413`, `test_soundtrack.py:400,416`, OR expose a `types.ModuleType` proxy with `__setattr__` forwarding to the target submodules.

### Pitfall 2: `mpris.py` `--worker` Subprocess `_PLUGIN_ROOT` Depth
**What goes wrong:** `py_modules/mpris.py:15` calculates `_PLUGIN_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))` (2 levels up) when spawned as a `--worker` subprocess [VERIFIED: py_modules/mpris.py:14-17]. Moving it to `py_modules/integrations/mpris/worker.py` makes 2 levels up resolve to `py_modules/` instead of the plugin root, causing `ModuleNotFoundError: No module named 'py_modules'` in the live MPRIS worker!
**How to avoid:** Use `Path(__file__).resolve().parents[3]` (or walk up until `main.py` / `py_modules/` is found) and add a unit test verifying the `--worker` subprocess can import `py_modules` cleanly.

### Pitfall 3: `vi.mock("./tabs/...")` in `DeckifyExpandedModal.test.tsx`
**What goes wrong:** `src/components/DeckifyExpandedModal.test.tsx:86-93` mocks relative paths like `./tabs/HomeTab`, `./tabs/SettingsTab`, `./common/DeckifyImage` [VERIFIED: src/components/DeckifyExpandedModal.test.tsx:74-93]. If `DeckifyExpandedModal` moves to `src/app/modal/DeckifyExpandedModal.tsx` and imports `../../features/...`, Vitest's `vi.mock("./tabs/...")` in `src/components/DeckifyExpandedModal.test.tsx` will NOT intercept those imports!
**How to avoid:** Keep `src/components/DeckifyExpandedModal.tsx` as the thin composition wrapper (or have the test shim/shell import from the shared location) until Phase 37 (`TEST-01`), OR verify `DeckifyExpandedModal.test.tsx` passes after each frontend extraction step.

### Pitfall 4: Dead D-Pad Focus Targets When Modules Are Disabled
**What goes wrong:** If an optional module (e.g., `equalizer`, `soundtrack`, `stats`, `spectrum`) is disabled via `FeatureRegistry` kill-switch and its UI elements are merely `disabled` or rendered empty, SteamOS GamepadUI spatial navigation can trap or jump D-pad focus onto invisible/non-interactive nodes.
**How to avoid:** Conditionally omit the disabled module's tab/widget from the render tree (while keeping its toggle visible in `SettingsTab` *Modules / Advanced*), and fall back `activeTab` to `"now_playing"` if the currently open tab's module is toggled off live.

### Pitfall 5: `py_modules/common.py` `test_offline_downloads.py` Builtin Patching
**What goes wrong:** `tests/test_offline_downloads.py:49` runs `with patch("py_modules.common.hasattr", ...)` [VERIFIED: tests/test_offline_downloads.py:49]. Using `sys.modules[__name__]` module-alias on `py_modules/common.py -> py_modules/core/config.py` (where `check_disk_guardrail` lives) ensures this continues to pass.

## Code Examples

### `AppContext` DI Container (`py_modules/core/app_context.py`)
```python
from __future__ import annotations
from dataclasses import dataclass, field
from typing import Any, Callable, Awaitable

@dataclass
class AppContext:
    """Explicit dependency container replacing common._MAIN_MODULE."""
    settings: dict[str, Any]
    save_settings: Callable[[dict[str, Any], str | None], None]
    exec_fn: Callable[..., Awaitable[Any]]
    logger: Any
    emit: Callable[..., Awaitable[Any]]
    feature_registry: Any = None
    services: dict[str, Any] = field(default_factory=dict)
```

### `FeatureRegistry` with Live Toggle & Fail-Open Quarantine (`py_modules/core/feature_registry.py`)
```python
from __future__ import annotations
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

OPTIONAL_FEATURE_IDS = (
    "cdp_bridge", "spectrum", "eco", "soundtrack", "mpris", "equalizer",
    "dock", "romanize", "stats", "backup", "input_chords", "sleep_timer",
)

@dataclass
class FeatureEntry:
    feature_id: str
    label: str
    start_fn: Callable[[], Awaitable[None] | None] | None = None
    stop_fn: Callable[[], Awaitable[None] | None] | None = None
    enabled: bool = True
    running: bool = False
    quarantined: bool = False
    last_error: str | None = None
    notified_fault: bool = False
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `common._MAIN_MODULE` + `from py_modules import *` | Explicit `AppContext` DI + named imports | Phase 31 | Eliminates circular/global state coupling |
| Flat 26-file `py_modules/` & 2.9k-line TSX monoliths | Domain packages (`core/`, `domains/`, `integrations/`, `features/`) | Phase 31 | Clear ownership, enables Phase 32 contracts & Phase 33 resilience |
| Hardcoded subsystem startup in `Plugin._main()` | `FeatureRegistry` with runtime `start()`/`stop()` + quarantine | Phase 31 | Any of 12 volatile subsystems can fail or be toggled off safely |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Existing `scripts/steam-machine-test.ps1` / `deploy.sh` copies the entire `py_modules/` directory recursively (including nested subpackages `core/`, `domains/`, `integrations/`, `features/`) | Runtime State Inventory | Medium — if `deploy.sh` uses a flat `scp py_modules/*.py` glob, nested subpackages would not deploy to the Steam Machine; planner should include a check of `deploy.sh` / `steam-machine-test.ps1` |

## Open Questions

1. **Nested `py_modules/` deployment in `deploy.sh` / `scripts/steam-machine-test.ps1`**
   - What we know: `py_modules/` is currently flat (`py_modules/*.py`).
   - What's unclear: Whether `deploy.sh` or `scripts/steam-machine-test.ps1` uses `scp -r py_modules` or a flat glob.
   - Recommendation: Check `deploy.sh` and `scripts/steam-machine-test.ps1` in Plan 01 / final verification task and update if flat globs are used.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Rollup build, Vitest, ESLint, `tsc` | ✓ | v25.1.0 | — |
| pnpm | Package scripts & workspace | ✓ | 10.28.0 | — |
| Python (`py` launcher) | `unittest` suite (846 tests) | ✓ | 3.14.0 | — |
| Steam Machine SSH (`deck@192.168.178.208`) | Live GamepadUI & CDP verification | Not probed this session | — | Local unit/build gates + deferred live UAT |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Python Framework | `unittest` (Python 3.14.0 stdlib) [VERIFIED: package.json:15, task-20] |
| Frontend Framework | Vitest 5.1.0 [VERIFIED: package.json:44] |
| Config files | `tsconfig.json`, `eslint.config.js`, `package.json` |
| Quick Python run | `py -m unittest tests/unit/test_feature_registry.py -v` (Windows) / `python3 -m unittest ...` (Linux) |
| Full Python suite | `py -m unittest discover -s tests -p "test_*.py"` (Baseline: **846 tests OK** in ~87s) [VERIFIED: task-20.log] |
| Full Frontend suite | `pnpm test` (`vitest run` — Baseline: **36 files, 475 tests passed** in ~3.3s) [VERIFIED: vitest output] |
| Static & Build gates | `pnpm run typecheck` (`tsc --noEmit` — 0 errors), `pnpm run lint` (`eslint src/` — 0 errors), `pnpm run build` (`rollup -c` -> `dist/index.js`) [VERIFIED: task-48, task-58] |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| ARCH-01 | New domain directories exist, root entrypoints intact, zero `bin/py_modules/`, legacy shims resolve | unit / structure | `py -m unittest tests/unit/test_architecture_layout.py -v` | ❌ Wave 0 |
| ARCH-02 | Zero `_MAIN_MODULE` / `import *` in `main.py` & `py_modules/`; `AppContext` DI works; all 846+475 golden-master tests pass | unit + regression | `py -m unittest discover -s tests -p "test_*.py"` + `pnpm test` | ✅ (existing) + ❌ Wave 0 (`tests/unit/test_app_context.py`) |
| ARCH-03 | `FeatureRegistry` registers all 12 modules, live `start()`/`stop()` toggles work, crash quarantines module without affecting core playback, `SettingsTab` renders toggles | unit + integration | `py -m unittest tests/unit/test_feature_registry.py -v` + `pnpm test` | ❌ Wave 0 |
| GOV-01 | All 5 MADR ADRs + index exist in `docs/adr/` with required MADR sections | structure | `py -m unittest tests/unit/test_architecture_layout.py -v` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `pnpm run typecheck && pnpm run lint && pnpm test` (for TS changes) or targeted `py -m unittest tests/unit/test_*.py` (for Python changes)
- **Per wave merge:** Full `py -m unittest discover -s tests -p "test_*.py"` + `pnpm test` + `pnpm run build`
- **Phase gate:** Full suites green + `pnpm run build` + live Steam Machine verification (`scripts/steam-machine-test.ps1 -Build` + `scripts/steam-cdp-verify.mjs`) before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `tests/unit/`, `tests/contract/`, `tests/integration/`, `tests/e2e/` directories (with `__init__.py` in `tests/unit/` etc. if needed for `unittest discover`)
- [ ] `tests/unit/test_app_context.py` — covers `AppContext` DI & absence of `_MAIN_MODULE` / `import *`
- [ ] `tests/unit/test_feature_registry.py` — covers all 12 kill-switches, live `start()`/`stop()`, and fail-open session quarantine
- [ ] `tests/unit/test_architecture_layout.py` — covers `ARCH-01` directory layout, `bin/py_modules/` absence, `mpris` worker `_PLUGIN_ROOT`, and `GOV-01` MADR ADR presence

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no (unchanged in Phase 31) | Existing PKCE flow preserved in `py_modules/integrations/spotify/` |
| V3 Session Management | no | Existing token storage (`0o600`) preserved |
| V4 Access Control | yes (`FeatureRegistry` RPC) | Validate `feature_id` against `OPTIONAL_FEATURE_IDS` allow-list in `set_feature_enabled` |
| V5 Input Validation | yes | Validate `feature_kill_switches` dict keys/booleans in `settings` sanitization |
| V6 Cryptography | no | — |

### Known Threat Patterns for Phase 31

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Module shadowing via `bin/py_modules/` | Tampering / Elevation | Automated test + check ensuring `bin/py_modules/` never exists |
| Arbitrary module import via `feature_id` | Tampering | Strict allow-list `OPTIONAL_FEATURE_IDS` in `FeatureRegistry` |
| Unhandled optional subsystem crash taking down `Plugin` | Denial of Service | Isolated `try/except` + session quarantine in `FeatureRegistry` |

## Sources

### Primary (HIGH confidence)
- Repository codebase inspection (`main.py`, `py_modules/*.py`, `src/**/*.ts*`, `tests/test_*.py`, `package.json`, `tsconfig.json`, `eslint.config.js`, `.husky/pre-commit`)
- Project planning documents (`31-CONTEXT.md`, `REQUIREMENTS.md`, `STATE.md`, `industry-standards-modernization.md`, `monolith-decomposition-inventory.md`)
- Baseline tool runs (`pnpm test` 475/475, `py -m unittest` 846/846, `pnpm run typecheck` 0 errors, `pnpm run lint` 0 errors, `pnpm run build` exit 0)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — verified directly against `package.json`, `tsconfig.json`, and local tool runs
- Architecture: HIGH — all `_MAIN_MODULE`, `import *`, `patch()`, and `vi.mock()` call sites verified in codebase
- Pitfalls: HIGH — verified exact `unittest.mock.patch`, `mpris.py` `_PLUGIN_ROOT`, and `DeckifyExpandedModal.test.tsx` `vi.mock()` mechanics

**Research date:** 2026-12-03
**Valid until:** 2027-01-02 (30 days — internal architecture refactor)
