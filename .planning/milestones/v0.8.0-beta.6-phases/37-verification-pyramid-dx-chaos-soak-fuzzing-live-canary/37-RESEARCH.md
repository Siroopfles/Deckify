# Phase 37: Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary - Research

**Researched:** 2026-12-07
**Domain:** Testing Pyramid, Contributor DX, Property Fuzzing, Chaos/Soak, Mutation Testing, Benchmarking, Compatibility Matrix, Live Hardware Canary
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Split the two coupled frontend test monoliths (`src/index.test.tsx` — 2,781 lines, and `src/components/DeckifyExpandedModal.test.tsx` — 2,429 lines) by feature/layer alongside their owning modules in `src/`, and incrementally organize the ~40 legacy `tests/test_*.py` modules into `tests/{unit,contract,integration,e2e}/` while preserving all existing assertions. — **Reversibility:** `costly` — reorganizes test file paths across `src/` and `tests/` and updates CI/script test discovery.
- **D-02:** Use `vcrpy` (as a dev/CI dependency only, never bundled into runtime `py_modules/`) for Python and `msw` (`msw/node`) for Vitest frontend to record and replay deterministic offline VCR cassettes for Spotify Web API, LRCLIB, and Steam CDP, with automatic header/body token-scrubbing (`Authorization`, `access_token`, `refresh_token`, `client_secret`) and strict failure on unhandled network requests. — **Reversibility:** `costly` — introduces `vcrpy` and `msw` dev dependencies and shared VCR cassette fixtures.
- **D-03:** Enforce an assertion/test-case parity check before and after splitting the test monoliths so zero assertions are silently dropped, and enforce a **>= 95% coverage threshold** on core modules (`py_modules/core/`, `py_modules/contracts/`, `py_modules/domains/`, `src/core/`, `src/contracts/`) in CI.
- **D-04:** Run fast `unit` + `contract` layers by default for local `pnpm test` / `.husky/pre-commit`, and run the full 4-layer pyramid (`unit` + `contract` + `integration` + `e2e`) in CI and via `pnpm run test:all`.
- **D-05:** Create `pyproject.toml` as the single source of truth for `ruff`, `mypy`, `pytest`, and `coverage`: enforce `ruff` as a hard error across all Python code, and enforce `mypy --strict` on `py_modules/contracts/` and `py_modules/core/` while allowing gradual typing (`disallow_untyped_defs = false`) on legacy modules and `tests.*`. — **Reversibility:** `costly` — establishes Python lint/typecheck gates in CI and pre-commit.
- **D-06:** Enforce all 3 custom ESLint AST rules in `eslint.config.js` as hard **`error`**s: (1) missing/unknown i18n keys in `t(...)` calls, (2) `flow-children="row"` (must use `"horizontal"` for GamepadUI spatial nav), and (3) raw `<img>` tags (must use `DeckifyImage` for Steam CEF CSP Base64 proxying, with explicit `eslint-disable-next-line` + rationale only inside `DeckifyImage.tsx` or test stubs).
- **D-07:** Adopt `pytest` as the primary Python test runner in `pyproject.toml` and `package.json` (`test:python`), running both existing `unittest.TestCase` / `IsolatedAsyncioTestCase` suites and new `pytest` / `hypothesis` suites seamlessly.
- **D-08:** Add a cross-platform `watch + SSH` hot-reload workflow (`pnpm run dev:sync` / `scripts/dev-watch.mjs` + `deploy.sh` integration) combining `rollup -c -w` with debounced upload of changed `dist/index.js` and `py_modules/` files and targeted `plugin_loader` restart.
- **D-09:** Run fast `hypothesis` / `fast-check` fuzzing profiles (~100 runs with deterministic seed logging) and fault-injection chaos tests (429 bursts, Wi-Fi drops, corrupt JSON/VDF/cache, rapid sleep/wake) on every PR in CI; run deep fuzzing profiles (5,000+ runs) and the 24-hour Steam Machine soak test as nightly / pre-release gates.
- **D-10:** Enforce scoped mutation testing (`mutmut` for Python, `@stryker-mutator/vitest-runner` for TypeScript) with a **`>= 80%` mutation score gate** on critical core modules (`PlaybackStateMachine`, OAuth/PKCE, `TokenBucketScheduler`, `vdf_parser.py`, LRC parsers) on nightly / release-tag runs plus a local `pnpm run test:mutation` script.
- **D-11:** Run CI micro-benchmarks (`_main` startup, RPC latency, Base64 image proxy throughput, JS bundle parse time) with generous absolute ceilings on PRs plus relative baseline comparison (`<= 20%` regression threshold) and a PR summary table so shared CI runner noise does not cause false positives.
- **D-12:** Require strict leak/stability pass criteria for the 24-hour Steam Machine soak test: `< 10%` monotonic RSS/heap growth after warm-up, open FD/handle delta `<= +5`, `0` uncaught `TaskSupervisor` crashes, and disk/SQLite cache growth bounded by the configured quota.
- **D-13:** Keep the live Steam Machine canary (`scripts/steam-machine-test.ps1` / `scripts/steam-machine-test.sh` + `scripts/steam-cdp-verify.mjs`) strictly non-destructive by taking a pre-run state/`settings.json` snapshot, restoring it automatically in `finally`/teardown, and executing only read-only or immediately reversible UI/CDP checks.
- **D-14:** Always capture canary logs and CDP screenshots into a gitignored timestamped directory (`artifacts/canary/<timestamp>/`) and enforce exit code `0` (zero console errors, zero uncaught exceptions, all CDP suites passing) before any release tag.
- **D-15:** Document the explicit compatibility matrix in `docs/COMPATIBILITY.md` (covering SteamOS 3.5–3.7+, Decky Loader `v3.3.x` / `v4.0.0-pre*`, Handheld vs. Steam Machine, and Steam Client Stable vs. Beta CDP selectors, including Steam-update/Decky-breakage mitigations) backed by automated CDP selector-fallback checks in `scripts/cdp-tests/`.
- **D-16:** Preserve `scripts/cdp-tests/*.mjs` as the modular source bundled into `scripts/steam-cdp-verify.mjs` via `pnpm run cdp:bundle`, invoked by `scripts/steam-machine-test.ps1`/`.sh` after SSH deploy and backend healthcheck.

