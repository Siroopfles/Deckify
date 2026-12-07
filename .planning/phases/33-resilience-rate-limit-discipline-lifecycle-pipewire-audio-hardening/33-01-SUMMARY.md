---
phase: 33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening
plan: 01
subsystem: core-resilience-contracts
tags: [resilience, circuit-breaker, rpc-envelope, contracts, codegen, cdp]
status: complete
requires:
  - phase: 32-contract-codegen-authoritative-state-machines-storage-modernization
    provides: Pure-stdlib contract SSOT + codegen pipeline, SettingsV2, StorageService
provides:
  - Uniform { ok, data, error: { code, message, retryable } } RPC envelope and @rpc_safe decorator
  - 3-domain CircuitBreaker registry (spotify_api, lrclib, steam_cdp) with jittered exponential backoff and Retry-After
  - Secret redaction for Bearer, Authorization, access_token, and refresh_token
  - Updated StatusResponse.device_name, AudioSettings.auto_pause_on_sink_loss, and AudioSettings.normalisation_gain_type contracts + codegen
affects: [33-02, 33-03, 33-04, 33-05, 33-06]
tech-stack:
  added: []
  patterns:
    - "3-state CircuitBreaker (closed -> open -> half_open -> closed) with equal jitter (0.8..1.2) and Retry-After override"
    - "@rpc_safe sync/async decorator with asyncio.CancelledError propagation and regex secret redaction"
key-files:
  created:
    - py_modules/core/circuit_breaker.py
    - tests/unit/test_resilience_phase33.py
  modified:
    - py_modules/contracts/common.py
    - py_modules/contracts/playback.py
    - py_modules/contracts/settings.py
    - contracts/common.schema.json
    - contracts/playback.schema.json
    - contracts/settings.schema.json
    - src/contracts/rpc.ts
    - src/contracts/settingsMeta.ts
    - src/contracts/validators.ts
    - py_modules/integrations/cdp/client.py
    - tests/unit/test_settings_v2_migration.py
decisions:
  - "@rpc_safe preserves raw/legacy return values on success while wrapping unhandled exceptions in { ok: False, data: None, error: { code, message, retryable } }"
  - "evaluate_with_registry in py_modules/integrations/cdp/client.py guards CDP calls with get_breaker('steam_cdp') and records failure on None or exception"
metrics:
  duration: 7min
  completed: "2026-12-04"
commits: 3
plan_head_before: b151b2dddf71a05f6ae5176e4a5529368fa30c65
plan_head_after: 429bbcc814250d133e1650d5b9b42c48280d39ba
actuals:
  tokens: 7349
  tasks: 3
  commits: 3
requirements-completed: [RESIL-01]
---

# Phase 33 Plan 01: Resilience Foundation & Contract Extensions Summary

Uniform `{ ok, data, error: { code, message, retryable } }` RPC error envelope, 3-domain `CircuitBreaker` (`spotify_api`, `lrclib`, `steam_cdp`) with secret redaction, and regenerated Phase 33 contracts (`device_name`, `auto_pause_on_sink_loss`, `normalisation_gain_type`).

## Task Commits

1. **Task 1: Extend contracts & run codegen** — `a0757e8` (`feat(33-01): extend contracts and regenerate codegen artifacts`)
2. **Task 2: Implement CircuitBreaker, @rpc_safe, and secret redaction** — `a1f8df1` (`feat(33-01): add CircuitBreaker, @rpc_safe envelope, and secret redaction`)
3. **Task 3: Wire steam_cdp CircuitBreaker into CDP client** — `429bbcc` (`feat(33-01): wire steam_cdp CircuitBreaker into CDP client`)

## Verification

- `py scripts/codegen.py --check` passed with 0 drifted files.
- `py -m unittest tests/unit/test_resilience_phase33.py tests/unit/test_codegen_contracts.py tests/unit/test_settings_v2_migration.py tests/test_cdp_bridge.py`: 38 tests passed.
- Full pre-commit suite on Task 3 (`tsc --noEmit`, `vitest run`, and 899 Python unit tests): passed.

## Deviations from Plan

None - plan executed as written.

## Known Stubs

None.

## Self-Check: PASSED

- `py_modules/core/circuit_breaker.py` exists and imports only Python stdlib modules.
- `tests/unit/test_resilience_phase33.py` exists and passes all 7 unit tests.
- Commits `a0757e8`, `a1f8df1`, and `429bbcc` exist on `HEAD`.
