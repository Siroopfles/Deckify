---
phase: "29"
slug: "10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz"
status: draft
shadcn_initialized: false
preset: none
created: "2026-12-01"
---

# Phase 29 — UI Design Contract

> Visual and interaction contract for Phase 29: 10-Foot Docked TV Split-View Mode (`TV-01`) & 16-Band PipeWire Spectrum Visualizer (`TV-02`).
> Pre-populated from `29-CONTEXT.md`, `29-RESEARCH.md`, `REQUIREMENTS.md`, and existing Deckify UI tokens (`themeBus.ts`, `DeckifyExpandedModal.tsx`, `LyricsTab.tsx`, `NowPlayingTab.tsx`).

---

## Design System

| Property | Value |
|----------|-------|
| Tool | none |
| Preset | not applicable |
| Component library | `@decky/ui` (4.11.1) + Deckify shared primitives (`DeckifyImage`, `InteractiveRow`, `JamQrCard`, `JamQrModal`, `ProgressScrubBar`) |
| Icon library | `react-icons/fa` (5.5.0) |
| Font | SteamOS GamepadUI system sans-serif (`Motiva Sans`, `system-ui`, `sans-serif`) |

---

## Spacing Scale

Declared values (multiples of 4 only):

| Token | Value | Usage |
|-------|-------|-------|
| xs | 4px | Gap between the 16 spectrum visualizer bars, inline icon-to-label gap, primary lyric to romanization line gap |
| sm | 8px | TV top-bar pill spacing, status pill internal padding (`4px 8px` / `8px 16px`), transport icon gaps |
| md | 16px | Up Next row padding, pane card internal spacing, progress bar vertical margin |
| lg | 24px | `TvSplitView` outer modal padding, vertical section spacing between cover art / metadata / transport |
| xl | 32px | Split-grid column gap between Left Pane and Right Pane |
| 2xl | 48px | Vertical breathing room for 10-foot centered cover art and empty-state framing |
| 3xl | 64px | Full-bleed TV edge clearance on 1080p/4K living-room displays |

Exceptions:
- `48px` square (`Prev`, `Next`, `Like`) and `56px` square (`Play/Pause`) transport buttons for 10-foot legibility and comfortable controller/touch targeting.
- `36px` minimum height on compact TV top-bar pills (`Romanize`, `Visualizer`, `Style`, `Jam QR`, `Exit TV Mode`) with `width: "auto"`, `minWidth: "auto"`, and `flexShrink: 0` to override SteamOS `DialogButton` 100% width default.

---

## Typography

Strictly 4 sizes and 2 weights (`400`, `700`) tuned for 10-foot living-room readability:

| Role | Size | Weight | Line Height |
|------|------|--------|-------------|
| Label | 14px | 700 | 1.2 |
| Body | 18px | 400 | 1.5 |
| Heading | 24px | 700 | 1.2 |
| Display | 32px | 700 | 1.2 |

Usage mapping:
- **Display (`32px`, `700`, `1.2`)**: Current track title in Left Pane.
- **Heading (`24px`, `700`, `1.2`)**: Active synced karaoke lyric line in Right Pane; *"Nothing Playing"* empty-state heading.
- **Body (`18px`, `400`, `1.5`)**: Artist/album subtitle in Left Pane, inactive karaoke lyric lines, dual-line CJK romanization subtitle (`0.75` opacity), and Up Next track titles.
- **Label (`14px`, `700`, `1.2`)**: TV top-bar action pills, *"Up Next"* section header, playback timestamps, and status pills (*"Remote device — local spectrum off"*, *"Eco-Mode active"*).

---

## Color

| Role | Value | Usage |
|------|-------|-------|
| Dominant (60%) | `#121212` | Full-bleed `TvSplitView` canvas background |
| Secondary (30%) | `#1C1C1C` | Right-pane karaoke/Up Next container cards, TV top-bar pill surfaces, idle progress bar track |
| Accent (10%) | `var(--deckify-accent, #1DB954)` | Dynamic accent resolved via `useAccentTheme()` (*Dynamic Album Glow* clamped `L >= 55%`, *Classic Spotify Green* `#1DB954`, or *SteamOS Deck Blue* `#1A9FFF`) |
| Destructive | `#E5484D` | Destructive actions only (delegated to `JamQrModal` *"End Jam"* confirmation; no destructive actions in `TvSplitView` itself) |

Accent reserved for:
1. 16-band PipeWire spectrum visualizer `scaleY` bars (`background: var(--deckify-accent, #1DB954)`)
2. Left-pane dynamic cover-art radial glow (`rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.32)`)
3. Active synced karaoke lyric line text highlight
4. `ProgressScrubBar` fill and active toggle state on `Play/Pause`, `Like`, `Romanize`, and `Visualizer` pills
5. GamepadUI controller focus halo (`outline: 2px solid var(--deckify-accent, #1DB954)`)

