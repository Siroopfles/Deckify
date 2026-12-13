# Phase 35: Frontend Engineering, Controller UX, Performance & i18n - Research

**Researched:** 2026-12-06
**Domain:** React 19 + `@decky/ui` GamepadUI Frontend Engineering, `@tanstack/react-virtual`, CSS Loader Semantic Theming, Memory/Bundle Budgets, Typed i18n
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Virtualize all long track/item lists (`LikedSongsTab`, `PlaylistsTab`, `AlbumsTab`, `ArtistsTab`, `QueueTab`, `SearchTab`, `PodcastsTab` episode lists, `RecentTab`) through a shared `VirtualList` wrapper backed by `@tanstack/react-virtual` with `useFlushSync: false` for React 19 compatibility. — **Reversibility:** `costly` — introduces `@tanstack/react-virtual` across all list-rendering tabs.
- **D-02:** Preserve D-pad spatial focus via focus-pinned overscan and per-tab last-focused index restoration (including after returning from sub-modals or L2/R2 trigger jumps). Sub-modals (`TrackActionModal`, `PlaylistPickerModal`, `GameEqModal`, `CollectionActionModal`, `JamQrModal`) trap focus while open and restore focus to the exact originating row ref/index on close/B-button.
- **D-03:** In `QueueTab` Grab/Move Mode, use the stable `_rowKey` as the virtualizer `getItemKey` and automatically call `scrollToIndex` during D-pad reordering so the grabbed row stays mounted and focused.
- **D-04:** L2/R2 trigger jumps (`useTriggerNavigation` + `computeListJump`) use direct `scrollToIndex(..., { behavior: "auto" })` with post-commit focus transfer for instant response without smooth-scroll lag.
- **D-05:** Support touch and mouse/keyboard (`UX-04`) alongside GamepadUI D-pad: tapping/clicking a row plays immediately, while a subtle inline `'•••'` action button (and right-click) opens `TrackActionModal` alongside Gamepad `X`/`Menu` (keeping `flow-children="horizontal"` on row controls). Keep `DeckifyOverlay` and `SilentBanner` strictly `pointerEvents: "none"` so in-game touch/mouse input passes through to games.
- **D-06:** Wrap `DeckifyOverlay`, `TvSplitView`, modal tabs, and QAM `PanelSection` blocks in React Error Boundaries. `DeckifyOverlay` fails silently (hides cleanly so no error card covers gameplay); Modal tabs, QAM sections, and `TvSplitView` render a compact error card with a `'Try again'` reset button.
- **D-07:** Use fixed height/aspect-ratio skeleton loaders (`UX-02`) with subtle CSS pulse per view type (track row, album/discovery card, lyrics block) to eliminate Cumulative Layout Shift (CLS) and avoid relying on Steam's `Spinner` component (which has a known oversized rendering issue in Decky Loader `v4.0.0-pre2`).
- **D-08:** Optimistic UI updates (Like, Shuffle/Repeat, Queue actions) update immediately and roll back to the previous state on RPC failure or timeout, surfacing a banner/toast for that explicit user action.
- **D-09:** Deduplicate and prioritize notifications in `bannerBus.ts` + Decky `toaster` (`UX-05`) with a `~4s` cooldown/dedup window per notification key, replacing older notifications of the same type and giving errors/critical alerts priority over track-change banners.
- **D-10:** Centralize theme tokens (`--deckify-bg`, `--deckify-surface`, `--deckify-text`, `--deckify-accent`, `--deckify-focus-ring`, `--deckify-z-*`, `--deckify-scale`) mapped to SteamOS/CSS Loader `--gp*` variables with safe fallback values. Never depend on obfuscated internal Steam CSS class names or Webpack globals (preserving compatibility across Steam Stable + Decky `v3.3.x` and ESModule Steam Beta + Decky `v4.0.0-pre*`, keeping QAM within `@decky/ui` `PanelSection`/`PanelSectionRow`). — **Reversibility:** `costly` — establishes the styling token contract across all UI components.
- **D-11:** When CSS Loader themes are active, Deckify follows SteamOS/CSS Loader variables by default; when *Dynamic Album-Art Accent* (`accentTheme.ts`) is enabled, the WCAG-clamped (`L >= 55%`) album color overrides only the accent token (never backgrounds).
- **D-12:** Enforce a high-contrast `--deckify-focus-ring` (2px outline, `L >= 55%` WCAG-clamped) on all focusable rows/buttons regardless of active CSS Loader theme, and keep active karaoke lines in `LyricsTab` / `TvSplitView` centered with WCAG-readable dimmed inactive lines.
- **D-13:** Standardize controller button hints via a shared `ActionLegendBar` component at the bottom of Modal/tabs displaying context-aware `A/B/X/Y/LB/RB/L2/R2` legends, and use responsive `--deckify-scale` tokens (`clamp`) so 7" Handheld (`1280x800`) stays compact while `TvSplitView` (`1080p/4K`) scales up for 10-foot viewing.
- **D-14:** Add a modular CDP verification test in `scripts/cdp-tests/` verifying semantic CSS tokens, absence of hardcoded Steam classes, `VirtualList` scroll/focus, Error Boundaries, and screenshot capture on the live Steam Machine.
- **D-15:** Implement a zero-dependency, single-bundle typed `useTranslation()` hook (`src/i18n/`) supporting all 9 major SteamOS locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) with compile-time TypeScript key parity against `en`, runtime `en` fallback, `Intl.PluralRules` pluralization + locale-aware formatting, and full translation coverage including audio/DSP settings and descriptions. — **Reversibility:** `costly` — adds typed translation keys across all frontend components.
- **D-16:** Default language setting to `'auto'`, resolving via multi-source detection (`Steam LocalizationManager / SteamClient` language codes such as `schinese -> zh-CN`, `brazilian -> pt-BR`, `dutch -> nl`, etc. → `navigator.language` → `'en'`), with a manual `ui_language` override in `SettingsTab` stored in `SettingsV2` (`py_modules/contracts/settings.py` + `pnpm run codegen`). — **Reversibility:** `costly` — adds `ui_language` to `SettingsV2` contract and generated `SETTINGS_META`/Valibot validators.
- **D-17:** Update `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` content to `v0.8.0-beta.3`, and enforce a CI docs-sync check verifying version sync (`package.json`/`plugin.json`), valid relative links/images, and presence of core sections across all four files.
- **D-18:** Enforce a `1.50 MB` CI bundle size budget on single-bundle `dist/index.js` (currently `988.5 KB`), avoiding unnecessary dependency rewrites while preventing unbounded bundle growth.
- **D-19:** Use deferred tab mounting in `DeckifyExpandedModal` (mount only the active tab) while preserving lightweight scroll/focus positions in parent state for instant restoration on tab switch.
- **D-20:** Isolate 1Hz `usePlaybackClock` (`positionMs`) ticks inside dedicated leaf components (`ProgressScrubBar` / ticker text) so track lists, sidebar, and modals never re-render every second.
- **D-21:** Cap `imagePipeline.ts` in-memory Base64 cover cache with an LRU limit (`~150` covers) and enforce explicit cleanup of listeners, timers, and refs on `DeckifyOverlay` / `DeckifyExpandedModal` unmount; bound Python in-memory caches (`liked_cache`, `lyrics_cache`, `cover_cache`) with `max-entries` + TTL eviction alongside the `500 MB / 30d` disk cap.
- **D-22:** Add comprehensive Vitest unit tests covering `VirtualList` (`useFlushSync: false` + focus), `ErrorBoundary`, `bannerBus` deduplication, `imagePipeline` LRU eviction, `useTranslation` + plural/locale detection, plus CI bundle-budget and docs-sync scripts.

