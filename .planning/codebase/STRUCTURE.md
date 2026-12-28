---
last_mapped_commit: 76dfeadcd678503a8be4a399ce9875758687d9df
last_mapped_at: 2026-12-29
---
# Codebase Structure

**Analysis Date:** 2026-12-29

## Directory Layout

```text
Deckify/
├── main.py                      # Decky Loader backend composition root (Plugin class)
├── plugin.json                  # Decky plugin manifest (name, api_version, _root flag)
├── decky.pyi                    # Type stubs for Decky Loader runtime API
├── librespot-event.sh           # librespot --onevent Unix socket emitter script
├── install.sh / deploy.sh / uninstall.sh  # SteamOS install, deploy, and cleanup scripts
├── package.json                 # Node scripts, pnpm config, dependencies, lint-staged
├── pyproject.toml               # Python metadata, pytest, coverage (100%), ruff, mypy, mutmut
├── tsconfig.json                # Strict TypeScript config (ESNext, ES2020 target, react-jsx)
├── rollup.config.js             # @decky/rollup bundle configuration -> dist/index.js
├── eslint.config.js             # ESLint 10 flat config + layering + custom Deckify AST rules
├── vitest.config.ts             # Vitest jsdom config with 100% per-file coverage thresholds
├── stryker.config.json          # Stryker mutation testing config (TypeScript)
├── cliff.toml                   # git-cliff changelog generation config
├── .bandit.yaml / .codacy.yml / .gitleaks.toml / .semgrep.yml  # Security & SAST configs
├── .husky/                      # Git pre-commit hooks
├── .agents/skills/              # Project-local agent skills (github-workflow, steam-machine-test)
├── .github/                     # Workflows (ci, canary, codacy, deploy-pages, release), templates
├── contracts/                   # Generated JSON Schema Draft-07 contracts (7 files incl. README)
├── docs/                        # Compatibility, rate limits, branch protection, MADR ADRs
│   └── adr/                     # Accepted ADRs 0001–0005
├── assets/                      # README screenshots and plugin logo
├── site/                        # Static landing page & dashboard (`index.html`, `app.js`, `styles.css`)
├── scripts/                     # Codegen, architecture/compliance gates, CDP suite, SteamOS runners
│   └── cdp-tests/               # Modular Playwright/CDP live verification scripts (22 .mjs files)
├── py_modules/                  # Python backend package (149 tracked files)
│   ├── assets/locales/          # 9 backend locale JSON files
│   ├── contracts/               # Rank 0: Single Source of Truth dataclasses & RPC_SPECS (7 files)
│   ├── core/                    # Rank 1: DI, lifecycle, storage, supervisor, logging, config (36 files)
│   │   └── migrations/          # SQLite WAL schema migrations v1.py–v4.py
│   ├── domains/                 # Rank 2: Core business logic (31 files)
│   │   ├── audio/               # Engine spawn/prefs, PipeWire devices, suspend monitor
│   │   ├── library/             # Catalog, discovery, mixes, playlists, podcasts, jam, offline
│   │   └── playback/            # FSM, controls, polling, queue, radio, lyrics, volume, local player
│   ├── features/                # Rank 2: Optional hardware/ecosystem subsystems (30 files)
│   │   ├── local_music/         # Local audio scanner & metadata extractor
│   │   └── voice/               # Voice search recorder, engine, intent parser, service
│   ├── integrations/            # Rank 2: External API/OS/protocol adapters (29 files)
│   │   ├── cdp/                 # Local Spotify CEF CDP bridge (127.0.0.1:9229)
│   │   ├── images/              # Base64 CSP image proxy & cache
│   │   ├── mpris/               # Pure-stdlib MPRIS2 D-Bus wire service & UID 1000 worker
│   │   ├── spotify/             # Web API client, PKCE OAuth LAN server, LRCLIB client
│   │   └── steam/               # Evdev controller chords, SteamOS mode, VDF parser, system helpers
│   └── rpc/                     # Rank 3: 5 domain RPC mixins composed into main.Plugin (6 files)
├── src/                         # TypeScript/React frontend (361 files incl. co-located tests)
│   ├── index.tsx                # Decky frontend entry point (`definePlugin`)
│   ├── utils.ts / types.d.ts    # Legacy utility helpers & global declarations
│   ├── contracts/               # Generated TS types, RPC interfaces, Valibot validators, metadata
│   ├── core/                    # Runtime, chords, notifications, buses, Steam menu, RPC & stores
│   │   ├── rpc/                 # Valibot-validated domain RPC client modules
│   │   └── stores/              # useSyncExternalStore factories & 4 domain stores
│   ├── shared/                  # Reusable UI primitives, hooks, imagePipeline, utils
│   │   ├── components/          # DeckifyImage, VirtualList, InteractiveRow, modals, skeletons
│   │   ├── hooks/               # Clock, playback status, canvas, triggers, grab-move, features
│   │   └── utils/               # Accent theme, chime, list nav, playback helpers, trigger ctrl
│   ├── i18n/                    # Translation hook & 9 locale TS files (`en.ts` is key source)
│   ├── features/                # Vertical UI feature slices (58 prod / 146 total files)
│   │   ├── library/             # Playlists, albums, artists, discovery, liked, podcasts, search, voice
│   │   ├── local/               # Local music library browser
│   │   ├── onboarding/          # First-run wizard modal
│   │   ├── playback/            # Now Playing, Lyrics, Queue, Devices, WoL row
│   │   ├── settings/            # Categorized settings cards, chord binder, backup, safe mode, storage
│   │   ├── soundtracks/         # Per-game soundtrack profiles & Game EQ modal
│   │   └── stats/               # Listening stats ("Deck Wrapped") & reset modal
│   ├── app/                     # Top-level Decky UI surfaces (22 prod / 65 total files)
│   │   ├── modal/               # DeckifyExpandedModal + split hooks, tab renderer, overlays
│   │   ├── overlay/             # In-game overlay HUD, wrapper, Pocket Mode, SilentBanner
│   │   ├── qam/                 # Quick Access Menu mini-player, QR login, pinned strip
│   │   └── tv/                  # TV split-view & spectrum visualizer leaf
│   └── test/                    # Vitest setup, Decky UI/manifest mocks, MSW server helpers
└── tests/                       # Python test suites (232 tracked files)
    ├── conftest.py              # Shared pytest fixtures
    ├── contract/                # Codegen drift, chord settings, plugin API contracts (3 files)
    ├── unit/                    # Fast isolated unit tests (204 files)
    ├── integration/             # Offline VCR, CDP, MPRIS, OAuth socket, chaos tests (11 files)
    ├── e2e/                     # E2E package scaffold (reserved; live UI E2E lives in scripts/cdp-tests/)
    ├── fixtures/                # Shared JSON/VCR fixtures
    └── helpers/                 # Test helper utilities
```

