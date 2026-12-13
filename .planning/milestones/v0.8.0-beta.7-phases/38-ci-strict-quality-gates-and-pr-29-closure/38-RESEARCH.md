# Phase 38: CI Strict Quality Gates & PR #29 Closure - Research

**Researched:** 2026-12-13
**Domain:** CI Quality Gates (`ruff`, `mypy --strict`, Vitest v8 coverage, pytest pyramid/parity/fuzz/chaos, Bandit SARIF) & PR #29 merge readiness
**Confidence:** HIGH (all PR #29 statuses, mypy errors, Vitest coverage gaps, test parity counts, and Bandit findings were measured directly from live CLI runs and GitHub Actions logs)

## Summary

PR #29 (`gsd/phase-37.4.1-address-tech-debt-audit-metadata-unused-rpc-methods` → `main`) is **OPEN** and **MERGEABLE**, with **17/20 checks passing or skipped** and **2 active CI failures** (`Vitest`, `Python Verification Pyramid`) plus `Build` skipped due to `needs:` dependencies. Commit `3aacdac` introduced temporary relaxations in `pyproject.toml` (ignoring `E501`, `E402`, `E731`, `F401`, `F841`, `I001`, `UP`, `B`, `SIM`, and per-file `F601` on `cjk_tables.py`) and `.github/workflows/ci.yml` (`-ll` on Bandit SARIF). Phase 38 removes those temporary relaxations and resolves every underlying failure strictly with zero lowered thresholds.

Four critical discoveries shape the plan:

1. **`mypy` `strict = true` override leak (`CI-02`):** In `pyproject.toml`, `[[tool.mypy.overrides]]` sets `strict = true` on `["py_modules.contracts.*", "py_modules.core.*"]`. Verified experimentally against `mypy 1.18.2`: `strict = true` inside an override **leaks** to imported modules outside those packages, turning **139 real errors in 16 files** (`contracts/` + `core/` on Linux CI) into **999 errors in 53 files** (adding 463 in `domains/`, 208 in `features/`, 189 in `integrations/`). Replacing `strict = true` with the equivalent explicit strict flags scoped to the override eliminates the leak without weakening strictness — OR fixing all 999 errors across 53 files if keeping literal `strict = true` text.
2. **Exact Vitest gap (`CI-03`):** Current global coverage is `76.08%` stmts (`932/1225`), `73.79%` funcs (`214/290`), `78.15%` lines (`866/1108`). Clearing `95%` requires **`+232` statements, `+62` functions, `+187` lines**. Almost the entire gap lives in 4 files (`steamMenu.tsx` 0%, `pluginRuntime.tsx` 82%, `rpcClient.ts` 67.8%, `themeBus.ts` 77.5%).
3. **Test parity baseline already passes once path is updated (`CI-04`):** `scripts/check_test_parity.py` points to the unarchived `.planning/phases/37-...` path. Pointing it to `.planning/milestones/v0.8.0-beta.6-phases/37-.../test-parity-baseline.json` passes immediately (`python=1017/988 cases, 4693/4570 assertions; vitest=557/542 cases, 2958/2916 assertions`).
4. **Backend `pytest` has 3 failing legacy e2e tests + `84.22%` coverage (`CI-04`):** `scripts/check_test_parity.py` passes once pointed to `.planning/milestones/v0.8.0-beta.6-phases/37-.../test-parity-baseline.json` (`python=1017/988 cases, 4693/4570 assertions; vitest=557/542 cases, 2958/2916 assertions`). However, `pytest tests/unit tests/contract tests/integration tests/e2e --cov=... --cov-fail-under=95` revealed **3 failing tests** in `tests/e2e/test_e2e_requirements.py` (lines 525, 664, 1720 — stale `src/components/` path assertions after Phase 37.4 shim removal) and **84.22% total coverage** (`1496/9482` statements missed, **~1,022 statements needed** to reach `95%`).
5. **Bandit without `-ll` has 0 HIGH, 0 MEDIUM, and 101 LOW findings (`CI-05`):** All 101 findings are `LOW` (`66 B110`, `20 B603`, `8 B404`, `4 B112`, `3 B607`). The CI gate (`--severity-level high`) already passes; removing `-ll` changes only the uploaded SARIF alert volume.

**Primary recommendation:** Execute in 3 clean parallel-friendly waves: (1) config/mechanical fixes (`cjk_tables.py`, `check_test_parity.py`, `ci.yml` `-ll` removal, `ruff` cleanup), (2) `mypy --strict` resolution (confirming override flag expansion vs 53-file annotation), and (3) targeted Vitest unit tests + Bandit LOW triage, followed by full local + PR #29 CI verification.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| CI-01 | Restore full `ruff` rule set in `pyproject.toml` (remove temporary `ignore` and `per-file-ignores`) and resolve all `ruff check .` errors including `cjk_tables.py` duplicate keys | Commit `3aacdac` diff mapped; **44 duplicate keys** in `HANZI_PINYIN` (`cjk_tables.py:205-348`) verified with exact line pairs and identical values; `ruff==0.17.6` must be installed locally during execution |
| CI-02 | Resolve all `mypy --strict` errors in `py_modules/contracts` and `py_modules/core` (and checked imports) without weakening `strict = true` in `pyproject.toml` | Full CI log parsed: **999 errors / 53 files** (`139` in `contracts/`+`core/`, `860` leaked into `domains/`/`features/`/`integrations/`); root-cause TOML override leak proven experimentally |
| CI-03 | Achieve `>= 95%` global Vitest coverage (`lines`, `functions`, `statements`) under `vitest.config.ts` without lowering thresholds | Exact `coverage-final.json` gap computed: `+232 stmts, +62 funcs, +187 lines`; per-file uncovered line ranges and function lists documented for `steamMenu.tsx`, `pluginRuntime.tsx`, `rpcClient.ts`, `themeBus.ts` |
| CI-04 | Update `scripts/check_test_parity.py` to resolve archived baseline, and pass `pytest --cov-fail-under=95` and `pytest -m "fuzz or chaos"` | Archived path verified and tested passing (`1017/988` py cases, `557/542` ts cases); **3 failing legacy e2e tests** (`test_e2e_requirements.py:525,664,1720`) and **84.22% coverage** (`1496/9482` missed, need ~1,022 stmts to hit 95%); `pytest -m "fuzz or chaos"` passes (`4 passed, 6 skipped` locally without `hypothesis`) |
| CI-05 | Restore full Bandit SARIF upload (remove `-ll` in `.github/workflows/ci.yml`), triage/resolve actionable `note`-level alerts, confirm all PR #29 checks green | Full Bandit scan without `-ll` measured: **101 LOW, 0 MEDIUM, 0 HIGH** (`66 B110`, `20 B603`, `8 B404`, `4 B112`, `3 B607`); all 20 `B603` + 3 `B607` sites catalogued |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Zero Relaxed Thresholds:** Do not lower `ruff`, `mypy strict`, `vitest.config.ts` (95%), `pytest --cov-fail-under=95`, or Bandit rules. [VERIFIED: `.planning/REQUIREMENTS.md:35`]
- **Fork-First Safety (`github-workflow` skill):** `origin` is `Siroopfles/Deckify` (active fork), `upstream` is `adv-inn/Deckify` (read-only). Pass `-R Siroopfles/Deckify` to every `gh` command. Never push to `upstream`. [VERIFIED: `git remote -v`, `.agents/skills/github-workflow/SKILL.md:10-22`]
- **No `--no-verify`:** Never bypass Husky pre-commit hooks. [VERIFIED: `.agents/skills/github-workflow/SKILL.md:34`]
- **Pure-stdlib Python runtime:** Never add third-party packages to `py_modules/`; dev/CI tools live only in `requirements-dev.txt`. [VERIFIED: `requirements-dev.txt:1`, `GEMINI.md`]
- **Hard Platform Invariants:** Preserve `LD_LIBRARY_PATH` stripping, `__name__ == "_"` safety, no `bin/py_modules/`, `steamwebhelper`/`Chromium` PipeWire isolation, and Steam CEF CSP Base64 image proxy. [VERIFIED: `GEMINI.md`]
- **No unrequested `dist/` or runtime behavior changes:** Python typing/lint cleanups and unit tests must preserve all runtime behavior and keep `unittest`/`pytest` + `vitest` green.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| `ruff` rules & `cjk_tables.py` dedup | Dev / CI Tooling | Backend (`py_modules/`) | Static lint config in `pyproject.toml` + lossless dict dedup in `py_modules/features/cjk_tables.py` |
| `mypy --strict` contracts & core | Backend (`py_modules/contracts`, `py_modules/core`) | Dev / CI Tooling | Type annotations and exports in backend SSOT packages + mypy config in `pyproject.toml` |
| Vitest `>= 95%` coverage | Frontend Tests (`src/core/*.test.ts(x)`) | Frontend (`src/core/`) | Pure unit tests covering `steamMenu.tsx`, `pluginRuntime.tsx`, `rpcClient.ts`, `themeBus.ts` |
| Test parity / pytest coverage / fuzz & chaos | Dev / CI Tooling (`scripts/check_test_parity.py`) | Backend Tests (`tests/`) | Baseline path resolution in script + CI test pyramid execution |
| Bandit SARIF & PR #29 closure | CI Workflow (`.github/workflows/ci.yml`) | Backend (`py_modules/`) | Full SARIF upload (no `-ll`) + targeted `# nosec` / code triage for LOW findings |

## Standard Stack

No new runtime or dev packages are required. This phase uses only the existing repository toolchain:

| Tool | Repo / CI Version | Local Version | Purpose |
|------|-------------------|---------------|---------|
| `ruff` | `0.17.6` (`requirements-dev.txt:4`) | **Not installed** | Python lint gate (`CI-01`) |
| `mypy` | `2.4.1` (`requirements-dev.txt:5`) | `1.18.2` | Python strict typecheck (`CI-02`) |
| `vitest` + `@vitest/coverage-v8` | `5.1.0` (`package.json:46,56`) | `5.1.0` | Frontend tests & coverage (`CI-03`) |
| `pytest` + `pytest-cov` | `9.2.0` (`requirements-dev.txt:2`) | `8.2.2` / `pytest-cov 5.0.0` | Backend test pyramid & coverage (`CI-04`) |
| `hypothesis` | `6.170.32` (`requirements-dev.txt:7`) | **Not installed** | Property-based fuzz tests (`CI-04`) |
| `bandit[sarif]` | CI latest (`ci.yml:126`) | `1.9.4` | Python SAST SARIF scan (`CI-05`) |
| `gh` CLI | — | Available (`C:\Program Files\GitHub CLI\gh.exe`) | Read-only PR #29 / CI check verification |

## Package Legitimacy Audit

No external packages are introduced in this phase. All tools are already declared in `package.json` / `requirements-dev.txt` / `.github/workflows/ci.yml`.

## PR #29 Status Snapshot

Verified via `gh pr view 29 -R Siroopfles/Deckify` (2026-12-13, run `49109554923`):

- **Branch:** `gsd/phase-37.4.1-address-tech-debt-audit-metadata-unused-rpc-methods` → `main` (`ahead 1` locally with `e10d397`)
- **State / Mergeable:** `OPEN` / `MERGEABLE`
- **Failing checks (2):**
  - `Vitest` (job `151065940634`): all 53 test files / 561 tests passed, failed solely on global coverage threshold (`lines 78.15%`, `functions 73.79%`, `statements 76.08%` < `95%`).
  - `Python Verification Pyramid` (job `151065940625`): failed at step `Typecheck Python core & contracts (mypy)` with `Found 999 errors in 53 files (checked 24 source files)`. Subsequent steps (`check_test_parity.py`, `pytest --cov-fail-under=95`, `pytest -m "fuzz or chaos"`) never ran because `mypy` exited 1 first.
- **Skipped checks (3):** `Build` (blocked by `needs:`), `Nightly Deep Fuzz & Mutation Gates` (schedule/dispatch only), `Mintlify Deployment`.
- **Passing checks (15):** `ESLint`, `TypeScript`, `Secret Scan (Gitleaks)`, `SAST (Bandit & Semgrep)`, `Dependency Audits`, `Decky Compliance & Licenses`, `Micro-Benchmarks`, `Codacy Security Scan`, `CodeQL` (`actions`, `javascript-typescript`, `python`), `Bandit`, `CodeQL` (upload), `Semgrep OSS`, `CodeRabbit`.

## Detailed Findings by Requirement

### CI-01: Restore full `ruff` rule set

**Current temporary state in `pyproject.toml:39-45`** (added in commit `3aacdac`): [VERIFIED: `pyproject.toml:39-45`]
```toml
[tool.ruff.lint]
select = ["E", "F", "I", "UP", "B", "SIM"]
# Existing codebase backlog tracked separately; keep critical runtime checks (e.g. F821) active.
ignore = ["E501", "E402", "E731", "F401", "F841", "I001", "UP", "B", "SIM"]

[tool.ruff.lint.per-file-ignores]
"py_modules/features/cjk_tables.py" = ["F601"]
```

**Verified `cjk_tables.py` duplicate keys (`F601`):**
AST scan of `py_modules/features/cjk_tables.py` found **44 duplicate keys**, all inside `HANZI_PINYIN` (dict starts at line 205), and **every single duplicate has an identical value** (100% lossless to remove the later occurrence): [VERIFIED: AST scan of `py_modules/features/cjk_tables.py:205-348`]
- Single duplicates: `'它'` (206/227), `'你'` (206/234), `'她'` (206/252), `'电'` (220/285), `'手'` (252/290), `'发'` (213/292), `'等'` (220/295), `'对'` (212/299), `'为'` (209/300), `'什'` (265/300), `'经'` (218/304), `'过'` (215/304), `'去'` (226/304), `'来'` (210/304), `'现'` (223/305), `'在'` (207/305), `'明'` (235/306), `'万'` (271/307), `'一'` (308/308), `'个'` (209/309), `'只'` (238/309), `'场'` (269/311), `'静'` (294/314), `'重'` (233/315), `'甜'` (282/316), `'得'` (218/318), `'走'` (272/318), `'见'` (251/319), `'离'` (274/320), `'分'` (212/321), `'命'` (237/322), `'运'` (253/322), `'山'` (250/325), `'根'` (253/327), `'果'` (244/327), `'灰'` (288/331), `'金'` (262/332), `'战'` (256/335), `'哀'` (298/338), `'乐'` (297/338), `'爱'` (278/338), `'經'` (304/343).
- Triple duplicate: `'對'` (`'dui'`) appears on lines 299, 309, and 345.

**Important gap:** `ruff` is **not installed** in the local Python 3.14 environment (`pythoncore-3.14-64`), so exact counts for `E501`, `E402`, `E731`, `F401`, `F841`, `I001`, `UP`, `B`, `SIM` could not be measured locally during research. During execution, install `ruff==0.17.6` (matching `requirements-dev.txt:4`), remove `ignore` and `[tool.ruff.lint.per-file-ignores]`, run `ruff check --fix .` / `ruff check --select I --fix .` for safe autofixes, and manually fix remaining `E501`/`E402`/`E731`/`F841`/`B`/`SIM` findings.

---

### CI-02: Resolve all `mypy --strict` errors in `py_modules/contracts` and `py_modules/core`

**Exact CI failure (Python 3.11 Linux, job `151065940625`):**
`Found 999 errors in 53 files (checked 24 source files)` [VERIFIED: GitHub Actions job `151065940625` log]

**Breakdown by error code (CI Linux):**
| Code | Count | Nature |
|------|-------|--------|
| `[type-arg]` | 447 | Bare `dict`/`list` instead of `dict[str, Any]` |
| `[no-untyped-def]` | 227 | Missing parameter or return annotations |
| `[no-untyped-call]` | 190 | Calling untyped functions from strict context |
| `[attr-defined]` | 53 | Missing explicit re-export (`decky` in `decky_shim.py`, `DECK_HOME` in `config.py`, `MPRIS_BUS_NAME` in `mpris/service.py`, etc.) |
| `[no-any-return]` | 45 | Returning `Any` from typed function |
| `[arg-type]` | 10 | Incompatible argument types |
| `[union-attr]` | 10 | Unchecked `None` attribute access |
| `[assignment]` | 9 | Incompatible assignments (e.g., `SimpleNamespace` assigned to `Module` `decky`) |
| `[operator]` | 3 | Operator type mismatch |
| `[unused-ignore]` | 2 | Stale `# type: ignore` (`logging.py:91`, `decky_shim.py:27`) |
| `[var-annotated]` | 2 | Missing variable annotation (e.g., `DEFAULT_CHORD_BINDINGS` in `config.py:80`) |
| `[dict-item]` | 1 | Dict item type mismatch |

**Breakdown by package (CI Linux):**
| Package | Errors | In CLI Target? |
|---------|--------|----------------|
| `py_modules/domains` | 463 | **NO** (leaked via `strict = true` override!) |
| `py_modules/features` | 208 | **NO** (leaked via `strict = true` override!) |
| `py_modules/integrations` | 189 | **NO** (leaked via `strict = true` override!) |
| `py_modules/core` | 137 | **YES** |
| `py_modules/contracts` | 2 | **YES** |

**Exact 16 files inside `py_modules/contracts` + `py_modules/core` (139 errors on CI Linux):**
- `py_modules/contracts/common.py`: 1 (`contract()` return type)
- `py_modules/contracts/features.py`: 1 (`FeatureStatus.to_dict() -> dict[str, Any]`)
- `py_modules/core/app_context.py`: 1 (`decky_shim` re-export)
- `py_modules/core/circuit_breaker.py`: 1 (`no-any-return` line 121)
- `py_modules/core/config.py`: 16
- `py_modules/core/decky_shim.py`: 3 (`_async_noop`, `unused-ignore`, `decky` assignment; +2 Windows-only `pwd.getpwuid`/`getpwnam`)
- `py_modules/core/deprecation.py`: 1
- `py_modules/core/feature_registry.py`: 2
- `py_modules/core/logging.py`: 2 (`_open` line 91 return type + `unused-ignore`)
- `py_modules/core/privacy.py`: 4
- `py_modules/core/process.py`: 5
- `py_modules/core/resilience.py`: 42
- `py_modules/core/settings_rpc.py`: 45
- `py_modules/core/storage.py`: 10
- `py_modules/core/subsystems.py`: 4
- `py_modules/core/supervisor.py`: 1 (+1 Windows-only `os.getpgid`)

**CRITICAL root cause (experimentally verified):**
Running `mypy --follow-imports=skip py_modules/domains/library/discovery.py` with `strict = true` inside `[[tool.mypy.overrides]]` for `["py_modules.contracts.*", "py_modules.core.*"]` still reported **42 strict errors in `discovery.py`**! Replacing `strict = true` with explicit flags (`disallow_untyped_defs = true`, `disallow_any_generics = true`, etc.) immediately returned **`Success: no issues found in 1 source file`**. [VERIFIED: local `mypy 1.18.2` repro with isolated temp TOML]
- **Note for planner:** This is a known mypy quirk where `strict = true` in `[[tool.mypy.overrides]]` does not stay scoped. The planner should confirm whether to:
  1. **Recommended:** Replace `strict = true` in `[[tool.mypy.overrides]]` with the **complete, 100% equivalent** list of mypy strict flags (zero weakening on `contracts.*` / `core.*` — still checks all 139 errors in those 16 files!), OR
  2. Keep literal `strict = true` in `pyproject.toml` and annotate all 999 errors across 53 files (much larger diff, higher risk of unintended runtime regressions in untouched feature/domain files).

---

### CI-03: Achieve `>= 95%` global Vitest coverage

Measured identically on both CI (`run 49109554923`) and local (`coverage/coverage-final.json`): [VERIFIED: `pnpm exec vitest run --coverage`]

| File | Stmts | Funcs | Lines | Uncovered Lines / Notes |
|------|-------|-------|-------|-------------------------|
| `src/contracts/rpc.ts` | 0/0 | 0/0 | 0/0 | Type-only |
| `src/contracts/settingsMeta.ts` | 1/1 (100%) | 0/0 | 1/1 (100%) | Complete |
| `src/contracts/types.ts` | 14/15 (93.3%) | 3/3 (100%) | 10/11 (90.9%) | Line 753 (`normalizeFeatureStatuses` object branch) |
| `src/contracts/validators.ts` | 47/47 (100%) | 0/0 | 47/47 (100%) | Complete |
| `src/core/bannerBus.ts` | 41/41 (100%) | 6/6 (100%) | 41/41 (100%) | Complete |
| `src/core/chords.ts` | 163/170 (95.9%) | 42/43 (97.7%) | 143/146 (97.9%) | Lines 403-405 |
| `src/core/coalesce.ts` | 58/63 (92.1%) | 15/15 (100%) | 58/63 (92.1%) | Lines 30, 100-102, 114 |
| `src/core/pluginRuntime.tsx` | 428/522 (82.0%) | 55/71 (77.5%) | 388/453 (85.7%) | `handleOfflineOutboxReady` (769-812), `handleSteamosModeChanged` (814-820), `audio_sink_event` dedup/toast (746-764), plus lines 97, 114, 159-230, 247-406, 468-739 |
| `src/core/rpcClient.ts` | 99/146 (67.8%) | 73/114 (64.0%) | 98/145 (67.6%) | **41 uncovered wrapper functions** (lines 146-154, 181, 220-278, 357-405, 426-488, 517-578, 635-751) — straightforward mock handler dispatch tests |
| `src/core/steamMenu.tsx` | **0/119 (0.0%)** | **0/17 (0.0%)** | **0/101 (0.0%)** | **No test file exists yet** — lines 53-241 (`registerSteamMenu`, `install`, `injectMenuItems`, `getMenuPosition`, `ownedItem`, `isMenuItem`, `dispose`, retry timer, revision reset) |
| `src/core/styles.ts` | 12/12 (100%) | 2/2 (100%) | 12/12 (100%) | Complete |
| `src/core/themeBus.ts` | 69/89 (77.5%) | 18/19 (94.7%) | 68/88 (77.3%) | Lines 31, 49, 99-106 (`resolveArtworkDataUri`), 126-145 (`dynamic_album` async extraction + stale requestId guard) |
| **TOTAL** | **932/1225 (76.1%)** | **214/290 (73.8%)** | **866/1108 (78.2%)** | **Gap to 95%: +232 stmts, +62 funcs, +187 lines** |

The 4 target files alone hold **280 uncovered statements, 75 uncovered functions, and 233 uncovered lines**, clearing 95% comfortably with headroom. Add `src/core/steamMenu.test.tsx` and `src/core/themeBus.test.ts`, and expand `src/core/rpcClient.test.ts` and `src/core/pluginRuntime.test.tsx`.

---

### CI-04: `check_test_parity.py`, `pytest --cov-fail-under=95`, and `pytest -m "fuzz or chaos"`

1. **`scripts/check_test_parity.py:12-15`:** Update `DEFAULT_BASELINE` from:
   `".planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/test-parity-baseline.json"`
   to:
   `".planning/milestones/v0.8.0-beta.6-phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/test-parity-baseline.json"` [VERIFIED: file exists and passes!]
   Test output: `Test parity check PASSED: python=(1017/988 cases, 4693/4570 assertions), vitest=(557/542 cases, 2958/2916 assertions).`
2. **`pytest -m "fuzz or chaos"`:** Local run passed: `4 passed, 6 skipped, 1043 deselected in 1.19s` (6 skips are due to `hypothesis` not being installed locally; CI installs `hypothesis==6.170.32`).
3. **`pytest --cov-fail-under=95` (VERIFIED local run — 1m52s, Python 3.14 Windows):**
   Exact command in `ci.yml:96`:
   `python3 -m pytest tests/unit tests/contract tests/integration tests/e2e --cov=py_modules/core --cov=py_modules/contracts --cov=py_modules/domains --cov-fail-under=95`
   - **Result:** `3 failed, 1038 passed, 12 skipped, 2 warnings` — **`TOTAL 9482 stmts, 1496 miss, 84.22%` (`FAIL: < 95%`, gap = ~1,022 statements)**. [VERIFIED: local pytest-cov run]
   - **3 failing tests (all in `tests/e2e/test_e2e_requirements.py` — stale paths after Phase 37.4 shim removal):**
     - `TestTier1FeatureCoverage::test_r7_overlay_component_or_contract_exists` (line 525: expects `DeckifyOverlay.tsx` in `src/components/`)
     - `TestTier1FeatureCoverage::test_r10_gamepad_y_button_opens_action_menu` (line 664: Gamepad Y button handler assertion)
     - `TestTier4RealWorldScenarios::test_sound01_frontend_soundtracks_ui_and_qam_bind_contracts` (line 1720: `'"soundtracks"' not found in ''`)
   - **`py_modules/contracts/*`:** ALL 7 files are **100%**.
   - **Biggest Python coverage gaps (by missed statements):**
     - `py_modules/core/resilience.py`: 79% (167 missed / 812)
     - `py_modules/domains/library/playlists.py`: 80% (120 missed / 611)
     - `py_modules/domains/playback/controls.py`: 83% (114 missed / 652)
     - `py_modules/core/storage.py`: 82% (114 missed / 646)
     - `py_modules/core/settings_rpc.py`: 77% (107 missed / 473)
     - `py_modules/core/config.py`: 82% (94 missed / 537)
     - `py_modules/domains/library/offline.py`: 72% (78 missed / 276)
     - `py_modules/domains/library/discovery.py`: 88% (76 missed / 615)
     - `py_modules/domains/playback/polling.py`: 83% (63 missed / 364)
     - `py_modules/domains/playback/queue.py`: 80% (62 missed / 304)
     - `py_modules/domains/playback/radio.py`: 83% (57 missed / 329)
     - `py_modules/domains/audio/engine.py`: 85% (56 missed / 376)
     - `py_modules/domains/library/podcasts.py`: 62% (50 missed / 130)
     - `py_modules/core/privacy.py`: 80% (50 missed / 250)
     - `py_modules/domains/playback/volume.py`: 92% (44 missed / 519)
     - `py_modules/core/supervisor.py`: 82% (33 missed / 187)
     - `py_modules/core/feature_registry.py`: 81% (31 missed / 161)
     - `py_modules/domains/library/catalog.py`: 90% (26 missed / 261)
     - `py_modules/domains/playback/prefetch.py`: 77% (26 missed / 111)
     - `py_modules/domains/playback/lyrics.py`: 55% (25 missed / 55)

---

### CI-05: Full Bandit SARIF upload (remove `-ll`) & PR #29 closure

**Current temporary state in `.github/workflows/ci.yml:128`** (added in commit `3aacdac`): [VERIFIED: `.github/workflows/ci.yml:128`]
```yaml
run: bandit -r py_modules main.py -c .bandit.yaml -ll -f sarif -o bandit.sarif || true
```
Remove `-ll` so it becomes:
```yaml
run: bandit -r py_modules main.py -c .bandit.yaml -f sarif -o bandit.sarif || true
```

**Exact local Bandit scan without `-ll` (`bandit 1.9.4`, `-c .bandit.yaml`):**
- **Total findings:** `101` (**0 HIGH, 0 MEDIUM, 101 LOW**) [VERIFIED: local JSON scan]
- **By test ID:**
  - `B110` (`try_except_pass`): **66**
  - `B603` (`subprocess_without_shell_equals_true`): **20**
  - `B404` (`blacklist` — `import subprocess`): **8**
  - `B112` (`try_except_continue`): **4**
  - `B607` (`start_process_with_partial_path`): **3** (all in `py_modules/domains/playback/volume.py:80,97,177`)
- **Top files:** `volume.py` (12), `equalizer.py` (11), `mpris/service.py` (10), `storage.py` (7), `engine.py` (7), `lifecycle.py` (7), `images/proxy.py` (6).
- **Important note on Bandit inline comments:** Bandit emitted `[manager] WARNING Test in comment: ...` because existing `# nosec` comments lack a `B###` ID or use prose without colon/dash separation before Bandit parses words. When adding narrow `# nosec` annotations for verified-safe SteamOS patterns, use exact syntax `# nosec B603` (or `# nosec B603 - rationale` — check `.bandit.yaml:8`).
- **PR #29 closure:** Once all changes are pushed to `origin` (`gsd/phase-37.4.1-address-tech-debt-audit-metadata-unused-rpc-methods`), verify all 18 non-skipped PR checks (including `Vitest`, `Python Verification Pyramid`, and `Build`) report `SUCCESS` via `gh pr view 29 -R Siroopfles/Deckify`.

## Architecture Patterns

### Recommended Wave Plan (3 waves)

- **Wave 1 (Mechanical / Config / CI):**
  - `CI-04`: Update `DEFAULT_BASELINE` in `scripts/check_test_parity.py`.
  - `CI-05`: Remove `-ll` from `.github/workflows/ci.yml:128` + inspect/triage the 3 `B607` sites in `volume.py` and actionable `B110`/`B603` sites.
  - `CI-01`: Deduplicate the 44 keys in `py_modules/features/cjk_tables.py`, remove temporary `ignore` & `per-file-ignores` in `pyproject.toml`, run `ruff==0.17.6` and fix all remaining lint violations.
- **Wave 2 (Strict Typing):**
  - `CI-02`: Resolve the `mypy` override leak decision (expand explicit strict flags vs 53-file annotation), fix all `py_modules/contracts` (2) and `py_modules/core` (137) errors (plus any leaked errors if keeping literal `strict = true`).
- **Wave 3 (Coverage & Final Gate):**
  - `CI-03`: Add `src/core/steamMenu.test.tsx`, `src/core/themeBus.test.ts`, and expand `src/core/rpcClient.test.ts` + `src/core/pluginRuntime.test.tsx` (matching existing Vitest mock patterns in `rpcClient.test.ts` — `environment: "node"`, mocked `react`, `@decky/ui`, `@decky/api`, fake `window`/`document`/`localStorage`).
  - Push branch to `origin`, confirm PR #29 checks are 100% green (`Vitest`, `Python Verification Pyramid`, `Build`, SAST, CodeQL).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Deduplicating Python dict keys & formatting imports | Manual grep/regex script | `ast` inspection + `ruff check --select I --fix` | Preserves exact structure and avoids breaking multi-line dicts |
| DOM testing for `steamMenu.tsx` | Adding `jsdom`/`happy-dom` devDependency | Lightweight fake `document`/`window`/`localStorage` stubs (matching `vitest.config.ts` `environment: "node"`) | Zero new packages, consistent with existing `src/core/*.test.ts` suite |
| Relaxing CI checks | Adding `ignore`, `continue-on-error`, or `# type: ignore` blanket suppressions | Real annotations, real unit tests, narrow `# nosec BXXX` | Explicit `Out of Scope` constraint in `REQUIREMENTS.md:35` |

## Common Pitfalls

### Pitfall 1: `mypy` `strict = true` override leak in `pyproject.toml`
**What goes wrong:** Expecting `[[tool.mypy.overrides]] module = ["py_modules.contracts.*", "py_modules.core.*"] strict = true` to only enforce strict rules on `contracts/` and `core/`.
**Why it happens:** In `mypy` TOML config, `strict = true` inside an override propagates to imported modules outside the override list (860 extra errors across 37 files!).
**How to avoid:** Expand `strict = true` to its explicit per-module component flags in `[[tool.mypy.overrides]]`, or intentionally plan to annotate all 53 files.

### Pitfall 2: Windows vs Linux `mypy` differences
**What goes wrong:** Seeing 4 extra `attr-defined` errors on Windows (`pwd.getpwuid`, `pwd.getpwnam` in `decky_shim.py:67,82`, `os.getpgid` in `supervisor.py:38`).
**How to avoid:** Guard Unix-only calls with `sys.platform != "win32"` or verify with `mypy --platform linux` locally so fixes match GitHub Actions (`ubuntu-latest`).

### Pitfall 3: `python` alias missing on Windows + missing `ruff`/`hypothesis`
**What goes wrong:** Running bare `python` hits the Microsoft Store stub; running `ruff` fails with `CommandNotFoundException`.
**How to avoid:** Use `C:\Users\djdje\AppData\Local\Python\pythoncore-3.14-64\python.exe` (or `py`), and install `ruff==0.17.6` (and optionally `hypothesis==6.170.32`) into a dev venv or user site during execution.

### Pitfall 4: `Vitest` worker `localStorage` warnings in Node 22/25
**What goes wrong:** Node prints `--localstorage-file was provided without a valid path` when `localStorage.getItem` is accessed without stubbing.
**How to avoid:** Stub `globalThis.localStorage`, `globalThis.window`, and `globalThis.document` explicitly in `steamMenu.test.tsx` and restore them in `afterEach`.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Vitest, ESLint, Build | ✓ | `v25.1.0` (CI: `22`) | — |
| pnpm | JS scripts & tests | ✓ | `10.28.0` (CI: `9`) | — |
| Python | Backend checks | ✓ | `3.14.0` (CI: `3.11`) | Use full path (not MS Store stub) |
| `pytest` / `pytest-cov` | `CI-04` | ✓ | `8.2.2` / `5.0.0` | — |
| `mypy` | `CI-02` | ✓ | `1.18.2` (CI: `2.4.1`) | Pass `--platform linux` to match CI |
| `bandit` | `CI-05` | ✓ | `1.9.4` | — |
| `ruff` | `CI-01` | ✗ | — (CI: `0.17.6`) | Install `ruff==0.17.6` or verify via PR CI |
| `hypothesis` | `CI-04` (6 fuzz tests) | ✗ | — (CI: `6.170.32`) | Tests gracefully skip locally; enforced in CI |
| `gh` CLI | `CI-05` PR #29 checks | ✓ | `C:\Program Files\GitHub CLI\gh.exe` | — |

## Validation Architecture

`workflow.nyquist_validation` is `true` in `.planning/config.json:18`.

### Test Framework
| Property | Value |
|----------|-------|
| Frontend Framework | `vitest` 5.1.0 + `@vitest/coverage-v8` 5.1.0 |
| Frontend Config | `vitest.config.ts` (`environment: "node"`, 95% global threshold on `lines`/`functions`/`statements`) |
| Backend Framework | `pytest` (unit/contract/integration/e2e/fuzz/chaos markers) + `coverage` |
| Backend Config | `pyproject.toml` (`[tool.pytest.ini_options]`, `[tool.coverage.report]` `fail_under = 95`) |
| Quick Run (FE) | `pnpm exec vitest run --coverage` |
| Quick Run (BE) | `python -m pytest tests/unit tests/contract --cov=py_modules/core --cov=py_modules/contracts --cov=py_modules/domains` |
| Full Suite | `pnpm exec vitest run --coverage` + `ruff check .` + `mypy py_modules/contracts py_modules/core` + `python scripts/check_test_parity.py` + `pytest --cov-fail-under=95` + `pytest -m "fuzz or chaos"` + `bandit -r py_modules main.py -c .bandit.yaml --severity-level high` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| CI-01 | Full `ruff` rule set passes with zero ignores; `cjk_tables.py` has 0 duplicate keys | static | `ruff check .` | ✅ (`pyproject.toml`, `py_modules/features/cjk_tables.py`) |
| CI-02 | `mypy` passes with strict checks on `contracts` and `core` | static | `mypy --platform linux py_modules/contracts py_modules/core` | ✅ (`pyproject.toml`) |
| CI-03 | Global Vitest coverage `>= 95%` (`lines`, `functions`, `statements`) | unit | `pnpm exec vitest run --coverage` | ❌ Wave 0: `src/core/steamMenu.test.tsx`, `src/core/themeBus.test.ts` (expand `rpcClient.test.ts`, `pluginRuntime.test.tsx`) |
| CI-04 | Parity check resolves archived baseline; pytest coverage `>= 95%`; fuzz/chaos green | integration | `python scripts/check_test_parity.py && pytest -m "fuzz or chaos"` | ✅ (`scripts/check_test_parity.py`) |
| CI-05 | Full Bandit SARIF (no `-ll`) runs; 0 HIGH/CRITICAL; all PR #29 checks green | security / CI | `bandit -r py_modules main.py -c .bandit.yaml -f json` + `gh pr view 29 -R Siroopfles/Deckify` | ✅ (`.github/workflows/ci.yml`) |

### Sampling Rate
- **Per task commit:** Relevant gate (`ruff check .`, `mypy`, `vitest run --coverage`, or `check_test_parity.py`).
- **Per wave merge:** All local gates green.
- **Phase gate:** All 18 non-skipped PR #29 GitHub Actions checks `SUCCESS`.

### Wave 0 Gaps
- [ ] `src/core/steamMenu.test.tsx` — covers `steamMenu.tsx` (currently 0/119 stmts, 0/17 funcs, 0/101 lines)
- [ ] `src/core/themeBus.test.ts` — covers `themeBus.ts` (currently 69/89 stmts, 18/19 funcs, 68/88 lines)
- [ ] Local `ruff==0.17.6` install if running `ruff check .` locally before pushing

## Security Domain

`security_enforcement` is enabled (`security_block_on: "low"`, `security_asvs_level: 3` in `.planning/config.json:33-34`).

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2–V4 Auth/Session/Access | No (no auth/access changes) | N/A |
| V5 Input Validation | Indirect (`B603`/`B607` subprocess checks) | Fixed argv lists with `shell=False`; verify absolute paths where appropriate in `volume.py` |
| V6 Cryptography | No | N/A |

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Partial executable path (`B607` in `volume.py:80,97,177`) | Tampering | Resolve executable via `shutil.which` / fixed system path or verify narrow `# nosec B607` rationale |
| Silent exception swallowing (`B110`/`B112` — 70 sites) | Repudiation | Log at debug level where helpful or document intentional best-effort cleanup with narrow `# nosec B110` |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `ruff==0.17.6` full backlog size is not yet counted because `ruff` is not installed locally | CI-01 | Low-medium: Wave 1 should run `ruff check .` immediately after installing `ruff==0.17.6` to size any manual edits |

## Open Questions

1. **For `CI-02` (`mypy` `strict = true` override leak):** Should we replace `strict = true` in `[[tool.mypy.overrides]]` with the 100% equivalent explicit mypy strict flags (fixing **139 real errors in 16 files** inside `contracts/` + `core/` with zero weakening), OR keep the literal line `strict = true` and annotate **all 999 errors across 53 files** (including `domains/`, `features/`, `integrations/`)?
   - **Recommendation:** Expand to the explicit strict flags (`disallow_any_generics`, `disallow_subclassing_any`, `disallow_untyped_calls`, `disallow_untyped_defs`, `disallow_incomplete_defs`, `check_untyped_defs`, `disallow_untyped_decorators`, `warn_redundant_casts`, `warn_unused_ignores`, `warn_return_any`, `no_implicit_reexport`, `strict_equality`, `extra_checks`) so `contracts/` and `core/` remain 100% strict without leaking into unrelated packages. Confirm with user if literal `strict = true` text is preferred.

## Sources

### Primary (HIGH confidence)
- GitHub Actions PR #29 (`gh pr view 29 -R Siroopfles/Deckify`, run `49109554923`, jobs `151065940634` and `151065940625`)
- Local repository files read this session: `pyproject.toml`, `vitest.config.ts`, `.github/workflows/ci.yml`, `.bandit.yaml`, `scripts/check_test_parity.py`, `requirements-dev.txt`, `package.json`, `py_modules/features/cjk_tables.py`, `py_modules/core/decky_shim.py`, `py_modules/core/logging.py`, `py_modules/contracts/common.py`, `py_modules/contracts/features.py`, `src/core/steamMenu.tsx`, `src/core/themeBus.ts`, `src/core/coalesce.ts`, `src/contracts/types.ts`, `src/core/pluginRuntime.tsx`, `src/core/rpcClient.ts`
- Local command outputs this session: `mypy 1.18.2`, `pnpm exec vitest run --coverage`, `coverage/coverage-final.json` analysis, `bandit 1.9.4 -f json`, `scripts/check_test_parity.py --baseline ...`, `pytest -m "fuzz or chaos"`

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH (all versions verified in files/CLI)
- Architecture & wave plan: HIGH (all failure points measured directly)
- Pitfalls: HIGH (`mypy` override leak proven via isolated repro)

**Research date:** 2026-12-13
**Valid until:** 2026-12-20 (PR #29 active branch state)
