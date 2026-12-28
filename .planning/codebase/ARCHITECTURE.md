---
last_mapped_commit: 76dfeadcd678503a8be4a399ce9875758687d9df
last_mapped_at: 2026-12-29
---
<!-- refreshed: 2026-12-29 -->
# Architecture

**Analysis Date:** 2026-12-29

## System Overview

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                   SteamOS GamepadUI (CEF Renderer)                        │
├───────────────────┬───────────────────────┬───────────────────────────────┤
│ Quick Access Menu │ DeckifyExpandedModal  │ DeckifyOverlayWrapper / TV    │
│ `src/app/qam/`    │ `src/app/modal/`      │ `src/app/overlay/` `app/tv/`  │
├───────────────────┴───────────────────────┴───────────────────────────────┤
│ Feature Tabs & Views: `src/features/{library,playback,local,settings,     │
│                        soundtracks,stats,onboarding}/`                    │
├───────────────────────────────────────────────────────────────────────────┤
│ Shared UI, Hooks, Utils & i18n: `src/shared/`  `src/i18n/`                │
├───────────────────────────────────────────────────────────────────────────┤
│ Frontend Core Runtime, Stores & Valibot RPC Client                        │
│ `src/core/pluginRuntime.tsx`  `src/core/stores/`  `src/core/rpc/`         │
│ `src/contracts/` (generated TS types, validators, settings metadata)      │
└────────────────────────────────────┬──────────────────────────────────────┘
                                     │ @decky/api callable() / addEventListener()
                                     ▼ (fail-closed Valibot validation, 15s timeout)
┌───────────────────────────────────────────────────────────────────────────┐
│ Backend Composition Root & RPC Facade (`main.py:Plugin`)                  │
│ Composes 5 mixins: `py_modules/rpc/{playback,library,settings,audio,      │
│                                      ecosystem}_mixin.py` (`@rpc_safe`)   │
├───────────────────────┬──────────────────────────┬────────────────────────┤
│ Domains (Rank 2)      │ Features (Rank 2)        │ Integrations (Rank 2)  │
│ `py_modules/domains/` │ `py_modules/features/`   │ `py_modules/           │
│ - `audio/`            │ - `equalizer.py`, `dock` │    integrations/`      │
│ - `library/`          │ - `eco.py`, `spectrum`   │ - `spotify/` (API/PKCE)│
│ - `playback/` (FSM)   │ - `soundtrack`, `stats`  │ - `cdp/` (:9229 bridge)│
│                       │ - `backup`, `voice/`     │ - `images/proxy.py`    │
│                       │ - `local_music/`, `wol`  │ - `mpris/` (D-Bus wire)│
│                       │ - `safe_mode`, `ha_emit` │ - `steam/` (evdev/VDF) │
├───────────────────────┴──────────────────────────┴────────────────────────┤
│ Core Infrastructure (Rank 1): `py_modules/core/`                          │
│ `AppContext`, `FeatureRegistry` (12 kill-switches), `TaskSupervisor`,     │
│ `LifecycleOrchestrator`, `StorageService` (SQLite WAL v4), `ProfileManager`│
│ `CircuitBreaker` (`@rpc_safe`), structured redacting logging, `decky_shim`│
├───────────────────────────────────────────────────────────────────────────┤
│ Contracts — Single Source of Truth (Rank 0): `py_modules/contracts/`      │
│ Codegen (`scripts/codegen.py`) -> `contracts/*.schema.json`,              │
│ `py_modules/core/default_settings_gen.py`, `src/contracts/*.ts`           │
└────────────────────────────────────┬──────────────────────────────────────┘
                                     │
                                     ▼