### Agent's Discretion
- Exact file/module naming inside `src/i18n/`, `src/shared/components/`, and `scripts/cdp-tests/` within existing Phase 31 domain layout conventions.
- Exact overscan count (`overscan: 5`–`8`) and skeleton pulse CSS animation timing.

### Deferred Ideas (OUT OF SCOPE)
- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — General historical investigation; Decky `v4.0.0-pre1/pre2` & Steam CSS class overhaul compatibility is addressed directly via semantic CSS tokens and avoiding internal Steam classes.
- `Monolith decomposition and dead-code inventory` — Already resolved in Phase 31.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| UI-01 | `@decky/ui` spatial navigation (`flow-children="horizontal"`), modal focus trapping/restoration, consistent A/B/X/Y/LB/RB legends, WCAG contrast, and 7" handheld (`1280x800`) vs. 1080p/4K TV (`TvSplitView`) scaling are standardized. | `ActionLegendBar`, `--deckify-scale` (`clamp`) tokens, `--deckify-focus-ring` (`L >= 55%`), sub-modal focus trap + originating row ref restoration, `flow-children="horizontal"` on row controls. |
| UI-02 | Hardcoded colors/z-indexes are replaced with SteamOS semantic CSS variables for CSS Loader theme compatibility, verified by automated CDP visual regression screenshots. | Central token sheet (`--deckify-bg`, `--deckify-surface`, `--deckify-text`, `--deckify-accent`, `--deckify-focus-ring`, `--deckify-z-*`) mapped to SteamOS `--gp*` vars; `accentTheme.ts` overrides only `--deckify-accent`; CDP suite in `scripts/cdp-tests/`. |
| PERF-01 | Explicit budgets for single-bundle `dist/index.js` size, RAM, disk cache, and CPU/battery footprint are enforced with deferred tab mounting and React 19 re-render optimization. | `dist/index.js` CI budget `<= 1.50 MB` (`1,572,864` bytes; baseline `1,012,183` bytes), active-tab-only mounting in `DeckifyExpandedModal`, leaf isolation of 1Hz `usePlaybackClock` ticks. |
| PERF-02 | React closure leaks, detached DOM nodes (`DeckifyOverlay`, `DeckifyExpandedModal`), and unbounded Python caches are profiled and eliminated across multi-hour sessions. | `ImageLruCache(150)` in `imagePipeline.ts`, explicit `AbortController` / timer / listener cleanup on unmount, bounding `main.py` `_liked_cache` + TTL eviction on `_LYRICS_CACHE` / `_GET_CACHE` / disk caps. |
| I18N-01 | A lightweight typed `useTranslation()` i18n framework respects SteamOS/Decky locale, with automated CI checks keeping `README.md`, `README_JP.md`, `README_ZH.md`, and `site/index.html` synchronized. | Zero-dep typed `src/i18n/` (`en` + 8 locales), `Intl.PluralRules`, Steam `LocalizationManager`/`SteamClient` + `navigator.language` detection, `ui_language` in `SettingsV2` + `codegen.py`, CI docs-sync script. |
| UX-01 | `@tanstack/react-virtual` (`useFlushSync: false`) with focus-pinned overscan renders 1,000+ track playlists/liked songs at 60fps in Steam CEF without D-pad focus loss. | `@tanstack/react-virtual` `3.14.32` with `useFlushSync: false`, `overscan: 6`, focus-pinned virtual range, `_rowKey` `getItemKey` in `QueueTab`, `scrollToIndex(..., { behavior: "auto" })` for L2/R2 jumps. |
| UX-02 | Standardized skeleton loading states, optimistic UI updates with RPC-failure rollback, and fixed aspect-ratio containers eliminate Cumulative Layout Shift (CLS). | Fixed-height/aspect-ratio CSS-pulse skeletons (track row, card, lyrics) replacing Steam `Spinner`, optimistic Like/Shuffle/Repeat/Queue updates with deterministic rollback + error banner. |
| UX-03 | React Error Boundaries isolate `DeckifyOverlay`, `TvSplitView`, modal tabs, and QAM sections so a single panel error never crashes the Steam UI. | Class-based `DeckifyErrorBoundary` with `silent` mode for `DeckifyOverlay` and compact `'Try again'` reset card for Modal tabs, QAM `PanelSection`, and `TvSplitView`. |
| UX-04 | Every interactive control supports Steam Deck touchscreen and Desktop/TV keyboard/mouse input alongside GamepadUI spatial focus. | Row click/tap plays immediately; inline `'•••'` button (inside `flow-children="horizontal"`) + `onContextMenu` opens `TrackActionModal`; `DeckifyOverlay` & `SilentBanner` keep `pointerEvents: "none"`. |
| UX-05 | `bannerBus.ts` and Decky `toaster` deduplicate and prioritize notifications to prevent toast fatigue during active gameplay. | Extend `src/core/bannerBus.ts` with `~4s` key-based cooldown/dedup, same-type replacement, and error/critical priority over track-change banners, plus unified `notifyToast` helper. |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Steam CEF Content Security Policy:** Steam GamepadUI blocks direct external image URLs (`https://i.scdn.co/`). All images MUST go through `DeckifyImage` / `imagePipeline.ts` Base64 proxy (`data:image/...`).
- **SteamOS GamepadUI Navigation:** Controller focus relies on spatial navigation (`flow-children="horizontal"` on horizontal button rows; never `flow-children="row"`). Focus traps or navigation loss degrade UX.
- **Single-Bundle Rollup Constraint:** `@decky/rollup` injects a single `dist/index.js` script into Steam CEF. Zero `manualChunks` or network `React.lazy`.
- **Pure-Stdlib Python Backend & Contract SSOT:** Settings schema changes (`ui_language`) MUST be defined in `py_modules/contracts/settings.py` and propagated via `pnpm run codegen` (`scripts/codegen.py`).
- **No `bin/py_modules/` Shadowing & `__name__ == "_"` Safety:** Backend modules stay under `py_modules/`, never `bin/py_modules/`.
- **Live Steam Machine Verification:** Any UI/CSS/navigation change requires adding/updating a modular suite in `scripts/cdp-tests/NN-*.mjs`, bundling via `node scripts/build-cdp-bundle.mjs`, and verifying via `scripts/steam-cdp-verify.mjs` + `scripts/steam-machine-test.ps1` / `.sh`.

