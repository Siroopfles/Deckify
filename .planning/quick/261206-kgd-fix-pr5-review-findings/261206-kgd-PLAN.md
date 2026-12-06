---
phase: quick
plan: 261206-kgd
type: execute
wave: 1
depends_on: []
files_modified:
  - py_modules/core/logging.py
  - py_modules/core/privacy.py
  - py_modules/core/circuit_breaker.py
  - py_modules/core/resilience.py
  - py_modules/core/supervisor.py
  - py_modules/contracts/rpc.py
  - src/contracts/validators.ts
  - main.py
  - src/features/library/AlbumsTab.tsx
  - .github/workflows/ci.yml
  - .github/workflows/release.yml
  - tests/unit/test_logging_redaction.py
autonomous: true
must_haves:
  truths:
    - "SecureRotatingFileHandler enforces 0o600 permissions on initial open and every doRollover()"
    - "RedactingFormatter scrubs secrets from exception tracebacks (exc_text) as well as log messages"
    - "_collect_pactl_info_sync uses build_deck_command(['pactl', 'info']) for UID 1000 privilege drop"
    - "factory_reset cleanly re-initializes StorageService when plugin is active"
    - "All 24 PR #5 review findings (Low to Critical from devloai[bot] and github-advanced-security[bot]) are resolved"
---

# Quick Task 261206-kgd: Fix all PR #5 review findings (Low to Critical)

## Tasks

1. **Harden logging rollover permissions, exception traceback redaction, and CodeQL test hygiene:**
   - `py_modules/core/logging.py`: Add `SecureRotatingFileHandler` (`0o600` on `_open` & `doRollover`) and `RedactingFormatter`.
   - `tests/unit/test_logging_redaction.py`: Rename dummy test tokens to avoid CodeQL false-positives and add rollover + traceback redaction test.

2. **Resolve Bandit Low/Medium findings & privacy.py security/post-reset gaps:**
   - `py_modules/core/circuit_breaker.py`, `py_modules/core/resilience.py`: Annotate non-cryptographic jitter `# nosec B311`.
   - `py_modules/core/supervisor.py`: Annotate `import subprocess  # nosec B404` and replace `assert` with explicit `RuntimeError` guards (`B101`).
   - `py_modules/core/privacy.py`: Replace `B110` `except Exception: pass` with `decky.logger.debug(...)`, route `pactl info` via `build_deck_command`, and re-initialize `StorageService` on `plugin` after `factory_reset`.

3. **Fix remaining PR #5 bugs in main.py, contracts, AlbumsTab.tsx, ci.yml, and release.yml:**
   - `main.py`: Fix `DockAudioSwitcher` watchdog attribute `_task` -> `_monitor_task`.
   - `py_modules/contracts/rpc.py` + `scripts/codegen.py`: Add `local_device_name: str | None = None` to `DevicesResult`.
   - `src/features/library/AlbumsTab.tsx`: Replace render-local `let activeController` with `useRef` + unmount abort cleanup.
   - `.github/workflows/ci.yml`: Add `continue-on-error: true` on `upload-sarif` for fork PRs.
   - `.github/workflows/release.yml`: Rebase/commit `CHANGELOG.md` onto `origin/main` before pushing.
