# Phase 33: Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening - Pattern Map

**Mapped:** 2026-12-03
**Files analyzed:** 22 (7 new, 15 modified groups)
**Analogs found:** 22 / 22

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `py_modules/core/supervisor.py` | service | event-driven | `main.py` & `py_modules/core/subsystems.py` | exact |
| `py_modules/core/circuit_breaker.py` | utility | transform | `py_modules/integrations/spotify/client.py` & `py_modules/contracts/common.py` | exact |
| `src/core/coalesce.ts` | utility | event-driven | `src/hooks/usePlaybackClock.ts` & `src/core/rpcClient.ts` | exact |
| `tests/unit/test_resilience_phase33.py` | test | unit | `tests/unit/test_feature_registry.py` | exact |
| `tests/unit/test_rate_limiter_scheduler.py` | test | unit | `tests/unit/test_feature_registry.py` | exact |
| `tests/unit/test_task_supervisor.py` | test | unit | `tests/unit/test_feature_registry.py` | exact |
| `src/core/coalesce.test.ts` | test | unit | `src/hooks/usePlaybackClock.test.ts` | exact |
| `py_modules/contracts/common.py` | model | transform | `py_modules/contracts/common.py` | exact |
| `py_modules/contracts/settings.py` | model | CRUD | `py_modules/contracts/settings.py` | exact |
| `py_modules/contracts/playback.py` | model | request-response | `py_modules/contracts/playback.py` | exact |
| `py_modules/integrations/spotify/client.py` | service | request-response | `py_modules/integrations/spotify/client.py` | exact |
| `py_modules/integrations/cdp/client.py` | service | request-response | `py_modules/integrations/cdp/client.py` | exact |
| `main.py` | controller | event-driven | `main.py` | exact |
| `py_modules/domains/playback/polling.py` | service | event-driven | `py_modules/domains/playback/polling.py` | exact |
| `py_modules/features/dock.py` | service | event-driven | `py_modules/features/dock.py` | exact |
| `py_modules/domains/audio/engine.py` | utility | subprocess | `py_modules/domains/audio/engine.py` | exact |
| `py_modules/domains/audio/lifecycle.py` | service | process-lifecycle | `py_modules/domains/audio/lifecycle.py` | exact |
| `src/core/rpcClient.ts` | service | request-response | `src/core/rpcClient.ts` | exact |
| `src/hooks/usePlaybackClock.ts` | hook | event-driven | `src/hooks/usePlaybackClock.ts` | exact |
| `src/components/common/PlaybackStatusPill.tsx` | component | state-display | `src/components/common/PlaybackStatusPill.tsx` | exact |
| `src/app/qam/QuickAccessMenu.tsx` | component | event-driven | `src/app/qam/QuickAccessMenu.tsx` | exact |
| `src/features/library/SearchTab.tsx` (et al. dynamic tabs) | component | request-response | `src/features/library/SearchTab.tsx` | exact |

## Pattern Assignments

### `py_modules/core/supervisor.py` (service, event-driven)

**Analog:** `main.py` (lines 270-411) & `py_modules/core/subsystems.py` (lines 1-115) & `py_modules/core/process.py` (lines 47-76)

**Imports pattern** (`py_modules/core/process.py` lines 1-16):
```python
import asyncio
import os
import re
import sys

from py_modules.core.decky_shim import (
    DBUS_SESSION_BUS_ADDRESS,
    DECK_HOME,
    DECK_USER,
    PULSE_SERVER,
    XDG_RUNTIME_DIR,
    _VALID_USERNAME_RE,
    strip_ld_library_path,
)
```

**Core supervision & teardown pattern** (`main.py` lines 290-294, 378-411):
```python
        if getattr(self, "_cache_evict_task", None) is None or self._cache_evict_task.done():
            self._cache_evict_task = asyncio.create_task(self._periodic_cache_eviction())
...
    async def _unload(self):
        decky.logger.info("Deckify unloading")
        if getattr(self, "_cache_evict_task", None) and not self._cache_evict_task.done():
            self._cache_evict_task.cancel()
            self._cache_evict_task = None
```
Replace ad-hoc `asyncio.create_task` fields with `TaskSupervisor` using `asyncio.TaskGroup()` (Python 3.11+) with per-task quarantine (catching `Exception`, logging, applying bounded backoff, and always re-raising `asyncio.CancelledError`), plus `shutdown(timeout=5.0)` and process-group/PID cleanup for `librespot`, `pactl`, `busctl`, and `kwin_wayland`.

