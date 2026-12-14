# GSD Phase Brief — Full Codebase Audit, Verified Bugs & Tech-Debt Refactor Plan

**Target CLI Command:** `/gsd-phase --insert 45 "Address tech debt: v0.9.0-beta.1 TV lyrics, metadata & cleanup"`  
**Repository:** `siroopfles/deckify` (audited at Phase 44/45 baseline, 2026-12-14)  
**Scope Audited:** 102 non-test Python backend files (`main.py` + `py_modules/`), 102 non-test TypeScript/React frontend files (`src/`), `contracts/`, `scripts/`, `.github/workflows/`, `install.sh`, `uninstall.sh`, `deploy.sh`.  
**Status:** Ready for GSD planning & wave decomposition.

---

&lt;domain&gt;
## Phase Boundary &amp; Objectives

Address all verified production bugs, concurrency/timing hazards, architectural God-Objects, contract drift, and CI/DevOps blind spots discovered in the full codebase audit — while preserving everything that is already strong (0 explicit `any`, 0 bare `except:`, 0 `shell=True`, 0 `dangerouslySetInnerHTML`, SHA-pinned CI, custom ESLint AST rules, SSRF/sysfs containment, atomic `0o600` I/O).

### Requirement IDs
- **DEBT-01 (Critical Runtime Bugs):** Eliminate event-loop blocking `Popen.wait()` calls in `lifecycle.py`, fix multi-account token-rotation desync in `oauth_server.py`, fix single-chunk OAuth HTTP reads, and prevent unhandled promise rejections in `src/core/coalesce.ts`.
- **DEBT-02 (Asyncio Supervision & Monotonic Timing):** Route all 31 raw `asyncio.create_task()` calls (especially the 5 unreferenced fire-and-forget tasks) through `TaskSupervisor`, remove the duplicate sleep timer in `steam/system.py`, and migrate interval/timeout/calibration timing from wall-clock `time.time()`/`Date.now()` to `time.monotonic()`/`CLOCK_BOOTTIME` and `performance.now()`.
- **DEBT-03 (Cache Integrity & Shell Safety):** Fix `imagePipeline.ts` missing memory-cache fast-path, enforce `_set_cached_liked()` LRU/TTL bounds in `controls.py` + `OrderedDict()` reset in `oauth_server.py`, and harden `install.sh` + `deploy.sh`.
- **DEBT-04 (Backend DI & `main.py` Slimming):** Replace all 87 `_m()` / `sys.modules.get("main")` runtime lookups with `AppContext` dependency injection, deduplicate `_maybe_await()`, eliminate mutable class attributes on `Plugin`, and split `main.py` (2.476 L / 246 methods) into domain RPC mixins.
- **DEBT-05 (Storage Decomposition):** Split `py_modules/core/storage.py` (1.982 L / 66 methods / 13 domains) into a thin `SqliteDatabase` core, separate versioned migrations (`v1..v4`), and domain repositories; offload heavy sync SQLite calls inside `async def` via `_exec`.
- **DEBT-06 (Backend Complexity & Silent Errors):** Break up `_poll_playback()` (530 L / 207 branches), `start_radio()` (386 L / 170 branches), and `set_setting()` (354 L / 152 branches — unify with `config.py:_sanitize_flat_settings`); audit all 44 `except Exception: pass` blocks.
- **DEBT-07 (Frontend Domain Stores & God-Component Splits):** Introduce lightweight `useSyncExternalStore` domain stores (`playback`, `settings`, `auth`, `modalNav`) and decompose `DeckifyExpandedModal.tsx` (3.571 L / 68 `useState`), `QuickAccessMenu.tsx` (2.274 L / 52 `useState`), `settingsCards.tsx` (2.677 L), and large feature tabs (`SearchTab`, `PlaylistsTab`, `LocalMusicTab`, `NowPlayingTab`, `SoundtracksTab`).
- **DEBT-08 (Frontend Styling, Keys, Error Handling & Bundle):** Consolidate repetitive inline `style={{}}` objects (1.715 total) into CSS classes in `src/core/styles.ts`, fix `key={idx}` in dynamic lists (incl. `LyricsTab.tsx` & `TvSplitView.tsx`), audit 20 empty `catch {}` blocks, and load non-English i18n locales (~5.800 L across 9 files) on-demand via backend RPC.
- **DEBT-09 (RPC Contract Alignment):** Close contract drift in `src/core/rpcClient.ts` (1.133 L, 143 calls, only 3 `invokeValidated()`, 51 `Record<string, unknown>` in Phases 40–44) by adding missing schemas to `py_modules/contracts/`, running `scripts/codegen.py`, and splitting `rpcClient.ts` by domain.
- **DEBT-10 (CI Gates, Typing & Repo Hygiene):** Add `.gitattributes` and normalize 56 CRLF files, promote `react-hooks/exhaustive-deps` to `"error"` + enforce ESLint `--max-warnings`, and expand `mypy`, `pytest --cov`, and `vitest --coverage` scopes beyond core-only subsets.

