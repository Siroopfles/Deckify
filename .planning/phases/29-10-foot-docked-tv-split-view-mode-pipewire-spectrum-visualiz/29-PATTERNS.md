# Phase 29: 10-Foot Docked TV Split-View Mode & PipeWire Spectrum Visualizer - Pattern Map

**Mapped:** 2026-12-01
**Files analyzed:** 11
**Analogs found:** 11 / 11

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `py_modules/spectrum.py` | service | streaming / event-driven | `py_modules/eco.py` & `py_modules/input_watch.py` | exact |
| `py_modules/dock.py` | service | event-driven | `py_modules/dock.py` & `py_modules/rpc_playback.py` | exact |
| `py_modules/common.py` | config | file-I/O | `py_modules/common.py` | exact |
| `main.py` | controller | request-response / event-driven | `main.py` | exact |
| `src/types.ts` | config | request-response | `src/types.ts` | exact |
| `src/components/TvSplitView.tsx` | component | event-driven / request-response | `src/components/tabs/LyricsTab.tsx` & `src/components/common/JamQrModal.tsx` | exact |
| `src/components/DeckifyExpandedModal.tsx` | component | event-driven / request-response | `src/components/DeckifyExpandedModal.tsx` | exact |
| `src/components/tabs/NowPlayingTab.tsx` | component | request-response | `src/components/tabs/NowPlayingTab.tsx` | exact |
| `src/components/tabs/SettingsTab.tsx` | component | CRUD | `src/components/tabs/SettingsTab.tsx` (`EcoModeSettingsCard`) | exact |
| `tests/test_spectrum.py` | test | unit | `tests/test_eco.py` | exact |
| `src/components/TvSplitView.test.tsx` | test | unit | `src/components/common/JamQrModal.test.tsx` | exact |

## Pattern Assignments

### `py_modules/spectrum.py` (service, streaming / event-driven)

**Analogs:** `py_modules/eco.py`, `py_modules/input_watch.py`, `py_modules/engine.py`

**Imports & module setup pattern** (`py_modules/eco.py` lines 1-8):
```python
import asyncio
import math
import struct
import time

from py_modules.common import _build_deck_command, _exec, decky
from py_modules.engine import _get_pactl_sink_inputs_stdout, resolve_spotify_sink_input_ids
```

**Async background task lifecycle pattern** (`py_modules/eco.py` lines 85-100):
```python
def start(self) -> None:
    if self._running:
        return
    self._running = True
    self._monitor_task = asyncio.create_task(self._monitor_loop())

async def stop(self) -> None:
    self._running = False
    if self._monitor_task:
        self._monitor_task.cancel()
        try:
            await self._monitor_task
        except asyncio.CancelledError:
            pass
```

**Subprocess spawn with `LD_LIBRARY_PATH` stripped & `runuser` wrapping** (`py_modules/dock.py` lines 77-79, `py_modules/common.py` lines 41, 575-595):
```python
cmd, env = _build_deck_command([
    "parec",
    f"--monitor-stream={sink_input_id}",
    "--rate=24000",
    "--channels=1",
    "--format=s16le",
    "--latency-msec=40",
])
env.pop("LD_LIBRARY_PATH", None)
self._proc = await asyncio.create_subprocess_exec(
    *cmd,
    env=env,
    stdout=asyncio.subprocess.PIPE,
    stderr=asyncio.subprocess.DEVNULL,
)
```

**Stream isolation & deny-list pattern** (`py_modules/engine.py` lines 159-231):
- Always resolve Deckify sink-input IDs via `resolve_spotify_sink_input_ids(stdout, pids=...)` so `steamwebhelper` / `Chromium` UI click streams are excluded and `effect_input.deckify_eq` is handled properly.
- Validate `sink_input_id.isdigit()` before passing `--monitor-stream={sink_input_id}`.

**Event emission pattern** (`py_modules/eco.py` lines 143-148):
```python
try:
    res = decky.emit("spectrum_bands", payload)
    if asyncio.iscoroutine(res):
        asyncio.create_task(res)
except Exception:
    pass
```

**Error handling & `<100ms` teardown:**
- Wrap `stdout.readexactly(...)` in `asyncio.wait_for(..., timeout=0.15)` so corked/silent streams do not block cancellation.
- Terminate `parec` with `proc.terminate()` + `asyncio.wait_for(proc.wait(), timeout=0.05)`, falling back to `proc.kill()` + `asyncio.wait_for(proc.wait(), timeout=0.04)`.

