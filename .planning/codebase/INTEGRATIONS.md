---
last_mapped_commit: 76dfeadcd678503a8be4a399ce9875758687d9df
last_mapped_at: 2026-12-29
---
# External Integrations

**Analysis Date:** 2026-12-29

## APIs & External Services

**Music Streaming & Discovery:**
- **Spotify Web API** - Playback control, player state polling, devices, library (playlists, albums, artists, liked songs, podcasts), queue, search, audio features
  - Client: Pure-stdlib `urllib.request` with TLS context `_API_SSL_CTX` and redirect blocking (`py_modules/integrations/spotify/client.py`, `py_modules/core/config.py`)
  - Base URL: `https://api.spotify.com/v1` (`SPOTIFY_API_BASE`)
  - Auth: OAuth 2.0 PKCE Bearer token (`access_token` / `refresh_token` stored in `tokens.json`)
- **Spotify Partner / Pathfinder GraphQL API (via CDP)** - Home/browse discovery shelves and rich metadata not exposed on public Web API
  - Client: Evaluated inside Spotify Desktop Flatpak via Chrome DevTools Protocol (`py_modules/integrations/cdp/discovery.py`, `py_modules/integrations/cdp/discovery_dom.py`)
  - Endpoint: `https://api-partner.spotify.com/pathfinder/v1/query`
  - Auth: Active Spotify Desktop session token inside `com.spotify.Client`
- **Spotify Connect Engine (`librespot`)** - Headless playback target receiving audio stream and emitting track/state events over local AF_UNIX socket (`--onevent`)
  - Binary: `bin/librespot` (`v0.8.0`), managed by `py_modules/domains/audio/engine.py` and `py_modules/domains/audio/lifecycle.py`
  - Event IPC: `py_modules/core/resilience.py` (`LibrespotEventServer`) + `py_modules/core/resilience_events.py` (`onevent/onevent.sock`, `librespot-event.sh`)
- **ReccoBeats Audio Features API (optional fallback)** - BPM, energy, musical key/mode fallback when Spotify audio features are unavailable
  - Client: `urllib.request` with no-redirect handler and `10s` monotonic waterfall deadline (`py_modules/domains/library/audio_features.py`)
  - Endpoint: `https://api.reccobeats.com/v1/audio-features` (chunks of 40, cached in SQLite `audio_features_cache` with 24h negative TTL)
  - Auth: None

**Lyrics Providers (Waterfall, `py_modules/integrations/spotify/lyrics_client.py`):**
- **LRCLIB** - Primary synced/plain lyrics source (`https://lrclib.net`, custom `User-Agent: Deckify/0.3.0 (https://github.com/Siroopfles/Deckify)`, circuit breaker protected)
- **NetEase Cloud Music** - Fallback search & lyric endpoints (`https://music.163.com/api/search/get/web`, `https://music.163.com/api/song/lyric`, `3.5s` timeout)
- **Textyl** - Fallback synced lyrics (`https://api.textyl.co/api/lyrics`, `3.5s` timeout)
- **lyrics.ovh** - Fallback plain lyrics (`https://api.lyrics.ovh/v1/...`, `3.5s` timeout)
- All requests use pure-stdlib `urllib.request` with `_API_SSL_CTX`, no-redirect enforcement, and bounded response reads (`MAX_LYRICS_BYTES = 2 MB`)

