# Cinema Playback, App Shell & 10-Foot TV Split-View

## Design Decisions

- **Modern Cinema palette & restrained ambient wash (001A):** Deep dark layered surfaces (`--color-bg: #0b0f14`, `--color-surface: #131a22`, `--color-surface-elevated: #1b2430`) with a subtle radial album-art wash (`--ambient-opacity: 0.28`) driven by a WCAG-safe `--deckify-accent` (`>= 4.5:1` text / `>= 3.0:1` UI). Keeps CSS Loader `--gp*` fallbacks cleanly layered without `!important` and avoids colliding `--deckify-surface-hover` (`rgba(255, 255, 255, 0.10)`) with `--gpSystemLightGrey`.
- **Fixed `236px` 3-section sidebar (001A):** Chosen over a collapsible icon-only rail (001B) so labels remain instantly readable on handheld and TV. Groups tabs into `Playback`, `Library`, and `Control`, highlights the active item with a `3px` left accent bar + tinted surface (`rgba(var(--accent-rgb), 0.16)`), and anchors a mini Now Playing card with a context jump subtitle at the bottom (keeping `Y` bound to `TrackActionModal`).
- **Spacious artwork hero (`280px`) with Context-Jump chips (001A):** Balances artwork focus (Apple Music TV) with actionable controller navigation. Artist, Album, and active Playlist/Show are separate D-pad focusable pills inside a horizontal container (`flow-children="horizontal"`), fetched strictly on demand with zero hover prefetch.
- **Calm audiophile metadata badges (001A):** Compact uppercase pills (`LOSSLESS FLAC`, `110 BPM · Bbm`, `EQ: Warm`, `Steam Machine`) using `tabular-nums` so numbers never jitter.
- **Podcast Chapters on seekbar & hero (001A):** Renders 2px vertical chapter ticks directly on the scrubbar rail, displays active chapter label inline between timestamps, shows calculated durations, and exposes Prev/Next chapter skip (3s restart-current convention), `−15s`/`+15s`, and speed cycling (`1.0x–2.0x`).
- **Persistent bottom controller hint bar (001A):** Keeps `L1/R1 Tabs · L2/R2 Seek ±10s · A Select · X Like · Y Options · B Back` anchored cleanly along the bottom edge.
- **Cinema 45/55 10-foot TV Split-View (004A):** Chosen over centered theatrical stage (004B) and crowded dashboard (004C). Left 45% holds large artwork (`280px` TV / `220px` Deck), title, Context-Jump chips, optional 16-band PipeWire spectrum visualizer, scrubbar, and transport. Right 55% holds left-aligned scrolling lyrics with a top sync-nudge toolbar (`Karaoke`, `Translation`, `Romanize`, `16-Band Viz`, `X −0.5s`, `Y +0.5s`).
- **Source-only `klyric` karaoke sweep (004A):** Word-level sweep gradient (`background-clip: text`) applies **strictly** to the active source line only and pauses cleanly when Eco/reduced motion is active. `tlyric` translation and CJK romanization use calm line-level fade.

## CSS Patterns

```css
/* Single-layer ambient album-art wash (no backdrop-filter blur on scroll lists) */
.ambient-wash {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(62% 70% at 72% 18%, rgba(var(--accent-rgb), var(--ambient-opacity)) 0%, transparent 72%),
    radial-gradient(48% 54% at 24% 8%, rgba(var(--accent-rgb), calc(var(--ambient-opacity) * 0.55)) 0%, transparent 75%);
}

/* PS5 / SteamOS console focus ring (no double-wrapped shorthand!) */
.focus-ring-halo {
  box-shadow:
    0 0 0 2px var(--color-bg),
    0 0 0 4px var(--color-accent);
}

/* Active sidebar indicator bar */
.nav-item.active {
  background: rgba(var(--accent-rgb), 0.16);
  color: var(--color-text);
  font-weight: 700;
}
.nav-item.active::before {
  content: "";
  position: absolute;
  left: 0; top: 8px; bottom: 8px;
  width: 3px;
  border-radius: 3px;
  background: var(--color-accent);
}

/* Source-only word-level karaoke sweep (disabled in Eco mode) */
.lyric-line.active .lyric-src.sweep {
  background-image: linear-gradient(
    90deg,
    var(--color-accent) 0%,
    #ffffff var(--k-pct, 0%),
    rgba(255, 255, 255, 0.42) var(--k-pct, 0%),
    rgba(255, 255, 255, 0.42) 100%
  );
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
```

## HTML Structures

- **Modal Shell (001A):** `app-body` flex row → fixed `236px` `<aside class="sidebar">` (brand row + scrollable 3-section nav + mini Now Playing card) + `<main class="va-main">` (topbar breadcrumb/status + `grid-template-columns: 280px minmax(0, 1fr)` hero) + bottom `36px` `hint-bar`.
- **Context-Jump Chips Row (001A):** Horizontal container (`flow-children="horizontal"`) with independent `<button>`/`<Focusable>` chips for Artist, Album/Host, and Playlist/Show.
- **TV Split-View (004A):** `grid-template-columns: 45% minmax(0, 1fr)` — left column artwork/chips/visualizer/seek/transport; right column `lyrics-toolbar` above centered `lyrics-scroll` list where each line is clickable to seek.

## What to Avoid

- **Collapsible icon-only rail (001B):** Hides navigation labels behind hover/toggle and breaks quick visual scanning on handheld/TV.
- **Splitting Now Playing into a cramped 2-column studio card (001C):** Diminishes the cinema artwork hero and duplicates the dedicated `QueueTab`.
- **Centered theatrical lyrics shrinking artwork aggressively (004B) or living-room queue dashboard crowding lyrics (004C):** 45/55 split preserves couch legibility for both artwork and lyrics.
- **Word-level karaoke fill on translated/romanized lines:** Visually noisy and unsynced against `klyric` word timestamps.
- **`backdrop-filter: blur()` on scroll lists:** Hurts Steam Deck handheld APU compositor frame pacing.
- **Double-wrapped `--deckify-focus-ring` shorthand:** Never write `solid var(--deckify-focus-ring)` when the token already contains `2px solid`.

## Origin

Synthesized from sketches: `001-shell-now-playing` (Variant A ★), `004-tv-lyrics-karaoke` (Variant A ★)
Source files available in: `sources/001-shell-now-playing/`, `sources/004-tv-lyrics-karaoke/`, `sources/themes/`
