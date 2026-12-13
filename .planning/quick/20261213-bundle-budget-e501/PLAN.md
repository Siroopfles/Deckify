---
task: bundle-budget-e501
date: 2026-12-13
status: pending
---

# Quick Task: Raise bundle budget to 1.75 MB & fix E501 lines

## Objective
Resolve the two quick CI gate follow-ups flagged in Phase 41 verification (`41-VERIFICATION.md`):
1. Raise `MAX_BYTES` in `scripts/check-bundle-budget.mjs` from `1.50 MB` (`1_572_864`) to `1.75 MB` (`1_835_008`) to accommodate unminified Phase 39–41 feature growth (`dist/index.js` is `1.560 MB`).
2. Wrap 3 lines exceeding 120 chars (`E501`) in `tests/unit/test_playlist_cleaner.py` (lines 78, 79, 105).

## Verification
- `pnpm run check:bundle` exits 0
- `py -m ruff check tests/unit/test_playlist_cleaner.py` exits 0
- `py -m pytest tests/unit/test_playlist_cleaner.py -q` exits 0
