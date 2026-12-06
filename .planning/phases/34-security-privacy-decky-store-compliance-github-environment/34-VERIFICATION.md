---
phase: 34-security-privacy-decky-store-compliance-github-environment
verified: 2026-12-06T15:40:00Z
status: human_needed
score: 16/16 must-haves verified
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
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-09-PLAN.md
  - .planning/phases/34-security-privacy-decky-store-compliance-github-environment/34-09-SUMMARY.md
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
  - tests/unit/test_github_env.py
  - uninstall.sh
covered_digest: "v4:sha256:9cf2504215a0a397a5674e93cad75bb5154010b2c3291126c51204a316e9cdbd"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 14/14
  gaps_closed:
    - "G-34-2: .github/workflows/release.yml lost artifact-paden van actions/upload-artifact@v4 robuust op via find onder artifacts/frontend en artifacts/librespot (Plan 34-09)"
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Push een nieuwe release-tag `v*` naar `origin` (`Siroopfles/Deckify`) en controleer de `Package & Release`-job van `.github/workflows/release.yml`."
    expected: "`.github/workflows/release.yml` vindt `librespot-licenses.json`, `index.js` en `librespot` onder `artifacts/`, genereert `CHANGELOG.md` via `git-cliff` (`[skip ci]`), `Deckify.tar.gz`, `Deckify-${TAG}.zip`, `SHA256SUMS.txt`, gebundelde `THIRD_PARTY_LICENSES`/`NOTICE` en SLSA provenance-attestatie."
    why_human: "Vereist een live GitHub Actions runner en tag-push naar `Siroopfles/Deckify` (UAT Test 1 op Steam Machine en `ci.yml` op PR #5 zijn al geslaagd)."
---

# Fase 34: Security, Privacy, Decky Store Compliance & GitHub Environment — Verificatierapport

**Fasedoel:** OAuth/PKCE, least-privilege uitvoering, SAST/secret scanning, privacycontroles, Decky Store-packaging, licentieattributie en volledige GitHub open-source automatisering verharden.
**Geverifieerd:** 2026-12-06T15:40:00Z
**Status:** human_needed
**Herverificatie:** Ja — na uitvoering van gap-closure plan `34-09-PLAN.md` (`994fb65`, `209d220`) voor UAT-gap `G-34-2` in `.github/workflows/release.yml` en `tests/unit/test_github_env.py`.

## Doelrealisatie

### Observeerbare waarheden

