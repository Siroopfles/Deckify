---
phase: "59"
name: "Bundle Headroom & Build Optimization"
slug: "bundle-headroom-build-optimization"
created: "2027-01-01"
status: "planned"
requirements:
  - PERF-01
---

# Phase 59: Bundle Headroom & Build Optimization — Context

## Goal

Reclaim substantial headroom below the `1.75 MB` (`1,835,008` bytes) `dist/index.js` budget (currently at `1,834,633` bytes — only `375 bytes` remaining) with zero new runtime dependencies and no regressions across `vitest`, `typecheck`, `codegen:check`, or `check:bundle`.

## Scope & Decisions

### D-01: Zero New Runtime Dependencies
- Keep `dependencies` in `package.json` unchanged.
- Prefer safe, deterministic Rollup output optimization (e.g. stripping non-essential comments/indentation via built-in Rollup/Node post-processing or Rollup options already available in `node_modules`) while verifying every bundle check passes (`check:bundle`, `test_github_env.py`, CDP syntax checks).
