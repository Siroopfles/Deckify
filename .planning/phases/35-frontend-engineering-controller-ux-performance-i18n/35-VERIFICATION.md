---
phase: 35-frontend-engineering-controller-ux-performance-i18n
verified: 2026-12-06T18:00:00Z
status: passed
score: 26/26 must-haves verified
covered_files:
  - ".github/workflows/ci.yml"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-01-PLAN.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-01-SUMMARY.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-02-PLAN.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-02-SUMMARY.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-03-PLAN.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-03-SUMMARY.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-04-PLAN.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-04-SUMMARY.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-05-PLAN.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-05-SUMMARY.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-06-PLAN.md"
  - ".planning/phases/35-frontend-engineering-controller-ux-performance-i18n/35-06-SUMMARY.md"
  - "README.md"
  - "README_JP.md"
  - "README_ZH.md"
  - "contracts/settings.schema.json"
  - "main.py"
  - "package.json"
  - "pnpm-lock.yaml"
  - "py_modules/contracts/settings.py"
  - "py_modules/domains/playback/controls.py"
  - "py_modules/integrations/spotify/client.py"
  - "scripts/cdp-tests/16-phase35-frontend-ux.mjs"
  - "scripts/check-bundle-budget.mjs"
  - "scripts/check-docs-sync.mjs"
  - "scripts/steam-cdp-verify.mjs"
  - "site/index.html"
  - "src/app/modal/DeckifyExpandedModal.tsx"
  - "src/app/overlay/DeckifyOverlay.tsx"
  - "src/app/overlay/SilentBanner.tsx"
  - "src/app/qam/QuickAccessMenu.tsx"
  - "src/app/tv/TvSplitView.tsx"
  - "src/components/common/CollectionActionModal.tsx"
  - "src/components/common/InteractiveRow.tsx"
  - "src/components/common/JamQrModal.tsx"
  - "src/components/common/TrackActionModal.tsx"
  - "src/components/common/TrackRowItem.tsx"
  - "src/components/common/imagePipeline.ts"
  - "src/contracts/rpc.ts"
  - "src/contracts/settingsMeta.ts"
  - "src/contracts/types.ts"
  - "src/contracts/validators.ts"
  - "src/core/bannerBus.ts"
  - "src/core/pluginRuntime.tsx"
  - "src/core/styles.ts"
  - "src/core/themeBus.ts"
  - "src/features/library/AlbumsTab.tsx"
  - "src/features/library/ArtistsTab.tsx"
  - "src/features/library/DiscoveryTab.tsx"
  - "src/features/library/LikedSongsTab.tsx"
  - "src/features/library/PlaylistPickerModal.tsx"
  - "src/features/library/PlaylistsTab.tsx"
  - "src/features/library/PodcastsTab.tsx"
  - "src/features/library/RecentTab.tsx"
  - "src/features/library/SearchTab.tsx"
  - "src/features/playback/DevicesTab.tsx"
  - "src/features/playback/LyricsTab.tsx"
  - "src/features/playback/NowPlayingTab.tsx"
  - "src/features/playback/QueueTab.tsx"
  - "src/features/settings/SettingsTab.tsx"
  - "src/features/soundtracks/GameEqModal.tsx"
  - "src/features/soundtracks/SoundtracksTab.tsx"
  - "src/features/stats/StatsTab.tsx"
  - "src/hooks/usePlaybackClock.ts"
  - "src/hooks/usePlaybackStatus.ts"
  - "src/i18n/index.ts"
  - "src/i18n/locales/de.ts"
  - "src/i18n/locales/en.ts"
  - "src/i18n/locales/es.ts"
  - "src/i18n/locales/fr.ts"
  - "src/i18n/locales/ja.ts"
  - "src/i18n/locales/ko.ts"
  - "src/i18n/locales/nl.ts"
  - "src/i18n/locales/pt-BR.ts"
  - "src/i18n/locales/zh-CN.ts"
  - "src/i18n/types.ts"
  - "src/shared/components/ActionLegendBar.tsx"
  - "src/shared/components/DeckifyErrorBoundary.tsx"
  - "src/shared/components/EmptyStateBox.tsx"
  - "src/shared/components/SkeletonLoader.tsx"
  - "src/shared/components/VirtualList.tsx"
  - "src/shared/hooks/useVirtualListJump.ts"
