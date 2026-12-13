# Deferred Items — Phase 37

## Pre-existing Vitest Failures (Observed during Task 2 pre-commit hook)

The following 4 test files fail on HEAD (`9a6720d`) prior to any Phase 37 code changes and are out of scope for Plan 37-01:

1. `src/chords.test.ts` — `validateChordBinding` message mismatch (`reserved` reason message string)
2. `src/index.test.tsx` — `hides pinned pills strip when 0 items are pinned` (expected 0 horizontal strips, received 1)
3. `src/components/tabs/ChordBindingsCard.test.tsx` — `immediately cancels recording and warns on STEAM/QAM button press` (`isChordRecordingActive()` remained `true`)
4. `src/components/tabs/SettingsTab.test.tsx` — `RestoreBackupConfirmModal` (`onConfirm` called with `("merge", false)` instead of `("merge")`)
  status: acknowledged
