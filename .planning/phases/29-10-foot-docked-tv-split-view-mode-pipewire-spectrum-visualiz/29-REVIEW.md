---
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
reviewed: 2026-12-02T17:25:00Z
depth: standard
files_reviewed: 10
files_reviewed_list:
  - py_modules/spectrum.py
  - py_modules/dock.py
  - py_modules/common.py
  - py_modules/eco.py
  - main.py
  - src/types.ts
  - src/components/TvSplitView.tsx
  - src/components/DeckifyExpandedModal.tsx
  - src/components/tabs/NowPlayingTab.tsx
  - src/components/tabs/SettingsTab.tsx
critical_count: 0
warning_count: 3
info_count: 3
findings:
  critical: 0
  warning: 3
  info: 3
  total: 6
  necessity: 1
status: issues_found
---

# Phase 29: Code Review Report

**Reviewed:** 2026-12-02T17:25:00Z
**Depth:** standard
**Files Reviewed:** 10
**Status:** issues_found

## Summary

Reviewed the Phase 29 implementation ("10-Foot Docked TV Split-View Mode & PipeWire Spectrum Visualizer") across backend (`py_modules/spectrum.py`, `py_modules/dock.py`, `py_modules/common.py`, `py_modules/eco.py`, `main.py`) and frontend (`src/types.ts`, `src/components/TvSplitView.tsx`, `src/components/DeckifyExpandedModal.tsx`, `src/components/tabs/NowPlayingTab.tsx`, `src/components/tabs/SettingsTab.tsx`).

The FFT math (`compute_16_bands`), PipeWire sink-input isolation (`resolve_spotify_sink_input_ids` with `include_eq_output=False` preference and `steamwebhelper`/`Chromium` deny-list), setting validation in `main.py`, and `TvSplitView` layout/hook-slot integration are well-structured. No critical security vulnerabilities or data-loss bugs were found. However, three warnings were identified around async lifecycle synchronization in `SpectrumAnalyzer`, `tv_context` population when `dock_auto_switch_enabled` is disabled, and modal overlay focus/pointer isolation while `TvSplitView` is active, along with three minor info items.

## Narrative Findings (AI reviewer)

### Warnings

### WR-01: Unsynchronized concurrent `evaluate_state()` and `stop()` calls in `SpectrumAnalyzer`

**File:** `py_modules/spectrum.py:150-208`
**Issue:** `SpectrumAnalyzer.evaluate_state()`, `set_tv_open()`, and `stop()` mutate `_tv_open`, `_active`, `_task`, and `_proc` without an `asyncio.Lock`. Because `evaluate_state()` is awaited from multiple concurrent paths (`Plugin.set_tv_mode_active`, `Plugin.set_setting`, `Plugin.control_playback`, `_poll_play_state` transitions in `main.py`, and `PowerGovernor.evaluate_now` in `py_modules/eco.py`), `stop()` clears `self._task = None` at line 196 *before* awaiting task cancellation and `self._terminate_proc()` (lines 199-206). If `evaluate_state()` runs while `stop()` is suspended at `await task` or `await self._terminate_proc()`, it sees `self._task is None`, sets `self._active = True`, and spawns a new `_capture_loop()` task concurrently with the stopping task. The old task's `CancelledError` cleanup (`await self._terminate_proc()`) can then kill the newly spawned `parec` subprocess, or two `parec` processes can run simultaneously.
**Fix:** Serialize state transitions with an `asyncio.Lock` on `SpectrumAnalyzer`:
```python
class SpectrumAnalyzer:
    def __init__(self, plugin) -> None:
        ...
        self._state_lock = asyncio.Lock()

    async def evaluate_state(self) -> None:
        async with self._state_lock:
            await self._evaluate_state_locked()

    async def stop(self, reason: str = "closed") -> None:
        async with self._state_lock:
            await self._stop_locked(reason=reason)
```

### WR-02: `tv_context.is_tv_connected` stays `false` in `get_status()` when `dock_auto_switch_enabled` is disabled or before first dock poll

