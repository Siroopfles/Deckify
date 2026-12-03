# Architecture Research: Modernization & Monolith Decomposition

**Domain:** SteamOS / Decky Loader Spotify Client Plugin (Python Backend + React/TypeScript GamepadUI Frontend)
**Researched:** 2026-12-03
**Confidence:** HIGH (directly grounded in full-repo AST/structural inspection and Decky Loader / SteamOS runtime constraints)

---

## Standard Architecture

### System Overview

Deckify runs as a dual-process Decky Loader plugin inside SteamOS (`deck` UID 1000): a React 19 / `@decky/ui` frontend inside Steam's Chromium Embedded Framework (CEF) and a Python 3.11+ stdlib-only backend inside Decky's `plugin_loader`, bridged by `@decky/api` RPC.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                   FRONTEND: SteamOS GamepadUI CEF (src/)                    │
│  ┌──────────────────┐  ┌───────────────────┐  ┌──────────────────────────┐  │
│  │ app/             │  │ features/         │  │ shared/                  │  │
│  │ QAM, ModalShell, │  │ Discovery, Queue, │  │ ErrorBoundary,           │  │
│  │ Overlay, TvSplit │  │ Library, Lyrics,  │  │ DeckifyImage (Base64),   │  │
│  │                  │  │ Podcasts, Search, │  │ VirtualList, Skeletons   │  │
│  │                  │  │ Settings, Stats   │  │                          │  │
│  └────────┬─────────┘  └─────────┬─────────┘  └────────────┬─────────────┘  │
│           └──────────────────────┼─────────────────────────┘                │
│                                  ▼                                          │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ core/ + contracts/                                                    │  │
│  │ Typed rpcClient (single callable() registry), PlaybackStore (FSM),    │  │
│  │ SettingsSchemaForm, bannerBus, themeBus, InputChordRouter             │  │
│  └──────────────────────────────────┬────────────────────────────────────┘  │
└─────────────────────────────────────┼───────────────────────────────────────┘
                                      │ @decky/api (Unix Socket / WebSocket)
                                      │ Enveloped RPC: { ok, data, error }
┌─────────────────────────────────────▼───────────────────────────────────────┐
│                 BACKEND: Decky Python Runtime (main.py + py_modules/)       │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ main.py (Thin Decky Entry Point: _main, _unload, RPC Router)          │  │
│  └──────────────────────────────────┬────────────────────────────────────┘  │
│                                     ▼                                       │
│  ┌──────────────────────┐  ┌────────────────────┐  ┌─────────────────────┐  │
│  │ core/                │  │ domains/           │  │ features/           │  │
│  │ TaskSupervisor,      │  │ PlaybackFSM,       │  │ FeatureRegistry +   │  │
│  │ FeatureRegistry,     │  │ LibraryService,    │  │ Kill-Switches:      │  │
│  │ SettingsSchema,      │  │ QueueService,      │  │ eco, soundtrack,    │  │
│  │ Storage (SQLite+JSON)│  │ RadioService,      │  │ equalizer, dock,    │  │
│  │ RateLimiter/Breaker  │  │ ConnectService     │  │ spectrum, mpris,    │  │
│  └──────────┬───────────┘  └─────────┬──────────┘  │ romanize, backup    │  │
│             │                        │             └──────────┬──────────┘  │
│             └────────────────────────┼────────────────────────┘             │
│                                      ▼                                      │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ integrations/                                                         │  │
│  │ SpotifyWebAPI, CdpClient + Sub-Adapters (9229), LibrespotSupervisor,  │  │
│  │ PipeWireAudio (steamwebhelper-isolated), DbusWireCodec, ImageProxy    │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Implementation |
|-----------|----------------|----------------|
| `main.py` (Root Entry) | Decky Loader lifecycle (`_main`, `_unload`, `_uninstall`, `_migration`), early `LD_LIBRARY_PATH` pop, `sys.modules.get(__name__)` safe lookup, thin RPC method routing | ~250 lines max; delegates all logic to `py_modules.core.app.DeckifyApp` |
| `py_modules/core/` | `TaskGroup`/task supervision, `FeatureRegistry` + kill-switches, versioned `SettingsStore`, SQLite + atomic JSON storage, structured `{ ok, data, error }` RPC envelope, token-bucket rate limiter & circuit breakers | 100% Python stdlib; zero third-party C-extensions |
| `py_modules/domains/` | Core business logic: `PlaybackStateMachine`, `LibraryService`, `PlaylistService`, `QueueService`, `DiscoveryService`, `RadioService`, `SearchService`, `PodcastService`, `ConnectService`, `LyricsService` | Domain-pure services injected via `AppContext` (no `common._MAIN_MODULE` global hack) |
| `py_modules/integrations/` | External OS/network boundaries: `SpotifyClient`, `CdpTransport` + domain CDP adapters, `EngineSupervisor` (`librespot` / `spotify_client`), `PipeWireClient` (sink-input isolation), `DbusWireCodec`, `ImageCacheProxy` | Isolated behind interfaces so failures degrade gracefully |
| `py_modules/features/` | Self-contained optional/secondary capabilities (`eco`, `soundtrack`, `equalizer`, `dock`, `spectrum`, `mpris`, `romanize`, `backup`, `stats`, `chords`, `offline_travel`) | Each implements `FeatureModule` protocol with `capability_flag` & runtime kill-switch |
| `py_modules/contracts/` | Single source of truth for RPC method signatures, dataclasses, error codes, and settings schema | Generates `contracts/rpc.schema.json` and `src/contracts/rpc.ts` |
| `src/contracts/` & `src/core/` | Generated TS types, single `rpcClient` (replacing 50+ inline `callable()` calls), `PlaybackStore` (mirrors backend FSM), `bannerBus`, `themeBus`, `i18n` | Strict TypeScript; zero direct `callable()` outside `src/core/rpcClient.ts` |
| `src/features/` & `src/app/` | Feature-sliced UI tabs, QAM controls, `DeckifyOverlay`, `TvSplitView`, modal shell with focus trap & Error Boundaries | Lazy-loaded modal tabs via Rollup code-splitting where supported |

