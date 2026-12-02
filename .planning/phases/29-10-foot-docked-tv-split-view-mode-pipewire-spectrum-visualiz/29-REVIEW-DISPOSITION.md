---
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
source: 29-REVIEW.md
updated: 2026-12-02T18:25:00Z
critical_count: 0
warning_count: 3
info_count: 3
---

# Phase 29: Code Review Disposition

| ID | Severity | File | Summary | Disposition |
|----|----------|------|---------|-------------|
| WR-01 | warning | `py_modules/spectrum.py:150-208` | Unsynchronized concurrent `evaluate_state()` and `stop()` calls in `SpectrumAnalyzer` | open |
| WR-02 | warning | `py_modules/dock.py:357-362` | `tv_context.is_tv_connected` depends on `dock_auto_switch_enabled` poll cache; `get_tv_context` RPC unused | open |
| WR-03 | warning | `src/components/DeckifyExpandedModal.tsx:2188-2218` | `TvSplitView` wrapper omits modal-overlay `pointerEvents` / `tabIndex` guard when `jamModalOpen` is true | open |
| IN-01 | info | `py_modules/spectrum.py:227-237` | Redundant `.isdigit()` check after `numeric_ids` filter | open |
| IN-02 | info | `src/components/TvSplitView.tsx:406` | `TvLeftPane` checks `status?.track` without `status?.track_meta` fallback | open |
| IN-03 | info | `py_modules/spectrum.py:131-136` | `_emit()` does not close unawaited coroutine on `create_task` failure or attach done callback | open |
