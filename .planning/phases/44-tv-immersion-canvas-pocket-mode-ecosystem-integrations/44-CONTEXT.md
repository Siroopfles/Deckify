# Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations - Context

**Gathered:** 2026-12-14
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver Phase 44 inside Deckify (`ECO-01`..`ECO-06`):
- **TV Corner Mini-HUD (`ECO-01`):** Compact 10-foot docked/TV corner HUD mode extending `DeckifyOverlay.tsx` with larger typography, optional always-visible behavior, and 1-click toggle.
- **Spotify Canvas (`ECO-02`):** Looping video artwork via CDP (`9229`) with an explicit opt-in toggle in Settings, supported in `NowPlayingTab`, `TvSplitView`, and optionally `DeckifyOverlay` HUD, with automatic static album-art fallback.
- **Pocket Mode (`ECO-03`):** OLED-friendly black fullscreen overlay + dimmed system backlight (with crash-resilient restore snapshot) and hold-to-unlock input lock while volume/skip chords keep working.
- **Wake-on-LAN / Steam Machine Companion (`ECO-04`):** Pure-stdlib UDP magic packet sender for configured hosts (name, MAC, broadcast IP/port) with status/ping check and controls in `DevicesTab` and Settings.
- **Local Webhook / MQTT Emitter (`ECO-05`):** Opt-in pure-stdlib Home Assistant event emitter supporting both HTTP POST Webhook (JSON) and minimal MQTT 3.1.1 TCP publisher with RFC1918/localhost default scoping and `0o600` credentials.
- **1-Click Spotify Flatpak Installer (`ECO-06`):** In-app UID 1000 `deck` user installation of `com.spotify.Client` (`flatpak install --user -y flathub com.spotify.Client`, `LD_LIBRARY_PATH` stripped) with live parsed progress bar, cancel action, and automatic re-check.

Out of scope for Phase 44: Safe Mode Recovery (`SAFE-01`), Per-Device Layout Export/Import (`SAFE-02`), final full-milestone live Steam Machine verification (`LIVE-01`).

</domain>

<decisions>
## Implementation Decisions

### TV Corner Mini-HUD (`ECO-01`)
- **D-01:** Extend the existing `src/app/overlay/DeckifyOverlay.tsx` with a compact `tv-corner` display mode (larger 10-foot typography, optional always-visible toggle, and 1-click switch) instead of creating a second separate overlay component.
- **D-02:** Auto-enable TV Corner Mini-HUD when docked/TV mode is active (overridable via setting), with manual toggle exposed in both `QuickAccessMenu` and Settings.

### Spotify Canvas (`ECO-02`)
- **D-03:** Spotify Canvas defaults to **OFF (opt-in)** in Settings. When enabled, render Canvas in `NowPlayingTab` and `TvSplitView`, and support optional display inside `DeckifyOverlay` HUD via an explicit opt-in sub-toggle (so users can balance visual immersion against GPU/battery overhead). — **Reversibility:** costly — extends `DeckifyOverlay` props/rendering and CDP artwork pipeline across three surfaces.
- **D-04:** Fetch Canvas video URLs via CDP (`9229`) using a local proxy/cache or safe stream URL, and automatically fall back to static album art on CSP/network errors or whenever handheld Eco-Mode is active.

### Pocket Mode & Input Lock (`ECO-03`)
- **D-05:** Implement Pocket Mode as an **OLED-friendly pure-black fullscreen overlay** combined with **system backlight dimming**, persisting a restore snapshot so brightness is always restored cleanly on exit (including after crash/restart). — **Reversibility:** costly — touches system backlight read/write + crash-recovery snapshot lifecycle.
- **D-06:** Provide three entry points: a button in `QuickAccessMenu`, a button in `NowPlayingTab`, and an unbound-by-default controller chord in `src/core/chords.ts`.
- **D-07:** Lock accidental inputs using a transparent fullscreen input-catch overlay with **hold-to-unlock** (e.g. hold `Y` or `B+A` for 2s), while keeping volume and skip chords active.
- **D-08:** Make Pocket Mode available on all hardware (recommended on handheld/battery), and **never auto-activate** when a game is running or docked.

### Wake-on-LAN / Steam Machine Companion (`ECO-04`)
- **D-09:** Build a **pure-stdlib UDP magic packet sender** for user-configured hosts (name, MAC address, broadcast IP/port) with a lightweight status/ping check and Wake controls in `DevicesTab` and Settings.

### Local Webhook / MQTT Emitter (`ECO-05`)
- **D-10:** Implement a **pure-stdlib dual emitter** supporting both **HTTP POST Webhook (JSON)** and a **minimal MQTT 3.1.1 TCP publisher** with zero external PyPI dependencies (no `paho-mqtt`). — **Reversibility:** costly — adds a new SettingsV2 integration schema and persistent outbound event dispatcher.
- **D-11:** Emit debounced events for: `play`/`pause`/`stop`, `track_change` (title, artist, album, duration), `volume_change`, and `game_start`/`game_stop`, with optional privacy redaction.
- **D-12:** Default state is **OFF (opt-in)**, restricted to local/LAN targets (localhost / RFC1918) by default. Optional bearer token and MQTT credentials are stored `0o600` and strictly excluded from logs and Diagnostics Zip.

### 1-Click Spotify Flatpak Installer (`ECO-06`)
- **D-13:** Install as UID 1000 user `deck` via **`flatpak install --user -y flathub com.spotify.Client`** (never `sudo`/root, always stripping `LD_LIBRARY_PATH`). — **Reversibility:** costly — executes external package installation subprocess in user space with cancel/cleanup lifecycle.
- **D-14:** Parse `flatpak` stdout/stderr live into a structured progress bar (status step, download percentage, speed) with a **Cancel** button and automatic re-check after completion.
- **D-15:** Surface the 1-click installer in **`Settings > Playback & Engine`** (alongside engine/Spotify client setup) and in the **First-Run Onboarding Wizard** whenever `com.spotify.Client` is not detected.

