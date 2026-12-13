---
status: complete
phase: 33-resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening
source: [33-01-SUMMARY.md, 33-02-SUMMARY.md, 33-03-SUMMARY.md, 33-04-SUMMARY.md, 33-05-SUMMARY.md, 33-06-SUMMARY.md]
started: 2026-12-06T12:44:30+01:00
updated: 2026-12-06T11:49:33.951Z
---

## Current Test

[testing complete]

## Tests

### 1. Plugin opstarten & startup self-heal
expected: Bij het opstarten of herladen van de Deckify-plugin op de Steam Machine / Steam Deck start de plugin zonder fouten op, worden eventuele achtergebleven runtime-bestanden of corrupte JSON-bestanden stil opgeruimd/gequarantained, en laadt de Quick Access Menu direct met actuele status.
result: pass

### 2. PlaybackStatusPill tijdens rate-limit / circuit-breaker
expected: Tijdens een Spotify API rate-limit (429 / Retry-After) of open circuit-breaker toont PlaybackStatusPill "Reconnecting…" in geel (#FFD54F), blijft de huidige track-metadata zichtbaar, en verschijnen er geen fout-toasts voor achtergrond-polling.
result: pass

### 3. Passieve Spotify Connect handoff (Playing on {device_name} & Switch to Deck)
expected: Wanneer Spotify op een extern apparaat speelt (device_scope === "remote"), tonen de Quick Access Menu en NowPlayingTab "Playing on {device_name}" en de knop "Switch to Deck". Play/Pause/Seek blijven op het externe apparaat werken en klikken op "Switch to Deck" zet de weergave terug naar het lokale Deck-apparaat.
result: pass

### 4. Coalesced volume-, seek- en next/prev-bediening
expected: Bij snel herhaaldelijk drukken op volume-omhoog/omlaag, seek/scrub of Next/Previous track worden snelle tikken gebundeld (220ms voor seek/volume, 150ms stap-accumulatie voor Next/Prev) zonder haperingen of terugspringende voortgangsbalk.
result: pass

### 5. Snel tab-wisselen met AbortController-annulering
expected: Bij snel wisselen tussen dynamische tabs (Search, Discovery, Lyrics, Playlists, Albums, Artists, Liked Songs) worden lopende verzoeken uit de vorige tab stil geannuleerd zonder fout-toasts of oude data die later overschrijft.
result: pass

### 6. PipeWire sink-loss auto-pause & reconnect melding
expected: Wanneer de actieve audio-uitvoer (bijv. Bluetooth of HDMI) tijdens het afspelen wegvalt en auto_pause_on_sink_loss aan staat, pauzeert het afspelen automatisch met de melding "Audio output disconnected — paused". Bij opnieuw verbinden verschijnt "Audio output connected ({sink_name}) — press Play to resume" zonder auto-resume, en Steam UI-geluiden blijven werken.
result: pass

### 7. SettingsTab audio-guardrails (auto_pause_on_sink_loss & normalisation_gain_type)
expected: In SettingsTab zijn de toggle voor auto_pause_on_sink_loss en de dropdown voor normalisation_gain_type (track / album / auto) zichtbaar en aanpasbaar; bij een mislukte opslagactie wordt de UI-waarde teruggezet met een fout-toast.
result: pass

### 8. Foutafhandeling alleen bij expliciete gebruikersacties
expected: Wanneer een expliciete gebruikersactie (zoals Play/Pause of een instelling wijzigen) faalt, toont Decky een duidelijke fout-toast zonder dat tokens of secrets in meldingen of logs verschijnen.
result: pass

## Summary

total: 8
passed: 8
issues: 0
pending: 0
skipped: 0

## Gaps

[none yet]
