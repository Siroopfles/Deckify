---
phase: 34-security-privacy-decky-store-compliance-github-environment
plan: 02
subsystem: security-privacy
tags: [logging, redaction, privacy, factory-reset, uninstall, stdlib]
requires:
  - phase: 32-contracts-state-machine-settings-storage
    provides: StorageService SQLite WAL lifecycle and SettingsV2 defaults
provides:
  - Central rotating logging with RedactingFilter and correlation ID ContextVar
  - Local user data inventory and async factory_reset service
  - Cache-clearing default uninstall.sh with TTY-gated --purge cleanup
affects: [34-03, 34-04, SettingsTab, diagnostics]
tech-stack:
  added: []
  patterns:
    - "RedactingFilter formats record.getMessage() and clears record.args before disk write"
    - "factory_reset releases StorageService handles via set_active_storage(None) before unlinking deckify.db*"
    - "uninstall.sh gates interactive purge prompts behind [ -t 0 ] for non-blocking CI"
key-files:
  created:
    - py_modules/core/logging.py
    - py_modules/core/privacy.py
    - tests/unit/test_logging_redaction.py
    - tests/unit/test_privacy_reset.py
  modified:
    - uninstall.sh
    - tests/test_uninstall.py
key-decisions:
  - "Used pure Python stdlib regexes in RedactingFilter covering Bearer headers, JSON/key-value secrets, and OAuth query params"
  - "Preserved symlinked ~/.cache/deckify roots in factory_reset by clearing inner directory entries via os.scandir"
  - "Combined $INSTALL_DIR and $HOME/.cache/deckify in a single sudo rm -rf -- call in uninstall.sh to preserve service-recovery semantics"
patterns-established:
  - "CorrelationIdFilter + RedactingFilter attached to RotatingFileHandler (5 MB x 3 backups, 0o600)"
requirements-completed: [PRIV-01]
status: complete
commits: 3
plan_head_before: 967d915b2dc0d3d615589b8d2c029858682043aa
plan_head_after: 078986dadbec91eb0f0dce293ca352eac70b6e30
actuals:
  tokens: 6646
  tasks: 3
  commits: 3
metrics:
  duration: 8min
  completed_date: "2026-12-06"
---

# Phase 34 Plan 02: Rotating Log Redaction, Factory Reset & Uninstall Cleanup Summary

**Implemented pure-stdlib `RedactingFilter` rotating logging, `factory_reset` storage/cache teardown, and `uninstall.sh` default cache removal with TTY-gated `--purge`.**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-06T12:35:10Z
- **Completed:** 2026-12-06T12:42:55Z
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments

- Created `py_modules/core/logging.py` with `correlation_id_var`, `new_correlation_id`, `redact_text`, `CorrelationIdFilter`, `RedactingFilter` (formatting `record.getMessage()` and clearing `record.args` to prevent `%s`-formatted secret leaks), and `setup_logging` (`RotatingFileHandler`, 5 MB × 3 backups, `0o600` permissions).
- Created `py_modules/core/privacy.py` with `get_local_data_inventory` and `factory_reset(plugin, preserve_backups=True|False)` that stops runtime polling/engine, closes `StorageService` and clears `set_active_storage(None)`, removes `tokens.json`, `settings.json`, `settings.json.v1.bak`, `deckify.db*`, clears `~/.cache/deckify/` contents while preserving symlinked cache roots, and optionally removes `backups/`.
- Updated `uninstall.sh` to remove `$HOME/.cache/deckify` alongside `$INSTALL_DIR` on default uninstall while preserving user data, and added a `[ -t 0 ]`-gated interactive purge prompt when `--purge` is not passed.

## Task Commits

Each task was committed atomically:

1. **Task 1: Rotating logging with RedactingFilter and correlation IDs** — `c637ac2` (feat)
2. **Task 2: Privacy inventory and factory_reset service** — `a1f1763` (feat)
3. **Task 3: uninstall.sh default cache removal and TTY-gated purge** — `078986d` (feat)

## Files Created/Modified

- [py_modules/core/logging.py](file:///C:/Users/djdje/Deckify/py_modules/core/logging.py) — Central rotating logger, `CorrelationIdFilter`, `RedactingFilter`, `redact_text`, `setup_logging`.
- [py_modules/core/privacy.py](file:///C:/Users/djdje/Deckify/py_modules/core/privacy.py) — `get_local_data_inventory` and `factory_reset`.
- [uninstall.sh](file:///C:/Users/djdje/Deckify/uninstall.sh) — Default cache wipe + `[ -t 0 ]`-gated purge prompt.
- [tests/unit/test_logging_redaction.py](file:///C:/Users/djdje/Deckify/tests/unit/test_logging_redaction.py) — Unit tests for secret redaction, `%s` formatting, correlation IDs, and log rotation.
- [tests/unit/test_privacy_reset.py](file:///C:/Users/djdje/Deckify/tests/unit/test_privacy_reset.py) — Unit tests for inventory, `preserve_backups=True|False`, `StorageService` closure, and idempotency.
- [tests/test_uninstall.py](file:///C:/Users/djdje/Deckify/tests/test_uninstall.py) — Updated tests verifying cache removal and user-data preservation on default uninstall.

## Decisions Made

- Used pure Python stdlib regexes in `RedactingFilter` covering Bearer headers, JSON/key-value secrets (`access_token`, `refresh_token`, `code_verifier`, `client_secret`, `spotify_client_id`), and OAuth query params (`?code=`, `&code_verifier=`).
- Preserved symlinked `~/.cache/deckify` roots in `factory_reset` by clearing inner directory entries via `os.scandir` instead of unlinking the root directory itself.
- Combined `$INSTALL_DIR` and `$HOME/.cache/deckify` in a single `sudo rm -rf --` call in `uninstall.sh` so existing service-recovery error handling remains exact.

## Deviations from Plan

None - plan executed exactly as written.

## Verification

- `py -m unittest tests/unit/test_logging_redaction.py tests/unit/test_privacy_reset.py tests/test_uninstall.py -v` — 16 tests ran, all passed (`OK`).
- Full pre-commit suite ran on each task commit (`944 tests`, `OK`).

## Self-Check: PASSED

- All 6 created/modified files exist on disk.
- All 3 task commits (`c637ac2`, `a1f1763`, `078986d`) are ancestors of `HEAD`.
