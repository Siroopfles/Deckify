# Sketch Manifest

## Design Direction

Modern Cinema / Album-Art Immersion across one cohesive Deckify family spanning the Full-Screen Modal, 300px Quick Access Menu (QAM), 10-foot TV Split-View, and In-Game Overlay. Deep dark layered surfaces are tinted with a restrained dynamic album-art ambient wash driven by a WCAG-safe `--deckify-accent` (`>= 4.5:1` text / `>= 3.0:1` UI), paired with high-contrast console focus halos, `tabular-nums`, zero heavy `backdrop-filter: blur()` on scrollable lists, and full CSS Loader compatibility.

## Reference Points

- **Apple Music TV / tvOS** — large artwork hero, soft ambient color wash, calm lyrics stage
- **Spotify Desktop / TV 2025** — familiar sidebar + content + now-playing hierarchy
- **PlayStation 5 Media / SteamOS Big Picture** — sharp console focus rings, horizontal rails, disciplined QAM panels
- **Plexamp / Tidal HiFi** — calm audiophile metadata badges (`FLAC`, `EQ`, `BPM`, `Key`) without visual clutter

## Sketches

| # | Name | Design Question | Winner | Tags |
|---|------|----------------|--------|------|
| 001 | `shell-now-playing` | Which app-shell, Sidebar, and Now Playing (+ Context-Jump & Podcast Chapters) composition anchors Deckify? | A (Cinematic Split) | `shell`, `sidebar`, `now-playing`, `context-jump`, `podcasts` |
| 002 | `qam-overlay-family` | How do the 300px QAM, In-Game Overlay, and shared `OAuthQrModal` read as one crisp, uncrowded family? | Synthesis (B + A 2×2 Pinned Grid) | `qam`, `overlay`, `oauth-qr` |
| 003 | `library-browse-settings` | How do Discovery/Library grids, long track lists, and Settings/10-band EQ stay calm and fast on D-pad? | B (Dense Studio Browser) | `library`, `settings`, `eq` |
| 004 | `tv-lyrics-karaoke` | How do 10-foot TV Split-View and NetEase `klyric`/`tlyric` shine from the couch? | A (Cinema 45/55 Split) | `tv`, `lyrics`, `karaoke` |
