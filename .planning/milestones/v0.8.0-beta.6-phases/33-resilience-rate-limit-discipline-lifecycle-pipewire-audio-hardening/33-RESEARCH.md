# Phase 33: Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening - Research

**Researched:** 2026-12-03
**Domain:** Python 3.11–3.14 `asyncio` resilience, rate-limit scheduling, PipeWire/PulseAudio audio routing, React/TypeScript `AbortController` & input coalescing
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Surface background circuit breaker / HTTP 429 states non-intrusively via `PlaybackStatusPill` (`"Reconnecting…"` / retryable status), and show a Decky toast ONLY when an explicit user-initiated action fails (`{ ok: false }`).
- **D-02:** When a `Retry-After` header is active or the Spotify Web API circuit breaker is open, pause all background polling completely until the backoff window expires; keep `librespot --onevent` push updates active as the zero-cost signal path.
- **D-03:** Token-bucket priority-queue scheduler must strictly preempt background work: user-initiated playback actions (`play`, `pause`, `seek`, `next`, `prev`, `volume`) get highest priority and preempt/defer low-priority background calls (`lyrics`, `stats`, `cover` fetches).
- **D-04:** Rapid D-pad/trigger bursts for seeking and volume stepping use immediate optimistic UI stepping paired with a trailing coalesced RPC (~200–250ms after the last tap, only the final target value is sent).
- **D-05:** Cancel in-flight frontend requests via `AbortController` across all dynamic views (Search queries, Discovery, Lyrics, Library sub-tabs) whenever the user switches tabs or updates input.
- **D-06:** Coalesce rapid `next`/`previous` track taps within a short window (~150ms) so quick double/triple taps advance cleanly without firing a storm of sequential RPC calls.
- **D-07:** When the active Bluetooth/HDMI/USB audio sink disconnects mid-track, auto-pause immediately and show a clear UX notification (`"Audio output disconnected — paused"`), governed by a configurable `SettingsV2` boolean option (default `true`, so users can opt out if desired). — **Reversibility:** costly — adds a `SettingsV2` field (`py_modules/contracts/settings.py` + `codegen.py`) and frontend toggle.
- **D-08:** When a disconnected or new audio sink (Dock/HDMI/BT/USB) connects/reconnects, bind/select the sink cleanly in paused state and wait for explicit user Play rather than auto-resuming unexpectedly.
- **D-09:** PipeWire sink and hot-plug monitoring uses an event-driven subscriber (`pactl subscribe` / `pw-mon`) with a watchdog restart on failure, strictly enforcing the `steamwebhelper` and `Chromium` deny-list so Steam UI click sounds are never muted or altered.
- **D-10:** When an external Spotify Connect device (phone, desktop, smart speaker) takes over playback, Deckify follows passively (`"Playing on [Device]"`) without fighting to reclaim playback, and exposes an explicit `"Switch to Deck"` action in QAM / NowPlaying.
- **D-11:** Play/Pause/Seek controls in Deckify continue controlling the active external Connect device (remote control mode); local `librespot`/device takeover happens only on explicit `"Switch to Deck"` or Devices-tab selection.
- **D-12:** Audio tuning defaults (`AUDIO-02`): enable ReplayGain normalization by default (`"track"`), drive 10-band EQ (`equalizer.py`) and crossfade from `SettingsV2` without adding PipeWire latency, and tune `librespot` flags for SteamOS battery/fidelity balance.

### Agent's Discretion
- Exact `TaskGroup` supervision layout, jitter bounds, circuit breaker failure/half-open thresholds, and watchdog intervals (`RESIL-04`, `RESIL-05`).
- Exact `pulsectl` ABI vs `pactl subscribe` / `pw-mon` implementation choice based on SteamOS 3.5+ runtime compatibility.