## Directory Purposes

**`py_modules/contracts/` (Rank 0):**
- Purpose: Authoritative schema definitions driving codegen for both Python and TypeScript.
- Contains: `common.py`, `features.py`, `library.py`, `playback.py`, `rpc.py`, `settings.py`.
- Key files: `py_modules/contracts/rpc.py` (`RPC_SPECS`), `py_modules/contracts/settings.py` (`SettingsV2`), `py_modules/contracts/features.py` (`OPTIONAL_FEATURE_IDS`).

**`py_modules/core/` (Rank 1):**
- Purpose: Platform plumbing, persistence, resilience, DI, and lifecycle management.
- Contains: Config/settings, `default_settings_gen.py` (generated), SQLite WAL `StorageService` + `migrations/v1.py`–`v4.py`, `TaskSupervisor`, `FeatureRegistry`, `AppContext`, `CircuitBreaker`, `ProfileManager`, logging, path guards, atomic I/O.
- Key files: `py_modules/core/app_context.py`, `py_modules/core/lifecycle_orchestrator.py`, `py_modules/core/feature_registry.py`, `py_modules/core/subsystems.py`, `py_modules/core/storage.py`, `py_modules/core/paths.py`, `py_modules/core/circuit_breaker.py`.

**`py_modules/domains/` (Rank 2):**
- Purpose: Core product domain logic organized into `audio/`, `library/`, and `playback/`.
- Contains: Playback FSM, controls, polling, queue, radio, lyrics, volume/fading, local player, Spotify catalog/playlists/discovery/podcasts/jam/offline, audio engine lifecycle & device handling.
- Key files: `py_modules/domains/playback/fsm.py`, `py_modules/domains/playback/controls.py`, `py_modules/domains/audio/engine.py`, `py_modules/domains/library/playlists.py`, `py_modules/domains/library/discovery.py`.

