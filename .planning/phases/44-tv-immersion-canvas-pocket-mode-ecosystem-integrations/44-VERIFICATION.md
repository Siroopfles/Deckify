---
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
verified: 2026-12-14T18:35:11Z
status: human_needed
score: 6/6 must-haves verified
covered_files:
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-01-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-01-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-02-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-02-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-03-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-03-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-04-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-04-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-05-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-05-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-06-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-06-SUMMARY.md"
  - "main.py"
  - "py_modules/core/config.py"
  - "py_modules/core/logging.py"
  - "py_modules/features/backup.py"
  - "py_modules/features/flatpak_installer.py"
  - "py_modules/features/ha_emitter.py"
  - "py_modules/features/pocket_mode.py"
  - "py_modules/features/wol.py"
  - "py_modules/integrations/cdp/canvas.py"
  - "scripts/cdp-tests/24-phase44-eco.mjs"
  - "src/app/overlay/DeckifyOverlay.tsx"
  - "src/app/overlay/DeckifyOverlayWrapper.tsx"
  - "src/app/overlay/PocketModeOverlay.tsx"
  - "src/core/chords.ts"
  - "src/features/onboarding/OnboardingWizardModal.tsx"
  - "src/features/playback/DevicesTab.tsx"
  - "src/features/settings/PlaybackEngineCategory.tsx"
  - "src/features/settings/SystemStorageCategory.tsx"
covered_digest: "v4:sha256:86a2ba344ef20ff4cc9969c7342512cfa91a0220dc11491c77d6b42298fc2c01"
requirements:
  - ECO-01
  - ECO-02
  - ECO-03
  - ECO-04
  - ECO-05
  - ECO-06
re_verification:
  previous_status: human_needed
  previous_score: 6/6
  gaps_closed: []
  gaps_remaining: []
  regressions: []
behavior_unverified: 0
overrides_applied: 0
advisory:
  - finding: "Pytest import-order / decky_shim state leakage when Phase 44 unit tests run before contract tests in a single invocation"
    category: other
    reason: "4 failures in test_plugin_api.py (1) and test_chord_settings.py (3) when run after test_wol/test_ha_emitter/test_flatpak_installer in one pytest process; both suites pass 100% standalone."
    evidence_status: "reproduced (4 failed, 137 passed in 2.59s combined vs 93 passed and 48 passed standalone)"
human_verification:
  - test: "Live Steam Machine read-only CDP verification (24-phase44-eco)"
    expected: "scripts/steam-cdp-verify.mjs runs 24-phase44-eco with zero page errors and zero flow-children='row' violations across QAM, Appearance/HUD, Playback/Engine, and System/Storage."
    why_human: "Requires a running Steam Machine Gamescope / CEF session."
  - test: "Live Spotify Canvas CDP hook (ECO-02)"
    expected: "When Canvas is opted in and Eco-Mode is off, NowPlayingTab / TvSplitView / optional DeckifyOverlay play the looping https:// Spotify Canvas video and fall back to static album art on error or Eco-Mode."
    why_human: "Requires live Spotify desktop client CDP port 9229 and real track metadata."
  - test: "Real OLED backlight dim/restore & crash recovery (ECO-03)"
    expected: "Entering Pocket Mode displays #000000 fullscreen overlay, dims physical backlight, keeps volume/skip chords active, restores brightness after 2000ms hold-to-unlock (Y, B+A, or pointer hold), and restores brightness on restart if snapshot is stale."
    why_human: "Requires physical Steam Deck OLED sysfs / brightnessctl hardware."
  - test: "Real LAN Wake-on-LAN & Home Assistant Webhook/MQTT (ECO-04, ECO-05)"
    expected: "Wake-on-LAN wakes a real LAN host and Check reports reachable; HA Webhook and MQTT 3.1.1 QoS 0 deliver test/lifecycle events to a local broker/endpoint with 0o600 credentials and zero secret leakage in logs."
    why_human: "Requires physical LAN target host and local Home Assistant / MQTT broker."
  - test: "Real 1-click Spotify Flatpak install (ECO-06)"
    expected: "Clicking Install in Playback & Engine or Onboarding Wizard installs com.spotify.Client in UID 1000 deck user space with live progress updates, working Cancel, and automatic re-detection on completion."
    why_human: "Executes real Flatpak download/install against Flathub on SteamOS."
