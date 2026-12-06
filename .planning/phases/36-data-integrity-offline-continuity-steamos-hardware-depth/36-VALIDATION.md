---
phase: "36"
slug: "data-integrity-offline-continuity-steamos-hardware-depth"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-06"
---

# Phase 36 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest `5.1.0` (frontend) + Python `unittest` (backend, Python `3.14.0`) |
| **Config file** | `package.json` (`"test": "vitest run"`, `"test:python": "python3 -m unittest discover -s tests -p \"test_*.py\""`) |
| **Quick run command** | `pnpm test -- <file>` / `py -m unittest tests/<file>.py -q` |
| **Full suite command** | `pnpm test && py -m unittest discover -s tests -p "test_*.py"` |
| **Estimated runtime** | ~25 seconds |

---

## Sampling Rate

- **After every task commit:** Run `py -m unittest <targeted_test> -q` and/or `pnpm test -- <targeted_test>`
- **After every plan wave:** Run `pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm test && py -m unittest discover -s tests -p "test_*.py"`
- **Before `/gsd-verify-work`:** Full suite must be green + Steam Machine live verification (`scripts/steam-machine-test.ps1 -Build`)
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 36-01-01 | 01 | 1 | DATA-01 | T-36-01 | Parameterized SQLite queries, bounded outbox queue | unit | `py -m unittest tests/unit/test_offline_outbox.py -q` | ❌ W0 | ⬜ pending |
| 36-02-01 | 02 | 1 | DATA-02, DATA-05 | T-36-02 | Clamped `cache_quota_mb` (250–1024) via `SettingsV2` + `codegen` | unit + contract | `py -m unittest tests/unit/test_prefetch_battery.py tests/unit/test_storage_coalescing.py tests/unit/test_codegen_contracts.py -q` | ❌ W0 / ✅ | ⬜ pending |
| 36-03-01 | 03 | 1 | DATA-04 | T-36-03 | SHA-256 checksum, path-traversal guard, `0o600` perms, redaction | unit | `py -m unittest tests/test_backup.py -q` | ✅ | ⬜ pending |
| 36-04-01 | 04 | 1 | PLAT-01, PLAT-03 | T-36-04 | `O_NOFOLLOW` / bounded VDF parsing, symmetric hysteresis | unit | `py -m unittest tests/unit/test_steamos_mode.py tests/test_soundtrack.py tests/test_vdf_parser.py -q` | ❌ W0 / ✅ | ⬜ pending |
| 36-05-01 | 05 | 2 | PLAT-02, PLAT-04 | — | Hard-reserved chord guard, zero-unmount `TvSplitView` transition | unit + cdp | `pnpm test -- src/core/chords.test.ts src/app/modal/TvLayoutTransition.test.tsx` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_offline_outbox.py` — covers `DATA-01`
- [ ] `tests/unit/test_prefetch_battery.py` — covers `DATA-02`
- [ ] `tests/unit/test_storage_coalescing.py` — covers `DATA-05`
- [ ] `tests/unit/test_steamos_mode.py` — covers `PLAT-01`
- [ ] `src/core/chords.test.ts` & `src/app/modal/TvLayoutTransition.test.tsx` — covers `PLAT-02` & `PLAT-04`
- [ ] `scripts/cdp-tests/17-phase36-hardware.mjs` — live Steam Machine CDP verification

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Physical Dock/HDMI-CEC unplug/replug on Steam Deck + TV | PLAT-04 | Physical hardware hotplug event | Dock/undock Steam Deck or toggle TV HDMI input and verify `TvSplitView` transitions without losing active tab or focus. |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
