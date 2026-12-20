# Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations - Research

**Researched:** 2026-12-14
**Domain:** SteamOS GamepadUI / Decky Loader plugin (React 19 + TypeScript 5.9 + pure-stdlib Python 3.11+) — Overlay HUD, Spotify Canvas via CDP, OLED Pocket Mode & backlight restore, Wake-on-LAN UDP, local HTTP Webhook / MQTT 3.1.1 publisher, and UID 1000 `deck` Flatpak installer.
**Confidence:** HIGH (all in-repo integration points, contracts, and invariants verified directly via file reads; MQTT 3.1.1 wire format and Spotify Canvas CDP runtime object names flagged `[ASSUMED]` where not verifiable offline without a live Steam Machine).

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Extend the existing `src/app/overlay/DeckifyOverlay.tsx` with a compact `tv-corner` display mode (larger 10-foot typography, optional always-visible toggle, and 1-click switch) instead of creating a second separate overlay component.
- **D-02:** Auto-enable TV Corner Mini-HUD when docked/TV mode is active (overridable via setting), with manual toggle exposed in both `QuickAccessMenu` and Settings.
- **D-03:** Spotify Canvas defaults to **OFF (opt-in)** in Settings. When enabled, render Canvas in `NowPlayingTab` and `TvSplitView`, and support optional display inside `DeckifyOverlay` HUD via an explicit opt-in sub-toggle (so users can balance visual immersion against GPU/battery overhead). — **Reversibility:** costly — extends `DeckifyOverlay` props/rendering and CDP artwork pipeline across three surfaces.
- **D-04:** Fetch Canvas video URLs via CDP (`9229`) using a local proxy/cache or safe stream URL, and automatically fall back to static album art on CSP/network errors or whenever handheld Eco-Mode is active.
- **D-05:** Implement Pocket Mode as an **OLED-friendly pure-black fullscreen overlay** combined with **system backlight dimming**, persisting a restore snapshot so brightness is always restored cleanly on exit (including after crash/restart). — **Reversibility:** costly — touches system backlight read/write + crash-recovery snapshot lifecycle.
- **D-06:** Provide three entry points: a button in `QuickAccessMenu`, a button in `NowPlayingTab`, and an unbound-by-default controller chord in `src/core/chords.ts`.
- **D-07:** Lock accidental inputs using a transparent fullscreen input-catch overlay with **hold-to-unlock** (e.g. hold `Y` or `B+A` for 2s), while keeping volume and skip chords active.
- **D-08:** Make Pocket Mode available on all hardware (recommended on handheld/battery), and **never auto-activate** when a game is running or docked.
- **D-09:** Build a **pure-stdlib UDP magic packet sender** for user-configured hosts (name, MAC address, broadcast IP/port) with a lightweight status/ping check and Wake controls in `DevicesTab` and Settings.
- **D-10:** Implement a **pure-stdlib dual emitter** supporting both **HTTP POST Webhook (JSON)** and a **minimal MQTT 3.1.1 TCP publisher** with zero external PyPI dependencies (no `paho-mqtt`). — **Reversibility:** costly — adds a new SettingsV2 integration schema and persistent outbound event dispatcher.
- **D-11:** Emit debounced events for: `play`/`pause`/`stop`, `track_change` (title, artist, album, duration), `volume_change`, and `game_start`/`game_stop`, with optional privacy redaction.
- **D-12:** Default state is **OFF (opt-in)**, restricted to local/LAN targets (localhost / RFC1918) by default. Optional bearer token and MQTT credentials are stored `0o600` and strictly excluded from logs and Diagnostics Zip.
- **D-13:** Install as UID 1000 user `deck` via **`flatpak install --user -y flathub com.spotify.Client`** (never `sudo`/root, always stripping `LD_LIBRARY_PATH`). — **Reversibility:** costly — executes external package installation subprocess in user space with cancel/cleanup lifecycle.
- **D-14:** Parse `flatpak` stdout/stderr live into a structured progress bar (status step, download percentage, speed) with a **Cancel** button and automatic re-check after completion.
- **D-15:** Surface the 1-click installer in **`Settings > Playback & Engine`** (alongside engine/Spotify client setup) and in the **First-Run Onboarding Wizard** whenever `com.spotify.Client` is not detected.
- **D-16:** Add all new Phase 44 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()` and use `flow-children="horizontal"` for all horizontal button/pill groups.
- **D-17:** Add a modular CDP verification script under `scripts/cdp-tests/` covering Phase 44 UI states safely (TV Mini-HUD toggle, Canvas toggle, Pocket Mode overlay/unlock, WoL/Webhook settings cards, Flatpak installer UI state without triggering an unintended reinstall).

### Claude's Discretion
- Exact CSS layout, corner padding, and font sizes for the `tv-corner` mode in `DeckifyOverlay.tsx`.
- Exact hold-to-unlock chord/button default duration (`2000ms`), backlight target floor, and sysfs/brightnessctl fallback order for Pocket Mode.
- Exact MQTT 3.1.1 packet framing/QoS 0 reconnect backoff and Home Assistant payload field naming.
- Exact `flatpak` stdout/stderr regex parsing for download progress percentage and Flathub remote check handling.
- Exact placement of Wake-on-LAN and Webhook/MQTT cards within the existing `SettingsTab` categories.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| ECO-01 | TV Corner Mini-HUD mode for docked/10-foot viewing. | Extend `DeckifyOverlay.tsx` & `DeckifyOverlayWrapper.tsx` with `displayMode: "compact" \| "tv-corner"`, larger typography, optional always-visible override, auto-enable when docked/TV mode active, toggles in `QuickAccessMenu.tsx` and `AppearanceHudCategory.tsx`. |
| ECO-02 | Spotify Canvas looping video artwork via CDP (`9229`) with an explicit toggle in `SettingsTab`. | Add CDP lookup helper in `py_modules/integrations/cdp/`, safe URL validation + optional local cache/proxy, SettingsV2 opt-in flags (`canvas_enabled=False`, `canvas_overlay_enabled=False`), automatic static artwork fallback on error or `PowerGovernor._animations_suspended` / Eco-Mode. |
| ECO-03 | Pocket Mode (screen off / audio-only with input lock except volume/skip chords). | Pure-stdlib backlight reader/writer + crash-resilient snapshot file in `py_modules/features/pocket_mode.py`, restore-on-startup hook in `main.py`, fullscreen pure-black overlay with 2000ms hold-to-unlock while allowing volume/skip chords, entry points in `QuickAccessMenu.tsx`, `NowPlayingTab.tsx`, and unbound `pocket_mode` chord in `src/core/chords.ts`. |
| ECO-04 | Wake-on-LAN / Steam Machine Companion control helper. | Pure-stdlib UDP magic packet sender (`socket.SOCK_DGRAM` + `SO_BROADCAST`) and lightweight TCP/ping reachability check in `py_modules/features/wol.py`, Wake controls in `DevicesTab.tsx` and Settings. |
| ECO-05 | Local Webhook / MQTT event emitter for Home Assistant integrations (configurable in `SettingsTab`). | Pure-stdlib HTTP POST JSON webhook (`urllib.request`) + minimal MQTT 3.1.1 QoS 0 TCP publisher (`socket` + `struct`) in `py_modules/features/ha_emitter.py`, RFC1918/localhost validation, debounced event dispatcher, `0o600` secret file, `REDACTED_SETTING_KEYS` & `_SECRET_PATTERNS` updates. |
| ECO-06 | 1-click Spotify Flatpak (`com.spotify.Client`) in-app installer with progress feedback. | Async UID 1000 `deck` subprocess runner using `_build_deck_command()` (`LD_LIBRARY_PATH` stripped) in `py_modules/features/flatpak_installer.py`, live stdout/stderr regex progress parser, cancel/terminate support, automatic re-check, UI in `PlaybackEngineCategory.tsx` and `OnboardingWizardModal.tsx`. |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Zero external PyPI packages (pure-stdlib Python 3.11+)** — no `paho-mqtt`, `wakeonlan`, `requests`, or third-party HTTP/MQTT libraries. `[VERIFIED: GEMINI.md:130, 189]`
- **UID 1000 `deck` user split** — external user-space tools (`flatpak`, `brightnessctl` if used) must run via `_build_deck_command()` / `runuser -u deck -- env ...`, never root/sudo for `--user` Flatpak installs. `[VERIFIED: GEMINI.md:15; py_modules/core/process.py:65-85]`
- **`LD_LIBRARY_PATH` stripping** — mandatory before launching any subprocess via `spawn_deck_subprocess_env()` / `_build_deck_command()`. `[VERIFIED: GEMINI.md:225; py_modules/core/decky_shim.py:30-32; py_modules/core/process.py:49-53]`
- **Steam CEF Content Security Policy (CSP)** — external `https://i.scdn.co/` images are blocked; static artwork uses Base64 Data URIs via backend proxy. Any Canvas video URL that fails CSP/network must fall back cleanly to static artwork. `[VERIFIED: GEMINI.md:13, 173, 223]`
- **`flow-children="horizontal"`** — mandatory for every horizontal pill/button group (never `"row"`). `[VERIFIED: GEMINI.md:14, 174, 224]`
- **Decky Loader sandbox (`__name__ == "_"`)** — use `sys.modules.get(__name__)` with fallback, never `sys.modules[__name__]`. `[VERIFIED: GEMINI.md:227]`
- **PipeWire UI stream isolation** — never manipulate `steamwebhelper` / `"Chromium"` sink-inputs. `[VERIFIED: GEMINI.md:228]`
- **9-locale i18n parity** — all new UI strings must be defined in `en.ts` and mirrored in `nl.ts`, `de.ts`, `fr.ts`, `es.ts`, `ja.ts`, `zh-CN.ts`, `ko.ts`, `pt-BR.ts`. `[VERIFIED: ls src/i18n/locales/]`
- **No relaxed CI gates** — keep `ruff`, `mypy strict` (`py_modules.contracts.*`, `py_modules.core.*`), `vitest` + `pytest` 95% coverage, and Bandit checks green. `[VERIFIED: pyproject.toml:1-65; REQUIREMENTS.md:63]`
- **Modular CDP verification** — add `scripts/cdp-tests/24-phase44-eco.mjs` (read-only/safe states) and bundle with `node scripts/build-cdp-bundle.mjs`. `[VERIFIED: GEMINI.md:283; scripts/cdp-tests/23-phase43-voice-search.mjs:1-147]`

