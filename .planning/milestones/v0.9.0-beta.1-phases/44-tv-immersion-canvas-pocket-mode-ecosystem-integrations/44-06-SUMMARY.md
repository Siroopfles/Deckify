---
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
plan: 06
subsystem: ui
tags: [wake-on-lan, home-assistant, mqtt, webhook, flatpak, onboarding, cdp, vitest]

requires:
  - phase: 44-04
    provides: Typed Phase 44 RPC clients (sendWolPacket, checkWolHostStatus, saveHaSecrets, clearHaSecrets, getHaStatus, testHaEmit, getSpotifyFlatpakStatus, startSpotifyFlatpakInstall, cancelSpotifyFlatpakInstall) and 9-locale i18n keys
provides:
  - Wake-on-LAN host section in DevicesTab with Wake and reachability Check buttons
  - Wake-on-LAN host manager card and Home Assistant Webhook/MQTT settings card in SystemStorageCategory
  - 1-click Spotify Flatpak installer card in PlaybackEngineCategory with live progress bar and Cancel/Re-check
  - Conditional inline 1-click Spotify Flatpak installer in OnboardingWizardModal Step 3
  - Read-only Phase 44 CDP verification module scripts/cdp-tests/24-phase44-eco.mjs bundled into scripts/steam-cdp-verify.mjs
affects: [phase-44-verification, live-steam-machine-cdp]

actuals:
  tokens: 19852
  tasks: 3
  commits: 3
  plan_head_before: 5594203ef1db5217ff731c38a40eb0c7d49b084d
  plan_head_after: 687cf12e89f49f8ccf1239f892d85f5a7da560f7

tech-stack:
  added: []
  patterns:
    - Separate secret RPC persistence (saveHaSecrets/clearHaSecrets) with type="password" inputs never written to settings.json
    - Event-driven Flatpak install progress via @decky/api addEventListener/removeEventListener on flatpak_install_progress
    - Stable hook placement in DevicesTab (useWolHosts called before conditional DeviceRow/InteractiveRow children)

key-files:
  created:
    - scripts/cdp-tests/24-phase44-eco.mjs
  modified:
    - src/features/playback/DevicesTab.tsx
    - src/features/settings/SystemStorageCategory.tsx
    - src/features/settings/PlaybackEngineCategory.tsx
    - src/features/onboarding/OnboardingWizardModal.tsx
    - src/features/playback/DevicesTab.test.tsx
    - src/features/settings/SettingsTab.test.tsx
    - src/features/onboarding/OnboardingWizardModal.test.tsx
    - scripts/steam-cdp-verify.mjs

key-decisions:
  - "Hoisted useWolHosts state/effect into DevicesTab rather than inside WolDevicesSection so hook slots remain deterministic before conditional DeviceRow/InteractiveRow children"
  - "Used native <input type='password'> for HA webhook token and MQTT password fields to satisfy T-44-14 strictly in DOM and never prefill secret values"
  - "Kept scripts/cdp-tests/24-phase44-eco.mjs strictly read-only (no Install, Wake, Save/Clear Credentials, or Test Emit clicks)"

patterns-established:
  - "Read-only CDP verification suite checking QAM, Appearance/HUD, Playback/Engine, and System/Storage testids plus zero flow-children='row' and zero new pageerror exceptions"

requirements-completed:
  - ECO-04
  - ECO-05
  - ECO-06

