---
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
fixed_at: 2026-12-02T17:40:55Z
review_path: C:/Users/djdje/Deckify/.planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-REVIEW.md
iteration: 1
findings_in_scope: 6
fixed: 6
skipped: 0
status: all_fixed
---

# Phase 29: Code Review Fix Report

**Fixed at:** 2026-12-02T17:40:55Z
**Source review:** C:/Users/djdje/Deckify/.planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 6
- Fixed: 6
- Skipped: 0

**Verification environment:** Isolated git worktree (`gsd-reviewfix/29-14344`); Tier 1 re-read on all modified files, Tier 2 `tsc --noEmit` (using main checkout `node_modules/.bin/tsc.cmd`) for `src/components/TvSplitView.tsx`, and Tier 2 `py -3` AST parse for `py_modules/spectrum.py`.

## Fixed Issues

### WR-01: Unsynchronized concurrent `evaluate_state()` and `stop()` calls in `SpectrumAnalyzer`

**Files modified:** `py_modules/spectrum.py`
**Commit:** `63115a4` (verified in worktree)
**Status:** fixed
**Applied fix:** Verified `self._state_lock = asyncio.Lock()` serializes `set_tv_open()`, `evaluate_state()`, and `stop()` via `_evaluate_state_locked()` and `_stop_locked()`.

### WR-02: `tv_context.is_tv_connected` stays `false` in `get_status()` when `dock_auto_switch_enabled` is disabled or before first dock poll

**Files modified:** `py_modules/dock.py`
**Commit:** `b1d08fc` (verified in worktree)
**Status:** fixed
**Applied fix:** Verified `DockAudioSwitcher.evaluate_now()` populates `self._last_sinks` immediately after `get_detailed_sinks` and before the `dock_auto_switch_enabled` early return.

### WR-03: `TvSplitView` wrapper omits modal-overlay pointer and focus blocking

**Files modified:** `src/components/DeckifyExpandedModal.tsx`
**Commit:** `cb3b63d` (verified in worktree)
**Status:** fixed
**Applied fix:** Verified `TvSplitView` container `<div>` applies `tabIndex`, `inert`, and `pointerEvents: "none"` when `actionTrack || actionCollection || jamModalOpen || pendingEngineSwitchDownload` is active.

### IN-02: `TvLeftPane` ignores `status?.track_meta` fallback

**Files modified:** `src/components/TvSplitView.tsx`
**Commit:** `0586167`
**Status:** fixed
**Applied fix:** Updated `TvLeftPane` to read `const track = status?.track_meta ?? status?.track ?? null;` matching `NowPlayingTab.tsx` and `DeckifyExpandedModal.tsx`.

### IN-03: Unawaited coroutine / unlogged task in `SpectrumAnalyzer._emit()`

**Files modified:** `py_modules/spectrum.py`
**Commit:** `5bd35a9`
**Status:** fixed
**Applied fix:** Initialized `res = None`, attached `_on_emit_done` done callback to retrieve and debug-log any task exception, and closed `res` in the `except Exception:` block if `asyncio.create_task(res)` raises before scheduling.

### IN-01: Impossible-state guard — redundant `.isdigit()` check after numeric filtering

**Files modified:** `py_modules/spectrum.py`
**Commit:** `1bcfd9b`
**Status:** fixed: requires human verification
**Applied fix:** Removed the redundant `if not sink_input_id.isdigit(): continue` check after `numeric_ids` was already filtered with `isinstance(sid, str) and sid.isdigit()` and checked for non-emptiness.

---

_Fixed: 2026-12-02T17:40:55Z_
_Fixer: the agent (gsd-code-fixer)_
_Iteration: 1_