covered_digest: "v4:sha256:f654a674e5da23679261c7cd2c1ab048e161fba89004e8c3353d8a5509f28903"
behavior_unverified: 0
overrides_applied: 0
---

# Phase 35: Frontend Engineering, Controller UX, Performance & i18n Verification Report

**Phase Goal:** Deliver 60fps virtualized GamepadUI navigation, crash-isolated Error Boundaries, CSS Loader semantic theming, memory/bundle budgets, and typed localization.
**Verified:** 2026-12-06T18:00:00Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `VirtualList` uses `@tanstack/react-virtual` with `useFlushSync: false`, `overscan: 6`, and focus-pinned overscan without dropping D-pad spatial focus (35-01, D-01, D-02) | ✓ VERIFIED | `src/shared/components/VirtualList.tsx` (`useFlushSync: false`, `overscan = 6`, `pinCandidates = [focusedIndex - 1, focusedIndex, focusedIndex + 1]`); `VirtualList.test.tsx` passes. |
| 2 | `QueueTab` Grab/Move Mode uses `_rowKey` as `getItemKey` and calls `scrollToIndex` on D-pad reorder (35-01, D-03) | ✓ VERIFIED | `src/features/playback/QueueTab.tsx` (`getItemKey={(t, i) => t._rowKey ?? t.uri ?? i}`, `virtualListRef.current?.scrollToIndex(grabbedIndex, { align: "auto", focus: true })`). |
| 3 | `DeckifyErrorBoundary` supports `mode="silent"` (`null` over gameplay) and `mode="card"` (`Try again` reset + `resetKey` recovery) (35-01, D-06) | ✓ VERIFIED | `src/shared/components/DeckifyErrorBoundary.tsx` lines 36–63; `DeckifyErrorBoundary.test.tsx` passes. |
| 4 | Fixed-size `SkeletonLoader` primitives (`SkeletonRow` 56px, `SkeletonCard` 1:1, `SkeletonLyrics` 4-line, `SkeletonList`) replace Steam `Spinner` (35-01, D-07) | ✓ VERIFIED | `src/shared/components/SkeletonLoader.tsx`; zero `Spinner` references in `src/`. |
| 5 | Semantic CSS tokens (`--deckify-bg`, `--deckify-surface`, `--deckify-text`, `--deckify-accent`, `--deckify-focus-ring`, `--deckify-z-*`, `--deckify-scale`) map to `--gp*` fallbacks with zero hardcoded Steam classes (35-02, D-10, D-13) | ✓ VERIFIED | `src/core/styles.ts` defines `DECKIFY_CSS_TOKENS`, `ensureDeckifyStyles()`, and `getSemanticThemeVars()`. |
| 6 | `themeBus.ts` overrides only `--deckify-accent`, `--deckify-accent-rgb`, `--deckify-accent-transition`, and `--deckify-focus-ring` (never `--deckify-bg`/`--deckify-surface`) (35-02, D-11) | ✓ VERIFIED | `src/core/themeBus.ts` lines 26–39 (`applyCssVariables`). |
| 7 | `InteractiveRow` enforces high-contrast 2px `--deckify-focus-ring` outline (35-02, D-12) | ✓ VERIFIED | `src/components/common/InteractiveRow.tsx`; `InteractiveRow.test.tsx` passes. |
| 8 | `ActionLegendBar` renders context-aware `A/B/X/Y/LB/RB/L2/R2` controller hints (35-02, D-13) | ✓ VERIFIED | `src/shared/components/ActionLegendBar.tsx` with `flow-children="horizontal"`; `ActionLegendBar.test.tsx` passes. |
| 9 | `bannerBus.ts` & `notifyToast` deduplicate within `4000ms` per key and prioritize critical/error alerts over low-priority banners (35-02, D-09) | ✓ VERIFIED | `src/core/bannerBus.ts` (`BANNER_DEDUP_WINDOW_MS = 4000`, `PRIORITY_RANK`); `bannerBus.test.ts` passes. |
| 10 | `SettingsV2.OverlaySettings` defines `ui_language` (`"auto"` + 9 locales) and `codegen:check` confirms zero drift (35-03, D-16) | ✓ VERIFIED | `py_modules/contracts/settings.py:156`, `src/contracts/settingsMeta.ts:331`; `pnpm run codegen:check` exited 0. |
| 11 | Typed `useTranslation()` supports all 9 SteamOS locales with TS key parity, `en` fallback, `Intl.PluralRules`, and Steam/navigator locale detection (35-03, D-15, D-16) | ✓ VERIFIED | `src/i18n/types.ts`, `src/i18n/index.ts`, 9 locale files in `src/i18n/locales/`; `src/i18n/i18n.test.ts` passes. |
| 12 | `imagePipeline.ts` caps `imgMemoryCache` at `150` entries and exports `clearImageCache()` (35-03, D-21) | ✓ VERIFIED | `src/components/common/imagePipeline.ts` (`new ImageLruCache(150)`, `clearImageCache()`). |
| 13 | Python `_liked_cache` (`500` / `300s`) and `_LYRICS_CACHE` (`100` / `3600s`) enforce LRU+TTL bounds (35-03, D-21) | ✓ VERIFIED | `main.py:111-240`, `py_modules/integrations/spotify/client.py:372-588`; `tests/unit/test_cache_bounds.py` 4/4 passed. |
| 14 | All 7 remaining long-list tabs (`LikedSongsTab`, `PlaylistsTab`, `AlbumsTab`, `ArtistsTab`, `SearchTab`, `PodcastsTab`, `RecentTab`) render via `VirtualList` + `useVirtualListJump` (35-04, D-01, D-04) | ✓ VERIFIED | All 7 tab files import and render `VirtualList` (5–9 occurrences each) and `SkeletonList`. |
| 15 | All 5 sub-modals (`TrackActionModal`, `PlaylistPickerModal`, `GameEqModal`, `CollectionActionModal`, `JamQrModal`) trap and restore focus on close/B-button (35-04, D-02) | ✓ VERIFIED | All 5 sub-modals implement `returnFocusTarget`, `onAfterCloseRestoreFocus`, and `document.activeElement` capture/restore; all 5 test suites pass. |
| 16 | `TrackRowItem` supports tap/click play, inline `44px` `'•••'` button inside `flow-children="horizontal"`, and `onContextMenu` right-click (35-04, D-05) | ✓ VERIFIED | `src/components/common/TrackRowItem.tsx` lines 3, 178, 189, 256, 278. |
| 17 | Empty collections render localized `EmptyStateBox` without trapping sidebar focus (35-04) | ✓ VERIFIED | `src/shared/components/EmptyStateBox.tsx` wired across library/search/podcasts/recent tabs. |
| 18 | Loading states across library/search/podcasts/recent/TV/settings tabs use `SkeletonLoader` instead of Steam `Spinner` (35-04, 35-05, D-07) | ✓ VERIFIED | Zero `Spinner` imports/usages across `src/`; `SkeletonList`/`SkeletonLyrics` used. |
| 19 | `DeckifyExpandedModal` uses deferred tab mounting (`DeckifyErrorBoundary mode="card"`) and preserves `lastFocusedIndexByTab` (35-05, D-19) | ✓ VERIFIED | `src/app/modal/DeckifyExpandedModal.tsx:388, 1980`; `DeckifyExpandedModal.test.tsx` (45 tests) passes. |
| 20 | 1Hz `usePlaybackClock` ticks are isolated inside leaf components (`usePlaybackClockController` + `useClockPosition`) (35-05, D-20) | ✓ VERIFIED | `src/hooks/usePlaybackClock.ts`, `src/hooks/usePlaybackStatus.ts`, leaf subscribers in `ProgressScrubBar` / lyrics. |
| 21 | `DeckifyOverlay` & `SilentBanner` use `DeckifyErrorBoundary mode="silent"` and `pointerEvents: "none"` (35-05, D-05, D-06) | ✓ VERIFIED | `src/app/overlay/DeckifyOverlay.tsx:235, 306`, `src/app/overlay/SilentBanner.tsx:66`. |
| 22 | `TvSplitView` & `QuickAccessMenu` use `DeckifyErrorBoundary mode="card"`, `--deckify-scale`, and centered WCAG karaoke lyrics (35-05, D-06, D-12, D-13) | ✓ VERIFIED | `src/app/tv/TvSplitView.tsx:561, 571, 732`, `src/app/qam/QuickAccessMenu.tsx`. |
| 23 | Optimistic UI updates (Like, Repeat, Shuffle, Queue) use monotonic sequence counters and roll back on RPC failure with `notifyToast`/`emitBanner` (35-05, D-08, D-09) | ✓ VERIFIED | `src/app/modal/DeckifyExpandedModal.tsx:390-393, 1383-1596`. |
| 24 | `SettingsTab` exposes `ui_language` selector (`auto` + 9 locales) wired to `setUiLanguage()` and `set_setting('ui_language', ...)` (35-05, D-15, D-16) | ✓ VERIFIED | `src/features/settings/SettingsTab.tsx:1266, 2402`. |
| 25 | `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` are synced to `v0.8.0-beta.3` with valid links and CI gate `check-docs-sync.mjs` (35-06, D-17) | ✓ VERIFIED | `node scripts/check-docs-sync.mjs` passed (`version 0.8.0-beta.3, 4 files verified`). |
| 26 | `check-bundle-budget.mjs` enforces `<= 1.50 MB` on `dist/index.js` in CI and `16-phase35-frontend-ux.mjs` is bundled into `scripts/steam-cdp-verify.mjs` (35-06, D-14, D-18) | ✓ VERIFIED | `dist/index.js` = `1,197,456` bytes (`1.142 MB <= 1.50 MB`); `.github/workflows/ci.yml:206-207`; `node --check scripts/steam-cdp-verify.mjs` exited 0. |

