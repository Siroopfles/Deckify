# Phase 32: Contracts, Playback FSM, Settings Schema & Unified Storage - Context

**Gathered:** 2026-12-03
**Status:** Ready for planning

<domain>
## Phase Boundary

Establish type-safe Python ↔ TypeScript RPC contracts (`CONTRACT-01`), a deterministic `PlaybackStateMachine` SSOT (`STATE-01`), versioned schema-driven settings `v1 -> v2` with a formal deprecation policy (`SETTINGS-01`, `ENG-04`), and crash-safe SQLite WAL + atomic JSON persistence (`STORAGE-01`, `DATA-03`).

</domain>

<decisions>
## Implementation Decisions

### Contract Generation & RPC Validation (`CONTRACT-01`)
- **D-01:** Python stdlib `dataclasses` in `py_modules/contracts/` serve as the single source of truth (pure-stdlib, zero compiled C-extensions like `pydantic-core`), generating `contracts/*.schema.json`, TypeScript types (`src/contracts/rpc.ts`), and Valibot runtime validators. — **Reversibility:** `costly` — changing the contract pipeline touches every RPC boundary between Python and TypeScript.
- **D-02:** `src/core/rpcClient.ts` enforces **strict Valibot validation in dev/Vitest** (throws on schema mismatch) and **warn + pass-through in production** (logs validation issues and returns the payload so unexpected Spotify/CDP fields never crash GamepadUI).
- **D-03:** Codegen runs via an explicit `pnpm run codegen` script, while Husky pre-commit and CI run a `--check` drift gate so contract changes never go out of sync without overwriting files unexpectedly during regular builds.
- **D-04:** Use `v.looseObject` / passthrough for external Spotify catalog/device objects (Track, Playlist, Device) that may carry extra upstream fields, while keeping internal state/settings contracts (`PlaybackState`, `SettingsV2`) strict.

### PlaybackStateMachine & Source Priority (`STATE-01`)
- **D-05:** **Backend-SSOT (Python) + thin frontend mirror:** Python owns `PlaybackStateMachine` (`idle`, `connecting`, `buffering`, `playing`, `paused`, `reconnecting`, `offline`, `error`) with monotonic sequence numbers (`seq`), while the frontend dispatches intents and mirrors the authoritative state. — **Reversibility:** `costly` — moving FSM authority later requires rewriting both `usePlaybackStatus` / `usePlaybackClock` and backend RPC event routing.
- **D-06:** **Engine-dependent source priority + user-intent protection window:** When `librespot` is active, priority is `librespot --onevent > Spotify Web API > CDP`; when `spotify_client` is active, priority is `CDP > Spotify Web API`; active user-initiated intents receive a short protection window against stale background polls.
- **D-07:** **Non-blocking status pill for degraded states:** `reconnecting`, `offline`, and `error` states render as a compact, non-blocking status pill in QAM and Modal so offline caches, lyrics, and library tabs remain navigable.
- **D-08:** **Explicit `device_scope` (`local` vs `remote`):** External Spotify Connect playback remains in normal `playing`/`paused` FSM states tagged with `device_scope: "remote"` (and `"local"` for Steam Deck/Machine playback), keeping remote controls and *"Pull Playback to Steam Deck"* functional while local audio features (ducking, EQ, spectrum) know playback is not local.

### Settings Schema `v1 -> v2` & Deprecation Policy (`SETTINGS-01`, `ENG-04`)
- **D-09:** **Nested domain sections in `v2`:** `settings.json` adopts `schema_version: 2` with logical domain groups (`audio`, `overlay`, `playback`, `features`, `chords`, `soundtracks`). — **Reversibility:** `one-way` — requires a `v2 -> v3` migration if top-level structure changes again after release.
- **D-10:** **Eager startup migration + `.v1.bak`:** On startup, existing `v1` `settings.json` files migrate atomically to `v2` and preserve a one-time `settings.json.v1.bak` backup for safe rollback.
- **D-11:** **Settings-driven UI metadata (`SETTINGS_META`):** Codegen exports `min`, `max`, `step`, `default`, and `options` metadata from the settings schema to TypeScript so QAM and `SettingsTab` controls stay synchronized with backend bounds while preserving custom GamepadUI layout.
- **D-12:** **Deprecation policy (`ENG-04`):** Deprecated `v1` flat keys, internal APIs, and deploy/CLI aliases emit deduplicated structured `decky.logger.warning` messages (once per session/key, plus optional dev banner — no gameplay toast spam). `v1` aliases remain supported throughout `v0.2-beta` and are scheduled for removal in `v1.0.0`.

