---
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
verified: 2026-12-02T17:48:45Z
status: passed
score: 22/22 must-haves verified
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
  - "tests/test_dock.py"
  - "tests/test_spectrum.py"
covered_digest: "v4:sha256:236b045d5e76f05da0ce8125c7f4d259657a9c7d509d16d6a521456ee51964d2"
behavior_unverified: 0
overrides_applied: 0
---

# Phase 29: 10-Foot Docked TV Split-View Mode & PipeWire Spectrum Visualizer Verification Report

**Phase Goal:** Users can transform a docked Steam Deck into a living-room TV interface featuring large cover art, dynamic glow, 10-foot dual-line karaoke lyrics, queue preview, and a strictly modal-scoped 16-band real-time PipeWire audio spectrum visualizer.
**Verified:** 2026-12-02T17:48:45Z
**Status:** passed
**Re-verification:** Yes — re-verified after code-review fixes (`29-REVIEW-FIX.md` + `d69ce46`) in `py_modules/spectrum.py`, `py_modules/dock.py`, `src/components/DeckifyExpandedModal.tsx`, and `src/components/TvSplitView.tsx`

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC-1: User can manually toggle 10-Foot Docked TV Split-View Mode (`TvSplitView.tsx`) or have it auto-activate when `DockAudioSwitcher` detects an external HDMI/USB-DAC dock | ✓ VERIFIED | `NowPlayingTab.tsx` (`now-playing-tv-mode-btn`), `TvSplitView.tsx` (50/50 split + Jam QR + dual-line karaoke + Up Next), `DeckifyExpandedModal.tsx` (`on_open`/`live_hotplug` + `dock_audio_switched`), `dock.py` (`evaluate_now` populates `_last_sinks` before auto-switch return, `get_tv_hardware_context`); `29-UAT.md` Tests 1, 2, 5 passed |
| 2 | SC-2: Optional 16-band real-time PipeWire spectrum visualizer (`parec --monitor-stream` at 15 Hz via `resolve_spotify_sink_input_ids()`) animates via GPU-composited CSS `scaleY` transforms | ✓ VERIFIED | `py_modules/spectrum.py` (`SpectrumAnalyzer`, `FRAME_INTERVAL_S = 1.0/15.0`, `resolve_spotify_sink_input_ids`, `_state_lock`), `TvSplitView.tsx` (`SpectrumVisualizer` `transform: scaleY(...)`, `willChange: "transform"`); `29-UAT.md` Test 3 passed |
| 3 | SC-3: Closing `TvSplitView`, pausing playback, or activating Eco-Mode terminates `parec` within `<100ms` | ✓ VERIFIED | `py_modules/spectrum.py` (`_terminate_proc`: `SIGTERM` 50ms + `SIGKILL` 40ms, serialized via `_state_lock`), `main.py` (`_unload`, `stop_librespot`, `switch_audio_backend`, `control_playback`, `_poll_playback`), `tests/test_spectrum.py`; `29-UAT.md` Test 3 passed |
| 4 | `compute_16_bands` converts 1024-sample s16le mono PCM frames at 24 kHz into 16 normalized `[0.0..1.0]` bands using pure-Python stdlib | ✓ VERIFIED | `py_modules/spectrum.py` (`math`/`struct` only); `tests/test_spectrum.py` passes |
| 5 | `SpectrumAnalyzer` spawns `parec --monitor-stream=<id>` strictly for numeric `resolve_spotify_sink_input_ids()` IDs with `LD_LIBRARY_PATH` stripped and no `shell=True` | ✓ VERIFIED | `py_modules/spectrum.py` (`numeric_ids = [sid for sid in ids if isinstance(sid, str) and sid.isdigit()]`, `env.pop("LD_LIBRARY_PATH", None)`, `asyncio.create_subprocess_exec`) |
| 6 | Remote device / missing `parec` / Eco-Mode / pause emit expected `spectrum_bands` gating payloads | ✓ VERIFIED | `py_modules/spectrum.py` (`closed`, `eco_mode`, `paused`, `parec_unavailable`, `remote_device`, `_emit` with `_on_emit_done` and unawaited coroutine cleanup); tested in `tests/test_spectrum.py` |
| 7 | `classify_sink` recognizes DisplayPort sinks as `"hdmi"`, and `get_tv_hardware_context` detects both docked Steam Decks and SteamOS Steam Machines | ✓ VERIFIED | `py_modules/dock.py` (`evaluate_now` guards `raw_sinks` and sets `_last_sinks` before early return); tested in `tests/test_spectrum.py` & `tests/test_dock.py` |
| 8 | `DEFAULT_SETTINGS` and `Plugin.set_setting` persist and validate all 4 `tv_*` settings | ✓ VERIFIED | `py_modules/common.py`; `main.py`; `29-UAT.md` Test 5 passed |
| 9 | Left Pane (no active track) renders placeholder icon inside `DeckifyImage` with `"Nothing Playing"` heading and empty-state body | ✓ VERIFIED | `TvSplitView.tsx` (`TvEmptyLeftPane`, `status?.track_meta ?? status?.track ?? null`); tested in `TvSplitView.test.tsx` |
| 10 | Right Pane (no lyrics) collapses lyrics region and expands Up Next to 100% height (`"Queue is empty"` when empty) | ✓ VERIFIED | `TvSplitView.tsx` (`TvUpNextPane`); tested in `TvSplitView.test.tsx` |
| 11 | Right Pane (lyrics in-flight) displays `"Loading lyrics…"` inside lyrics container | ✓ VERIFIED | `TvSplitView.tsx`; tested in `TvSplitView.test.tsx` |
| 12 | Spectrum visualizer hides bars and renders `"Remote device — local spectrum off"` or `"Eco-Mode active"` status pill | ✓ VERIFIED | `TvSplitView.tsx`; tested in `TvSplitView.test.tsx` |
| 13 | `TvSplitView` 50/50 split displays 1:1 `DeckifyImage` with `--deckify-accent` glow, title/artist, `ProgressScrubBar`, transport, karaoke lyrics, Up Next, and 16 `scaleY` bars | ✓ VERIFIED | `TvSplitView.tsx` (`TvLeftPane` uses `track_meta ?? track`); tested in `TvSplitView.test.tsx` (8/8 passed) & `29-UAT.md` Test 1 |
| 14 | Ambient / Burn-in Guard (`verification: backstop`) dims static UI chrome (`opacity: 0.72`) after 5 minutes of no input and restores to `1.0` on input | ✓ VERIFIED | `TvSplitView.tsx` (`useBurnInGuard`); `TvSplitView.test.tsx` (`vi.advanceTimersByTime(300_000)`); `29-UAT.md` Test 6 verified live on Steam Machine via Playwright CDP |
| 15 | Left Pane paused state decays bars to `scaleY(0.04)` flat idle baseline with zero layout shift | ✓ VERIFIED | `TvSplitView.tsx` (`IDLE_SCALE = 0.04`); tested in `TvSplitView.test.tsx` & `29-UAT.md` Test 3 |
| 16 | TV Top Bar & Left Pane transport use `<Focusable flow-children="horizontal">` with `DeckifyPillButton` focus highlight (`G-29-1` resolved) and `width: "auto"`, `flexShrink: 0` | ✓ VERIFIED | `TvSplitView.tsx` (`DeckifyPillButton`, `TvTransportBar`); tested in `TvSplitView.test.tsx` (8/8 passed) & `29-UAT.md` Test 2 |
| 17 | Up Next renders 0 items as `"Queue is empty"`, 1–4 beneath lyrics, or up to 10 when lyrics absent | ✓ VERIFIED | `TvSplitView.tsx`; tested in `TvSplitView.test.tsx` |
| 18 | Left Pane title/artist clamp to 2 lines; Up Next rows use `minWidth: 0`, `whiteSpace: "nowrap"`, `textOverflow: "ellipsis"` | ✓ VERIFIED | `TvSplitView.tsx` (`CLAMP_2_LINES`, `ELLIPSIS_ROW_TEXT`) |
| 19 | Long CJK lyric lines and romanization subtitles wrap cleanly without horizontal overflow or clipping active line scroll centering (`verification: backstop`) | ✓ VERIFIED | `TvSplitView.tsx` (`overflowWrap: "anywhere"`, `wordBreak: "break-word"`, `overflowX: "hidden"`); directly observed and passed in live Steam Machine Playwright CDP UAT (`29-UAT.md` Test 4) |
| 20 | `NowPlayingTab` exposes `"TV Mode"` pill button invoking `onEnterTvMode` | ✓ VERIFIED | `NowPlayingTab.tsx`; tested in `NowPlayingTab.test.tsx` (17/17 passed) |
| 21 | `SettingsTab` renders `<TvSettingsCard>` with all 4 `tv_*` controls without shifting `SettingsTab` hook slots | ✓ VERIFIED | `SettingsTab.tsx`; tested in `SettingsTab.test.tsx` & `29-UAT.md` Test 5 |
| 22 | `DeckifyExpandedModal` appends `tvModeActive`, routes `TvSplitView`, pops overlays before `B`-exit to `NowPlayingTab`, blocks pointer/focus when overlays are open, handles dock/Steam Machine auto-activation & undock auto-exit guard, and syncs `set_tv_mode_active` | ✓ VERIFIED | `DeckifyExpandedModal.tsx` (`tabIndex`/`inert`/`pointerEvents` guard on `TvSplitView` wrapper at L2189–2199); tested in `DeckifyExpandedModal.test.tsx` (34/34 passed) & `29-UAT.md` Tests 1, 2, 5 |

