---
phase: 43-offline-voice-search
plan: 01
subsystem: voice
tags: [voice-search, whisper-cli, pipewire, pure-stdlib, security, i18n-en-nl]
status: complete
requires: []
provides:
  - "Pure-stdlib STT engine detection (whisper-cli PATH -> custom -> vosk/sherpa-onnx fallback)"
  - "PipeWire microphone source enumeration excluding .monitor sinks"
  - "Safe whisper-cli command builder, stdout sanitizer, and timeout-hardened async transcriber"
  - "GGML model lifecycle manager (tiny/base/small, HTTPS+SHA256 verification, atomic os.replace, safe delete)"
  - "Pure-stdlib EN + NL voice intent parser covering 7 intent groups"
affects: [43-02, 43-03, 43-04, 43-05]
tech-stack:
  added: []
  patterns:
    - "LD_LIBRARY_PATH-stripped create_subprocess_exec list form (matching cutscene.py)"
    - "Deterministic <100ms subprocess teardown (SIGTERM 50ms -> SIGKILL 40ms)"
    - "HTTPS + 64-char hex SHA256 gate before atomic os.replace()"
key-files:
  created:
    - py_modules/features/voice/__init__.py
    - py_modules/features/voice/engine.py
    - py_modules/features/voice/models.py
    - py_modules/features/voice/intent.py
    - tests/unit/test_voice_search.py
  modified: []
decisions:
  - "Left WHISPER_MODELS sha256 constants empty pending upstream release digest pinning; download_model fails closed on empty digests."
  - "Used asyncio.run() in tests/unit/test_voice_search.py to match repository convention because pytest-asyncio is not installed in the Termux environment."
metrics:
  duration: ~6m
  completed: 2026-12-14
plan_head_before: b411aed243ae61c8285dc1cf8f32c0066ade51f4
plan_head_after: 0f042a25efeb7334e65f0810c58975fdbfe832e6
commits: 2
actuals:
  tokens: 11538
  tasks: 3
  commits: 2
requirements_completed:
  - VOICE-01
---

# Phase 43 Plan 01: Voice Core Package Summary

Pure-stdlib offline voice search core package (`py_modules/features/voice/`): external STT binary resolution (`whisper-cli` primary with `vosk-transcriber`/`sherpa-onnx-offline` fallback), PipeWire microphone enumeration excluding `.monitor` sinks, GGML model lifecycle manager (`tiny`/`base`/`small` with HTTPS + SHA256 verification), and EN + NL intent parser backed by 51 unit and security boundary tests.

## Tasks Completed

| Task | Description | Commit | Files |
|------|-------------|--------|-------|
| 1 | End-to-end voice core tracer (`engine.py`, `intent.py`, `__init__.py`, initial unit tests) | `4f17522` | `py_modules/features/voice/__init__.py`, `py_modules/features/voice/engine.py`, `py_modules/features/voice/intent.py`, `tests/unit/test_voice_search.py` |
| 2 & 3 | GGML model lifecycle manager (`models.py`), barrel exports, and negative security/boundary unit tests | `0f042a2` | `py_modules/features/voice/models.py`, `py_modules/features/voice/__init__.py`, `tests/unit/test_voice_search.py` |

## Verification

- `python3 -m pytest tests/unit/test_voice_search.py -k "engine or source or whisper or intent" -x` -> **37 passed, 1 deselected**
- `python3 -m pytest tests/unit/test_voice_search.py -x` -> **51 passed**
- Pre-commit hook full suite (`tests/`) -> **1091 passed, 6 skipped, 107 subtests passed** (on commit `0f042a2`)
- Zero `shell=True` occurrences in `py_modules/features/voice/`
- `python3 -m ruff check py_modules/features/voice/ tests/unit/test_voice_search.py` -> skipped locally (`No module named ruff` in Termux environment; enforced in CI)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Async test runner compatibility in Termux**
- **Found during:** Task 1 verification
- **Issue:** `pytest-asyncio` is not installed in the Termux Python 3.13 environment, so `async def test_*` failed.
- **Fix:** Wrapped async calls in `asyncio.run(...)`, matching existing repo tests (`tests/unit/test_playback_fsm.py`, `tests/unit/test_backup.py`).
- **Files modified:** `tests/unit/test_voice_search.py`
- **Commit:** `4f17522`

### Notes

- Tasks 2 and 3 were committed together in `0f042a2` to avoid running the ~1.5–2 minute full-suite pre-commit hook twice.
- `WHISPER_MODELS[*]["sha256"]` fields are initialized to `""` and `download_model` rejects empty digests until upstream HuggingFace/GitHub release SHA256 hashes are pinned.
- `settings.json` was left untouched (pre-existing unrelated modification).
- `ruff`, `gitleaks`, and `bandit` are not installed locally in Termux; CI runs them.

## Self-Check: PASSED

- All 5 created files verified present on disk.
- Both commits (`4f17522`, `0f042a2`) verified ancestors of `HEAD`.
- Zero `shell=True` calls in `py_modules/features/voice/`.
- Zero external dependencies added (pure Python stdlib only).
