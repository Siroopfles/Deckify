# Requirements: Deckify v0.9.0-beta.1

**Milestone:** `v0.9.0-beta.1` — UI/UX Revamp, Settings Overhaul & Next-Gen Features
**Created:** 2026-12-13
**Core Value:** Rock-solid Spotify playback and responsive, reliable controller navigation on Steam Deck and Steam Machine without UI lag, broken images, or desynchronized playback states.

## v0.9.0-beta.1 Requirements

### UI/UX Revamp & Settings Overhaul (Phase 39)

- [ ] **UI-01**: Categorized, searchable `SettingsTab` overhaul with clear grouping, live search filtering, and zero controller focus traps.
- [ ] **UI-02**: Cache & Storage dashboard showing disk usage for image cache, lyrics `.lrc` cache, and Spotify client cache with targeted Clear Cache actions.
- [ ] **UI-03**: First-Run Onboarding Wizard guiding new users through authentication, engine choice, and audio defaults.
- [ ] **UI-04**: Wire Steam Menu `Y`-button live position switch (`onSecondary` in `src/core/steamMenu.tsx` / `src/index.tsx`, positions 1–9 persisted in `localStorage`).
- [ ] **UI-05**: Add `"Move to Folder..."` UI in `PlaylistsTab` / `CollectionActionModal` wired to existing `manage_playlist_folder` backend logic.
- [ ] **UI-06**: Phase 999.1 QAM UX/styling polish + investigate Decky Loader breakage after Steam update (`2026-11-21`).

### Local Music Library & Multi-Account (Phase 40)

- [ ] **LOCAL-01**: Local MP3/FLAC file library browser (`~/Music` & `~/.local/share/Steam/steamapps/music/`) with pure-stdlib ID3/FLAC metadata parser and Base64 cover-art proxy.
- [ ] **MULTI-01**: Multi-account Spotify profile switcher in `SettingsTab` and QAM with isolated tokens and per-profile caches.

### Playlist Studio, Discovery, Lyrics & Podcasts (Phase 41)

- [ ] **LIB-01**: Playlist Duplicate & Dead-Track Cleaner — **always guarded by a confirmation modal; automated/manual tests MUST create and use a dedicated test playlist only**.
- [ ] **LIB-02**: In-Playlist search, sort, and filter bar (title, artist, date added, duration) for `PlaylistsTab` and `LikedSongsTab`.
- [ ] **LIB-03**: BPM, Energy, and Key badges on `NowPlayingTab` plus tempo/energy filter inside playlists.
- [ ] **LIB-04**: Smart Shuffle (24h no-repeat window) and Release Radar / New Drops section from followed artists.
- [ ] **LIB-05**: Podcast episode chapters (chapter markers on seekbar) and NetEase `klyric`/`tlyric` karaoke/translated lyrics rendering without extra network requests.

### Audio DSP 2.0, Bluetooth Profiles & Smart Ducking (Phase 42)

- [ ] **DSP-01**: Phase 999.2 Equalizer — manual custom preamp override slider in `SettingsTab`, `TV / Soundbar` preset, and automatic hide/replace of `Deck Speakers` on non-`acp5x` hardware.
- [ ] **DSP-02**: Configurable per-device Bluetooth Auto-Switching Audio Profiles (EQ/volume profile bound to Bluetooth device).
- [ ] **DSP-03**: Per-Game Auto-Mute on Alt-Tab / Steam Overlay toggle.
- [ ] **DSP-04**: Cutscene Auto-Pause via active game sink audio-peak detection (configurable threshold & action).
- [ ] **DSP-05**: Live Audio Latency Calibration Helper for Bluetooth / TV AV sync.

### Offline Voice Search (Phase 43)

- [x] **VOICE-01**: Offline push-to-talk voice search (`"Play Synthwave"`) using Steam Deck microphone with local-only processing and graceful fallback when unavailable.

### TV Immersion, Canvas, Pocket Mode & Ecosystem (Phase 44)

- [ ] **ECO-01**: TV Corner Mini-HUD mode for docked/10-foot viewing.
- [ ] **ECO-02**: Spotify Canvas looping video artwork via CDP (`9229`) with an explicit toggle in `SettingsTab`.
- [ ] **ECO-03**: Pocket Mode (screen off / audio-only with input lock except volume/skip chords).
- [ ] **ECO-04**: Wake-on-LAN / Steam Machine Companion control helper.
- [ ] **ECO-05**: Local Webhook / MQTT event emitter for Home Assistant integrations (configurable in `SettingsTab`).
- [ ] **ECO-06**: 1-click Spotify Flatpak (`com.spotify.Client`) in-app installer with progress feedback.

### Safe Mode Recovery, Portability & Live Verification (Phase 45)

- [ ] **SAFE-01**: Diagnostic-gated Safe Mode Recovery Toggle that checks whether a feature actually caused an issue before disabling it, with clear user guidance.
- [ ] **SAFE-02**: Per-Device Layout Export/Import (JSON export/import of layout & per-device preferences).
- [ ] **LIVE-01**: Full end-to-end live Steam Machine CDP/SSH verification across new UI/Settings/audio/ecosystem features and green CI gates (no relaxed thresholds).

## Out of Scope

- **Last.fm / ListenBrainz scrobbling (`SCROBBLE-01`)** — permanently removed by user decision (2026-12-13).
- **Quick Mood / Session Timer Presets** — excluded by user decision (2026-12-13).
- Rewriting `librespot` / `spotifyd` from scratch.
- Relaxing any CI threshold (`ruff`, `mypy strict`, `vitest.config.ts` 95%, `pytest --cov-fail-under=95`, Bandit HIGH/CRITICAL gate).

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| UI-01 | Phase 39 | Pending |
| UI-02 | Phase 39 | Pending |
| UI-03 | Phase 39 | Pending |
| UI-04 | Phase 39 | Pending |
| UI-05 | Phase 39 | Pending |
| UI-06 | Phase 39 | Pending |
| LOCAL-01 | Phase 40 | Pending |
| MULTI-01 | Phase 40 | Pending |
| LIB-01 | Phase 41 | Pending |
| LIB-02 | Phase 41 | Pending |
| LIB-03 | Phase 41 | Pending |
| LIB-04 | Phase 41 | Pending |
| LIB-05 | Phase 41 | Pending |
| DSP-01 | Phase 42 | Pending |
| DSP-02 | Phase 42 | Pending |
| DSP-03 | Phase 42 | Pending |
| DSP-04 | Phase 42 | Pending |
| DSP-05 | Phase 42 | Pending |
| VOICE-01 | Phase 43 | Complete |
| ECO-01 | Phase 44 | Pending |
| ECO-02 | Phase 44 | Pending |
| ECO-03 | Phase 44 | Pending |
| ECO-04 | Phase 44 | Pending |
| ECO-05 | Phase 44 | Pending |
| ECO-06 | Phase 44 | Pending |
| SAFE-01 | Phase 45 | Pending |
| SAFE-02 | Phase 45 | Pending |
| LIVE-01 | Phase 45 | Pending |
