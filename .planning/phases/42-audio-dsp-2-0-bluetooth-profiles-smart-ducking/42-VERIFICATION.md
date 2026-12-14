---
phase: 42-audio-dsp-2-0-bluetooth-profiles-smart-ducking
verified: 2026-12-14T18:35:00Z
status: human_needed
score: 24/24 must-haves verified
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 24/24
  gaps_closed: []
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Real Bluetooth headset A2DP/HFP reconnect auto-switch & toast (DSP-02)"
    expected: "Pair a Bluetooth headset on Steam Deck / Steam Machine, save a 1-click profile in Settings > Audio & DSP, disconnect/reconnect (and switch A2DP/HFP), and confirm EQ/preamp/volume/latency apply automatically, baseline restores on disconnect, and the toast fires."
    why_human: "Requires physical Bluetooth headset pairing and live BlueZ/PipeWire sink transitions on SteamOS."
  - test: "Live game cutscene auto-pause with real PipeWire game stream (DSP-04)"
    expected: "Enable Cutscene Auto-Pause, launch a Steam game with sustained loud cutscene audio exceeding threshold/hold window, verify pause (or strong duck) triggers and auto-resumes after quiet window without overriding manual pause."
    why_human: "Requires an active Steam game PipeWire sink-input and real `parec` audio stream."
  - test: "Audible click-test & live AV latency feel in SteamOS GamepadUI CEF (DSP-05)"
    expected: "Open Latency Calibration Modal from Audio & DSP (or from a BT profile), tap A on the visual pulse/click, save the offset, and confirm synced lyrics / klyric align perceptually with speaker/BT audio."
    why_human: "Requires acoustic perception and SteamOS CEF Web Audio API behavior on target hardware."
---

# Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking — Verification Report

**Phase Goal:** Deliver Phase 999.2 Equalizer (`DSP-01`: manual custom preamp override + `TV / Soundbar` preset + auto-hide `Deck Speakers` on non-`acp5x`), configurable per-device Bluetooth Auto-Switching Audio Profiles (`DSP-02`), Per-Game Auto-Mute on Alt-Tab / Steam Overlay (`DSP-03`), Cutscene Auto-Pause via active game sink audio-peak detection (`DSP-04`), and Live Audio Latency Calibration Helper (`DSP-05`).
**Verified:** `2026-12-14T18:35:00Z`
**Status:** `human_needed` *(All automated checks, code artifacts, contracts, and wiring verified for DSP-01..DSP-05; 1 CDP canary item passed in `42-UAT.md`, and 3 live-hardware/acoustic UAT items remain pending.)*
**Re-verification:** Yes — re-verified on Windows PowerShell 5.1 against live codebase (`py -m pytest`, `py -m unittest`, `pnpm run codegen:check`, `pnpm exec vitest run`).

## Goal Achievement

### Observable Truths (Summary by Plan)

