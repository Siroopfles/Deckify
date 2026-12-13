---
status: complete
phase: 39-ui-ux-revamp-settings-overhaul-qam-polish
source:
  - 39-01-SUMMARY.md
  - 39-02-SUMMARY.md
  - 39-03-SUMMARY.md
  - 39-04-SUMMARY.md
  - 39-05-SUMMARY.md
  - 39-06-SUMMARY.md
started: 2026-12-13T17:04:00Z
updated: 2026-12-13T17:05:00Z
---

## Current Test

[testing complete]

## Tests

### 1. QuickAccessMenu visuele opfrissing & compacte layout
expected: Open Deckify in het Quick Access Menu (QAM) op de Steam Deck / Steam Machine. De kaarten hebben een uniforme, subtiel transparante stijl, de pinned playlist pills zijn compacter met scherpe focusranden, en de transportknoppen gebruiken de semantische accentkleur (--deckify-accent) zonder afgesneden tekst of focusverlies met de D-pad.
result: pass
source: automated-cdp
notes: Live Steam Machine CDP `01-qam` & `19-phase39-ui-revamp` passed (`hasAccentToken: true` / `#7FA2D1`, `hasTransportRow: true`, `pinnedPillCount: 4`, `flowRowCount: 0`, `externalImgCount: 0`, `brokenImgs: 0`, `pageErrors: []`).

### 2. Gecategoriseerde SettingsTab (6 categorieën) & zoekbalk
expected: Open in de Deckify Expanded Modal het tabblad Settings. Bovenaan staan 6 horizontaal navigeerbare categorie-pills (General, Playback & Engine, Audio & DSP, Appearance & HUD, Controls & Chords, System & Storage) plus een zoekveld dat NIET automatisch de focus pakt (geen ongevraagd toetsenbord). Zoeken toont resultaten over alle categorieën met hun categorienaam; wissen herstelt de geselecteerde categorie. L2/R2 wisselt tussen categorieën, L1/R1 blijft tussen hoofdtabs wisselen.
result: pass
source: automated-cdp
notes: Live Steam Machine CDP `19-phase39-ui-revamp` & `06-settings-eq-and-backup` passed (`foundCategoryBar: true`, `categoryButtonCount: 6`, `singleRow: true`, `hasSearchInput: true`, `hasAutoFocus: false`, `flowRowCount: 0`, D-pad ArrowRight/ArrowLeft verified across `playback_engine` → `audio_dsp` → `appearance_hud` → `audio_dsp`).

### 3. Cache & Storage Dashboard en Decky/CEF health row
expected: Navigeer in Settings naar de categorie System & Storage. Het Storage Dashboard laadt lazy het schijf- en cachegebruik (zonder de modal te vertragen), toont opties om image- en Spotify-cache veilig te legen, en daaronder toont de Decky/CEF health row de actuele read-only status van Decky Loader en CEF zonder fouten.
result: pass
source: automated-cdp
notes: Live Steam Machine CDP `19-phase39-ui-revamp` passed (`switchedToStorage: true`, `hasStorageDashboard: true`, `hasDeckyHealthRow: true`). Live SSH verified `settings_rpc` exposes `get_storage_usage`, `clear_image_cache`, `clear_spotify_cache`, and `get_decky_health` with `plugin_loader=active | NO_PAREC` and zero errors in the latest Deckify log.

### 4. First-Run Onboarding Wizard (4 stappen)
expected: Start vanuit Settings > General de optie Run Setup Wizard. De gecentreerde 4-stappen wizard opent (Taal & Thema → Spotify Login → Playback Engine → Audio Defaults). De D-pad focus blijft binnen de wizard (geen ongewenst schuiven achterliggende modal). Zowel "Skip for now" als "Finish" slaat onboarding_completed=true op en sluit de wizard netjes.
result: pass
source: automated
notes: Verified by `OnboardingWizardModal.test.tsx` (5/5), `DeckifyExpandedModal.tabs.test.tsx` (`shouldAutoShowOnboarding`), and `39-VERIFICATION.md` (`showOnboarding` included in `blocked` focus guards).

### 5. Steam Menu Y-knop live positiewisselaar (1–9)
expected: Open het Steam Menu ( linker Steam-knop ) en selecteer/markeer Deckify. Druk op Y (secondary action "Change Position"). Een 3×3 picker-modal met posities 1–9 verschijnt met de huidige positie gemarkeerd. Kies een andere positie: er verschijnt een bevestigingstoast en de nieuwe positie wordt direct in localStorage opgeslagen.
result: pass
source: automated
notes: Verified by `src/core/steamMenu.test.ts` (9/9) and `steamMenu.test.tsx` (6/6) plus wiring in `src/index.tsx`.

### 6. "Move to Folder" & FolderPickerModal (met native folder guard)
expected: Open het actiemenu van een afspeellijst in je bibliotheek (alleen voor playlists, niet voor albums). Klik op "Move to Folder". De FolderPickerModal opent met eigen mappen, "Root (No Folder)", een "+ New Folder" optie en read-only badges voor native Spotify-mappen (die niet gewijzigd kunnen worden). Verplaatsen naar een eigen map of nieuwe map voert de actie uit en toont een toast.
result: pass
source: automated
notes: Verified by `src/shared/components/CollectionActionModal.test.tsx` (9/9) and `DeckifyExpandedModal.tsx` overlay mount with `folderPickerCollection` in `blocked` focus guards.

## Summary

total: 6
passed: 6
issues: 0
pending: 0
skipped: 0

## Gaps

[none yet]