---

# Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations — Verification Report

**Phase Goal:** Deliver `ECO-01`..`ECO-06` (TV Corner Mini-HUD, opt-in Spotify Canvas, OLED Pocket Mode, Wake-on-LAN, Home Assistant Webhook/MQTT emitter, and 1-click Spotify Flatpak installer) with pure-stdlib Python backend modules, full RPC/i18n/chord wiring, security invariants, and read-only CDP verification suite.
**Verified:** 2026-12-14T18:35:11Z
**Status:** `human_needed`
**Re-verification:** Yes — fresh independent codebase and test verification against current HEAD (`1baf25e`)
**Score:** 6/6 must-haves verified (0 present, behavior-unverified; 5 live hardware/LAN/CDP human checks pending)

## Goal Achievement

### Requirements Coverage & Observable Truths

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | **ECO-01** TV Corner Mini-HUD | ✓ VERIFIED | `src/app/overlay/DeckifyOverlay.tsx` (`displayMode?: "compact" \| "tv-corner"`, `alwaysVisible?: boolean`, `effectiveAutoHide = autoHide && !alwaysVisible`), `src/app/overlay/DeckifyOverlayWrapper.tsx` (derives `tv-corner` from `tv_mini_hud_mode` / `tv_layout_override === "tv"` / `tvConnected`, passes `alwaysVisible`). Verified by `DeckifyOverlay.test.tsx` (32 tests passed). |
| 2 | **ECO-02** Opt-in Spotify Canvas | ✓ VERIFIED | `py_modules/integrations/cdp/canvas.py` (184 lines): `CANVAS_ALLOWED_HOSTS`, `MAX_CANVAS_CACHE_ENTRIES = 64`, `validate_canvas_url()`, `is_eco_suppressing_canvas()`, `enabled: bool = False`, `json.dumps(track_uri)`, `evaluate_with_registry()`. Wired through `main.py:1287` (`get_track_canvas`) and `DeckifyOverlayWrapper.tsx:448-450` (gated on `canvas_enabled && canvas_overlay_enabled && !ecoActive`). Verified by `test_cdp_canvas.py` and `DeckifyOverlay.test.tsx` / `TvSplitView.test.tsx`. |
| 3 | **ECO-03** OLED Pocket Mode | ✓ VERIFIED | `py_modules/features/pocket_mode.py` (271 lines): `atomic_write_json(..., mode=0o600)` before dim, `os.path.realpath` containment guard, `_build_deck_command(["brightnessctl", "set", target])`, `restore_if_stale()` called in `main.py:399`. Unbound `pocket_mode` chord registered in both `py_modules/core/config.py:99,116` and `src/core/chords.ts:76,89`. `PocketModeOverlay.tsx` (226 lines) mounted in `DeckifyOverlayWrapper.tsx:519` listening to `deckify:pocket_mode_toggle`. Verified by `test_pocket_mode.py`, `PocketModeOverlay.test.tsx` (7 passed), and `chords.test.ts` (6 passed). |
| 4 | **ECO-04** Wake-on-LAN | ✓ VERIFIED | `py_modules/features/wol.py` (252 lines): `MAX_WOL_HOSTS = 16`, `SO_BROADCAST`, `_build_deck_command(["ping", "-c", "1", "-W", "1", "--", validated_host])`, zero `shell=True`. Wired through `main.py:1350,1365` (`send_wol_packet`, `check_wol_host_status`), `src/features/playback/DevicesTab.tsx` (`data-testid="wol-devices-section"`), and `src/features/settings/SystemStorageCategory.tsx` (`data-testid="settings-wol-card"`). Verified by `test_wol.py`, `DevicesTab.test.tsx` (11 passed), `SettingsTab.test.tsx` (78 passed). |
| 5 | **ECO-05** Home Assistant Webhook / MQTT | ✓ VERIFIED | `py_modules/features/ha_emitter.py` (421 lines): `is_local_or_lan_host()`, `allow_non_local=False` default, `build_mqtt_connect_packet` / `build_mqtt_publish_packet` / `build_mqtt_disconnect_packet`, `atomic_write_json(..., mode=0o600)`. Dual redaction in `py_modules/features/backup.py:46-48` and `py_modules/core/logging.py:21,34`. Wired through `main.py:1375,1398,1407,1426` (`save_ha_secrets`, `clear_ha_secrets`, `get_ha_status`, `test_ha_emit`) and `SystemStorageCategory.tsx` (`data-testid="settings-ha-card"`). Verified by `test_ha_emitter.py` and `SettingsTab.test.tsx`. |
| 6 | **ECO-06** 1-Click Spotify Flatpak Installer | ✓ VERIFIED | `py_modules/features/flatpak_installer.py` (418 lines): `_build_deck_command(["flatpak", "install", "--user", "-y", FLATHUB_REMOTE_NAME, SPOTIFY_FLATPAK_ID])`, `start_install()`, `cancel_install()`, zero `sudo` or `shell=True` in code (docstring comment only on L4-5). Wired through `main.py:1435,1444,1452`, `src/features/settings/PlaybackEngineCategory.tsx`, and `src/features/onboarding/OnboardingWizardModal.tsx`. Verified by `test_flatpak_installer.py`, `SettingsTab.test.tsx`, and `OnboardingWizardModal.test.tsx` (7 passed). |