---

## Recommended Project Structure (Pillar 51)

Decky Loader's `plugin_loader` requires `plugin.json`, `package.json`, `main.py`, `py_modules/`, `dist/index.js`, and `bin/librespot` at the plugin root. Placing the Python package hierarchy directly inside `py_modules/` and compiling TypeScript from `src/` via `@decky/rollup` eliminates any build-time Python file-copying step, prevents `py_modules/` vs `backend/` drift, and honors Hard Invariant #6 (never placing Python modules under `bin/`).

```
Deckify/
├── plugin.json                         # Decky manifest (root required)
├── package.json                        # pnpm scripts, deps, Rollup/Vitest config
├── pyproject.toml                      # Unified ruff, mypy/pyright, pytest, coverage config
├── rollup.config.js                    # @decky/rollup entry (compiles src/index.tsx -> dist/index.js)
├── main.py                             # Thin Decky Plugin entry point (<250 LOC)
├── bin/                                # Native binaries ONLY (librespot) — NEVER Python modules
├── dist/                               # Compiled Rollup output (dist/index.js)
├── contracts/                          # Generated cross-language schemas
│   ├── rpc.schema.json                 # Generated from py_modules/contracts/
│   └── settings.schema.json            # Versioned settings bounds, defaults, UI metadata
├── py_modules/                         # Python backend (on Decky sys.path)
│   ├── __init__.py
│   ├── contracts/                      # Single source of truth (dataclasses, TypedDict, errors)
│   │   ├── rpc_types.py                # Request/Response/Envelope dataclasses & error codes
│   │   ├── settings_schema.py          # Versioned settings schema & v1->v2 migrations
│   │   └── codegen.py                  # Dev-time generator -> contracts/*.json & src/contracts/
│   ├── core/                           # Infrastructure & runtime primitives
│   │   ├── app.py                      # AppContext DI container (replaces common._MAIN_MODULE)
│   │   ├── paths.py                    # UID 1000, DECK_HOME, DECKY_PLUGIN_* path resolution
│   │   ├── lifecycle.py                # TaskSupervisor, sleep/wake/resume coordinator
│   │   ├── feature_registry.py         # FeatureModule protocol, registration & kill-switches
│   │   ├── storage.py                  # Atomic JSON writer (tmp+fsync+replace) & SQLite WAL store
│   │   ├── resilience.py               # Token-bucket rate limiter, circuit breakers, retry/jitter
│   │   └── logging_redact.py           # Structured logger with correlation IDs & token redaction
│   ├── domains/                        # Core Spotify & playback business logic
│   │   ├── playback_fsm.py             # Explicit Playback State Machine (SSOT)
│   │   ├── playback_service.py         # Transport, seek, shuffle/repeat, speed, likes
│   │   ├── queue_service.py            # Queue mutations, optimistic cache, URI-slice fallback
│   │   ├── library_service.py          # Liked tracks, albums, artists, shows, episodes
│   │   ├── playlist_service.py         # Playlist CRUD, reordering, native folder sync
│   │   ├── discovery_service.py        # Discovery feed, algorithmic mixes, browse categories
│   │   ├── radio_service.py            # 3-tier radio waterfall & AI DJ
│   │   ├── search_service.py           # Search + CDP fallback
│   │   ├── connect_service.py          # Spotify Connect devices, hardware label, pull/transfer
│   │   └── lyrics_service.py           # LRCLIB client + offline .lrc cache
│   ├── integrations/                   # External processes, OS & network protocols
│   │   ├── spotify_api.py              # Spotify Web API HTTP client + OAuth PKCE
│   │   ├── cdp/                        # Decomposed from 3,314-line cdp_bridge.py
│   │   │   ├── transport.py            # Port 9229 WebSocket/HTTP, Platform.Registry, readiness
│   │   │   ├── player_adapter.py       # PlayerAPI, speed, queue, context playback
│   │   │   ├── library_adapter.py      # LibraryAPI, PlaylistAPI, folder tree, likes
│   │   │   ├── discovery_adapter.py    # Home mixes, browse categories, station radio, search
│   │   │   ├── offline_adapter.py      # OfflineAPI downloads + statvfs 3GB guard + cache
│   │   │   └── jam_adapter.py          # SocialConnectAPI Spotify Jam + guest normalization
│   │   ├── engine/                     # Audio engine supervision
│   │   │   ├── librespot.py            # librespot process, --onevent AF_UNIX server, prefs
│   │   │   └── spotify_client.py       # Flatpak Spotify client launch, prefs, quality/crossfade
│   │   ├── pipewire/                   # Audio routing & DSP
│   │   │   ├── sink_router.py          # resolve_spotify_sink_input_ids (steamwebhelper isolation)
│   │   │   └── volume_fader.py         # Cosine-eased VolumeFader with priority locks
│   │   ├── dbus/                       # Pure-Python D-Bus wire protocol (no C extensions)
│   │   │   └── wire_codec.py           # DbusMarshaller, DbusUnmarshaller, pack/unpack
│   │   └── image_proxy.py              # Concurrency-throttled Base64 CSP image proxy & LRU cache
│   └── features/                       # Self-contained, kill-switchable FeatureModules
│       ├── mpris/                      # MprisDbusSession + MprisBridge + BlueZ mpris-proxy
│       ├── equalizer/                  # Isolated pipewire -c 10-band biquad filter-chain
│       ├── dock/                       # pactl subscribe hotplug watcher & bit_perfect_clock
│       ├── soundtrack/                 # Game-specific soundtracks + vdf_parser.py
│       ├── eco/                        # PowerGovernor battery eco-mode & idle sleep
│       ├── spectrum/                   # Modal-scoped 15Hz parec spectrum analyzer
│       ├── romanize/                   # Pure-Python CJK romanization + cjk_tables
│       ├── stats/                      # Deck Wrapped local analytics
│       ├── backup/                     # Secret-redacted, checksummed profile backup/restore
│       ├── input_chords/               # Passive hidraw/evdev chord watcher
│       ├── lyrics_offsets/             # Per-track -0.5s/+0.5s sync offsets
│       └── sleep_timer/                # Priority-locked fade-out sleep timer
├── src/                                # Frontend TypeScript / React 19 (Rollup root)
│   ├── index.tsx                       # Thin Decky definePlugin bootstrap (<120 LOC)
│   ├── contracts/                      # Generated TS types & validators (from contracts/)
│   ├── core/                           # RPC client, FSM store, buses, i18n, ErrorBoundary
│   │   ├── rpcClient.ts                # Single typed callable() registry + AbortController/retry
│   │   ├── playbackStore.ts            # Frontend mirror of PlaybackFSM + monotonic clock
│   │   ├── settingsStore.ts            # Schema-driven settings state
│   │   ├── bannerBus.ts                # Deduplicated notification/toast bus
│   │   ├── themeBus.ts                 # WCAG-clamped dynamic album-art accent CSS vars
│   │   └── i18n.ts                     # Lightweight typed localization
│   ├── app/                            # Top-level Decky surfaces
│   │   ├── qam/                        # Quick Access Menu panel, Transport, PinnedPills, Auth
│   │   ├── modal/                      # ExpandedModalShell, Sidebar, TabRouter, TriggerNav
│   │   ├── overlay/                    # DeckifyOverlay, SilentBanner, Gamescope composition
│   │   └── tv/                         # TvSplitView (10-foot docked UI)
│   ├── features/                       # Feature-sliced tabs & domain modals
│   │   ├── now_playing/
│   │   ├── discovery/
│   │   ├── playlists/
│   │   ├── library/                    # LikedSongs, Albums, Artists, Recent
│   │   ├── podcasts/
│   │   ├── queue/
│   │   ├── search/
│   │   ├── devices/
│   │   ├── lyrics/
│   │   ├── soundtracks/
│   │   ├── stats/
│   │   └── settings/                   # Schema-driven settings, EQ faders, Backup, Chords
│   └── shared/                         # Reusable UI primitives
│       ├── DeckifyImage.tsx            # CSP-safe Base64 image component + queue pipeline
│       ├── VirtualList.tsx             # 60fps GamepadUI spatial-nav virtualized list
│       ├── ErrorBoundary.tsx           # Sub-panel crash isolation
│       ├── InteractiveRow.tsx
│       ├── ProgressScrubBar.tsx
│       └── hooks/                      # usePlaybackClock, useTriggerNavigation, useGrabMoveOrder
├── tests/                              # Modular test pyramid (Pillar 24)
│   ├── unit/                           # Pure Python & TS unit tests + property-based fuzzing
│   ├── contract/                       # Python <-> TS schema & envelope parity tests
│   ├── integration/                    # Mocked PipeWire, Spotify VCR fixtures, SQLite, FSM
│   └── e2e/                            # Canonical modular CDP suite (scripts/cdp-tests/)
├── scripts/                            # Build, deploy, codegen, CDP verification
│   ├── cdp-tests/                      # Modular CDP test modules (01..NN)
│   ├── build-cdp-bundle.mjs
│   ├── steam-cdp-verify.mjs
│   ├── steam-machine-test.ps1
│   └── steam-machine-test.sh
└── docs/
    └── adr/                            # Architecture Decision Records (Pillar 18)
```