| # | Waarheid | Status | Bewijs |
|---|----------|--------|--------|
| 1 | `resolve_safe_cache_path` staat een gesymlinkte `cache_root` (SD-kaart) toe maar weigert binnenste symlinks en path traversal (`SEC-01`) | ✓ VERIFIED | `py_modules/core/paths.py` geïmporteerd en gebruikt in `proxy.py`, `lyrics.py` en `backup.py`; 11 tests in `tests/unit/test_paths_guard.py` slagen. |
| 2 | `start_oauth(mode='local')` bindt aan `127.0.0.1`; `QuickAccessMenu.tsx` `handleStartLogin` roept `backendStartOAuth('qr')` -> `rpcClient.ts` -> `main.py` -> `oauth_server.py` (`0.0.0.0`, 240s timer, wist `_oauth_state`/`_pkce_verifier`) aan (`SEC-01`) | ✓ VERIFIED | `oauth_server.py`, `QuickAccessMenu.tsx`, `rpcClient.ts`, `main.py`, `device.py` (`spawn_deck_subprocess_env()`); 7 tests in `tests/unit/test_security_hardening.py` slagen. |
| 3 | `RedactingFilter`, `RedactingFormatter` en `SecureRotatingFileHandler` (`0o600`, 5 MB x 3, `[correlation_id]`) scrubben tokens/secrets ook in `%`-formatteerargumenten en tracebacks (`PRIV-01`) | ✓ VERIFIED | `py_modules/core/logging.py` bedraad in `main.py`; 5 tests in `tests/unit/test_logging_redaction.py` slagen. |
| 4 | `factory_reset(plugin, preserve_backups)` stopt engine/polling, sluit `StorageService`, verwijdert `tokens.json`, `settings.json`, `deckify.db*`, `~/.cache/deckify/` en optioneel `backups/` (`PRIV-01`) | ✓ VERIFIED | `py_modules/core/privacy.py` bedraad via `main.py`; 4 tests in `tests/unit/test_privacy_reset.py` slagen (zie waarschuwing onder Anti-Patterns over regel 241). |
| 5 | `uninstall.sh` verwijdert plugin + `~/.cache/deckify` standaard (met behoud van gebruikersdata) en `--purge` (of TTY-gated `[ -t 0 ]` prompt) wist alles (`PRIV-01`) | ✓ VERIFIED | `uninstall.sh`; 8 tests in `tests/test_uninstall.py` slagen. |
| 6 | `export_diagnostics_zip` maakt een `0o600` geanonimiseerde zip met geredigeerde logs, geschoonde `settings.json`, `FeatureRegistry` & `PlaybackStateMachine` status, UID 1000 `pactl`-uitvoer en manifest (`REL-01`) | ✓ VERIFIED | `py_modules/core/privacy.py` bedraad via `main.py`; 2 tests in `tests/unit/test_diagnostics_zip.py` slagen. |
| 7 | `SettingsTab` rendert `PrivacyDiagnosticsCard` met 1-klik Factory Reset (bevestigingsmodal + `preserveBackups`) en 1-klik Export Diagnostics Zip (`PRIV-01`, `REL-01`) | ✓ VERIFIED | `SettingsTab.tsx` rendert `PrivacyDiagnosticsCard`; `PrivacyDiagnosticsCard.tsx` roept `factory_reset` en `export_diagnostics_zip` aan; `tsc --noEmit` exit 0. |
| 8 | `install.sh` verifieert `SHA256SUMS.txt` vóór uitpakken en behoudt gebruikersdata; `scripts/check_decky_compliance.py --check` valideert Decky Store-compliance (`REL-01`) | ✓ VERIFIED | `install.sh` (`REPO="Siroopfles/Deckify"`); `py scripts/check_decky_compliance.py --check` exit 0; 5 tests in `tests/unit/test_decky_compliance.py` slagen. |
| 9 | `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml` en `.husky/pre-commit` graceful fallback (`gitleaks`/`bandit` indien geïnstalleerd) zijn geldig (`SEC-02`) | ✓ VERIFIED | Alle 4 bestanden aanwezig; 4 tests in `tests/unit/test_sast_configs.py` slagen. |
| 10 | `scripts/generate_licenses.py` genereert `THIRD_PARTY_LICENSES` & `NOTICE` en `--check` detecteert drift (`ENG-03`) | ✓ VERIFIED | `py scripts/generate_licenses.py --check` exit 0; 6 tests in `tests/unit/test_license_check.py` slagen. |
| 11 | GitHub community health-bestanden (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`), YAML Issue Forms, PR-template en `dependabot.yml` richten zich op `Siroopfles/Deckify` (`GH-01`, `GH-02`, `GH-03`) | ✓ VERIFIED | Alle 10 bestanden aanwezig en geverifieerd via `tests/unit/test_github_env.py`. |
| 12 | `.github/workflows/ci.yml` & `release.yml` (`git-cliff`, `cliff.toml`, `SHA256SUMS.txt`, SLSA provenance, `docs/branch-protection.md`) gebruiken SHA-gepinde actions, `continue-on-error: true` op SARIF-upload en `[skip ci]` (`GH-03`, `GH-04`) | ✓ VERIFIED | `ci.yml`, `release.yml`, `cliff.toml`, `docs/branch-protection.md`; `tests/unit/test_github_env.py` slaagt. |
| 13 | `.agents/skills/github-workflow/SKILL.md` documenteert fork-first veiligheid (`Siroopfles/Deckify`, verbod op ongevraagde pushes/PR's naar `adv-inn/Deckify`) en end-to-end GitHub workflow (`GH-01`..`GH-04`) | ✓ VERIFIED | `SKILL.md` geregistreerd in `GEMINI.md`; 4 tests in `tests/unit/test_github_skill.py` slagen. |
| 14 | Alle Fase 34 Python unit-suites, contractcheck en TypeScript typecheck slagen (`SEC-01`..`GH-04`) | ✓ VERIFIED | 63/63 Fase 34 Python tests slagen (`pytest`); `check_decky_compliance.py --check`, `generate_licenses.py --check`, `codegen.py --check` en `pnpm run typecheck` exit 0. |
| 15 | `.github/workflows/release.yml` lost `index.js` uit `artifacts/frontend`, `librespot` uit `artifacts/librespot` en `librespot-licenses.json` op via `find` ongeacht `actions/upload-artifact@v4` prefix-stripping, met fail-fast diagnostiek (`G-34-2`, `GH-03`, `REL-01`) | ✓ VERIFIED | `.github/workflows/release.yml` regels 122–128 (`find artifacts/librespot -name "librespot-licenses.json" -type f`) en regels 172–181 (`find artifacts/frontend -name "index.js" -type f`, `find artifacts/librespot -name "librespot" -type f`, foutmelding met `find artifacts -maxdepth 4` + `exit 1`). |
| 16 | `tests/unit/test_github_env.py` blijft groen en bevat regressietest `test_release_workflow_artifact_paths_handle_v4_prefix_stripping` (`G-34-2`, `GH-03`, `REL-01`) | ✓ VERIFIED | `tests/unit/test_github_env.py` regels 105–113 aanwezig; 7/7 tests in `TestGitHubEnvironment` slagen binnen de 63/63 pytest-run. |

**Score:** 16/16 must-haves geverifieerd (geautomatiseerde controles groen; 1 handmatige live-verificatie van `release.yml` resterend)

### Advisory (New Scope, Unevidenced)

Geen.

### Vereiste artefacten

Alle Fase 34-artefacten — inclusief de in `34-09-PLAN.md` bijgewerkte bestanden `.github/workflows/release.yml` en `tests/unit/test_github_env.py` — bestaan, zijn inhoudelijk volledig en zijn correct bedraad.

### Gedragsmatige steekproeven

| Gedrag | Commando | Resultaat | Status |
|--------|----------|-----------|--------|
| Fase 34 Python unit-suite (11 bestanden, incl. `34-09` regressietest) | `py -m pytest tests/unit/test_paths_guard.py tests/unit/test_logging_redaction.py tests/unit/test_privacy_reset.py tests/unit/test_diagnostics_zip.py tests/unit/test_decky_compliance.py tests/unit/test_sast_configs.py tests/unit/test_license_check.py tests/unit/test_github_env.py tests/unit/test_security_hardening.py tests/unit/test_github_skill.py tests/test_uninstall.py -v` | `63 passed in 3.51s` | ✓ PASS |
| Decky Store compliance-check | `py scripts/check_decky_compliance.py --check` | Exit 0 (`Decky Store compliance check passed.`) | ✓ PASS |
| Licentieattributie drift-check | `py scripts/generate_licenses.py --check` | Exit 0 (`OK: THIRD_PARTY_LICENSES and NOTICE are up to date.`) | ✓ PASS |
| Contract codegen-check | `py scripts/codegen.py --check` | Exit 0 (`Contract check passed (0 drifted files).`) | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` | Exit 0 (`tsc --noEmit`) | ✓ PASS |

### Dekking van vereisten

Alle 9 vereisten uit `ROADMAP.md` / `REQUIREMENTS.md` en de frontmatter van `34-01-PLAN.md` t/m `34-09-PLAN.md` zijn verantwoord:

| Vereiste | Bronplan(nen) | Status | Bewijs |
|----------|---------------|--------|--------|
| SEC-01 | 34-01, 34-07 | ✓ SATISFIED | `paths.py`, `oauth_server.py`, `device.py`, `test_paths_guard.py`, `test_security_hardening.py` |
| SEC-02 | 34-04, 34-06 | ✓ SATISFIED | `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml`, `.husky/pre-commit`, `ci.yml`, `test_sast_configs.py` |
| PRIV-01 | 34-02, 34-03 | ✓ SATISFIED | `logging.py`, `privacy.py`, `uninstall.sh`, `PrivacyDiagnosticsCard.tsx`, `test_logging_redaction.py`, `test_privacy_reset.py`, `test_uninstall.py` |
| REL-01 | 34-03, 34-06, 34-09 | ✓ SATISFIED | `export_diagnostics_zip`, `install.sh`, `check_decky_compliance.py`, `release.yml`, `test_diagnostics_zip.py`, `test_decky_compliance.py`, `test_github_env.py` |
| ENG-03 | 34-04, 34-06 | ✓ SATISFIED | `generate_licenses.py`, `THIRD_PARTY_LICENSES`, `NOTICE`, `test_license_check.py`, `ci.yml` |
| GH-01 | 34-05, 34-08 | ✓ SATISFIED | `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/CODEOWNERS`, `SKILL.md` |
| GH-02 | 34-05, 34-08 | ✓ SATISFIED | `.github/ISSUE_TEMPLATE/{bug_report,feature_request,config}.yml`, `.github/PULL_REQUEST_TEMPLATE.md` |
| GH-03 | 34-05, 34-06, 34-08, 34-09 | ✓ SATISFIED | `.github/dependabot.yml`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `test_github_env.py` |
| GH-04 | 34-06, 34-08 | ✓ SATISFIED | `.github/workflows/release.yml`, `cliff.toml`, `docs/branch-protection.md`, `test_github_env.py` |

### Gevonden anti-patronen

| Bestand | Regel | Patroon | Ernst | Impact |
|---------|-------|---------|-------|--------|
| `py_modules/core/privacy.py` | 241 | Dubbele toekenning `had_storage = plugin is not None and getattr(plugin, "_storage", None) is not None` nádat regel 200 `plugin._storage = None` heeft gezet | ⚠️ Warning | Bestaande waarschuwing uit eerdere verificatie: herinitialisatie van `StorageService` op regels 245–252 is onbereikbaar tot herstart van `plugin_loader`. Het wissen van data zelf werkt wel correct. |

Geen `TBD`-, `FIXME`- of `XXX`-markers aangetroffen in `.github/workflows/release.yml` of `tests/unit/test_github_env.py` (noch in eerdere Fase 34-bestanden).

### Vereiste handmatige verificatie

1. **Live GitHub Actions Release Workflow (`release.yml`) na fix `G-34-2`**
   - **Test:** Push een nieuwe release-tag `v*` naar `origin` (`Siroopfles/Deckify`) en controleer de `Package & Release`-job van `.github/workflows/release.yml`.
   - **Verwacht:** `release.yml` vindt `librespot-licenses.json`, `index.js` en `librespot` onder `artifacts/`, genereert `CHANGELOG.md` (`[skip ci]`), `Deckify.tar.gz`, `Deckify-${TAG}.zip`, `SHA256SUMS.txt`, gebundelde licenties en SLSA provenance-attestatie.
   - **Waarom handmatig:** Vereist live GitHub Actions runners en een tag-push naar `Siroopfles/Deckify` (UAT Test 1 op de Steam Machine en `ci.yml` op PR #5 zijn reeds geslaagd).

---

_Geverifieerd: 2026-12-06T15:40:00Z_
_Verifier: de agent (gsd-verifier)_
