---
phase: 29-10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz
verified: 2026-12-03T08:15:05Z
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
covered_digest: "v4:sha256:bdeb45527cd0bf1d4d602c107426c0feb925fbd591ce400050f72f0ff2366ac8"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 22/22
  gaps_closed: []
  gaps_remaining: []
  regressions: []
---

# Phase 29: 10-Foot Docked TV Split-View Mode & PipeWire Spectrum Visualizer Verification Report

**Phase Goal:** Users can transform a docked Steam Deck into a living-room TV interface featuring large cover art, dynamic glow, 10-foot dual-line karaoke lyrics, queue preview, and a strictly modal-scoped 16-band real-time PipeWire audio spectrum visualizer.
**Verified:** 2026-12-03T08:15:05Z
**Status:** passed
**Re-verification:** Yes — re-verified against current codebase after Phase 30 edits to shared files (`main.py`, `src/types.ts`, `SettingsTab.tsx`, `DeckifyExpandedModal.tsx`)

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC-1: User can manually toggle 10-Foot Docked TV Split-View Mode (`TvSplitView.tsx`) or have it auto-activate when `DockAudioSwitcher` detects an external HDMI/USB-DAC dock | ✓ VERIFIED | `NowPlayingTab.tsx` (`now-playing-tv-mode-btn`), `TvSplitView.tsx` (50/50 split + Jam QR + dual-line karaoke + Up Next), `DeckifyExpandedModal.tsx` (`on_open`/`live_hotplug` + `dock_audio_switched`), `py_modules/dock.py` (`get_tv_hardware_context`); `29-UAT.md` Tests 1, 2, 5 passed |
| 2 | SC-2: Optional 16-band real-time PipeWire spectrum visualizer (`parec --monitor-stream` at 15 Hz via `resolve_spotify_sink_input_ids()`) animates via GPU-composited CSS `scaleY` transforms | ✓ VERIFIED | `py_modules/spectrum.py` (`SpectrumAnalyzer`, `FRAME_INTERVAL_S = 1.0/15.0`, `resolve_spotify_sink_input_ids`, `_state_lock`), `TvSplitView.tsx` (`transform: scaleY(...)`, `willChange: "transform"`); `29-UAT.md` Test 3 passed |
| 3 | SC-3: Closing `TvSplitView`, pausing playback, or activating Eco-Mode terminates `parec` within `<100ms` | ✓ VERIFIED | `py_modules/spectrum.py` (`_terminate_proc`: `SIGTERM` 50ms + `SIGKILL` 40ms, serialized via `_state_lock`), `main.py` (`_spectrum_analyzer.stop` / `evaluate_state`), `py_modules/eco.py` (`_animations_suspended` hook), `tests/test_spectrum.py`; `29-UAT.md` Test 3 passed |
| 4 | `compute_16_bands` converts 1024-sample s16le mono PCM frames at 24 kHz into 16 normalized `[0.0..1.0]` bands using pure-Python stdlib | ✓ VERIFIED | `py_modules/spectrum.py` (`math`/`struct` only, `FFT_SIZE = 1024`, `SAMPLE_RATE = 24000`, `NUM_BANDS = 16`); `tests/test_spectrum.py` passes |
| 5 | `SpectrumAnalyzer` spawns `parec --monitor-stream=<id>` strictly for numeric `resolve_spotify_sink_input_ids()` IDs with `LD_LIBRARY_PATH` stripped and no `shell=True` | ✓ VERIFIED | `py_modules/spectrum.py` (`numeric_ids = [sid for sid in ids if isinstance(sid, str) and sid.isdigit()]`, `env.pop("LD_LIBRARY_PATH", None)`, `asyncio.create_subprocess_exec`) |
| 6 | Remote device / missing `parec` / Eco-Mode / pause emit expected `spectrum_bands` gating payloads | ✓ VERIFIED | `py_modules/spectrum.py` (`closed`, `eco_mode`, `paused`, `parec_unavailable`, `remote_device`, `_emit` with `_on_emit_done` and unawaited coroutine cleanup); tested in `tests/test_spectrum.py` |
| 7 | `classify_sink` recognizes DisplayPort sinks as `"hdmi"`, and `get_tv_hardware_context` detects both docked Steam Decks and SteamOS Steam Machines | ✓ VERIFIED | `py_modules/dock.py` (`classify_sink` checks `hdmi`/`displayport`/`dp-`, `get_tv_hardware_context`); tested in `tests/test_spectrum.py` & `tests/test_dock.py` |
| 8 | `DEFAULT_SETTINGS` and `Plugin.set_setting` persist and validate all 4 `tv_*` settings | ✓ VERIFIED | `py_modules/common.py` (L200–203); `main.py` (L806–807, L1001, L1019–1031); `29-UAT.md` Test 5 passed |
| 9 | Left Pane (no active track) renders placeholder icon inside `DeckifyImage` with `"Nothing Playing"` heading and empty-state body | ✓ VERIFIED | `TvSplitView.tsx` (L341 `"Nothing Playing"`); tested in `TvSplitView.test.tsx` (8/8 passed) |
| 10 | Right Pane (no lyrics) collapses lyrics region and expands Up Next to 100% height (`"Queue is empty"` when empty) | ✓ VERIFIED | `TvSplitView.tsx` (L578 `"Queue is empty"`); tested in `TvSplitView.test.tsx` |
| 11 | Right Pane (lyrics in-flight) displays `"Loading lyrics…"` inside lyrics container | ✓ VERIFIED | `TvSplitView.tsx` (L517 `"Loading lyrics…"`); tested in `TvSplitView.test.tsx` |
| 12 | Spectrum visualizer hides bars and renders `"Remote device — local spectrum off"` or `"Eco-Mode active"` status pill | ✓ VERIFIED | `TvSplitView.tsx` (L108 `"Eco-Mode active"`, L111 `"Remote device — local spectrum off"`); tested in `TvSplitView.test.tsx` |
| 13 | `TvSplitView` 50/50 split displays 1:1 `DeckifyImage` with `--deckify-accent` glow, title/artist, `ProgressScrubBar`, transport, karaoke lyrics, Up Next, and 16 `scaleY` bars | ✓ VERIFIED | `TvSplitView.tsx` (`DeckifyImage`, `ProgressScrubBar`, `scaleY`, `willChange: "transform"`); tested in `TvSplitView.test.tsx` (8/8 passed) & `29-UAT.md` Test 1 |
| 14 | Ambient / Burn-in Guard (`verification: backstop`) dims static UI chrome (`opacity: 0.72`) after 5 minutes of no input and restores to `1.0` on input | ✓ VERIFIED | `TvSplitView.tsx` (`useBurnInGuard` at L136, L661); `TvSplitView.test.tsx` (`vi.advanceTimersByTime(300_000)`); `29-UAT.md` Test 6 verified live on Steam Machine via Playwright CDP |
| 15 | Left Pane paused state decays bars to `scaleY(0.04)` flat idle baseline with zero layout shift | ✓ VERIFIED | `TvSplitView.tsx` (`IDLE_SCALE = 0.04` at L28, L227); tested in `TvSplitView.test.tsx` & `29-UAT.md` Test 3 |
| 16 | TV Top Bar & Left Pane transport use `<Focusable flow-children="horizontal">` with `DeckifyPillButton` focus highlight (`G-29-1` resolved) and `width: "auto"`, `flexShrink: 0` | ✓ VERIFIED | `TvSplitView.tsx` (`DeckifyPillButton` at L299–317); tested in `TvSplitView.test.tsx` (8/8 passed) & `29-UAT.md` Test 2 |
| 17 | Up Next renders 0 items as `"Queue is empty"`, 1–4 beneath lyrics, or up to 10 when lyrics absent | ✓ VERIFIED | `TvSplitView.tsx`; tested in `TvSplitView.test.tsx` |
| 18 | Left Pane title/artist clamp to 2 lines; Up Next rows use `minWidth: 0`, `whiteSpace: "nowrap"`, `textOverflow: "ellipsis"` | ✓ VERIFIED | `TvSplitView.tsx`; verified in source & `TvSplitView.test.tsx` |
| 19 | Long CJK lyric lines and romanization subtitles wrap cleanly without horizontal overflow or clipping active line scroll centering (`verification: backstop`) | ✓ VERIFIED | `TvSplitView.tsx` (`overflowWrap: "anywhere"`, `wordBreak: "break-word"`, `overflowX: "hidden"`); directly observed and passed in live Steam Machine Playwright CDP UAT (`29-UAT.md` Test 4) |
| 20 | `NowPlayingTab` exposes `"TV Mode"` pill button invoking `onEnterTvMode` | ✓ VERIFIED | `NowPlayingTab.tsx` (`now-playing-tv-mode-btn` at L640–645); tested in `NowPlayingTab.test.tsx` (18/18 passed) |
| 21 | `SettingsTab` renders `<TvSettingsCard>` with all 4 `tv_*` controls without shifting `SettingsTab` hook slots | ✓ VERIFIED | `SettingsTab.tsx` (`TvSettingsCard` at L283, mounted at L2181); tested in `SettingsTab.test.tsx` (54/54 passed) & `29-UAT.md` Test 5 |
| 22 | `DeckifyExpandedModal` appends `tvModeActive`, routes `TvSplitView`, pops overlays before `B`-exit to `NowPlayingTab`, blocks pointer/focus when overlays are open, handles dock/Steam Machine auto-activation & undock auto-exit guard, and syncs `set_tv_mode_active` | ✓ VERIFIED | `DeckifyExpandedModal.tsx` (`tvModeActive` at L298, `dock_audio_switched` at L1136–1144, `vgp_oncancel` at L2028–2033, `<TvSplitView>` at L2189–2202); tested in `DeckifyExpandedModal.test.tsx` (45/45 passed) & `29-UAT.md` Tests 1, 2, 5 |

