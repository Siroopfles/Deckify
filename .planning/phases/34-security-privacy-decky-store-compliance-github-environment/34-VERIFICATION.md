---
phase: 34-security-privacy-decky-store-compliance-github-environment
verified: 2026-12-06T15:12:00Z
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
covered_digest: "v4:sha256:1b094d97b2fb2a1a9818f1720a95c41084b0da2084f882431e7f5c67120209f2"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 14/14
  gaps_closed: []
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Deploy Deckify naar de live Steam Machine (`scripts/steam-machine-test.ps1 -Build`), open `SettingsTab` in GamepadUI, exporteer Diagnostics Zip en controleer of `/home/deck/Downloads/deckify-diagnostics-*.zip` `0600`-rechten heeft en geen ongeredigeerde secrets bevat (plus controleer de bevestigingsmodal van Factory Reset)."
    expected: "Diagnostics Zip wordt aangemaakt in `/home/deck/Downloads/` met `0600`-rechten, het exacte pad + manifestlijst worden getoond in `SettingsTab` en alle tokens/secrets zijn geredigeerd; Factory Reset vereist bevestiging via modal."
    why_human: "Vereist een live SteamOS GamepadUI + `plugin_loader` runtime op de Steam Machine."
  - test: "Open een PR richting `Siroopfles/Deckify` (`main`) en push een release-tag `v*` naar `origin` (`Siroopfles/Deckify`)."
    expected: "`.github/workflows/ci.yml` slaagt voor `gitleaks`, `bandit`, `semgrep`, `pip-audit`, `pnpm audit`, `check_decky_compliance.py --check` en `generate_licenses.py --check`; `.github/workflows/release.yml` genereert `CHANGELOG.md` via `git-cliff` (`[skip ci]`), `SHA256SUMS.txt`, gebundelde `THIRD_PARTY_LICENSES`/`NOTICE` en SLSA provenance-attestatie."
    why_human: "Vereist live GitHub Actions runners en `Siroopfles/Deckify` repository-rulesets/rechten."
---

# Fase 34: Security, Privacy, Decky Store Compliance & GitHub Environment — Verificatierapport

**Fasedoel:** OAuth/PKCE, least-privilege uitvoering, SAST/secret scanning, privacycontroles, Decky Store-packaging, licentieattributie en volledige GitHub open-source automatisering verharden.
**Geverifieerd:** 2026-12-06T15:12:00Z
**Status:** human_needed
**Herverificatie:** Ja — na PR #5 review-fixes (`1fbe537a`, `9311b546`) die `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `main.py`, `py_modules/core/logging.py` en `py_modules/core/privacy.py` hebben bijgewerkt.

## Doelrealisatie

### Observeerbare waarheden

