---
phase: 45
slug: safe-mode-recovery-layout-portability-live-verification
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-12-14
---

# Phase 45 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `pytest` (`asyncio_mode = "auto"`, `--cov-fail-under=95`) + `vitest` (95% on `src/core/**`, `src/contracts/**`) |
| **Config file** | `pyproject.toml`, `vitest.config.ts` |
| **Quick run command** | `python3 -m pytest tests/unit/test_safe_mode.py tests/unit/test_backup.py -x` |
| **Full suite command** | `python3 -m ruff check py_modules main.py tests && python3 -m mypy py_modules main.py && python3 -m coverage run -m pytest tests/unit tests/contract && python3 -m coverage report -m && pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm run test:coverage && pnpm run build && pnpm run cdp:bundle` |
| **Estimated runtime** | ~60 seconds |

---

## Sampling Rate

- **After every task commit:** Run targeted pytest/vitest for touched modules + `ruff` / `tsc --noEmit`
- **After every plan wave:** Run full unit/contract suites + `codegen:check`
- **Before `/gsd-verify-work`:** Full suite must be green (95% Python & TS coverage, `ruff`, `mypy`, `eslint`, `build`, `cdp:bundle`) + live Steam Machine read-only verification
- **Max feedback latency:** 60 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 45-01-01 | 01 | 1 | SAFE-01 | T-45-01 | Pure-stdlib diagnostics use `redact_text()`, fixed-argv `pactl`, validate `feature_ids` against `OPTIONAL_FEATURE_IDS`, block healthy bulk disable unless `allow_override=True` | unit | `python3 -m pytest tests/unit/test_safe_mode.py -x` | ❌ W0 | ⬜ pending |
| 45-02-01 | 02 | 1 | SAFE-02 | T-45-02 | `backup.py` `scope="layout"` reuses SHA-256 `hmac.compare_digest`, `O_NOFOLLOW`, `S_ISREG`, 10 MB limit, `0o600` atomic writes, `REDACTED_SETTING_KEYS`, and `LAYOUT_PROTECTED_LOCAL_KEYS` | unit | `python3 -m pytest tests/unit/test_backup.py -x` | ✅ | ⬜ pending |
| 45-03-01 | 03 | 2 | SAFE-01, SAFE-02 | T-45-03 | `SettingsV2`, `RPC_SPECS`, `codegen`, `main.py` (`@rpc_safe`), `rpcClient.ts` aligned 1:1 with zero contract drift | contract | `pnpm run codegen:check && python3 -m pytest tests/contract/ -x` | ✅ | ⬜ pending |
| 45-03-02 | 03 | 2 | SAFE-01, SAFE-02 | — | 100% leaf-key parity across all 9 locales for `safeMode.*` and `layoutProfile.*` | unit | `pnpm exec vitest run src/i18n/i18n.test.ts` | ✅ | ⬜ pending |
| 45-04-01 | 04 | 3 | SAFE-01, SAFE-02 | T-45-04 | `SafeModeRecoveryCard`, QAM quarantine banner, and `BackupManagerCard` Layout export/import preview UI (no `flow-children="row"`, protected keys confirmation) | unit | `pnpm exec vitest run src/features/settings/SettingsTab.test.tsx src/app/qam/QuickAccessMenu.test.tsx` | ✅ | ⬜ pending |
| 45-05-01 | 05 | 4 | LIVE-01 | T-45-05 | Read-only `25-phase45-safe-mode-layout.mjs` CDP module + bundle rebuild + explicit `SKIP` reasons for unavailable hardware/destructive checks | cdp | `pnpm run cdp:bundle && node --check scripts/steam-cdp-verify.mjs` | ❌ W0 | ⬜ pending |
| 45-05-02 | 05 | 4 | LIVE-01 | T-45-05 | Full CI pyramid green + live Steam Machine read-only SSH/CDP verification | live | `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_safe_mode.py` — covers `SAFE-01` diagnostic runner, healthy-block guard, override, snapshot & 1-click restore
- [ ] `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs` — covers `LIVE-01` read-only CDP assertions + explicit `SKIP` reasons

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live Steam Machine hardware/service-dependent checks (microphone, Bluetooth headset, Flatpak install, destructive playlist cleaner) | LIVE-01 | Unavailable or destructive on live living-room device | Verify `25-phase45-safe-mode-layout.mjs` reports `SKIP` with explicit reason rather than faking `PASS` or mutating state |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verification commands
- [ ] Sampling rate continuity: no 3 consecutive tasks without automated verification
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter after verification RCT

**Approval:** pending