┌───────────────────────────────────────────────────────────────────────────┐
│ Host SteamOS Runtime & External Services                                  │
│ `librespot` (with `--onevent` Unix sock) | Flatpak Spotify Desktop (CDP)  │
│ PipeWire / PulseAudio (`pactl`) | MPRIS2 D-Bus (UID 1000) | SQLite WAL DB │
│ Spotify Web API & CDN | LRCLIB | Home Assistant webhook/MQTT | Steam VDF  │
└───────────────────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| Plugin Entry (Frontend) | Registers `/deckify` route, `DeckifyOverlay` global component, Steam main menu entry, event subscriptions, chord listener, and `SteamClient.GameSessions` app-lifetime listener. | `src/index.tsx` |
| Plugin Runtime | Manages module-level `runtimeState`, theme/notification/chord wiring, `openExpandedView()`, and typed RPC helper aliases. | `src/core/pluginRuntime.tsx` |
| Valibot RPC Client | Wraps `@decky/api` `callable()` with 15s timeout, fail-closed Valibot schema validation, redacted issue logging, and `AbortSignal` support. | `src/core/rpc/base.ts` |
| External Stores | Zero-dependency `useSyncExternalStore` stores with shallow-equality bailout and memoized selectors (`playback`, `settings`, `auth`, `modalNav`). | `src/core/stores/storeFactory.ts` |
| Quick Access Menu | Sidebar mini-player, transport controls, auth/QR login panel, offline outbox banner, and pinned playlists strip. | `src/app/qam/QuickAccessMenu.tsx` |
| Expanded Modal | Full-screen controller-navigable modal orchestrating tabs, drilldowns, chords, lyrics, TV split-view, and overlays. | `src/app/modal/DeckifyExpandedModal.tsx` |
| Overlay & Pocket Mode | Global GamepadUI overlay HUD, Gamescope composition hook, silent notification banner, BT profile alerts, and pocket-mode lock screen. | `src/app/overlay/DeckifyOverlayWrapper.tsx` |
| Image Pipeline (FE) | Enforces exact-host allowlist, raster Base64 `data:` / `local-cover://` validation, queuing, and in-memory caching for Steam CEF CSP compliance. | `src/shared/components/imagePipeline.ts` |
| `Plugin` Composition Root | Strips `LD_LIBRARY_PATH`, initializes `AppContext`, composes 5 RPC mixins, exposes Decky lifecycle hooks (`_main`, `_unload`, `_uninstall`, `_migration`, `_on_deck_sleep`, `_on_deck_resume`). | `main.py` |
| RPC Mixins | Thin `@rpc_safe`-decorated method routers for `playback`, `library`, `settings`, `audio`, and `ecosystem` domains. | `py_modules/rpc/__init__.py` |
| `AppContext` & `PluginState` | Explicit DI container (`settings`, `storage`, `playback_fsm`, `supervisor`, `feature_registry`, `deprecations`) and per-instance dataclass defaults. | `py_modules/core/app_context.py`, `py_modules/core/plugin_state.py` |
| `LifecycleOrchestrator` | Startup sequence, SQLite/profile/local-media init, stale game override recovery, periodic cache eviction & 45s watchdog, sleep/resume, and ordered teardown. | `py_modules/core/lifecycle_orchestrator.py` |
| `FeatureRegistry` | Runtime kill-switches, live start/stop hooks, and fail-open per-session quarantine for all 12 optional subsystems (`OPTIONAL_FEATURE_IDS`). | `py_modules/core/feature_registry.py`, `py_modules/core/subsystems.py` |
| `TaskSupervisor` | Supervised async task lifecycle with restart backoff and POSIX process-group teardown (`SIGTERM` -> `SIGKILL`). | `py_modules/core/supervisor.py` |
| `StorageService` | Thread-safe SQLite WAL database (`deckify.db`, schema v4) with migrations `v1`–`v4`, integrity check/quarantine, profile namespacing, coalesced flushes, and LRU cache eviction. | `py_modules/core/storage.py`, `py_modules/core/db.py` |
| `PlaybackStateMachine` | Thread-safe single source of truth for playback state (`idle`, `connecting`, `buffering`, `playing`, `paused`, `reconnecting`, `offline`, `error`) with monotonic `seq` and backend-aware source priorities. | `py_modules/domains/playback/fsm.py` |
| Audio Engine & Devices | Spawns/monitors `librespot` or Flatpak Spotify Desktop client (`audio.engine`), manages prefs syncing, PipeWire sink-input inspection, and suspend/resume monitoring. | `py_modules/domains/audio/engine.py`, `py_modules/domains/audio/lifecycle.py` |
| Spotify Integration | HTTP client with rate-limit circuit breaker, PKCE OAuth LAN server, reentrant `TokenLifecycleLock`, and LRCLIB lyrics client. | `py_modules/integrations/spotify/client.py`, `py_modules/integrations/spotify/auth.py` |
| CDP Bridge | Connects to local Spotify CEF DevTools (`127.0.0.1:9229`) for features absent from Spotify Web API (Canvas, mixes, library folders, offline, Jam, speed/like sync). | `py_modules/integrations/cdp/client.py` |
| Image Proxy (BE) | Fetches exact-host-allowlisted Spotify/Steam CDN images, checks magic/MIME/size bounds, persists safely under `~/.cache/deckify/images/`, and serves Base64 data URIs. | `py_modules/integrations/images/proxy.py` |
| MPRIS2 Bridge | Pure-stdlib D-Bus wire protocol service and UID-1000 worker bridge exposing `org.mpris.MediaPlayer2`. | `py_modules/integrations/mpris/service.py` |
| Steam Integration | Evdev controller chord watcher, SteamOS mode detection (GamepadUI/Desktop/Headless), Steam VDF installed-game parser, and host system helpers. | `py_modules/integrations/steam/` |
| Contract Codegen | Pure-stdlib generator turning `py_modules/contracts/` into JSON Schemas, `default_settings_gen.py`, TS interfaces, Valibot schemas, and settings metadata. | `scripts/codegen.py` |

## Pattern Overview

**Overall:** Strictly layered, contract-driven plugin architecture with a thin composition root, explicit DI (`AppContext`), backend-authoritative FSM, and fail-closed RPC validation.

