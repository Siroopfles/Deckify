---
phase: "49"
slug: "performance-batterijduur-steamos-ux-stabiliteit-god-componen"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-20"
---

# Phase 49 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 5.1.0 (frontend) + pytest on Python 3.14 (backend) |
| **Config file** | `vitest.config.ts` / `pyproject.toml` |
| **Quick run command** | `pnpm run typecheck; pnpm exec vitest run <target>` / `py -m pytest <target> -q` |
| **Full suite command** | `pnpm run codegen:check; pnpm run typecheck; pnpm run lint; pnpm test; pnpm run build; pnpm run check:bundle; py -m pytest tests/unit tests/contract -q; pnpm run cdp:bundle` |
| **Estimated runtime** | ~90 seconds |

---

## Sampling Rate

- **After every task commit:** Run targeted Vitest/pytest test file + `pnpm run typecheck` (for TS edits)
- **After every plan wave:** Run full offline suite (`codegen:check`, `typecheck`, `lint`, `pnpm test`, `build`, `check:bundle`, `pytest tests/unit tests/contract`)
- **Before `/gsd-verify-work`:** Full suite green + `pnpm run cdp:bundle` + rate-limit-safe live Steam Machine check
- **Max feedback latency:** 90 seconds

---

## Per-Task Verification Map

Populated per plan task during execution (`49-XX-PLAN.md`). All Wave 1–N tasks carry explicit `<automated>` commands and `<fails_when>` siblings.

---

## Wave 0 Requirements

Existing infrastructure covers all phase requirements (Vitest 5.1.0, pytest, Rollup, ESLint, `scripts/codegen.py`, `scripts/build-cdp-bundle.mjs`).

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live Steam Machine audio/battery/overlay behavior | D-09, `APP-06`, `APP-10`, `APP-23`, `DOM-20` | Requires real SteamOS GamepadUI + PipeWire/CEF runtime | Verified via `scripts/steam-machine-test.ps1 -Build` and live CDP `27-phase49-perf-ux` (PASS 9/9, 2026-12-28) |
| Phase 49 Test 6 (physical 2nd controller trigger-hold) | `FE-CORE-05` | Hardware-deferred / accepted: only 1 receiver (`Valve Software Steam Controller Puck`) is connected on the living-room Steam Machine | Live device-list check (HTTP 200, no hijack) and Vitest unit tests pass; re-test when a 2nd physical controller is available |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 90s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated (2026-12-28 via Phase 50.1.1; backed by `49-VERIFICATION.md` 17/17, `49-UAT.md` 5 PASS + 1 hardware-deferred Test 6, live CDP `27-phase49-perf-ux` 9/9, and Phase 50.1.1 7/7 offline gates)
