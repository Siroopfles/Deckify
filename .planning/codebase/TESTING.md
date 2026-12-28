---
last_mapped_commit: 76dfeadcd678503a8be4a399ce9875758687d9df
last_mapped_at: 2026-12-29
---
# Testing Patterns

**Analysis Date:** 2026-12-29

## Test Framework

**Frontend Runner:**
- **Vitest** `^5.1.0` with `jsdom` `31.3.0`, `@testing-library/react` `16.3.3`, `@testing-library/dom` `10.4.2`, `@vitest/coverage-v8` `^5.1.0`.
- Config: `vitest.config.ts` (caps `maxWorkers: 1` and `fileParallelism: false` to prevent CPU/RAM spikes on Windows hosts).
- Setup file: `src/test/setup.ts` (runs RTL `cleanup()` in `afterEach`, exports `renderComponent()`, and stubs `window.matchMedia`, `ResizeObserver`, `IntersectionObserver`, and `AudioContext`).
- Alias: `@decky/manifest` -> `src/test/deckyManifestMock.ts`.
- Additional frontend test libs: `msw` `^3.0.9` (offline HTTP/WebSocket VCR mocking), `fast-check` `^4.11.0` (property-based fuzzing), `@stryker-mutator/core` `^10.1.1` + `@stryker-mutator/vitest-runner` (mutation testing).

**Backend Runner:**
- **pytest** `9.2.0` (`pytest-asyncio` `1.5.0`, `pytest-cov` `7.0.0`, `coverage` `7.18.0`), running both `unittest.TestCase` / `IsolatedAsyncioTestCase` classes and native pytest functions.
- Config: `pyproject.toml` (`[tool.pytest.ini_options]`, `testpaths = ["tests"]`, `python_files = ["test_*.py"]`, `asyncio_mode = "auto"`).
- Registered pytest markers: `unit`, `contract`, `integration`, `e2e`, `fuzz`, `chaos`.
- Additional backend test libs (`requirements-dev.txt`, never bundled into runtime): `vcrpy` `9.4.2`, `hypothesis` `6.173.3`, `mutmut` `3.10.0`, `pyyaml` `6.0.4`.

**Assertion Libraries:**
- Frontend: Vitest `expect` (`@testing-library/react` queries: `screen`, `fireEvent`, `render`).
- Backend: standard `assert`, `unittest` `self.assert*`, and `pytest.raises`.

**Run Commands:**
```bash
pnpm test                                  # Run all Vitest tests
pnpm run test:python                       # Run pytest tests/unit tests/contract
pnpm run test:all                          # Run Vitest + full pytest suite
pnpm run test:coverage                     # Vitest v8 coverage + Python branch coverage
pnpm exec vitest run src/core/fuzz.test.ts # Run PR fast-check fuzz suite
pnpm run test:mutation                     # Run mutmut + Stryker via scripts/run_mutation_gates.py
python3 -m pytest -m "fuzz or chaos"       # Run Hypothesis fuzz & chaos tests
python3 scripts/check_test_parity.py       # Guard test-case & assertion counts against regression
python3 scripts/check_test_theater.py      # Enforce 6 static anti-theater checks
python3 scripts/check_test_theater.py --check-sleeps  # Forbid non-zero real sleeps in tests
python3 scripts/check_coverage_ratchet.py --all       # Check per-layer Python coverage floors
python3 scripts/run_mutation_gates.py --check-config  # Validate mutmut & Stryker config
pnpm run cdp:bundle                        # Bundle scripts/cdp-tests/*.mjs into scripts/steam-cdp-verify.mjs
```

## Test File Organization

**Counts (current repo snapshot):**
- Frontend Vitest files (`src/**/*.test.{ts,tsx}`): **196** files, co-located alongside source code.
- Python unit tests (`tests/unit/test_*.py`): **204** files.
- Python contract tests (`tests/contract/test_*.py`): **3** files (`test_chord_settings.py`, `test_codegen_contracts.py`, `test_plugin_api.py`).
- Python integration tests (`tests/integration/test_*.py`): **11** files (includes VCR, chaos, CDP bridge, MPRIS, input watch, OAuth socket E2E, Spotify).
- Python E2E dir (`tests/e2e/`): currently **0** `test_*.py` files (only `__init__.py`).
- VCR Python cassettes (`tests/fixtures/vcr/python/*.yaml`): **6** YAML cassettes.
- SteamOS CDP E2E modules (`scripts/cdp-tests/*.mjs`): **21** test modules plus `_bootstrap.mjs`.