| # | Waarheid | Status | Bewijs |
|---|----------|--------|--------|
| 1 | `resolve_safe_cache_path` staat een gesymlinkte `cache_root` (SD-kaart) toe maar weigert binnenste symlinks en path traversal (`SEC-01`) | ✓ VERIFIED | `py_modules/core/paths.py` geïmporteerd en gebruikt in `proxy.py`, `lyrics.py` en `backup.py`; tests in `tests/unit/test_paths_guard.py` slagen. |
| 2 | `start_oauth(mode='local')` bindt aan `127.0.0.1`; `QuickAccessMenu.tsx` `handleStartLogin` roept `backendStartOAuth('qr')` -> `rpcClient.ts` -> `main.py:988` -> `oauth_server.py` (`0.0.0.0`, 240s timer, wist `_oauth_state`/`_pkce_verifier`) aan (`SEC-01`) | ✓ VERIFIED | `oauth_server.py`, `QuickAccessMenu.tsx`, `rpcClient.ts`, `main.py:988`, `device.py` (`spawn_deck_subprocess_env()` + `# nosec B603`); tests in `tests/unit/test_security_hardening.py` slagen. |
| 3 | `RedactingFilter`, `RedactingFormatter` en `SecureRotatingFileHandler` (`0o600`, 5 MB x 3, `[correlation_id]`) scrubben tokens/secrets ook in `%`-formatteerargumenten en tracebacks (`PRIV-01`) | ✓ VERIFIED | `py_modules/core/logging.py` bedraad in `main.py:51,283`; tests in `tests/unit/test_logging_redaction.py` slagen. |
| 4 | `factory_reset(plugin, preserve_backups)` stopt engine/polling, sluit `StorageService`, verwijdert `tokens.json`, `settings.json`, `deckify.db*`, `~/.cache/deckify/` en optioneel `backups/` (`PRIV-01`) | ✓ VERIFIED | `py_modules/core/privacy.py` bedraad via `main.py:886`; tests in `tests/unit/test_privacy_reset.py` slagen (zie waarschuwing onder Anti-Patterns over regel 241). |
| 5 | `uninstall.sh` verwijdert plugin + `~/.cache/deckify` standaard (met behoud van gebruikersdata) en `--purge` (of TTY-gated `[ -t 0 ]` prompt) wist alles (`PRIV-01`) | ✓ VERIFIED | `uninstall.sh`; tests in `tests/test_uninstall.py` slagen. |
| 6 | `export_diagnostics_zip` maakt een `0o600` geanonimiseerde zip met geredigeerde logs, geschoonde `settings.json`, `FeatureRegistry` & `PlaybackStateMachine` status, UID 1000 `pactl`-uitvoer en manifest (`REL-01`) | ✓ VERIFIED | `py_modules/core/privacy.py` bedraad via `main.py:888`; tests in `tests/unit/test_diagnostics_zip.py` slagen. |
| 7 | `SettingsTab` rendert `PrivacyDiagnosticsCard` met 1-klik Factory Reset (bevestigingsmodal + `preserveBackups`) en 1-klik Export Diagnostics Zip (`PRIV-01`, `REL-01`) | ✓ VERIFIED | `SettingsTab.tsx` rendert `PrivacyDiagnosticsCard`; `PrivacyDiagnosticsCard.tsx` roept `factory_reset` en `export_diagnostics_zip` aan; `tsc --noEmit` en `pnpm run build` exit 0. |
| 8 | `install.sh` verifieert `SHA256SUMS.txt` vóór uitpakken en behoudt gebruikersdata; `scripts/check_decky_compliance.py --check` valideert Decky Store-compliance (`REL-01`) | ✓ VERIFIED | `install.sh` (`REPO="Siroopfles/Deckify"`); `py scripts/check_decky_compliance.py --check` exit 0; `tests/unit/test_decky_compliance.py` slaagt. |
| 9 | `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml` en `.husky/pre-commit` graceful fallback (`gitleaks`/`bandit` indien geïnstalleerd) zijn geldig (`SEC-02`) | ✓ VERIFIED | Alle 4 bestanden aanwezig; `.semgrep.yml` bevat 2 custom regels; `tests/unit/test_sast_configs.py` slaagt. |
| 10 | `scripts/generate_licenses.py` genereert `THIRD_PARTY_LICENSES` & `NOTICE` en `--check` detecteert drift (`ENG-03`) | ✓ VERIFIED | `py scripts/generate_licenses.py --check` exit 0; `tests/unit/test_license_check.py` slaagt. |
| 11 | GitHub community health-bestanden (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`), YAML Issue Forms, PR-template en `dependabot.yml` richten zich op `Siroopfles/Deckify` (`GH-01`, `GH-02`, `GH-03`) | ✓ VERIFIED | Alle 10 bestanden aanwezig en geverifieerd via `tests/unit/test_github_env.py`. |
| 12 | `.github/workflows/ci.yml` & `release.yml` (`git-cliff`, `cliff.toml`, `SHA256SUMS.txt`, SLSA provenance, `docs/branch-protection.md`) gebruiken SHA-gepinde actions, `continue-on-error: true` op SARIF-upload en `[skip ci]` (`GH-03`, `GH-04`) | ✓ VERIFIED | `ci.yml`, `release.yml`, `cliff.toml`, `docs/branch-protection.md`; `tests/unit/test_github_env.py` slaagt. |
| 13 | `.agents/skills/github-workflow/SKILL.md` documenteert fork-first veiligheid (`Siroopfles/Deckify`, verbod op ongevraagde pushes/PR's naar `adv-inn/Deckify`) en end-to-end GitHub workflow (`GH-01`..`GH-04`) | ✓ VERIFIED | `SKILL.md` geregistreerd in `GEMINI.md`; `tests/unit/test_github_skill.py` slaagt. |
| 14 | Alle Fase 34 unit-suites, frontend-tests, contractcheck, typecheck, ESLint en Rollup-build slagen | ✓ VERIFIED | 62/62 Fase 34 Python tests slagen (`pytest`); 979 Python tests + 507 Vitest tests (40 bestanden) groen; `codegen.py --check`, `tsc --noEmit`, `eslint src/` (0 errors) en `pnpm run build` exit 0. |

**Score:** 14/14 must-haves geverifieerd (geautomatiseerde controles groen; 2 handmatige verificaties in live-omgeving resterend)

### Vereiste artefacten

Alle Fase 34-artefacten (`py_modules/core/paths.py`, `py_modules/core/logging.py`, `py_modules/core/privacy.py`, `py_modules/integrations/spotify/oauth_server.py`, `py_modules/domains/audio/device.py`, `src/features/settings/PrivacyDiagnosticsCard.tsx`, `src/features/settings/SettingsTab.tsx`, `install.sh`, `uninstall.sh`, `scripts/check_decky_compliance.py`, `scripts/generate_licenses.py`, `THIRD_PARTY_LICENSES`, `NOTICE`, `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml`, `.husky/pre-commit`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`, `.github/ISSUE_TEMPLATE/{bug_report,feature_request,config}.yml`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/dependabot.yml`, `.github/workflows/{ci,release}.yml`, `cliff.toml`, `docs/branch-protection.md`, `.agents/skills/github-workflow/SKILL.md`, `GEMINI.md`) bestaan, zijn inhoudelijk volledig en zijn correct bedraad.

### Gedragsmatige steekproeven

| Gedrag | Commando | Resultaat | Status |
|--------|----------|-----------|--------|
| Fase 34 Python unit-suite (11 bestanden) | `py -m pytest tests/unit/test_paths_guard.py tests/unit/test_logging_redaction.py tests/unit/test_privacy_reset.py tests/unit/test_diagnostics_zip.py tests/unit/test_decky_compliance.py tests/unit/test_sast_configs.py tests/unit/test_license_check.py tests/unit/test_github_env.py tests/unit/test_security_hardening.py tests/unit/test_github_skill.py tests/test_uninstall.py -q` | `62 passed in 3.51s` | ✓ PASS |
| Decky Store compliance-check | `py scripts/check_decky_compliance.py --check` | Exit 0 (`Decky Store compliance check passed.`) | ✓ PASS |
| Licentieattributie drift-check | `py scripts/generate_licenses.py --check` | Exit 0 (`OK: THIRD_PARTY_LICENSES and NOTICE are up to date.`) | ✓ PASS |
| Contract codegen-check | `py scripts/codegen.py --check` | Exit 0 (`Contract check passed (0 drifted files).`) | ✓ PASS |
| TypeScript & ESLint | `pnpm run typecheck; pnpm run lint` | `tsc` exit 0; `eslint` exit 0 (`0 errors, 1190 warnings`) | ✓ PASS |
| Productie Rollup-bundel | `pnpm run build` | Exit 0 | ✓ PASS |
| Volledige suites (gerapporteerd door orchestrator) | `pnpm test` + `pytest` | Vitest: `40 files, 507 passed`; Python pytest: `979 passed` | ✓ PASS |

### Dekking van vereisten

| Vereiste | Bronplan(nen) | Status | Bewijs |
|----------|---------------|--------|--------|
| SEC-01 | 34-01, 34-07 | ✓ SATISFIED | `paths.py`, `oauth_server.py`, `device.py`, `test_paths_guard.py`, `test_security_hardening.py` |
| SEC-02 | 34-04, 34-06 | ✓ SATISFIED | `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml`, `.husky/pre-commit`, `ci.yml`, `test_sast_configs.py` |
| PRIV-01 | 34-02, 34-03 | ✓ SATISFIED | `logging.py`, `privacy.py`, `uninstall.sh`, `PrivacyDiagnosticsCard.tsx`, `test_logging_redaction.py`, `test_privacy_reset.py`, `test_uninstall.py` |
| REL-01 | 34-03, 34-06 | ✓ SATISFIED | `export_diagnostics_zip`, `install.sh`, `check_decky_compliance.py`, `test_diagnostics_zip.py`, `test_decky_compliance.py` |
| ENG-03 | 34-04, 34-06 | ✓ SATISFIED | `generate_licenses.py`, `THIRD_PARTY_LICENSES`, `NOTICE`, `test_license_check.py`, `ci.yml` |
| GH-01 | 34-05, 34-08 | ✓ SATISFIED | `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`, `SKILL.md` |
| GH-02 | 34-05, 34-08 | ✓ SATISFIED | `.github/ISSUE_TEMPLATE/{bug_report,feature_request,config}.yml`, `.github/PULL_REQUEST_TEMPLATE.md` |
| GH-03 | 34-05, 34-06, 34-08 | ✓ SATISFIED | `.github/dependabot.yml`, `.github/workflows/ci.yml`, `test_github_env.py` |
| GH-04 | 34-06, 34-08 | ✓ SATISFIED | `.github/workflows/release.yml`, `cliff.toml`, `docs/branch-protection.md`, `test_github_env.py` |

### Gevonden anti-patronen

| Bestand | Regel | Patroon | Ernst | Impact |
|---------|-------|---------|-------|--------|
| `py_modules/core/privacy.py` | 241 | Dubbele toekenning `had_storage = plugin is not None and getattr(plugin, "_storage", None) is not None` nádat regel 200 `plugin._storage = None` heeft gezet | ⚠️ Warning | De herinitialisatie van `StorageService` op regels 245–252 is onbereikbaar (`had_storage` wordt overschreven met `False`), waardoor `plugin._storage` na `factory_reset` op `None` blijft staan tot herstart van `plugin_loader`. Het wissen van data zelf werkt wel correct. |

Geen `TBD`-, `FIXME`- of `XXX`-markers aangetroffen in de gewijzigde bestanden van Fase 34. Nul ESLint-fouten (`0 errors`).

### Vereiste handmatige verificatie

1. **Live Steam Machine Factory Reset & Diagnostics Zip Export**
   - **Test:** Deploy Deckify naar de Steam Machine (`scripts/steam-machine-test.ps1 -Build`), open `SettingsTab` in GamepadUI, klik op Export Diagnostics Zip en inspecteer `/home/deck/Downloads/deckify-diagnostics-*.zip` (`0600`-rechten, nul ongeredigeerde secrets); verifieer de bevestigingsmodal van Factory Reset.
   - **Verwacht:** Diagnostics Zip wordt geëxporteerd met `0600`-rechten, exact pad + manifestlijst worden getoond en er lekken geen tokens.
   - **Waarom handmatig:** Vereist een live SteamOS GamepadUI + `plugin_loader` runtime.

2. **Live GitHub Actions CI & Release Workflows**
   - **Test:** Open een PR richting `Siroopfles/Deckify` (`main`) en push een `v*`-tag naar `origin` (`Siroopfles/Deckify`).
   - **Verwacht:** `ci.yml` slaagt voor alle SAST/audit/compliance/licentie-gates; `release.yml` produceert `CHANGELOG.md` (`[skip ci]`), `SHA256SUMS.txt`, gebundelde licenties en SLSA provenance-attestatie.
   - **Waarom handmatig:** Vereist live GitHub Actions runners en `Siroopfles/Deckify` repository-rulesets/rechten.

---

_Geverifieerd: 2026-12-06T15:12:00Z_
_Verifier: de agent (gsd-verifier)_
