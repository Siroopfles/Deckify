---
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
verified: 2026-12-01T19:42:00Z
status: human_needed
score: 21/22 must-haves verified
covered_files:
  - ".planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-01-PLAN.md"
  - ".planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-01-SUMMARY.md"
  - ".planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-02-PLAN.md"
  - ".planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-02-SUMMARY.md"
  - ".planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-03-PLAN.md"
  - ".planning/phases/29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz/29-03-SUMMARY.md"
  - "main.py"
  - "py_modules/common.py"
  - "py_modules/dock.py"
  - "py_modules/eco.py"
  - "py_modules/spectrum.py"
  - "src/components/DeckifyExpandedModal.test.tsx"
  - "src/components/DeckifyExpandedModal.tsx"
  - "src/components/TvSplitView.test.tsx"
  - "src/components/TvSplitView.tsx"
  - "src/components/tabs/NowPlayingTab.test.tsx"
  - "src/components/tabs/NowPlayingTab.tsx"
  - "src/components/tabs/SettingsTab.test.tsx"
  - "src/components/tabs/SettingsTab.tsx"
  - "src/types.ts"
  - "tests/test_spectrum.py"
covered_digest: "v4:sha256:32658f5e33a3ac796cb50b1eea5bc40267ea27e8acb8fc400fd23f204e7ebc14"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Open TvSplitView on a 1080p/4K TV while playing a CJK track with phonetic romanization enabled (e.g., Japanese/Korean/Chinese track with long lyric lines)."
    expected: "Long CJK lyric lines and romanization subtitles wrap cleanly within the Right Pane column width without horizontal overflow or clipping active-line center scrolling."
    why_human: "Marked verification: backstop in 29-02-PLAN.md; CSS word-break/overflowWrap rules are present in TvSplitView.tsx, but actual CEF 10-foot text wrapping and scrollIntoView centering geometry cannot be verified in shallow Vitest renders."
---

# Phase 29: 10-Foot Docked TV Split-View Mode & PipeWire Spectrum Visualizer Verification Report

