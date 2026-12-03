# Phase 33: Resilience, Rate-Limit Discipline, Lifecycle & PipeWire/Audio Hardening - Discussion Log

**Date:** 2026-12-03
**Areas Discussed:**
1. Circuit Breaker & 429 Feedback (`RESIL-01`, `RESIL-02`)
2. Input Coalescing & `AbortController` (`RESIL-03`)
3. Audio Sink Loss & Hot-Plug (`AUDIO-01`, `PLAT-05`)
4. Spotify Connect Multi-Device Handoff & Audio Tuning (`AUDIO-02`, `AUDIO-03`)

## Q&A Summary

1. **Circuit Breaker & 429 UI Feedback:** `PlaybackStatusPill` (`"Reconnecting…"`) for background issues; Decky toast only on explicit user action failure.
2. **Polling during Retry-After / Open Circuit:** Pause all background polling completely until `Retry-After` expires; keep `librespot --onevent` push updates active.
3. **Token-Bucket Scheduler Priority:** User playback actions preempt background `lyrics`/`stats`/`cover` fetches.
4. **Seek & Volume Input Coalescing:** Immediate optimistic UI stepping + trailing coalesced RPC (~200–250ms).
5. **AbortController Scope:** Cancel in-flight requests across all tab/search/lyrics/discovery fetches on tab switch or input change.
6. **Rapid Next/Prev Taps:** Coalesce within ~150ms window so rapid taps advance cleanly without RPC storm.
7. **Audio Sink Loss (`PLAT-05`):** Auto-pause + notification (`"Audio output disconnected — paused"`) as default, configurable as an option in Settings.
8. **Sink Reconnect (`AUDIO-01`):** Bind/select sink in paused state; wait for user Play.
9. **PipeWire Monitoring (`AUDIO-01`):** Event-driven (`pactl subscribe` / `pw-mon`) with watchdog restart + `steamwebhelper`/`Chromium` deny-list.
10. **Connect Takeover (`AUDIO-03`):** Passively follow (`"Playing on [Device]"`) + `"Switch to Deck"` button; do not fight to reclaim.
11. **Controls on External Device (`AUDIO-03`):** Remote-control the active external device; switch to local only on explicit `"Switch to Deck"` / Devices selection.
12. **Audio Tuning Defaults (`AUDIO-02`):** ReplayGain `"track"` enabled by default, 10-band EQ + crossfade driven from `SettingsV2` without extra latency, SteamOS-tuned `librespot` flags.
