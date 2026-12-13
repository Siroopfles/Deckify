# Phase 34: Security, Privacy, Decky Store Compliance & GitHub Environment - Context

**Gathered:** 2026-12-06
**Status:** Ready for planning

<domain>
## Phase Boundary

Harden OAuth/PKCE, least-privilege execution, SAST/secret scanning, privacy controls (Factory Reset, `uninstall.sh` cleanup, log redaction, anonymized Diagnostics Zip), Decky Plugin Store compliance, third-party license attribution, and full GitHub open-source automation (`SEC-01`, `SEC-02`, `PRIV-01`, `REL-01`, `ENG-03`, `GH-01`, `GH-02`, `GH-03`, `GH-04`).

</domain>

<decisions>
## Implementation Decisions

### OAuth, `_root` & Network Security (`SEC-01`)
- **D-01:** `py_modules/integrations/spotify/oauth_server.py` binds to `127.0.0.1` by default for local browser OAuth flows, and binds to `0.0.0.0` (`OAUTH_SERVER_PORT = 39281`) **only** during an active mobile QR-code login session, with automatic server shutdown after a strict 3–5 minute timeout and strict PKCE/`state` validation.
- **D-02:** Retain `flags: ["_root"]` in `plugin.json` (required for read-only `/dev/hidraw*` / `/dev/input/event*` in-game controller chords), and audit `py_modules/core/process.py` plus all subprocess callers so every non-root child process (`librespot`, `pactl`, `pipewire`, `pw-cli`, `mpris` worker) strictly drops privileges to `deck` (`UID 1000`), uses `shell=False` argv lists, and strips `LD_LIBRARY_PATH`.
- **D-03:** Path-traversal guardrails in `~/.cache/deckify/images/` (and backup/diagnostics paths) resolve `cache_root` once on initialization (preserving user setups where `~/.cache/deckify` is symlinked to an SD card), and strictly reject any symlinks or paths escaping `cache_root` inside the cache directory via `resolve().is_relative_to(cache_root)`.

### Privacy, Factory Reset, Logging & Diagnostics (`PRIV-01`, `REL-01`)
- **D-04:** 1-click **"Factory Reset / Clear All Local Data"** in `SettingsTab` clears `tokens.json`, `settings.json`, `deckify.db` (stats, offsets, cache indices), `~/.cache/deckify/` (images and `.lrc` files), and runtime state after an explicit confirmation modal, with an option to either preserve or also wipe `backups/`. — **Reversibility:** `one-way` — destructive user-initiated wipe of local state and credentials.
- **D-05:** `uninstall.sh` removes the plugin directory and caches by default while preserving user data (`settings.json`, `tokens.json`, `deckify.db`) for safe reinstalls/upgrades; passing `--purge` (or confirming an interactive purge prompt) performs a full wipe of all user data.
- **D-06:** 1-click anonymized **Diagnostics Zip** exports to `/home/deck/Downloads/deckify-diagnostics-<timestamp>.zip` with `0o600` file permissions, containing redacted logs, sanitized `settings.json` (all tokens/secrets stripped), `FeatureRegistry` & `PlaybackStateMachine` state, and SteamOS/Decky/PipeWire environment info, displaying the exact export path and a manifest list of included files in `SettingsTab`.
- **D-07:** Structured rotating logs (`RotatingFileHandler`, e.g., 5 MB × 3 files) emit human-readable structured text lines with `[correlation_id]`, timestamp, level, and module name, guarded by a central `RedactingFilter` that strips tokens (`access_token`, `refresh_token`, `Authorization: Bearer ...`, `code_verifier`, `spotify_client_id`) before disk write, enforced by automated CI log-redaction tests (`PRIV-01`).

### SAST, Pre-Commit & CI Gate Strictness (`SEC-02`, `GH-03`)
- **D-08:** `.husky/pre-commit` runs `gitleaks` and `bandit` on staged files when those binaries are installed locally (printing a clear warning if absent so contributor setups without them are not broken), while GitHub Actions CI enforces all security gates unconditionally.
- **D-09:** `.github/workflows/ci.yml` fails PRs on **all** `gitleaks` secret findings and on `HIGH`/`CRITICAL` findings from `bandit`, `semgrep`, `pnpm audit`, and `pip-audit`; `MEDIUM`/`LOW` findings are reported as SARIF warnings in the GitHub Security tab.

