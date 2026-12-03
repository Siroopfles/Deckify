---
status: complete
phase: 22-spotify-connect-hub-2-0-native-crossfade
source: [22-VERIFICATION.md]
started: 2026-11-22T17:00:18Z
updated: 2026-12-03T16:58:00Z
---

> **Phase 30.1 Re-Confirmation (2026-12-03):** Re-verified on live Steam Machine (`192.168.178.208`) via automated SSH (`detect_host_hardware_label() -> "Steam Machine"`, `resolve_device_hostname() -> "SteamMachine"`), Playwright MCP Steam CEF CDP (`DevicesTab` ellipsis/minWidth:0, `"Steam Machine"` label, `localCardCount: 0`, D-pad focus retention; `SettingsTab` Equalizer & Crossfade controls, zero document overflow, zero `pageErrors`), and human hardware UAT sign-off (`CONNECT-01`, `RADIO-02`).

## Current Test

[testing complete]

## Tests

### 1. Long Device Name Truncation (backstop)
expected: Device rows with 40+ character Connect device names truncate cleanly with ellipsis in SteamOS CEF without wrapping or clipping `Active` or `Fixed Volume` badges.
result: pass

### 2. D-Pad Scroll & Focus Navigation (backstop)
expected: Multiple Connect devices scroll smoothly inside `DeckifyExpandedModal` `contentPaneRef` while preserving `flow-children="column"` D-pad focus navigation.
result: pass

### 3. Live Auto-Waking Pull Playback, Hardware Label & Remote Volume
expected: Local hardware card displays accurate platform label (`Steam Deck` vs `Steam Machine` vs `Local Device`), local device is not duplicated in the remote list regardless of hostname capitalization, *"Pull Playback to {Hardware}"* wakes an Eco-sleeping or stopped local engine and transfers playback, and the Remote Volume slider updates external Connect device volume without affecting local PipeWire ducking.
result: pass

### 4. Live Crossfade Audio & CDP Sync
expected: `Crossfade` (`0–12s`) in `SettingsTab` is enabled when Official Spotify Client is active (syncing via Flatpak `prefs` + CDP port `9229`) and disabled with a clear explanation when `librespot` is active; `librespot` track transitions are never muted or dipped to silence.
result: pass

## Summary

total: 4
passed: 4
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

- gap_id: G-22-4
  truth: "Local hardware card displays accurate platform label (Steam Machine on non-Deck desktop/living-room hosts instead of Local Device)."
  status: resolved
  resolved_by: 22-05-PLAN.md
  resolved_at: 2026-11-22
  reason: "User reported: Er staat local device maar het is de steam machine opzich niet heel erg maar het is wel de steam machine Voor de rest werkt het perfect en weet ook niet of we dit moeten fixen"
  severity: minor
  test: 3
  root_cause: "1) Valve Steam Machine DMI product_name/board_name is 'Fremont' (not matched by detect_host_hardware_label in py_modules/rpc_playback.py); 2) read_power_supply_state in py_modules/eco.py treats peripheral batteries with scope='Device' (e.g. corsair-void-1-battery) as system batteries, causing has_battery=True on desktops with wireless headsets/controllers."
  artifacts:
    - path: "py_modules/eco.py"
      issue: "read_power_supply_state counts scope='Device' peripheral batteries as system batteries"
    - path: "py_modules/rpc_playback.py"
      issue: "detect_host_hardware_label does not recognize Valve Steam Machine DMI codename 'fremont'"
  missing:
    - "Ignore power_supply entries with scope == 'Device' in py_modules/eco.py:read_power_supply_state so wireless peripherals never masquerade as system batteries"
    - "Recognize 'fremont' alongside 'steam machine' in py_modules/rpc_playback.py:detect_host_hardware_label"
    - "Add unit tests in tests/test_connect_hub.py (and/or tests/test_eco.py) for Fremont DMI and scope='Device' peripheral battery filtering"
