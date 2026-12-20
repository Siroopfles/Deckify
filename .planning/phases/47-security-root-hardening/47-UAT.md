---
status: testing
phase: 47-security-root-hardening
source: [47-VERIFICATION.md]
started: 2026-12-20T12:30:30Z
updated: 2026-12-20T12:30:30Z
---

## Current Test

number: 1
name: QR OAuth login over LAN met nonce-URL
expected: |
  Echte QR OAuth login over LAN met nonce-URL (telefoonbrowser, self-signed cert flow); client_id pre-configuratie UX werkt zonder fouten.
awaiting: user response

## Tests

### 1. QR OAuth login over LAN met nonce-URL
expected: Echte QR OAuth login over LAN met nonce-URL (telefoonbrowser, self-signed cert flow); client_id pre-configuratie UX werkt zonder fouten.
result: [pending]

### 2. Lege client_id mobiel formulier en QAM Confirm/Reject banner
expected: Scan QR -> mobiel formulier -> QAM banner binnen ~3s -> controller focus op Confirm/Reject -> confirm -> Continue op telefoon -> Spotify login voltooid.
result: [pending]

### 3. OAuth reject/expiry en bestaande client_id flow
expected: Reject- en expiry-paden: QR verdwijnt in QAM, nieuwe QR werkt, telefoon ziet 403-pagina. Bestaande client_id: landing toont alleen Continue, geen invoerveld.
result: [pending]

### 4. Image proxy covers, Canvas playback en systemctl poweroff
expected: Image proxy covers in GamepadUI; Canvas playback; `/usr/bin/systemctl poweroff` op SteamOS.
result: [pending]

### 5. librespot playback als UID 1000 deck
expected: librespot playback start; `ps -eo uid,user,args | grep librespot` toont UID 1000 `deck` (`steam-machine-test.ps1 -Build`).
result: [pending]

### 6. Audio/PipeWire/D-Bus als deck
expected: Geluid, volume-boost/sink-routing en EQ-output routing werken als user `deck`.
result: [pending]

### 7. Onevent socket in private onevent/ subdir
expected: Emitter verbindt met socket in private `onevent/` subdir en track-change events komen binnen.
result: [pending]

### 8. Credential cache overleeft UID-drop
expected: Bestaande Spotify login overleeft de UID-drop; cache dir is `0o700` en eigendom van `deck`.
result: [pending]

### 9. Offline downloads containment en Flatpak override
expected: Offline downloads naar `/home/deck/...` en SD-kaart onder `/run/media/deck/...` werken; out-of-root pad wordt netjes geweigerd in UI; Flatpak filesystem override toegepast.
result: [pending]

### 10. Spotify client backend paden en CDP
expected: kwin/flatpak absolute paden starten nog steeds de officiële client; CDP tegen `ws://127.0.0.1` werkt.
result: [pending]

### 11. SSL cert/key en 0o600 permissions
expected: Cert/key generatie of bestaande `0o600` key breekt de lokale HTTPS-server niet.
result: [pending]

### 12. Voice binary install en opname op apparaat
expected: Pinned binary install op apparaat (digest check + extraction), engine detection, recorder WAV permissions, session start/stop en intent werken.
result: [pending]

### 13. local_player/mpv met 0o700 IPC socket
expected: Lokale audio uit Music/SD speelt af, IPC socket in `0o700` dir verbindt als `deck`, queue/play_next werkt en URL-paden worden geweigerd.
result: [pending]

### 14. Backup create en restore
expected: Echte create/restore (replace + merge) werkt; HA webhook/token blijft behouden; Downloads-pad is correct.
result: [pending]

### 15. Equalizer PipeWire filter-chain als deck
expected: PipeWire filter-chain start als `deck`, preset switch + flat teardown werken, systeem-PipeWire blijft onaangeroerd en BT-profiel blijft behouden.
result: [pending]

### 16. Pocket mode sysfs backlight en brightnessctl
expected: Echte sysfs backlight dim/restore op Deck (kernel symlink pad) en brightnessctl fallback werken.
result: [pending]

### 17. Home Assistant LAN-only webhook en MQTT
expected: Webhook + MQTT naar echte LAN Home Assistant (RFC1918/`.local`) werken; loopback/metadata/redirect geblokkeerd; proxy env genegeerd.
result: [pending]

### 18. Wake-on-LAN magic packet en ping-check
expected: Magic packet + ping-check naar LAN host werken.
result: [pending]

### 19. Flatpak installer install en cancel
expected: Echte install + cancel zonder orphan processen werkt.
result: [pending]

### 20. Soundtrack app-lifecycle
expected: App-lifecycle launch/exit zonder stale races op Deck/Machine werkt.
result: [pending]

### 21. Cutscene detector parec/pactl als deck
expected: parec/pactl draait als `deck` tijdens game en ducking werkt.
result: [pending]

### 22. Modal ambient glow en controller navigation
expected: Modal ambient glow verschijnt nog steeds (cached proxy cover); controller focus en spatial navigation zijn ongewijzigd.
result: [pending]

### 23. TV-mode Canvas video en non-interactive overlay
expected: TV-mode Canvas video speelt af voor echte `canvaz.scdn.co` URL's; overlay (compact + tv-corner) toont cover/canvas en is niet-interactief (`pointerEvents: "none"`).
result: [pending]

### 24. Jam QR en focus-restore
expected: Echte `spotify.link` join-URL rendert en scant op apparaat; Jam modal focus-restore is ongewijzigd.
result: [pending]

### 25. QueueTab rij verwijderen en focus-herstel
expected: Verwijderen van rij herstelt focus naar buur-rij (`CSS.escape` selector in CEF); grab/move ongewijzigd.
result: [pending]

### 26. Snel scrollen door lange lijsten
expected: Covers laden zonder stale artwork of queue-blokkade bij snel scrollen door lange lijsten.
result: [pending]

### 27. Local-music covers en Steam game covers
expected: Local-music covers (`local-cover://`) en Steam game covers laden nog steeds.
result: [pending]

### 28. CI tests tegen branch-inhoud
expected: `test_github_env.py` + `test_github_skill.py` zijn groen tegen branch-inhoud in CI.
result: [pending]

### 29. GitHub Actions workflow-runs
expected: Echte workflow-runs: release tag -> verify gates + librespot download/SHA-256 + packaging; deploy-pages zonder CNAME; codacy scan met SARIF upload.
result: [pending]

### 30. install.sh op Steam Deck
expected: Default latest release, `--ref <tag>`, en opzettelijk foute `--sha256` breekt af vóór installatie.
result: [pending]

### 31. CDP harness op Steam Machine/Deck
expected: `steam-machine-test.sh` en `.ps1` (incl. relatieve `-OutDir`/`--out-dir`) en `steam-cdp-test.ps1 -CommandArgs ...` op Windows werken.
result: [pending]

## Summary

total: 31
passed: 0
issues: 0
pending: 31
skipped: 0
blocked: 0

## Gaps