### Deferred Ideas (OUT OF SCOPE)
- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — general Decky Loader compatibility investigation, kept outside Phase 33 scope.
- `Monolith decomposition and dead-code inventory` — already addressed in Phase 31.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| RESIL-01 | All RPC endpoints return uniform `{ ok, data, error: { code, message, retryable } }` envelopes without crashing the Decky event loop, backed by exponential backoff with jitter and circuit breakers for Spotify Web API, LRCLIB, and Steam CDP. | `py_modules/contracts/common.py` (`RpcError`, `RpcResult`), `py_modules/contracts/rpc.py`, `scripts/codegen.py`, `src/core/rpcClient.ts`; extend `RpcError` with `retryable: bool = False` and add central envelope decorator + 3-state circuit breakers (Spotify, LRCLIB, CDP). |
| RESIL-02 | A token-bucket priority-queue scheduler ensures user-initiated actions preempt background polling, honors `Retry-After` headers, and maximizes `librespot --onevent` push updates to prevent HTTP 429 bans. | `py_modules/integrations/spotify/client.py` currently uses a simple `deque` pacer (`_pace_outgoing_request`) without priority preemption. Replace with `asyncio`/thread-safe token-bucket priority queue (`HIGH=0` user actions, `NORMAL=1` poll, `LOW=2` lyrics/stats/covers) honoring `Retry-After` + `is_rate_limit_breaker_open()`. |
| RESIL-03 | Frontend D-pad/trigger bursts (seeking, volume stepping, rapid tab/scroll navigation) are debounced, coalesced, and cancelled cleanly via `AbortController`. | `src/hooks/usePlaybackClock.ts` already debounces seek (`debounceSeekMs`, default `300ms`, align to `200–250ms` for D-04); add trailing coalescers for volume stepping (`200–250ms`) and `next`/`prev` (`150ms`), plus `AbortController` request-generation guards in `SearchTab`, `DiscoveryTab`, `LyricsTab`, and Library sub-tabs. |
| RESIL-04 | `asyncio.TaskGroup` / tracked task supervision guarantees deterministic `_unload` teardown and clean `sleep`/`wake`, Wi-Fi, and Bluetooth transitions with zero zombie `librespot`/`pactl` processes or leaked timers. | `main.py` `_main` / `_unload` currently manages ad-hoc `asyncio.Task` fields. Introduce `TaskSupervisor` (`asyncio.TaskGroup` on Python 3.11+ with tracked fallback/cancel-on-exit) + process-group/PID cleanup for `librespot`, `pactl`, `kwin_wayland`, and `busctl`. |
| RESIL-05 | Non-blocking startup and periodic watchdogs auto-recover from corrupt config/cache files, stale lockfiles, and crashed `librespot` daemons with bounded backoff. | `py_modules/domains/audio/lifecycle.py` (`_monitor_process` already handles crash timestamps up to `MAX_CRASHES=5`) + `StorageService` (`PRAGMA quick_check` quarantine). Add non-blocking startup lockfile/cache/config self-heal and bounded-backoff periodic watchdog with UI status notice. |
| AUDIO-01 | Native PipeWire/PulseAudio (`pulsectl` ABI spike or persistent `pactl subscribe` / `pw-mon`) and UID 1000 D-Bus/MPRIS integration handle Dock/HDMI/BT/USB hot-plug switching deterministically while strictly deny-listing `steamwebhelper` and `Chromium` streams. | **Recommend `pactl subscribe` (already proven in `py_modules/features/dock.py:200-237`)** over `pulsectl` ABI (avoids external C-library ABI drift across SteamOS 3.5–3.7+ and honors pure-stdlib Python invariant). Harden `DockAudioSwitcher` + `resolve_spotify_sink_input_ids` deny-list. |
| AUDIO-02 | `librespot` flags, PipeWire quantum/buffer settings, ReplayGain normalization, 10-band EQ (`equalizer.py`), and crossfade behavior are benchmarked and tuned for latency, fidelity, and battery efficiency. | `py_modules/domains/audio/lifecycle.py:327-333` currently hardcodes `--normalisation-gain-type auto`; add `normalisation_gain_type` (`"track"` default per D-12) to `AudioSettings`, wire `equalizer.py` + `crossfade_seconds` from `SettingsV2` without adding PipeWire quantum latency. |
| AUDIO-03 | Multi-device Spotify Connect handoff yields or reclaims active playback cleanly when external devices (phone, desktop, smart speaker) take over without split-brain state fights. | `py_modules/domains/playback/fsm.py` (`device_scope: Literal["local", "remote"]`) + `polling.py:399-418` already compute `is_local`. Surface `device_name` in `StatusResponse` (`Playing on {device_name}`), keep controls in remote mode (D-11), and wire `"Switch to Deck"` CTA to `transfer_playback` (D-10). |
| PLAT-05 | When no PipeWire audio sink exists (HDMI unplugged, Bluetooth disconnected mid-track), Deckify auto-pauses/recovers cleanly with clear UX feedback. | Add `auto_pause_on_sink_loss: bool = True` to `AudioSettings` (`py_modules/contracts/settings.py` + `codegen.py`), detect active sink loss in `DockAudioSwitcher`/PipeWire monitor, pause playback immediately, emit `"Audio output disconnected — paused"` / `"Audio output connected ({sink_name}) — press Play to resume"` (D-07, D-08). |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Pure-stdlib Python invariant:** Decky Loader ships source files directly across Python 3.11–3.14 with incompatible `LD_LIBRARY_PATH`; never introduce compiled Python C-extensions (`pydantic-core`, `orjson`, `PyGObject`, etc.). `[VERIFIED: .planning/REQUIREMENTS.md:111]`
- **`LD_LIBRARY_PATH` stripping:** `os.environ.pop("LD_LIBRARY_PATH", None)` is mandatory before launching `librespot`, `pactl`, `busctl`, or any system binary; always build subprocess commands via `_build_deck_command`. `[VERIFIED: main.py:20, py_modules/core/process.py:47-76]`
- **PipeWire UI stream isolation:** Any PipeWire/PulseAudio sink-input inspection or manipulation MUST explicitly ignore `steamwebhelper` and `Chromium` streams to prevent muting Steam UI click sounds. `[VERIFIED: py_modules/domains/audio/engine.py:186-197]`
- **Decky Loader `__name__ == "_"` safety:** Always use `sys.modules.get(__name__)` with fallback, never `sys.modules[__name__]`. `[VERIFIED: main.py:93]`
- **No `bin/py_modules/`:** Never place duplicate Python module trees under `bin/`. `[VERIFIED: .planning/REQUIREMENTS.md:13]`
- **Steam CEF CSP & GamepadUI Navigation:** External images use Base64 proxy; horizontal button rows MUST use `flow-children="horizontal"` (never `flow-children="row"`). `[VERIFIED: GEMINI.md]`
- **Live Steam Machine Verification:** Hardware verification uses `scripts/steam-machine-test.ps1` / `.sh` and modular CDP suite `scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` with `scripts/cdp-tests/NN-<feature>.mjs`. `[VERIFIED: .agents/skills/steam-machine-test/SKILL.md:88-92]`

