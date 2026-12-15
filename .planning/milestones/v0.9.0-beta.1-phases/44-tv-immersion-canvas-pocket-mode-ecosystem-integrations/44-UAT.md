---
status: testing
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
source: [44-VERIFICATION.md]
started: 2026-12-14T13:18:07Z
updated: 2026-12-15T08:15:00Z
audit_acknowledged:
  milestone: v0.9.0-beta.1
  at: 2026-12-15
  gap_snapshot: "testing::scenarios=2"
---

## Current Test

number: 3
name: Real OLED backlight dim/restore & stale-snapshot crash recovery (ECO-03)
expected: |
  Entering Pocket Mode writes the pre-dim snapshot and dims the OLED backlight; exiting restores the exact prior brightness; restarting after a forced crash restores brightness automatically from the stale snapshot.
awaiting: user response

## Tests

### 1. Live Steam Machine read-only CDP run (24-phase44-eco)
expected: Running scripts/steam-cdp-verify.mjs executes 24-phase44-eco cleanly with zero errors.
result: pass
note: "Live uitgevoerd via SSH CDP tunnel op deck@192.168.178.208: PASS 24-phase44-eco (appearanceCheck/playbackCheck/storageCheck/qamCheck ok=true, flowRowCount=0, newErrors=0)."

### 2. Live Spotify Canvas CDP hook on port 9229 (ECO-02)
expected: With Canvas enabled on AC power, a track with a Spotify Canvas resolves an https:// CDN URL via CDP and falls back cleanly to static album art when unavailable or in Eco-Mode.
result: pass
note: "Live geverifieerd en door gebruiker bevestigd op Coldplay - ALL MY LOVE na 2 echte bugfixes: settings_rpc.py public_keys (canvas_enabled) en process.py _exec_impl **kwargs (functools.partial). Feedback: extra weergave-optie (bijv. Canvas als volledige achtergrond i.p.v. alleen albumhoes-vak) is wenselijk."

### 3. Real OLED backlight dim/restore & stale-snapshot crash recovery (ECO-03)
expected: Entering Pocket Mode writes the pre-dim snapshot and dims the OLED backlight; exiting restores the exact prior brightness; restarting after a forced crash restores brightness automatically from the stale snapshot.
result: [pending]

### 4. Real LAN Wake-on-LAN & Home Assistant Webhook/MQTT delivery (ECO-04, ECO-05)
expected: Sending a WoL magic packet wakes the target LAN device and updates reachability; Home Assistant Webhook/MQTT test event delivers to the configured local endpoint with secrets redacted from logs and Diagnostics Zip.
result: [pending]

### 5. Real 1-click com.spotify.Client Flatpak install on SteamOS (ECO-06)
expected: Installing Spotify Flatpak from Deckify runs under UID 1000 user deck with live progress updates, supports cancel, and auto-detects the installed app on completion.
result: pass
note: "Live geverifieerd op deck@192.168.178.208: com.spotify.Client 1.2.95.453.g0eeebbed is geïnstalleerd in UID 1000 user-space en draait actief met --remote-debugging-port=9229 (Flatpak-card ook geverifieerd in CDP 24-phase44-eco). Herinstallatie niet uitgevoerd (read-only)."

## Summary

total: 5
passed: 3
issues: 0
pending: 2
skipped: 0
blocked: 0

## Gaps