### the agent's Discretion
- Exact subdirectory placement of individual legacy `tests/test_*.py` files within `tests/{unit,contract,integration,e2e}/` and exact `vcrpy` / `msw` cassette directory layout (`tests/fixtures/vcr/`).
- Exact absolute micro-benchmark ceiling numbers for shared GitHub Actions runners alongside the `<= 20%` relative regression threshold.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| **TEST-01** | Coupled test monoliths (`src/index.test.tsx`, `DeckifyExpandedModal.test.tsx`) refactored into modular pyramid (`tests/{unit,contract,integration,e2e}/` + `scripts/cdp-tests/`) without losing assertions. | Mapped all 8 `describe()` blocks in `src/index.test.tsx` (2,781 lines) and 10 `describe()` blocks in `src/components/DeckifyExpandedModal.test.tsx` (2,429 lines) plus ~30 legacy `tests/test_*.py` files; assertion-parity verification script pattern defined. |
| **TEST-02** | Automated fault-injection chaos tests (429 bursts, Wi-Fi drops, corrupt JSON/VDF/cache, rapid sleep/wake) and 24-hour Steam Machine memory/handle soak test verify long-session stability. | Chaos suite targets `TokenBucketScheduler`, `CircuitBreaker`, `StorageService`, `vdf_parser.py`, `TaskSupervisor`; 24h soak harness (`scripts/soak_test.py` / SSH runner) measures RSS, `/proc/<pid>/fd`, `TaskSupervisor` crash count, and SQLite/cache size. |
| **TEST-03** | Property-based fuzzing (`hypothesis` for Python, `fast-check` for TypeScript) covers `vdf_parser.py`, `romanize.py`, `cjk_tables.py`, LRC parsers, and untrusted API/CDP payloads. | `hypothesis` (`6.170.32`) profiles (`pr` = 100 examples, `nightly` = 5,000 examples) + `fast-check` (`4.11.0`) with deterministic seed logging and Valibot/contract payload fuzzing. |
| **TEST-04** | Sanitized offline VCR fixtures for Spotify Web API, LRCLIB, and Steam CDP allow 100% deterministic offline test execution in seconds. | `vcrpy` (`9.4.2`) with `record_mode="none"`, `filter_headers`, `before_record_response` token scrubber; `msw` (`3.0.9`, `msw/node`) with `onUnhandledRequest: "error"`. |
| **COMPAT-01** | Explicit compatibility matrix covers SteamOS 3.5–3.7+, Decky Loader API, Handheld vs. Steam Machine, and Steam Client Stable vs. Beta CDP selectors. | `docs/COMPATIBILITY.md` + CDP selector-resilience suite in `scripts/cdp-tests/18-compat-selectors.mjs` covering `QuickAccess_uid2`, `Steam Big Picture Mode`, `SharedJSContext`, React fiber/props fallbacks, and Decky `v3.3.x` / `v4.0.0-pre*` breakage mitigations. |
| **DX-01** | `pyproject.toml` (`ruff`, `mypy`, `pytest`, coverage) aligns with strict `tsconfig.json`, `eslint.config.js`, custom TSX lint rules (missing i18n keys, `flow-children="row"`, raw `<img>`), and fast watch+SSH hot-reload. | `pyproject.toml` SSOT + `requirements-dev.txt` (compatible with existing `ci.yml` `pip-audit` step), ESLint 10 flat-config custom plugin + AST selectors, and `scripts/dev-watch.mjs` (`pnpm run dev:sync`). |
| **ENG-01** | Mutation testing (`mutmut` for Python, `@stryker-mutator/vitest-runner` for TypeScript) gates critical core modules (Playback FSM, OAuth, rate limiter, VDF/LRC parsers). | `mutmut` (`3.10.0`) via `[tool.mutmut]` in `pyproject.toml` + `@stryker-mutator/core` / `vitest-runner` / `typescript-checker` (`10.1.1`) via `stryker.config.json`, `>= 80%` score gate on nightly/release runs. |
| **ENG-02** | Automated CI micro-benchmarks track plugin startup (`_main`), RPC latency, Base64 image proxy throughput, and JS bundle parse time across commits. | Zero-dependency Python `time.perf_counter()` + Node `performance.now()` / `vm.Script` micro-benchmark runner outputting JSON + GitHub Step Summary table with generous PR ceilings and `<= 20%` regression check. |
| **ENG-05** | Non-destructive live smoke-test and CDP canary (`scripts/steam-machine-test.ps1`/`.sh` + `scripts/steam-cdp-verify.mjs`) enforce deterministic pass/fail exit codes with log/screenshot capture before any release tag. | `scripts/steam-machine-test.ps1` and `scripts/steam-machine-test.sh` wrapping `deploy.sh`, SSH healthcheck, pre-run `settings.json` snapshot/restore, `pnpm run cdp:bundle`, and `artifacts/canary/<timestamp>/` capture. |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Pure-stdlib Python runtime:** Runtime plugin code (`main.py`, `py_modules/`) MUST remain 100% Python standard library. All new Python tools (`pytest`, `pytest-asyncio`, `ruff`, `mypy`, `vcrpy`, `hypothesis`, `mutmut`) are strictly dev/CI dependencies in `requirements-dev.txt` / `[project.optional-dependencies]` and MUST NEVER be imported or bundled into `py_modules/`.
- **8 Hard Platform Invariants:**
  1. Steam CEF CSP Base64 image proxy (all external `i.scdn.co` images via `DeckifyImage` / Base64 Data URIs).
  2. GamepadUI spatial navigation (`flow-children="horizontal"`, never `flow-children="row"`).
  3. `os.environ.pop("LD_LIBRARY_PATH", None)` before subprocesses.
  4. Rate-limit discipline (token bucket, no continuous heavy library polling).
  5. `__name__ == "_"` safety (`sys.modules.get(__name__)`).
  6. No `bin/py_modules/` shadowing.
  7. `steamwebhelper` / `Chromium` PipeWire stream isolation.
  8. UID 1000 `deck` privilege split.