---

### `py_modules/dock.py` (service, event-driven)

**Analogs:** `py_modules/dock.py` (lines 17-31), `py_modules/rpc_playback.py` (lines 1047-1066)

**Sink classification pattern** (`py_modules/dock.py` lines 17-31):
```python
def classify_sink(name: str) -> str:
    if not name or isinstance(name, str) is False:
        return "internal"
    if name in _EQ_VIRTUAL_SINKS:
        return "eq_virtual"
    if name.startswith("bluez_output."):
        return "bluetooth"
    low = name.lower()
    if name.startswith("alsa_output.usb-") or ".usb-" in low:
        return "usb"
    if name.startswith("alsa_output.pci-") and ("hdmi" in low or "displayport" in low or "dp-" in low):
        return "hdmi"
    return "internal"
```

**Steam Machine vs Steam Deck hardware detection** (`py_modules/rpc_playback.py` lines 1047-1066, `py_modules/eco.py` lines 22-53):
- Reuse `detect_host_hardware_label()` (`"Steam Machine"` vs `"Steam Deck"`) and `read_power_supply_state()` (`has_battery == False` + absence of `acp5x` sink in `get_detailed_sinks()`) to expose `get_tv_hardware_context(plugin)` returning `is_steam_machine`, `is_docked_or_tv`, and `active_tv_sink_label`.

---

### `py_modules/common.py` (config, file-I/O)

**Analog:** `py_modules/common.py` lines 104-175

**`DEFAULT_SETTINGS` key registration pattern** (`py_modules/common.py` lines 160-175):
```python
    "tv_auto_activate_mode": "off",  # "off" | "on_open" | "live_hotplug"
    "tv_visualizer_enabled": True,
    "tv_visualizer_style": "left_bars",  # "left_bars" | "bottom_strip" | "mirrored_bars"
    "tv_burnin_guard_enabled": False,
```

---

### `main.py` (controller, request-response / event-driven)

**Analog:** `main.py` lines 215-315 (`_main`, `_unload`), lines 898-945 (`set_setting`), lines 2283+ (`_poll_playback`)

**Lifecycle wiring pattern** (`main.py` lines 239-242, 292-297):
```python
# In _main():
self._spectrum_analyzer = spectrum.SpectrumAnalyzer(self)

# In _unload():
if getattr(self, "_spectrum_analyzer", None):
    await self._spectrum_analyzer.stop()
    self._spectrum_analyzer = None
```

**`set_setting` validation allowlist pattern** (`main.py` lines 910-915):
- Validate `tv_auto_activate_mode` in `("off", "on_open", "live_hotplug")`, `tv_visualizer_style` in `("left_bars", "bottom_strip", "mirrored_bars")`, and `bool(value)` for `tv_visualizer_enabled` and `tv_burnin_guard_enabled`.
- When `tv_visualizer_enabled` changes, notify `self._spectrum_analyzer.evaluate_state()`.

**RPC method & `get_status()` hydration pattern:**
- Expose `async def set_tv_mode_active(self, active: bool) -> dict` and `async def get_tv_context(self) -> dict` on `Plugin`, calling `self._spectrum_analyzer.set_tv_open(bool(active))`.
- Trigger `self._spectrum_analyzer.evaluate_state()` when `_poll_play_state` transitions away from `"playing"`, when `PowerGovernor._animations_suspended` becomes `True`, and before `stop_librespot` / `switch_audio_backend`.

---

### `src/types.ts` (config, request-response)

**Analog:** `src/types.ts` lines 255-270, 303-383, 431-469

**Type & interface extension pattern:**
```typescript
export type TvAutoActivateMode = "off" | "on_open" | "live_hotplug";
export type TvVisualizerStyle = "left_bars" | "bottom_strip" | "mirrored_bars";

export interface SpectrumBandsEvent {
  bands: number[];
  active: boolean;
  reason?: "playing" | "paused" | "remote_device" | "eco_mode" | "parec_unavailable" | "closed";
}

export interface TvContextInfo {
  is_steam_machine: boolean;
  is_tv_connected: boolean;
  hardware_label: string;
}
```
- Add `tv_auto_activate_mode?: TvAutoActivateMode`, `tv_visualizer_enabled?: boolean`, `tv_visualizer_style?: TvVisualizerStyle`, `tv_burnin_guard_enabled?: boolean` to `EngineSettings`, and `tv_context?: TvContextInfo` to `StatusResponse`.

---