coverage:
  - id: D1
    description: "DevicesTab surfaces Wake-on-LAN host rows with Wake and Check controls using flow-children='horizontal'"
    requirement: ECO-04
    verification:
      - kind: unit
        ref: "src/features/playback/DevicesTab.test.tsx"
        status: pass
    human_judgment: false
  - id: D2
    description: "SystemStorageCategory exposes Wake-on-LAN host manager and Home Assistant Webhook/MQTT settings card (default OFF, local-only hint, separate saveHaSecrets/clearHaSecrets)"
    requirement: ECO-05
    verification:
      - kind: unit
        ref: "src/features/settings/SettingsTab.test.tsx"
        status: pass
    human_judgment: false
  - id: D3
    description: "PlaybackEngineCategory and OnboardingWizardModal expose 1-click Spotify Flatpak installer when com.spotify.Client is absent, with live progress bar and Cancel button"
    requirement: ECO-06
    verification:
      - kind: unit
        ref: "src/features/onboarding/OnboardingWizardModal.test.tsx"
        status: pass
      - kind: unit
        ref: "src/features/settings/SettingsTab.test.tsx"
        status: pass
    human_judgment: false
  - id: D4
    description: "Read-only CDP verification module scripts/cdp-tests/24-phase44-eco.mjs bundles cleanly into scripts/steam-cdp-verify.mjs"
    verification:
      - kind: automated_ui
        ref: "pnpm run cdp:bundle && node scripts/build-cdp-bundle.mjs --list | grep -q 24-phase44-eco"
        status: pass
    human_judgment: false

duration: 16min
completed: 2026-12-14
status: complete
---

# Phase 44 Plan 06: Ecosystem UI Surfaces & Read-Only CDP Suite Summary

**Wake-on-LAN controls in DevicesTab/Settings, Home Assistant Webhook/MQTT configuration with isolated secret RPCs, 1-click Spotify Flatpak installer in Settings and Onboarding Wizard, and bundled read-only CDP verification suite (`24-phase44-eco`)**

## Performance

- **Duration:** ~16 min
- **Started:** 2026-12-14T12:55:45Z
- **Completed:** 2026-12-14T13:11:30Z
- **Tasks:** 3
- **Files modified:** 9 (1 created, 8 modified)

## Accomplishments
- Added Wake-on-LAN host section (`data-testid="wol-devices-section"`) to `DevicesTab` with Wake (`sendWolPacket`), reachability Check (`checkWolHostStatus`), online/offline badge, empty state, and `flow-children="horizontal"` button groups.
- Added `WolSettingsCard` (`data-testid="settings-wol-card"`) and `HaEmitterSettingsCard` (`data-testid="settings-ha-card"`) to `SystemStorageCategory`, keeping HA opt-in default OFF, local-only hint, masked `type="password"` inputs, separate `saveHaSecrets`/`clearHaSecrets` calls, presence-only status from `getHaStatus()`, and `testHaEmit()` inline feedback.
- Added `FlatpakInstallerCard` (`data-testid="settings-flatpak-installer-card"`) to `PlaybackEngineCategory` and conditional inline installer block (`data-testid="onboarding-flatpak-installer"`) to `OnboardingWizardModal` Step 3, both subscribing to `flatpak_install_progress` events with live `step`/`percent%`/`speed` progress bar, Cancel button, and automatic re-check on completion.
- Created strictly read-only `scripts/cdp-tests/24-phase44-eco.mjs` and rebuilt `scripts/steam-cdp-verify.mjs` (17/17 suites).

## Task Commits

Each task was committed atomically:

1. **Task 1: Add Wake-on-LAN controls to DevicesTab & HA/WoL cards to SystemStorageCategory (ECO-04, ECO-05)** - `84390b9` (feat)
2. **Task 2: Add 1-click Spotify Flatpak installer to PlaybackEngineCategory & OnboardingWizardModal (ECO-06)** - `74a47db` (feat)
3. **Task 3: Create read-only Phase 44 CDP verification module and rebuild bundle (D-17)** - `687cf12` (test)

