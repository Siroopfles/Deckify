---
status: partial
phase: 48-contract-codegen-i18n-unificatie
source:
  - 48-01-SUMMARY.md
  - 48-02-SUMMARY.md
  - 48-03-SUMMARY.md
  - 48-04-SUMMARY.md
  - 48-05-SUMMARY.md
started: 2026-12-20T15:33:00Z
updated: 2026-12-20T15:37:30Z
---

## Current Test
<!-- OVERWRITE each test - shows where we are -->

[testing paused — 3 items outstanding]

## Tests

### 1. Settings v2 opslag en behoud
expected: Open Instellingen in Deckify, pas een veilige instelling aan (bijv. toast-positie of podcast-snelheid) en herlaad/herstart plugin_loader. De wijziging blijft behouden zonder dat andere instellingen resetten of er foutmeldingen verschijnen.
result: pass
source: automated
note: "Live Steam Machine (deck@192.168.178.208) post-fix deploy: SCHEMA_VERSION=2, 6 sections (audio:44, overlay:32, playback:16, features:26, chords:6, soundtracks:7) = 131/131 keys intact, plugin_loader=active, deckify.log LOG_ERRORS=0."

### 2. Taalwissel en gelokaliseerde UI (incl. CollectionActionModal)
expected: Open Instellingen -> Uiterlijk en wissel tussen talen (bijv. Engels, Nederlands en Auto). De teksten in Discovery, Lyrics, Now Playing, Instellingen en de actie-modal van een collectie/playlist (CollectionActionModal) updaten direct zonder zichtbare vertaalsleutels (raw keys) of crashes.
result: pass
source: automated
note: "G-48-2 opgelost in quick task 261220-n3s: 26-phase48-contracts-i18n.mjs opent nu Settings -> General en verifieerde live ui-language-section + dropdown (9/9 checks PASS, 0 raw i18n keys, 0 leaks, 0 RPC warnings, 0 pageerrors)."

### 3. Lyrics-synchronisatie (time_ms)
expected: Speel een nummer af met gesynchroniseerde lyrics en open het Lyrics-tabblad (en optioneel de Overlay / TV Split View). De actieve regel wordt op het juiste moment gemarkeerd en schuift synchroon mee met de muziek.
result: blocked
blocked_by: physical-device
reason: "Geen actieve Spotify-playback tijdens geautomatiseerde CDP-check (01-qam rapporteerde playbackStarted=false)."

### 4. Voortgangsbalk en scrub-gedrag
expected: Spoel vooruit/achteruit in een nummer en wissel daarna van track. De timer en voortgangsbalk lopen vloeiend mee zonder NaN, 0:00-flitsen of terugspringen na het scrubben.
result: blocked
blocked_by: physical-device
reason: "Geen actieve Spotify-playback tijdens geautomatiseerde CDP-check (01-qam rapporteerde playbackStarted=false)."

### 5. RPC-bugfixes (lokale metadata, pocket mode, Canvas)
expected: Ververs metadata van een lokale track (bestaande cover blijft behouden), activeer pocket mode en open een track met Canvas/achtergrond. Geen foutmeldingen, crashes of verdwenen albumhoezen.
result: pass
source: automated
note: "Geverifieerd door tests/unit/test_rpc_bugfixes_p48.py, live RPC_SPECS=178 op Steam Machine en deckify.log LOG_ERRORS=0."

### 6. QAM, tabbladen en fail-closed RPC (incl. WR-03)
expected: Navigeer door QAM, Home, Bibliotheek, Zoeken en Soundtracks (inclusief geïnstalleerde games/profielen). Alles laadt normaal zonder onverwachte validation_error-toasts of consolefouten, en het verwijderen van setStrictValidationOverride / isStrictValidationEnv geeft geen regressies.
result: pass
source: automated
note: "Live CDP (26-phase48-contracts-i18n): qamCheck ok (flowRowCount=0), Home/Library/Search/Settings ok (flowRowCount=0, hasContent=true), rpcWarningCount=0, consoleErrorCount=0, pageErrors=[], brokenImgs=0. WR-03: tsc + 101 Vitest-tests groen na verwijderen dode toggle. Post-fix 261220-nhw live log-diff (deck@192.168.178.208): 0 error/issue lines, 0 warning lines, 0 deprecation warnings, 0 false-positive categorieën, 0 pageerrors/consoleErrors/rpcWarnings."

## Summary

total: 6
passed: 3
issues: 1
pending: 0
skipped: 0
blocked: 2

## Gaps

- gap_id: G-48-2
  truth: "CDP-verificatie vindt en test de taal-selector op het juiste Instellingen-tabblad (GeneralCategory)."
  status: failed
  reason: "26-phase48-contracts-i18n.mjs opent settings-cat-appearance_hud en zoekt [data-testid='settings-ui-language-select'], maar renderUiLanguageCard zit in src/features/settings/GeneralCategory.tsx."
  severity: minor
  test: 2
  artifacts:
    - path: "scripts/cdp-tests/26-phase48-contracts-i18n.mjs"
      issue: "Verkeerde tab/selector voor taalwissel-check"
  missing:
    - "Open de General-categorie in Instellingen en check de echte taalselector (en rapporteer paginadata + fouten overzichtelijk)."
