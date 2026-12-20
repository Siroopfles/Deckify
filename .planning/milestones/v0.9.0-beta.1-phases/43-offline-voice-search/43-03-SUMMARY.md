---
phase: 43-offline-voice-search
plan: 03
subsystem: voice
tags: [voice-search, pipewire, parec, privacy, volume-ducking, offline-fallback]
status: complete
requires:
  - 43-01
provides:
  - "PipeWire parec microphone recorder with silence auto-stop, 8s hard timeout, <100ms teardown, and 0o600 temp WAV cleanup"
  - "VoiceSearchService orchestrator with opt-in gate, VolumeFader 'voice' ducking, smart EN/NL routing, and Phase 40 local_music offline fallback"
  - "Privacy regression tests enforcing zero-transcript logging and Diagnostics Zip exclusion"
affects: [43-04, 43-05]
tech-stack:
  added: []
  patterns:
    - "Reuses cutscene.compute_pcm_dbfs and engine.build_sanitized_env / validate_mic_source"
    - "Deterministic <100ms subprocess teardown (SIGTERM 50ms -> SIGKILL 40ms)"
    - "tempfile.mkstemp + os.fchmod(fd, 0o600) inside temp_voice_wav() context manager with unconditional unlink"
    - "VolumeFader.set_duck_reason('voice', True/False) wrapped in try/finally"
key-files:
  created:
    - py_modules/features/voice/recorder.py
    - py_modules/features/voice/service.py
    - tests/unit/test_voice_search_service.py
  modified: []
decisions:
  - "Combined Tasks 1, 2, and 3 into a single atomic commit (855af44) to avoid running the ~2.5 minute full-suite pre-commit hook multiple times."
  - "Used asyncio.run() in tests/unit/test_voice_search_service.py to match repository convention because pytest-asyncio is not installed in Termux."
metrics:
  duration: ~5m
  completed: 2026-12-14
plan_head_before: 3e7d805c3dcb77566cb85021cc9d1b63932a1db4
plan_head_after: 855af44945be7af0737c02409bf1d9907c8ed14c
commits: 1
actuals:
  tokens: 13471
  tasks: 3
  commits: 1
requirements_completed:
  - VOICE-01
---

# Phase 43 Plan 03: Voice Recorder and Service Summary

PipeWire `parec` microphone recorder (`recorder.py`) and end-to-end `VoiceSearchService` orchestrator (`service.py`) with `0o600` temp WAV lifecycle and unconditional cleanup, `<100ms` deterministic shutdown, `VolumeFader` `"voice"` ducking, smart EN/NL routing (`play`/`speel` confident auto-play vs `SearchTab` fallback), Phase 40 `local_music` offline fallback, and strict zero-transcript logging / Diagnostics Zip exclusion verified by 24 unit and privacy tests.

## Tasks Completed

| Task | Description | Commit | Files |
|------|-------------|--------|-------|
| 1 | PipeWire `parec` `VoiceRecorder` with `compute_pcm_dbfs` reuse, silence auto-stop, 8s hard timeout, `<100ms` teardown, and `0o600` temp WAV cleanup | `855af44` | `py_modules/features/voice/recorder.py`, `tests/unit/test_voice_search_service.py` |
| 2 | `VoiceSearchService` with opt-in gate, `"voice"` ducking, tap-to-toggle, `source="chord"` propagation, EN/NL smart routing, and Phase 40 offline fallback | `855af44` | `py_modules/features/voice/service.py`, `tests/unit/test_voice_search_service.py` |
| 3 | Privacy audit tests — zero transcript logging and Diagnostics Zip exclusion | `855af44` | `tests/unit/test_voice_search_service.py` |

## Verification

- `python3 -m pytest tests/unit/test_voice_search_service.py -k "recorder or privacy" -x` -> **11 passed, 13 deselected**
- `python3 -m pytest tests/unit/test_voice_search_service.py -k "service or fallback" -x` -> **24 passed**
- `python3 -m pytest tests/unit/test_voice_search_service.py -x` -> **24 passed**
- Pre-commit hook (`gitleaks` + full pytest suite) on `855af44` -> **no leaks found; 1115 passed, 6 skipped, 107 subtests passed**
- `python3 -m ruff check py_modules/features/voice/recorder.py py_modules/features/voice/service.py tests/unit/test_voice_search_service.py` -> skipped locally (`No module named ruff` in Termux; enforced in CI)

## Deviations from Plan

### Notes

- Tasks 1, 2, and 3 were committed together in `855af44` to avoid repeating the ~2.5 minute full-suite pre-commit hook.
- Used `asyncio.run(...)` in `tests/unit/test_voice_search_service.py` because `pytest-asyncio` is not installed in the Termux Python 3.13 environment.
- `settings.json` (and pre-existing modified planning files) were left untouched.
- `ruff` is not installed locally in Termux; CI runs it.

## Self-Check: PASSED

- All 3 created files (`py_modules/features/voice/recorder.py`, `py_modules/features/voice/service.py`, `tests/unit/test_voice_search_service.py`) verified present on disk.
- Commit `855af44` verified ancestor of `HEAD`.
- Zero `shell=True` calls or raw transcript logging in `recorder.py` / `service.py`.
- Zero external dependencies added (pure Python stdlib only).
