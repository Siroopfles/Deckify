---
status: testing
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
source: [44-VERIFICATION.md]
started: 2026-12-14T13:18:07Z
updated: 2026-12-14T13:18:07Z
---

## Current Test

number: 1
name: Live Steam Machine read-only CDP run (24-phase44-eco)
expected: |
  Running scripts/steam-cdp-verify.mjs includes the 24-phase44-eco suite and passes all read-only DOM/setting checks with zero console/runtime errors.
awaiting: user response

## Tests

### 1. Live Steam Machine read-only CDP run (24-phase44-eco)
expected: Running scripts/steam-cdp-verify.mjs executes 24-phase44-eco cleanly with zero errors.
result: [pending]

### 2. Live Spotify Canvas CDP hook on port 9229 (ECO-02)
expected: With Canvas enabled on AC power, a track with a Spotify Canvas resolves an https:// CDN URL via CDP and falls back cleanly to static album art when unavailable or in Eco-Mode.
result: [pending]

### 3. Real OLED backlight dim/restore & stale-snapshot crash recovery (ECO-03)
expected: Entering Pocket Mode writes the pre-dim snapshot and dims the OLED backlight; exiting restores the exact prior brightness; restarting after a forced crash restores brightness automatically from the stale snapshot.
result: [pending]

### 4. Real LAN Wake-on-LAN & Home Assistant Webhook/MQTT delivery (ECO-04, ECO-05)
expected: Sending a WoL magic packet wakes the target LAN device and updates reachability; Home Assistant Webhook/MQTT test event delivers to the configured local endpoint with secrets redacted from logs and Diagnostics Zip.
result: [pending]

### 5. Real 1-click com.spotify.Client Flatpak install on SteamOS (ECO-06)
expected: Installing Spotify Flatpak from Deckify runs under UID 1000 user deck with live progress updates, supports cancel, and auto-detects the installed app on completion.
result: [pending]

## Summary

total: 5
passed: 0
issues: 0
pending: 5
skipped: 0
blocked: 0

## Gaps
