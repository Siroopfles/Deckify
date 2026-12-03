# Stack Research

**Domain:** SteamOS / Decky Loader Plugin (Python 3.11+ Backend + React 19 / TypeScript Frontend) — Industry Standards Modernization & Beta Readiness
**Researched:** 2026-12-03
**Confidence:** HIGH

---

## Core Architectural Constraint: SteamOS & Decky Loader Sandbox

Every stack choice below is governed by Deckify's hard runtime invariants:

1. **Zero Compiled C-Extensions in Python Runtime (`py_modules/` / `backend/`):** Decky Loader plugins ship directly as source files without running `pip install` on the user's Steam Deck, and Decky's PyInstaller Python runtime varies across SteamOS/Decky updates (Python 3.11–3.14) with an incompatible `LD_LIBRARY_PATH`. Shipping compiled `.so` wheels (e.g., `pydantic-core`, `orjson`, `dbus-fast` Cython) risks ABI breakage. **Runtime backend code MUST remain 100% pure Python (stdlib + optional pure-Python/ctypes modules)**, while heavy tooling (`ruff`, `mypy`, `pytest`, `hypothesis`, `mutmut`, `bandit`, `semgrep`, `pydantic` for build-time schema export) lives strictly in **dev/CI dependencies**.
2. **Single-File Frontend Bundle (`dist/index.js`):** `@decky/rollup` injects `dist/index.js` directly into Steam's CEF as a single script. Multi-chunk Rollup code-splitting (`manualChunks` / network `React.lazy`) fails at runtime because Steam CEF cannot fetch secondary chunks. Bundle optimization must therefore rely on **tree-shaking, ultra-lean libraries, deferred tab mounting, and CI bundle-size budgets**.
3. **Zero External CDN Loads in CEF:** All images and assets remain locally proxied as Base64 Data URIs (`data:image/...`), and all UI fonts/icons/QR/i18n dictionaries are bundled locally.

---

## Recommended Stack

### Core Technologies (Preserved & Upgraded)

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| **TypeScript** | `5.9.3` (existing, tighten `tsconfig.json`) | Frontend type safety & contracts | Already in repo; add `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` during modernization. |
| **React** | `19.x` (via Decky global) | GamepadUI / QAM / Overlay UI | Already in repo; pair with Error Boundaries and deferred tab mounting. |
| **@decky/ui & @decky/api** | `4.11.1` / `1.1.3` (existing) | SteamOS spatial nav & RPC bridge | Required Decky Loader SDK; wrap `@decky/api` `callable` in a typed RPC client. |
| **Python** | `3.11+` stdlib (target `>=3.11`) | SteamOS UID 1000 backend runtime | Guarantees zero ABI/wheel breakage across Decky Loader Python updates; provides `sqlite3`, `asyncio.TaskGroup`, `dataclasses`, `ctypes`, `tomllib`. |
| **SQLite (`sqlite3` stdlib)** | Built-in (`WAL` mode) | Unified local persistence & caching | Replaces scattered JSON files (`stats`, `lyrics_offsets`, offline mutation queue, cache index, LRU metadata) with ACID crash-safe transactions (`PRAGMA synchronous=NORMAL`, `journal_mode=WAL`), zero external deps. |
| **Atomic JSON Config** | Python stdlib (`tempfile` + `os.fsync` + `os.replace`) | Versioned `settings.json` & backups | Human-readable, diffable config with schema version (`schema_version`) and crash-safe atomic writes. |