## Summary

Phase 35 modernizes Deckify's React 19 + `@decky/ui` frontend across five tightly coupled pillars: 60fps virtualized list rendering (`UX-01`, `UX-04`), crash isolation & zero-CLS loading (`UX-02`, `UX-03`, `UX-05`), SteamOS/CSS Loader semantic theming & scaling (`UI-01`, `UI-02`), multi-hour memory/bundle budgets (`PERF-01`, `PERF-02`), and typed localization with CI-enforced docs parity (`I18N-01`).

The codebase is already well-prepared from Phases 31–34: `src/app/` and `src/features/` are decomposed, `src/core/bannerBus.ts` and `src/core/themeBus.ts` exist as clean singletons, `src/utils/listNavigation.ts` (`computeListJump`) and `src/hooks/useTriggerNavigation.ts` handle L2/R2 jumps, `src/hooks/useGrabMoveOrder.ts` assigns stable `_rowKey`s for Queue Grab/Move, and `py_modules/contracts/settings.py` + `scripts/codegen.py` generate TypeScript types, Valibot validators, and `SETTINGS_META` automatically. Baseline checks are green (`pnpm run typecheck`: 0 errors, `pnpm run lint`: 0 errors, `pnpm test`: 40 files / 507 tests passing, `dist/index.js`: `1,012,183` bytes ≈ `988.5 KB`).

**Primary recommendation:** Build shared primitives first (`VirtualList`, `DeckifyErrorBoundary`, `SkeletonLoader`, `ActionLegendBar`, semantic CSS token layer, `bannerBus` dedup/priority, and `src/i18n/`), then wire them systematically across the 8 virtualized tabs, `DeckifyExpandedModal` (deferred active-tab mounting + leaf `ProgressScrubBar` clock), `DeckifyOverlay`, `TvSplitView`, and `QuickAccessMenu`, gated by Vitest unit tests, CI bundle/docs checks, and a new `scripts/cdp-tests/` verification suite.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Virtualized list rendering & focus pinning | Browser / Client (`src/shared/components/VirtualList.tsx`) | Tab components (`src/features/*`) | DOM virtualization, scroll offset, and D-pad focus restoration live purely in React CEF state. |
| Error isolation & skeleton loaders | Browser / Client (`DeckifyErrorBoundary`, `Skeletons`) | QAM / Overlay / Modal / TV | Prevents render exceptions in any panel from unmounting Steam's GamepadUI tree. |
| Notification dedup & priority | Browser / Client (`src/core/bannerBus.ts`) | Backend events (`main.py` -> `decky.emit`) | Cooldown window (`~4s`) and error-over-track priority belong at the UI presentation bus. |
| Semantic CSS theming & `--deckify-scale` | Browser / Client (`src/core/themeBus.ts` + CSS tokens) | `src/utils/accentTheme.ts` | Maps `--gp*` CSS Loader vars in CEF DOM; album-art extraction overrides only `--deckify-accent`. |
| Typed `useTranslation()` & locale detection | Browser / Client (`src/i18n/`) | Backend `SettingsV2` (`py_modules/contracts/settings.py`) | Runtime translation lookup & `Intl.PluralRules` run in browser; `ui_language` override persists in `SettingsV2`. |
| In-memory & disk cache bounds | Browser / Client (`imagePipeline.ts`) & Backend (`main.py`, `client.py`, `storage.py`) | — | Both sides hold caches: frontend Base64 LRU (`150`) and backend `_liked_cache` / `_LYRICS_CACHE` / disk SQLite WAL. |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@tanstack/react-virtual` | `3.14.32` (verified via `npm view`) | Headless 60fps list virtualization (`useVirtualizer`) | Supports `useFlushSync: false` for React 19, `getItemKey` for stable reordering, `overscan`, and `scrollToIndex(..., { behavior: "auto" })` `[VERIFIED: Context7 /tanstack/virtual, npm view]`. |
| `react` / `@decky/ui` | `19.x` / `^4.11.1` | SteamOS GamepadUI components & spatial nav | Provided by Decky Loader global runtime `[VERIFIED: package.json:32,35]`. |
| `valibot` | `^1.5.0` | Runtime RPC & settings schema validation | Already in `dependencies` and generated by `scripts/codegen.py` `[VERIFIED: package.json:53]`. |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `Intl.PluralRules` | Built-in Web API | Locale-aware pluralization (`zero`/`one`/`two`/`few`/`many`/`other`) | Inside `src/i18n/` zero-dependency translation engine `[VERIFIED: D-15]`. |
| `vitest` | `^5.1.0` | Unit & component testing | All new frontend primitives (`VirtualList`, `ErrorBoundary`, `bannerBus`, `i18n`, `imagePipeline`) `[VERIFIED: package.json:46]`. |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `@tanstack/react-virtual` | `react-window` / `react-virtuoso` | `react-window` lacks React 19 `useFlushSync: false` control and headless `@decky/ui` `Focusable` integration; `react-virtuoso` is heavier against the `1.50 MB` bundle budget. Locked by D-01. |
| Custom zero-dep `src/i18n/` | `i18next` + `react-i18next` | Adds ~45–60 KB to single-bundle `dist/index.js` and lacks zero-config compile-time TS key parity without extra plugins. Locked by D-15. |

**Installation:**
```bash
pnpm add @tanstack/react-virtual
```

**Version verification:**
- `npm view @tanstack/react-virtual version` → `3.14.32` (published `2026-12-03T14:03:06.919Z`, `weeklyDownloads: 49295808`).

## Package Legitimacy Audit

> Executed via `node "$env:USERPROFILE\.gemini\antigravity\gsd-core\bin\gsd-tools.cjs" query package-legitimacy check --ecosystem npm @tanstack/react-virtual`.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `@tanstack/react-virtual` (`3.14.32`) | npm | Latest patch `2026-12-03` (3 days old) | `49,295,808`/wk | `git+https://github.com/TanStack/virtual.git` (`postinstall: null`) | `SUS` (`reasons: ["too-new"]`) | Flagged — planner must add `checkpoint:human-verify` before installing |

