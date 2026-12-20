---
phase: 48-contract-codegen-i18n-unificatie
reviewed: 2026-12-20T15:25:00Z
depth: standard
files_reviewed: 117
files_reviewed_list:
  - .github/workflows/ci.yml
  - .husky/pre-commit
  - contracts/README.md
  - contracts/library.schema.json
  - contracts/playback.schema.json
  - contracts/rpc.schema.json
  - contracts/settings.schema.json
  - py_modules/assets/locales/de.json
  - py_modules/assets/locales/en.json
  - py_modules/assets/locales/es.json
  - py_modules/assets/locales/fr.json
  - py_modules/assets/locales/ja.json
  - py_modules/assets/locales/ko.json
  - py_modules/assets/locales/nl.json
  - py_modules/assets/locales/pt-BR.json
  - py_modules/assets/locales/zh-CN.json
  - py_modules/contracts/features.py
  - py_modules/contracts/library.py
  - py_modules/contracts/playback.py
  - py_modules/contracts/rpc.py
  - py_modules/contracts/settings.py
  - py_modules/core/config.py
  - py_modules/core/default_settings_gen.py
  - py_modules/core/settings_rpc.py
  - py_modules/features/romanize.py
  - py_modules/rpc/ecosystem_mixin.py
  - py_modules/rpc/library_mixin.py
  - py_modules/rpc/playback_mixin.py
  - scripts/cdp-tests/26-phase48-contracts-i18n.mjs
  - scripts/codegen.py
  - scripts/eslint-plugin-deckify.mjs
  - scripts/run_mutation_gates.py
  - scripts/steam-cdp-verify.mjs
  - scripts/steam-machine-test.ps1
  - src/app/modal/DeckifyExpandedModal.tabs.test.tsx
  - src/app/modal/DeckifyExpandedModal.test.tsx
  - src/app/overlay/DeckifyOverlay.test.tsx
  - src/app/overlay/DeckifyOverlay.tsx
  - src/app/overlay/DeckifyOverlayWrapper.test.tsx
  - src/app/overlay/DeckifyOverlayWrapper.tsx
  - src/app/qam/QuickAccessMenu.test.tsx
  - src/app/tv/TvSplitView.test.tsx
  - src/app/tv/TvSplitView.tsx
  - src/contracts/rpc.ts
  - src/contracts/schemas.test.ts
  - src/contracts/settingsMeta.ts
  - src/contracts/types.ts
  - src/contracts/validators.ts
  - src/core/fuzz.test.ts
  - src/core/pluginRuntime.test.tsx
  - src/core/pluginRuntime.tsx
  - src/core/rpc/audio.ts
  - src/core/rpc/base.ts
  - src/core/rpc/ecosystem.ts
  - src/core/rpc/library.ts
  - src/core/rpc/playback.ts
  - src/core/rpc/settings.ts
  - src/core/rpc/validators.ts
  - src/core/rpcClient.test.ts
  - src/features/library/AlbumsTab.test.tsx
  - src/features/library/ArtistsTab.test.tsx
  - src/features/library/DiscoveryTab.test.tsx
  - src/features/library/DiscoveryTab.tsx
  - src/features/library/PlaylistPickerModal.test.tsx
  - src/features/library/PlaylistsTab.test.tsx
  - src/features/library/PodcastsTab.test.tsx
  - src/features/library/SearchTab.test.tsx
  - src/features/library/TrackFilterSortBar.test.ts
  - src/features/local/LocalMusicTab.test.tsx
  - src/features/playback/DevicesTab.test.tsx
  - src/features/playback/LyricsTab.test.tsx
  - src/features/playback/LyricsTab.tsx
  - src/features/playback/NowPlayingTab.test.tsx
  - src/features/playback/NowPlayingTab.tsx
  - src/features/playback/QueueTab.test.tsx
  - src/features/playback/lyricsParsing.test.ts
  - src/features/settings/AccountsCard.test.tsx
  - src/features/settings/AppearanceHudCategory.tsx
  - src/features/settings/ChordBindingsCard.test.tsx
  - src/features/settings/LatencyCalibrationModal.test.tsx
  - src/features/settings/SettingsTab.test.tsx
  - src/features/settings/settingsCards.tsx
  - src/features/soundtracks/GameEqModal.test.tsx
  - src/features/soundtracks/SoundtracksTab.test.tsx
  - src/features/stats/StatsTab.test.tsx
  - src/i18n/index.test.ts
  - src/i18n/index.ts
  - src/i18n/locales/de.ts
  - src/i18n/locales/en.ts
  - src/i18n/locales/es.ts
  - src/i18n/locales/fr.ts
  - src/i18n/locales/ja.ts
  - src/i18n/locales/ko.ts
  - src/i18n/locales/nl.ts
  - src/i18n/locales/pt-BR.ts
  - src/i18n/locales/zh-CN.ts
  - src/i18n/types.ts
  - src/shared/components/CollectionActionModal.test.tsx
  - src/shared/components/CollectionActionModal.tsx
  - src/shared/components/DeckifyImage.tsx
  - src/shared/components/InteractiveRow.tsx
  - src/shared/components/JamQrModal.test.tsx
  - src/shared/components/Sidebar.test.tsx
  - src/shared/components/TrackActionModal.test.tsx
  - src/shared/hooks/useGrabMoveOrder.ts
  - src/shared/hooks/usePlaybackClock.ts
  - src/shared/hooks/usePlaybackStatus.ts
  - src/shared/utils/triggerController.ts
  - src/utils.ts
  - tests/contract/fixtures/strict_schemas_fixtures.json
  - tests/contract/test_codegen_contracts.py
  - tests/contract/test_plugin_api.py
  - tests/e2e/test_e2e_requirements.py
  - tests/unit/featureKillSwitches.test.tsx
  - tests/unit/test_fuzz_parsers.py
  - tests/unit/test_romanize.py
  - tests/unit/test_rpc_bugfixes_p48.py
