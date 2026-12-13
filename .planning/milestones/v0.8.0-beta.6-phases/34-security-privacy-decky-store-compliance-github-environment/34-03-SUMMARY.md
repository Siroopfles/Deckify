---
phase: 34-security-privacy-decky-store-compliance-github-environment
plan: 03
subsystem: privacy-compliance
tags: [diagnostics, privacy, factory-reset, decky-store, sha256, stdlib, react]
requires:
  - phase: 34-01
    provides: resolve_safe_cache_path and REDACTED_SETTING_KEYS
  - phase: 34-02
    provides: setup_logging, redact_text, and factory_reset service
  - phase: 34-07
    provides: spawn_deck_subprocess_env and sanitized subprocess conventions
provides:
  - Anonymized 0o600 Diagnostics Zip export (export_diagnostics_zip) with manifest
  - SettingsTab PrivacyDiagnosticsCard with 1-click Diagnostics Zip and Factory Reset confirmation modal
  - Checksum-verified install.sh (SHA256SUMS.txt) and Decky Store compliance validator (scripts/check_decky_compliance.py)
affects: [34-04, 34-05, release, supportability, SettingsTab]
tech-stack:
  added: []
  patterns:
    - "Atomic 0o600 zip creation via zipfile.ZipFile(BytesIO) + atomic_write_bytes with redact_text() defense-in-depth"
    - "Focus-managed FactoryResetConfirmModal with preserveBackups toggle before invoking factory_reset RPC"
    - "Pre-extraction SHA256SUMS.txt verification in install.sh before stopping plugin_loader"
key-files:
  created:
    - src/features/settings/PrivacyDiagnosticsCard.tsx
    - scripts/check_decky_compliance.py
    - tests/unit/test_diagnostics_zip.py
    - tests/unit/test_decky_compliance.py
  modified:
    - py_modules/core/privacy.py
    - py_modules/core/settings_rpc.py
    - main.py
    - src/features/settings/SettingsTab.tsx
    - install.sh
key-decisions:
  - "Used atomic_write_bytes(..., mode=0o600) with in-memory ZipFile buffer for export_diagnostics_zip and applied redact_text() across logs, sanitized settings, state, and environment payloads"
  - "Mounted PrivacyDiagnosticsCard outside the backup feature gate in SettingsTab so privacy and diagnostics controls remain always accessible"
  - "Verified SHA256SUMS.txt contains a Deckify.tar.gz entry before running sha256sum -c --ignore-missing in install.sh"
patterns-established:
  - "All diagnostics bundles strip REDACTED_SETTING_KEYS and pass through redact_text() before zip serialization"
requirements-completed: [PRIV-01, REL-01]
status: complete
commits: 3
plan_head_before: 6bdacd879fe91bad89a46368e0c5f571220f3dfe
plan_head_after: 1eb7802768d9ecc7318aefa40287e6a02246e9bf
actuals:
  tokens: 10216
  tasks: 3
  commits: 3
metrics:
  duration: 6min
  completed: "2026-12-06"
---

# Phase 34 Plan 03: Diagnostics Zip, Privacy UI, Installer Checksum & Decky Compliance Summary

**Implemented anonymized `0o600` Diagnostics Zip export, wired `setup_logging`, `factory_reset`, and `export_diagnostics_zip` into `main.py` and `SettingsTab`, hardened `install.sh` with `SHA256SUMS.txt` verification, and added `scripts/check_decky_compliance.py`.**

## Performance

