# Phase 35: Frontend Engineering, Controller UX, Performance & i18n - Context

**Gathered:** 2026-12-06
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver 60fps virtualized GamepadUI navigation (`@tanstack/react-virtual` with `useFlushSync: false`), crash-isolated React Error Boundaries, CSS Loader semantic theming, memory/bundle budgets, notification deduplication (`bannerBus.ts`), touch/mouse input parity, and typed `useTranslation()` localization with CI-synchronized documentation (`UI-01`, `UI-02`, `PERF-01`, `PERF-02`, `I18N-01`, `UX-01`, `UX-02`, `UX-03`, `UX-04`, `UX-05`).

</domain>

<decisions>
## Implementation Decisions

### Virtualization, D-Pad Focus & Input Parity (`UX-01`, `UX-04`, `UI-01`)
- **D-01:** Virtualize all long track/item lists (`LikedSongsTab`, `PlaylistsTab`, `AlbumsTab`, `ArtistsTab`, `QueueTab`, `SearchTab`, `PodcastsTab` episode lists, `RecentTab`) through a shared `VirtualList` wrapper backed by `@tanstack/react-virtual` with `useFlushSync: false` for React 19 compatibility. — **Reversibility:** `costly` — introduces `@tanstack/react-virtual` across all list-rendering tabs.
- **D-02:** Preserve D-pad spatial focus via focus-pinned overscan and per-tab last-focused index restoration (including after returning from sub-modals or L2/R2 trigger jumps). Sub-modals (`TrackActionModal`, `PlaylistPickerModal`, `GameEqModal`, `CollectionActionModal`, `JamQrModal`) trap focus while open and restore focus to the exact originating row ref/index on close/B-button.
- **D-03:** In `QueueTab` Grab/Move Mode, use the stable `_rowKey` as the virtualizer `getItemKey` and automatically call `scrollToIndex` during D-pad reordering so the grabbed row stays mounted and focused.
- **D-04:** L2/R2 trigger jumps (`useTriggerNavigation` + `computeListJump`) use direct `scrollToIndex(..., { behavior: "auto" })` with post-commit focus transfer for instant response without smooth-scroll lag.
- **D-05:** Support touch and mouse/keyboard (`UX-04`) alongside GamepadUI D-pad: tapping/clicking a row plays immediately, while a subtle inline `'•••'` action button (and right-click) opens `TrackActionModal` alongside Gamepad `X`/`Menu` (keeping `flow-children="horizontal"` on row controls). Keep `DeckifyOverlay` and `SilentBanner` strictly `pointerEvents: "none"` so in-game touch/mouse input passes through to games.

### Error Boundaries, Skeletons, Optimistic Rollbacks & `bannerBus` (`UX-02`, `UX-03`, `UX-05`)
- **D-06:** Wrap `DeckifyOverlay`, `TvSplitView`, modal tabs, and QAM `PanelSection` blocks in React Error Boundaries. `DeckifyOverlay` fails silently (hides cleanly so no error card covers gameplay); Modal tabs, QAM sections, and `TvSplitView` render a compact error card with a `'Try again'` reset button.
- **D-07:** Use fixed height/aspect-ratio skeleton loaders (`UX-02`) with subtle CSS pulse per view type (track row, album/discovery card, lyrics block) to eliminate Cumulative Layout Shift (CLS) and avoid relying on Steam's `Spinner` component (which has a known oversized rendering issue in Decky Loader `v4.0.0-pre2`).
- **D-08:** Optimistic UI updates (Like, Shuffle/Repeat, Queue actions) update immediately and roll back to the previous state on RPC failure or timeout, surfacing a banner/toast for that explicit user action.
- **D-09:** Deduplicate and prioritize notifications in `bannerBus.ts` + Decky `toaster` (`UX-05`) with a `~4s` cooldown/dedup window per notification key, replacing older notifications of the same type and giving errors/critical alerts priority over track-change banners.

