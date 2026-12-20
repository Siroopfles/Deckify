---
status: testing
phase: 42-audio-dsp-2-0-bluetooth-profiles-smart-ducking
source: [42-VERIFICATION.md]
started: 2026-12-14T06:46:47Z
updated: 2026-12-15T08:17:00Z
audit_acknowledged:
  milestone: v0.9.0-beta.1
  at: 2026-12-15
  gap_snapshot: "testing::scenarios=2"
---

## Current Test

number: 1
name: Real Bluetooth headset A2DP/HFP reconnect auto-switch & toast (DSP-02)
expected: |
  Pair a Bluetooth headset on Steam Deck / Steam Machine, save a 1-click profile in Settings > Audio & DSP, disconnect/reconnect (and switch A2DP/HFP), and confirm EQ/preamp/volume/latency apply automatically, baseline restores on disconnect, and the toast fires.
awaiting: user response

## Tests

### 1. Real Bluetooth headset A2DP/HFP reconnect auto-switch & toast (DSP-02)
expected: Pair a Bluetooth headset on Steam Deck / Steam Machine, save a 1-click profile in Settings > Audio & DSP, disconnect/reconnect (and switch A2DP/HFP), and confirm EQ/preamp/volume/latency apply automatically, baseline restores on disconnect, and the toast fires.
result: [pending]

### 2. Live game cutscene auto-pause with real PipeWire game stream (DSP-04)
expected: Enable Cutscene Auto-Pause, launch a Steam game with sustained loud cutscene audio exceeding threshold/hold window, verify pause (or strong duck) triggers and auto-resumes after quiet window without overriding manual pause.
result: [pending]

### 3. Audible click-test & live AV latency feel in SteamOS GamepadUI CEF (DSP-05)
expected: Open Latency Calibration Modal from Audio & DSP (or from a BT profile), tap A on the visual pulse/click, save the offset, and confirm synced lyrics / klyric align perceptually with speaker/BT audio.
result: issue
reported: "Hoor geen click en kan niet makkelijk in het menu met de controller geen auto focus ofzo"
severity: major

### 4. Run read-only Decky CDP canary `22-phase42-audio-dsp.mjs` on live Steam Machine
expected: Execute the bundled `scripts/steam-cdp-verify.mjs` suite (including `22-phase42-audio-dsp`) against SteamOS CEF and inspect `test-results/cdp/phase42-audio-dsp.png`.
result: pass

## Summary

total: 4
passed: 1
issues: 1
pending: 2
skipped: 0
blocked: 0

## Gaps

- truth: "Latency Calibration Modal plays an audible click and immediately focuses a controller-navigable control on open"
  status: failed
  reason: "User reported: Hoor geen click en kan niet makkelijk in het menu met de controller geen auto focus ofzo"
  severity: major
  test: 3
  artifacts:
    - path: "src/features/settings/LatencyCalibrationModal.tsx"
      issue: "Web Audio API click may be suspended/inaudible in SteamOS CEF and modal lacks controller auto-focus / Focusable trap"
