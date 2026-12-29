---
title: Monolith decomposition and dead-code inventory
date: 2026-12-03
priority: medium
resolves_phase: 31
status: resolved
archived_at: 2026-12-29
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
---

# Monolith Decomposition & Dead-Code Inventory

## Goal

Before or during the industry-standards research phase, map responsibilities, internal dependencies, and dead code in the largest files so they can be split cleanly into domain modules without losing any features:

- `py_modules/cdp_bridge.py` (3,142 lines)
- `main.py` (2,778 lines)
- `src/components/DeckifyExpandedModal.tsx` (2,759 lines)
- `py_modules/rpc_library.py` (2,525 lines)
- `src/index.tsx` (2,145 lines)
- `py_modules/rpc_playback.py` (1,639 lines)
- `py_modules/mpris.py` (1,425 lines)

## Expected Output

A dependency & responsibility map per file identifying:
1. Distinct domain responsibilities mixed into each file
2. Shared/duplicated helpers that should move to core infrastructure
3. Unused functions, dead branches, or obsolete compatibility shims safe to remove
4. Target domain module boundaries for both Python and TypeScript

## Archive Note (2026-12-29, Phase 51 / CI-05)

**Resolved:** All 7 listed monoliths were decomposed in Phases 31 and 50.1. Archived in `.planning/todos/done/`.
