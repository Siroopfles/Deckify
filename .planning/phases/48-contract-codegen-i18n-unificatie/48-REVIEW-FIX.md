---
phase: 48-contract-codegen-i18n-unificatie
fixed_at: 2026-12-20T15:26:30Z
review_path: .planning/phases/48-contract-codegen-i18n-unificatie/48-REVIEW.md
iteration: 1
findings_in_scope: 12
fixed: 12
skipped: 0
status: all_fixed
---

# Phase 48: Code Review Fix Report

**Fixed at:** 2026-12-20T15:26:30Z
**Source review:** `.planning/phases/48-contract-codegen-i18n-unificatie/48-REVIEW.md`
**Iteration:** 1
**Verification environment:** Per-finding Python/Node syntax and contract tests ran in the isolated worktree (`rf-48-6916-1797783633`, cleaned up after fast-forward merge). Full `tsc --noEmit`, targeted `eslint`, targeted `vitest`, and `scripts/codegen.py --check` ran in the main checkout (`C:/Users/djdje/Deckify`, where `node_modules` resides) after fast-forward.

**Summary:**
- Findings in scope: 12 (7 Warnings including 1 necessity item, 5 Info)
- Fixed: 12 (1 necessity item flagged for human verification)
- Skipped: 0

## Fixed Issues

### WR-01: Vacuously-passing RPC parameter alignment check in contract test

**Files modified:** `tests/contract/test_codegen_contracts.py`
**Commit:** `c1b6c9fc`
**Applied fix:** Replaced the broken `export function` regex with an object-method arrow regex matching `invokeValidated` / `invokeValidatedWithSignal` with the RPC method name as argument 1, added `_split_top_level_commas` to handle labeled tuple rest parameters (`...args: [name: type, ...]`), allowed omitting trailing backend params with defaults, removed the obsolete `export function invokeOk` definition ignore, and asserted `inspected_methods >= 80` so the test cannot pass vacuously.

### WR-02: Fail-closed `invokeValidated` resolves with error envelope cast to non-envelope `TReturn`

**Files modified:** `src/core/rpc/base.ts`, `src/core/rpc/index.ts`, `src/core/rpc/settings.ts`, `src/features/soundtracks/SoundtracksTab.tsx`
**Commit:** `1e1c2061`
**Applied fix:** Added and exported the `isValidationFailureEnvelope` type guard (and `type RpcValidationFailureEnvelope`), updated the return types of `getImage`, `getInstalledGames`, and `getGameSoundtrackProfiles` to include `| RpcValidationFailureEnvelope` (preserving D-10 fail-closed envelope behavior across all callers and tests), and narrowed `fetchedProfiles` in `SoundtracksTab.tsx` with `!isValidationFailureEnvelope(fetchedProfiles)`.

### WR-04: Codegen evaluates locale TypeScript files using Node `vm.runInNewContext`

**Files modified:** `scripts/codegen.py`
**Commit:** `f216703a`
**Applied fix:** Replaced `vm.runInNewContext` evaluation in `_parse_ts_locale()` with a zero-execution TypeScript compiler API AST walker (`require('typescript')`) matching `loadValidI18nKeys` in `scripts/eslint-plugin-deckify.mjs`, supporting plain literal values (strings, numbers, negative numbers, booleans, null, arrays, objects). Verified `py scripts/codegen.py --check` reports 0 drifted files.

### WR-05: `_base_to_json_schema` hardcodes `"type": "string"` for all `Literal[...]` types

**Files modified:** `scripts/codegen.py`
**Commit:** `9a9bd397`
**Applied fix:** Derived JSON Schema `"type"` from the literal value types (`str` -> `"string"`, `bool` -> `"boolean"`, `int` -> `"integer"`, mixed -> omit `"type"`). Verified all 4 cases directly against `codegen._base_to_json_schema`.

### WR-06: Phase 48 CDP language-switch check passes vacuously in fallback branch

**Files modified:** `scripts/cdp-tests/26-phase48-contracts-i18n.mjs`
**Commit:** `3c2a20ac`
**Applied fix:** Required `Boolean(hasAppearanceTab && selectEl)` in the fallback branch when `globalThis.__DECKIFY_I18N_TEST__` is absent, returning `ok: selectorPresent` and `status: selectorPresent ? "PASS" : "SKIP"` with `mode: "selector-missing"` instead of unconditionally passing.

### WR-07: CI workflow missing job-level `timeout-minutes` and unpinned `pip install` tools

**Files modified:** `.github/workflows/ci.yml`
**Commit:** `0fa2ff49`
**Applied fix:** Added explicit `timeout-minutes` to all 10 jobs that lacked it (`lint: 10`, `typecheck: 10`, `test-frontend: 15`, `secret-scan: 10`, `sast: 15`, `dependency-audit: 10`, `compliance: 10`, `micro-benchmarks: 15`, `nightly-deep-gates: 45`, `build: 15`) and pinned `pytest-cov==7.0.0`, `"bandit[sarif]==1.8.3"`, `semgrep==1.109.0`, and `pip-audit==2.8.0`. Verified YAML syntax and confirmed all 11 jobs declare `timeout-minutes`.

