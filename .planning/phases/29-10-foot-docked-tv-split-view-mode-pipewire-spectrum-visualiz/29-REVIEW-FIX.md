---
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
fixed_at: 2026-12-02T17:37:20Z
review_path: C:/Users/djdje/Deckify/.planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-REVIEW.md
iteration: 1
findings_in_scope: 3
fixed: 3
skipped: 0
status: all_fixed
---

# Phase 29: Code Review Fix Report

**Fixed at:** 2026-12-02T17:37:20Z
**Source review:** C:/Users/djdje/Deckify/.planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-REVIEW.md
**Iteration:** 1
**Verification environment:** Isolated git worktree (`C:/Users/djdje/Deckify/.agents/worktrees/rf-29-27916-1796236481`)

**Summary:**
- Findings in scope (`critical_warning`): 3 (`WR-01`, `WR-02`, `WR-03`)
- Fixed: 3
- Skipped: 0

*(Note: Info findings `IN-01`, `IN-02`, and `IN-03` were out of scope for `fix_scope: critical_warning` and remain in `29-REVIEW.md`.)*

## Fixed Issues

### WR-01: Unsynchronized concurrent `evaluate_state()` and `stop()` calls in `SpectrumAnalyzer`

**Files modified:** `py_modules/spectrum.py`
**Commit:** `63115a4`
**Applied fix:** Added `self._state_lock = asyncio.Lock()` to `SpectrumAnalyzer.__init__` and serialized `set_tv_open()`, `evaluate_state()`, and `stop()` through `_evaluate_state_locked()` and `_stop_locked()` so concurrent state transitions and subprocess teardowns cannot interleave.
**Verification:** Tier 1 re-read + Tier 2 `py -3 -c "import ast; ast.parse(open('py_modules/spectrum.py').read())"` + `py -3 -m unittest tests/test_spectrum.py` (14 tests passed).

### WR-02: `tv_context.is_tv_connected` stays `false` in `get_status()` when `dock_auto_switch_enabled` is disabled or before first dock poll

**Files modified:** `py_modules/dock.py`
**Commit:** `b1d08fc`
**Applied fix:** Moved `get_detailed_sinks` enumeration and `self._last_sinks = list(sinks or [])` in `DockAudioSwitcher.evaluate_now()` before the `dock_auto_switch_enabled` early return so `tv_context` always reflects connected HDMI/DisplayPort/USB sinks even when dock auto-switching is disabled.
**Verification:** Tier 1 re-read + Tier 2 `py -3 -c "import ast; ast.parse(open('py_modules/dock.py').read())"` + `py -3 -m unittest tests/test_dock.py tests/test_spectrum.py` (34 tests passed).

### WR-03: `TvSplitView` wrapper omits modal-overlay pointer and focus blocking

**Files modified:** `src/components/DeckifyExpandedModal.tsx`
**Commit:** `cb3b63d`
**Applied fix:** Added `tabIndex`, `inert`, and `pointerEvents` guards to the `TvSplitView` wrapper `<div>` matching the standard body `<Focusable>` when `actionTrack || actionCollection || jamModalOpen || pendingEngineSwitchDownload` is active.
**Verification:** Tier 1 re-read + Tier 2 `tsc --noEmit -p tsconfig.json` filtered to `DeckifyExpandedModal.tsx` (0 errors).

---

_Fixed: 2026-12-02T17:37:20Z_
_Fixer: the agent (gsd-code-fixer)_
_Iteration: 1_