## Summary

Phase 33 hardens Deckify's runtime reliability across four coupled layers: (1) backend RPC uniformity, circuit breakers, and priority-queued rate limiting (`RESIL-01`, `RESIL-02`), (2) frontend input coalescing and `AbortController` request cancellation (`RESIL-03`), (3) deterministic `asyncio.TaskGroup` lifecycle supervision and self-healing watchdogs (`RESIL-04`, `RESIL-05`), and (4) PipeWire/PulseAudio sink-loss auto-pause, hot-plug routing, audio tuning, and passive Spotify Connect handoff (`AUDIO-01`–`AUDIO-03`, `PLAT-05`).

Much of the structural foundation is already in place from Phases 31–32: `PlaybackStateMachine` (`seq`, `boot_id`, `device_scope`, `1.8s` intent window), `LibrespotEventServer` (`--onevent` Unix socket), `DockAudioSwitcher` (`pactl subscribe`), `EqualizerManager` (`libpipewire-module-filter-chain`), `StorageService` (SQLite WAL + `quick_check`), `PlaybackStatusPill`, and `rpcClient` (Valibot). Phase 33's job is to close the remaining resilience and audio gaps without breaking existing `unittest` (316+ tests) or `vitest` contracts.

**Primary recommendation:** Implement a pure-stdlib `RpcEnvelope` + 3-domain `CircuitBreaker` + `TokenBucketScheduler` in `py_modules/core/`, replace ad-hoc tasks in `main.py` with a `TaskSupervisor` (`asyncio.TaskGroup`), keep `pactl subscribe` (rejecting `pulsectl` ABI) for PipeWire hot-plug/sink-loss monitoring with `auto_pause_on_sink_loss` in `SettingsV2`, and wire frontend `AbortController` + trailing coalescers (`150ms` next/prev, `200–250ms` seek/volume) into `rpcClient` and dynamic tabs.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| `{ ok, data, error }` RPC envelope & circuit breakers | API / Backend (`py_modules/core/`) | Browser / Client (`src/core/rpcClient.ts`) | Backend owns all external HTTP/CDP calls and exception isolation; frontend validates and maps `{ ok: false }` to toast/pill. |
| Token-bucket priority-queue rate limiter | API / Backend (`py_modules/integrations/spotify/`) | — | All Spotify Web API calls funnel through `_spotify_api_request`; centralizing priority preemption here prevents 429s across all domains. |
| Input coalescing & `AbortController` | Browser / Client (`src/hooks/`, `src/core/`, `src/features/`) | — | Rapid D-pad/trigger bursts and tab switches originate in React UI; coalescing and aborting before RPC dispatch eliminates redundant IPC. |
| `TaskGroup` supervision & watchdogs | API / Backend (`main.py`, `py_modules/core/`) | OS / Process (`librespot`, `pactl`, `busctl`) | Plugin `_main`/`_unload` owns all background tasks and child processes; `TaskGroup` guarantees zero leaked tasks/zombies. |
| PipeWire sink-loss & hot-plug routing | API / Backend (`py_modules/features/dock.py`, `domains/audio/`) | Host Audio (PipeWire / `pactl`) | `pactl subscribe` runs as UID 1000 subprocess via `_build_deck_command`, enforcing `steamwebhelper`/`Chromium` deny-list. |
| Multi-device Spotify Connect handoff | API / Backend (`domains/playback/fsm.py`, `polling.py`) | Browser / Client (`QuickAccessMenu.tsx`, `NowPlayingTab.tsx`) | `PlaybackStateMachine` tracks `device_scope` (`local`/`remote`) and `device_name`; UI passively renders `"Playing on {device_name}"` and `"Switch to Deck"`. |

## Standard Stack

No new external npm or PyPI packages are required or recommended for Phase 33. All capabilities use the verified existing stack and pure Python stdlib / Web APIs.

### Core
| Library / Tool | Version | Purpose | Why Standard |
|----------------|---------|---------|--------------|
| Python stdlib (`asyncio`, `dataclasses`, `heapq`, `threading`, `urllib`) | 3.11–3.14 `[VERIFIED: py --version -> 3.14.0]` | `asyncio.TaskGroup`, priority queue, circuit breakers, atomic I/O | Hard pure-stdlib invariant for Decky Loader `LD_LIBRARY_PATH` compatibility `[VERIFIED: .planning/REQUIREMENTS.md:111]` |
| `pactl` / `pw-mon` / `busctl` | SteamOS 3.5+ system binaries | PipeWire sink monitoring (`pactl subscribe`) & suspend/resume (`busctl`) | Already used in `py_modules/features/dock.py:208` and `py_modules/domains/audio/device.py:122`; zero external ABI risk |
| `@decky/ui` & `@decky/api` | `4.11.1` / `1.1.3` `[VERIFIED: package.json:32,49]` | `toaster.toast`, `callable`, GamepadUI components | Official Decky Loader UI/RPC primitives |
| `valibot` | `1.5.0` `[VERIFIED: package.json:53]` | Runtime RPC response validation in `src/core/rpcClient.ts` | Generated from Python dataclasses via `scripts/codegen.py` |
| Web `AbortController` | Built-in CEF / Node | Cancelling in-flight frontend tab/search/lyrics requests | Native browser/Node API; zero bundle size overhead |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `pactl subscribe` (CLI subprocess) | `pulsectl` (`ctypes` wrapper around `libpulse.so.0`) | `pulsectl` adds an external dependency and `libpulse.so.0` ABI coupling across SteamOS 3.5–3.7+ updates; `pactl subscribe` is already proven in `dock.py` with `LD_LIBRARY_PATH` stripping and auto-restart watchdog. **Decision: use `pactl subscribe`.** |

