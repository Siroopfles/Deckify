---
phase: "34"
slug: "security-privacy-decky-store-compliance-github-environment"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-06"
---

# Phase 34 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest `5.1.0` (frontend) + Python `unittest` stdlib (backend) |
| **Config file** | `package.json` (Vitest) / `tests/` (Python unittest) |
| **Quick run command** | `py -m unittest tests/unit/test_security_hardening.py -v` |
| **Full suite command** | `pnpm test; py -m unittest discover -s tests -p "test_*.py"` |
| **Estimated runtime** | ~97 seconds (Vitest ~4s, Python unittest ~93s) |

---

## Sampling Rate

- **After every task commit:** Targeted unit test for modified module + `pnpm run typecheck` / `pnpm run lint`
- **After every plan wave:** Full `pnpm test` + `py -m unittest discover -s tests -p "test_*.py"`
- **Before `/gsd-verify-work`:** Full suite green + `py scripts/codegen.py --check` + `pnpm run build`
- **Max feedback latency:** 100 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 34-01-01 | 01 | 1 | SEC-01 | T-34-01 | OAuth `127.0.0.1` default, `0.0.0.0` QR-only + timeout, `0o600` tokens, `resolve().is_relative_to` cache guard, `process.py` UID 1000 & `LD_LIBRARY_PATH` strip | unit | `py -m unittest tests/unit/test_security_hardening.py -v` | ❌ W0 | ⬜ pending |
| 34-02-01 | 02 | 1 | PRIV-01 | T-34-02 | `RedactingFilter` scrubs all token/secret patterns; `RotatingFileHandler` rotates; `factory_reset` clears state; `uninstall.sh` wipes cache & `--purge` wipes all | unit | `py -m unittest tests/unit/test_logging_redaction.py tests/unit/test_privacy_reset.py tests/test_uninstall.py -v` | Partial (`test_uninstall.py` ✅) | ⬜ pending |
| 34-03-01 | 03 | 2 | REL-01 | T-34-03 | Diagnostics Zip `0o600` + redacted contents + manifest; `SettingsTab` UI buttons/modals; Decky Store compliance check | unit | `py -m unittest tests/unit/test_diagnostics_zip.py tests/unit/test_decky_compliance.py -v; pnpm test` | ❌ W0 | ⬜ pending |
| 34-04-01 | 04 | 2 | SEC-02, ENG-03 | T-34-04 | `.husky/pre-commit` graceful fallback + `bandit`/`semgrep`/`gitleaks` config validity; `THIRD_PARTY_LICENSES` / `NOTICE` generation & drift-check | unit | `py -m unittest tests/unit/test_sast_configs.py tests/unit/test_license_check.py -v` | ❌ W0 | ⬜ pending |
| 34-05-01 | 05 | 3 | GH-01..04 | — | Community health files, YAML Issue Forms, PR template, `dependabot.yml`, `ci.yml`, `release.yml` YAML/schema validation | unit | `py -m unittest tests/unit/test_github_env.py -v` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_security_hardening.py` — stubs/tests for SEC-01 (OAuth bind modes/timeout, cache path-traversal, `process.py` / `device.py` env)
- [ ] `tests/unit/test_logging_redaction.py` — stubs/tests for PRIV-01 (`RedactingFilter`, correlation IDs, `RotatingFileHandler`)
- [ ] `tests/unit/test_privacy_reset.py` — stubs/tests for PRIV-01 (`factory_reset` RPC with `preserve_backups` true/false)
- [ ] `tests/unit/test_diagnostics_zip.py` — stubs/tests for REL-01 (`export_diagnostics_zip` `0o600`, redaction, manifest)
- [ ] `tests/unit/test_decky_compliance.py`, `tests/unit/test_sast_configs.py`, `tests/unit/test_license_check.py`, `tests/unit/test_github_env.py` — covers REL-01, SEC-02, ENG-03, GH-01..04
- [ ] Update `tests/test_uninstall.py` for default cache removal & `--purge` cache coverage

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live Steam Machine Factory Reset & Diagnostics Zip export in GamepadUI | PRIV-01, REL-01 | Requires live SteamOS GamepadUI + `plugin_loader` | Deploy via `scripts/steam-machine-test.ps1 -Build`, trigger Diagnostics Zip export in `SettingsTab`, verify `/home/deck/Downloads/deckify-diagnostics-*.zip` has `0600` perms and no secrets |
| GitHub Actions CI & Release workflows (`gitleaks`, `bandit`, `semgrep`, `git-cliff`, SLSA provenance) | SEC-02, GH-03, GH-04 | Requires live GitHub Actions runner & repository permissions | Push PR to trigger `ci.yml`; tag release to verify `release.yml` produces `SHA256SUMS.txt` and SLSA attestation |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 100s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