findings:
  critical: 0
  warning: 7
  info: 5
  total: 12
  necessity: 1
status: issues_found
---

# Phase 48: Code Review Report

**Reviewed:** 2026-12-20T15:25:00Z
**Depth:** standard
**Files Reviewed:** 117
**Status:** issues_found

## Summary

Reviewed the Phase 48 diff since `14878f3482e1e2ae7f7f1769c966e06443704574` across contract codegen (`scripts/codegen.py`, `py_modules/contracts/*`, `contracts/*.schema.json`, `src/contracts/*`), RPC hardening (`src/core/rpc/*`, `py_modules/rpc/*`, `py_modules/core/*`), i18n unification (`src/i18n/*`, `py_modules/assets/locales/*`, `scripts/eslint-plugin-deckify.mjs`), shared hooks (`usePlaybackClock.ts`, `usePlaybackStatus.ts`, `useGrabMoveOrder.ts`), CI/hooks (`.github/workflows/ci.yml`, `.husky/pre-commit`), CDP verification (`scripts/cdp-tests/26-phase48-contracts-i18n.mjs`), and spot-checked the updated tests and generated locale JSONs.

Overall, the contract unification and backend RPC bugfixes (`refresh_local_track_metadata`, `enter_pocket_mode`, `get_track_canvas`, `SyncedLine.time_ms`, kebab-case `toast_position`, `Number.isFinite` guards) are solid. However, the review uncovered **7 warnings** (including a vacuously-passing contract parity regex, a dead strict-validation toggle still called by tests, a type-contract mismatch in fail-closed `invokeValidated`, a vacuous fallback in the Phase 48 CDP check, Node `vm` usage in codegen, a `Literal` schema bug, and CI timeout/pinning gaps) and **5 info items**. No critical runtime vulnerabilities or data-loss bugs were confirmed.

## Narrative Findings (AI reviewer)

## Warnings

### WR-01: Vacuously-passing RPC parameter alignment check in contract test

**File:** `tests/contract/test_codegen_contracts.py:183-216`
**Issue:** `test_frontend_rpc_modules_have_no_invoke_ok_and_aligned_params` uses a regex that never matches any RPC method in `src/core/rpc/*.ts`:
```python
fn_re = re.compile(
    r"export\s+function\s+(\w+)\s*\(([^)]*)\)[^{]*\{\s*return\s+invokeValidated(?:<[^>]+>)?\([^,]+,\s*\"(\w+)\"",
    re.MULTILINE | re.DOTALL,
)
```
First, the RPC modules export object maps (`export const audioRpc = { triggerDucking: (...) => invokeValidated(...) }`), not `export function ...`. Second, `invokeValidated` takes the RPC method string as its **first** argument (`invokeValidated(method, schema, ...args)`), not the second. As a result, `param_mismatches` is always empty and the test provides false assurance. (Line 189 also checks for `"export function invokeOk"` even though `src/core/rpc/base.ts` defines `export const invokeOk`.)
**Fix:** Update the parser/regex to match object-method arrows invoking `invokeValidated` with the method name as argument 1, and assert that a minimum number of RPC methods (>0) were actually inspected so it can never pass vacuously.