**Packages removed due to [SLOP] verdict:** none.
**Packages flagged as suspicious [SUS]:** `@tanstack/react-virtual` [WARNING: flagged as suspicious (`too-new` because `3.14.32` was published `2026-12-03`) — verify before using.] — Note: it is the official TanStack Virtual package (49.3M weekly downloads, `TanStack/virtual` repo, no `postinstall` script) and is locked in `35-CONTEXT.md` D-01; per protocol, planner includes a `checkpoint:human-verify` gate before `pnpm add @tanstack/react-virtual`.

## Architecture Patterns

### System Architecture Diagram

```text
SteamOS / CSS Loader (--gp* vars) ──► Semantic CSS Tokens (--deckify-*) ◄── accentTheme.ts (L>=55% accent only)
                                                │
Steam LocalizationManager / navigator ──► src/i18n/ (useTranslation + Intl.PluralRules)
                                                │
Backend (SettingsV2.ui_language, Bounded Caches) ◄──► rpcClient.ts ──► Optimistic UI + Rollback
                                                                              │
  ┌───────────────────────────────────────────────────────────────────────────┴──────────────────────┐
  ▼                                                                                                  ▼
DeckifyOverlay / SilentBanner (pointerEvents: "none")                         DeckifyExpandedModal / TvSplitView / QAM
  ├── DeckifyErrorBoundary (silent)                                             ├── DeckifyErrorBoundary ("Try again" card)
  └── bannerBus (~4s dedup + error priority)                                    ├── Deferred Tab Mount (active tab only)
                                                                                ├── Leaf ProgressScrubBar (1Hz clock isolated)
                                                                                ├── VirtualList (@tanstack/react-virtual, useFlushSync:false)
                                                                                │     ├── Focus-pinned overscan + index restore
                                                                                │     └── Touch click + '•••' + Right-Click + X/Menu
                                                                                └── ActionLegendBar (A/B/X/Y/LB/RB/L2/R2)
```

### Recommended Project Structure
```text
src/
├── i18n/
│   ├── index.ts                 # createTranslator, useTranslation(), locale detection
│   ├── types.ts                 # TranslationSchema derived from en.ts
│   └── locales/
│       ├── en.ts                # Canonical English strings + plural forms
│       ├── nl.ts, de.ts, fr.ts, es.ts, ja.ts, zh-CN.ts, ko.ts, pt-BR.ts
├── core/
│   ├── bannerBus.ts             # Extended with ~4s dedup window & priority replacement
│   ├── themeBus.ts              # Extended with semantic CSS token injection & --deckify-scale
│   └── styles.ts                # Centralized semantic CSS variables + skeleton pulse keyframes
├── shared/components/
│   ├── VirtualList.tsx          # @tanstack/react-virtual wrapper (useFlushSync:false, focus pin)
│   ├── DeckifyErrorBoundary.tsx # Class ErrorBoundary (silent vs. compact "Try again" card)
│   ├── SkeletonLoader.tsx       # Fixed-height/aspect-ratio skeletons (row, card, lyrics)
│   └── ActionLegendBar.tsx      # Shared bottom controller button hint bar
scripts/
├── check-bundle-budget.mjs      # Enforces dist/index.js <= 1.50 MB (1,572,864 bytes)
├── check-docs-sync.mjs          # Verifies README*.md + site/index.html version, links, sections
└── cdp-tests/
    └── 16-phase35-frontend-ux.mjs # Semantic tokens, VirtualList, ErrorBoundary, screenshots
```

