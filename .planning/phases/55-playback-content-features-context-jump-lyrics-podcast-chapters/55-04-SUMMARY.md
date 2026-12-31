---
phase: 55-playback-content-features-context-jump-lyrics-podcast-chapters
plan: "04"
subsystem: modal-wiring-and-settings
tags:
  - lyrics
  - karaoke
  - translation
  - context-jump
  - podcast-chapters
  - settings
requires:
  - "55-01"
  - "55-02"
  - "55-03"
provides:
  - "klyric/tlyric state and persisted Karaoke/Translation toggles wired through modalDataHelpers, modalCoreHooks, modalDrilldowns, and modalTabRenderer into LyricsTab and TvSplitView"
  - "On-demand context-jump callbacks (onOpenArtist, onOpenAlbum, onOpenPlaylist, onOpenShow) wired into NowPlayingTab preserving navigationHistoryRef"
  - "clockController wired into PodcastChaptersSection for live useClockPosition chapter highlighting"
  - "Opt-in Settings toggles for lyrics_karaoke_enabled (default ON), overlay_lyrics_translation_enabled (default OFF), and netease_enrichment_enabled (default OFF) in AppearanceHudCategory"
affects:
  - src/app/modal/modalDataHelpers.ts
  - src/app/modal/modalCoreHooks.ts
  - src/app/modal/modalDrilldowns.ts
  - src/app/modal/modalTabRenderer.tsx
  - src/features/playback/NowPlayingTab.tsx
  - src/features/settings/AppearanceHudCategory.tsx
  - src/app/modal/modalLyricsContext.test.tsx
status: complete
---

# Phase 55 Plan 04: Modal Wiring & Settings Toggles Summary

End-to-end modal layer wiring for `klyric`/`tlyric`, separate persisted Karaoke/Translation toggles, on-demand `NowPlayingTab` context-jump handlers, live `PodcastChaptersSection` clock sync, and D-02/D-03 opt-in Settings toggles.

## Files Created / Modified

### Modified
- `src/app/modal/modalDataHelpers.ts` (247L)
  - Added optional `klyric?: string | null` and `tlyric?: string | null` to `LyricsResponseShape`.
  - Added optional `setKlyricRaw` and `setTlyricRaw` to `LyricsSetters`.
  - Updated `applyLyricsResponse` to persist `res.klyric`/`res.tlyric` on success, clear them when failing or empty without `keepExistingOnFailure`, and preserve them when `keepExistingOnFailure` is true.
  - Extracted `clearLyricsSetters` and `applyRawExtraLyrics` helpers to satisfy ESLint `complexity` (<= 15).
- `src/app/modal/modalCoreHooks.ts` (722L)
  - Added optional `karaokeEnabled` (default `true`), `translationEnabled` (default `false`), `setKlyricRaw`, and `setTlyricRaw` to `useModalLyricsHandlers`.
  - Passed `setKlyricRaw` and `setTlyricRaw` into `applyLyricsResponse`.
  - Added `handleToggleKaraoke` (`lyrics_karaoke_enabled`) and `handleToggleTranslation` (`lyrics_translation_enabled`).
  - Extracted `useLyricsToggleHandlers` to satisfy ESLint `max-lines-per-function` (<= 80).
- `src/app/modal/modalDrilldowns.ts` (799L)
  - Forwarded `karaokeEnabled`, `translationEnabled`, `setKlyricRaw`, and `setTlyricRaw` from modal state/settings into `useModalLyricsHandlers` inside `useModalLyricsTvRuntime`.
- `src/app/modal/modalTabRenderer.tsx` (754L)
  - Added `[klyricRaw, setKlyricRaw]` and `[tlyricRaw, setTlyricRaw]` state to `useModalLyricsState`.
  - Read `karaokeEnabled` (`settings?.lyrics_karaoke_enabled !== false`) and `translationEnabled` (`Boolean(settings?.lyrics_translation_enabled)`) and forwarded `klyricRaw`, `tlyricRaw`, `karaokeEnabled`, and `translationEnabled` to `renderTvSplitSection` and `LyricsTab` (plus `onToggleKaraoke`/`onToggleTranslation` to `LyricsTab`).
  - Wired typed adapter callbacks for `onOpenArtist`, `onOpenAlbum`, `onOpenPlaylist`, and `onOpenShow` into `NowPlayingTab` delegating to `data.artOpen.handleOpenArtist`, `data.colOpen.handleOpenAlbum`, `data.colOpen.handleOpenPlaylist`, and `data.artOpen.handleOpenShow` (each preserves `navigationHistoryRef`).
