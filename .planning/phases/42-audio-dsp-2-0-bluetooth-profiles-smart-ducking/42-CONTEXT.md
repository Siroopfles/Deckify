# Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking - Context

**Gathered:** 2026-12-14
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver Phase 42 inside Deckify (`DSP-01`..`DSP-05`):
- **Phase 999.2 Equalizer (`DSP-01`):** Manual custom preamp override slider alongside automatic negative headroom, `TV / Soundbar` preset, and automatic hiding of `Deck Speakers` on non-`acp5x` hardware.
- **Bluetooth Auto-Switching Audio Profiles (`DSP-02`):** Configurable per-device Bluetooth profiles (EQ preset/bands, preamp, target volume, and latency offset) with automatic apply on connect and baseline restore on disconnect.
- **Per-Game Auto-Mute on Alt-Tab / Steam Overlay (`DSP-03`):** Configurable smooth fade-to-mute (or optional pause/resume) when an external overlay or Alt-Tab occurs, without muting when Deckify's own QAM/Expanded Modal is open.
- **Cutscene Auto-Pause (`DSP-04`):** Active game sink audio-peak detection via `parec` (only while a game is running and the feature is enabled) with configurable threshold, hysteresis, action (pause or strong duck), and auto-resume.
- **Live Audio Latency Calibration Helper (`DSP-05`):** Interactive visual pulse + audible click-test modal (`A`-tap + fine slider `-500`..`+500 ms`) applied to synced lyrics, `klyric`, and HUD timing, persisted per sink / Bluetooth profile with a global fallback.

Out of scope for Phase 42: Offline Voice Search (`VOICE-01`), TV Corner Mini-HUD / Spotify Canvas / Pocket Mode (`ECO-01`..`ECO-06`), Safe Mode Recovery (`SAFE-01`).

</domain>

<decisions>
## Implementation Decisions

### Equalizer Preamp & `TV / Soundbar` Preset (`DSP-01`)
- **D-01:** Add an **Auto / Manual toggle** with a preamp slider spanning **`-12.0 dB` to `+6.0 dB`**. Default is **Auto** (existing `compute_preamp_db(bands)` formula `-max(0.0, max(bands))`); Manual mode overrides the preamp directly in `generate_filter_chain_conf()` and live `pw-cli` updates.
- **D-02:** Use a **soft clipping warning badge** (no hard clamp) whenever `effective_preamp_db + max(bands) > 0.0 dB`, allowing users to intentionally boost quiet outputs while clearly flagging clipping risk.
- **D-03:** Automatically **hide the `Deck Speakers` preset on non-`acp5x` hardware** (e.g., Steam Machine) and make the new **`TV / Soundbar` preset** available on every system.
- **D-04:** Preamp mode/value is configurable **globally in `Settings > Audio & DSP`** and **overridable per Bluetooth audio profile (`DSP-02`)**.

### Bluetooth Auto-Switching Audio Profiles (`DSP-02`)
- **D-05:** Each Bluetooth audio profile stores **EQ (preset/bands + preamp override)**, **target volume**, and **latency offset (`DSP-05`)**. — **Reversibility:** costly — introduces persistent per-device profile schema in `SettingsV2` / SQLite coordinated across `equalizer.py`, `dock.py`, and `volume.py`.
- **D-06:** Priority order: **Per-game EQ profile overrides Bluetooth profile** (Bluetooth acts as the device baseline; game-specific EQ temporarily overrides it while the game runs).
- **D-07:** Bind profiles to a **normalized Bluetooth MAC / sink prefix** (e.g. `bluez_output.XX_XX_XX_XX_XX_XX`) rather than the full codec-suffixed sink name, so switching between A2DP/headset profiles still matches the same device.
- **D-08:** On Bluetooth disconnect, **automatically restore the saved baseline** (previous global EQ, volume, and latency offset) and show a brief toast notification on each auto-switch.
- **D-09:** Provide a **1-click `"Save current BT device as profile"`** action in `Settings > Audio & DSP` that snapshots the current EQ, preamp, volume, and latency offset into a new editable profile.

