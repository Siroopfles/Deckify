---
phase: 31-foundation-directory-layout-monolith-decomposition
verified: 2026-12-03T18:35:00Z
status: human_needed
score: 4/4 must-haves verified (automated gates); 2 live SteamOS hardware UAT items pending
covered_files:
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-01-PLAN.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-01-SUMMARY.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-02-PLAN.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-02-SUMMARY.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-03-PLAN.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-03-SUMMARY.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-04-PLAN.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-04-SUMMARY.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-05-PLAN.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-05-SUMMARY.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-06-PLAN.md
  - .planning/phases/31-foundation-directory-layout-monolith-decomposition/31-06-SUMMARY.md
  - docs/adr/0001-base64-csp-image-proxy.md
  - docs/adr/0002-ld-library-path-stripping.md
  - docs/adr/0003-steamwebhelper-pipewire-isolation.md
  - docs/adr/0004-spotify-cdp-platform-registry-bridge.md
  - docs/adr/0005-decky-main-sandbox-name.md
  - main.py
  - py_modules/contracts/features.py
  - py_modules/core/app_context.py
  - py_modules/core/config.py
  - py_modules/core/feature_registry.py
  - py_modules/core/process.py
  - py_modules/core/settings_rpc.py
  - py_modules/core/subsystems.py
  - py_modules/features/sleep_timer.py
  - src/app/modal/DeckifyExpandedModal.tsx
  - src/app/qam/QuickAccessMenu.tsx
  - src/features/settings/SettingsTab.tsx
  - src/index.tsx
  - src/shared/hooks/useFeatureStatuses.ts
covered_digest: "v4:sha256:56a5b4e8ea2e1e273488ef7c8a5b894511a4e861560"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Deploy Deckify to the living-room Steam Machine and run the canonical CDP + SSH verification suite: `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build` and `scripts/steam-cdp-verify.mjs`."
    expected: "Plugin loads in SteamOS GamepadUI without import/shadowing errors (`plugin_loader` active, `bin/librespot` present on target, zero `bin/py_modules/` shadowing), all CDP UI checks pass, and screenshots/logs confirm zero visual or navigation regressions."
    why_human: "Requires physical/network access to the live SteamOS Steam Machine (`deck@<STEAM_MACHINE_IP>`) running GamepadUI and CEF CDP on port 9229."
  - test: "In SteamOS GamepadUI SettingsTab -> Modules / Advanced, toggle optional subsystems (e.g., `soundtrack`, `stats`, `romanize`, `spectrum`) off and on with the D-pad."
    expected: "Related tabs/widgets (`SoundtracksTab`, `StatsTab`, romanize pill, spectrum visualizer) hide immediately without leaving dead D-pad focus targets, core playback remains responsive, and toggling back on restores them live without reloading Decky."
    why_human: "Spatial D-pad focus flow (`flow-children=\"horizontal\"`) and live GamepadUI visual layout transitions must be confirmed in the Steam CEF renderer."
audit_acknowledged:
  milestone: v0.8.0-beta.6
  at: 2026-12-13
  status: human_needed
---

# Phase 31: Foundation, Directory Layout & Monolith Decomposition Verification Report