### WR-02: Fail-closed `invokeValidated` resolves with error envelope cast to non-envelope `TReturn`

**File:** `src/core/rpc/base.ts:182-190`
**Issue:** On Valibot validation failure, `invokeValidated` resolves (does not reject) with `{ ok: false, error: { code: "validation_error", message: "...", retryable: false } }` cast `as unknown as TReturn`. This violates the declared return type for non-envelope RPCs such as `getInstalledGames(): Promise<InstalledGame[]>` and `getGameSoundtrackProfiles(): Promise<Record<string, SoundtrackProfile>>` (`src/core/rpc/settings.ts:373-384`), as well as `getImage(): Promise<ImageResult>` (`src/core/rpc/settings.ts:140-143`). In `src/features/soundtracks/SoundtracksTab.tsx:1044`, `.catch(() => [])` will never fire on a validation failure; it only avoids crashing today because line 1048 checks `Array.isArray(fetchedGames)`.
**Fix:** Either reject with a structured error (or throw `RpcValidationError`) for non-envelope return types, or change those RPC return types to a discriminated union (`InstalledGame[] | RpcValidationFailureEnvelope`) so TypeScript enforces narrowing at every call site.

### WR-03: Phantom requirement — `setStrictValidationOverride` / `isStrictValidationEnv` are dead no-ops

**File:** `src/core/rpc/base.ts:95-120`
**Category:** necessity
**Issue:** After D-10 changed `invokeValidated()` to be strictly fail-closed in all environments (`src/core/rpc/base.ts:180-190`), `isStrictValidationEnv()` is no longer called anywhere in production code. Yet four test files (`src/app/overlay/DeckifyOverlayWrapper.test.tsx:5`, `src/app/qam/QuickAccessMenu.test.tsx:5`, `src/core/pluginRuntime.test.tsx:5`, `src/core/rpcClient.test.ts:152,370,384`) still call `setStrictValidationOverride(false)` as if it disables strict validation.
**Fix:** Remove `strictOverride`, `setStrictValidationOverride`, and `isStrictValidationEnv` (or document/restore them only if non-strict mode is still required) and clean up the misleading `setStrictValidationOverride(false)` calls in tests.

### WR-04: Codegen evaluates locale TypeScript files using Node `vm.runInNewContext`

**File:** `scripts/codegen.py:552-565`
**Issue:** `_parse_ts_locale()` runs `node -e` with `vm.runInNewContext('(' + raw + ')', Object.create(null), { timeout: 2000 })` to parse `src/i18n/locales/*.ts`. Node's `vm` module is explicitly not a security sandbox (e.g., `constructor.constructor("return process")()` escapes `Object.create(null)`). While this executes at build/CI time on repo files rather than untrusted runtime input, the repo already has the `typescript` AST parser in `scripts/eslint-plugin-deckify.mjs` that parses `en.ts` safely with zero code execution.
**Fix:** Replace the `vm.runInNewContext` evaluation with a small Node script using the `typescript` compiler API (matching `loadValidI18nKeys` in `scripts/eslint-plugin-deckify.mjs`) to extract plain JSON literals without executing JavaScript.

### WR-05: `_base_to_json_schema` hardcodes `"type": "string"` for all `Literal[...]` types

**File:** `scripts/codegen.py:133-135`
**Issue:**
```python
if origin is Literal:
    vals = list(get_args(tp))
    return {"type": "string", "enum": vals}
```
All current `Literal` fields in `py_modules/contracts/` happen to be strings, but adding any integer or boolean `Literal` (e.g., `Literal[1, 2]` or `Literal[True]`) will emit an invalid/unsatisfiable schema (`{"type": "string", "enum": [1, 2]}`).
**Fix:** Derive `"type"` from the literal values (or omit `"type"` when mixed):
```python
if origin is Literal:
    vals = list(get_args(tp))
    types = {type(v) for v in vals}
    if types == {str}:
        return {"type": "string", "enum": vals}
    if types == {bool}:
        return {"type": "boolean", "enum": vals}
    if types == {int}:
        return {"type": "integer", "enum": vals}
    return {"enum": vals}
```

### WR-06: Phase 48 CDP language-switch check passes vacuously in fallback branch