**Location & Structure:**
```text
src/
├── **/*.test.{ts,tsx}         # Co-located Vitest unit, hook, RTL, and fuzz tests
└── test/                      # Shared Vitest setup & test-double boundary
    ├── setup.ts               # RTL cleanup + browser API stubs
    ├── deckyUiMock.tsx        # createDeckyUiMock() for @decky/ui only
    ├── deckyManifestMock.ts   # @decky/manifest alias target
    ├── mswServer.ts           # Strict offline MSW VCR server + scrubTokenPayload()
    ├── msw-node.d.ts
    ├── settingsRenderHelper.tsx
    └── vcr.test.ts            # MSW offline replay verification

tests/
├── conftest.py                # FakeClock fixture/ctx manager + decky stub isolation
├── contract/                  # JSON Schema, RPC_SPECS parity, chord settings
│   └── fixtures/
├── unit/                      # Isolated unit tests + architecture/gate tests
├── integration/               # VCR offline HTTP, chaos, MPRIS, CDP, OAuth socket tests
├── e2e/                       # Placeholder package (__init__.py only)
├── fixtures/vcr/
│   ├── __init__.py            # Hard-imported vcrpy helper (record_mode="none")
│   └── python/*.yaml          # Scrubbed offline HTTP cassettes
└── helpers/

scripts/
├── cdp-tests/                 # Modular live Steam Machine CDP verification suites
│   ├── _bootstrap.mjs         # Shared connectOverCDP(18080), error/warning capture
│   ├── 01-qam.mjs ... 50-phase50-feature-smoke.mjs
├── build-cdp-bundle.mjs       # Compiles cdp-tests/ -> scripts/steam-cdp-verify.mjs
├── steam-machine-test.ps1     # Windows PowerShell deploy + verify runner
├── steam-machine-test.sh      # POSIX deploy + verify runner
├── bench_suite.py             # 4 zero-dependency micro-benchmarks
└── soak_test.py               # Soak testing script
```

## Test Structure

**Frontend Vitest + RTL (`src/shared/components/TrackActionModal.test.tsx`):**
- Use `describe` / `it` / `expect` from `vitest`, and `render`, `screen`, `fireEvent` from `@testing-library/react`.
- Define a `makeProps(overrides = {})` factory helper for component props.
- Put `vi.mock(...)` declarations before importing the module under test.
- Restore globals and timers in `afterEach` (`vi.unstubAllGlobals()`).

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import { TrackActionModal, TrackActionModalProps } from "./TrackActionModal";