---

### `py_modules/core/circuit_breaker.py` (utility, transform)

**Analog:** `py_modules/integrations/spotify/client.py` (lines 18-48) & `py_modules/contracts/common.py` (lines 30-46)

**Core circuit breaker state pattern** (`py_modules/integrations/spotify/client.py` lines 18-31, 44-48):
```python
class SpotifyRateLimitError(RuntimeError):
    """Raised when Spotify API returns HTTP 429 or the rate-limit circuit breaker is open."""

    def __init__(self, message: str, retry_after: float = 5.0):
        super().__init__(message)
        self.retry_after = float(retry_after)


_BREAKER_LOCK = threading.Lock()
_BREAKER_FAILURES: int = 0
_BREAKER_OPEN_UNTIL: float = 0.0
_BREAKER_BASE_SECONDS: float = 5.0
_BREAKER_MAX_SECONDS: float = 60.0


def is_rate_limit_breaker_open() -> bool:
    """Return True if the global HTTP 429 circuit breaker is currently open."""
    with _BREAKER_LOCK:
        return time.monotonic() < _BREAKER_OPEN_UNTIL
```
Generalize into a reusable 3-state `CircuitBreaker` (`closed`, `open`, `half_open`) with `failure_threshold`, `base_cooldown_s`, `max_cooldown_s`, jitter (`random.uniform(0.8, 1.2)`), and `open_for(retry_after_s)`, plus `@rpc_safe` / `rpc_envelope` wrapping RPC handlers into `{ "ok": bool, "data": Any | None, "error": { "code": str, "message": str, "retryable": bool } | None }` while redacting tokens (`access_token`, `refresh_token`, `Authorization`).

---

### `src/core/coalesce.ts` (utility, event-driven)

**Analog:** `src/hooks/usePlaybackClock.ts` (lines 46-80) & `src/core/rpcClient.ts` (lines 90-106)

**Timer & controller cleanup pattern** (`src/hooks/usePlaybackClock.ts` lines 59-79):
```typescript
  private isScrubbing = false;
  private scrubPosition = 0;
  private lastSeekTime = 0;
  private seekTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private listeners: Set<() => void> = new Set();
```
Implement `createTrailingCoalescer<T>(delayMs, fn)` (220ms for seek/volume per D-04, 150ms for `next`/`prev` tap accumulator per D-06) and `AbortController` / `AbortSignal` guard helpers that silently ignore `AbortError` (`if (signal.aborted || err?.name === "AbortError") return;`).

---

### `py_modules/contracts/common.py` (model, transform)

**Analog:** `py_modules/contracts/common.py` (lines 30-46)

**Contract pattern** (lines 30-46):
```python
@contract(passthrough=False)
@dataclass
class RpcError:
    """Structured RPC error payload."""

    code: str
    message: str
    details: dict[str, Any] | None = None


@contract(passthrough=False)
@dataclass
class RpcResult:
    """Standardized RPC acknowledgment response."""

    ok: bool
    error: str | None = None
```
Extend `RpcError` with `retryable: bool = False` and add `RpcEnvelope` (`ok: bool`, `data: Any | None = None`, `error: RpcError | None = None`). Re-run `pnpm codegen` and `pnpm codegen:check`.

---

### `py_modules/contracts/settings.py` (model, CRUD)

**Analog:** `py_modules/contracts/settings.py` (lines 20-44, 82-87)

