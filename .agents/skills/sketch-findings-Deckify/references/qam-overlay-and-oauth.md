# QAM (`300px`), In-Game Overlay & Shared `OAuthQrModal`

## Design Decisions

- **Album-Tint Mini-Hero in `300px` QAM (002 Synthesis B):** Gives the compact Quick Access Menu immediate visual warmth and identity matching Sketch 001A. Combines the `46px` cover thumbnail, track title, artist, audiophile/speed mini-badges (`FLAC`, `EQ: Warm` / `1.25×`), and an inline expand button (`Open Full Screen`) right inside the hero card so launch stays above the fold while playing (`999.1`).
- **Clean 2-Row Transport (002):** Replaces the overcrowded 7-button single row. Row 1 holds 3 primary controls (`Prev` · `Play/Pause` · `Next`); Row 2 holds 4 secondary pills (`Shuffle` · `Repeat` · `Like` · `Voice`) or 3 podcast controls (`−15s` · `speed×` · `+15s`).
- **2×2 Pinned Playlists Grid (002 Synthesis A):** Cherry-picked from Variant A over Variant B's 1-column stack to cut vertical scroll inside the `300px` sidebar while preserving clear 2-line hit targets with colored playlist dots and active accent highlight.
- **Zero-Flash Auth Hydration (002):** While `authenticated === null` during startup mount/reload, QAM renders subtle skeleton placeholders instead of flashing the unauthenticated login QR prompt.
- **Slim Floating Overlay HUD Pill (002B):** Uses an opaque dark surface (`#111720` — zero redundant `backdrop-filter: blur()`), strictly `pointer-events: none` across every node, a `2px` bottom accent progress bar, circular `34px` artwork, and optional discrete `setTimeout`-scheduled 2-line translated lyrics (`Top-Right`, `Bottom-Left`, `TV-Corner 10-ft`, or `SilentBanner` toast).
- **Side-by-Side Shared `OAuthQrModal` (002B / `APP-05`):** Reused identically across QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal`, and `AccountsCard`. Shows a `#FFFFFF` quiet-zone QR matrix alongside verified `https://...` URL chip (`isSafeQrLandingUrl`), `240s` countdown badge, inline `Pending Client ID` Confirm/Reject box for fresh installs, and explicit `Cancel (B)` dismissal.

## CSS Patterns

```css
/* Album-tint mini-hero inside true 300px QAM */
.qam-card.hero-b {
  background: linear-gradient(155deg, rgba(var(--accent-rgb), 0.26) 0%, var(--color-surface) 72%);
  border: 1px solid rgba(var(--accent-rgb), 0.32);
  border-radius: 13px;
  padding: 11px;
}

/* Uncrowded 2-row transport */
.t-row-primary { display: grid; grid-template-columns: 1fr 1.25fr 1fr; gap: 7px; }
.t-row-secondary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; }
.t-row-secondary.pod { grid-template-columns: repeat(3, 1fr); }

/* 2x2 Pinned Playlists Grid (Synthesis from Variant A) */
.pin-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }

/* Opaque slim Gamescope HUD pill — zero blur, strict pointer-events: none */
.hud-anchor { position: absolute; z-index: 10; pointer-events: none; }
.hud-pill-b {
  background: #111720;
  border: 1px solid rgba(var(--accent-rgb), 0.35);
  border-radius: 99px;
  overflow: hidden;
  max-width: 340px;
}
.hud-pill-b.with-lyrics { border-radius: 18px; }
```

## HTML Structures

- **300px QAM Stack:** `qam-topbar` (brand + engine pill) → `hero-b` card (track row + inline expand button + mini progress bar + 2-row transport + volume slider) → `Pinned Playlists 4/4` `pin-grid` (2×2) → `Account` switcher (`Main Account`, `Living Room`, `+ Add`) → compact `Offline / Travel Mode` & `Output Sink` card.
- **Shared `OAuthQrModal`:** `qr-modal-head` (title, subtitle, countdown badge) → horizontal `qr-modal-body` (`#FFFFFF` `164px` QR frame + URL safety chip, concise instructions, optional `qr-confirm-box`) → `qr-actions` (`Cancel (B)` + action).

## What to Avoid

- **7 transport buttons on one `300px` row:** Causes overflow and cramped D-pad targets (`999.1`).
- **Calling `e.currentTarget.blur()` on transport clicks:** Drops/desyncs gamepad focus highlight.
- **Burying `"Open Deckify"` inside a collapsed bottom accordion while playing:** Keep launch visible above the fold.
- **1-column stacked Pinned Playlists (002B):** Wastes vertical QAM space and pushes Account/Travel toggles off-screen.
- **Discarding `landing_url` or gating add-account QR on `!authenticated`:** Breaks multi-account flow (`APP-05`).
- **Redundant `backdrop-filter: blur(12px)` over opaque overlay backgrounds** or continuous rAF tickers in Gamescope HUD.

## Origin

Synthesized from sketch: `002-qam-overlay-family` (Synthesis: Variant B + Variant A 2×2 Pinned Grid ★)
Source files available in: `sources/002-qam-overlay-family/`, `sources/themes/`
