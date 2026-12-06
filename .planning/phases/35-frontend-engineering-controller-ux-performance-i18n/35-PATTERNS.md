# Phase 35: Frontend Engineering, Controller UX, Performance & i18n - Pattern Map

**Mapped:** 2026-12-06
**Files analyzed:** 24 new/modified file groups
**Analogs found:** 22 / 24 (2 net-new domains: `src/i18n/` and `DeckifyErrorBoundary`)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `src/shared/components/VirtualList.tsx` | component | transform / scroll-window | `src/features/playback/QueueTab.tsx` + `src/hooks/useTriggerNavigation.ts` | role-match |
| `src/shared/components/DeckifyErrorBoundary.tsx` | component | event-driven (React error boundary) | `src/components/common/OfflineStatusUI.tsx` | role-match (net-new class component) |
| `src/shared/components/SkeletonLoader.tsx` | component | transform (presentational) | `src/components/common/InteractiveRow.tsx` | exact |
| `src/shared/components/ActionLegendBar.tsx` | component | event-driven (controller hints) | `src/components/common/InteractiveRow.tsx` | exact |
| `src/core/styles.ts` | config / utility | transform (CSS token sheet) | `src/core/themeBus.ts` | exact |
| `src/core/themeBus.ts` | service / pub-sub | event-driven | `src/core/themeBus.ts` | exact |
| `src/core/bannerBus.ts` | service / pub-sub | event-driven | `src/core/bannerBus.ts` | exact |
| `src/components/common/imagePipeline.ts` | service / cache | request-response + LRU | `src/components/common/imagePipeline.ts` | exact |
| `src/components/common/InteractiveRow.tsx` | component | event-driven (focus/click) | `src/components/common/InteractiveRow.tsx` | exact |
| `src/components/common/TrackRowItem.tsx` | component | event-driven (row actions) | `src/components/common/TrackRowItem.tsx` | exact |
| `src/app/modal/DeckifyExpandedModal.tsx` | component (root) | request-response + state | `src/app/modal/DeckifyExpandedModal.tsx` | exact |
| `src/app/overlay/DeckifyOverlay.tsx` | component | event-driven (HUD) | `src/app/overlay/DeckifyOverlay.tsx` | exact |
| `src/app/qam/QuickAccessMenu.tsx` | component | request-response + QAM | `src/app/qam/QuickAccessMenu.tsx` | exact |
| `src/features/library/*.tsx` & `src/features/playback/QueueTab.tsx` | component (tabs) | CRUD / virtualized list | `src/features/library/LikedSongsTab.tsx`, `src/features/playback/QueueTab.tsx` | exact |
| `src/hooks/usePlaybackClock.ts` | hook | streaming / 1Hz ticker | `src/hooks/usePlaybackClock.ts` | exact |
| `src/i18n/index.ts`, `types.ts`, `locales/*.ts` | utility / i18n | transform (lookup + plural) | `src/core/themeBus.ts` (zero-dep singleton) | role-match (net-new i18n) |
| `py_modules/contracts/settings.py` | config / contract | CRUD (SSOT schema) | `py_modules/contracts/settings.py` | exact |
| `main.py` & `py_modules/integrations/spotify/client.py` | service / cache | CRUD + TTL/LRU | `py_modules/integrations/spotify/client.py` | exact |
| `scripts/check-bundle-budget.mjs` & `scripts/check-docs-sync.mjs` | utility / CI | file-I/O | `scripts/check_decky_compliance.py` | role-match |
| `scripts/cdp-tests/16-phase35-frontend-ux.mjs` | test (CDP E2E) | event-driven | `scripts/cdp-tests/15-phase32-contracts-fsm.mjs` | exact |
| `src/shared/components/*.test.tsx`, `src/core/bannerBus.test.ts`, `src/i18n/i18n.test.ts` | test (Vitest) | unit | `src/components/common/InteractiveRow.test.tsx` | exact |

---

## Pattern Assignments

### `src/shared/components/VirtualList.tsx` (component, scroll-window)

**Analog:** `src/features/playback/QueueTab.tsx` (lines 61-118) + `src/hooks/useTriggerNavigation.ts` (lines 1-90)

