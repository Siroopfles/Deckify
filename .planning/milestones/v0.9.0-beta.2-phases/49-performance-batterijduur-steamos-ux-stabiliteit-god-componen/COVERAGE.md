# API Coverage — Phase 49

No new external API integration: Phase 49 focuses on performance, battery life, SteamOS UX, stability hardening, and god-component decomposition of existing integrations without adding new external API surface.

| Capability | Status | Reason |
| --- | --- | --- |
| Spotify Web API (client & library) | INTEGRATE | Existing integration hardened and decomposed (`playlists.py`, `discovery.py`, `client.py`) with re-export barrels and preserved rate-limit/cache safeguards. |
| LRCLIB lyrics API | INTEGRATE | Existing lookup hardened with dedicated circuit breaker (`INT-30`, `D-17`), HTTP 429 fallback, and `safe=""` URL quoting. |
| Steam CEF CDP bridge | INTEGRATE | Existing bridge hardened with SVG data-URI blocking, HTML sanitization, Jam URL validation, offset-aware pagination, and batched availability lookups (`INT-34..INT-36`). |
| MPRIS D-Bus service | INTEGRATE | Existing service hardened and split (`worker_manager.py`) with non-blocking stdout writes, proper D-Bus error names, and `CanSeek` updates (`INT-37`). |
