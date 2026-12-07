# Phase 37: Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary - Pattern Map

**Mapped:** 2026-12-07
**Files analyzed:** 28 new/modified files & split targets
**Analogs found:** 26 / 28 (2 config files have partial/no direct repo analog: `stryker.config.json`, `vitest.config.ts`)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `pyproject.toml` | config | declarative | `.coveragerc` + `tsconfig.json` | role-match |
| `requirements-dev.txt` | config | declarative | `package.json` | role-match |
| `vitest.config.ts` | config | declarative | `tsconfig.json` | role-match |
| `stryker.config.json` | config | declarative | `tsconfig.json` | partial |
| `eslint.config.js` | config | AST-lint | `eslint.config.js` | exact |
| `scripts/eslint-plugin-deckify.mjs` | utility | AST-transform | `scripts/build-cdp-bundle.mjs` | role-match |
| `package.json` | config | declarative | `package.json` | exact |
| `.husky/pre-commit` | hook | batch | `.husky/pre-commit` | exact |
| `scripts/dev-watch.mjs` | utility | file-I/O + event-driven | `deploy.sh` + `scripts/build-cdp-bundle.mjs` | role-match |
| `src/app/overlay/SilentBanner.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/core/pluginRuntime.tsx`, `src/features/stats/StatsTab.tsx` | component | request-response | `src/components/common/DeckifyImage.tsx` | exact |
| `scripts/check_test_parity.py` | utility | batch / file-I/O | `scripts/check_decky_compliance.py` | exact |
| `src/app/qam/QuickAccessMenu.test.tsx`, `src/app/overlay/DeckifyOverlayWrapper.test.tsx`, `src/app/modal/DeckifyExpandedModal.test.tsx` | test | component-render | `src/app/modal/TvLayoutTransition.test.tsx` | exact |
| `src/core/pluginRuntime.test.tsx`, `src/core/fuzz.test.ts`, `src/test/vcr.test.ts` | test | transform / request-response | `src/chords.test.ts` | exact |
| `tests/{unit,contract,integration,e2e}/test_*.py` | test | unit / contract | `tests/unit/test_playback_fsm.py`, `tests/unit/test_codegen_contracts.py` | exact |
| `tests/fixtures/vcr/__init__.py` | test-fixture | request-response | `tests/unit/test_resilience_phase33.py` | role-match |
| `src/test/mswServer.ts` | test-fixture | request-response | `src/chords.test.ts` | role-match |
| `tests/integration/test_vcr_*.py`, `tests/integration/test_chaos_resilience.py` | test | request-response / event-driven | `tests/unit/test_resilience_phase33.py` | exact |
| `tests/unit/test_fuzz_parsers.py` | test | transform | `tests/unit/test_playback_fsm.py` | exact |
| `scripts/bench_suite.py` | utility | batch | `scripts/check_decky_compliance.py` | exact |
| `scripts/soak_test.py` | utility | streaming / batch | `scripts/check_decky_compliance.py` + `deploy.sh` | role-match |
| `docs/COMPATIBILITY.md` | docs | declarative | `docs/branch-protection.md` | exact |
| `scripts/cdp-tests/18-compat-selectors.mjs` | test | request-response (CDP) | `scripts/cdp-tests/17-phase36-hardware.mjs` | exact |
| `scripts/steam-machine-test.ps1` | utility | batch / SSH | `scripts/steam-cdp-test.ps1` | exact |
| `scripts/steam-machine-test.sh` | utility | batch / SSH | `deploy.sh` | exact |
| `.github/workflows/ci.yml`, `.github/workflows/release.yml` | config | batch (CI) | `.github/workflows/ci.yml`, `.github/workflows/release.yml` | exact |

---

## Pattern Assignments

### `pyproject.toml` & `requirements-dev.txt` (config, declarative)

**Analogs:** `.coveragerc` (lines 1-17) and `tsconfig.json` (lines 1-21)

