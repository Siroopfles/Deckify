# Stack Research

**Domain:** Deckify v0.9.0-beta.3 — Auth Persistence, Deep Audit Fixes & Full-App UI/UX Revamp (SteamOS Decky Loader plugin)
**Researched:** 2026-12-29
**Confidence:** HIGH (all recommendations verified against repo files, installed package manifests, and official React/Linux/PipeWire semantics; CSS Loader community conventions noted as MEDIUM where Valve internal tokens are undocumented)

> **Scope note:** Existing validated stack (`TypeScript 5.9.3`, `React 18.3.1` globals with `@types/react 19.3.3`, `@decky/ui ^5.0.4`, `@decky/api ^1.2.0`, `Rollup 4.69.3`, `ESLint 10`, `Vitest 5.1`, Python 3.11+ pure-stdlib backend, `PipeWire`/`pactl`/`parec`/`librespot`, SQLite WAL, `Valibot 1.5.0` + `scripts/codegen.py`, 9-locale `useSyncExternalStore` i18n) is **not** re-evaluated here. This report covers **only** stack choices, zero-dependency patterns, and constraints for new `v0.9.0-beta.3` work.

**Net New Runtime Dependencies Recommended: `0`**
Current `dist/index.js` is **`1,772,608` bytes (`1,731.06 KB` / `1.690 MB`)** against the hard cap in [`scripts/check-bundle-budget.mjs`](file:///C:/Users/djdje/Deckify/scripts/check-bundle-budget.mjs) of **`1,835,008` bytes (`1.75 MB`)** — leaving only **`62,400` bytes (`60.94 KB`, 3.4%)** of headroom. Every `v0.9.0-beta.3` capability must therefore be built with **zero new npm or Python dependencies**, and the UI/UX revamp should actually *reclaim* bundle bytes by migrating repeated inline `style={{ ... }}` objects onto shared CSS utility classes in `src/core/styles.ts`.

---

## Recommended Stack (New `v0.9.0-beta.3` Capabilities)

### Core Technologies

| Technology | Version / Spec | Purpose in v0.9.0-beta.3 | Why Recommended |
|------------|----------------|--------------------------|-----------------|
| **Native CSS Custom Properties + Singleton `<style>` Sheet** ([`src/core/styles.ts`](file:///C:/Users/djdje/Deckify/src/core/styles.ts) + [`src/core/themeBus.ts`](file:///C:/Users/djdje/Deckify/src/core/themeBus.ts)) | CSS3 / SteamOS CEF | Full-app UI/UX design-system tokens (spacing, radii, surface elevation, typography scale, focus/motion tokens) and reusable classes | **~0 KB runtime overhead** (~2–4 KB text added once), works natively with SteamOS GamepadUI `--gp*` tokens and Decky CSS Loader overrides, propagates across multi-window CEF documents (`QuickAccess_uid2`, Big Picture Mode) via existing `registerThemeDocument(doc)`, and **shrinks** `dist/index.js` when replacing repeated inline style objects. |
| **React `useSyncExternalStore` + Existing Store Factory** ([`src/core/stores/storeFactory.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/storeFactory.ts)) | React `18.3.1` | Shared state consolidation (`playbackStore`, `settingsStore`, `authStore`, `modalNavStore`) replacing the 3 duplicate `get_status` poll loops | **0 KB added** — `src/core/stores/` already exists with `createExternalStore`, shallow-equality bailout, and `createStoreHook` selector caching (prevents React 18 `Object.is` snapshot infinite loops). Currently dead code in production (only imported in `src/core/coreHelpers.test.ts`). |
| **Python `asyncio.create_subprocess_exec` + `start_new_session=True` + `os.killpg`** | Python 3.11+ stdlib | Non-blocking `CutsceneDetector` (`pactl` + `parec`) monitoring & deterministic `runuser` process-group teardown | **0 new deps**, mirrors the already-proven pattern in [`py_modules/features/spectrum.py`](file:///C:/Users/djdje/Deckify/py_modules/features/spectrum.py) and [`py_modules/features/dock.py`](file:///C:/Users/djdje/Deckify/py_modules/features/dock.py). Eliminates blocking `subprocess.Popen` + `asyncio.to_thread(proc.stdout.read)` thread-pool contention and guarantees root-spawned `runuser` child trees are reaped cleanly on cancel/unload. |
| **Pure-Stdlib Dataclass SSOT → Valibot `1.5.0` Codegen** ([`scripts/codegen.py`](file:///C:/Users/djdje/Deckify/scripts/codegen.py)) | `valibot ^1.5.0` (`sideEffects: false`) | Contract updates for `scopes_version`, `has_acp5x`, `effective_latency_offset_ms`, `klyric`, `tlyric`, `context_name` | Already enforces Python↔TS parity via `pnpm run codegen:check`. `v.strictObject` catches unexpected drift on internal/status payloads (`StatusResponse`, `SettingsV2`), while `@contract(passthrough=True)` emits `v.looseObject` for evolving external/rich shapes (`TrackMeta`, `SyncedLine`). Zero runtime cost beyond tiny schema declarations (~0.3–1 KB total). |

### Supporting Patterns & Internal Primitives (Zero Extra Dependencies)

| Pattern / Module | Location | Purpose | When to Use |
|------------------|----------|---------|-------------|
| **`registerThemeDocument(doc)`** | [`src/core/themeBus.ts`](file:///C:/Users/djdje/Deckify/src/core/themeBus.ts) | Injects `<style id="deckify-semantic-tokens">` and live `--deckify-*` variables into each Steam CEF window document | Every top-level mount (`QuickAccessMenu`, `DeckifyExpandedModal`, `DeckifyOverlayWrapper`) so QAM, modal, and HUD stay visually synchronized across dynamic album-art accent changes. |
| **Tokenized SteamOS Fallbacks (`--gp*`)** | [`src/core/styles.ts`](file:///C:/Users/djdje/Deckify/src/core/styles.ts) | Chains `--deckify-*` tokens onto `--gpSystemDarkestGrey`, `--gpSystemDarkGrey`, `--gpSystemLightGrey`, `--gpSystemLightestGrey`, `--gpBackground` | All surface/text/border colors in the revamp so CSS Loader themes (e.g., OLED dark or custom palettes) theme Deckify gracefully without breaking hardcoded contrasts. |
| **`useAccentTheme()` (migrated to `useSyncExternalStore`)** | [`src/core/themeBus.ts`](file:///C:/Users/djdje/Deckify/src/core/themeBus.ts) | Subscribes components to dynamic WCAG-clamped (`L >= 55%`) cover-art accent color | Optional cleanup during revamp so `themeBus` matches the `useSyncExternalStore` pattern already used by `src/i18n/index.ts` and `src/core/stores/`. |
| **Single `get_status` Poller → `playbackStore`** | Consolidate [`QuickAccessMenu.tsx:247`](file:///C:/Users/djdje/Deckify/src/app/qam/QuickAccessMenu.tsx#L247), [`DeckifyOverlayWrapper.tsx:273`](file:///C:/Users/djdje/Deckify/src/app/overlay/DeckifyOverlayWrapper.tsx#L273), [`usePlaybackStatus.ts:348`](file:///C:/Users/djdje/Deckify/src/shared/hooks/usePlaybackStatus.ts#L348) | Eliminates 3 redundant RPC polling loops; all surfaces read slices via `usePlaybackStore(selector)` | Core `v0.9.0-beta.3` performance & state-consistency fix; keeps polling strictly scoped to current playback state (Invariant #4). |
| **HTML `inert` Attribute + `vgp_oncancel`** | React 18 / Steam CEF Chromium | Blocks background D-pad spatial navigation/focus bleed behind active sub-modals and overlays | Pass `inert={blocked ? "" : undefined}` (wait — see React 18 note in **Version Compatibility** below!) alongside `@decky/ui` `vgp_oncancel` / `onCancel` on 9 sub-modals + 4 top-level overlays. |
| **`Corked: yes/no` Block Parsing in `pactl list sink-inputs`** | [`py_modules/features/cutscene.py`](file:///C:/Users/djdje/Deckify/py_modules/features/cutscene.py) | Distinguishes actively playing game audio streams (`Corked: no`) from paused/backgrounded streams (`Corked: yes`) in multi-stream games | Prevents `CutsceneDetector` from latching onto a silent/paused `ids[0]` stream when a second active stream carries the real cutscene audio. |
| **`_build_deck_command()` + `terminate_process_tree()`** | [`py_modules/core/process.py`](file:///C:/Users/djdje/Deckify/py_modules/core/process.py), [`py_modules/core/supervisor.py`](file:///C:/Users/djdje/Deckify/py_modules/core/supervisor.py) | Drops root → `deck` via `/usr/sbin/runuser -u deck -- /usr/bin/env ...` with loader vars stripped and reaps full process group | Every spawned `pactl`, `parec`, `pipewire`, or `flatpak` subprocess. Fixes `CutsceneDetector` and `EqualizerManager` orphan risks. |

### Development & Verification Tools (Already Installed)

| Tool | Purpose | Notes for v0.9.0-beta.3 |
|------|---------|-------------------------|
| `pnpm run check:bundle` | Enforces `1,835,008` bytes (`1.75 MB`) cap on `dist/index.js` | Run after **every** revamp UI phase; track delta from `1,772,608` bytes (`60.94 KB` remaining). |
| `pnpm run codegen` / `pnpm run codegen:check` | Regenerates `src/contracts/{types,validators,rpc,settingsMeta}.ts` and JSON Schemas from `py_modules/contracts/*.py` | Run after every contract field addition (`scopes_version`, `has_acp5x`, `effective_latency_offset_ms`, `klyric`, `tlyric`, `context_name`). |
| `pnpm run build` + `pnpm run typecheck` + `pnpm run lint` | Rollup bundle, `tsc --noEmit`, ESLint 10 | Keep `react-hooks` lint clean when wiring `usePlaybackStore` / `useSettingsStore` / `useAuthStore`. |
| `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` | Live SteamOS GamepadUI CDP verification | Add `scripts/cdp-tests/NN-<feature>.mjs` checks for revamp tokens, focus traps, `OAuthQrModal`, and context jumps. |

---

## Installation

**No new packages to install.** Zero `pnpm add` or `pip install` changes are needed or desired for `v0.9.0-beta.3`.

```bash
# Existing verification workflow after schema/UI/store changes
pnpm run codegen
pnpm run typecheck
pnpm run lint
pnpm run build
pnpm run check:bundle
```

---

## Detailed Guidance by Research Area

### 1. Design-System CSS Token Architecture & Bundle Budget (`<= 1.75 MB`)

**Current Baseline & Hard Math:**
- `dist/index.js` = `1,772,608` bytes (`1.690 MB`).
- Hard limit ([`scripts/check-bundle-budget.mjs`](file:///C:/Users/djdje/Deckify/scripts/check-bundle-budget.mjs)) = `1,835,008` bytes (`1.75 MB`).
- Remaining headroom = **`62,400` bytes (`60.94 KB`)**.

**Recommended Pattern (Zero-Dep Token Sheet in `src/core/styles.ts`):**
1. **Expand `DECKIFY_CSS_TOKENS` in [`src/core/styles.ts`](file:///C:/Users/djdje/Deckify/src/core/styles.ts)** — keep semantic tokens under ~4–5 KB minified:
   - **Color & Surface Elevation:** `--deckify-bg`, `--deckify-surface`, `--deckify-surface-elevated`, `--deckify-surface-hover`, `--deckify-border-subtle`, `--deckify-text`, `--deckify-text-muted`, `--deckify-accent` / `--deckify-accent-rgb` (driven by `themeBus.ts`), `--deckify-danger`. All non-accent surfaces fall back to SteamOS `--gp*` tokens for CSS Loader compatibility.
   - **Spacing & Radius Scale:** `--deckify-space-1..5` (4/8/12/16/24 px), `--deckify-radius-sm/md/lg/pill`.
   - **Typography Scale:** `--deckify-font-xs/sm/md/lg/xl` scaled with existing `--deckify-scale` media queries (`1.0` Deck 800p, `1.15` >=1600px, `1.35` >=2560px TV).
   - **Focus & Motion:** `--deckify-focus-ring`, `--deckify-focus-glow`, `--deckify-accent-transition` (automatically switched to `none` when `animationsSuspended === true` for Eco-Mode/battery).
2. **Replace repetitive inline `style={{ ... }}` objects with `.deckify-*` utility/component classes** (`.deckify-card`, `.deckify-row`, `.deckify-pill`, `.deckify-focusable`, `.deckify-btn`, `.deckify-badge`, `.deckify-header`, `.deckify-lyrics-*`).
   - *Why:* Inline style objects in TSX compile to verbose JS object literals on every occurrence in `dist/index.js` AND bypass CSS pseudo-classes (`:focus`, `:focus-within`, `:hover`) and CSS Loader overrides. Moving repeated patterns to `DECKIFY_CSS_TOKENS` simultaneously **improves visual consistency** AND **frees ~10–30 KB** of bundle budget.
3. **Preserve SteamOS GamepadUI & CSS Loader ergonomics:**
   - **Never** use `flow-children="row"` on horizontal control bars — always `flow-children="horizontal"` (Invariant #2).
   - **Never** override global SteamOS classes or `:root --gp*` values — only read `--gp*` as fallbacks for `--deckify-*`.
   - **Never** introduce external font/icon/image CDNs — Steam CEF CSP blocks external URLs (Invariant #1); stick to local/system fonts, `react-icons`, and proxied base64 art.
   - Scope visual effects safely on Steam Deck APU: prefer `border`, `box-shadow`, and `opacity`/`transform` over heavy multi-layer `backdrop-filter: blur(...)` inside scrolling lists or the Gamescope HUD overlay (where continuous repaints degrade 60/90 FPS).
   - Keep `DeckifyOverlay` strictly `pointerEvents: "none"` with discrete event-scheduled updates (no continuous CSS animation/blur loops in gameplay).
4. **Rollup note:** [`rollup.config.js`](file:///C:/Users/djdje/Deckify/rollup.config.js) uses bare `deckyPlugin({})` with no extra plugins. Do not add CSS-in-JS or PostCSS plugins — `ensureDeckifyStyles(targetDoc)` already handles multi-document injection reliably in Steam CEF (including `QuickAccess_uid2` popups where a single `<link>` or Rollup CSS extract would miss secondary documents!).

### 2. `useSyncExternalStore` Shared Store Consolidation (React 18.3.1)

**Repo Finding:**
[`src/core/stores/`](file:///C:/Users/djdje/Deckify/src/core/stores/index.ts) already contains a complete, well-tested, zero-dependency store layer:
- `storeFactory.ts` — `createExternalStore` (shallow-equality bailout, `ignoreKeys`, subscriber error isolation) + `createStoreHook` (selector memoization cache via `useRef` + `useCallback` + `areSelectedEqual` for arrays/plain objects).
- `playbackStore.ts` — `usePlaybackStore`, `setPlaybackStatus`, `setPlaybackVolume`, `setPlaybackDevices` (already uses `ignoreKeys: ["lastSyncedAt"]` to avoid pointless re-renders on unchanged polls).
- `settingsStore.ts` — `useSettingsStore`, `setSettingsSnapshot`, `patchSettings`.
- `authStore.ts` — `useAuthStore`, `markAuthenticated`, `markUnauthenticated`.
- `modalNavStore.ts` — `useModalNavStore`, `navigateModalMode`, `navigateModalBack`.

**However**, none of these are imported anywhere in production code — and 3 separate `get_status` poll loops currently exist:
1. [`src/app/qam/QuickAccessMenu.tsx:247`](file:///C:/Users/djdje/Deckify/src/app/qam/QuickAccessMenu.tsx#L247)
2. [`src/app/overlay/DeckifyOverlayWrapper.tsx:273`](file:///C:/Users/djdje/Deckify/src/app/overlay/DeckifyOverlayWrapper.tsx#L273)
3. [`src/shared/hooks/usePlaybackStatus.ts:348`](file:///C:/Users/djdje/Deckify/src/shared/hooks/usePlaybackStatus.ts#L348)

**Critical React 18.3.1 Rules & Gotchas:**
1. **Selector stability (avoid infinite loop):** React 18 compares `getSnapshot()` via `Object.is`. `createStoreHook` in `storeFactory.ts` already solves this with `SelectorCache` + `areSelectedEqual` — **keep using `usePlaybackStore((s) => s.field)` or plain shallow object selectors**, never nested new objects/arrays inside selectors (e.g., avoid `s => ({ items: s.devices.filter(...) })` without stabilizing nested references, since `areSelectedEqual` is shallow-only).
2. **Test-harness compatibility:** [`src/core/pluginRuntime.test.tsx:215`](file:///C:/Users/djdje/Deckify/src/core/pluginRuntime.test.tsx#L215) mocks React with `useSyncExternalStore: <T,>(_sub, getSnapshot) => getSnapshot()`. That stub returns the initial snapshot and does **not** re-render on store mutations. Any new test asserting live reactive updates from `playbackStore`/`authStore`/`settingsStore` must use real React (RTL) rather than the mocked `pluginRuntime.test.tsx` stub, OR update the stub only if strictly needed.
3. **Auth events wiring:** Feed backend `oauth_complete` and `auth_expired` events directly into `markAuthenticated(...)` / `markUnauthenticated(...)` in `authStore.ts` so QAM, Onboarding, and `AccountsCard` update synchronously without polling.
4. **Extend `PlaybackStoreState` minimally** for `context_name` (and `has_acp5x` / `effective_latency_offset_ms` if exposed via `status`) rather than creating a second store. Keep the single `get_status` poller owner reference-counted (start on first subscriber or mount of QAM/Modal/Overlay, stop/back off when idle) so duplicate polls never re-appear.
5. **Minor cleanup:** `useAccentTheme()` in `src/core/themeBus.ts` still uses `useState` + `useEffect`; converting it to `useSyncExternalStore` eliminates a brief tearing window across concurrent updates and saves a few lines.

### 3. Pure-Stdlib Python `asyncio.create_subprocess_exec` + PipeWire Monitoring & `runuser` Teardown

**Verified Repo Bugs & Reference Implementation:**
- [`py_modules/features/cutscene.py`](file:///C:/Users/djdje/Deckify/py_modules/features/cutscene.py) currently uses blocking `subprocess.Popen` + `await asyncio.to_thread(proc.stdout.read, WINDOW_BYTES)` and `await asyncio.to_thread(subprocess.run, ...)` for `pactl`.
- By contrast, [`py_modules/features/spectrum.py`](file:///C:/Users/djdje/Deckify/py_modules/features/spectrum.py) already uses the superior pattern: `await asyncio.create_subprocess_exec(*cmd, env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)` with `await asyncio.wait_for(proc.stdout.readexactly(frame_bytes), timeout=...)` and async `terminate()` → `wait_for(..., 0.05)` → `kill()` → `wait_for(..., 0.04)`.
- **Supervisor bug verified:** [`py_modules/core/supervisor.py`](file:///C:/Users/djdje/Deckify/py_modules/core/supervisor.py) `_resolve_supervisor()` checks `getattr(target, "_plugin", None)`, whereas `CutsceneDetector` stores `self.plugin` (no leading underscore) — causing `spawn_supervised(self, "cutscene_monitor", ...)` to silently miss the `TaskSupervisor` and fall back to an unsupervised `asyncio.create_task`! Fix `_resolve_supervisor` (check both `_plugin` and `plugin`) **and** call `sup.register_process(proc)` / `sup.unregister_process(proc)`.

**Recommended Pattern for `CutsceneDetector` & Subprocess Audio Monitors:**
1. **Spawn with `asyncio.create_subprocess_exec` + `start_new_session=True`:**
   ```python
   cmd, env = _build_deck_command(self._build_parec_cmd(sink_input_id))
   proc = await asyncio.create_subprocess_exec(
       *cmd,
       env=env,
       stdout=asyncio.subprocess.PIPE,
       stderr=asyncio.subprocess.DEVNULL,
       start_new_session=True,
   )
   pgid = proc.pid  # start_new_session=True guarantees pgid == proc.pid at spawn
   if sup is not None:
       sup.register_process(proc)
   ```
   - *Why cache `pgid = proc.pid` immediately?* Calling `os.getpgid(pid)` only during teardown can raise `ProcessLookupError` if `runuser` exits early while leaving a child (`env`/`parec`/`pipewire`) alive in that group. Calling `os.killpg(pgid, sig)` works even after the leader has exited, as long as Decky runs as `root` (or the same UID) and the child did not call `setsid()`.
   - *Why `start_new_session=True` over `preexec_fn=os.setsid`?* Official Python guidance warns `preexec_fn` is unsafe in multi-threaded processes (Decky runs executor threads); `start_new_session=True` is async-signal-safe.
   - *Invariant #3 preserved:* `_build_deck_command()` strips `LD_LIBRARY_PATH`, `LD_PRELOAD`, `LD_AUDIT`, `GCONV_PATH`, `LOCPATH`, pins `PATH`, and drops privileges to `DECK_USER` via `/usr/sbin/runuser -u deck -- /usr/bin/env ...` (verified `os.geteuid() == 0`).
2. **Parse `Corked:` state in `pactl list sink-inputs`:**
   - Each `Sink Input #<id>` block under PipeWire's PulseAudio layer emits `Corked: yes` (paused/unfocused/silent stream) or `Corked: no` (actively streaming audio).
   - Add `_CORKED_RE = re.compile(r"^\s*Corked:\s*(yes|no)\s*$", re.MULTILINE | re.IGNORECASE)` inside `resolve_game_sink_input_ids()`.
   - Skip blocks where `Corked: yes` (when filtering for *active* game audio), while keeping all existing `_EXCLUDED_TOKENS` (`steamwebhelper`, `chromium`, `librespot`, `spotify`, `deckify_eq_*`, `parec`, `speech-dispatcher-dummy`, `sd_dummy`) — preserving Invariant #6 (PipeWire UI stream isolation).
   - In multi-stream games (e.g., menu/ambient stream corked, cutscene/dialogue stream uncorked), preferring/filtering to `Corked: no` avoids monitoring the wrong dead stream.
3. **Deterministic `<100ms` group teardown:**
   - Send `os.killpg(pgid, signal.SIGTERM)` (fallback `proc.terminate()`), await `asyncio.wait_for(proc.wait(), timeout=0.05)`, then escalate to `os.killpg(pgid, signal.SIGKILL)` (fallback `proc.kill()`), await `asyncio.wait_for(proc.wait(), timeout=0.04)`, and always call `sup.unregister_process(proc)` in `finally`.
   - Apply the same `pgid` + `start_new_session=True` cleanup verification to [`EqualizerManager.stop()`](file:///C:/Users/djdje/Deckify/py_modules/features/equalizer.py#L672-L696) (currently calls `os.killpg(os.getpgid(pid), ...)` which can miss grandchildren if the `runuser` leader exits first).
   - On Windows unit tests, guard POSIX `os.killpg`/`os.getpgid` with `os.name == "posix" and hasattr(os, "killpg")` (already done in `supervisor.py:32`).

### 4. Valibot `v.strictObject` / Codegen Contract Updates

**Verified Codegen Rules ([`scripts/codegen.py`](file:///C:/Users/djdje/Deckify/scripts/codegen.py)):**
- `@contract(passthrough=False)` → emits **`v.strictObject({...})`** (rejects *any* unknown key at runtime in `rpcClient.ts`!).
- `@contract(passthrough=True)` → emits **`v.looseObject({...})`** (passes through unknown keys while validating declared fields).
- Fields **without** Python defaults → required in TS, JSON Schema, and Valibot.
- Fields **with** Python defaults → emitted as `v.optional(...)` (and `v.optional(v.nullable(...))` when typed `T | None = None`).
- `Literal[...]` → `v.picklist([...])`.
- `Annotated[int/float, FieldMeta(min=..., max=..., step=...)]` → `v.pipe(v.number(), v.integer()/v.finite(), v.minValue(...), v.maxValue(...))` (note: integer `step` emits `v.multipleOf(step)`, float `step` is UI-only for IEEE-754 safety).

**Exact Placement for v0.9.0-beta.3 Fields:**

| Field | Contract Dataclass / File | Schema Mode | Valibot Emission & Compatibility Note |
|-------|---------------------------|-------------|---------------------------------------|
| `scopes_version` | `FeaturesSettings` or `PlaybackSettings` (in [`py_modules/contracts/settings.py`](file:///C:/Users/djdje/Deckify/py_modules/contracts/settings.py)) | `v.strictObject` | `scopes_version: int = 0` → `v.optional(v.pipe(...))` or `v.optional(v.number())`. **Must** default to `0` so existing `settings.json` / v1→v2 migrations stay backward-compatible and trigger re-auth only when `< CURRENT_SCOPES_VERSION`. Also update `V1_TO_V2_MAP` automatically via dataclass field + add validator in `settings_rpc_groups.py`! |
| `has_acp5x` | `StatusResponse` ([`py_modules/contracts/playback.py`](file:///C:/Users/djdje/Deckify/py_modules/contracts/playback.py)) | `v.strictObject` | `has_acp5x: bool \| None = None` → `v.optional(v.nullable(v.boolean()))`. Currently dropped/rejected if backend sends it before codegen update because `StatusResponseSchema` is `v.strictObject`! |
| `effective_latency_offset_ms` | `StatusResponse` ([`py_modules/contracts/playback.py`](file:///C:/Users/djdje/Deckify/py_modules/contracts/playback.py)) | `v.strictObject` | `effective_latency_offset_ms: int \| None = None` → `v.optional(v.nullable(v.number()))`. Optional+nullable so older backends or mocked test fixtures remain valid. |
| `context_name` | `StatusResponse` ([`py_modules/contracts/playback.py`](file:///C:/Users/djdje/Deckify/py_modules/contracts/playback.py)) | `v.strictObject` | `context_name: str \| None = None` → `v.optional(v.nullable(v.string()))`. Supports clickable Now Playing & Sidebar Context Jump label alongside existing `context_uri`. |
| `klyric` / `tlyric` | New `LyricsResponse` dataclass **or** extend `SyncedLine` ([`py_modules/contracts/library.py`](file:///C:/Users/djdje/Deckify/py_modules/contracts/library.py)) | `v.looseObject` (`passthrough=True`) | Declare explicit optional nullable fields (`klyric_raw: str \| None = None`, `tlyric_raw: str \| None = None`, or `klyric: str \| None = None`, `tlyric: str \| None = None` matching exact backend payload keys — inspect RPC response before finalizing field names!). `SyncedLine` already carries `words: list[dict[str, Any]] \| None = None` and `translation: str \| None = None`. |

**Critical Valibot `v.strictObject` Gotcha:**
Never ship a backend change adding a key to a `get_status` or `SettingsV2` dict *without* adding the matching optional default field in `py_modules/contracts/*.py` and re-running `pnpm run codegen`. Because `StatusResponseSchema` and all `*SettingsSchema` are emitted as `v.strictObject`, **any single undeclared key fails runtime validation in `rpcClient.ts`!** Always treat `pnpm run codegen:check` as mandatory before merging.

---

## Alternatives Considered

| Recommended | Alternative | Why Not / When to Use Alternative |
|-------------|-------------|-----------------------------------|
| Expanded CSS custom properties + `.deckify-*` classes in `src/core/styles.ts` | **Tailwind CSS v4 / UnoCSS / PostCSS** | Adds build-pipeline complexity, risk of CSS reset clashes with SteamOS GamepadUI styles, and poor fit for multi-window Steam CEF `<style>` injection (`registerThemeDocument`). Only consider if building a standalone web app outside Decky. |
| Expanded CSS custom properties + `.deckify-*` classes | **styled-components / Emotion / MUI / Radix** | Blows past the `60.94 KB` remaining bundle headroom immediately (~15–60 KB runtime), adds runtime style-sheet thrashing on Steam Deck APU, and fights `@decky/ui` focus navigation. |
| Existing `src/core/stores/` (`useSyncExternalStore`) | **Zustand / Jotai / Redux Toolkit** | Unnecessary runtime dep (even Zustand ~1.2–3 KB + middleware) duplicating what [`src/core/stores/storeFactory.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/storeFactory.ts) already implements and tests with 0 KB added. Only consider if the plugin ever needs devtools time-travel or massive normalized entity graphs. |
| `asyncio.create_subprocess_exec` (pure stdlib) | **`pulsectl` / `libpipewire` / `pycaw` C-bindings** | Violates Decky Loader pure-stdlib/sandbox rule (`LD_LIBRARY_PATH` ABI conflicts across SteamOS updates, Invariant #3). `pactl` + `parec` already exist on every SteamOS image. |
| `Valibot 1.5.0` via `scripts/codegen.py` | **Zod / Pydantic** | Zod is ~4–5× larger in bundle output (`dist/index.js` only has 60.94 KB left!); Pydantic pulls compiled `pydantic-core` Rust wheels that break in Decky's Python runtime. |
| Native `OAuthQrModal` using already-installed `qrcode.react ^4.2.0` | New QR library | `qrcode.react` is already bundled and validated for Jam & auth QR codes; share a single component to actually *reduce* bundle size. |

---

## What NOT to Add

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| **Tailwind CSS, UnoCSS, Bootstrap, or CSS reset stylesheets** | Resets break SteamOS GamepadUI buttons/modals and conflict with Decky CSS Loader user themes. | Semantic `--deckify-*` tokens & `.deckify-*` classes in [`src/core/styles.ts`](file:///C:/Users/djdje/Deckify/src/core/styles.ts) with `--gp*` fallbacks. |
| **Emotion, styled-components, Framer Motion, or icon packs beyond `react-icons`** | Exceeds or critically crowds the `1.75 MB` bundle cap (only `60.94 KB` free) and adds JS frame cost on handheld/overlay surfaces. | CSS transitions gated by `--deckify-accent-transition` (auto-disabled under Eco-Mode) + existing `react-icons` tree-shaken imports. |
| **Zustand, Jotai, Redux, or React Query** | Duplicates the already-implemented `src/core/stores/` (`useSyncExternalStore`) and adds bundle weight + test-mock churn. | Activate & consolidate onto existing `playbackStore`, `settingsStore`, `authStore`, `modalNavStore`. |
| **Heavy `backdrop-filter: blur()` stacks in scrolling lists or Gamescope HUD** | Expensive GPU composition passes cause frame-pacing drops on Steam Deck APU and inside AAA games. | Translucent dark tinted surfaces (`rgba(...)` + subtle `1px` `--deckify-border-subtle` borders) + sparse blur only on static full-screen backdrops if verified smooth on device. |
| **`subprocess.Popen` + `asyncio.to_thread(stdout.read)` for continuous audio pipes** | Ties up Python's default executor threads (starving DNS/I/O `_exec` calls) and risks delayed shutdown. | `asyncio.create_subprocess_exec` with `stdout=asyncio.subprocess.PIPE` and `asyncio.wait_for(..., timeout=...)`, matching `spectrum.py`. |
| **`preexec_fn=os.setsid`** | Unsafe in multi-threaded Python processes (can deadlock in forked child when executor threads hold locks). | `start_new_session=True` + caching `pgid = proc.pid` immediately after spawn. |
| **C-extension Python packages (`pydantic`, `pulsectl`, `dbus-python`, `numpy`)** | Break across SteamOS Python minor bumps and Decky's `LD_LIBRARY_PATH` environment. | Pure-stdlib Python 3.11+ (`asyncio`, `struct`, `math`, `re`, `dataclasses`). |
| **Unvalidated new backend keys on `v.strictObject` RPC payloads** | `rpcClient.ts` rejects the entire response at runtime, breaking live status/settings polling. | Update `py_modules/contracts/*.py` with optional defaults and run `pnpm run codegen` + `pnpm run codegen:check`. |
| **Continuous polling in QAM, Overlay, or Modal independently** | Multiplies RPC load and violates Spotify Web API rate-limit discipline (Invariant #4). | Single reference-counted `get_status` poller feeding `playbackStore`. |
| **Direct `https://i.scdn.co/` image URLs in revamp components** | Blocked by Steam CEF Content Security Policy (Invariant #1). | Existing base64 caching `imagePipeline.ts` (with shared-promise abort isolation fix in `beta.3`). |
| **`flow-children="row"` on horizontal toolbars/pills** | Causes vertical D-pad focus jumps in SteamOS GamepadUI spatial navigation (Invariant #2). | `flow-children="horizontal"` inside `@decky/ui` `Focusable` containers. |

---

## Stack Patterns by Variant

**If styling a surface that renders inside BOTH Steam QAM (`QuickAccess_uid2`) and the Expanded Modal:**
- Use `.deckify-*` classes from [`src/core/styles.ts`](file:///C:/Users/djdje/Deckify/src/core/styles.ts) + `registerThemeDocument(ownerDoc)` on mount.
- *Because:* Each Steam CEF window can have its own `Document`; classes injected only into `window.document` won't apply inside secondary popups/overlays.

**If updating a contract dataclass used in `get_status` or `SettingsV2`:**
- Add the new field with a backward-compatible default (`= None`, `= 0`, `= False`) in `py_modules/contracts/{playback,settings}.py`, run `pnpm run codegen`, and add the validator to `settings_rpc_groups.py` (for settings keys).
- *Because:* `v.strictObject` rejects undeclared keys and fails closed on missing required fields.

**If spawning a long-lived user-space audio process (`parec`, `pipewire -c`) from Decky root:**
- Use `_build_deck_command()` + `asyncio.create_subprocess_exec(..., start_new_session=True)` + immediate `pgid = proc.pid` capture + `sup.register_process(proc)` + `<100ms` `os.killpg` SIGTERM→SIGKILL teardown.
- *Because:* Guarantees clean privilege drop to `deck`, loader-var isolation, no leaked executor threads, and zero zombie audio daemons if `runuser` exits early.

**If reading live state in multiple UI surfaces (QAM, Sidebar, Now Playing, Overlay, TV Split-View):**
- Subscribe via `usePlaybackStore((s) => s.<field>)` / `useAuthStore` / `useSettingsStore` with a single poller feeding the store.
- *Because:* Zero extra polling, zero duplicate RPC deserialization, and shallow-memoized snapshot stability under React 18.

---

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| `react@18.3.1` (runtime global) | `@types/react@19.3.3` (dev types) | **Watch HTML `inert` typing vs React 18 runtime:** React 19 accepts boolean `inert={blocked}`, whereas React 18.3.1 only writes the DOM attribute reliably as a string (`inert={blocked ? "" : undefined}` — in React 18, `inert={true}` renders `inert="true"` or warns, and `inert={false}` can still be treated as present as a truthy attribute in some versions!). Verify live in Steam CEF or use a tiny typed helper (`inertProps(blocked)`). |
| `valibot@1.5.0` | `scripts/codegen.py` (`v.strictObject`, `v.looseObject`, `v.picklist`, `v.pipe`) | `sideEffects: false` enables full Rollup tree-shaking so adding a few fields adds negligible bytes to `dist/index.js`. |
| `@decky/ui@5.0.4` | SteamOS GamepadUI CEF (SteamOS 3.5+) | Keep `ModalRoot` wrapper for picker modals (`SteamMenuPositionPickerModal`) and use `vgp_oncancel` / `onCancel` consistently across sub-modals and overlays. |
| `react-icons@5.5.0` | Rollup `4.69.3` | Always import from specific icon subpath (`react-icons/fa`, `react-icons/md`, etc.) — barrel imports defeat tree-shaking and blow the `60.94 KB` bundle budget. |
| Python 3.11+ `asyncio.TaskGroup` | [`py_modules/core/supervisor.py`](file:///C:/Users/djdje/Deckify/py_modules/core/supervisor.py) | Requires checking both `_plugin` and `plugin` in `_resolve_supervisor` so `CutsceneDetector` attaches to the real `TaskGroup` instead of leaking unsupervised tasks. |
| Windows dev host (`win32`) | POSIX `os.killpg` / `os.getpgid` / `runuser` | Guard POSIX process-group calls with `os.name == "posix" and hasattr(os, "killpg")` so `pytest` runs cleanly on Windows dev machines as well as SteamOS Linux. |

---

## Sources

### Repository-Verified (HIGH confidence)
- [`package.json`](file:///C:/Users/djdje/Deckify/package.json) — exact versions (`valibot ^1.5.0`, `@decky/ui ^5.0.4`, `@decky/api ^1.2.0`, `react 18.3.1`, `@types/react 19.3.3`, `rollup ^4.69.3`).
- [`scripts/check-bundle-budget.mjs`](file:///C:/Users/djdje/Deckify/scripts/check-bundle-budget.mjs) & live `dist/index.js` measurement (`1,772,608` bytes vs `1,835,008` cap = `62,400` bytes / `60.94 KB` remaining).
- [`src/core/styles.ts`](file:///C:/Users/djdje/Deckify/src/core/styles.ts), [`src/core/themeBus.ts`](file:///C:/Users/djdje/Deckify/src/core/themeBus.ts), [`src/shared/utils/accentTheme.ts`](file:///C:/Users/djdje/Deckify/src/shared/utils/accentTheme.ts) — existing token injection, multi-document registry, and WCAG-clamped accent extraction.
- [`src/core/stores/index.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/index.ts), [`storeFactory.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/storeFactory.ts), [`playbackStore.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/playbackStore.ts), [`settingsStore.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/settingsStore.ts), [`authStore.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/authStore.ts), [`modalNavStore.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/modalNavStore.ts).
- Production `get_status` poll sites verified at `src/app/qam/QuickAccessMenu.tsx:247`, `src/app/overlay/DeckifyOverlayWrapper.tsx:273`, and `src/shared/hooks/usePlaybackStatus.ts:348`; `useSyncExternalStore` test stub verified at `src/core/pluginRuntime.test.tsx:215`.
- [`py_modules/features/cutscene.py`](file:///C:/Users/djdje/Deckify/py_modules/features/cutscene.py), [`py_modules/features/spectrum.py`](file:///C:/Users/djdje/Deckify/py_modules/features/spectrum.py), [`py_modules/features/equalizer.py`](file:///C:/Users/djdje/Deckify/py_modules/features/equalizer.py), [`py_modules/core/supervisor.py`](file:///C:/Users/djdje/Deckify/py_modules/core/supervisor.py), [`py_modules/core/process.py`](file:///C:/Users/djdje/Deckify/py_modules/core/process.py).
- [`scripts/codegen.py`](file:///C:/Users/djdje/Deckify/scripts/codegen.py), [`py_modules/contracts/playback.py`](file:///C:/Users/djdje/Deckify/py_modules/contracts/playback.py), [`py_modules/contracts/library.py`](file:///C:/Users/djdje/Deckify/py_modules/contracts/library.py), [`py_modules/contracts/settings.py`](file:///C:/Users/djdje/Deckify/py_modules/contracts/settings.py), [`src/contracts/validators.ts`](file:///C:/Users/djdje/Deckify/src/contracts/validators.ts).
- `node_modules/valibot/package.json` (`1.5.0`, `sideEffects: false`) and `node_modules/@decky/ui/package.json` (`5.0.4`, `sideEffects: false`).

### External Reference Checks
- React 18 `useSyncExternalStore` snapshot caching & `Object.is` loop prevention (`react.dev` / GitHub discussions) — **HIGH confidence**.
- PipeWire PulseAudio layer `pactl list sink-inputs` `Corked: yes/no` stream state semantics — **HIGH confidence**.
- Python `subprocess` / `asyncio.create_subprocess_exec` `start_new_session=True` + `os.killpg` under root `runuser` (preferred over `preexec_fn` in multi-threaded apps) — **HIGH confidence**.
- Decky Loader CSS Loader custom properties (`--gpBackground`, `--gpSystemDarkestGrey`) — **MEDIUM confidence** (Valve internal tokens can evolve across SteamOS releases, hence Deckify's fallback hex values).

---
*Stack research for: Deckify v0.9.0-beta.3 (Auth Persistence, Deep Audit Fixes & Full-App UI/UX Revamp)*
*Researched: 2026-12-29*
