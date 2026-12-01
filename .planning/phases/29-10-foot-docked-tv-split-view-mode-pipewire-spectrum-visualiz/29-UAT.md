---
status: complete
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
source:
  - 29-01-SUMMARY.md
  - 29-02-SUMMARY.md
  - 29-03-SUMMARY.md
started: 2026-12-01T20:12:30+01:00
updated: 2026-12-01T20:38:20+01:00
---

## Current Test
<!-- OVERWRITE each test - shows where we are -->

[testing complete]

## Tests

### 1. Manual TV Mode Entry & 50/50 Split-View Layout
expected: In the Now Playing tab, selecting the "TV Mode" pill button opens the 10-Foot TV Split-View Mode with a 50/50 layout: Left Pane displays 1:1 album art with dynamic accent glow, track title/artist, progress bar, and transport controls; Right Pane displays synced lyrics (or full-height Up Next if no lyrics). Pressing B (with no overlay open) exits cleanly back to the Now Playing tab.
result: pass

### 2. TV Mode Top Bar Controls & Jam QR Modal
expected: Top bar pills ("Romanize", "Visualizer", "Bottom Strip", "Jam QR", "Exit TV Mode") navigate cleanly with D-pad left/right. Toggling "Visualizer" or "Romanize" updates the view immediately, and selecting "Jam QR" opens the Jam QR modal (pressing B closes the modal without exiting TV Mode).
result: pass

### 3. 16-Band PipeWire Spectrum Visualizer & Pause/Exit Teardown
expected: While playing locally on the Steam Machine or docked Steam Deck with Visualizer enabled, the 16-band spectrum bars animate smoothly in real time under the album art. Pausing playback decays the bars to a flat idle baseline with zero layout shift, and exiting TV Mode or enabling Eco-Mode stops audio spectrum capture cleanly.
result: pass

### 4. 10-Foot CJK Dual-Line Lyric Wrapping & Scroll Centering
expected: Playing a CJK track (Japanese, Korean, or Chinese) with phonetic romanization enabled shows dual-line lyrics where long lines and romanization subtitles wrap cleanly inside the Right Pane column width without horizontal overflow or clipping active-line center scrolling.
result: pass

### 5. TV Mode Settings & Dock / Steam Machine Auto-Activation
expected: In Settings, the TV Mode card exposes Auto-Activate Mode (off / on_open / live_hotplug), Spectrum Visualizer toggle, Visualizer Style (bars / mirror / minimal), and Burn-in Guard toggle, persisting across reloads. With Auto-Activate set to "On Modal Open" on a Steam Machine or docked Steam Deck, opening the Deckify modal automatically enters TV Split-View Mode.
result: pass

### 6. Burn-in Guard Idle Dimming
expected: With Burn-in Guard enabled, leaving TV Split-View idle without controller, keyboard, or mouse input for 5 minutes gently dims static UI chrome while keeping album art and lyrics clear; any input immediately restores full brightness.
result: skipped
reason: "Burn-in Guard toggle verified live in Settings; 5-minute real-time idle wait skipped (covered by TvSplitView.test.tsx 300,000ms fake-timer test)."

## Summary

total: 6
passed: 5
issues: 0
pending: 0
skipped: 1

## Gaps

- gap_id: G-29-1
  truth: "Top bar pills ('Romanize', 'Visualizer', 'Bottom Strip', 'Jam QR', 'Exit TV Mode') show a clear visible focus highlight when selected with the controller D-pad."
  status: resolved
  reason: "Live Steam Machine CDP check showed gpfocus moves cleanly between all 5 pills, but inline TV_PILL_STYLE overrides DialogButton focus background and has no focus ring/boxShadow/outline/border, leaving focused pills visually indistinguishable from unfocused pills."
  severity: major
  test: 2
  root_cause: "src/components/TvSplitView.tsx uses <DialogButton style={TV_PILL_STYLE}> (inline background: '#1C1C1C') without focus-state styling (unlike RoundBtn / InteractiveRow which apply white + accent boxShadow and scale(1.02) on focus)."
  artifacts:
    - path: "src/components/TvSplitView.tsx"
      issue: "TV_PILL_STYLE / ACTIVE_PILL_STYLE on top-bar DialogButtons suppress/lack visible gpfocus highlight"
  missing:
    - "Add visible focus ring (boxShadow + scale or Focusable/onFocus styling matching RoundBtn/InteractiveRow) to top-bar pills in TvSplitView.tsx"
  debug_session: ""
