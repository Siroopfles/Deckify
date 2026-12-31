---
phase: 56-full-app-ui-ux-visual-revamp-design-system-migration
plan: "04"
subsystem: ui
tags: [design-system, steamos-slate, deckify-css, eq-faders, accessibility]
requires:
  - phase: 56-01
    provides: SteamOS dark-slate tokens and `.deckify-*` utility CSS classes
  - phase: 56-02
    provides: QAM and Sidebar design-system migration
  - phase: 56-03
    provides: Now Playing, Lyrics, and TV Split-View migration
provides:
  - Accessible `EqBandFaders` with larger touch/D-pad targets and strict `[-12, 12]` dB clamping
  - Shared primitives (`TrackRowItem`, `EmptyStateBox`) migrated to `.deckify-*` classes
  - Feature tabs (Discovery, Playlists, Liked Songs, Albums, Artists, Search, Queue, Devices, Local Music, Soundtracks, Stats, Settings) aligned to `.deckify-*` classes
  - `settingsAudioCards.tsx` reduced from 791 lines to 762 lines (-29 lines)
affects: [56-05]
tech-stack:
  added: []
  patterns: [deckify-utility-classes, clamped-pointer-gain, tabular-nums]
key-files:
  created: []
  modified:
    - src/shared/components/EqBandFaders.tsx
    - src/shared/components/TrackRowItem.tsx
    - src/shared/components/EmptyStateBox.tsx
    - src/features/library/DiscoveryTab.tsx
    - src/features/library/PlaylistsTab.tsx
    - src/features/library/LikedSongsTab.tsx
    - src/features/library/AlbumsTab.tsx
    - src/features/library/ArtistsTab.tsx
    - src/features/library/SearchTab.tsx
    - src/features/library/SearchResultsView.tsx
    - src/features/playback/QueueTab.tsx
    - src/features/playback/DevicesTab.tsx
    - src/features/local/LocalMusicTab.tsx
    - src/features/soundtracks/SoundtracksTab.tsx
    - src/features/stats/StatsTab.tsx
    - src/features/settings/SettingsTab.tsx
    - src/features/settings/settingsAudioCards.tsx
key-decisions:
  - "Left `src/shared/components/InteractiveRow.tsx` untouched to avoid conflicts with parallel sibling plan 56-05 (it already consumes `--deckify-focus-ring`)."
  - "Left `src/features/settings/settingsCards.tsx` untouched (14-line re-export barrel with no inline styles)."
  - "Added `clampDb` helper in `EqBandFaders.tsx` to enforce `[-12, 12]` dB bounds across pointer drag, step buttons, and rendering (T-56-05)."
metrics:
  completed: "2026-12-31"
status: complete
---

# Phase 56 Plan 04: Feature Tabs, Shared Primitives & EQ Faders Summary

Aligned all secondary feature tabs, shared row/empty-state primitives, and `EqBandFaders` to the SteamOS dark-slate `.deckify-*` design system while upgrading EQ touch/D-pad targets and shrinking `settingsAudioCards.tsx` from 791 to 762 lines.

## Tasks Completed

1. **Task 1 — `EqBandFaders` touch/D-pad targets & shared primitives**
   - `src/shared/components/EqBandFaders.tsx`: Enlarged slider hit area (`width: 32`, `height: 112`), thumb (`16x16`), and `+/-` step buttons (`minHeight: 30`, `fontSize: 13`); applied `.deckify-eq`, `.deckify-eq-band`, `.deckify-eq-track`, `.deckify-eq-fill`, `.deckify-eq-thumb`, `.deckify-eq-value`, `.deckify-eq-step`, `.deckify-eq-label`, `.deckify-card`, `.deckify-tabular`, and `.deckify-muted`; added `clampDb` helper guarding pointer and step updates to `[-12, 12]` dB (T-56-05).
   - `src/shared/components/TrackRowItem.tsx`: Migrated row, truncation, badge, flex, and tabular-nums styling to `.deckify-row`, `.deckify-badge`, `.deckify-truncate`, `.deckify-muted`, `.deckify-flex-row`, and `.deckify-tabular`.
   - `src/shared/components/EmptyStateBox.tsx`: Migrated container and body styling to `.deckify-card`, `.deckify-flex-col`, and `.deckify-muted`.
   - `src/shared/components/InteractiveRow.tsx`: Intentionally untouched per parallel-sibling conflict guidance (`focusHalo` already consumes `--deckify-focus-ring`).

