---
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
plan: 02
subsystem: ui-tv-mode
tags: [tv-mode, split-view, spectrum-visualizer, karaoke, romanization, burn-in-guard, vitest]
dependency_graph:
  requires:
    - 29-01 (SpectrumBandsEvent emitter, tv_* settings, tv_context)
  provides:
    - TvAutoActivateMode, TvVisualizerStyle, SpectrumBandsEvent, TvContextInfo (src/types.ts)
    - TvSplitView & TvSplitViewProps (src/components/TvSplitView.tsx)
    - Wave 0 Vitest suite (src/components/TvSplitView.test.tsx)
  affects:
    - src/types.ts
    - src/components/TvSplitView.tsx
    - src/components/TvSplitView.test.tsx
tech_stack:
  added: []
  patterns:
    - GPU-composited 16-band transform: scaleY() visualizer bars with --deckify-accent theming
    - 50/50 split layout with GamepadUI horizontal Focusable bars and width: auto compact pills
    - 5-minute (300,000 ms) Burn-in Guard idle chrome dimming (opacity: 0.72)
key_files:
  created:
    - src/components/TvSplitView.tsx
    - src/components/TvSplitView.test.tsx
  modified:
    - src/types.ts
decisions:
  - Extracted TvEmptyLeftPane, TvTransportBar, TvUpNextPane, useSpectrumBands, and useBurnInGuard in TvSplitView.tsx to keep every function under ESLint complexity (<=15) and length (<=80 lines) limits with zero warnings
  - Bound Burn-in Guard idle timer reset to both window input events and root container React handlers so both real DOM and shallow Vitest renders reset dimming deterministically
metrics:
  duration: ~6min
  completed_date: 2026-12-01
  tasks: 2
  files: 3
  commits: 2
  plan_head_before: d411e1974b3b5b0b740d2f938e40fbab2409c5bc
  plan_head_after: f8104e8a693abd931a07b84b62d80d5fba993f98
status: complete
requirements-completed: [TV-01, TV-02]
---

# Phase 29 Plan 02: 10-Foot TV Split-View Component & Spectrum Visualizer UI Summary

TypeScript contracts (`TvAutoActivateMode`, `TvVisualizerStyle`, `SpectrumBandsEvent`, `TvContextInfo`), the `TvSplitView` 10-foot 50/50 living-room component with 16-band `scaleY` PipeWire spectrum visualizer and 5-minute Burn-in Guard, and its dedicated Vitest suite.

## Tasks Completed

| Task | Name | Commit | Key Files |
| ---- | ---- | ------ | --------- |
| 1 | Add TV & Spectrum types in `src/types.ts` and implement `TvSplitView.tsx` | `b7d5bcb` | `src/types.ts`, `src/components/TvSplitView.tsx` |
| 2 | Create Wave 0 Vitest suite `src/components/TvSplitView.test.tsx` | `f8104e8` | `src/components/TvSplitView.test.tsx` |

## Verification Results

- `pnpm test -- --run src/components/TvSplitView.test.tsx` -> 7 tests passed (0 failed)
- `pnpm run typecheck` -> passed (0 errors)
- `npx eslint src/types.ts src/components/TvSplitView.tsx` -> passed (0 errors, 0 warnings)
- Pre-commit full frontend suite (`vitest run` + `rollup -c`) -> 31 test files, 418 tests passed, `dist/` bundle built cleanly

## Deviations from Plan

None - plan executed as written.

## Self-Check: PASSED

- `src/types.ts`: FOUND
- `src/components/TvSplitView.tsx`: FOUND
- `src/components/TvSplitView.test.tsx`: FOUND
- `b7d5bcb`: FOUND in git history
- `f8104e8`: FOUND in git history
