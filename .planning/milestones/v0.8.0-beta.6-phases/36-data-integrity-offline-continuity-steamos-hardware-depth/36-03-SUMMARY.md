---
phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
plan: 03
subsystem: backup
tags: [python, backup, sha256, portability, path-traversal, steam-deck, steam-machine]

requires:
  - phase: 34-security-privacy-cicd
    provides: resolve_safe_cache_path, 0o600 atomic JSON write patterns
provides:
  - Backup schema v2 envelope with canonical SHA-256 checksums (`BACKUP_SCHEMA_VERSION = 2`, `_compute_backup_sha256`)
  - Cross-device hardware field preservation (`PRESERVED_LOCAL_SETTING_KEYS`) and uninstalled game soundtrack retention
  - `~/Downloads` export/list/preview/restore support with `resolve_safe_cache_path`, `O_NOFOLLOW`, and `MAX_BACKUP_BYTES` guards
  - Two-stage `preview_profile_backup` and `restore_profile_backup` (Merge/Overwrite, pre-import safety backup, `allow_unverified` override)
affects: [settings_rpc, BackupManagerCard, phase-36-05]

tech-stack:
  added: []
  patterns:
    - "Canonical JSON SHA-256 envelope verification with constant-time hmac.compare_digest"
    - "O_NOFOLLOW + fstat size guard before JSON parsing for untrusted backup directories"
    - "with os.scandir(...) context manager for zero-FD-leak directory scanning"

key-files:
  created: []
  modified:
    - py_modules/features/backup.py
    - tests/test_backup.py

key-decisions:
  - "Preserved existing restore_backup signature for backwards compatibility while adding restore_profile_backup(filename, mode, source, allow_unverified, ...) and export_profile_backup alias"
  - "Enforced BACKUP_SCHEMA_VERSION == 2 and valid SHA-256 by default, requiring explicit allow_unverified=True ('Import Anyway') for legacy v1 or tampered archives"

patterns-established:
  - "Two-stage backup import: preview_profile_backup -> restore_profile_backup with automatic pre-import safety backup on replace or allow_unverified"

requirements-completed: [DATA-04]

coverage:
  - id: D1
    description: "Backup v2 envelope with schema_version=2, source_device, and canonical SHA-256 checksum"
    requirement: "DATA-04"
    verification:
      - kind: unit
        ref: "tests/test_backup.py#test_v2_envelope_and_sha256_determinism"
        status: pass
    human_judgment: false
  - id: D2
    description: "Cross-device hardware field preservation and uninstalled game soundtrack profile retention"
    requirement: "DATA-04"
    verification:
      - kind: unit
        ref: "tests/test_backup.py#test_cross_device_hardware_fields_preserved_and_uninstalled_profiles_kept"
        status: pass
    human_judgment: false
  - id: D3
    description: "Safe ~/Downloads export, list, preview, restore, and path-traversal/symlink guards"
    requirement: "DATA-04"
    verification:
      - kind: unit
        ref: "tests/test_backup.py#test_downloads_source_export_list_preview_restore_and_traversal_guard"
        status: pass
    human_judgment: false
  - id: D4
    description: "Pre-import preview, checksum/version mismatch rejection, and Import Anyway override with pre-import safety backup and clamping"
    requirement: "DATA-04"
    verification:
      - kind: unit
        ref: "tests/test_backup.py#test_tampered_or_version_mismatched_backup_rejected_unless_allow_unverified"
        status: pass
    human_judgment: false

duration: 8min
completed: 2026-12-07
status: complete
---

# Phase 36 Plan 03: Portable Checksummed Backups v2 Summary

**Upgraded `ProfileBackupManager` to schema v2 with canonical SHA-256 checksums, Steam Deck ↔ Steam Machine hardware-field preservation, `~/Downloads` path-safe IO, pre-import preview diffs, Merge/Overwrite modes with automatic pre-import safety backups, and explicit `allow_unverified` override.**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-07T06:59:13Z
- **Completed:** 2026-12-07T07:07:00Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- Added `BACKUP_SCHEMA_VERSION = 2`, `source_device` detection via `detect_host_hardware_label()`, and `_compute_backup_sha256()` canonical JSON SHA-256 signing/verification (`D-11`).
- Extended `PRESERVED_LOCAL_SETTING_KEYS` with all target hardware fields (`dock_target_sink`, `dock_auto_switch_enabled`, `dock_respect_bluetooth`, `dock_pause_on_undock`, `offline_storage_path`, `device_name`, `device_name_customized`, `tv_auto_activate_mode`, `tv_layout_override`, `audio_backend`) while keeping all `game_audio_profiles` even for uninstalled games (`D-09`, `D-12`).
- Added `source="backups" | "downloads"` support to `create_backup`/`export_profile_backup`, `list_backups`, `preview_profile_backup`, `restore_backup`/`restore_profile_backup`, and `delete_backup` using `resolve_safe_cache_path`, `O_NOFOLLOW`, `MAX_BACKUP_BYTES`, and `with os.scandir(...)` (`D-12`, fixing `ResourceWarning`).
- Implemented `preview_profile_backup()` and `restore_profile_backup(..., allow_unverified=False)` with automatic `pre-import` safety backups on `replace` or `allow_unverified=True` and full value clamping/sanitization (`D-10`, `D-11`).

## Files Created/Modified
- `py_modules/features/backup.py` - Schema v2 envelope, SHA-256 verification, `~/Downloads` support, `preview_profile_backup`, Merge/Overwrite + `allow_unverified` restore, hardware preservation, and `scandir` context manager fix.
- `tests/test_backup.py` - Updated existing fixtures to v2 and added unit tests for v2/SHA-256, hardware preservation, uninstalled profiles, `~/Downloads` traversal/symlink guards, preview diffs, tampered/version-mismatched rejection, and `allow_unverified` override.

## Decisions Made
- Kept `restore_backup(filename, current_settings, mode, ...)` backwards-compatible for existing callers while adding `restore_profile_backup(filename, mode, source, allow_unverified, ...)` and `export_profile_backup = create_backup`.

## Deviations from Plan
None - plan executed as written.

## Issues Encountered
None.

## Verification
- `python3 -W error::ResourceWarning -m unittest tests/test_backup.py tests/unit/test_paths_guard.py -v` — 21 tests passed, 0 failures, 0 `ResourceWarning`s.

## Self-Check: PASSED
- `py_modules/features/backup.py`: FOUND
- `tests/test_backup.py`: FOUND
- `.planning/phases/36-data-integrity-offline-continuity-steamos-hardware-depth/36-03-SUMMARY.md`: FOUND