function makeProps(overrides: Partial<TrackActionModalProps> = {}): TrackActionModalProps {
  return {
    actionTrack: { id: "trk-1", name: "Song One", artist: "Artist", uri: "spotify:track:trk-1" },
    activePlaylist: null,
    onClose: vi.fn(),
    ...overrides,
  };
}
```

**Backend pytest & unittest (`tests/integration/test_vcr_spotify.py`, `tests/contract/test_codegen_contracts.py`):**
- Contract and newer unit tests use plain pytest functions with `assert`.
- Many integration/unit tests use `unittest.TestCase` or `unittest.IsolatedAsyncioTestCase` with `setUp` / `tearDown` resetting shared state (e.g., `_reset_rate_limit_breaker()`).
- Every Python `test_*` function MUST contain at least one assertion (`assert`, `self.assert*`, `pytest.raises`, or `fail`) — enforced by `scripts/check_test_theater.py` (`ALLOWLIST_NO_ASSERT` is empty).
- Never import from another test module (`from test_* import` / `import test_*` is blocked by `scripts/check_test_theater.py`).

## Mocking

**Boundary Policy (Frontend — `src/test/setup.ts`, `src/test/deckyUiMock.tsx`):**
- **NEVER mock `react`** in new tests. `scripts/check_test_theater.py` enforces this (`ALLOWLIST_REACT_MOCK` holds only 15 legacy files being migrated down).
- Mock `@decky/ui` via `createDeckyUiMock()` from `src/test/deckyUiMock.tsx` (provides semantic DOM doubles for `Focusable`, `DialogButton`, `ToggleField`, `SliderField`, `TextField`, `DropdownItem`, `ModalRoot`, `PanelSection`, `ButtonItem`, `Field`, `ProgressBarWithInfo`, `Spinner`, `showModal`).
- Mock `@decky/api` with `vi.mock("@decky/api", () => ({ callable: () => vi.fn() }))` (use `vi.hoisted()` when tests need mutable return values, as in `src/core/fuzz.test.ts`).
- Do **not** mock pure helpers or Valibot contract validation when testing integration behavior.

**Boundary Policy (Backend — `tests/conftest.py`, `scripts/check_test_theater.py`):**
- `tests/conftest.py` installs a default `sys.modules["decky"]` stub (`SimpleNamespace` with temp dirs, `MagicMock` logger, `AsyncMock` `emit`) and snapshots/restores `sys.modules['decky']`, `main.decky`, and `decky_shim.decky` around every test via the autouse `_isolate_decky_shim` fixture.
- **Do NOT mutate `sys.modules`** outside `tests/conftest.py` (enforced by `check_test_theater.py`; `ALLOWLIST_SYS_MODULES` has only 2 legacy entries: `tests/unit/test_discovery.py` and `tests/unit/test_soundtrack.py`).
- **Avoid patching `._private` attributes** without an inline `# ... -- <reason>` comment. New unmotivated private patches fail `check_test_theater.py` (`ALLOWLIST_PRIVATE_PATCH` tracks legacy debt).

**Deterministic Time (No Real Sleeps):**
- Non-zero `time.sleep(...)` and `asyncio.sleep(...)` calls are forbidden in Python tests (`scripts/check_test_theater.py --check-sleeps`, `ALLOWLIST_SLEEPS = {}`).
- Use the `fake_clock` pytest fixture or `FakeClock` context manager from `tests/conftest.py`:
```python
with FakeClock() as clock:
    await clock.sleep(10)
    clock.advance(5)
```

**Offline HTTP VCR (Zero Live Network):**
- **Frontend (`src/test/mswServer.ts`, `src/test/vcr.test.ts`):**
  - Use `createVcrServer(handlers)` with MSW Node. Enforces `onUnhandledRequest: "error"` and `onUnhandledFrame: "error"`.
  - Scrub OAuth tokens via `scrubTokenPayload()` (`access_token`, `refresh_token`, `client_secret`, `authorization` -> `"REDACTED"`).
  ```typescript
  const vcrServer = createVcrServer();
  beforeAll(() => vcrServer.listen());
  afterEach(() => vcrServer.reset());
  afterAll(() => vcrServer.close());
  ```
- **Backend (`tests/fixtures/vcr/__init__.py`):**
  - Hard-imports `vcr` (never skips silently if `vcrpy` is missing).
  - Configured with `record_mode="none"`, strict matching on `["method", "scheme", "host", "port", "path", "query"]`, header/POST filtering, and `_scrub_response` stripping `Authorization`, `Set-Cookie`, `access_token`, `refresh_token`, and `client_secret`.
  - Decorate offline tests with `@vcr_helper.deckify_vcr.use_cassette("<name>.yaml")`.

## Fixtures and Factories

**Shared Fixtures:**
- Python: `fake_clock` and `_isolate_decky_shim` in `tests/conftest.py`; VCR cassettes in `tests/fixtures/vcr/python/`; JSON contract fixtures in `tests/contract/fixtures/strict_schemas_fixtures.json`.
- TypeScript: `renderComponent` in `src/test/setup.ts`; `createDeckyUiMock` in `src/test/deckyUiMock.tsx`; `createVcrServer` / `defaultHandlers` in `src/test/mswServer.ts`; `src/test/settingsRenderHelper.tsx`.
- Component test suites define local `makeProps(overrides)` factories (`src/shared/components/TrackActionModal.test.tsx`).

**Location:**
- Shared TS test utilities live in `src/test/`.
- Shared Python fixtures live in `tests/conftest.py` and `tests/fixtures/`.
- Contract fixtures live in `tests/contract/fixtures/`.