- `src/features/playback/NowPlayingTab.tsx` (643L)
  - Passed `clockController={clockController as PlaybackClockController | null | undefined}` into `<PodcastChaptersSection />` for live `useClockPosition` chapter highlighting.
- `src/features/settings/AppearanceHudCategory.tsx` (350L)
  - Added `ToggleField` controls for `lyrics_karaoke_enabled` (default ON), `overlay_lyrics_translation_enabled` (default OFF), and `netease_enrichment_enabled` (default OFF) alongside `lyrics_translation_enabled` (default OFF).
  - Extracted `LyricsToggleGroup` subcomponent to satisfy ESLint `max-lines-per-function` (<= 80).

### Created
- `src/app/modal/modalLyricsContext.test.tsx` (192L)
  - Unit/integration tests verifying `applyLyricsResponse` `klyric`/`tlyric` storage, clearing, and `keepExistingOnFailure` preservation, plus `AppearanceHudCategory` D-02/D-03 default states and `onPhase21` persistence callbacks.

## Verification Results

- **Vitest (5 targeted suites — 37/37 passed):**
  - `src/app/modal/modalExpandedR12Gap50B.test.tsx` — PASS
  - `src/app/modal/modalHelpersR13Gap50C.test.tsx` — PASS
  - `src/features/playback/NowPlayingTab.test.tsx` — PASS
  - `src/features/settings/settingsCategoriesR5Gap50.test.tsx` — PASS
  - `src/app/modal/modalLyricsContext.test.tsx` — PASS (6/6 after adding `@decky/api` and `StorageDashboardCard` mocks)
- **TypeScript (`npm run typecheck`):** PASS (exit 0).
- **ESLint (`npx eslint` on all 7 modified/created files):** PASS (0 errors, 0 warnings).
- **Import layering (`python3 scripts/check_import_layering.py`):** PASS (exit 0).
- **File size (`python3 scripts/check_file_size.py`):** Exited 1 solely due to sibling Wave 2 (`55-05`) file `src/app/overlay/DeckifyOverlay.test.tsx` (863L > ceiling 812). All 7 files created/modified by `55-04` are strictly under 800 lines.

## Deviations from Plan

1. **[Rule 3 - Blocking] Added `modalDrilldowns.ts` forwarding:** `useModalLyricsTvRuntime` in `src/app/modal/modalDrilldowns.ts` is the actual call site of `useModalLyricsHandlers`, so `karaokeEnabled`, `translationEnabled`, `setKlyricRaw`, and `setTlyricRaw` were wired there (staying at 799L < 800L).
2. **[Rule 1 - Type mismatch] Adapter callbacks for `NowPlayingTab` context-jump props:** `NowPlayingTabProps` expects `(id: string, name?: string) => void` while `handleOpenArtist` / `handleOpenAlbum` / `handleOpenPlaylist` / `handleOpenShow` accept item objects (`ArtistItem`, `AlbumItem`, `PlaylistItem`, `ShowItem`). Added thin inline adapters in `modalTabRenderer.tsx`.
3. **[Rule 1 - ESLint rules] Helper extractions:** Extracted `clearLyricsSetters`/`applyRawExtraLyrics` (`modalDataHelpers.ts`), `useLyricsToggleHandlers` (`modalCoreHooks.ts`), and `LyricsToggleGroup` (`AppearanceHudCategory.tsx`) to keep complexity and function lengths within ESLint limits.

## Commit Status

Left uncommitted per orchestrator instructions (`55-05` runs in parallel; orchestrator commits all of Phase 55 together). `STATE.md` and `ROADMAP.md` were not modified.

## Self-Check: PASSED
- All 7 files exist and match the summary.
- Targeted tests, `npm run typecheck`, `npx eslint`, and `check_import_layering.py` all passed.