**Phase Goal:** Users can transform a docked Steam Deck into a living-room TV interface featuring large cover art, dynamic glow, 10-foot dual-line karaoke lyrics, queue preview, and a strictly modal-scoped 16-band real-time PipeWire audio spectrum visualizer.
**Verified:** 2026-12-01T19:42:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC-1: User can manually toggle 10-Foot Docked TV Split-View Mode (`TvSplitView.tsx`) or have it auto-activate when `DockAudioSwitcher` detects an external HDMI/USB-DAC dock | ✓ VERIFIED | `NowPlayingTab.tsx` (`now-playing-tv-mode-btn`), `TvSplitView.tsx` (50/50 split + Jam QR + dual-line karaoke + Up Next), `DeckifyExpandedModal.tsx` (`on_open`/`live_hotplug` + `dock_audio_switched`), `dock.py` (`get_tv_hardware_context`) |
| 2 | SC-2: Optional 16-band real-time PipeWire spectrum visualizer (`parec --monitor-stream` at 15 Hz via `resolve_spotify_sink_input_ids()`) animates via GPU-composited CSS `scaleY` transforms | ✓ VERIFIED | `py_modules/spectrum.py` (`SpectrumAnalyzer`, `FRAME_INTERVAL_S = 1.0/15.0`, `resolve_spotify_sink_input_ids`), `TvSplitView.tsx` (`SpectrumVisualizer` `transform: scaleY(...)`, `willChange: "transform"`) |
| 3 | SC-3: Closing `TvSplitView`, pausing playback, or activating Eco-Mode terminates `parec` within `<100ms` | ✓ VERIFIED | `py_modules/spectrum.py` (`_terminate_proc`: `SIGTERM` 50ms + `SIGKILL` 40ms), `main.py` (`_unload`, `stop_librespot`, `switch_audio_backend`, `control_playback`, `_poll_playback`), `tests/test_spectrum.py` |
| 4 | `compute_16_bands` converts 1024-sample s16le mono PCM frames at 24 kHz into 16 normalized `[0.0..1.0]` bands using pure-Python stdlib | ✓ VERIFIED | `py_modules/spectrum.py` L14-91 (`math`/`struct` only); `tests/test_spectrum.py` passes |
| 5 | `SpectrumAnalyzer` spawns `parec --monitor-stream=<id>` strictly for numeric `resolve_spotify_sink_input_ids()` IDs with `LD_LIBRARY_PATH` stripped and no `shell=True` | ✓ VERIFIED | `py_modules/spectrum.py` L223-254 (`sink_input_id.isdigit()`, `env.pop("LD_LIBRARY_PATH", None)`, `asyncio.create_subprocess_exec`) |
| 6 | Remote device / missing `parec` / Eco-Mode / pause emit expected `spectrum_bands` gating payloads | ✓ VERIFIED | `py_modules/spectrum.py` L150-169, L211-233 (`closed`, `eco_mode`, `paused`, `parec_unavailable`, `remote_device`); tested in `tests/test_spectrum.py` |
| 7 | `classify_sink` recognizes DisplayPort sinks as `"hdmi"`, and `get_tv_hardware_context` detects both docked Steam Decks and SteamOS Steam Machines | ✓ VERIFIED | `py_modules/dock.py` L28-29, L440-492; tested in `tests/test_spectrum.py` & `tests/test_dock.py` |
| 8 | `DEFAULT_SETTINGS` and `Plugin.set_setting` persist and validate all 4 `tv_*` settings | ✓ VERIFIED | `py_modules/common.py` L184-187; `main.py` L977, L995-1007, L1176-1177 |
| 9 | Left Pane (no active track) renders placeholder icon inside `DeckifyImage` with `"Nothing Playing"` heading and empty-state body | ✓ VERIFIED | `TvSplitView.tsx` L346-371; tested in `TvSplitView.test.tsx` |
| 10 | Right Pane (no lyrics) collapses lyrics region and expands Up Next to 100% height (`"Queue is empty"` when empty) | ✓ VERIFIED | `TvSplitView.tsx` L580-671; tested in `TvSplitView.test.tsx` |
| 11 | Right Pane (lyrics in-flight) displays `"Loading lyrics…"` inside lyrics container | ✓ VERIFIED | `TvSplitView.tsx` L539-541; tested in `TvSplitView.test.tsx` |
| 12 | Spectrum visualizer hides bars and renders `"Remote device — local spectrum off"` or `"Eco-Mode active"` status pill | ✓ VERIFIED | `TvSplitView.tsx` L126-137, L212-222; tested in `TvSplitView.test.tsx` |
| 13 | `TvSplitView` 50/50 split displays 1:1 `DeckifyImage` with `--deckify-accent` glow, title/artist, `ProgressScrubBar`, transport, karaoke lyrics, Up Next, and 16 `scaleY` bars | ✓ VERIFIED | `TvSplitView.tsx` L438-733; tested in `TvSplitView.test.tsx` |
| 14 | Ambient / Burn-in Guard (`verification: backstop`) dims static UI chrome (`opacity: 0.72`) after 5 minutes of no input and restores to `1.0` on input | ✓ VERIFIED | `TvSplitView.tsx` L159-191, L697; behavioral test in `TvSplitView.test.tsx` L424-448 (`vi.advanceTimersByTime(300_000)`) passes |
| 15 | Left Pane paused state decays bars to `scaleY(0.04)` flat idle baseline with zero layout shift | ✓ VERIFIED | `TvSplitView.tsx` L28, L224, L250; tested in `TvSplitView.test.tsx` |
| 16 | TV Top Bar & Left Pane transport use `<Focusable flow-children="horizontal">` with `width: "auto"`, `minWidth: "auto"`, `flexShrink: 0` | ✓ VERIFIED | `TvSplitView.tsx` L31-46, L316-342, L382-399 |
| 17 | Up Next renders 0 items as `"Queue is empty"`, 1–4 beneath lyrics, or up to 10 when lyrics absent | ✓ VERIFIED | `TvSplitView.tsx` L652, L599-620; tested in `TvSplitView.test.tsx` |
| 18 | Left Pane title/artist clamp to 2 lines; Up Next rows use `minWidth: 0`, `whiteSpace: "nowrap"`, `textOverflow: "ellipsis"` | ✓ VERIFIED | `TvSplitView.tsx` L54-68, L475-480, L612-617 |
| 19 | Long CJK lyric lines and romanization subtitles wrap cleanly without horizontal overflow or clipping active line scroll centering (`verification: backstop`) | ? INSUFFICIENT_SPEC | CSS rules (`overflowWrap: "anywhere"`, `wordBreak: "break-word"`, `overflowX: "hidden"`) present in `TvSplitView.tsx` L270-284, L532-566, but no visual/CEF layout test exercises CJK wrapping geometry — routed to human verification |
| 20 | `NowPlayingTab` exposes `"TV Mode"` pill button invoking `onEnterTvMode` | ✓ VERIFIED | `NowPlayingTab.tsx` L639-646; tested in `NowPlayingTab.test.tsx` |
| 21 | `SettingsTab` renders `<TvSettingsCard>` with all 4 `tv_*` controls without shifting `SettingsTab` hook slots | ✓ VERIFIED | `SettingsTab.tsx` L259-375, L2173; tested in `SettingsTab.test.tsx` |
| 22 | `DeckifyExpandedModal` appends `tvModeActive`, routes `TvSplitView`, pops overlays before `B`-exit to `NowPlayingTab`, handles dock/Steam Machine auto-activation & undock auto-exit guard, and syncs `set_tv_mode_active` | ✓ VERIFIED | `DeckifyExpandedModal.tsx` L297-300, L1119-1168, L2027-2035, L2188-2215; tested in `DeckifyExpandedModal.test.tsx` |