## Summary

Phase 44 adds six cohesive ecosystem and living-room/handheld features (`ECO-01`..`ECO-06`) that build directly on Deckify's existing Phase 31–43 architecture. No new runtime npm or PyPI dependencies are needed: every backend capability uses pure Python standard library (`socket`, `struct`, `urllib.request`, `ipaddress`, `asyncio.create_subprocess_exec` / `subprocess`, `re`, `os`) and every UI capability reuses `@decky/ui`, `react-icons`, `DeckifyImage`, `DeckifyPillButton`, `DeckifyErrorBoundary`, `useTranslation()`, and `rpcClient.*`.

Key architectural findings from reading the actual repository:
1. `DeckifyOverlay.tsx` already supports corner `position`, `autoHide`, `showProgress`, synced lyrics, `pointerEvents: "none"`, and `DeckifyErrorBoundary mode="silent"`. Extending it with a `displayMode?: "compact" | "tv-corner"` and an optional `canvasUrl` slot requires minimal, well-scoped edits inside `DeckifyOverlay.tsx` and `DeckifyOverlayWrapper.tsx`.
2. `py_modules/core/config.py:90-115` and `py_modules/contracts/library.py:128-140` still list only the original **8** chord actions (missing `voice_search` from Phase 43). When adding `pocket_mode` (`ECO-03`), the planner must update **both** backend (`config.py`, `contracts/library.py`) and frontend (`src/contracts/types.ts`, `src/core/chords.ts`, `src/core/pluginRuntime.tsx`) so saved chord bindings persist cleanly.
3. Secret redaction is centralized in **two** places: `py_modules/features/backup.py:36-45` (`REDACTED_SETTING_KEYS`, reused by `py_modules/core/privacy.py:24` for Diagnostics Zip) and `py_modules/core/logging.py:17-39` (`_SECRET_PATTERNS` for `RedactingFilter`). Any new Home Assistant bearer token / MQTT credentials (`ECO-05`) must be stored in a separate `0o600` JSON file (parallel to `tokens.json`) AND added to both redaction guards.
4. `py_modules/core/process.py:65-85` already provides `_build_deck_command()` which strips `LD_LIBRARY_PATH` and wraps commands in `runuser -u deck -- env ...` when Decky runs as root. `ECO-06` (`flatpak install --user -y flathub com.spotify.Client`) should reuse this helper directly rather than hand-rolling user switching.

