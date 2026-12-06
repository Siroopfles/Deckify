---
phase: "35"
slug: "frontend-engineering-controller-ux-performance-i18n"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-06"
---

# Phase 35 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest `5.1.0` (`pnpm test`) + Python `unittest` |
| **Config file** | `vitest.config.ts` / `package.json` |
| **Quick run command** | `pnpm run typecheck && pnpm run lint && pnpm test` |
| **Full suite command** | `pnpm run build && node scripts/check-bundle-budget.mjs && node scripts/check-docs-sync.mjs && pnpm run codegen:check && py -m unittest discover -s tests -p "test_*.py"` |
| **Estimated runtime** | ~4s (Vitest) / ~100s (full Python + frontend suite) |

---

## Sampling Rate

- **After every task commit:** Run `pnpm run typecheck && pnpm run lint && pnpm test`
- **After every plan wave:** Run `pnpm run build && node scripts/check-bundle-budget.mjs && node scripts/check-docs-sync.mjs && pnpm run codegen:check && py -m unittest discover -s tests -p "test_*.py"`
- **Before `/gsd-verify-work`:** Full suite + `scripts/steam-cdp-verify.mjs` on live Steam Machine must be green
- **Max feedback latency:** 15 seconds (unit + typecheck)

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 35-W0-01 | TBD | 1 | UX-01 | T-35-03 | Focus-pinned virtualization without crash | unit | `pnpm vitest run src/shared/components/VirtualList.test.tsx` | ❌ W0 | ⬜ pending |
| 35-W0-02 | TBD | 1 | UX-03 | T-35-03 | Isolated Error Boundaries prevent UI crash | unit | `pnpm vitest run src/shared/components/DeckifyErrorBoundary.test.tsx` | ❌ W0 | ⬜ pending |
| 35-W0-03 | TBD | 1 | UX-02 | — | Fixed-size skeletons + optimistic rollback | unit | `pnpm vitest run src/shared/components/SkeletonLoader.test.tsx` | ❌ W0 | ⬜ pending |
| 35-W0-04 | TBD | 1 | UX-05 | — | `bannerBus` ~4s dedup + error priority | unit | `pnpm vitest run src/core/bannerBus.test.ts` | ❌ W0 | ⬜ pending |
| 35-W0-05 | TBD | 1 | UI-01, UI-02 | — | Semantic tokens + `ActionLegendBar` | unit + CDP | `pnpm vitest run src/shared/components/ActionLegendBar.test.tsx` | ❌ W0 | ⬜ pending |
| 35-W0-06 | TBD | 1 | UX-04 | T-35-01 | Touch/mouse + `pointerEvents: none` overlay | unit | `pnpm vitest run src/components/DeckifyOverlay.test.tsx src/components/common/InteractiveRow.test.tsx` | ✅ | ⬜ pending |
| 35-W0-07 | TBD | 1 | PERF-01, PERF-02 | T-35-02 | Bundle <= 1.50 MB + LRU/TTL cache bounds | unit + script | `node scripts/check-bundle-budget.mjs` | ❌ W0 | ⬜ pending |
| 35-W0-08 | TBD | 1 | I18N-01 | T-35-04 | 9-locale parity + `ui_language` codegen + docs sync | unit + script | `pnpm vitest run src/i18n/i18n.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/shared/components/VirtualList.test.tsx` — covers `UX-01`
- [ ] `src/shared/components/DeckifyErrorBoundary.test.tsx` — covers `UX-03`
- [ ] `src/shared/components/SkeletonLoader.test.tsx` — covers `UX-02`
- [ ] `src/shared/components/ActionLegendBar.test.tsx` — covers `UI-01`
- [ ] `src/core/bannerBus.test.ts` — covers `UX-05`
- [ ] `src/i18n/i18n.test.ts` — covers `I18N-01`
- [ ] `scripts/check-bundle-budget.mjs` & `scripts/check-docs-sync.mjs` — covers `PERF-01` & `I18N-01`
- [ ] `scripts/cdp-tests/16-phase35-frontend-ux.mjs` — covers `UI-01`, `UI-02`, `UX-01`, `UX-03` on live Steam Machine

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Visual CSS Loader theme harmony & 60fps handheld feel | UI-02, UX-01 | Requires physical Steam Deck / SteamOS GamepadUI visual inspection | Run `scripts/steam-machine-test.ps1 -Build` and inspect `16-phase35-frontend-ux` CDP screenshots |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