### `src/components/TvSplitView.tsx` (component, event-driven / request-response)

**Analogs:** `src/components/tabs/LyricsTab.tsx` (lines 130-150), `src/components/common/JamQrModal.tsx` (lines 155-196), `src/components/tabs/NowPlayingTab.tsx` (lines 603-667), `src/utils/themeBus.ts` (lines 115-140)

**Dual-line romanized lyrics pattern** (`src/components/tabs/LyricsTab.tsx` lines 130-150):
```tsx
function renderLyricLineContent(
  text: string,
  romanized: string | null | undefined,
  romanizeEnabled: boolean,
  displayStyle: "dual" | "romanized_only",
) {
  if (!romanizeEnabled || !romanized) {
    return text;
  }
  if (displayStyle === "romanized_only") {
    return romanized;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span>{text}</span>
      <span style={{ fontSize: 12, fontWeight: 400, opacity: 0.72, lineHeight: 1.3 }}>
        {romanized}
      </span>
    </div>
  );
}
```

**Horizontal control bar & compact button pattern** (`src/components/tabs/NowPlayingTab.tsx` lines 603-635):
```tsx
const TV_PILL_STYLE = {
  width: "auto",
  minWidth: "auto",
  flexShrink: 0,
  minHeight: 36,
  padding: "6px 14px",
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
} as const;
```
- Always wrap top bar controls and transport controls in `<Focusable flow-children="horizontal">`.

**CSP-safe artwork & theme glow pattern:**
- Always render cover art via `<DeckifyImage />` (`src/components/common/DeckifyImage.tsx`).
- Read `{ accent, animationsSuspended } = useAccentTheme()` (`src/utils/themeBus.ts` lines 126-140) and color bars with `var(--deckify-accent, #1DB954)`.

**GPU-composited 16-band visualizer pattern:**
- Subscribe to `addEventListener<[SpectrumBandsEvent]>("spectrum_bands", ...)` and clean up with `removeEventListener` on unmount.
- Render 16 `<div>` bars with `transform: scaleY(${Math.max(0.04, band)})`, `transformOrigin: style === "mirrored_bars" ? "center" : "bottom"`, `willChange: "transform"`, `transition: "transform 65ms linear"`.

**Jam QR reuse pattern** (`src/components/common/JamQrModal.tsx` lines 155-196):
- Reuse `<JamQrCard compact ... />` or trigger `onOpenJamModal` from the top-right Jam QR badge.

---

### `src/components/DeckifyExpandedModal.tsx` (component, event-driven / request-response)

**Analog:** `src/components/DeckifyExpandedModal.tsx` (lines 199, 284-294, 1888-1929)

**Hook ordering constraint (CRITICAL):**
- Append `const [tvModeActive, setTvModeActive] = useState(false);` and `tvModeActiveRef` / `tvAutoActivatedRef` **after** all existing `useState` declarations so existing Vitest hook-slot assertions do not shift.

**`vgp_oncancel` (`B` button) stack pattern** (`src/components/DeckifyExpandedModal.tsx` lines 1888-1928):
```tsx
if (jamModalOpenRef.current) { ... setJamModalOpen(false); return; }
// ... other sub-modal refs (actionTrackRef, actionCollectionRef, etc.) ...
if (tvModeActiveRef.current) {
  e.preventDefault();
  e.stopPropagation();
  (e as any).stopImmediatePropagation?.();
  setTvModeActive(false);
  tvAutoActivatedRef.current = false;
  setMode("now_playing");
  return;
}
```

**Dock / Steam Machine auto-activation & undock exit pattern:**
- On `dock_audio_switched`: if `action === "docked"` and `tv_auto_activate_mode === "live_hotplug"`, set `tvAutoActivatedRef.current = true` and `setTvModeActive(true)`; if `action === "undocked"` and `tvAutoActivatedRef.current === true`, exit `TvSplitView` back to `NowPlayingTab`.
- Call `backendSetTvModeActive(tvModeActive)` whenever `tvModeActive` changes, and `backendSetTvModeActive(false)` on modal unmount so `parec` terminates in `<100ms`.

---

### `src/components/tabs/NowPlayingTab.tsx` (component, request-response)

**Analog:** `src/components/tabs/NowPlayingTab.tsx` lines 603-667

**Button bar integration pattern:**
- Accept `onEnterTvMode?: () => void` prop and render a **"TV Mode"** `<DialogButton style={JAM_PILL_STYLE} onClick={() => onEnterTvMode?.()}>` inside the `<Focusable flow-children="horizontal">` secondary action bar.

