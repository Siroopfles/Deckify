---
phase: 29
plan: 03
subsystem: ui-integration-and-live-verification
tags: [tv-split-view, pipewire, spectrum-visualizer, playwright-cdp, steam-machine]
requires: [29-01, 29-02]
provides:
  - "NowPlayingTab 'TV Mode' trigger button"
  - "SettingsTab TvSettingsCard (auto-activation, visualizer toggle/style, burn-in guard)"
  - "DeckifyExpandedModal TvSplitView lifecycle, vgp_oncancel B-exit, dock/Steam Machine auto-activation"
  - "Live Steam Machine CDP + PipeWire spectrum verification and stream-upgrade fixes"
affects:
  - src/components/tabs/NowPlayingTab.tsx
  - src/components/tabs/SettingsTab.tsx
  - src/components/DeckifyExpandedModal.tsx
  - py_modules/spectrum.py
  - main.py
  - tests/test_spectrum.py
tech-stack:
  added: []
  patterns:
    - "Prefer non-deckify_eq_out Spotify sink-input IDs with 1.5s auto-upgrade from EQ fallback"
    - "Immediate SpectrumAnalyzer.evaluate_state() sync after control_playback"
key-files:
  created: []
  modified:
    - src/components/tabs/NowPlayingTab.tsx
    - src/components/tabs/SettingsTab.tsx
    - src/components/DeckifyExpandedModal.tsx
    - src/components/tabs/NowPlayingTab.test.tsx
    - src/components/tabs/SettingsTab.test.tsx
    - src/components/DeckifyExpandedModal.test.tsx
    - py_modules/spectrum.py
    - main.py
    - tests/test_spectrum.py
decisions:
  - "TvSplitView mounts inside DeckifyExpandedModal preserving hook-slot order and vgp_oncancel priority"
  - "SpectrumAnalyzer prefers direct Spotify/librespot/spotifyd sink-inputs over idle deckify_eq_out loopback"
metrics:
  completed: "2026-12-01"
requirements-completed: [TV-01, TV-02]
---

# Phase 29 Plan 03: UI Integration & Live Steam Machine Verification Summary

**One-liner:** Wired `TvSplitView` into `NowPlayingTab`, `SettingsTab`, and `DeckifyExpandedModal`, verified live on the Steam Machine via Playwright CDP & PipeWire SSH, and fixed two real-world stream-selection/playback-sync edge cases discovered during live testing.

## What Was Built

1. **Task 1 & 2 (`0685c76`):**
   - Added **"TV Mode"** trigger button to `src/components/tabs/NowPlayingTab.tsx`.
   - Added `<TvSettingsCard>` to `src/components/tabs/SettingsTab.tsx` (`tv_auto_activate_mode`, `tv_visualizer_enabled`, `tv_visualizer_style`, `tv_burnin_guard_enabled`).
   - Integrated `TvSplitView` into `src/components/DeckifyExpandedModal.tsx` with hook-slot preservation, `vgp_oncancel` `B`-exit back to `NowPlayingTab`, dock/Steam Machine auto-activation (`get_tv_context`), undock auto-exit guard (`tvAutoActivatedRef`), and `set_tv_mode_active` lifecycle.
   - Updated `NowPlayingTab.test.tsx`, `SettingsTab.test.tsx`, and `DeckifyExpandedModal.test.tsx`.

2. **Task 3 (Live Steam Machine MCP Verification & Fixes):**
   - **Live CDP & PipeWire Testing:** Connected Playwright MCP to Steam CEF CDP (`127.0.0.1:18080`) over SSH tunnel and verified:
     - `get_tv_context` returned `{ ok: true, is_steam_machine: true, is_tv_connected: true, has_external_tv_sink: true, hardware_label: "Steam Machine" }`.
     - `set_setting` rejected invalid `tv_auto_activate_mode` / `tv_visualizer_style` values and persisted valid ones.
     - `TvSplitView` rendered 50/50 split layout with dynamic album glow, `Up Next` full-height fallback (`D-07`), top-bar pills (`Romanize`, `Visualizer`, `Bottom Strip`, `Jam QR`, `Exit TV Mode`), and 16 `scaleY` bars.
     - `spectrum_bands` emitted live 15 Hz FFT data (`[0.289, 0.332, 0.345, ...]`, `active: true`, `reason: "playing"`) when playing, and `pgrep -af parec` confirmed `0` lingering `parec` processes after `set_tv_mode_active(false)`.
   - **Live-Discovered Bug Fixes:**
     - `py_modules/spectrum.py`: Preferred `include_eq_output=False` in `resolve_spotify_sink_input_ids()` so `SpectrumAnalyzer` taps the active `Spotify` sink-input instead of an idle `deckify_eq_out` loopback, with a 1.5s re-check to auto-upgrade if `spotify_client` starts after `TvSplitView` opens.
     - `main.py`: Added `await self._spectrum_analyzer.evaluate_state()` in `Plugin.control_playback()` so play/pause transitions update `SpectrumAnalyzer` immediately even when `rpc_playback.control_playback` updates `_poll_play_state` optimistically.
     - `tests/test_spectrum.py`: Added unit coverage for `control_playback` triggering `evaluate_state()`.

## Verification Results

- **Python Test Suite:** `py -3 -m unittest discover -s tests -p "test_*.py" -q` → passed (exit 0)
- **Frontend Test Suite:** `pnpm test -- --run` → passed (exit 0)
- **Typecheck & Lint:** `pnpm run typecheck` (0 errors) & `pnpm run lint` (0 errors)
- **Build:** `pnpm run build` → `dist/index.js` built cleanly
- **Steam Machine Deploy:** `scripts/steam-machine-test.ps1 -Build` → `PASS=9 WARN=3 FAIL=0`, `plugin_loader: active`, `2026-12-01 19.36.05.log` clean.
