# Library, Track Lists & Settings / 10-Band EQ

## Design Decisions

- **Dense Studio Browser (003B):** Chosen over roomy editorial rails (003A) and oversized console cards (003C) for fast scanning across large Spotify libraries and minimal scrolling on `1280×800`.
- **5-column Discovery & Library cover grid (003B):** Compact `9px`-padded rounded cards (`10px` radius) with square artwork, bottom-right `Offline ✓` pill badge, concise title/subtitle, and horizontal folder filter chips (`All`, `Gaming OST`, `Focus`, `Gym`).
- **`46px` aligned studio track rows (003B):** Clean 6-column grid (`36px # | Track | Album | BPM·Key | Time | Actions`) using `tabular-nums`, inline Like heart (`X`), and `•••` (`44px`-friendly touch/mouse target matching `Y` action modal) without nested `<DialogButton>` inside `<InteractiveRow>`.
- **2-column Settings & 10-Band PipeWire EQ studio layout (003B):** Places Cutscene Auto-Pause and A/V Latency Calibration cards on the left (`0.92fr`) and the full 10-band ISO EQ (`31 Hz–16 kHz`) + Preset pills + Auto/Manual Preamp headroom right beside them (`1.08fr`), keeping the core Audio & DSP workspace visible on one `1280×800` screen.
- **Hardware-aware EQ presets (`has_acp5x` / `AUDIO-07`):** Automatically hides `Deck Speakers` when `has_acp5x === false` (Steam Machine) and elevates `TV / Soundbar`.
- **Auto/Manual Preamp with live soft-clipping guard:** Displays calculated negative headroom in `Auto` mode and a red soft-clip warning pill when `Manual` preamp + max band boost exceeds `+0.5 dB`. Slider updates must use trailing coalescing to prevent 60Hz IPC storms.
- **Focus-safe `LatencyCalibrationModal` (`42-UAT` fix):** Centers a visual pulse indicator, large `tabular-nums` ms readout, `−25 / −10 / +10 / +25 ms` nudge buttons, explicit audible Web Audio click-beep trigger, and clean `Cancel (B)` / `Save Offset` footer with initial focus capture and restoration.

## CSS Patterns

```css
/* 5-column Discovery/Library grid (Dense Studio) */
.grid-b {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}

/* Aligned 46px studio track row */
.track-table-head,
.v-b .track-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1.8fr) minmax(0, 1fr) 118px 56px 76px;
  gap: 10px;
  align-items: center;
}
.v-b .track-row {
  height: 46px;
  padding: 0 12px;
  border-radius: 7px;
}

/* 2-column Settings & EQ studio layout */
.settings-grid-b {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
  gap: 14px;
  align-items: start;
}

/* 10-band ISO EQ column rack */
.eq-bands {
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  gap: 6px;
  padding: 10px 6px 6px;
  background: rgba(0, 0, 0, 0.22);
  border-radius: 12px;
  border: 1px solid var(--color-border);
}
```

## HTML Structures

- **Discovery:** Header (`title` + folder filter chips) → `Made For You` 5-column `cover-card` grid → compact `Liked Songs` preview rows.
- **Track List (Liked / Playlist Detail):** Header (`title` + live filter input) → tinted `list-banner` with sort chips (`Recent`, `Artist`, `BPM`, `Duration`) & `▶ Play` → `track-table-head` → virtualized `track-row` list with independent `row-btn` actions.
- **Settings & EQ:** Header (`title` + searchable settings input) → category chips (`Audio & DSP`, `Playback`, `Appearance`, `System`) → `settings-grid-b` pairing Cutscene/Latency cards alongside the 10-band EQ card.

## What to Avoid

- **Oversized `64px` rows & 3-column grids on handheld (003C):** Requires excessive scrolling for large playlists and pushes 10-band EQ controls off-screen.
- **Uncoalesced `onPointerMove` / `SliderField` EQ RPCs:** Floods backend `setEqBands`/`setEqPreamp` during dragging.
- **Showing `Deck Speakers` preset on Steam Machine hosts (`has_acp5x === false`).**
- **Nested focusable `<DialogButton>` directly inside `<InteractiveRow>`:** Breaks GamepadUI spatial navigation (use sibling wrapper containers).
- **Unfocused / silent `LatencyCalibrationModal`:** Always provide initial focus ring, controller offset steps, and audible click feedback.

## Origin

Synthesized from sketch: `003-library-browse-settings` (Variant B ★)
Source files available in: `sources/003-library-browse-settings/`, `sources/themes/`