### Supporting Libraries (Runtime — Strictly Minimal & Sandbox-Safe)

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| **Valibot** | `^1.0.0` | Frontend RPC payload & settings validation | **Use instead of Zod** (~1.4 kB gzipped vs Zod v3 ~14 kB / v4 ~4–6 kB); fully tree-shakeable inside single-file `dist/index.js`. |
| **@tanstack/react-virtual** | `^3.13.x` (`3.x`) | Windowed/virtualized lists for 1,000+ tracks | Use in `LibraryTab`, `PlaylistDetail`, `QueueTab` to keep Steam CEF at 60fps. Set `useFlushSync: false` for React 19 compatibility and sync virtualizer `scrollToIndex` with `@decky/ui` `onGamepadFocus`. |
| **Custom Typed i18n Hook + `Intl`** | Zero-dep (~1 kB) | Typed localization (`en`, `ja`, `zh-CN`, etc.) | **Use instead of `i18next`/`react-i18next`** (~15 kB). A compile-time typed `useTranslation()` hook over JSON locale dictionaries + browser `Intl.DateTimeFormat`/`Intl.NumberFormat` gives 100% key safety with ~1 kB footprint and CI missing-key checks. |
| **Pure-Python RPC Validator (Codegen)** | Generated (0 deps) | Runtime validation of Python RPC inputs/outputs | Generated at build time from `contracts/rpc-schema.json` into pure Python `dataclasses` + validation helpers — zero `pydantic-core` `.so` risk on SteamOS. |
| **pulsectl (optional pure-Python `ctypes`)** | `^24.12.0` (vendored pure-Python) | Native PipeWire/PulseAudio `libpulse.so.0` bindings | Uses `ctypes` against system `libpulse.so.0` (no C compiler/wheel needed). **Alternative:** keep persistent `pactl subscribe` + batch `pactl` calls behind a single `PipeWireClient` interface; adopt `pulsectl` only if `libpulse.so.0` ABI proves identical across SteamOS 3.5–3.7+ (needs Spike). |
| **Pure-Python D-Bus (`MprisBridge`)** | Existing stdlib (`socket` + `struct`) | UID 1000 MPRIS2 & BlueZ `mpris-proxy` | Keep existing pure-Python wire-protocol implementation (decomposed into clean transport/codec/adapter modules) rather than `dbus-fast` (Cython) or `pygobject` (broken under `LD_LIBRARY_PATH`). |

### Development, Testing & Quality Tools

| Tool | Version / Target | Purpose | Notes |
|------|------------------|---------|-------|
| **pyproject.toml** | PEP 621 / PEP 735 | Unified Python tooling config | Centralizes `ruff`, `mypy`, `pytest`, `coverage`, `bandit`, and `mutmut` config in one file. |
| **Ruff** | `^0.17.6` | Python linting, formatting & import sorting | Replaces `flake8`/`black`/`isort` in a single Rust binary (`E`, `F`, `I`, `B`, `UP`, `ASYNC`, `S` flake8-bandit rules). |
| **Mypy** | `^2.4.1` (or `^1.15+`) | Static type checking for `main.py` & `backend/` | Run in CI with `strict = true` on new/refactored domain modules and `decky.pyi` stubs. |
| **pytest + pytest-asyncio + pytest-cov** | `^8.3` / `^0.25` / `^6.0` | Unified Python test runner | Runs existing `unittest` suites seamlessly while unlocking `@pytest.mark.asyncio`, fixtures, parameterized tests, and `hypothesis` integration. |
| **Hypothesis** | `^6.170.27` | Python property-based fuzzing | Fuzzes `vdf_parser.py`, `romanize.py`, `cjk_tables.py`, LRC timestamp parser, and untrusted Spotify/CDP JSON payloads. |
| **fast-check** | `^4.11.0` | TypeScript property-based fuzzing | Fuzzes frontend time/LRC formatters, state machine transitions, chord state, and RPC envelope parsers inside Vitest. |
| **mutmut** | `^3.10.0` | Python mutation testing | Run on critical core modules (Playback State Machine, token-bucket rate limiter, OAuth PKCE, VDF/LRC parsers) in nightly/CI gates. |
| **@stryker-mutator/core + @stryker-mutator/vitest-runner** | `^10.1.1` | TypeScript mutation testing | Verified compatible with Vitest 5 (`vitest: { related: true }`). Run on `frontend/shared/` state machine, `bannerBus`, and RPC client. |
| **Vitest** | `^5.1.0` (existing) | Frontend unit & contract tests | Keep existing; split `src/index.test.tsx` (2,409 LOC) and `DeckifyExpandedModal.test.tsx` (2,036 LOC) into per-feature test files. |
| **Rollup + rollup-plugin-visualizer** | `4.59.0` + `^5.14.0` | Bundle analysis & size budget | Enforce `inlineDynamicImports: true` via `@decky/rollup` and gate `dist/index.js` size in CI. |
| **JSON Schema Codegen (`pydantic` dev-only + `json-schema-to-typescript`)** | `pydantic ^2.10` (dev) + `json-schema-to-typescript ^15.0` | Single-source-of-truth RPC & Settings contracts | Dev-only script exports `contracts/rpc-schema.json` and `contracts/settings-schema.json`, generating TS types + Valibot schemas + pure-Python validators. |

### Security, Supply-Chain & GitHub Environment Stack

