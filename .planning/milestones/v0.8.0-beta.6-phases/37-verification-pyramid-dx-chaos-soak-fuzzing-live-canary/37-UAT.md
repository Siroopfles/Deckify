---
status: diagnosed
phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
source: [37-01-SUMMARY.md, 37-02-SUMMARY.md, 37-03-SUMMARY.md, 37-04-SUMMARY.md, 37-05-SUMMARY.md, 37-06-SUMMARY.md, 37-07-SUMMARY.md, 37-08-SUMMARY.md, 37-VERIFICATION.md]
started: 2026-12-07T18:47:20+01:00
updated: 2026-12-07T17:51:27.746Z
audit_acknowledged:
  milestone: v0.8.0-beta.6
  at: 2026-12-13
  gap_snapshot: "diagnosed::scenarios=0"
---

## Current Test

[testing complete]

## Tests

### 1. 24-uurs Steam Machine memory/handle soak-test en schone StorageService-initialisatie (TEST-02)
expected: Voer `scripts/steam-soak-test.sh --duration 24h` (of een live soak-run) uit op de Steam Machine: `plugin_loader`/`PluginLoader`/`Deckify` PID wordt herkend, `StorageService` initialiseert zonder `cache_quota_mb`-waarschuwing, RSS-groei < 10% na warm-up, FD-delta <= +5, 0 uncaught TaskSupervisor crashes en cachegrootte <= geconfigureerde quota.
result: pass
note: |
  Live geverifieerd op Steam Machine (`deck@192.168.178.208`) na deploy van `37-07`/`37-08`:
  - `StorageService` initialiseert zonder `cache_quota_mb`-waarschuwing in `/home/deck/homebrew/logs/Deckify/2026-12-07 18.48.28.log`.
  - `pgrep -fi "plugin_loader|PluginLoader"` matcht PIDs `1812501, 1812510, 1812526, 1812527` en `pgrep -af "Deckify"` matcht `1812547`.
  - `py scripts/soak_test.py --check-sample` slaagt (`rss_growth_pct: 2.34`, `fd_delta: 1`, `task_supervisor_crashes: 0`).
  - (Korte verificatie uitgevoerd op verzoek van gebruiker i.p.v. 24h soak; op Windows Git Bash ontbrak `python3` op PATH voor `steam-soak-test.sh`).

### 2. Live Steam Machine canary-run en alle 11 CDP-suites (ENG-05, COMPAT-01)
expected: Deploy en voer `scripts/steam-machine-test.ps1` / `scripts/steam-machine-test.sh` (of `scripts/steam-cdp-verify.mjs` via Playwright MCP `browser_run_code_unsafe`) uit tegen de live Steam Machine + Steam CEF CDP: alle 11 CDP-suites slagen met 0 `pageErrors` (inclusief `02-tabs-and-library`, `03-search-and-options`, `05-tv-split-view` met `tv-play-pause-btn` en `07-phase19-22-uat` zonder horizontale overflow of badge-wrapping), en `settings.json` wordt na afloop netjes hersteld.
result: issue
reported: |
  9/11 CDP-suites geslaagd (`01-qam`, `02-tabs-and-library` 15/15, `03-search-and-options`, `04-playlists-drilldown`, `06-settings-eq-and-backup`, `15-phase32-contracts-fsm`, `16-phase35-frontend-ux`, `17-phase36-hardware`, `18-compat-selectors`) met 0 `pageErrors`, maar 2 CDP-suites faalden en er trad een RPC-fout op in de live log:
  1. `05-tv-split-view`: `tvBtnFocus.hasFocusHalo: false` (`hasVisualFocus: true`) en `spectrumLiveCheck.playingNonIdle: 0`.
  2. `07-phase19-22-uat`: `soundtracks` (`noHorizontalOverflow: false`, `hasEditGameEq: false`) en `devices` (`noHorizontalOverflow: false`, `badgesNowrap: false`).
  3. Live log (`2026-12-07 18.48.28.log`): `RPC set_tv_mode_active failed [RPC_ERROR]: 'DockAudioSwitcher' object has no attribute 'on_tv_mode_changed'`.
severity: major

## Summary

total: 2
passed: 1
issues: 1
pending: 0
skipped: 0
blocked: 0

## Gaps

- gap_id: G-37-2
  truth: "All 11 suites in scripts/steam-cdp-verify.mjs pass on live Steam Machine hardware without RPC errors"
  status: failed
  reason: "2/11 CDP suites failed (05-tv-split-view: tvBtnFocus.hasFocusHalo=false, spectrumLiveCheck.playingNonIdle=0; 07-phase19-22-uat: soundtracks/devices noHorizontalOverflow=false, hasEditGameEq=false, badgesNowrap=false) and live log recorded 'DockAudioSwitcher' object has no attribute 'on_tv_mode_changed'"
  severity: major
  test: 2
  artifacts:
    - main.py
    - py_modules/features/dock.py
    - py_modules/core/settings_rpc.py
    - src/features/playback/DevicesTab.tsx
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/features/soundtracks/SoundtracksTab.tsx
    - scripts/cdp-tests/07-phase19-22-uat.mjs
    - test-results/cdp/steam-cdp-failure-05-tv-split-view.png
    - test-results/cdp/steam-cdp-failure-07-phase19-22-uat.png
  root_cause: "1) DockAudioSwitcher (py_modules/features/dock.py) mist on_tv_mode_changed, waardoor set_tv_mode_active (main.py:673) faalt met AttributeError voordat _spectrum_analyzer.set_tv_open() draait (oorzaak van zowel de live RPC_ERROR als spectrumLiveCheck.playingNonIdle=0 in 05-tv-split-view). 2) DevicesTab.tsx:133 engineStatus <span> mist whiteSpace: 'nowrap' (badgesNowrap=false). 3) SoundtracksTab.tsx en DevicesTab.tsx veroorzaken echte child scrollWidth > clientWidth in content-pane (overflowX: hidden zat alleen op content-pane-focusable en verkleint scrollWidth niet)."
  missing:
    - "Implementeer async def on_tv_mode_changed(self, active: bool) op DockAudioSwitcher in py_modules/features/dock.py en maak main.py set_tv_mode_active foutbestendig zodat _spectrum_analyzer.set_tv_open altijd wordt aangeroepen (en verwijder/verzoen stale set_tv_mode_active in py_modules/core/settings_rpc.py)."
    - "Voeg whiteSpace: 'nowrap' toe aan de engineStatus <span> in src/features/playback/DevicesTab.tsx en verfijn indien nodig badgeEls in scripts/cdp-tests/07-phase19-22-uat.mjs."
    - "Los echte child scrollWidth > clientWidth overflow op in SoundtracksTab.tsx, DevicesTab.tsx en content-pane/content-pane-focusable in DeckifyExpandedModal.tsx zodat pane.scrollWidth <= pane.clientWidth + 2 slaagt."
  debug_session: ".planning/debug/phase-37-cdp-and-rpc-gaps.md"
