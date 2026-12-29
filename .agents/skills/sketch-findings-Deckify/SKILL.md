---
name: sketch-findings-Deckify
description: Validated design decisions, CSS patterns, and visual direction from Deckify v0.9.0-beta.3 sketch experiments. Auto-loaded during UI implementation on Deckify (Phase 56).
---

<context>
## Project: Deckify

Modern Cinema / Album-Art Immersion across one cohesive Deckify family spanning the Full-Screen Modal, 300px Quick Access Menu (QAM), 10-foot TV Split-View, and In-Game Overlay. Deep dark layered surfaces are tinted with a restrained dynamic album-art ambient wash driven by a WCAG-safe `--deckify-accent` (`>= 4.5:1` text / `>= 3.0:1` UI), paired with high-contrast console focus halos, `tabular-nums`, zero heavy `backdrop-filter: blur()` on scrollable lists, and full CSS Loader compatibility.

Reference points:
- Apple Music TV / tvOS (artwork hero, soft ambient tint, calm lyrics stage)
- Spotify Desktop / TV 2025 (familiar sidebar + content + now-playing hierarchy)
- PlayStation 5 Media / SteamOS Big Picture (sharp console focus rings, horizontal rails, clean QAM)
- Plexamp / Tidal HiFi (calm audiophile metadata badges: `FLAC`, `EQ`, `BPM`, `Key`)

Sketch sessions wrapped: 2026-12-29
</context>

<design_direction>
## Overall Direction

- **Theme base:** Modern Cinema (`#0b0f14` bg / `#131a22` surface / `#1b2430` elevated, `--ambient-opacity: 0.28`), with optional `oled-cinema.css` and `steamos-slate.css` references preserved in `sources/themes/`.
- **Typography & spacing:** `system-ui`, `tabular-nums` for timers/BPM/dB/percentages, crisp uppercase micro-badges, `2px` offset focus ring halo, zero double-wrapped shorthand borders, and CSS utility classes (`.deckify-*`) to stay within `dist/index.js <= 1.75 MB`.
- **Layout family:** Fixed `236px` sidebar + Cinematic Split Now Playing (`001A`), Album-Tint Mini-Hero `300px` QAM + 2×2 Pinned Grid + slim HUD pill + side-by-side `OAuthQrModal` (`002 Synth B+A`), Dense Studio 5-column Library + `46px` rows + 2-column Settings/EQ (`003B`), and Cinema 45/55 10-foot TV Split-View with source-only `klyric` karaoke sweep (`004A`).
- **Performance & safety rules:** Zero new runtime deps, no `backdrop-filter: blur()` on scroll lists or opaque overlays, `pointer-events: none` across every overlay node, Eco-gated active-line karaoke rAF, and strict `flow-children="horizontal"` / `<ModalRoot>` / imperative `useVgpOnCancel` compliance.
</design_direction>

<findings_index>
## Design Areas

| Area | Reference | Key Decision |
|------|-----------|--------------|
| Cinema Playback, App Shell & 10-Foot TV | [cinema-playback-and-tv.md](references/cinema-playback-and-tv.md) | Fixed `236px` sidebar + `280px` hero (`001A`), Context-Jump chips, podcast chapter ticks, 45/55 TV Split-View with source-only `klyric` (`004A`) |
| QAM (`300px`), Overlay & `OAuthQrModal` | [qam-overlay-and-oauth.md](references/qam-overlay-and-oauth.md) | Album-tint mini-hero QAM + 2-row transport + 2×2 Pinned Grid (`002 B+A`), slim opaque HUD pill, side-by-side shared `OAuthQrModal` |
| Library, Track Lists & Settings / 10-Band EQ | [library-and-settings-eq.md](references/library-and-settings-eq.md) | 5-col cover grid, `46px` aligned studio rows, 2-col Settings & 10-band EQ (`has_acp5x` auto-hide), focus-safe `LatencyCalibrationModal` (`003B`) |

## Theme

The winning theme file is at `sources/themes/default.css` (with alternate references `oled-cinema.css` and `steamos-slate.css`).

## Source Files

Original interactive sketch HTML files are preserved in `sources/` for complete reference:
- `sources/001-shell-now-playing/index.html`
- `sources/002-qam-overlay-family/index.html`
- `sources/003-library-browse-settings/index.html`
- `sources/004-tv-lyrics-karaoke/index.html`
</findings_index>

<metadata>
## Processed Sketches

- 001-shell-now-playing
- 002-qam-overlay-family
- 003-library-browse-settings
- 004-tv-lyrics-karaoke
</metadata>