| Plan | Truths | Status | Evidence |
| ---- | ------ | ------ | -------- |
| 42-01 (`DSP-01`) | 5/5 | ✓ VERIFIED | `tv_soundbar` in `py_modules/contracts/settings.py` (L82, L84) & `py_modules/features/equalizer.py` (L46); all 13 Phase 42 `AudioSettings` fields present (L89-L134); `PREAMP_MIN_DB = -12.0`, `clamp_preamp_db()`, `resolve_effective_preamp_db()`, `is_clipping_warning()`, `_bt_profile_preset`, `get_effective_preamp()`, `set_bt_profile_override()`, `clear_bt_profile_override()` verified; `test_equalizer.py` + `test_storage_v4.py` passing |
| 42-02 (`DSP-04`) | 5/5 | ✓ VERIFIED | `resolve_game_sink_input_ids()` excludes `steamwebhelper` (L35); `compute_pcm_dbfs()` (L119), `CutsceneHysteresis` (L132), `LD_LIBRARY_PATH` stripping (L183-185), `CutsceneDetector` (L189), `_paused_by_cutscene` guard (L198, L395-400, L433) and `notify_manual_playback_change()` (L435) verified; `test_cutscene_detector.py` passing |
| 42-03 (`DSP-02`, `DSP-03`, `DSP-04`) | 5/5 | ✓ VERIFIED | `_BT_PREFIX_RE`, `normalize_bt_sink_prefix()`, `sanitize_bt_profile()`, `BluetoothProfileManager`, `bt_audio_profile_switched` events (L249, L304), `resolve_effective_latency_offset_ms()` (L316) in `bluetooth_profiles.py`; `dock.py` exposes `has_acp5x` (L615) & invokes `bt_mgr.on_sink_state_changed` (L488-491); `volume.py` has `has_acp5x` (L220), `"overlay"` (L380), `"cutscene"` (L394), `set_duck_reason()` (L478), `set_overlay_muted_rpc()` (L788); `soundtrack.py` has `auto_mute_overlay_override` (L37, L170-172, L682) & `CutsceneDetector` start/stop (L512-517, L594-599); `test_bluetooth_profiles.py` + `test_overlay_automute.py` passing |
| 42-04 (`DSP-02`..`DSP-05`) | 4/4 | ✓ VERIFIED | All 8 Phase 42 RPCs aligned 1:1 across `py_modules/contracts/rpc.py` (L451-458), `main.py` (L1072-1116+), and `src/core/rpcClient.ts` (L969-1002); `main.py` initializes and stops `_cutscene_detector` (L308, L602-604, L688-690, L854); `runtimeState.qamOpen` tracked in `pluginRuntime.tsx` (L36) & `QuickAccessMenu.tsx` (L2250-2252) and checked in `DeckifyOverlayWrapper.tsx` (L86-91) plus `bt_audio_profile_switched` listener (L109, L125); `computeEffectiveLyricPosMs()` & `sinkLatencyOffsetMs` wired in `DeckifyOverlay.tsx` & `LyricsTab.tsx`; `LatencyCalibrationModal.tsx` & tests passing (7/7) |
| 42-05 (`DSP-01`..`DSP-05`) | 5/5 | ✓ VERIFIED | All 9 locale files pass `src/i18n/i18n.test.ts` (5/5); `AudioDspCategory.tsx` (205 lines), `settingsCards.tsx` (2563 lines), and `GameEqModal.tsx` (630 lines) exist and pass `SettingsTab.test.tsx` (78/78) & `GameEqModal.test.tsx` (13/13); zero `flow-children="row"` across all Phase 42 UI files; read-only `scripts/cdp-tests/22-phase42-audio-dsp.mjs` (123 lines) bundled in `scripts/steam-cdp-verify.mjs` (121,644 bytes, 4 matches) |

**Score:** 24/24 must-haves verified (automated / codebase evidence)

## Requirements Coverage

| Requirement | Source Plan(s) | Description | Status | Evidence |
| ----------- | -------------- | ----------- | ------ | -------- |
| **DSP-01** | 42-01, 42-05 | Phase 999.2 Equalizer: manual preamp override, `TV / Soundbar` preset, hide `Deck Speakers` on non-`acp5x` | ✓ SATISFIED | `settings.py`, `equalizer.py`, `dock.py` (`has_acp5x`), `volume.py` (`has_acp5x`), `AudioDspCategory.tsx`, `settingsCards.tsx`, `GameEqModal.tsx`; `test_equalizer.py`, `SettingsTab.test.tsx` (78/78), `GameEqModal.test.tsx` (13/13) |
| **DSP-02** | 42-03, 42-04, 42-05 | Configurable per-device Bluetooth Auto-Switching Audio Profiles | ✓ SATISFIED (live BT UAT pending) | `bluetooth_profiles.py`, `dock.py`, `rpc.py`, `main.py`, `rpcClient.ts`, `DeckifyOverlayWrapper.tsx` (`bt_audio_profile_switched`), `AudioDspCategory.tsx`; `test_bluetooth_profiles.py` passing |
| **DSP-03** | 42-03, 42-04, 42-05 | Per-Game Auto-Mute on Alt-Tab / Steam Overlay toggle | ✓ SATISFIED | `volume.py` (`"overlay"` duck reason, `set_overlay_muted_rpc`), `soundtrack.py` (`auto_mute_overlay_override`), `pluginRuntime.tsx` & `QuickAccessMenu.tsx` (`qamOpen`), `DeckifyOverlayWrapper.tsx`, `GameEqModal.tsx`; `test_overlay_automute.py` passing |
| **DSP-04** | 42-02, 42-03, 42-04, 42-05 | Cutscene Auto-Pause via active game sink audio-peak detection | ✓ SATISFIED (live game UAT pending) | `cutscene.py`, `volume.py` (`"cutscene"` duck reason), `soundtrack.py`, `main.py`; `test_cutscene_detector.py` passing |
| **DSP-05** | 42-04, 42-05 | Live Audio Latency Calibration Helper for BT / TV AV sync | ✓ SATISFIED (live AV UAT pending) | `LatencyCalibrationModal.tsx`, `DeckifyOverlay.tsx` (`computeEffectiveLyricPosMs`), `LyricsTab.tsx` (`sinkLatencyOffsetMs`), `rpc.py` (`set_sink_latency_offset`, `get_effective_latency_offset`); `LatencyCalibrationModal.test.tsx` (7/7) |