- **Duration:** 6 min
- **Started:** 2026-12-06T12:53:13Z
- **Completed:** 2026-12-06T12:58:36Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- Added `export_diagnostics_zip` to [py_modules/core/privacy.py](file:///C:/Users/djdje/Deckify/py_modules/core/privacy.py) creating `/home/deck/Downloads/deckify-diagnostics-<timestamp>.zip` atomically with `0o600` permissions containing redacted `logs/deckify.log` (and rotated logs), `settings.sanitized.json` (stripping `REDACTED_SETTING_KEYS`), `state.json` (`FeatureRegistry` + `PlaybackStateMachine` snapshot), and `environment.json` (SteamOS/Decky/PipeWire info).
- Wired `setup_logging` into `Plugin._main` in [main.py](file:///C:/Users/djdje/Deckify/main.py) and exposed `@rpc_safe` `factory_reset` and `export_diagnostics_zip` RPCs via [py_modules/core/settings_rpc.py](file:///C:/Users/djdje/Deckify/py_modules/core/settings_rpc.py).
- Created [src/features/settings/PrivacyDiagnosticsCard.tsx](file:///C:/Users/djdje/Deckify/src/features/settings/PrivacyDiagnosticsCard.tsx) with 1-click Diagnostics Zip export (displaying exact path, byte size, and manifest) and 1-click Factory Reset with a focus-managed `FactoryResetConfirmModal` and `preserveBackups` toggle, mounted in [src/features/settings/SettingsTab.tsx](file:///C:/Users/djdje/Deckify/src/features/settings/SettingsTab.tsx).
- Hardened [install.sh](file:///C:/Users/djdje/Deckify/install.sh) to download and verify `SHA256SUMS.txt` before stopping `plugin_loader` or extracting `Deckify.tar.gz`, while preserving user data directories across upgrades.
- Created [scripts/check_decky_compliance.py](file:///C:/Users/djdje/Deckify/scripts/check_decky_compliance.py) validating `plugin.json`, `package.json`, `pnpm-lock.yaml` (`lockfileVersion: '9.0'`), `LICENSE`, and absence of `bin/py_modules/`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Add export_diagnostics_zip and wire logging, factory_reset, and diagnostics RPCs** — `14e8082` (feat)
2. **Task 2: Create PrivacyDiagnosticsCard.tsx and mount in SettingsTab.tsx** — `38a1666` (feat)
3. **Task 3: Harden install.sh with SHA256SUMS.txt verification and add scripts/check_decky_compliance.py** — `1eb7802` (feat)

## Files Created/Modified

- [py_modules/core/privacy.py](file:///C:/Users/djdje/Deckify/py_modules/core/privacy.py) — `export_diagnostics_zip` and log/settings/state/environment sanitization helpers
- [py_modules/core/settings_rpc.py](file:///C:/Users/djdje/Deckify/py_modules/core/settings_rpc.py) — `factory_reset` and `export_diagnostics_zip` RPC handlers
- [main.py](file:///C:/Users/djdje/Deckify/main.py) — `setup_logging` initialization in `_main` and `@rpc_safe` `factory_reset` / `export_diagnostics_zip` endpoints
- [src/features/settings/PrivacyDiagnosticsCard.tsx](file:///C:/Users/djdje/Deckify/src/features/settings/PrivacyDiagnosticsCard.tsx) — `PrivacyDiagnosticsCard` and `FactoryResetConfirmModal`
- [src/features/settings/SettingsTab.tsx](file:///C:/Users/djdje/Deckify/src/features/settings/SettingsTab.tsx) — Mounted `<PrivacyDiagnosticsCard />`
- [install.sh](file:///C:/Users/djdje/Deckify/install.sh) — `SHA256SUMS.txt` download and `sha256sum -c` verification prior to service stop/extract
- [scripts/check_decky_compliance.py](file:///C:/Users/djdje/Deckify/scripts/check_decky_compliance.py) — Decky Store compliance validator (`--check`, `--tag`)
- [tests/unit/test_diagnostics_zip.py](file:///C:/Users/djdje/Deckify/tests/unit/test_diagnostics_zip.py) — Unit tests for `export_diagnostics_zip` permissions, redaction, and manifest
- [tests/unit/test_decky_compliance.py](file:///C:/Users/djdje/Deckify/tests/unit/test_decky_compliance.py) — Unit tests for Decky Store compliance validator

## Decisions Made

- Used `atomic_write_bytes(..., mode=0o600)` with an in-memory `zipfile.ZipFile` buffer for `export_diagnostics_zip` and applied `redact_text()` across logs, sanitized settings, state, and environment payloads.
- Mounted `PrivacyDiagnosticsCard` outside the `backup` feature gate in `SettingsTab.tsx` so privacy and diagnostics controls remain accessible even if backups are disabled.
- Verified `SHA256SUMS.txt` contains a `Deckify.tar.gz` entry before running `sha256sum -c --ignore-missing` in `install.sh`.

## Deviations from Plan

None - plan executed exactly as written.

## Verification

- `py -m unittest tests/unit/test_diagnostics_zip.py -v` — 2 tests passed (`OK`)
- `pnpm run typecheck; pnpm run lint; pnpm test` — `tsc --noEmit` exited 0, `eslint` exited 0, 40 Vitest test files (507 tests) passed
- `py scripts/check_decky_compliance.py --check; py -m unittest tests/unit/test_decky_compliance.py -v` — compliance check passed, 5 tests passed (`OK`)
- Full pre-commit suite (958 Python `unittest` tests + Rollup build) passed on commit `1eb7802`

## Known Stubs

None.

## Self-Check: PASSED

- `src/features/settings/PrivacyDiagnosticsCard.tsx` — FOUND
- `scripts/check_decky_compliance.py` — FOUND
- `tests/unit/test_diagnostics_zip.py` — FOUND
- `tests/unit/test_decky_compliance.py` — FOUND
- `14e8082` — FOUND (ancestor of HEAD)
- `38a1666` — FOUND (ancestor of HEAD)
- `1eb7802` — FOUND (ancestor of HEAD)