### IN-01: Unused `skipped` counter in `parse_mutmut_score`

**Files modified:** `scripts/run_mutation_gates.py`
**Commit:** `a607ba42`
**Applied fix:** Removed the unused `skipped` counter and matching branches from `parse_mutmut_score` and documented that skipped mutants are intentionally excluded.

### IN-02: Legacy `usePlaybackClock` does not clear seek debounce timer on track change/suspend

**Files modified:** `src/shared/hooks/usePlaybackClock.ts`
**Commits:** `08d4f8db`, `fb159044`
**Applied fix:** Lifted `seekTimerRef` into `usePlaybackClock`, passed it into both `useClockServerSync` and `useClockScrubActions`, cleared `seekTimerRef.current` on `trackChanged || suspendJump`, notified subscribers in `PlaybackClockController.getInterpolatedPosition()` when `isScrubbing` transitions from `true` to `false`, and added `seekTimerRef` to the hook dependency arrays (`fb159044`) after `eslint` caught 4 `react-hooks/exhaustive-deps` errors.

### IN-03: Unquoted shell variables in `.husky/pre-commit`

**Files modified:** `.husky/pre-commit`
**Commit:** `22707bf3`
**Applied fix:** Replaced unquoted `$STAGED_PY`, `$STAGED_TS`, and `$STAGED_PY_TESTS` expansions with null-delimited `git diff --cached --name-only -z ... | xargs -0 -r ...` invocations. Verified syntax with Git Bash `bash -n`.

### IN-04: `src/i18n/index.ts` bypasses Valibot schema validation for `get_locale`

**Files modified:** `src/i18n/index.ts`
**Commit:** `7498d432`
**Applied fix:** Validated the `get_locale` RPC response using `v.safeParse(LocaleResultSchema, raw)` before caching or applying the dictionary.

### IN-05: Minor duplication across RPC modules, `formatMs`, and test assertion

**Files modified:** `src/core/rpc/base.ts`, `src/core/rpc/audio.ts`, `src/core/rpc/ecosystem.ts`, `src/core/rpc/library.ts`, `src/core/rpc/playback.ts`, `src/core/rpc/settings.ts`, `src/shared/components/InteractiveRow.tsx`, `tests/contract/test_codegen_contracts.py`
**Commit:** `480288d7`
**Applied fix:** Exported `asSchema` from `src/core/rpc/base.ts` and removed the 5 duplicate local definitions and unused `valibot` imports from the domain RPC modules; replaced the duplicate `formatMs` implementation in `InteractiveRow.tsx` with `export { formatMs } from "../../utils"`; dropped the redundant `or False` from `test_default_settings_covers_all_settings_v2_keys`.

### WR-03: Phantom requirement — `setStrictValidationOverride` / `isStrictValidationEnv` are dead no-ops

**Status:** `fixed: requires human verification` (necessity finding)
**Files modified:** `src/core/rpc/base.ts`, `src/core/rpc/index.ts`, `src/app/overlay/DeckifyOverlayWrapper.test.tsx`, `src/app/qam/QuickAccessMenu.test.tsx`, `src/core/pluginRuntime.test.tsx`, `src/core/rpcClient.test.ts`
**Commit:** `1daaf8da`
**Applied fix:** Removed `strictOverride`, `setStrictValidationOverride`, and `isStrictValidationEnv` from `src/core/rpc/base.ts` and `src/core/rpc/index.ts`, and removed all dead test imports/calls (and the obsolete `defaults to strict validation in Vitest` test).

## Post-Fix Verification

- `pnpm run typecheck` (`tsc --noEmit`): PASS (0 errors)
- `pnpm exec eslint src/core/rpc/ src/features/soundtracks/SoundtracksTab.tsx src/i18n/index.ts src/shared/components/InteractiveRow.tsx src/shared/hooks/usePlaybackClock.ts --quiet`: PASS (0 errors after `fb159044`)
- `pnpm exec vitest run src/core/rpcClient.test.ts src/i18n/index.test.ts src/features/soundtracks/SoundtracksTab.test.tsx --maxWorkers=1 --no-file-parallelism`: PASS (3 files, 49 tests)
- `pnpm exec vitest run src/core/pluginRuntime.test.tsx src/app/overlay/DeckifyOverlayWrapper.test.tsx src/app/qam/QuickAccessMenu.test.tsx --maxWorkers=1 --no-file-parallelism`: PASS (3 files, 52 tests)
- `py -m pytest tests/contract/test_codegen_contracts.py -v`: PASS (6/6 tests)
- `py scripts/codegen.py --check`: PASS (`Contract check passed (0 drifted files).`)
- `node --check scripts/cdp-tests/26-phase48-contracts-i18n.mjs`: PASS
- `yaml.safe_load` on `.github/workflows/ci.yml`: PASS (11/11 jobs have `timeout-minutes`)
- `ast.parse` on `scripts/run_mutation_gates.py`: PASS
- `bash -n .husky/pre-commit`: PASS

---

_Fixed: 2026-12-20T15:26:30Z_
_Fixer: the agent (gsd-code-fixer)_
_Iteration: 1_