## Coverage

**Requirements (Hard 100% Norm):**
- **Frontend (`vitest.config.ts`):** `v8` provider, `perFile: true`, **100%** required across `lines`, `functions`, `statements`, and `branches` for `src/app/**`, `src/contracts/**`, `src/core/**`, `src/features/**`, `src/i18n/**`, `src/shared/**`, `src/index.tsx`, and `src/utils.ts` (plus explicit `100%` threshold block on `src/contracts/**/*.{ts,tsx}`).
- **Backend (`pyproject.toml`, `scripts/coverage_ratchet.json`, `scripts/check_coverage_ratchet.py`):**
  - `branch = true`, `fail_under = 100` (combined statements + branches) over `py_modules` and `main`.
  - Every layer floor in `scripts/coverage_ratchet.json` (`contracts`, `core`, `domains`, `features`, `integrations`, `rpc`, `main`) is locked at **`100.0`**.
  - CI checks each layer individually via `python3 scripts/check_coverage_ratchet.py --layer <name>`.
- **Excluded lines (`pyproject.toml`):** `pragma: no cover` (must have `-- <reason>`), `def __repr__`, `raise AssertionError`, `raise NotImplementedError`, `if __name__ == .__main__.:`, `if TYPE_CHECKING:`, `except ImportError:`.

**View Coverage:**
```bash
pnpm run test:coverage
pnpm exec vitest run --coverage --coverage.reporter=text --coverage.reporter=json-summary --coverage.reporter=json
python3 -m pytest tests/unit tests/contract tests/integration tests/e2e --cov --cov-report=term-missing:skip-covered
```

## Test Types

**Unit Tests:**
- Isolated logic, stores, hooks, React components (via RTL + `createDeckyUiMock()`), FSM transitions, parsers, and architectural gate self-tests (`tests/unit/test_check_*.py`, `tests/unit/test_architecture_layout.py`, `tests/unit/test_sast_configs.py`).

**Contract Tests:**
- `tests/contract/test_codegen_contracts.py` asserts: all `contracts/*.schema.json` have self-contained `$ref`s; `main.Plugin` public callables match `RPC_SPECS` 1-to-1 (names and arg counts); SettingsV2 and locale files stay in sync.
- `src/contracts/schemas.test.ts` validates frontend Valibot schemas.
- `pnpm run codegen:check` enforces zero drift between Python contracts/locales and generated TS/JSON artifacts.

**Integration Tests:**
- Backend offline VCR suites (`tests/integration/test_vcr_*.py`), MSW offline suite (`src/test/vcr.test.ts`), CDP bridge (`tests/integration/test_cdp_bridge.py`), MPRIS (`tests/integration/test_mpris.py`), input watch (`tests/integration/test_input_watch.py`), OAuth socket E2E (`tests/integration/test_oauth_socket_e2e.py`).

**Property-Based Fuzz Tests (`fuzz` marker):**
- **Frontend (`src/core/fuzz.test.ts`):** `fast-check` fuzzes Valibot schemas, `parseLrc`, `formatMs`, playback helpers, and untrusted `invokeValidated` payloads.
- **Backend (`tests/unit/test_fuzz_parsers.py`):** `hypothesis` fuzzes VDF parsers, LRC parsing, CJK romanization, `PlaybackStateMachine`, and contract models.
- Controlled by `DECKIFY_FUZZ_PROFILE` (`pr` = 100 runs, `nightly` = 5,000 runs) and `DECKIFY_FUZZ_SEED` (default `20260405`).

**Chaos / Fault-Injection Tests (`chaos` marker):**
- `tests/integration/test_chaos_resilience.py` simulates HTTP 429 bursts (preserving user token-bucket priority and opening `CircuitBreaker`), Wi-Fi drops, corrupt storage, and sleep/wake recovery deterministically with a fake clock.

**Mutation Testing (Nightly Gate):**
- Unified runner: `scripts/run_mutation_gates.py` (enforces `>= 80.0%` mutation score; timeouts do NOT count as killed).
- Python (`pyproject.toml` `[tool.mutmut]`): `fsm.py`, `auth.py`, `resilience.py`, `vdf_parser.py`, `lyrics.py`.
- TypeScript (`stryker.config.json`): `src/shared/utils/playback.ts`, `src/core/rpcClient.ts`, `src/core/coalesce.ts` (`high: 90`, `low: 80`, `break: 80`).

