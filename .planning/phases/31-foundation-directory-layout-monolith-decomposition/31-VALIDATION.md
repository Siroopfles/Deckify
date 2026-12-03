---
phase: "31"
slug: "foundation-directory-layout-monolith-decomposition"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-03"
---

# Phase 31 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Python `unittest` (3.14 stdlib) + Vitest 5.1.0 |
| **Config file** | `tsconfig.json`, `eslint.config.js`, `package.json` |
| **Quick run command** | `py -m unittest tests/unit/test_feature_registry.py -v` / `pnpm test` |
| **Full suite command** | `py -m unittest discover -s tests -p "test_*.py"` && `pnpm test` && `pnpm run typecheck` && `pnpm run lint` && `pnpm run build` |
| **Estimated runtime** | ~90 seconds (846 Python + 475 Vitest + build) |

---

## Sampling Rate

- **After every task commit:** Run `pnpm run typecheck && pnpm run lint && pnpm test` (for TS changes) or targeted `py -m unittest tests/unit/test_*.py -v` (for Python changes)
- **After every plan wave:** Run `py -m unittest discover -s tests -p "test_*.py"` + `pnpm test` + `pnpm run build`
- **Before `/gsd-verify-work`:** Full suites green + `pnpm run build` + live Steam Machine verification (`scripts/steam-machine-test.ps1 -Build` + `scripts/steam-cdp-verify.mjs`)
- **Max feedback latency:** 95 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 31-01-01 | 01 | 1 | ARCH-01 | — | N/A | structure/unit | `py -m unittest tests/unit/test_architecture_layout.py -v` | ❌ W0 | ⬜ pending |
| 31-01-02 | 01 | 1 | ARCH-02 | — | N/A | unit | `py -m unittest tests/unit/test_app_context.py -v` | ❌ W0 | ⬜ pending |
| 31-01-03 | 01 | 1 | ARCH-03 | T-31-01 | Feature crash quarantines only that module | unit | `py -m unittest tests/unit/test_feature_registry.py -v` | ❌ W0 | ⬜ pending |
| 31-01-04 | 01 | 1 | GOV-01 | — | N/A | structure | `py -m unittest tests/unit/test_architecture_layout.py -v` | ❌ W0 | ⬜ pending |
| 31-02-01 | 02 | 2 | ARCH-01, ARCH-02 | — | N/A | regression | `py -m unittest discover -s tests -p "test_*.py"` | ✅ | ⬜ pending |
| 31-03-01 | 03 | 2 | ARCH-01, ARCH-02, ARCH-03 | — | N/A | unit/build | `pnpm run typecheck && pnpm run lint && pnpm test && pnpm run build` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/`, `tests/contract/`, `tests/integration/`, `tests/e2e/` directories (with `__init__.py` for `unittest discover`)
- [ ] `tests/unit/test_app_context.py` — covers `AppContext` DI & absence of `_MAIN_MODULE` / `import *`
- [ ] `tests/unit/test_feature_registry.py` — covers all 12 kill-switches, live `start()`/`stop()`, and fail-open session quarantine
- [ ] `tests/unit/test_architecture_layout.py` — covers `ARCH-01` directory layout, `bin/py_modules/` absence, `mpris` worker `_PLUGIN_ROOT`, and `GOV-01` MADR ADR presence

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live SteamOS GamepadUI controller navigation with disabled optional modules | ARCH-01, ARCH-03 | Requires live Steam Deck / Steam Machine GamepadUI | Run `scripts/steam-machine-test.ps1 -Build` and `scripts/steam-cdp-verify.mjs`, toggle modules in `SettingsTab` *Modules / Advanced*, verify no dead D-pad focus targets and core playback continues |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 95s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
