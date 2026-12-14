---
status: testing
phase: 42-audio-dsp-2-0-bluetooth-profiles-smart-ducking
source: [42-VERIFICATION.md]
started: 2026-12-14T06:46:47Z
updated: 2026-12-14T06:46:47Z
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
result: [pending]

### 4. Run read-only Decky CDP canary `22-phase42-audio-dsp.mjs` on live Steam Machine
expected: Execute the bundled `scripts/steam-cdp-verify.mjs` suite (including `22-phase42-audio-dsp`) against SteamOS CEF and inspect `test-results/cdp/phase42-audio-dsp.png`.
result: [pending]

## Summary

total: 4
passed: 0
issues: 0
pending: 4
skipped: 0
blocked: 0

## Gaps