### CSS Loader Semantic Theming, Scaling & Compatibility (`UI-01`, `UI-02`)
- **D-10:** Centralize theme tokens (`--deckify-bg`, `--deckify-surface`, `--deckify-text`, `--deckify-accent`, `--deckify-focus-ring`, `--deckify-z-*`, `--deckify-scale`) mapped to SteamOS/CSS Loader `--gp*` variables with safe fallback values. Never depend on obfuscated internal Steam CSS class names or Webpack globals (preserving compatibility across Steam Stable + Decky `v3.3.x` and ESModule Steam Beta + Decky `v4.0.0-pre*`, keeping QAM within `@decky/ui` `PanelSection`/`PanelSectionRow`). — **Reversibility:** `costly` — establishes the styling token contract across all UI components.
- **D-11:** When CSS Loader themes are active, Deckify follows SteamOS/CSS Loader variables by default; when *Dynamic Album-Art Accent* (`accentTheme.ts`) is enabled, the WCAG-clamped (`L >= 55%`) album color overrides only the accent token (never backgrounds).
- **D-12:** Enforce a high-contrast `--deckify-focus-ring` (2px outline, `L >= 55%` WCAG-clamped) on all focusable rows/buttons regardless of active CSS Loader theme, and keep active karaoke lines in `LyricsTab` / `TvSplitView` centered with WCAG-readable dimmed inactive lines.
- **D-13:** Standardize controller button hints via a shared `ActionLegendBar` component at the bottom of Modal/tabs displaying context-aware `A/B/X/Y/LB/RB/L2/R2` legends, and use responsive `--deckify-scale` tokens (`clamp`) so 7" Handheld (`1280x800`) stays compact while `TvSplitView` (`1080p/4K`) scales up for 10-foot viewing.
- **D-14:** Add a modular CDP verification test in `scripts/cdp-tests/` verifying semantic CSS tokens, absence of hardcoded Steam classes, `VirtualList` scroll/focus, Error Boundaries, and screenshot capture on the live Steam Machine.

### Typed i18n (`useTranslation`) & Docs Synchronization (`I18N-01`)
- **D-15:** Implement a zero-dependency, single-bundle typed `useTranslation()` hook (`src/i18n/`) supporting all 9 major SteamOS locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) with compile-time TypeScript key parity against `en`, runtime `en` fallback, `Intl.PluralRules` pluralization + locale-aware formatting, and full translation coverage including audio/DSP settings and descriptions. — **Reversibility:** `costly` — adds typed translation keys across all frontend components.
- **D-16:** Default language setting to `'auto'`, resolving via multi-source detection (`Steam LocalizationManager / SteamClient` language codes such as `schinese -> zh-CN`, `brazilian -> pt-BR`, `dutch -> nl`, etc. → `navigator.language` → `'en'`), with a manual `ui_language` override in `SettingsTab` stored in `SettingsV2` (`py_modules/contracts/settings.py` + `pnpm run codegen`). — **Reversibility:** `costly` — adds `ui_language` to `SettingsV2` contract and generated `SETTINGS_META`/Valibot validators.
- **D-17:** Update `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` content to `v0.8.0-beta.3`, and enforce a CI docs-sync check verifying version sync (`package.json`/`plugin.json`), valid relative links/images, and presence of core sections across all four files.

### Performance, Memory & Bundle Budgets (`PERF-01`, `PERF-02`)
- **D-18:** Enforce a `1.50 MB` CI bundle size budget on single-bundle `dist/index.js` (currently `988.5 KB`), avoiding unnecessary dependency rewrites while preventing unbounded bundle growth.
- **D-19:** Use deferred tab mounting in `DeckifyExpandedModal` (mount only the active tab) while preserving lightweight scroll/focus positions in parent state for instant restoration on tab switch.
- **D-20:** Isolate 1Hz `usePlaybackClock` (`positionMs`) ticks inside dedicated leaf components (`ProgressScrubBar` / ticker text) so track lists, sidebar, and modals never re-render every second.
- **D-21:** Cap `imagePipeline.ts` in-memory Base64 cover cache with an LRU limit (`~150` covers) and enforce explicit cleanup of listeners, timers, and refs on `DeckifyOverlay` / `DeckifyExpandedModal` unmount; bound Python in-memory caches (`liked_cache`, `lyrics_cache`, `cover_cache`) with `max-entries` + TTL eviction alongside the `500 MB / 30d` disk cap.
- **D-22:** Add comprehensive Vitest unit tests covering `VirtualList` (`useFlushSync: false` + focus), `ErrorBoundary`, `bannerBus` deduplication, `imagePipeline` LRU eviction, `useTranslation` + plural/locale detection, plus CI bundle-budget and docs-sync scripts.