**FieldMeta & AudioSettings pattern** (lines 38-44, 82-87):
```python
    bit_perfect_clock: bool = True
    normalisation: bool = True
    normalisation_pregain: Annotated[
        float,
        FieldMeta(min=-10.0, max=10.0, step=0.5, description="Volume normalisation pregain (dB)"),
    ] = 0.0
...
    dock_auto_switch_enabled: bool = False
    dock_target_sink: str = "auto"
    dock_respect_bluetooth: bool = True
    dock_pause_on_undock: bool = False
    dock_toast_enabled: bool = True
```
Add `auto_pause_on_sink_loss: bool = True` (D-07) and `normalisation_gain_type: Annotated[Literal["track", "album", "auto"], FieldMeta(options=("track", "album", "auto"), ...)] = "track"` (D-12). Re-run `pnpm codegen`.

---

### `py_modules/contracts/playback.py` (model, request-response)

**Analog:** `py_modules/contracts/playback.py` (lines 84-120)

**StatusResponse pattern** (lines 84-109):
```python
@contract(passthrough=False)
@dataclass
class StatusResponse:
    """Strict full status payload returned by get_status."""

    state: FsmState
    seq: int
    device_scope: DeviceScope
    authenticated: bool
    librespot_running: bool
    play_state: str | None
    track: TrackMeta | None
    position_ms: int
    is_playing: bool
    volume: int | None
...
    active_device: SpotifyDevice | None = None
```
Add `device_name: str | None = None` so QAM / `NowPlayingTab` can passively display `"Playing on {device_name}"` when `device_scope == "remote"` (D-10).

---

### `py_modules/integrations/spotify/client.py` (service, request-response)

**Analog:** `py_modules/integrations/spotify/client.py` (lines 37-42, 78-95)

**Existing pacer pattern** (lines 37-42, 78-94):
```python
_RATE_LOCK = threading.Lock()
_RATE_WINDOW: deque[float] = deque()
_RATE_WINDOW_SECONDS: float = 10.0
_RATE_WINDOW_MAX_REQUESTS: int = 25
_RATE_PACE_MAX_SLEEP_S: float = 0.5
...
def _pace_outgoing_request() -> None:
    """Sliding-window pacer: cap burst rate to 25 requests per 10s with bounded sleep."""
    wait_s = 0.0
    with _RATE_LOCK:
        now = time.monotonic()
        while _RATE_WINDOW and (now - _RATE_WINDOW[0]) >= _RATE_WINDOW_SECONDS:
            _RATE_WINDOW.popleft()
        if len(_RATE_WINDOW) >= _RATE_WINDOW_MAX_REQUESTS:
            oldest = _RATE_WINDOW[0]
            wait_s = min(_RATE_PACE_MAX_SLEEP_S, max(0.0, _RATE_WINDOW_SECONDS - (now - oldest)))
    if wait_s > 0.0:
        time.sleep(wait_s)
```
Replace with a priority-aware token-bucket scheduler (`PRIORITY_USER = 0`, `PRIORITY_POLL = 1`, `PRIORITY_BACKGROUND = 2`, reserved burst tokens for `PRIORITY_USER`) and integrate `spotify_api` + `lrclib` `CircuitBreaker` instances (honoring `Retry-After`).

---

### `py_modules/features/dock.py` (service, event-driven)

**Analog:** `py_modules/features/dock.py` (lines 184-237)

**`pactl subscribe` & debounce pattern** (lines 200-237):
```python
    async def _monitor_loop(self) -> None:
        """Supervise `pactl subscribe` for sink/server hotplug events."""
        if not shutil.which("pactl"):
            decky.logger.debug("pactl not found on host; dock audio monitor inactive")
            return

        while self._running:
            try:
                cmd, env = _build_deck_command(["pactl", "subscribe"])
                env.pop("LD_LIBRARY_PATH", None)
                self._proc = await asyncio.create_subprocess_exec(
                    *cmd,
                    env=env,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )
```
Extend `evaluate_now` / `_monitor_loop` to detect active BT/USB/HDMI sink loss, auto-pause when `auto_pause_on_sink_loss` is `True` (D-07), emit `"audio_sink_event"` (`"Audio output disconnected — paused"`), and bind reconnected sinks in paused state without auto-resuming (D-08).

---

### `py_modules/domains/audio/engine.py` (utility, subprocess)

**Analog:** `py_modules/domains/audio/engine.py` (lines 186-231, 234-257)

