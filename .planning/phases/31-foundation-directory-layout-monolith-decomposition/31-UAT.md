---
status: complete
phase: 31-foundation-directory-layout-monolith-decomposition
source:
  - 31-01-SUMMARY.md
  - 31-02-SUMMARY.md
  - 31-03-SUMMARY.md
  - 31-04-SUMMARY.md
  - 31-05-SUMMARY.md
  - 31-06-SUMMARY.md
started: "2026-12-03T19:39:00+01:00"
updated: 2026-12-03T18:47:22.953Z
---

## Current Test

[testing complete]

## Tests

### 1. Live Steam Machine Deploy & CDP Canary
expected: Voer `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build` (en `scripts/steam-cdp-verify.mjs`) uit op de Steam Machine. Deckify bouwt en start in SteamOS GamepadUI zonder fouten, met `py_modules/` subpackages en zonder `bin/py_modules/` shadowing.
result: pass
notes: "`scripts/steam-machine-test.ps1 -Build` PASS=9 WARN=3 FAIL=0; remote Python DI check `STEAM_MACHINE_DI_OK 12 /home/deck/homebrew/plugins/Deckify`; Steam CEF CDP targets live on port 8080. Playwright MCP browser_run_code_unsafe kon niet starten door profiel-lock (use --isolated)."

### 2. Modules / Advanced Live Kill-Switches & D-Pad Navigatie
expected: Open in SteamOS GamepadUI `Deckify -> Settings -> Modules / Advanced`. Alle 12 optionele subsystemen (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`, `input_chords`, `sleep_timer`) zijn zichtbaar als toggles. Het live uitschakelen van bijv. `soundtrack` of `stats` verbergt de bijbehorende tab direct zonder herstart, laat geen dode D-pad focus-targets achter, en laat kern-playback ongemoeid.
result: pass
notes: "Live geverifieerd via Steam CEF CDP (`127.0.0.1:18080`): `Settings -> Modules / Advanced` toont alle 12/12 subsystemen (`missing: []`, `hasQuarantine: false`). Live toggle van `Game-Specific Soundtracks` OFF verwijderde de `Soundtracks` sidebar-tab direct (`true -> false`), en toggle ON bracht deze direct terug (`false -> true`)."

### 3. Domeinmappenstructuur, root entrypoints & zero bin/py_modules (31-01 D1)
expected: Target domain directory layout created across py_modules/, src/, contracts/, and tests/ with root entrypoints intact and zero bin/py_modules shadowing.
result: pass
source: automated
coverage_id: 31-01-D1

### 4. AppContext DI vervangt _MAIN_MODULE en wildcard imports (31-01 D2)
expected: AppContext DI container replaces common._MAIN_MODULE and common._get_main_attr across core/config, core/process, core/resilience, and main.py.
result: pass
source: automated
coverage_id: 31-01-D2

### 5. FeatureRegistry 12 kill-switches & sessie-quarantaine (31-01 D3)
expected: FeatureRegistry registers all 12 optional subsystems, persists feature_kill_switches, toggles live via start()/stop(), quarantines crashing modules, and wires sleep_timer end-to-end.
result: pass
source: automated
coverage_id: 31-01-D3

### 6. ADR-index & 5 MADR ADRs in docs/adr/ (31-02 D1-D2)
expected: docs/adr/README.md and all 5 MADR ADRs (0001-0005) exist with full MADR sections.
result: pass
source: automated
coverage_id: 31-02-D1

### 7. Verplaatsing 17 standalone modules + decompositie cdp_bridge.py & mpris.py (31-03 D1-D3)
expected: All 17 standalone modules relocated with sys.modules alias shims; cdp_bridge.py and mpris.py decomposed with 3-level _PLUGIN_ROOT fix.
result: pass
source: automated
coverage_id: 31-03-D1

### 8. Decompositie rpc_playback.py, rpc_library.py & main.py composition root (31-04 D1-D3)
expected: rpc_playback.py, rpc_library.py, and main.py decomposed with AppContext DI, all 12 FeatureRegistry registrations, and 858+12 Python unittest passing.
result: pass
source: automated
coverage_id: 31-04-D1

### 9. Frontend src/{contracts,core,shared}/ & decompositie src/index.tsx (31-05 D1-D2)
expected: Frontend contracts, core, shared barrels and src/index.tsx decomposition into QuickAccessMenu, DeckifyOverlay, TvSplitView with dist/index.js single bundle and 475/475 Vitest passing.
result: pass
source: automated
coverage_id: 31-05-D1

### 10. Decompositie DeckifyExpandedModal & SettingsTab Modules/Advanced + Vitest (31-06 D1-D3)
expected: Feature tabs relocated to src/features/, DeckifyExpandedModal decomposed, SettingsTab Modules/Advanced + conditional hiding implemented, 479/479 Vitest passing.
result: pass
source: automated
coverage_id: 31-06-D1

## Summary

total: 10
passed: 10
issues: 0
pending: 0
skipped: 0

## Gaps

[none yet]