**Installation:**
None — zero new packages added.

## Package Legitimacy Audit

> No external npm or PyPI packages are installed in Phase 33 (pure-stdlib Python invariant + existing `package.json` dependencies only).

## Architecture Patterns

### System Architecture Diagram

```text
[GamepadUI / React 19]
  │
  ├── Rapid D-pad/Triggers ──► Coalescer (150ms next/prev, 200-250ms seek/vol)
  ├── Dynamic Tab / Search ──► AbortController (abort previous on tab/input change)
  │                                  │
  │                                  ▼
  └── rpcClient.ts (Valibot) ◄──► Decky RPC Bridge ◄──► [Plugin._main / TaskSupervisor (TaskGroup)]
                                                               │
      ┌────────────────────────────────────────────────────────┼──────────────────────────┐
      ▼                                                        ▼                          ▼
[Priority Token-Bucket]                              [PipeWire / Audio]           [Watchdogs & Lifecycle]
  HIGH: play/pause/seek/vol/transfer                   pactl subscribe              _monitor_process (librespot)
  NORMAL: _poll_playback (paused on 429/breaker)       steamwebhelper/Chromium      SuspendResumeMonitor (busctl)
  LOW: LRCLIB, stats, cover prefetch                     DENY-LIST enforced           Storage quick_check + lockfiles
      │                                                auto_pause_on_sink_loss
      ▼
[Circuit Breakers: Spotify API | LRCLIB | Steam CDP]
  Closed ──(N failures / 429)──► Open (Retry-After + jitter) ──► Half-Open (1 probe)
```

### Pattern 1: Uniform `{ ok, data, error }` Envelope & 3-Domain Circuit Breakers (`RESIL-01`)
**What:** Every backend RPC method returns `{ "ok": bool, "data": Any | None, "error": { "code": str, "message": str, "retryable": bool } | None }` (or preserves top-level fields only if explicitly adapted during migration, with `scripts/codegen.py` regenerating `src/contracts/rpc.ts` and `src/contracts/validators.ts`).
**Current state in repo:** `py_modules/contracts/common.py:30-46` defines `RpcError(code, message, details)` (missing `retryable: bool`) and `RpcResult(ok, error: str | None)`. Meanwhile `py_modules/integrations/spotify/client.py:26-30` has a global `_BREAKER_FAILURES` / `_BREAKER_OPEN_UNTIL` only for HTTP 429 on Spotify Web API, and nothing for LRCLIB (`_http_lrclib_request`) or Steam CDP (`_cdp_evaluate`).
**Implementation guidance:**
- Update `RpcError` in `py_modules/contracts/common.py` to include `retryable: bool = False`.
- Create a reusable `CircuitBreaker` class (Closed -> Open -> Half-Open) with configurable `failure_threshold` (e.g., `3` for Spotify/LRCLIB, `3` for CDP), `base_cooldown_s`, `max_cooldown_s`, and **full/equal jitter** (`random.uniform(0.8, 1.2)` or decorrelated jitter) plus explicit `open_for(retry_after_s)` for HTTP `Retry-After`.
- Instantiate 3 named breakers: `spotify_api`, `lrclib`, `steam_cdp`.
- Wrap RPC handlers with a central `@rpc_safe` / `rpc_envelope` helper that catches unhandled exceptions, logs context (redacting tokens), maps `SpotifyRateLimitError` / `TimeoutError` / `OSError` to `retryable=True`, and never crashes the Decky event loop.
- On the frontend (`src/core/rpcClient.ts` + `PlaybackStatusPill.tsx`): when `PlaybackStateMachine` enters `reconnecting` / `offline` (e.g., open Spotify breaker or `Retry-After`), `PlaybackStatusPill` renders `"Reconnecting…"` (`#FFD54F`) without toast spam; `toaster.toast` fires **only** when an explicit user-initiated RPC returns `ok === false` (D-01).

### Pattern 2: Token-Bucket Priority-Queue Scheduler (`RESIL-02`)
**What:** Replace the flat `deque` sleep in `_pace_outgoing_request()` (`py_modules/integrations/spotify/client.py:78-94`) with a priority-aware token-bucket scheduler.
**How it works:**
- Priority tiers: `PRIORITY_USER = 0` (`play`, `pause`, `seek`, `next`, `previous`, `volume`, `transfer`), `PRIORITY_POLL = 1` (`me/player` state poll), `PRIORITY_BACKGROUND = 2` (`lyrics`, `stats`, `covers`, `discovery` prefetch).
- Maintain a token bucket (e.g., capacity `15` tokens, refill `2.5` tokens/sec = `25` req / `10s`, matching current `_RATE_WINDOW_MAX_REQUESTS = 25`).
- `PRIORITY_USER` requests can consume reserved burst tokens (e.g., last 3 tokens reserved exclusively for `PRIORITY_USER`) and wake ahead of queued `PRIORITY_POLL` / `PRIORITY_BACKGROUND` callers.
- When `is_rate_limit_breaker_open()` is `True` or `Retry-After` is active, `_poll_playback` and all `PRIORITY_BACKGROUND` tasks skip/pause completely until the breaker window expires (D-02), while `LibrespotEventServer` (`--onevent` Unix socket) continues pushing state updates at zero API cost.

