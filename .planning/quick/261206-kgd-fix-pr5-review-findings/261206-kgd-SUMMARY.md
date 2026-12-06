---
quick_id: 261206-kgd
slug: fix-pr5-review-findings
status: complete
completed: 2026-12-06
---

# Quick Task 261206-kgd Summary: Fix all PR #5 review findings (Low to Critical)

## Changes Applied
- **`py_modules/core/logging.py` & `tests/unit/test_logging_redaction.py`:** Added `SecureRotatingFileHandler` (`0o600` on `_open()` and `doRollover()`), `RedactingFormatter` (redacts secrets in exception tracebacks), CodeQL-clean test variable names, and rollover/traceback redaction tests.
- **`py_modules/core/privacy.py`:** Replaced Bandit `B110` `except Exception: pass` blocks with `decky.logger.debug(...)`, routed `_collect_pactl_info_sync()` through `_build_deck_command(["pactl", "info"])` for UID 1000 privilege drop, and re-initialized `StorageService` after live `factory_reset` (`paths is None`).
- **`py_modules/core/circuit_breaker.py`, `py_modules/core/resilience.py`, `py_modules/core/supervisor.py`:** Resolved Bandit Low/Medium findings (`# nosec B311` on non-cryptographic jitter, `# nosec B404` on `TimeoutExpired` import, replaced `assert` with explicit `RuntimeError` guards, replaced `B110` `except Exception: pass` with `decky.logger.debug(...)`).
- **`main.py`:** Fixed `DockAudioSwitcher` watchdog attribute `_task` → `_monitor_task`.
- **`py_modules/contracts/rpc.py` & generated contracts:** Added `local_device_name: str | None = None` to `DevicesResult` and ran `py scripts/codegen.py`.
- **`src/features/library/AlbumsTab.tsx`:** Persisted `activeAlbumRadioController` across renders without breaking React-free Vitest unit tests.
- **`.github/workflows/ci.yml` & `.github/workflows/release.yml`:** Added `continue-on-error: true` on `upload-sarif` for fork PRs, and rebased `CHANGELOG.md` onto `origin/main` before pushing during releases.

## Verification
- `bandit -c .bandit.yaml py_modules/core/logging.py py_modules/core/privacy.py py_modules/core/circuit_breaker.py py_modules/core/resilience.py py_modules/core/supervisor.py`: 0 issues (0 High, 0 Medium, 0 Low).
- Targeted Python tests (`test_logging_redaction.py`, `test_privacy_reset.py`, `test_diagnostics_zip.py`, `test_task_supervisor.py`, `test_resilience_phase33.py`, `test_github_env.py`, `test_codegen_contracts.py`): 32/32 OK.
- `pnpm run lint` (0 errors), `pnpm run typecheck` (exit 0), `pnpm test` (40 files, 507 tests passed), `pnpm run build` (exit 0).
