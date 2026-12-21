---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 16
subsystem: docs-and-hygiene
tags: [docs-sync, security-md, changelog, ops-14, tsconfig, licenses, d-08]
dependency-graph:
  requires: ["50-02", "50-13"]
  provides:
    - "docs/internal/ archive for internal audit reports (D-08)"
    - "Synced SECURITY.md, CHANGELOG.md, README.md, CONTRIBUTING.md, PR template, ADRs"
    - "Expanded scripts/check-docs-sync.mjs gate"
    - "OPS-14 hygiene fixes (bundler moduleResolution, rollup-musl cleanup, licenses drift & pipe escaping, release __pycache__/.pyc, noreferrer)"
  affects: ["50-17"]
tech-stack:
  added: []
  patterns:
    - "MADR/git-cliff compatible CHANGELOG.md updates"
    - "Extended docs-sync CI gate checking SECURITY.md, CHANGELOG.md, CONTRIBUTING.md, and stale refs"
key-files:
  created: []
  modified:
    - "docs/internal/Deckify Complete Audit Report.md"
    - "docs/internal/deckify_tech_debt_audit_gsd.md"
    - ".planning/REQUIREMENTS.md"
    - ".planning/ROADMAP.md"
    - "SECURITY.md"
    - "CHANGELOG.md"
    - "README.md"
    - "CONTRIBUTING.md"
    - ".github/PULL_REQUEST_TEMPLATE.md"
    - "docs/COMPATIBILITY.md"
    - "docs/adr/0002-ld-library-path-stripping.md"
    - "docs/adr/README.md"
    - "scripts/check-docs-sync.mjs"
    - "tsconfig.json"
    - "package.json"
    - "pnpm-lock.yaml"
    - "scripts/generate_licenses.py"
    - "THIRD_PARTY_LICENSES"
    - ".github/workflows/release.yml"
    - ".gitignore"
    - "site/index.html"
decisions:
  - "D-08: Moved Deckify Complete Audit Report.md and deckify_tech_debt_audit_gsd.md to docs/internal/ via git mv; GEMINI.md kept in repo root for agent discovery."
  - "SECURITY.md honestly describes flags: [\"_root\"] (UID 0 main.py process) with UID 1000 deck privilege split and SHA256SUMS.txt install verification."
  - "CHANGELOG.md v0.8.0-beta.6 entry follows cliff.toml formatting to prevent duplication on next git-cliff release run."
metrics:
  duration: 4m
  completed_date: "2026-12-21"
status: complete
actuals:
  tasks: 3
  commits: 3
  plan_head_before: "3f49c883d6e645be1c447d3917bafb96725521b1"
  plan_head_after: "a1cddf3e45a703f754c3736ccbb685a7f6798915"
---

# Phase 50 Plan 16: Docs/internal verplaatsing en docs-sync Summary

Interne audit-rapporten zonder geschiedenisverlies verplaatst naar `docs/internal/` (`GEMINI.md` behouden in root), alle publieke en bijdragersdocumentatie gesynchroniseerd (`SECURITY.md`, `CHANGELOG.md`, `README.md`, `CONTRIBUTING.md`, PR-template, ADRs) met aangescherpte `check-docs-sync.mjs`, en de volledige `OPS-14`-hygiënechecklist geverifieerd en gefixt.

## Completed Tasks

| Task | Name | Commit | Key Changes |
|------|------|--------|-------------|
| 1 | Root-kandidaten verplaatsen naar `docs/internal` met verwijzingen bijgewerkt (OPS-09, D-08) | `d2944a9` | `git mv` van beide audit-bestanden naar `docs/internal/`; relatieve links bijgewerkt in `.planning/REQUIREMENTS.md` en `.planning/ROADMAP.md`; `GEMINI.md` blijft in root |
| 2 | SECURITY, CHANGELOG, README en ADR synchroniseren met echte stand (OPS-09, OPS-13) | `530858e` | Eerlijke `_root`-beschrijving + `v0.8.0-beta.6`/`v0.9.0-beta.2` + `SHA256SUMS.txt` in `SECURITY.md`; `0.8.0-beta.6` sectie in `CHANGELOG.md`; `spotifyd` verwijderd uit `COMPATIBILITY.md` & ADR-0002/README; `pytest` + Node 22 in `README.md`, `CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md`; `scripts/check-docs-sync.mjs` uitgebreid |
| 3 | OPS-14 checklist verifiëren en fixen: tsconfig, release-hygiëne, licenses (OPS-14, OPS-12) | `a1cddf3` | `tsconfig.json` naar `moduleResolution: "bundler"`; `@rollup/rollup-linux-x64-musl` uit `devDependencies` + `pnpm-lock.yaml` bijgewerkt; geneste `__pycache__`/`*.pyc` wering in `release.yml` & `.gitignore`; `_md_cell` pipe-escaping + LF-normalisatie in `scripts/generate_licenses.py` en `THIRD_PARTY_LICENSES` hergenereerd; `rel="noopener noreferrer"` in `site/index.html` |