### Agent's Discretion
- Exact file/module naming inside `src/i18n/`, `src/shared/components/`, and `scripts/cdp-tests/` within existing Phase 31 domain layout conventions.
- Exact overscan count (`overscan: 5`–`8`) and skeleton pulse CSS animation timing.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Requirements
- `.planning/ROADMAP.md` — Phase 35 goal, requirements (`UI-01`, `UI-02`, `PERF-01`, `PERF-02`, `I18N-01`, `UX-01`–`UX-05`), and success criteria
- `.planning/REQUIREMENTS.md` — Full `v0.2-beta` requirements and single-bundle `dist/index.js` constraint
- `.planning/codebase/ARCHITECTURE.md` — Steam CEF CSP Base64 proxy, `flow-children="horizontal"` invariant, and GamepadUI navigation
- `.planning/codebase/CONVENTIONS.md` — TypeScript/React conventions, ESLint limits, and Vitest co-located testing

### Contracts, Runtime & UI Integration Points
- `py_modules/contracts/settings.py` & `scripts/codegen.py` — `SettingsV2` schema and `SETTINGS_META`/Valibot codegen
- `src/core/bannerBus.ts` & `src/core/themeBus.ts` — Existing banner event bus and theme bus
- `src/components/common/imagePipeline.ts` & `src/components/common/DeckifyImage.tsx` — Base64 image pipeline and cache
- `src/hooks/usePlaybackClock.ts` & `src/hooks/useTriggerNavigation.ts` — Monotonic 1Hz clock and L2/R2 trigger navigation
- `src/app/modal/DeckifyExpandedModal.tsx`, `src/app/overlay/DeckifyOverlay.tsx`, `src/app/tv/TvSplitView.tsx`, `src/app/qam/QuickAccessMenu.tsx` — Primary UI surfaces

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/core/bannerBus.ts`: Existing pub/sub banner bus ready to be extended with `~4s` key deduplication and priority replacement.
- `src/utils/listNavigation.ts` (`computeListJump`) & `src/hooks/useTriggerNavigation.ts`: Existing L2/R2 A–Z and page jump logic ready to integrate with `@tanstack/react-virtual`.
- `src/utils/accentTheme.ts` & `src/core/themeBus.ts`: Existing WCAG `L >= 55%` album-art accent extractor ready to target `--deckify-accent`.
- `src/hooks/useGrabMoveOrder.ts`: Existing `_rowKey`-based Queue Grab/Move hook.
- `src/core/steamMenu.tsx`: Uses `@decky/ui` `findInReactTree` + `getReactRoot` on `navID === "MainNavMenuContainer"` (already immune to Steam CSS class name changes).

### Established Patterns
- Single Rollup bundle (`dist/index.js`, currently `988.5 KB`) — zero `manualChunks` / network `React.lazy`.
- Pure-stdlib Python backend; `SettingsV2` schema changes go through `py_modules/contracts/settings.py` + `pnpm run codegen`.
- Zero usage of Webpack `findModule`, `gamepadDialogClasses`, or Steam `Spinner` in `src/`.

### Integration Points
- `package.json`: Add `@tanstack/react-virtual` dependency and bundle-budget / docs-sync CI scripts.
- `src/features/*` & `src/components/tabs/*`: Tabs, `InteractiveRow`, `TrackRowItem`, sub-modals, and `SettingsTab` (`ui_language` selector).
- `scripts/cdp-tests/`: New Phase 35 CDP verification module bundled via `pnpm run cdp:bundle`.

</code_context>

<specifics>
## Specific Ideas

- **Decky Loader `v4.0.0-pre1/pre2` & SteamOS 3.9.6/3.9.7 Beta awareness:** Valve overhauled internal Steam CSS class names and switched Steam Beta to ESModules, and Decky `v4.0.0-pre2` has a known oversized `Spinner` visual bug. Deckify avoids internal Steam CSS classes, keeps `@decky/ui` `^4.11.1` compatibility across Steam Stable (`Decky v3.3.x`) and Steam Beta (`Decky v4.0.0`), and uses fixed-size custom skeletons instead of `Spinner`.
- **Full translation scope:** Translate all UI labels, tooltips, settings, and advanced audio/DSP descriptions across all 9 locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`), and bring `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` up to date for `v0.8.0-beta.3`.

</specifics>

<deferred>
## Deferred Ideas

### Reviewed Todos (not folded)
- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — General historical investigation; Decky `v4.0.0-pre1/pre2` & Steam CSS class overhaul compatibility is addressed directly via semantic CSS tokens and avoiding internal Steam classes.
- `Monolith decomposition and dead-code inventory` — Already resolved in Phase 31.

</deferred>

---

*Phase: 35-frontend-engineering-controller-ux-performance-i18n*
*Context gathered: 2026-12-06*