**`py_modules/features/` (Rank 2):**
- Purpose: Hardware, DSP, power, and ecosystem features (mostly optional and kill-switchable).
- Contains: Equalizer, dock switcher, eco governor, spectrum analyzer, soundtrack profiles, stats, backup/restore, sleep timer, BT profiles, cutscene detector, pocket mode, safe mode, Flatpak installer, Home Assistant emitter, CJK romanization, Wake-on-LAN, `local_music/`, `voice/`.
- Key files: `py_modules/features/equalizer.py`, `py_modules/features/dock.py`, `py_modules/features/eco.py`, `py_modules/features/soundtrack.py`, `py_modules/features/safe_mode.py`.

**`py_modules/integrations/` (Rank 2):**
- Purpose: All external I/O boundaries and OS/protocol bridges.
- Contains: `cdp/`, `images/`, `mpris/`, `spotify/`, `steam/`.
- Key files: `py_modules/integrations/spotify/client.py`, `py_modules/integrations/spotify/auth.py`, `py_modules/integrations/images/proxy.py`, `py_modules/integrations/cdp/client.py`, `py_modules/integrations/mpris/service.py`, `py_modules/integrations/steam/input_watch.py`.

**`py_modules/rpc/` (Rank 3):**
- Purpose: Mixin layer attached to `main.Plugin`, keeping `main.py` thin.
- Contains: `audio_mixin.py`, `ecosystem_mixin.py`, `library_mixin.py`, `playback_mixin.py`, `settings_mixin.py`.
- Key files: `py_modules/rpc/__init__.py`.

**`src/contracts/`:**
- Purpose: Generated TypeScript mirrors of `py_modules/contracts/`.
- Contains: `rpc.ts`, `settingsMeta.ts`, `types.ts`, `validators.ts`.
- Key files: `src/contracts/types.ts`, `src/contracts/validators.ts`.

**`src/core/`:**
- Purpose: Non-visual runtime infrastructure, RPC client, reactive stores, chords, theme/banner/notification buses, Steam menu registration.
- Contains: `rpc/` (per-domain RPC callers + `base.ts`), `stores/` (factory + 4 stores), `pluginRuntime.tsx`, `chords.ts`, `steamMenu.tsx`.
- Key files: `src/core/rpc/base.ts`, `src/core/rpc/index.ts`, `src/core/stores/storeFactory.ts`, `src/core/pluginRuntime.tsx`.

**`src/shared/` & `src/i18n/`:**
- Purpose: Cross-feature UI components, hooks, pure utilities, image CSP pipeline, and localization.
- Contains: `DeckifyImage.tsx`, `imagePipeline.ts`, `InteractiveRow.tsx`, `VirtualList.tsx`, `TrackRowItem.tsx`, `DeckifyErrorBoundary.tsx`, playback/navigation hooks, 9 locale modules.
- Key files: `src/shared/components/imagePipeline.ts`, `src/shared/components/DeckifyImage.tsx`, `src/i18n/locales/en.ts`.