**Media & CDN Proxy (Steam CEF CSP Bypass):**
- **Spotify & Steam Image/Canvas CDNs** - Fetched server-side and returned as Base64 `data:image/*` URIs (or validated HTTPS URLs for Canvas videos) because Steam CEF blocks direct external image URLs
  - Implementation: `py_modules/integrations/images/proxy.py`, `py_modules/integrations/cdp/canvas.py`
  - Exact host allowlist (`ALLOWED_IMAGE_HOSTS`): `i.scdn.co`, `mosaic.scdn.co`, `image-cdn-ak.spotifycdn.com`, `image-cdn-fa.spotifycdn.com`, `image-cdn-ak.spotifycdn.net`, `image-cdn-fa.spotifycdn.net`, `wrapped-images.spotifycdn.com`, `seed-mix-image.spotifycdn.com`, `seeded-session-images.scdn.co`, `pickasso.spotifycdn.com`, `charts-images.scdn.co`, `lineup-images.scdn.co`, `newjams-images.scdn.co`, `thisis-images.spotifycdn.com`, `lexicon-assets.spotifycdn.com`, `daily-mix.scdn.co`, `t.scdn.co`, `canvaz.scdn.co`, `cdn.cloudflare.steamstatic.com`, `shared.fastly.steamstatic.com`, `shared.akamai.steamstatic.com`, `steamcdn-a.akamaihd.net`, `store.steampowered.com`, `cdn.steampowered.com`
  - SSRF protection: DNS resolved once and verified globally routable (`ip.is_global`), rejecting loopback/private/link-local/multicast/zone-scoped IPs
  - `local-cover://` scheme also supported for embedded local music artwork (`MAX_LOCAL_COVER_BYTES = 2 MB`)

**Software & Model Distribution (User-Triggered Downloads):**
- **Flathub** - Registers remote and installs optional Spotify Desktop Flatpak (`com.spotify.Client`) in UID 1000 user scope (`py_modules/features/flatpak_installer.py`)
  - URL: `https://dl.flathub.org/repo/flathub.flatpakrepo` via `/usr/bin/flatpak`
- **GitHub Releases (`ggml-org/whisper.cpp`)** - Optional offline STT binary (`whisper-bin-ubuntu-x64.tar.gz`, pinned tag `b5130`, mandatory SHA-256 verification before extraction, allowlisted tarball members) (`py_modules/features/voice/models.py`)
- **HuggingFace (`ggerganov/whisper.cpp`)** - Optional GGML Whisper models (`tiny` 75 MB, `base` 142 MB, `small` 466 MB) pinned to immutable revision `5359861c739e955e79d9a303bcbc70fb988958b1` with mandatory SHA-256 verification (`py_modules/features/voice/models.py`)
  - Download host allowlist: `github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `huggingface.co`, `cdn-lfs.huggingface.co`, `cdn-lfs-us-1.huggingface.co`, `cas-bridge.xethub.hf.co`

**Home Automation (Outgoing Events):**
- **Home Assistant HTTP Webhook & MQTT 3.1.1 QoS 0** - Optional event emitter for `play`, `pause`, `stop`, `track_change`, `volume_change`, `game_start`, `game_stop`, `test` (`py_modules/features/ha_emitter.py`)
  - Implementation: Pure-stdlib `urllib.request` (redirects disabled) and raw TCP/TLS MQTT 3.1.1 packet encoder (`DEFAULT_MQTT_PORT = 1883`, `DEFAULT_MQTT_TOPIC = "deckify/events"`)
  - Security policy: Restricted to RFC1918 LAN IPs and `.local` mDNS names unless `allow_non_local` is enabled; loopback/link-local/cloud metadata (`169.254.169.254`) unconditionally blocked
  - Auth/Secrets: Dedicated `ha_secrets.json` (excluded from backups by `py_modules/features/backup_sanitize.py`)

**GitHub API (CI / Pages Build Only):**
- **GitHub REST API** - Fetches recent releases and CI workflow run status during GitHub Pages build (`.github/workflows/deploy-pages.yml`)
  - Auth: `${{ github.token }}`
  - Endpoints: `https://api.github.com/repos/Siroopfles/Deckify/releases`, `https://api.github.com/repos/Siroopfles/Deckify/actions/workflows/ci.yml/runs`

## Local OS & IPC Integrations

**Audio & Media Daemons:**
- **PipeWire / PulseAudio** - Sink discovery, default sink switching (docked USB-DAC/HDMI, Bluetooth profiles), stream routing, volume fading, EQ filter-chain (`deckify_eq_sink` in `eq-filter-chain.conf`), cutscene audio ducking, 16-band spectrum capture, microphone recording (`parec`)
  - Binaries: `/usr/bin/pactl`, `/usr/bin/parec`, `/usr/bin/pipewire`, `/usr/bin/pw-cli`, `/usr/bin/pw-dump`
  - Modules: `py_modules/domains/audio/engine.py`, `py_modules/domains/playback/volume.py`, `py_modules/features/equalizer.py`, `py_modules/features/equalizer_config.py`, `py_modules/features/dock.py`, `py_modules/features/bluetooth_profiles.py`, `py_modules/features/cutscene.py`, `py_modules/features/spectrum.py`, `py_modules/features/voice/recorder.py`