### Pattern 3: Frontend `AbortController` & Input Coalescing (`RESIL-03`)
**What:** Prevent RPC storms and stale tab renders in React 19 / Steam CEF.
**Current state in repo:** `src/hooks/usePlaybackClock.ts:75` already has `debounceSeekMs` (default `300ms`, needs tuning to `200–250ms` per D-04). Volume sliders/buttons and `next`/`prev` buttons currently fire immediate RPCs, and dynamic tabs (`SearchTab`, `DiscoveryTab`, `LyricsTab`, Library sub-tabs) lack `AbortController` cancellation.
**Implementation guidance:**
- Create a small reusable utility in `src/core/coalesce.ts` (or `src/utils/coalesce.ts`):
  - `createTrailingCoalescer<T>(delayMs, fn)`: immediately updates optimistic UI state on every tap, resets timer, and invokes `fn(latestValue)` once after `delayMs` (`220ms` for seek/volume per D-04; `150ms` for `next`/`prev` tap accumulator per D-06, e.g., counting net `+N`/`-N` steps or firing final track skip).
  - `useAbortableEffect` / request-generation + `AbortController` helper: aborts previous `AbortController` on dependency change / tab switch / unmount. Note: Decky's `callable()` IPC does not natively accept `AbortSignal`, so wrap `invokeValidated` with `AbortSignal` racing/ignoring post-abort resolution so aborted responses never mutate React state (`if (signal.aborted) return;`) and `AbortError` resolves silently without flashing error banners (UI-SPEC `E3`).

### Pattern 4: `asyncio.TaskGroup` Supervision & Watchdogs (`RESIL-04`, `RESIL-05`)
**What:** Deterministic lifecycle management for all background tasks and child processes.
**Current state in repo:** `main.py` tracks `_cache_evict_task`, `_monitor_task`, `_api_poll_task`, `_sleep_timer_task`, plus sub-managers (`_event_server`, `_suspend_monitor`, `_voice_detector`, `_dock_switcher`, `_equalizer_manager`, `_power_governor`, `_mpris_bridge`, `_input_watcher`).
**Implementation guidance:**
- Introduce `TaskSupervisor` in `py_modules/core/supervisor.py`:
  - Uses `asyncio.TaskGroup()` (available in Python 3.11+, verified Python 3.14.0 in dev) or a managed `set[asyncio.Task]` wrapper around a root `TaskGroup` runner so individual non-fatal subsystem restarts don't tear down the entire plugin, while `supervisor.shutdown(timeout=5.0)` cancels all tracked tasks, awaits `gather(..., return_exceptions=True)`, and guarantees zero pending tasks on `_unload`.
  - Pair with process-group/PID tracking (`start_new_session=True` or `os.killpg` / `SIGTERM` -> `wait(timeout=3)` -> `SIGKILL`) for `librespot`, `pactl`, `busctl`, and `kwin_wayland` so `_unload` and `sleep`/`wake` transitions leave zero zombie processes.
- **Startup & periodic watchdogs (`RESIL-05`):**
  - Non-blocking startup: run stale lockfile cleanup (`LIBRESPOT_PID_FILE`, `SPOTIFY_CLIENT_PID_FILE`, `EQ_PID_FILE`, stale `.tmp` files) and config/SQLite integrity checks (`StorageService` `PRAGMA quick_check` + JSON fallback) without blocking `_main`.
  - Periodic watchdog (e.g., every `30s`–`60s`): verifies `librespot` health (existing `_monitor_process` with bounded exponential backoff + jitter), checks `DockAudioSwitcher` `pactl subscribe` / `SuspendResumeMonitor` `busctl` liveness, and restarts dead subscribers cleanly.

### Pattern 5: PipeWire Sink-Loss Auto-Pause, Audio Tuning & Connect Handoff (`AUDIO-01`–`AUDIO-03`, `PLAT-05`)
**What:** Deterministic audio routing and multi-device Spotify Connect behavior.
- **Sink-loss auto-pause (`PLAT-05`, D-07, D-08):**
  - Add `auto_pause_on_sink_loss: bool = True` to `AudioSettings` (`py_modules/contracts/settings.py:82-86`), run `pnpm codegen` to update `SETTINGS_META` and TypeScript contracts, and add the toggle to `SettingsTab`.
  - In `DockAudioSwitcher._monitor_loop` / `evaluate_now` (`py_modules/features/dock.py`): track previously known hardware sinks (`_last_sinks`) and active sink. When an active BT (`bluez_output.*`), USB (`alsa_output.usb-*`), or HDMI (`alsa_output.pci-*hdmi*`) sink disappears while `PlaybackStateMachine` is `"playing"`, and `auto_pause_on_sink_loss` is `True`, immediately call `control_playback("pause")` and emit `"audio_sink_event"` (`{ type: "disconnected", message: "Audio output disconnected — paused" }`).
  - When a new/reconnected sink appears, bind/select it cleanly in `"paused"` state and emit `"Audio output connected ({sink_name}) — press Play to resume"` without auto-resuming (D-08).
  - Strictly enforce `_SPOTIFY_SINK_ALLOWLIST` and `steamwebhelper` / `Chromium` deny-list in `resolve_spotify_sink_input_ids()` (`py_modules/domains/audio/engine.py:186-204`).