**Note on canonical paths:** `src/shared/components/InteractiveRow.tsx` and `src/shared/components/TrackRowItem.tsx` are 1-line re-exports pointing to `src/components/common/InteractiveRow.tsx` and `src/components/common/TrackRowItem.tsx`. New Phase 35 primitives (`VirtualList`, `DeckifyErrorBoundary`, `SkeletonLoader`, `ActionLegendBar`) live directly in `src/shared/components/` per `35-RESEARCH.md`.

**Imports & `@decky/ui` Focusable pattern** (`src/features/playback/QueueTab.tsx` lines 1-8, 94-98):
```typescript
import { Focusable } from "@decky/ui";
import { useVirtualizer } from "@tanstack/react-virtual";
```
- Pass `useFlushSync: false` to `useVirtualizer` for React 19 compatibility (`D-01`).
- Keep `overscan: 6` (within `5`–`8` range) and always force-render `focusedIndex` (plus `focusedIndex - 1`, `focusedIndex + 1`) if outside `virtualizer.getVirtualItems()` so GamepadUI spatial focus never drops (`D-02`).
- Use `getItemKey: (index) => items[index]?._rowKey ?? items[index]?.uri ?? index` for Queue Grab/Move (`D-03`).
- For L2/R2 jumps (`D-04`), call `virtualizer.scrollToIndex(targetIndex, { align: "center", behavior: "auto" })` and transfer focus post-commit via `requestAnimationFrame` to `[data-virtual-index="${targetIndex}"]`.

---

### `src/shared/components/InteractiveRow.tsx` & `TrackRowItem.tsx` (component, event-driven)

**Analog:** `src/components/common/InteractiveRow.tsx` (lines 1-95) & `src/components/common/TrackRowItem.tsx` (lines 25-98)

**Focus Halo & Semantic Tokens pattern** (`src/components/common/InteractiveRow.tsx` lines 4-15):
```typescript
export function focusHalo(focused: boolean) {
  return {
    boxShadow: focused
      ? "0 0 0 2px #fff, 0 0 12px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.7)"
      : "none",
    transform: focused ? "scale(1.02)" : "scale(1)",
    transition: "box-shadow 0.1s ease, transform 0.1s ease",
    position: "relative" as const,
    zIndex: focused ? 2 : 0,
    outline: "none",
  };
}
```
- Upgrade `outline` / `boxShadow` to use `var(--deckify-focus-ring)` (`2px solid`, WCAG `L >= 55%` clamped) per `D-12`.
- Keep `flow-children="horizontal"` on row controls (`TrackRowItem.tsx` inline buttons, `lines 62-97`) — **never** `flow-children="row"`.
- Add inline `'•••'` button (`minHeight: 44` touch target per `35-UI-SPEC.md`) and `onContextMenu` handler opening `TrackActionModal` (`D-05`).

---

### `src/core/bannerBus.ts` (service / pub-sub, event-driven)

**Analog:** `src/core/bannerBus.ts` (lines 1-42)

**Current pub/sub pattern** (lines 1-30):
```typescript
export type BannerTone = "accent" | "error" | "neutral";

export interface BannerPayload {
  id: number;
  text: string;
  secondaryText?: string;
  imageUrl?: string | null;
  tone?: BannerTone;
}

const subscribers = new Set<(banner: BannerPayload) => void>();
let seq = 0;
```
- Extend `BannerPayload` with optional `key?: string`, `priority?: "critical" | "normal" | "low"`, and `replace?: boolean`.
- Enforce `DEDUP_WINDOW_MS = 4000` (`D-09`) keyed by `key ?? `${tone}:${text}``; suppress duplicate emissions within `4000ms` unless `replace: true` or higher priority (`critical` > `normal` > `low`).
- Export `resetBannerBusForTests()` (already at line 39) clearing `recentKeys` as well as `subscribers` and `seq`.

---

### `src/core/themeBus.ts` & `src/core/styles.ts` (service / config, event-driven)

**Analog:** `src/core/themeBus.ts` (lines 25-36, 115-124)

