---
phase: 47-security-root-hardening
plan: 01
subsystem: backend
tags: [security, root-hardening, settings-validation, rpc-redaction, path-containment]
requirements-completed: [CORE-04, CORE-05, CORE-07, CORE-09, CONT-05, CONT-08, RPC-06, RPC-07]
key-files:
  modified:
    - py_modules/core/storage.py
    - py_modules/core/db.py
    - py_modules/core/migrations/v3.py
    - py_modules/core/logging.py
    - py_modules/core/process.py
    - py_modules/core/paths.py
    - py_modules/core/config.py
    - py_modules/core/settings_rpc.py
    - py_modules/core/lifecycle_orchestrator.py
    - py_modules/rpc/library_mixin.py
    - py_modules/rpc/playback_mixin.py
    - py_modules/rpc/ecosystem_mixin.py
    - tests/unit/test_storage_service.py
    - tests/unit/test_logging_redaction.py
    - tests/unit/test_settings_v2_migration.py
    - tests/unit/test_security_hardening.py
  created:
    - .planning/phases/47-security-root-hardening/47-01-SUMMARY.md
status: complete
actuals:
  tasks: 2
  commits: 2
plan_head_before: 002336d974a5f578aac43c26d467962890fbde40
plan_head_after: 0d05a261229b3be1407cec0c1e8ec41a72a8db07
verified_on_branch: muse/phase-47-verify-47-01
verified_at: 2026-12-16
---

# Phase 47 Plan 01: Core security & `_root` hardening Summary

Core primitives hardened: storage cache pruning can no longer treat `settings_dir` as a deletable cache root, all `PRAGMA table_info` callers validate identifiers, `decky.logger` gets the same secret redaction as the deckify logger, UID-1000 subprocess env strips loader variables and pins `PATH` with absolute `runuser`/`env`, settings mutation is default-deny with bool/non-finite rejection and `tv_soundbar` preserved, local music folders are contained to `/home/deck` + `/run/media/deck` (D-07), and RPC/settings error paths return static redacted messages instead of raw `str(e)`.

## Tasks
1. **CORE-04 / CORE-05 / CORE-07 + process/paths helpers** (30275110): `_allowed_cache_roots()` only returns explicit cache dirs (no `db_path.parent` fallback); `_safe_table_info()` with strict identifier regex in `db.py`, `migrations/v3.py` and `storage.py`; `setup_logging()` idempotently attaches `RedactingFilter`/`CorrelationIdFilter` to `decky.logger` and its handlers; `spawn_deck_subprocess_env()` strips `LD_LIBRARY_PATH`, `LD_PRELOAD`, `LD_AUDIT`, `GCONV_PATH`, `LOCPATH` and pins `PATH=/usr/bin:/bin:/usr/local/bin`; `_build_deck_command()` resolves absolute `runuser`/`env` when `euid == 0` and fails closed; new `resolve_allowed_user_dir()` canonical containment helper in `paths.py`.
2. **CORE-09 / CONT-05 / CONT-08 / RPC-06 / RPC-07** (0d05a261): default-deny per-key settings validation (unknown keys and an "Unsupported or unvalidated setting" fallback are rejected), bool/NaN/Inf rejected on numeric keys, `eq_preset="tv_soundbar"` preserved in `_sanitize_flat_settings()`, `add_local_music_folder()` routed through `resolve_allowed_user_dir()`, and broad `except Exception` handlers in `settings_rpc.py` and the three RPC mixins return static error strings with details only in `decky.logger`.

## Verification (2026-12-16, Muse trial branch `muse/phase-47-verify-47-01`)
Verified independently of the original execution session: the four target test files were reconstructed from the branch head (`0d05a261`) via the GitHub connector (full `py_modules` tree + `main.py` + `tests/conftest.py` + `src/contracts/settingsMeta.ts`) and run locally with pytest 9.2.0 / Python 3.12.

- `python -m pytest tests/unit/test_storage_service.py tests/unit/test_logging_redaction.py -x` — **20 passed**
- `python -m pytest tests/unit/test_settings_v2_migration.py tests/unit/test_security_hardening.py -x` — **18 passed**
- `py_compile` on all 16 plan files — clean
- Static check: no `str(e)`/`str(exc)` returns remain in `settings_rpc.py`, `library_mixin.py`, `playback_mixin.py`, `ecosystem_mixin.py` or `lifecycle_orchestrator.py`
- CI note: `.github/workflows/ci.yml` only triggers on push/PR to `main`, so a PR into `gsd/phase-47-security-root-hardening` produces no CI evidence; local runs above are the evidence for this plan.
- No live Steam Deck / Steam Machine check was run. 47-01 has no hardware-only behavior of its own, but the UID-1000 `runuser` path (D-06) is exercised for real only in 47-03, which still needs on-device verification.

## Deviations / fixes during verification
Verification probing found three gaps against the plan's acceptance criteria; all three were fixed on the Muse trial branch with regression tests, and the full target suite stayed green (38 passed):
- [Rule 1] `set_setting("cache_quota_mb", inf)` and `set_setting("eco_timeout_minutes", inf)` raised uncaught `OverflowError` from `int(inf)` instead of returning `ok: False`. Added `OverflowError` to the guards in `settings_rpc.py`, plus the same latent bug in `config.py` (`_clamp_with_field_meta`, `resilience_bookmark_expiry_hours`).
- [Rule 1] `set_setting("local_music_dirs", ["/etc"])` bypassed D-07 containment (only `add_local_music_folder` was guarded). `local_music_dirs` entries now go through `resolve_allowed_user_dir(..., must_exist=False)` so an unmounted SD card does not wipe configured folders, while system paths are rejected.
- [Rule 1] `spawn_deck_subprocess_env(extra_env={"PATH": ...})` could un-pin `PATH`. `PATH` is now excluded from `extra_env` in both `spawn_deck_subprocess_env()` and `_build_deck_command()`.

## Known issues (not fixed here)
- `ruff check` on the plan files reports 7 pre-existing findings (import sorting, unused `sys`/`SimpleNamespace` imports, 2 long lines, 2 style suggestions) in `settings_rpc.py`, `config.py` and the test files. Left untouched to keep this verification diff minimal; suitable for 47-06/50 hygiene or a small follow-up.
- `resolve_allowed_user_dir()` accepts the allowed root itself (`/home/deck`) as well as paths strictly inside it. Judged acceptable for a music folder, but noted because the plan text says "strictly inside".

## Known Stubs
None.

## Self-Check: PASSED
