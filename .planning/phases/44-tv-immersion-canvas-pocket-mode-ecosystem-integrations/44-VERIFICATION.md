---
phase: 44
verified: 2026-12-14T13:18:00Z
status: human_needed
score: 6/6
requirements:
  - ECO-01
  - ECO-02
  - ECO-03
  - ECO-04
  - ECO-05
  - ECO-06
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
**Verified:** 2026-12-14T13:18:00Z
**Status:** `human_needed`
**Score:** 6/6 requirements verified in codebase (on-device hardware/LAN checks pending)

## Goal Achievement — Requirement Coverage

| Requirement | Surface / Files Verified | Status | Evidence |
| --- | --- | --- | --- |
| **ECO-01** TV Corner Mini-HUD | `src/app/overlay/DeckifyOverlay.tsx`, `src/app/overlay/DeckifyOverlayWrapper.tsx`, `src/features/settings/AppearanceHudCategory.tsx`, `src/app/qam/QuickAccessMenu.tsx` | ✓ VERIFIED | `tv-corner` display mode, `alwaysVisible` toggle, TV-mode auto-derivation, QAM 1-click toggle, and Appearance/HUD settings card are all present and wired via `tvMiniHud.*` i18n keys. |
| **ECO-02** Opt-in Spotify Canvas | `py_modules/integrations/cdp/canvas.py`, `main.py`, `src/app/overlay/DeckifyOverlay.tsx`, `src/app/overlay/DeckifyOverlayWrapper.tsx`, `src/app/tv/TvSplitView.tsx`, `src/features/playback/NowPlayingTab.tsx` | ✓ VERIFIED | Strict `https://` allowlist (`.scdn.co`, `.spotifycdn.com`), `MAX_CANVAS_CACHE_ENTRIES = 64` LRU cache, default-OFF opt-in (`enabled=False`), Eco-Mode suppression (`animations_suspended` / `on_battery_active`), regex track URI check + `json.dumps` before CDP eval, and static fallback wired across all three UI surfaces. |
| **ECO-03** OLED Pocket Mode | `py_modules/features/pocket_mode.py`, `main.py`, `src/app/overlay/PocketModeOverlay.tsx`, `src/app/overlay/DeckifyOverlayWrapper.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/features/playback/NowPlayingTab.tsx`, `src/core/chords.ts` | ✓ VERIFIED | Atomic `0o600` pre-dim snapshot written before sysfs write, `os.path.realpath` containment guard against symlink escapes, `restore_if_stale()` called in `Plugin._main()` (line 398), `brightnessctl` fallback via `_build_deck_command` with `LD_LIBRARY_PATH` stripped, game/docked auto-activation block, `#000000` fullscreen overlay with 2000ms hold-to-unlock, QAM + NowPlayingTab buttons, and unbound `pocket_mode` chord registered. |
| **ECO-04** Wake-on-LAN | `py_modules/features/wol.py`, `main.py`, `src/features/playback/DevicesTab.tsx`, `src/features/settings/SystemStorageCategory.tsx` | ✓ VERIFIED | Pure-stdlib 102-byte UDP broadcast magic packet builder/sender, strict MAC/IPv4/host/port validation (rejecting mixed separators, leading dashes, empty labels), `MAX_WOL_HOSTS = 16`, TCP probe + `LD_LIBRARY_PATH`-stripped `ping -c 1 -W 1 -- <host>` fallback (`shell=False`), wired via `send_wol_packet` / `check_wol_host_status` into `DevicesTab` and `SystemStorageCategory`. |
| **ECO-05** Home Assistant Webhook / MQTT | `py_modules/features/ha_emitter.py`, `py_modules/features/backup.py`, `py_modules/core/logging.py`, `main.py`, `src/features/settings/SystemStorageCategory.tsx` | ✓ VERIFIED | Pure-stdlib HTTP POST Webhook + MQTT 3.1.1 QoS 0 framing (`CONNECT`/`PUBLISH`/`DISCONNECT`), `is_local_or_lan_host()` RFC1918/localhost/`.local`/link-local default guard (`allow_non_local=False`), `0o600` `ha_secrets.json`, dual redaction verified in `backup.py:45-47` (`ha_webhook_token`, `ha_mqtt_username`, `ha_mqtt_password`) and `logging.py:21,34`, wired to `SystemStorageCategory` with separate `saveHaSecrets`/`clearHaSecrets`/`getHaStatus`/`testHaEmit` RPCs. |
| **ECO-06** 1-Click Spotify Flatpak Installer | `py_modules/features/flatpak_installer.py`, `main.py`, `src/features/settings/PlaybackEngineCategory.tsx`, `src/features/onboarding/OnboardingWizardModal.tsx` | ✓ VERIFIED | UID 1000 `deck` isolation strictly via `_build_deck_command()`, zero `sudo` or `shell=True` usages in implementation, regex progress parser (`step`/`percent`/`speed`), single-flight cancelable async `FlatpakInstallerService` (`terminate` → wait → `kill`) with automatic post-install re-detection, wired in `PlaybackEngineCategory` and `OnboardingWizardModal`. |