- **D-Bus / MPRIS2** - Exposes `org.mpris.MediaPlayer2.deckify` on the user session bus via a pure-Python D-Bus binary wire protocol codec (`py_modules/integrations/mpris/dbus_wire.py`, `py_modules/integrations/mpris/worker.py`, `py_modules/integrations/mpris/worker_manager.py`, `py_modules/integrations/mpris/service.py`); also interacts with `/usr/bin/busctl` and `/usr/bin/mpris-proxy`

**Spotify Desktop Flatpak (Optional Backend):**
- **Chrome DevTools Protocol (CDP)** - Controls `com.spotify.Client` and inspects DOM/Cosmos/GraphQL state over local WebSocket/HTTP (`http://127.0.0.1:9229/json`, `SPOTIFY_CDP_PORT = 9229`)
  - Modules: `py_modules/integrations/cdp/client.py`, `discovery.py`, `discovery_dom.py`, `player.py`, `library.py`, `jam.py`, `offline.py`, `canvas.py`, `cache.py`
  - Config/cache paths: `~/.var/app/com.spotify.Client/config/spotify`, `~/.var/app/com.spotify.Client/cache/spotify`

**SteamOS Hardware & Client:**
- **Steam VDF / ACF Local Files** - Parses binary `shortcuts.vdf` and text `libraryfolders.vdf` / `appmanifest_*.acf` to discover installed Steam and Non-Steam games (`py_modules/integrations/steam/vdf_parser.py`)
- **Controller Input (`hidraw` / `evdev`)** - Read-only passive watcher (`O_RDONLY | O_NONBLOCK`, never grabs device) for Steam Deck (`28de:1205`), Steam Controller 2026 / Triton (`28de:1302-1305`), and third-party gamepads (`py_modules/integrations/steam/input_watch.py`)
- **Desktop/System Utilities** - `/usr/bin/systemctl` (poweroff for sleep timer), `/usr/bin/brightnessctl` (pocket mode), `/usr/bin/kwin_wayland` (Desktop mode Spotify client), `/usr/bin/openssl` (self-signed HTTPS cert for local OAuth callback server), `/usr/bin/ping` & raw UDP port 9 magic packets (Wake-on-LAN in `py_modules/features/wol.py`)

**Network & Discovery:**
- **mDNS / Zeroconf** - Used by `librespot` (`with-libmdns` feature) and local QR OAuth server hostname resolution (`_get_mdns_host()` in `py_modules/integrations/spotify/oauth_server.py`)
- **Wake-on-LAN (LAN UDP)** - Sends magic packets to RFC1918 LAN targets (`py_modules/features/wol.py`, default port `9`, reachability check port `22`)

## Data Storage

