# Phase 34: Security, Privacy, Decky Store Compliance & GitHub Environment - Research

**Researched:** 2026-12-06
**Domain:** Application Security (OAuth 2.0 PKCE, Least-Privilege Subprocess Execution, Path Traversal), Privacy & Diagnostics (Log Redaction, Factory Reset, Anonymized Diagnostics Zip), SAST/SCA CI Gates, Decky Store Compliance, & GitHub Open-Source Automation
**Confidence:** HIGH (codebase & platform invariants verified directly; CI/GitHub Action details verified via web search & official patterns)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** `py_modules/integrations/spotify/oauth_server.py` binds to `127.0.0.1` by default for local browser OAuth flows, and binds to `0.0.0.0` (`OAUTH_SERVER_PORT = 39281`) **only** during an active mobile QR-code login session, with automatic server shutdown after a strict 3–5 minute timeout and strict PKCE/`state` validation.
- **D-02:** Retain `flags: ["_root"]` in `plugin.json` (required for read-only `/dev/hidraw*` / `/dev/input/event*` in-game controller chords), and audit `py_modules/core/process.py` plus all subprocess callers so every non-root child process (`librespot`, `pactl`, `pipewire`, `pw-cli`, `mpris` worker) strictly drops privileges to `deck` (`UID 1000`), uses `shell=False` argv lists, and strips `LD_LIBRARY_PATH`.
- **D-03:** Path-traversal guardrails in `~/.cache/deckify/images/` (and backup/diagnostics paths) resolve `cache_root` once on initialization (preserving user setups where `~/.cache/deckify` is symlinked to an SD card), and strictly reject any symlinks or paths escaping `cache_root` inside the cache directory via `resolve().is_relative_to(cache_root)`.
- **D-04:** 1-click **"Factory Reset / Clear All Local Data"** in `SettingsTab` clears `tokens.json`, `settings.json`, `deckify.db` (stats, offsets, cache indices), `~/.cache/deckify/` (images and `.lrc` files), and runtime state after an explicit confirmation modal, with an option to either preserve or also wipe `backups/`. — **Reversibility:** `one-way` — destructive user-initiated wipe of local state and credentials.
- **D-05:** `uninstall.sh` removes the plugin directory and caches by default while preserving user data (`settings.json`, `tokens.json`, `deckify.db`) for safe reinstalls/upgrades; passing `--purge` (or confirming an interactive purge prompt) performs a full wipe of all user data.
- **D-06:** 1-click anonymized **Diagnostics Zip** exports to `/home/deck/Downloads/deckify-diagnostics-<timestamp>.zip` with `0o600` file permissions, containing redacted logs, sanitized `settings.json` (all tokens/secrets stripped), `FeatureRegistry` & `PlaybackStateMachine` state, and SteamOS/Decky/PipeWire environment info, displaying the exact export path and a manifest list of included files in `SettingsTab`.
- **D-07:** Structured rotating logs (`RotatingFileHandler`, e.g., 5 MB × 3 files) emit human-readable structured text lines with `[correlation_id]`, timestamp, level, and module name, guarded by a central `RedactingFilter` that strips tokens (`access_token`, `refresh_token`, `Authorization: Bearer ...`, `code_verifier`, `spotify_client_id`) before disk write, enforced by automated CI log-redaction tests (`PRIV-01`).
- **D-08:** `.husky/pre-commit` runs `gitleaks` and `bandit` on staged files when those binaries are installed locally (printing a clear warning if absent so contributor setups without them are not broken), while GitHub Actions CI enforces all security gates unconditionally.
- **D-09:** `.github/workflows/ci.yml` fails PRs on **all** `gitleaks` secret findings and on `HIGH`/`CRITICAL` findings from `bandit`, `semgrep`, `pnpm audit`, and `pip-audit`; `MEDIUM`/`LOW` findings are reported as SARIF warnings in the GitHub Security tab.
- **D-10:** `.github/workflows/release.yml` generates `CHANGELOG.md` via `git-cliff` (and commits `CHANGELOG.md` back to the repository), produces `SHA256SUMS.txt` covering both the Decky-compatible release ZIP and `bin/librespot`, attaches SLSA build provenance via `actions/attest-build-provenance`, and bundles `THIRD_PARTY_LICENSES` / `NOTICE`. — **Reversibility:** `costly` — requires a release-bot/App bypass rule in GitHub branch protection and pinned GitHub Action commit SHAs.
- **D-11:** `install.sh` is fully idempotent across upgrades (preserving existing `settings.json`, `tokens.json`, and `deckify.db`), verifies downloaded release archives against `SHA256SUMS.txt`, and cleanly restarts `plugin_loader`.
- **D-12:** Automated license generation and drift-check (`THIRD_PARTY_LICENSES` / `NOTICE` for npm dependencies and `librespot` Rust crates in release builds) runs in CI (`ENG-03`).
- **D-13:** GitHub community health & governance files (`CONTRIBUTING.md`, `SECURITY.md` with private vulnerability reporting, Contributor Covenant `CODE_OF_CONDUCT.md`, `SUPPORT.md`, and `.github/CODEOWNERS` naming `@Siroopfles`) are published alongside YAML Issue Forms (`.github/ISSUE_TEMPLATE/` with Hardware `Steam Deck LCD/OLED` vs `Steam Machine`, SteamOS version, Decky Loader version, Engine, Diagnostics Zip hint, and `config.yml` redirecting security reports to `SECURITY.md`), `.github/PULL_REQUEST_TEMPLATE.md` (with 8 Hard Platform Invariants & Zero-Feature-Loss checklist), weekly `.github/dependabot.yml` (`npm`, `pip`, `github-actions`), and documented GitHub branch protection rulesets (with release-bot bypass for `CHANGELOG.md` commits).

### the agent's Discretion
- Exact `bandit`/`semgrep` rule exclusions or inline `# nosec` / `# nosemgrep` annotations (with rationale comments) for intentional SteamOS patterns such as `core/process.py` or `cdp_bridge.py`.
- Exact correlation ID generation format (e.g., short 8-char hex UUID per RPC/task) and exact `RotatingFileHandler` backup count/byte threshold within reasonable bounds.

