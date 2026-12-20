---
phase: 43-offline-voice-search
plan: 02
subsystem: i18n-chords
tags: [voice-search, chords, i18n, locales, translation-key]
requires: []
provides:
  - "ChordActionId and CHORD_ACTIONS extended with voice_search (default unbound [])"
  - "40 voiceSearch.* translation keys across all 9 locales (en, de, es, fr, ja, ko, nl, pt-BR, zh-CN)"
affects:
  - "Wave 3 frontend UI plans (SearchTab, QuickAccessMenu, SettingsTab, StorageDashboardCard)"
tech-stack:
  added: []
  patterns:
    - "Unbound-by-default controller chord registration (T-43-04)"
    - "Nested locale dictionary objects matching en.ts TranslationDictionary mapped types"
key-files:
  created: []
  modified:
    - src/contracts/types.ts
    - src/core/chords.ts
    - src/core/chords.test.ts
    - src/chords.test.ts
    - src/features/settings/ChordBindingsCard.test.tsx
    - src/i18n/locales/en.ts
    - src/i18n/locales/de.ts
    - src/i18n/locales/es.ts
    - src/i18n/locales/fr.ts
    - src/i18n/locales/ja.ts
    - src/i18n/locales/ko.ts
    - src/i18n/locales/nl.ts
    - src/i18n/locales/pt-BR.ts
    - src/i18n/locales/zh-CN.ts
decisions:
  - "Used nested voiceSearch: { ... } object structure matching existing locale dictionaries instead of flat dot-notation keys."
  - "Updated existing chord test suites (src/chords.test.ts, src/features/settings/ChordBindingsCard.test.tsx) to reflect 9 CHORD_ACTIONS and 28 ChordBindingsCard buttons."
  - "Combined Tasks 1–3 into one atomic feature commit to avoid running the full pre-commit hook (typecheck, 61-file vitest, rollup build) three times."
metrics:
  duration: ~8m
  completed: 2026-12-14
status: complete
actuals:
  tokens: 5500
  tasks: 3
  commits: 1
plan_head_before: 7f9a83ccbfd903e9d6c1774c0dadaaae25b60568
plan_head_after: 81a7deadfcf6e059699094d6f5544ed45be34034
requirements_completed:
  - VOICE-01
---

# Phase 43 Plan 02: Chord Action & 9-Locale i18n Summary

**Registered unbound-by-default `voice_search` controller chord action and added 40 localized `voiceSearch.*` strings with full `TranslationKey` and placeholder parity across all 9 locales.**

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Add unbound `voice_search` chord action and canonical English `voiceSearch.*` keys | `81a7dea` | `src/contracts/types.ts`, `src/core/chords.ts`, `src/core/chords.test.ts`, `src/i18n/locales/en.ts` |
| 2 | Translate `voiceSearch.*` keys into `de`, `es`, `fr`, and `nl` | `81a7dea` | `src/i18n/locales/{de,es,fr,nl}.ts` |
| 3 | Translate `voiceSearch.*` keys into `ja`, `ko`, `pt-BR`, and `zh-CN` and verify all 9 locales | `81a7dea` | `src/i18n/locales/{ja,ko,pt-BR,zh-CN}.ts` |

## Verification Results

- `pnpm exec vitest run src/core/chords.test.ts` — 5/5 passed
- `pnpm exec vitest run src/chords.test.ts src/features/settings/ChordBindingsCard.test.tsx src/core/chords.test.ts src/i18n/i18n.test.ts` — 26/26 passed
- Placeholder parity script across all 9 locales — 40 `voiceSearch` keys matched identically (`{{engine}}`, `{{query}}`)
- Pre-commit hook on `81a7dea`:
  - `gitleaks`: no leaks found
  - `codegen:check`: passed (0 drifted files)
  - `eslint` on 14 staged files: passed
  - `tsc --noEmit`: passed
  - `vitest run`: 61/61 test files passed (634/634 tests)
  - `rollup -c`: built `dist` in 32.6s

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated chord count assertions in existing test suites**
- **Found during:** Pre-commit hook on Task 1–3 commit
- **Issue:** `src/chords.test.ts` and `src/features/settings/ChordBindingsCard.test.tsx` hardcoded 8 `CHORD_ACTIONS`, 25 buttons, and an 8-key `DEFAULT_CHORD_BINDINGS` snapshot, failing after adding `voice_search`.
- **Fix:** Updated `src/chords.test.ts` to assert 9 ordered actions including `voice_search: []`, and updated `src/features/settings/ChordBindingsCard.test.tsx` (`cloneDefaultBindings`, row counts 8→9, button count 25→28, left column count 8→9).
- **Files modified:** `src/chords.test.ts`, `src/features/settings/ChordBindingsCard.test.tsx`
- **Commit:** `81a7dea`

**2. [Rule 3 - Convention] Nested `voiceSearch: { ... }` locale objects**
- **Found during:** Task 1 inspection of `src/i18n/locales/en.ts`
- **Issue:** All locale files use nested TypeScript object literals (`voiceSearch: { title: ... }`) rather than flat string keys (`"voiceSearch.title"`), and `src/i18n/i18n.test.ts` validates parity via `collectLeafKeys`.
- **Fix:** Implemented `voiceSearch` as a nested object in all 9 locale files with `{{engine}}` and `{{query}}` placeholder syntax matching existing keys in `en.ts`.
- **Commit:** `81a7dea`

## Self-Check: PASSED

- All 14 modified source files exist and are committed in `81a7dea`.
- Unrelated modified file `settings.json` was left untouched and unstaged.
- `voice_search` defaults to `[]` (unbound by default per D-04 / T-43-04).
- All 9 locales pass `src/i18n/i18n.test.ts` and placeholder parity checks.