**Score:** 21/22 truths verified (1 `insufficient_spec` routed to human verification)

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `py_modules/spectrum.py` | `SpectrumAnalyzer`, `compute_16_bands`, `<100ms` teardown | ✓ VERIFIED | 309 lines, exports all symbols |
| `py_modules/dock.py` | DisplayPort `classify_sink`, `get_tv_hardware_context` | ✓ VERIFIED | 492 lines, exports `classify_sink`, `build_tv_hardware_context`, `get_tv_hardware_context` |
| `py_modules/common.py` | `tv_*` `DEFAULT_SETTINGS` keys | ✓ VERIFIED | L184-187 |
| `main.py` | `set_tv_mode_active`, `get_tv_context`, `set_setting` allowlists, lifecycle | ✓ VERIFIED | All RPCs & lifecycle hooks verified |
| `tests/test_spectrum.py` | Unit tests for FFT, isolation, teardown, gating, context | ✓ VERIFIED | Passes under `unittest` |
| `src/types.ts` | TV & Spectrum types and settings/status extensions | ✓ VERIFIED | L383-402, L489 |
| `src/components/TvSplitView.tsx` | 10-foot 50/50 TV Split-View & 16-band `scaleY` visualizer | ✓ VERIFIED | 733 lines, compiles & lints cleanly |
| `src/components/TvSplitView.test.tsx` | Vitest suite for `TV-01` & `TV-02` | ✓ VERIFIED | 7/7 tests pass |
| `src/components/tabs/NowPlayingTab.tsx` | `"TV Mode"` button triggering `onEnterTvMode` | ✓ VERIFIED | L639-646 |
| `src/components/tabs/SettingsTab.tsx` | `TvSettingsCard` | ✓ VERIFIED | L259-375, L2173 |
| `src/components/DeckifyExpandedModal.tsx` | `TvSplitView` routing, `vgp_oncancel`, auto-activation, `set_tv_mode_active` | ✓ VERIFIED | Hook-slot order preserved at L297 |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `py_modules/spectrum.py` | `py_modules/engine.py` | `resolve_spotify_sink_input_ids()` | ✓ WIRED | Verified via `verify.key-links` |
| `main.py` | `py_modules/spectrum.py` | `_spectrum_analyzer` lifecycle | ✓ WIRED | Verified via `verify.key-links` |
| `py_modules/dock.py` | `py_modules/rpc_playback.py` | `detect_host_hardware_label()` | ✓ WIRED | Verified via `verify.key-links` |
| `src/components/TvSplitView.tsx` | `src/utils/themeBus.ts` | `useAccentTheme()` & CSS vars | ✓ WIRED | Verified via `verify.key-links` |
| `src/components/TvSplitView.tsx` | `@decky/api` | `addEventListener("spectrum_bands")` | ✓ WIRED | Verified via `verify.key-links` |
| `src/components/TvSplitView.tsx` | `src/components/common/JamQrModal.tsx` | `onOpenJamModal` | ✓ WIRED | Verified via `verify.key-links` |
| `src/components/DeckifyExpandedModal.tsx` | `src/components/TvSplitView.tsx` | Conditional `<TvSplitView />` | ✓ WIRED | Verified via `verify.key-links` |
| `src/components/DeckifyExpandedModal.tsx` | `main.py` | `set_tv_mode_active` & `dock_audio_switched` | ✓ WIRED | Verified via `verify.key-links` |
| `src/components/tabs/NowPlayingTab.tsx` | `src/components/DeckifyExpandedModal.tsx` | `onEnterTvMode` prop | ✓ WIRED | Verified via `verify.key-links` |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Phase 29 Python unit tests (`test_spectrum`, `test_dock`, `test_eco`) | `PYTHONPATH=tests py -3 -m unittest tests.test_spectrum tests.test_dock tests.test_eco -q` | 49 tests ran in 1.425s, OK | ✓ PASS |
| Full Vitest frontend suite (incl. `TvSplitView.test.tsx`, `NowPlayingTab.test.tsx`, `SettingsTab.test.tsx`, `DeckifyExpandedModal.test.tsx`) | `pnpm test -- --run` | 31 files, 421 tests passed | ✓ PASS |
| TypeScript & ESLint | `pnpm run typecheck; pnpm run lint` | 0 TypeScript errors, 0 ESLint errors | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| TV-01 | 29-01, 29-02, 29-03 | 10-Foot Docked TV Split-View Mode (`TvSplitView.tsx`, dual-line karaoke, Up Next, Jam QR, Dock/Steam Machine auto-activation) | ? NEEDS HUMAN | Code & unit tests verified; 10-foot CJK lyric wrapping check (`backstop`) awaits visual confirmation |
| TV-02 | 29-01, 29-02, 29-03 | 16-band real-time PipeWire spectrum visualizer (`parec --monitor-stream`, `scaleY`, `<100ms` teardown) | ✓ SATISFIED | Verified in `py_modules/spectrum.py`, `TvSplitView.tsx`, `tests/test_spectrum.py`, `TvSplitView.test.tsx` |

