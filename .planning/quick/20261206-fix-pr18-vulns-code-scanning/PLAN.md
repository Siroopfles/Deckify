---
quick_id: 20261206-fix-pr18-vulns-code-scanning
slug: fix-pr18-vulns-code-scanning
status: in_progress
created: 2026-12-06
---

# Quick Task: Unstick PR #18 Codacy Scan & Fix Vulnerabilities / Code Scanning Alerts

## Tasks
1. **Unstick Codacy Security Scan on PR #18** (`.github/workflows/codacy.yml`):
   - Revert `codacy/codacy-analysis-cli-action` from `v4.4.7` (hung >19m) to `v1.1.0` (`d840f886c4bd4edc059706d09c6a1586111c540b`), add `timeout-minutes: 5`, and keep the `check_sarif` guard.
2. **Fix remaining `glob` Dependabot alerts (`#51`, `#55`)** (`package.json`, `pnpm-lock.yaml`):
   - Override `glob` in `pnpm.overrides` if compatible with `@rollup/plugin-commonjs` and `pnpm build` (test Node 20 compatibility).
3. **Fix CodeQL High alerts (`#102`, `#103`)**:
   - `py_modules/integrations/cdp/client.py:16` (`py/polynomial-redos`): replace `re.sub(r"<[^>]+>", "", ...)` with linear-time `html.parser.HTMLParser`.
   - `py_modules/features/backup.py:335` (`py/path-injection`): validate `raw_offline_path` with `os.path.realpath` + `os.path.commonpath` against allowed roots before `os.path.isdir`.
4. **Fix Bandit `warning` & `B101` alerts**:
   - `py_modules/core/storage.py:217` (`B101`): replace `assert` with explicit `RuntimeError`.
   - `py_modules/integrations/mpris/service.py:652` (`B101`): replace `assert` with explicit guard.
   - `py_modules/domains/audio/lifecycle.py:221,237` (`B108`): add `# nosec B108` for standard `/tmp/.X11-unix/X*` X11 socket discovery.
   - `py_modules/integrations/spotify/auth.py:25`, `py_modules/domains/audio/engine.py:313`, `py_modules/integrations/spotify/client.py` (`B310`): validate `https://` / `http://127.0.0.1` schemes and document with `# nosec B310` where constant/validated URLs are passed to `urlopen`.
5. **Verify locally & on PR #18**:
   - Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `py -m unittest`, `py -m bandit`, push to `chore/fix-dependabot-and-codacy`, and verify PR #18 checks pass.
