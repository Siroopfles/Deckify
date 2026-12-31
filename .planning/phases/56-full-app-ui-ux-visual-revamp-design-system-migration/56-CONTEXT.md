---
phase: "56"
name: "Full-App UI/UX Visual Revamp & Design-System Migration"
slug: "full-app-ui-ux-visual-revamp-design-system-migration"
created: "2026-12-31"
status: "discussed"
requirements:
  - UI-01
  - UI-02
  - UI-03
  - UI-04
  - UI-05
  - UI-06
---

# Phase 56: Full-App UI/UX Visual Revamp & Design-System Migration — Context

## Goal

Every Deckify surface—QAM, Sidebar, Now Playing, Library/Settings tabs, Lyrics, TV Split-View, Modals, and In-Game Overlay—shares a sleek, accessible, CSS Loader-compatible visual design system while staying within the `1.75 MB` bundle budget.

## Locked Decisions

### D-01: Visual direction & WCAG contrast (`UI-01`)
- Adopt a **SteamOS-native dark slate** aesthetic with **dynamic album-art accent** theming, subtle surface elevation, `tabular-nums`, consistent spacing/radii/typography, and a crisp **2px high-contrast focus ring**.
- Fix the `--deckify-surface-hover` / `--gpSystemLightGrey` collision and both double-wrapped `--deckify-focus-ring` sites in `src/core/styles.ts`.
- Keep all tokens CSS Loader compatible inside `src/shared/theme/` and enforce WCAG relative-luminance ratios (`>= 4.5:1` text / `>= 3.0:1` UI) in `accentTheme.ts`.

### D-02: QAM & Sidebar layout (`UI-02`, `UI-03`)
- QAM (~300px width): compact Now Playing card, clean **2-row transport controls**, and a **promoted `"Open Deckify"` CTA always visible even while playing**.
- Remove `.blur()` calls on button clicks in QAM.
- Expanded Modal shell & `Sidebar`: crisp visual hierarchy, active tab indicators, high-contrast focus rings, and a refined Now Playing mini-widget.

### D-03: Surface migration (`UI-04`, `UI-05`)
- `NowPlayingTab`, `LyricsTab`, and `TvSplitView` (10-foot TV): clean album-art composition, integrated context-jump chips, refined karaoke/translation typography, and responsive `1280x800` / `1080p` / `4K` layouts.
- Library, Search, Discovery, Queue, Local Music, Soundtracks, Devices, Stats, and Settings tabs (including `EqBandFaders` with larger touch/D-pad targets) visually aligned to the shared design system.

### D-04: Aggressive `.deckify-*` CSS class migration & bundle budget (`UI-06`)
- Current `dist/index.js` is `~1.8 MB` (above the `1.75 MB` budget).
- **Proactively migrate repeated inline styles** across QAM, Sidebar, Tabs, and Overlay into reusable `.deckify-*` CSS classes (target `~1.60–1.68 MB`, strictly `<= 1.75 MB`).
- Remove redundant `backdrop-filter: blur(12px)` over opaque `#0E141B` in `DeckifyOverlay` & sub-modals.
- Verify computed `pointer-events: none` on `DeckifyOverlay` by automated test.

### D-05: Direct wave-based execution order
- Proceed directly to wave-based planning & execution (no separate HTML sketch phase):
  1. Token foundation & `src/core/styles.ts` / `accentTheme.ts` fixes (`UI-01`)
  2. QAM & Sidebar revamp (`UI-02`, `UI-03`)
  3. Now Playing, Lyrics & TV Split-View (`UI-04`)
  4. Library, Search, Discovery, Queue, Local, Soundtracks, Devices, Stats & Settings (`UI-05`)
  5. Overlay, sub-modals, inline-style → `.deckify-*` cleanup & `pnpm run check:bundle` verification (`UI-06`)
