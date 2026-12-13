# Phase 35: Frontend Engineering, Controller UX, Performance & i18n - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-06
**Phase:** 35-frontend-engineering-controller-ux-performance-i18n
**Areas discussed:** Virtualisatie & D-pad focus, Error Boundaries/skeletons/bannerBus, CSS Loader theming & schaling, Typed i18n & docs-sync, Performance & bundle/RAM-budgetten, Aanvullende UX/React19/CDP/Modal/Queue details

---

## Virtualisatie & D-pad focus

| Question | Selected Option |
|----------|-----------------|
| Welke lijsten virtualiseren met `@tanstack/react-virtual`? | Alle lange track/item-lijsten via één gedeelde `VirtualList`-wrapper |
| D-pad focusbehoud bij scrollen en terugkeren uit sub-modal? | Focus-pinned overscan + herstel laatste gefocuste index per tab |
| Touchscreen en muis/toetsenbord (`UX-04`) naast D-pad? | Tap/klik speelt direct af; subtiele inline `'•••'` actieknop (of rechtsklik) opent `TrackActionModal` |
| Scrollgedrag bij L2/R2 trigger-sprongen? | Directe `scrollToIndex` (`behavior: 'auto'`) met focus-overdracht na commit |

**Notes:** Vooraf zijn ook de nieuwste SteamOS 3.9.6/3.9.7 Beta en Decky Loader `v4.0.0-pre1`/`v4.0.0-pre2` release notes en commits onderzocht; Deckify gebruikt geen interne Steam CSS-classnamen, Webpack-globals of Steam's `Spinner`.

---

## Error Boundaries, skeletons & bannerBus

| Question | Selected Option |
|----------|-----------------|
| Fallback UI bij crash van individueel paneel? | `DeckifyOverlay` verbergt stil; Modal/QAM/`TvSplitView` tonen compacte kaart met `'Opnieuw proberen'`-knop |
| Vormgeving skeleton loading states (`UX-02`)? | Vaste hoogte/aspect-ratio skeletons per viewtype met subtiele CSS-pulse (geen Steam `Spinner`) |
| `bannerBus.ts` + `toaster` deduplicatie & prioriteit (`UX-05`)? | Cooldown/dedup-venster (`~4s` per sleutel) + recente vervangt oudere; fouten krijgen voorrang op track-wissels |
| Optimistische UI-updates bij RPC-falen? | Directe optimistische update; bij RPC-fout of timeout terugrollen + fout-banner/toast voor die actie |

---

## CSS Loader theming & schaling

| Question | Selected Option |
|----------|-----------------|
| Samenwerking CSS Loader-thema's en `accentTheme.ts`? | Standaard volgt Deckify SteamOS/CSS Loader; Dynamic Album-Art Accent overschrijft alleen accent (niet achtergronden) |
| Standaardiseren van kleuren en z-indexen (`UI-02`)? | Gecentraliseerde `--deckify-*` tokens gekoppeld aan Steam `--gp*` met veilige fallbacks |
| Standaardiseren van A/B/X/Y/LB/RB-knoplegenden (`UI-01`)? | Gedeelde `ActionLegendBar`-component met context-specifieke hints per tab/focus |
| Schaling 7" Handheld (`1280x800`) vs. 1080p/4K TV (`TvSplitView`)? | Responsieve `--deckify-scale` tokens (`clamp`) voor compacte Handheld en grotere 10-foot TV-typografie |

---

## Typed i18n (`useTranslation`) & docs-sync

| Question | Selected Option |
|----------|-----------------|
| Ondersteunde talen in `v0.8.0-beta.3`? | Alle 9 grote SteamOS-talen (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) |
| Taalselectie-mechanisme? | `'Auto (SteamOS/Decky)'` standaard + handmatige override in `SettingsTab` (`SettingsV2`) |
| Sleutel-pariteit tussen alle 9 talen? | Compile-time TypeScript check (elke key uit `en` verplicht) + runtime fallback naar `en` |
| CI docs-sync check voor READMEs & `site/index.html`? | Versie-sync (`package.json`/`plugin.json`), geldige relatieve links/images en aanwezigheid van kernsecties |
| Scope van vertalingen? | Alles inclusief geavanceerde audio/DSP-termen volledig vertalen in elke taal |
| Enkelvoud/meervoud & datum/getal-formattering? | Compacte plural-helper met `Intl.PluralRules` + locale-aware datum/getal-formattering |
| Inhoudelijke update READMEs & `site/index.html`? | Ja — inhoudelijk bijwerken naar `v0.8.0-beta.3` en borgen met CI-check |