**Live SteamOS CDP E2E & Canary:**
- Modular scripts in `scripts/cdp-tests/NN-<feature>.mjs` bundled via `node scripts/build-cdp-bundle.mjs` into `scripts/steam-cdp-verify.mjs`.
- `scripts/cdp-tests/_bootstrap.mjs` connects over CDP to `http://127.0.0.1:18080`, locates `QuickAccess_uid2`, `Steam Big Picture Mode`, and `SharedJSContext`, and tracks `pageErrors`, `consoleErrors`, `consoleWarnings`, and `rpcWarnings`.
- Non-blocking nightly hardware canary in `.github/workflows/canary.yml` runs `scripts/steam-machine-test.sh` on a self-hosted `steam-machine` runner when enabled (`vars.CANARY_RUNNER_ENABLED == 'true'` or `workflow_dispatch`).

**Performance & Compliance Gates (CI — `.github/workflows/ci.yml`):**
- Micro-benchmarks (`scripts/bench_suite.py --check`, baseline `scripts/bench_baseline.json`): `main_startup_ms` (`<= 4000 ms`), `rpc_dispatch_ms` (`<= 20 ms`), `image_proxy_ms` (`<= 50 ms`), `js_bundle_parse_ms` (`<= 250 ms`), max regression `20%`.
- Bundle size budget (`scripts/check-bundle-budget.mjs`): `dist/index.js <= 1.75 MB` (`1,835,008` bytes).
- Compliance & sync: `scripts/check_decky_compliance.py --check`, `scripts/check_file_size.py`, `scripts/check_import_layering.py`, `scripts/check-docs-sync.mjs`, `scripts/generate_licenses.py --check`.
- Pre-commit (`.husky/pre-commit`): runs `gitleaks` (if installed), `bandit --severity-level medium` on staged `.py`, `pnpm run codegen:check` (if contract/locale paths staged), `lint-staged` (`eslint` on `src/**/*.{ts,tsx}`, auto-rebundling `scripts/cdp-tests/*.mjs`), `pnpm run typecheck`, `vitest related` (1 worker, sequential), and `pytest tests/contract` (plus staged test files).

## Common Patterns

**Async & Error Testing:**
```typescript
it("rejects unrecorded requests via onUnhandledRequest='error'", async () => {
  await expect(
    fetch("https://api.spotify.com/v1/unrecorded-endpoint"),
  ).rejects.toThrow();
});
```
```python
@vcr_helper.deckify_vcr.use_cassette("spotify_error_paths.yaml")
def test_spotify_client_handles_401_without_opening_breaker(self) -> None:
    with self.assertRaises(urllib.error.HTTPError) as ctx:
        _spotify_api_request("me/player", "expired-test-token")
    self.assertEqual(ctx.exception.code, 401)
    self.assertFalse(is_rate_limit_breaker_open())
```

**Chaos / Deterministic Async Testing:**
```python
async def test_429_burst_preserves_user_priority_and_opens_breaker(self) -> None:
    clock = _FakeClock(100.0)
    with (
        patch("py_modules.core.circuit_breaker.time.monotonic", side_effect=clock),
        patch("py_modules.core.circuit_breaker.random.uniform", return_value=1.0),
    ):
        breaker = CircuitBreaker(name="chaos_429", failure_threshold=3, base_cooldown_s=5.0, max_cooldown_s=30.0)
        for _ in range(3):
            breaker.record_failure(retry_after_s=12.0)
        self.assertEqual(breaker.state, "open")
        clock.advance(25.0)
        self.assertTrue(breaker.allow_request())
        self.assertEqual(breaker.state, "half_open")
```

**Adding a New CDP Verification Module:**
- Add `scripts/cdp-tests/NN-<feature>.mjs`, run `node scripts/build-cdp-bundle.mjs` (automatically staged by `lint-staged` on commit), and run via `scripts/steam-machine-test.ps1` or `scripts/steam-machine-test.sh`.

---

*Testing analysis: 2026-12-29*