**File:** `scripts/cdp-tests/26-phase48-contracts-i18n.mjs:142-153`
**Issue:** When `globalThis.__DECKIFY_I18N_TEST__` is not present in the production bundle, the fallback branch unconditionally returns `{ ok: true, status: "PASS", mode: selectEl ? "dom-select-present" : "settings-rendered", hasAppearanceTab }` even when `openedAppearance === false` and `selectEl === null`.
**Fix:** Require `hasAppearanceTab && Boolean(selectEl)` (or mark `status: "SKIP"` and avoid reporting `PASS`) when the language selector cannot be found or exercised.

### WR-07: CI workflow missing job-level `timeout-minutes` and unpinned `pip install` tools

**File:** `.github/workflows/ci.yml:17-279`
**Issue:** Only `test-backend` (line 76) defines `timeout-minutes: 20`. The other 10 jobs (`lint`, `typecheck`, `test-frontend`, `secret-scan`, `sast`, `dependency-audit`, `compliance`, `micro-benchmarks`, `nightly-deep-gates`, `build`) have `runs-on: ubuntu-latest` with no job-level `timeout-minutes`, allowing a stuck job to hold a runner for the 6-hour default. Additionally, `pip install` installs unpinned packages: `pytest-cov` (line 91), `"bandit[sarif]" semgrep` (line 128), and `pip-audit` (line 174).
**Fix:** Add explicit `timeout-minutes` to every job (e.g., 10–20 min for standard jobs, 30–45 min for `nightly-deep-gates`), and pin `pytest-cov`, `bandit[sarif]`, `semgrep`, and `pip-audit` versions (or place them in a locked requirements file).

## Info

### IN-01: Unused `skipped` counter in `parse_mutmut_score`

**File:** `scripts/run_mutation_gates.py:106-149`
**Issue:** `skipped` is incremented in both the summary regex loop and the per-mutant status loop, then never read or logged.
**Fix:** Either include `skipped` in diagnostic output or remove the unused counter.

### IN-02: Legacy `usePlaybackClock` does not clear seek debounce timer on track change/suspend

**File:** `src/shared/hooks/usePlaybackClock.ts:550-567`
**Issue:** Unlike `PlaybackClockController.resetScrubState()`, `useClockServerSync` in the legacy `usePlaybackClock` hook resets `lastSeekTimeRef` and `isScrubbing` on `trackChanged || suspendJump` without clearing any active seek debounce timer. Also `PlaybackClockController.getInterpolatedPosition()` (`usePlaybackClock.ts:111-118`) calls `resetScrubState(now)` as a side effect without calling `this.notify()`.
**Fix:** Pass/clear the seek timer ref in `useClockServerSync` when resetting scrub state, and notify subscribers in `PlaybackClockController` if `isScrubbing` transitioned from `true` to `false`.

### IN-03: Unquoted shell variables in `.husky/pre-commit`

**File:** `.husky/pre-commit:31,58,76`
**Issue:** `$STAGED_PY`, `$STAGED_TS`, and `$STAGED_PY_TESTS` are passed unquoted to `bandit`, `vitest`, and `pytest`, which will word-split on filenames containing spaces or glob characters.
**Fix:** Pass staged filenames via `xargs -0` using `git diff --cached --name-only -z` or safely loop over lines.

### IN-04: `src/i18n/index.ts` bypasses Valibot schema validation for `get_locale`

**File:** `src/i18n/index.ts:199-214`
**Issue:** `loadLocale()` imports `callable` directly and performs manual property checks instead of validating against `LocaleResultSchema`.
**Fix:** Validate the `get_locale` response with `LocaleResultSchema` (using `v.safeParse`) to keep all RPC boundaries consistent with Phase 48's fail-closed contract validation.

### IN-05: Minor duplication across RPC modules, `formatMs`, and test assertion

**File:** `src/core/rpc/audio.ts:17` (and `ecosystem.ts`, `library.ts`, `playback.ts`, `settings.ts`); `src/shared/components/InteractiveRow.tsx:41` & `src/utils.ts:3`; `tests/contract/test_codegen_contracts.py:106`
**Issue:** The `asSchema` cast helper is duplicated in all 5 `src/core/rpc/*.ts` modules; `formatMs` is identically implemented in both `InteractiveRow.tsx` and `src/utils.ts`; `tests/contract/test_codegen_contracts.py:106` has a redundant `or False` in `assert DEFAULT_SETTINGS[leaf.name] is not None or False`.
**Fix:** Move `asSchema` to `src/core/rpc/base.ts`, import `formatMs` from `src/utils.ts` in `InteractiveRow.tsx`, and drop `or False` from the contract test assertion.

---

_Reviewed: 2026-12-20T15:25:00Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: standard_
