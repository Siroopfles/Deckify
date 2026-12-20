---
task: bundle-budget-e501
date: 2026-12-13
status: complete
commit: 59811b7
files_modified:
  - scripts/check-bundle-budget.mjs
  - tests/unit/test_playlist_cleaner.py
---

# Quick Task Summary: Raise bundle budget to 1.75 MB & fix E501 lines

## Changes
- [check-bundle-budget.mjs](file:///C:/Users/djdje/Deckify/scripts/check-bundle-budget.mjs#L8): raised `MAX_BYTES` from `1_572_864` (`1.50 MB`) to `1_835_008` (`1.75 MB`).
- [test_playlist_cleaner.py](file:///C:/Users/djdje/Deckify/tests/unit/test_playlist_cleaner.py#L78-L110): wrapped 3 `asyncio.run(...)` calls to stay within the 120-char Ruff `E501` limit.

## Verification
- `pnpm run check:bundle`: PASSED (`1635886 bytes / 1.560 MB <= 1835008 bytes / 1.75 MB`)
- `py -m ruff check tests/unit/test_playlist_cleaner.py`: All checks passed!
- `py -m pytest tests/unit/test_playlist_cleaner.py -q`: 9 passed
- Pre-commit hook (gitleaks + full unit/contract pytest): **997 passed, 11 skipped, 0 failed**