---

### `src/components/tabs/SettingsTab.tsx` (component, CRUD)

**Analog:** `src/components/tabs/SettingsTab.tsx` lines 205-255 (`EcoModeSettingsCard`)

**Extracted settings card pattern (CRITICAL for hook-slot stability):**
- Extract TV Mode & Spectrum Visualizer settings into a dedicated `<TvSettingsCard>` component (mirroring `EcoModeSettingsCard`) with `<Focusable flow-children="column">`, `<ToggleField>`, and `<Dropdown>` / option pills for:
  - `tv_auto_activate_mode` (`"off"` | `"on_open"` | `"live_hotplug"`)
  - `tv_visualizer_enabled` (`boolean`)
  - `tv_visualizer_style` (`"left_bars"` | `"bottom_strip"` | `"mirrored_bars"`)
  - `tv_burnin_guard_enabled` (`boolean`)

---

### `tests/test_spectrum.py` (test, unit)

**Analog:** `tests/test_eco.py` lines 1-60

**Decky mock & module import pattern** (`tests/test_eco.py` lines 8-20):
```python
with patch.dict(
    "sys.modules",
    {
        "decky": SimpleNamespace(
            DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
            logger=MagicMock(),
            emit=AsyncMock(),
        )
    },
):
    from py_modules import common, spectrum
```

---

### `src/components/TvSplitView.test.tsx` (test, unit)

**Analog:** `src/components/common/JamQrModal.test.tsx` lines 1-65

**Vitest shallow/JSX mock pattern** (`src/components/common/JamQrModal.test.tsx` lines 3-65):
- Mock `@decky/ui` (`Focusable`, `DialogButton`), `@decky/api` (`addEventListener`, `removeEventListener`, `callable`), `react-icons/fa`, `./common/DeckifyImage`, `./common/JamQrModal`, and `react/jsx-runtime` / `react/jsx-dev-runtime` to assert rendered tree structure, `scaleY(...)` transforms, `--deckify-accent`, lyrics/Up Next fallback, Burn-in Guard dimming, and remote/Eco-Mode status pills.

## Shared Patterns

### Subprocess Environment Isolation (`LD_LIBRARY_PATH`)
**Source:** `py_modules/common.py` lines 41, 575-595; `py_modules/dock.py` lines 77-79
**Apply to:** `py_modules/spectrum.py`, `py_modules/dock.py`
```python
cmd, env = _build_deck_command(["parec", f"--monitor-stream={sink_input_id}", ...])
env.pop("LD_LIBRARY_PATH", None)
```

### PipeWire UI Stream Isolation
**Source:** `py_modules/engine.py` lines 159-231
**Apply to:** `py_modules/spectrum.py`
- Never tap `@DEFAULT_MONITOR@`. Always use `resolve_spotify_sink_input_ids()` which excludes `steamwebhelper` and `Chromium` streams.

### GamepadUI Spatial Navigation & Compact Buttons
**Source:** `src/components/tabs/NowPlayingTab.tsx` lines 603-635
**Apply to:** `src/components/TvSplitView.tsx`, `src/components/tabs/NowPlayingTab.tsx`
- All horizontal bars use `<Focusable flow-children="horizontal">`; compact pill buttons set `width: "auto", minWidth: "auto", flexShrink: 0`.

### Dynamic Accent Theme (`--deckify-accent`)
**Source:** `src/utils/themeBus.ts` lines 115-140
**Apply to:** `src/components/TvSplitView.tsx`, `src/components/DeckifyExpandedModal.tsx`
- Consume `useAccentTheme()` and CSS variables `var(--deckify-accent, #1DB954)` / `var(--deckify-accent-rgb, 29, 185, 84)`.

### Hook-Slot Stability
**Source:** `src/components/DeckifyExpandedModal.tsx`, `src/components/tabs/SettingsTab.tsx` lines 205-255
**Apply to:** `src/components/DeckifyExpandedModal.tsx`, `src/components/tabs/SettingsTab.tsx`
- Append new `useState` hooks at the bottom in `DeckifyExpandedModal.tsx`; isolate TV settings into `<TvSettingsCard>` in `SettingsTab.tsx`.

## No Analog Found

All 11 files have direct, tracked analogs in the codebase.

## Metadata

**Analog search scope:** `py_modules/`, `src/`, `tests/`, `main.py`
**Files scanned:** 14
**Pattern extraction date:** 2026-12-01
