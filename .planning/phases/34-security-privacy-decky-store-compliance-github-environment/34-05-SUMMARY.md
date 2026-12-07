---
phase: 34-security-privacy-decky-store-compliance-github-environment
plan: 05
subsystem: github-governance
tags: [github, community-health, codeowners, issue-forms, pr-template, dependabot, security]
requires:
  - phase: 34-03
    provides: "Diagnostics Zip export & PrivacyDiagnosticsCard documentation anchor"
  - phase: 34-04
    provides: "SAST configs, pre-commit hooks, and license attribution workflow"
provides:
  - "CONTRIBUTING.md, SECURITY.md, CODE_OF_CONDUCT.md, SUPPORT.md, and .github/CODEOWNERS (@Siroopfles)"
  - "YAML Issue Forms (.github/ISSUE_TEMPLATE/{bug_report.yml,feature_request.yml,config.yml})"
  - ".github/PULL_REQUEST_TEMPLATE.md with 8 Hard Platform Invariants & Zero-Feature-Loss checklist"
  - ".github/dependabot.yml for weekly npm, pip, and github-actions updates"
affects: [github-environment, contributor-onboarding, security-reporting]
tech-stack:
  added: []
  patterns:
    - "GitHub YAML Issue Forms with blank_issues_enabled: false redirecting security reports to SECURITY.md"
    - "PR checklist enforcing 8 Hard Platform Invariants and Zero Feature Loss"
key-files:
  created:
    - CONTRIBUTING.md
    - SECURITY.md
    - CODE_OF_CONDUCT.md
    - SUPPORT.md
    - .github/CODEOWNERS
    - .github/ISSUE_TEMPLATE/bug_report.yml
    - .github/ISSUE_TEMPLATE/feature_request.yml
    - .github/ISSUE_TEMPLATE/config.yml
    - .github/PULL_REQUEST_TEMPLATE.md
    - .github/dependabot.yml
  modified: []
key-decisions:
  - "Targeted all repository URLs, security advisory links, discussions, and CODEOWNERS (@Siroopfles) to Siroopfles/Deckify"
metrics:
  duration: 1min
  completed_date: 2026-12-06
status: complete
commits: 2
plan_head_before: 4fc2f3b86dc6218f2ba5fda585fff15a03e07d51
plan_head_after: 2c2fde6b682dbd19021963034dab1cb82231b6b9
actuals:
  tokens: 5064
  tasks: 2
  commits: 2
requirements-completed: [GH-01, GH-02, GH-03]
---

# Phase 34 Plan 05: GitHub Community Health, Templates & Dependabot Summary

**Published GitHub community health docs (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`), `@Siroopfles` `CODEOWNERS`, SteamOS-aware YAML Issue Forms, 8-Invariant PR checklist, and weekly `dependabot.yml` targeting `Siroopfles/Deckify`.**

## Performance

- **Duration:** 1min
- **Started:** 2026-12-06T13:07:13Z
- **Completed:** 2026-12-06T13:08:10Z
- **Tasks:** 2
- **Files created:** 10

## Accomplishments

- **Community Health & Ownership (Task 1):** Created `CONTRIBUTING.md` (setup, `pnpm test`, `unittest`, `codegen:check`, 8 Hard Platform Invariants, Conventional Commits, PRs targeting `Siroopfles/Deckify`), `SECURITY.md` (private GitHub Security Advisories, 72h/7d SLA, Diagnostics Zip & `RedactingFilter` note), `CODE_OF_CONDUCT.md` (Contributor Covenant v2.1), `SUPPORT.md` (troubleshooting, Diagnostics Zip export, Discussions/Issues routing), and `.github/CODEOWNERS` (`* @Siroopfles`).
- **Issue Forms, PR Template & Dependabot (Task 2):** Created `.github/ISSUE_TEMPLATE/bug_report.yml` (Hardware `Steam Deck LCD/OLED` vs `Steam Machine`, SteamOS version, Decky Loader version, Engine `librespot`/`spotifyd`, Diagnostics Zip privacy reminder), `feature_request.yml`, `config.yml` (`blank_issues_enabled: false` with security advisory redirection), `.github/PULL_REQUEST_TEMPLATE.md` (8 Hard Platform Invariants, Zero Feature Loss, tests/codegen/security checklist), and `.github/dependabot.yml` (weekly `npm`, `pip`, `github-actions`).

## Task Commits

1. **Task 1: Create community health & governance files and .github/CODEOWNERS** - `1977310` (`docs(34-05): add community health files and CODEOWNERS`)
2. **Task 2: Create YAML Issue Forms, PR template, and .github/dependabot.yml** - `2c2fde6` (`chore(34-05): add GitHub issue forms, PR template, and dependabot config`)

## Files Created/Modified

- `CONTRIBUTING.md` - Contributor onboarding, 8 Hard Platform Invariants, Conventional Commits, PR process targeting `Siroopfles/Deckify`
- `SECURITY.md` - Private vulnerability reporting via `Siroopfles/Deckify` Security Advisories and Diagnostics Zip redaction policy
- `CODE_OF_CONDUCT.md` - Contributor Covenant v2.1
- `SUPPORT.md` - Troubleshooting, Diagnostics Zip export instructions, and support routing
- `.github/CODEOWNERS` - `* @Siroopfles`
- `.github/ISSUE_TEMPLATE/bug_report.yml` - SteamOS/Hardware/Decky/Engine bug report YAML form
- `.github/ISSUE_TEMPLATE/feature_request.yml` - Feature request YAML form
- `.github/ISSUE_TEMPLATE/config.yml` - Disables blank issues and redirects security reports to `Siroopfles/Deckify` Security Advisories
- `.github/PULL_REQUEST_TEMPLATE.md` - 8 Hard Platform Invariants, Zero Feature Loss, and verification checklist
- `.github/dependabot.yml` - Weekly Dependabot schedule for `npm`, `pip`, and `github-actions`

## Decisions Made

- All repository URLs, security advisory links, discussion links, PR targets, and `CODEOWNERS` point to `Siroopfles/Deckify` (`@Siroopfles`), never `adv-inn/Deckify`.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Remaining Phase 34 plans (e.g. `34-06` for GitHub branch protection docs and `test_github_env.py` verification) can reference all 10 published governance, template, and Dependabot files.

## Self-Check: PASSED

- All 10 created files verified present on disk with zero `adv-inn` references.
- Task commits `1977310` and `2c2fde6` verified in git history.
