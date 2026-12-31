---
phase: 53-backend-silent-breakages-audio-pipewire-hardening
plan: 02
subsystem: backend-audio-supervision
tags: [supervisor, resilience, socket-permissions, pipewire, volume-fader, audio-03, audio-04]
requires: []
provides:
  - "TaskSupervisor._resolve_supervisor() supporting both _plugin and plugin attributes (and _ctx.supervisor)"
  - "Module-level register_supervised_process() and unregister_supervised_process() helpers for Wave 2 subprocess registration"
  - "Logged _send_group_signal() failures in py_modules/core/supervisor.py"
  - "Fail-closed UID-1000 deck chown (_chown_deck_socket) + 0o600 enforcement on every LibrespotEventServer.start()"
  - "Hardened set_pa_volume_percent() using _build_deck_command() and resolve_spotify_sink_input_ids()"
  - "Consistent 100.0 baseline across VolumeFader.__init__, effective_volume, and _emit_state()"
affects:
  - py_modules/core/supervisor.py
  - py_modules/core/resilience.py
  - py_modules/domains/playback/volume.py
  - py_modules/domains/playback/volume_fader.py
tech-stack:
  added: []
  patterns:
    - "Pure-stdlib UID-1000 deck socket ownership enforcement via pwd.getpwnam('deck') and os.chown"
    - "Centralized PipeWire sink-input allowlist parsing via resolve_spotify_sink_input_ids with shell=False"
key-files:
  created: []
  modified:
    - py_modules/core/supervisor.py
    - py_modules/core/resilience.py
    - py_modules/domains/playback/volume.py
    - py_modules/domains/playback/volume_fader.py
    - tests/unit/test_supervisor.py
    - tests/unit/test_task_supervisor.py
    - tests/unit/test_resilience.py
    - tests/unit/test_volume.py
key-decisions:
  - "Used git commit --only for Tasks 2 and 3 to avoid sweeping concurrent Wave 1 sibling staged files into 53-02 commits."
  - "Patched resilience module object directly via patch.object in test_resilience.py so mocks bind reliably under the local decky sys.modules shim."
  - "Updated legacy test_effective_volume_with_boosted_pa_volume to assert the new consistent 100.0 baseline instead of the removed 150.0 baseline."
metrics:
  duration: "~6m"
  completed: "2026-12-31"
status: complete
commits: 3
plan_head_before: 4778f353c545df204dc1cb1599786336130080d4
plan_head_after: 55a9cc12
---

# Phase 53 Plan 02: TaskSupervisor, Socket Permissions & VolumeFader Hardening Summary

Hardened `TaskSupervisor` process resolution/signal logging with module-level registration helpers (`AUDIO-03`), enforced `0o600` + fail-closed UID-1000 `deck` socket ownership on `LibrespotEventServer`, and refactored `set_pa_volume_percent()` + `VolumeFader`'s `100.0` baseline (`AUDIO-04`).

## Tasks Completed

| Task | Name | Commit | Key Files |
| ---- | ---- | ------ | --------- |
| 1 | Harden TaskSupervisor resolution, group-signal logging, and process registration helpers | `57e0069e` | `py_modules/core/supervisor.py`, `tests/unit/test_supervisor.py`, `tests/unit/test_task_supervisor.py` |
| 2 | Enforce 0o600 and fail-closed UID-1000 deck chown in LibrespotEventServer | `d3fcb45f` | `py_modules/core/resilience.py`, `tests/unit/test_resilience.py` |
| 3 | Harden set_pa_volume_percent() and fix VolumeFader 100% baseline | `55a9cc12` | `py_modules/domains/playback/volume.py`, `py_modules/domains/playback/volume_fader.py`, `tests/unit/test_volume.py` |

## What Was Built

1. **TaskSupervisor (`py_modules/core/supervisor.py`)**
   - Updated `_resolve_supervisor(target)` to inspect both `_plugin` and `plugin` attributes (checking `_supervisor` and `_ctx.supervisor` on whichever is present).
   - Replaced the silent `pass` in `_send_group_signal(proc, sig)` on `(ProcessLookupError, PermissionError, OSError)` with a `decky.logger.debug(...)` log recording `sig`, `pid`, and the exception.
   - Added module-level helpers `register_supervised_process(target, proc)` and `unregister_supervised_process(target, proc)` with safe no-op handling when no supervisor is attached or `proc is None`.
   - Added unit tests in `tests/unit/test_supervisor.py` and `tests/unit/test_task_supervisor.py`.

