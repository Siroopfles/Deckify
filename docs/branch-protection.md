# Branch Protection & Ruleset Configuration

These rulesets apply to the **`Siroopfles/Deckify`** repository fork (`https://github.com/Siroopfles/Deckify`).

## `main` Branch Ruleset

Configure a GitHub **Repository Ruleset** targeting `refs/heads/main` (default branch) under **Settings → Rules → Rulesets**:

1. **Enforcement status:** Active
2. **Target branches:** Include default branch (`main`)
3. **Branch protections:**
   - **Restrict deletions:** Enabled
   - **Block force pushes:** Enabled
   - **Require a pull request before merging:**
     - Required approvals: `1`
     - Dismiss stale pull request approvals when new commits are pushed: Enabled
     - Require conversation resolution before merging: Enabled
   - **Require status checks to pass before merging:**
     - Require branches to be up to date before merging: Enabled
     - Required checks (from `.github/workflows/ci.yml` and `.github/workflows/codacy.yml`):
       - `ESLint`
       - `TypeScript`
       - `ShellCheck`
       - `Vitest`
       - `Python Verification Pyramid` (includes test parity, test theater 6 checks, real-sleep gate, coverage ratchets, and PR hypothesis fuzz/chaos)
       - `Secret Scan (Gitleaks)`
       - `SAST (Bandit & Semgrep)`
       - `Dependency Audits`
       - `Decky Compliance & Licenses` (includes Decky Store compliance, file-size budgets, Python import layering, docs/site sync, and license attribution drift)
       - `Micro-Benchmarks`
       - `Codacy Security Scan` (from `.github/workflows/codacy.yml`, `max-allowed-issues: 0`, fails hard on empty/invalid SARIF)
       - `Build`

     Note: `Nightly Deep Fuzz & Mutation Gates` only runs on `schedule` and `workflow_dispatch`, so it is intentionally **not** a required PR status check.

## Release-Bot / GitHub App Bypass for `CHANGELOG.md` Commit-Back

During tagged releases (`v*`), `.github/workflows/release.yml` runs `orhun/git-cliff-action` to update `CHANGELOG.md` and pushes a commit back to `main` with:

```text
chore(release): update CHANGELOG.md for <tag> [skip ci]
```

Because `main` requires pull requests and status checks, GitHub's ruleset **Bypass list** must allow the release automation identity to push `CHANGELOG.md` updates directly:

- Add the dedicated **Release GitHub App** (recommended) or **Repository Admin / `github-actions[bot]`** actor to the ruleset's **Bypass list** with **Always allow** (or restrict to automated release runs using a scoped App token `RELEASE_BOT_TOKEN` in `Siroopfles/Deckify`).
- Every automated changelog commit **must** include `[skip ci]` in the commit subject so `.github/workflows/ci.yml` does not enter an infinite CI trigger loop.