**CSS Variable Injection pattern** (`src/core/themeBus.ts` lines 25-36):
```typescript
function applyCssVariables(accent: AccentColor, suspended: boolean): void {
  if (typeof document === "undefined" || !document.documentElement?.style) {
    return;
  }
  const style = document.documentElement.style;
  style.setProperty("--deckify-accent", accent.hex);
  style.setProperty("--deckify-accent-rgb", accent.rgb);
  style.setProperty(
    "--deckify-accent-transition",
    suspended ? "none" : ACCENT_TRANSITION_NORMAL,
  );
}
```
- Centralize `--deckify-bg`, `--deckify-surface`, `--deckify-surface-hover`, `--deckify-text`, `--deckify-text-muted`, `--deckify-focus-ring`, `--deckify-z-overlay`, `--deckify-z-banner`, `--deckify-z-modal`, and `--deckify-scale: clamp(0.875, 1vw, 1.35)` mapped to SteamOS/CSS Loader `--gp*` variables with dark-theme fallbacks (`D-10`, `D-13`).
- `accentTheme.ts` (`syncThemeFromState`) overrides **only** `--deckify-accent` / `--deckify-accent-rgb`, never backgrounds (`D-11`).

---

### `src/components/common/imagePipeline.ts` (service / cache, LRU)

**Analog:** `src/components/common/imagePipeline.ts` (lines 5-41, 86-95)

**LRU Cache pattern** (lines 5-28, 86):
```typescript
export class ImageLruCache {
  private map = new Map<string, string>();
  constructor(private capacity: number = 200) {}
  // ...
}
export const imgMemoryCache = new ImageLruCache(200);
```
- Change `new ImageLruCache(200)` to `new ImageLruCache(150)` (`D-21`) and expose `clearImageCache()` (calling `imgMemoryCache.clear()` and `imgPending.clear()`) for modal/overlay unmount & tests.

---

### `src/hooks/usePlaybackClock.ts` (hook, streaming 1Hz ticker)

**Analog:** `src/hooks/usePlaybackClock.ts` (lines 46-90)

**Controller subscription pattern** (lines 82-90):
```typescript
  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
```
- Move `usePlaybackClock` consumption out of `DeckifyExpandedModal.tsx` root into leaf components (`ProgressScrubBar` / `LyricsTab` / `TvSplitView` ticker) so track lists and `Sidebar` do not re-render every 250ms–1000ms (`D-20`).

---

### `src/app/overlay/DeckifyOverlay.tsx` (component, event-driven HUD)

**Analog:** `src/app/overlay/DeckifyOverlay.tsx` (lines 40-65, 340-410)

- Keep `pointerEvents: "none"` on `DeckifyOverlay` and `SilentBanner` root containers (`D-05`).
- Wrap in `<DeckifyErrorBoundary mode="silent">` so render errors hide cleanly over gameplay (`D-06`).
- Clean up all timers/listeners in `useEffect` return functions (`D-21`).

---

### `py_modules/contracts/settings.py` (config / contract, SSOT)

**Analog:** `py_modules/contracts/settings.py` (lines 102-145)

**Annotated `FieldMeta` pattern** (lines 108-114):
```python
    overlay_position: Annotated[
        Literal["top-left", "top-right", "bottom-left", "bottom-right"],
        FieldMeta(
            options=("top-left", "top-right", "bottom-left", "bottom-right"),
            description="In-game overlay screen corner",
        ),
    ] = "top-right"
```
- Add `ui_language: Annotated[Literal["auto", "en", "nl", "de", "fr", "es", "ja", "zh-CN", "ko", "pt-BR"], FieldMeta(options=(...), description="UI display language ('auto' follows SteamOS)")] = "auto"` to `OverlaySettings`, then run `pnpm run codegen` (`D-16`).

---

### `main.py` & `py_modules/integrations/spotify/client.py` (service / cache, LRU + TTL)

**Analog:** `main.py` (line 161) & `py_modules/integrations/spotify/client.py` (lines 372-374)

- Replace `main.py:161` `_liked_cache: dict[str, tuple[float, bool]] = {}` with a bounded `OrderedDict` LRU (`max_entries=500`, `ttl=300.0`) (`D-21`).
- Add TTL eviction alongside `_CACHE_MAX_ENTRIES = 100` in `client.py` `_LYRICS_CACHE`.

