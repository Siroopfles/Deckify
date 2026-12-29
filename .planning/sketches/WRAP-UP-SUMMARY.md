# Sketch Wrap-Up Summary

**Date:** 2026-12-29
**Sketches processed:** 4 (4 included, 0 excluded)
**Design areas:** Cinema Playback & 10-Foot TV, QAM/Overlay & `OAuthQrModal`, Library/Track Lists & Settings/EQ
**Skill output:** `./.agents/skills/sketch-findings-Deckify/`

## Included Sketches

| # | Name | Winner | Design Area |
|---|------|--------|-------------|
| 001 | `shell-now-playing` | Variant A (`Cinematic Split`) | Cinema Playback, App Shell & 10-Foot TV |
| 002 | `qam-overlay-family` | Synthesis (`Variant B + A 2×2 Pinned Grid`) | QAM (`300px`), Overlay & `OAuthQrModal` |
| 003 | `library-browse-settings` | Variant B (`Dense Studio Browser`) | Library, Track Lists & Settings / 10-Band EQ |
| 004 | `tv-lyrics-karaoke` | Variant A (`Cinema 45/55 Split`) | Cinema Playback, App Shell & 10-Foot TV |

## Excluded Sketches

| # | Name | Reason |
|---|------|--------|
| — | None | All 4 sketches included |

## Design Direction

**Modern Cinema / Album-Art Immersion** across one cohesive Deckify family: deep dark layered surfaces (`#0b0f14` / `#131a22` / `#1b2430`) with restrained dynamic album-art ambient wash (`--ambient-opacity: 0.28`), WCAG-safe `--deckify-accent`, crisp `2px` offset focus rings, `tabular-nums`, CSS Loader compatibility, zero new runtime deps, and zero heavy `backdrop-filter: blur()` on scroll lists or opaque overlays.

## Key Decisions

- **App Shell & Now Playing (`001A`):** Fixed `236px` 3-section sidebar with active accent bar + mini Now Playing card, `280px` album-art hero, separate horizontal Context-Jump chips, audiophile badges, seekbar with podcast chapter ticks, and bottom controller hint bar.
- **QAM, Overlay & Auth QR (`002 Synth B+A`):** Album-art tinted mini-hero in `300px` QAM with inline expand CTA, clean 2-row transport, **2×2 Pinned Playlists grid**, zero-flash auth skeleton (`authenticated === null`), slim opaque `pointer-events: none` HUD pill, and side-by-side shared `OAuthQrModal` (`isSafeQrLandingUrl`, `pending_client_id`).
- **Library & Settings/EQ (`003B`):** Compact 5-column cover grid, `46px` aligned studio track rows (`Track | Album | BPM·Key | Time`), 2-column Settings & 10-Band PipeWire EQ layout (`has_acp5x` auto-hide, Auto/Manual preamp clipping guard), and focus-safe `LatencyCalibrationModal` with audible Web Audio click feedback.
- **10-Foot TV & Karaoke (`004A`):** 45/55 Cinema split with large artwork + Context-Jump + 16-band PipeWire visualizer on the left and left-aligned scrolling lyrics with source-only `klyric` sweep (Eco-gated) + line-level `tlyric`/Romaji fade + `X −0.5s`/`Y +0.5s` sync toolbar on the right.