### Decky Store Compliance, Release & GitHub Governance (`REL-01`, `ENG-03`, `GH-01`, `GH-02`, `GH-04`)
- **D-10:** `.github/workflows/release.yml` generates `CHANGELOG.md` via `git-cliff` (and commits `CHANGELOG.md` back to the repository), produces `SHA256SUMS.txt` covering both the Decky-compatible release ZIP and `bin/librespot`, attaches SLSA build provenance via `actions/attest-build-provenance`, and bundles `THIRD_PARTY_LICENSES` / `NOTICE`. — **Reversibility:** `costly` — requires a release-bot/App bypass rule in GitHub branch protection and pinned GitHub Action commit SHAs.
- **D-11:** `install.sh` is fully idempotent across upgrades (preserving existing `settings.json`, `tokens.json`, and `deckify.db`), verifies downloaded release archives against `SHA256SUMS.txt`, and cleanly restarts `plugin_loader`.
- **D-12:** Automated license generation and drift-check (`THIRD_PARTY_LICENSES` / `NOTICE` for npm dependencies and `librespot` Rust crates in release builds) runs in CI (`ENG-03`).
- **D-13:** GitHub community health & governance files (`CONTRIBUTING.md`, `SECURITY.md` with private vulnerability reporting, Contributor Covenant `CODE_OF_CONDUCT.md`, `SUPPORT.md`, and `.github/CODEOWNERS` naming `@Siroopfles`) are published alongside YAML Issue Forms (`.github/ISSUE_TEMPLATE/` with Hardware `Steam Deck LCD/OLED` vs `Steam Machine`, SteamOS version, Decky Loader version, Engine, Diagnostics Zip hint, and `config.yml` redirecting security reports to `SECURITY.md`), `.github/PULL_REQUEST_TEMPLATE.md` (with 8 Hard Platform Invariants & Zero-Feature-Loss checklist), weekly `.github/dependabot.yml` (`npm`, `pip`, `github-actions`), and documented GitHub branch protection rulesets (with release-bot bypass for `CHANGELOG.md` commits).

### Agent's Discretion
- Exact `bandit`/`semgrep` rule exclusions or inline `# nosec` / `# nosemgrep` annotations (with rationale comments) for intentional SteamOS patterns such as `core/process.py` or `cdp_bridge.py`.
- Exact correlation ID generation format (e.g., short 8-char hex UUID per RPC/task) and exact `RotatingFileHandler` backup count/byte threshold within reasonable bounds.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Requirements
- `.planning/ROADMAP.md` — Phase 34 goal, requirements (`SEC-01`, `SEC-02`, `PRIV-01`, `REL-01`, `ENG-03`, `GH-01`–`GH-04`), and success criteria
- `.planning/REQUIREMENTS.md` — Full `v0.2-beta` requirements and pure-stdlib Python constraint
- `.planning/codebase/CONCERNS.md` — Recorded security risks (`0.0.0.0` OAuth bind, token permissions, missing CI gates)
- `.planning/codebase/ARCHITECTURE.md` — System layers, 8 Hard Platform Invariants, and logging/error patterns

### Existing Implementation & Workflows
- `plugin.json` & `package.json` — Decky plugin manifest (`_root` flag) and version metadata
- `py_modules/integrations/spotify/oauth_server.py` — Current OAuth callback server (`0.0.0.0:39281`)
- `py_modules/core/process.py` & `py_modules/core/storage.py` — Subprocess execution and SQLite WAL / atomic JSON storage
- `install.sh` & `uninstall.sh` — Existing installer and uninstaller scripts
- `.husky/pre-commit`, `.github/workflows/ci.yml`, `.github/workflows/release.yml` — Existing pre-commit and GitHub Actions workflows

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/core/storage.py`: Unified `StorageService` (`deckify.db` + atomic JSON for `settings.json` and `tokens.json` with `0o600` permissions) — direct anchor for Factory Reset and data inventory.
- `py_modules/core/config.py`: `OAUTH_SERVER_PORT = 39281` and settings sanitization helpers.
- `py_modules/features/backup.py`: Existing secret-redacted backup logic — pattern reference for Diagnostics Zip sanitization.
- `.github/workflows/ci.yml` & `.github/workflows/release.yml`: Existing CI and `librespot` v0.8.0 build workflows ready to be upgraded with SAST, audits, `git-cliff`, `SHA256SUMS.txt`, and SLSA provenance.

### Established Patterns
- Pure-stdlib Python (zero compiled C-extensions in runtime plugin code; SAST/audit tools run as dev/CI tooling).
- `os.environ.pop("LD_LIBRARY_PATH", None)` before spawning subprocesses; `deck` (`UID 1000`) privilege drop for audio/D-Bus workers.
- `.husky/pre-commit` conditional staged-file checks (`HAS_CONTRACTS`, `HAS_FRONTEND`, `HAS_PYTHON`).

### Integration Points
- `src/components/tabs/SettingsTab.tsx` — UI entry points for 1-click **"Factory Reset"** (with confirmation modal) and 1-click **"Export Diagnostics Zip"** (with file manifest display).
- `main.py` / `py_modules/core/settings_rpc.py` — RPC endpoints for factory reset, diagnostics bundle creation, and rotating log setup.

</code_context>

<specifics>
## Specific Ideas

- Allow `~/.cache/deckify` root directory itself to be a symlink (common when Steam Deck users move caches to an SD card), while strictly blocking symlinks and path traversal inside the cache directory.
- `release.yml` should commit `CHANGELOG.md` back to the repository, paired with a documented branch protection ruleset allowing the release-bot/App bypass.

</specifics>

<deferred>
## Deferred Ideas

### Reviewed Todos (not folded)
- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — General Steam client update compatibility investigation; outside Phase 34 security/compliance/GitHub scope.
- `Monolith decomposition and dead-code inventory` — Already resolved in Phase 31.

</deferred>

---

*Phase: 34-security-privacy-decky-store-compliance-github-environment*
*Context gathered: 2026-12-06*
