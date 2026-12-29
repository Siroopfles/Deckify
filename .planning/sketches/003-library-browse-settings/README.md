---
sketch: "003"
name: library-browse-settings
question: "How do Discovery/Library grids, long track lists, and Settings/10-band EQ stay calm and fast on D-pad?"
winner: "B"
tags: [library, discovery, tracklist, settings, eq, latency-modal]
---

# Sketch 003: Library, Browse, Track Lists & Settings / 10-Band EQ

## Design Question

Inheriting **Sketch 001 Winner A (Cinematic Split)** and **Sketch 002 Synthesis (B + A 2×2 Pinned Grid)** — which card density, track-row hierarchy, and Settings/10-band PipeWire EQ layout stays calm, legible, and fast to navigate with a Steam Deck / Steam Machine controller?

## How to View

Open `C:\Users\djdje\Deckify\.planning\sketches\003-library-browse-settings\index.html` directly in your browser.

On Windows PowerShell:

```powershell
start .planning\sketches\003-library-browse-settings\index.html
```

## Variants

- **A: Editorial Rails + Crisp Rows** — Apple Music / Sketch 001A rhythm: generous `168px` cover cards on horizontal rails, crisp `56px` track rows with balanced spacing, and stacked Modern Cinema settings cards with tall vertical 10-band EQ fader columns.
- **B: Dense Studio Browser** — Spotify / Plexamp efficiency: tighter 5-column cover grid, information-dense `46px` track rows with aligned columns (`Track | Album | BPM/Key | Time`), and a 2-column Settings & EQ Studio layout (presets + preamp + cutscene on left, 10-band EQ on right — minimal scrolling on `1280×800`).
- **C: Focus-First Console Cards** — PS5 / SteamOS Big Picture 10-foot readability: larger bold cards with pronounced accent border on hover/focus, spacious `62px` track rows, and extra-large controller-friendly EQ fader buttons (`40px` targets) built for couch TV distance.

## What to Look For

- **Switch all 3 screens** via the top selector or left sidebar: **Discovery & Library**, **Track List (Liked)**, and **Settings & 10-Band EQ**.
- **Hardware-aware EQ (`has_acp5x` / `AUDIO-07`):** Toggle `Steam Machine (no acp5x)` vs `Steam Deck (acp5x)` in the top bar and watch the `Deck Speakers` preset hide/appear automatically while `TV / Soundbar` stays prominent.
- **Interactive EQ & Preamp:** Click presets, drag band sliders or press `+`/`-` (auto-forks to `Custom`), toggle `Auto` vs `Manual` preamp, and push preamp positive to see the live clipping headroom warning.
- **`LatencyCalibrationModal` (`42-UAT` fix):** Click **Open A/V Latency Calibration** inside Settings to test the focus-trapped modal with `-10ms`/`+10ms` controls and a live Web Audio API click beep.
- **Live filtering:** Type into the Track List or Settings search inputs and switch sort chips (`Recent`, `Artist`, `BPM`, `Duration`).
