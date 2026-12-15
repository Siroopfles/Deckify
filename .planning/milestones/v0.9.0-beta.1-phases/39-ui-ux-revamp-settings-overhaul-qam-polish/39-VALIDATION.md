---
phase: "39"
slug: "ui-ux-revamp-settings-overhaul-qam-polish"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-13"
---

# Phase 39 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest `5.1.0` (frontend) & pytest (backend) |
| **Config file** | `vitest.config.ts` / `pyproject.toml` |
| **Quick run command** | `pnpm vitest run src/features/settings/ src/i18n/i18n.test.ts` |
| **Full suite command** | `npm run test:all` (or `pnpm test` + `python -m pytest tests`) |
| **Estimated runtime** | ~45 seconds |

---

## Sampling Rate

- **After every task commit:** Relevant Vitest / pytest file + `npm run lint` + `npm run typecheck`
- **After every plan wave:** `pnpm test`, `npm run codegen:check`, `npm run build`, `npm run check:bundle`
- **Before `/gsd-verify-work`:** Full suite green + live Steam Machine CDP bundle (`scripts/cdp-tests/19-phase39-ui-revamp.mjs`)
- **Max feedback latency:** 60 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 39-01-01 | 01 | 1 | UI-02 | T-39-01 | `resolve_safe_cache_path()` prevents path traversal during cache scan/clear | unit + contract | `python -m pytest tests/contract/test_plugin_api.py tests/unit/test_storage_dashboard.py` | ❌ W0 | ⬜ pending |
| 39-02-01 | 02 | 1 | D-20 | — | 100% key parity across all 9 locales | contract | `pnpm vitest run src/i18n/i18n.test.ts` | ✅ | ⬜ pending |
| 39-03-01 | 03 | 2 | UI-01 | — | Categorized pills, cross-category search, session memory, L2/R2 cycling | unit | `pnpm vitest run src/features/settings/` | ✅ (extend) | ⬜ pending |
| 39-04-01 | 04 | 2 | UI-04 | T-39-03 | `DECKIFY_MENU_POSITION` clamped to `1–9` | unit | `pnpm vitest run src/core/steamMenu.test.ts` | ❌ W0 | ⬜ pending |
| 39-04-02 | 04 | 2 | UI-05 | T-39-04 | Folder picker validates names & blocks mutating native Spotify folders | unit | `pnpm vitest run src/shared/components/CollectionActionModal.test.tsx` | ❌ W0 | ⬜ pending |
| 39-05-01 | 05 | 3 | UI-03 | T-39-02 | Onboarding auto-show + `Skip` persists `onboarding_completed` via `setSetting` | unit | `pnpm vitest run src/features/onboarding/OnboardingWizardModal.test.tsx` | ❌ W0 | ⬜ pending |
| 39-06-01 | 06 | 4 | UI-06 | T-39-05 | `get_decky_health` is strictly read-only and redacts secrets; QAM uses semantic tokens | live CDP + unit | `node scripts/build-cdp-bundle.mjs` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_storage_dashboard.py` — covers `get_storage_usage`, `clear_image_cache`, `clear_spotify_cache`, `get_decky_health`
- [ ] `src/features/onboarding/OnboardingWizardModal.test.tsx` — covers UI-03 wizard steps & skip persistence
- [ ] `src/shared/components/CollectionActionModal.test.tsx` — covers UI-05 `"Move to Folder..."` picker & native-folder guard
- [ ] `scripts/cdp-tests/19-phase39-ui-revamp.mjs` — live Steam Machine CDP verification for Settings categories/search, Storage dashboard, QAM polish, and Decky health row

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Visual layout/spacing check of QAM polish inspired by native Decky/Steamcord | UI-06 | Visual aesthetic polish requires eyes on GamepadUI screen | Inspect live Steam Machine QAM screenshot/view after CDP deploy |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
