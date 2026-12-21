---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 15
subsystem: ci-gates-and-branch-protection
tags: [shellcheck, codacy, ci, permissions, branch-protection, file-size, layering]

requires:
  - phase: 50-11
    provides: ESLint-cap 45 en gesplitste SettingsTab-tests
  - phase: 50-13
    provides: check_decky_compliance, check_file_size, check_import_layering
  - phase: 50-14
    provides: geharde shell-scripts (install.sh, uninstall.sh, deploy.sh)
  - phase: 50-17
    provides: check-docs-sync site-CSP/dashboard gate
provides:
  - Blokkerende ShellCheck v0.12.0 CI-job met SHA-256 verificatie
  - Codacy max-allowed-issues 0 + hard-fail SARIF check
  - Gescopede permissions (security-events write alleen op sast-job)
  - Blokkerende theater-, sleep-, file-size-, import-layering- en docs-sync-gates in ci.yml
  - ESLint no-restricted-imports op error-severity
  - Bijgewerkte docs/branch-protection.md en live ruleset 28869787 op Siroopfles/Deckify (12 checks)
  - File-size overschrijdingen (11 bestanden) gesplitst zonder allowlist te verruimen
affects: [50-18, 50-19]

key-files:
  created:
    - .planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-15-SUMMARY.md
  modified:
    - .github/workflows/ci.yml
    - .github/workflows/codacy.yml
    - .codacy.yml
    - .husky/pre-commit
    - eslint.config.js
    - docs/branch-protection.md

metrics:
  completed: 2026-12-21
  tasks: 4
---

# Phase 50 Plan 15: Blokkerende CI-Gates, Permissions & Branch Protection Summary

**Alle nieuwe kwaliteits- en veiligheidsgates staan blokkerend in CI, permissions zijn per job gescoped, file-size overschrijdingen zijn gesplitst zonder allowlist te verruimen, en ruleset `28869787` (`main-protection`) op `Siroopfles/Deckify` vereist nu alle 12 checks.**

## Commits
- `1e8c844`: `ci(50-15): add blocking ShellCheck v0.12.0 job with SHA-256 verification`
- `30011b5`: `ci(50-15): enforce blocking Codacy/theater/size/layering gates and scope permissions`
- `ee7b715`: `docs(50-15): update branch-protection required status checks`
- `bd4149d`: `refactor(50-15): split oversized TS and test files to pass check_file_size`

## Verificatie
- **ShellCheck (`T-50-SC`):** `koalaman/shellcheck` `v0.12.0` (`28827970d4166f58329182a0593f506ea54b40e34f18414ff43392baff9dc754`) door gebruiker goedgekeurd en gepind in `ci.yml`.
- **Ruleset `28869787` (`Siroopfles/Deckify`, `main-protection`, `active`):** bijgewerkt naar 12 verplichte checks (`ESLint`, `TypeScript`, `ShellCheck`, `Vitest`, `Python Verification Pyramid`, `Secret Scan (Gitleaks)`, `SAST (Bandit & Semgrep)`, `Dependency Audits`, `Decky Compliance & Licenses`, `Micro-Benchmarks`, `Codacy Security Scan`, `Build`).
- **Lokale gates:** `check_file_size.py` (PASS), `check_test_theater.py` (PASS), `check_import_layering.py` (PASS), `check_decky_compliance.py --check` (PASS), `check-docs-sync.mjs` (PASS), `tsc --noEmit` (0 errors), `eslint src/ --max-warnings=45` (0 errors, 45 warnings).

## Afwijkingen
- Naast de 9 eerst gemelde `check_file_size.py`-overschrijdingen zijn ook `src/core/pluginRuntime.tsx` (946 > 945) en `src/core/pluginRuntime.test.tsx` (1886 > 1884) gesplitst in `bd4149d` zodat de gate volledig groen is zonder de allowlist te verruimen.
