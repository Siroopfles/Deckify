---
phase: "48"
slug: "contract-codegen-i18n-unificatie"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-20"
---

# Phase 48 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest `^5.1.0` (FE) + pytest / Python `py` 3.14.0 (BE) |
| **Config file** | `vitest.config.ts` / `pyproject.toml` (existing) |
| **Quick run command** | `pnpm exec vitest run src/contracts/ src/core/rpcClient.test.ts` |
| **Full suite command** | `pnpm run codegen:check && py -m pytest tests/unit tests/contract -q && pnpm run typecheck && pnpm run lint && pnpm test && pnpm run build && pnpm run check:bundle && pnpm run check:docs` |
| **Estimated runtime** | ~45–90 seconds |

---

## Sampling Rate

- **After every task commit:** Run targeted pytest / vitest + `pnpm run codegen:check`
- **After every plan wave:** Run full suite command above
- **Before `/gsd-verify-work`:** Full suite must be green + live Steam Machine verification (`scripts/steam-machine-test.ps1 -Build` + CDP module `26-phase48-contracts-i18n.mjs`)
- **Max feedback latency:** 90 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 48-01-01 | 01 | 1 | CORE-01, CORE-03, CONT-02, CONT-04, CONT-10, CONT-12, CONT-13, FE-FEAT-09 | T-48-01 | `settings.json` v2 atomic write `0o600`; zero missing `SettingsV2` keys; `default_factory` evaluated; aligned bounds | contract + unit | `py -m pytest tests/contract/ -q && pnpm run codegen:check` | ✅ | ✅ green |
| 48-01-02 | 01 | 1 | CONT-01, CONT-06, CONT-09, CONT-11, CONT-14, CONT-16, CONT-17, CONT-18 | T-48-02 | Self-contained `$defs`; `FieldMeta` Valibot bounds; LF line-endings; full `types.ts` + tree-shakeable `settingsMeta.ts` | contract + typecheck | `py -m pytest tests/contract/test_codegen_contracts.py -q && pnpm run typecheck` | ✅ | ✅ green |
| 48-02-01 | 02 | 2 | RPC-03, RPC-04, RPC-05, CONT-03, CONT-07, CONT-15 | T-48-03 | `RPC_SPECS` 1:1 with `main.Plugin`; `cover_key` preserved; safe `[null]` filtering; strict response payloads | unit + contract | `py -m pytest tests/contract/test_plugin_api.py tests/unit/ -k "refresh_local or pocket_mode or canvas" -q` | ✅ | ✅ green |
| 48-03-01 | 03 | 3 | P46-FU-02, FE-CORE-23, FE-CORE-25 | T-48-05, T-48-06 | 0 `invokeOk(` call sites left; fail-closed `invoke()` with redacted `console.warn`; client URL/SHA-256/filename validators | unit + integration | `pnpm exec vitest run src/core/rpcClient.test.ts && pnpm run typecheck` | ✅ | ✅ green |
| 48-04-01 | 04 | 3 | SH-14, SH-17, D-01, D-02, D-03, D-04 | T-48-07, T-48-08 | `SteamClient` `try/catch`; `useSyncExternalStore`; i18n JSON generated from TS SSOT; non-EN lazy loaded | unit + build | `pnpm exec vitest run src/i18n/ && pnpm run codegen:check && pnpm run build` | ✅ | ✅ green |
| 48-04-02 | 04 | 3 | SH-16, SH-17 | — | Monotonic clock + delta cap; `NaN`-safe triggerController; `formatMs(Infinity)` -> `"0:00"`; `DeckifyImage` `alt` prop | unit | `pnpm exec vitest run src/shared/hooks/ src/shared/utils/` | ✅ | ✅ green |
| 48-05-01 | 05 | 4 | TEST-02, TEST-03, OPS-08 | T-48-09, T-48-10 | All 27 `v.strictObject` schemas tested vs Python fixtures; `eslint-plugin-deckify` enforces `*.t(...)` & `flow-children={"row"}`; `codegen:check` in CI | contract + lint | `pnpm exec vitest run src/contracts/schemas.test.ts && pnpm run lint && py scripts/run_mutation_gates.py --check-config` | ✅ | ✅ green |
| 48-05-02 | 05 | 4 | D-20 | — | Live Steam Machine v2 `settings.json` smoke check + 0 Valibot `RpcError` console warnings + `setUiLanguage("auto")` in GamepadUI CDP | live / CDP | `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build` + `scripts/cdp-tests/26-phase48-contracts-i18n.mjs` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `src/contracts/schemas.test.ts` — validates all 27 `v.strictObject` schemas against Python-generated JSON fixtures (`TEST-03`).
- [x] `tests/contract/test_codegen_contracts.py` — verifies self-contained `$defs`, `Plugin <-> RPC_SPECS <-> src/core/rpc/*.ts` parity, `DEFAULT_SETTINGS == SettingsV2`, and `src/i18n/locales/*.ts` ↔ `py_modules/assets/locales/*.json` sync (`TEST-02`, `D-01`, `D-12`).
- [x] `scripts/cdp-tests/26-phase48-contracts-i18n.mjs` — GamepadUI CDP test verifying 0 Valibot `RpcError` console warnings on QAM/Modal navigation and working `setUiLanguage("auto")` / language switching (`D-20`).

---

## Manual-Only Verifications

*All phase behaviors have automated verification (including headless/CDP live Steam Machine verification via `scripts/steam-machine-test.ps1` and `scripts/steam-cdp-verify.mjs`).*

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references (created during execution)
- [x] No watch-mode flags
- [x] Feedback latency < 90s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated (2026-12-28 via Phase 50.1.1; backed by `48-VERIFICATION.md` 20/20, `48-UAT.md` 6/6, live CDP `26-phase48-contracts-i18n` 9/9, and Phase 50.1.1 7/7 offline gates)
