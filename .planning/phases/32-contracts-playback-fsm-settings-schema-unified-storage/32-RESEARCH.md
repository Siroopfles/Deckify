# Phase 32: Contracts, Playback FSM, Settings Schema & Unified Storage - Research

**Researched:** 2026-12-03
**Domain:** Python stdlib Contracts & Codegen, Valibot RPC Validation, Deterministic Playback FSM, Schema-Driven Settings (`v1 -> v2`), SQLite WAL & Crash-Safe Atomic I/O
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Python stdlib `dataclasses` in `py_modules/contracts/` serve as the single source of truth (pure-stdlib, zero compiled C-extensions like `pydantic-core`), generating `contracts/*.schema.json`, TypeScript types (`src/contracts/rpc.ts`), and Valibot runtime validators. — **Reversibility:** `costly` — changing the contract pipeline touches every RPC boundary between Python and TypeScript.
- **D-02:** `src/core/rpcClient.ts` enforces **strict Valibot validation in dev/Vitest** (throws on schema mismatch) and **warn + pass-through in production** (logs validation issues and returns the payload so unexpected Spotify/CDP fields never crash GamepadUI).
- **D-03:** Codegen runs via an explicit `pnpm run codegen` script, while Husky pre-commit and CI run a `--check` drift gate so contract changes never go out of sync without overwriting files unexpectedly during regular builds.
- **D-04:** Use `v.looseObject` / passthrough for external Spotify catalog/device objects (Track, Playlist, Device) that may carry extra upstream fields, while keeping internal state/settings contracts (`PlaybackState`, `SettingsV2`) strict.
- **D-05:** **Backend-SSOT (Python) + thin frontend mirror:** Python owns `PlaybackStateMachine` (`idle`, `connecting`, `buffering`, `playing`, `paused`, `reconnecting`, `offline`, `error`) with monotonic sequence numbers (`seq`), while the frontend dispatches intents and mirrors the authoritative state. — **Reversibility:** `costly` — moving FSM authority later requires rewriting both `usePlaybackStatus` / `usePlaybackClock` and backend RPC event routing.
- **D-06:** **Engine-dependent source priority + user-intent protection window:** When `librespot` is active, priority is `librespot --onevent > Spotify Web API > CDP`; when `spotify_client` is active, priority is `CDP > Spotify Web API`; active user-initiated intents receive a short protection window against stale background polls.
- **D-07:** **Non-blocking status pill for degraded states:** `reconnecting`, `offline`, and `error` states render as a compact, non-blocking status pill in QAM and Modal so offline caches, lyrics, and library tabs remain navigable.
- **D-08:** **Explicit `device_scope` (`local` vs `remote`):** External Spotify Connect playback remains in normal `playing`/`paused` FSM states tagged with `device_scope: "remote"` (and `"local"` for Steam Deck/Machine playback), keeping remote controls and *"Pull Playback to Steam Deck"* functional while local audio features (ducking, EQ, spectrum) know playback is not local.
- **D-09:** **Nested domain sections in `v2`:** `settings.json` adopts `schema_version: 2` with logical domain groups (`audio`, `overlay`, `playback`, `features`, `chords`, `soundtracks`). — **Reversibility:** `one-way` — requires a `v2 -> v3` migration if top-level structure changes again after release.
- **D-10:** **Eager startup migration + `.v1.bak`:** On startup, existing `v1` `settings.json` files migrate atomically to `v2` and preserve a one-time `settings.json.v1.bak` backup for safe rollback.
- **D-11:** **Settings-driven UI metadata (`SETTINGS_META`):** Codegen exports `min`, `max`, `step`, `default`, and `options` metadata from the settings schema to TypeScript so QAM and `SettingsTab` controls stay synchronized with backend bounds while preserving custom GamepadUI layout.
- **D-12:** **Deprecation policy (`ENG-04`):** Deprecated `v1` flat keys, internal APIs, and deploy/CLI aliases emit deduplicated structured `decky.logger.warning` messages (once per session/key, plus optional dev banner — no gameplay toast spam). `v1` aliases remain supported throughout `v0.2-beta` and are scheduled for removal in `v1.0.0`.
- **D-13:** **Storage boundary (`deckify.db` vs atomic JSON):** Store stats, lyrics offsets, queue metadata, and cache indices in SQLite WAL (`deckify.db` inside `DECKY_PLUGIN_SETTINGS_DIR`), while keeping `settings.json` and `tokens.json` as atomic JSON (`tempfile` in same directory + `flush()` + `os.fsync()` + `os.replace()`). Binary/file caches (images, `.lrc` files) remain under `~/.cache/deckify/`. — **Reversibility:** `one-way` — consolidating persistent state into SQLite schema requires forward migrations for any future layout change.
- **D-14:** **Centralized `StorageService` + shutdown checkpoint:** A single `StorageService` wired via `AppContext` manages `deckify.db` (`PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, `busy_timeout=5000`), and `_unload` executes `PRAGMA wal_checkpoint(TRUNCATE)` before closing cleanly.
- **D-15:** **One-time migration with `.migrated.bak`:** Legacy JSON files (`stats.json`, `lyrics_offsets.json`, `session_bookmark.json`, etc.) migrate once into `deckify.db` on startup and are renamed to `*.migrated.bak` rather than deleted immediately.
- **D-16:** **Corruption quarantine & recovery:** On startup `PRAGMA quick_check` / JSON parse failure, corrupt files are moved to `*.corrupt.<timestamp>`, `settings.json` falls back to `.v1.bak` or schema defaults (and `deckify.db` reinitializes cleanly), and a single warning is logged/surfaced so Deckify always boots.
- **D-17:** **Bounded cache eviction:** Cache indices in `deckify.db` and `~/.cache/deckify/` enforce explicit disk/TTL budgets (e.g., 500 MB / 30d TTL) cleaned on startup and periodically in the background.

### the agent's Discretion
- **Migration of `pluginRuntime.tsx` `callable()` bindings:** Centralize all RPC calls in `src/core/rpcClient.ts` while keeping thin re-exports in `src/core/pluginRuntime.tsx` as needed so existing components and the 475 Vitest tests remain green without unnecessary churn.
- **Optimistic UI window & rollback:** Align the optimistic UI window (~1.5s–2s) with `usePlaybackClock` post-seek suppression; perform silent rollback on timeout and show a Decky toast only on explicit RPC failure.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| CONTRACT-01 | Python stdlib `dataclasses` in `py_modules/contracts/` serve as SSOT, generating `contracts/*.schema.json`, `src/contracts/rpc.ts`, Valibot validators, and unified `src/core/rpcClient.ts` | Stdlib `dataclasses` + `typing.get_type_hints()` + `Annotated` metadata generator script (`scripts/codegen.py`); `valibot` 1.5.0 (`v.object`, `v.looseObject`, `v.safeParse`, `v.InferOutput`) |
| STATE-01 | Explicit finite `PlaybackStateMachine` (`idle`, `connecting`, `buffering`, `playing`, `paused`, `reconnecting`, `offline`, `error`) reconciles `librespot --onevent`, CDP, Spotify Web API, and optimistic UI updates via monotonic `seq` and source priority | Pure-Python FSM in `py_modules/domains/playback/fsm.py` registered in `AppContext`, replacing scattered `_poll_play_state` / `_last_event` fields; frontend mirror in `usePlaybackStatus` + non-blocking status pill |
| SETTINGS-01 | Versioned settings schema (`v1 -> v2`) defines types, bounds, defaults, and descriptions driving backend sanitization and QAM/Modal UI controls without drift | `py_modules/contracts/settings.py` defining `SettingsV2` + `FieldMeta` (`min`, `max`, `step`, `default`, `options`); `v1 -> v2` migration in `py_modules/core/config.py`; generated `SETTINGS_META` consumed by `SettingsTab.tsx` and `QuickAccessMenu.tsx` |
| STORAGE-01 | Scattered JSON state and file caches consolidate into SQLite WAL (`deckify.db`) for stats/offsets/queue/cache metadata plus atomic JSON for `settings.json` and `tokens.json`, with bounded LRU/TTL eviction and corruption recovery | Centralized `StorageService` (`py_modules/core/storage.py`) managing `deckify.db` (`WAL`, `NORMAL`, `busy_timeout=5000`, `PRAGMA quick_check`, `wal_checkpoint(TRUNCATE)`), `.migrated.bak` one-time migration, and bounded cache index eviction |
| DATA-03 | All critical local persistence (`tokens`, `settings`, `backups`, `stats`, `offsets`, SQLite WAL) enforces `write-to-temp + fsync + os.replace` crash-safe atomic I/O | `atomic_write_bytes` / `atomic_write_json` helper using `tempfile.NamedTemporaryFile(dir=parent, delete=False)` + `flush()` + `os.fsync()` + `os.chmod(0o600)` + `os.replace()` + parent directory `fsync`, replacing current `O_TRUNC` in `_save_settings_impl` |
| ENG-04 | Formal deprecation policy governs internal APIs, CLI/deploy scripts, and settings keys with structured warnings and migration helpers | `DeprecationRegistry` (`py_modules/core/deprecation.py`) emitting deduplicated `decky.logger.warning` once per session/key for `v1` flat settings keys, legacy shims, and deploy aliases (`v0.2-beta` warnings → `v1.0.0` removal) |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Pure-stdlib Python only:** Never introduce compiled C-extensions (`pydantic-core`, `orjson`, `PyGObject`). Decky Loader runs source files directly across Python 3.11–3.14 with incompatible `LD_LIBRARY_PATH` (`REQUIREMENTS.md:111`, `main.py:20`).
- **Single-bundle Rollup output:** `@decky/rollup` injects a single `dist/index.js` script into Steam CEF (`REQUIREMENTS.md:112`, `rollup.config.js:1-5`). `valibot` is tree-shakeable ESM and bundles cleanly without `manualChunks`.
- **Steam CEF Content Security Policy (CSP):** External image URLs (`https://i.scdn.co/`) are blocked; all images continue routing through `py_modules/integrations/images/proxy.py` as Base64 Data URIs.
- **SteamOS GamepadUI Navigation:** Horizontal button rows must keep `flow-children="horizontal"` (never `"row"`), and styled `<DialogButton>` must use `DeckifyPillButton` or explicit `onGamepadFocus`/`onGamepadBlur` (`eslint.config.js:41-49`).
- **ESLint limits (`eslint.config.js:25-39`):** `complexity <= 15`, `max-depth <= 4`, `max-lines-per-function <= 80`, `max-params <= 4`, avoid `any` (`@typescript-eslint/no-explicit-any: "warn"`).
- **Decky Loader Plugin Sandbox:** `main.py` runs with `__name__ == "_"` (`main.py:91` uses `sys.modules.get(__name__)`). Never place `py_modules/` under `bin/`.
- **PipeWire UI Stream Isolation:** Never touch `steamwebhelper` / `Chromium` sink-inputs.
- **Pre-commit Gate (`.husky/pre-commit:10-19`):** Frontend changes run `lint-staged` (ESLint), `pnpm run typecheck`, `pnpm test`, and `pnpm run build`; Python changes run `unittest discover -s tests -p "test_*.py"`.

## Summary

Phase 32 establishes the four foundational data and state pillars for `v0.2-beta`: (1) a pure-stdlib Python-to-TypeScript contract and Valibot validation pipeline (`CONTRACT-01`), (2) a backend-authoritative `PlaybackStateMachine` (`STATE-01`), (3) a nested `v2` settings schema with `v1 -> v2` migration and formal deprecation warnings (`SETTINGS-01`, `ENG-04`), and (4) a unified `StorageService` backed by SQLite WAL (`deckify.db`) and crash-safe `temp + fsync + os.replace` atomic JSON (`STORAGE-01`, `DATA-03`).

Codebase inspection reveals several concrete gaps that Phase 32 must address cleanly:
- **Scattered RPCs & hand-written types:** Currently, `src/contracts/types.ts` (761 lines) is hand-maintained, and `callable<` appears **119 times across 14 frontend files** (`DeckifyExpandedModal.tsx`: 49, `pluginRuntime.tsx`: 25, `SettingsTab.tsx`: 17, `DevicesTab.tsx`: 6, etc.), while `main.py` exposes **104 public `async def` RPC methods**. Centralizing these into `src/core/rpcClient.ts` while keeping thin re-exports in `src/core/pluginRuntime.tsx` avoids breaking the 479 existing Vitest tests.
- **Non-atomic settings & embedded tokens:** `_save_settings_impl` in `py_modules/core/config.py:515-524` currently uses `os.open(..., os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)` directly on `settings.json`, which is vulnerable to zero-byte truncation on power loss. Furthermore, `access_token`, `refresh_token`, and `token_expires_at` are currently stored inside `settings.json` (`main.py:265-267`) rather than a dedicated `tokens.json`.
- **Split playback state:** `Plugin` currently tracks playback across ad-hoc attributes (`_poll_play_state`, `_last_event`, `_track_meta`, `_poll_progress_ms`, `_poll_updated_at`, `_active_device` in `main.py:114-137`) and `usePlaybackStatus.ts:25-65` independently mutates `StatusResponse` on `librespot_event` and `track_metadata`, creating rubberbanding risks when `librespot --onevent`, CDP, and Web API polls interleave.

**Primary recommendation:** Build a zero-dependency Python AST/`dataclasses` codegen script (`scripts/codegen.py`) that emits `contracts/*.schema.json`, `src/contracts/rpc.ts`, Valibot schemas (`src/contracts/validators.ts`), and `SETTINGS_META` (`src/contracts/settingsMeta.ts`) with a `--check` mode; install `valibot` 1.5.0 as the sole new npm dependency; wire `StorageService` and `PlaybackStateMachine` into `AppContext` before `FeatureRegistry.start_all()`; and migrate `settings.json` (`v1 -> v2`, extracting `tokens.json`) and legacy JSON state (`listening_stats.json`, `lyrics_offsets.json`, `session_bookmark.json`, `discovery_mixes.json`, `offline_downloads.json`) into `deckify.db` atomically on startup.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Contract SSOT & Codegen (`py_modules/contracts/` → `contracts/*.schema.json`, `src/contracts/*`) | Build / Codegen (`scripts/codegen.py`) | CI / Husky `--check` | Single source of truth in Python stdlib `dataclasses`; prevents Python↔TS drift without runtime overhead |
| RPC Transport & Runtime Validation (`src/core/rpcClient.ts`) | Frontend Core (`src/core/`) | Backend RPC (`main.py`) | Enforces Valibot strict throw in dev/Vitest and warn+passthrough in production GamepadUI |
| Playback FSM (`PlaybackStateMachine`) | API / Backend (`py_modules/domains/playback/`) | Browser / Client (`usePlaybackStatus`, `usePlaybackClock`) | Python owns `seq`, source priority (`onevent`/`CDP`/`Web API`), `device_scope`, and intent protection; React mirrors |
| Settings `v2` Schema, Migration & Deprecation | API / Backend (`py_modules/core/config.py`) | Frontend UI (`SETTINGS_META` in `SettingsTab` / QAM) | Backend owns `v1 -> v2` migration, clamping, and deduplicated `decky.logger.warning`; UI consumes generated bounds/options |
| Persistent State & Cache Index (`deckify.db`, `tokens.json`, `settings.json`) | Database / Storage (`py_modules/core/storage.py`) | `~/.cache/deckify/` (binary/LRC files) | SQLite WAL handles high-churn stats/offsets/queue/cache indices; atomic JSON keeps `settings.json` & `tokens.json` human-readable |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Python `dataclasses` + `typing` | Python 3.11–3.14 stdlib | Contract SSOT (`py_modules/contracts/`) | Pure-stdlib; zero C-extensions (`pydantic-core` forbidden by Platform Invariant) `[VERIFIED: py_modules/contracts/features.py:3]` |
| Python `sqlite3` | Python 3.11–3.14 stdlib | Unified persistent store (`deckify.db`) in WAL mode | Built into Python stdlib; zero external dependencies; supports `WAL`, `PRAGMA quick_check`, `wal_checkpoint(TRUNCATE)` `[ASSUMED]` |
| Python `tempfile` + `os` + `json` | Python 3.11–3.14 stdlib | Crash-safe atomic JSON (`temp + fsync + os.replace`) | Standard POSIX atomic rename pattern on ext4/btrfs `[ASSUMED]` |
| `valibot` | `1.5.0` | Runtime RPC payload validation in TypeScript | Modular, tree-shakeable (~1–3 KB gzipped for used schemas), native `v.looseObject` & `v.InferOutput` `[VERIFIED: npm registry]` |
| TypeScript | `5.9.3` | Frontend static typechecking (`strict: true`) | Already configured in `tsconfig.json:15` `[VERIFIED: tsconfig.json:1-21]` |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@decky/api` | `1.1.3` | Underlying `callable()` and `addEventListener` bridge | Wrapped exclusively inside `src/core/rpcClient.ts` `[VERIFIED: package.json:47]` |
| `vitest` | `5.1.0` | Frontend unit & contract tests | Strict Valibot validation mode (`throw` on mismatch) `[VERIFIED: package.json:44]` |
| Python `unittest` | stdlib | Backend unit, migration, FSM, and crash-safety tests | Required by `.husky/pre-commit:18` `[VERIFIED: .husky/pre-commit:18]` |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `valibot` | `zod` | Zod v3/v4 is heavier in a single-bundle CEF script (`dist/index.js`) and `valibot` is locked in D-01/D-02 |
| Stdlib `dataclasses` codegen | `pydantic` / `datamodel-code-generator` | `pydantic-core` is a compiled Rust/C extension, violating SteamOS/Decky pure-stdlib invariant |

**Installation:**
```bash
pnpm add valibot
```

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `valibot` | npm | >2 yrs (latest `1.5.0`, published `2026-09-09`) | 34,536,521/wk | `git+https://github.com/open-circle/valibot.git` | `[OK]` | Approved (`postinstall: null`) |

**Packages removed due to `[SLOP]` verdict:** none
**Packages flagged as suspicious `[SUS]`:** none

## Architecture Patterns

### System Architecture Diagram

```text
  [py_modules/contracts/*.py]  (Pure-stdlib dataclasses + FieldMeta)
               │
               ▼  (pnpm run codegen / --check gate in Husky & CI)
  ┌────────────┼──────────────────────────────┐
  ▼            ▼                              ▼
[contracts/*.schema.json]  [src/contracts/rpc.ts + validators.ts]  [src/contracts/settingsMeta.ts]
                                              │                              │
                                              ▼                              ▼
                                   [src/core/rpcClient.ts]          [SettingsTab / QAM]
                                   (dev/Vitest: strict throw;
                                    prod: warn + passthrough)
                                              │
                                    Decky RPC / Events
                                              │
  ┌───────────────────────────────────────────┴───────────────────────────────────────────┐
  ▼                                                                                       ▼
[PlaybackStateMachine (Python SSOT)]                                          [StorageService (AppContext)]
 - States: idle, connecting, buffering, playing,                              - deckify.db (SQLite WAL):
   paused, reconnecting, offline, error                                         stats, lyrics_offsets,
 - Monotonic seq + device_scope ("local"|"remote")                              queue_meta, cache_index,
 - Source priority:                                                             session_bookmark
   librespot: onevent > web_api > cdp                                         - Atomic JSON (temp+fsync+replace):
   spotify_client: cdp > web_api                                                settings.json (v2), tokens.json
 - User-intent protection window (~1.5s-2.0s)                                 - ~/.cache/deckify/ (images, .lrc)
```

### Recommended Project Structure
```text
py_modules/
├── contracts/
│   ├── __init__.py          # Exports all contract dataclasses & RPC_SPECS
│   ├── common.py            # RpcError, RpcResult[T], DeviceScope, etc.
│   ├── features.py          # Existing FeatureStatus, OPTIONAL_FEATURE_IDS
│   ├── playback.py          # PlaybackState, TrackMeta, SpotifyDevice, PlaybackIntent
│   ├── library.py           # PlaylistItem, AlbumItem, ArtistItem, EpisodeItem, etc.
│   ├── settings.py          # SettingsV2 (6 domain dataclasses) + FieldMeta + V1_TO_V2_MAP
│   └── rpc.py               # Typed RPC method registry (name, args, return_type)
├── core/
│   ├── deprecation.py       # DeprecationRegistry (deduplicated logger.warning)
│   ├── storage.py           # StorageService (SQLite WAL, migrations, quarantine) + atomic_write_json
│   └── config.py            # v1 -> v2 settings migration + domain-aware sanitization
├── domains/playback/
│   └── fsm.py               # PlaybackStateMachine (SSOT, seq, source priority, intent window)
contracts/
├── *.schema.json            # Generated JSON Schemas (checked into git)
scripts/
└── codegen.py               # Pure-stdlib generator + --check drift verifier
src/
├── contracts/
│   ├── types.ts             # Transitional re-exports from ./rpc (keeps existing imports green)
│   ├── rpc.ts               # Generated TypeScript interfaces & unions
│   ├── validators.ts        # Generated Valibot schemas (v.object / v.looseObject)
│   └── settingsMeta.ts      # Generated SETTINGS_META (min, max, step, default, options)
└── core/
    ├── rpcClient.ts         # Centralized typed RPC + Valibot validation wrapper
    └── pluginRuntime.tsx    # Thin re-exports delegating to rpcClient.ts
```

### Pattern 1: Pure-Stdlib Contract Codegen (`scripts/codegen.py`)
**What:** Introspect Python `@dataclass` definitions in `py_modules/contracts/` using `dataclasses.fields()`, `typing.get_type_hints(cls, include_extras=True)`, and `typing.get_origin()` / `typing.get_args()`.
**When to use:** Whenever an RPC signature, payload shape, or `SettingsV2` field changes.
**Key design details:**
- Mark external Spotify catalog/device dataclasses with a class decorator or metadata flag (e.g., `@contract(passthrough=True)`) so codegen emits `v.looseObject(...)` in `src/contracts/validators.ts` and `additionalProperties: true` in `contracts/*.schema.json`, while internal contracts (`PlaybackState`, `SettingsV2`, `FeatureStatus`) emit strict `v.object(...)` (`D-04`).
- Support `Literal[...]`, `Optional[T]` / `T | None`, `list[T]`, `dict[str, T]`, `int`, `float`, `bool`, `str`, and nested dataclasses.
- Attach `FieldMeta(min=..., max=..., step=..., options=..., description=..., deprecated_alias=...)` via `typing.Annotated[T, FieldMeta(...)]` or `dataclasses.field(metadata={...})` to drive both Python sanitization bounds and `SETTINGS_META` in TypeScript (`D-11`).
- Implement `--check` mode: generate outputs in memory and compare against existing files on disk; exit non-zero with a clear diff message if out of sync (`D-03`). Wire `pnpm run codegen:check` into `.husky/pre-commit`.

### Pattern 2: Centralized `src/core/rpcClient.ts` with Environment-Aware Valibot Validation
**What:** Replace the 119 scattered `callable<...>()` calls across 14 files with typed methods on `rpcClient` (`D-02`).
**When to use:** All frontend-to-backend RPC invocations.
**Key design details:**
- Detect strict mode via `import.meta.env?.MODE === "test"` or `process.env.NODE_ENV !== "production"` (note: Rollup production build sets `NODE_ENV=production` or `typeof process === "undefined"` in CEF — verify `isStrictValidationEnv()` returns `true` in Vitest/dev and `false` in Steam CEF production).
- In strict mode: `v.safeParse(schema, result)` throws a descriptive `RpcValidationError` on failure.
- In production: `v.safeParse(schema, result)` logs `console.warn("[Deckify RPC] Validation warning for ...", result.issues)` and returns the raw payload so unexpected Spotify/CDP fields never crash GamepadUI (`D-02`).
- Keep thin re-exports in `src/core/pluginRuntime.tsx` (`export const backendGetStatus = rpcClient.getStatus;` etc.) so existing tests and components mocking `pluginRuntime` continue passing (`the agent's Discretion`).

### Pattern 3: Backend-SSOT `PlaybackStateMachine` (`py_modules/domains/playback/fsm.py`)
**What:** Single authoritative FSM in Python replacing `_poll_play_state`, `_last_event`, and ad-hoc `usePlaybackStatus` mutations (`D-05`–`D-08`).
**States:** `"idle" | "connecting" | "buffering" | "playing" | "paused" | "reconnecting" | "offline" | "error"`.
**Key design details:**
- **Monotonic `seq`:** Every accepted transition increments `seq: int` (`1, 2, 3, ...`). Both `get_status()` and emitted `playback_state_changed` / `librespot_event` payloads include `seq` and `device_scope: "local" | "remote"`. Frontend ignores any incoming state with `incoming.seq < current.seq` (except on backend restart where `seq` resets to `1` and `session_id` changes — include a per-boot `boot_id` or reset on `status` poll).
- **Source priority (`D-06`):**
  - When `audio_backend == "librespot"`: `onevent` (priority 3) > `web_api` (priority 2) > `cdp` (priority 1).
  - When `audio_backend == "spotify_client"`: `cdp` (priority 3) > `web_api` (priority 2).
- **User-intent protection window:** When a user triggers `play`, `pause`, `next`, `previous`, or `seek`, `fsm.record_user_intent(intent, ttl_s=1.8)` opens a ~1.5s–2.0s window (aligned with `PlaybackClockController`'s `suppressServerWindowMs = 1500` in `src/hooks/usePlaybackClock.ts:22`). Lower-priority background polls (`web_api`) arriving during this window cannot revert the optimistic/intended state; only a matching confirmation or higher-priority `onevent`/`cdp` transition clears the window early.
- **`device_scope` (`D-08`):** Determined by comparing `active_device.name` / `active_device.id` against Deckify's own `librespot` / `spotify_client` device identity. Remote Connect playback stays in `playing`/`paused` with `device_scope="remote"`, allowing QAM/Modal controls and *"Pull Playback to Steam Deck"* while `VolumeFader`/EQ/spectrum gate on `device_scope == "local"`.
- **Non-blocking degraded pill (`D-07`):** `reconnecting`, `offline`, and `error` map to a compact status pill in `QuickAccessMenu` and `DeckifyExpandedModal` header, never a blocking modal overlay.

### Pattern 4: Settings `v2` Schema, Startup Migration & Deprecation (`SETTINGS-01`, `ENG-04`)
**What:** Restructure flat `DEFAULT_SETTINGS` (`py_modules/core/config.py:80-166`) into `SettingsV2` with `schema_version: 2` and 6 domain sections: `audio`, `overlay`, `playback`, `features`, `chords`, `soundtracks` (`D-09`).
**Key design details:**
- **Token extraction:** Currently `access_token`, `refresh_token`, and `token_expires_at` are saved inside `settings.json` (`main.py:265-267`, `py_modules/core/settings_rpc.py:36-41`). During `v1 -> v2` migration, extract these 3 keys into `tokens.json` (atomic write, `0o600`) and strip them from `settings.json` (`D-13`).
- **One-time `.v1.bak`:** Before overwriting `settings.json` with `v2`, write `settings.json.v1.bak` atomically if it does not already exist (`D-10`).
- **Backward-compatible `v1` aliases (`D-12`):** `set_setting(key, value)` and `get_setting` / `settings` dict accessors must accept `v1` flat keys during `v0.2-beta` by mapping through `V1_TO_V2_MAP` and logging a deduplicated `decky.logger.warning` via `DeprecationRegistry` (once per `(key, session)`). Note: existing `public_keys` in `py_modules/core/settings_rpc.py:54-88` and `SettingsTab.tsx` can either consume `v2` nested objects or use a typed flat+nested adapter while migrating UI controls to `SETTINGS_META`.
- **DeprecationRegistry (`ENG-04`):** Track `(category, key)` in a `set[tuple[str, str]]` so each deprecated settings key, legacy shim (`py_modules/cdp_bridge.py`, `py_modules/auth.py`, `py_modules/rpc_*.py`), or deploy/CLI alias logs at most once per session.

### Pattern 5: `StorageService` (SQLite WAL) & Crash-Safe Atomic JSON (`STORAGE-01`, `DATA-03`)
**What:** Consolidate high-churn state into `DECKY_PLUGIN_SETTINGS_DIR/deckify.db` and enforce `temp + fsync + os.replace` on all JSON writes.
**Tables in `deckify.db`:**
1. `schema_migrations(version INTEGER PRIMARY KEY, applied_at REAL)`
2. `listening_stats_daily(date_key TEXT PRIMARY KEY, music_ms INTEGER, podcast_ms INTEGER, payload_json TEXT, updated_at REAL)` (or normalized tables + daily rollup matching `stats.py`)
3. `lyrics_offsets(track_id TEXT PRIMARY KEY, offset_ms INTEGER NOT NULL, updated_at REAL NOT NULL)`
4. `queue_metadata(key TEXT PRIMARY KEY, payload_json TEXT NOT NULL, updated_at REAL NOT NULL)`
5. `session_bookmarks(id INTEGER PRIMARY KEY CHECK (id = 1), payload_json TEXT NOT NULL, updated_at REAL NOT NULL)`
6. `cache_index(cache_key TEXT PRIMARY KEY, category TEXT NOT NULL, file_path TEXT, size_bytes INTEGER NOT NULL, last_accessed_at REAL NOT NULL, expires_at REAL)`
**Key design details:**
- **Connection pragmas (`D-14`):** `PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;`.
- **Startup integrity (`D-16`):** Run `PRAGMA quick_check;` on connect. If it fails or `sqlite3.DatabaseError` occurs, close connection, rename `deckify.db` (and `-wal`/`-shm` if present) to `deckify.db.corrupt.<timestamp>`, reinitialize a fresh DB, and log one warning.
- **Shutdown checkpoint (`D-14`):** In `main.py:_unload`, call `storage.close()` which runs `PRAGMA wal_checkpoint(TRUNCATE);` before `conn.close()`.
- **One-time JSON migration (`D-15`):** Check for `listening_stats.json` (`STATS_FILE`), `lyrics_offsets.json` (`LYRICS_OFFSETS_FILE`), `session_bookmark.json` (`SESSION_BOOKMARK_FILE`), `discovery_mixes.json`, and `offline_downloads.json`. Import into `deckify.db` inside a transaction and rename originals to `<file>.migrated.bak`.
- **Bounded cache eviction (`D-17`):** Enforce disk budget (e.g. 500 MB total / 50 MB images in `py_modules/integrations/images/proxy.py:9`) and 30-day TTL via `cache_index` on startup and periodic background sweep, unlinking evicted files from `~/.cache/deckify/`.

### Anti-Patterns to Avoid
- **Using `os.open(..., O_TRUNC)` for JSON persistence:** Current `_save_settings_impl` (`py_modules/core/config.py:518`) truncates in place; always use `NamedTemporaryFile(dir=parent)` + `flush()` + `os.fsync()` + `os.replace()`.
- **Using `v.object()` on Spotify catalog payloads:** Spotify Web API and CDP frequently add undocumented fields; using strict `v.object()` on `TrackMeta`, `PlaylistItem`, or `SpotifyDevice` would trigger false-positive validation errors in dev/Vitest (`D-04`).
- **Blocking the asyncio event loop with SQLite:** Run heavy SQLite migrations or bulk queries via `asyncio.to_thread` / `_exec` or keep fast indexed queries guarded by a `threading.RLock()` so `decky`'s event loop never stalls.
- **Breaking `unittest.mock.patch` targets:** Phase 31 preserved shim proxies (`_RpcPlaybackProxy`, `_RpcLibraryProxy`, `main._save_settings`). When refactoring `stats.py`, `lyrics_offsets.py`, and `config.py` to use `StorageService` / `atomic_write_json`, preserve existing function signatures and module-level patchable hooks so the existing 316+ Python tests stay green.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Runtime schema validation in TypeScript | Custom `if (typeof x.foo !== "string")` type guards | `valibot` (`v.object`, `v.looseObject`, `v.safeParse`) | Tree-shakeable, type-inferred (`v.InferOutput`), detailed issue paths |
| SQLite concurrency & crash recovery | Custom file locking or append-only custom log | Python stdlib `sqlite3` with `WAL` + `busy_timeout=5000` + `quick_check` | Battle-tested ACID transactions and crash recovery |
| Atomic file writes | `open(path, "w")` or `O_TRUNC` | `tempfile.NamedTemporaryFile` (same dir) + `flush` + `os.fsync` + `os.replace` | Prevents 0-byte / half-written JSON on Steam Deck power loss |

**Key insight:** Pure-stdlib Python (`dataclasses`, `sqlite3`, `tempfile`, `os`) + `valibot` on the TypeScript side gives full end-to-end type safety and crash resilience with only **one** new npm package and **zero** new Python dependencies.

## Common Pitfalls

### Pitfall 1: Breaking Existing `mock.patch` & `vi.mock` Tests During Refactoring
**What goes wrong:** Moving `callable()` bindings out of `src/core/pluginRuntime.tsx` or replacing `stats.py`/`lyrics_offsets.py` internals breaks existing unit tests that mock `pluginRuntime` or `STATS_FILE`/`LYRICS_OFFSETS_FILE`.
**How to avoid:** Keep thin re-exports in `src/core/pluginRuntime.tsx` delegating to `src/core/rpcClient.ts`, and allow `stats.py` / `lyrics_offsets.py` functions to accept optional `path` or `storage` parameters defaulting to `AppContext`'s `StorageService`.
**Warning signs:** Existing Vitest tests failing with `vi.mock` missing export or Python tests writing to real `~/.config/deckify`.

### Pitfall 2: Tokens Left in `settings.json` After `v1 -> v2` Migration
**What goes wrong:** `access_token` and `refresh_token` remain in `settings.json` or get lost if `_main` only reads `tokens.json` without migrating `v1`.
**How to avoid:** During `v1 -> v2` migration, explicitly pop `access_token`, `refresh_token`, and `token_expires_at` from `v1` `settings.json`, write them to `tokens.json` (`0o600`, atomic) if present, and save `v2` `settings.json` without token fields.
**Warning signs:** User logged out after upgrading from `v0.7` to `v0.2-beta`, or tokens visible in `settings.json`.

### Pitfall 3: `usePlaybackStatus` / `PlaybackClockController` Fighting `PlaybackStateMachine`
**What goes wrong:** Frontend `applyLibrespotEvent` (`src/hooks/usePlaybackStatus.ts:25-47`) mutates `play_state` independently of `seq`, or `PlaybackClockController` (`src/hooks/usePlaybackClock.ts:134-140`) suppresses a genuine backend track change.
**How to avoid:** Stamp every backend status/event with monotonic `seq` and `state`. Frontend `usePlaybackStatus` rejects stale `seq` and aligns user-intent optimistic window (~1.5s) with `PlaybackClockController`'s `suppressServerWindowMs` (1500ms).
**Warning signs:** Play/pause icon flickers back and forth ("rubberbanding") after rapid button presses.

### Pitfall 4: SQLite `WAL` Files Left Uncheckpointed on Decky Reload
**What goes wrong:** `deckify.db-wal` grows unbounded or loses recent writes if Decky reloads `Plugin` without checkpointing.
**How to avoid:** Call `storage.close()` in `main.py:_unload` (`main.py:323-351`) executing `PRAGMA wal_checkpoint(TRUNCATE)` before `conn.close()`.
**Warning signs:** `deckify.db-wal` still present and non-empty after `plugin_loader` unload.

## Code Examples

### Valibot Strict vs. Loose Object Validation (Verified against Context7 `/websites/valibot_dev`)
```typescript
// Source: https://valibot.dev/api/looseObject/ & https://valibot.dev/guides/infer-types.md
import * as v from "valibot";

// External Spotify catalog object: allow extra upstream fields (D-04)
export const TrackMetaSchema = v.looseObject({
  track_id: v.optional(v.string()),
  id: v.optional(v.string()),
  name: v.string(),
  artist: v.string(),
  album: v.string(),
  duration_ms: v.number(),
});

// Internal FSM state: strict object (D-04)
export const PlaybackStateSchema = v.object({
  state: v.picklist([
    "idle", "connecting", "buffering", "playing",
    "paused", "reconnecting", "offline", "error",
  ]),
  seq: v.number(),
  device_scope: v.picklist(["local", "remote"]),
  is_playing: v.boolean(),
  position_ms: v.number(),
  duration_ms: v.number(),
});

export type PlaybackState = v.InferOutput<typeof PlaybackStateSchema>;
```

### Crash-Safe Atomic JSON Write (`DATA-03`)
```python
import json
import os
import tempfile

def atomic_write_json(target_path: str, data: object, mode: int = 0o600) -> None:
    parent = os.path.dirname(os.path.abspath(target_path))
    os.makedirs(parent, exist_ok=True)
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=parent, prefix=".tmp_", suffix=".json", delete=False
        ) as tf:
            tmp_path = tf.name
            json.dump(data, tf, indent=2)
            tf.flush()
            os.fsync(tf.fileno())
        os.chmod(tmp_path, mode)
        os.replace(tmp_path, target_path)
        tmp_path = None
        try:
            dir_fd = os.open(parent, os.O_RDONLY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        except OSError:
            pass  # Windows or filesystems not supporting dir fsync
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Hand-written `src/contracts/types.ts` + 119 `callable()` | Python `dataclasses` SSOT → JSON Schema + TS + Valibot + `rpcClient.ts` | Phase 32 | Zero Python↔TS drift; runtime validation in dev/Vitest |
| Ad-hoc `_poll_play_state` + `_last_event` | `PlaybackStateMachine` with monotonic `seq` + `device_scope` | Phase 32 | Eliminates rubberbanding & split-brain across sources |
| Flat `settings.json` (`O_TRUNC`) + embedded tokens | `SettingsV2` (6 domains) + atomic `tokens.json` + `.v1.bak` | Phase 32 | Crash-safe persistence; schema-driven UI bounds |
| Scattered JSON files (`listening_stats.json`, `lyrics_offsets.json`, etc.) | Centralized `StorageService` SQLite WAL (`deckify.db`) | Phase 32 | ACID transactions, bounded cache eviction, corruption quarantine |

**Deprecated/outdated:**
- Flat `v1` settings keys in `settings.json`: deprecated in `v0.2-beta` with deduplicated `decky.logger.warning`, scheduled for removal in `v1.0.0` (`D-12`).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `PRAGMA wal_checkpoint(TRUNCATE)` and `os.fsync` on `DECKY_PLUGIN_SETTINGS_DIR` behave cleanly on SteamOS 3.5+ ext4/btrfs without noticeable `_unload` latency | Standard Stack / Architecture Patterns | `_unload` could take slightly longer if a large WAL accumulates; mitigated by periodic passive checkpoints |
| A2 | All ~80 existing keys in `DEFAULT_SETTINGS` (`py_modules/core/config.py:80-166`) map cleanly into the 6 `v2` domain groups (`audio`, `overlay`, `playback`, `features`, `chords`, `soundtracks`) | Pattern 4 | Any unmapped key would need a home in one of the 6 groups or a `general` fallback; planner should enumerate the full 1:1 `V1_TO_V2_MAP` |

## Open Questions

1. **Exact `V1_TO_V2_MAP` placement for `travel_mode_*`, `offline_*`, `eco_*`, `dock_*`, `resilience_*`, `stats_tracking_enabled`, `tv_*`:**
   - What we know: D-09 specifies 6 domain groups: `audio`, `overlay`, `playback`, `features`, `chords`, `soundtracks`.
   - What's unclear: Which of the 6 groups holds `travel_mode_*` / `offline_*` (`playback` vs `features`) and `tv_*` (`overlay` vs `features`).
   - Recommendation: Place feature-specific toggles/configs (`eco_*`, `dock_*`, `mpris_*`, `stats_tracking_enabled`, `resilience_*`, `travel_mode_*`, `offline_*`, `feature_kill_switches`) under `features`, and visual/TV/HUD settings (`overlay_*`, `silent_banner_*`, `toast_*`, `romanize_*`, `accent_theme`, `tv_*`, `show_controller_hints`) under `overlay`. Document the complete `V1_TO_V2_MAP` in `py_modules/contracts/settings.py`.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Rollup, Vitest, ESLint, `tsc` | ✓ | `v25.1.0` | — |
| `pnpm` | Package install (`valibot`), scripts | ✓ | `10.28.0` | — |
| Python (`py` / `python3`) | Codegen, `unittest`, `sqlite3` | ✓ | `3.14.0` (`py` on Windows; `python3` on SteamOS) | — |

**Missing dependencies with no fallback:** None.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Frontend Framework | Vitest `5.1.0` (`package.json:44`) |
| Backend Framework | Python `unittest` stdlib (`.husky/pre-commit:18`) |
| Config files | `tsconfig.json`, `eslint.config.js`, `rollup.config.js` |
| Quick run command (Frontend) | `pnpm test -- --reporter=dot` (37 files, 479 tests in ~3.7s) |
| Quick run command (Backend) | `py -m unittest discover -s tests -p "test_*.py"` (Windows) / `python3 -m unittest discover -s tests -p "test_*.py"` (Linux/SteamOS) |
| Full suite command | `pnpm run codegen:check && pnpm run lint && pnpm run typecheck && pnpm test && pnpm run build && py -m unittest discover -s tests -p "test_*.py"` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| CONTRACT-01 | Codegen produces zero-drift schemas/TS/Valibot; `rpcClient` throws in dev/Vitest & warns+passthrough in prod | contract + unit | `pnpm run codegen:check && pnpm test -- src/core/rpcClient.test.ts` | ❌ Wave 0 |
| STATE-01 | `PlaybackStateMachine` resolves `onevent`/`CDP`/`Web API`/intents deterministically with monotonic `seq` and `device_scope` | unit | `py -m unittest tests/unit/test_playback_fsm.py` | ❌ Wave 0 |
| SETTINGS-01 | `v1 -> v2` migration preserves prefs, creates `.v1.bak`, extracts `tokens.json`, and syncs `SETTINGS_META` bounds | unit + contract | `py -m unittest tests/unit/test_settings_v2_migration.py` | ❌ Wave 0 |
| STORAGE-01 | `StorageService` initializes WAL, migrates legacy JSON to `.migrated.bak`, quarantines corrupt DB, evicts bounded cache | unit + integration | `py -m unittest tests/unit/test_storage_service.py` | ❌ Wave 0 |
| DATA-03 | `atomic_write_json` survives simulated mid-write failure without corrupting `settings.json` or `tokens.json` | unit | `py -m unittest tests/unit/test_atomic_io.py` | ❌ Wave 0 |
| ENG-04 | `DeprecationRegistry` emits deduplicated `logger.warning` once per key/session for `v1` aliases | unit | `py -m unittest tests/unit/test_deprecation.py` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `pnpm run typecheck && pnpm test` (frontend) / `py -m unittest tests/unit/test_*.py` (backend)
- **Per wave merge:** Full suite command including `pnpm run codegen:check` and `pnpm run build`
- **Phase gate:** Full suite green + Steam Machine live verification (`scripts/steam-machine-test.ps1 -Build` + CDP verify) before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `tests/unit/test_codegen_contracts.py` & `src/core/rpcClient.test.ts` — covers `CONTRACT-01`
- [ ] `tests/unit/test_playback_fsm.py` — covers `STATE-01`
- [ ] `tests/unit/test_settings_v2_migration.py` — covers `SETTINGS-01`
- [ ] `tests/unit/test_storage_service.py` — covers `STORAGE-01`
- [ ] `tests/unit/test_atomic_io.py` — covers `DATA-03`
- [ ] `tests/unit/test_deprecation.py` — covers `ENG-04`
- [ ] Install `valibot` via `pnpm add valibot`

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes (token storage) | `tokens.json` written atomically with `0o600` perms, separated from `settings.json` |
| V5 Input Validation | yes | Valibot schemas (`v.object`/`v.looseObject`) in `rpcClient.ts` + Python schema sanitizer in `config.py` |
| V6 Cryptography | no | No custom crypto; uses Spotify OAuth PKCE (`secrets.token_urlsafe`, `hashlib.sha256`) |
| V8 Data Protection | yes | Parameterized SQLite queries (`?` placeholders), `0o600` on `settings.json`/`tokens.json`/`deckify.db`, no tokens in logs |

### Known Threat Patterns for Python/SQLite/TS Stack
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| SQL injection in `StorageService` | Tampering | Always use `?` parameter binding in `sqlite3.Connection.execute()`, never f-strings |
| Symlink / partial-write corruption on `settings.json` / `tokens.json` | Tampering / DoS | `tempfile.NamedTemporaryFile(dir=parent)` + `fsync` + `os.replace` + `chmod(0o600)` |
| Token leakage in `settings.json` or logs | Info Disclosure | Extract `access_token`/`refresh_token` to `tokens.json` (`0o600`) and keep `safe_keys` filtering in `main.py:268-272` |

## Sources

### Primary (HIGH confidence)
- Context7 `/websites/valibot_dev` — `v.object`, `v.looseObject`, `v.safeParse`, `v.InferOutput` APIs
- `npm view valibot` & `gsd-tools query package-legitimacy check --ecosystem npm valibot` — `valibot@1.5.0` (`OK`)
- In-repo files inspected directly: `py_modules/contracts/features.py`, `py_modules/core/app_context.py`, `py_modules/core/config.py`, `py_modules/core/settings_rpc.py`, `py_modules/domains/playback/polling.py`, `py_modules/domains/playback/lyrics_offsets.py`, `py_modules/features/stats.py`, `py_modules/integrations/cdp/cache.py`, `py_modules/integrations/images/proxy.py`, `main.py`, `src/core/pluginRuntime.tsx`, `src/hooks/usePlaybackStatus.ts`, `src/hooks/usePlaybackClock.ts`, `src/contracts/types.ts`, `package.json`, `tsconfig.json`, `eslint.config.js`, `.husky/pre-commit`

### Secondary (MEDIUM confidence)
- None required

### Tertiary (LOW confidence)
- None

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — pure-stdlib Python + `valibot@1.5.0` verified via Context7 and npm legitimacy gate
- Architecture: HIGH — all integration points (`main.py`, `AppContext`, `config.py`, `pluginRuntime.tsx`, `usePlaybackStatus.ts`, `usePlaybackClock.ts`) directly inspected
- Pitfalls: HIGH — concrete issues (`O_TRUNC` in `_save_settings_impl`, tokens in `settings.json`, 119 scattered `callable()` calls) observed in source

**Research date:** 2026-12-03
**Valid until:** 2027-01-02 (30 days — stable stdlib + Valibot 1.x APIs)
