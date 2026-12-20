---
phase: 45-safe-mode-recovery-layout-portability-live-verification
plan: 01
subsystem: backend
tags: [safe-mode, diagnostics, feature-registry, pipewire, sqlite, snapshot-recovery, pure-stdlib]

requires:
  - phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
    provides: FeatureRegistry kill-switch and session quarantine runtime, privacy._collect_pactl_info_sync(), redact_text()
provides:
  - Pure-stdlib diagnostic-gated Safe Mode runner (5 read-only checks)
  - Snapshot-guarded Safe Mode activation with healthy-state override guard
  - 1-click pre-Safe-Mode feature_kill_switches restore state machine
  - Offline unit test coverage in tests/unit/test_safe_mode.py
affects: [safe-mode-rpc, system-storage-settings, qam-quarantine-banner]

tech-stack:
  added: []
  patterns: [pure-stdlib diagnostic runner, read-only health probes, idempotent pre-change snapshot]

key-files:
  created:
    - py_modules/features/safe_mode.py
    - tests/unit/test_safe_mode.py
  modified: []

key-decisions:
  - "Word-boundary regex matching for FEATURE_LOG_KEYWORDS to prevent false positives such as 'eco' matching 'decode'."
  - "Store a copy of feature_kill_switches into safe_mode_snapshot only when safe_mode_snapshot is None so repeated activations never overwrite the true pre-Safe-Mode state."
  - "activate_safe_mode and restore_safe_mode_snapshot are async to await FeatureRegistry.set_enabled() directly."

patterns-established:
  - "Inject probe_cdp_fn / pactl_fn / settings_path / log_path for deterministic offline unit testing of diagnostic checks."

requirements-completed: [SAFE-01]

actuals:
  tokens: 8900
  tasks: 2
  commits: 1
plan_head_before: f599fa21b288d837f1a50f33deee1861069f5264
plan_head_after: 80793aaffc61132e95d0f6bf529560ca3ef0fc8c
status: complete
duration: 4min
completed: 2026-12-14
---

# Phase 45 Plan 01: Diagnostic-Gated Safe Mode Backend Summary

**Pure-stdlib 5-check read-only Safe Mode diagnostic runner and idempotent `feature_kill_switches` snapshot/restore state machine with 12 offline unit tests**

## Performance

- **Duration:** ~4 min
- **Started:** 2026-12-14T17:23:04Z
- **Completed:** 2026-12-14T17:26:31Z
- **Tasks:** 2
- **Files created:** 2 (`py_modules/features/safe_mode.py`, `tests/unit/test_safe_mode.py`)

## Accomplishments

- Implemented `py_modules/features/safe_mode.py` (pure Python stdlib only, strict `mypy` clean, `ruff` clean):
  - `run_diagnostics()` executing 5 strictly read-only checks without mutating settings or disabling modules:
    1. `FeatureRegistry.get_statuses()` (flags `quarantined` or non-empty `last_error`, redacted via `redact_text()`)
    2. CDP TCP probe on `127.0.0.1:9229` (links `cdp_bridge` only if enabled)
    3. PipeWire probe via `privacy._collect_pactl_info_sync()` (UID 1000, `shell=False`, `LD_LIBRARY_PATH` stripped; links enabled `equalizer`/`spectrum`/`dock`)
    4. SQLite `PRAGMA quick_check(1)` under `storage._lock` + `settings.json` JSON `dict` validation
    5. Redacted `deckify.log` tail scan (last 200 lines) linking `ERROR`/`Traceback`/`quarantined` lines to `OPTIONAL_FEATURE_IDS` with word-boundary regexes
  - `get_safe_mode_status()` returning lightweight read-only status (`safe_mode_active`, `has_snapshot`, `snapshot_features`, `quarantined_features`)
  - `activate_safe_mode()` validating `feature_ids` against `OPTIONAL_FEATURE_IDS`, blocking healthy bulk disables unless `allow_override=True` (`healthy_no_override`), capturing `safe_mode_snapshot` only when `None`, persisting settings, and calling `await FeatureRegistry.set_enabled(fid, False)`
  - `restore_safe_mode_snapshot()` re-applying saved booleans, clearing `safe_mode_snapshot` to `None`, setting `safe_mode_active = False`, and persisting settings (idempotent on empty/missing snapshot)
- Added 12 offline unit tests in `tests/unit/test_safe_mode.py` covering all 5 diagnostic checks, secret redaction, false-positive avoidance, invalid feature ID rejection, healthy-state block, `allow_override=True`, snapshot idempotency across repeated activations, and 1-click restore.

## Task Commits

1. **Tasks 1 & 2:** `80793aa` — `feat(45-01): add diagnostic-gated Safe Mode runner and snapshot recovery`
   - Note: Because the parallel Plan 45-02 agent had already staged `py_modules/features/backup.py` and `tests/unit/test_backup.py` in the shared git index, commit `80793aa` also included those two files. History was intentionally not rewritten to avoid disrupting the parallel agent.

## Verification Results

- `py -m pytest tests/unit/test_safe_mode.py -x`: **12 passed, 0 failed** (0.39s)
- `py -m ruff check py_modules/features/safe_mode.py tests/unit/test_safe_mode.py`: **All checks passed**
- `py -m mypy py_modules/features/safe_mode.py`: **Success: no issues found in 1 source file**
- Pre-commit hook: `gitleaks` (**no leaks found**) + full pytest suite (**1221 passed, 11 skipped** in 120.54s)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated `_FakePlugin` test helper for `AppContext` signature**
- **Found during:** Task 1 verification
- **Issue:** `AppContext.__init__` accepts `save_settings`, not `persist_settings`, and `feature_registry` is attached separately.
- **Fix:** Updated `_FakePlugin` in `tests/unit/test_safe_mode.py` to pass `save_settings` and assign `self._ctx.feature_registry`.
- **Files modified:** `tests/unit/test_safe_mode.py`
- **Commit:** `80793aa`

## Known Stubs

None.

## Self-Check: PASSED

- `py_modules/features/safe_mode.py` exists
- `tests/unit/test_safe_mode.py` exists
- Commit `80793aa` is an ancestor of `HEAD`
- All 12 unit tests, `ruff`, `mypy`, `gitleaks`, and full pre-commit pytest suite passed