**Primary recommendation:** Split Phase 44 into cleanly testable backend modules (`pocket_mode.py`, `wol.py`, `ha_emitter.py`, `flatpak_installer.py`, plus `cdp/canvas.py`), wire typed `SettingsV2` + `RPC_SPECS` + `rpcClient.ts` contracts first, then layer UI surfaces (`DeckifyOverlay` / `TvSplitView` / `NowPlayingTab` / `DevicesTab` / `QuickAccessMenu` / `Settings` / `OnboardingWizardModal`) with 9-locale i18n and `scripts/cdp-tests/24-phase44-eco.mjs`.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| TV Corner Mini-HUD (`ECO-01`) | Browser / Client (`DeckifyOverlay.tsx`, `DeckifyOverlayWrapper.tsx`) | API / Backend (`SettingsV2`, `tv_context`) | Overlay rendering and Gamescope composition live in CEF; docked/TV status comes from backend `get_status()`. |
| Spotify Canvas (`ECO-02`) | API / Backend (`py_modules/integrations/cdp/canvas.py`) | Browser / Client (`NowPlayingTab`, `TvSplitView`, `DeckifyOverlay`) | CDP port `9229` and Eco-Mode state live in Python backend; React renders `<video muted loop autoPlay playsInline>` with `onError` fallback to `DeckifyImage`. |
| Pocket Mode & Backlight (`ECO-03`) | API / Backend (`py_modules/features/pocket_mode.py`) | Browser / Client (fullscreen overlay + hold-to-unlock) | Sysfs backlight read/write and crash-recovery snapshot persistence require backend filesystem access; input capture & 2s hold-to-unlock happen in CEF. |
| Wake-on-LAN (`ECO-04`) | API / Backend (`py_modules/features/wol.py`) | Browser / Client (`DevicesTab.tsx`, Settings) | Browser CEF cannot send raw UDP broadcast packets; Python `socket` sends magic packets and performs ping/TCP reachability checks. |
| Webhook / MQTT Emitter (`ECO-05`) | API / Backend (`py_modules/features/ha_emitter.py`) | Browser / Client (Settings card) | Persistent outbound HTTP/TCP sockets, RFC1918 IP validation, event debouncing, and `0o600` credential files belong in backend. |
| Flatpak Installer (`ECO-06`) | API / Backend (`py_modules/features/flatpak_installer.py`) | Browser / Client (`PlaybackEngineCategory.tsx`, `OnboardingWizardModal.tsx`) | Spawning `flatpak` as UID 1000 `deck` with stripped `LD_LIBRARY_PATH`, parsing stdout/stderr, and handling cancel/kill belong in backend; UI renders streamed progress events. |

## Standard Stack

No external packages are added in Phase 44. All components use the existing repository stack:

### Core (Existing, Verified)
| Library / Module | Version | Purpose | Why Standard |
|------------------|---------|---------|--------------|
| Python stdlib (`socket`, `struct`, `urllib.request`, `ipaddress`, `asyncio`, `re`, `os`, `json`) | 3.11+ (3.13.13 local) | WoL UDP, MQTT 3.1.1 TCP, HTTP Webhook POST, RFC1918 checks, Flatpak subprocess, sysfs backlight | Zero-PyPI invariant (`GEMINI.md:130`). |
| React / `@decky/ui` / `@decky/api` | React 19 / `^4.11.1` / `^1.1.3` | Overlay, modals, QAM, Settings cards, event listeners | `[VERIFIED: package.json:37,59]` |
| `react-icons` | `^5.5.0` | Icons for Pocket Mode, WoL, Canvas, Webhook/MQTT, Flatpak installer | `[VERIFIED: package.json:62]` |
| `valibot` | `^1.5.0` | Generated RPC contract schemas via `scripts/codegen.py` | `[VERIFIED: package.json:64]` |
| Vitest / pytest | `^5.1.0` / pytest | Unit & contract testing | `[VERIFIED: package.json:18-20,56]` |

## Architecture Patterns

### System Architecture Diagram