### Required Artifacts

| Artifact | Expected | Status | Details |
| --- | --- | --- | --- |
| `py_modules/integrations/cdp/canvas.py` | Canvas CDP helper + allowlist + Eco-Mode gate | ✓ VERIFIED | Exists, 184 lines, wired via `main.py:1287` |
| `py_modules/features/pocket_mode.py` | Pocket Mode backlight + atomic 0o600 snapshot | ✓ VERIFIED | Exists, 271 lines, wired via `main.py:399,1309,1330,1342` |
| `py_modules/features/wol.py` | Pure-stdlib WoL + TCP/ping probe | ✓ VERIFIED | Exists, 252 lines, wired via `main.py:1350,1365` |
| `py_modules/features/ha_emitter.py` | Pure-stdlib HA Webhook & MQTT 3.1.1 QoS 0 | ✓ VERIFIED | Exists, 421 lines, wired via `main.py:1375,1398,1407,1426` |
| `py_modules/features/flatpak_installer.py` | UID 1000 Flatpak installer service | ✓ VERIFIED | Exists, 418 lines, wired via `main.py:1435,1444,1452` |
| `src/app/overlay/PocketModeOverlay.tsx` | Fullscreen `#000000` OLED overlay | ✓ VERIFIED | Exists, 226 lines, mounted in `DeckifyOverlayWrapper.tsx:519` |
| `scripts/cdp-tests/24-phase44-eco.mjs` | Read-only Phase 44 CDP suite | ✓ VERIFIED | Exists, 173 lines, registered in `scripts/build-cdp-bundle.mjs --list` |
| `scripts/steam-cdp-verify.mjs` | Bundled CDP runner | ✓ VERIFIED | Exists, 2957 lines, includes `24-phase44-eco` |

### Advisory (New Scope, Unevidenced)

| # | Finding | Category | Why Advisory |
| --- | --- | --- | --- |
| 1 | Pytest import-order leakage (`decky.emit` awaited 0 times) when Phase 44 unit tests run before `test_plugin_api.py` / `test_chord_settings.py` in one pytest process | other | Both suites pass 100% standalone (`93 passed` and `48 passed`); pre-existing warning carried forward from prior verification. |

## Automated Verification Results