- **No `--no-verify`:** Husky `.husky/pre-commit` gates MUST pass without bypassing.
- **Fork-safe GitHub workflow:** `origin` is `Siroopfles/Deckify`; never push to `upstream`.
- **Live Steam Machine safety:** `BatchMode=yes`, `ConnectTimeout=5`, non-destructive read-only or immediately reversible checks, close Playwright CDP before restarting `plugin_loader`, never hijack Deckify's `connect(2, 'Deckify')` during UI event tests.

## Summary

Phase 37 completes the `v0.8.0-beta.3` modernization milestone by replacing ad-hoc test monoliths and manual verification with an industry-standard, layered verification pyramid, unified contributor DX, automated chaos/fuzz/soak/mutation gates, and a repeatable non-destructive live Steam Machine canary.

The codebase already has strong foundations: `tests/{unit,contract,integration,e2e}/` directories exist (`tests/unit/` already holds 29 modular test files from Phases 31–36), `scripts/cdp-tests/` already has 10 numbered suites (`01-qam.mjs`..`17-phase36-hardware.mjs`) bundled by `scripts/build-cdp-bundle.mjs` into `scripts/steam-cdp-verify.mjs`, `eslint.config.js` uses ESLint 10 flat config, and `.github/workflows/ci.yml` already checks `requirements-dev.txt` with `pip-audit` if present. However, two large frontend test monoliths (`src/index.test.tsx` at 2,781 lines and `src/components/DeckifyExpandedModal.test.tsx` at 2,429 lines) and ~30 legacy `tests/test_*.py` files remain unsplit, `pyproject.toml` and `requirements-dev.txt` do not exist yet, Vitest currently runs 48 isolated workers (~37s, with 4 tests currently failing in `SettingsTab.test.tsx` / Phase 35 gap closure), and `scripts/steam-machine-test.ps1`/`.sh` do not yet exist.

**Primary recommendation:** Build Phase 37 in four clean layers: (1) DX & Static Guardrails (`pyproject.toml`, `requirements-dev.txt`, custom ESLint 10 AST rules + fixing the 4 existing raw `<img>` call sites, `dev-watch.mjs`), (2) Modular Pyramid & Offline VCRs (split the two TSX test monoliths + legacy `tests/test_*.py` with an automated assertion-parity script, add `vcrpy` + `msw/node` offline cassettes, enforce 95% core coverage), (3) Advanced Verification Gates (`hypothesis` + `fast-check` fuzzing profiles, chaos fault-injection suite, CI micro-benchmarks, scoped `mutmut` + Stryker mutation gates, 24h soak harness), and (4) Compatibility Matrix & Live Canary (`docs/COMPATIBILITY.md`, `18-compat-selectors.mjs`, `scripts/steam-machine-test.ps1`/`.sh` with snapshot/restore and `artifacts/canary/` capture).

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Unit, Contract & VCR Tests (`pytest`, `vitest`, `msw`, `vcrpy`) | Dev / CI Harness (`tests/`, `src/`) | — | Pure dev-time verification; zero runtime footprint in `py_modules/` or `dist/index.js` |
| Static Guardrails (`ruff`, `mypy`, `tsc`, `eslint`) | Dev / Pre-commit / CI | — | Enforces type safety, formatting, and SteamOS invariants at edit/commit time |
| Property Fuzzing & Chaos (`hypothesis`, `fast-check`) | CI PR (fast) & Nightly (deep) | — | Exercises parsers, FSM, and resilience against untrusted inputs without live APIs |
| Mutation Testing (`mutmut`, Stryker) | Nightly / Release CI & Local | — | Validates test-suite effectiveness on critical core modules (`>= 80%` score) |
| Micro-Benchmarks | CI PR & Nightly | — | Tracks `_main` startup, RPC latency, Base64 proxy, and bundle parse time |
| 24h Soak & Live Canary (`steam-machine-test.*`) | Hardware / SSH + Steam CEF CDP | `scripts/cdp-tests/` | Certifies real SteamOS PipeWire, `librespot`, and GamepadUI CEF behavior |

## Standard Stack

### Core (Python Dev/CI — `requirements-dev.txt` & `pyproject.toml`)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `pytest` `[WARNING: flagged as suspicious — verify before using.]` | `9.2.0` [VERIFIED: PyPI] | Primary Python test runner | Runs both `unittest.TestCase` / `IsolatedAsyncioTestCase` and `pytest` / `hypothesis` suites natively (D-07) |
| `pytest-asyncio` `[WARNING: flagged as suspicious — verify before using.]` | `1.5.0` [VERIFIED: PyPI] | Async test support for `pytest` | Required for `async def test_*` alongside `IsolatedAsyncioTestCase` |
| `ruff` `[WARNING: flagged as suspicious — verify before using.]` | `0.17.6` [VERIFIED: PyPI] | Python linter & formatter | Single fast Rust-based replacement for flake8/isort/black configured in `pyproject.toml` (D-05) |
| `mypy` `[WARNING: flagged as suspicious — verify before using.]` | `2.4.1` [VERIFIED: PyPI] | Static Python type checker | Supports per-module `strict = true` overrides in `pyproject.toml` for `py_modules.contracts.*` and `py_modules.core.*` (D-05) |
| `vcrpy` `[WARNING: flagged as suspicious — verify before using.]` | `9.4.2` [VERIFIED: PyPI] | Offline HTTP cassette record/replay | Intercepts `urllib`/`http.client` with `filter_headers`, `before_record_response`, and `record_mode="none"` (D-02) |
| `hypothesis` `[WARNING: flagged as suspicious — verify before using.]` | `6.170.32` [VERIFIED: PyPI] | Property-based fuzzing | Integrates with both `pytest` and `unittest.TestCase`; supports `settings.register_profile` for PR vs nightly (D-09) |
| `mutmut` `[WARNING: flagged as suspicious — verify before using.]` | `3.10.0` [VERIFIED: PyPI] | Python mutation testing | Configures `paths_to_mutate` in `[tool.mutmut]` inside `pyproject.toml` (D-10) |