**Score:** 22/22 truths verified (0 `behavior_unverified`)

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `py_modules/spectrum.py` | `SpectrumAnalyzer`, `compute_16_bands`, `<100ms` teardown | ✓ VERIFIED | Exists, substantive, wired (`_state_lock`, `_on_emit_done`, `numeric_ids` check) |
| `py_modules/dock.py` | DisplayPort `classify_sink`, `get_tv_hardware_context` | ✓ VERIFIED | Exists, substantive, wired (`evaluate_now` populates `_last_sinks` early) |
| `py_modules/common.py` | `tv_*` `DEFAULT_SETTINGS` keys | ✓ VERIFIED | Exists, substantive, wired |
| `main.py` | `set_tv_mode_active`, `get_tv_context`, `set_setting` allowlists, lifecycle | ✓ VERIFIED | Exists, substantive, wired |
| `tests/test_spectrum.py` | Unit tests for FFT, isolation, teardown, gating, context | ✓ VERIFIED | Passes under `unittest` |
| `tests/test_dock.py` | Unit tests for DisplayPort & TV hardware context | ✓ VERIFIED | Passes under `unittest` |
| `src/types.ts` | TV & Spectrum types and settings/status extensions | ✓ VERIFIED | Exists, substantive, wired |
| `src/components/TvSplitView.tsx` | 10-foot 50/50 TV Split-View, `DeckifyPillButton` top bar, & 16-band `scaleY` visualizer | ✓ VERIFIED | 710 lines (`track_meta ?? track`), compiles & lints with 0 errors |
| `src/components/TvSplitView.test.tsx` | Vitest suite for `TV-01` & `TV-02` (incl. `G-29-1` focus ring) | ✓ VERIFIED | 8/8 tests pass |
| `src/components/tabs/NowPlayingTab.tsx` | `"TV Mode"` button triggering `onEnterTvMode` | ✓ VERIFIED | 17/17 tests pass |
| `src/components/tabs/SettingsTab.tsx` | `TvSettingsCard` | ✓ VERIFIED | Exists, substantive, wired |
| `src/components/DeckifyExpandedModal.tsx` | `TvSplitView` routing, `vgp_oncancel`, overlay `inert` guard, auto-activation, `set_tv_mode_active` | ✓ VERIFIED | 34/34 tests pass |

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
| Phase 29 Python unit tests (`test_spectrum`, `test_dock`, `test_eco`) | `$env:PYTHONPATH="tests"; py -3 -m unittest tests.test_spectrum tests.test_dock tests.test_eco -q` | 49 tests ran in 1.426s, OK | ✓ PASS |
| Full Vitest frontend suite (incl. `TvSplitView.test.tsx`, `NowPlayingTab.test.tsx`, `SettingsTab.test.tsx`, `DeckifyExpandedModal.test.tsx`) | `pnpm test -- --run` | 31 files, 422 tests passed | ✓ PASS |
| TypeScript & ESLint | `pnpm run typecheck; pnpm run lint` | 0 TypeScript errors, 0 ESLint errors | ✓ PASS |
| Live Steam Machine CDP UAT (`29-UAT.md`) | Playwright CDP on Steam Machine (`Tests 1–6`) | 6/6 tests passed, 0 open issues | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| TV-01 | 29-01, 29-02, 29-03 | 10-Foot Docked TV Split-View Mode (`TvSplitView.tsx`, dual-line karaoke, Up Next, Jam QR, Dock/Steam Machine auto-activation) | ✓ SATISFIED | Code, unit tests (422/422 Vitest, 49/49 Python), code-review fixes verified, and live Steam Machine UAT (`29-UAT.md` 6/6 passed, `G-29-1` resolved) |
| TV-02 | 29-01, 29-02, 29-03 | 16-band real-time PipeWire spectrum visualizer (`parec --monitor-stream`, `scaleY`, `<100ms` teardown) | ✓ SATISFIED | Verified in `py_modules/spectrum.py`, `TvSplitView.tsx`, `tests/test_spectrum.py`, `TvSplitView.test.tsx`, and `29-UAT.md` Test 3 |

### Anti-Patterns Found

None — zero `TBD`, `FIXME`, `XXX`, `TODO`, `HACK`, `PLACEHOLDER`, or stub implementations found in Phase 29 files.

### Human Verification Required

None — all 6 UAT checks (including 10-foot CJK dual-line lyric wrapping and 5-minute Burn-in Guard idle dimming) passed live on the Steam Machine via Playwright CDP (`29-UAT.md`).

### Gaps Summary

No blocking code gaps, failed checks, or remaining human verification items. All 12 Phase 29 artifacts exist, are substantive, and are wired end-to-end across Python and React (including all code-review fixes in `py_modules/spectrum.py`, `py_modules/dock.py`, `src/components/DeckifyExpandedModal.tsx`, and `src/components/TvSplitView.tsx`). Both `TV-01` and `TV-02` are satisfied, and `29-VERIFICATION.md` passes with `22/22` must-haves verified.

---

_Verified: 2026-12-02T17:48:45Z_
_Verifier: the agent (gsd-verifier)_