**Deny-list & `pactl` validation pattern** (lines 186-204, 241-246):
```python
    # Deny-list filter first: never match Steam UI (steamwebhelper / Chromium)
    filtered_blocks: list[tuple[str, str, str]] = []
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
```python
    if not isinstance(target_sink, str) or not target_sink.strip() or target_sink.strip().startswith("-"):
        return False
    target = target_sink.strip()
    if not re.fullmatch(r"[A-Za-z0-9._:@/+=-]+", target):
        return False
```

---

### `py_modules/domains/audio/lifecycle.py` (service, process-lifecycle)

**Analog:** `py_modules/domains/audio/lifecycle.py` (lines 315-357)

**`librespot` launch & `LD_LIBRARY_PATH` stripping pattern** (lines 327-349):
```python
    if settings.get("normalisation", True):
        cmd.extend([
            "--enable-volume-normalisation",
            "--normalisation-method", "dynamic",
            "--normalisation-gain-type", "auto",
            "--normalisation-pregain", str(float(settings.get("normalisation_pregain", 0.0))),
        ])
...
    env = os.environ.copy()
    env.pop("LD_LIBRARY_PATH", None)
    env["PULSE_SERVER"] = PULSE_SERVER
    env["DECKIFY_EVENT_SOCK"] = ONEVENT_SOCK_FILE
```
Replace hardcoded `"auto"` with `settings.get("normalisation_gain_type", "track")` (validated against `("track", "album", "auto")`) and pass `start_new_session=True` / process-group cleanup for zero zombie `librespot` processes.

---

### `py_modules/domains/playback/polling.py` (service, event-driven)

**Analog:** `py_modules/domains/playback/polling.py` (lines 393-421)

**FSM & Connect device scope pattern** (lines 393-418):
```python
    new_state = "playing" if is_playing else "paused"
    device = data.get("device") or {}
    fsm = get_playback_fsm(self)
    fsm_snap = None
    if fsm is not None:
        audio_backend = (getattr(self, "_settings", None) or {}).get("audio_backend", "librespot")
        is_local = (
            resilience.is_device_dict_local(self, device)
            if device.get("id")
            else resilience.is_local_device_active(self)
        )
        fsm_snap = fsm.apply_event(
            source=fsm_source,
            state=new_state,
            track=getattr(self, "_track_meta", None),
            position_ms=int(progress_ms or 0),
            duration_ms=int(duration_ms or 0),
            device_name=device.get("name"),
            is_local_device=is_local,
            audio_backend=audio_backend,
        )
```
Skip background polling completely when `is_rate_limit_breaker_open()` is `True` or `Retry-After` is active (D-02), and surface `device_name` from `fsm.snapshot()` into `StatusResponse`.

---

### `src/core/rpcClient.ts` (service, request-response)

**Analog:** `src/core/rpcClient.ts` (lines 90-106)

**Validated RPC invocation pattern** (lines 90-106):
```typescript
export async function invokeValidated<TArgs extends unknown[], TReturn>(
  method: string,
  schema: v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
  ...args: TArgs
): Promise<TReturn> {
  const fn = callable<TArgs, unknown>(method);
  const raw = await fn(...args);
  const parsed = v.safeParse(schema, raw);
  if (parsed.success) {
    return parsed.output;
  }
  if (isStrictValidationEnv()) {
    throw new RpcValidationError(method, parsed.issues);
  }
  console.warn(`[Deckify RPC] Validation warning for ${method}:`, parsed.issues);
  return raw as TReturn;
}
```
Add optional `AbortSignal` support (ignore post-abort resolution / throw `AbortError`) and handle `{ ok, data, error: { code, message, retryable } }` envelopes cleanly.

---

### `src/components/common/PlaybackStatusPill.tsx` (component, state-display)

**Analog:** `src/components/common/PlaybackStatusPill.tsx` (lines 14-64)

**Degraded-state pill & GamepadUI `Focusable` pattern** (lines 14-36, 59-64):
```typescript
const DEGRADED_STATE_META: Record<
  "reconnecting" | "offline" | "error",
  { label: string; color: string; bg: string; border: string }
