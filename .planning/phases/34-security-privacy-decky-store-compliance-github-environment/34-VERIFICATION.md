---
phase: 34-security-privacy-decky-store-compliance-github-environment
verified: 2026-12-06T14:20:00Z
status: human_needed
score: 14/14 must-haves verified
covered_files:
  - .agents/skills/github-workflow/SKILL.md
  - .bandit.yaml
  - .github/CODEOWNERS
  - .github/ISSUE_TEMPLATE/bug_report.yml
  - .github/ISSUE_TEMPLATE/config.yml
  - .github/ISSUE_TEMPLATE/feature_request.yml
  - .github/PULL_REQUEST_TEMPLATE.md
  - .github/dependabot.yml
  - .github/workflows/ci.yml
  - .github/workflows/release.yml
  - .gitleaks.toml
  - .husky/pre-commit
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-01-PLAN.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-01-SUMMARY.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-02-PLAN.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-02-SUMMARY.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-03-PLAN.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-03-SUMMARY.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-04-PLAN.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-04-SUMMARY.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-05-PLAN.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-05-SUMMARY.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-06-PLAN.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-06-SUMMARY.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-07-PLAN.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-07-SUMMARY.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-08-PLAN.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-08-SUMMARY.md
  - .semgrep.yml
  - CODE_OF_CONDUCT.md
  - CONTRIBUTING.md
  - GEMINI.md
  - NOTICE
  - SECURITY.md
  - SUPPORT.md
  - THIRD_PARTY_LICENSES
  - cliff.toml
  - docs/branch-protection.md
  - install.sh
  - main.py
  - py_modules/core/logging.py
  - py_modules/core/paths.py
  - py_modules/core/privacy.py
  - py_modules/domains/audio/device.py
  - py_modules/integrations/spotify/oauth_server.py
  - scripts/check_decky_compliance.py
  - scripts/generate_licenses.py
  - src/app/qam/QuickAccessMenu.tsx
  - src/core/rpcClient.ts
  - src/features/settings/PrivacyDiagnosticsCard.tsx
  - src/features/settings/SettingsTab.tsx
  - uninstall.sh
covered_digest: "v4:sha256:579a728383c6b88065a3282bda16e77f8f065bc0d3762764e2f538f814f43d02"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Deploy Deckify to the live Steam Machine (`scripts/steam-machine-test.ps1 -Build`), open SettingsTab in GamepadUI, export Diagnostics Zip, and verify `/home/deck/Downloads/deckify-diagnostics-*.zip` has `0600` permissions and zero unredacted secrets (plus verify Factory Reset modal confirmation flow)."
    expected: "Diagnostics Zip is created in `/home/deck/Downloads/` with `0600` permissions, exact path + manifest list displayed in `SettingsTab`, and all tokens/secrets redacted; Factory Reset requires modal confirmation."
    why_human: "Requires live SteamOS GamepadUI + `plugin_loader` runtime on the Steam Machine."
  - test: "Open a PR targeting `Siroopfles/Deckify` (`main`) and push a release tag `v*` to `origin` (`Siroopfles/Deckify`)."
    expected: "`.github/workflows/ci.yml` passes `gitleaks`, `bandit`, `semgrep`, `pip-audit`, `pnpm audit`, `check_decky_compliance.py --check`, and `generate_licenses.py --check`; `.github/workflows/release.yml` generates `CHANGELOG.md` via `git-cliff` (`[skip ci]`), `SHA256SUMS.txt`, bundled `THIRD_PARTY_LICENSES`/`NOTICE`, and SLSA provenance attestation."
    why_human: "Requires live GitHub Actions runners and `Siroopfles/Deckify` repository ruleset/permissions."
---

# Phase 34: Security, Privacy, Decky Store Compliance & GitHub Environment Verification Report

