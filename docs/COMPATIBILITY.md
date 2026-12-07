# Deckify Compatibility Matrix & Mitigations

This document defines the supported operating environments, Decky Loader targets, hardware form factors, Steam CEF CDP selector contracts, and mitigations for upstream Steam Client or Decky Loader updates (`COMPAT-01`).

## 1. SteamOS Matrix

| SteamOS Version | Python Runtime | Audio Stack | Environment Notes | Status |
|---|---|---|---|---|
| **SteamOS 3.5** | Python 3.11+ (pure-stdlib) | PipeWire / `pactl` compatibility | Strips `LD_LIBRARY_PATH` when spawning `librespot` / `spotifyd` to avoid Steam runtime library conflicts | Supported |
| **SteamOS 3.6** | Python 3.11+ (pure-stdlib) | PipeWire / `pactl` sink switching | Supports `DockAudioSwitcher` HDMI/USB sink detection and auto-pause on sink disconnect | Supported |
| **SteamOS 3.7+** | Python 3.11+ (pure-stdlib) | PipeWire native | Verified against updated CEF/GamepadUI targets and systemd `plugin_loader` lifecycle | Supported |

## 2. Decky Loader Matrix

| Decky Loader Channel | Version | Frontend Loader | Decky SDK Targets | Status |
|---|---|---|---|---|
| **Stable** | `v3.3.x` | Legacy / CommonJS + ESM bridge | `@decky/api` `v1.1.x`, `@decky/ui` `v4.11.x` | Supported |
| **Prerelease / Beta** | `v4.0.0-pre*` | ESModule (`dist/index.js`) | `@decky/api` `v1.1.x`, `@decky/ui` `v4.11.x` | Supported |

- **Bundling:** Rollup (`@decky/rollup`) outputs a single ESModule bundle `dist/index.js` targeting React 19.x globals provided by Decky Loader.
- **Backend Isolation:** Python backend (`main.py`, `py_modules/*.py`) uses Python standard library only (`urllib.request`, `asyncio`, `sqlite3`, `json`), avoiding third-party wheel breakage across SteamOS updates.

## 3. Hardware Form Factors

| Form Factor | Display & Layout | Power & Audio Behavior | Primary UI Surfaces |
|---|---|---|---|
| **Steam Deck Handheld (LCD / OLED)** | `1280x800`, QAM + Full-Screen Modal | Battery / suspend / eco-sleep state handling, built-in speaker & 3.5mm/Bluetooth sink | Quick Access Menu, Mini-Overlay HUD, Full-Screen Modal |
| **Steam Machine / Docked TV** | `1080p` / `4K` TV Split-View Modal | `DockAudioSwitcher`, HDMI/USB sink auto-pause on undock/disconnect, manual TV layout override | QAM TV Layout Override, Split-View Modal (`modal-tv-toggle-btn`) |

## 4. Steam Client Stable vs. Beta CDP Selectors

Steam Client updates (especially Beta channel CEF updates) can change window target suffixes or DOM wrapper classes. Deckify's CDP verification suite (`scripts/cdp-tests/18-compat-selectors.mjs`, bundled into `scripts/steam-cdp-verify.mjs` via `pnpm run cdp:bundle`) validates target and selector resilience:

| Target / Surface | Primary Selector / Title | Fallback / Resilience Strategy | Automated Check |
|---|---|---|---|
| **Quick Access Menu (QAM)** | `QuickAccess_uid2` | Regex match `/^QuickAccess(_uid\d+)?$/i` across CDP pages | `18-compat-selectors.mjs` |
| **Big Picture Mode** | `Steam Big Picture Mode` | Case-insensitive substring `/Steam Big Picture Mode/i` | `18-compat-selectors.mjs` |
| **Shared Context** | `SharedJSContext` | Optional page-error listener attachment when present | `18-compat-selectors.mjs` |
| **QAM Interactive Controls** | `[data-testid="qam-deckify-root"]`, `[data-testid^="qam-"]` | React `__reactProps$` / `__reactFiber$` handler fallback + text match | `18-compat-selectors.mjs` |
| **Spatial Navigation Guard** | Zero `flow-children="row"` in QAM nodes | Avoids GamepadUI focus traps inside QAM (`flow-children` stays column/default) | `18-compat-selectors.mjs` |
| **Steam CEF CSP Guard** | `data:image/` Base64 URIs only | `py_modules/images.py` proxies artwork; zero `http://`/`https://` `<img>` `src` | `18-compat-selectors.mjs` |

## 5. Steam Update & Decky Breakage Mitigations

When a Steam Client update breaks Decky Loader or shifts GamepadUI internals:

1. **ESModule Bundle Isolation:** `dist/index.js` uses stable `@decky/api` and `@decky/ui` exports without private Steam internal webpack chunks.
2. **Error Boundary Containment (`DeckifyErrorBoundary`):** Frontend render exceptions in QAM, Overlay, or Expanded Modal are caught locally with a recovery action instead of crashing the Decky React tree.
3. **Runtime Kill-Switches (`FeatureRegistry`):** Non-essential experimental subsystems can be disabled via `settings.json` feature flags without requiring a plugin rebuild.
4. **`plugin_loader` Healthcheck & Diagnostics:** On SteamOS, verify `systemctl status plugin_loader` (or `systemctl --user status plugin_loader` depending on Decky unit configuration) and inspect `/home/deck/homebrew/logs/Deckify/` plus `journalctl -u plugin_loader -n 150`.
5. **Pre-Release Live Canary:** Run `scripts/steam-machine-test.sh` (or `scripts/steam-machine-test.ps1`) before any release tag to verify live SteamOS deployment, CDP target discovery, `18-compat-selectors.mjs`, and zero console/page errors with automatic `settings.json` snapshot/restore.
