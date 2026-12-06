---
quick_id: 20261206-fix-pr18-vulns-code-scanning
slug: fix-pr18-vulns-code-scanning
status: complete
completed: 2026-12-06
pr: https://github.com/Siroopfles/Deckify/pull/18
---

# Quick Task Summary: Unstick PR #18 Codacy Scan & Fix Vulnerabilities / Code Scanning Alerts

## What Was Fixed
1. **Unstuck `Codacy Security Scan` (`.github/workflows/codacy.yml`):**
   - Reverted `codacy/codacy-analysis-cli-action` from `v4.4.7` (hung >19m) to `v1.1.0` (`d840f886c4bd4edc059706d09c6a1586111c540b`), added `timeout-minutes: 5`, and kept the `check_sarif` guard for empty `results.sarif`. Now passes in ~19s.
2. **Dependabot Vulnerability Alerts (`package.json`, `pnpm-lock.yaml`):**
   - Added `glob@>=9.0.0 <=14.0.5: >=14.0.6` to `pnpm.overrides` alongside the `ajv`, `yaml`, and `zod` updates in PR #18.
3. **CodeQL High Alerts (`#102`, `#103`):**
   - `py_modules/integrations/cdp/client.py`: Replaced `re.sub(r"<[^>]+>", ...)` (`py/polynomial-redos`) with linear-time `_HtmlTextExtractor(HTMLParser)`.
   - `py_modules/features/backup.py`: Replaced `os.path.isdir(raw_offline_path)` (`py/path-injection`) with `os.scandir` traversal from trusted roots (`~`, `tempfile.gettempdir()`, `/home/deck`, `/var/home/deck`, `/run/media`).
4. **Bandit Alerts & Pre-Commit Hook:**
   - Replaced `assert` (`B101`) in `py_modules/core/storage.py` and `py_modules/integrations/mpris/service.py` with explicit runtime guards.
   - Annotated `B108` in `py_modules/domains/audio/lifecycle.py` and `B310` (with `https://` scheme validation) in `py_modules/integrations/spotify/client.py`, `auth.py`, and `py_modules/domains/audio/engine.py`.
   - Updated `.husky/pre-commit` to run `bandit -q -c .bandit.yaml --severity-level medium` on staged Python files.

## Verification
- All GitHub Actions CI, `CodeQL`, `Codacy Security Scan`, `Bandit`, `Semgrep OSS`, `SAST (Bandit & Semgrep)`, `Secret Scan (Gitleaks)`, `Dependency Audits`, `Decky Compliance & Licenses`, `ESLint`, `TypeScript`, `Vitest`, `Python Unit Tests`, and `Build` checks pass on PR [#18](https://github.com/Siroopfles/Deckify/pull/18).
- Only `Mintlify Deployment` fails externally (no Mintlify docs setup in repository) and `reviewDecision` awaits GitHub PR approval.