```text
[GamepadUI / CEF Frontend]
  ├─ DeckifyOverlayWrapper.tsx ──► DeckifyOverlay.tsx (displayMode: compact | tv-corner, optional canvasUrl)
  ├─ TvSplitView.tsx / NowPlayingTab.tsx (Canvas <video> w/ static art fallback; Pocket Mode button)
  ├─ PocketModeOverlay.tsx (pure-black fullscreen + transparent input catch + 2s hold-to-unlock; allows vol/skip chords)
  ├─ QuickAccessMenu.tsx (TV Corner Mini-HUD toggle, Pocket Mode entry)
  ├─ DevicesTab.tsx (Wake-on-LAN host rows + wake/status actions)
  ├─ SettingsTab (AppearanceHud: Mini-HUD & Canvas; PlaybackEngine: Flatpak installer; System/General: WoL & HA)
  └─ OnboardingWizardModal.tsx (Step 3: 1-click Flatpak installer when com.spotify.Client absent)
           │
           │  rpcClient.* (1:1 aligned with RPC_SPECS)  ◄── decky.emit(...) events
           ▼
[Python Backend (main.py + py_modules/)]
  ├─ py_modules/integrations/cdp/canvas.py ──► CDP :9229 (via evaluate_with_registry + steam_cdp breaker)
  ├─ py_modules/features/pocket_mode.py ──► /sys/class/backlight/* (or brightnessctl) + snapshot JSON (atomic_write_json)
  ├─ py_modules/features/wol.py ──► UDP socket SO_BROADCAST (port 9/7) + TCP/ping status probe
  ├─ py_modules/features/ha_emitter.py ──► HTTP POST (urllib) + MQTT 3.1.1 TCP (socket+struct), RFC1918 guard, 0o600 secrets
  └─ py_modules/features/flatpak_installer.py ──► _build_deck_command(["flatpak", "install", "--user", "-y", "flathub", "com.spotify.Client"])
```

### Existing Code Anchor Points (Verbatim Verified Values)

- **Chord actions (`src/contracts/types.ts:306-315`):**
  > `export type ChordActionId = "previous" | "next" | "play_pause" | "volume_up" | "volume_down" | "toggle_like" | "cycle_pinned" | "toggle_lyrics" | "voice_search";`
  Add `"pocket_mode"` here and in `src/core/chords.ts:66-88` (default `[]` unbound), `src/core/pluginRuntime.tsx:433`, `py_modules/core/config.py:90-115` (`CHORD_ACTION_IDS`, `DEFAULT_CHORD_BINDINGS`), and `py_modules/contracts/library.py:130-140` (`ChordBindingsMap`). Note: `py_modules/core/config.py:90-99` does not currently include `voice_search`; adding `pocket_mode` there is essential so backend chord validation/persistence keeps it.

- **Overlay props (`src/app/overlay/DeckifyOverlay.tsx:21-41`):**
  > `position?: "top-left" | "top-right" | "bottom-left" | "bottom-right" | string;`
  > `visible?: boolean; autoHide?: boolean; autoHideDurationMs?: number;`
  Add `displayMode?: "compact" | "tv-corner"`, `alwaysVisible?: boolean`, `canvasUrl?: string | null`, and `ecoActive?: boolean`. Keep `pointerEvents: "none"` on the root container and `DeckifyErrorBoundary mode="silent"`.

- **Eco-Mode fallback signal (`py_modules/features/eco.py:296-308`):**
  > `"animations_suspended": self._animations_suspended,`
  > `"status": status,` (values: `"engine_sleeping"`, `"on_battery_active"`, `"bypassed"`).
  Reuse `animations_suspended` / `status === "on_battery_active"` (plus `eco_status_changed` event) to suppress Canvas video playback when handheld Eco-Mode is active (`D-04`).

- **UID 1000 subprocess helper (`py_modules/core/process.py:65-85`):**
  > `def _build_deck_command(cmd: list[str], extra_env: dict[str, str] | None = None) -> tuple[list[str], dict[str, str]]:`
  Automatically calls `spawn_deck_subprocess_env()` (which calls `strip_ld_library_path()` and `env.pop("LD_LIBRARY_PATH", None)`) and prefixes `["runuser", "-u", safe_user, "--", "env", ...]` when `os.geteuid() == 0`.

- **Flatpak ID constant (`py_modules/core/config.py:84-85`):**
  > `SPOTIFY_FLATPAK_ID = "com.spotify.Client"`
  > `SPOTIFY_CDP_PORT = 9229`

- **Secret redaction guards:**
  - `py_modules/features/backup.py:36-45` (`REDACTED_SETTING_KEYS`): currently contains `{"access_token", "refresh_token", "token_expires_at", "active_game_override_snapshot", "spotify_client_id", "spotify_folder_tree", "profiles", "active_profile_id"}`. Imported by `py_modules/core/privacy.py:24` for `export_diagnostics_zip`.
  - `py_modules/core/logging.py:17-39` (`_SECRET_PATTERNS`): currently redacts `code`, `code_verifier`, `access_token`, `refresh_token`, `client_secret`, `spotify_client_id`, and `Bearer <token>`. Add `ha_webhook_token`, `ha_mqtt_password`, `ha_mqtt_username` (and `password` in key-value JSON pattern) to prevent accidental leaks.