---

### `scripts/cdp-tests/16-phase35-frontend-ux.mjs` (test, CDP E2E)

**Analog:** `scripts/cdp-tests/15-phase32-contracts-fsm.mjs` (lines 1-32)

**Module export pattern** (`15-phase32-contracts-fsm.mjs` lines 1-10):
```javascript
export const name = "15-phase32-contracts-fsm";

export async function run(ctx) {
  await ctx.ensureQamDeckifyOpen();
  const qamCheck = await ctx.checkBodyText("qam", { ... });
```
- Bundle via `node scripts/build-cdp-bundle.mjs` (`package.json` `cdp:bundle`) before running `scripts/steam-cdp-verify.mjs` (`D-14`).

---

### `src/shared/components/*.test.tsx`, `src/core/bannerBus.test.ts`, `src/i18n/i18n.test.ts` (test, Vitest)

**Analog:** `src/components/common/InteractiveRow.test.tsx` (lines 1-45)

**Mocking pattern** (`InteractiveRow.test.tsx` lines 3-25):
```typescript
vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: any) => ({ type: "Focusable", props: { children, ...props } }),
}));
```
- Vitest runs in Node/JSDOM without Steam globals (`SteamClient`, `LocalizationManager`); guard all Steam global reads with `typeof window !== "undefined"` and optional chaining (`?.`).

---

## Shared Patterns

### Error Handling & Optimistic Rollback
**Source:** `src/core/pluginRuntime.tsx` (line 40 `likeRequestSeq`) & `src/core/coalesce.ts`
**Apply to:** `DeckifyExpandedModal.tsx`, `QuickAccessMenu.tsx`, `LikedSongsTab.tsx`, `QueueTab.tsx`
- Use monotonic sequence counters (`likeRequestSeq` pattern) to prevent stale RPC failures from rolling back newer optimistic UI updates (`D-08`).
- Surface failures through `bannerBus` / `notifyToast` with `~4s` key deduplication (`D-09`).

### GamepadUI Spatial Navigation & Focus Restoration
**Source:** `src/components/common/InteractiveRow.tsx`, `src/hooks/useTriggerNavigation.ts`, `src/app/modal/DeckifyExpandedModal.tsx`
**Apply to:** All 8 virtualized tabs + 5 sub-modals (`TrackActionModal`, `PlaylistPickerModal`, `GameEqModal`, `CollectionActionModal`, `JamQrModal`)
- Horizontal button groups strictly use `flow-children="horizontal"` (never `"row"`).
- Sub-modals restore focus to the originating row ref/index on close/B-button (`D-02`).

### Semantic CSS Variables & `--deckify-scale`
**Source:** `src/core/styles.ts` + `src/core/themeBus.ts`
**Apply to:** `DeckifyExpandedModal`, `DeckifyOverlay`, `SilentBanner`, `TvSplitView`, `QuickAccessMenu`, `ActionLegendBar`, `SkeletonLoader`
- Zero hardcoded internal Steam CSS class names or Webpack `findModule` calls (`D-10`).
- All z-index, background, surface, text, accent, and focus-ring styles read `--deckify-*` custom properties.

---

## No Analog Found

Files with no close codebase analog (use `35-RESEARCH.md` and `35-UI-SPEC.md` patterns):

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `src/i18n/index.ts`, `types.ts`, `locales/*.ts` | utility / i18n | transform | Zero-dependency typed `useTranslation()` + `Intl.PluralRules` + Steam `LocalizationManager` mapping is net-new in Phase 35. |
| `src/shared/components/DeckifyErrorBoundary.tsx` | component | event-driven | No React class `ErrorBoundary` (`getDerivedStateFromError` / `componentDidCatch`) exists in `src/` yet. |

---

## Metadata

**Analog search scope:** `src/`, `py_modules/contracts/`, `main.py`, `scripts/`
**Files scanned:** 140+ tracked files via `git ls-files`; 14 primary analogs read directly
**Pattern extraction date:** 2026-12-06