### Core (TypeScript/Node Dev/CI — `package.json` `devDependencies`)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `msw` `[WARNING: flagged as suspicious — verify before using.]` | `3.0.9` [VERIFIED: npm registry] | Offline HTTP/CDP mocking (`msw/node`) | Standard Node interceptor for Vitest with `onUnhandledRequest: "error"` (D-02) |
| `fast-check` `[WARNING: flagged as suspicious — verify before using.]` | `4.11.0` [VERIFIED: npm registry] | TypeScript property-based fuzzing | Integrates directly with Vitest `it()` and supports `numRuns` + `seed` logging (D-09) |
| `@stryker-mutator/core` | `10.1.1` [VERIFIED: npm registry] | JS/TS mutation testing engine | Official Stryker core, `OK` verdict from package-legitimacy seam (D-10) |
| `@stryker-mutator/vitest-runner` | `10.1.1` [VERIFIED: npm registry] | Vitest runner for Stryker | Official Vitest integration using `vitest.related` for fast mutant filtering (D-10) |
| `@stryker-mutator/typescript-checker` | `10.1.1` [VERIFIED: npm view] | Type-check filter for mutants | Eliminates `CompileError` mutants before running Vitest |

### Supporting (Already in Repo)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `vitest` / `@vitest/coverage-v8` | `^5.1.0` | Frontend test & V8 coverage runner | Unit, contract, and MSW-backed tests (D-01, D-03) |
| `eslint` / `typescript-eslint` | `^10.16.0` / `^8.74.0` | ESLint 10 flat config AST rules | Custom i18n, `flow-children`, and `<img>` rules (D-06) |
| `coverage` | (Python stdlib/pip) | Python line/branch coverage | Combined with `pytest` for `>= 95%` core gate (D-03) |

**Installation:**
```bash
# Node.js devDependencies
pnpm add -D msw fast-check @stryker-mutator/core @stryker-mutator/vitest-runner @stryker-mutator/typescript-checker

# Python dev/CI dependencies (dev/CI only — NEVER bundled into py_modules/)
pip install -r requirements-dev.txt
```

## Package Legitimacy Audit

> Ran `gsd-tools query package-legitimacy check` on all new npm and PyPI packages plus `npm view` / `pip3 index versions`.

| Package | Registry | Age / Modified | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|----------------|-----------|-------------|---------|-------------|
| `msw` | npm | 2026-12-05 (patch) | 38.5M/wk | `github.com/mswjs/msw.git` | `SUS` (`too-new`) | Flagged — locked by D-02; well-known 38.5M/wk pkg, planner adds `checkpoint:human-verify` |
| `fast-check` | npm | 2026-11-21 (patch) | 71.6M/wk | `github.com/dubzzz/fast-check.git` | `SUS` (`too-new`) | Flagged — locked by D-09; well-known 71.6M/wk pkg, planner adds `checkpoint:human-verify` |
| `@stryker-mutator/core` | npm | 2026-10-23 | 8.8M/wk | `github.com/stryker-mutator/stryker-js.git` | `OK` | Approved |
| `@stryker-mutator/vitest-runner` | npm | 2026-10-23 | 6.0M/wk | `github.com/stryker-mutator/stryker-js.git` | `OK` | Approved |
| `@stryker-mutator/typescript-checker` | npm | 2026-10-23 | (stryker-js monorepo) | `github.com/stryker-mutator/stryker-js.git` | `OK` (monorepo sibling) | Approved |
| `pytest` | PyPI | 2026-10-27 | unknown (PyPI API) | `github.com/pytest-dev/pytest` | `SUS` (`unknown-downloads`) | Flagged — locked by D-07; planner adds `checkpoint:human-verify` |
| `pytest-asyncio` | PyPI | 2026-11-12 | unknown (PyPI API) | `github.com/pytest-dev/pytest-asyncio` | `SUS` (`too-new`, `unknown-downloads`) | Flagged — planner adds `checkpoint:human-verify` |
| `ruff` | PyPI | 2026-11-19 | unknown (PyPI API) | `docs.astral.sh/ruff` | `SUS` (`too-new`, `unknown-downloads`) | Flagged — locked by D-05; planner adds `checkpoint:human-verify` |
| `mypy` | PyPI | 2026-10-28 | unknown (PyPI API) | `mypy-lang.org` | `SUS` (`unknown-downloads`) | Flagged — locked by D-05; planner adds `checkpoint:human-verify` |
| `vcrpy` | PyPI | 2026-11-02 | unknown (PyPI API) | `github.com/kevin1024/vcrpy` | `SUS` (`unknown-downloads`) | Flagged — locked by D-02; planner adds `checkpoint:human-verify` |
| `hypothesis` | PyPI | 2026-12-06 | unknown (PyPI API) | `null` in PyPI metadata | `SUS` (`too-new`, `no-repository`) | Flagged — locked by D-09; planner adds `checkpoint:human-verify` |
| `mutmut` | PyPI | 2026-12-02 | unknown (PyPI API) | `github.com/boxed/mutmut` | `SUS` (`too-new`, `unknown-downloads`) | Flagged — locked by D-10; planner adds `checkpoint:human-verify` |

