---
phase: "57"
name: "Release Hygiene, Version Sync & Live Steam Machine Verification"
slug: "release-hygiene-version-sync-live-steam-machine-verification"
created: "2027-01-01"
status: "discussed"
requirements:
  - CI-04
  - CI-06
---

# Phase 57: Release Hygiene, Version Sync & Live Steam Machine Verification — Context

## Goal

All version manifests and docs align on `0.9.0-beta.3`, every automated CI gate passes, and the Steam Machine CDP bundle & live verification checklist are ready for hardware execution.

## Locked Decisions

### D-01: Local Release Sync + CDP Bundle + Hardware Checklist (`CI-06`)
- Do **not** attempt live SSH deployment from this Termux environment.
- Build the modular CDP verification bundle (`node scripts/build-cdp-bundle.mjs`) and verify `scripts/steam-cdp-verify.mjs` syntax/offline checks.
- Provide a concrete, copy-paste **live Steam Machine SSH/CDP verification checklist** covering:
  - Zero-relogin auth persistence across deploy/restart
  - Shared `OAuthQrModal`
  - `deck:deck 0o600` event socket ownership & permissions
  - Zero orphan PIDs after plugin reload/exit
  - `ModalRoot` + 3x3 Steam menu position picker grid + computed focus rings
  - `--deckify-surface-hover` contrast & no double-wrapped focus rings
  - `DeckifyOverlay` computed `pointer-events: none` passthrough

### D-02: Full `v0.9.0-beta.3` Release Notes & Version Sync (`CI-04`)
- Synchronize all version manifests and docs to **`0.9.0-beta.3`** / **`0.9.0b3`**:
  - `package.json` (`0.9.0-beta.3`)
  - `pyproject.toml` (`0.9.0b3`, if present)
  - `README*.md`, `CHANGELOG.md`, `site/`, `SECURITY.md`, `docs/COMPATIBILITY.md` (and any other manifest checked by `pnpm run check:docs`)
- Write a **comprehensive `v0.9.0-beta.3` section in `CHANGELOG.md`** summarizing Phases 51–56.
- Verify `pnpm run check:docs` passes cleanly.

### D-03: Full Automated CI Gate Sweep
- Verify all automated repository gates pass locally:
  - `python3 scripts/check_file_size.py`
  - `python3 scripts/check_import_layering.py`
  - `python3 scripts/check_test_parity.py`
  - `ruff check`
  - `pnpm run codegen:check`
  - `pnpm run typecheck`
  - `pnpm run build && pnpm run check:bundle` (`dist/index.js <= 1.75 MB`)
  - `pnpm run check:docs`
  - Targeted/full pytest & Vitest verification

### D-04: Local Commit Only (No Tag / No Push)
- Commit all Phase 57 changes locally on the working branch for user review.
- Do **not** create a git tag and do **not** run `git push`.