**Coverage exclusion & source pattern** (`.coveragerc` lines 1-17):
```ini
[run]
source =
    py_modules
    main

omit =
    tests/*
    */node_modules/*

[report]
exclude_lines =
    pragma: no cover
    def __repr__
    raise AssertionError
    raise NotImplementedError
    if __name__ == .__main__.:
    except ImportError:
```
Copy `[run]` and `[report]` into `[tool.coverage.run]` and `[tool.coverage.report]` in `pyproject.toml`, adding `fail_under = 95` (D-03) and scoping core coverage checks in CI to `py_modules/core/`, `py_modules/contracts/`, `py_modules/domains/`. Keep `requirements-dev.txt` in repo root so `.github/workflows/ci.yml` lines 162-164 (`if [ -f requirements-dev.txt ]; then pip-audit -r requirements-dev.txt; fi`) automatically audits it.

---

### `eslint.config.js` & `scripts/eslint-plugin-deckify.mjs` (config / utility, AST-lint)

**Analogs:** `eslint.config.js` (lines 1-52), `scripts/build-cdp-bundle.mjs` (lines 1-15), `src/i18n/types.ts` (lines 22-28)

**Flat config AST selector pattern** (`eslint.config.js` lines 12-50):
```javascript
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      // ...
      "no-restricted-syntax": [
        "warn",
        {
          selector:
            "JSXOpeningElement[name.name='DialogButton']:has(JSXAttribute[name.name='style']):not(:has(JSXAttribute[name.name='onGamepadFocus']))",
          message:
            "Styled <DialogButton> without onGamepadFocus can hide SteamOS controller focus highlights. Use DeckifyPillButton or add onGamepadFocus/onGamepadBlur.",
        },
      ],
    },
  },
```
Extend `no-restricted-syntax` to `"error"` for:
1. `JSXAttribute[name.name='flow-children'][value.value='row']` (must use `"horizontal"`).
2. `JSXOpeningElement[name.name='img']` (must use `<DeckifyImage>`, with explicit `// eslint-disable-next-line no-restricted-syntax -- <rationale>` only in `src/components/common/DeckifyImage.tsx` and test stubs).
3. Register local plugin `deckify` from `./scripts/eslint-plugin-deckify.mjs` with rule `"deckify/valid-i18n-key": "error"` that reads `src/i18n/locales/en.ts` (mirroring `DotPath<typeof en>` in `src/i18n/types.ts` lines 22-28) and checks `CallExpression[callee.name='t']` string literal first arguments.

**Node ESM script pattern** (`scripts/build-cdp-bundle.mjs` lines 1-6):
```javascript
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
```

---

### Raw `<img>` Migration (`SilentBanner.tsx`, `QuickAccessMenu.tsx`, `pluginRuntime.tsx`, `StatsTab.tsx`)

**Analog:** `src/components/common/DeckifyImage.tsx` (lines 41-57)

**Props interface** (`src/components/common/DeckifyImage.tsx` lines 41-57):
```tsx
export interface DeckifyImageProps {
  src?: string | null;
  width?: number | string;
  height?: number | string;
  style?: CSSProperties | any;
  className?: string;
  fallback?: ReactNode;
}

export function DeckifyImage({
  src,
  width,
  height,
  style,
  className,
  fallback,
}: DeckifyImageProps) {
```
**Existing raw `<img>` sites to replace** (`SilentBanner.tsx` lines 101-114, `StatsTab.tsx` lines 221-231):
```tsx
      {safeCover ? (
        <DeckifyImage
          src={safeCover}
          width={40}
          height={40}
          style={{
            width: 40,
            height: 40,
            borderRadius: 4,
            objectFit: "cover",
            flexShrink: 0,
            display: "block",
          }}
        />
      ) : null}
```
Note: `DeckifyImageProps` does not currently declare `alt`; either omit `alt` or add optional `alt?: string` to `DeckifyImageProps` if desired.

---

### `scripts/check_test_parity.py`, `scripts/bench_suite.py`, `scripts/soak_test.py` (utility, batch / file-I/O)

**Analog:** `scripts/check_decky_compliance.py` (lines 1-19, 99-117)

**CLI & exit-code pattern** (`scripts/check_decky_compliance.py` lines 1-10, 99-117):
```python
#!/usr/bin/env python3
"""Decky Plugin Store compliance and manifest validator (REL-01)."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys
```
```python
def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate Decky Plugin Store compliance.")
    parser.add_argument("--check", action="store_true", help="Run compliance checks (default action)")
    parser.add_argument("--root", default=None, help="Repository root path (defaults to script parent)")
    args = parser.parse_args(argv)

    root = Path(args.root) if args.root else Path(__file__).resolve().parent.parent
    ok, errors = check_compliance(root, tag=args.tag)
    if ok:
        print("Decky Store compliance check passed.")
        return 0
    for err in errors:
        print(f"ERROR: {err}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
```
All new Python CLI gate scripts (`check_test_parity.py`, `bench_suite.py`, `soak_test.py`) should follow this exact `from __future__ import annotations`, `argparse.ArgumentParser`, `Path(__file__).resolve().parent.parent`, and `raise SystemExit(main())` pure-stdlib structure.

---

### Frontend Split Tests: UI Components (`QuickAccessMenu.test.tsx`, `DeckifyOverlayWrapper.test.tsx`, `DeckifyExpandedModal.test.tsx`, tab tests)

**Analog:** `src/app/modal/TvLayoutTransition.test.tsx` (lines 1-60)

**No-DOM React & `@decky/ui` mock pattern** (`src/app/modal/TvLayoutTransition.test.tsx` lines 1-60):
```tsx
import { beforeEach, describe, expect, it, vi } from "vitest";

const hookStates: unknown[] = [];
let hookCursor = 0;
const effectCleanups: Array<(() => void) | void> = [];
const eventListeners = new Map<string, Set<(payload: unknown) => void>>();

vi.mock("react", () => ({
  useState: (initial: unknown) => {
    const idx = hookCursor++;
    if (!(idx in hookStates)) {
      hookStates[idx] = typeof initial === "function" ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      hookStates[idx] =
        typeof next === "function" ? (next as (prev: unknown) => unknown)(hookStates[idx]) : next;
    };
    return [hookStates[idx], setState];
  },
  // ... useRef, useEffect, useCallback, useMemo
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  Fragment: "Fragment",
}));
```
**Monolith RPC mock hoisting pattern** (`src/components/DeckifyExpandedModal.test.tsx` lines 3-59):
```tsx
const {
  mockToast,
  mockScrubTo,
  // ...
} = vi.hoisted(() => ({
  mockToast: vi.fn(),
  mockScrubTo: vi.fn(),
  // ...
}));

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "toggle_like") return mockToggleLike;
    // ...
    return vi.fn().mockResolvedValue({ ok: true });
  },
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: mockToast },
}));
```
Also preserve `setStrictValidationOverride(false);` and `setUiLanguage("en");` from `src/index.test.tsx` lines 5-9 in split files that exercise `rpcClient` or `i18n`.

---

### Frontend Core / Fuzz / MSW Tests (`src/core/pluginRuntime.test.tsx`, `src/core/fuzz.test.ts`, `src/test/vcr.test.ts`)

**Analog:** `src/chords.test.ts` (lines 1-25)

**Imports & test structure** (`src/chords.test.ts` lines 1-24):
```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  GAMEPAD_BUTTON,
  // ...
} from "./chords";
import type { ChordBindingsMap } from "./types";

describe("chords schema and defaults", () => {
  it("exposes verified GamepadButton constants...", () => {
```
For `src/test/vcr.test.ts`, initialize `setupServer(...defaultHandlers)` from `msw/node` locally inside `beforeAll(() => server.listen({ onUnhandledRequest: "error" }))`, `afterEach(() => server.resetHandlers())`, `afterAll(() => server.close())` so unit tests stay fast without MSW overhead.

---

### Python Unit, Contract, VCR, Fuzz & Chaos Tests (`tests/{unit,contract,integration,e2e}/`)

**Analogs:** `tests/unit/test_playback_fsm.py` (lines 1-35), `tests/unit/test_resilience_phase33.py` (lines 1-45), `tests/unit/test_codegen_contracts.py` (lines 1-26)

**Repo root sys.path & fake clock pattern** (`tests/unit/test_playback_fsm.py` lines 1-33):
```python
from __future__ import annotations
import os
import sys
import unittest

_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from py_modules.domains.playback.fsm import (  # noqa: E402
    PlaybackStateMachine,
)
```
**Deterministic time/random patching pattern** (`tests/unit/test_resilience_phase33.py` lines 34-49):
```python
        with (
            patch("py_modules.core.circuit_breaker.time.monotonic", side_effect=fake_monotonic),
            patch("py_modules.core.circuit_breaker.random.uniform", return_value=1.0),
        ):
            breaker = CircuitBreaker(...)
```
Reuse this pattern in `tests/integration/test_chaos_resilience.py` for 429 bursts, Wi-Fi drops, corrupt JSON/VDF/cache, and rapid sleep/wake. For `tests/integration/test_vcr_*.py`, do NOT mock `urllib.request.urlopen`; wrap real client methods in `@deckify_vcr.use_cassette(...)` from `tests/fixtures/vcr/__init__.py`.

---

### `scripts/cdp-tests/18-compat-selectors.mjs` (test/e2e, CDP)

**Analog:** `scripts/cdp-tests/17-phase36-hardware.mjs` (lines 1-52)

**CDP suite export & evaluation pattern** (`scripts/cdp-tests/17-phase36-hardware.mjs` lines 1-23, 46-52):
```javascript
export const name = "18-compat-selectors";

export async function run(ctx) {
  await ctx.ensureQamDeckifyOpen();
  const qamCheck = await ctx.qam.evaluate(() => {
    // ...
    return { ok: Boolean(...) };
  });
  // ...
  return {
    ok: qamCheck.ok && ...,
    qamCheck,
  };
}
```
Note: `scripts/build-cdp-bundle.mjs` lines 21-24 automatically discovers `/^\d{2}-.*\.mjs$/` in `scripts/cdp-tests/` and bundles them into `scripts/steam-cdp-verify.mjs` on `pnpm run cdp:bundle`.

---

### `scripts/steam-machine-test.ps1` & `scripts/steam-machine-test.sh` & `scripts/dev-watch.mjs` (utility, SSH / batch)

**Analogs:** `scripts/steam-cdp-test.ps1` (lines 9-68) and `deploy.sh` (lines 13-83, 129-138)

**PowerShell SSH tunnel & `try/finally` cleanup pattern** (`scripts/steam-cdp-test.ps1` lines 17-28, 59-68):
```powershell
$ErrorActionPreference = "Stop"
$sshArgs = @(
    "-N",
    "-o", "BatchMode=yes",
    "-o", "ConnectTimeout=5",
    "-o", "ExitOnForwardFailure=yes",
    "-L", "${LocalPort}:127.0.0.1:${RemotePort}",
    $Target
)
$proc = Start-Process -FilePath "ssh" -ArgumentList $sshArgs -PassThru -WindowStyle Hidden
try {
    # ... healthcheck & CDP execution
} finally {
    if ($proc -and -not $proc.HasExited) {
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    }
}
```
**Bash `.vscode/settings.json` parsing & `scp`/`ssh` pattern** (`deploy.sh` lines 13-33, 76-82):
```bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SETTINGS_FILE="${SCRIPT_DIR}/.vscode/settings.json"
# ... parse deckip, deckport, deckuser, deckdir, pluginname
run_ssh() {
    ssh $SSH_OPTS "$REMOTE" "$@"
}
run_scp() {
    scp -P "${DECK_PORT}" -o StrictHostKeyChecking=no -o ConnectTimeout=5 "$@"
}
```
In `steam-machine-test.ps1` and `steam-machine-test.sh`, use `BatchMode=yes` + `ConnectTimeout=5`, create `artifacts/canary/<timestamp>/`, snapshot remote `settings.json` before checks, restore in `finally` / `trap EXIT`, capture `journalctl -u plugin_loader` + `/home/deck/homebrew/logs/Deckify/*.log`, and close CDP before restarting `plugin_loader`.

---

### `docs/COMPATIBILITY.md` (docs, declarative)

**Analog:** `docs/branch-protection.md` (lines 1-42)

Follow the concise, structured Markdown table & section format of `docs/branch-protection.md`, documenting SteamOS 3.5–3.7+, Decky Loader `v3.3.x` / `v4.0.0-pre*`, Handheld vs. Steam Machine, Steam Client Stable vs. Beta CDP selectors (`QuickAccess_uid2`, `Steam Big Picture Mode`, `SharedJSContext`), and Decky/Steam-update breakage mitigations.

---

### `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.husky/pre-commit`, `package.json` (CI & hooks)

**Analogs:** `.github/workflows/ci.yml` (lines 13-85, 136-165), `.github/workflows/release.yml` (lines 105-107), `.husky/pre-commit` (lines 43-60), `package.json` (lines 6-21)

- Preserve SHA-pinned GitHub Actions (`actions/checkout@11d5960... # v4`, `pnpm/action-setup@b906aff... # v4`, `actions/setup-node@8fccf15... # v7.2.0`, `actions/setup-python@a26af69... # v5`).
- In `ci.yml`, `dependency-audit` already runs `pip-audit -r requirements-dev.txt` if present; update `test-backend` to install `requirements-dev.txt` and run `ruff`, `mypy`, `pytest` with `>= 95%` core coverage, and add benchmark/nightly fuzz+mutation jobs.
- In `.husky/pre-commit`, keep `HAS_CONTRACTS`, `HAS_FRONTEND`, `HAS_PYTHON` staged-file guards and run fast `unit` + `contract` layers by default.

---

## Shared Patterns

### Pure-Stdlib Python Runtime Boundary
**Source:** `GEMINI.md` & `py_modules/`
**Apply to:** All `requirements-dev.txt`, `pyproject.toml`, `tests/`, and `scripts/` files
- Never import `pytest`, `ruff`, `mypy`, `vcrpy`, `hypothesis`, or `mutmut` from `main.py` or `py_modules/`.

### Decky API & React No-DOM Test Harness
**Source:** `src/app/modal/TvLayoutTransition.test.tsx` (lines 1-60) & `src/components/DeckifyExpandedModal.test.tsx` (lines 3-59)
**Apply to:** All split component test files in `src/app/` and `src/components/`
- Keep `environment: "node"` in `vitest.config.ts`; mock `react`, `react/jsx-runtime`, `@decky/api`, and `@decky/ui` rather than introducing `jsdom`.

### SteamOS Safe SSH & Canary Teardown
**Source:** `scripts/steam-cdp-test.ps1` (lines 18-25, 59-67) & `deploy.sh` (lines 76-82)
**Apply to:** `scripts/steam-machine-test.ps1`, `scripts/steam-machine-test.sh`, `scripts/dev-watch.mjs`, `scripts/soak_test.py`
- Always pass `BatchMode=yes` and `ConnectTimeout=5`; always restore snapshots and close SSH tunnels in `finally` / `trap EXIT`.

---

## No Analog Found

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `stryker.config.json` | config | declarative | No mutation testing config exists in repo yet (use RESEARCH.md `@stryker-mutator/vitest-runner` + `typescript-checker` config) |
| `vitest.config.ts` | config | declarative | Vitest currently runs with zero config file via `package.json` (`"test": "vitest run"`) |

## Metadata

**Analog search scope:** `src/`, `tests/`, `scripts/`, `docs/`, `.github/workflows/`, `.husky/`, repo root configs
**Files scanned:** 25+ existing config, test, script, and workflow files
**Pattern extraction date:** 2026-12-07