---

## Performance & bundle/RAM-budgetten

| Question | Selected Option |
|----------|-----------------|
| Bundle-budget `dist/index.js` (`PERF-01`, huidig `988.5 KB`)? | Ruimer budget van `1.50 MB` zonder extra bundle-optimalisaties |
| Tab-mounting in `DeckifyExpandedModal`? | Deferred mounting (alleen actieve tab mounten) met behoud van scroll/focus-positie in parent state |
| Geheugenlekken & `imagePipeline.ts` RAM-cap (`PERF-02`)? | Strikte LRU-cap (`~150` Base64 covers in RAM) + expliciete unmount-cleanup van listeners/timers/refs |
| Python in-memory caches (`PERF-02`)? | Begrenzen met `max-entries` + TTL-eviction naast `500 MB / 30d` schijf-cap |

---

## Aanvullende Verdieping (React 19, Locale, CDP, WCAG, Modals, QAM, Queue & Tests)

| Topic | Selected Option |
|-------|-----------------|
| 1Hz `usePlaybackClock` re-renders | Klok-ticks (`positionMs`) isoleren in eigen leaf-component (`ProgressScrubBar` / ticker) |
| SteamOS locale-detectie | Multi-source: Steam `LocalizationManager`/`SteamClient` (`schinese`→`zh-CN`, `brazilian`→`pt-BR`, etc.) → `navigator.language` → `'en'` |
| CDP visuele verificatie (`UI-02`) | Modulaire CDP-test in `scripts/cdp-tests/` voor CSS-tokens, geen Steam-classes, `VirtualList`, ErrorBoundary en screenshots |
| WCAG focus-indicatoren | `--deckify-focus-ring` (2px outline, `L>=55%` WCAG-clamp) ongeacht CSS Loader-thema |
| Sub-modal focus-trap & herstel | Bronrij ref/index bewaren, focus trappen in modal, exact herstellen bij sluiten/B-knop |
| Karaoke-typografie (`LyricsTab`/`TvSplitView`) | Actieve regel gecentreerd + grotere `--deckify-scale` in `TvSplitView`, WCAG-leesbare gedimde regels |
| QAM & Decky `v4.0.0` compatibiliteit | Binnen `@decky/ui` `PanelSection`/`PanelSectionRow` met `ErrorBoundary` en `flow-children="horizontal"` |
| `SettingsV2` `ui_language` opslag | Toevoegen aan `py_modules/contracts/settings.py` + `pnpm run codegen` |
| `QueueTab` Grab/Move + `VirtualList` | Stabiele `_rowKey` als `getItemKey` + automatische `scrollToIndex` tijdens verplaatsen |
| `DeckifyOverlay` `pointerEvents` | Strikt `pointerEvents: "none"` behouden op `DeckifyOverlay` en `SilentBanner` |
| `PodcastsTab`, `RecentTab`, `DiscoveryTab` | `PodcastsTab`/`RecentTab` in `VirtualList` + `DiscoveryTab` vaste aspect-ratio skeletons + ErrorBoundary |
| Geautomatiseerde tests | Vitest unit tests voor `VirtualList`, `ErrorBoundary`, `bannerBus`, `imagePipeline` LRU, `useTranslation` + CI bundle/docs-sync scripts |

---

## the agent's Discretion

- Exacte bestandsnamen binnen `src/i18n/`, `src/shared/components/` en `scripts/cdp-tests/` passend bij de Fase 31 structuur.
- Exacte overscan-waarde (`5`–`8`) en CSS skeleton pulse-timing.

## Deferred Ideas

- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — niet meegenomen als losse taak; compatibiliteit met nieuwe Steam Betas / Decky `v4.0.0` wordt meegenomen via semantische CSS-tokens en het vermijden van interne Steam-classnamen.
- `Monolith decomposition and dead-code inventory` — al afgerond in Fase 31.