| Command | Result | Status |
| --- | --- | --- |
| `py -m pytest tests/unit/test_cdp_canvas.py tests/unit/test_pocket_mode.py tests/unit/test_wol.py tests/unit/test_ha_emitter.py tests/unit/test_flatpak_installer.py -q` | `93 passed, 1 warning in 1.36s` | ✓ PASS |
| `py -m pytest tests/contract/test_plugin_api.py tests/contract/test_chord_settings.py -q` | `48 passed, 1 warning in 1.43s` | ✓ PASS |
| `pnpm exec vitest run src/app/overlay/DeckifyOverlay.test.tsx src/app/overlay/PocketModeOverlay.test.tsx src/app/tv/TvSplitView.test.tsx src/features/playback/DevicesTab.test.tsx src/features/settings/SettingsTab.test.tsx src/features/onboarding/OnboardingWizardModal.test.tsx src/core/chords.test.ts src/i18n/i18n.test.ts` | `Test Files 8 passed (8), Tests 155 passed (155) in 1.34s` | ✓ PASS |
| `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| `node scripts/build-cdp-bundle.mjs --list` | Includes `- 24-phase44-eco` | ✓ PASS |
| `flow-children="row"` scan (11 Phase 44 UI files) | `0 violations` | ✓ PASS |
| Combined pytest (all 7 Python test files in one process) | `4 failed, 137 passed, 1 warning in 2.59s` | ⚠️ WARNING (import-order isolation) |

## Human Verification Required

All 6 requirements (`ECO-01`..`ECO-06`) are verified in the codebase and covered by passing unit/contract tests. The following live on-device/LAN checks cannot be executed offline:

### 1. Live Steam Machine read-only CDP verification (`24-phase44-eco`)
**Test:** Execute `scripts/steam-cdp-verify.mjs` against a running Steam Machine Gamescope/CEF session.
**Expected:** `24-phase44-eco` passes with zero page errors and zero `flow-children="row"` violations across QAM, Appearance/HUD, Playback/Engine, and System/Storage.
**Why human:** Requires a live Steam Machine Gamescope / CEF session.

### 2. Live Spotify Canvas CDP hook (`ECO-02`)
**Test:** Opt in to Canvas with Eco-Mode off during active playback, then toggle Eco-Mode on.
**Expected:** `NowPlayingTab`, `TvSplitView`, and optional `DeckifyOverlay` play the looping `https://` Spotify Canvas video and fall back cleanly to static album art on error or Eco-Mode.
**Why human:** Requires live Spotify desktop client CDP port `9229` and real track metadata.

### 3. Real OLED backlight dim/restore & crash recovery (`ECO-03`)
**Test:** Enter Pocket Mode, test volume/skip chords, hold unlock for 2000ms, and test stale snapshot recovery on restart.
**Expected:** `#000000` fullscreen overlay appears, physical backlight dims, volume/skip chords remain active, brightness restores after 2000ms hold-to-unlock, and stale snapshot restores brightness on restart.
**Why human:** Requires physical Steam Deck OLED sysfs / `brightnessctl` hardware.

### 4. Real LAN Wake-on-LAN & Home Assistant Webhook/MQTT (`ECO-04`, `ECO-05`)
**Test:** Trigger Wake + Check against a real LAN host and Test Emit against a local HA webhook / MQTT broker.
**Expected:** Host wakes and reports reachable; HA Webhook and MQTT 3.1.1 QoS 0 deliver events with `0o600` credentials and zero secret leakage in logs.
**Why human:** Requires physical LAN target host and local Home Assistant / MQTT broker.

### 5. Real 1-click Spotify Flatpak install (`ECO-06`)
**Test:** Click Install in Playback & Engine or Onboarding Wizard on SteamOS where `com.spotify.Client` is absent.
**Expected:** Installs `com.spotify.Client` in UID 1000 `deck` user space with live progress updates, working Cancel, and automatic re-detection on completion.
**Why human:** Executes real Flatpak download/install against Flathub on SteamOS.

## Gaps Summary

No code gaps or blockers were found. All 6 requirements (`ECO-01`..`ECO-06`) pass codebase inspection, contract/codegen checks, and standalone Python/Vitest test suites. Overall status remains `human_needed` strictly due to the 5 live hardware/LAN/CDP checks listed above.

---

_Verified: 2026-12-14T18:35:11Z_
_Verifier: gsd-verifier_
