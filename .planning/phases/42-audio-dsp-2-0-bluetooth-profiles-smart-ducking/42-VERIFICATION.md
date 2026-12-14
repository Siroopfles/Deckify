---
phase: 42-audio-dsp-2-0-bluetooth-profiles-smart-ducking
verified: 2026-12-14T06:46:25Z
status: human_needed
score: 24/24 must-haves verified
behavior_unverified: 0
overrides_applied: 0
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
  - test: "Run read-only Decky CDP canary `22-phase42-audio-dsp.mjs` on live Steam Machine"
    expected: "Execute the bundled `scripts/steam-cdp-verify.mjs` suite (including `22-phase42-audio-dsp`) against SteamOS CEF and inspect `test-results/cdp/phase42-audio-dsp.png`."
    why_human: "Requires live SSH/CDP access to Steam Deck or Steam Machine (port 8080/9229)."
---

# Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking — Verification Report

**Phase Goal:** Deliver Phase 999.2 Equalizer (`DSP-01`: manual custom preamp override + `TV / Soundbar` preset + auto-hide `Deck Speakers` on non-`acp5x`), configurable per-device Bluetooth Auto-Switching Audio Profiles (`DSP-02`), Per-Game Auto-Mute on Alt-Tab / Steam Overlay (`DSP-03`), Cutscene Auto-Pause via active game sink audio-peak detection (`DSP-04`), and Live Audio Latency Calibration Helper (`DSP-05`).
**Branch:** `gsd/phase-42-audio-dsp-2-0-bluetooth-profiles-smart-ducking` (HEAD `9e2612f`, 13 phase commits)
**Verified:** `2026-12-14T06:46:25Z`
**Status:** `human_needed` *(All automated checks, code artifacts, contracts, and wiring passed for DSP-01..DSP-05; 4 live-hardware/CEF UAT items remain per `42-VALIDATION.md` and GSD's strict status decision tree.)*
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (Summary by Plan)

| Plan | Truths | Status | Evidence |
| ---- | ------ | ------ | -------- |
| 42-01 (`DSP-01`) | 5/5 | ✓ VERIFIED | `tv_soundbar` in `settings.py` & `equalizer.py` line 46; `resolve_effective_preamp_db()`, `is_clipping_warning()`, `eq_preamp:Mult`, `_bt_profile_*` baseline slots; `test_equalizer.py` 39/39 OK |
| 42-02 (`DSP-04`) | 5/5 | ✓ VERIFIED | `resolve_game_sink_input_ids()` excludes `steamwebhelper`; `compute_pcm_dbfs()`, `CutsceneHysteresis`, `CutsceneDetector` strip `LD_LIBRARY_PATH` and guard `_paused_by_cutscene`; `test_cutscene_detector.py` green |
| 42-03 (`DSP-02`, `DSP-03`, `DSP-04`) | 5/5 | ✓ VERIFIED | `normalize_bt_sink_prefix()`, `sanitize_bt_profile()`, `BluetoothProfileManager`, `bt_audio_profile_switched` toast event; `dock.py` exposes `has_acp5x` & BT hook; `volume.py` `"overlay"` & `"cutscene"` duck reasons + `set_overlay_muted_rpc()`; `soundtrack.py` `auto_mute_overlay_override` & `CutsceneDetector` lifecycle; `test_bluetooth_profiles.py` + `test_overlay_automute.py` green |
| 42-04 (`DSP-02`..`DSP-05`) | 4/4 | ✓ VERIFIED | All 8 Phase 42 RPCs 1:1 across `rpc.py`, `main.py`, `rpcClient.ts` (`codegen:check` 0 drifted); `runtimeState.qamOpen` tracked in `QuickAccessMenu.tsx` and checked in `DeckifyOverlayWrapper.tsx`; `computeEffectiveLyricPosMs()` & `sinkLatencyOffsetMs` wired in `DeckifyOverlay.tsx` & `LyricsTab.tsx`; `LatencyCalibrationModal.tsx` implements AudioContext suspended fallback; `LatencyCalibrationModal.test.tsx` 7/7 OK |
| 42-05 (`DSP-01`..`DSP-05`) | 5/5 | ✓ VERIFIED | `audioDsp` keys present with parity across all 9 locales (`i18n.test.ts` 5/5 OK); `AudioDspCategory.tsx`, `settingsCards.tsx`, and `GameEqModal.tsx` wire preamp, `tv_soundbar`, `hasAcp5x` gating, BT profiles, overlay auto-mute, cutscene controls, and `LatencyCalibrationModal`; `SettingsTab.test.tsx` 71/71 OK & `GameEqModal.test.tsx` 13/13 OK; read-only `scripts/cdp-tests/22-phase42-audio-dsp.mjs` bundled in `scripts/steam-cdp-verify.mjs` |

**Score:** 24/24 must-haves verified (automated / codebase evidence)

## Requirements Coverage

| Requirement | Source Plan(s) | Description | Status | Evidence |
| ----------- | -------------- | ----------- | ------ | -------- |
| **DSP-01** | 42-01, 42-05 | Phase 999.2 Equalizer: manual preamp override, `TV / Soundbar` preset, hide `Deck Speakers` on non-`acp5x` | ✓ SATISFIED | `py_modules/contracts/settings.py`, `py_modules/features/equalizer.py`, `py_modules/features/dock.py` (`has_acp5x`), `src/features/settings/AudioDspCategory.tsx`, `src/features/soundtracks/GameEqModal.tsx`; `test_equalizer.py` (39/39), `SettingsTab.test.tsx` (71/71), `GameEqModal.test.tsx` (13/13) |
| **DSP-02** | 42-03, 42-04, 42-05 | Configurable per-device Bluetooth Auto-Switching Audio Profiles | ✓ SATISFIED (live BT UAT pending) | `py_modules/features/bluetooth_profiles.py`, `py_modules/features/dock.py`, `py_modules/contracts/rpc.py`, `main.py`, `src/core/rpcClient.ts`, `src/features/settings/AudioDspCategory.tsx`; `test_bluetooth_profiles.py` green |
| **DSP-03** | 42-03, 42-04, 42-05 | Per-Game Auto-Mute on Alt-Tab / Steam Overlay toggle | ✓ SATISFIED | `py_modules/domains/playback/volume.py` (`"overlay"` duck reason, `set_overlay_muted_rpc`), `py_modules/features/soundtrack.py` (`auto_mute_overlay_override`), `src/app/qam/QuickAccessMenu.tsx` (`runtimeState.qamOpen`), `src/app/overlay/DeckifyOverlayWrapper.tsx`, `src/features/soundtracks/GameEqModal.tsx`; `test_overlay_automute.py` green |
| **DSP-04** | 42-02, 42-03, 42-04, 42-05 | Cutscene Auto-Pause via active game sink audio-peak detection | ✓ SATISFIED (live game UAT pending) | `py_modules/features/cutscene.py` (`resolve_game_sink_input_ids`, `compute_pcm_dbfs`, `CutsceneHysteresis`, `CutsceneDetector`), `py_modules/domains/playback/volume.py` (`"cutscene"` duck reason), `py_modules/features/soundtrack.py`, `main.py`; `test_cutscene_detector.py` green |
| **DSP-05** | 42-04, 42-05 | Live Audio Latency Calibration Helper for BT / TV AV sync | ✓ SATISFIED (live AV UAT pending) | `src/features/settings/LatencyCalibrationModal.tsx`, `src/app/overlay/DeckifyOverlay.tsx` (`computeEffectiveLyricPosMs`), `src/features/playback/LyricsTab.tsx` (`sinkLatencyOffsetMs`), `py_modules/contracts/rpc.py` (`set_sink_latency_offset`, `get_effective_latency_offset`); `LatencyCalibrationModal.test.tsx` (7/7) |

## Verification Spot-Checks Executed

| Check | Command | Result | Status |
| ----- | ------- | ------ | ------ |
| Equalizer unit tests | `PYTHONPATH=. python3 tests/unit/test_equalizer.py` | `Ran 39 tests in 3.470s — OK` | ✓ PASS |
| Cutscene / BT / Auto-Mute unit tests | `PYTHONPATH=tests/unit python3 -m unittest tests/unit/test_cutscene_detector.py tests/unit/test_bluetooth_profiles.py tests/unit/test_overlay_automute.py` | `Ran 36 tests in 0.471s — OK` | ✓ PASS |
| Plugin API contract tests | `python3 -m unittest tests/contract/test_plugin_api.py` | `Ran 38 tests in 0.961s — OK` | ✓ PASS |
| RPC / Settings codegen drift | `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| Frontend Phase 42 + i18n Vitest | `pnpm exec vitest run src/features/settings/LatencyCalibrationModal.test.tsx src/features/settings/SettingsTab.test.tsx src/features/soundtracks/GameEqModal.test.tsx src/i18n/i18n.test.ts` | `Test Files 4 passed (4), Tests 96 passed (96)` | ✓ PASS |
| Artifact existence (24 key files) | `wc -l` existence check | All 24/24 files exist and are substantive | ✓ PASS |
| CDP script read-only check | `grep` for mutating RPCs in `scripts/cdp-tests/22-phase42-audio-dsp.mjs` | Zero mutating RPC calls; bundled in `scripts/steam-cdp-verify.mjs` (99,227 bytes) | ✓ PASS |

*Note on combined Python runner:* `pytest` is not installed in this Termux environment, so Python suites were run via `unittest`. Running `tests/unit/test_equalizer.py` and `tests/contract/test_plugin_api.py` in the same `unittest` process triggers `test_poll_playback_emits_live_dj_x_interlude_metadata` cross-test pollution; running `test_plugin_api.py` standalone passes 38/38 OK.

## Anti-Patterns & Warnings

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| `src/features/settings/LatencyCalibrationModal.tsx` | 260, 269 | Hardcoded English strings (`"Visual-only pulse mode (click audio unavailable or suspended)"`, `"Tap on Beat (A)"`) instead of `useTranslation()` | ⚠️ Warning (non-blocking) | Minor i18n polish gap relative to D-20; all other Phase 42 UI (`AudioDspCategory.tsx`, `settingsCards.tsx`, `GameEqModal.tsx`) uses `t(...)` across all 9 locales. |

- **Debt markers (`TBD|FIXME|XXX`):** None found across Phase 42 source files.
- **`flow-children="row"`:** None found across Phase 42 UI files (`LatencyCalibrationModal.tsx`, `AudioDspCategory.tsx`, `settingsCards.tsx`, `GameEqModal.tsx`).
- **`steamwebhelper` & `LD_LIBRARY_PATH` invariants:** Verified present in `py_modules/features/cutscene.py`.

## Human Verification Required

1. **Real Bluetooth headset A2DP/HFP reconnect auto-switch & toast (`DSP-02`):** Pair a physical headset, save a 1-click profile, disconnect/reconnect (and switch codec profiles), verify EQ/preamp/volume/latency apply & restore and toast appears.
2. **Live game cutscene auto-pause (`DSP-04`):** Enable Cutscene Auto-Pause, launch a game with a loud cutscene exceeding threshold/hold window, verify pause/duck triggers and auto-resumes after quiet window without overriding manual pause.
3. **Audible click-test & live AV latency sync (`DSP-05`):** Open Latency Calibration Modal on Steam Deck/Steam Machine, tap `A` on pulse/click, save offset, verify synced lyrics / `klyric` align perceptually.
4. **Live Decky CDP canary (`22-phase42-audio-dsp.mjs`):** Run bundled `scripts/steam-cdp-verify.mjs` against SteamOS CEF and inspect `test-results/cdp/phase42-audio-dsp.png`.

## Gaps Summary

No blocking code gaps found. All 5 requirements (`DSP-01`..`DSP-05`) are implemented, wired, and verified by automated unit, contract, codegen, and Vitest suites. Status is `human_needed` solely for the 4 live SteamOS hardware / Bluetooth / PipeWire / CDP checks listed above.

---

_Verified: 2026-12-14T06:46:25Z_
_Verifier: gsd-verifier_