**Phase Goal:** Establish the extensible domain directory layout (`py_modules/{contracts,core,domains,integrations,features}/`, `src/{contracts,core,app,features,shared}/`), `AppContext` DI, `FeatureRegistry` kill-switches, and decompose all 7 monoliths with zero feature loss and initial ADRs.
**Verified:** 2026-12-03T18:35:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Deckify builds and runs inside SteamOS GamepadUI with all root entrypoints (`main.py`, `plugin.json`, `dist/index.js`, `bin/librespot`) intact and zero `bin/py_modules/` shadowing. | ✓ VERIFIED (build/entrypoints); Human UAT for live SteamOS runtime | `pnpm run build` succeeded (`created dist in 10.2s`); `main.py`, `plugin.json`, `dist/index.js` exist; `bin/py_modules` does not exist. Live SteamOS GamepadUI execution (`scripts/steam-machine-test.ps1 -Build`) routed to Human Verification. |
| 2 | Every capability from the 7 decomposed monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`) operates with 100% feature parity using `AppContext` DI instead of `common._MAIN_MODULE` or wildcard imports. | ✓ VERIFIED | `AppContext` implemented in `py_modules/core/app_context.py` and wired in `main.py` (`_init_app_context`). `git grep "_MAIN_MODULE"` across `*.py` returns 0 production hits (only test assertion in `tests/unit/test_app_context.py:68`). `git grep "from ... import *"` returns 0 hits. All 858 Python `unittest` tests and 479 Vitest tests pass. |
| 3 | Disabling any optional subsystem (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`, `input_chords`, `sleep_timer`) via `FeatureRegistry` runtime kill-switches cleanly isolates that feature without degrading core playback. | ✓ VERIFIED | All 12 `OPTIONAL_FEATURE_IDS` defined in `py_modules/contracts/features.py`, managed with `start()`/`stop()` + session quarantine in `py_modules/core/feature_registry.py`, registered in `py_modules/core/subsystems.py`, exposed via `get_feature_statuses`/`set_feature_enabled` in `main.py`, and wired in `src/features/settings/SettingsTab.tsx` (`Modules / Advanced`) + conditional hiding in `DeckifyExpandedModal.tsx`, `Sidebar.tsx`, `TvSplitView.tsx`, `QuickAccessMenu.tsx`, `DeckifyOverlay.tsx`, `LyricsTab.tsx`. |
| 4 | Architecture Decision Records in `docs/adr/` document all core platform invariants (Base64 CSP proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` isolation, CDP bridge, `__name__ == "_"`). | ✓ VERIFIED | All 5 MADR ADRs (`0001`–`0005`) plus `README.md` exist in `docs/adr/` with full MADR sections (`## Considered Options`, `## Decision Outcome`, `## Pros and Cons of the Options`). |

**Score:** 4/4 automated must-haves verified (live SteamOS hardware UAT pending)

### Required Artifacts

| Artifact | Expected | Status | Details |
|---|---|---|---|
| `py_modules/{contracts,core,domains,integrations,features}/` | Extensible backend domain layout (`D-01`) | ✓ VERIFIED | All 5 domain/layer directories populated (`domains/{audio,library,playback}`, `integrations/{cdp,images,mpris,spotify,steam}`, `features/*`, `core/*`, `contracts/*`) with transitional re-export shims at legacy `py_modules/*.py` paths (`D-05`). |
| `src/{contracts,core,app,features,shared}/` | Extensible frontend domain layout | ✓ VERIFIED | All 5 directories populated (`app/{modal,overlay,qam,tv}`, `features/{library,playback,settings,soundtracks,stats}`, `shared/{components,hooks,utils}`, `core/*`, `contracts/types.ts`) with legacy shims intact (`D-05`). |
| `tests/{unit,contract,integration,e2e}/` | Modular test pyramid directories (`D-06`) | ✓ VERIFIED | All 4 directories exist; new Phase 31 tests (`test_app_context.py`, `test_architecture_layout.py`, `test_feature_registry.py`, `test_mpris_worker_root.py`, `featureKillSwitches.test.tsx`) reside in `tests/unit/`. |
| `py_modules/core/app_context.py` | `AppContext` DI container (`D-03`) | ✓ VERIFIED | 49 lines; defines `AppContext`, `resolve_plugin_ctx`, `is_feature_enabled`. |
| `py_modules/core/feature_registry.py` & `py_modules/core/subsystems.py` | `FeatureRegistry` + 12 subsystem registrations (`D-07`, `D-08`, `D-09`) | ✓ VERIFIED | 251 lines and 115 lines respectively; live `set_enabled` persistence + `start()`/`stop()` + fail-open session quarantine + `feature_quarantined` event emission. |
| `src/features/settings/SettingsTab.tsx` | *Modules / Advanced* kill-switch UI (`D-07`) | ✓ VERIFIED | Renders `data-testid="modules-advanced-card"`, 12 `ToggleField` rows, `Quarantined (Session)` `#FF5555` badge, and empty state (`No Optional Modules Registered`). |
| `docs/adr/0001`–`0005` | Full MADR ADRs (`D-10`, `GOV-01`) | ✓ VERIFIED | `0001-base64-csp-image-proxy.md` (62 lines), `0002-ld-library-path-stripping.md` (56 lines), `0003-steamwebhelper-pipewire-isolation.md` (56 lines), `0004-spotify-cdp-platform-registry-bridge.md` (61 lines), `0005-decky-main-sandbox-name.md` (58 lines). |

### Key Link Verification

| From | To | Via | Status | Details |
|---|---|---|---|---|
| `main.py` (`Plugin._main`) | `py_modules/core/app_context.py` & `feature_registry.py` | `_init_app_context` + `register_all_subsystems` | ✓ WIRED | Verified in `main.py` lines 232–247, 288, 565–570. |
| `src/features/settings/SettingsTab.tsx` | `main.py` (`set_feature_enabled` / `get_feature_statuses`) | `callable` RPC + `useFeatureStatuses` | ✓ WIRED | `SettingsTab.tsx` calls `set_feature_enabled` and shares state via `useFeatureStatuses`. |
| `src/app/modal/DeckifyExpandedModal.tsx` & `Sidebar.tsx` | `useFeatureStatuses` | `isFeatureActive(featureStatuses, ...)` | ✓ WIRED | Conditionally omits `soundtracks`/`stats` tabs and auto-resets `mode` to `"now_playing"` when disabled. |
| `src/app/tv/TvSplitView.tsx`, `DeckifyOverlay.tsx`, `QuickAccessMenu.tsx`, `LyricsTab.tsx` | `useFeatureStatuses` | `isFeatureActive(...)` | ✓ WIRED | Conditionally hides `spectrum`, `romanize`, and `eco` UI elements when disabled. |

### Behavioral Spot-Checks

| Check | Command | Result | Status |
|---|---|---|---|
| Python unit & integration suite | `py -m unittest discover -s tests -p "test_*.py"` | `Ran 858 tests in 88.242s` — `OK` (exit 0) | ✓ PASS |
| Frontend Vitest suite | `pnpm test` | `37 passed (37)`, `479 passed (479)` (exit 0) | ✓ PASS |
| TypeScript typecheck | `pnpm run typecheck` (`tsc --noEmit`) | 0 errors (exit 0) | ✓ PASS |
| ESLint check | `pnpm run lint` (`eslint src/`) | 0 errors, 1128 pre-existing warnings (exit 0) | ✓ PASS |
| Rollup production bundle | `pnpm run build` (`rollup -c`) | `created dist in 10.2s` (exit 0) | ✓ PASS |
| No `_MAIN_MODULE` / `import *` / `flow-children="row"` | `git grep` checks | 0 production `_MAIN_MODULE`, 0 `import *`, 0 `flow-children="row"` | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|---|---|---|---|---|
| `ARCH-01` | 31-01, 31-03, 31-05 | Extensible domain layout, intact root entrypoints, no `bin/py_modules/` | ✓ SATISFIED (automated); live SteamOS run pending | All target directories exist; `main.py`, `plugin.json`, `dist/index.js` intact; `bin/py_modules` absent. |
| `ARCH-02` | 31-03, 31-04, 31-05, 31-06 | 7 monoliths decomposed with `AppContext` DI, zero `_MAIN_MODULE` / `import *`, 100% parity | ✓ SATISFIED | All 858 Python tests and 479 Vitest tests pass; zero `_MAIN_MODULE` or wildcard imports. |
| `ARCH-03` | 31-01, 31-04, 31-06 | 12 subsystems registered via `FeatureRegistry` with live kill-switches & quarantine | ✓ SATISFIED | All 12 `OPTIONAL_FEATURE_IDS` registered in `subsystems.py`, exposed via RPC, and wired in `SettingsTab.tsx` + UI surfaces. |
| `GOV-01` | 31-02 | MADR ADRs in `docs/adr/` documenting core platform invariants | ✓ SATISFIED | `0001`–`0005` MADR ADRs present and complete in `docs/adr/`. |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|---|---|---|---|---|
| `src/` (various legacy/decomposed files) | — | 1128 ESLint warnings (`no-explicit-any`, `max-lines-per-function`, `complexity`, `no-empty`) | ℹ️ Info | Pre-existing warnings (0 ESLint errors); `DeckifyExpandedModal.tsx` and `SettingsTab.tsx` complexity warnings are expected to be further reduced in Phase 35/37. |

### Human Verification Required

### 1. Live Steam Machine Deployment & CDP Canary

**Test:** Deploy Deckify to the living-room Steam Machine and run the canonical verification suite:
`powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build` and `scripts/steam-cdp-verify.mjs`.
**Expected:** `plugin_loader` loads Deckify cleanly with `bin/librespot` intact and zero `bin/py_modules/` shadowing; all CDP UI checks pass with zero console/rendering errors.
**Why human:** Requires live SteamOS GamepadUI hardware (`deck@<STEAM_MACHINE_IP>`) and Steam CEF CDP port `9229`, which was not run in this local verification session.

### 2. Modules / Advanced Live Kill-Switch & D-Pad Navigation Check

**Test:** In SteamOS GamepadUI, open Deckify `SettingsTab` -> `Modules / Advanced` and toggle optional modules (`soundtrack`, `stats`, `romanize`, `spectrum`) off and back on using the controller D-pad.
**Expected:** Disabled modules' tabs/widgets disappear immediately without dead D-pad focus targets, core playback continues uninterrupted, and re-enabling restores them live without a Decky reload.
**Why human:** Spatial D-pad navigation and live CEF rendering transitions require visual/controller inspection in GamepadUI.

---

_Verified: 2026-12-03T18:35:00Z_
_Verifier: the agent (gsd-verifier)_
