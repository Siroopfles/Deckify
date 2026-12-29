---
sketch: "001"
name: shell-now-playing
question: "Which app-shell, Sidebar, and Now Playing (+ Context-Jump & Podcast Chapters) composition anchors Deckify?"
winner: "A"
tags: [shell, sidebar, now-playing, context-jump, podcasts]
---

# Sketch 001: Shell, Sidebar & Now Playing

## Design Question

Which combination of app-shell navigation, Now Playing artwork stage, clickable Context-Jump chips, audiophile badges, and Podcast Chapters panel gives Deckify the cleanest, most cohesive feel across both Steam Deck (`1280×800`) and Steam Machine (`1920×1080`)?

## How to View

Open `C:\Users\djdje\Deckify\.planning\sketches\001-shell-now-playing\index.html` directly in your browser.

On Windows PowerShell:

```powershell
start .planning\sketches\001-shell-now-playing\index.html
```

## Variants

- **A: Cinematic Split** — Sleek fixed `236px` sidebar (3 Deckify sections + Now Playing mini-card) beside a spacious cinema hero canvas with subtle dynamic album-art radial wash, `280px` artwork, clickable Context-Jump chips, audiophile badges, scrubbar with chapter ticks, utility bar, and persistent controller hint bar.
- **B: Floating Console Rail** — Collapsible icon-first rail (`72px` compact / `220px` expanded) inspired by PS5 / Apple Music TV, floating rounded hero stage, layered glass-free bottom transport dock with integrated scrubbar & volume pill, and expandable Up Next / Chapters drawer pill.
- **C: Spotify-Tidal Studio** — Structured `240px` Spotify sidebar with a 2-column Studio Workspace: left column holds artwork, title, Context-Jump chips, seekbar, and transport; right column displays a live Context & Up Next / Podcast Chapters panel plus audio-signal telemetry (`44.1 kHz · 24-bit · PipeWire EQ`).

## What to Look For

- **Hierarchy & breathing room** at both `Deck 1280×800` and `TV 1920×1080` (use the bottom-right viewport switcher).
- **Theme feel** across `Modern Cinema`, `OLED Pure Black`, and `SteamOS Slate` (bottom-right theme switcher) plus the 4 live track/podcast states (top-right switcher).
- **Controller ergonomics:** press `Tab` or toggle `Simulate Focus` to inspect the PS5/SteamOS focus-ring halo on sidebar items, Context-Jump chips, seekbar, and transport controls.
- **Podcast mode:** switch to `Podcast: Darknet Diaries — Ep. 152` to compare chapter markers, calculated durations, `-15s/+15s`, Prev/Next chapter skip, and speed cycling (`1.0x–2.0x`).
- **Context-Jump clarity:** click Artist, Album, or Playlist/Show chips to preview breadcrumb feedback and `B Back` navigation.
