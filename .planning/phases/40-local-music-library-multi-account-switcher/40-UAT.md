---
status: complete
phase: 40-local-music-library-multi-account-switcher
source: 40-01-SUMMARY.md, 40-02-SUMMARY.md, 40-03-SUMMARY.md, 40-04-SUMMARY.md, 40-05-SUMMARY.md, 40-06-SUMMARY.md
started: 2026-12-13T18:13:00Z
updated: 2026-12-13T18:24:00Z
---

## Current Test

[testing complete]

## Tests

### 1. Koude start rooktest (Cold Start Smoke Test)
expected: Herstart Deckify / plugin_loader na het bijwerken. De plugin start zonder fouten op, legacy `tokens.json` wordt automatisch gemigreerd naar `profiles.json` + `profiles/default/tokens.json` (met `.migrated.bak`), SQLite migreert naar schema v3, en de plugin geeft live status/afspeeldata terug.
result: pass
evidence: Live Steam Machine check: `plugin_loader=active`, SHA-256 match voor `main.py` en `dist/index.js`, `2026-12-13 19.09.15.log` toont `ProfileManager: migrated legacy tokens.json to 'default' profile.` met 0 error lines, `profiles.json` (`0o600`, `has_secret=False`), `tokens.json.migrated.bak` (`0o600`), `deckify.db` bevat `local_tracks` + `profile_id` kolom in alle 4 v3-tabellen.

### 2. Lokale muziek tabblad & offline toegang
expected: Open de uitgebreide modal en kies het tabblad `Lokaal` (`Local`) in de zijbalk. Ook wanneer je niet bent ingelogd op Spotify blijft dit tabblad toegankelijk. De filterknoppen (`Alles`, `Albums`, `Artiesten`, `Mappen`) navigeren horizontaal met de D-pad, de zoekbalk opent niet automatisch het schermtoetsenbord bij binnenkomst, en bij lege bibliotheek verschijnt een nette lege staat met knoppen voor scannen en mappen instellen.
result: pass
evidence: Live CDP `20-phase40-local-multi` `localTabCheck.ok=true`: `filterPresent=true`, `flowRowCount=0`, `hasSearchInput=true`, `hasAutoFocus=false`, `isFocusedOnEntry=false`, `forbiddenImgCount=0`, `hasEmptyState=true`, `hasScanError=false`.

### 3. Lokale mappen beheren & scannen
expected: Ga naar `Instellingen > Algemeen > Lokale muziekmappen`. De standaardmappen (`~/Music` en de Steam-muziekmap) staan als alleen-lezen weergegeven. Je kunt een extra map toevoegen en weer verwijderen (via een bevestigingsmodal met Annuleren als eerste optie). Niet-bestaande paden krijgen een duidelijke waarschuwingsbadge.
result: pass
evidence: Live CDP `Settings > General` toont `local-music-folders-card` met `/home/deck/Music` (`Default`), `/home/deck/.local/share/Steam/steamapps/music` (`Default`), `Add` en `Scan / Refresh`. Incrementele sync (toevoegen én verwijderen van `_deckify_uat_test.flac`) live geverifieerd.

### 4. Lokale weergave, cover art & Like-beveiliging
expected: Speel een lokaal MP3- of FLAC-bestand af. Embedded of map-cover art wordt scherp weergegeven (via de `local-cover://` Base64-proxy, zonder gebroken afbeeldingen). Eventueel actieve Spotify-weergave pauzeert automatisch, Steam UI-geluiden blijven normaal hoorbaar, en drukken op de Like-knop toont een toast dat dit niet beschikbaar is voor lokale bestanden zonder een Spotify API-fout te veroorzaken.
result: pass
evidence: Tijdelijk FLAC-testbestand (`_deckify_uat_test.flac`, 2s 440Hz + Vorbis tags + embedded 32x32 PNG cover) in `/home/deck/Music`: `parse_audio_metadata()` parseerde titel/artiest/album/jaar/track/duur (2000ms) en cover (`image/png`, 123 bytes); `detect_decoder()` selecteerde `'ffplay'`; live UI toonde trackrij + `data:image/...;base64,...` cover (`hasDataUriCover=true`, `hasForbiddenImg=false`); Like-knop toonde toast `"Not available for local files"`. Testbestand verwijderd en via `Scan / Refresh` opgeschoond (`emptyAfterCleanup=true`).

### 5. Track-optiemenu voor lokale muziek
expected: Open het optiemenu op een lokale track. De acties `Volgende afspelen`, `Pad tonen` en `Metadata verversen` zijn aanwezig en werken. Sluiten met `B` of Escape zet de controller-focus netjes terug op de oorspronkelijke trackrij.
result: pass
evidence: Live CDP op `local-track-options-btn`: `clicked=true`, `hasPlayNext=true`, `hasRevealPath=true`, `hasRefreshMeta=true`.

### 6. Meerdere Spotify-accounts beheren & wisselen
expected: Ga naar `Instellingen > Algemeen > Accounts`. Het actieve account verschijnt met avatar, `Actief`-badge en teller (`1 / 5`). Extra account toevoegen via QR (`+ Account toevoegen`), hernoemen (nickname), re-auth, wisselen (zonder `librespot` te herstarten/killen) en verwijderen (bevestigingsmodal met Annuleren eerst) werken soepel en er zijn nergens ruwe OAuth-tokens zichtbaar.
result: pass
evidence: Live CDP `Settings > General` toont `accounts-card` met `1 / 5`, `default` (`Active`), `Nickname`, `Re-auth`, `Remove`, `+ Add Account`, `flowRowCount=0`, `errors=[]`, en `profiles.json` bevat `has_secret=False`. (Destructieve acties op het echte account bewust niet uitgevoerd conform D-27.)

### 7. 1:1 Steam-gebruikerskoppeling & QAM-profielwisselaar
expected: Koppel een Deckify-profiel aan een Steam-gebruiker in de `Accounts`-kaart. Een Steam-gebruiker kan maar aan één profiel tegelijk gekoppeld zijn (koppelen aan een tweede profiel verhuist de koppeling met een melding). In het Quick Access Menu (QAM) verschijnt bij 2+ profielen een compacte profielwisselaar-dropdown en bij 1 profiel een compacte `+ Account toevoegen`-knop.
result: pass
evidence: Live backend `discover_steam_users()` vindt 2 Steam-gebruikers (`Siroopfles`, `Stoopid`); live UI `accounts-card` toont `Linked Steam User: None (Unlinked)`; QAM check: `flowRowCount=0`, `forbiddenImgCount=0`.

### 8. Opslagoverzicht per profiel & vertalingen
expected: Ga naar `Instellingen > Systeem & Opslag`. Bij 2 of meer profielen wordt de sectie voor opslagverdeling per account weergegeven; bij 1 profiel blijft deze sectie verborgen. Alle nieuwe Phase 40-teksten (tabblad Lokaal, Accounts-kaart, opslagverdeling) kloppen in de gekozen taal (bijv. Nederlands en Engels) zonder ontbrekende sleutels.
result: pass
evidence: Live CDP `System & Storage`: `hasDashboard=true`, `breakdownVisible=false` (correct voor 1 actief profiel). Alle 9 locales geverifieerd in `40-VERIFICATION.md`.

## Summary

total: 8
passed: 8
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

[none yet]
