---
phase: 31-foundation-directory-layout-monolith-decomposition
plan: 02
subsystem: infra
tags: [madr, adr, governance, steamos, cef, pipewire, decky]

# Dependency graph
requires:
  - phase: 31-foundation-directory-layout-monolith-decomposition
    provides: "Core AppContext DI and FeatureRegistry skeleton (31-01)"
provides:
  - "docs/adr/README.md indexing all 5 core platform invariant ADRs"
  - "docs/adr/0001-base64-csp-image-proxy.md through 0005-decky-main-sandbox-name.md in full MADR format"
affects: [31-foundation-directory-layout-monolith-decomposition, 32-contracts, 37-testing]

# Actuals (#2632)
actuals:
  tokens: 5626
  tasks: 2
  commits: 2

commits: 2
plan_head_before: fce553861d246533add2665a2486b0240593c423
plan_head_after: 2f9a7172714aed2399af9f5932771fd88c67eb9a

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Full MADR format (Metadata, Context, Decision Drivers, Considered Options, Decision Outcome + Consequences, Pros and Cons of the Options, References)"

key-files:
  created:
    - docs/adr/README.md
    - docs/adr/0001-base64-csp-image-proxy.md
    - docs/adr/0002-ld-library-path-stripping.md
    - docs/adr/0003-steamwebhelper-pipewire-isolation.md
    - docs/adr/0004-spotify-cdp-platform-registry-bridge.md
    - docs/adr/0005-decky-main-sandbox-name.md
  modified: []

key-decisions:
  - "Documented all 5 core SteamOS/CEF/Decky platform invariants in full MADR format under docs/adr/ with exact codebase symbol references."

patterns-established:
  - "MADR Governance Pattern: Every ADR includes Status, Date, Context and Problem Statement, Decision Drivers, Considered Options, Decision Outcome (Positive/Negative Consequences), Pros and Cons of the Options, and References."

requirements-completed:
  - GOV-01

coverage:
  - id: D1
    description: "docs/adr/README.md indexes all 5 Architecture Decision Records (0001 through 0005) with status and summary."
    requirement: "GOV-01"
    verification:
      - kind: unit
        ref: "py -c \"from pathlib import Path; assert Path('docs/adr/README.md').exists()\""
        status: pass
    human_judgment: false
  - id: D2
    description: "All 5 ADRs (0001-0005) follow full MADR format including Context, Decision Drivers, Considered Options, Decision Outcome, and Pros and Cons of the Options."
    requirement: "GOV-01"
    verification:
      - kind: unit
        ref: "py -c \"from pathlib import Path; req=['## Context and Problem Statement','## Decision Drivers','## Considered Options','## Decision Outcome','## Pros and Cons of the Options']; files=sorted(Path('docs/adr').glob('000*.md')); assert len(files)==5; [(_ for _ in ()).throw(AssertionError(f)) for f in files for r in req if r not in f.read_text(encoding='utf-8')]; print('ALL_5_ADRS_OK')\""
        status: pass
    human_judgment: false

# Metrics
duration: 1min
completed: 2026-12-03
status: complete
---

# Phase 31 Plan 02: MADR Architecture Decision Records Summary

**Authored `docs/adr/README.md` and 5 full-MADR Architecture Decision Records (`0001`–`0005`) documenting Deckify's Base64 CSP image proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire isolation, Spotify CEF CDP `Platform.Registry` bridge, and Decky `__name__ == "_"` sandbox handling.**

## Performance

- **Duration:** 1 min
- **Started:** 2026-12-03T18:28:33Z
- **Completed:** 2026-12-03T18:29:36Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments
- Created `docs/adr/README.md` indexing ADRs `0001`–`0005` with status, date, relative links, and authoring guidelines.
- Authored `0001-base64-csp-image-proxy.md`, `0002-ld-library-path-stripping.md`, and `0003-steamwebhelper-pipewire-isolation.md` in full MADR format with verified symbol references (`py_modules/images.py`, `main.py`, `py_modules/engine.py`).
- Authored `0004-spotify-cdp-platform-registry-bridge.md` and `0005-decky-main-sandbox-name.md` in full MADR format referencing `py_modules/cdp_bridge.py`, `py_modules/core/feature_registry.py`, `main.py`, and `py_modules/core/app_context.py`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Create docs/adr/README.md and MADR ADRs 0001–0003** - `99eb842` (docs)
2. **Task 2: Create MADR ADRs 0004–0005** - `2f9a717` (docs)

## Files Created/Modified
- `docs/adr/README.md` - ADR index table and MADR authoring guide
- `docs/adr/0001-base64-csp-image-proxy.md` - Base64 `data:` URI proxy & 50 MB LRU disk cache for Steam CEF CSP
- `docs/adr/0002-ld-library-path-stripping.md` - Early `LD_LIBRARY_PATH` removal in `main.py` before subprocess launches
- `docs/adr/0003-steamwebhelper-pipewire-isolation.md` - `steamwebhelper` / `"Chromium"` sink-input deny-list in `py_modules/engine.py`
- `docs/adr/0004-spotify-cdp-platform-registry-bridge.md` - Local CEF CDP (`127.0.0.1:9229`) + `Platform.Registry` bridge behind `cdp_bridge` kill-switch
- `docs/adr/0005-decky-main-sandbox-name.md` - Safe `sys.modules.get(__name__)` for `__name__ == "_"` and explicit `AppContext` DI

## Decisions Made
None - followed plan as specified.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- `GOV-01` is satisfied and all 5 platform invariant ADRs are available for reference by subsequent Phase 31 decomposition plans (`31-03` through `31-06`) and Phase 37 governance checks.

## Self-Check: PASSED

- Verified all 6 files exist under `docs/adr/` (`README.md`, `0001`–`0005`).
- Verified commits `99eb842` and `2f9a717` are ancestors of `HEAD`.
- Verified all 5 ADRs pass automated MADR section completeness check (`ALL_5_ADRS_OK`).

---
*Phase: 31-foundation-directory-layout-monolith-decomposition*
*Completed: 2026-12-03*
