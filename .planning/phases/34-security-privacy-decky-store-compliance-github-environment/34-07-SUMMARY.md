---
phase: 34-security-privacy-decky-store-compliance-github-environment
plan: 07
subsystem: security
tags: [oauth, pkce, subprocess, ld-library-path, sec-01, bandit]
requires:
  - phase: 31
    provides: decomposed oauth_server.py, device.py, system.py, rpcClient.ts, QuickAccessMenu.tsx
  - phase: 32
    provides: RPC contract codegen pipeline (contracts/rpc.py -> src/contracts/)
provides:
  - Dual-mode OAuth server (127.0.0.1 default, 0.0.0.0 QR-only with 240s timeout and state cleanup)
  - End-to-end mode='qr' wiring from QuickAccessMenu.tsx to oauth_server.py
  - Sanitized openssl subprocess environment and documented root poweroff boundaries
  - Unit tests in tests/unit/test_security_hardening.py
affects: [auth, oauth, security, qam, rpc-contracts]
tech-stack:
  added: []
  patterns:
    - "Default-localhost OAuth binding with explicit time-bounded QR LAN mode"
    - "spawn_deck_subprocess_env() for non-root helper subprocesses + # nosec B603 B607 rationale comments"
key-files:
  created:
    - tests/unit/test_security_hardening.py
  modified:
    - py_modules/integrations/spotify/oauth_server.py
    - main.py
    - py_modules/contracts/rpc.py
    - src/core/rpcClient.ts
    - src/app/qam/QuickAccessMenu.tsx
    - py_modules/domains/audio/device.py
    - py_modules/integrations/steam/system.py
    - tests/test_device_and_engine.py
    - tests/test_py_modules.py
decisions:
  - "start_oauth(mode='local') binds 127.0.0.1 by default; mode='qr' binds 0.0.0.0 with 240s auto-shutdown and clears _oauth_state/_pkce_verifier in _stop_oauth_server()"
  - "_ensure_ssl_cert() passes env=spawn_deck_subprocess_env() to openssl and intentional root systemctl poweroff calls use shell=False with # nosec B603 B607 rationale comments"
metrics:
  duration: 8min
  completed: 2026-12-06
status: complete
commits: 2
plan_head_before: 5e07ef1096793edaae94440c78cd174a62150af5
plan_head_after: 0e81a05592b769548b3d211552b5e003378f94d4
actuals:
  tokens: 4505
  tasks: 2
  commits: 2
requirements-completed: [SEC-01]
---

# Phase 34 Plan 07: OAuth Bind Hardening & Subprocess Audit Summary

Hardened OAuth/PKCE network binding to default to `127.0.0.1`, wired `mode="qr"` end-to-end from `QuickAccessMenu.tsx` to `oauth_server.py` with a 240s auto-shutdown timer, and completed the `_root` subprocess `LD_LIBRARY_PATH` sanitization and `# nosec` audit.

## Tasks Completed

| Task | Name | Commit | Key Files |
|------|------|--------|-----------|
| 1 | Harden oauth_server.py with 127.0.0.1 default bind, QR-only 0.0.0.0 bind, 240s auto-shutdown timer, and wire mode='qr' end-to-end | `11a3f4c` | `py_modules/integrations/spotify/oauth_server.py`, `main.py`, `py_modules/contracts/rpc.py`, `src/core/rpcClient.ts`, `src/app/qam/QuickAccessMenu.tsx`, `tests/unit/test_security_hardening.py` |
| 2 | Complete _root least-privilege subprocess audit in device.py and system.py | `0e81a05` | `py_modules/domains/audio/device.py`, `py_modules/integrations/steam/system.py`, `tests/unit/test_security_hardening.py`, `tests/test_device_and_engine.py`, `tests/test_py_modules.py` |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated existing `shutdown_system_sync` mock assertions for explicit `shell=False`**
- **Found during:** Task 2 pre-commit test run
- **Issue:** `tests/test_device_and_engine.py:88` and `tests/test_py_modules.py:378` asserted `mock_popen.assert_called_once_with(["systemctl", "poweroff"])` without `shell=False`.
- **Fix:** Updated both mock assertions to `mock_popen.assert_called_once_with(["systemctl", "poweroff"], shell=False)`.
- **Files modified:** `tests/test_device_and_engine.py`, `tests/test_py_modules.py`
- **Commit:** `0e81a05`

## Verification

- `py -m unittest tests/unit/test_security_hardening.py -v` — 7 tests passed (`OK`)
- `py scripts/codegen.py --check` — `Contract check passed (0 drifted files).`
- `pnpm run typecheck` — `tsc --noEmit` exited with code 0
- Full pre-commit suite (ESLint, Vitest, and 951 Python `unittest` tests) passed on commit `0e81a05`

## Self-Check: PASSED

- `tests/unit/test_security_hardening.py`: FOUND
- `11a3f4c`: FOUND in `HEAD`
- `0e81a05`: FOUND in `HEAD`