**Score:** 26/26 truths verified

### Requirements Coverage

| Requirement | Source Plan(s) | Description | Status | Evidence |
| --- | --- | --- | --- | --- |
| UI-01 | 35-02, 35-04, 35-05, 35-06 | Spatial navigation (`flow-children="horizontal"`), modal focus trapping/restoration, `ActionLegendBar`, WCAG contrast, handheld vs TV scaling | ✓ SATISFIED | `ActionLegendBar.tsx`, `TrackRowItem.tsx`, 5 sub-modals, `TvSplitView.tsx`, `16-phase35-frontend-ux.mjs` |
| UI-02 | 35-02, 35-05, 35-06 | Semantic `--deckify-*` CSS variables mapped to SteamOS `--gp*` for CSS Loader compatibility | ✓ SATISFIED | `src/core/styles.ts`, `src/core/themeBus.ts`, `getSemanticThemeVars()` across surfaces |
| PERF-01 | 35-05, 35-06 | `1.50 MB` bundle budget, deferred tab mounting, 1Hz clock leaf isolation | ✓ SATISFIED | `scripts/check-bundle-budget.mjs` (`1.142 MB`), `DeckifyExpandedModal.tsx`, `usePlaybackClock.ts` |
| PERF-02 | 35-03, 35-05 | Bounded LRU+TTL caches (frontend `ImageLruCache(150)`, backend `_liked_cache`, `_LYRICS_CACHE`) and unmount cleanup | ✓ SATISFIED | `imagePipeline.ts`, `main.py`, `client.py`, `tests/unit/test_cache_bounds.py` |
| I18N-01 | 35-03, 35-05, 35-06 | Typed `useTranslation()` across 9 locales, `ui_language` contract, CI docs sync across 4 docs | ✓ SATISFIED | `src/i18n/`, `py_modules/contracts/settings.py`, `SettingsTab.tsx`, `scripts/check-docs-sync.mjs` |
| UX-01 | 35-01, 35-04, 35-06 | `@tanstack/react-virtual` (`useFlushSync: false`) with focus-pinned overscan and L2/R2 `scrollToIndex` | ✓ SATISFIED | `VirtualList.tsx`, `useVirtualListJump.ts`, all 8 list tabs |
| UX-02 | 35-01, 35-04, 35-05 | Fixed-size `SkeletonLoader` primitives + monotonic-sequence optimistic rollbacks | ✓ SATISFIED | `SkeletonLoader.tsx`, `DeckifyExpandedModal.tsx` |
| UX-03 | 35-01, 35-05, 35-06 | React Error Boundaries (`silent` over gameplay, `card` with `Try again` in Modal/TV/QAM) | ✓ SATISFIED | `DeckifyErrorBoundary.tsx` wired in all 5 UI surfaces |
| UX-04 | 35-04, 35-05 | Touch/mouse input parity (`'•••'` 44px button + `onContextMenu`) and `pointerEvents: "none"` overlay | ✓ SATISFIED | `TrackRowItem.tsx`, `InteractiveRow.tsx`, `DeckifyOverlay.tsx`, `SilentBanner.tsx` |
| UX-05 | 35-02, 35-05 | `bannerBus.ts` + `notifyToast` `~4s` key deduplication and priority preemption | ✓ SATISFIED | `src/core/bannerBus.ts`, `src/core/pluginRuntime.tsx` |

