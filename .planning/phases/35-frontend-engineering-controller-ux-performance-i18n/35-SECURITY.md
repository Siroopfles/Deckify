---
phase: "35"
slug: "frontend-engineering-controller-ux-performance-i18n"
status: verified
threats_open: 0
asvs_level: 3
created: "2026-12-06"
---

# Phase 35 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Steam CEF ↔ React UI (`DeckifyOverlay` / `DeckifyExpandedModal` / `TvSplitView` / QAM) | UI rendering, controller focus, pointer/touch events, and CSS Loader theme variables | Render tree, CSS `--gp*`/`--deckify-*` tokens, `SteamClient`/`LocalizationManager` locale identifiers |
| Frontend `SettingsTab` ↔ Python `SettingsV2` (`ui_language`) | User locale preference validated by generated Valibot picklist and Pydantic/dataclass `Literal[...]` contract | `ui_language` (`"auto"` or 9 supported SteamOS locale codes) |
| External Artwork / Lyrics ↔ Memory Caches (`imagePipeline.ts`, `main.py`, `client.py`) | Base64 cover cache and Spotify liked/lyrics caches bounded by LRU + TTL | Base64 image data URIs (`data:` / `127.0.0.1`), track IDs, lyrics entries |
| CI Supply Chain & Release Docs (`package.json`, `scripts/check-bundle-budget.mjs`, `scripts/check-docs-sync.mjs`) | Third-party package pin (`@tanstack/react-virtual@3.14.32`), single-bundle size gate, and version/link sync | `dist/index.js` bundle bytes, `README*.md` & `site/index.html` links/versions |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-35-01 | Denial of Service | `DeckifyErrorBoundary` | high | mitigate | `src/shared/components/DeckifyErrorBoundary.tsx` (L23-119): `getDerivedStateFromError`, `componentDidCatch`, `resetKey` auto-reset, `silent` returns `null`, `card` renders `'Try again'` button | closed |
| T-35-02 | Denial of Service | `VirtualList` | medium | mitigate | `src/shared/components/VirtualList.tsx` (L70-137) & `QueueTab.tsx` (L115-120): `useFlushSync: false`, `overscan: 6`, focus-pinned overscan, `_rowKey` `getItemKey`, `scrollToIndex(..., { behavior: "auto" })` | closed |
| T-35-03 | Tampering | `src/core/styles.ts`, `themeBus.ts`, `InteractiveRow.tsx` | low | mitigate | `styles.ts` (L5-21, 53-68): `--deckify-*` tokens with explicit dark fallbacks & `--deckify-scale: clamp(0.875, 1vw, 1.35)`; `themeBus.ts` overrides only `--deckify-accent*`/`--deckify-focus-ring`; `InteractiveRow.tsx` enforces `outline: var(--deckify-focus-ring, 2px solid #1DB954)` | closed |
| T-35-04 | Denial of Service | `src/core/bannerBus.ts` | low | mitigate | `src/core/bannerBus.ts` (L4-97): `BANNER_DEDUP_WINDOW_MS = 4000`, `PRIORITY_RANK` (`critical > normal > low`), blocks `low` banners during active `critical` window, `notifyToast` 4000ms key cooldown | closed |
| T-35-05 | Tampering | `py_modules/contracts/settings.py`, `src/i18n/index.ts` | medium | mitigate | `settings.py` (L156-162) & `validators.ts` (L269): `ui_language` constrained via `Literal[...]` & Valibot `v.picklist([...])`; `src/i18n/index.ts` falls back safely to `"en"` | closed |
| T-35-06 | Information Disclosure | `src/i18n/index.ts` | low | mitigate | `src/i18n/index.ts` (L116-129): `typeof window !== "undefined"` + optional chaining on `SteamClient`/`LocalizationManager`; zero `dangerouslySetInnerHTML` in `src/` | closed |
| T-35-07 | Denial of Service | `imagePipeline.ts`, `main.py`, `client.py` | medium | mitigate | `ImageLruCache(150)` + `clearImageCache()`; `main.py` `OrderedDict` `_liked_cache` (500 entries / 300s TTL); `client.py` `_LYRICS_CACHE` (`_CACHE_MAX_ENTRIES = 100`, `_LYRICS_CACHE_TTL_S = 3600.0`) | closed |
| T-35-08 | Denial of Service | `TrackRowItem.tsx`, sub-modals | low | mitigate | `TrackRowItem.tsx` (L178-182, 262-265): `preventDefault`/`stopPropagation` on `onContextMenu` and `'•••'`; null-safe `target?.focus?.()` restoration across all 5 sub-modals | closed |
| T-35-09 | Denial of Service | Library/Search/Podcasts/Recent tabs | medium | mitigate | `VirtualList` + fixed-height `SkeletonList` (`SkeletonRow` 56px) verified across all 7 tabs (`LikedSongsTab`, `PlaylistsTab`, `AlbumsTab`, `ArtistsTab`, `SearchTab`, `PodcastsTab`, `RecentTab`) | closed |
| T-35-10 | Denial of Service | `DeckifyOverlay`, `SilentBanner`, `TvSplitView`, `QuickAccessMenu`, `DeckifyExpandedModal` | high | mitigate | `DeckifyOverlay` & `SilentBanner` wrapped in `DeckifyErrorBoundary mode="silent"` + `pointerEvents: "none"`; `TvSplitView`, `QuickAccessMenu` & `DeckifyExpandedModal` wrapped in `mode="card"` | closed |
| T-35-11 | Tampering | `DeckifyExpandedModal.tsx` optimistic handlers | low | mitigate | `DeckifyExpandedModal.tsx` (L390-393, 1383-1599): monotonic sequence counters (`likeSeqRef`, `repeatSeqRef`, `shuffleSeqRef`, `queueSeqRef`) prevent stale rollbacks and emit critical error notifications | closed |
| T-35-12 | Denial of Service | `scripts/check-bundle-budget.mjs` | medium | mitigate | `scripts/check-bundle-budget.mjs` (L8-29) & `.github/workflows/ci.yml` (L206): enforces `MAX_BYTES = 1_572_864` (`1.50 MB`); verified `dist/index.js` = `1,197,456` bytes (`1.142 MB`) | closed |
| T-35-13 | Tampering | `scripts/check-docs-sync.mjs` | low | mitigate | `scripts/check-docs-sync.mjs` (L13-167) & `.github/workflows/ci.yml` (L207): verifies `package.json` (`0.8.0-beta.3`), optional `plugin.json.version`, core sections, and relative links across 4 files | closed |
| T-35-SC | Tampering | `@tanstack/react-virtual@3.14.32` & package installs | high | mitigate | `package.json` (L52): exact pin `"@tanstack/react-virtual": "3.14.32"` approved via blocking `checkpoint:human-verify` gate in `35-01`; no unauthorized packages added | closed |

*Status: open · closed · open — below low threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

No accepted risks.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-06 | 14 | 14 | 0 | `gsd-security-auditor` (ASVS Level 3) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-06