**Phase Goal:** Harden OAuth/PKCE, least-privilege execution, SAST/secret scanning, privacy controls, Decky Store packaging, license attribution, and full GitHub open-source automation (plus AI GitHub Workflow skill for fork `Siroopfles/Deckify`).
**Verified:** 2026-12-06T14:20:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | `resolve_safe_cache_path` allows a symlinked `cache_root` (SD card) while rejecting inner symlinks and path traversal (`SEC-01`) | ✓ VERIFIED | `py_modules/core/paths.py` (33 lines) imported and used in `proxy.py`, `client.py` (lyrics cache), and `backup.py`; 11/11 tests pass in `tests/unit/test_paths_guard.py`. |
| 2 | `start_oauth(mode='local')` binds `127.0.0.1`; `QuickAccessMenu.tsx` `handleStartLogin` invokes `backendStartOAuth('qr')` -> `rpcClient.ts` -> `main.py` -> `oauth_server.py` (`0.0.0.0`, 240s timer, clears `_oauth_state`/`_pkce_verifier`) (`SEC-01`) | ✓ VERIFIED | `oauth_server.py` lines 30-52, 144-157, 294-295; `QuickAccessMenu.tsx:716`; `rpcClient.ts:131-132`; `main.py:988`; `device.py:49-59,84` (`spawn_deck_subprocess_env()` + `# nosec B603`); 7/7 tests pass in `tests/unit/test_security_hardening.py`. |
| 3 | `RedactingFilter` scrubs tokens/secrets even via `%`-formatting args; `RotatingFileHandler` rotates at 5 MB x 3 with `[correlation_id]` (`PRIV-01`) | ✓ VERIFIED | `py_modules/core/logging.py` (111 lines) wired in `main.py:51,283`; 4/4 tests pass in `tests/unit/test_logging_redaction.py`. |
| 4 | `factory_reset(plugin, preserve_backups)` stops engine/polling, closes `StorageService`, wipes `tokens.json`, `settings.json`, `deckify.db*`, `~/.cache/deckify/`, and optionally `backups/` (`PRIV-01`) | ✓ VERIFIED | `py_modules/core/privacy.py` (414 lines) wired via `main.py:886`; 4/4 tests pass in `tests/unit/test_privacy_reset.py`. |
| 5 | `uninstall.sh` removes plugin + `~/.cache/deckify` by default (preserving user data), and `--purge` (or TTY-gated `[ -t 0 ]` prompt) wipes all (`PRIV-01`) | ✓ VERIFIED | `uninstall.sh` lines 7-58; 8/8 tests pass in `tests/test_uninstall.py`. |
| 6 | `export_diagnostics_zip` creates `0o600` anonymized zip with redacted logs, sanitized `settings.json`, `FeatureRegistry` & `PlaybackStateMachine` state, and manifest (`REL-01`) | ✓ VERIFIED | `py_modules/core/privacy.py` wired via `main.py:888`; 2/2 tests pass in `tests/unit/test_diagnostics_zip.py`. |
| 7 | `SettingsTab` renders `PrivacyDiagnosticsCard` with 1-click Factory Reset (confirmation modal + `preserveBackups`) and 1-click Export Diagnostics Zip (`PrivacyDiagnosticsCard.tsx` + `SettingsTab.tsx`) (`PRIV-01`, `REL-01`) | ✓ VERIFIED | `SettingsTab.tsx:30,2840` renders `PrivacyDiagnosticsCard`; `PrivacyDiagnosticsCard.tsx:10,15` invokes `factory_reset` and `export_diagnostics_zip`; `tsc --noEmit` & `pnpm run build` exit 0. |
| 8 | `install.sh` verifies `SHA256SUMS.txt` before extraction and preserves user data; `scripts/check_decky_compliance.py --check` validates Decky Store compliance (`REL-01`) | ✓ VERIFIED | `install.sh:32-45` (`REPO="Siroopfles/Deckify"`); `py scripts/check_decky_compliance.py --check` exits 0; 5/5 tests pass in `tests/unit/test_decky_compliance.py`. |
| 9 | `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml`, and `.husky/pre-commit` graceful fallback (`gitleaks`/`bandit` when installed) are valid (`SEC-02`) | ✓ VERIFIED | All 4 files present; 4/4 tests pass in `tests/unit/test_sast_configs.py`. |
| 10 | `scripts/generate_licenses.py` generates `THIRD_PARTY_LICENSES` & `NOTICE` and `--check` detects drift (`ENG-03`) | ✓ VERIFIED | `py scripts/generate_licenses.py --check` exits 0; 6/6 tests pass in `tests/unit/test_license_check.py`. |
| 11 | GitHub community health files (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`), YAML Issue Forms, PR template, and `dependabot.yml` target `Siroopfles/Deckify` (`GH-01`, `GH-02`, `GH-03`) | ✓ VERIFIED | All 10 files present; fork links verified to `Siroopfles/Deckify` (no stray `adv-inn/Deckify` target links). |
| 12 | `.github/workflows/ci.yml` & `release.yml` (`git-cliff`, `cliff.toml`, `SHA256SUMS.txt`, SLSA provenance, `docs/branch-protection.md`) use SHA-pinned actions and `[skip ci]` (`GH-03`, `GH-04`) | ✓ VERIFIED | `ci.yml` (194 lines), `release.yml` (183 lines), `cliff.toml` (50 lines), `docs/branch-protection.md` (42 lines); 6/6 tests pass in `tests/unit/test_github_env.py`. |
| 13 | `.agents/skills/github-workflow/SKILL.md` documents fork-first safety (`Siroopfles/Deckify`, forbidding unrequested pushes/PRs to `adv-inn/Deckify`) and end-to-end GitHub workflow (`GH-01`..`GH-04`) | ✓ VERIFIED | `SKILL.md` (76 lines) registered in `GEMINI.md`; 4/4 tests pass in `tests/unit/test_github_skill.py`. |
| 14 | All Phase 34 unit suites, frontend tests, contract check, typecheck, ESLint, and Rollup build pass | ✓ VERIFIED | 61/61 Phase 34 Python tests pass; 507/507 Vitest tests pass; `codegen.py --check` exits 0; `tsc --noEmit` exits 0; `eslint src/` 0 errors; `pnpm run build` exits 0. |

**Score:** 14/14 must-haves verified (automated checks green; 2 live-environment manual verifications remain)

### Required Artifacts

All 33 Phase 34 deliverables (`py_modules/core/paths.py`, `py_modules/core/logging.py`, `py_modules/core/privacy.py`, `py_modules/integrations/spotify/oauth_server.py`, `py_modules/domains/audio/device.py`, `src/features/settings/PrivacyDiagnosticsCard.tsx`, `src/features/settings/SettingsTab.tsx`, `install.sh`, `uninstall.sh`, `scripts/check_decky_compliance.py`, `scripts/generate_licenses.py`, `THIRD_PARTY_LICENSES`, `NOTICE`, `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml`, `.husky/pre-commit`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`, `.github/ISSUE_TEMPLATE/{bug_report,feature_request,config}.yml`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/dependabot.yml`, `.github/workflows/{ci,release}.yml`, `cliff.toml`, `docs/branch-protection.md`, `.agents/skills/github-workflow/SKILL.md`, `GEMINI.md`) exist, are substantive, and are wired.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Phase 34 Python unit suite (11 files) | `py -m unittest tests/unit/test_paths_guard.py tests/unit/test_logging_redaction.py tests/unit/test_privacy_reset.py tests/unit/test_diagnostics_zip.py tests/unit/test_decky_compliance.py tests/unit/test_sast_configs.py tests/unit/test_license_check.py tests/unit/test_github_env.py tests/unit/test_security_hardening.py tests/unit/test_github_skill.py tests/test_uninstall.py -v` | 61 tests OK (2.785s) | ✓ PASS |
| Decky Store compliance check | `py scripts/check_decky_compliance.py --check` | Exit 0 (`Decky Store compliance check passed.`) | ✓ PASS |
| License attribution drift check | `py scripts/generate_licenses.py --check` | Exit 0 (`OK: THIRD_PARTY_LICENSES and NOTICE are up to date.`) | ✓ PASS |
| Contract codegen check | `py scripts/codegen.py --check` | Exit 0 (`Contract check passed (0 drifted files).`) | ✓ PASS |
| Frontend Vitest suite | `pnpm test` | 40 files, 507 tests passed (4.38s) | ✓ PASS |
| TypeScript & ESLint | `pnpm run typecheck; pnpm run lint` | `tsc` exit 0; `eslint` exit 0 (0 errors) | ✓ PASS |
| Production Rollup bundle | `pnpm run build` | Exit 0 (`created dist in 12.2s`) | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan(s) | Status | Evidence |
|-------------|----------------|--------|----------|
| SEC-01 | 34-01, 34-07 | ✓ SATISFIED | `paths.py`, `oauth_server.py`, `device.py`, `test_paths_guard.py`, `test_security_hardening.py` |
| SEC-02 | 34-04, 34-06 | ✓ SATISFIED | `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml`, `.husky/pre-commit`, `ci.yml`, `test_sast_configs.py` |
| PRIV-01 | 34-02, 34-03 | ✓ SATISFIED | `logging.py`, `privacy.py`, `uninstall.sh`, `PrivacyDiagnosticsCard.tsx`, `test_logging_redaction.py`, `test_privacy_reset.py`, `test_uninstall.py` |
| REL-01 | 34-03, 34-06 | ✓ SATISFIED | `export_diagnostics_zip`, `install.sh`, `check_decky_compliance.py`, `test_diagnostics_zip.py`, `test_decky_compliance.py` |
| ENG-03 | 34-04, 34-06 | ✓ SATISFIED | `generate_licenses.py`, `THIRD_PARTY_LICENSES`, `NOTICE`, `test_license_check.py`, `ci.yml` |
| GH-01 | 34-05, 34-08 | ✓ SATISFIED | `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`, `SKILL.md` |
| GH-02 | 34-05, 34-08 | ✓ SATISFIED | `.github/ISSUE_TEMPLATE/{bug_report,feature_request,config}.yml`, `.github/PULL_REQUEST_TEMPLATE.md` |
| GH-03 | 34-05, 34-06, 34-08 | ✓ SATISFIED | `.github/dependabot.yml`, `.github/workflows/ci.yml`, `test_github_env.py` |
| GH-04 | 34-06, 34-08 | ✓ SATISFIED | `.github/workflows/release.yml`, `cliff.toml`, `docs/branch-protection.md`, `test_github_env.py` |

### Anti-Patterns Found

Zero `TBD`, `FIXME`, or `XXX` debt markers found in Phase 34 modified files. Zero ESLint errors (`0 errors`).

### Human Verification Required

1. **Live Steam Machine Factory Reset & Diagnostics Zip Export**
   - **Test:** Deploy Deckify to the Steam Machine (`scripts/steam-machine-test.ps1 -Build`), open `SettingsTab` in GamepadUI, click Export Diagnostics Zip, and inspect `/home/deck/Downloads/deckify-diagnostics-*.zip` (permissions `0600`, zero unredacted secrets); verify Factory Reset confirmation modal.
   - **Expected:** Diagnostics Zip exported with `0600` permissions, exact path + manifest list displayed, and no leaked tokens.
   - **Why human:** Requires live SteamOS GamepadUI + `plugin_loader` runtime.

2. **Live GitHub Actions CI & Release Workflows**
   - **Test:** Open a PR targeting `Siroopfles/Deckify` (`main`) and push a `v*` tag to `origin` (`Siroopfles/Deckify`).
   - **Expected:** `ci.yml` passes all SAST/audit/compliance/license gates; `release.yml` produces `CHANGELOG.md` (`[skip ci]`), `SHA256SUMS.txt`, bundled licenses, and SLSA provenance attestation.
   - **Why human:** Requires live GitHub Actions runners and `Siroopfles/Deckify` repository ruleset/permissions.

---

_Verified: 2026-12-06T14:20:00Z_
_Verifier: the agent (gsd-verifier)_
