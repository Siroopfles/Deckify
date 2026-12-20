---
status: complete
phase: 47-security-root-hardening
source: [47-VERIFICATION.md]
started: 2026-12-20T12:30:30Z
updated: 2026-12-20T12:57:06.927Z
---

## Current Test

[testing complete]

## Tests

### 1. QR OAuth login over LAN met nonce-URL
expected: Echte QR OAuth login over LAN met nonce-URL (telefoonbrowser, self-signed cert flow); client_id pre-configuratie UX werkt zonder fouten.
result: pass

### 2. Lege client_id mobiel formulier en QAM Confirm/Reject banner
expected: Scan QR -> mobiel formulier -> QAM banner binnen ~3s -> controller focus op Confirm/Reject -> confirm -> Continue op telefoon -> Spotify login voltooid.
result: pass

### 3. OAuth reject/expiry en bestaande client_id flow
expected: Reject- en expiry-paden: QR verdwijnt in QAM, nieuwe QR werkt, telefoon ziet 403-pagina. Bestaande client_id: landing toont alleen Continue, geen invoerveld.
result: pass

### 4. Image proxy covers, Canvas playback en systemctl poweroff
expected: Image proxy covers in GamepadUI; Canvas playback; `/usr/bin/systemctl poweroff` op SteamOS.
result: skipped
reason: Image proxy covers en /usr/bin/systemctl (0o755) geverifieerd; echte poweroff overgeslagen om Steam Machine actief te houden

### 5. librespot playback als UID 1000 deck
expected: librespot playback start; `ps -eo uid,user,args | grep librespot` toont UID 1000 `deck` (`steam-machine-test.ps1 -Build`).
result: pass

### 6. Audio/PipeWire/D-Bus als deck
expected: Geluid, volume-boost/sink-routing en EQ-output routing werken als user `deck`.
result: pass

### 7. Onevent socket in private onevent/ subdir
expected: Emitter verbindt met socket in private `onevent/` subdir en track-change events komen binnen.
result: pass

### 8. Credential cache overleeft UID-drop
expected: Bestaande Spotify login overleeft de UID-drop; cache dir is `0o700` en eigendom van `deck`.
result: pass

### 9. Offline downloads containment en Flatpak override
expected: Offline downloads naar `/home/deck/...` en SD-kaart onder `/run/media/deck/...` werken; out-of-root pad wordt netjes geweigerd in UI; Flatpak filesystem override toegepast.
result: pass

### 10. Spotify client backend paden en CDP
expected: kwin/flatpak absolute paden starten nog steeds de officiële client; CDP tegen `ws://127.0.0.1` werkt.
result: pass

### 11. SSL cert/key en 0o600 permissions
expected: Cert/key generatie of bestaande `0o600` key breekt de lokale HTTPS-server niet.
result: pass

### 12. Voice binary install en opname op apparaat
expected: Pinned binary install op apparaat (digest check + extraction), engine detection, recorder WAV permissions, session start/stop en intent werken.
result: issue
reported: "Live install_binary() op Steam Machine faalt met {'ok': False, 'error': 'archive_rejected:non_regular_member'} op whisper-bin-ubuntu-x64.tar.gz (b5130)."
severity: major

### 13. local_player/mpv met 0o700 IPC socket
expected: Lokale audio uit Music/SD speelt af, IPC socket in `0o700` dir verbindt als `deck`, queue/play_next werkt en URL-paden worden geweigerd.
result: skipped
reason: /usr/bin/mpv niet geïnstalleerd op deze Steam Machine

### 14. Backup create en restore
expected: Echte create/restore (replace + merge) werkt; HA webhook/token blijft behouden; Downloads-pad is correct.
result: pass

### 15. Equalizer PipeWire filter-chain als deck
expected: PipeWire filter-chain start als `deck`, preset switch + flat teardown werken, systeem-PipeWire blijft onaangeroerd en BT-profiel blijft behouden.
result: pass

