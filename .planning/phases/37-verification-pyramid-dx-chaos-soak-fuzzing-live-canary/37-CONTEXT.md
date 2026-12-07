# Phase 37: Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary - Context

**Gathered:** 2026-12-07
**Status:** Ready for planning

<domain>
## Phase Boundary

Complete the modular test pyramid (`tests/{unit,contract,integration,e2e}/` + `scripts/cdp-tests/`), deliver deterministic offline VCR fixtures for Spotify Web API, LRCLIB, and Steam CDP, unify contributor DX (`pyproject.toml` with `ruff`/`mypy`/`pytest`/coverage + custom ESLint TSX rules + watch/SSH hot-reload), and certify `v0.8.0-beta.3` via `hypothesis`/`fast-check` property fuzzing, fault-injection chaos tests, a 24-hour Steam Machine memory/handle soak test, CI micro-benchmarks, scoped `mutmut`/Stryker mutation gates, an explicit SteamOS/Decky/CDP compatibility matrix, and a non-destructive live Steam Machine canary (`TEST-01`, `TEST-02`, `TEST-03`, `TEST-04`, `COMPAT-01`, `DX-01`, `ENG-01`, `ENG-02`, `ENG-05`).

</domain>

<decisions>
## Implementation Decisions

### Test Pyramid, Monolith Splitting & Offline VCRs (`TEST-01`, `TEST-04`)
- **D-01:** Split the two coupled frontend test monoliths (`src/index.test.tsx` — 2,781 lines, and `src/components/DeckifyExpandedModal.test.tsx` — 2,429 lines) by feature/layer alongside their owning modules in `src/`, and incrementally organize the ~40 legacy `tests/test_*.py` modules into `tests/{unit,contract,integration,e2e}/` while preserving all existing assertions. — **Reversibility:** `costly` — reorganizes test file paths across `src/` and `tests/` and updates CI/script test discovery.
- **D-02:** Use `vcrpy` (as a dev/CI dependency only, never bundled into runtime `py_modules/`) for Python and `msw` (`msw/node`) for Vitest frontend to record and replay deterministic offline VCR cassettes for Spotify Web API, LRCLIB, and Steam CDP, with automatic header/body token-scrubbing (`Authorization`, `access_token`, `refresh_token`, `client_secret`) and strict failure on unhandled network requests. — **Reversibility:** `costly` — introduces `vcrpy` and `msw` dev dependencies and shared VCR cassette fixtures.
- **D-03:** Enforce an assertion/test-case parity check before and after splitting the test monoliths so zero assertions are silently dropped, and enforce a **>= 95% coverage threshold** on core modules (`py_modules/core/`, `py_modules/contracts/`, `py_modules/domains/`, `src/core/`, `src/contracts/`) in CI.
- **D-04:** Run fast `unit` + `contract` layers by default for local `pnpm test` / `.husky/pre-commit`, and run the full 4-layer pyramid (`unit` + `contract` + `integration` + `e2e`) in CI and via `pnpm run test:all`.

### DX, `pyproject.toml`, Custom ESLint & Hot-Reload (`DX-01`)
- **D-05:** Create `pyproject.toml` as the single source of truth for `ruff`, `mypy`, `pytest`, and `coverage`: enforce `ruff` as a hard error across all Python code, and enforce `mypy --strict` on `py_modules/contracts/` and `py_modules/core/` while allowing gradual typing (`disallow_untyped_defs = false`) on legacy modules and `tests.*`. — **Reversibility:** `costly` — establishes Python lint/typecheck gates in CI and pre-commit.
- **D-06:** Enforce all 3 custom ESLint AST rules in `eslint.config.js` as hard **`error`**s: (1) missing/unknown i18n keys in `t(...)` calls, (2) `flow-children="row"` (must use `"horizontal"` for GamepadUI spatial nav), and (3) raw `<img>` tags (must use `DeckifyImage` for Steam CEF CSP Base64 proxying, with explicit `eslint-disable-next-line` + rationale only inside `DeckifyImage.tsx` or test stubs).
- **D-07:** Adopt `pytest` as the primary Python test runner in `pyproject.toml` and `package.json` (`test:python`), running both existing `unittest.TestCase` / `IsolatedAsyncioTestCase` suites and new `pytest` / `hypothesis` suites seamlessly.
- **D-08:** Add a cross-platform `watch + SSH` hot-reload workflow (`pnpm run dev:sync` / `scripts/dev-watch.mjs` + `deploy.sh` integration) combining `rollup -c -w` with debounced upload of changed `dist/index.js` and `py_modules/` files and targeted `plugin_loader` restart.