**Key Characteristics:**
- **Contract Single Source of Truth:** Define all cross-language dataclasses, settings bounds, feature IDs, and `RPC_SPECS` in `py_modules/contracts/`. Run `pnpm run codegen` (`scripts/codegen.py`) to regenerate `contracts/*.schema.json`, `py_modules/core/default_settings_gen.py`, `src/contracts/rpc.ts`, `src/contracts/validators.ts`, `src/contracts/settingsMeta.ts`, and `src/contracts/types.ts`. Enforce zero drift via `pnpm run codegen:check` and `tests/contract/test_codegen_contracts.py`.
- **Enforced Layering (Backend):** `scripts/check_import_layering.py` enforces Python AST dependency direction `contracts (0) -> core (1) -> domains / features / integrations (2) -> rpc (3) -> main (4)` and forbids new file-level circular SCCs (existing legacy entries sit in a shrink-only allowlist).
- **Enforced Layering (Frontend):** `eslint.config.js` enforces `no-restricted-imports` so `features` never imports `app`, and `core`/`contracts`/`shared`/`i18n` never import `features` or `app`.
- **Fail-Open Subsystem Quarantine:** Optional subsystems (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`, `input_chords`, `sleep_timer`) register in `FeatureRegistry`. A crashing optional feature is quarantined for the session and emits `feature_quarantined` without disrupting playback.
- **Fail-Closed RPC Boundary:** Frontend calls through `invokeValidated()` (`src/core/rpc/base.ts`) enforce a 15-second timeout and strict Valibot parsing, resolving a redacted `{ ok: false, error: { code: "validation_error", retryable: false } }` envelope on mismatch. Backend handlers wrap errors via `@rpc_safe` (`py_modules/core/circuit_breaker.py`).
- **CSP Bypass Proxy:** Steam GamepadUI CEF blocks external CDN images. All cover art flows through `py_modules/integrations/images/proxy.py` and `src/shared/components/imagePipeline.ts` as validated Base64 raster `data:` URIs or `local-cover://<sha256>` references. ESLint rule `deckify/no-raw-img` blocks raw `<img>` tags in `src/`.
- **Strict File-Size & Quality Gates:** `scripts/check_file_size.py` caps production files at 800 lines (`ts:root` 600, `py:other` 400); currently zero handwritten production files exceed budget. Both Vitest (`vitest.config.ts`) and pytest/coverage (`pyproject.toml`) enforce 100% coverage thresholds.

## Layers

### Frontend Layers (`src/`)

**Contracts (`src/contracts/`):**
- Purpose: Generated TypeScript domain types, RPC interfaces, Valibot validators, and tree-shakeable settings metadata.
- Location: `src/contracts/` (4 prod files: `rpc.ts`, `settingsMeta.ts`, `types.ts`, `validators.ts`)
- Contains: Codegen outputs derived from `py_modules/contracts/`.
- Depends on: `valibot` only.
- Used by: All frontend layers.

**Core (`src/core/`):**
- Purpose: RPC transport, external stores, runtime event/chord coordination, theming, notifications, banner bus, request coalescing, and Steam main menu patching.
- Location: `src/core/` (26 prod files)
- Contains: `rpc/`, `stores/`, `pluginRuntime.tsx`, `pluginRuntimeChords.ts`, `chords.ts`, `coalesce.ts`, `notifications.ts`, `bannerBus.ts`, `themeBus.ts`, `styles.ts`, `steamMenu.tsx`.
- Depends on: `src/contracts/`, `@decky/api`, `@decky/ui`, `valibot`. (Legacy exception: `src/core/pluginRuntime.tsx` imports `DeckifyExpandedModal` via eslint-disable to launch `showModal`.)
- Used by: `src/app/`, `src/features/`, `src/shared/` (`imagePipeline.ts` uses `rpcClient`).

**Shared & i18n (`src/shared/`, `src/i18n/`):**
- Purpose: Reusable UI primitives, gamepad focus wrappers, virtualized lists, image pipeline, playback/navigation hooks, and 9-locale translation dictionaries (`en`, `de`, `es`, `fr`, `ja`, `ko`, `nl`, `pt-BR`, `zh-CN`).
- Location: `src/shared/` (30 prod files), `src/i18n/` (11 prod files)
- Contains: `DeckifyImage`, `InteractiveRow`, `DeckifyPillButton`, `VirtualList`, `TrackRowItem`, `ActionLegendBar`, `DeckifyErrorBoundary`, `usePlaybackClock`, `usePlaybackStatus`, `useTriggerNavigation`, `useFeatureStatuses`.
- Depends on: `src/contracts/`, `src/core/`, `@decky/ui`, `@tanstack/react-virtual`.
- Used by: `src/features/`, `src/app/`.

**Features (`src/features/`):**
- Purpose: Self-contained domain UI slices and modals.
- Location: `src/features/{library,local,onboarding,playback,settings,soundtracks,stats}/` (58 prod files)
- Contains: Tab views (`PlaylistsTab`, `DiscoveryTab`, `SearchTab`, `NowPlayingTab`, `LyricsTab`, `QueueTab`, `DevicesTab`, `LocalMusicTab`, `SoundtracksTab`, `StatsTab`, `SettingsTab`) and feature modals (`PlaylistCleanerModal`, `AudioFeaturesFilterModal`, `GameEqModal`, `OnboardingWizardModal`, `LatencyCalibrationModal`).
- Depends on: `src/contracts/`, `src/core/`, `src/shared/`, `src/i18n/`.
- Used by: `src/app/`.

**App Shell (`src/app/`, `src/index.tsx`):**
- Purpose: Top-level Decky Loader entry surfaces composing feature tabs, modals, overlays, and TV split-view.
- Location: `src/index.tsx`, `src/app/{modal,overlay,qam,tv}/` (22 prod files)
- Contains: `QuickAccessMenu`, `DeckifyExpandedModal` (+ split helpers `modalCoreHooks.ts`, `modalTabRenderer.tsx`, `modalDrilldowns.ts`, `modalChordHandlers.ts`, `modalOverlays.tsx`), `DeckifyOverlayWrapper`, `PocketModeOverlay`, `SilentBanner`, `TvSplitView`.
- Depends on: `src/features/`, `src/shared/`, `src/core/`, `src/contracts/`, `src/i18n/`.
- Used by: Decky Loader frontend runtime.

### Backend Layers (`main.py`, `py_modules/`)

**Contracts — Rank 0 (`py_modules/contracts/`):**
- Purpose: Single Source of Truth for RPC envelopes, domain DTOs, `SettingsV2`, `FieldMeta` constraints, `OPTIONAL_FEATURE_IDS`, and `RPC_SPECS`.
- Location: `py_modules/contracts/` (7 files)
- Contains: Pure dataclass definitions using `@contract`.
- Depends on: Python standard library only.
- Used by: All backend layers and `scripts/codegen.py`.

**Core — Rank 1 (`py_modules/core/`):**
- Purpose: Cross-cutting runtime infrastructure: DI container, lifecycle orchestration, settings/config, atomic I/O, path-traversal guards, SQLite WAL storage + migrations `v1`–`v4`, profile manager, circuit breaker, task supervisor, feature registry, redacting logger, privacy/diagnostics, resilience bookmarks & `onevent` parsing.
- Location: `py_modules/core/` (36 files including `migrations/v1.py`–`v4.py`)
- Contains: `app_context.py`, `config.py`, `decky_shim.py`, `storage.py`, `db.py`, `feature_registry.py`, `supervisor.py`, `lifecycle_orchestrator.py`, `circuit_breaker.py`, `logging.py`, `paths.py`, `atomic_io.py`, `profiles.py`, `resilience*.py`, `settings_rpc*.py`.
- Depends on: `py_modules/contracts/` (15 legacy upward imports remain in `scripts/check_import_layering.py` shrink-only allowlist).
- Used by: `domains`, `features`, `integrations`, `rpc`, `main.py`.

**Domains — Rank 2 (`py_modules/domains/`):**
- Purpose: Core Spotify/Deckify business logic split into three bounded contexts.
- Location: `py_modules/domains/{audio,library,playback}/` (31 files)
- Contains:
  - `audio/`: `device.py`, `engine.py`, `lifecycle.py` (engine startup, prefs, PipeWire sink parsing, suspend/resume monitor).
  - `library/`: `catalog.py`, `playlists*.py`, `discovery*.py`, `podcasts.py`, `audio_features.py`, `jam.py`, `offline.py`.
  - `playback/`: `fsm.py`, `controls*.py`, `polling.py`, `queue.py`, `radio.py`, `lyrics*.py`, `prefetch.py`, `volume*.py`, `local_player*.py`.
- Depends on: `contracts`, `core`, sibling Rank 2 modules.
- Used by: `rpc/`, `main.py`.

**Features — Rank 2 (`py_modules/features/`):**
- Purpose: Optional and value-add hardware/ecosystem capabilities (mostly gated by `FeatureRegistry`).
- Location: `py_modules/features/` (30 files including `local_music/` and `voice/`)
- Contains: `equalizer*.py`, `dock.py`, `eco.py`, `spectrum.py`, `soundtrack*.py`, `stats.py`, `backup*.py`, `sleep_timer.py`, `bluetooth_profiles.py`, `cutscene.py`, `pocket_mode.py`, `safe_mode.py`, `flatpak_installer.py`, `ha_emitter.py`, `romanize.py`, `cjk_tables.py`, `wol.py`, `local_music/`, `voice/`.
- Depends on: `contracts`, `core`, sibling Rank 2 modules.
- Used by: `rpc/`, `core/subsystems.py`, `main.py`.

**Integrations — Rank 2 (`py_modules/integrations/`):**
- Purpose: Adapters for external protocols, local sockets, OS services, and third-party APIs.
- Location: `py_modules/integrations/{cdp,images,mpris,spotify,steam}/` (29 files)
- Contains: `cdp/` (local CEF DevTools `127.0.0.1:9229`), `images/proxy.py`, `mpris/` (pure-stdlib D-Bus wire + UID 1000 worker), `spotify/` (Web API client, PKCE OAuth LAN server, `TokenLifecycleLock`, LRCLIB), `steam/` (evdev `input_watch.py`, `mode.py`, `system.py`, `vdf_parser.py`).
- Depends on: `contracts`, `core`.
- Used by: `domains/`, `features/`, `rpc/`, `main.py`.

**RPC Mixins — Rank 3 (`py_modules/rpc/`):**
- Purpose: Domain-grouped RPC surface mixed into `main.Plugin`, applying `@rpc_safe` and delegating to Rank 2 modules.
- Location: `py_modules/rpc/{audio,ecosystem,library,playback,settings}_mixin.py` (6 files)
- Contains: `AudioRpcMixin`, `EcosystemRpcMixin`, `LibraryRpcMixin`, `PlaybackRpcMixin`, `SettingsRpcMixin`.
- Depends on: `contracts`, `core`, `domains`, `features`, `integrations`.
- Used by: `main.py`.

**Composition Root — Rank 4 (`main.py`):**
- Purpose: Decky Loader plugin entrypoint. Strips `LD_LIBRARY_PATH`, creates `Plugin` combining all 5 RPC mixins, initializes `AppContext` & `FeatureRegistry`, and delegates lifecycle hooks to `lifecycle_orchestrator.py`.
- Location: `main.py` (352 lines)
- Depends on: All lower layers.
- Used by: Decky Loader Python runtime (`plugin_loader`).

## Data Flow

### Primary Request Path (Playback Control & State Sync)

1. User triggers a control in `src/app/qam/QuickAccessMenu.tsx` or `src/app/modal/DeckifyExpandedModal.tsx` (or via controller chord handled by `src/core/pluginRuntimeChords.ts`).
2. Frontend invokes a typed RPC method via `rpcClient` (`src/core/rpc/index.ts`) -> `invokeValidated()` (`src/core/rpc/base.ts:144`), attaching a 15s timeout and Valibot response schema.
3. Decky Loader routes the call over its local IPC bridge to the matching `@rpc_safe` method on `main.Plugin` (`py_modules/rpc/playback_mixin.py:48`).
4. The mixin delegates to `py_modules/domains/playback/controls.py`, which checks `TokenLifecycleLock` (`py_modules/integrations/spotify/auth.py:12`), calls Spotify Web API (`py_modules/integrations/spotify/client.py`) or local CDP/player (`py_modules/integrations/cdp/`, `local_player.py`), and updates `PlaybackStateMachine` (`py_modules/domains/playback/fsm.py:51`) with a monotonic `seq`.
5. Event-driven updates from `librespot --onevent` pass through `librespot-event.sh` -> Unix domain socket -> `LibrespotEventServer` (`py_modules/core/resilience_events.py`), minimizing polling against Spotify Web API rate limits.
6. Backend emits Decky events (`track_metadata`, `librespot_event`, `settings_changed`, `eco_status_changed`, `audio_sink_event`, `offline_outbox_ready`, `steamos_mode_changed`) consumed by `subscribePluginEvents()` (`src/index.tsx:131`).
7. Frontend validates sequence ordering with `shouldAcceptSeq()` (`src/shared/hooks/usePlaybackStatus.ts`), updates external stores (`src/core/stores/playbackStore.ts`), and re-renders subscribed leaves (`QamProgressLeaf`, `NowPlayingControlsLeaf`, `DeckifyOverlay`).

### Image Retrieval Flow (Base64 CSP Proxy)

1. Component renders `<DeckifyImage src={url} />` (`src/shared/components/DeckifyImage.tsx`).
2. `src/shared/components/imagePipeline.ts` validates the URL against `ALLOWED_REMOTE_IMAGE_HOSTS`, `SAFE_RASTER_DATA_URI_RE`, or `LOCAL_COVER_RE` (`local-cover://<64-hex>`).
3. On memory-cache miss, the queued fetcher calls `rpcClient.getImage(url)`.
4. `py_modules/integrations/images/proxy.py` validates exact hostname against `ALLOWED_IMAGE_HOSTS`, enforces `MAX_IMAGE_BYTES` and allowed raster MIME types, stores bytes safely via `resolve_safe_cache_path()` (`py_modules/core/paths.py:29`) + `atomic_write_bytes()`, records LRU metadata in SQLite `cache_index`, and returns a Base64 `data:` URI.
5. Frontend stores the URI in `imgMemoryCache` and renders it inside CEF without violating CSP.

### Startup & Teardown Lifecycle

1. `main.py` strips `LD_LIBRARY_PATH` at import time (`py_modules/core/decky_shim.py:39`), instantiates `Plugin`, applies `PluginState` defaults, creates `AppContext`, and registers 12 subsystems via `register_all_subsystems()` (`py_modules/core/subsystems.py:12`).
2. `Plugin._main()` delegates to `lifecycle_orchestrator.run_plugin_main()` (`py_modules/core/lifecycle_orchestrator.py:34`): configures rotating redacting logs, starts `TaskSupervisor`, cleans stale runtime/PID files, initializes `StorageService` (SQLite WAL v4 + legacy JSON migration), initializes `ProfileManager` and `LocalMusicScanner`/`LocalPlayerManager`, starts `SuspendResumeMonitor`, `VolumeFader`, `VoiceActivityDetector`, `LibrespotEventServer`, starts all optional subsystems via `FeatureRegistry.start_all()`, starts playback polling/engine (`librespot` or `spotify_client`), and restores EQ/dock/stale game audio overrides.
3. On `_unload()` / `_uninstall()`, `teardown_plugin_subsystems()` shuts down `TaskSupervisor`, cancels maintenance tasks, stops `FeatureRegistry` subsystems, stops monitors/event server/local player/audio engines/OAuth server, flushes coalesced stats & storage writes, and closes SQLite.

**State Management:**
- **Frontend:** `useSyncExternalStore`-backed stores in `src/core/stores/` (`playbackStore`, `settingsStore`, `authStore`, `modalNavStore`) with shallow-equality bailout and memoized selectors, plus lightweight `runtimeState` in `src/core/pluginRuntime.tsx` for event-handler globals.
- **Backend Authoritative Playback:** `PlaybackStateMachine` (`py_modules/domains/playback/fsm.py`) arbitrates conflicting sources (`local_player`, `onevent`/`cdp`, `user_intent`, `web_api`, `system`) by priority according to active `audio_backend` and emits monotonic `seq` + `boot_id`.
- **Persistent State:**
  - User settings: JSON (`settings.json`) derived from `SettingsV2` defaults (`py_modules/core/default_settings_gen.py`) written atomically.
  - Multi-account profiles & tokens: `ProfileManager` (`py_modules/core/profiles.py`).
  - Relational/operational state: SQLite WAL `deckify.db` via `StorageService` (`py_modules/core/storage.py`) — tables: `listening_stats_daily`, `lyrics_offsets`, `queue_metadata`, `session_bookmarks`, `cache_index` (v1); `offline_mutation_outbox` (v2); `local_tracks` + `profile_id` namespacing (v3); `playlist_cleaner_snapshots`, `audio_features_cache`, `play_history`, `artist_releases_cache` (v4).
  - Binary cache: `~/.cache/deckify/images/` tracked by `cache_index`.

## Key Abstractions

**`AppContext` (`py_modules/core/app_context.py`):**
- Purpose: Explicit DI container replacing module-level globals across subsystems.
- Examples: `py_modules/core/lifecycle_orchestrator.py`, `py_modules/core/feature_registry.py`, `py_modules/features/sleep_timer.py`
- Pattern: Dataclass service locator with typed convenience properties (`storage`, `playback_fsm`, `deprecations`, `supervisor`).

**`FeatureRegistry` (`py_modules/core/feature_registry.py`):**
- Purpose: Uniform lifecycle, kill-switch persistence, and fail-open session quarantine for 12 optional subsystems.
- Examples: `py_modules/core/subsystems.py`, `py_modules/contracts/features.py`
- Pattern: Registry + guarded execution (`run_guarded_async`) emitting `feature_quarantined`.

**`PlaybackStateMachine` (`py_modules/domains/playback/fsm.py`):**
- Purpose: Thread-safe FSM resolving race conditions across Web API polls, `librespot --onevent`, CDP, local player, and optimistic user intent.
- Examples: `py_modules/domains/playback/controls.py`, `py_modules/domains/playback/polling.py`
- Pattern: Priority-ranked state machine with `RLock` and monotonic `seq`.

**`TokenLifecycleLock` (`py_modules/integrations/spotify/auth.py`):**
- Purpose: Reentrant per-task async lock serializing token refresh, OAuth callback exchange, profile switching, and logout without self-deadlocking when profile switch pauses playback.
- Examples: `py_modules/integrations/spotify/auth.py`
- Pattern: Reentrant async mutex.

**`invokeValidated()` (`src/core/rpc/base.ts`) & `@rpc_safe` (`py_modules/core/circuit_breaker.py`):**
- Purpose: Symmetric boundary hardening with timeouts, Valibot fail-closed validation, circuit breaking, and secret redaction.
- Examples: `src/core/rpc/playback.ts`, `py_modules/rpc/playback_mixin.py`
- Pattern: Decorator / gateway wrapper.

**`createExternalStore()` / `createStoreHook()` (`src/core/stores/storeFactory.ts`):**
- Purpose: Minimal reactive state container avoiding Redux/Zustand bundle weight while preserving React 18/19 `useSyncExternalStore` tearing safety.
- Examples: `src/core/stores/playbackStore.ts`, `src/core/stores/settingsStore.ts`
- Pattern: External store + memoized selector hook.

## Entry Points

**Frontend Plugin Entry:**
- Location: `src/index.tsx` (`definePlugin`)
- Triggers: Loaded by Decky Loader inside SteamOS GamepadUI CEF.
- Responsibilities: Resets runtime state, fetches initial status, subscribes to 7 backend event channels, registers `/deckify` route and `DeckifyOverlay`, patches Steam menu (`src/core/steamMenu.tsx`), binds global controller chords and `SteamClient.GameSessions` app-lifetime hooks.

**Backend Plugin Entry:**
- Location: `main.py` (`class Plugin`)
- Triggers: Loaded by Decky Loader Python runtime (`plugin_loader`).
- Responsibilities: Strips `LD_LIBRARY_PATH`, composes 5 RPC mixins, initializes `AppContext`/`FeatureRegistry`, delegates `_main`, `_unload`, `_uninstall`, `_migration`, `_on_deck_sleep`, `_on_deck_resume` to `lifecycle_orchestrator.py`.

**`librespot` Event Emitter:**
- Location: `librespot-event.sh`
- Triggers: Executed by `librespot --onevent` on track/play/pause/seek/volume/session events.
- Responsibilities: Writes `KEY=VALUE` payload over `DECKIFY_EVENT_SOCK` Unix domain socket to `LibrespotEventServer` (`py_modules/core/resilience_events.py`) using `socat`, `nc`, or `curl`.

**Contract Codegen CLI:**
- Location: `scripts/codegen.py`
- Triggers: `pnpm run codegen` / `pnpm run codegen:check` (CI & pre-commit check).
- Responsibilities: Generates JSON Schemas (`contracts/`), `py_modules/core/default_settings_gen.py`, and `src/contracts/{rpc,validators,settingsMeta,types}.ts`.

**Build Bundle Entry:**
- Location: `rollup.config.js` (delegates to `@decky/rollup`)
- Triggers: `pnpm run build`
- Responsibilities: Bundles `src/index.tsx` into `dist/index.js` (verified by `scripts/check-bundle-budget.mjs`).

## Architectural Constraints

- **Steam CEF Content Security Policy (ADR-0001, `docs/adr/0001-base64-csp-image-proxy.md`):** External HTTP/HTTPS image URLs are blocked in GamepadUI CEF. Always route remote cover art through `py_modules/integrations/images/proxy.py` and render with `<DeckifyImage />` (`deckify/no-raw-img` enforced by ESLint).
- **`LD_LIBRARY_PATH` Stripping (ADR-0002, `docs/adr/0002-ld-library-path-stripping.md`):** Decky Loader's PyInstaller `LD_LIBRARY_PATH` breaks system binaries (`librespot`, `openssl`, `pactl`). Strip it at module import time in `main.py` and `py_modules/core/decky_shim.py`.
- **`steamwebhelper` / Chromium PipeWire Isolation (ADR-0003, `docs/adr/0003-steamwebhelper-pipewire-isolation.md`):** Steam UI click sounds run under `steamwebhelper` / `"Chromium"`. Any sink-input inspection or ducking MUST explicitly ignore those streams to avoid muting Steam UI audio via `module-stream-restore`.
- **Spotify CEF CDP Bridge (ADR-0004, `docs/adr/0004-spotify-cdp-platform-registry-bridge.md`):** Non-Web-API Spotify features bridge over local DevTools (`127.0.0.1:9229`) and `Platform.Registry`, always gated behind the `cdp_bridge` kill-switch.
- **Decky Sandbox `__name__ == "_"` (ADR-0005, `docs/adr/0005-decky-main-sandbox-name.md`):** Never index `sys.modules[__name__]` inside `main.py`; use `sys.modules.get(__name__)` and inject dependencies via `AppContext`.
- **D-Pad Spatial Navigation:** Horizontal button rows MUST use `flow-children="horizontal"`, never `flow-children="row"` (enforced by ESLint `deckify/no-flow-children-row`). Styled `<DialogButton>` elements should define `onGamepadFocus`/`onGamepadBlur` or use `DeckifyPillButton`.
- **Spotify Web API Rate Limiting (`docs/SPOTIFY_RATE_LIMITS.md`):** Never continuously poll heavy library/queue/recently-played endpoints. Rely on `librespot --onevent` pushes and adaptive polling intervals (`POLL_INTERVAL_RELAXED_S` 20s vs `POLL_INTERVAL_FAST_S` 3s in `py_modules/core/resilience_events.py`).
- **Threading & Concurrency:** Backend runs on an `asyncio` event loop; blocking SQLite, disk, and subprocess calls must use `_exec()` / executors or locks (`threading.RLock` in `StorageService` and `PlaybackStateMachine`). `TokenLifecycleLock` serializes token mutations per task.
- **Global State & Legacy Coupling:** Frontend retains `runtimeState` (`src/core/pluginRuntime.tsx`) for imperative Decky event callbacks. Backend keeps module-level active storage reference (`set_active_storage` in `py_modules/core/storage.py`) alongside `ctx.services["storage"]`, and `Plugin._init_app_context()` is the canonical owner of runtime instances.
- **Known Circular Imports (Legacy Baseline):** `scripts/check_import_layering.py` pins 7 legacy file-level SCCs (storage split, CDP/audio engine, Spotify client/lyrics, discovery split, playlists split, playback/dock/eco, MPRIS service/worker_manager) and 15 legacy `core -> Rank 2` upward imports. These lists are shrink-only; do not add new cycles or upward edges.
- **Remote Directory Hygiene:** Never place duplicate `py_modules` trees inside `bin/` on target hardware because `bin/` is prepended to `sys.path` in `main.py:25` and would shadow primary modules.

## Anti-Patterns

### Raw `<img>` Tags or Broad URL Prefix Checks in CEF

**What happens:** Rendering raw `<img>` tags with external CDN URLs breaks under Steam CEF CSP, and naive `startsWith("data:")` or `startsWith("http://127.0.0.1")` checks allow XSS or origin bypasses.
**Why it's wrong:** Broken cover art or XSS exposure inside the SteamOS GamepadUI renderer.
**Do this instead:** Render images via `<DeckifyImage />` (`src/shared/components/DeckifyImage.tsx`) backed by `src/shared/components/imagePipeline.ts` exact-host allowlisting and `py_modules/integrations/images/proxy.py`.

### Upward Layer Imports or Bypassing `codegen`

**What happens:** Importing `py_modules/domains/`/`features/`/`integrations/` from `py_modules/core/`, importing `src/app/` from `src/features/`, or hand-editing `src/contracts/*.ts` / `contracts/*.schema.json`.
**Why it's wrong:** Breaks architectural gates (`scripts/check_import_layering.py`, ESLint `no-restricted-imports`, `pnpm run codegen:check`) and causes frontend/backend contract drift.
**Do this instead:** Keep dependencies flowing downward toward `contracts/`, inject collaborators via `AppContext` (`py_modules/core/app_context.py`), and edit `py_modules/contracts/` then run `pnpm run codegen`.

### Using `flow-children="row"` in SteamOS GamepadUI

**What happens:** Placing `flow-children="row"` on horizontal button containers.
**Why it's wrong:** SteamOS spatial navigation treats `"row"` unexpectedly and breaks D-pad left/right focus traversal.
**Do this instead:** Use `flow-children="horizontal"` (enforced by ESLint `deckify/no-flow-children-row`).

### Continuous Polling of Heavy Spotify Endpoints

**What happens:** Polling playlists, library, recently played, or queue in tight timers.
**Why it's wrong:** Triggers aggressive HTTP 429 rate-limit bans across the user's Spotify account.
**Do this instead:** Consume `librespot --onevent` socket pushes (`py_modules/core/resilience_events.py`), honor `SpotifyRateLimitError` / circuit breakers (`py_modules/core/circuit_breaker.py`), and consult `docs/SPOTIFY_RATE_LIMITS.md`.

### Unvalidated Logging of Tokens or Raw RPC Payloads

**What happens:** Logging Valibot `.input` objects or raw OAuth headers/tokens.
**Why it's wrong:** Persists user credentials and bearer tokens into rotating logs on disk.
**Do this instead:** Use `redactIssues()` (`src/core/rpc/base.ts:127`) on the frontend and `py_modules/core/logging.py` (`RedactingFilter`, `CorrelationIdFilter`) + `redact_secrets()` (`py_modules/core/circuit_breaker.py:24`) on the backend.

## Error Handling

**Strategy:** Defense-in-depth with fail-closed RPC validation on the frontend, `@rpc_safe` envelope wrapping + circuit breakers on the backend, and fail-open session quarantine for optional subsystems.

**Patterns:**
- **Backend RPC Safety:** Decorate RPC mixin methods with `@rpc_safe` (`py_modules/core/circuit_breaker.py`). Unhandled exceptions become structured `{ ok: false, error: ... }` dictionaries with secrets redacted instead of crashing the Decky event loop.
- **External API Resilience:** `CircuitBreaker` (3-state: closed / open / half-open with jittered exponential backoff and `Retry-After` handling) protects Spotify Web API and CDP calls.
- **Optional Feature Fault Isolation:** `FeatureRegistry.run_guarded_async()` quarantines a faulting optional subsystem for the session, sets `last_error`, and emits `feature_quarantined` so core playback continues.
- **Frontend RPC Validation:** `invokeValidated()` (`src/core/rpc/base.ts`) catches timeouts (`RpcTimeoutError` at 15s) and Valibot parse failures, logging redacted issue metadata only and returning `RpcValidationFailureEnvelope`.
- **UI Error Containment:** Wrap top-level plugin surfaces in `DeckifyErrorBoundary` (`src/shared/components/DeckifyErrorBoundary.tsx`). Surface actionable failures via `dispatchNotification()` (`src/core/notifications.ts`) / `SilentBanner` (`src/app/overlay/SilentBanner.tsx`) / Decky `toaster`.
- **Corrupt Storage Recovery:** `SqliteDatabase` (`py_modules/core/db.py`) and `resilience.quarantine_corrupt_json()` quarantine corrupted DB/bookmark files rather than crashing startup.

## Cross-Cutting Concerns

**Logging:**
- Backend: Central rotating file handler configured in `py_modules/core/logging.py` with `CorrelationIdFilter` (8-hex `ContextVar` correlation ID) and `RedactingFilter` scrubbing Bearer headers, OAuth query params, client IDs, PKCE verifiers, and Home Assistant credentials.
- Frontend: `console.log`/`warn`/`debug`/`error` with redacted RPC issue metadata (`redactIssues()`).

**Validation:**
- Backend: Strict path-traversal guards in `py_modules/core/paths.py` (`resolve_safe_cache_path`, `resolve_allowed_user_dir`), exact-host image allowlist in `py_modules/integrations/images/proxy.py`, SQLite identifier regex validation in `py_modules/core/db.py` (`_SQLITE_IDENT_RE`), and `SettingsV2` sanitization in `py_modules/core/config.py`.
- Frontend: Generated Valibot schemas (`src/contracts/validators.ts`) checked on every RPC response in `src/core/rpc/base.ts`, plus strict image URL/MIME validation in `src/shared/components/imagePipeline.ts`.
- Static / Custom AST Checks: `scripts/eslint-plugin-deckify.mjs` (`valid-i18n-key`, `no-flow-children-row`, `no-raw-img`), `scripts/check_import_layering.py`, `scripts/check_file_size.py`, `scripts/check_decky_compliance.py`, `scripts/check-bundle-budget.mjs`, `scripts/check-docs-sync.mjs`.

**Authentication:**
- OAuth 2.0 Authorization Code with PKCE over local LAN QR flow (`py_modules/integrations/spotify/oauth_server.py`, `oauth_html.py`, `auth.py`).
- Mobile-offered `client_id` stays in memory (`pending_client_id` with expiry & attempt counter) until confirmed on the Deck UI (`QamQrLoginPanel.tsx`).
- Multi-account profile isolation via `ProfileManager` (`py_modules/core/profiles.py`) and `profile_id` SQLite namespacing (schema v3+).

**Internationalization (i18n):**
- 9 locales synchronized across `src/i18n/locales/*.ts` (frontend) and `py_modules/assets/locales/*.json` (backend). ESLint rule `deckify/valid-i18n-key` validates every translation key against `src/i18n/locales/en.ts`.

---

*Architecture analysis: 2026-12-29*