- **Audio tuning (`AUDIO-02`, D-12):**
  - Add `normalisation_gain_type: Literal["track", "album", "auto"] = "track"` to `AudioSettings` (`py_modules/contracts/settings.py`), replacing the hardcoded `"auto"` in `py_modules/domains/audio/lifecycle.py:331`.
  - Ensure `equalizer.py` (`libpipewire-module-filter-chain`) and `crossfade_seconds` are driven from `SettingsV2` without altering PipeWire quantum/buffer settings unless `bit_perfect_clock` + lossless is active.
- **Spotify Connect handoff (`AUDIO-03`, D-10, D-11):**
  - `StatusResponse` (`py_modules/contracts/playback.py:86`) should expose `device_name: str | None = None` (already tracked in `PlaybackStateMachine.snapshot()["device_name"]`!).
  - When `device_scope === "remote"`, QAM and `NowPlayingTab` display `"Playing on {device_name}"` pill and `"Switch to Deck"` button (calling `transfer_playback` to the local `librespot`/client device ID). Play/Pause/Seek continue controlling the active remote device (`device_id=""` or active remote `device_id`) without fighting to reclaim playback.

### Anti-Patterns to Avoid
- **Using `pulsectl` / C-extensions:** Violates the pure-stdlib Python invariant and risks `LD_LIBRARY_PATH` / `libpulse.so.0` breakage across SteamOS updates.
- **Swallowing `asyncio.CancelledError`:** In Python 3.11+ `TaskGroup`, catching `Exception` is fine, but catching `CancelledError` without re-raising breaks structured cancellation and hangs `_unload`.
- **Toast spam on background 429 / circuit-breaker:** Background polling failures must update `PlaybackStatusPill` (`Reconnecting…`), never `toaster.toast` (D-01).
- **Mutating `steamwebhelper` / `Chromium` sink inputs:** Never move or change volume on any sink input matching `steamwebhelper` or `Chromium`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| PipeWire event subscription | Custom `ctypes` `libpulse.so` bindings | `pactl subscribe` subprocess via `_build_deck_command` | Already proven in `py_modules/features/dock.py`, immune to C-ABI drift |
| TypeScript/Python contract sync | Manual duplicate interfaces | `py_modules/contracts/*.py` + `pnpm codegen` | Single source of truth generating JSON Schema, TS, Valibot, `SETTINGS_META` |
| Playback state reconciliation | Ad-hoc boolean flags in React | `PlaybackStateMachine` (`seq`, `boot_id`, `1.8s` intent window) | Prevents race conditions between `--onevent`, Web API poll, and coalesced seeks |
| SteamOS sleep/wake detection | Wall-clock polling only | `SuspendResumeMonitor` (`busctl --system monitor org.freedesktop.login1`) | Instant `PrepareForSleep=true/false` signals |

## Common Pitfalls

### Pitfall 1: `asyncio.TaskGroup` Cancels Siblings on Unhandled Child Exception
**What goes wrong:** Putting independent background loops (e.g., `_poll_api_loop`, `DockAudioSwitcher`, `LibrespotEventServer`) directly into a single raw `asyncio.TaskGroup` means one unhandled exception in an optional subsystem cancels every other task in the group.
**How to avoid:** Wrap each supervised task body in a restart/quarantine boundary (catching `Exception`, logging, applying bounded backoff, and re-raising `CancelledError`) inside `TaskSupervisor`, so only explicit shutdown or fatal errors cancel the group.

### Pitfall 2: Coalesced Seek Window vs `1.8s` Intent Protection
**What goes wrong:** If the user taps D-pad seek 5 times over 800ms, the optimistic clock updates immediately, and the trailing RPC fires `220ms` after the last tap. If `lastSeekTime` in `PlaybackClockController` was only set on the *first* tap, a stale poll response could overwrite the scrubber mid-burst.
**How to avoid:** Update `lastSeekTime = Date.now()` on **every** `scrubDelta`/`scrubTo` tap AND again when the trailing RPC resolves, keeping the `1800ms` suppression window (`DEFAULT_INTENT_PROTECTION_MS`) aligned with `PlaybackStateMachine.record_user_intent(..., ttl_s=1.8)`.

### Pitfall 3: `AbortController` Error Flashing in Dynamic Tabs
**What goes wrong:** When switching tabs or typing quickly in `SearchTab`, aborting the previous request throws `AbortError` (or rejects a promise) and triggers an error banner or `toaster.toast`.
**How to avoid:** Explicitly check `if (signal.aborted || err?.name === "AbortError") return;` before updating loading/error state or firing toasts (UI-SPEC `E3`).

### Pitfall 4: `codegen.py` Drift When Adding `SettingsV2` or `RpcError` Fields
**What goes wrong:** Editing `py_modules/contracts/settings.py` or `common.py` without running `pnpm codegen` causes `tests/unit/test_codegen_contracts.py` and `pnpm codegen:check` to fail.
**How to avoid:** Always run `pnpm codegen` and `pnpm codegen:check` after any contract edit.

## Code Examples

Verified patterns from existing codebase:

### PipeWire Deny-List Enforcement
```python
# Source: py_modules/domains/audio/engine.py:186-204
# Deny-list filter first: never match Steam UI (steamwebhelper / Chromium)
for sink_id, block in blocks:
    low = block.lower()
    if "steamwebhelper" in low:
        continue
    if any(
        ("application.name" in line or "application.process.binary" in line)
        and "chromium" in line
        for line in low.splitlines()
    ):
        continue
```