2. **Task 2 — Library, Search, Discovery, Queue, Devices & Local Music tabs**
   - `src/features/library/DiscoveryTab.tsx`
   - `src/features/library/PlaylistsTab.tsx`
   - `src/features/library/LikedSongsTab.tsx`
   - `src/features/library/AlbumsTab.tsx`
   - `src/features/library/ArtistsTab.tsx`
   - `src/features/library/SearchTab.tsx`
   - `src/features/library/SearchResultsView.tsx`
   - `src/features/playback/QueueTab.tsx`
   - `src/features/playback/DevicesTab.tsx`
   - `src/features/local/LocalMusicTab.tsx`
   - Migrated repeated card, flex-row/col/between, truncation, section-label, pill, badge, muted, and tabular-nums inline styles to `.deckify-*` classes while preserving virtualization, focus flows, and `data-testid` attributes.

3. **Task 3 — Soundtracks, Stats & Settings tabs**
   - `src/features/soundtracks/SoundtracksTab.tsx`
   - `src/features/stats/StatsTab.tsx`
   - `src/features/settings/SettingsTab.tsx`
   - `src/features/settings/settingsAudioCards.tsx` (791 → **762 lines**, -29 lines)
   - Migrated repeated card, flex, truncation, badge, section-label, muted, and tabular-nums inline styles to `.deckify-*` classes while preserving all settings hooks, `EqBandFaders` wiring, and `data-testid` attributes.

## Verification Results

- **vitest (10 files, 108 tests):** PASSED (`InteractiveRow.test.tsx`, `DiscoveryTab.test.tsx`, `PlaylistsTab.test.tsx`, `SearchTab.test.tsx`, `QueueTab.test.tsx`, `DevicesTab.test.tsx`, `LocalMusicTab.test.tsx`, `SoundtracksTab.test.tsx`, `StatsTab.test.tsx`, `settingsTabR6Gap50.test.tsx`).
- **eslint (all 17 modified files):** PASSED (0 errors, 0 warnings).
- **`npm run typecheck`:** PASSED (0 errors).
- **`python3 scripts/check_file_size.py`:** PASSED (`settingsAudioCards.tsx` = 762 lines, strictly below 791 and 800 cap).
- **`python3 scripts/check_import_layering.py`:** PASSED.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Lint] `renderSliderTrack` exceeded `max-lines-per-function` (83 > 80)**
- **Found during:** Verification (`eslint`)
- **Issue:** Expanded inline style properties pushed `renderSliderTrack` in `src/shared/components/EqBandFaders.tsx` to 83 lines.
- **Fix:** Compacted static style objects onto concise lines while keeping identical CSS rules and enlarged hit targets.
- **Files modified:** `src/shared/components/EqBandFaders.tsx`

### Intentional Omissions

- `src/shared/components/InteractiveRow.tsx`: Untouched to avoid conflicts with parallel sibling plan `56-05` (already uses `--deckify-focus-ring`).
- `src/features/settings/settingsCards.tsx`: Untouched (14-line barrel re-export file with no inline styles).
- Git staging/commit intentionally skipped per orchestrator instruction (Wave 3 parallel run; orchestrator commits all of Phase 56 together).

## Self-Check: PASSED
- All 17 modified files exist and pass `eslint`, `typecheck`, `check_file_size.py`, `check_import_layering.py`, and targeted `vitest` (108/108).
- `56-04-SUMMARY.md` written to disk.
