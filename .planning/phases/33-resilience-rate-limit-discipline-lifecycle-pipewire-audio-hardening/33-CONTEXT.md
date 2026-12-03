# Phase 33: Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening - Context

**Gathered:** 2026-12-03
**Status:** Ready for planning

<domain>
## Phase Boundary

Wrap all external I/O, daemon lifecycles, and PipeWire/Connect audio routing in uniform `{ ok, data, error }` envelopes, token-bucket priority-queue rate limiting, `asyncio.TaskGroup` supervision, frontend `AbortController` + input coalescing, and deterministic audio guardrails (`RESIL-01`–`RESIL-05`, `AUDIO-01`–`AUDIO-03`, `PLAT-05`).

</domain>

<decisions>
## Implementation Decisions

### Circuit Breaker & Rate-Limit Feedback (RESIL-01, RESIL-02)
- **D-01:** Surface background circuit breaker / HTTP 429 states non-intrusively via `PlaybackStatusPill` (`"Reconnecting…"` / retryable status), and show a Decky toast ONLY when an explicit user-initiated action fails (`{ ok: false }`).
- **D-02:** When a `Retry-After` header is active or the Spotify Web API circuit breaker is open, pause all background polling completely until the backoff window expires; keep `librespot --onevent` push updates active as the zero-cost signal path.
- **D-03:** Token-bucket priority-queue scheduler must strictly preempt background work: user-initiated playback actions (`play`, `pause`, `seek`, `next`, `prev`, `volume`) get highest priority and preempt/defer low-priority background calls (`lyrics`, `stats`, `cover` fetches).

### Input Coalescing & AbortController (RESIL-03)
- **D-04:** Rapid D-pad/trigger bursts for seeking and volume stepping use immediate optimistic UI stepping paired with a trailing coalesced RPC (~200–250ms after the last tap, only the final target value is sent).
- **D-05:** Cancel in-flight frontend requests via `AbortController` across all dynamic views (Search queries, Discovery, Lyrics, Library sub-tabs) whenever the user switches tabs or updates input.
- **D-06:** Coalesce rapid `next`/`previous` track taps within a short window (~150ms) so quick double/triple taps advance cleanly without firing a storm of sequential RPC calls.

### Audio Sink Loss & Hot-Plug Behavior (AUDIO-01, PLAT-05)
- **D-07:** When the active Bluetooth/HDMI/USB audio sink disconnects mid-track, auto-pause immediately and show a clear UX notification (`"Audio output disconnected — paused"`), governed by a configurable `SettingsV2` boolean option (default `true`, so users can opt out if desired). — **Reversibility:** costly — adds a `SettingsV2` field (`py_modules/contracts/settings.py` + `codegen.py`) and frontend toggle.
- **D-08:** When a disconnected or new audio sink (Dock/HDMI/BT/USB) connects/reconnects, bind/select the sink cleanly in paused state and wait for explicit user Play rather than auto-resuming unexpectedly.
- **D-09:** PipeWire sink and hot-plug monitoring uses an event-driven subscriber (`pactl subscribe` / `pw-mon`) with a watchdog restart on failure, strictly enforcing the `steamwebhelper` and `Chromium` deny-list so Steam UI click sounds are never muted or altered.

### Multi-Device Spotify Connect Handoff & Audio Tuning (AUDIO-02, AUDIO-03)
- **D-10:** When an external Spotify Connect device (phone, desktop, smart speaker) takes over playback, Deckify follows passively (`"Playing on [Device]"`) without fighting to reclaim playback, and exposes an explicit `"Switch to Deck"` action in QAM / NowPlaying.
- **D-11:** Play/Pause/Seek controls in Deckify continue controlling the active external Connect device (remote control mode); local `librespot`/device takeover happens only on explicit `"Switch to Deck"` or Devices-tab selection.
- **D-12:** Audio tuning defaults (`AUDIO-02`): enable ReplayGain normalization by default (`"track"`), drive 10-band EQ (`equalizer.py`) and crossfade from `SettingsV2` without adding PipeWire latency, and tune `librespot` flags for SteamOS battery/fidelity balance.

### Agent's Discretion
- Exact `TaskGroup` supervision layout, jitter bounds, circuit breaker failure/half-open thresholds, and watchdog intervals (`RESIL-04`, `RESIL-05`).
- Exact `pulsectl` ABI vs `pactl subscribe` / `pw-mon` implementation choice based on SteamOS 3.5+ runtime compatibility.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Architecture
- `.planning/PROJECT.md` — Steam CEF CSP, GamepadUI navigation, SteamOS UID 1000 constraints
- `.planning/REQUIREMENTS.md` — `RESIL-01`–`RESIL-05`, `AUDIO-01`–`AUDIO-03`, `PLAT-05`
- `.planning/ROADMAP.md` — Phase 33 goal and success criteria
- `GEMINI.md` — PipeWire `steamwebhelper`/`Chromium` UI stream isolation, `LD_LIBRARY_PATH` stripping

### Existing Contracts & Resilience Modules
- `py_modules/contracts/rpc.py` — `RpcError`, `RpcResult`, `StatusResponse` SSOT
- `py_modules/domains/playback/fsm.py` — `PlaybackStateMachine` (`seq`, `boot_id`, 1.8s intent window)
- `py_modules/core/resilience.py` — `LibrespotEventServer`, `SessionBookmarkManager`, wake recovery
- `py_modules/core/process.py` — subprocess/process supervision helpers

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/core/resilience.py`: `LibrespotEventServer` (`--onevent` Unix socket listener + debounced enrichment) and `SessionBookmarkManager` (sleep/wake recovery).
- `py_modules/contracts/rpc.py` & `src/core/rpcClient.ts`: Uniform `{ ok, data, error }` contract types and Valibot validation already established in Phase 32.
- `src/components/common/PlaybackStatusPill.tsx`: Non-blocking degraded-state pill (`reconnecting`, `offline`, `error`) ready for Phase 33 circuit breaker / 429 states.

### Established Patterns
- All backend RPCs must never crash the Decky event loop and must return structured `{ ok, data, error }` envelopes.
- `os.environ.pop("LD_LIBRARY_PATH", None)` before launching `librespot` / `pactl` / system binaries.
- PipeWire/PulseAudio sink-input inspection must explicitly ignore `steamwebhelper` and `Chromium`.

### Integration Points
- `py_modules/domains/playback/polling.py`, `controls.py`, `volume.py`
- `py_modules/integrations/spotify/`, `py_modules/integrations/mpris/`
- `py_modules/equalizer.py`, `py_modules/dock.py`, `py_modules/device.py`, `py_modules/engine.py`
- `src/hooks/usePlaybackStatus.ts`, `src/hooks/usePlaybackClock.ts`, `src/app/qam/QuickAccessMenu.tsx`

</code_context>

<specifics>
## Specific Ideas

- Auto-pause on sink loss (`PLAT-05`) should default to enabled (`true`) with toast/status feedback, but remain configurable as a user setting in `SettingsV2` so users can disable it if desired.

</specifics>

<deferred>
## Deferred Ideas

### Reviewed Todos (not folded)
- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — general Decky Loader compatibility investigation, kept outside Phase 33 scope.
- `Monolith decomposition and dead-code inventory` — already addressed in Phase 31.

</deferred>

---

*Phase: 33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening*
*Context gathered: 2026-12-03*
