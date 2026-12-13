---
phase: "34"
slug: "security-privacy-decky-store-compliance-github-environment"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-06"
---

# Phase 34 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Local Network / Loopback -> OAuth Callback Server | `oauth_server.py` HTTP/HTTPS listener | Authorization code, OAuth `state`, PKCE verifier |
| Untrusted Cache Keys / Filenames -> Local Filesystem | `paths.py` guarding `proxy.py`, `lyrics.py`, `backup.py` | Cache file paths and user-supplied filenames |
| Plugin Process -> SteamOS Subprocesses | `device.py`, `system.py` spawning `pactl` / `openssh` / system tools | Process environment (`LD_LIBRARY_PATH` stripped, UID 1000) |
| Runtime Logs / Settings -> Diagnostics Zip | `logging.py` & `privacy.py` (`export_diagnostics_zip`, `factory_reset`) | Logs, anonymized settings, manifest (`0o600`) |
| GitHub PRs / Releases -> CI & End-User Steam Deck | `ci.yml`, `release.yml`, `install.sh`, `uninstall.sh` | Source code, release tarballs, `SHA256SUMS.txt`, SLSA provenance |
| Contributor / Agent -> GitHub Repository | `.github/` governance, `CODEOWNERS`, `github-workflow` skill | Issues, PRs, Dependabot updates, `gh` CLI commands |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-34-01 | Information Disclosure | `py_modules/integrations/spotify/oauth_server.py` | high | mitigate | Bind `127.0.0.1` by default (`mode='local'`); `0.0.0.0` only during explicit QR mode (`mode='qr'`) with 240s timeout | closed |
| T-34-02 | Tampering | `py_modules/core/paths.py`, `proxy.py`, `lyrics.py`, `backup.py` | high | mitigate | `resolve_safe_cache_path` resolves `cache_root` once, rejects symlinks (`is_symlink()`), and enforces `is_relative_to(cache_root)` | closed |
| T-34-03 | Elevation of Privilege | `py_modules/domains/audio/device.py`, `py_modules/integrations/steam/system.py` | high | mitigate | Subprocesses use `spawn_deck_subprocess_env()` (`LD_LIBRARY_PATH` stripped) | closed |
| T-34-04 | Repudiation | `py_modules/integrations/spotify/oauth_server.py` | medium | mitigate | Constant-time `secrets.compare_digest` on `state` and unconditional `_oauth_state` / verifier cleanup on stop/timeout | closed |
| T-34-05 | Information Disclosure | `py_modules/core/logging.py` | high | mitigate | `RedactingFilter` & `RedactingFormatter` scrub `Bearer`, tokens, secrets, and OAuth query params via `_SECRET_PATTERNS` | closed |
| T-34-06 | Tampering | `py_modules/core/privacy.py` | medium | mitigate | `factory_reset` stops librespot/tasks, closes storage, and wipes settings/cache/logs/tokens cleanly | closed |
| T-34-07 | Information Disclosure | `uninstall.sh` | medium | mitigate | Removes `$CACHE_DIR` on uninstall and supports `--purge` for full deletion of settings, tokens, certs, and logs | closed |
| T-34-08 | Information Disclosure | `py_modules/core/privacy.py` (`export_diagnostics_zip`) | high | mitigate | Strips `REDACTED_SETTING_KEYS`, runs `redact_text()`, writes bundle atomically with `0o600` permissions | closed |
| T-34-09 | Tampering | `install.sh` | high | mitigate | Downloads and verifies `Deckify.tar.gz` against `SHA256SUMS.txt` before stopping `plugin_loader` or extracting | closed |
| T-34-10 | Repudiation | `src/features/settings/PrivacyDiagnosticsCard.tsx` | medium | mitigate | Requires explicit `FactoryResetConfirmModal` confirmation before invoking `factory_reset` | closed |
| T-34-11 | Information Disclosure | `.gitleaks.toml`, `.husky/pre-commit` | high | mitigate | Scans staged changes with `gitleaks protect --staged` locally (when installed) and full repo in CI | closed |
| T-34-12 | Tampering | `.bandit.yaml`, `.semgrep.yml`, `scripts/generate_licenses.py` | medium | mitigate | Blocks `shell=True` / `dangerouslySetInnerHTML` via SAST rules and enforces license attribution checks | closed |
| T-34-13 | Tampering | `.github/workflows/ci.yml`, `.github/workflows/release.yml` | high | mitigate | Third-party GitHub Actions pinned to full commit SHAs; CI enforces `gitleaks`, `bandit`, `semgrep`, compliance, and license checks | closed |
| T-34-14 | Tampering | `.github/workflows/release.yml` | high | mitigate | Generates `SHA256SUMS.txt` and Sigstore SLSA provenance via `actions/attest-build-provenance` | closed |
| T-34-15 | Information Disclosure | `.github/ISSUE_TEMPLATE/config.yml`, `.github/CODEOWNERS`, `SECURITY.md` | medium | mitigate | `blank_issues_enabled: false` with `contact_links` routing security reports to private `SECURITY.md` advisory | closed |
| T-34-16 | Elevation of Privilege / Information Disclosure | `.agents/skills/github-workflow/SKILL.md` | medium | mitigate | Mandates `git remote -v` + `-R Siroopfles/Deckify` / fork-safe `gh` CLI patterns | closed |
| T-34-SC | Tampering | Supply chain (npm/pip/GitHub Actions) | high | mitigate | Zero new runtime packages added in Phase 34; CI `pnpm audit`/`pip-audit` HIGH/CRITICAL gates and weekly `dependabot.yml` updates | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

No accepted risks.

*Accepted risks do not resurface in future audit runs.*

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-06 | 17 | 17 | 0 | gsd-secure-phase (L1 verification) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-06