### Per-Game Auto-Mute on Alt-Tab / Steam Overlay (`DSP-03`)
- **D-10:** Default behavior is **smooth fade-to-mute via `_duck_reasons`** (no extra Spotify API calls), exposed as an **explicit setting** allowing users to switch between **Fade-to-Mute** and **Pause / Resume**.
- **D-11:** Default state is **OFF**, configurable via a **global toggle in `Settings > Audio & DSP`** plus a **per-game override in `GameEqModal.tsx` / `soundtrack.py`**.
- **D-12:** **Do NOT mute when Deckify's own QAM or Expanded Modal is open** — only trigger auto-mute on external overlays or Alt-Tab so users retain audio feedback while adjusting playback/EQ inside Deckify.

### Cutscene Auto-Pause (`DSP-04`)
- **D-13:** Default action on sustained game audio peaks is **Pause**, with a setting allowing users to choose **Pause** or **Strong Duck** (via the PipeWire fader).
- **D-14:** Use **configurable threshold, hold duration (hysteresis), and auto-resume** after game audio drops back below threshold for a quiet window, preventing false triggers from brief explosions or UI chimes.
- **D-15:** Run the `parec` audio-peak monitor **only while a game is actively running AND `DSP-04` is enabled** — zero background CPU/battery overhead outside games, and stop cleanly on game exit or suspend.

### Live Audio Latency Calibration Helper (`DSP-05`)
- **D-16:** Build an interactive **visual pulse + audible click-test** calibration helper with **`A`-button tap timing** plus a **fine-adjust slider (`-500 ms` to `+500 ms`)**.
- **D-17:** Apply the calibrated latency offset to **synced lyrics, karaoke (`klyric`), and HUD timing** (avoiding risky PipeWire sink port-latency mutations).
- **D-18:** Persist latency offsets **per sink / Bluetooth profile** (integrated with `DSP-02`, also supporting HDMI/TV sinks) with a **global fallback value**.
- **D-19:** Present the calibration helper as a **compact modal** launched from `Settings > Audio & DSP` and directly from a Bluetooth profile entry.