---

## Layout & Interaction Contract

### 1. Entry, Exit & Auto-Activation (`TV-01`)
- **Manual entry**: Single **"TV Mode"** button inside `NowPlayingTab` (`D-01`). No extra modal header pill or sidebar tab.
- **Exit**: Pressing `B` (`vgp_oncancel`) in `TvSplitView` pops any open child modal (`JamQrModal` or `TrackActionModal`) first, then exits `TvSplitView` back to `NowPlayingTab` (`D-02`). Explicit **"Exit TV Mode"** button in TV top bar performs the same exit.
- **Auto-activation (`SettingsTab` -> `TvSettingsCard`)**:
  - `tv_auto_activate_mode`: `"off"` (*Manual Only*, default) | `"on_open"` (*Auto on Docked Open*) | `"live_hotplug"` (*Live Dock Hotplug*).
  - Supports both docked Steam Deck (`DockAudioSwitcher` HDMI/DP/USB-DAC sink) and SteamOS Steam Machines (no battery / no `acp5x` internal speakers + active HDMI/DP/USB-DAC sink) (`D-04`).
  - **Undock auto-exit**: Exiting back to `NowPlayingTab` on undock triggers **only** when `TvSplitView` was auto-activated (`tvAutoActivatedRef.current === true`); manual sessions stay open (`D-12`).

### 2. 50/50 Split-View Architecture (`TvSplitView.tsx`)
- **TV Top Bar** (`<Focusable flow-children="horizontal">`):
  - Left/Right-aligned compact pills (`width: "auto"`, `minWidth: "auto"`, `flexShrink: 0`): **Romanize** toggle, **Visualizer** toggle, **Style** cycle (`Left Bars` / `Bottom Strip` / `Mirrored Bars`), **Jam QR** badge/button (opens `JamQrModal` or expands `JamQrCard`), and **Exit TV Mode**.
- **Left Pane (50%)**:
  - Large 1:1 `<DeckifyImage>` cover art (CSP-safe Base64 proxy) with `var(--deckify-accent-rgb)` radial glow behind artwork.
  - Track title (`32px`, `700`) and artist (`18px`, `400`, `0.75` opacity), clamped to 2 lines with ellipsis.
  - `ProgressScrubBar` + elapsed/total timestamps (`14px`).
  - Horizontal transport bar (`<Focusable flow-children="horizontal">`): `Prev`, `Play/Pause`, `Next`, `Like` (with explicit `aria-label` attributes: `"Previous track"`, `"Play"` / `"Pause"`, `"Next track"`, `"Like track"` / `"Unlike track"`).
- **Right Pane (50%)**:
  - **Top 60% (when lyrics available)**: 10-foot dual-line karaoke lyrics reusing `LyricsTab` `.lrc` sync and `romanized_lines` logic (`24px` active line, `18px` inactive/romanization lines, auto-scrolled to center).
  - **Bottom 40% (or 100% when no lyrics — `D-07`)**: Interactive **Up Next** queue preview (`InteractiveRow` rows; pressing `A` jumps playback to that upcoming track).

### 3. 16-Band PipeWire Spectrum Visualizer (`TV-02`)
- **Stream isolation**: Backend `py_modules/spectrum.py` runs `parec --monitor-stream=<sink_input_id>` strictly on IDs from `resolve_spotify_sink_input_ids()` (`steamwebhelper`/`Chromium` excluded).
- **GPU-composited rendering**: 16 `<div>` bars inside a fixed-height `overflow: hidden` container; only `transform: scaleY(Math.max(0.04, band))` updates at 15 Hz (`willChange: "transform"`, `transition: "transform 65ms linear"`). Never animate `height`.
- **Selectable styles (`tv_visualizer_style`)**:
  - `left_bars`: Positioned directly beneath Left Pane cover art (`transformOrigin: "bottom"`).
  - `bottom_strip`: Full-width 16-band strip anchored along the bottom of `TvSplitView` (`transformOrigin: "bottom"`).
  - `mirrored_bars`: Centered symmetrical bars (`transformOrigin: "center"`).
- **Lifecycle & Gating**:
  - Pause: Bars drop smoothly to `scaleY(0.04)` idle baseline (zero layout shift) and `parec` terminates in `<100ms` (`D-14`).
  - Remote playback / `parec` unavailable: Hide bars and display *"Remote device — local spectrum off"* pill (`D-11`).
  - Eco-Mode active (battery + gameplay throttling): Hide bars and display *"Eco-Mode active"* pill (`D-13`).

