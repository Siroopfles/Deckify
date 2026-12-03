# Architecture Decision Records (ADRs)

This directory contains Architecture Decision Records (ADRs) for **Deckify**, authored in the [MADR (Markdown Architectural Decision Records)](https://adr.github.io/madr/) format. Each ADR captures a core SteamOS, Steam GamepadUI CEF, or Decky Loader platform invariant, the decision drivers behind it, the alternatives considered, and its operational consequences.

## Index

| ID | Title | Status | Date | Summary |
|----|-------|--------|------|---------|
| [0001](0001-base64-csp-image-proxy.md) | Base64 CSP Image Proxy | Accepted | 2026-12-03 | Proxy and LRU-cache Spotify/Steam CDN cover art as Base64 `data:` URIs to satisfy Steam GamepadUI CEF Content Security Policy. |
| [0002](0002-ld-library-path-stripping.md) | Strip Decky `LD_LIBRARY_PATH` at Startup | Accepted | 2026-12-03 | Remove Decky Loader's PyInstaller `LD_LIBRARY_PATH` early in `main.py` so `librespot`, `spotifyd`, `pactl`, and `openssl` link against SteamOS system libraries. |
| [0003](0003-steamwebhelper-pipewire-isolation.md) | `steamwebhelper` / Chromium PipeWire Isolation | Accepted | 2026-12-03 | Explicitly deny-list `steamwebhelper` and `"Chromium"` sink-inputs during PipeWire/PulseAudio inspection to prevent muting Steam UI click sounds in `module-stream-restore`. |
| [0004](0004-spotify-cdp-platform-registry-bridge.md) | Spotify CEF CDP `Platform.Registry` Bridge | Accepted | 2026-12-03 | Bridge Spotify features missing from the Web API via local CEF CDP (`127.0.0.1:9229`) and `Platform.Registry` traversal behind the `cdp_bridge` kill-switch. |
| [0005](0005-decky-main-sandbox-name.md) | Decky Loader `__name__ == "_"` Sandbox Handling | Accepted | 2026-12-03 | Never index `sys.modules[__name__]` in `main.py`; use `sys.modules.get(__name__)` and inject dependencies explicitly via `AppContext`. |

## Authoring New ADRs

New architectural decisions should copy the MADR structure used in `0001`–`0005`:
- Metadata header (`Status`, `Date`)
- `## Context and Problem Statement`
- `## Decision Drivers`
- `## Considered Options`
- `## Decision Outcome` (including `### Consequences` with Positive and Negative bullets)
- `## Pros and Cons of the Options` (for every considered option)
- `## References`
