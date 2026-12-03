# Pitfalls Research: Industry Standards Modernization & Beta Readiness (v0.2-beta)

**Domain:** SteamOS / Decky Loader Spotify Client (`v0.2-beta` 51-Pillar Modernization & Monolith Decomposition)
**Researched:** 2026-12-03
**Confidence:** HIGH (verified directly against Deckify's codebase, `main.py`, `py_modules/`, `src/`, `plugin.json`, `rollup.config.js`, and `.github/workflows/ci.yml`)

---

## Critical Pitfalls

### Pitfall 1: Breaking the `deck` (UID 1000) vs. `_root` Split During Backend Refactoring

**What goes wrong:**
`plugin.json` declares `"flags": ["_root"]`, so Decky Loader runs `main.py` as `root` (UID 0), while SteamOS user services—PipeWire, PulseAudio, D-Bus session bus (`/run/user/1000/bus`), `librespot`, and `mpris-proxy`—run under `deck` (UID 1000). Refactoring subprocess calls or file writes without preserving `runuser -u deck -- env XDG_RUNTIME_DIR=/run/user/1000 ...` and `os.chown(..., DECK_UID, DECK_UID)` causes `pactl`/`pw-cli` `Connection refused` errors (probing `/run/user/0/pulse`) or leaves root-owned files/sockets in `/home/deck/` that `librespot` and `mpris.py` cannot read. Conversely, blindly removing `"_root"` from `plugin.json` breaks `input_watch.py` (`hidraw`/`evdev` device access) for in-game quick-chords.

**Why it happens:**
Developers migrating `py_modules/common.py` (`_build_deck_command`, `_exec`) or `volume.py`/`dock.py`/`equalizer.py` to new domain modules or native bindings assume the Python process already runs as `deck`, or replace `_exec` with raw `asyncio.create_subprocess_exec`.

**How to avoid:**
- Centralize all UID-1000 subprocess execution and atomic file ownership (`os.chown` to `DECK_UID`) in a single `backend/core/process.py` boundary; ban raw `subprocess.*` / `asyncio.create_subprocess_*` outside it via `bandit`/`semgrep` rules.
- Keep `"_root"` in `plugin.json` unless `input_watch.py` is explicitly migrated to a non-root SteamInput/udev path and verified on live SteamOS.

**Warning signs:**
`pactl` returning exit code 1 (`Connection failure: Connection refused`), `PermissionError` in `librespot` or `mpris.py --worker`, or `chmod`/`chown` errors in `journalctl -u plugin_loader`.

**Phase to address:**
Monolith Decomposition & Core Infrastructure (Group A/B early phase).

---

### Pitfall 2: Silent Feature Loss via `common._MAIN_MODULE` Coupling & `--worker` Path Breakage

**What goes wrong:**
Currently `main.py` uses `from py_modules import *` and sets `common._MAIN_MODULE = sys.modules.get(__name__)` so submodules can look up functions/globals (and test monkeypatches) dynamically. Meanwhile, `py_modules/mpris.py` is spawned as a standalone `--worker` subprocess that inserts `_PLUGIN_ROOT` into `sys.path`. Moving files into `backend/core/`, `backend/domains/`, `backend/integrations/`, and `backend/features/` without an explicit dependency-injection registry and updated worker entrypoints silently drops features (`eco`, `soundtrack`, `romanize`, `spectrum`, `equalizer`, `dock`, `cdp_bridge`, `mpris`, `chords`) or crashes `--worker` with `ModuleNotFoundError`.

**Why it happens:**
Decomposing 7 monoliths (`cdp_bridge.py` 3,142 LOC, `main.py` 2,778 LOC, `DeckifyExpandedModal.tsx` 2,759 LOC, `rpc_library.py` 2,525 LOC, `src/index.tsx` 2,145 LOC, `rpc_playback.py` 1,639 LOC, `mpris.py` 1,425 LOC) while simultaneously reorganizing folders breaks implicit wildcard imports, monkeypatched test hooks, and relative subprocess paths.

**How to avoid:**
- Before moving a single file, build a **Feature Parity & RPC Inventory Matrix** mapping every `Plugin` RPC method, background loop, QAM pill, Modal tab, Overlay widget, and setting key to its owner module.
- Replace `common._MAIN_MODULE` with an explicit typed `AppContext` / `FeatureRegistry` container passed into each domain/feature module.
- Update `mpris.py` (and any other worker script) to resolve the repo root cleanly and test `--worker` invocation in CI.
- Enforce **zero feature loss** in CI by keeping all 846 Python + 475 Vitest tests passing (migrated alongside the modules, never deleted to "fix" refactors).

**Warning signs:**
RPC calls returning `AttributeError` or `None`, missing tabs/toggles in QAM/Modal, or tests needing skipped assertions after a file move.

**Phase to address:**
Phase 1 (Contracts, Feature Registry & Monolith Decomposition).

---

### Pitfall 3: Violating Decky Loader's Module Sandbox (`__name__ == "_"`, `LD_LIBRARY_PATH`, `bin/py_modules`)

**What goes wrong:**
Three Decky-specific runtime traps will crash the plugin on SteamOS even when all local unit tests pass:
1. **Decky Module Sandbox:** Decky's `plugin_loader` executes `main.py` with `__name__ == "_"`. Calling `sys.modules[__name__]` raises `KeyError: '_'`.
2. **`LD_LIBRARY_PATH` Poisoning:** Decky Loader (PyInstaller) injects `LD_LIBRARY_PATH` pointing to its bundled older `libssl`/`libcrypto`/C libs. Spawning `openssl`, `librespot`, `spotifyd`, `pactl`, or `curl` without `os.environ.pop("LD_LIBRARY_PATH", None)` causes symbol-lookup crashes (`OPENSSL_3.x not found`).
3. **`bin/` Shadowing:** `main.py` prepends `bin/` to `sys.path`. Placing any duplicate `py_modules/` or `backend/` tree under `bin/` (or packaging artifacts there) silently shadows the primary plugin modules.

**Why it happens:**
Standard Python `unittest`/`pytest` runs `main.py` with `__name__ == "main"` and without PyInstaller's `LD_LIBRARY_PATH`, masking all three bugs until live deployment on SteamOS.

**How to avoid:**
- Always use `sys.modules.get(__name__)` with a safe fallback, never `sys.modules[__name__]`.
- Sanitize `LD_LIBRARY_PATH` at the very top of `main.py` *and* inside `backend/core/process.py` for every child environment (including `--worker` processes like `mpris.py`).
- Add a CI & `deploy.sh` pre-flight check asserting `bin/py_modules` and `bin/backend` do not exist.

**Warning signs:**
Plugin fails to load in `journalctl -u plugin_loader` with `KeyError: '_'`, `librespot` segfaults or exits 127 on SteamOS only, or code edits appear ignored on the live Steam Machine.

**Phase to address:**
Phase 1 (Core Runtime & Packaging Hardening) and CI/CD Pipeline phase.

---

### Pitfall 4: Introducing C-Extension Python Dependencies into Decky's PyInstaller Sandbox

**What goes wrong:**
Adopting `pydantic` v2 (`pydantic-core` Rust/C extension), `dbus-next`/`dasbus` (if compiled bindings like `PyGObject`/`libdbus` are pulled in), or `pulsectl` (`libpulse.so` ctypes against Decky's `LD_LIBRARY_PATH`) for Pillars 2, 4, or 12 can fail to import on SteamOS 3.5–3.7+ due to Python ABI mismatches (3.11 vs 3.14) or missing system headers.

**Why it happens:**
Local dev machines (Windows/macOS/Ubuntu) have `pip` and matching wheels; Decky Loader's embedded Python runtime on SteamOS does not run `pip install` at plugin load time.

**How to avoid:**
- Keep runtime Python dependencies **100% pure Python stdlib** (e.g., `dataclasses`, `typing`, `enum`, `json`, `sqlite3`, `asyncio`) for RPC contracts, schema validation, settings migrations, and D-Bus wire protocol (`mpris.py`).
- Use dev-only tools (`ruff`, `mypy`/`pyright`, `pytest`, `hypothesis`, `bandit`, `mutmut`) strictly in CI/dev environments, never imported by `main.py` or `backend/` at runtime.
- If replacing `pactl` subprocesses (Pillar 12), prefer a persistent `pactl subscribe` / `pw-mon` streaming process or pure-Python `AF_UNIX` PulseAudio/PipeWire protocol over C-extension bindings unless a pure-Python wheel is explicitly verified on SteamOS.

**Warning signs:**
`ImportError: cannot import name ...` or `wrong ELF class` / `GLIBC_2.xx not found` in `plugin_loader` logs.

**Phase to address:**
Contracts & Schema Design (Group A) and Native Audio Integration (Group B).

---

### Pitfall 5: Steam CEF CSP & Rollup Code-Splitting Breakage

**What goes wrong:**
Two frontend platform traps:
1. **CSP Violation:** Steam GamepadUI CEF blocks external image URLs (`https://i.scdn.co/`). Any refactor of `DeckifyExpandedModal.tsx`, `TvSplitView.tsx`, or virtualized lists that renders `<img src={track.albumArtUrl} />` directly instead of routing through the Base64 Data URI proxy (`data:image/...`) results in broken cover art.
2. **Rollup Chunking Failure:** `@decky/rollup` (`rollup.config.js`) compiles `src/index.tsx` into a single `dist/index.js` ESM bundle. Enabling naive Rollup `manualChunks` or dynamic `import()` for Pillar 21 (Bundle Splitting) can fail at runtime in Steam CEF because Decky's plugin loader evaluates `dist/index.js` without serving arbitrary relative chunk URLs cleanly across all Decky versions.

**Why it happens:**
Vitest (`jsdom`) does not enforce Steam's CEF Content Security Policy or Decky's single-file plugin loader semantics.

**How to avoid:**
- Enforce a single `<CachedCoverImage />` component (and an ESLint rule banning raw `<img src=` in `src/` outside that wrapper).
- For Pillar 21, prioritize **React `React.lazy` with in-bundle deferred rendering / tree-shaking / dead-code removal** first; only use Rollup multi-chunk splitting if verified end-to-end on live Decky Loader via `steam-cdp-verify.mjs`.

**Warning signs:**
`Refused to load the image 'https://i.scdn.co/...' because it violates the following Content Security Policy directive` in CEF console, or `ChunkLoadError` / blank QAM panel on Steam Machine.

**Phase to address:**
Frontend Decomposition & Performance Optimization (Group D/H).

---

### Pitfall 6: `@decky/ui` Spatial Navigation & Virtualized List Focus Loss

**What goes wrong:**
SteamOS GamepadUI spatial navigation breaks in three ways during UI refactors:
1. Using `flow-children="row"` instead of `flow-children="horizontal"` causes D-pad Left/Right to jump vertically out of button rows.
2. Introducing list virtualization (Pillar 41) for 1,000+ liked tracks unmounts offscreen DOM nodes; if the currently focused item unmounts during fast L2/R2 paging or scroll, GamepadUI loses focus completely (focus drops to `<body>`), trapping controller users.
3. Replacing hardcoded modals or adding Error Boundaries (Pillar 43) without preserving focus restoration on modal close leaves focus stranded.

**Why it happens:**
Standard web virtualization libraries (`react-window`, `@tanstack/react-virtual`) assume mouse/touch scrolling and do not coordinate with Valve's `GamepadNavigation` focus tree.

**How to avoid:**
- Enforce `flow-children="horizontal"` via ESLint custom rule (Pillar 29) and unit tests.
- For virtualized lists, keep a **focus-pinned overscan** (never unmount the active `focusedIndex` node, or programmatically restore `focus()` to the target row ref after scroll settle) and verify with `scripts/cdp-tests/` on the live Steam Machine.

**Warning signs:**
D-pad presses stop moving the focus ring, or pressing `B` from a modal leaves the user unable to navigate Steam's QAM/library.

**Phase to address:**
Frontend Architecture, Virtualization & UI Polish (Group D/H).

---

### Pitfall 7: Muting Steam UI Click Sounds (`steamwebhelper` / `Chromium`) & PipeWire Race Conditions

**What goes wrong:**
Steam GamepadUI interface sounds run under `steamwebhelper` with PipeWire/PulseAudio application name `"Chromium"`. During Pillar 12/13/19/40 refactoring (`VolumeFader`, `dock.py`, `equalizer.py`, `soundtrack.py`), any sink-input query that matches `"steam"` or omits the explicit deny-list (`steamwebhelper`, `Chromium`) will duck or mute Steam's UI navigation clicks—and `module-stream-restore` will **permanently persist** that muted volume across reboots.

**Why it happens:**
Voice-chat ducking (`volume.py`) looks for `"steamcord"` / `"steam"` while music routing looks for `"librespot"` / `"spotify"`; a slightly too-broad substring match or fallback sink-input mute hits `steamwebhelper`.

**How to avoid:**
- Route **all** sink-input discovery through a single `resolve_spotify_sink_input_ids()` helper with an explicit deny-list (`steamwebhelper`, `chromium`, `gamescope`) tested against real `pactl list sink-inputs` fixtures.
- Never mute or duck sink-inputs during zero-sink fallback (Pillar 40); pause `librespot` cleanly instead.

**Warning signs:**
Steam Deck UI click/hover sounds disappear permanently after testing ducking or sleep timer.

**Phase to address:**
Audio & PipeWire Hardening (Group B/G).

---

### Pitfall 8: Playback State Machine Split-Brain & Spotify HTTP 429 Storms

**What goes wrong:**
Deckify receives playback state from four sources: `librespot --onevent` (`AF_UNIX`), Spotify Web API polling, Steam CEF `cdp_bridge.py`, and optimistic UI updates. Refactoring into a finite state machine (Pillar 3) without strict **source precedence** and **cooldown windows** causes ping-ponging (`playing` → `paused` → `playing`) during seek, external Spotify Connect handoffs (Pillar 14), or travel/offline transitions. Worse, if the state machine triggers Web API verification polls on every state transition, it triggers Spotify HTTP 429 rate-limit bans.

**Why it happens:**
Spotify Web API `/v1/me/player` lags behind `librespot` local events by 200–1,500ms; treating stale Web API responses as authoritative overwrites fresh local events.

**How to avoid:**
- Assign monotonic sequence/timestamp epochs to state transitions; enforce a post-action/post-seek suppression window (preserving the existing `usePlaybackClock` drift-gating discipline).
- Route all Spotify HTTP calls through a single token-bucket / priority-queue scheduler (Pillar 8) where user actions preempt background polls and `Retry-After` trips a global circuit breaker (Pillar 7).

**Warning signs:**
Seekbar rubberbanding, play/pause button flickering, or `429 Too Many Requests` spikes in logs during rapid skipping or Discovery browsing.

**Phase to address:**
Playback State Machine & Rate-Limit Scheduler (Group A/B).

---

### Pitfall 9: Steam Client Beta Updates Silently Breaking `cdp_bridge.py`

**What goes wrong:**
`py_modules/cdp_bridge.py` (3,142 LOC) injects JavaScript into Steam CEF on port `9229` to interact with `Platform.Registry` (`LibraryAPI`, `PlayerAPI`, `OfflineAPI`, `SocialConnectAPI`). Valve updates Steam Client Beta frequently, renaming internal Webpack/React fiber properties or `Platform.Registry` methods without notice—causing silent failures or unhandled JS exceptions in CDP evaluations.

**Why it happens:**
Coupling `OfflineAPI` downloads, crossfade, podcast speed, and algorithmic mixes directly to undocumented Steam/Spotify client internals without capability probing or feature kill-switches.

**How to avoid:**
- Decompose `cdp_bridge.py` by domain (`player`, `library`, `offline`, `social`) behind a capability-probing adapter with explicit schema validation on returned JSON.
- Wire `cdp_bridge` to a runtime kill-switch (Pillar 5) and graceful `librespot`/Web API fallback so a Steam Beta update never breaks core playback.
- Add `cdp_bridge` contract smoke checks to the live Steam Machine verification suite (Pillar 28/50).

**Warning signs:**
CDP evaluations returning `undefined` or `TypeError` after a Steam Client update while `librespot` playback still works.

**Phase to address:**
CDP Bridge Decomposition & Compatibility Matrix (Group A/E).

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Keeping `from py_modules import *` and `common._MAIN_MODULE` | Zero import-rewriting during file moves | Circular imports, untraceable symbol origins, fragile monkeypatching | Never — replace with explicit imports and `AppContext` in Phase 1 |
| Splitting `dist/index.js` via unverified Rollup `manualChunks` | Smaller initial parse metric | Runtime chunk-loading failures inside Decky Loader's CEF sandbox | Only after live Steam Machine CDP verification passes |
| Writing settings/stats/offsets directly with `open(..., "w")` | Simpler code | Truncated/corrupt JSON on Steam Deck battery loss or hard reboot | Never — always use `write-to-temp + fsync + os.replace` (Pillar 33) |
| Skipping `os.chown(..., DECK_UID)` on new cache/DB files | Works in unit tests | `deck`-owned `librespot`/`mpris` processes fail with `EACCES` | Never — enforce in shared atomic file helper |
| Disabling/deleting failing tests during monolith refactor | Fast green CI | Silent feature loss (violates Zero Feature Loss principle) | Never |

---

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| **Decky Loader (`plugin_loader`)** | Assuming `__name__ == "main"` or `pip` packages are available at runtime | Use `sys.modules.get(__name__)`, pop `LD_LIBRARY_PATH`, use pure-Python runtime code |
| **Spotify Web API** | Polling `/v1/me/player`, `/v1/me/library`, or queue on fixed short intervals | Use `librespot --onevent` `AF_UNIX` push + adaptive polling + priority queue honoring `Retry-After` |
| **PipeWire / PulseAudio** | Running `pactl` as `root` or matching `"steam"`/`"chromium"` sink-inputs | Run as `deck` (`XDG_RUNTIME_DIR=/run/user/1000`), explicitly deny-list `steamwebhelper` & `Chromium` |
| **Steam CEF (`port 9229`)** | Assuming `Platform.Registry` APIs are stable across Steam Stable/Beta | Probe capabilities at startup, validate payloads, provide kill-switch + `librespot` fallback |
| **LRCLIB / Cover Art** | Fetching unthrottled on rapid track skipping or passing `i.scdn.co` URLs to `<img>` | Coalesce/cancel in-flight requests, cache locally with bounded LRU/TTL, serve Base64 Data URIs |

---

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Continuous clock/DOM redraws in `DeckifyOverlay.tsx` (Gamescope) | Frame-pacing drops / micro-stutter in AAA games | Keep discrete `setTimeout` lyrics scheduling and `pointerEvents: "none"`; never run `requestAnimationFrame` loops in HUD | Any GPU-bound 60/90 FPS game |
| Rendering 1,000+ `<TrackRow>` items in `DeckifyExpandedModal.tsx` without virtualization | D-pad scrolling drops below 30fps; CEF memory spikes | Implement focus-aware windowed virtualization with fixed-height rows (zero CLS) | Libraries with >300–500 tracks |
| Frequent uncoalesced disk writes for `stats.py` / `lyrics_offsets.py` / SQLite WAL | SSD/eMMC wear and UI hiccups on seek | Coalesce/debounce writes in memory (e.g., flush every 15–30s or on pause/unload) | Multi-hour listening sessions |
| Unbounded Base64 image cache in React state or `~/.cache/deckify/images/` | CEF renderer OOM or Steam Deck internal storage exhaustion | Enforce strict LRU cap in memory + disk quota eviction (Pillar 6/35) | >500 unique albums browsed |

---

## Security & Governance Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Logging raw Spotify headers, `access_token`, or `refresh_token` in structured/debug logs or Diagnostics Bundle | Credential theft via shared GitHub issue logs | Mandatory log-redaction filter + CI test asserting tokens never appear in logs or `backup.py` exports |
| Unsanitized `subprocess(..., shell=True)` or path traversal in `~/.cache/deckify/images/` | Local command injection or arbitrary file read/overwrite under `_root` | Ban `shell=True` via `bandit`/`semgrep`; validate cache keys with SHA-256 hex filenames only |
| Downloading `librespot`/`spotifyd` binaries in `install.sh` without SHA-256 verification | Supply-chain compromise on user Steam Decks | Pin release versions and verify SHA-256 checksums before `chmod +x` (Pillar 30) |
| Exposing `auth.py` OAuth redirect or local sockets on `0.0.0.0` | Network-adjacent token interception | Bind strictly to `127.0.0.1` / `AF_UNIX` with `0700`/`0600` permissions |

---

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| Missing `flow-children="horizontal"` or broken modal focus restoration | Controller navigation jumps unpredictably or traps user | Enforce via custom ESLint rule + CDP navigation tests |
| Hardcoded colors / z-indexes in QAM & Modal | Breaks CSS Loader community themes and overlaps Steam QAM | Use SteamOS semantic CSS variables (`--gpColor-*`) |
| Unthrottled `toaster.toast` on transient Wi-Fi / 429 blips | Constant notification chimes mid-game | Route all alerts through deduplicating `bannerBus.ts` + silent HUD `SilentBanner` |
| Assuming 1280x800 handheld layout only | Tiny unreadable text on 4K living-room TVs | Maintain responsive 10-foot scaling (`TvSplitView.tsx`) & test both viewports via CDP |

---

## "Looks Done But Isn't" Checklist

- [ ] **Monolith Decomposition:** Files are split, *but* `common._MAIN_MODULE` or circular imports still exist — verify clean DAG imports and `mpris.py --worker` standalone execution.
- [ ] **RPC Type Safety:** TypeScript types compile, *but* Python responses aren't validated at runtime — verify contract tests fail on schema drift.
- [ ] **Zero Feature Loss:** CI is green, *but* a secondary feature (`eco`, `soundtrack`, `romanize`, `spectrum`, `equalizer`, `dock`, `cdp_bridge`, `mpris`, `backup`, `stats`, `chords`) was disconnected from `Plugin` or QAM — verify against the Feature Parity Matrix.
- [ ] **PipeWire Isolation:** Volume ducking works, *but* `steamwebhelper` / `Chromium` UI click sounds got muted — verify `pactl list sink-inputs` on live Steam Machine.
- [ ] **Decky Packaging:** Tests pass on Windows/Ubuntu, *but* `bin/py_modules` exists or `LD_LIBRARY_PATH` leaks into a new subprocess — verify live deploy via `scripts/steam-machine-test.ps1 -Build`.
- [ ] **GamepadUI Navigation:** Mouse clicks work in browser/Vitest, *but* D-pad focus drops in virtualized lists or modals — verify with `scripts/steam-cdp-verify.mjs`.

---

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| `deck` UID 1000 vs `_root` split & `LD_LIBRARY_PATH` / `__name__ == "_"` | Architecture & Core Process Boundary (Early Phase) | Live `steam-machine-test` + `bandit` banning raw `subprocess` |
| Feature loss via `common._MAIN_MODULE` & `--worker` breakage | Monolith Decomposition & Feature Registry | 100% Feature Parity Matrix + `mpris.py --worker` test |
| C-extension runtime dependencies in Decky sandbox | Contracts, Schema & Persistence Design | Pure-Python import check + live SteamOS deploy test |
| CEF CSP image bypass & Rollup chunking failures | Frontend Decomposition & Bundle Optimization | ESLint `<img>` rule + live `steam-cdp-verify.mjs` |
| `@decky/ui` focus loss in virtualized lists & `flow-children` | Frontend UI/UX & Virtualization | Custom ESLint `flow-children` rule + CDP D-pad test |
| `steamwebhelper`/`Chromium` UI-sound muting | PipeWire / Audio Hardening | `pactl list sink-inputs` fixture tests + live audio check |
| Playback state split-brain & Spotify 429 bursts | Playback State Machine & Rate-Limit Scheduler | Fault-injection 429/handoff tests + 24h soak test |
| Steam Beta breaking `cdp_bridge.py` | CDP Bridge Decomposition & Compatibility Matrix | Capability-probe tests + kill-switch toggle + live CDP smoke |

---
*Pitfalls research for: Deckify v0.2-beta Industry Standards Modernization*
*Researched: 2026-12-03*
