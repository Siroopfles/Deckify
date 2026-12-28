---
phase: 48
review: 48-REVIEW.md
titles: json
findings:
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "Vacuously-passing RPC parameter alignment check in contract test"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "Fail-closed `invokeValidated` resolves with error envelope cast to non-envelope `TReturn`"
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "Phantom requirement — `setStrictValidationOverride` / `isStrictValidationEnv` are dead no-ops"
  - id: WR-04
    severity: warning
    disposition: fixed
    title: "Codegen evaluates locale TypeScript files using Node `vm.runInNewContext`"
  - id: WR-05
    severity: warning
    disposition: fixed
    title: "`_base_to_json_schema` hardcodes `\"type\": \"string\"` for all `Literal[...]` types"
  - id: WR-06
    severity: warning
    disposition: fixed
    title: "Phase 48 CDP language-switch check passes vacuously in fallback branch"
  - id: WR-07
    severity: warning
    disposition: fixed
    title: "CI workflow missing job-level `timeout-minutes` and unpinned `pip install` tools"
  - id: IN-01
    severity: info
    disposition: fixed
    title: "Unused `skipped` counter in `parse_mutmut_score`"
  - id: IN-02
    severity: info
    disposition: fixed
    title: "Legacy `usePlaybackClock` does not clear seek debounce timer on track change/suspend"
  - id: IN-03
    severity: info
    disposition: fixed
    title: "Unquoted shell variables in `.husky/pre-commit`"
  - id: IN-04
    severity: info
    disposition: fixed
    title: "`src/i18n/index.ts` bypasses Valibot schema validation for `get_locale`"
  - id: IN-05
    severity: info
    disposition: fixed
    title: "Minor duplication across RPC modules, `formatMs`, and test assertion"
open: 0
total: 12
recorded: 2026-12-20T15:27:05.279Z
---

# Phase 48: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-01 | warning | fixed | 48-REVIEW-FIX.md |
| WR-02 | warning | fixed | 48-REVIEW-FIX.md |
| WR-03 | warning | fixed | 48-REVIEW-FIX.md |
| WR-04 | warning | fixed | 48-REVIEW-FIX.md |
| WR-05 | warning | fixed | 48-REVIEW-FIX.md |
| WR-06 | warning | fixed | 48-REVIEW-FIX.md |
| WR-07 | warning | fixed | 48-REVIEW-FIX.md |
| IN-01 | info | fixed | 48-REVIEW-FIX.md |
| IN-02 | info | fixed | 48-REVIEW-FIX.md |
| IN-03 | info | fixed | 48-REVIEW-FIX.md |
| IN-04 | info | fixed | 48-REVIEW-FIX.md |
| IN-05 | info | fixed | 48-REVIEW-FIX.md |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