### Structure Rationale

- **`py_modules/` as package root:** Decky's `plugin_loader` adds the plugin root and `py_modules/` directly to `sys.path`. Keeping `core/`, `domains/`, `integrations/`, `features/` inside `py_modules/` means `deploy.sh`, `install.sh`, and `unittest` all resolve the exact same import paths (`py_modules.domains.playback_fsm`) with zero copy scripts.
- **Pluggable `features/` isolation:** Adding a new feature (e.g., `scrobble` or `local_files`) requires adding one directory under `py_modules/features/` implementing `FeatureModule` and one directory under `src/features/` registering its tab/settings card—without editing `PlaybackFSM`, `SpotifyClient`, or `DeckifyExpandedModal` internals.
- **`contracts/` as the boundary:** Both Python and TypeScript import from generated/shared contract definitions, eliminating silent payload drift.

---

## Monolith Decomposition & Dead-Code Inventory

Measured line counts from the repository baseline and exact target module boundaries (preserving **100% of existing features**):

### 1. `py_modules/cdp_bridge.py` (3,314 lines)
- **Mixed Responsibilities:** (a) CDP port 9229 WebSocket/HTTP transport & `Platform.Registry` JS evaluator; (b) `PlayerAPI` state, speed, context play; (c) queue reorder/remove/clear; (d) playlist CRUD, folder tree, likes; (e) home discovery mixes & DOM scraping + browse categories + station radio; (f) `OfflineAPI` downloads, `os.statvfs` 3 GB guard & offline cache; (g) `SocialConnectAPI` Spotify Jam; (h) CDP search.
- **Target Split:** `py_modules/integrations/cdp/{transport,player_adapter,library_adapter,discovery_adapter,offline_adapter,jam_adapter}.py` (each ~250–500 lines).
- **Shared/Dead Code to Clean:** Duplicate `_strip_html` (also in `rpc_library.py` L1854) → move to `py_modules/core/text_utils.py`. Unify `_write_offline_cache_unlocked` / `save_discovery_mixes_cache` onto `core/storage.py` atomic writer.

