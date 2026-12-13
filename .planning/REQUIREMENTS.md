# Requirements: Deckify v0.8.0-beta.7

**Milestone:** `v0.8.0-beta.7` — CI Strict Quality Gates & PR #29 Closure
**Created:** 2026-12-13
**Core Value:** Rock-solid Spotify playback and responsive, reliable controller navigation on Steam Deck and Steam Machine without UI lag, broken images, or desynchronized playback states.

## v0.8.0-beta.7 Requirements

### CI Strict Quality Gates

- [ ] **CI-01**: Restore the full `ruff` rule set in `pyproject.toml` (remove temporary `ignore` list and `per-file-ignores`) and resolve all `ruff check .` errors across Python source, scripts, and tests (including duplicate keys in `py_modules/features/cjk_tables.py`).
- [ ] **CI-02**: Resolve all `mypy --strict` errors in `py_modules/contracts` and `py_modules/core` (and checked imports) without weakening `strict = true` in `pyproject.toml`.
- [ ] **CI-03**: Achieve `>= 95%` global Vitest coverage (`lines`, `functions`, `statements`) under `vitest.config.ts` without lowering thresholds, by adding real unit tests for uncovered files (`src/core/steamMenu.tsx`, `src/core/rpcClient.ts`, `src/core/themeBus.ts`, `src/core/pluginRuntime.tsx`).
- [ ] **CI-04**: Update `scripts/check_test_parity.py` to resolve the archived baseline (`.planning/milestones/v0.8.0-beta.6-phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/test-parity-baseline.json`), and pass `pytest --cov-fail-under=95` and `pytest -m "fuzz or chaos"`.
- [ ] **CI-05**: Restore full Bandit SARIF upload (remove `-ll` filter in `.github/workflows/ci.yml`), triage/resolve actionable `note`-level alerts, confirm all checks on PR #29 pass, and prepare PR #29 for merge into `main`.

## Future Requirements (Queued for `v0.9.0-beta.1`)

- **UI/UX Revamp & Settings Overhaul**: Complete Settings categorization/search, QOL revamp, live Steam Machine CDP testing, Phase 999.1 QAM styling, First-Run Onboarding Wizard, Steam Menu `Y` position switch, Move playlist to folder UI, Cache & Storage dashboard.
- **`LOCAL-01`**: Local MP3/FLAC file library browser (`~/Music` & Steam soundtracks) with pure-stdlib ID3/FLAC metadata & Base64 cover-art proxy.
- **`MULTI-01`**: Multi-account Spotify profile switcher in `SettingsTab` / QAM.
- **`VOICE-01`**: Offline push-to-talk voice search (`"Play Synthwave"`).
- **Playlist Duplicate & Dead-Track Cleaner**: Always guarded by a confirm modal; tests MUST create and use a dedicated test playlist only.
- **Discovery, Lyrics & Podcasts**: In-Playlist search/sort/filter, BPM/Energy/Key badges & tempo filter, Smart Shuffle (24h no-repeat), Release Radar / New Drops, Podcast chapters, NetEase `klyric`/`tlyric`.
- **Audio DSP & Bluetooth**: Phase 999.2 EQ (manual preamp override + `TV / Soundbar` preset), Bluetooth Auto-Switching Audio Profiles (configurable per device), Per-Game Auto-Mute on Alt-Tab/Overlay, Cutscene Auto-Pause (audio-peak), Live Audio Latency Calibration Helper.
- **TV, CDP, Power & Smart Home**: TV Corner Mini-HUD, Spotify Canvas (CDP + toggle), Pocket Mode, Wake-on-LAN / Steam Machine Companion, Webhook/MQTT (Home Assistant), 1-click Spotify Flatpak installer.
- **Safe Mode & Portability**: Diagnostic-gated Safe Mode Recovery Toggle (detects whether a feature caused an issue before disabling, with clear guidance) + Per-Device Layout Export/Import.
- **Pending Todo**: Investigate Decky Loader breakage after Steam update (`2026-11-21`).

## Out of Scope

- **Last.fm / ListenBrainz scrobbling (`SCROBBLE-01`)** — permanently removed by user decision (2026-12-13).
- **Quick Mood / Session Timer Presets** — excluded by user decision (2026-12-13).
- Rewriting `librespot` / `spotifyd` from scratch.
- Relaxing any CI threshold (`ruff`, `mypy strict`, `vitest.config.ts` 95%, `pytest --cov-fail-under=95`, Bandit SARIF).

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| CI-01 | Phase 38 | Pending |
| CI-02 | Phase 38 | Pending |
| CI-03 | Phase 38 | Pending |
| CI-04 | Phase 38 | Pending |
| CI-05 | Phase 38 | Pending |