| Tool / Standard | Version / Action | Purpose | Notes |
|-----------------|------------------|---------|-------|
| **Gitleaks** | `gitleaks/gitleaks-action@v3` + pre-commit | Secret scanning | Prevents Spotify tokens, client secrets, or SSH IPs from entering git history (`fetch-depth: 0` in CI). |
| **Bandit** | `PyCQA/bandit-action@v1` (or `ruff --select S`) | Python SAST | Flags `subprocess(..., shell=True)`, unsafe temp files, hardcoded passwords, and weak hashes. |
| **Semgrep** | `semgrep/semgrep-action@v1` (or `returntocorp/semgrep`) | Cross-language SAST (Python + TS) | Custom rules for `LD_LIBRARY_PATH` leaks, `steamwebhelper` sink-input guardrails, `flow-children="row"`, and XSS/innerHTML in CEF. |
| **pip-audit & pnpm audit** | `pypa/gh-action-pip-audit@v1.1.0` + `pnpm audit --prod` | Dependency vulnerability scanning | Blocks known CVEs in dev/CI and runtime dependencies. |
| **Dependabot** | `.github/dependabot.yml` | Automated dependency updates | Weekly grouped PRs for `npm`/`pnpm`, `pip`, and `github-actions`. |
| **git-cliff** | `orhun/git-cliff-action@v4` + `cliff.toml` | Conventional Commits changelog | Replaces ad-hoc `grep` release notes in `release.yml` with deterministic Keep-a-Changelog output. |
| **Artifact Checksums & Attestation** | `sha256sum` + `actions/attest-build-provenance@v2` | Supply-chain release integrity | Publishes `SHA256SUMS.txt` alongside `Deckify.tar.gz` (and `librespot` binary hash) with SLSA build provenance. |
| **License Automation** | `pip-licenses` + `license-checker-rseidelsohn` | `THIRD_PARTY_LICENSES` / `NOTICE` generation | Automates GPL-3.0 compatibility checks and generates attribution for npm, Python, and `librespot` (`MIT`). |
| **GitHub Governance Files** | `.github/ISSUE_TEMPLATE/`, `PULL_REQUEST_TEMPLATE.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CODEOWNERS` | Community & contributor hygiene | Structured bug reports (SteamOS version, Decky version, Diagnostics Bundle attachment), PR checklist, and vulnerability disclosure policy. |

---

## Installation

### Frontend & Contract Tooling (`package.json`)

```bash
# Runtime (bundled into dist/index.js — keep minimal)
pnpm add valibot @tanstack/react-virtual

# Dev & Testing dependencies
pnpm add -D fast-check @stryker-mutator/core @stryker-mutator/vitest-runner rollup-plugin-visualizer json-schema-to-typescript license-checker-rseidelsohn
```

### Python Dev/CI Environment (`pyproject.toml` `[project.optional-dependencies]`)

> **Important:** None of these dev tools are shipped in `Deckify.tar.gz`. Only pure-Python runtime code under `main.py` and `backend/` (or `py_modules/`) is packaged for SteamOS.

```bash
pip install -e ".[dev]"
# Where [project.optional-dependencies].dev includes:
# ruff>=0.17.6, mypy>=2.4.1, pytest>=8.3, pytest-asyncio>=0.25, pytest-cov>=6.0,
# hypothesis>=6.170, mutmut>=3.10.0, bandit>=1.8, pip-audit>=2.8, pip-licenses>=5.0,
# pydantic>=2.10 (dev-only for schema export)
```

---

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| **Valibot** (`~1.4 kB`) | **Zod v4 (`zod/mini`)** (`~4 kB`) or **Zod v3** (`~14 kB`) | Use Zod if integrating with third-party libraries that explicitly require Zod schemas (e.g., `tRPC`). For Deckify's single-file CEF bundle, Valibot is 3x–10x smaller. |
| **Build-time JSON Schema → Pure-Python + TS Codegen** | **Pydantic v2 at runtime** | Use Pydantic at runtime only on standard servers where `pip install` installs `pydantic-core` binary wheels matching the host Python ABI. Unsuitable for Decky Loader plugin zips across Python 3.11–3.14. |
| **Custom Typed i18n Hook (`~1 kB`)** | **react-i18next + i18next** (`~15 kB`) | Use `i18next` if needing complex pluralization rules for 20+ languages, ICU message formatting, or async remote translation loading (forbidden by CEF CSP anyway). |
| **@tanstack/react-virtual** (`3.x`) | **virtua** or **react-window** | Use `react-window` only for legacy React <18; `virtua` is a solid zero-config alternative, but `@tanstack/react-virtual` has explicit `useFlushSync: false` for React 19 and fine-grained `scrollToIndex` control needed for D-pad focus sync. |
| **git-cliff (`orhun/git-cliff-action@v4`)** | **release-please** | Use `release-please` if you want automated release-PRs bumping `package.json`/`plugin.json`. `git-cliff` integrates cleanly with Deckify's existing tag-triggered `release.yml` (`v*`). |
| **SQLite (`sqlite3` stdlib) + Atomic JSON** | **Pure JSON files everywhere** | Pure JSON is fine for `<10 KB` user settings (`settings.json`), but breaks down for listening history, cache eviction metadata, and offline mutation queues. |