**`src/features/`:**
- Purpose: Feature-sliced UI tabs and modals grouped by user capability.
- Contains: `library/`, `local/`, `onboarding/`, `playback/`, `settings/`, `soundtracks/`, `stats/`.
- Key files: `src/features/library/PlaylistsTab.tsx`, `src/features/playback/NowPlayingTab.tsx`, `src/features/settings/SettingsTab.tsx`, `src/features/settings/settingsRegistry.ts`.

**`src/app/`:**
- Purpose: Top-level Decky entry views composing `src/features/` and `src/shared/`.
- Contains: `modal/` (`DeckifyExpandedModal`), `overlay/` (`DeckifyOverlayWrapper`), `qam/` (`QuickAccessMenu`), `tv/` (`TvSplitView`).
- Key files: `src/app/qam/QuickAccessMenu.tsx`, `src/app/modal/DeckifyExpandedModal.tsx`, `src/app/overlay/DeckifyOverlayWrapper.tsx`, `src/app/tv/TvSplitView.tsx`.

**`scripts/`:**
- Purpose: Build tooling, codegen, static architecture gates, benchmarks, and live Steam Machine CDP verification.
- Contains: `codegen.py`, `check_import_layering.py`, `check_file_size.py`, `check_decky_compliance.py`, `check_coverage_ratchet.py`, `check_test_parity.py`, `check_test_theater.py`, `check-bundle-budget.mjs`, `check-docs-sync.mjs`, `eslint-plugin-deckify.mjs`, `build-cdp-bundle.mjs`, `steam-cdp-verify.mjs`, `steam-machine-test.ps1`/`.sh`, `cdp-tests/*.mjs`.
- Key files: `scripts/codegen.py`, `scripts/check_import_layering.py`, `scripts/check_file_size.py`, `scripts/build-cdp-bundle.mjs`.

**`contracts/`:**
- Purpose: Language-neutral JSON Schema Draft-07 artifacts generated from `py_modules/contracts/`.
- Contains: `common.schema.json`, `features.schema.json`, `library.schema.json`, `playback.schema.json`, `rpc.schema.json`, `settings.schema.json`, `README.md`.
- Key files: `contracts/rpc.schema.json`, `contracts/settings.schema.json`.

**`docs/`:**
- Purpose: Operational guides and Architecture Decision Records.
- Contains: `COMPATIBILITY.md`, `SPOTIFY_RATE_LIMITS.md`, `branch-protection.md`, `adr/0001`–`0005`.
- Key files: `docs/SPOTIFY_RATE_LIMITS.md`, `docs/adr/README.md`.

## Key File Locations

**Entry Points:**
- `main.py`: Backend Decky plugin `Plugin` class.
- `src/index.tsx`: Frontend Decky plugin `definePlugin(...)`.
- `librespot-event.sh`: `librespot --onevent` Unix socket emitter.

**Configuration:**
- `plugin.json`: Decky manifest (`flags: ["_root"]`, `api_version: 1`).
- `package.json`: Frontend dependencies, scripts, pnpm overrides, lint-staged rules.
- `pyproject.toml`: Python config, pytest markers, 100% coverage threshold, ruff, mypy strict overrides (`contracts`, `core`), mutmut.
- `tsconfig.json`: Strict TypeScript compiler configuration.
- `rollup.config.js`: `@decky/rollup` build config.
- `eslint.config.js`: ESLint flat config, import-layering rules, custom Deckify AST rules.
- `vitest.config.ts`: Vitest jsdom runner & 100% per-file coverage gates.
- `.bandit.yaml`, `.codacy.yml`, `.gitleaks.toml`, `.semgrep.yml`: SAST / secret scanning rules.