### Anti-Patterns Found

None — zero `TBD`, `FIXME`, `XXX`, `TODO`, `HACK`, `PLACEHOLDER`, or stub implementations found in Phase 29 files.

### Human Verification Required

### 1. 10-Foot CJK Dual-Line Lyric Wrapping & Scroll Centering

**Test:** Open `TvSplitView` on a 1080p/4K TV while playing a CJK track with phonetic romanization enabled (e.g., Japanese/Korean/Chinese track with long lyric lines).
**Expected:** Long CJK lyric lines and romanization subtitles wrap cleanly within the Right Pane column width without horizontal overflow or clipping active-line center scrolling.
**Why human:** Marked `verification: backstop` in `29-02-PLAN.md`; CSS `overflowWrap: "anywhere"` and `wordBreak: "break-word"` rules are present in `TvSplitView.tsx`, but actual Steam CEF 10-foot layout wrapping and `scrollIntoView` centering geometry cannot be verified in shallow Vitest renders.

### Gaps Summary

No blocking code gaps or failed automated checks were found. All 11 Phase 29 artifacts exist, are substantive, and are wired end-to-end across Python and React. One `verification: backstop` truth (10-foot CJK lyric wrapping geometry in Steam CEF) requires human visual confirmation, setting overall status to `human_needed`.

---

_Verified: 2026-12-01T19:42:00Z_
_Verifier: the agent (gsd-verifier)_
