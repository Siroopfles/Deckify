---
phase: 45-safe-mode-recovery-layout-portability-live-verification
plan: 02
subsystem: backup-layout-portability
tags: [backup, layout-profile, portability, security, sha256, safe-02]
dependency_graph:
  requires: []
  provides:
    - "VALID_BACKUP_SCOPES ('full', 'layout')"
    - "LAYOUT_PROFILE_SETTING_KEYS allow-list (including TV Split-View keys)"
    - "LAYOUT_PROTECTED_LOCAL_KEYS (hardware + redacted keys)"
    - "_sanitize_ui_state helper for optional steam_menu_position (1..9)"
    - "ProfileBackupManager scope='layout' export, preview, and restore"
  affects:
    - py_modules/features/backup.py
    - tests/unit/test_backup.py
tech_stack:
  added: []
  patterns:
    - "Strict allow-list filtering on layout profile export and import"
    - "Reused SHA-256 + hmac.compare_digest verification, O_NOFOLLOW/S_ISREG/10 MB cap, _write_json_0600, and pre-import safety backup"
key_files:
  created: []
  modified:
    - py_modules/features/backup.py
    - tests/unit/test_backup.py
decisions:
  - "Extended existing ProfileBackupManager v2 in place with scope='full'|'layout' instead of creating a parallel module (per D-05)."
  - "Always create a pre-import safety backup when restoring a scope='layout' profile, even in merge mode."
  - "Keep PRESERVED_LOCAL_SETTING_KEYS untouched for scope='full' so full-profile backups remain 100% backward compatible."
  - "Invalid scope values and tampered checksums are rejected cleanly across create, preview, and restore."
metrics:
  tasks: 2
  commits: 1
  plan_head_before: f599fa21b288d837f1a50f33deee1861069f5264
  plan_head_after: 80793aaffc61132e95d0f6bf529560ca3ef0fc8c
  completed: "2026-12-14"
status: complete
---

# Phase 45 Plan 02: Layout & Device Profile Portability Summary

Extended `py_modules/features/backup.py` v2 in place with `scope="layout"` (`Layout & Device Profile`) export, preview, and restore while reusing all existing checksum, redaction, symlink-guard, and atomic-write security controls (`SAFE-02`).

## Changes Made

### Task 1: Extend `ProfileBackupManager` v2 with `scope="layout"`, allow-list, and `ui_state`
- Added `VALID_BACKUP_SCOPES = ("full", "layout")`.
- Added `LAYOUT_PROFILE_SETTING_KEYS` covering Overlay / TV Mini-HUD, TV Split-View (`tv_auto_activate_mode`, `tv_layout_override`, `tv_visualizer_enabled`, `tv_visualizer_style`, `tv_burnin_guard_enabled`), Theme / Language / Hints / Notifications, Chords & Navigation, and `pinned_playlists`.
- Added `LAYOUT_PROTECTED_LOCAL_KEYS` protecting `dock_target_sink`, `dock_auto_switch_enabled`, `dock_respect_bluetooth`, `dock_pause_on_undock`, `offline_storage_path`, `audio_backend`, `device_name`, `device_name_customized`, `scopes_version`, unioned with `REDACTED_SETTING_KEYS`.
- Added `_sanitize_ui_state()` validating optional `steam_menu_position` as an integer (excluding `bool`) in `1..9` and dropping unknown keys.
- Extended `create_backup(..., scope="full", ui_state=None)`:
  - Validates `scope in VALID_BACKUP_SCOPES`.
  - `scope="layout"` exports only allow-listed layout keys (excluding protected/redacted keys, EQ, game profiles, lyrics offsets, and listening stats), attaches sanitized `ui_state` when present, defaults tag to `layout`, computes SHA-256, and writes atomically with `0o600` via `_write_json_0600`.
  - `scope="full"` keeps existing behavior verbatim plus `"scope": "full"`.
- Extended `list_backups()` to expose `"scope"` per entry (defaulting legacy entries without `scope` to `"full"`).
- Extended `preview_profile_backup()` to recognize `scope` (legacy `None` -> `"full"`, invalid rejected), returning `changed_layout_keys` (`{key, current, incoming}` diffs), `protected_local_keys`, and sanitized `ui_state` for layout backups.
- Extended `restore_backup()` to verify checksum/version via `hmac.compare_digest`, always create a pre-import safety backup for `scope="layout"`, apply only sanitized allow-listed keys, explicitly preserve all `LAYOUT_PROTECTED_LOCAL_KEYS`, leave `lyrics_offsets` and `listening_stats` untouched, and return `applied_ui_state` and `ignored_keys`.

### Task 2: Comprehensive Unit Tests (`tests/unit/test_backup.py`)
- `test_layout_backup_allow_list_tv_keys_and_checksum`: verifies allow-list, TV layout keys inclusion, protected/redacted/non-layout exclusion, SHA-256 checksum, `ui_state`, and `list_backups` scope reporting.
- `test_sanitize_ui_state_drops_invalid_values_and_unknown_keys`: verifies range `1..9`, rejects `bool`, `str`, `float`, `None`, out-of-range ints, and unknown keys.
- `test_layout_preview_and_restore_ignore_injected_protected_keys_and_sync_ui_state`: verifies `changed_layout_keys` diffs, `protected_local_keys`, pre-import safety backup creation, `applied_ui_state` round-trip, `ignored_keys`, and preservation of injected `access_token`, `ha_webhook_token`, `dock_target_sink`, `offline_storage_path`, `audio_backend`, and `eq_preset`.
- `test_layout_tamper_rejected_invalid_scope_rejected_and_legacy_defaults_to_full`: verifies invalid `scope` rejection, tampered layout checksum rejection (`checksum_mismatch`), and legacy v2 backup (no `scope`) defaulting to `"full"`.

## Verification

- `py -m pytest tests/unit/test_backup.py -x`: **13 passed, 1 skipped** (symlink test on Windows), 0 failed.
- Full pre-commit pytest suite (run during commit): **1221 passed, 11 skipped**, 0 failed; `gitleaks` scanned ~60.5 KB, **no leaks found**.
- `py -m ruff check py_modules/features/backup.py tests/unit/test_backup.py`: **All checks passed!**
- `py -m mypy py_modules/features/backup.py`: 0 new errors (1 pre-existing error at line 518 in untouched `_is_existing_safe_offline_dir`: incompatible assignment `None` to `str`).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Annotated `summary` dict in `create_backup` layout branch**
- **Found during:** mypy verification after Task 2
- **Issue:** Adding the `layout` branch before the `full` branch caused mypy to infer `summary: dict[str, int]`, flagging `listening_hours: float` in the existing `full` branch.
- **Fix:** Annotated `summary: dict[str, int | float]` in the `layout` branch.
- **Files modified:** `py_modules/features/backup.py`

### Notable Commit Detail (Shared Worktree Race)
- Because Plan 45-01 and Plan 45-02 executed in parallel in the same working tree, our staged changes (`py_modules/features/backup.py` and `tests/unit/test_backup.py`) were committed together with Plan 45-01 in commit `80793aaffc61132e95d0f6bf529560ca3ef0fc8c` (`feat(45-01): add diagnostic-gated Safe Mode runner and snapshot recovery`).
- Commit history was not rewritten. All Plan 45-02 changes are present in `80793aaf` and no unrelated files (e.g. `settings.json`) were staged or committed.

## Self-Check: PASSED

- `py_modules/features/backup.py` exists and committed in `80793aaf`.
- `tests/unit/test_backup.py` exists and committed in `80793aaf`.
- `45-02-SUMMARY.md` created.