## Automated Verification Results

### Pytest Verification Gates

| Command | Result |
| --- | --- |
| `python3 -m pytest tests/unit/test_cdp_canvas.py tests/unit/test_pocket_mode.py tests/unit/test_wol.py tests/unit/test_ha_emitter.py tests/unit/test_flatpak_installer.py -q` | **PASS** — `93 passed, 1 warning, 26 subtests passed` (3.99s) |
| `python3 -m pytest tests/contract/test_plugin_api.py tests/contract/test_chord_settings.py -q` | **PASS** — `48 passed, 1 warning` (3.73s) |
| Combined single invocation (all 7 files together) | **WARNING (test-isolation / import-order)** — `4 failed, 137 passed, 1 warning, 26 subtests passed` (10.29s). Failures in `test_plugin_api.py::test_poll_playback_emits_live_dj_x_interlude_metadata` (1) and `test_chord_settings.py` (3: `decky.emit` awaited 0 times) only occur when `test_wol.py`, `test_ha_emitter.py`, or `test_flatpak_installer.py` runs before those contract tests in the same pytest process. Both suites pass 100% standalone. |

### CDP Suite & Layout Invariants

- `scripts/cdp-tests/24-phase44-eco.mjs`: **EXISTS** (5,875 bytes, read-only).
- `scripts/steam-cdp-verify.mjs`: **REGISTERED** (4 occurrences of `24-phase44-eco`; `node scripts/build-cdp-bundle.mjs --list` outputs `- 24-phase44-eco`).
- `flow-children="row"` check across Phase 44 UI files: **PASS** (0 violations; only `24-phase44-eco.mjs` assertion strings matched).
- `sudo` / `shell=True` check in `py_modules/features/flatpak_installer.py`: **PASS** (0 code usages; docstring comment only).
- Pre-existing dirty files (`.planning/ROADMAP.md`, `.planning/STATE.md`, `.planning/state.json`, `settings.json`): **UNTOUCHED**.

## Warnings / Non-Blocking Findings

1. **Test-isolation ordering (WARNING):** Running `test_wol.py`, `test_ha_emitter.py`, or `test_flatpak_installer.py` in the same pytest invocation before `test_chord_settings.py` / `test_plugin_api.py` triggers 4 mock/emit assertion failures, whereas running the Phase 44 unit tests and contract tests separately passes (`93 passed` and `48 passed`). Recommend auditing `decky_shim` / `main.decky` import-time state in a follow-up cleanup.

## Human / On-Device Verification Required

All 6 requirements (`ECO-01`..`ECO-06`) are implemented and wired in the codebase. The following live hardware/LAN checks cannot be run offline:

1. **Live Steam Machine CDP Run:** Execute `scripts/steam-cdp-verify.mjs` (`24-phase44-eco`) against a live Gamescope/CEF session.
2. **Spotify Canvas (`ECO-02`):** Verify live Canvas lookup over CDP port `9229`, looping video playback, Eco-Mode suppression, and static album-art fallback.
3. **OLED Pocket Mode (`ECO-03`):** Verify physical backlight dimming/restoration, hold-to-unlock feel, volume/skip chord pass-through, and restart crash recovery on Steam Deck OLED hardware.
4. **Wake-on-LAN & Home Assistant (`ECO-04`, `ECO-05`):** Verify magic packet wake + reachability probe on a real LAN host, and HTTP Webhook / MQTT 3.1.1 QoS 0 delivery to a local Home Assistant / MQTT broker.
5. **1-Click Spotify Flatpak Install (`ECO-06`):** Verify live Flathub installation, progress bar updates, cancellation, and post-install re-detection on SteamOS.

---

_Verified: 2026-12-14T13:18:00Z_
_Verifier: gsd-verifier_