### 2. `main.py` (3,052 lines)
- **Mixed Responsibilities:** (a) Decky lifecycle (`_main`, `_unload`, `_uninstall`, `_migration`); (b) inline `librespot` and `spotify_client` process management, prefs writing, CDP quality/crossfade sync (`start_spotify_client`, `start_librespot`, `_write_spotify_client_prefs`, `_sync_spotify_client_*`); (c) monolithic `get_status` (163L) aggregating 10+ subsystems; (d) monolithic `set_setting` (279L) `if/elif` dispatch; (e) ~80 two-line RPC forwarding wrappers (`def get_playlists(self, ...): return rpc_library.get_playlists(self, ...)`).
- **Target Split:**
  - `main.py` (<250 lines): Decky `Plugin` shell + RPC method registration.
  - `py_modules/integrations/engine/{librespot,spotify_client}.py`: engine lifecycle & prefs sync.
  - `py_modules/core/app.py`: `AppContext` & `get_status()` aggregator querying `FeatureRegistry.collect_status()`.
  - `py_modules/contracts/settings_schema.py`: table-driven `set_setting()` validation & side-effect hooks.
- **Dead/Obsolete Shims to Remove:** `from py_modules import *` (L39), `common._MAIN_MODULE = sys.modules.get(__name__)` global monkeypatch (L72), `_default_save_settings` / `_default_exec` aliases (L83–84), duplicate `_validate_eq_bands` (move to `features/equalizer/`).