### Deferred Ideas (OUT OF SCOPE)
- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — General Steam client update compatibility investigation; outside Phase 34 security/compliance/GitHub scope.
- `Monolith decomposition and dead-code inventory` — Already resolved in Phase 31.
</user_constraints>

## Project Constraints (from GEMINI.md)

- **Pure-Stdlib Python Constraint:** Zero compiled Python C-extensions in runtime plugin code (`main.py`, `py_modules/`). All logging, zip creation, redaction, path validation, and diagnostics must use Python 3.11+ stdlib (`logging.handlers`, `zipfile`, `pathlib`, `re`, `os`, `shutil`, `json`, `sqlite3`, `uuid`). SAST/audit tools (`bandit`, `semgrep`, `pip-audit`) run strictly as dev/CI tooling.
- **8 Hard Platform Invariants:**
  1. Pure-stdlib Python (no compiled C-extensions).
  2. UID 1000 `deck` privilege split for all audio/D-Bus/UI child processes (`_build_deck_command` in `py_modules/core/process.py`).
  3. Steam CEF CSP Base64 image proxy (`py_modules/integrations/images/proxy.py`).
  4. `LD_LIBRARY_PATH` stripping before subprocess execution (`strip_ld_library_path()`).
  5. `__name__ == "_"` safety (`sys.modules.get(__name__)`).
  6. No `bin/py_modules/` shadowing in plugin directory or release archive.
  7. `steamwebhelper` / `Chromium` PipeWire stream isolation.
  8. Spotify Web API rate-limit discipline.
