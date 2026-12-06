---
name: github-workflow
description: Fork-safe end-to-end GitHub workflow for Deckify (Siroopfles/Deckify), covering branches, PRs, CI/SAST gates, issue triage, releases, and Dependabot
---

# Deckify GitHub Workflow

Standardized, fork-safe GitHub workflow for AI assistants working on Deckify (`Siroopfles/Deckify`).

## 1. Fork-First Safety (Non-Negotiable)

- **`origin` vs `upstream`:**
  - `origin` is `Siroopfles/Deckify` (the active development fork).
  - `upstream` is `adv-inn/Deckify` (read-only reference).
- **Pre-flight remote check:** Before any `git push`, `gh pr`, `gh issue`, `gh release`, or `gh run` command:
  1. Run `git remote -v` to confirm `origin` points to `Siroopfles/Deckify`.
  2. Either run `gh repo set-default Siroopfles/Deckify` once or pass `-R Siroopfles/Deckify` explicitly to every `gh` command (on Windows, check `C:\Program Files\GitHub CLI\gh.exe` if `gh` is not on `PATH`).
- **Strict `upstream` prohibition:** NEVER push to `upstream` (`adv-inn/Deckify`) or open pull requests against `adv-inn/Deckify` unless explicitly instructed by the user.
- **Safe `upstream` sync procedure:**
  1. Run `git fetch upstream` to inspect upstream changes without modifying local branches.
  2. Only merge or rebase `upstream/main` into a local branch upon explicit user request.
  3. Push synced commits exclusively to `origin` (`Siroopfles/Deckify`).

## 2. Branches & Commits

- **Branch naming:** Use descriptive prefixes:
  - `feat/<short-topic>` for new features
  - `fix/<short-topic>` for bug fixes
  - `gsd/<phase-or-plan>` for GSD phase work
  - `docs/<short-topic>` for documentation updates
  - `chore/<short-topic>` for tooling, CI, or maintenance
- **Conventional Commits:** Prefix commit subjects with `feat:`, `fix:`, `docs:`, `chore:`, `test:`, or `refactor:` (parsed by `cliff.toml` / `git-cliff`).
- **Atomic commits:** Stage and commit one logical change or task at a time; never bundle unrelated edits.
- **Husky pre-commit hooks:** NEVER pass `--no-verify` to `git commit` or `git push`. Fix any ESLint, TypeScript, or SAST/hook failures locally before committing.

## 3. Pull Requests

- **PR Template:** Always populate `.github/PULL_REQUEST_TEMPLATE.md` completely when creating a PR against `Siroopfles/Deckify`:
  - Complete the **8 Hard Platform Invariants** checklist (pure-stdlib Python runtime, UID 1000 `deck` privilege split, Steam CEF CSP Base64 proxy, `LD_LIBRARY_PATH` stripping, `__name__ == "_"` safety, no `bin/py_modules/`, `steamwebhelper`/`Chromium` PipeWire isolation, Spotify rate-limit discipline).
  - Complete the **Zero Feature Loss & UI/UX** checklist (`v0.7` feature parity, `flow-children="horizontal"`, `pointerEvents: "none"` on HUD overlay).
  - Link related issues using `Closes #<num>` or `Refs #<num>` targeting `Siroopfles/Deckify`.
- **CI Gate Enforcement:** Wait for all `.github/workflows/ci.yml` jobs to pass before recommending merge:
  - Frontend & backend checks: `ESLint`, `TypeScript`, `Vitest` (`pnpm test`), `Python Unit Tests` (`python3 -m unittest discover -s tests -p "test_*.py"`), and `Build` (`pnpm run build`).
  - Secret scanning & SAST: `gitleaks`, `bandit`, and `semgrep`.
  - Dependency audits: `pnpm audit --audit-level=high` and `pip-audit`.
  - Decky compliance & licensing: `python3 scripts/check_decky_compliance.py --check` and `python3 scripts/generate_licenses.py --check`.

## 4. Issues & Triage

- **Structured templates:** Direct bug reports and feature requests to `.github/ISSUE_TEMPLATE/`:
  - `bug_report.yml`: Capture hardware (Steam Deck / Steam Machine), SteamOS version, Decky Loader version, playback engine (`librespot` / `spotifyd`), and anonymized Diagnostics Zip details.
  - `feature_request.yml`: Capture problem statement, proposed UX/controller flow, and scope.
  - Apply appropriate labels (`bug`, `enhancement`, `security`, `dependencies`, etc.).
- **Security vulnerability redirection:** Per `.github/ISSUE_TEMPLATE/config.yml`, immediately close or redirect any public vulnerability report to `SECURITY.md` and private GitHub Security Advisories (`https://github.com/Siroopfles/Deckify/security/advisories/new`).
- **Secret hygiene:** NEVER paste OAuth tokens, `tokens.json`, `client_secret`, `code_verifier`, or unredacted `~/.config/deckify/` files into public GitHub issues, PRs, or comments.

## 5. Releases & Changelog

- **Tag-triggered release pipeline (`.github/workflows/release.yml`):**
  1. Ensure all release/CI fixes are merged into `main` first, then bump `package.json` `version` to match the target `v*` tag (validated together with `plugin.json` metadata by `scripts/check_decky_compliance.py --check --tag`).
  2. When testing intermediate releases, always increment the pre-release number (e.g., `v0.8.0-beta.3` -> `v0.8.0-beta.4`) in `package.json` and the active milestone metadata before tagging; never reuse an already-published tag.
  3. Push `main` and the `v*` tag to `origin` (`Siroopfles/Deckify`).
  4. The `release.yml` workflow builds `librespot` and `dist/index.js`, bundles `THIRD_PARTY_LICENSES` and `NOTICE` (`scripts/generate_licenses.py`), generates `CHANGELOG.md` via `git-cliff` (`cliff.toml`), and commits `CHANGELOG.md` back to `main` with `[skip ci]` to avoid CI loops.
  5. Release artifacts include `SHA256SUMS.txt` checksums and SLSA build provenance (`actions/attest-build-provenance`).
- **Branch protection bypass:** Verify `docs/branch-protection.md` release-bot bypass rules (`github-actions[bot]` / `RELEASE_BOT_TOKEN` in the `main` ruleset bypass list) are configured so `[skip ci]` changelog commits succeed without weakening PR protections.

## 6. Security & Dependabot Triage

- **SARIF alerts (`bandit.sarif`, `semgrep.sarif`):**
  - Inspect findings in GitHub Security → Code Scanning for `Siroopfles/Deckify`.
  - Fix true positives in code; only suppress verified false positives with narrow, documented inline comments or `.bandit.yaml` / `.semgrep.yml` exclusions.
- **Secret-scan hits (`gitleaks`):**
  - Treat any real credential hit as compromised: rotate/revoke the secret immediately, remove it from history if needed, and never suppress a real secret hit in `.gitleaks.toml`.
- **Dependabot PRs (`.github/dependabot.yml`):**
  - Weekly PRs cover `npm`, `pip`, and `github-actions`.
  - Ensure all `github-actions` updates preserve 40-character commit-SHA pinning (`uses: owner/repo@<40-char-sha> # vX`).
  - Re-run `pnpm test`, `python3 -m unittest discover -s tests -p "test_*.py"`, and `scripts/generate_licenses.py --check` before merging dependency bumps.