**Core Logic:**
- `py_modules/core/lifecycle_orchestrator.py`: Startup, watchdog, sleep/resume, teardown.
- `py_modules/core/feature_registry.py` & `py_modules/core/subsystems.py`: 12 optional subsystem kill-switches & quarantine.
- `py_modules/core/storage.py` & `py_modules/core/migrations/v1.py`–`v4.py`: SQLite WAL storage & schema.
- `py_modules/domains/playback/fsm.py`: Authoritative playback state machine.
- `py_modules/integrations/images/proxy.py` & `src/shared/components/imagePipeline.ts`: CSP Base64 image pipeline.
- `src/core/rpc/base.ts`: Fail-closed Valibot RPC transport.
- `src/core/stores/storeFactory.ts`: External React store factory.

**Testing:**
- `tests/conftest.py`: Pytest shared fixtures.
- `tests/contract/test_codegen_contracts.py`: Verifies Python/JSON Schema/TS contract parity.
- `tests/unit/`: 204 isolated Python unit test files.
- `tests/integration/`: 11 offline VCR / subsystem / chaos Python integration tests.
- `src/test/setup.ts`, `src/test/deckyUiMock.tsx`, `src/test/mswServer.ts`: Vitest test harness.
- `scripts/cdp-tests/_bootstrap.mjs` & `scripts/cdp-tests/01-*.mjs`–`50-*.mjs`: Live SteamOS GamepadUI CDP checks (bundled into `scripts/steam-cdp-verify.mjs`).

## Naming Conventions

**Files:**
- React components: `PascalCase.tsx` (e.g., `DeckifyExpandedModal.tsx`, `PlaylistsTab.tsx`, `TrackActionModal.tsx`).
- Non-component TS modules/hooks/helpers: `camelCase.ts` (e.g., `pluginRuntime.tsx`, `imagePipeline.ts`, `usePlaybackClock.ts`, `storeFactory.ts`).
- Frontend unit tests: Co-located `<name>.test.ts` or `<name>.test.tsx` alongside source files.
- Python modules: `snake_case.py` (e.g., `lifecycle_orchestrator.py`, `feature_registry.py`, `audio_mixin.py`).
- Python tests: `tests/{unit,contract,integration}/test_<name>.py`.
- CDP verification modules: `scripts/cdp-tests/<NN>-<feature>.mjs` (numbered execution order).
- ADRs: `docs/adr/<NNNN>-<kebab-title>.md`.

**Directories:**
- Python packages: `snake_case` (`py_modules/domains/playback/`, `py_modules/features/local_music/`).
- TypeScript layers & feature slices: lowercase / `kebab-case` (`src/core/stores/`, `src/features/soundtracks/`, `src/app/qam/`).

## Where to Add New Code

**New Backend RPC Method:**
- 1. Define/update dataclass contract or `RPC_SPECS` entry in `py_modules/contracts/` (e.g., `py_modules/contracts/rpc.py`, `settings.py`, `playback.py`).
- 2. Run `pnpm run codegen` to update `contracts/*.schema.json`, `py_modules/core/default_settings_gen.py`, and `src/contracts/*.ts`.
- 3. Implement business logic in the appropriate Rank 2 module (`py_modules/domains/`, `py_modules/features/`, or `py_modules/integrations/`).
- 4. Expose a thin `@rpc_safe` wrapper on the matching mixin in `py_modules/rpc/*_mixin.py`.
- 5. Wire frontend caller in `src/core/rpc/<domain>.ts` using `invokeValidated()`.
- 6. Add tests in `tests/unit/`, `tests/contract/` (if contract changed), and co-located `*.test.ts(x)`.

**New Optional Backend Subsystem:**
- Add its ID & label to `py_modules/contracts/features.py` (`OPTIONAL_FEATURE_IDS`, `FEATURE_LABELS`).
- Implement subsystem under `py_modules/features/<name>.py` (accepting `AppContext` or `plugin`).
- Register start/stop hooks in `py_modules/core/subsystems.py`.

**New Database Table / Column:**
- Add a new migration `py_modules/core/migrations/v5.py` and register it in `py_modules/core/migrations/__init__.py` (bump `SCHEMA_VERSION`).
- Add accessor methods in `py_modules/core/storage.py` (or `storage_cache.py` / `storage_cleaner.py` / `storage_schema.py`).

