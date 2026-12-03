---
phase: "32"
slug: "contracts-playback-fsm-settings-schema-unified-storage"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-03"
---

# Phase 32 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest `5.1.0` (frontend) + Python `unittest` stdlib (backend) |
| **Config file** | `package.json`, `tsconfig.json`, `eslint.config.js` |
| **Quick run command** | `pnpm test -- --reporter=dot` / `py -m unittest discover -s tests/unit -p "test_*.py"` |
| **Full suite command** | `pnpm run codegen:check && pnpm run lint && pnpm run typecheck && pnpm test && pnpm run build && py -m unittest discover -s tests -p "test_*.py"` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `pnpm run typecheck && pnpm test` (frontend) or `py -m unittest tests/unit/test_*.py` (backend)
- **After every plan wave:** Run `pnpm run codegen:check && pnpm run lint && pnpm run typecheck && pnpm test && pnpm run build && py -m unittest discover -s tests -p "test_*.py"`
- **Before `/gsd-verify-work`:** Full suite must be green + Steam Machine live verification (`scripts/steam-machine-test.ps1 -Build` + CDP verify)
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 32-01-01 | 01 | 1 | DATA-03 | T-32-01 | Atomic `temp + fsync + os.replace` with `0o600` perms; no 0-byte truncation | unit | `py -m unittest tests/unit/test_atomic_io.py` | ❌ W0 | ⬜ pending |
| 32-02-01 | 02 | 1 | CONTRACT-01 | T-32-02 | Valibot strict in dev/Vitest, warn+passthrough in prod | contract + unit | `pnpm run codegen:check && pnpm test -- src/core/rpcClient.test.ts` | ❌ W0 | ⬜ pending |
| 32-03-01 | 03 | 2 | STATE-01 | — | Monotonic `seq`, engine-dependent priority, `device_scope`, intent window | unit | `py -m unittest tests/unit/test_playback_fsm.py` | ❌ W0 | ⬜ pending |
| 32-04-01 | 04 | 2 | SETTINGS-01, ENG-04 | T-32-03 | `v1 -> v2` migration, `.v1.bak`, `tokens.json` (`0o600`), deduplicated warnings | unit | `py -m unittest tests/unit/test_settings_v2_migration.py tests/unit/test_deprecation.py` | ❌ W0 | ⬜ pending |
| 32-05-01 | 05 | 2 | STORAGE-01 | T-32-04 | SQLite WAL + `quick_check` quarantine + parameterized queries + bounded eviction | unit + integration | `py -m unittest tests/unit/test_storage_service.py` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `pnpm add valibot` — install Valibot 1.5.0 runtime validator
- [ ] `tests/unit/test_atomic_io.py` — covers `DATA-03`
- [ ] `tests/unit/test_codegen_contracts.py` & `src/core/rpcClient.test.ts` — covers `CONTRACT-01`
- [ ] `tests/unit/test_playback_fsm.py` — covers `STATE-01`
- [ ] `tests/unit/test_settings_v2_migration.py` — covers `SETTINGS-01`
- [ ] `tests/unit/test_deprecation.py` — covers `ENG-04`
- [ ] `tests/unit/test_storage_service.py` — covers `STORAGE-01`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Status pill (`reconnecting`/`offline`/`error`) & `SETTINGS_META` controls in SteamOS GamepadUI | STATE-01, SETTINGS-01 | Live CEF rendering & controller focus | Deploy via `scripts/steam-machine-test.ps1 -Build` and run `scripts/steam-cdp-verify.mjs` |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
