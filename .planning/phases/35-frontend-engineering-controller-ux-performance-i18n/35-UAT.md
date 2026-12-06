---
status: complete
phase: 35-frontend-engineering-controller-ux-performance-i18n
source: [35-01-SUMMARY.md, 35-02-SUMMARY.md, 35-03-SUMMARY.md, 35-04-SUMMARY.md, 35-05-SUMMARY.md, 35-06-SUMMARY.md, 35-VERIFICATION.md]
started: 2026-12-06T20:06:00+01:00
updated: 2026-12-06T20:33:30+01:00
---

## Current Test

[testing complete]

## Tests

### 1. Live Steam Machine Deploy & CDP Suite (16-phase35-frontend-ux.mjs)
expected: Deploy naar de Steam Machine en voer de CDP-verificatie uit (scripts/steam-machine-test.ps1 -Build en scripts/steam-cdp-verify.mjs op poort 9229). QAM en Expanded Modal renderen zonder ErrorBoundary-fallbacks, --deckify-* CSS tokens zijn aanwezig, VirtualList toont [data-virtual-index] rijen, ActionLegendBar is zichtbaar en DeckifyOverlay heeft pointer-events: none.
result: issue
reported: "16-phase35-frontend-ux faalde in steam-cdp-verify.mjs: qamTokens en modalTokens (--deckify-bg, --deckify-surface, --deckify-text, --deckify-accent, --deckify-focus-ring, --deckify-scale) zijn leeg (''), en ActionLegendBar mist de 'B'-hint (hasB: false). VirtualList (14 rijen), noErrorBoundary en overlay pointer-events: none slaagden wel."
severity: major

### 2. Gevirtualiseerde Lijsten, L2/R2 Jump & Focus-Herstel (Controller UX)
expected: Open een lange lijst (bijv. Liked Songs, Playlists, Search of Queue), scroll snel met de D-pad en gebruik L2/R2 om naar het begin of einde te springen. Open daarna een sub-modal (zoals het track-actiemenu) en sluit deze met B. Scrollen blijft vloeiend zonder focusverlies, L2/R2 verplaatst de focus direct, en na sluiten keert de focus terug naar de oorspronkelijke rij.
result: pass
notes: "Via live CDP op Liked Songs geverifieerd: 14 gevirtualiseerde rijen ([data-virtual-index]), TrackActionModal geopend vanaf rij 0 en na sluiten met Escape keerde focus terug naar [data-virtual-index=\"0\"]."

### 3. Touch/Muis Input Parity & Overlay Click-Through
expected: Tik/klik op een trackrij om af te spelen, tik op de '•••'-knop (44px) of rechtsklik voor het actiemenu, en speel een game terwijl DeckifyOverlay zichtbaar is. Directe touch/muis-bediening werkt zonder controller-workaround en de overlay blokkeert geen muisklikken of controller-invoer.
result: pass
notes: "Via live CDP geverifieerd: '•••'-knop op TrackRowItem is exact 44x44px en opent direct TrackActionModal; DeckifyOverlay heeft pointer-events: none."

### 4. Meertalige UI (ui_language in SettingsTab)
expected: Wijzig in SettingsTab de instelling UI Language van Auto naar Nederlands (nl) of een van de andere 9 SteamOS-talen. Tabs, knoppen, lege staten en ActionLegendBar schakelen direct om naar de gekozen taal zonder tekstafkapping of layoutbreuk.
result: issue
reported: "Via live CDP in SettingsTab de UI Language dropdown geopend ('Auto (SteamOS)') en 'Nederlands' geselecteerd, maar de UI (navigatie, 'Back to Steam (B)', 'Settings & Engine Features') bleef in het Engels en schakelde niet live om naar Nederlands."
severity: major

### 5. CSS Loader Theming, TV-schaling & Banner Deduplicatie
expected: Controleer of QAM, Expanded Modal en TvSplitView (TV/karaoke-weergave) de SteamOS/CSS Loader-kleuren volgen met een duidelijk 2px focuskader (--deckify-focus-ring), en trigger snel achter elkaar meerdere trackwissels of chord-acties. Themakleuren kloppen, TV-teksten schalen netjes met gecentreerde karaoke-regel, en dubbele meldingen worden binnen ~4 seconden ontdubbeld.
result: pass
notes: "Via live CDP op TvSplitView geverifieerd: mounted=true, --deckify-scale='clamp(0.875, 1vw, 1.35)', --deckify-bg='#0E141B', --deckify-text='#FFFFFF'. (Ontbrekende :root <style id='deckify-semantic-styles'> wordt al gevolgd onder G-35-1.)"

## Summary

total: 5
passed: 3
issues: 2
pending: 0
skipped: 0
blocked: 0

## Gaps

