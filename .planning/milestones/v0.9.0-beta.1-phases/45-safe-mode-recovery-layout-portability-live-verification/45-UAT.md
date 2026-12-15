---
status: testing
phase: 45-safe-mode-recovery-layout-portability-live-verification
source: [45-VERIFICATION.md]
started: 2026-12-15T06:55:00Z
updated: 2026-12-15T07:58:00Z
audit_acknowledged:
  milestone: v0.9.0-beta.1
  at: 2026-12-15
  gap_snapshot: "testing::scenarios=1"
---

## Current Test

number: 3
name: Hardware-, service- en destructieve checks (D-08 SKIP in 25-phase45-safe-mode-layout.mjs)
expected: |
  Fysieke microfoon (Voice Search), gekoppelde Bluetooth-headsetprofielen, Flatpak com.spotify.Client installer en destructieve playlist-opschoning werken correct op echte hardware.
awaiting: user response

## Tests

### 1. Safe Mode diagnostiek, blokkering, override en snapshot-herstel in GamepadUI (SAFE-01)
expected: Diagnostiek rapporteert 5 checks schoon; gezonde status blokkeert bulk uitschakelen tenzij handmatige override is uitgeklapt; activeren/herstellen werkt safe_mode_snapshot correct bij.
result: pass
note: "Live geverifieerd op deck@192.168.178.208: safe_mode.run_diagnostics(...) gaf ok=true, healthy=true (cdp_bridge 9229 reachable, pipewire unix:/run/user/1000/pulse/native ok, storage_integrity ok, error_log 0 recent errors). CDP 25-phase45-safe-mode-layout toonde hasSafeModeCard=true en flowRowCount=0."

### 2. Layout & Device Profile export/preview/import tussen Steam Deck en Steam Machine (SAFE-02)
expected: Geëxporteerde JSON bevat alleen allow-listed layout/UI-keys; preview toont diffs en melding van beschermde lokale keys; import laat dock_target_sink, offline_storage_path, audio_backend en secrets ongemoeid.
result: pass
note: "Live geverifieerd op deck@192.168.178.208: LAYOUT_PROFILE_SETTING_KEYS=34, LAYOUT_PROTECTED_LOCAL_KEYS=20, overlap=[], REDACTED_SETTING_KEYS=11. CDP 25-phase45-safe-mode-layout bevestigde hasBackupModeToggle=true, toggleIsHorizontal=true, hasBothBackupModes=true."

### 3. Hardware-, service- en destructieve checks (D-08 SKIP in 25-phase45-safe-mode-layout.mjs)
expected: Fysieke microfoon (Voice Search), gekoppelde Bluetooth-headsetprofielen, Flatpak com.spotify.Client installer en destructieve playlist-opschoning werken correct op echte hardware.
result: [pending]
note: "Live hardwarestatus: WF-1000XM5 BT-headset is gepaird maar nu niet verbonden; Spotify Flatpak draait actief; geen Steam-game audio stream actief; destructieve playlist-opschoning niet uitgevoerd (safety rule)."

## Summary

total: 3
passed: 2
issues: 0
pending: 1
skipped: 0
blocked: 0

## Gaps