### Fuzzing, Chaos, 24h Soak, Mutation Gates & CI Benchmarks (`TEST-02`, `TEST-03`, `ENG-01`, `ENG-02`)
- **D-09:** Run fast `hypothesis` / `fast-check` fuzzing profiles (~100 runs with deterministic seed logging) and fault-injection chaos tests (429 bursts, Wi-Fi drops, corrupt JSON/VDF/cache, rapid sleep/wake) on every PR in CI; run deep fuzzing profiles (5,000+ runs) and the 24-hour Steam Machine soak test as nightly / pre-release gates.
- **D-10:** Enforce scoped mutation testing (`mutmut` for Python, `@stryker-mutator/vitest-runner` for TypeScript) with a **`>= 80%` mutation score gate** on critical core modules (`PlaybackStateMachine`, OAuth/PKCE, `TokenBucketScheduler`, `vdf_parser.py`, LRC parsers) on nightly / release-tag runs plus a local `pnpm run test:mutation` script.
- **D-11:** Run CI micro-benchmarks (`_main` startup, RPC latency, Base64 image proxy throughput, JS bundle parse time) with generous absolute ceilings on PRs plus relative baseline comparison (`<= 20%` regression threshold) and a PR summary table so shared CI runner noise does not cause false positives.
- **D-12:** Require strict leak/stability pass criteria for the 24-hour Steam Machine soak test: `< 10%` monotonic RSS/heap growth after warm-up, open FD/handle delta `<= +5`, `0` uncaught `TaskSupervisor` crashes, and disk/SQLite cache growth bounded by the configured quota.

### Compatibility Matrix & Live Steam Machine Canary (`COMPAT-01`, `ENG-05`)
- **D-13:** Keep the live Steam Machine canary (`scripts/steam-machine-test.ps1` / `scripts/steam-machine-test.sh` + `scripts/steam-cdp-verify.mjs`) strictly non-destructive by taking a pre-run state/`settings.json` snapshot, restoring it automatically in `finally`/teardown, and executing only read-only or immediately reversible UI/CDP checks.
- **D-14:** Always capture canary logs and CDP screenshots into a gitignored timestamped directory (`artifacts/canary/<timestamp>/`) and enforce exit code `0` (zero console errors, zero uncaught exceptions, all CDP suites passing) before any release tag.
- **D-15:** Document the explicit compatibility matrix in `docs/COMPATIBILITY.md` (covering SteamOS 3.5–3.7+, Decky Loader `v3.3.x` / `v4.0.0-pre*`, Handheld vs. Steam Machine, and Steam Client Stable vs. Beta CDP selectors, including Steam-update/Decky-breakage mitigations) backed by automated CDP selector-fallback checks in `scripts/cdp-tests/`.
- **D-16:** Preserve `scripts/cdp-tests/*.mjs` as the modular source bundled into `scripts/steam-cdp-verify.mjs` via `pnpm run cdp:bundle`, invoked by `scripts/steam-machine-test.ps1`/`.sh` after SSH deploy and backend healthcheck.

### Agent's Discretion
- Exact subdirectory placement of individual legacy `tests/test_*.py` files within `tests/{unit,contract,integration,e2e}/` and exact `vcrpy` / `msw` cassette directory layout (`tests/fixtures/vcr/`).
- Exact absolute micro-benchmark ceiling numbers for shared GitHub Actions runners alongside the `<= 20%` relative regression threshold.

