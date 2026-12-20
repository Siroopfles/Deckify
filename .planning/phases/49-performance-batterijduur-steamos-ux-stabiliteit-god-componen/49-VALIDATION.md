---
phase: "49"
slug: "performance-batterijduur-steamos-ux-stabiliteit-god-componen"
status: draft
nyquist_compliant: false
wave_0_complete: false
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
| Live Steam Machine audio/battery/overlay behavior | D-09, `APP-06`, `APP-10`, `APP-23`, `DOM-20` | Requires real SteamOS GamepadUI + PipeWire/CEF runtime | Deploy with `scripts/steam-machine-test.ps1 -Build` and run bundled `scripts/steam-cdp-verify.mjs` (rate-limit safe, no Spotify polling storms) |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 90s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