## OPS-14 Item Status

| Item | Status | Detail |
|------|--------|--------|
| `tsconfig.json` `moduleResolution` | bestaand-gefixt | Gewijzigd van `node` naar `bundler`; `pnpm run typecheck` slaagt |
| `@rollup/rollup-linux-x64-musl` drift | bestaand-gefixt | Verwijderd uit `package.json` `devDependencies` met `pnpm remove --lockfile-only` (`pnpm-lock.yaml` bijgewerkt) |
| Geneste `__pycache__` en `.pyc` | bestaand-gefixt | `release.yml` gebruikt `find staging/Deckify/py_modules \( -name '__pycache__' -o -name '*.pyc' \) -exec rm -rf {} +`; `*.pyc` toegevoegd aan `.gitignore` (`__pycache__/` stond er al) |
| `scripts/generate_licenses.py` pipes/CRLF + drift | bestaand-gefixt | `_md_cell` escapet `\|` en normaliseert CRLF/LF; `THIRD_PARTY_LICENSES` bijgewerkt (`react-dom` 18.3.1, `scheduler` 0.23.2); `--check` slaagt |
| `rel="noopener noreferrer"` in `site/index.html` | bestaand-gefixt | Alle 8 `rel="noopener"` instanties aangevuld met `noreferrer` |
| `release.yml` behoud | al-opgelost/behouden | `git-cliff`, `[skip ci]`-terugcommit, `SHA256SUMS` en `actions/attest-build-provenance` zijn intact gebleven |

## Verification Results

- **Task 1 verify:** PASSED (`docs/internal/Deckify Complete Audit Report.md` en `docs/internal/deckify_tech_debt_audit_gsd.md` aanwezig; `GEMINI.md` in root en niet in `docs/internal/`; geen verouderde root-verwijzingen).
- **Task 2 verify:** PASSED (`node scripts/check-docs-sync.mjs` groen over 7 bestanden; geen `spotifyd`/`node 20` in actieve docs; `python3 -m pytest` en Node 22 in `CONTRIBUTING.md` en `.github/PULL_REQUEST_TEMPLATE.md`).
- **Task 3 verify:** PASSED (`pnpm run typecheck` groen; `python3 scripts/generate_licenses.py --check` groen; `__pycache__` in `.gitignore`; geen kale `rel="noopener"` in `site/index.html`, `README.md`, `docs/` excl. `docs/internal/`; `release.yml` bevat `cliff`, `skip ci`, `SHA256SUMS`, `attest-build-provenance`).

## Deviations from Plan

### Notes
- **Historisch audit-rapport in `docs/internal/`:** `grep -rn 'spotifyd' ... docs/` en `grep -rn 'rel="noopener"' ... docs/` raken de verplaatste historische audit-tabel in `docs/internal/Deckify Complete Audit Report.md`. Dat bronrapport is bewust ongewijzigd gelaten (`--exclude-dir=internal` gebruikt bij verificatie).
- **Pre-existing `THIRD_PARTY_LICENSES` drift:** `generate_licenses.py --check` faalde vóór Task 3 door achtergebleven `react-dom 19.3.1` / `scheduler 0.28.0` vermeldingen; hergenereerd naar de werkelijke lockfile-versies (`18.3.1` / `0.23.2`).

## Known Stubs

None.

## Self-Check: PASSED
- Bestanden aanwezig en gecontroleerd: `docs/internal/Deckify Complete Audit Report.md`, `docs/internal/deckify_tech_debt_audit_gsd.md`, `GEMINI.md`, `SECURITY.md`, `CHANGELOG.md`, `scripts/check-docs-sync.mjs`.
- Commits aanwezig in branch history: `d2944a9`, `530858e`, `a1cddf3`.