### Folded Todos
- **Investigate Decky Loader breakage after Steam update** (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — Folded into `COMPAT-01` (`docs/COMPATIBILITY.md` + CDP selector-resilience checks in `scripts/cdp-tests/` covering Steam Stable vs. Beta ESModules and Decky `v3.3.x` vs. `v4.0.0-pre*`).
- **Start industry-standards research milestone** (`.planning/todos/pending/industry-standards-research-milestone.md`) — Folded as milestone-completion verification across `v0.8.0-beta.3` quality gates.
- **Monolith decomposition and dead-code inventory** (`.planning/todos/pending/monolith-decomposition-inventory.md`) — Folded into `TEST-01` test-monolith decomposition (`src/index.test.tsx`, `DeckifyExpandedModal.test.tsx`) and parity verification (production monoliths already decomposed in Phase 31).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Requirements
- `.planning/ROADMAP.md` — Phase 37 goal, requirements (`TEST-01`–`TEST-04`, `COMPAT-01`, `DX-01`, `ENG-01`, `ENG-02`, `ENG-05`), and success criteria
- `.planning/REQUIREMENTS.md` — Full `v0.2-beta` / `v0.8.0-beta.3` requirements and pure-stdlib Python runtime constraint
- `.planning/codebase/TESTING.md` — Current Vitest (`5.1.0`) and Python `unittest` patterns, mocking conventions, and `.coveragerc`
- `.planning/codebase/CONVENTIONS.md` — ESLint 10 flat config, `tsconfig.json` strictness, and `.husky/pre-commit` gates
- `.planning/codebase/STRUCTURE.md` — Existing `tests/`, `scripts/`, and `src/` layout

### Existing Tooling, Tests & Canary Scripts
- `package.json` & `tsconfig.json` & `eslint.config.js` — Existing scripts, TypeScript strict options, and ESLint flat config
- `src/index.test.tsx` & `src/components/DeckifyExpandedModal.test.tsx` — Coupled frontend test monoliths (2,781 and 2,429 lines) to split in `TEST-01`
- `scripts/build-cdp-bundle.mjs` & `scripts/cdp-tests/*.mjs` & `scripts/steam-cdp-verify.mjs` & `scripts/steam-cdp-test.ps1` — Modular CDP test bundle and Steam Machine canary harness
- `.github/workflows/ci.yml` & `.github/workflows/release.yml` & `.husky/pre-commit` — Existing CI, release, and pre-commit workflows
- `.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md` — Historical Decky/Steam breakage context folded into `COMPAT-01`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `tests/{unit,contract,integration,e2e}/` — Directory skeleton already exists alongside 40+ legacy `tests/test_*.py` files.
- `scripts/cdp-tests/*.mjs` & `scripts/build-cdp-bundle.mjs` — Modular CDP test runner with `01-qam.mjs` through `17-phase36-hardware.mjs` and `_bootstrap.mjs` already bundling into `scripts/steam-cdp-verify.mjs`.
- `deploy.sh` & `rollup.config.js` (`pnpm run watch`) — Existing SteamOS deploy script and Rollup watcher ready to combine into `pnpm run dev:sync`.
- `scripts/check-bundle-budget.mjs`, `scripts/check-docs-sync.mjs`, `scripts/check_decky_compliance.py` — Existing CI gate scripts to integrate into the unified verification pyramid.

### Established Patterns
- Pure-stdlib Python in runtime plugin code (`py_modules/`, `main.py`); `pytest`, `ruff`, `mypy`, `vcrpy`, `hypothesis`, and `mutmut` are strictly dev/CI tooling.
- `eslint.config.js` uses ESLint 10 flat config (`@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`).
- React component unit tests mock `@decky/api`, `@decky/ui`, and `react/jsx-runtime` without requiring a DOM.

### Integration Points
- `pyproject.toml` (new) — Centralizes `ruff`, `mypy`, `pytest`, and `coverage` (`>= 95%` core threshold).
- `eslint.config.js` — Hosts the 3 custom TSX AST rules as hard errors (`missing i18n keys`, `flow-children="row"`, `raw <img>`).
- `.github/workflows/ci.yml` & `.github/workflows/release.yml` — Integrates `unit`/`contract`/`integration`/`e2e`, VCR offline enforcement, fuzzing profiles, micro-benchmarks, nightly soak/mutation gates, and canary release gate.
- `scripts/steam-machine-test.ps1` / `scripts/steam-machine-test.sh` (new) — Non-destructive live canary wrappers with pre-run snapshot/restore and `artifacts/canary/<timestamp>/` capture.

</code_context>

<specifics>
## Specific Ideas

- **95% Core Coverage:** User specifically requested raising the CI coverage threshold on core modules (`py_modules/core/`, `py_modules/contracts/`, `py_modules/domains/`, `src/core/`, `src/contracts/`) to **95%** (above the 80% suggestion).
- **External VCR Libraries:** User chose `vcrpy` (dev-dependency) + `msw` (`msw/node`) with automatic token-scrubbing for offline Spotify/LRCLIB/CDP cassettes.
- **Strict Custom TSX Lint Rules:** All 3 custom ESLint rules (missing i18n keys, `flow-children="row"`, raw `<img>`) must be hard `error`s.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary*
*Context gathered: 2026-12-07*