## Verification Spot-Checks Executed

| Check | Command | Result | Status |
| ----- | ------- | ------ | ------ |
| Phase 42 Python unit tests | `$env:PYTHONPATH = ".;tests/unit"; py -m pytest tests/unit/test_equalizer.py tests/unit/test_storage_v4.py tests/unit/test_cutscene_detector.py tests/unit/test_bluetooth_profiles.py tests/unit/test_overlay_automute.py -q` | `81 passed, 1 warning in 4.75s` | ✓ PASS |
| Plugin API contract tests | `$env:PYTHONPATH = ".;tests/unit"; py -m unittest tests/contract/test_plugin_api.py` | `Ran 40 tests in 0.872s — OK` | ✓ PASS |
| RPC / Settings codegen drift | `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| Frontend Phase 42 + i18n Vitest | `pnpm exec vitest run src/features/settings/LatencyCalibrationModal.test.tsx src/features/settings/SettingsTab.test.tsx src/features/soundtracks/GameEqModal.test.tsx src/i18n/i18n.test.ts` | `Test Files 4 passed (4), Tests 103 passed (103)` | ✓ PASS |
| Artifact existence & line counts | PowerShell `Test-Path` / `Measure-Object -Line` | All 19 checked core files exist and are substantive | ✓ PASS |
| Anti-patterns (`TBD`/`FIXME`/`XXX`, `flow-children="row"`) | PowerShell `Select-String` across 19 Phase 42 files | Zero hits for debt markers and zero hits for `flow-children="row"` | ✓ PASS |
| CDP script read-only & bundle check | `scripts/cdp-tests/22-phase42-audio-dsp.mjs` + `scripts/steam-cdp-verify.mjs` | Strictly read-only assertions; bundled (121,644 bytes, 4 matches); Test 4 marked `pass` in `42-UAT.md` | ✓ PASS |

## Anti-Patterns & Warnings

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| `src/features/settings/LatencyCalibrationModal.tsx` | 231, 232, 255, 297, 306 | Hardcoded English strings (`"Global Fallback"`, `"Latency Calibration"`, `"Target:"`, `"Visual-only pulse mode (click audio suspended — press A / Tap to unlock on Steam default output)"`, `"Tap on Beat (A)"`) instead of `useTranslation()` | ⚠️ Warning (non-blocking) | Minor i18n polish gap relative to D-20; all 9 locale files pass `src/i18n/i18n.test.ts` (5/5) and all other Phase 42 UI uses `t(...)`. |

- **Debt markers (`TBD|FIXME|XXX`):** None found across Phase 42 source files.
- **`flow-children="row"`:** None found across Phase 42 UI files.
- **`steamwebhelper` & `LD_LIBRARY_PATH` invariants:** Verified present in `py_modules/features/cutscene.py`.

## Human Verification Required

1. **Real Bluetooth headset A2DP/HFP reconnect auto-switch & toast (`DSP-02`):** Pair a physical headset, save a 1-click profile, disconnect/reconnect (and switch codec profiles), verify EQ/preamp/volume/latency apply & restore and toast appears. (`42-UAT.md` Test 1: pending)
2. **Live game cutscene auto-pause (`DSP-04`):** Enable Cutscene Auto-Pause, launch a game with a loud cutscene exceeding threshold/hold window, verify pause/duck triggers and auto-resumes after quiet window without overriding manual pause. (`42-UAT.md` Test 2: pending)
3. **Audible click-test & live AV latency sync (`DSP-05`):** Open Latency Calibration Modal on Steam Deck/Steam Machine, tap `A` on pulse/click, save offset, verify synced lyrics / `klyric` align perceptually. (`42-UAT.md` Test 3: pending)

*(Previously listed item 4 — read-only CDP canary `22-phase42-audio-dsp.mjs` — is recorded as `result: pass` in `42-UAT.md`.)*

## Gaps Summary

No blocking code gaps found. All 5 requirements (`DSP-01`..`DSP-05`) are implemented, wired, and verified by automated unit, contract, codegen, and Vitest suites (81 pytest + 40 contract + 103 Vitest, 0 codegen drift). Status remains `human_needed` solely for the 3 remaining live SteamOS hardware / Bluetooth / PipeWire / acoustic UAT checks listed above.

---

_Verified: 2026-12-14T18:35:00Z_
_Verifier: gsd-verifier_
