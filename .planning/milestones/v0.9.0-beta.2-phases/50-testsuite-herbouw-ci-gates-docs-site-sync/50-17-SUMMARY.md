---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 17
subsystem: site
tags: [static-dashboard, csp, github-pages, docs-sync, xss-hardening]
requires:
  - phase: 50-16
    provides: docs and repo hygiene sync
provides:
  - static build-time Project Dashboard in site/index.html backed by site/dashboard-data.json
  - strict meta-CSP without unsafe-inline or external img-src/connect-src
  - external site/app.js (addEventListener + textContent/DOM builder) and site/styles.css
  - checkSite() gate in scripts/check-docs-sync.mjs with fixture tests in tests/unit/test_site_check.py
affects:
  - .github/workflows/deploy-pages.yml
  - scripts/check-docs-sync.mjs
  - site/
  - tests/unit/test_site_check.py
tech-stack:
  added: []
  patterns:
    - build-time static JSON snapshot with GitHub API fallback in GitHub Pages workflow
    - meta-CSP enforcement with zero unsafe-inline and zero external img-src
    - safe DOM segment builder using createElement/createTextNode/replaceChildren instead of innerHTML
key-files:
  created:
    - site/dashboard-data.json
    - site/app.js
    - site/styles.css
    - tests/unit/test_site_check.py
  modified:
    - site/index.html
    - .github/workflows/deploy-pages.yml
    - scripts/check-docs-sync.mjs
decisions:
  - "GitHub Pages cannot set custom HTTP response headers, so CSP is enforced via <meta http-equiv=\"Content-Security-Policy\">."
  - "Zero 'unsafe-inline' needed in script-src or style-src after extracting all <style>, style= attributes, <script>, and onclick= handlers to site/styles.css and site/app.js."
  - "CI badges are baked at build time into dashboard-data.json and rendered as styled HTML elements via textContent (no external img-src, no runtime badge requests, targeting Siroopfles/Deckify only)."
  - "Kept CSP_ALLOWLIST empty in scripts/check-docs-sync.mjs; unit tests verify allowlist-with-reason and allowlist-without-reason via exported checkSite()."
status: complete
completed: 2026-12-21
plan_head_before: 7b9302e5ddbce8d671540c6f44e1e8e55a54a5bb
plan_head_after: 8fa619dfc80b99533b9af0858cc3d0955582d7b7
actuals:
  tokens: 27339
  tasks: 3
  commits: 3
---

# Phase 50 Plan 17: Statisch Web Dashboard met strakke CSP Summary

Statisch build-time Project Dashboard gebouwd in `site/` met strakke meta-CSP (geen `unsafe-inline`, geen externe `img-src`), extern `site/app.js` / `site/styles.css`, en een blokkerende `checkSite()` gate met fixture-tests.

## Completed Tasks

| Task | Name | Commit | Key Files |
|------|------|--------|-----------|
| 1 | Statisch dashboard bouwen met build-time data in deploy-pages | `5df8da7` | `site/index.html`, `site/dashboard-data.json`, `.github/workflows/deploy-pages.yml`, `scripts/check-docs-sync.mjs` |
| 2 | CSP invoeren en inline onclick/innerHTML/script verwijderen | `4fefb42` | `site/index.html`, `site/app.js`, `site/styles.css`, `.github/workflows/deploy-pages.yml` |
| 3 | Site-check als gate: inline handlers, innerHTML, CSP en dashboard-data | `8fa619d` | `scripts/check-docs-sync.mjs`, `tests/unit/test_site_check.py` |

## CSP Verification (GitHub Pages)

GitHub Pages ondersteunt geen custom HTTP response headers. Daarom is de CSP gezet via:

```html
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'">
```

- **Geen `'unsafe-inline'`** in `script-src` of `style-src` — alle inline `<style>`, `style="..."`, `<script>`, en `onclick=` zijn verplaatst naar `site/styles.css` en `site/app.js`.
- **Geen externe `img-src`** — CI-badges zitten build-time in `site/dashboard-data.json` en worden als gestylde HTML-elements gerenderd via `textContent`.
- **Geen runtime-calls naar `api.github.com` of de plugin** — `fetch("dashboard-data.json", { credentials: "same-origin" })` valt onder `connect-src 'self'`; statische HTML-fallback blijft zichtbaar als fetch faalt (bijv. via `file://`).
- **Alle `target="_blank"` links** hebben `rel="noopener noreferrer"`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Comment wording triggered literal `innerHTML` grep check**
- **Found during:** Task 2 verification
- **Issue:** Comment in `site/app.js` contained the word `innerHTML`, causing `! grep -q 'innerHTML' site/app.js` to fail.
- **Fix:** Reworded comment to describe DOM nodes and `textContent`.
- **Files modified:** `site/app.js`
- **Commit:** `4fefb42`

**2. [Rule 1 - Bug] CSP `content` attribute regex truncated at first single quote**
- **Found during:** Task 3 verification
- **Issue:** `content="default-src 'self'; ..."` was truncated at `'self'` by `[^"']*`.
- **Fix:** Updated regex to `/\bcontent=(?:"([^"]*)"|'([^']*)')/i`.
- **Files modified:** `scripts/check-docs-sync.mjs`
- **Commit:** `8fa619d`

## Verification Results

- `node scripts/check-docs-sync.mjs` -> PASSED (version `0.8.0-beta.6`, 7 files verified, site CSP/dashboard checks passed).
- `python3 -m pytest tests/unit/test_site_check.py tests/unit/test_github_env.py tests/unit/test_github_skill.py -q` -> `34 passed in 10.09s`.
- Pre-commit hook on Task 3 -> `69 passed in 20.97s`, gitleaks clean (`no leaks found`).
- All `uses:` in `.github/workflows/deploy-pages.yml` are pinned on 40-char commit SHA with `# vX` comment, zero `adv-inn` references, and `dashboard-data.json`, `app.js`, and `styles.css` are explicitly copied into `_site/`.

## Self-Check: PASSED

- `site/index.html`, `site/app.js`, `site/styles.css`, `site/dashboard-data.json`, `tests/unit/test_site_check.py` exist on disk.
- Commits `5df8da7`, `4fefb42`, `8fa619d` are ancestors of `HEAD`.