### Behavioral Spot-Checks & Automated Suite Results

| Check | Command | Result | Status |
| --- | --- | --- | --- |
| TypeScript | `pnpm run typecheck` | 0 errors | ✓ PASS |
| ESLint | `pnpm run lint` | 0 errors | ✓ PASS |
| Vitest suite | `pnpm test` | 46/46 test files, 534/534 tests passed | ✓ PASS |
| Rollup bundle | `pnpm run build` | `dist/index.js` built cleanly | ✓ PASS |
| Bundle budget | `node scripts/check-bundle-budget.mjs` | `1,197,456` bytes (`1.142 MB <= 1.50 MB`) | ✓ PASS |
| Docs sync | `node scripts/check-docs-sync.mjs` | `v0.8.0-beta.3`, 4 files & relative links valid | ✓ PASS |
| Contract codegen | `pnpm run codegen:check` | 0 drifted files | ✓ PASS |
| Python cache & license tests | `py -m unittest tests/unit/test_cache_bounds.py tests/unit/test_license_check.py -v` | 10/10 passed | ✓ PASS |
| CDP bundle syntax | `node --check scripts/steam-cdp-verify.mjs` | Exit 0 (`16-phase35-frontend-ux` included) | ✓ PASS |

### Anti-Patterns Scan

Scanned `src/shared/components`, `src/i18n`, `src/core/{styles,bannerBus,themeBus}.ts`, `src/app`, and `src/features` for `flow-children="row"`, Steam `Spinner`, and `TBD`/`FIXME`/`XXX` debt markers:
- **0** occurrences of `flow-children="row"`
- **0** occurrences of Steam `Spinner`
- **0** `TBD`/`FIXME`/`XXX` debt markers

### Manual / Hardware UAT Notes (Deferred to Physical Steam Machine)

Live hardware checks are documented for manual UAT on the living-room Steam Machine / Steam Deck (`35-VALIDATION.md` & `35-UI-SPEC.md` backstop):
1. **Live CDP Suite (`16-phase35-frontend-ux.mjs`):** Run `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build` and execute `scripts/steam-cdp-verify.mjs` against Steam CEF CDP port `9229` to capture `phase35-qam.png` and `phase35-modal.png`.
2. **Visual CSS Loader & Scaling Inspection:** Verify CSS Loader theme harmony, 60fps handheld scroll feel, and zero text clipping across `1280x800` handheld and `1080p/4K` TV (`TvSplitView`) viewports.

---

_Verified: 2026-12-06T18:00:00Z_
_Verifier: the agent (gsd-verifier)_