### Internationalization (i18n) & Live Verification
- **D-16:** Add all new Phase 44 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()` and use `flow-children="horizontal"` for all horizontal button/pill groups.
- **D-17:** Add a modular CDP verification script under `scripts/cdp-tests/` covering Phase 44 UI states safely (TV Mini-HUD toggle, Canvas toggle, Pocket Mode overlay/unlock, WoL/Webhook settings cards, Flatpak installer UI state without triggering an unintended reinstall).

### Agent's Discretion
- Exact CSS layout, corner padding, and font sizes for the `tv-corner` mode in `DeckifyOverlay.tsx`.
- Exact hold-to-unlock chord/button default duration (`2000ms`), backlight target floor, and sysfs/brightnessctl fallback order for Pocket Mode.
- Exact MQTT 3.1.1 packet framing/QoS 0 reconnect backoff and Home Assistant payload field naming.
- Exact `flatpak` stdout/stderr regex parsing for download progress percentage and Flathub remote check handling.
- Exact placement of Wake-on-LAN and Webhook/MQTT cards within the existing `SettingsTab` categories.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase Requirements & Roadmap
- `.planning/ROADMAP.md` — Phase 44 scope (`ECO-01`..`ECO-06`)
- `.planning/REQUIREMENTS.md` — Traceability and definitions for `ECO-01`..`ECO-06`

### Project Constraints & Standards
- `GEMINI.md` — Hard platform invariants (pure-stdlib Python, UID 1000 `deck` split, CEF CSP Base64 proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire isolation, `flow-children="horizontal"`, 9-locale i18n, live Steam Machine CDP verification rules)

### Prior Phase Context
- `.planning/phases/39-ui-ux-revamp-settings-overhaul-qam-polish/39-CONTEXT.md` — Decomposed `SettingsTab` categories and Onboarding Wizard structure
- `.planning/phases/43-offline-voice-search/43-CONTEXT.md` — Recent `chords.ts`, `SettingsTab`, `QuickAccessMenu`, and `0o600`/redaction privacy conventions

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/app/overlay/DeckifyOverlay.tsx` — Existing `pointerEvents: "none"` Gamescope overlay supporting `position` corners, auto-hide, progress, and synced lyrics; extend with `tv-corner` mode and optional Canvas slot.
- `src/app/tv/TvSplitView.tsx` — Existing 10-foot docked TV Split-View mode to host Spotify Canvas (`ECO-02`).
- `py_modules/integrations/cdp/` — Existing unified CDP bridge (`client.py`, `player.py`, `cache.py`, etc.) for Spotify Canvas extraction (`ECO-02`).
- `src/core/chords.ts` — Existing 9-action `CHORD_ACTIONS` registry to add optional unbound `pocket_mode` chord (`ECO-03`).
- `py_modules/features/eco.py` — Existing handheld battery Eco-Mode governor to coordinate Canvas fallback (`ECO-02`) and Pocket Mode hints (`ECO-03`).
- `src/features/settings/PlaybackEngineCategory.tsx` & `src/features/onboarding/` — Existing surfaces for the 1-click Spotify Flatpak installer (`ECO-06`).
- `src/features/playback/DevicesTab.tsx` — Existing device hub to surface Wake-on-LAN buttons (`ECO-04`).

### Established Patterns
- All external subprocesses (`flatpak`, backlight helper, ping) MUST strip `LD_LIBRARY_PATH` (`env.pop("LD_LIBRARY_PATH", None)`).
- All outbound network calls (Webhook, MQTT, Canvas fetch) MUST use pure-stdlib Python (`urllib`, `socket`) with explicit timeouts and no external PyPI packages.
- Credentials/tokens MUST be stored `0o600` and redacted from logs and Diagnostics Zip.
- All frontend RPC calls go through `src/core/rpcClient.ts` (1:1 aligned with `RPC_SPECS` and `main.Plugin`).
- All horizontal pill/button groups MUST use `flow-children="horizontal"` (never `"row"`).
- All user-facing strings must be added across all 9 locales via `useTranslation()`.

### Integration Points
- `py_modules/features/` — New pure-stdlib modules for Pocket Mode backlight snapshot, Wake-on-LAN UDP sender, Home Assistant Webhook/MQTT emitter, and Flatpak installer runner.
- `py_modules/integrations/cdp/` — Canvas artwork lookup helper with safe fallback.
- `py_modules/contracts/rpc.py` & `src/core/rpcClient.ts` — Typed RPC contracts for TV Mini-HUD/Canvas toggles, Pocket Mode enter/exit/restore, WoL hosts/wake/ping, Webhook/MQTT config/test emit, and Flatpak detect/install/progress/cancel.
- `src/app/overlay/DeckifyOverlay.tsx`, `src/app/tv/TvSplitView.tsx`, `src/features/playback/NowPlayingTab.tsx`, `src/features/playback/DevicesTab.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/features/settings/`, and `src/features/onboarding/`.

</code_context>

<specifics>
## Specific Ideas

- Keep Spotify Canvas strictly opt-in (OFF by default) with automatic fallback to static album art on CSP/network error or Eco-Mode.
- Keep Webhook/MQTT strictly opt-in (OFF by default), LAN/RFC1918/localhost scoped by default, with `0o600` secret storage and zero leakage in logs/Diagnostics Zip.
- Keep Flatpak installation strictly in UID 1000 user space (`--user`) with `LD_LIBRARY_PATH` stripped and live cancelable progress.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 44-TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations*
*Context gathered: 2026-12-14*