> = {
  reconnecting: {
    label: "Reconnecting\u2026",
    color: "#FFD54F",
    bg: "rgba(255, 193, 7, 0.14)",
    border: "rgba(255, 193, 7, 0.35)",
  },
  ...
};
...
  return (
    <Focusable
      flow-children="horizontal"
      data-testid="playback-status-pill"
      data-fsm-state={state}
```
Render `"Reconnecting…"` when Spotify API breaker / 429 backoff is active (D-01) and support `"Playing on {device_name}"` when `device_scope === "remote"` (D-10).

---

### `src/features/library/SearchTab.tsx` (et al. dynamic tabs) (component, request-response)

**Analog:** `src/features/library/SearchTab.tsx` (lines 1-65)

**Tab RPC pattern** (`SearchTab.tsx` lines 41-57):
```typescript
const backendSearchSpotify = callable<
  [string, string, number, number?],
  {
    ok: boolean;
    tracks?: TrackItem[];
    ...
    error?: string;
  }
>("search_spotify");
```
Wire `AbortController` per effect/query in `SearchTab.tsx`, `DiscoveryTab.tsx`, `LyricsTab.tsx`, and Library sub-tabs: abort previous controller on input/tab change or unmount, and suppress error banners on `AbortError`.

---

### Test Files (`tests/unit/test_*.py` & `src/core/coalesce.test.ts`)

**Backend test analog:** `tests/unit/test_feature_registry.py` (lines 1-40)
- Uses `unittest.IsolatedAsyncioTestCase` with `patch.dict("sys.modules", {"decky": SimpleNamespace(...)})` before importing `py_modules.*`.

**Frontend test analog:** `src/hooks/usePlaybackClock.test.ts` (lines 1-23)
- Uses `vitest` (`describe`, `it`, `expect`, `vi`) with `vi.useFakeTimers()` / `vi.useRealTimers()` in `beforeEach`/`afterEach`.

## Shared Patterns

### Uniform Error Handling & Secret Redaction
**Source:** `py_modules/contracts/common.py` & `main.py` (lines 299-304)
**Apply to:** All backend RPC handlers and `py_modules/core/circuit_breaker.py`
- Wrap external I/O in `try/except`, return `{ "ok": False, "data": None, "error": { "code": ..., "message": ..., "retryable": ... } }`, and strip `access_token`, `refresh_token`, `Authorization` before logging or returning error messages.

### `LD_LIBRARY_PATH` Stripping & UID 1000 Subprocess Execution
**Source:** `py_modules/core/process.py` (lines 47-76)
**Apply to:** `py_modules/core/supervisor.py`, `py_modules/features/dock.py`, `py_modules/domains/audio/lifecycle.py`, `py_modules/domains/audio/engine.py`
- Always build subprocesses via `_build_deck_command` and strip `LD_LIBRARY_PATH` before spawning `librespot`, `pactl`, or `busctl`.

### PipeWire `steamwebhelper` / `Chromium` Deny-List
**Source:** `py_modules/domains/audio/engine.py` (lines 186-204)
**Apply to:** All PipeWire/PulseAudio sink-input inspection in `engine.py` and `dock.py`
- Never mute, move, or alter sink inputs matching `steamwebhelper` or `Chromium`.

### GamepadUI Spatial Navigation & Toast Discipline
**Source:** `src/components/common/PlaybackStatusPill.tsx` (lines 60-61) & `33-CONTEXT.md` (D-01)
**Apply to:** `PlaybackStatusPill.tsx`, `QuickAccessMenu.tsx`, `NowPlayingTab.tsx`, `SettingsTab.tsx`
- Horizontal button groups MUST use `flow-children="horizontal"`.
- Background 429/circuit-breaker states update `PlaybackStatusPill` only; `toaster.toast` fires ONLY on explicit user-initiated `{ ok: false }` failures or sink disconnect/reconnect notices.

## No Analog Found

All 22 files/groups have direct existing analogs in the codebase.

## Metadata

**Analog search scope:** `py_modules/`, `main.py`, `src/core/`, `src/hooks/`, `src/components/`, `src/app/`, `src/features/`, `tests/unit/`
**Files scanned:** 16+ source and test files (all verified git-tracked via `git ls-files`)
**Pattern extraction date:** 2026-12-03