### Unified Storage & Crash-Safe I/O (`STORAGE-01`, `DATA-03`)
- **D-13:** **Storage boundary (`deckify.db` vs atomic JSON):** Store stats, lyrics offsets, queue metadata, and cache indices in SQLite WAL (`deckify.db` inside `DECKY_PLUGIN_SETTINGS_DIR`), while keeping `settings.json` and `tokens.json` as atomic JSON (`tempfile` in same directory + `flush()` + `os.fsync()` + `os.replace()`). Binary/file caches (images, `.lrc` files) remain under `~/.cache/deckify/`. — **Reversibility:** `one-way` — consolidating persistent state into SQLite schema requires forward migrations for any future layout change.
- **D-14:** **Centralized `StorageService` + shutdown checkpoint:** A single `StorageService` wired via `AppContext` manages `deckify.db` (`PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, `busy_timeout=5000`), and `_unload` executes `PRAGMA wal_checkpoint(TRUNCATE)` before closing cleanly.
- **D-15:** **One-time migration with `.migrated.bak`:** Legacy JSON files (`stats.json`, `lyrics_offsets.json`, `session_bookmark.json`, etc.) migrate once into `deckify.db` on startup and are renamed to `*.migrated.bak` rather than deleted immediately.
- **D-16:** **Corruption quarantine & recovery:** On startup `PRAGMA quick_check` / JSON parse failure, corrupt files are moved to `*.corrupt.<timestamp>`, `settings.json` falls back to `.v1.bak` or schema defaults (and `deckify.db` reinitializes cleanly), and a single warning is logged/surfaced so Deckify always boots.
- **D-17:** **Bounded cache eviction:** Cache indices in `deckify.db` and `~/.cache/deckify/` enforce explicit disk/TTL budgets (e.g., 500 MB / 30d TTL) cleaned on startup and periodically in the background.

### the agent's Discretion
- **Migration of `pluginRuntime.tsx` `callable()` bindings:** Centralize all RPC calls in `src/core/rpcClient.ts` while keeping thin re-exports in `src/core/pluginRuntime.tsx` as needed so existing components and the 475 Vitest tests remain green without unnecessary churn.
- **Optimistic UI window & rollback:** Align the optimistic UI window (~1.5s–2s) with `usePlaybackClock` post-seek suppression; perform silent rollback on timeout and show a Decky toast only on explicit RPC failure.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Milestone & Phase Scope
- `.planning/ROADMAP.md` — Phase 32 goal, requirements (`CONTRACT-01`, `STATE-01`, `SETTINGS-01`, `STORAGE-01`, `DATA-03`, `ENG-04`), and success criteria
- `.planning/REQUIREMENTS.md` — Full `v0.2-beta` 51-pillar requirements and pure-stdlib Python constraints
- `.planning/notes/industry-standards-modernization.md` — Authoritative 51-pillar specification and 8 Hard Platform Invariants
- `.planning/phases/31-foundation-directory-layout-monolith-decomposition/31-CONTEXT.md` — Phase 31 domain layout, `AppContext` DI, `FeatureRegistry`, and shim decisions

### Codebase Architecture & Conventions
- `.planning/codebase/ARCHITECTURE.md` — System layers, RPC bridge, SteamOS constraints, and error-handling patterns
- `.planning/codebase/CONVENTIONS.md` — Python/TypeScript naming, ESLint limits, and pre-commit gates

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/contracts/features.py`: Existing pure-stdlib `dataclass` contract for `FeatureStatus` and `OPTIONAL_FEATURE_IDS`, establishing the pattern for `py_modules/contracts/`.
- `py_modules/core/config.py` & `py_modules/core/settings_rpc.py`: Current settings load/save, sanitization, and RPC handlers ready to be driven by the `v2` schema.
- `py_modules/core/app_context.py`: DI container where `PlaybackStateMachine` and `StorageService` can be registered and passed to domains/features.
- `src/core/pluginRuntime.tsx`: Currently holds the centralized `callable()` bindings ready to delegate to `src/core/rpcClient.ts`.
- `src/hooks/usePlaybackClock.ts` & `src/hooks/usePlaybackStatus.ts`: Existing monotonic playback clock, drift gating, and post-seek suppression hooks.

### Established Patterns
- **Pure-stdlib Python:** No compiled C-extensions (`pydantic-core`, `orjson`); `dataclasses`, `sqlite3`, `json`, `tempfile`, and `os` are all stdlib.
- **Non-crashing RPCs:** Backend RPC methods always return structured dictionaries and catch exceptions rather than crashing Decky's event loop.
- **Pre-commit Gate:** `.husky/pre-commit` enforces ESLint, `tsc --noEmit`, Vitest, Rollup build (`dist/index.js`), and Python `unittest` discovery.

### Integration Points
- `main.py:Plugin` (`_main`, `_unload`, RPC endpoints) — initializes `StorageService`, runs `v1 -> v2` settings & SQLite migrations on startup, and runs `PRAGMA wal_checkpoint(TRUNCATE)` on `_unload`.
- `src/components/tabs/SettingsTab.tsx` & QAM panel — consume generated `SETTINGS_META` for bounds/defaults/options.
- `py_modules/domains/playback/` & `py_modules/integrations/spotify/` / `py_modules/integrations/cdp/` — feed state events into `PlaybackStateMachine`.

</code_context>

<specifics>
## Specific Ideas

- Keep `settings.json` and `tokens.json` human-readable atomic JSON while moving high-churn state (stats, lyrics offsets, queue metadata, cache indices) into SQLite WAL (`deckify.db`).
- Keep `v1` flat settings aliases supported with deduplicated logger warnings throughout `v0.2-beta` and remove them in `v1.0.0`.
- Represent remote Spotify Connect playback via `device_scope: "local" | "remote"` rather than a separate disconnected state so remote controls and *"Pull Playback to Steam Deck"* stay seamless.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 32-contracts-playback-fsm-settings-schema-unified-storage*
*Context gathered: 2026-12-03*