### Pattern 1: Focus-Pinned `VirtualList` with React 19 Compatibility (`UX-01`, `UX-04`)
**What:** Wrap `useVirtualizer` with `useFlushSync: false` `[VERIFIED: Context7 /tanstack/virtual]`, fixed `estimateSize`, stable `getItemKey` (e.g., `track._rowKey || track.uri || index`), and a **focus-pinned render window**: if `focusedIndex` falls outside `virtualizer.getVirtualItems()`, force-include `focusedIndex` (and optionally `focusedIndex ± 1`) in the rendered items so SteamOS GamepadUI spatial navigation never loses its active DOM node during fast scrolling or data updates.
**When to use:** All 8 long lists (`LikedSongsTab`, `PlaylistsTab`, `AlbumsTab`, `ArtistsTab`, `QueueTab`, `SearchTab`, `PodcastsTab` episode lists, `RecentTab`).
**Key mechanics:**
- **L2/R2 Jumps (D-04):** `computeListJump` returns `targetIndex` → call `virtualizer.scrollToIndex(targetIndex, { align: "center", behavior: "auto" })` → in `requestAnimationFrame` (post-commit), locate `[data-virtual-index="${targetIndex}"]` and call `.focus()` so GamepadUI focus lands immediately on the jumped row.
- **Queue Grab/Move (D-03):** Pass `getItemKey: (i) => stableTracks[i]._rowKey ?? i` so the grabbed row keeps its React identity across array swaps, and call `virtualizer.scrollToIndex(newIndex, { align: "auto", behavior: "auto" })` whenever the grabbed item moves.
- **Tab Switch & Sub-Modal Focus Restoration (D-02):** Store `lastFocusedIndexByTab: Record<ViewMode, number>` and `lastFocusedRowRef` in `DeckifyExpandedModal` parent state. When a sub-modal (`TrackActionModal`, `PlaylistPickerModal`, `GameEqModal`, `CollectionActionModal`, `JamQrModal`) closes or B-button is pressed, restore focus via `requestAnimationFrame` to the originating row ref/index.
- **Touch/Mouse Parity (D-05):** Row `onClick` plays immediately; an inline `'•••'` `InteractiveRow` button inside `flow-children="horizontal"` AND `onContextMenu` on the row open `TrackActionModal`.

### Pattern 2: Crash-Isolated Error Boundaries (`UX-03`)
**What:** React 19 still requires class components (`componentDidCatch` / `getDerivedStateFromError`) for Error Boundaries. Create `DeckifyErrorBoundary` with props:
- `mode: "silent" | "card"`
- `label?: string` (e.g., tab or section name)
- `resetKey?: string | number` (auto-resets error state when tab/track changes)
- `onError?: (error: Error, info: ErrorInfo) => void`
**Placement (D-06):**
1. `DeckifyOverlay` & `SilentBanner`: `mode="silent"` → returns `null` on error so gameplay is never covered by an error box.
2. `TvSplitView`: `mode="card"` → compact error card with `'Try again'` button + Exit TV button.
3. `DeckifyExpandedModal` active tab container: `mode="card"` keyed by `activeTab` (`resetKey={activeTab}`) so switching tabs or clicking `'Try again'` recovers cleanly.
4. `QuickAccessMenu` `PanelSection` blocks: `mode="card"` per major section (Player, Controls/Volume, Quick Actions) so a failure in one QAM section leaves the others usable.