- **Zero Feature Loss:** Preserve all 18+ existing user-facing capabilities.
- **Single-Bundle Rollup:** `dist/index.js` must remain a single ESM bundle via `@decky/rollup`.
- **SteamOS Environment:** Runs in `deck` user space (UID 1000) and Decky root plugin space on SteamOS 3.5+ (`~/homebrew/plugins/Deckify`, `~/homebrew/settings/Deckify`, `~/homebrew/data/Deckify`, `~/homebrew/logs/Deckify`).
- **Live Steam Machine Verification:** Any hardware verification uses non-interactive `scripts/steam-machine-test.ps1` / `.sh` (`BatchMode=yes`, read-only checks) and modular CDP suites (`scripts/cdp-tests/NN-*.mjs`).

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| SEC-01 | OAuth/PKCE, `0600` token storage, `_root` least-privilege audit, `core/process.py` subprocess calls, `~/.cache/deckify/images/` path-traversal guards, `127.0.0.1`/`AF_UNIX` binds | `oauth_server.py` bind-mode (`127.0.0.1` default, `0.0.0.0` only for QR with 3–5 min timeout), `device.py` `_ensure_ssl_cert()` env hardening, `images/proxy.py` + `lyrics.py` + `backup.py` `resolve().is_relative_to()` guards |
| SEC-02 | Automated SAST (`bandit`, `semgrep`) and secret scanning (`gitleaks`) in Husky pre-commit and GitHub CI | `.husky/pre-commit` graceful local check + `.gitleaks.toml` + `bandit.yaml`/`.semgrep.yml` + `ci.yml` SARIF upload & HIGH/CRITICAL gate |
| PRIV-01 | Local user data inventory, automated CI log-redaction tests, cache TTLs, 1-click Factory Reset (UI + `uninstall.sh`) | Central `RedactingFilter` + `RotatingFileHandler` + correlation IDs in `py_modules/core/logging.py`, `factory_reset` RPC + `SettingsTab.tsx` modal, `uninstall.sh` cache-wipe default + `--purge` |
| REL-01 | Decky Plugin Store compliance, idempotent `install.sh`/`uninstall.sh`, SHA-256 `librespot` checksums, `pnpm audit`/`pip-audit`, structured rotating logs, 1-click anonymized Diagnostics Zip | `plugin.json`/`package.json` sync check in CI, `install.sh` `SHA256SUMS.txt` verification, `diagnostics.py` (`0o600` zip in `/home/deck/Downloads/`) + `SettingsTab.tsx` button & manifest display |
| ENG-03 | `THIRD_PARTY_LICENSES` / `NOTICE` generation and drift-check in CI covering npm and `librespot` Rust crates | `scripts/generate_licenses.py` (or Node+Cargo script) using `pnpm licenses list --json --prod` + `cargo-license`/`cargo-about` in `release.yml` & drift-check in `ci.yml` |
| GH-01 | Community health & governance files (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`) | Standard GitHub community health files with `@Siroopfles` in `.github/CODEOWNERS` and private vulnerability reporting in `SECURITY.md` |
| GH-02 | `.github/ISSUE_TEMPLATE/` (YAML Issue Forms + `config.yml`) & `.github/PULL_REQUEST_TEMPLATE.md` | YAML forms with Hardware (`Steam Deck LCD/OLED` / `Steam Machine`), SteamOS/Decky versions, Engine, Diagnostics Zip hint; PR template with 8 Invariants & Zero-Feature-Loss checklist |
| GH-03 | `.github/dependabot.yml` (`npm`, `pip`, `github-actions`) & upgraded `.github/workflows/ci.yml` | Weekly Dependabot config + `ci.yml` with `bandit`, `semgrep`, `gitleaks`, `pip-audit`, `pnpm audit`, SARIF upload, license drift-check, Decky manifest check, log-redaction tests |
| GH-04 | `.github/workflows/release.yml` with `git-cliff` `CHANGELOG.md` commit-back, `SHA256SUMS.txt`, SLSA provenance, Decky ZIP + documented branch protection rulesets | `orhun/git-cliff-action` + `cliff.toml`, `actions/attest-build-provenance` (`id-token: write`, `attestations: write`), `SHA256SUMS.txt`, `docs/branch-protection.md` |
</phase_requirements>

## Summary

Deckify already has strong foundational security primitives in place from Phases 31–33: `py_modules/core/atomic_io.py` enforces `NamedTemporaryFile` + `fsync` + `os.chmod(..., 0o600)` + `os.replace` for `settings.json` and `tokens.json` (`[VERIFIED: py_modules/core/atomic_io.py:9-65]`, `[VERIFIED: py_modules/core/config.py:363-368,789]`), `py_modules/core/process.py` centralizes `deck` (`UID 1000`) privilege dropping and `LD_LIBRARY_PATH` stripping via `_build_deck_command` (`[VERIFIED: py_modules/core/process.py:47-83]`), and `py_modules/features/backup.py` implements secret-redacted backups with regex and `realpath` traversal checks (`[VERIFIED: py_modules/features/backup.py:28-35,171-181]`).

However, several critical gaps remain across the 9 requirements in Phase 34:
1. **Network & Subprocess Hardening (`SEC-01`):** `py_modules/integrations/spotify/oauth_server.py:48` unconditionally binds to `"0.0.0.0"` with no automatic shutdown timer (`[VERIFIED: py_modules/integrations/spotify/oauth_server.py:47-55]`). `_ensure_ssl_cert()` in `py_modules/domains/audio/device.py:48` invokes `subprocess.run(["openssl", ...])` without passing a sanitized `env` dict. `py_modules/integrations/images/proxy.py:101-145` joins SHA-256 filenames to `IMAGE_CACHE_DIR` without `resolve().is_relative_to(cache_root)` symlink/traversal enforcement.
2. **Privacy, Logging & Diagnostics (`PRIV-01`, `REL-01`):** Deckify currently delegates directly to `decky.logger` without a `RotatingFileHandler`, correlation IDs, or a central `RedactingFilter`. There is no 1-click Factory Reset RPC/UI or 1-click anonymized Diagnostics Zip export, and `uninstall.sh` does not clear `~/.cache/deckify` by default or offer an interactive `--purge` prompt on TTYs (`[VERIFIED: uninstall.sh:36-50]`).
3. **SAST, Decky Store, Licenses & GitHub Automation (`SEC-02`, `ENG-03`, `GH-01`–`GH-04`):** `.husky/pre-commit` lacks `gitleaks`/`bandit` hooks, `.github/workflows/ci.yml` only runs basic lint/typecheck/tests/build (`[VERIFIED: .github/workflows/ci.yml:9-89]`), `.github/workflows/release.yml` builds `Deckify.tar.gz` without `git-cliff`, `SHA256SUMS.txt`, SLSA provenance, or `THIRD_PARTY_LICENSES`/`NOTICE` (`[VERIFIED: .github/workflows/release.yml:66-175]`), `install.sh` does not verify `SHA256SUMS.txt` (`[VERIFIED: install.sh:30-46]`), and community health files/templates/Dependabot are absent.

**Primary recommendation:** Implement Phase 34 in four clean workstreams: (1) Python security & privacy core (`logging.py` with `RedactingFilter` + `RotatingFileHandler`, `oauth_server.py` bind/timeout, `process.py` & `proxy.py` audits, `privacy.py` for Factory Reset & Diagnostics Zip + RPC contracts/UI in `SettingsTab.tsx`), (2) `install.sh` / `uninstall.sh` & license automation (`scripts/generate_licenses.py`, `THIRD_PARTY_LICENSES`), (3) SAST/SCA tooling & `.husky/pre-commit` + `.github/workflows/ci.yml` + `release.yml`, and (4) GitHub community health files, templates, Dependabot, and branch protection documentation.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| OAuth bind-mode (`127.0.0.1` vs `0.0.0.0` QR) & auto-shutdown timer | API / Backend (`py_modules/integrations/spotify/oauth_server.py`) | Browser / Client (QR modal trigger) | Backend owns TCP socket lifecycle, PKCE/`state`, and `tokens.json` (`0o600`) |
| Subprocess privilege drop (`deck` UID 1000) & `LD_LIBRARY_PATH` strip | API / Backend (`py_modules/core/process.py`) | — | `_root` plugin process must drop privileges before spawning audio/D-Bus/CEF tools |
| Cache path-traversal guard (`resolve().is_relative_to`) | API / Backend (`py_modules/integrations/images/proxy.py`, `backup.py`) | Database / Storage (`storage.py`) | Filesystem access and symlink validation belong strictly in backend storage/proxy layers |
| Rotating logs + `RedactingFilter` + correlation IDs | API / Backend (`py_modules/core/logging.py`) | — | Secrets (`access_token`, `code_verifier`) only exist in backend memory/logs |
| Factory Reset & Diagnostics Zip export (`0o600`) | API / Backend (`py_modules/core/privacy.py` / `settings_rpc.py`) | Browser / Client (`SettingsTab.tsx` modal & manifest) | Backend owns filesystem wipe & zip creation; UI owns confirmation modal & result display |
| SAST, SCA, License Check, & Release Provenance | CI / GitHub Actions (`.github/workflows/ci.yml`, `release.yml`) | Local Git Hook (`.husky/pre-commit`) | Security gates and SLSA signing must run in isolated, reproducible CI runners |

## Standard Stack

### Core (Runtime — Pure Stdlib Python & Existing Frontend)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Python `logging.handlers.RotatingFileHandler` | Python 3.11+ stdlib | Rotating log files (5 MB × 3) | Zero C-extensions; built-in atomic rollover `[CITED: docs.python.org/3/library/logging.handlers.html]` |
| Python `zipfile.ZipFile` | Python 3.11+ stdlib | Diagnostics Zip creation (`ZIP_DEFLATED`) | Pure stdlib; paired with `os.chmod(..., 0o600)` `[CITED: docs.python.org/3/library/zipfile.html]` |
| Python `pathlib.Path.resolve().is_relative_to()` | Python 3.11+ stdlib | Symlink-safe path-traversal validation | Built into Python 3.9+; handles cross-platform canonicalization `[CITED: docs.python.org/3/library/pathlib.html]` |
| Python `contextvars.ContextVar` | Python 3.11+ stdlib | Async-safe `correlation_id` propagation | Propagates correlation IDs across `asyncio` tasks & RPCs without signature pollution `[CITED: docs.python.org/3/library/contextvars.html]` |

### Supporting (Dev / CI Tooling Only — Never Shipped in Plugin Bundle)
| Tool | Version / Pin | Purpose | When to Use |
|------|---------------|---------|-------------|
| `bandit` | Latest in CI (`pip install bandit`) | Python SAST (`shell=True`, subprocess, SSL, weak crypto) | `.husky/pre-commit` (if installed) & `ci.yml` (`-f sarif`, fail on HIGH/CRITICAL) `[CITED: github.com/PyCQA/bandit]` |
| `semgrep` | Latest in CI (`pip install semgrep`) | Multi-language SAST (Python + TypeScript) | `ci.yml` (`--sarif`, fail on HIGH/CRITICAL) `[CITED: semgrep.dev/docs/]` |
| `gitleaks` | `gitleaks/gitleaks-action@v2` (pin SHA) | Secret scanning (commits, working tree, staged) | `.husky/pre-commit` (`gitleaks protect --staged` if installed) & `ci.yml` (fail on all) `[CITED: github.com/gitleaks/gitleaks]` |
| `pip-audit` | Latest in CI (`pip install pip-audit`) | Python dev/CI dependency CVE audit | `ci.yml` (fail on HIGH/CRITICAL) `[CITED: github.com/pypa/pip-audit]` |
| `pnpm audit` | Built into `pnpm` 9.x | Node/npm dependency CVE audit (`--audit-level=high`) | `ci.yml` (fail on HIGH/CRITICAL) `[VERIFIED: package.json]` |
| `pnpm licenses list` | Built into `pnpm` 9.x | Extract npm production dependency licenses (`--json --prod`) | `scripts/generate_licenses.py` & `ci.yml` drift-check `[CITED: pnpm.io/cli/licenses]` |
| `cargo-license` / `cargo-about` | `cargo install cargo-license` | Extract `librespot` Rust crate licenses for `NOTICE` | `release.yml` (`build-librespot` job) `[ASSUMED]` |
| `orhun/git-cliff-action` | `@v4` (pin SHA) | Generate `CHANGELOG.md` from Conventional Commits | `release.yml` `[CITED: git-cliff.org]` |
| `actions/attest-build-provenance` | `@v2` / `@v1` (pin SHA) | SLSA build provenance attestation via Sigstore OIDC | `release.yml` (`id-token: write`, `attestations: write`) `[CITED: github.com/actions/attest-build-provenance]` |
| `github/codeql-action/upload-sarif` | `@v3` (pin SHA) | Upload Bandit, Semgrep, Gitleaks SARIF to GitHub Security tab | `ci.yml` (`security-events: write`) `[CITED: github.com/github/codeql-action]` |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `RotatingFileHandler` + `RedactingFilter` | `structlog` / `loguru` | Violates pure-stdlib / zero-external-runtime-dep constraint; `logging` stdlib wraps `decky.logger` cleanly |
| `git-cliff` | `release-please` | D-10 locks `git-cliff` in `release.yml` on tag push |
| `cargo-license` | Manual Rust crate listing | `librespot` v0.8.0 has 200+ transitive crates; automated extraction prevents drift |

## Package Legitimacy Audit

Phase 34 adds **zero** new runtime npm or PyPI packages to `package.json` or the Deckify plugin runtime (`py_modules/`). All security scanners (`bandit`, `semgrep`, `gitleaks`, `pip-audit`) and release tools (`git-cliff`, `cargo-license`) execute solely as CI/dev tooling. No `package-legitimacy check` for new runtime dependencies is required.

## Architecture Patterns

### System Architecture Diagram (Security, Privacy & Release Pipeline)

```text
+-----------------------------------------------------------------------------------+
|                        SteamOS Host (UID 1000: deck / root: Decky)                |
|                                                                                   |
|  [GamepadUI / SettingsTab.tsx]                                                    |
|     |-- "Start QR Login" ---------> [oauth_server.py]                             |
|     |                                 |-- default: bind 127.0.0.1:39281           |
|     |                                 |-- qr_mode: bind 0.0.0.0:39281 + 240s TTL  |
|     |                                 |-- PKCE S256 + secrets.compare_digest      |
|     |                                 v                                           |
|     |                               [tokens.json (0o600 via atomic_io.py)]        |
|     |                                                                             |
|     |-- "Factory Reset" ----------> [privacy.py: factory_reset()]                 |
|     |   (ConfirmModal + wipeBackups)  |-- stop engine/poll/storage                |
|     |                                 |-- unlink tokens.json, settings.json, db   |
|     |                                 |-- rmtree ~/.cache/deckify (images + lrc)  |
|     |                                 |-- optional rmtree backups/                |
|     |                                                                             |
|     |-- "Export Diagnostics" -----> [privacy.py: export_diagnostics_zip()]        |
|                                       |-- read rotating logs (already redacted)   |
|                                       |-- sanitize settings.json (strip secrets)  |
|                                       |-- snapshot FeatureRegistry + PlaybackFSM  |
|                                       |-- collect SteamOS/Decky/PipeWire info     |
|                                       v                                           |
|                                     [/home/deck/Downloads/deckify-diag-*.zip 0600]|
+-----------------------------------------------------------------------------------+
                                        |
                                        v
+-----------------------------------------------------------------------------------+
|                        Central Logging & Path Guardrails                          |
|  [py_modules/core/logging.py]                                                     |
|    ContextVar(correlation_id) -> RedactingFilter -> RotatingFileHandler (5MB x 3) |
|                                                                                   |
|  [py_modules/core/paths.py / images/proxy.py]                                     |
|    cache_root = Path(CACHE_DIR).resolve()  (allows symlinked ~/.cache/deckify)    |
|    target.resolve().is_relative_to(cache_root) + reject inner symlinks            |
+-----------------------------------------------------------------------------------+
                                        |
                                        v
+-----------------------------------------------------------------------------------+
|                        Local & GitHub CI/Release Gates                            |
|  [.husky/pre-commit] -> gitleaks (if installed) + bandit (if installed)           |
|  [.github/workflows/ci.yml] -> gitleaks (fail all) + bandit/semgrep (SARIF +      |
|     HIGH/CRITICAL fail) + pip-audit + pnpm audit + license drift + manifest sync  |
|  [.github/workflows/release.yml] -> build-librespot + cargo-license + git-cliff   |
|     CHANGELOG.md commit-back + Decky ZIP + SHA256SUMS.txt + SLSA attest-provenance|
+-----------------------------------------------------------------------------------+
```

### Pattern 1: Dual-Mode OAuth Server (`127.0.0.1` Default, `0.0.0.0` QR-Only with Strict Timeout)
**What:** `start_oauth(self, mode: str = "local")` binds to `"127.0.0.1"` for local browser/SteamOS auth and `"0.0.0.0"` **only** when `mode == "qr"` (mobile QR-code login). A tracked `asyncio.Task` cancels/stops the server automatically after `OAUTH_TIMEOUT_SECONDS = 240` (4 minutes, within D-01's 3–5 min window), clearing `self._pkce_verifier` and `self._oauth_state` on shutdown or timeout.
**When to use:** All OAuth login flows in `py_modules/integrations/spotify/oauth_server.py`.
**Key detail:** In `_stop_oauth_server()`, always cancel any pending timeout task, close the server, and reset `_oauth_state = None` and `_pkce_verifier = None` so an abandoned flow never leaves stale state blocking future logins (currently `_oauth_state` is only cleared on successful callback at `oauth_server.py:136`).

### Pattern 2: Symlink-Root-Preserving Path-Traversal Guard
**What:** Resolve `cache_root = Path(base_dir).resolve()` once at initialization (or helper entry). That allows `~/.cache/deckify` itself to be a symlink to an SD card (`/run/media/mmcblk0p1/...`), while every child path inside `cache_root` is checked for (a) no symlink components between `cache_root` and `target` (`any(p.is_symlink() for p in ...)`), and (b) `target.resolve().is_relative_to(cache_root)`.
**When to use:** `py_modules/integrations/images/proxy.py`, `py_modules/domains/playback/lyrics.py` (`.lrc` cache), `py_modules/features/backup.py`, and `py_modules/core/privacy.py` (Diagnostics Zip / Factory Reset).

### Pattern 3: Central `RedactingFilter` + `RotatingFileHandler` + Correlation IDs
**What:** Attach a `logging.Filter` subclass (`RedactingFilter`) to both the file `RotatingFileHandler` (e.g., `5 * 1024 * 1024` bytes, `backupCount=3`) and any stream/Decky forwarding handler. Scrub regex patterns for:
- JSON/key-value pairs: `access_token`, `refresh_token`, `code_verifier`, `client_secret`, `spotify_client_id`
- HTTP headers: `Authorization:\s*Bearer\s+[A-Za-z0-9._-]+`
- OAuth query params: `code=[A-Za-z0-9_-]+`, `code_verifier=[A-Za-z0-9_-]+`
Format lines as: `%(asctime)s %(levelname)s [%(correlation_id)s] %(name)s: %(message)s` using a `ContextVar("correlation_id", default="-")`.
**Important:** `RedactingFilter.filter(record)` must redact both `record.msg` (after formatting or by redacting `record.getMessage()` and clearing `record.args = ()`) so secrets passed as `%s` format arguments (like `decky.logger.info("token=%s", tok)`) are also scrubbed!

### Pattern 4: Least-Privilege Subprocess Audit (`_root` Boundary)
**What:** `plugin.json` retains `flags: ["_root"]` exclusively for `py_modules/integrations/steam/input_watch.py` (read-only `os.O_RDONLY | O_NONBLOCK` on `/dev/hidraw*` and `/dev/input/event*`). Every other subprocess caller must use `_build_deck_command()` (which drops to `DECK_USER` via `runuser -u deck -- env ...` when `geteuid() == 0` and strips `LD_LIBRARY_PATH`).
**Audit findings from current codebase:**
- `py_modules/domains/audio/device.py:48`: `_ensure_ssl_cert()` calls `subprocess.run(["openssl", ...])` without explicit `env=spawn_deck_subprocess_env()` or `env.pop("LD_LIBRARY_PATH", None)`. Should pass sanitized `env` (or `env = os.environ.copy(); env.pop("LD_LIBRARY_PATH", None)`).
- `py_modules/domains/audio/device.py:77` & `py_modules/integrations/steam/system.py:136`: `subprocess.Popen(["systemctl", "poweroff"])` intentionally runs as root (`shell=False`, fixed argv list). Annotate with `# nosec B603` + rationale comment.
- All `pactl`, `pipewire`, `pw-cli`, `parec`, `librespot`, `flatpak`, `kwin`, `mpris-proxy`, and `mpris/worker.py` callers already route through `_build_deck_command()` (`[VERIFIED: py_modules/domains/audio/engine.py:148,272,296]`, `[VERIFIED: py_modules/features/dock.py:80,90,214]`, `[VERIFIED: py_modules/features/equalizer.py:400,419]`, `[VERIFIED: py_modules/features/spectrum.py:97,261]`, `[VERIFIED: py_modules/domains/audio/lifecycle.py:222,248,349,408]`, `[VERIFIED: py_modules/integrations/mpris/service.py:628,727,748]`).

### Anti-Patterns to Avoid
- **Binding `0.0.0.0` unconditionally for OAuth:** Exposes the local HTTP/HTTPS callback server on public Wi-Fi / LANs even when the user is logging in locally.
- **Resolving `os.path.realpath(cache_dir)` on every call without checking inner symlinks:** If an attacker plants a symlink inside `IMAGE_CACHE_DIR` pointing to `/etc/passwd`, `os.path.join` + `open` follows it; always check `is_symlink()` on the target and `resolve().is_relative_to(cache_root)`.
- **Redacting only `record.msg` in `logging.Filter`:** Python's `logging` formats `record.msg % record.args` *after* filters run if `record.args` is not cleared. Always format `record.msg = redact(record.getMessage()); record.args = ()` inside `RedactingFilter`.
- **Interactive prompts in `uninstall.sh` without TTY check:** `tests/test_uninstall.py` executes `uninstall.sh` non-interactively via `subprocess.run`. Always gate interactive purge prompts behind `[ -t 0 ]` so CI/automated runs remain deterministic.
- **Unpinned third-party GitHub Actions in `release.yml` / `ci.yml`:** Use commit SHA pins with version comments (matching existing `pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4` style in `.github/workflows/ci.yml`).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Log file rotation & size caps | Custom file-size check + `os.rename` | `logging.handlers.RotatingFileHandler` | Handles thread locking, rollover numbering, and edge cases in stdlib |
| Secret scanning in git history/PRs | Custom regex bash script | `gitleaks` (`gitleaks/gitleaks-action@v2`) | Entropy checks, 150+ provider rules, SARIF output, baseline `.gitleaksignore` |
| Python/TS security linting | Custom AST walker | `bandit` + `semgrep` | Maintained CWE/OWASP rulesets + native SARIF for GitHub Security tab |
| Changelog generation | Custom `git log` bash loop (currently in `release.yml:82-144`) | `orhun/git-cliff-action@v4` + `cliff.toml` | Conventional Commit parsing, PR/author links, reproducible `CHANGELOG.md` |
| Build provenance | Custom GPG signing script | `actions/attest-build-provenance` | Native GitHub Sigstore OIDC SLSA v1 provenance verifiable via `gh attestation verify` |

## Common Pitfalls

### Pitfall 1: `oauth_server.py` Stale `_oauth_state` on Timeout or Cancelled Login
**What goes wrong:** If a user opens QR login, scans or abandons it, and the 4-minute timeout fires, `_oauth_state` remains non-`None` unless explicitly cleared in `_stop_oauth_server()`. Subsequent `/auth` calls hit line 212 (`if self._oauth_state is not None: return 409 "OAuth flow already in progress"`).
**How to avoid:** Clear `self._oauth_state = None`, `self._pkce_verifier = None`, and cancel `self._oauth_timeout_task` inside `_stop_oauth_server()`.

### Pitfall 2: `release.yml` `CHANGELOG.md` Commit-Back Blocked by Branch Protection or Triggering Infinite CI Loops
**What goes wrong:** Pushing `CHANGELOG.md` directly to `main` from `release.yml` fails if `main` has branch protection requiring PRs, or triggers `ci.yml` unnecessarily.
**How to avoid:** Document a GitHub Ruleset in `docs/branch-protection.md` that grants bypass permissions to a dedicated GitHub App / release bot (or `Repository admin` / workflow actor), and include `[skip ci]` in the changelog commit message (`chore(release): update CHANGELOG.md for ${TAG} [skip ci]`).

### Pitfall 3: `Decky Store` (`decky-plugin-database`) Compliance Mismatches
**What goes wrong:** `decky-plugin-database` CI rejects plugins with mismatched `package.json` / `pnpm-lock.yaml` (`lockfileVersion: '9.0'`), missing `LICENSE`, missing `plugin.json` `publish` fields, or stale `dist/`/`bin/py_modules/`.
**How to avoid:** Add a CI check script (`scripts/check_decky_compliance.py`) that verifies:
- `plugin.json` has `name`, `author`, `api_version == 1`, `publish.{tags,description,image}`
- `package.json` `name` is lowercase-kebab (`deckify`), `version` is valid semver (and matches git tag `vX.Y.Z` during release), `license == "GPL-3.0-only"`
- `pnpm-lock.yaml` starts with `lockfileVersion: '9.0'`
- `LICENSE` exists in repo root and no `bin/py_modules/` directory exists.

### Pitfall 4: `bandit` / `semgrep` False Positives on Intentional SteamOS Patterns
**What goes wrong:** `bandit` flags `subprocess.run`/`Popen` (B404/B603/B607), `ssl.SSLContext` without `PROTOCOL_TLS_CLIENT`, or `0.0.0.0` bind (B104) in `oauth_server.py` (which is intentional *only* in QR mode).
**How to avoid:** Configure `pyproject.toml` / `.bandit.yaml` and `.semgrep.yml` with targeted exclusions where appropriate, and use inline `# nosec B104` / `# nosemgrep` **with explicit rationale comments** only on verified-safe lines (e.g., `oauth_server.py` QR bind, `core/process.py` `runuser` wrapper, `systemctl poweroff`).

### Pitfall 5: `Factory Reset` Deleting Files While `StorageService` / `librespot` Hold Open Handles
**What goes wrong:** Deleting `deckify.db`, `deckify.db-wal`, `deckify.db-shm`, or `~/.cache/deckify` while `StorageService` or `librespot` is active causes `PermissionError` / `SQLITE_READONLY` or immediate re-creation of stale state.
**How to avoid:** In `factory_reset()`, stop polling, stop `librespot` / `spotify_client`, close `StorageService` (`self._storage.close()` + `set_active_storage(None)`), unlink `tokens.json`, `settings.json`, `deckify.db*`, clear `~/.cache/deckify/`, and re-initialize clean default settings + fresh `StorageService` (or emit `settings_changed` + `oauth_complete: false` to reset UI state cleanly).

## Code Examples

### 1. Central `RedactingFilter` + `RotatingFileHandler` (`py_modules/core/logging.py`)
```python
# Source: Python stdlib logging.handlers / contextvars
from contextvars import ContextVar
import logging
from logging.handlers import RotatingFileHandler
import os
import re

correlation_id_var: ContextVar[str] = ContextVar("correlation_id", default="-")

_SECRET_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(Bearer\s+)[A-Za-z0-9._~+/=-]+", re.IGNORECASE), r"\1[REDACTED]"),
    (
        re.compile(
            r'(["\']?(?:access_token|refresh_token|code_verifier|client_secret|spotify_client_id)["\']?\s*[:=]\s*["\']?)[^"\'\s,}]+',
            re.IGNORECASE,
        ),
        r"\1[REDACTED]",
    ),
    (
        re.compile(r"([?&](?:code|code_verifier|refresh_token|access_token)=)[^&\s]+", re.IGNORECASE),
        r"\1[REDACTED]",
    ),
)

def redact_text(text: str) -> str:
    for pattern, repl in _SECRET_PATTERNS:
        text = pattern.sub(repl, text)
    return text

class CorrelationIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.correlation_id = correlation_id_var.get()
        return True

class RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.getMessage()
        record.msg = redact_text(msg)
        record.args = ()
        return True
```

### 2. Symlink-Root-Preserving Cache Path Guard (`py_modules/integrations/images/proxy.py`)
```python
# Source: Python stdlib pathlib.Path
from pathlib import Path

def resolve_safe_cache_path(cache_dir: str | Path, filename: str) -> Path:
    """Resolve filename inside cache_dir, allowing cache_dir itself to be a symlink (e.g. SD card)
    while rejecting any symlink or traversal escaping cache_dir."""
    if not filename or "/" in filename or "\\" in filename or filename in (".", ".."):
        raise ValueError("Invalid cache filename")
    base_raw = Path(cache_dir)
    cache_root = base_raw.resolve()
    candidate = base_raw / filename
    if candidate.is_symlink():
        raise ValueError("Symlinks inside cache directory are not allowed")
    resolved = candidate.resolve()
    if not resolved.is_relative_to(cache_root):
        raise ValueError("Cache path escapes cache_root")
    return resolved
```

### 3. Anonymized Diagnostics Zip Export (`0o600`)
```python
# Source: Python stdlib zipfile + os.chmod
import io
import json
import os
import tempfile
import zipfile
from datetime import datetime, timezone

def write_zip_0600(target_path: str, entries: dict[str, bytes]) -> None:
    parent = os.path.dirname(os.path.abspath(target_path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=parent, prefix=".diag_", suffix=".zip", delete=False) as tmp:
        tmp_path = tmp.name
    try:
        os.chmod(tmp_path, 0o600)
        with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for arcname, data in entries.items():
                zf.writestr(arcname, data)
        os.replace(tmp_path, target_path)
        os.chmod(target_path, 0o600)
    except Exception:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        raise
```

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `cargo-license` can be installed in `release.yml` `build-librespot` job to extract `librespot` v0.8.0 crate licenses cleanly | Standard Stack / ENG-03 | Low — fallback is `cargo metadata --format-version 1` parsed with pure-stdlib Python |
| A2 | Specific commit SHAs for `gitleaks/gitleaks-action@v2`, `github/codeql-action/upload-sarif@v3`, `orhun/git-cliff-action@v4`, and `actions/attest-build-provenance@v2` will be resolved/pinned at implementation time | Standard Stack / GH-03 / GH-04 | Low — planner/executor can look up latest tag SHAs or use verified tags |
| A3 | `decky-plugin-database` CI accepts `package.json` `version` + `plugin.json` without a duplicate `version` key in `plugin.json` (and `ci.yml` validates `plugin.json` + `package.json` consistency) | REL-01 | Low — if `plugin.json` ever adds `version`, sync check handles both |

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Frontend build & Vitest | ✓ | `node` installed | — |
| pnpm | Frontend deps, `pnpm audit`, `pnpm licenses list` | ✓ | `pnpm` 9.x | — |
| Python (`py`) | Backend unit tests (`py -m unittest`) | ✓ | Python 3.14.0 | — |
| Git | Husky hooks, `git-cliff` | ✓ | `git` installed | — |
| Cargo | `librespot` license check (local) | ✓ | `cargo` installed | CI `build-librespot` job |
| `bandit` | Local pre-commit SAST (D-08) | ✗ | — | Pre-commit warns if absent; CI enforces |
| `semgrep` | CI SAST (D-09) | ✗ | — | Enforced in GitHub Actions CI |
| `gitleaks` | Local pre-commit secret scan (D-08) | ✗ | — | Pre-commit warns if absent; CI enforces |
| `pip-audit` | CI Python dependency audit (D-09) | ✗ | — | Enforced in GitHub Actions CI |
| `git-cliff` | CI/Release changelog generation (D-10) | ✗ | — | Enforced in `release.yml` via `orhun/git-cliff-action` |

**Missing dependencies with no fallback:** None (all missing CLI tools are CI-enforced and explicitly optional locally per D-08).
**Missing dependencies with fallback:** `bandit`, `gitleaks` (local pre-commit prints warning if absent; CI runs them unconditionally).

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Frontend Framework | Vitest `5.1.0` (`package.json`) |
| Backend Framework | Python `unittest` stdlib (`py -m unittest discover -s tests -p "test_*.py"`) |
| Quick Frontend Run | `pnpm test -- src/components/tabs/SettingsTab.test.tsx` (or `pnpm test`) |
| Quick Backend Run | `py -m unittest tests/unit/test_security_privacy.py -v` |
| Full Suite Command | `pnpm test && py -m unittest discover -s tests -p "test_*.py"` |

### Baseline Observed
- `pnpm test`: 40 test files, 507 tests passed (`3.77s`).
- `py -m unittest discover -s tests -p "test_*.py"`: 925 tests passed (`93.391s`, `OK`) across `tests/` and `tests/unit/` (including `tests/test_uninstall.py`).

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| SEC-01 | OAuth `127.0.0.1` default, `0.0.0.0` QR-only + timeout, `0o600` tokens, `resolve().is_relative_to` cache guard, `process.py` UID 1000 & `LD_LIBRARY_PATH` strip | unit | `py -m unittest tests/unit/test_security_hardening.py -v` | ❌ Wave 0 |
| SEC-02 | `.husky/pre-commit` graceful fallback + `bandit`/`semgrep`/`gitleaks` config validity | unit/smoke | `py -m unittest tests/unit/test_sast_configs.py -v` | ❌ Wave 0 |
| PRIV-01 | `RedactingFilter` scrubs all token/secret patterns; `RotatingFileHandler` rotates; `factory_reset` clears state; `uninstall.sh` wipes cache & `--purge` wipes all | unit | `py -m unittest tests/unit/test_logging_redaction.py tests/unit/test_privacy_reset.py tests/test_uninstall.py -v` | Partial (`test_uninstall.py` ✅) |
| REL-01 | Diagnostics Zip `0o600` + redacted contents + manifest; `SettingsTab` UI buttons/modals; Decky Store compliance check | unit | `py -m unittest tests/unit/test_diagnostics_zip.py tests/unit/test_decky_compliance.py -v` + `pnpm test` | ❌ Wave 0 |
| ENG-03 | `THIRD_PARTY_LICENSES` / `NOTICE` generation & drift-check script | unit | `py -m unittest tests/unit/test_license_check.py -v` | ❌ Wave 0 |
| GH-01..04 | Community health files, YAML Issue Forms, PR template, `dependabot.yml`, `ci.yml`, `release.yml` YAML/schema validation | unit | `py -m unittest tests/unit/test_github_env.py -v` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** Targeted unit test for modified module + `pnpm run typecheck` / `pnpm run lint`
- **Per wave merge:** Full `pnpm test` + `py -m unittest discover -s tests -p "test_*.py"`
- **Phase gate:** Full suite green + `pnpm run codegen:check` + `pnpm run build` before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `tests/unit/test_security_hardening.py` — covers SEC-01 (OAuth bind modes/timeout, cache path-traversal, `process.py` / `device.py` env)
- [ ] `tests/unit/test_logging_redaction.py` — covers PRIV-01 (`RedactingFilter`, correlation IDs, `RotatingFileHandler`)
- [ ] `tests/unit/test_privacy_reset.py` — covers PRIV-01 (`factory_reset` RPC with `preserve_backups` true/false)
- [ ] `tests/unit/test_diagnostics_zip.py` — covers REL-01 (`export_diagnostics_zip` `0o600`, redaction, manifest)
- [ ] `tests/unit/test_decky_compliance.py` & `tests/unit/test_license_check.py` & `tests/unit/test_github_env.py` — covers REL-01, ENG-03, GH-01..04
- [ ] Update `tests/test_uninstall.py` for default cache removal & `--purge` cache coverage

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | Yes | OAuth 2.0 PKCE S256 + `secrets.compare_digest` `state` validation (`oauth_server.py`) |
| V3 Session Management | Yes | `tokens.json` atomic write with `0o600` perms (`atomic_io.py`), clean revocation on `logout_spotify` / `factory_reset` |
| V4 Access Control | Yes | `_root` retained solely for read-only `/dev/hidraw*` / `/dev/input/event*`; all other subprocesses drop to `deck` (UID 1000) |
| V5 Input Validation | Yes | `resolve().is_relative_to(cache_root)` + no inner symlinks; `shell=False` argv lists; `_ENV_KEY_RE` env sanitization |
| V6 Cryptography | Yes | Stdlib `secrets`, `hashlib.sha256`, `ssl.PROTOCOL_TLS_SERVER`; never hand-roll crypto |
| V7 Error Handling & Logging | Yes | Central `RedactingFilter` + `RotatingFileHandler` + correlation IDs; zero token leaks in logs or Diagnostics Zip |
| V14 Configuration & Build | Yes | `bandit`, `semgrep`, `gitleaks`, `pip-audit`, `pnpm audit`, `SHA256SUMS.txt`, SLSA build provenance |

### Known Threat Patterns for Deckify (Python + React + SteamOS)
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Network exposure of OAuth callback on public Wi-Fi | Spoofing / Info Disclosure | Bind `127.0.0.1` by default; `0.0.0.0` only during active QR session with 240s auto-shutdown |
| Path traversal / symlink escape in image/lyrics/backup cache | Tampering / Info Disclosure | `cache_root = Path(CACHE_DIR).resolve()` + `is_symlink()` reject + `is_relative_to(cache_root)` |
| Secret leakage in logs or shared diagnostics | Info Disclosure | `RedactingFilter` on all log handlers + `REDACTED_SETTING_KEYS` strip + `0o600` zip permissions |
| Supply-chain tampering of `Deckify.tar.gz` / `librespot` | Tampering | `SHA256SUMS.txt` verification in `install.sh` + `actions/attest-build-provenance` SLSA attestation |
| Privilege escalation via `_root` plugin subprocesses | Elevation of Privilege | Mandatory `_build_deck_command` (`runuser -u deck`), `shell=False`, `LD_LIBRARY_PATH` strip |

## Sources

### Primary (HIGH confidence)
- In-repo inspection: `py_modules/integrations/spotify/oauth_server.py`, `py_modules/core/process.py`, `py_modules/core/atomic_io.py`, `py_modules/core/config.py`, `py_modules/core/storage.py`, `py_modules/core/settings_rpc.py`, `py_modules/core/feature_registry.py`, `py_modules/domains/playback/fsm.py`, `py_modules/domains/audio/device.py`, `py_modules/integrations/images/proxy.py`, `py_modules/features/backup.py`, `install.sh`, `uninstall.sh`, `plugin.json`, `package.json`, `.husky/pre-commit`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `tests/test_uninstall.py`

### Secondary (MEDIUM confidence)
- Web search: GitHub Actions `gitleaks/gitleaks-action@v2`, `github/codeql-action/upload-sarif@v3`, `bandit`, `semgrep`, `pip-audit`, `pnpm audit` SARIF integration
- Web search: `actions/attest-build-provenance` permissions (`id-token: write`, `attestations: write`, `contents: read`)
- Web search: `orhun/git-cliff-action@v4` with `fetch-depth: 0` and `contents: write`
- Web search: Decky Loader `decky-plugin-database` submission requirements (`plugin.json`, `package.json`, `pnpm-lock.yaml` v9, `LICENSE`)

### Tertiary (LOW confidence)
- `cargo-license` / `cargo-about` integration in `release.yml` (verified pattern, exact `librespot` v0.8.0 invocation to be verified in CI)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — pure-stdlib Python + standard CI scanners
- Architecture: HIGH — directly anchored in existing `py_modules/core/` & `SettingsTab.tsx`
- Pitfalls: HIGH — directly observed in current `oauth_server.py`, `device.py`, `uninstall.sh`, `release.yml`

**Research date:** 2026-12-06
**Valid until:** 2027-01-05 (30 days for stable tooling; check GitHub Action SHA pins at implementation time)
