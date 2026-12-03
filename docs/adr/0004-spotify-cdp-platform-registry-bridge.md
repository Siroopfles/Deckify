# 0004: Spotify CEF CDP `Platform.Registry` Bridge

- Status: Accepted
- Date: 2026-12-03

## Context and Problem Statement

Spotify's public Web API (`api.spotify.com`) omits or restricts several features expected in a full-featured SteamOS Spotify client: hierarchical playlist folders, lossless/audio-quality and playback-speed controls, offline download management and travel-mode sync, Spotify Jam session management, and personalized AI DJ / Daylist / Made-For-You mixes. Simultaneously, the official Spotify Linux desktop client runs inside CEF on SteamOS and exposes an internal `Platform.Registry` React fiber graph when launched with `--remote-debugging-port=9229` on `127.0.0.1`.

## Decision Drivers

- **Feature parity:** Provide playlist folders, playback speed, offline downloads, Jam, and AI DJ/Daylist/Mixes without reverse-engineering private protobuf/Mercury endpoints from scratch.
- **Security & local-only surface:** Bindings and queries must remain strictly local (`127.0.0.1:9229`), sanitize HTML/image URLs (`_strip_html`, `_safe_image_url`), and never expose remote debugging to the network.
- **Fault isolation & graceful degradation:** The Spotify desktop client may not be running, or Spotify client updates may alter internal React fiber/registry keys; core Web API playback must continue working if CDP is unavailable or broken.
- **Zero external Python dependencies:** The CDP WebSocket/HTTP client must be pure-stdlib Python.

## Considered Options

1. **Local CEF CDP (`127.0.0.1:9229`) + `Platform.Registry` traversal behind `FeatureRegistry` kill-switch `cdp_bridge`**
2. **Public Spotify Web API only**
3. **Reverse-engineered private Spotify `spclient` / Mercury binary protocol**

## Decision Outcome

Chosen option: **Local CEF CDP (`127.0.0.1:9229`) + `Platform.Registry` traversal behind `FeatureRegistry` kill-switch `cdp_bridge`**, because it unlocks playlist folders, playback speed, offline downloads, Jam, and personalized mixes using Spotify's own authenticated client session while remaining strictly local and toggleable.

The bridge is encapsulated in `py_modules/cdp_bridge.py` (relocating to `py_modules/integrations/cdp/`), traverses `#main`'s React fiber tree via `_REGISTRY_PREAMBLE_JS` with a bounded visited set (`visited.size < 5000`), caches discovery mixes and offline downloads under `~/.cache/deckify/`, and is governed by the `cdp_bridge` kill-switch in `FeatureRegistry` so any failure or user disablement fails open without impacting core playback.

### Consequences

- **Positive:**
  - Delivers playlist folders, playback speed, offline downloads, Jam, and AI DJ/Daylist/Mixes that are impossible via the public Web API alone.
  - Pure-stdlib WebSocket/HTTP CDP transport requires zero third-party packages.
  - Encapsulation behind `FeatureRegistry` (`cdp_bridge`) lets users or session quarantine disable the volatile CDP surface without affecting `librespot`/Web API playback.
- **Negative:**
  - Coupled to Spotify Desktop Client internal `Platform.Registry` structure, which can shift across upstream Spotify client updates.
  - Requires the local Spotify client to be running with CDP enabled (`SPOTIFY_CDP_PORT = 9229`) for CDP-only features.

## Pros and Cons of the Options

### Option 1: Local CEF CDP (`127.0.0.1:9229`) + `Platform.Registry` traversal behind `cdp_bridge` kill-switch

- **Good, because** it reuses Spotify's own authenticated client and internal `Platform.Registry` APIs.
- **Good, because** `cdp_bridge` can be disabled live or quarantined on failure without breaking core playback.
- **Bad, because** upstream Spotify client updates may require updating `_REGISTRY_PREAMBLE_JS` selectors.

### Option 2: Public Spotify Web API only

- **Good, because** it relies solely on stable, documented REST endpoints.
- **Bad, because** playlist folders, playback speed, offline downloads, Jam, and AI DJ/Daylist/Mixes are unavailable in the public Web API, violating Deckify's feature set.

### Option 3: Reverse-engineered private `spclient` / Mercury binary protocol

- **Good, because** it would not require a running Spotify CEF process.
- **Bad, because** private protocol authentication, protobuf schemas, and DRM/session tokens are fragile, undocumented, and high-maintenance in pure-stdlib Python.

## References

- `py_modules/cdp_bridge.py` (`_REGISTRY_PREAMBLE_JS`, `DEFAULT_CDP_TIMEOUT`, `DISCOVERY_MIXES_CACHE_FILE`, `OFFLINE_DOWNLOADS_CACHE_FILE`)
- `py_modules/core/feature_registry.py` (`cdp_bridge` in `OPTIONAL_FEATURE_IDS`)
- `py_modules/common.py` (`SPOTIFY_CDP_PORT`)