### Pattern 3: Semantic CSS Variables & CSS Loader Compatibility (`UI-01`, `UI-02`)
**What:** Replace hardcoded background/text/z-index values with `--deckify-*` CSS custom properties mapped to SteamOS/CSS Loader `--gp*` variables with safe dark-theme fallbacks:
- `--deckify-bg: var(--gpSystemDarkestGrey, #0e141b)`
- `--deckify-surface: var(--gpSystemDarkGrey, rgba(255, 255, 255, 0.06))`
- `--deckify-surface-hover: var(--gpSystemLightGrey, rgba(255, 255, 255, 0.12))`
- `--deckify-text: var(--gpColor-White, #ffffff)`
- `--deckify-text-muted: var(--gpSystemLighterGrey, rgba(255, 255, 255, 0.65))`
- `--deckify-accent: #1DB954` (overridden by `themeBus.ts` when `steamos_blue` or `dynamic_album` is active — **only** accent, never backgrounds, per D-11)
- `--deckify-focus-ring: 2px solid var(--deckify-accent, #1DB954)` (high-contrast `L >= 55%` WCAG-clamped per D-12)
- `--deckify-z-overlay: 9999`, `--deckify-z-banner: 10000`, `--deckify-z-modal: 10100`
- `--deckify-scale: clamp(0.92, 1vw, 1.35)` (compact on 7" `1280x800` handheld, scaled up on `1080p/4K` `TvSplitView` per D-13)
Note: `DeckifyOverlay.test.tsx:210` and `SilentBanner.test.tsx:242` currently assert `zIndex` (`9999` / `10000`); when moving to `var(--deckify-z-overlay, 9999)` or CSS constants, update or preserve numeric fallback compatibility in tests as appropriate.

### Pattern 4: Notification Deduplication & Priority (`UX-05`)
**What:** Extend `src/core/bannerBus.ts` (`[VERIFIED: src/core/bannerBus.ts:1-42]`):
- Add optional `key?: string` and `priority?: "critical" | "normal" | "low"` (defaulting `"error"` tone to `"critical"`, track-change banners to `"low"`, user actions to `"normal"`).
- Track `recentKeys: Map<string, { at: number; priority: number }>` with `DEDUP_WINDOW_MS = 4000`.
- If the same `key` fires within `4000ms` with equal or lower priority, suppress duplicate emission (or replace if explicit `replace: true`).
- If a `"critical"`/`"error"` banner arrives while a `"low"` (track-change) banner is active, it immediately preempts/replaces it; conversely, a `"low"` track-change banner cannot preempt an active `"critical"` error banner within its cooldown.
- Mirror the same `~4s` key deduplication in a small `notifyToast(key, payload, priority)` wrapper around Decky `toaster.toast` for toast calls in `pluginRuntime.tsx` and `DeckifyExpandedModal.tsx`.

### Pattern 5: Typed Zero-Dep `useTranslation()` & `SettingsV2.ui_language` (`I18N-01`)
**What:**
1. Define `en.ts` as `const en = { ... } as const`, export `TranslationKey` (nested dot-paths or flat keys) and `TranslationDictionary` so TypeScript enforces 100% key parity across `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`.
2. Support `{{param}}` interpolation and `Intl.PluralRules(locale).select(count)` (`one` / `other` / `few` / `many`) for counts (tracks, minutes, bands).
3. Multi-source locale resolution for `'auto'`:
   - Steam client language (`SteamClient?.Settings?.GetCurrentLanguage` or `LocalizationManager?.m_rgLocalesToUse` / `window.LocalizationManager`): map Steam language names (`english -> en`, `dutch -> nl`, `german -> de`, `french -> fr`, `spanish -> es`, `latam -> es`, `japanese -> ja`, `schinese -> zh-CN`, `tchinese -> zh-CN`, `koreana -> ko`, `korean -> ko`, `brazilian -> pt-BR`, `portuguese -> pt-BR`)
   - Fallback to `navigator.language` prefix/tag match
   - Fallback to `'en'`
4. Add `ui_language: Annotated[Literal["auto", "en", "nl", "de", "fr", "es", "ja", "zh-CN", "ko", "pt-BR"], FieldMeta(...)] = "auto"` to `OverlaySettings` (or a settings domain) in `py_modules/contracts/settings.py` and run `pnpm run codegen` so `SETTINGS_META`, `src/contracts/types.ts`, and Valibot validators stay in sync.

### Pattern 6: Performance, Memory & Bundle Budgets (`PERF-01`, `PERF-02`)
- **Deferred Tab Mounting (D-19):** In `DeckifyExpandedModal.tsx`, render only the active tab component instead of keeping hidden tabs mounted. Keep `scrollOffsetByTab` and `lastFocusedIndexByTab` in `DeckifyExpandedModal` state/refs.
- **1Hz Clock Isolation (D-20):** Currently `DeckifyExpandedModal.tsx` calls `usePlaybackClock` at the modal root (`[VERIFIED: src/components/DeckifyExpandedModal.test.tsx:94-95]`) and passes `currentPositionMs` down, causing the entire modal + active tab list to re-render every 250ms–1000ms! Move `usePlaybackClock` (or subscribe to `PlaybackClockController` via `useSyncExternalStore` / local state) into `ProgressScrubBar` and `LyricsTab` / `TvSplitView` ticker leaf components so track lists and `Sidebar` never re-render on clock ticks.
- **Cache Bounds (D-21):**
  - `src/components/common/imagePipeline.ts:86`: Change `new ImageLruCache(200)` to `new ImageLruCache(150)` (matching D-21 `~150` covers) and add `clearImageCache()` for teardown/tests.
  - `main.py:161`: `_liked_cache: dict[str, tuple[float, bool]] = {}` is currently an unbounded plain dict! Replace with a bounded `OrderedDict` LRU (`max_entries=500`, `ttl=300s`) in `py_modules/domains/playback/controls.py` / `main.py`.
  - `py_modules/integrations/spotify/client.py:372-374`: `_LYRICS_CACHE` already has `_CACHE_MAX_ENTRIES = 100` (`OrderedDict`); add TTL eviction (`e.g. 3600s`) alongside `max_entries`.
  - `py_modules/core/storage.py:489-495`: Disk cache eviction already exists via `evict_cache` (`500 MB / 30d` cap).

### Anti-Patterns to Avoid
- **Never use `flushSync` in React 19 virtualizers:** Always pass `useFlushSync: false` to `useVirtualizer` (`[VERIFIED: Context7 /tanstack/virtual]`).
- **Never use `flow-children="row"`:** Always use `flow-children="horizontal"` on horizontal button strips (`[VERIFIED: GEMINI.md]`).
- **Never use Steam's `Spinner` or obfuscated Steam CSS classes:** `Spinner` renders oversized in Decky `v4.0.0-pre2`; Steam Beta ESModules overhauled internal CSS class names (`[VERIFIED: 35-CONTEXT.md:99]`).
- **Never use `pointerEvents: "auto"` on `DeckifyOverlay` or `SilentBanner`:** Must stay `pointerEvents: "none"` so touch/mouse passes through to games (`[VERIFIED: 35-CONTEXT.md:21]`).
- **Never keep `usePlaybackClock` at `DeckifyExpandedModal` root:** Causes 1Hz–4Hz full-modal re-renders.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| List virtualization & dynamic item measurement | Custom scroll windowing math | `@tanstack/react-virtual` (`useVirtualizer`) | Edge cases with variable heights, overscan, `scrollToIndex`, and React 19 batching. |
| Pluralization rules across 9 languages (CJK vs. Germanic vs. Romance) | `count === 1 ? singular : plural` | `Intl.PluralRules(locale)` | Japanese/Korean/Chinese have no plural inflection (`other`), while Romance/Germanic have `one`/`other`. |
| Settings schema & TypeScript/Valibot sync | Manual TS types + manual Python validation | `py_modules/contracts/settings.py` + `pnpm run codegen` | Single source of truth generates `settingsMeta.ts`, Valibot, and JSON schema automatically. |
| Dynamic album-art WCAG contrast math | Custom RGB luminance clamping | Existing `src/utils/accentTheme.ts` (`clampAccentHsl`) | Already implements `L >= 55%` clamping and 64-entry LRU cache (`[VERIFIED: src/utils/accentTheme.ts:89-97]`). |

## Common Pitfalls

### Pitfall 1: Focus Loss When Virtualized Rows Unmount
**What goes wrong:** In SteamOS GamepadUI, D-pad spatial navigation tracks the currently focused DOM element. If a focused row scrolls out of the overscan window and unmounts, focus drops to `<body>` or jumps to the sidebar.
**How to avoid:** Keep `focusedIndex` in `VirtualList` state and always include `focusedIndex` (and `focusedIndex - 1`, `focusedIndex + 1`) in the rendered index set even if outside `virtualizer.getVirtualItems()`.
**Warning signs:** Pressing D-pad Down rapidly in a 1,000-track playlist causes focus to jump back to the Sidebar.

### Pitfall 2: `usePlaybackClock` Re-rendering Virtualized Lists Every Second
**What goes wrong:** Passing `positionMs` as a prop from `DeckifyExpandedModal` to all children forces `VirtualList` and `Sidebar` to diff every second.
**How to avoid:** Isolate `usePlaybackClock` inside `ProgressScrubBar` and lyric/ticker leaf components.
**Warning signs:** React DevTools / profiler shows `LikedSongsTab` or `QueueTab` rendering 1–4 times per second while idle on a track.

### Pitfall 3: `DeckifyExpandedModal.tsx` ESLint & Size Limits
**What goes wrong:** `DeckifyExpandedModal.tsx` is already 3,048 lines (`[VERIFIED: read_file]` showed 3048 lines) with ESLint warnings for `max-lines-per-function` and `complexity`. Adding i18n, skeletons, Error Boundaries, and focus restoration inline will worsen maintainability.
**How to avoid:** Keep new UI primitives (`VirtualList`, `DeckifyErrorBoundary`, `SkeletonLoader`, `ActionLegendBar`) in `src/shared/components/` and `src/i18n/`, and extract focus/tab-state helpers cleanly.

### Pitfall 4: Optimistic Rollback Race Conditions
**What goes wrong:** User rapidly toggles Like twice; the first RPC fails and rolls back over the second optimistic state.
**How to avoid:** Use monotonic sequence counters (like `runtimeState.likeRequestSeq` already in `src/core/pluginRuntime.tsx:40`) so only the latest in-flight request can commit or roll back state.

### Pitfall 5: `SteamClient` / `LocalizationManager` Absent in Vitest / JSDOM
**What goes wrong:** Accessing `window.LocalizationManager` or `SteamClient` directly without optional chaining crashes unit tests.
**How to avoid:** Guard all Steam global reads with `typeof window !== "undefined"` and optional chaining (`?.`), falling back cleanly to `navigator.language` and `"en"`.

## Code Examples

### `@tanstack/react-virtual` with `useFlushSync: false` and Focus Pinning
```typescript
// Source: Context7 /tanstack/virtual (useFlushSync: false, scrollToIndex)
import { useVirtualizer } from "@tanstack/react-virtual";

const virtualizer = useVirtualizer({
  count: items.length,
  getScrollElement: () => parentRef.current,
  estimateSize: () => rowHeight,
  overscan: 6,
  useFlushSync: false,
  getItemKey: (index) => getRowKey(items[index], index),
});

// Ensure focusedIndex stays mounted even if scrolled outside virtual window
const virtualItems = virtualizer.getVirtualItems();
const renderedSet = new Set(virtualItems.map((v) => v.index));
if (focusedIndex >= 0 && focusedIndex < items.length && !renderedSet.has(focusedIndex)) {
  // Render focusedIndex at its virtualizer offset (focusedIndex * rowHeight)
}
```

### `bannerBus.ts` Key Deduplication & Priority Replacement
```typescript
// Source: Extension of src/core/bannerBus.ts:14-30
export type BannerPriority = "critical" | "normal" | "low";
const PRIORITY_RANK: Record<BannerPriority, number> = { low: 0, normal: 1, critical: 2 };
const DEDUP_WINDOW_MS = 4000;
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `QueueTab` `stableTracks.slice(0, 40)` (`src/features/playback/QueueTab.tsx:99`) | Full list via `VirtualList` (`@tanstack/react-virtual`, `useFlushSync: false`) | Phase 35 | Unlocks 1,000+ track playlists/liked songs/queues at 60fps. |
| Unbounded `main.py` `_liked_cache: dict` (`main.py:161`) | Bounded `OrderedDict` LRU + TTL eviction | Phase 35 | Prevents memory growth over multi-hour sessions. |
| Hardcoded English strings & `zIndex: 9999/10000` | Typed `useTranslation()` (9 locales) + `--deckify-*` semantic CSS tokens | Phase 35 | Full SteamOS locale support + CSS Loader theme compatibility. |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Steam Beta / Decky `v4.0.0-pre*` exposes `--gpSystemDarkestGrey`, `--gpSystemDarkGrey`, `--gpColor-White` CSS variables in GamepadUI | Architecture Patterns (Semantic CSS) | Mitigated: every `--deckify-*` token includes an explicit dark-theme fallback value (`var(--gp..., #fallback)`), so missing `--gp*` vars degrade cleanly without visual breakage. |
| A2 | `SteamClient.Settings.GetCurrentLanguage` or `LocalizationManager` returns Steam language identifiers (`schinese`, `brazilian`, `dutch`, etc.) | Architecture Patterns (i18n) | Mitigated: multi-source detection falls back to `navigator.language` and then `"en"`, plus manual `ui_language` override in `SettingsTab`. |

## Open Questions (RESOLVED)

1. **Where should `ui_language` live in `SettingsV2`?** — **RESOLVED**
   - What we know: `SettingsV2` has 6 domain dataclasses (`audio`, `overlay`, `playback`, `features`, `chords`, `soundtracks`) in `py_modules/contracts/settings.py:296-306`, and `V1_TO_V2_MAP` auto-maps flat keys (`[VERIFIED: py_modules/contracts/settings.py:318-321]`).
   - **RESOLVED:** Place `ui_language` in `OverlaySettings` (which already holds UI/theme/hints like `accent_theme` and `show_controller_hints`) so no new top-level SettingsV2 domain is needed (wired in `35-03-PLAN.md` Task 1).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Rollup build, Vitest, CI scripts | ✓ | `v25.1.0` | — |
| pnpm | Package install & scripts | ✓ | `10.28.0` | — |
| Python (`py`) | `scripts/codegen.py`, `unittest` | ✓ | `3.14.0` | — |
| `@tanstack/react-virtual` | `VirtualList` | Needs `pnpm add` | `3.14.32` (npm) | Gate behind `checkpoint:human-verify` (`SUS: too-new`) |
| Steam Machine (CDP/SSH) | `scripts/cdp-tests/16-phase35-frontend-ux.mjs` | Optional (live verify) | — | Run during `/gsd-verify-work` via `steam-machine-test` skill |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Frontend Framework | Vitest `5.1.0` (`pnpm test`) |
| Backend Framework | Python `unittest` (`py -m unittest discover -s tests -p "test_*.py"`) |
| Typecheck & Lint | `pnpm run typecheck` (`tsc --noEmit`), `pnpm run lint` (`eslint src/`), `pnpm run codegen:check` |
| Live E2E / CDP | `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| UX-01 | `VirtualList` (`useFlushSync: false`), focus pinning, L2/R2 `scrollToIndex`, Queue `_rowKey` | unit | `pnpm vitest run src/shared/components/VirtualList.test.tsx` | ❌ Wave 0 |
| UX-02 | Fixed-size skeletons + optimistic rollback on RPC failure | unit | `pnpm vitest run src/shared/components/SkeletonLoader.test.tsx` | ❌ Wave 0 |
| UX-03 | `DeckifyErrorBoundary` silent mode (Overlay) & `'Try again'` reset (Modal/QAM/TV) | unit | `pnpm vitest run src/shared/components/DeckifyErrorBoundary.test.tsx` | ❌ Wave 0 |
| UX-04 | Touch/mouse click + `'•••'` + `onContextMenu` + Overlay `pointerEvents: "none"` | unit | `pnpm vitest run src/components/DeckifyOverlay.test.tsx src/components/common/InteractiveRow.test.tsx` | ✅ |
| UX-05 | `bannerBus.ts` `~4s` key deduplication & error-over-track priority | unit | `pnpm vitest run src/core/bannerBus.test.ts` | ❌ Wave 0 |
| UI-01, UI-02 | Semantic `--deckify-*` tokens, `--deckify-scale`, `ActionLegendBar`, no hardcoded Steam classes | unit + CDP | `pnpm vitest run src/shared/components/ActionLegendBar.test.tsx` + `scripts/cdp-tests/16-phase35-frontend-ux.mjs` | ❌ Wave 0 |
| PERF-01, PERF-02 | `dist/index.js <= 1.50 MB`, `imagePipeline` LRU(150), bounded Python `_liked_cache` + TTL | unit + script | `node scripts/check-bundle-budget.mjs` + `pnpm vitest run src/components/common/DeckifyImage.test.ts` + `py -m unittest` | ❌ Wave 0 (budget script) / ✅ (LRU & py) |
| I18N-01 | `useTranslation()` 9-locale key parity, `Intl.PluralRules`, locale detection, `ui_language` codegen, docs sync | unit + script | `pnpm vitest run src/i18n/i18n.test.ts` + `node scripts/check-docs-sync.mjs` + `pnpm run codegen:check` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `pnpm run typecheck && pnpm run lint && pnpm test`
- **Per wave merge:** `pnpm run build && node scripts/check-bundle-budget.mjs && node scripts/check-docs-sync.mjs && pnpm run codegen:check && py -m unittest discover -s tests -p "test_*.py"`
- **Phase gate:** Full suite green + `scripts/steam-cdp-verify.mjs` on live Steam Machine before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `src/shared/components/VirtualList.test.tsx` — covers `UX-01` (`useFlushSync: false`, focus-pinned overscan, `scrollToIndex`)
- [ ] `src/shared/components/DeckifyErrorBoundary.test.tsx` — covers `UX-03` (silent overlay vs. `'Try again'` card)
- [ ] `src/shared/components/SkeletonLoader.test.tsx` — covers `UX-02`
- [ ] `src/shared/components/ActionLegendBar.test.tsx` — covers `UI-01`
- [ ] `src/core/bannerBus.test.ts` — covers `UX-05` (`~4s` dedup + priority)
- [ ] `src/i18n/i18n.test.ts` — covers `I18N-01` (9 locales, plurals, Steam locale mapping)
- [ ] `scripts/check-bundle-budget.mjs` & `scripts/check-docs-sync.mjs` — covers `PERF-01` & `I18N-01` CI gates
- [ ] `scripts/cdp-tests/16-phase35-frontend-ux.mjs` — covers `UI-01`, `UI-02`, `UX-01`, `UX-03` on live Steam Machine

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | No auth changes in Phase 35 |
| V3 Session Management | no | No session/token changes |
| V4 Access Control | no | No privilege boundary changes |
| V5 Input Validation | yes | `ui_language` validated via `SettingsV2` `Literal[...]` + generated Valibot strict schema (`scripts/codegen.py`); `DeckifyImage` retains `data:` / `127.0.0.1` URL guards |
| V6 Cryptography | no | No crypto operations |

### Known Threat Patterns for React 19 + Steam CEF

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| External image URL bypass / CSP violation | Information Disclosure / Tampering | All artwork continues to flow through `DeckifyImage` / `imagePipeline.ts` Base64 proxy; `SilentBanner` uses `resolveSafeCoverUrl` (`data:` / `127.0.0.1` only). |
| Unbounded in-memory caches causing CEF OOM | Denial of Service | Cap `ImageLruCache` at `150` entries, `_liked_cache` at `500` entries + TTL, `_LYRICS_CACHE` at `100` entries + TTL. |
| React render exception crashing Steam Big Picture UI | Denial of Service | `DeckifyErrorBoundary` isolates Overlay, TV, QAM, and Modal tabs. |

## Sources

### Primary (HIGH confidence)
- Context7 `/tanstack/virtual` — `useVirtualizer`, `useFlushSync: false` for React 19 compatibility, `scrollToIndex`, `getItemKey`, `overscan`
- `npm view @tanstack/react-virtual` — version `3.14.32` (published `2026-12-03`)
- Direct codebase inspection (`src/core/bannerBus.ts`, `src/core/themeBus.ts`, `src/components/common/imagePipeline.ts`, `src/hooks/usePlaybackClock.ts`, `src/hooks/useTriggerNavigation.ts`, `src/utils/listNavigation.ts`, `src/utils/accentTheme.ts`, `py_modules/contracts/settings.py`, `main.py`, `py_modules/integrations/spotify/client.py`, `scripts/codegen.py`, `scripts/build-cdp-bundle.mjs`)

### Secondary (MEDIUM confidence)
- `gsd-tools.cjs query package-legitimacy check` — `@tanstack/react-virtual` metadata (`49,295,808` weekly downloads, `TanStack/virtual` repo, `SUS: too-new` due to `2026-12-03` patch release)
- `.planning/graphs/graph.json` (`graphify status`: `exists: true`, `stale: true`, `age_hours: 77` — semantic relationships treated as approximate; verified against source files)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — `@tanstack/react-virtual` `3.14.32` verified via Context7 and npm registry; existing codebase hooks/contracts verified directly.
- Architecture: HIGH — All integration points (`bannerBus`, `themeBus`, `imagePipeline`, `usePlaybackClock`, `SettingsV2`, `codegen.py`) read and verified in-repo.
- Pitfalls: HIGH — React 19 `useFlushSync: false`, 1Hz clock re-render isolation, and `_liked_cache` unbounded dict directly observed.

**Research date:** 2026-12-06
**Valid until:** 2027-01-05 (30 days for stable frontend/architecture patterns)
