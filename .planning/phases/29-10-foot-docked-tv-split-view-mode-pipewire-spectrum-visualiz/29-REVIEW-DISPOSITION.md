---
phase: 29
review: 29-REVIEW.md
titles: json
findings:
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "Unsynchronized concurrent `evaluate_state()` and `stop()` calls in `SpectrumAnalyzer`"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "`tv_context.is_tv_connected` stays `false` in `get_status()` when `dock_auto_switch_enabled` is disabled or before first dock poll"
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "`TvSplitView` wrapper omits modal-overlay pointer and focus blocking"
  - id: IN-01
    severity: info
    disposition: fixed
    title: "Impossible-state guard — redundant `.isdigit()` check after numeric filtering"
  - id: IN-02
    severity: info
    disposition: fixed
    title: "`TvLeftPane` ignores `status?.track_meta` fallback"
  - id: IN-03
    severity: info
    disposition: fixed
    title: "Unawaited coroutine / unlogged task in `SpectrumAnalyzer._emit()`"
open: 0
total: 6
recorded: 2026-12-02T17:41:50.545Z
---

# Phase 29: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-01 | warning | fixed | 29-REVIEW-FIX.md |
| WR-02 | warning | fixed | 29-REVIEW-FIX.md |
| WR-03 | warning | fixed | 29-REVIEW-FIX.md |
| IN-01 | info | fixed | 29-REVIEW-FIX.md |
| IN-02 | info | fixed | 29-REVIEW-FIX.md |
| IN-03 | info | fixed | 29-REVIEW-FIX.md |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