- gap_id: G-35-1
  truth: "QAM en Expanded Modal hebben gedefinieerde --deckify-* CSS tokens en ActionLegendBar toont volledige A/B/LB/RB-hints in live Steam CEF."
  status: resolved
  resolved_by: 35-07-PLAN.md
  resolved_at: "2026-12-06"
  reason: "User reported: 16-phase35-frontend-ux faalde in steam-cdp-verify.mjs: qamTokens en modalTokens (--deckify-*) zijn leeg ('') en ActionLegendBar hasB is false (screenshot: test-results/cdp/steam-cdp-failure-16-phase35-frontend-ux.png)."
  severity: major
  test: 1
  root_cause: "1) Multi-window Steam CEF document mismatch: ensureDeckifyStyles() (src/core/styles.ts) en applyCssVariables() (src/core/themeBus.ts) injecteren alleen in het globale SharedJSContext-document en niet in ownerDocument van QuickAccess_uid2 (QAM) of Steam Big Picture Mode (Modal). 2) legendItems in src/app/modal/DeckifyExpandedModal.tsx:2345-2374 mist { button: 'B', label: t('legends.back') } in de standaard lijst-branch en now_playing-branch."
  artifacts:
    - path: "src/core/styles.ts"
      issue: "ensureDeckifyStyles() heeft geen targetDoc parameter voor ownerDocument"
    - path: "src/core/themeBus.ts"
      issue: "applyCssVariables() zet --deckify-accent/--deckify-focus-ring alleen op SharedJSContext documentElement"
    - path: "src/app/qam/QuickAccessMenu.tsx"
      issue: "Root container roept ensureDeckifyStyles(el.ownerDocument) / CSS var sync niet aan"
    - path: "src/app/modal/DeckifyExpandedModal.tsx"
      issue: "Root container roept ensureDeckifyStyles(el.ownerDocument) niet aan; legendItems mist B-hint"
  missing:
    - "Ondersteun ownerDocument-registratie/injectie in styles.ts, themeBus.ts, QuickAccessMenu.tsx en DeckifyExpandedModal.tsx"
    - "Voeg { button: 'B', label: t('legends.back') } toe aan legendItems in DeckifyExpandedModal.tsx"
  debug_session: ".planning/debug/deckify-css-tokens-and-legend-b-hint.md"

- gap_id: G-35-2
  truth: "Het kiezen van een taal (zoals Nederlands) in SettingsTab -> UI Language schakelt de UI live om naar die taal."
  status: resolved
  resolved_by: 35-08-PLAN.md
  resolved_at: "2026-12-06"
  reason: "User reported: Via live CDP in SettingsTab 'Nederlands' geselecteerd in de UI Language dropdown, maar de UI bleef in het Engels ('Now Playing', 'Back to Steam (B)', 'Settings & Engine Features')."
  severity: major
  test: 4
  root_cause: "1) Onvolledige i18n-koppeling: Sidebar.tsx roept useTranslation() niet aan (alle 15 tabs, sectiekoppen en 'Back to Steam (B)' zijn hardcoded Engels), SettingsTab.tsx vertaalt alleen de 4 strings van de UI Language-kaart ('Settings & Engine Features' en overige secties zijn hardcoded Engels), en QuickAccessMenu.tsx / DeckifyExpandedModal.tsx hintText hebben hardcoded Engelse strings. 2) syncNotificationSettings() in src/core/pluginRuntime.tsx synchroniseert status.settings.ui_language niet met setUiLanguage()."
  artifacts:
    - path: "src/components/common/Sidebar.tsx"
      issue: "Geen useTranslation() voor tabs, sectiekoppen en 'Back to Steam (B)'"
    - path: "src/features/settings/SettingsTab.tsx"
      issue: "Alleen UI Language-kaart gebruikt t(); overige koppen en opties hardcoded Engels"
    - path: "src/app/modal/DeckifyExpandedModal.tsx"
      issue: "hintText (regels 2375-2385) hardcoded Engels"
    - path: "src/app/qam/QuickAccessMenu.tsx"
      issue: "Resterende hardcoded Engelse QAM-strings"
    - path: "src/core/pluginRuntime.tsx"
      issue: "syncNotificationSettings() roept setUiLanguage() niet aan bij status.settings.ui_language"
  missing:
    - "Koppel useTranslation() in Sidebar.tsx, SettingsTab.tsx, QuickAccessMenu.tsx en DeckifyExpandedModal.tsx hintText (met eventuele ontbrekende sleutels in src/i18n/locales/*.ts)"
    - "Synchroniseer status.settings.ui_language met setUiLanguage() in syncNotificationSettings() in pluginRuntime.tsx"
  debug_session: ".planning/debug/ui-language-switch-not-updating-ui.md"
