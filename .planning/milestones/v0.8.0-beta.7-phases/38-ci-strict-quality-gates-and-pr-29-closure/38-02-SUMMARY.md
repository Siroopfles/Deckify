---
phase: 38-ci-strict-quality-gates-and-pr-29-closure
plan: 02
subsystem: backend-typing
tags: [mypy, strict-typing, pyproject, contracts, core, ci-02]
requires:
  - "38-01"
provides:
  - "Scoped explicit mypy strict flags for py_modules.contracts.* and py_modules.core.* without override leak"
  - "Zero mypy errors across all 24 files in py_modules/contracts and py_modules/core"
  - "Explicit re-exports for decky and DECK_HOME from decky_shim.py and config.py"
affects:
  - ".github/workflows/ci.yml"
  - "py_modules/contracts"
  - "py_modules/core"
tech-stack:
  added: []
  patterns:
    - "Explicit per-module strict mypy flags in [[tool.mypy.overrides]]"
    - "Global follow_imports = 'silent' so mypy checks only target packages without silencing explicit checks on other packages"
key-files:
  created: []
  modified:
    - pyproject.toml
    - py_modules/contracts/common.py
    - py_modules/contracts/features.py
    - py_modules/core/circuit_breaker.py
    - py_modules/core/config.py
    - py_modules/core/decky_shim.py
    - py_modules/core/feature_registry.py
    - py_modules/core/logging.py
    - py_modules/core/privacy.py
    - py_modules/core/process.py
    - py_modules/core/resilience.py
    - py_modules/core/settings_rpc.py
    - py_modules/core/storage.py
    - py_modules/core/subsystems.py
decisions:
  - "Moved warn_redundant_casts = true to global [tool.mypy] because mypy rejects it as a per-module override flag."
  - "Set follow_imports = 'silent' in [tool.mypy] so `mypy py_modules/contracts py_modules/core` exits 0 without failing on 63 pre-existing errors in transitively imported domains/features/integrations modules, while keeping explicit `mypy py_modules/domains/...` checks active."
  - "Did not modify app_context.py, deprecation.py, or supervisor.py because adding explicit __all__ in decky_shim.py and using --platform linux resolved their errors cleanly."
metrics:
  tasks_completed: 3
  tasks_total: 3
  files_modified: 14
  commits: 1
  commit_hashes:
    - "17dfa80"
status: complete
---

# Phase 38 Plan 02: Scoped mypy Strict Flags & Core/Contracts Typing Summary

Replaced the leaking `strict = true` override in `pyproject.toml` with equivalent explicit strict flags scoped to `py_modules.contracts.*` and `py_modules.core.*`, and resolved all mypy errors across the 24 source files in `py_modules/contracts` and `py_modules/core` with zero runtime behavior changes.

## What Changed

- **`pyproject.toml`:**
  - Replaced `strict = true` in `[[tool.mypy.overrides]]` for `["py_modules.contracts.*", "py_modules.core.*"]` with the 12 per-module strict flags (`disallow_any_generics`, `disallow_subclassing_any`, `disallow_untyped_calls`, `disallow_untyped_defs`, `disallow_incomplete_defs`, `check_untyped_defs`, `disallow_untyped_decorators`, `warn_unused_ignores`, `warn_return_any`, `no_implicit_reexport`, `strict_equality`, `extra_checks`).
  - Moved `warn_redundant_casts = true` to global `[tool.mypy]` to eliminate mypy's per-module config warning while keeping the full 13-flag strict set active on `contracts.*` and `core.*`.
  - Added `follow_imports = "silent"` to global `[tool.mypy]` so running `mypy py_modules/contracts py_modules/core` checks all 24 target files strictly without failing on 63 unrelated non-strict errors in transitively imported `domains/`, `features/`, and `integrations/` modules. Explicitly targeting `py_modules/domains/library/discovery.py` still reports its 7 real non-strict errors (no leaked strict errors, not silenced).
- **`py_modules/contracts/` (2 files):**
  - `common.py`: Typed `contract(*, passthrough: bool = False) -> Callable[[_T], _T]` with `TypeVar("_T", bound=type[Any])`.
  - `features.py`: Typed `FeatureStatus.to_dict(self) -> dict[str, Any]`.
