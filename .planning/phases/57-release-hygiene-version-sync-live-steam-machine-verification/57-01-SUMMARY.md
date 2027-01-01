---
phase: "57-release-hygiene-version-sync-live-steam-machine-verification"
plan: "01"
subsystem: release-hygiene
tags: [version-sync, changelog, docs, site, ci-04]
dependency-graph:
  requires:
    - "56-05 (full-app UI/UX visual revamp completed)"
  provides:
    - "Canonical version 0.9.0-beta.3 / 0.9.0b3 across manifests, READMEs, SECURITY.md, site/"
    - "CHANGELOG.md v0.9.0-beta.3 release notes covering Phases 51-56"
  affects:
    - "57-02 (CI gate sweep & release readiness)"
tech-stack:
  added: []
  patterns:
    - "PEP 440 pre-release alignment (0.9.0b3) paired with SemVer (0.9.0-beta.3)"
key-files:
  created: []
  modified:
    - package.json
    - pyproject.toml
    - README.md
    - README_JP.md
    - README_ZH.md
    - SECURITY.md
    - site/index.html
    - site/dashboard-data.json
    - CHANGELOG.md
decisions:
  - "Left docs/COMPATIBILITY.md untouched after verification confirmed no stale 0.8.0-beta.6, 0.8.0b6, spotifyd, or Node 20 references."
  - "Retained historical 0.8.0-beta.6 entries in CHANGELOG.md, site/index.html, and site/dashboard-data.json."
  - "Did not commit, tag, push, or modify STATE.md/ROADMAP.md per orchestrator instructions (single Phase 57 commit after Wave 2)."
metrics:
  duration: "2m"
  completed: "2027-01-01"
  tasks: 3
  commits: 0
status: complete
---

# Phase 57 Plan 01: Version Sync & Changelog Summary

Synchronized all active Deckify version manifests, localized READMEs, `SECURITY.md`, and static `site/` files to `0.9.0-beta.3` / `0.9.0b3`, prepended factual `v0.9.0-beta.3` release notes covering Phases 51–56 to `CHANGELOG.md`, and verified `pnpm run check:docs` passes cleanly.

## Changes Made

### Task 1: Sync version manifests, READMEs, SECURITY.md, docs/COMPATIBILITY.md, and site/

- `package.json`: `"version"` bumped `"0.8.0-beta.6"` → `"0.9.0-beta.3"`.
- `pyproject.toml`: `version` bumped `"0.8.0b6"` → `"0.9.0b3"`.
- `README.md`, `README_JP.md`, `README_ZH.md`: header bumped `v0.8.0-beta.6` → `v0.9.0-beta.3`.
- `SECURITY.md`: Supported Versions row updated to `` `main` (`v0.9.0-beta.3` / latest release) ``.
- `docs/COMPATIBILITY.md`: inspected in full; no stale version, `spotifyd`, or `Node 20` references found, so no edits needed.
- `site/index.html`: updated hero version, dashboard badge value, `#dash-version`, `#dash-updated` (`2027-01-01`), prepended `v0.9.0-beta.3` release link and `0.9.0-beta.3` changelog summary bullet, and updated footer version. Preserved strict CSP meta tag and `rel="noopener noreferrer"`.
- `site/dashboard-data.json`: updated `"version"` (`"0.9.0-beta.3"`), `"generated_at"` (`"2027-01-01T00:00:00Z"`), `version` badge value (`"v0.9.0-beta.3"`), prepended `0.9.0-beta.3` release entry, and prepended `0.9.0-beta.3` changelog highlights entry.

### Task 2: Add v0.9.0-beta.3 section to CHANGELOG.md

- Prepended `## [0.9.0-beta.3] - 2027-01-01` above `## [0.8.0-beta.6]` summarizing verified commit deliverables from Phases 51–56.
- Preserved all existing historical changelog entries.

### Task 3: Run docs sync gate and audit stray references

- Ran `pnpm run check:docs`: passed (`version 0.9.0-beta.3, 7 files verified, site CSP/dashboard checks passed, all core sections and relative links valid.`).
- Audited repo for stray `0.8.0-beta.6` / `0.8.0b6` references: zero active manifests or docs remain on the old version; only historical entries in `CHANGELOG.md`, `site/index.html`, and `site/dashboard-data.json` remain (plus `tests/unit/test_site_check.py` synthetic fixture, left untouched as instructed).

## Verification Results

- Manifest check: `Version manifests synced OK` (`package.json`, `site/dashboard-data.json`, `pyproject.toml`).
- `CHANGELOG.md` check: `CHANGELOG OK` (`## [0.9.0-beta.3]` and Phases 51–56 present).
- `pnpm run check:docs`: PASSED (exit 0).
- Stray version audit: clean (no active manifests/docs on `0.8.0-beta.6` / `0.8.0b6`).

## Deviations from Plan

- **No commits / no state updates:** Per orchestrator instructions, skipped `git add`/`git commit`/`git tag`/`git push` and did not modify `STATE.md` or `ROADMAP.md` so Phase 57 can be committed cleanly after Wave 2 (`57-02`).
- **`docs/COMPATIBILITY.md` unchanged:** Confirmed accurate with no stale version/milestone references, so no edits were necessary.

## Self-Check: PASSED

- All 9 modified files verified on disk and aligned on `0.9.0-beta.3` / `0.9.0b3`.
- `pnpm run check:docs` exits 0.
- `57-01-SUMMARY.md` created.