- **Settings categories (`src/features/settings/settingsRegistry.ts:17-24`):**
  > `general`, `playback_engine`, `audio_dsp`, `appearance_hud`, `controls_chords`, `system_storage`
  Recommended placement (within Agent's Discretion):
  - `appearance_hud` (`AppearanceHudCategory.tsx`): TV Corner Mini-HUD mode & always-visible toggle, Spotify Canvas opt-in & overlay sub-toggle.
  - `playback_engine` (`PlaybackEngineCategory.tsx`): 1-click Spotify Flatpak installer card (`D-15` locked).
  - `system_storage` (or `general`): Wake-on-LAN host manager & Home Assistant Webhook/MQTT emitter card.
  - `controls_chords`: `pocket_mode` appears automatically in `ChordBindingsCard.tsx` once added to `CHORD_ACTIONS`.

### Pattern Details by Requirement

1. **TV Corner Mini-HUD (`ECO-01`)**
   - In `DeckifyOverlay.tsx`: `displayMode === "tv-corner"` scales card `maxWidth` (e.g., `420px`), artwork (`56x56`), title (`16–18px`), artist (`13–14px`), lyric row (`15px`), and corner margin (`24px`) for 10-foot readability.
   - Auto-enable rule in `DeckifyOverlayWrapper.tsx`: when `settings.tv_mini_hud_mode === "auto"`, activate `tv-corner` when `status.tv_context?.is_tv_connected` or `settings.tv_layout_override === "tv"`. `"on"` forces `tv-corner`; `"off"` keeps `"compact"`.
   - `alwaysVisible` overrides `autoHide` when true.

2. **Spotify Canvas (`ECO-02`)**
   - In `py_modules/integrations/cdp/canvas.py`: query via `evaluate_with_registry()` (reuses `steam_cdp` circuit breaker from `py_modules/integrations/cdp/client.py:148-152`). Validate returned URL strictly starts with `https://` and allowlist expected Spotify CDN hosts (or serve cached local file via safe data/blob handling).
   - **Important:** Spotify Canvas videos are typically `video/mp4` looping clips (several MB). Do **not** blindly base64-inline large MP4s through Decky JSON RPC; validate URL + check CSP playback in `<video muted loop autoPlay playsInline>` with `onError` flipping a per-track `canvasFailed` state immediately to `DeckifyImage` static art (`D-04`). If a local cache is used, keep a tight size cap (e.g. <= 8 MB) and LRU eviction. `[ASSUMED: Spotify internal Canvas GraphQL/Platform object shape on CDP port 9229 must be confirmed on live Steam Machine]`
   - Always skip Canvas fetch and hide `<video>` when `canvas_enabled === false` OR `eco_status?.animations_suspended === true` OR `eco_status?.status === "on_battery_active"`.

3. **Pocket Mode (`ECO-03`)**
   - Backend `py_modules/features/pocket_mode.py`:
     - Discover first writable backlight dir under `/sys/class/backlight/*` (`brightness` and `max_brightness`).
     - Fallback to `brightnessctl` (run via `_build_deck_command()`, `LD_LIBRARY_PATH` stripped) if sysfs isn't directly writable.
     - Persist restore snapshot atomically (`atomic_write_json`) at `{DECKY_PLUGIN_RUNTIME_DIR}/pocket_mode_snapshot.json` containing `{ active, backlight_dir, previous_brightness, max_brightness, saved_at }`.
     - Lower brightness to a safe readable floor (e.g., `max(1, int(max_brightness * 0.02))` or `0` if user wants fully off) **only** when entering Pocket Mode; restore exact `previous_brightness` on exit and **on plugin startup (`_main`)** if a stale `active: true` snapshot exists from a crash/restart (`D-05`).
     - Refuse auto-activation (and show warning if appropriate) when `is_game_running` or `is_docked` (`D-08`).
   - Frontend `PocketModeOverlay.tsx`:
     - Pure `#000000` fullscreen `position: fixed; inset: 0; zIndex: 10050`.
     - Renders subtle dim unlock hint (`Hold Y or B+A (2s) to unlock`) + tiny circular progress ring while holding.
     - Intercepts stray clicks/focus/buttons while allowing `volume_up`, `volume_down`, `previous`, `next` chords to pass through (`D-07`).

4. **Wake-on-LAN (`ECO-04`)**
   - Backend `py_modules/features/wol.py`:
     - Strict MAC validation regex (`^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$`).
     - Build 102-byte magic packet: `b"\xff" * 6 + bytes.fromhex(mac_hex) * 16`.
     - Send via `socket.socket(socket.AF_INET, socket.SOCK_DGRAM)` with `SO_BROADCAST = 1`, explicit timeout, to `(broadcast_ip, port)` (default `255.255.255.255`, port `9`).
     - Lightweight status check: non-blocking TCP connect probe (e.g. port 22/27036, 1.0s timeout) or `ping -c 1 -W 1` (via `_build_deck_command`, validated IPv4/hostname regex, never `shell=True`).
     - Hosts stored in `SettingsV2` as bounded list of `{ id, name, mac, broadcast_ip, port, check_host, check_port }`.

5. **Local Webhook / MQTT 3.1.1 Emitter (`ECO-05`)**
   - Backend `py_modules/features/ha_emitter.py`:
     - **RFC1918 / localhost default guard (`D-12`):** validate host via `ipaddress.ip_address()` (`is_loopback or is_private or is_link_local`) or `"localhost"` / `.local` hostname unless user explicitly enables `ha_allow_non_local: bool = False`.
     - **Credentials storage (`D-12`):** separate `{DECKY_PLUGIN_SETTINGS_DIR}/ha_secrets.json` written with `0o600` (`os.chmod`), never placed in `settings.json` or Diagnostics Zip.
     - **Webhook:** `urllib.request.Request(..., method="POST")` with `Content-Type: application/json`, optional `Authorization: Bearer <token>`, `timeout=3.0`.
     - **MQTT 3.1.1 QoS 0 minimal TCP publisher:** pure-stdlib `socket` + `struct` encoding `CONNECT` (protocol `"MQTT"`, level `0x04`, clean session `0x02`, optional username/password flags, keepalive), `PUBLISH` (QoS 0, topic length + UTF-8 topic + JSON payload), `DISCONNECT`. Handle MQTT variable-length remaining-length encoding (`encode_remaining_length`). `[ASSUMED: minimal QoS 0 framing against user's Home Assistant Mosquitto broker should be validated against a local broker or mock socket server in tests]`
     - **Debouncing (`D-11`):** coalesce rapid `volume_change` events (e.g. 400ms trailing debounce); emit `play`/`pause`/`stop`, `track_change`, `game_start`/`game_stop` cleanly with optional privacy redaction (omit track title/artist/album or game name when `ha_privacy_redact=True`).

6. **1-Click Spotify Flatpak Installer (`ECO-06`)**
   - Backend `py_modules/features/flatpak_installer.py`:
     - Detection: `_build_deck_command(["flatpak", "info", "--user", SPOTIFY_FLATPAK_ID])` (plus system fallback check so UI can tell if already installed).
     - Optional Flathub remote check: `flatpak remotes --user --columns=name`.
     - Install: `_build_deck_command(["flatpak", "install", "--user", "-y", "flathub", SPOTIFY_FLATPAK_ID])`, run with `asyncio.create_subprocess_exec(..., stdout=PIPE, stderr=STDOUT)` (never `shell=True`, `LD_LIBRARY_PATH` stripped by `_build_deck_command`).
     - Regex progress parser for lines like `Installing… 42%`, `42%  1.2 MB/s`, `Installing runtime/...`. Throttle `decky.emit("flatpak_install_progress", payload)` to ~4 Hz so CEF isn't flooded.
     - Cancel: `proc.terminate()`, wait 3s, fallback `proc.kill()`, emit `state: "cancelled"`.
     - On exit code 0: automatically re-run detection and emit `state: "completed"`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| UID 1000 `deck` subprocess isolation | Custom `su`/`sudo` wrapper | `py_modules/core/process.py:_build_deck_command()` | Already handles `LD_LIBRARY_PATH`, `XDG_RUNTIME_DIR`, `DBUS_SESSION_BUS_ADDRESS`, `PULSE_SERVER`, `HOME`, and username regex. |
| Atomic JSON persistence | Raw `open(path, "w")` | `py_modules.core.atomic_io.atomic_write_json` | Crash-safe `.tmp` + `os.replace` for Pocket Mode snapshots and `0o600` HA secrets. |
| CDP circuit breaking | Bare try/except retry loop | `py_modules/integrations/cdp/client.py:evaluate_with_registry()` | Already wired to `get_breaker("steam_cdp")`. |
| Diagnostics Zip redaction | Custom zip filter | `REDACTED_SETTING_KEYS` in `py_modules/features/backup.py` + `_SECRET_PATTERNS` in `py_modules/core/logging.py` | Automatically picked up by `privacy.export_diagnostics_zip` and `RedactingFilter`. |
| Error isolation in Overlay | Unwrapped React subtree | `DeckifyErrorBoundary mode="silent"` | Matches `DeckifyOverlay.tsx:503`. |

## Common Pitfalls

### Pitfall 1: Missing `pocket_mode` in Backend Chord Allowlist
**What goes wrong:** User binds a controller chord for Pocket Mode in `ChordBindingsCard`, saves it, and it silently disappears on reload.
**Why it happens:** `py_modules/core/config.py:90-99` (`CHORD_ACTION_IDS`) filters saved chord keys and currently only lists 8 actions (not even `voice_search` from Phase 43).
**How to avoid:** Add `"pocket_mode"` to `py_modules/core/config.py` (`CHORD_ACTION_IDS`, `DEFAULT_CHORD_BINDINGS`), `py_modules/contracts/library.py` (`ChordBindingsMap`), `src/contracts/types.ts` (`ChordActionId`), `src/core/chords.ts` (`CHORD_ACTIONS`, `DEFAULT_CHORD_BINDINGS`), and `src/core/pluginRuntime.tsx` (`executeChordAction`).

### Pitfall 2: Backlight Left Stuck at 0% After Crash
**What goes wrong:** User's Steam Deck screen stays black after plugin reload or Steam crash in Pocket Mode.
**Why it happens:** In-memory brightness state is lost on crash.
**How to avoid:** Persist `pocket_mode_snapshot.json` atomically **before** lowering brightness, and call `restore_if_stale()` during `main.py` `_main()` startup (`D-05`). Enforce a conservative default floor (>0% or documented hardware-safe minimum).

### Pitfall 3: `flow-children="row"` Regressing D-Pad Navigation
**What goes wrong:** CDP verification fails and controller D-pad jumps vertically between pills.
**Why it happens:** Copy-pasting `"row"` instead of `"horizontal"`.
**How to avoid:** Always use `flow-children="horizontal"`. Verified by `24-phase44-eco.mjs`.

### Pitfall 4: Flatpak Subprocess Failing Under Decky PyInstaller Environment
**What goes wrong:** `flatpak install` crashes with OpenSSL / GLib symbol errors or installs under `/root/.local/share/flatpak`.
**Why it happens:** Decky runs as root with bundled `LD_LIBRARY_PATH`.
**How to avoid:** Always use `_build_deck_command(["flatpak", "install", "--user", "-y", "flathub", SPOTIFY_FLATPAK_ID])`.

### Pitfall 5: Secret Leakage in Logs / Diagnostics Zip
**What goes wrong:** Home Assistant bearer token or MQTT password appears in `deckify.log` or exported Diagnostics Zip.
**Why it happens:** Storing credentials inside `settings.json` or logging raw headers/payloads.
**How to avoid:** Store HA credentials in `ha_secrets.json` (`0o600`), add keys to `REDACTED_SETTING_KEYS` and `_SECRET_PATTERNS`, and never log request headers or MQTT CONNECT payloads.

### Pitfall 6: Unbounded Memory/Network Overhead from Spotify Canvas
**What goes wrong:** Canvas video stalls, hits CEF CSP errors, or drains battery on handheld.
**Why it happens:** Missing opt-in guard, missing Eco-Mode check, or no `onError` fallback.
**How to avoid:** Default `canvas_enabled` and `canvas_overlay_enabled` to `False`, gate on `eco_status`, validate URL scheme, and fall back to static `DeckifyImage` on any error.

## Code Examples

### Pure-Stdlib Wake-on-LAN Magic Packet (`py_modules/features/wol.py`)
```python
import re
import socket

MAC_RE = re.compile(r"^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$")

def build_magic_packet(mac: str) -> bytes:
    if not MAC_RE.fullmatch(mac.strip()):
        raise ValueError(f"Invalid MAC address: {mac!r}")
    raw_mac = bytes.fromhex(mac.strip().replace(":", "").replace("-", ""))
    return b"\xff" * 6 + raw_mac * 16

def send_magic_packet(mac: str, broadcast_ip: str = "255.255.255.255", port: int = 9) -> None:
    packet = build_magic_packet(mac)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.settimeout(2.0)
        sock.sendto(packet, (broadcast_ip, int(port)))
```

### Pure-Stdlib RFC1918 / Localhost Guard (`py_modules/features/ha_emitter.py`)
```python
import ipaddress
from urllib.parse import urlparse

def is_local_or_lan_host(host: str) -> bool:
    h = host.strip().lower()
    if h in ("localhost", "127.0.0.1", "::1") or h.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(h)
        return ip.is_loopback or ip.is_private or ip.is_link_local
    except ValueError:
        return False

def validate_webhook_url(url: str, allow_non_local: bool = False) -> str:
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Webhook URL must use http:// or https://")
    if not allow_non_local and not is_local_or_lan_host(parsed.hostname):
        raise ValueError("Target host is not local/RFC1918 (enable Allow Non-Local to override)")
    return url.strip()
```

### UID 1000 Flatpak Command (`py_modules/features/flatpak_installer.py`)
```python
from py_modules.core.config import SPOTIFY_FLATPAK_ID
from py_modules.core.process import _build_deck_command

def build_flatpak_install_cmd() -> tuple[list[str], dict[str, str]]:
    return _build_deck_command(
        ["flatpak", "install", "--user", "-y", "flathub", SPOTIFY_FLATPAK_ID]
    )
```

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| `python3` | Backend tests / codegen | ✓ | 3.13.13 | — |
| `node` | Rollup / Vitest / CDP bundle | ✓ | v26.3.1 | — |
| `pnpm` | Frontend build/lint/test | ✓ | installed | — |
| `pytest` | Python test suite | ✓ | installed | — |
| `flatpak` | Live `ECO-06` install | ✗ (local dev container) | — | Unit test with mocked subprocess; verify on Steam Machine |
| `ruff` / `mypy` | Optional local lint | ✗ (local PATH) | — | Run in CI or target environment |

**Missing dependencies with no fallback:** None blocking planning or unit/contract/Vitest verification. Live `flatpak` / CDP `:9229` / sysfs backlight verification requires SteamOS hardware (Steam Machine / Steam Deck).

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Frontend Framework | Vitest `^5.1.0` (`package.json:18`) |
| Backend Framework | pytest (`pyproject.toml:6-17`, `asyncio_mode = "auto"`) |
| Quick Frontend Run | `pnpm test` |
| Quick Python Run | `python3 -m pytest tests/unit tests/contract` |
| Full Suite Command | `pnpm test:all` |
| Codegen Drift Check | `pnpm codegen:check` |
| CDP Bundle Command | `pnpm cdp:bundle` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| ECO-01 | `DeckifyOverlay` `tv-corner` mode, always-visible, auto-enable when docked, QAM/Settings toggles | unit (Vitest) + CDP | `npx vitest run src/app/overlay/DeckifyOverlay.test.tsx` + `24-phase44-eco.mjs` | Extend existing / ❌ Wave 0 |
| ECO-02 | Canvas opt-in default OFF, CDP lookup helper, Eco-Mode & `onError` static art fallback | unit (pytest + Vitest) + CDP | `python3 -m pytest tests/unit/test_cdp_canvas.py` + Vitest | ❌ Wave 0 |
| ECO-03 | Backlight dim/restore snapshot, crash recovery on startup, game/docked guard, 2s hold-to-unlock, `pocket_mode` chord | unit (pytest + Vitest) + CDP | `python3 -m pytest tests/unit/test_pocket_mode.py` + `PocketModeOverlay.test.tsx` | ❌ Wave 0 |
| ECO-04 | Magic packet 102-byte framing, MAC validation, UDP broadcast mock, ping/TCP check, `DevicesTab` wake action | unit (pytest + Vitest) + CDP | `python3 -m pytest tests/unit/test_wol.py` + `DevicesTab.test.tsx` | ❌ Wave 0 |
| ECO-05 | RFC1918 guard, webhook POST mock, MQTT 3.1.1 CONNECT/PUBLISH/DISCONNECT framing, debounce, `0o600` secrets & Diagnostics Zip exclusion | unit (pytest) + contract | `python3 -m pytest tests/unit/test_ha_emitter.py tests/contract/` | ❌ Wave 0 |
| ECO-06 | `_build_deck_command` UID 1000 & `LD_LIBRARY_PATH` stripping, progress regex parser, cancel/kill lifecycle, Onboarding & PlaybackEngine UI | unit (pytest + Vitest) + CDP | `python3 -m pytest tests/unit/test_flatpak_installer.py` + `OnboardingWizardModal.test.tsx` | Extend / ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** Targeted `pytest` or `vitest run <file>` for changed module.
- **Per wave merge:** `pnpm test && python3 -m pytest tests/unit tests/contract && pnpm codegen:check`.
- **Phase gate:** Full suite green + `pnpm build` + `pnpm check:bundle` + `pnpm cdp:bundle`.

### Wave 0 Gaps
- [ ] `tests/unit/test_cdp_canvas.py` — covers `ECO-02`
- [ ] `tests/unit/test_pocket_mode.py` — covers `ECO-03`
- [ ] `tests/unit/test_wol.py` — covers `ECO-04`
- [ ] `tests/unit/test_ha_emitter.py` — covers `ECO-05`
- [ ] `tests/unit/test_flatpak_installer.py` — covers `ECO-06`
- [ ] `scripts/cdp-tests/24-phase44-eco.mjs` — read-only Phase 44 CDP verification (`D-17`)

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes (HA optional bearer / MQTT auth) | Separate `0o600` `ha_secrets.json`; never logged or exported in Diagnostics Zip. |
| V4 Access Control | yes (UID 1000 split) | `_build_deck_command()` runs `flatpak` as user `deck`, never root/sudo. |
| V5 Input Validation | yes | Strict MAC regex, RFC1918/localhost check, URL scheme validation (`https://` for Canvas, `http/https` for Webhook), no `shell=True`. |
| V6 Cryptography | no | Pure-stdlib local LAN / optional HTTPS via system OpenSSL (`urllib`). |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| SSRF via Webhook URL | Elevation / Info Disclosure | Default RFC1918/loopback/link-local allowlist; reject non-local unless user explicitly opts in (`D-12`). |
| Command Injection in WoL ping / Flatpak | Tampering / EoP | Argument-list subprocess calls only (never `shell=True`); strict IP/MAC/hostname validation. |
| Secret Leakage in Logs / Diagnostics Zip | Info Disclosure | `ha_secrets.json` `0o600`, `REDACTED_SETTING_KEYS`, and `_SECRET_PATTERNS`. |
| Root Flatpak Install | EoP | Always `flatpak install --user` via `runuser -u deck -- env ...` with `LD_LIBRARY_PATH` stripped. |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Exact Spotify internal object/GraphQL path for Canvas video URLs on CDP port `9229` varies by client version and must be verified on live Steam Machine. | Pattern 2 (`ECO-02`) | Canvas lookup may return `None` until selector is tuned; static album-art fallback prevents any broken UI. |
| A2 | Minimal MQTT 3.1.1 QoS 0 framing (`CONNECT`, `PUBLISH`, `DISCONNECT`) interoperability with user's specific Home Assistant Mosquitto broker config (TLS/auth options). | Pattern 5 (`ECO-05`) | Needs unit test against mock TCP broker + optional live smoke test; plain TCP LAN works per `D-10`/`D-12`. |
| A3 | Exact sysfs backlight path (`/sys/class/backlight/amdgpu_bl0` vs other) and write permissions on SteamOS `deck` vs `root`. | Pattern 3 (`ECO-03`) | Mitigated by scanning `/sys/class/backlight/*` dynamically with `brightnessctl` fallback. |

## Open Questions

1. **Spotify Canvas CDP extraction selector (`ECO-02`)**
   - What we know: `evaluate_with_registry()` reaches Spotify's `Platform.Registry` on port `9229`.
   - What's unclear: Which Spotify client service/property exposes the active track's Canvas MP4 URL in the currently installed Flatpak version.
   - Recommendation: Build `cdp/canvas.py` with clean multi-strategy lookup + strict `https://` validation + instant fallback to static art (`D-04`).
2. **Wake-on-LAN host list persistence format (`ECO-04`)**
   - Recommendation: Add `wol_hosts: list[dict[str, Any]]` (capped, e.g. max 16 hosts) to `SettingsV2` (`FeaturesSettings` or new `EcosystemSettings` domain).

## Sources

### Primary (HIGH confidence — inspected directly in session)
- `GEMINI.md` — Platform invariants, CSP, `flow-children`, `LD_LIBRARY_PATH`, CDP verification rules.
- `44-CONTEXT.md` — Locked decisions `D-01`..`D-17`.
- `src/app/overlay/DeckifyOverlay.tsx` & `src/app/overlay/DeckifyOverlayWrapper.tsx` — Overlay props, Gamescope composition, error boundary.
- `src/app/tv/TvSplitView.tsx` — 10-foot layout & visualizer/burn-in guard patterns.
- `src/core/chords.ts`, `src/contracts/types.ts`, `py_modules/core/config.py`, `py_modules/contracts/library.py` — Chord action IDs & bindings.
- `py_modules/core/process.py` & `py_modules/core/decky_shim.py` — UID 1000 `_build_deck_command` and `LD_LIBRARY_PATH` stripping.
- `py_modules/features/eco.py` — `PowerGovernor` and `animations_suspended`.
- `py_modules/integrations/cdp/client.py` & `py_modules/integrations/cdp/cache.py` — `evaluate_with_registry` and atomic JSON caching.
- `py_modules/core/logging.py`, `py_modules/core/privacy.py`, `py_modules/features/backup.py` — `RedactingFilter` and `REDACTED_SETTING_KEYS`.
- `src/features/settings/PlaybackEngineCategory.tsx`, `AppearanceHudCategory.tsx`, `settingsRegistry.ts`, `src/features/onboarding/OnboardingWizardModal.tsx` — UI integration points.
- `scripts/cdp-tests/23-phase43-voice-search.mjs` — Modular CDP test convention.
- `package.json` & `pyproject.toml` — Scripts, versions, test frameworks, coverage thresholds.

### Secondary / Unverified (flagged in Assumptions Log)
- Spotify client internal Canvas CDP API shape (`A1`).
- Live Mosquitto MQTT 3.1.1 broker smoke test (`A2`).
- Exact SteamOS sysfs backlight node name (`A3`).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — zero new packages, verified in `package.json` and `pyproject.toml`.
- Architecture: HIGH — all existing hooks read and quoted verbatim.
- Pitfalls: HIGH — caught real `CHORD_ACTION_IDS` mismatch in `py_modules/core/config.py`.

**Research date:** 2026-12-14
**Valid until:** 2027-01-13 (30 days for stable repo contracts)