**Databases:**
- **SQLite 3 (WAL mode)** - Embedded local persistence via stdlib `sqlite3` (`py_modules/core/db.py`, `py_modules/core/storage_schema.py`, migrations `py_modules/core/migrations/v1.py`–`v4.py`, `SCHEMA_VERSION = 4`)
  - Integrity: Header check + `PRAGMA quick_check` + automatic quarantine of corrupt `-wal`/`-shm`/DB files
  - Pragmas: `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `foreign_keys=ON`
  - Tables: `schema_migrations`, `listening_stats_daily`, `lyrics_offsets`, `queue_metadata`, `session_bookmarks`, `cache_index`, `offline_mutation_outbox`, `local_tracks`, `playlist_cleaner_snapshots`, `audio_features_cache`, `play_history`, `artist_releases_cache`
  - Legacy migration: One-time import of `listening_stats.json`, `lyrics_offsets.json`, `session_bookmark.json`, `discovery_mixes.json`, `offline_downloads.json` (renamed to `*.migrated.bak`)

**File Storage:**
- Local filesystem only (no cloud storage)
- Settings & secrets: `DECKY_PLUGIN_SETTINGS_DIR` (`settings.json`, `tokens.json`, `profiles.json`, `profiles/`, `ha_secrets.json`, `eq-filter-chain.conf`)
- Runtime files: `DECKY_PLUGIN_RUNTIME_DIR` (`librespot.pid`, `spotify_client.pid`, `eq.pid`, `cert.pem`, `key.pem`, `session_bookmark.json`, `onevent/onevent.sock`, `onevent/librespot-event.sh`)
- Caches:
  - Images: `<CACHE_DIR>/images/` (`50 MB` default quota, `MAX_IMAGE_BYTES = 5 MB`, `30d` TTL)
  - Lyrics: `~/.cache/deckify/lyrics/` (`py_modules/integrations/spotify/lyrics_client.py`)
  - Whisper models: `<CACHE_DIR>/voice_models/` (`py_modules/features/voice/models.py`)
  - Total cache quota: `500 MB` default (`250–1024 MB` configurable in `py_modules/core/storage_schema.py`)
- Profile backups: JSON schema v2 (`MAX_BACKUP_BYTES = 10 MB`), sensitive keys stripped (`py_modules/features/backup_sanitize.py`)

**Caching:**
- SQLite `cache_index`, `audio_features_cache`, `artist_releases_cache`
- In-memory LRU/TTL `OrderedDict` caches (e.g., lyrics cache capped at 100 entries / 1h TTL in `py_modules/integrations/spotify/lyrics_client.py`, Steam VDF game discovery cache 30s TTL in `py_modules/integrations/steam/vdf_parser.py`)
- Frontend request coalescing (`src/core/coalesce.ts`) and in-memory artwork cache (`src/shared/components/imagePipeline.ts`)

## Authentication & Identity

**Auth Provider:**
- **Spotify OAuth 2.0 with PKCE** (no client secret required; user provides Spotify Developer Client ID)
  - Authorize URL: `https://accounts.spotify.com/authorize`
  - Token URL: `https://accounts.spotify.com/api/token`
  - Scopes (`CURRENT_SCOPES_VERSION = 8`): `user-read-currently-playing`, `user-read-playback-state`, `user-modify-playback-state`, `playlist-read-private`, `playlist-read-collaborative`, `playlist-modify-public`, `playlist-modify-private`, `user-library-read`, `user-library-modify`, `user-follow-read`, `user-read-recently-played`, `user-top-read`, `user-read-playback-position`
  - Implementation: Local HTTPS callback server on port `39281` (`OAUTH_SERVER_PORT`) with self-signed TLS cert (`cert.pem`/`key.pem`), supporting `local` (`127.0.0.1`) and time-bounded `qr` (`0.0.0.0` + mDNS + single-use session nonce + explicit Deck-side client ID confirmation) modes (`py_modules/integrations/spotify/oauth_server.py`, `py_modules/integrations/spotify/oauth_html.py`)
  - Concurrency control: Reentrant async `TokenLifecycleLock` serializing refresh, profile switch, logout, and callback exchange (`py_modules/integrations/spotify/auth.py`)
  - Multi-account support: Per-profile isolation (`profiles.json`, `profiles/`, `active_profile_id` in SQLite)

## Monitoring & Observability

**Error Tracking:**
- None (no Sentry/Datadog/external telemetry); optional local privacy diagnostics bundle export (`py_modules/core/privacy.py`)

**Logs:**
- **Backend:** Python `RotatingFileHandler` with correlation IDs (`ContextVar`) and regex secret redaction for OAuth tokens, Bearer headers, `spotify_client_id`, `code_verifier`, and Home Assistant secrets (`py_modules/core/logging.py`), plus `decky.logger` (`plugin_loader` journal / Decky logs)
- **Frontend:** `console.log` / `console.error` + Decky toaster notifications (`src/core/notifications.ts`)
- **Live Debugging:** Steam Machine log watcher (`scripts/steam-log-watch.ps1`) and read-only health/CDP verification scripts (`scripts/steam-machine-test.ps1`, `scripts/steam-machine-test.sh`)

## CI/CD & Deployment