**File:** `py_modules/dock.py:357-362`, `main.py:899-907`, `src/components/DeckifyExpandedModal.tsx:1119-1129`
**Issue:** `Plugin.get_status()` builds `tv_context` synchronously using `self._dock_switcher._last_sinks`. However, `DockAudioSwitcher.evaluate_now()` (`py_modules/dock.py:357-362`) returns early *before* populating `self._last_sinks` when `dock_auto_switch_enabled` is `False`, and `_last_sinks` starts as `[]` until the first poll finishes. Consequently, `build_tv_hardware_context()` sees an empty `sinks` list (`len(sink_list) == 0`), causing `is_tv_connected` to evaluate to `False` even on a Steam Machine or docked Steam Deck. Meanwhile, `DeckifyExpandedModal.tsx` never calls the `get_tv_context` RPC and latches `hasAutoActivatedTvRef.current = true` on the very first `status` object, so `tv_auto_activate_mode` (`"on_open"` / `"live_hotplug"`) silently fails to auto-activate TV Mode when `dock_auto_switch_enabled` is `False` or on a fast initial `get_status()`.
**Fix:** Either populate `self._last_sinks` in `DockAudioSwitcher.evaluate_now()` (and once on `start()`) regardless of `dock_auto_switch_enabled`, or have `DeckifyExpandedModal.tsx` query `get_tv_context()` on mount when `tvAutoActivateMode !== "off"`.

### WR-03: `TvSplitView` wrapper omits modal-overlay pointer and focus blocking

**File:** `src/components/DeckifyExpandedModal.tsx:2188-2218`
**Issue:** When `tvModeActive` is `false`, the main body `<Focusable>` disables focus and pointer events (`tabIndex={... ? -1 : undefined}` and `pointerEvents: ... ? "none" : "auto"`) whenever `actionTrack || actionCollection || jamModalOpen || pendingEngineSwitchDownload` is active (lines 2220-2230). When `tvModeActive` is `true`, `TvSplitView` is mounted inside a plain `<div>` without those guards. Opening `JamQrModal` from `TvSplitView`'s top bar leaves `TvSplitView`'s buttons focusable and clickable behind the modal overlay in GamepadUI spatial navigation.
**Fix:** Apply the same overlay guard (`pointerEvents` and `inert` / `tabIndex`) to the `TvSplitView` container div:
```tsx
{tvModeActive ? (
  <div
    style={{
      flex: 1,
      minHeight: 0,
      position: "relative",
      zIndex: 1,
      display: "flex",
      pointerEvents: actionTrack || actionCollection || jamModalOpen || pendingEngineSwitchDownload ? "none" : "auto",
    }}
  >
    <TvSplitView ... />
  </div>
) : ( ... )}
```

### Info

### IN-01: Impossible-state guard — redundant `.isdigit()` check after numeric filtering

**File:** `py_modules/spectrum.py:227-237`
**Category:** necessity
**Issue:** `numeric_ids` is filtered at line 227 with `[sid for sid in ids if isinstance(sid, str) and sid.isdigit()]`, and `if not numeric_ids:` continues at line 229. Line 236 (`if not sink_input_id.isdigit(): continue`) checks a condition that is provably impossible given line 227.
**Fix:** Remove lines 236-237 (`if not sink_input_id.isdigit(): continue`).

### IN-02: `TvLeftPane` ignores `status?.track_meta` fallback

**File:** `src/components/TvSplitView.tsx:406`
**Issue:** `TvLeftPane` reads `const track = status?.track ?? null;`, whereas `NowPlayingTab.tsx:682` and `DeckifyExpandedModal.tsx:1272` read `status?.track_meta || status?.track`. If a status payload provides `track_meta` without `track`, `TvLeftPane` renders `TvEmptyLeftPane` ("Nothing Playing") despite an active track.
**Fix:** Use `const track = status?.track_meta ?? status?.track ?? null;`.

### IN-03: Unawaited coroutine / unlogged task in `SpectrumAnalyzer._emit()`

**File:** `py_modules/spectrum.py:131-136`
**Issue:** If `decky.emit("spectrum_bands", payload)` returns a coroutine and `asyncio.create_task(res)` raises (e.g., no running loop), the bare `except Exception: pass` leaves `res` unclosed (triggering `RuntimeWarning: coroutine was never awaited`), and any exception raised inside the spawned task is never retrieved.
**Fix:** Close `res` if `create_task` fails and attach a done callback (or `res.close()` in `except`).

---

_Reviewed: 2026-12-02T17:25:00Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: standard_