---

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| **`pydantic` / `msgspec` / `orjson` / `dbus-fast` (Cython) in runtime `py_modules/`** | Require compiled C/Rust `.so` extensions tied to a specific Python minor version (`cp311`/`cp313`/`cp314`) and can fail under Decky's `LD_LIBRARY_PATH`. | Pure Python stdlib (`dataclasses`, `json`, `sqlite3`, `socket`+`struct`) + build-time codegen. |
| **Rollup `manualChunks` or network-loaded `React.lazy()`** | Decky Loader injects `dist/index.js` as a single script into Steam CEF; separate chunk files fail to load at runtime. | Single-file `dist/index.js` (`inlineDynamicImports: true`) + conditional/deferred tab rendering. |
| **`PyGObject` (`gi`) or `dbus-python`** | Links against system `libgirepository`/`GLib` which breaks under Decky Loader's bundled `LD_LIBRARY_PATH`. | Existing pure-Python `MprisBridge` wire protocol (`socket` + `struct`). |
| **External CDNs (`fonts.googleapis.com`, `cdn.jsdelivr.net`, direct `i.scdn.co`)** | Blocked by Steam GamepadUI CEF Content Security Policy (CSP). | Local Base64 Data URI proxy (`images.py`) and bundled assets. |
| **`subprocess(..., shell=True)`** | Command injection risk flagged by Bandit (`B602`) and Semgrep; fragile with game titles/paths containing quotes. | Argument lists (`subprocess.run([...], shell=False)`) with sanitized env (`LD_LIBRARY_PATH` popped). |

---

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| `@tanstack/react-virtual@^3.13` | `react@19.x` | Pass `useFlushSync: false` to `useVirtualizer` to avoid React 19 `flushSync` lifecycle warnings during rapid D-pad scrolling. |
| `@stryker-mutator/vitest-runner@^10.1.1` | `vitest@^5.1.0` | Earlier Stryker 10.0.x builds had Vitest 5 test-filtering bugs; require `>=10.1.1`. |
| `ruff@^0.17.6` + `mypy@^2.4.1` | `Python 3.11–3.14` | Configure `target-version = "py311"` in `pyproject.toml` so code remains compatible with SteamOS 3.5+ / Decky Loader Python 3.11+. |
| `gitleaks/gitleaks-action@v3` | GitHub Actions Node 24 runners | Upgrade from `@v2` (Node 20 deprecation) and set `fetch-depth: 0` on `actions/checkout@v4`. |
| `@decky/rollup@^1.0.2` | `rollup@^4.59.0` | Keep single-bundle output; do not override `output.manualChunks`. |

---

## Sources

- [TanStack Virtual React 19 compatibility (`useFlushSync`)](https://tanstack.com/virtual/latest) — verified `v3.x` React 19 support (HIGH)
- [StrykerJS Vitest 5 support (`v10.1.0+`)](https://stryker-mutator.io/docs/stryker-js/vitest-runner/) — verified `@stryker-mutator/vitest-runner` `>=10.1.1` (HIGH)
- [Valibot vs Zod v4 bundle size benchmarks](https://valibot.dev/guides/comparison/) — verified ~1.4 kB vs ~4–14 kB gzipped (HIGH)
- [PyPI: Ruff 0.17.6, Mypy 2.4.1, Hypothesis 6.170.27, Mutmut 3.10.0, pulsectl](https://pypi.org/) — verified current versions and `pulsectl` `ctypes` architecture (HIGH)
- [npm: fast-check 4.11.0](https://www.npmjs.com/package/fast-check) — verified v4 latest release (HIGH)
- [GitHub Actions: `gitleaks/gitleaks-action@v3`, `PyCQA/bandit-action@v1`, `pypa/gh-action-pip-audit@v1.1.0`, `orhun/git-cliff-action@v4`](https://github.com/marketplace) — verified current action versions (HIGH)
- Repository inspection: `package.json`, `tsconfig.json`, `eslint.config.js`, `rollup.config.js`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `py_modules/mpris.py` (HIGH)

---
*Stack research for: Deckify v0.2-beta Industry Standards Modernization*
*Researched: 2026-12-03*