### 3. `src/components/DeckifyExpandedModal.tsx` (2,918 lines)
- **Mixed Responsibilities:** (a) 65+ inline `callable()` declarations (L75–140); (b) modal shell, sidebar, & tab routing; (c) L2/R2 trigger navigation & A/B/X/Y modal focus management; (d) playback transport & seek accumulation; (e) artist/album/show drill-down navigation stack (`navigationHistoryRef`); (f) action modals & Jam QR modal wiring.
- **Target Split:**
  - `src/core/rpcClient.ts`: single typed `callable()` registry.
  - `src/app/modal/ExpandedModalShell.tsx` + `TabRouter.tsx` + `useNavigationStack.ts` (~300 lines each).
  - Feature tabs already partially extracted under `src/components/tabs/` move to `src/features/<domain>/`.
- **Dead/Duplicated Code to Clean:** Remove all 65+ local `const backend* = callable(...)` bindings duplicated across `DeckifyExpandedModal.tsx`, `src/index.tsx`, and tab files.

### 4. `py_modules/rpc_library.py` (2,690 lines)
- **Mixed Responsibilities:** (a) Playlists CRUD & native folder sync; (b) User library (liked tracks, albums, artists, shows, episodes, recent); (c) Search & Browse categories; (d) Discovery feed & `_fetch_made_for_you_section` (271L); (e) Lyrics, image proxy, recommendations, offline metadata annotation.
- **Target Split:** `py_modules/domains/{playlist_service,library_service,search_service,discovery_service,lyrics_service}.py`.
- **Dead/Duplicated Code to Clean:** Duplicate `_strip_html` (L1854), duplicate `_normalize_playlist_id` (L666, also in `cdp_bridge.py` L2183 and `resilience.py` L69) → centralize `normalize_spotify_uri()` in `core/spotify_uri.py`.

### 5. `src/index.tsx` (2,300+ lines)
- **Mixed Responsibilities:** (a) 35+ inline `callable()` declarations; (b) global `activeGameListeners` & `modalOpenListeners` pub/sub; (c) `setupChordListener` & chord action handlers; (d) QAM `Content` component (1,000+ lines) with transport, pinned pills, device dropdown, overlay controls, auth; (e) `DeckifyOverlayWrapper`, `GamescopeComposition`, `SteamClient.GameSessions` lifetime hooks.
- **Target Split:**
  - `src/index.tsx` (<120 lines): `definePlugin` registration only.
  - `src/app/qam/`: `QamPanel.tsx`, `QamTransport.tsx`, `PinnedPillsRow.tsx`, `DeviceSelector.tsx`, `AuthCard.tsx`.
  - `src/app/overlay/`: `OverlayHost.tsx` + `useGamescopeComposition.ts`.
  - `src/core/chordRouter.ts` & `src/core/gameSessionBridge.ts`.

### 6. `py_modules/rpc_playback.py` (1,797 lines)
- **Mixed Responsibilities:** (a) Playback transport, speed, `play_tracks` (167L); (b) Queue management + optimistic queue cache + URI-slice mutation; (c) Track likes TTL cache; (d) Spotify Connect device matching, DMI hardware detection (`_read_dmi_attr`), pull/transfer; (e) `start_radio` (392L!) + AI DJ.
- **Target Split:** `py_modules/domains/{playback_service,queue_service,connect_service,radio_service}.py`.
- **Dead/Duplicated Code to Clean:** `_extract_seed_id` / `_dedupe_uris` → move to `core/spotify_uri.py`. Break `start_radio` (392L) into 3 explicit strategy classes (`CdpStationStrategy`, `WebApiSeedStrategy`, `MultiArtistSynthesisStrategy`).