2. **LibrespotEventServer (`py_modules/core/resilience.py`)**
   - Added stdlib-only `_chown_deck_socket(sock_path: str) -> bool` using `pwd.getpwnam("deck")` and `os.chown(...)` guarded by `os.geteuid() == 0` and non-POSIX checks.
   - Logged a fail-closed warning and returned `False` on `(KeyError, PermissionError, OSError)` without crashing the event loop.
   - Invoked `_chown_deck_socket(self.sock_path)` immediately after `os.chmod(self.sock_path, 0o600)` inside `LibrespotEventServer.start()` on every bind and watchdog restart.
   - Added unit tests in `tests/unit/test_resilience.py` covering initial start, restart, success, `OSError`, and `KeyError`.

3. **Volume & VolumeFader (`py_modules/domains/playback/volume.py`, `py_modules/domains/playback/volume_fader.py`)**
   - Refactored `set_pa_volume_percent()` to build both `pactl list sink-inputs` and `pactl set-sink-input-volume` commands via `_build_deck_command()` with `shell=False`, and delegated sink-input matching to `resolve_spotify_sink_input_ids(result.stdout, pids={str(pid)})`.
   - Replaced `150.0 if getattr(..., "_pa_volume_boosted", False) else 100.0` with `100.0` at all 3 sites in `VolumeFader`: `__init__`, `effective_volume`, and `_emit_state()`.
   - Updated `test_effective_volume_with_boosted_pa_volume` and added `test_set_pa_volume_percent_uses_build_deck_command_and_excludes_steam_ui` in `tests/unit/test_volume.py`.

## Verification Results

- `python3 -m pytest tests/unit/test_supervisor.py tests/unit/test_task_supervisor.py -x` -> **14 passed** (5.21s)
- `python3 -m pytest tests/unit/test_resilience.py -x` -> **21 passed** (3.44s)
- `python3 -m pytest tests/unit/test_volume.py -x` -> **74 passed** (10.08s)
- `python3 scripts/check_file_size.py` -> **File-size budget check passed.**
- `python3 scripts/check_import_layering.py` -> **Import-layering check passed.**
- `ruff check py_modules/core/supervisor.py py_modules/core/resilience.py py_modules/domains/playback/volume.py py_modules/domains/playback/volume_fader.py` -> **All checks passed!**
- Pre-commit hooks (gitleaks, bandit, pytest contract/unit) passed on all 3 commits (`57e0069e`: 115 passed, `d3fcb45f`: 118 passed, `55a9cc12`: 171 passed).

## Deviations from Plan

### Minor Test Updates & Concurrent Wave 1 Commit Note
- **1. Legacy boosted baseline test updated:** `tests/unit/test_volume.py::TestVolumeFader::test_effective_volume_with_boosted_pa_volume` previously asserted the old buggy `150.0` baseline. Updated it to verify the consistent `100.0` baseline across `__init__`, `effective_volume`, and `_emit_state()`.
- **2. Shared git index during parallel Wave 1 Task 1 commit:** Because sibling Wave 1 executors ran concurrently on the same working tree, Task 1's `git commit` (`57e0069e`) swept in files that a sibling executor (53-01) had already staged in the index (including `tests/contract/test_settings_validators_complete.py`, which passed on retry). Tasks 2 and 3 used `git commit --only <files>` to keep commits strictly scoped to 53-02 files.

## Threat Model Mitigations

- **T-53-02 (`supervisor.py`):** `_resolve_supervisor()` checks both `_plugin` and `plugin`, `register_supervised_process()` / `unregister_supervised_process()` track child processes, and `_send_group_signal()` logs `getpgid`/`killpg` failures.
- **T-53-03 (`resilience.py`):** `os.chmod(..., 0o600)` + fail-closed `_chown_deck_socket()` run on every `LibrespotEventServer.start()` bind/restart.
- **T-53-04 (`volume.py`):** `set_pa_volume_percent()` uses `_build_deck_command()` (`shell=False`, `LD_LIBRARY_PATH` stripped) and `resolve_spotify_sink_input_ids()` allowlist.
- **T-53-SC (Supply chain):** Pure-stdlib Python only; no packages installed.

## Self-Check: PASSED
- All modified files exist and pass pytest, file-size, import-layering, and ruff checks.
- All 3 plan commits (`57e0069e`, `d3fcb45f`, `55a9cc12`) are reachable from `HEAD`.