**Hosting:**
- **GitHub Releases** - Distributes `Deckify.tar.gz`, `Deckify-<tag>.zip`, and `SHA256SUMS.txt` with SLSA build provenance (`actions/attest-build-provenance@v4.2.2`)
- **GitHub Pages** - Hosts static landing page, install/uninstall scripts, and live dashboard (`site/` -> `_site/`, `.github/workflows/deploy-pages.yml`)

**CI Pipeline (GitHub Actions):**
- `.github/workflows/ci.yml` - ESLint (`--max-warnings=0`), TypeScript `tsc`, Vitest + 100% coverage + `fast-check` fuzzing, Python Verification Pyramid (`ruff`, `mypy`, test parity, test theater check, `codegen:check`, `pytest` with 100% branch coverage + per-layer ratchets, Hypothesis fuzz/chaos), ShellCheck `v0.12.0`, Gitleaks secret scan, SAST (Bandit + Semgrep + SARIF upload), `pnpm audit` + `pip-audit`, Decky Store compliance/file-size/import-layering/docs-sync/license drift checks, micro-benchmarks, Rollup build + bundle budget check, plus nightly deep fuzz & mutation gates
- `.github/workflows/codacy.yml` - Codacy Analysis CLI (`max-allowed-issues: 0`, SARIF upload)
- `.github/workflows/release.yml` - Tag-triggered (`v*`) pre-release verification, pinned `librespot` Rust build + license export, frontend build, compliance check, `git-cliff` changelog, SLSA attestation, GitHub Release creation
- `.github/workflows/canary.yml` - Non-blocking self-hosted `[self-hosted, steam-machine]` hardware canary running full CDP suite (gated behind `vars.CANARY_RUNNER_ENABLED == 'true'` or manual dispatch)
- `.github/dependabot.yml` - Weekly updates for `npm`, `pip`, and `github-actions`

## Environment Configuration

**Required CI/CD Secrets (GitHub Actions):**
- `GITHUB_TOKEN` - Gitleaks, GitHub Pages API queries, release publishing
- `CODACY_PROJECT_TOKEN` - Codacy security scan (`.github/workflows/codacy.yml`)

**Optional Repository Variables:**
- `CANARY_RUNNER_ENABLED` - Enables scheduled self-hosted Steam Machine canary (`.github/workflows/canary.yml`)

**Runtime Secrets Location (On Device, Never Committed):**
- `tokens.json` (in `DECKY_PLUGIN_SETTINGS_DIR`) - Spotify OAuth access/refresh tokens and expiry
- `ha_secrets.json` (in `DECKY_PLUGIN_SETTINGS_DIR`) - Home Assistant webhook URL/token and MQTT credentials
- `key.pem` / `cert.pem` (in `DECKY_PLUGIN_RUNTIME_DIR`) - Self-signed TLS key/cert for local OAuth callback server
- `settings.json` stores user-supplied `spotify_client_id` (excluded from backups and redacted from logs)

## Webhooks & Callbacks

**Incoming:**
- **Spotify OAuth Redirect Callback** - `https://127.0.0.1:39281/callback` (`local` mode) or `https://<mdns-host>:39281/callback` (`qr` mode) handled by temporary `asyncio` HTTPS server (`py_modules/integrations/spotify/oauth_server.py`, idle timeout `300s`, CSRF `state` + single-use nonce)
- **`librespot --onevent` Local Socket Callback** - AF_UNIX HTTP-style POST to `<DECKY_PLUGIN_RUNTIME_DIR>/onevent/onevent.sock` via `librespot-event.sh` (`py_modules/core/resilience.py`, `py_modules/core/resilience_events.py`)

**Outgoing:**
- **Home Assistant HTTP(S) Webhook** - User-configured LAN URL receiving JSON event payloads (`play`, `pause`, `stop`, `track_change`, `volume_change`, `game_start`, `game_stop`, `test`) with optional Bearer/header token (`py_modules/features/ha_emitter.py`)
- **Home Assistant MQTT Publish** - Raw MQTT 3.1.1 QoS 0 publish to configurable broker and topic (`deckify/events` default) (`py_modules/features/ha_emitter.py`)

---

*Integration audit: 2026-12-29*