- **`py_modules/core/` (11 modified files):**
  - `decky_shim.py`: Added `__all__` exporting `decky`, `DECK_USER`, `DECK_UID`, `DECK_HOME`, `PULSE_SERVER`, `DBUS_SESSION_BUS_ADDRESS`, `XDG_RUNTIME_DIR`, `strip_ld_library_path`, `_VALID_USERNAME_RE`, `_async_noop`; typed `_async_noop` and `decky: Any`; removed stale `# type: ignore[import-not-found]`.
  - `config.py`: Re-exported `DECK_HOME as DECK_HOME` and `decky as decky` (sorted for ruff `I001`); annotated `DEFAULT_CHORD_BINDINGS` and helper/load/save/guardrail functions; wrapped `_validate_chord_bindings` signature to obey `E501`.
  - `circuit_breaker.py`: Cast `jittered` to `float` to clear `[no-any-return]`.
  - `feature_registry.py`: Typed `set_enabled` (`dict[str, Any]`) and `get_statuses` (`list[dict[str, Any]]`).
  - `logging.py`: Removed stale `# type: ignore[override]` and typed `SecureRotatingFileHandler._open(self) -> Any`.
  - `privacy.py`: Extracted `int` byte-count variables before dict construction and guarded `ctx is not None` before reading `ctx.services`.
  - `process.py`: Annotated `_exec_impl`, `_exec`, `spawn_deck_subprocess_env`, and `_build_deck_command`.
  - `storage.py`: Parameterized `dict[str, Any]` annotations, typed `__exit__`, narrowed `raw.get("days")`, and guarded `int(cur.lastrowid or 0)`.
  - `subsystems.py`: Annotated `plugin: Any` and used `cast(Any, ...)` for untyped `DockAudioSwitcher`/`SoundtrackManager` constructors (no `# type: ignore`).
  - `resilience.py`: Added `from typing import Any` and complete parameter/return/generic annotations across all 30+ sites; cast `compute_watchdog_backoff` return value to `float`.
  - `settings_rpc.py`: Added `from typing import Any` and complete annotations for all RPC handlers and inner `_run()` helpers with typed `res: dict[str, Any]` returns.

## Verification Results

- `mypy --platform linux py_modules/contracts py_modules/core` → **exit 0** (`Success: no issues found in 24 source files`)
- `mypy --platform linux py_modules/domains/library/discovery.py` → **exit 1** (`Found 7 errors in 1 file`, proving strict flags do not leak and `domains/` is still checked when explicitly requested)
- `ruff check py_modules/contracts py_modules/core` → **exit 0** (`All checks passed!`)
- `python -m pytest tests/unit/test_app_context.py tests/unit/test_feature_registry.py tests/unit/test_deprecation.py tests/unit/test_storage_service.py tests/unit/test_resilience.py tests/unit/test_resilience_phase33.py tests/unit/test_logging_redaction.py tests/unit/test_privacy_reset.py` → **exit 0** (`56 passed, 1 warning in 2.48s`)
- Pre-commit hook suite (gitleaks, bandit, codegen:check, full unit pytest) → **passed** (`850 passed, 8 skipped`)

## Commits

- `17dfa80`: `fix(38-02): scope mypy strict flags and type contracts/core` (14 files changed, +178/-123)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `warn_redundant_casts` rejected in per-module override**
- **Found during:** Task 1 verification
- **Issue:** mypy warned that `warn_redundant_casts` can only be set in the global `[tool.mypy]` section.
- **Fix:** Moved `warn_redundant_casts = true` to `[tool.mypy]` while keeping all 12 other strict flags in `[[tool.mypy.overrides]]`.
- **Files modified:** `pyproject.toml`
- **Commit:** `17dfa80`

**2. [Rule 3 - Blocking] Transitive import errors in `domains/`, `features/`, `integrations/`**
- **Found during:** Task 3 full-target verification
- **Issue:** Running `mypy --platform linux py_modules/contracts py_modules/core` without `--follow-imports=silent` reported 63 pre-existing errors in transitively imported modules outside Plan 38-02's scope.
- **Fix:** Added `follow_imports = "silent"` to `[tool.mypy]` so checking `contracts` and `core` exits 0 without silencing explicit checks on `domains/`/`features/`/`integrations/`.
- **Files modified:** `pyproject.toml`
- **Commit:** `17dfa80`

## Self-Check: PASSED

- All 14 modified files committed cleanly in `17dfa80` with `git commit --only` (isolated from concurrent Wave 2 agents).
- `mypy --platform linux py_modules/contracts py_modules/core` exits 0.
- `ruff check py_modules/contracts py_modules/core` exits 0.
- Core pytest suite passes (56/56); pre-commit full unit suite passes (850 passed, 8 skipped).