### Out of Scope / Non-Negotiable Constraints
- Do **not** add new user-facing features or alter existing Decky RPC method names/payloads in breaking ways.
- Do **not** relax any existing CI threshold (`ruff`, `mypy`, `vitest` 95%, `pytest --cov-fail-under=95`, Bandit HIGH/CRITICAL, Semgrep ERROR, bundle budget `<= 1.75 MB`).
- Do **not** introduce heavy runtime dependencies (use React's built-in `useSyncExternalStore` and Python stdlib).
&lt;/domain&gt;

---

&lt;decisions&gt;
## Implementation Decisions &amp; Verified Findings

### 1. Verified Production Bugs (10 Concrete Issues — Fix First)

#### BUG-01 [CRITICAL] — Event-loop freezing `subprocess.Popen.wait()` in `async def`
- **Locations:** `py_modules/domains/audio/lifecycle.py:426` (`sp_proc.wait(timeout=3)`), `:442` (`kw_proc.wait(timeout=3)`), `:466` (`proc.wait(timeout=5)`), `:471` (`proc.wait(timeout=3)`).
- **Root Cause:** Synchronous blocking `Popen.wait()` is called directly inside `async def _kill_spotify_client()` and `async def _kill_librespot()` without offloading to `_exec` (whereas line 432 right next to it properly uses `await _exec(...)`).
- **Impact:** Freezes the entire Decky plugin asyncio event loop for up to 14 seconds on backend switch, crash recovery, or shutdown.
- **Fix:** Wrap every `proc.wait(timeout=...)` in `await _exec(lambda: proc.wait(timeout=...))` (or migrate process spawning to `asyncio.create_subprocess_exec`).

#### BUG-02 [CRITICAL] — Multi-Account Token Refresh Desync
- **Location:** `py_modules/integrations/spotify/oauth_server.py:413-420` (`_ensure_token`) vs. `:506-508` (`switch_active_profile`).
- **Root Cause:** When Spotify refreshes `access_token` (and rotates `refresh_token`), `_ensure_token()` writes only to `self._settings` via `_save_settings()`. It never calls `ProfileManager.save_tokens(active_profile_id, ...)` to persist the rotated tokens to the active profile.
- **Impact:** When switching from Profile B to Profile A and back to Profile B, `switch_active_profile()` loads stale/expired or revoked tokens from `ProfileManager`, breaking playback and forcing re-login.
- **Fix:** In `_ensure_token()`, after updating `self._access_token` / `self._refresh_token` / `self._token_expires_at`, also call `pm.save_tokens(pm.get_active_profile_id(), {...})` when `ProfileManager` is initialized. Same on `invalid_grant` token clear (lines 429-435).

#### BUG-03 [HIGH] — Unreferenced Fire-and-Forget `asyncio.create_task()` (GC Hazard)
- **Locations (5 unreferenced calls out of 31 raw `asyncio.create_task()` calls):**
  - `py_modules/core/settings_rpc.py:584` (`set_ducking`)
  - `py_modules/core/settings_rpc.py:854` (`_power_governor.evaluate_now()`)
  - `py_modules/core/settings_rpc.py:1044` (`_power_governor.evaluate_now()`)
  - `py_modules/domains/playback/queue.py:51` (`_run_prefetch()`)
  - `py_modules/features/eco.py:176` (`asyncio.create_task(res)`)
- **Root Cause:** Python 3.11+ event loops keep only weak references to tasks; unreferenced tasks can be garbage-collected mid-execution and swallow unhandled exceptions. Additionally, 26 other `asyncio.create_task()` calls across 19 files bypass `py_modules/core/supervisor.py` (`TaskSupervisor`).
- **Fix:** Route all background and debounced tasks through `ctx.supervisor.spawn(...)` or a shared `BackgroundTaskSet` helper that retains strong references until completion (`task.add_done_callback`) and logs exceptions.

#### BUG-04 [HIGH] — Unhandled Promise Rejections in Coalescer / Step Accumulator
- **Location:** `src/core/coalesce.ts:35` (`void fn(value)`) and `:80` (`void fn(net)`).
- **Root Cause:** `fn` is typed as `(value: T) => void | Promise<void>`, but invoking `void fn(...)` discards the returned Promise without attaching a `.catch()` handler.
- **Impact:** Any rejected async RPC inside a debounced seek or volume burst causes an Unhandled Promise Rejection in Steam CEF.
- **Fix:** Wrap in `Promise.resolve(fn(...)).catch((err) => { /* optional onError callback or safe log */ })`.

#### BUG-05 [HIGH] — Wall-Clock Timing (`time.time()` / `Date.now()`) Breaks on Suspend/Resume & NTP Sync
- **Backend Locations:**
  - `py_modules/domains/audio/lifecycle.py:508-536` (`_monitor_process`: uses `time.time()` for `SUSPEND_THRESHOLD = 30`, `STABLE_THRESHOLD = 60`, `CRASH_WINDOW = 600` — an NTP jump > 30s after Wi-Fi reconnect falsely triggers a wake-restart of the audio engine).
  - `py_modules/features/sleep_timer.py:160, 173-185` and `py_modules/integrations/steam/system.py:62, 90, 103-112` (sleep timer countdown & track-end `elapsed_ms`).
- **Frontend Locations:**
  - `src/shared/hooks/usePlaybackClock.ts:68` (`syncTime = Date.now()`)
  - `src/app/overlay/DeckifyOverlay.tsx:143, 169, 172` (lyrics position anchor)
  - `src/app/overlay/PocketModeOverlay.tsx:47, 52` (hold-to-unlock elapsed timer)
  - `src/features/settings/LatencyCalibrationModal.tsx:112, 134, 198` (audio latency tap calibration)
  - `src/features/settings/settingsCards.tsx:1163-1212` (`eqDirtyUntilRef`)
- **Fix:** Use `time.monotonic()` for durations/cooldowns/windows in Python (and `time.clock_gettime(time.CLOCK_BOOTTIME)` vs `time.monotonic()` delta on Linux for true suspend detection); use `performance.now()` for monotonic intervals in TypeScript (keeping `Date.now()` strictly for wall-clock timestamps/IDs).

#### BUG-06 [HIGH] — Duplicate Sleep Timer Implementation
- **Locations:** `py_modules/integrations/steam/system.py:55-115` (`sleep_timer_worker`) vs. `py_modules/features/sleep_timer.py:130-185` (`SleepTimerManager._worker`).
- **Root Cause:** Near-identical copy-pasted worker loops exist in both files, mutating overlapping `plugin._sleep_timer_*` attributes.
- **Fix:** Delete the legacy worker implementation in `steam/system.py` and delegate any remaining shims directly to `SleepTimerManager`.

#### BUG-07 [MEDIUM] — `imagePipeline.ts` Bypasses Memory Cache
- **Location:** `src/shared/components/imagePipeline.ts:95-114`.
- **Root Cause:** `fetchWithQueueAndCache(src)` checks `imgPending.get(src)` and then immediately enqueues `backendGetImage(src)` without checking `imgMemoryCache.get(src)` first.
- **Impact:** Callers that do not manually pre-check `imgMemoryCache.get(src)` trigger redundant Python RPC + Base64 transfers for already-cached artwork.
- **Fix:** Add `const cached = imgMemoryCache.get(src); if (cached) return Promise.resolve(cached);` at the start of `fetchWithQueueAndCache()`.

#### BUG-08 [MEDIUM] — Unbounded `_liked_cache` Writes & LRU Downgrade
- **Locations:** `py_modules/domains/playback/controls.py:301, 367, 388, 411` and `py_modules/integrations/spotify/oauth_server.py:490`.
- **Root Cause:** `controls.py` writes directly to `plugin._liked_cache[tid] = (now, flag)`, bypassing `plugin._set_cached_liked()` which enforces `_LIKED_CACHE_MAX_ENTRIES = 500` and `_LIKED_CACHE_TTL_S = 300.0`. Additionally, `oauth_server.py:490` resets `plugin._liked_cache = {}` (plain `dict`) instead of `OrderedDict()`, silently downgrading LRU eviction to FIFO after a profile switch.
- **Fix:** Route all `_liked_cache` writes through `_set_cached_liked()` and change `oauth_server.py:490` to `OrderedDict()`.

#### BUG-09 [MEDIUM] — Single-Chunk HTTP Read in OAuth Local Server
- **Location:** `py_modules/integrations/spotify/oauth_server.py:105` (`reader.read(4096)`).
- **Root Cause:** Assumes the entire HTTP request arrives in one TCP segment <= 4096 bytes. Mobile browsers during QR-code LAN OAuth can fragment headers across packets or send >4 KB of headers/cookies.
- **Fix:** Read in a loop until `b"\r\n\r\n"` is received, enforcing a hard upper bound (e.g., 16 KB) and a total timeout.

#### BUG-10 [MEDIUM] — `install.sh` Non-Atomic Upgrade & Aggressive `killall -9`
- **Locations:** `install.sh:51-57` and `deploy.sh:54`.
- **Root Cause:** `install.sh` runs `sudo systemctl stop plugin_loader` and `sudo rm -rf "$INSTALL_DIR"` without an `EXIT` trap to restart `plugin_loader` on failure (unlike `uninstall.sh`, which handles this cleanly). It also runs `sudo killall -9 librespot`, which kills unrelated `librespot` processes without graceful shutdown. In `deploy.sh:54`, `SSH_OPTS` is a flat string with `StrictHostKeyChecking=no`.
- **Fix:** In `install.sh`, extract to `$TMPDIR/extracted` before touching `$INSTALL_DIR`, add `trap 'sudo systemctl start plugin_loader' EXIT` once stopped, and terminate only Deckify's PID file / binary path with `SIGTERM` before `SIGKILL`. In `deploy.sh`, switch `SSH_OPTS` to a bash array with `StrictHostKeyChecking=accept-new`.

---

### 2. Backend Architecture & Refactoring Decisions (`DEBT-04`, `DEBT-05`, `DEBT-06`)

- **D-01 (`AppContext` DI Migration):** Eliminate all **87 `_m()` calls** (`lifecycle.py` 32x, `polling.py` 21x, `oauth_server.py` 19x, `settings_rpc.py` 15x) and **7 `sys.modules.get("main")` hooks** (`config.py:845`, `process.py`, `resilience.py`, plus the 4 above). Pass dependencies via `py_modules/core/app_context.py` (`AppContext`). Consolidate the 3 duplicate `_maybe_await()` helpers (`bluetooth_profiles.py`, `soundtrack.py`, `voice/service.py`) into `py_modules/core/async_utils.py`.
- **D-02 (`main.py` Decomposition):** `main.py` is **2.476 lines** (`Plugin` = 2.320 L, **246 methods**, mutable class defaults like `_settings: dict = {}`, 25+ `# noqa: F401` legacy re-exports). Move all instance state into `__init__` / `PluginState` dataclass, and group RPC entrypoints into domain mixins (`PlaybackRpcMixin`, `LibraryRpcMixin`, `SettingsRpcMixin`, `AudioRpcMixin`, `EcosystemRpcMixin`) so `main.py` becomes a clean < 500-line composition root.
- **D-03 (`StorageService` Decomposition):** `py_modules/core/storage.py` is **1.982 lines / 66 methods** spanning 13 domains plus a 304-line `_apply_migrations()`. Split into:
  - `py_modules/core/db.py` (`SqliteDatabase`: WAL connection, `quick_check`, quarantine, `transaction()`, `RLock`)
  - `py_modules/core/migrations/` (`v1.py` .. `v4.py`)
  - Domain repositories: `CacheRepository`, `OutboxRepository`, `LocalTracksRepository`, `StatsRepository`, `PlaybackStateRepository`, `CatalogCacheRepository`
  - Keep a thin `StorageService` facade delegating to the repositories for backward compatibility during migration.
  - Offload heavy synchronous `storage.*` calls inside `async def` (currently 25 direct accesses across `main.py`, `settings_rpc.py`, `playlists.py`, `polling.py`) via `await _exec(...)`.
- **D-04 (Complex Function Decomposition):**
  - `py_modules/domains/playback/polling.py:50` (`_poll_playback`, **530 L, 207 branches**) → split into 4 sequential steps: `_try_short_circuit_poll()`, `_fetch_spotify_player_state()`, `_reconcile_fsm_and_state()`, `_dispatch_poll_side_effects()`.
  - `py_modules/domains/playback/radio.py:147` (`start_radio`, **386 L, 170 branches**) → replace nested waterfall with an ordered list of `RadioStrategy` callables.
  - `py_modules/core/settings_rpc.py:530` (`set_setting`, **354 L, 152 branches**) → delegate validation/clamping exclusively to `config.py:set_setting_value()` (eliminating duplication with `_sanitize_flat_settings()`, 183 L / 72 branches) and replace the `if/elif` tree with a declarative `SIDE_EFFECT_HANDLERS: dict[str, Callable]` dispatch table.
- **D-05 (Silent Exception Audit):** Review all **44 `except Exception: pass`** blocks (top offenders: `spotify/client.py` 9x, `cutscene.py` 4x, `spectrum.py` 4x, `images/proxy.py` 4x, `discovery.py` 3x, `mpris/service.py` 3x). Replace with narrowed exception types or `decky.logger.debug(...)` so failures appear in diagnostics zips.

---

### 3. Frontend Architecture, State, Contracts & Bundle (`DEBT-07`, `DEBT-08`, `DEBT-09`)

- **D-06 (Shared `useSyncExternalStore` Domain Stores):** Replace duplicated event subscriptions across `DeckifyExpandedModal`, `QuickAccessMenu`, `DeckifyOverlay`, and `pluginRuntime.tsx` (`runtimeState`) with a lightweight (~50-line, zero-dependency) selector store factory built on React's `useSyncExternalStore`:
  - `src/core/stores/playbackStore.ts`
  - `src/core/stores/settingsStore.ts`
  - `src/core/stores/authStore.ts`
  - `src/core/stores/modalNavStore.ts`
  - Single event-bus bridge in `pluginRuntime.tsx` updates stores; UI components subscribe only to the slices they render.
- **D-07 (God-Component Splits):**
  - `src/app/modal/DeckifyExpandedModal.tsx` (**3.571 L**, 68 `useState`, 30 `useEffect`, 57 `useRef`, 83 `useCallback`) → extract modal shell, gamepad/trigger navigation controller, lyrics/TV runtime, and action modals into separate files under `src/app/modal/`; remove `ModalBundle` prop-drilling via domain stores.
  - `src/app/qam/QuickAccessMenu.tsx` (**2.274 L**, 52 `useState`, 15+ inline subcomponents) → extract sections into `src/app/qam/sections/` (`QamTransportRow.tsx`, `QamMiniPlayer.tsx`, `QamOverlayControls.tsx`, `QamOfflineOutboxCard.tsx`, `QamProfileSwitcher.tsx`, etc.).
  - `src/features/settings/settingsCards.tsx` (**2.677 L**, 241 inline styles) → split into per-card files under `src/features/settings/cards/`.
  - Progressively split the next tier of oversized tabs (`SearchTab.tsx` 1.797 L, `PlaylistsTab.tsx` 1.523 L, `LocalMusicTab.tsx` 1.471 L, `NowPlayingTab.tsx` 1.291 L, `SoundtracksTab.tsx` 1.246 L).
- **D-08 (Styling, Keys & Error Hygiene):**
  - Consolidate recurring patterns from the **1.715 inline `style={{}}`** objects (241 in `settingsCards.tsx`, 105 in `SearchTab.tsx`, 94 in `LocalMusicTab.tsx`, 86 in `StatsTab.tsx`) into semantic CSS utility/component classes inside `DECKIFY_CSS_TOKENS` (`src/core/styles.ts`) and module-level `const` style objects.
  - Replace dynamic-list `key={idx}` usages (11 hits, especially `LyricsTab.tsx` and `TvSplitView.tsx`) with stable keys (e.g. `${line.timeMs}-${idx}` or word timestamps).
  - Audit all **20 empty `catch {}`** blocks across `src/` (`QuickAccessMenu.tsx` 4x, `LocalMusicTab.tsx` 2x, `NowPlayingTab.tsx` 2x, etc.) and log or surface user-facing feedback where appropriate.
- **D-09 (Close RPC Contract Drift):**
  - `src/core/rpcClient.ts` (**1.133 L**, 143 `invoke*()` calls) currently has only **3 `invokeValidated()`** calls and **51 untyped `Record<string, unknown>`** return types (concentrated in Phases 40–44: local music, playlist studio, BT profiles, voice search, TV canvas, pocket mode, WoL, Home Assistant).
  - Define dataclass contracts in `py_modules/contracts/` for all missing Phase 40–44 RPC payloads, regenerate `contracts/*.schema.json` + `src/contracts/rpc.ts` + `src/contracts/validators.ts` via `pnpm run codegen`, split `src/core/rpcClient.ts` into domain modules (`src/core/rpc/*.ts` with barrel re-export), and apply `invokeValidated()` on critical/structured responses.
- **D-10 (i18n Bundle Optimization):**
  - `src/i18n/index.ts` eagerly imports all **9 locales** (`~5.800` lines) into `dist/index.js` (budget `1.75 MB`). Keep `en` inline as synchronous fallback and serve non-English locales as JSON assets via a `get_locale(code)` backend RPC (cached in memory on first load).

---

### 4. CI/CD, Tooling & Repo Hygiene (`DEBT-10`)

- **D-11 (Line Endings):** Add `.gitattributes` (`* text=auto eol=lf` and `*.ps1 text eol=crlf`) and normalize the **56 CRLF files** (including `main.py` and core `py_modules/`).
- **D-12 (Close CI Coverage & Typecheck Gaps):**
  - **ESLint (`eslint.config.js`):** Promote `react-hooks/exhaustive-deps` from `"warn"` to `"error"` and enforce `--max-warnings <current-baseline>` in `package.json` `lint` script so warnings can only decrease.
  - **Mypy (`.github/workflows/ci.yml`):** Currently checks only `py_modules/contracts` and `py_modules/core` (25 / 102 files = 24.5%). Expand incrementally to `py_modules/domains`, `py_modules/integrations`, `py_modules/features`, and `main.py`.
  - **Pytest Coverage (`ci.yml`):** Currently enforces `--cov-fail-under=95` only on `core`, `contracts`, `domains`. Add coverage reporting + phased threshold for `py_modules/features` and `py_modules/integrations`.
  - **Vitest Coverage (`vitest.config.ts`):** Currently enforces 95% only on `src/core/**` and `src/contracts/**` (14 / 102 files = 13.7%). Add a secondary coverage gate for `src/shared/**` and `src/features/**`.

&lt;/decisions&gt;

---

<execution_waves>
## Recommended GSD Wave Structure

| Wave | Scope | Requirement IDs | Target Files |
|---|---|---|---|
| **Wave 1** | Critical & High Bug Fixes + Repo Hygiene | `DEBT-01`, `DEBT-02` (core), `DEBT-03`, `DEBT-10` (`.gitattributes` + ESLint) | `lifecycle.py`, `oauth_server.py`, `settings_rpc.py`, `queue.py`, `eco.py`, `coalesce.ts`, `imagePipeline.ts`, `controls.py`, `install.sh`, `deploy.sh`, `.gitattributes`, `eslint.config.js` |
| **Wave 2** | Monotonic Timing, Sleep Timer Dedup & `TaskSupervisor` Rollout | `DEBT-02` (full) | `sleep_timer.py`, `steam/system.py`, `supervisor.py`, `usePlaybackClock.ts`, `DeckifyOverlay.tsx`, `PocketModeOverlay.tsx`, `LatencyCalibrationModal.tsx`, `settingsCards.tsx`, all 19 files with raw `create_task` |
| **Wave 3** | RPC Contracts & Codegen Completion + i18n Lazy Loading | `DEBT-08` (i18n), `DEBT-09` | `py_modules/contracts/*`, `scripts/codegen.py`, `src/core/rpc/*`, `src/i18n/*` |
| **Wave 4** | Frontend Domain Stores & God-Component Splits + CSS Classes | `DEBT-07`, `DEBT-08` (styles/keys/catch) | `src/core/stores/*`, `src/core/styles.ts`, `DeckifyExpandedModal.tsx`, `QuickAccessMenu.tsx`, `settingsCards.tsx`, `LyricsTab.tsx`, `TvSplitView.tsx` |
| **Wave 5** | Backend DI (`AppContext`), `StorageService` & Giant Functions + CI Expansion | `DEBT-04`, `DEBT-05`, `DEBT-06`, `DEBT-10` (CI gates) | `main.py`, `app_context.py`, `storage.py` → `db.py` + repos, `polling.py`, `radio.py`, `settings_rpc.py`, `config.py`, `ci.yml`, `vitest.config.ts` |

</execution_waves>

---

&lt;verification&gt;
## Verification &amp; Acceptance Gates

Every wave must keep all existing gates green **and** pass targeted regression tests for each fixed bug:

```bash
# Frontend lint, typecheck, unit tests, coverage & bundle budget
pnpm run lint
pnpm run typecheck
pnpm run codegen:check
pnpm exec vitest run --coverage
pnpm run build
pnpm run check:bundle
pnpm run check:docs

# Backend lint, typecheck, test pyramid & security
ruff check .
mypy py_modules/contracts py_modules/core
python3 scripts/check_test_parity.py
python3 -m pytest tests/unit tests/contract tests/integration tests/e2e \
  --cov=py_modules/core --cov=py_modules/contracts --cov=py_modules/domains --cov-fail-under=95
bandit -r py_modules main.py -c .bandit.yaml --severity-level high
```

### Targeted Regression Tests to Add
1. `test_lifecycle_nonblocking_kill`: Verify `_kill_spotify_client` and `_kill_librespot` never call synchronous `proc.wait()` on the event loop thread.
2. `test_multi_account_token_refresh_persists_to_profile`: Refresh token while Profile B is active, switch to Profile A and back to Profile B, assert rotated `access_token` & `refresh_token` are loaded.
3. `test_coalesce_rejected_promise_handled`: Verify `createTrailingCoalescer` and `createStepAccumulator` do not trigger unhandled rejections when `fn` rejects.
4. `test_image_pipeline_memory_cache_hit`: Verify `fetchWithQueueAndCache(src)` returns cached data URL without calling `backendGetImage`.
5. `test_liked_cache_bounded_and_ordered_after_profile_switch`: Verify `controls.py` respects `_LIKED_CACHE_MAX_ENTRIES` and `switch_active_profile` keeps `OrderedDict`.
6. `test_oauth_fragmented_http_request`: Verify `_handle_oauth_connection` handles headers split across multiple TCP chunks.
7. `test_monotonic_clock_ntp_jump_resilience`: Verify `lifecycle._monitor_process` and `usePlaybackClock` do not misbehave under wall-clock jumps.
&lt;/verification&gt;