### 7. `py_modules/mpris.py` (1,545 lines)
- **Mixed Responsibilities:** (a) Pure-Python D-Bus binary wire-protocol marshaller/unmarshaller; (b) `MprisDbusSession` MPRIS2 object server; (c) `MprisBridge` worker process & BlueZ `mpris-proxy` supervisor.
- **Target Split:**
  - `py_modules/integrations/dbus/wire_codec.py` (~420 lines)
  - `py_modules/features/mpris/{session,bridge}.py` (~450 lines each)

---

## Architectural Patterns

### Pattern 1: Feature-Module Registration & Runtime Kill-Switches (Pillars 1 & 5)

**What:** Optional/volatile subsystems (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`) implement a uniform `FeatureModule` protocol and register with `FeatureRegistry`. Each module has a config flag (`feature_<name>_enabled`) AND an automatic circuit-breaker kill-switch (`tripped_reason`) that disables the feature on repeated crashes without affecting core playback.
**When to use:** All secondary/platform-specific features that interact with volatile OS subsystems (PipeWire, D-Bus, Steam CEF CDP, `hidraw`).
**Trade-offs:** Slight indirection on startup/status collection, in exchange for zero `main.py` bloat and instant fault isolation when SteamOS or Spotify updates break an integration.

```python
# py_modules/core/feature_registry.py
from typing import Protocol, Any

class FeatureModule(Protocol):
    name: str
    default_enabled: bool
    async def start(self, ctx: "AppContext") -> None: ...
    async def stop(self) -> None: ...
    async def on_settings_changed(self, changed_keys: set[str], settings: dict[str, Any]) -> None: ...
    def status(self) -> dict[str, Any]: ...

class FeatureRegistry:
    def __init__(self) -> None:
        self._modules: dict[str, FeatureModule] = {}
        self._tripped: dict[str, str] = {}  # name -> failure reason (kill-switch)

    def register(self, module: FeatureModule) -> None:
        self._modules[module.name] = module

    async def start_all(self, ctx: "AppContext") -> None:
        for name, mod in self._modules.items():
            if not ctx.settings.get(f"feature_{name}_enabled", mod.default_enabled):
                continue
            try:
                await mod.start(ctx)
            except Exception as exc:
                self._tripped[name] = str(exc)  # Isolate failure; never crash _main()
```

### Pattern 2: End-to-End Type-Safe Python ↔ TypeScript RPC Contracts (Pillar 2)

**What:** Because Decky Loader's PyInstaller sandbox ships **no third-party Python packages** (Pydantic's Rust `pydantic-core` binary would risk ABI mismatches across SteamOS 3.5–3.7+), `py_modules/contracts/` uses **Python stdlib `dataclasses` + `typing`**. A dev-time codegen script (`py_modules/contracts/codegen.py`) emits `contracts/rpc.schema.json` and `src/contracts/rpc.ts` (types, method name union, and lightweight runtime payload guards). All responses use a uniform envelope: `{ ok: true, data: T } | { ok: false, error: { code: ErrorCode, message: string, retryable: boolean } }`.
**When to use:** Every Python ↔ TypeScript boundary.
**Trade-offs:** Requires running `pnpm run codegen` (enforced by CI/pre-commit drift check) when RPC signatures change, in exchange for zero runtime dependencies and 100% compile-time + runtime contract parity.

### Pattern 3: Explicit Playback State Machine (Pillar 3)

**What:** A single `PlaybackStateMachine` in `py_modules/domains/playback_fsm.py` owns the canonical playback state: `idle | connecting | buffering | playing | paused | reconnecting | offline | error`. All state producers—Spotify Web API polls, `librespot` `--onevent` `AF_UNIX` pushes (`<5ms`), CDP `PlayerAPI`, and optimistic UI actions—submit typed `PlaybackEvent`s with a monotonic `seq` and `source_priority` (`onevent > cdp > web_api > optimistic`).
**When to use:** All playback state transitions, seekbar anchoring, and sleep/wake recovery.
**Trade-offs:** Slightly more upfront transition-table code, but eliminates rubberbanding, UI/engine desync, and multi-device Connect tug-of-war.

```
  [idle] ──(play_requested)──► [connecting] ──(engine_ready)──► [buffering]
    ▲                               │                               │
    │ (stop / disconnect)           │ (timeout/err)                 ▼ (audio_started)
    └─────────────────────────── [error] ◄────(network_lost)─── [playing] ◄──► [paused]
                                    ▲                               │
                                    └──(wake_fail)── [reconnecting] ◄┘ (sleep / wifi_drop)
```

### Pattern 4: Schema-Driven Settings & Unified Local Storage (Pillars 4 & 6)

**What:**
1. **Settings (`settings.json`):** Driven by `py_modules/contracts/settings_schema.py` (`schema_version`, field types, min/max bounds, defaults, UI control hints, and deterministic `v1 -> v2` migrations). Both `set_setting` and `SettingsTab` consume `contracts/settings.schema.json` so UI sliders/toggles and backend bounds cannot drift.
2. **Structured State & Caches (SQLite WAL + Atomic File I/O):** Consolidate `stats.py`, `lyrics_offsets.py`, offline mutation queue, and cache metadata indexes into a single SQLite database (`DECKY_PLUGIN_RUNTIME_DIR/deckify.db`, `PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;`) with bounded LRU/TTL eviction. Keep `settings.json` and `tokens.json` as atomic JSON (`write-temp + fsync + os.replace`) for human-inspectable backup/recovery.
**When to use:** All persistent user data, caches (`~/.cache/deckify/{images,lyrics}/`), and offline queues.

---

## Data Flow

### Request Flow (Typed Enveloped RPC)

```
[UI Component]
    ↓ calls typed method
[src/core/rpcClient.ts] (AbortController, debounce/coalesce, correlation ID)
    ↓ @decky/api call_plugin_method
[main.py Plugin.<method>] (thin router)
    ↓ validates args + checks FeatureRegistry / RateLimiter
[py_modules/domains/*] (updates PlaybackFSM or queries Integrations)
    ↓ returns { ok, data, error }
[src/core/rpcClient.ts] → [PlaybackStore / BannerBus] → [React Re-render]
```

### Key Data Flows

1. **CSP-Compliant Image Proxy:** `DeckifyImage.tsx` requests cover art via `rpcClient.getImage(url)` → `py_modules/integrations/image_proxy.py` (concurrency-throttled queue, path-traversal-guarded LRU disk cache) → returns `data:image/jpeg;base64,...` URI (Invariant #2).
2. **Event-Driven Playback Sync:** `librespot --onevent` writes to `AF_UNIX` `onevent.sock` (`<5ms`) → `PlaybackFSM.dispatch(OneventReceived)` → `decky.emit("playback_state", state)` → `src/core/playbackStore.ts` updates UI & `usePlaybackClock` anchor without polling heavy Web API endpoints (Invariant #8).
3. **Isolated PipeWire Audio Control:** `VolumeFader` & `Equalizer` resolve target sink-inputs via `resolve_spotify_sink_input_ids()`, explicitly filtering out `steamwebhelper` and `Chromium` streams (Invariant #7) and stripping `LD_LIBRARY_PATH` before spawning `pactl` / `pipewire` (Invariant #4).

---

## Hard Platform Invariants Compliance Matrix

| # | Invariant | Architectural Enforcement |
|---|-----------|---------------------------|
| 1 | **SteamOS `deck` UID 1000** | `py_modules/core/paths.py` resolves `DECK_USER`/`DECK_UID`/`DECK_HOME` dynamically; zero root-only paths or `sudo` inside runtime modules. |
| 2 | **Steam CEF CSP (Base64 Images)** | `src/shared/DeckifyImage.tsx` + `py_modules/integrations/image_proxy.py` is the sole image rendering path; ESLint rule bans raw `<img src="http...">` in `src/`. |
| 3 | **GamepadUI Spatial Navigation** | `src/shared/VirtualList.tsx` & modal shell enforce `flow-children="horizontal"` on horizontal groups (checked by custom ESLint rule) and deterministic focus trap/restore. |
| 4 | **`LD_LIBRARY_PATH` Stripping** | `main.py` strips `LD_LIBRARY_PATH` at import time AND `core/subprocess_env.py` provides a sanitized `clean_env()` helper mandatory for all `Popen`/`exec` calls. |
| 5 | **`__name__ == "_"` Sandbox** | `main.py` never indexes `sys.modules[__name__]`; `AppContext` DI container eliminates `common._MAIN_MODULE` completely. |
| 6 | **No `bin/py_modules/`** | Python packages live exclusively under `py_modules/`; `deploy.sh` & CI packaging check assert `bin/` contains only native binaries (`librespot`). |
| 7 | **`steamwebhelper`/`Chromium` Isolation** | All PipeWire/PulseAudio inspection goes through `py_modules/integrations/pipewire/sink_router.py`, which hard-denies `steamwebhelper` and `Chromium`. |
| 8 | **Spotify Rate-Limit Discipline** | `py_modules/core/resilience.py` token-bucket + priority queue ensures user actions preempt background polls and honors `Retry-After` + global 429 circuit breaker. |

---

## Anti-Patterns

### Anti-Pattern 1: `common._MAIN_MODULE` Global Monkeypatching
- **What people do:** Setting `common._MAIN_MODULE = sys.modules.get(__name__)` so submodules reach back into `Plugin` globals.
- **Why it's wrong:** Creates hidden circular dependencies, breaks unit test isolation, and couples every feature to `main.py`.
- **Do this instead:** Pass an explicit `AppContext` dependency container into domains and `FeatureModule.start(ctx)`.

### Anti-Pattern 2: Scattered Inline `callable()` Bindings
- **What people do:** Declaring `const backendFoo = callable<...>("foo")` inside 10+ UI components with hand-written TS types.
- **Why it's wrong:** Type signatures drift silently from Python, and `AbortController` / error envelopes / debouncing cannot be enforced centrally.
- **Do this instead:** Centralize all RPC calls in `src/core/rpcClient.ts` backed by generated `src/contracts/rpc.ts`.

### Anti-Pattern 3: Monolithic Catch-All Modules (`cdp_bridge.py`, `main.py`)
- **What people do:** Appending every new feature's CDP call, RPC wrapper, and state flag into the same 3,000-line file.
- **Why it's wrong:** Makes testing slow, causes merge conflicts, and risks regressions in unrelated subsystems.
- **Do this instead:** Split by domain (`integrations/cdp/*`, `domains/*`) and attach optional features via `FeatureRegistry`.

---

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| Spotify Web API | `SpotifyClient` + token-bucket priority queue + 429 circuit breaker | User actions preempt polls; offline mutations queued in SQLite |
| Steam CEF CDP (9229) | `integrations/cdp/transport.py` + 5 domain adapters + kill-switch | Protected by compatibility matrix & DOM fallback tests |
| `librespot` / `spotify_client` | `integrations/engine/` + `AF_UNIX` `--onevent` push | Clean `LD_LIBRARY_PATH` env; `TaskSupervisor` PID/process cleanup |
| PipeWire / PulseAudio | `integrations/pipewire/` + isolated `pipewire -c` EQ | Strict `steamwebhelper`/`Chromium` allow/deny-list |
| BlueZ / D-Bus MPRIS2 | `integrations/dbus/wire_codec.py` + `features/mpris/` | Pure-Python wire protocol; zero C-extension ABI issues |
| LRCLIB | `domains/lyrics_service.py` + `.lrc` disk cache | Circuit-breaker protected; prefetched battery-safely |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| `src/` ↔ `main.py` | `@decky/api` enveloped RPC (`{ ok, data, error }`) + `decky.emit` push | Typed via `contracts/rpc.schema.json` -> `src/contracts/rpc.ts` |
| `main.py` ↔ `domains/` | `AppContext` method calls | `main.py` is a thin adapter with zero business logic |
| `core/` ↔ `features/` | `FeatureModule` protocol + `FeatureRegistry` | Features subscribe to `PlaybackFSM` & settings events; kill-switch isolated |

---

## Sources

- Direct codebase AST & structural inspection (`main.py`, `py_modules/cdp_bridge.py`, `py_modules/rpc_library.py`, `py_modules/rpc_playback.py`, `py_modules/mpris.py`, `py_modules/resilience.py`, `py_modules/common.py`, `src/components/DeckifyExpandedModal.tsx`, `src/index.tsx`, `plugin.json`, `package.json`, `deploy.sh`)
- `.planning/notes/industry-standards-modernization.md` (51-pillar authoritative specification & 8 Hard Platform Invariants)
- `.planning/todos/pending/monolith-decomposition-inventory.md`

---
*Architecture research for: Deckify v0.2-beta Industry Standards Modernization*
*Researched: 2026-12-03*