**New Frontend Feature Tab or Modal:**
- Primary code: `src/features/<domain>/<ComponentName>.tsx`.
- Reusable UI primitive or hook: `src/shared/components/` or `src/shared/hooks/`.
- Wire tab/modal into `src/app/modal/modalTabRenderer.tsx` / `modalDrilldowns.ts` / `modalOverlays.tsx` (never import `src/app/` from `src/features/`).
- Add translation keys to `src/i18n/locales/en.ts` first (and mirror other 8 locales + `py_modules/assets/locales/*.json`).
- Co-located tests: `src/features/<domain>/<ComponentName>.test.tsx`.

**New Setting Field:**
- Define field + `FieldMeta` bounds in `py_modules/contracts/settings.py` (`SettingsV2`).
- Run `pnpm run codegen` (`py_modules/core/default_settings_gen.py` and `src/contracts/settingsMeta.ts` regenerate automatically).
- Add UI control in `src/features/settings/` (cards/categories).

**New Live Steam Machine UI Check:**
- Create `scripts/cdp-tests/<NN>-<feature>.mjs`.
- Rebuild bundle with `node scripts/build-cdp-bundle.mjs` (also enforced by `lint-staged` on commit) to regenerate `scripts/steam-cdp-verify.mjs`.

**Utilities:**
- Backend shared helpers: `py_modules/core/` (e.g., `atomic_io.py`, `paths.py`, `async_utils.py`, `process.py`).
- Frontend shared helpers: `src/shared/utils/` (pure functions) or `src/core/` (runtime/bus helpers).

## Special Directories

**`dist/`:**
- Purpose: Rollup-bundled single ESM plugin artifact (`dist/index.js`) deployed to SteamOS.
- Generated: Yes (`pnpm run build`).
- Committed: No (`.gitignore`d).

**`contracts/`:**
- Purpose: Generated JSON Schema Draft-07 cross-language contracts.
- Generated: Yes (`pnpm run codegen` via `scripts/codegen.py`).
- Committed: Yes (checked for drift in CI via `pnpm run codegen:check`).

**`src/contracts/` & `py_modules/core/default_settings_gen.py`:**
- Purpose: Generated TypeScript types/Valibot validators/settings metadata and Python `DEFAULT_SETTINGS`.
- Generated: Yes (`pnpm run codegen`).
- Committed: Yes (checked for drift via `pnpm run codegen:check`).

**`scripts/steam-cdp-verify.mjs`:**
- Purpose: Bundled live CDP verification script built from `scripts/cdp-tests/*.mjs`.
- Generated: Yes (`node scripts/build-cdp-bundle.mjs`, triggered by `lint-staged`).
- Committed: Yes.

**`site/`:**
- Purpose: Static GitHub Pages landing page & dashboard deployed via `.github/workflows/deploy-pages.yml`.
- Generated: Partially (`dashboard-data.json` data payload); HTML/CSS/JS maintained directly.
- Committed: Yes.

**`.planning/`:**
- Purpose: GSD planning artifacts, codebase map, phase plans, debug notes, milestones.
- Generated: Maintained by GSD workflows.
- Committed: Yes.

**`coverage/`, `.hypothesis/`, `.mypy_cache/`, `.pytest_cache/`, `.ruff_cache/`, `__pycache__/`, `node_modules/`:**
- Purpose: Local test, cache, coverage, and package artifacts.
- Generated: Yes.
- Committed: No.

**Host Runtime Directories (SteamOS, not in repo):**
- Settings & SQLite DB: `/home/deck/homebrew/settings/Deckify/` (or `~/.config/deckify/` legacy migration target) — `settings.json`, `deckify.db`, profiles.
- Logs: `/home/deck/homebrew/logs/Deckify/`.
- Image & media cache: `~/.cache/deckify/images/`.
- Installed plugin path: `/home/deck/homebrew/plugins/Deckify/`.

---

*Structure analysis: 2026-12-29*