### Internationalization (i18n) & Live Verification
- **D-20:** Add all new Phase 42 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()` and use `flow-children="horizontal"` for all horizontal button/pill groups.
- **D-21:** Add a modular CDP verification script under `scripts/cdp-tests/` covering the Phase 42 DSP/EQ/BT/Calibration UI safely without breaking real audio settings.

### Agent's Discretion
- Exact initial 10-band curve values for the `TV / Soundbar` EQ preset (mild low-end warmth + vocal clarity suitable for TV/soundbar speakers).
- Exact `parec` RMS/peak sampling window, default dB threshold, attack/release hysteresis durations, and duck attenuation % for Cutscene Auto-Pause.
- Exact schema/storage placement for Bluetooth profiles and per-sink latency offsets (`SettingsV2` vs SQLite table in `StorageService`).
- Exact Web Audio API / pure-stdlib click synthesis approach for the Latency Calibration Helper modal.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase Requirements & Roadmap
- `.planning/ROADMAP.md` — Phase 42 scope (`DSP-01`..`DSP-05`) and Phase 999.2 follow-up context
- `.planning/REQUIREMENTS.md` — Traceability and definitions for `DSP-01`..`DSP-05`

### Project Constraints & Standards
- `GEMINI.md` — Hard platform invariants (pure-stdlib Python, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire isolation, `flow-children="horizontal"`, 9-locale i18n, live Steam Machine CDP verification rules)

### Prior Phase Context
- `.planning/phases/39-ui-ux-revamp-settings-overhaul-qam-polish/39-CONTEXT.md` — Decomposed `SettingsTab` categories (`AudioDspCategory.tsx`), 9-locale i18n convention
- `.planning/phases/40-local-music-library-multi-account-switcher/40-CONTEXT.md` — Local PipeWire player integration with EQ, ducking, and `steamwebhelper`-safe sink-input isolation
- `.planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-CONTEXT.md` — `LyricsTab` / `klyric` rendering and `DeckifyOverlay` timing invariants

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/features/equalizer.py` — Existing 10-band ISO biquad PipeWire `filter-chain` EQ (`EQ_PRESETS`, `compute_preamp_db()`, `generate_filter_chain_conf()`, live `pw-cli` updates).
- `py_modules/features/dock.py` — `classify_sink()` already detects `bluez_output.*` (`bluetooth`), `usb`, `hdmi`, `internal`, and `eq_virtual`; hotplug debounce `DOCK_HOTPLUG_DEBOUNCE_S = 1.8`.
- `py_modules/domains/playback/volume.py` — Multi-reason PipeWire volume fader (`self._duck_reasons: set[str]`) supporting game overrides and proportional attenuation.
- `py_modules/features/soundtrack.py` — Per-game profile storage with `ducking_override`, `ducking_level_override`, and crash-recovery snapshots.
- `py_modules/features/spectrum.py` — Pure-Python `parec` PipeWire capture pattern with fast `<100ms` termination.
- `src/features/settings/AudioDspCategory.tsx` — Phase 39 decomposed category hosting Equalizer, Audio Output Sinks, Dock Audio Routing, and Audio Ducking cards.
- `src/shared/components/EqBandFaders.tsx` & `src/features/soundtracks/GameEqModal.tsx` — Reusable EQ slider UI and per-game override modal.

### Established Patterns
- All external subprocesses MUST strip `LD_LIBRARY_PATH` (`env.pop("LD_LIBRARY_PATH", None)`).
- All PipeWire sink-input queries MUST explicitly exclude `steamwebhelper` and `Chromium`.
- All horizontal pill/button groups MUST use `flow-children="horizontal"` (never `"row"`).
- All frontend RPC calls go through `src/core/rpcClient.ts` (1:1 aligned with `RPC_SPECS` and `main.Plugin`).
- All user-facing strings must be added across all 9 locales via `useTranslation()`.

### Integration Points
- `py_modules/features/equalizer.py` — Add `tv_soundbar` preset, `acp5x` hardware detection, manual preamp override, and soft clipping calculation.
- `py_modules/features/dock.py` & new BT profile module — Normalized Bluetooth MAC/prefix matching, auto-apply on connect, baseline restore on disconnect, and coordination with `soundtrack.py` priority.
- `py_modules/domains/playback/volume.py` & `soundtrack.py` — Overlay/Alt-Tab auto-mute reason (`_duck_reasons`), per-game override, and Cutscene Auto-Pause trigger.
- `src/features/settings/AudioDspCategory.tsx` & `src/features/soundtracks/GameEqModal.tsx` — UI controls for preamp, BT profiles, auto-mute/cutscene settings, and latency calibration modal launcher.
- `py_modules/contracts/rpc.py` & `src/core/rpcClient.ts` — Typed RPC contracts for BT profiles CRUD, preamp config, `acp5x` capability flag, latency offsets, and cutscene/overlay controls.

</code_context>

<specifics>
## Specific Ideas

- Never mute audio when Deckify's own QAM or Expanded Modal is open during `DSP-03` Auto-Mute — users need live audio feedback when skipping tracks or tuning EQ.
- Gate the `DSP-04` `parec` peak monitor strictly to active game sessions when enabled, preserving Steam Deck battery life.
- Keep `DSP-05` latency calibration safe and deterministic by applying offsets to synced lyrics / `klyric` / HUD timing instead of mutating PipeWire sink port latencies.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 42-Audio DSP 2.0, Bluetooth Profiles & Smart Ducking*
*Context gathered: 2026-12-14*
