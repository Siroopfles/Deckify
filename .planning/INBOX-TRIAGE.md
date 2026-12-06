# GSD Inbox Triage — `Siroopfles/Deckify` — 2026-12-06

## Summary

- **Open issues:** 0
- **Open PRs:** 11 (all authored by `app/dependabot`)
  - GitHub Actions dependency bumps: 5 (`#6`, `#7`, `#8`, `#9`, `#10`)
  - npm / pnpm dependency bumps: 6 (`#11`, `#12`, `#13`, `#14`, `#15`, `#16`)
  - Ready to merge: 0
  - Stale (>30 days): 0 (all created 2026-12-06)

> **Note on project templates:** `Siroopfles/Deckify` uses `.github/ISSUE_TEMPLATE/bug_report.yml`, `.github/ISSUE_TEMPLATE/feature_request.yml`, and a single `.github/PULL_REQUEST_TEMPLATE.md` (with `Closes #` and the 8 Hard Platform Invariants checklist). All 11 open PRs are automated Dependabot `chore(deps)`/`chore(deps-dev)` PRs, so they do not use `.github/PULL_REQUEST_TEMPLATE.md` or link an issue.

## Gate Violations / Template Notes

No human-authored PRs are open. All 11 open PRs are automated `app/dependabot` PRs:
- None include `.github/PULL_REQUEST_TEMPLATE.md` checklists or `Closes #NNN` links (expected for Dependabot dependency PRs, but flagged here per inbox triage rules).
- All 11 have `reviewDecision: REVIEW_REQUIRED`.

## Issues Needing Attention

None — 0 open issues.

## PRs Needing Attention

### Failing CI (npm_and_yarn group — 6 PRs)

All 6 JavaScript/npm Dependabot PRs are failing `ESLint`, `TypeScript`, `Vitest`, `Python Unit Tests`, `Dependency Audits`, `Decky Compliance & Licenses`, `Codacy Security Scan`, and `Mintlify Deployment` (`Build` skipped):

| PR | Title | Labels | Age | Review |
|---|---|---|---|---|
| [#11](https://github.com/Siroopfles/Deckify/pull/11) | `chore(deps-dev): bump lint-staged from 16.2.7 to 17.6.3` | `dependencies`, `javascript` | 0d (2026-12-06) | `REVIEW_REQUIRED` |
| [#12](https://github.com/Siroopfles/Deckify/pull/12) | `chore(deps-dev): bump eslint from 10.0.1 to 10.16.0` | `dependencies`, `javascript` | 0d (2026-12-06) | `REVIEW_REQUIRED` |
| [#13](https://github.com/Siroopfles/Deckify/pull/13) | `chore(deps-dev): bump rollup from 4.59.0 to 4.69.3` | `dependencies`, `javascript` | 0d (2026-12-06) | `REVIEW_REQUIRED` |
| [#14](https://github.com/Siroopfles/Deckify/pull/14) | `chore(deps-dev): bump @types/react from 19.2.14 to 19.3.3` | `dependencies`, `javascript` | 0d (2026-12-06) | `REVIEW_REQUIRED` |
| [#15](https://github.com/Siroopfles/Deckify/pull/15) | `chore(deps-dev): bump typescript-eslint from 8.56.0 to 8.74.0` | `dependencies`, `javascript` | 0d (2026-12-06) | `REVIEW_REQUIRED` |
| [#16](https://github.com/Siroopfles/Deckify/pull/16) | `chore(deps): bump the npm_and_yarn group across 1 directory with 3 updates` | `dependencies`, `javascript` | 0d (2026-12-06) | `REVIEW_REQUIRED` |

### Passing Core CI, Pending Review / External Checks (github_actions — 5 PRs)

All 5 GitHub Actions Dependabot PRs pass all core `CI` jobs (`ESLint`, `TypeScript`, `Vitest`, `Python Unit Tests`, `Secret Scan (Gitleaks)`, `SAST (Bandit & Semgrep)`, `Dependency Audits`, `Decky Compliance & Licenses`, `Build`), `Bandit`, `Semgrep OSS`, `CodeRabbit`, and `Devin Review`. `Mintlify Deployment` failed on all 5, and `Codacy Security Scan` failed on `#7`–`#10` (still `IN_PROGRESS` on `#6`):

| PR | Title | Labels | Age | Codacy | Review |
|---|---|---|---|---|---|
| [#6](https://github.com/Siroopfles/Deckify/pull/6) | `chore(deps): bump codacy/codacy-analysis-cli-action from 1.1.0 to 4.4.7` | `dependencies`, `github_actions` | 0d (2026-12-06) | `IN_PROGRESS` | `REVIEW_REQUIRED` |
| [#7](https://github.com/Siroopfles/Deckify/pull/7) | `chore(deps): bump gitleaks/gitleaks-action from 2.3.9 to 3.0.0` | `dependencies`, `github_actions` | 0d (2026-12-06) | `FAILURE` | `REVIEW_REQUIRED` |
| [#8](https://github.com/Siroopfles/Deckify/pull/8) | `chore(deps): bump actions/upload-artifact from 4.6.2 to 7.0.2` | `dependencies`, `github_actions` | 0d (2026-12-06) | `FAILURE` | `REVIEW_REQUIRED` |
| [#9](https://github.com/Siroopfles/Deckify/pull/9) | `chore(deps): bump actions/setup-node from 4.4.0 to 7.2.0` | `dependencies`, `github_actions` | 0d (2026-12-06) | `FAILURE` | `REVIEW_REQUIRED` |
| [#10](https://github.com/Siroopfles/Deckify/pull/10) | `chore(deps): bump actions/download-artifact from 4.3.0 to 8.0.2` | `dependencies`, `github_actions` | 0d (2026-12-06) | `FAILURE` | `REVIEW_REQUIRED` |

## Ready to Merge

None (all 11 PRs currently have `REVIEW_REQUIRED` and external check failures/in-progress status).

## Stale Items (>30 days, no activity)

None.
