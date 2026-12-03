# 0001: Base64 CSP Image Proxy

- Status: Accepted
- Date: 2026-12-03

## Context and Problem Statement

Deckify renders album art, playlist mosaics, artist portraits, and podcast covers inside SteamOS GamepadUI, which runs on Valve's Chromium Embedded Framework (CEF). Steam GamepadUI enforces a strict Content Security Policy (`img-src`) that blocks loading external HTTPS image URLs directly from Spotify's CDNs (`https://i.scdn.co/`, `spotifycdn.com`, `spotifycdn.net`) and Steam's CDNs (`steamstatic.com`). Rendering `<img src="https://i.scdn.co/...">` directly in the React frontend results in broken images across the Quick Access Menu, expanded modal, and overlay HUD.

## Decision Drivers

- **Steam CEF CSP compliance:** Cover art must render reliably inside SteamOS GamepadUI without modifying Valve's CEF CSP headers or disabling browser security.
- **SSRF & scheme safety:** Only allowlisted Spotify/Steam HTTPS image hosts may be fetched; arbitrary URLs, private-network targets, or non-HTTPS redirects must be rejected.
- **Responsiveness & disk budget:** Repeated cover lookups during scrolling and polling must not saturate network bandwidth or exhaust Steam Deck internal storage.
- **Pure-stdlib Python constraint:** Backend image fetching and encoding must use Python standard library modules (`urllib.request`, `base64`, `hashlib`) without native image-processing C-extensions.

## Considered Options

1. **Backend Base64 `data:` URI proxy with disk LRU cache (`py_modules/images.py`)**
2. **Direct external `https://` URLs in `<img>` tags**
3. **Localhost HTTP reverse-proxy server in Python**

## Decision Outcome

Chosen option: **Backend Base64 `data:` URI proxy with disk LRU cache**, because Steam GamepadUI's CEF CSP permits `data:` image URIs natively while blocking external CDN origins, and serving cached Base64 strings over Decky RPC avoids opening an extra local HTTP listening port.

The backend validates URLs against `ALLOWED_SPOTIFY_DOMAINS` (and enforces the same allowlist across HTTP redirects via `_ImageRedirectHandler`), enforces `MAX_IMAGE_BYTES`, caches downloaded payloads under `~/.cache/deckify/images/` with a 50 MB LRU cap (`_clean_image_cache_lru`), and returns `data:image/...;base64,...` strings to the frontend `DeckifyImage` component.

### Consequences

- **Positive:**
  - Album, playlist, artist, and soundtrack artwork renders consistently across all SteamOS GamepadUI surfaces.
  - Strict domain allowlisting (`_is_allowed_spotify_host`, `_validate_image_url`) prevents SSRF via untrusted image URLs or redirects.
  - 50 MB LRU disk cache + frontend in-memory cache (`imagePipeline.ts`) eliminates redundant CDN downloads.
- **Negative:**
  - Base64 encoding adds ~33% payload size overhead over Decky's local RPC bridge compared to raw binary image bytes.
  - Cache eviction and image decoding consume a small amount of backend I/O and frontend memory.

## Pros and Cons of the Options

### Option 1: Backend Base64 `data:` URI proxy with disk LRU cache

- **Good, because** `data:` URIs comply with Steam GamepadUI's built-in CSP without patching CEF.
- **Good, because** it requires zero open TCP ports or CORS configuration.
- **Good, because** it uses pure-stdlib Python (`urllib.request`, `hashlib`, `base64`).
- **Bad, because** Base64 strings are ~33% larger than binary responses and must be serialized over JSON RPC.

### Option 2: Direct external `https://` URLs in `<img>` tags

- **Good, because** it requires zero backend code or disk caching.
- **Bad, because** Steam GamepadUI CEF blocks `https://i.scdn.co/` via CSP, resulting in broken images everywhere in the UI.

### Option 3: Localhost HTTP reverse-proxy server in Python

- **Good, because** the browser can stream binary bytes without Base64 overhead.
- **Bad, because** Steam CEF CSP also restricts `http://127.0.0.1:<port>` origins unless specifically whitelisted, and binding an extra port introduces port-collision and lifecycle complexity.

## References

- `py_modules/images.py` (`ALLOWED_SPOTIFY_DOMAINS`, `_validate_image_url`, `_ImageRedirectHandler`, `_clean_image_cache_lru`)
- `src/components/common/DeckifyImage.tsx` & `src/components/common/imagePipeline.ts`
- `GEMINI.md` (Steam CEF Content Security Policy constraint)