### 4. Ambient / Burn-in Guard (`D-15`)
- Optional `tv_burn_in_guard` toggle in `SettingsTab` (`TvSettingsCard`).
- After 5 minutes (`300,000ms`) with no controller or pointer input while `TvSplitView` is open, static UI chrome dims smoothly (`opacity: 0.72`, `transition: "opacity 800ms ease"`), restoring immediately to `1.0` on any input.

---

## Copywriting Contract

| Element | Copy |
|---------|------|
| Primary CTA | `TV Mode` (entry in `NowPlayingTab`) / `Exit TV Mode` (exit in `TvSplitView`) |
| Empty state heading | `Nothing Playing` |
| Empty state body | `Start playback from your library or another Spotify Connect device to display 10-foot art and lyrics.` |
| Error / gated state (Remote) | `Remote device — local spectrum off` |
| Error / gated state (Eco-Mode) | `Eco-Mode active` |
| Destructive confirmation | Not applicable in `TvSplitView` (Jam session end/leave confirmation is handled by existing `JamQrModal`) |

---

## UI Considerations

Applicable state considerations resolved: 9 covered, 2 backstop, 0 unresolved.

| Category | Element(s) | Status | Resolution / Reason |
|----------|------------|--------|---------------------|
| empty | `Left Pane` (no active track) | ✅ covered | Renders placeholder music icon inside `DeckifyImage` frame alongside documented *"Nothing Playing"* heading and empty-state body from `## Copywriting Contract`. |
| empty | `Right Pane` (no lyrics available) | ✅ covered | Collapses lyrics region cleanly and expands **Up Next** queue preview to 100% of Right Pane height (`D-07`); if queue is also empty, shows muted `"Queue is empty"` label. |
| loading | `Right Pane` (lyrics in-flight) | ✅ covered | Displays subtle `"Loading lyrics…"` indicator inside the lyrics container without shifting **Up Next** layout geometry. |
| error | `16-Band Spectrum Visualizer` (remote device / `parec` unavailable / Eco-Mode) | ✅ covered | Hides spectrum bars and renders *"Remote device — local spectrum off"* (`D-11`) or *"Eco-Mode active"* (`D-13`) status pill from `## Copywriting Contract`. |
| populated | `TvSplitView` 50/50 split & 16-band `scaleY` bars | ✅ covered | Left Pane displays 1:1 `DeckifyImage` with `--deckify-accent` glow, title/artist, `ProgressScrubBar`, and transport; Right Pane displays synced dual-line karaoke lyrics and interactive Up Next rows; 16 bars animate via `transform: scaleY()`. |
| populated | `Ambient / Burn-in Guard` idle state | 🧪 backstop | Dims static UI chrome (`opacity: 0.72`) after 5 minutes of no controller/pointer input when `tv_burn_in_guard` is enabled and restores to `1.0` on input (`D-15`). |
| partial | `Left Pane` paused state | ✅ covered | Spectrum bars smoothly decay to `scaleY(0.04)` flat idle baseline with zero layout shift while `parec` terminates within `<100ms` (`D-14`). |
| overflow | `TV Top Bar` & `Left Pane` transport | ✅ covered | Both bars use `<Focusable flow-children="horizontal">` with `width: "auto"`, `minWidth: "auto"`, and `flexShrink: 0` on compact pills to prevent SteamOS 100% button stretching. |
| zero-one-many | `Up Next` queue preview | ✅ covered | Renders 0 items as `"Queue is empty"`, 1–4 items beneath lyrics, or up to 10 items when lyrics are absent and Up Next expands to full Right Pane height. |
| long-text | Track title, artist, and Up Next rows | ✅ covered | Left Pane title/artist clamp to 2 lines with `textOverflow: "ellipsis"`; Up Next rows use `minWidth: 0`, `whiteSpace: "nowrap"`, and `textOverflow: "ellipsis"`. |
| long-text | Dual-line CJK karaoke lyrics & romanization | 🧪 backstop | Long CJK lyric lines and romanization subtitles wrap cleanly within the Right Pane column width without horizontal overflow or clipping active line scroll centering. |

---

## Registry Safety

| Registry | Blocks Used | Safety Gate |
|----------|-------------|-------------|
| none | none | not applicable (no shadcn) |

---

## Checker Sign-Off

- [ ] Dimension 1 Copywriting: PASS
- [ ] Dimension 2 Visuals: PASS
- [ ] Dimension 3 Color: PASS
- [ ] Dimension 4 Typography: PASS
- [ ] Dimension 5 Spacing: PASS
- [ ] Dimension 6 Registry Safety: PASS
- [ ] Dimension 7 Inventory Provenance: PASS

**Approval:** pending