**Score:** 22/22 truths verified (0 `behavior_unverified`)

### Advisory (New Scope, Unevidenced)

None.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `py_modules/spectrum.py` | `SpectrumAnalyzer`, `compute_16_bands`, `<100ms` teardown | ✓ VERIFIED | Exists, substantive, wired (`verify.artifacts` passed) |
| `py_modules/dock.py` | DisplayPort `classify_sink`, `get_tv_hardware_context` | ✓ VERIFIED | Exists, substantive, wired (`verify.artifacts` passed) |
| `py_modules/common.py` | `tv_*` `DEFAULT_SETTINGS` keys | ✓ VERIFIED | Exists, substantive, wired (`verify.artifacts` passed) |
| `main.py` | `set_tv_mode_active`, `get_tv_context`, `set_setting` allowlists, lifecycle | ✓ VERIFIED | Exists, substantive, wired (`verify.artifacts` passed) |
| `tests/test_spectrum.py` | Unit tests for FFT, isolation, teardown, gating, context | ✓ VERIFIED | Passes under `unittest` (`verify.artifacts` passed) |
| `tests/test_dock.py` | Unit tests for DisplayPort & TV hardware context | ✓ VERIFIED | Passes under `unittest` |
| `src/types.ts` | TV & Spectrum types and settings/status extensions | ✓ VERIFIED | Exists, substantive, wired (`verify.artifacts` passed) |
| `src/components/TvSplitView.tsx` | 10-foot 50/50 TV Split-View, `DeckifyPillButton` top bar, & 16-band `scaleY` visualizer | ✓ VERIFIED | Exists, substantive, wired (`verify.artifacts` passed) |
| `src/components/TvSplitView.test.tsx` | Vitest suite for `TV-01` & `TV-02` | ✓ VERIFIED | 8/8 tests pass (`verify.artifacts` passed) |
| `src/components/tabs/NowPlayingTab.tsx` | `"TV Mode"` button triggering `onEnterTvMode` | ✓ VERIFIED | 18/18 tests pass (`verify.artifacts` passed) |
| `src/components/tabs/SettingsTab.tsx` | `TvSettingsCard` | ✓ VERIFIED | 54/54 tests pass (`verify.artifacts` passed) |
| `src/components/DeckifyExpandedModal.tsx` | `TvSplitView` routing, `vgp_oncancel`, overlay `inert` guard, auto-activation, `set_tv_mode_active` | ✓ VERIFIED | 45/45 tests pass (`verify.artifacts` passed) |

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
| Phase 29 Python unit tests (`test_spectrum`, `test_dock`, `test_eco`) | `$env:PYTHONPATH="tests"; py -3 -m unittest tests.test_spectrum tests.test_dock tests.test_eco -q` | 49 tests ran in 1.599s, OK | ✓ PASS |
| Phase 29 Vitest component tests (`TvSplitView`, `NowPlayingTab`, `DeckifyExpandedModal`, `SettingsTab`) | `pnpm exec vitest run src/components/TvSplitView.test.tsx src/components/tabs/NowPlayingTab.test.tsx src/components/tabs/SettingsTab.test.tsx src/components/DeckifyExpandedModal.test.tsx` | 4 files, 125 tests passed in 793ms | ✓ PASS |
| Full regression & build checks (caller-reported on current codebase) | `py -3 -m unittest discover`, `pnpm test -- --run`, `pnpm run typecheck`, `pnpm run lint`, `pnpm run build` | 846 Python OK; 36 files / 475 Vitest passed; 0 typecheck/lint errors; dist built | ✓ PASS |
| Live Steam Machine CDP UAT (`29-UAT.md`) | Playwright CDP on Steam Machine (`Tests 1–6`) | 6/6 tests passed, 0 open issues | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| TV-01 | 29-01, 29-02, 29-03 | 10-Foot Docked TV Split-View Mode (`TvSplitView.tsx`, dual-line karaoke, Up Next, Jam QR, Dock/Steam Machine auto-activation) | ✓ SATISFIED | Code, unit tests (125/125 Phase 29 Vitest, 49/49 Python), `verify.artifacts`/`verify.key-links` passed, and live Steam Machine UAT (`29-UAT.md` 6/6 passed) |
| TV-02 | 29-01, 29-02, 29-03 | 16-band real-time PipeWire spectrum visualizer (`parec --monitor-stream`, `scaleY`, `<100ms` teardown) | ✓ SATISFIED | Verified in `py_modules/spectrum.py`, `TvSplitView.tsx`, `tests/test_spectrum.py`, `TvSplitView.test.tsx`, and `29-UAT.md` Test 3 |

### Anti-Patterns Found

None — zero `TBD`, `FIXME`, `XXX`, `TODO`, `HACK`, `PLACEHOLDER`, or stub implementations found in `py_modules/spectrum.py`, `py_modules/dock.py`, or `src/components/TvSplitView.tsx`.

### Human Verification Required

None — all 6 UAT checks (including 10-foot CJK dual-line lyric wrapping and 5-minute Burn-in Guard idle dimming) passed live on the Steam Machine via Playwright CDP (`29-UAT.md`).

### Gaps Summary

No blocking code gaps, failed checks, or remaining human verification items. All 12 Phase 29 artifacts exist, are substantive, and are wired end-to-end across Python and React. Both `TV-01` and `TV-02` are satisfied, and `29-VERIFICATION.md` passes with `22/22` must-haves verified and a refreshed `covered_digest`.

---

_Verified: 2026-12-03T08:15:05Z_
_Verifier: the agent (gsd-verifier)_