### Validated Frontend RPC Invocation
```typescript
// Source: src/core/rpcClient.ts:90-106
export async function invokeValidated<TArgs extends unknown[], TReturn>(
  method: string,
  schema: v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
  ...args: TArgs
): Promise<TReturn>
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Flat `deque` sleep pacer (`_pace_outgoing_request`) | Priority-aware token-bucket scheduler with `Retry-After` pause | Phase 33 | Prevents background lyrics/stats/poll calls from starving user playback controls |
| Ad-hoc `asyncio.create_task` fields in `main.py` | `TaskSupervisor` (`asyncio.TaskGroup`) + PID/process-group cleanup | Phase 33 | Zero leaked tasks or zombie `librespot`/`pactl` processes on `_unload` or `sleep`/`wake` |
| Unthrottled volume/next/prev RPCs & uncancelled tab fetches | Trailing coalescers (`150ms`/`200–250ms`) + `AbortController` | Phase 33 | Eliminates D-pad/trigger burst storms and stale tab overwrites |
| `--normalisation-gain-type auto`, dock-only undock pause | `--normalisation-gain-type track` default, `auto_pause_on_sink_loss` (`true` default) | Phase 33 | Consistent ReplayGain and immediate safe pause on BT/HDMI/USB sink drop |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Installed `bin/librespot` binary on target SteamOS supports `--normalisation-gain-type track` (standard `librespot` 0.4+/0.5+ CLI flag). | AUDIO-02 / Pattern 5 | Low — if an older `librespot` build rejects `track`, `librespot` fails to start; verify on live Steam Machine during `steam-machine-test` or fallback to `auto`. |
| A2 | `pactl` and `busctl` binaries are present on SteamOS 3.5–3.7+ target; `pw-mon` is optional. | Environment Availability | Low — already verified in `dock.py` and `device.py` with graceful fallback when absent on dev/CI hosts. |

## Open Questions (RESOLVED)

1. **RPC Envelope Migration Scope (`RESIL-01` vs existing `RPC_SPECS`) — RESOLVED**
   - What we know: `py_modules/contracts/common.py` defines `RpcResult(ok, error: str | None)` and `py_modules/contracts/rpc.py` defines 16 endpoint-specific result dataclasses (`StartEngineResult`, `SeekResult`, `DevicesResult`, etc.) validated by `src/core/rpcClient.ts` and `tests/unit/test_codegen_contracts.py`.
   - What's unclear: Whether `RESIL-01` should standardize all endpoints to `{ ok, data, error: { code, message, retryable } }` directly (updating `rpcClient.ts` and contract tests) or keep top-level compatibility fields alongside `{ ok, data, error }`.
   - **RESOLVED:** Extend `RpcError(code, message, retryable=False, details=None)` and add `RpcEnvelope` in `py_modules/contracts/common.py`, generate Valibot schemas via `scripts/codegen.py`, and wrap all public `main.py` RPC methods with `@rpc_safe` (`py_modules/core/circuit_breaker.py`) while preserving existing `RPC_SPECS` compatibility fields so neither existing callers nor `test_codegen_contracts.py` break.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Python (`py`) | Backend tests, `codegen.py` | ✓ | 3.14.0 `[VERIFIED: py --version]` | — |
| Node.js | Frontend build, `vitest`, `cdp:bundle` | ✓ | v25.1.0 `[VERIFIED: node --version]` | — |
| `pnpm` | Frontend scripts (`test`, `lint`, `typecheck`, `build`) | ✓ | 10.28.0 `[VERIFIED: pnpm --version]` | — |
| `vitest` | Frontend unit/integration tests | ✓ | 5.1.0 `[VERIFIED: pnpm test]` | — |
| `pactl` / `busctl` / `librespot` | Live PipeWire / suspend / Connect tests | ✗ (Windows dev host) | — | Mocked in unit tests; verified live on Steam Machine via `scripts/steam-machine-test.ps1` |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Python Framework | `unittest` (Python 3.14.0 stdlib) |
| Frontend Framework | `vitest` 5.1.0 (`pnpm test`) |
| Config file | `package.json` (`test`, `test:python`, `typecheck`, `lint`, `codegen:check`) |
| Quick run command | `py -m unittest tests/test_resilience.py` / `pnpm test -- src/core/rpcClient.test.ts` |
| Full suite command | `py -m unittest discover -s tests -p "test_*.py"` and `pnpm test` and `pnpm typecheck` and `pnpm lint` and `pnpm codegen:check` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| RESIL-01 | Uniform `{ ok, data, error: { code, message, retryable } }` envelope + Spotify/LRCLIB/CDP circuit breakers + jittered backoff | unit | `py -m unittest tests/unit/test_resilience_phase33.py` | ❌ Wave 0 |
| RESIL-02 | Token-bucket priority queue preempts background calls, pauses polling on `Retry-After` / open breaker | unit | `py -m unittest tests/unit/test_rate_limiter_scheduler.py` | ❌ Wave 0 |
| RESIL-03 | Frontend seek/volume/next-prev coalescing + `AbortController` cancellation on tab/input change | unit | `pnpm test -- src/core/coalesce.test.ts src/hooks/usePlaybackClock.test.ts` | ❌ Wave 0 (`coalesce.test.ts`) / ✅ (`usePlaybackClock.test.ts`) |
| RESIL-04 | `TaskSupervisor` (`TaskGroup`) deterministic `_unload` teardown & zero zombie processes on sleep/wake | unit | `py -m unittest tests/unit/test_task_supervisor.py` | ❌ Wave 0 |
| RESIL-05 | Non-blocking startup & periodic watchdogs recover corrupt config/cache, stale lockfiles, crashed `librespot` | unit | `py -m unittest tests/test_resilience.py tests/test_plugin_lifecycle.py` | ✅ (extend) |
| AUDIO-01 | `pactl subscribe` hot-plug + `steamwebhelper`/`Chromium` deny-list enforcement | unit | `py -m unittest tests/test_dock.py tests/test_device_and_engine.py` | ✅ (extend) |
| AUDIO-02 | ReplayGain `"track"` default, 10-band EQ & crossfade from `SettingsV2` without extra PipeWire latency | unit | `py -m unittest tests/test_equalizer.py tests/test_crossfade.py` | ✅ (extend) |
| AUDIO-03 | Passive external Connect handoff (`Playing on {device_name}`, remote control mode, `Switch to Deck`) | unit + UI | `py -m unittest tests/test_connect_hub.py` & `pnpm test -- src/components/common/PlaybackStatusPill.test.tsx` | ✅ (extend) |
| PLAT-05 | Sink disconnect auto-pause (`auto_pause_on_sink_loss` default `true`) + paused reconnect notice | unit | `py -m unittest tests/test_dock.py tests/unit/test_settings_v2_migration.py` | ✅ (extend) |

### Sampling Rate
- **Per task commit:** Relevant Python `unittest` file(s) + `pnpm test -- <file>` + `pnpm typecheck`
- **Per wave merge:** Full `py -m unittest discover -s tests -p "test_*.py"`, `pnpm test`, `pnpm lint`, `pnpm codegen:check`
- **Phase gate:** Full suite green + Steam Machine live verification (`scripts/steam-machine-test.ps1 -Build` + `scripts/steam-cdp-verify.mjs`) before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `tests/unit/test_resilience_phase33.py` — covers `RESIL-01` (uniform envelope + 3-domain circuit breakers)
- [ ] `tests/unit/test_rate_limiter_scheduler.py` — covers `RESIL-02` (priority preemption + `Retry-After` polling pause)
- [ ] `tests/unit/test_task_supervisor.py` — covers `RESIL-04` (`TaskGroup` teardown + subprocess cleanup)
- [ ] `src/core/coalesce.test.ts` — covers `RESIL-03` (trailing coalescer + `AbortController` silent abort)

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | OAuth/PKCE handled in Phase 34 (`SEC-01`) |
| V3 Session Management | no | Token storage handled in Phase 32/34 |
| V4 Access Control | yes | Subprocesses run as UID 1000 (`deck`) via `_build_deck_command`; `LD_LIBRARY_PATH` stripped |
| V5 Input Validation | yes | Valibot schemas (`src/contracts/validators.ts`), `_is_valid_sink_name`, `_set_pactl_sink_input` regex guard |
| V6 Cryptography | no | No new cryptographic primitives |

### Known Threat Patterns for Python + PipeWire + Steam CEF

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Command injection via PipeWire sink names | Tampering | Validate sink names against strict allowlist regex `[A-Za-z0-9._:@/+=-]+` (`engine.py:244`), never `shell=True` |
| Token/secret leakage in error envelopes or logs | Information Disclosure | Redact `access_token`, `refresh_token`, `Authorization` headers in `RpcError.message` and `decky.logger` |
| Unhandled exception crashing Decky RPC loop | Denial of Service | Central `@rpc_safe` envelope wrapper + `TaskSupervisor` per-task quarantine |

## Sources

### Primary (HIGH confidence)
- `py_modules/contracts/common.py`, `py_modules/contracts/rpc.py`, `py_modules/contracts/settings.py`, `py_modules/contracts/playback.py` — verified existing contracts and `SettingsV2` fields
- `py_modules/core/resilience.py`, `py_modules/core/process.py`, `py_modules/core/settings_rpc.py`, `py_modules/core/subsystems.py` — verified existing `--onevent`, subprocess, and subsystem lifecycle
- `py_modules/domains/playback/fsm.py`, `polling.py`, `controls.py`, `volume.py` — verified `PlaybackStateMachine` and polling/control flows
- `py_modules/domains/audio/lifecycle.py`, `engine.py`, `device.py` — verified `librespot` flags, `steamwebhelper`/`Chromium` deny-list, and `SuspendResumeMonitor`
- `py_modules/features/dock.py`, `equalizer.py` — verified `DockAudioSwitcher` (`pactl subscribe`) and 10-band EQ (`libpipewire-module-filter-chain`)
- `py_modules/integrations/spotify/client.py`, `py_modules/integrations/cdp/client.py` — verified existing 429 breaker, LRCLIB client, and CDP evaluation
- `src/core/rpcClient.ts`, `src/hooks/usePlaybackStatus.ts`, `src/hooks/usePlaybackClock.ts`, `src/components/common/PlaybackStatusPill.tsx` — verified frontend RPC validation, clock, and status pill
- `.planning/phases/33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening/33-CONTEXT.md`, `33-UI-SPEC.md`, `.planning/REQUIREMENTS.md` — locked user decisions and UI/requirement contracts

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — verified directly in `package.json`, `py --version`, and pure-stdlib codebase
- Architecture: HIGH — all integration points, line ranges, and contracts inspected directly
- Pitfalls: HIGH — grounded in Python 3.14 `TaskGroup`, `PlaybackClockController` `1800ms` window, and `steamwebhelper` PipeWire isolation

**Research date:** 2026-12-03
**Valid until:** 2027-01-02 (30 days; stable internal architecture)
