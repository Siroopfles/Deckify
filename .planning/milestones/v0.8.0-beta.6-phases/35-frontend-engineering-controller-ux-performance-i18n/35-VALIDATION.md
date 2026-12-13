---
phase: "35"
slug: "frontend-engineering-controller-ux-performance-i18n"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-06"
validated: "2026-12-06"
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
| 35-01-02 | 35-01 | 1 | UX-01 | T-35-03 | Focus-pinned virtualization without crash | unit | `pnpm vitest run src/shared/components/VirtualList.test.tsx src/components/tabs/QueueTab.test.tsx` | ✅ | ✅ green |
| 35-01-03 | 35-01 | 1 | UX-02, UX-03 | T-35-03 | Isolated Error Boundaries & fixed-size skeletons | unit | `pnpm vitest run src/shared/components/DeckifyErrorBoundary.test.tsx src/shared/components/SkeletonLoader.test.tsx` | ✅ | ✅ green |
| 35-02-02 | 35-02 | 1 | UI-01, UI-02 | T-35-04 | Semantic `--deckify-*` tokens + `ActionLegendBar` + focus ring | unit | `pnpm vitest run src/shared/components/ActionLegendBar.test.tsx src/components/common/InteractiveRow.test.tsx` | ✅ | ✅ green |
| 35-02-03 | 35-02 | 1 | UX-05 | T-35-05 | `bannerBus` ~4s dedup + error priority | unit | `pnpm vitest run src/core/bannerBus.test.ts src/components/SilentBanner.test.tsx` | ✅ | ✅ green |
| 35-03-01 | 35-03 | 1 | I18N-01 | T-35-06 | `ui_language` contract + Valibot/TS codegen | contract | `pnpm run codegen:check` | ✅ | ✅ green |
| 35-03-02 | 35-03 | 1 | I18N-01 | T-35-07 | 9-locale parity, `Intl.PluralRules`, Steam locale detection | unit | `pnpm vitest run src/i18n/i18n.test.ts` | ✅ | ✅ green |
| 35-03-03 | 35-03 | 1 | PERF-02 | T-35-08 | `ImageLruCache(150)` + Python LRU/TTL cache bounds | unit | `pnpm vitest run src/components/common/DeckifyImage.test.ts; py -m unittest tests/unit/test_cache_bounds.py -v` | ✅ | ✅ green |
| 35-04-01 | 35-04 | 2 | UX-04, UI-01 | T-35-09 | Touch/mouse parity + sub-modal focus restoration | unit | `pnpm vitest run src/components/common/TrackActionModal.test.tsx src/components/tabs/PlaylistPickerModal.test.tsx src/components/tabs/GameEqModal.test.tsx src/components/common/CollectionActionModal.test.tsx src/components/common/JamQrModal.test.tsx` | ✅ | ✅ green |
| 35-05-02 | 35-05 | 3 | UX-03, UX-04 | T-35-11 | Overlay `pointerEvents: none` + silent Error Boundary | unit | `pnpm vitest run src/components/DeckifyOverlay.test.tsx src/components/TvSplitView.test.tsx` | ✅ | ✅ green |
| 35-06-02 | 35-06 | 4 | PERF-01, I18N-01 | T-35-12 | Bundle <= 1.50 MB + `v0.8.0-beta.3` docs sync | script | `node scripts/check-bundle-budget.mjs; node scripts/check-docs-sync.mjs` | ✅ | ✅ green |
| 35-06-03 | 35-06 | 4 | UI-01, UI-02, UX-01, UX-03 | T-35-13 | Bundled Phase 35 CDP verification suite | cdp-bundle | `node --check scripts/steam-cdp-verify.mjs` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `src/shared/components/VirtualList.test.tsx` — covers `UX-01`
- [x] `src/shared/components/DeckifyErrorBoundary.test.tsx` — covers `UX-03`
- [x] `src/shared/components/SkeletonLoader.test.tsx` — covers `UX-02`
- [x] `src/shared/components/ActionLegendBar.test.tsx` — covers `UI-01`
- [x] `src/core/bannerBus.test.ts` — covers `UX-05`
- [x] `src/i18n/i18n.test.ts` — covers `I18N-01`
- [x] `scripts/check-bundle-budget.mjs` & `scripts/check-docs-sync.mjs` — covers `PERF-01` & `I18N-01`
- [x] `scripts/cdp-tests/16-phase35-frontend-ux.mjs` — covers `UI-01`, `UI-02`, `UX-01`, `UX-03` on live Steam Machine

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Visual CSS Loader theme harmony & 60fps handheld feel | UI-02, UX-01 | Requires physical Steam Deck / SteamOS GamepadUI visual inspection | Run `scripts/steam-machine-test.ps1 -Build` and inspect `16-phase35-frontend-ux` CDP screenshots |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 15s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** approved 2026-12-06

## Validation Audit 2026-12-06

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |
