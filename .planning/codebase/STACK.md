---
last_mapped_commit: 76dfeadcd678503a8be4a399ce9875758687d9df
last_mapped_at: 2026-12-29
---
# Technology Stack

**Analysis Date:** 2026-12-29

## Languages

**Primary:**
- **TypeScript** `5.9.3` (`tsconfig.json`, target `ES2020`, module `ESNext`, JSX `react-jsx`, strict mode) - Decky plugin frontend UI, RPC client, state stores, contracts, i18n, and Vitest test suite under `src/`
- **Python** `>=3.11` (`pyproject.toml`, `ruff` target `py311`, `mypy` `python_version = "3.11"`) - Decky backend daemon, RPC mixins, domain services, integrations, and pytest suite in `main.py`, `py_modules/`, and `tests/`

**Secondary:**
- **Shell (POSIX sh / Bash)** - Install/uninstall/deploy/smoke scripts (`install.sh`, `uninstall.sh`, `deploy.sh`, `scripts/steam-machine-test.sh`, `scripts/steam-machine-smoke.sh`, `scripts/steam-soak-test.sh`, `.husky/pre-commit`, `librespot-event.sh`)
- **PowerShell** - Windows developer & live Steam Machine verification scripts (`scripts/steam-machine-test.ps1`, `scripts/steam-cdp-test.ps1`, `scripts/steam-log-watch.ps1`)
- **JavaScript (ESM / `.mjs`)** - Build/verification tooling (`rollup.config.js`, `eslint.config.js`, `scripts/build-cdp-bundle.mjs`, `scripts/check-bundle-budget.mjs`, `scripts/check-docs-sync.mjs`, `scripts/dev-watch.mjs`, `scripts/eslint-plugin-deckify.mjs`, `scripts/cdp-tests/*.mjs`)
- **HTML / CSS** - Static GitHub Pages landing & dashboard site (`site/index.html`, `site/styles.css`, `site/app.js`, `site/dashboard-data.json`)
- **Rust (release build only)** - Compiles pinned `librespot` `v0.8.0` binary in CI (`.github/workflows/release.yml`, commit `d36f9f1907e8cc9d68a93f8ebc6b627b1bf7267d`, features `pulseaudio-backend,with-libmdns,native-tls`)

## Runtime

**Environment:**
- **Node.js** - CI runs Node `22` (`.github/workflows/ci.yml`, `.github/workflows/canary.yml`) and Node `20` (`.github/workflows/release.yml`); local dev host observed at `v25.1.0`
- **Python** `3.11` - CI and SteamOS 3.5+ Decky Loader runtime (`plugin_loader`, running plugin entrypoint as `_root` with UID 1000 subprocess drops via `py_modules/core/process.py`)
- **SteamOS GamepadUI CEF** - Chromium Embedded Framework renderer loading bundled `dist/index.js`

**Package Manager:**
- **pnpm** - CI pins version `9` (local dev host observed at `10.28.0`); configured with `pnpm.peerDependencyRules.ignoreMissing` for `react`/`react-dom` and `pnpm.overrides` for transitive security patches (`cross-spawn`, `flatted`, `glob`, `minimatch`, `picomatch`) in `package.json`
- Lockfile: `pnpm-lock.yaml` (present at repo root)
- **pip** - Dev/CI-only Python dependencies in `requirements-dev.txt` (no production `requirements.txt`; production backend is strictly Python stdlib)

## Frameworks

**Core:**
- **React** `18.3.1` (devDependency; provided globally by Decky Loader at runtime; `@types/react` `19.3.3` / `@types/react-dom` `19.3.0`) - Component model across `src/app/`, `src/features/`, `src/shared/`
- **@decky/ui** `^5.0.4` (devDependency) - SteamOS GamepadUI primitives, modal roots, focusable containers, QAM controls
- **@decky/api** `^1.2.0` - Frontend-to-backend RPC bridge (`callable` in `src/core/rpc/base.ts`)
- **Valibot** `^1.5.0` - Auto-generated runtime schema validation for RPC envelopes and domain contracts (`src/contracts/validators.ts`)
- **@tanstack/react-virtual** `3.14.32` - Virtualized scrolling lists for large libraries (`src/shared/components/VirtualList.tsx`)
- **Decky Loader Plugin API** `api_version: 1` (`plugin.json`, `decky.pyi`, shim fallback in `py_modules/core/decky_shim.py`) - Host runtime for `main.py` and `dist/index.js`

**Testing:**
- **Vitest** `^5.1.0` with **jsdom** `31.3.0` and **@vitest/coverage-v8** `^5.1.0` - Frontend unit, component, contract, and fuzz tests (`vitest.config.ts`, `maxWorkers: 1`, `fileParallelism: false`, 100% line/branch/function/statement threshold)
- **@testing-library/react** `16.3.3` & **@testing-library/dom** `10.4.2` - Component rendering and interaction tests (`src/test/setup.ts`, `src/test/deckyUiMock.tsx`)
- **MSW (Mock Service Worker)** `^3.0.9` - Offline HTTP handler mocking for frontend tests (`src/test/mswServer.ts`)
- **fast-check** `^4.11.0` - Property-based fuzzing for frontend logic (`src/core/fuzz.test.ts`)
- **Playwright** `1.66.1` - Live SteamOS GamepadUI Chrome DevTools Protocol (CDP) verification suite (`scripts/cdp-tests/*.mjs`, bundled to `scripts/steam-cdp-verify.mjs`)
- **Stryker Mutator** `^10.1.1` (`@stryker-mutator/core`, `typescript-checker`, `vitest-runner`) - TypeScript mutation testing (`stryker.config.json`, threshold `>= 80%`)
- **pytest** `9.2.0` (`pytest-asyncio==1.5.0`, `pytest-cov==7.0.0`, `coverage==7.18.0`) - Backend verification pyramid (`tests/unit`, `tests/contract`, `tests/integration`, `tests/e2e`, `pyproject.toml`, `fail_under = 100` with `branch = true`)
- **vcrpy** `9.4.2` - Recorded HTTP cassette integration testing (`tests/fixtures/vcr/python/*.yaml`)
- **Hypothesis** `6.173.3` - Property-based fuzz and chaos tests (`pytest -m "fuzz or chaos"`)
- **mutmut** `3.10.0` - Python mutation testing (`pyproject.toml` `[tool.mutmut]`, executed via `scripts/run_mutation_gates.py`)

**Build/Dev:**
- **Rollup** `^4.69.3` with **@decky/rollup** `^1.0.2` (`rollup.config.js`) - Bundles TypeScript/TSX into `dist/index.js` (budget cap `1.75 MB` enforced by `scripts/check-bundle-budget.mjs`)
- **Custom Contract Codegen** (`scripts/codegen.py`) - Pure-stdlib generator turning `py_modules/contracts/*.py` dataclasses into `contracts/*.schema.json`, `src/contracts/types.ts`, `src/contracts/validators.ts` (Valibot), `src/contracts/settingsMeta.ts`, and `py_modules/core/default_settings_gen.py`
- **ESLint** `^10.16.0` with **@eslint/js** `^10.0.1`, **typescript-eslint** `^8.74.0`, **eslint-plugin-react-hooks** `^7.0.1`, and custom AST plugin `scripts/eslint-plugin-deckify.mjs` (`eslint.config.js`)
- **Ruff** `0.17.7` - Python linting (`pyproject.toml`, rules `E`, `F`, `I`, `UP`, `B`, `SIM`, line length `120`)
- **Mypy** `2.4.1` - Python static typing (`pyproject.toml`, strict overrides on `py_modules.contracts.*` and `py_modules.core.*`)
- **ShellCheck** `v0.12.0` - Shell script linting in `.github/workflows/ci.yml`
- **Husky** `^9.1.7` + **lint-staged** `^17.6.3` - Pre-commit hooks (`.husky/pre-commit`) running `gitleaks`, `bandit`, `codegen:check`, ESLint, `tsc`, CDP bundle rebuild
- **Bandit** `1.8.3`, **Semgrep** `1.109.0`, **Gitleaks** `v3.0.0`, **pip-audit** `2.8.0`, **Codacy Analysis CLI** `v1.1.0` - SAST and secret/dependency scanning (`.bandit.yaml`, `.semgrep.yml`, `.gitleaks.toml`, `.codacy.yml`)
- **git-cliff** `v4` (`cliff.toml`) - Changelog generation in `.github/workflows/release.yml`

## Key Dependencies

**Critical (Frontend Runtime - `package.json`):**
- `@decky/api` `^1.2.0` - Decky RPC communication bridge (`src/core/rpc/base.ts`)
- `@tanstack/react-virtual` `3.14.32` - Virtualized library/track rendering (`src/shared/components/VirtualList.tsx`)
- `valibot` `^1.5.0` - Runtime RPC & contract schema validation (`src/contracts/validators.ts`)
- `qrcode.react` `^4.2.0` - QR code rendering for mobile OAuth login and Spotify Jam invites (`src/app/qam/QamQrLoginPanel.tsx`, `src/shared/components/JamQrModal.tsx`)
- `react-icons` `^5.5.0` - FontAwesome icon set (`react-icons/fa`) for playback/library/settings UI
- `tslib` `^2.9.1` - TypeScript runtime helpers

**Critical (Backend Runtime - Pure Python Stdlib Only):**
- Zero third-party Python packages are bundled or imported by `main.py` or `py_modules/` (enforced by `scripts/check_decky_compliance.py` Invariant 1)
- Core stdlib stack: `asyncio`, `sqlite3` (WAL mode), `urllib.request`/`http.client`/`ssl`, `socket`, `struct`, `subprocess` (`shell=False`), `json`, `hashlib`/`hmac`/`secrets`, `tarfile`/`zipfile`, `wave`, `math`, `html.parser`, `ipaddress`, `logging.handlers.RotatingFileHandler`, `contextvars`

**Infrastructure (Bundled / System Binaries):**
- `bin/librespot` (`v0.8.0`, Rust) - Headless Spotify Connect playback engine built in `.github/workflows/release.yml` with `pulseaudio-backend,with-libmdns,native-tls`
- SteamOS audio & desktop utilities (invoked via fixed argv lists with `LD_LIBRARY_PATH` stripped in `py_modules/core/process.py`): `/usr/bin/pactl`, `/usr/bin/parec`, `/usr/bin/pipewire`, `/usr/bin/pw-cli`, `/usr/bin/pw-dump`, `/usr/bin/flatpak`, `/usr/bin/openssl`, `/usr/bin/systemctl`, `/usr/bin/brightnessctl`, `/usr/bin/busctl`, `/usr/bin/mpris-proxy`, `/usr/bin/kwin_wayland`, `/usr/bin/runuser`, `/usr/bin/ping`
- Optional local audio decoders (`py_modules/domains/playback/local_player_paths.py`): `/usr/bin/mpv`, `ffplay`, `gst-launch-1.0`, `pw-play`, `paplay`
- Optional offline STT binaries (`py_modules/features/voice/engine.py`, `py_modules/features/voice/models.py`): `whisper-cli` (pinned `ggml-org/whisper.cpp` `b5130` archive), `vosk-transcriber`, `sherpa-onnx-offline`

**Localization:**
- 9 generated locale packs mirrored across `src/i18n/locales/*.ts` and `py_modules/assets/locales/*.json`: `de`, `en`, `es`, `fr`, `ja`, `ko`, `nl`, `pt-BR`, `zh-CN`

## Configuration