### 16. Pocket mode sysfs backlight en brightnessctl
expected: Echte sysfs backlight dim/restore op Deck (kernel symlink pad) en brightnessctl fallback werken.
result: skipped
reason: /sys/class/backlight leeg en /usr/bin/brightnessctl afwezig op Steam Machine (alleen van toepassing op Steam Deck)

### 17. Home Assistant LAN-only webhook en MQTT
expected: Webhook + MQTT naar echte LAN Home Assistant (RFC1918/`.local`) werken; loopback/metadata/redirect geblokkeerd; proxy env genegeerd.
result: pass

### 18. Wake-on-LAN magic packet en ping-check
expected: Magic packet + ping-check naar LAN host werken.
result: pass

### 19. Flatpak installer install en cancel
expected: Echte install + cancel zonder orphan processen werkt.
result: skipped
reason: Destructieve Flatpak-mutatie op host overgeslagen (D-08 read-only beleid)

### 20. Soundtrack app-lifecycle
expected: App-lifecycle launch/exit zonder stale races op Deck/Machine werkt.
result: skipped
reason: Vereist echte game-launch/exit op Steam Machine

### 21. Cutscene detector parec/pactl als deck
expected: parec/pactl draait als `deck` tijdens game en ducking werkt.
result: pass

### 22. Modal ambient glow en controller navigation
expected: Modal ambient glow verschijnt nog steeds (cached proxy cover); controller focus en spatial navigation zijn ongewijzigd.
result: pass

### 23. TV-mode Canvas video en non-interactive overlay
expected: TV-mode Canvas video speelt af voor echte `canvaz.scdn.co` URL's; overlay (compact + tv-corner) toont cover/canvas en is niet-interactief (`pointerEvents: "none"`).
result: pass

### 24. Jam QR en focus-restore
expected: Echte `spotify.link` join-URL rendert en scant op apparaat; Jam modal focus-restore is ongewijzigd.
result: pass

### 25. QueueTab rij verwijderen en focus-herstel
expected: Verwijderen van rij herstelt focus naar buur-rij (`CSS.escape` selector in CEF); grab/move ongewijzigd.
result: pass

### 26. Snel scrollen door lange lijsten
expected: Covers laden zonder stale artwork of queue-blokkade bij snel scrollen door lange lijsten.
result: pass

### 27. Local-music covers en Steam game covers
expected: Local-music covers (`local-cover://`) en Steam game covers laden nog steeds.
result: pass

### 28. CI tests tegen branch-inhoud
expected: `test_github_env.py` + `test_github_skill.py` zijn groen tegen branch-inhoud in CI.
result: pass

### 29. GitHub Actions workflow-runs
expected: Echte workflow-runs: release tag -> verify gates + librespot download/SHA-256 + packaging; deploy-pages zonder CNAME; codacy scan met SARIF upload.
result: skipped
reason: Vereist live release-tag push op GitHub Actions

### 30. install.sh op Steam Deck
expected: Default latest release, `--ref <tag>`, en opzettelijk foute `--sha256` breekt af vóór installatie.
result: pass

### 31. CDP harness op Steam Machine/Deck
expected: `steam-machine-test.sh` en `.ps1` (incl. relatieve `-OutDir`/`--out-dir`) en `steam-cdp-test.ps1 -CommandArgs ...` op Windows werken.
result: pass

## Summary

total: 31
passed: 24
issues: 1
pending: 0
skipped: 6
blocked: 0

## Gaps

- gap_id: G-47-12
  truth: "Pinned voice binary install op apparaat (digest check + extraction) werkt."
  status: failed
  reason: "Live install_binary() op Steam Machine faalt met archive_rejected:non_regular_member op whisper-bin-ubuntu-x64.tar.gz (b5130)."
  severity: major
  test: 12
  artifacts:
    - py_modules/features/voice/models.py
  missing:
    - "_extract_pinned_archive() moet directory-entries (of toegestane archiefleden) in de officiële whisper.cpp b5130 tarball accepteren i.p.v. te weigeren met non_regular_member"
