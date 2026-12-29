---
sketch: "002"
name: qam-overlay-family
question: "How do the 300px QAM, In-Game Overlay, and shared OAuthQrModal read as one crisp, uncrowded family?"
winner: "Synthesis (B + A Pinned Grid)"
tags: [qam, overlay, oauth-qr, 999.1]
---

# Sketch 002: QAM (`300px`), In-Game Overlay & Shared `OAuthQrModal`

## Design Question

Inheriting **Sketch 001 Winner A (Cinematic Split)** — Modern Cinema dark surfaces, restrained dynamic album-art ambient tint, WCAG-safe accent, crisp `2px` focus rings, and zero heavy scroll blur — which QAM, Overlay HUD, and shared `OAuthQrModal` layout feels fastest and cleanest during real gameplay?

## How to View

Open `C:\Users\djdje\Deckify\.planning\sketches\002-qam-overlay-family\index.html` directly in your browser.

On Windows PowerShell:

```powershell
start .planning\sketches\002-qam-overlay-family\index.html
```

## Variants

- **Synthesis (B + A Pinned Grid) ★** — Variant B's album-art tinted mini-hero QAM, slim HUD pill, and side-by-side `OAuthQrModal` paired with Variant A's 2×2 Pinned Playlists grid.
- **A: Layered Deck Cards** — Structured Modern Cinema cards matching Sketch 001A: promoted full-width `"Open Deckify"` CTA above the fold, subtly tinted Now Playing card with clean 2-row transport, 2×2 Pinned Playlists grid, crisp rounded HUD card with 2px progress bar & optional 2-line translated lyrics, and centered `OAuthQrModal`.
- **B: Album-Tint Mini-Hero** — Full-bleed album-art tinted hero header inside the 300px QAM combining cover, title, Play/Pause, and compact Full-Screen button; sleek secondary pill bar; stacked pinned playlist pills; slim single-pill floating HUD strip; and side-by-side QR + instructions modal.
- **C: Ultra-Clean Console Stack** — PS5 / SteamOS Big Picture vertical rhythm with high-contrast focus halos, prominent status/profile header bar, spacious tactile 2-row transport with generous hit targets, bold OLED-ready HUD card (`SilentBanner` + persistent mode), and step-numbered `OAuthQrModal`.

## What to Look For

- **Uncrowded 300px QAM:** No 7-button single-row overflow; `"Open Deckify"` stays promoted above the fold while playing (`999.1`).
- **2-Row Transport Ergonomics:** Primary controls (`Prev / Play / Next`) separated cleanly from secondary controls (`Shuffle / Repeat / Like / Voice` or `-15s / +15s / 1.25×`).
- **Zero-Flash Loading & Eco-Sleep:** Switch QAM state to `Loading (Zero Flash)` and `Eco-Sleep / Idle` to verify no QR prompt flash occurs on mount.
- **Shared `OAuthQrModal` (`APP-05`):** Click `+ Add Account` in QAM or choose `OAuth QR: Add Account` / `OAuth QR: Confirm Client ID` to inspect the `#FFFFFF` quiet-zone QR code, `isSafeQrLandingUrl` badge, 240s timer, and `Confirm`/`Reject` flow.
- **Overlay HUD (`pointer-events: none`):** Toggle between `Top-Right`, `Bottom-Left`, `TV-Corner 10-ft`, and `Silent Track Toast`, plus the `Translation` checkbox.