**Environment:**
- No `.env` files exist in the repository
- Runtime paths derived from Decky globals or `py_modules/core/decky_shim.py` (`DECKY_PLUGIN_SETTINGS_DIR`, `DECKY_PLUGIN_RUNTIME_DIR`, `DECKY_PLUGIN_DIR`, `DECK_HOME`, `DECK_UID`, `DECK_USER`, `XDG_RUNTIME_DIR`, `PULSE_SERVER`, `DBUS_SESSION_BUS_ADDRESS`)
- `LD_LIBRARY_PATH` is explicitly stripped on startup (`main.py:21`, `py_modules/core/decky_shim.py:32`) and subprocess spawn (`py_modules/core/process.py`) so SteamOS binaries link against system OpenSSL/libs instead of Decky's bundled PyInstaller libraries
- Persistent config files: `settings.json`, `tokens.json`, `profiles.json`, `ha_secrets.json`, `eq-filter-chain.conf` inside `DECKY_PLUGIN_SETTINGS_DIR` (`py_modules/core/config.py`, `py_modules/features/ha_emitter.py`, `py_modules/features/equalizer_config.py`)

**Build & Quality Config Files:**
- `package.json` - npm scripts (`build`, `watch`, `lint`, `typecheck`, `codegen`, `codegen:check`, `cdp:bundle`, `check:bundle`, `check:docs`, `test`, `test:python`, `test:all`, `test:coverage`, `test:mutation`, `dev:sync`)
- `rollup.config.js` - `@decky/rollup` build config producing `dist/index.js`
- `tsconfig.json` - Strict TypeScript compiler options
- `eslint.config.js` - Flat ESLint config with complexity limits (`complexity: 15`, `max-depth: 4`, `max-lines-per-function: 80`, `max-params: 4`), import layering rules (`app -> features -> core/contracts/shared/i18n`), and custom Deckify rules (`valid-i18n-key`, `no-flow-children-row`, `no-raw-img`)
- `pyproject.toml` - Python project metadata (`0.8.0b6`), pytest markers, coverage (`fail_under = 100`, branch enabled), ruff, mypy, mutmut
- `vitest.config.ts` - Frontend test and 100% coverage threshold config
- `stryker.config.json` - Frontend mutation testing targets (`src/shared/utils/playback.ts`, `src/core/rpcClient.ts`, `src/core/coalesce.ts`)
- `plugin.json` - Decky Store plugin manifest (`flags: ["_root"]`, `api_version: 1`)
- `.bandit.yaml`, `.semgrep.yml`, `.gitleaks.toml`, `.codacy.yml` - Security/SAST configs
- `scripts/coverage_ratchet.json` & `scripts/bench_baseline.json` - Coverage floor and micro-benchmark baselines
- `cliff.toml` - `git-cliff` release notes configuration

## Platform Requirements

**Development:**
- Node.js `20+` (CI uses `22`), pnpm `9+`, Python `3.11+`
- Supported dev OS: Linux, macOS, Windows (PowerShell scripts included for live Steam Machine testing)
- Optional local tools for full pre-commit parity: `gitleaks`, `bandit`, `shellcheck`

**Production:**
- Target: Valve Steam Deck or SteamOS-based Steam Machine (`SteamOS 3.5+`), `deck` user (`UID 1000`) with Decky Loader installed
- Package version: `0.8.0-beta.6` (`package.json`) / `0.8.0b6` (`pyproject.toml`)
- Audio stack: PipeWire with PulseAudio compatibility (`pactl`/`parec`/`pw-cli`/`pw-dump`)
- Account: Spotify Premium (for `librespot` Spotify Connect playback) or optional Flatpak Spotify Desktop client (`com.spotify.Client`)
- Bundle & compliance limits: `dist/index.js <= 1.75 MB` (`scripts/check-bundle-budget.mjs`), zero third-party packages in `py_modules/`, clean `bin/` directory without shadowing Python modules

---

*Stack analysis: 2026-12-29*
