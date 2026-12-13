---
status: diagnosed
trigger: "ui-language-switch-not-updating-ui: Het kiezen van een taal (zoals Nederlands) in SettingsTab -> UI Language schakelt de UI live om naar die taal."
created: 2026-12-06T19:15:53Z
updated: 2026-12-06T19:17:10Z
audit_acknowledged:
  milestone: v0.8.0-beta.6
  at: 2026-12-13
  status: diagnosed
---

## Current Focus

hypothesis: Confirmed root cause — incomplete i18n wiring (Sidebar.tsx and almost all of SettingsTab.tsx/QuickAccessMenu.tsx use hardcoded English strings instead of useTranslation()) plus missing startup sync from status.settings.ui_language to setUiLanguage().
test: Complete — verified via static inspection of src/i18n/index.ts, src/components/common/Sidebar.tsx, src/features/settings/SettingsTab.tsx, src/app/modal/DeckifyExpandedModal.tsx, src/app/qam/QuickAccessMenu.tsx, and src/core/pluginRuntime.tsx.
expecting: N/A (find_root_cause_only)
next_action: Return ROOT CAUSE FOUND to orchestrator.

## Symptoms

expected: Wijzig in SettingsTab de instelling UI Language van Auto naar Nederlands (nl) of een van de andere 9 SteamOS-talen. Tabs, knoppen, lege staten en ActionLegendBar schakelen direct om naar de gekozen taal zonder tekstafkapping of layoutbreuk.
actual: Via live CDP in SettingsTab de UI Language dropdown geopend ('Auto (SteamOS)') en 'Nederlands' geselecteerd, maar de UI (navigatie, 'Back to Steam (B)', 'Settings & Engine Features') bleef in het Engels en schakelde niet live om naar Nederlands.
errors: None reported
reproduction: Test 4 in UAT
timeline: Discovered during UAT

## Eliminated

- hypothesis: i18n pub/sub reactivity in src/i18n/index.ts fails to notify subscribers
  evidence: src/i18n/index.ts:146-156 (setUiLanguage) iterates subscribers Set and invokes each useTranslation() useState setter; src/i18n/index.ts:260-269 registers/cleans up subscriber in useEffect.
  timestamp: 2026-12-06T19:16:30Z

## Evidence

- timestamp: 2026-12-06T19:16:23Z
  checked: src/components/common/Sidebar.tsx
  found: Sidebar.tsx does not import or call useTranslation(). All 15 SidebarBtn labels ("Now Playing", "Lyrics", "Discovery", "Playlists", "Liked Songs", "Albums", "Artists", "Recently Played", "Podcasts", "Deck Wrapped", "Search", "Queue", "Devices", "Soundtracks", "Settings"), the 3 section headers ("Playback", "Library", "Control"), and the pinned footer button "Back to Steam (B)" (line 198) are hardcoded English strings, despite tabs.* keys existing in src/i18n/locales/*.ts.
  implication: Switching language in SettingsTab can never update the sidebar navigation or "Back to Steam (B)" button.

- timestamp: 2026-12-06T19:16:35Z
  checked: git grep -n -E "\bt\(" src/ and src/features/settings/SettingsTab.tsx
  found: SettingsTab.tsx only calls t() in 4 places (lines 1270, 2389, 2392, 2396 — solely inside the UI Language card itself). Line 1276 (<h2 ...>Settings & Engine Features</h2>) and all other settings cards, labels, descriptions, and buttons in SettingsTab.tsx are hardcoded English strings, despite settings.* keys existing in src/i18n/locales/*.ts.
  implication: Selecting "Nederlands" in SettingsTab leaves almost the entire SettingsTab UI in English.

- timestamp: 2026-12-06T19:16:35Z
  checked: src/app/qam/QuickAccessMenu.tsx and src/app/modal/DeckifyExpandedModal.tsx
  found: QuickAccessMenu.tsx only uses t() for 5 strings (qam.quickActions, qam.volume, common.tryAgain, common.errorLoadSection), leaving other QAM labels hardcoded despite qam.* keys existing. DeckifyExpandedModal.tsx uses t("legends.*") for legendItems (lines 2345-2374), but hintText (lines 2375-2385) is hardcoded English.
  implication: Only a small subset of components/strings are actually wired to t().

- timestamp: 2026-12-06T19:17:01Z
  checked: src/core/pluginRuntime.tsx:145-171 and git grep -n "setUiLanguage" src/
  found: setUiLanguage() is only called in SettingsTab.tsx:2401 (DropdownItem onChange). syncNotificationSettings() in src/core/pluginRuntime.tsx syncs accent_theme and other settings from status.settings, but never reads status.settings.ui_language or calls setUiLanguage().
  implication: Even when ui_language is persisted to the backend, reopening Deckify leaves currentUiLanguage in src/i18n/index.ts at "auto" while SettingsTab's currentUiLang displays the persisted backend value.

## Resolution

root_cause: "1) Incomplete i18n wiring across UI components: Sidebar.tsx does not use useTranslation() at all (all 15 navigation tabs, 3 section headers, and 'Back to Steam (B)' are hardcoded English), SettingsTab.tsx only translates the 4 strings of the UI Language card itself (leaving 'Settings & Engine Features' at line 1276 and all other settings sections/labels hardcoded English), and QuickAccessMenu.tsx / DeckifyExpandedModal.tsx (hintText) still have hardcoded English strings despite matching keys existing in src/i18n/locales/*.ts. 2) Missing startup/status sync: setUiLanguage() is only invoked in SettingsTab.tsx:2401 on dropdown change and is never synced from status.settings.ui_language in src/core/pluginRuntime.tsx (syncNotificationSettings), so persisted language settings do not initialize the i18n store on load."
fix:
verification:
files_changed: []