## Files Created/Modified
- `src/features/playback/DevicesTab.tsx` - Added `useWolHosts` hook and `WolDevicesSection` (`wol-devices-section`)
- `src/features/settings/SystemStorageCategory.tsx` - Added `WolSettingsCard` (`settings-wol-card`) and `HaEmitterSettingsCard` (`settings-ha-card`)
- `src/features/settings/PlaybackEngineCategory.tsx` - Added `FlatpakInstallerCard` (`settings-flatpak-installer-card`)
- `src/features/onboarding/OnboardingWizardModal.tsx` - Added conditional inline Flatpak installer on Step 3 (`onboarding-flatpak-installer`)
- `src/features/playback/DevicesTab.test.tsx` - Added WoL empty state, host row, horizontal flow, and Wake/Check RPC tests (11/11 passed)
- `src/features/settings/SettingsTab.test.tsx` - Added WoL host manager and HA emitter card tests + Flatpak RPC mocks (74/74 passed)
- `src/features/onboarding/OnboardingWizardModal.test.tsx` - Added Flatpak missing/installed visibility, progress event rendering, and cancel tests (7/7 passed)
- `scripts/cdp-tests/24-phase44-eco.mjs` - New read-only Phase 44 CDP suite
- `scripts/steam-cdp-verify.mjs` - Rebuilt canonical CDP bundle (17/17 suites)

## Decisions Made
- Hoisted `useWolHosts` into `DevicesTab` top level so React hook order remains deterministic regardless of conditional `DeviceRow`/`InteractiveRow` children.
- Used native `<input type="password">` inputs for HA webhook token and MQTT password fields so T-44-14 is satisfied literally in the DOM and values are never prefilled or passed to `setSetting`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed hook-slot shift in `DevicesTab` when conditional `DeviceRow` children mount**
- **Found during:** Task 1 (`DevicesTab.test.tsx`)
- **Issue:** Keeping `useState` inside `WolDevicesSection` caused hook-slot shifts in the lightweight VNode test harness when `DeviceRow`/`InteractiveRow` mounted after `isLoading` turned false.
- **Fix:** Extracted `useWolHosts` hook and called it unconditionally at the top level of `DevicesTab`, making `WolDevicesSection` purely presentational.
- **Files modified:** `src/features/playback/DevicesTab.tsx`
- **Verification:** `pnpm exec vitest run src/features/playback/DevicesTab.test.tsx` (11/11 passed)
- **Committed in:** `84390b9`

**2. [Rule 1 - Bug] Reworded test title & added type casts in `SettingsTab.test.tsx` for gitleaks and strict TS**
- **Found during:** Task 1 pre-commit hook
- **Issue:** Test title containing `"password inputs, saveHaSecrets/..."` triggered gitleaks `generic-api-key` false positive, and `WolSettingsCard(...)`/`HaEmitterSettingsCard(...)` return values needed `as any` casts for `tree.props` in strict `tsc --noEmit`.
- **Fix:** Reworded test description and added `as any` casts on the two test calls.
- **Files modified:** `src/features/settings/SettingsTab.test.tsx`
- **Verification:** gitleaks (0 leaks), eslint, `tsc --noEmit`, full Vitest suite (62/62 files, 658/658 tests), and `rollup -c` all passed.
- **Committed in:** `84390b9`

---

**Total deviations:** 2 auto-fixed (2 Rule 1 bugs)
**Impact on plan:** Minimal and strictly scoped to test/commit hygiene and hook stability. No scope creep.

## Issues Encountered
- None beyond the two minor pre-commit fixes documented above.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- All Phase 44 plans (`44-01` through `44-06`) are complete and committed on `gsd/phase-44-tv-immersion-canvas-pocket-mode-ecosystem-integrations`.
- Ready for Phase 44 verification / live Steam Machine read-only CDP run using `scripts/steam-cdp-verify.mjs` (`24-phase44-eco`).

## Self-Check: PASSED
- Created/modified files verified on disk and committed (`84390b9`, `74a47db`, `687cf12`).
- Unrelated modified files (`.planning/ROADMAP.md`, `.planning/STATE.md`, `.planning/state.json`, `settings.json`) left untouched.

---
*Phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations*
*Completed: 2026-12-14*