**Packages removed due to `[SLOP]` verdict:** none
**Packages flagged as suspicious `[SUS]`:** `msw`, `fast-check`, `pytest`, `pytest-asyncio`, `ruff`, `mypy`, `vcrpy`, `hypothesis`, `mutmut` (all are established ecosystem standards whose recent patch dates or PyPI's lack of download stats triggered the automated `too-new`/`unknown-downloads` heuristic; planner should gate installation behind a single `checkpoint:human-verify` task).

## Architecture Patterns

### System Architecture Diagram (Verification Pyramid & CI/Canary Flow)

```text
Developer Edit / Pre-commit (.husky/pre-commit)
   ├── Static Gates: ruff + mypy (core/contracts) + tsc --noEmit + eslint (custom AST rules)
   ├── Fast Tests (pnpm test): Vitest unit/contract + pytest tests/unit tests/contract (offline VCR/MSW)
   └── Hot-Reload (pnpm run dev:sync): rollup -c -w + debounced scp -> Steam Machine plugin_loader restart
         │
         ▼
GitHub PR CI (.github/workflows/ci.yml)
   ├── Static + Security: ruff, mypy, eslint, tsc, gitleaks, bandit, semgrep, pip-audit, pnpm audit
   ├── Full 4-Layer Pyramid (pnpm run test:all):
   │     ├── unit/ (pytest + vitest, >= 95% coverage on core/contracts/domains)
   │     ├── contract/ (schema/codegen drift, Valibot/dataclass parity)
   │     ├── integration/ (vcrpy + msw/node offline cassettes, chaos fault-injection)
   │     └── e2e/ (end-to-end flows + fast hypothesis/fast-check ~100 runs)
   └── Micro-Benchmarks: _main startup, RPC latency, Base64 proxy, JS parse (<= 20% regression + PR table)
         │
         ▼
Nightly / Pre-Release Tag Gate
   ├── Deep Fuzzing (hypothesis 5,000+ runs, fast-check deep)
   ├── Scoped Mutation Gates (mutmut + Stryker >= 80% on PlaybackStateMachine, OAuth, TokenBucket, VDF, LRC)
   └── Live Steam Machine Canary (steam-machine-test.ps1/.sh):
         Snapshot settings.json -> Deploy -> Healthcheck -> cdp:bundle -> steam-cdp-verify.mjs
         -> Capture logs + screenshots to artifacts/canary/<timestamp>/ -> Restore snapshot in finally
```

### Pattern 1: Modular Test Pyramid Layout & Monolith Splitting (`TEST-01`)
**What:**
- Frontend: `src/index.test.tsx` (2,781 lines, 8 `describe()` blocks covering GameSessions/QAM, `DeckifyOverlayWrapper`, Phase 17 `--onevent`, Phase 20 Quick-Chords, Phase 21 Eco/Accent, Phase 23 Lyrics overlay, Phase 24/26/28 QAM) splits into feature-owned test files beside `src/app/qam/QuickAccessMenu.test.tsx`, `src/app/overlay/DeckifyOverlayWrapper.test.tsx`, `src/core/pluginRuntime.test.tsx`, `src/core/chords.test.ts` (already exists — merge Phase 20 chord tests), etc.
- Frontend: `src/components/DeckifyExpandedModal.test.tsx` (2,429 lines, 10 `describe()` blocks) splits into `src/app/modal/DeckifyExpandedModal.test.tsx` (modal shell, `vgp_oncancel`, `navigationHistoryRef` backstack, `useTriggerNavigation`) and feature tab tests in `src/features/*/` or `src/components/tabs/*.test.tsx` (e.g., `LyricsTab.test.tsx`, `PodcastsTab.test.tsx`, `SearchTab.test.tsx`, `PlaylistsTab.test.tsx`).
- Backend: Organize ~30 remaining root `tests/test_*.py` files into `tests/unit/`, `tests/contract/`, `tests/integration/`, and `tests/e2e/` while keeping `tests/__init__.py` and `pyproject.toml` `testpaths = ["tests"]`.
- **Assertion Parity Gate (D-03):** Before moving/splitting, run a deterministic AST/regex test-case & assertion counter script (`scripts/check_test_parity.py`) recording `(total_test_cases, total_assertions)` for both Python (`def test_*`) and Vitest (`it(` / `test(` + `expect(`), and assert post-split counts are `>=` pre-split baseline.

### Pattern 2: Offline VCR Cassettes with Token Scrubbing (`TEST-04`)
**What:**
- Python (`vcrpy`): Shared helper in `tests/fixtures/vcr/__init__.py` configuring `vcr.VCR`:
  - `cassette_library_dir="tests/fixtures/vcr/python"`
  - `record_mode="none"` in CI/default runs (raises `CannotOverwriteExistingCassetteException` on any unrecorded HTTP call)
  - `filter_headers=[("authorization", "Bearer REDACTED"), ("cookie", "REDACTED")]`
  - `filter_post_data_parameters=["client_secret", "refresh_token", "code"]`
  - `before_record_response` scrubbing JSON keys (`access_token`, `refresh_token`, `client_secret`) from response bodies.
- Frontend (`msw/node`): Shared server in `src/test/mswServer.ts` with `setupServer(...defaultHandlers)` and `server.listen({ onUnhandledRequest: "error" })` in Vitest `setupFiles` (or per-integration suite so unit tests without network stay fast).

### Pattern 3: Custom ESLint 10 Flat Config Rules (`DX-01`)
**What:** Enforce all 3 rules as `"error"` in `eslint.config.js`:
1. **`flow-children="row"` ban:** `no-restricted-syntax` selector `JSXAttribute[name.name='flow-children'][value.value='row']` -> `"error"`.
2. **Raw `<img>` ban:** `no-restricted-syntax` selector `JSXOpeningElement[name.name='img']` -> `"error"`, with explicit `// eslint-disable-next-line no-restricted-syntax -- <rationale>` ONLY in `src/components/common/DeckifyImage.tsx` and test stubs.
   - **Codebase finding:** Currently 4 non-test files outside `DeckifyImage.tsx` have raw `<img`: `src/app/overlay/SilentBanner.tsx:101`, `src/app/qam/QuickAccessMenu.tsx:1261`, `src/core/pluginRuntime.tsx:825`, and `src/features/stats/StatsTab.tsx:221`. The planner MUST migrate these 4 call sites to `<DeckifyImage>` (which already supports `data:image/` URLs cleanly or handles caching) or add `DeckifyImage` support for `alt`/styles before enabling `"error"`.
3. **Missing/unknown i18n keys in `t(...)`:** Write a lightweight local ESLint plugin (`scripts/eslint-plugin-deckify.mjs`) imported in `eslint.config.js` that parses `src/i18n/locales/en.ts` (or walks its exported object literal AST) to build the valid `Set<string>` of dot-path keys, and reports an `"error"` on any `CallExpression[callee.name='t']` whose first string-literal argument is not in the key set (while allowing dynamic template/variable keys only if explicitly annotated or typed via `TranslationKey`).

### Pattern 4: Non-Destructive Live Canary (`ENG-05`)
**What:** `scripts/steam-machine-test.ps1` and `scripts/steam-machine-test.sh`:
1. Parse target from `.vscode/settings.json` (`deck@<STEAM_MACHINE_IP>`), create `artifacts/canary/<timestamp>/`.
2. Pre-flight SSH (`BatchMode=yes`, `ConnectTimeout=5`).
3. **Snapshot:** Copy remote `/home/deck/homebrew/settings/Deckify/settings.json` (and/or `~/.config/deckify/settings.json`) to `artifacts/canary/<timestamp>/settings.backup.json` via `scp`.
4. Optional `-Build` / `--build`: run `pnpm run build`, `pnpm run cdp:bundle`, and `./deploy.sh`.
5. Wait for `systemctl is-active plugin_loader` == `active`, run remote Python smoke check, open SSH tunnel (`18080 -> 127.0.0.1:8080`), invoke `scripts/steam-cdp-verify.mjs` (saving `results.json` and any screenshots into `artifacts/canary/<timestamp>/`).
6. **`finally` / `trap EXIT`:** Always close SSH tunnel, restore `settings.backup.json` to remote if modified, capture `journalctl -u plugin_loader -n 150` + latest `/home/deck/homebrew/logs/Deckify/*.log` into `artifacts/canary/<timestamp>/`, and exit `0` only if all checks & CDP suites passed with 0 errors.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| HTTP record/replay & token scrubbing | Custom `urllib.request` monkeypatching cassettes | `vcrpy` (`9.4.2`) + `msw/node` (`3.0.9`) | Handles headers, gzip, status codes, matching, and strict `record_mode="none"` / `onUnhandledRequest: "error"` |
| Property-based input generation & shrinking | Random `random.choice` loops | `hypothesis` (`6.170.32`) + `fast-check` (`4.11.0`) | Automatic minimal counterexample shrinking, seed replay, and edge-case Unicode/boundary generation |
| Python/TS mutation injection | Custom AST mutators | `mutmut` (`3.10.0`) + `@stryker-mutator/vitest-runner` (`10.1.1`) | Handles operator/boundary/boolean mutants, incremental caching, and compile-error filtering |
| Python linting & formatting | Multiple flake8/black/isort tools | `ruff` (`0.17.6`) in `pyproject.toml` | 10–100x faster, single config block |

## Common Pitfalls

### Pitfall 1: Vitest `isolate: true` Slowdown & No-DOM React Mocks vs. MSW
**What goes wrong:** Vitest currently spawns 48 isolated workers (~36.6s total, ~1.59s startup per file). Adding `msw/node` globally to `setupFiles` can slow down or conflict with tests that don't make HTTP calls, and existing component tests mock `react/jsx-runtime` without `jsdom`.
**How to avoid:** Keep `environment: "node"` in `vitest.config.ts`, only initialize `msw/node` in integration/VCR test files (or a dedicated Vitest project/workspace config for `unit` vs `integration`), and keep unit tests fast. Also fix the 4 currently failing tests in `SettingsTab.test.tsx` (from Phase 35 gap closure) before enforcing CI parity.

### Pitfall 2: `vcrpy` vs. Python `asyncio` / `urllib.request`
**What goes wrong:** Deckify's pure-stdlib Python backend uses `urllib.request.urlopen` (often inside `asyncio.to_thread`). `vcrpy` patches `http.client.HTTPConnection` at the socket/HTTP level, which works with `urllib.request`, **unless** tests mock `urlopen` directly.
**How to avoid:** VCR integration tests must NOT mock `urllib.request.urlopen`; instead they wrap the real client call (`SpotifyClient`, `LyricsClient`) in `@my_vcr.use_cassette(...)` so `vcrpy` intercepts at `http.client` and replays the recorded JSON/headers deterministically.

### Pitfall 3: `mutmut` v3 Performance & Scope Creep
**What goes wrong:** Running `mutmut` or Stryker across the entire repository takes 30+ minutes and times out CI.
**How to avoid:** Scope `mutmut` (`paths_to_mutate` in `pyproject.toml`) and Stryker (`mutate` in `stryker.config.json`) strictly to the 5 critical core modules listed in D-10 (`PlaybackStateMachine` `py_modules/domains/playback/fsm.py`, OAuth/PKCE `py_modules/integrations/spotify/auth.py`, `TokenBucketScheduler` `py_modules/core/resilience.py`, `py_modules/integrations/steam/vdf_parser.py`, LRC parsers `py_modules/domains/playback/lyrics.py` / `src/utils/playback.ts`), and run on nightly/release-tag schedules plus `pnpm run test:mutation`.

### Pitfall 4: Existing Raw `<img>` Call Sites Failing the New ESLint Error Gate
**What goes wrong:** Enabling `JSXOpeningElement[name.name='img']` as `"error"` in `eslint.config.js` will immediately fail `pnpm run lint` on 4 existing files (`SilentBanner.tsx:101`, `QuickAccessMenu.tsx:1261`, `pluginRuntime.tsx:825`, `StatsTab.tsx:221`).
**How to avoid:** Migrate those 4 components to `<DeckifyImage>` (or verify `DeckifyImage` accepts `data:image/` directly without re-fetching) in the same task that turns on the ESLint `"error"` rule.

### Pitfall 5: Live Canary Reloading `plugin_loader` While CDP Is Connected
**What goes wrong:** Leaving Playwright CDP connected across a `plugin_loader` restart causes `steamwebhelper` CPU spikes/stuttering (per `.agents/skills/steam-machine-test/SKILL.md`).
**How to avoid:** `steam-machine-test.ps1`/`.sh` must deploy and restart `plugin_loader` *first*, wait for `systemctl is-active plugin_loader`, and *only then* open the SSH tunnel and run `scripts/steam-cdp-verify.mjs`, closing CDP in `finally` before any teardown.

## Code Examples

### `pyproject.toml` Unified Config (`DX-01`, `TEST-03`, `ENG-01`)
```toml
[project]
name = "deckify"
version = "0.8.0b5"
requires-python = ">=3.11"

[tool.pytest.ini_options]
testpaths = ["tests"]
python_files = ["test_*.py"]
asyncio_mode = "auto"
markers = [
  "unit: fast isolated unit tests",
  "contract: schema and RPC contract tests",
  "integration: offline VCR and subsystem integration tests",
  "e2e: end-to-end flow tests",
  "fuzz: property-based fuzzing tests",
  "chaos: fault-injection chaos tests",
]

[tool.coverage.run]
source = ["py_modules", "main"]
omit = ["tests/*", "*/node_modules/*"]

[tool.coverage.report]
fail_under = 95

[tool.ruff]
target-version = "py311"
line-length = 120
exclude = ["dist", "node_modules", "artifacts", "scripts/steam-cdp-verify.mjs"]

[tool.ruff.lint]
select = ["E", "F", "I", "UP", "B", "SIM"]

[tool.mypy]
python_version = "3.11"
warn_return_any = true
warn_unused_configs = true
disallow_untyped_defs = false

[[tool.mypy.overrides]]
module = ["py_modules.contracts.*", "py_modules.core.*"]
strict = true

[tool.mutmut]
paths_to_mutate = [
  "py_modules/domains/playback/fsm.py",
  "py_modules/integrations/spotify/auth.py",
  "py_modules/core/resilience.py",
  "py_modules/integrations/steam/vdf_parser.py",
  "py_modules/domains/playback/lyrics.py",
]
tests_dir = ["tests/unit/"]
```

### Offline `vcrpy` Cassette Helper (`TEST-04`)
```python
# tests/fixtures/vcr/__init__.py
import json
import vcr

SCRUB_KEYS = ("access_token", "refresh_token", "client_secret")

def _scrub_response(response: dict) -> dict:
    body = response.get("body", {}).get("string")
    if isinstance(body, (bytes, str)):
        try:
            text = body.decode("utf-8") if isinstance(body, bytes) else body
            data = json.loads(text)
            if isinstance(data, dict):
                for k in SCRUB_KEYS:
                    if k in data:
                        data[k] = "REDACTED"
                response["body"]["string"] = json.dumps(data).encode("utf-8")
        except Exception:
            pass
    return response

deckify_vcr = vcr.VCR(
    cassette_library_dir="tests/fixtures/vcr/python",
    record_mode="none",
    filter_headers=[("authorization", "Bearer REDACTED"), ("cookie", "REDACTED")],
    filter_post_data_parameters=["client_secret", "refresh_token", "code"],
    before_record_response=_scrub_response,
)
```

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Absolute PR micro-benchmark ceilings (e.g., `_main` init `< 500ms`, RPC dispatch `< 20ms`, Base64 proxy `< 50ms/img`, JS bundle parse `< 150ms`) on GitHub `ubuntu-latest` runners | `D-11`, `ENG-02` | False positives on noisy shared runners; mitigated by calibrating initial ceilings from first CI run + `<= 20%` relative baseline check |
| A2 | `DeckifyImage` can replace the 4 existing raw `<img>` tags (`SilentBanner.tsx`, `QuickAccessMenu.tsx`, `pluginRuntime.tsx`, `StatsTab.tsx`) without changing visual styling | `DX-01`, `D-06` | Minor style prop forwarding adjustment needed in `DeckifyImage.tsx` |

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Vitest, ESLint, Rollup, CDP | ✓ | `v26.3.1` | — |
| `pnpm` | Package scripts & deps | ✓ | `9.15.9` | — |
| Python 3 | Backend tests & scripts | ✓ | `3.13.13` | — |
| `pytest`, `ruff`, `mypy`, `vcrpy`, `hypothesis`, `mutmut` | Python DX, VCR, fuzz, mutation | ✗ (local Termux) | — | Installed in CI via `requirements-dev.txt`; local fallback `python3 -m unittest` |
| Steam Machine (`deck@<STEAM_MACHINE_IP>`) | 24h soak & live canary (`ENG-05`) | ✗ (remote SSH hardware) | — | Executed on user's LAN/CI-connected Steam Machine during `/gsd-verify-work` |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Frontend Framework | Vitest `^5.1.0` (`package.json`) |
| Backend Framework | `pytest` `9.2.0` (running both `unittest.TestCase` and `pytest` suites) |
| Config files | `pyproject.toml` (Python), `vitest.config.ts` (Frontend) |
| Quick run command | `pnpm test && python3 -m pytest tests/unit tests/contract` |
| Full suite command | `pnpm run test:all` (unit + contract + integration + e2e + VCR) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| TEST-01 | Monolith split with zero dropped assertions & >=95% core coverage | unit/parity | `python3 scripts/check_test_parity.py && pnpm run test:coverage` | ❌ Wave 0 |
| TEST-02 | Chaos fault injection & 24h soak criteria | integration/soak | `python3 -m pytest tests/integration/test_chaos_resilience.py` | ❌ Wave 0 |
| TEST-03 | `hypothesis` & `fast-check` fuzzing on parsers/payloads | fuzz | `python3 -m pytest tests/unit/test_fuzz_parsers.py && pnpm test -- src/core/fuzz.test.ts` | ❌ Wave 0 |
| TEST-04 | Offline VCR replay with `record_mode="none"` & `onUnhandledRequest="error"` | integration | `python3 -m pytest tests/integration/test_vcr_*.py && pnpm test -- src/test/vcr.test.ts` | ❌ Wave 0 |
| COMPAT-01 | Compatibility matrix + CDP selector-fallback checks | cdp/docs | `node scripts/build-cdp-bundle.mjs && test -f docs/COMPATIBILITY.md` | ❌ Wave 0 |
| DX-01 | `ruff`, `mypy`, `tsc`, custom ESLint rules, `dev-watch.mjs` | lint/static | `ruff check . && mypy py_modules/contracts py_modules/core && pnpm run lint && pnpm run typecheck` | ❌ Wave 0 |
| ENG-01 | Scoped `mutmut` & Stryker mutation gates (>= 80%) | mutation | `pnpm run test:mutation` | ❌ Wave 0 |
| ENG-02 | Micro-benchmarks with ceiling + 20% regression gate | benchmark | `python3 scripts/bench_suite.py --check` | ❌ Wave 0 |
| ENG-05 | Non-destructive live Steam Machine canary + artifact capture | live e2e | `scripts/steam-machine-test.sh --verify-only` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `pnpm run lint && pnpm run typecheck && pnpm test` + `ruff check . && python3 -m pytest tests/unit tests/contract`
- **Per wave merge:** `pnpm run test:all`
- **Phase gate:** Full suite green + live Steam Machine canary exit 0 before `v0.8.0-beta.3` tag.

### Wave 0 Gaps
- [ ] `pyproject.toml` and `requirements-dev.txt`
- [ ] `vitest.config.ts` and `stryker.config.json`
- [ ] `scripts/eslint-plugin-deckify.mjs` (custom i18n key AST rule)
- [ ] `scripts/check_test_parity.py` (pre-split assertion baseline snapshot)
- [ ] `tests/fixtures/vcr/` and `src/test/mswServer.ts`

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|------------------|
| V2 Authentication | yes | VCR token scrubbing (`Authorization`, `access_token`, `refresh_token`, `client_secret`) prevents real OAuth credentials from entering git cassettes |
| V3 Session Management | no | No new session handling |
| V4 Access Control | yes | Live canary SSH uses `BatchMode=yes`, non-root `deck` user, and restores `settings.json` snapshot |
| V5 Input Validation | yes | `hypothesis` + `fast-check` fuzzing directly stress-tests VDF/LRC/romanize/Valibot input validation |
| V6 Cryptography | no | No new crypto primitives |

### Known Threat Patterns for Verification & CI Tooling

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Leaked Spotify OAuth tokens in VCR cassettes | Information Disclosure | `vcrpy` `filter_headers` + `before_record_response` scrubber + `gitleaks` pre-commit/CI scan |
| Supply-chain risk in new dev packages | Tampering | `pnpm audit`, `pip-audit -r requirements-dev.txt`, SHA-pinned GitHub Actions |
| Destructive state mutation on live Steam Machine | Tampering / DoS | Pre-run `settings.json` snapshot & `finally` restore; read-only or reversible CDP checks |

## Sources

### Primary (HIGH confidence)
- Repository files: `package.json`, `tsconfig.json`, `eslint.config.js`, `.coveragerc`, `.husky/pre-commit`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `scripts/build-cdp-bundle.mjs`, `scripts/steam-cdp-test.ps1`, `deploy.sh`, `src/i18n/types.ts`, `GEMINI.md`
- npm registry (`npm view`): `msw@3.0.9`, `fast-check@4.11.0`, `@stryker-mutator/core@10.1.1`, `@stryker-mutator/vitest-runner@10.1.1`, `@stryker-mutator/typescript-checker@10.1.1`
- PyPI registry (`pip3 index versions`): `pytest@9.2.0`, `pytest-asyncio@1.5.0`, `ruff@0.17.6`, `mypy@2.4.1`, `vcrpy@9.4.2`, `hypothesis@6.170.32`, `mutmut@3.10.0`

### Secondary (MEDIUM confidence)
- Official docs via WebSearch: `mswjs.io` (`setupServer` + `onUnhandledRequest: 'error'`), `stryker-mutator.io` (`vitest-runner` + `typescript-checker`), `vcrpy.readthedocs.io` (`filter_headers`, `before_record_response`, `record_mode='none'`), `mutmut.readthedocs.io` (`[tool.mutmut] paths_to_mutate`)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all package versions verified directly against npm and PyPI registries
- Architecture: HIGH — grounded in existing `tests/`, `scripts/cdp-tests/`, `src/i18n/`, and `ci.yml`
- Pitfalls: HIGH — directly observed 4 existing raw `<img>` call sites and 4 current Vitest failures in repo

**Research date:** 2026-12-07
**Valid until:** 2027-01-06 (30 days)
