# Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking - Research

**Researched:** 2026-12-14
**Domain:** PipeWire DSP / Equalizer, Bluetooth audio profiles, Steam Overlay & game-state smart ducking, `parec` audio-peak detection, Web Audio AV latency calibration, Decky Plugin TypeScript/Python architecture
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Add an **Auto / Manual toggle** with a preamp slider spanning **`-12.0 dB` to `+6.0 dB`**. Default is **Auto** (existing `compute_preamp_db(bands)` formula `-max(0.0, max(bands))`); Manual mode overrides the preamp directly in `generate_filter_chain_conf()` and live `pw-cli` updates.
- **D-02:** Use a **soft clipping warning badge** (no hard clamp) whenever `effective_preamp_db + max(bands) > 0.0 dB`, allowing users to intentionally boost quiet outputs while clearly flagging clipping risk.
- **D-03:** Automatically **hide the `Deck Speakers` preset on non-`acp5x` hardware** (e.g., Steam Machine) and make the new **`TV / Soundbar` preset** available on every system.
- **D-04:** Preamp mode/value is configurable **globally in `Settings > Audio & DSP`** and **overridable per Bluetooth audio profile (`DSP-02`)**.
- **D-05:** Each Bluetooth audio profile stores **EQ (preset/bands + preamp override)**, **target volume**, and **latency offset (`DSP-05`)**. — **Reversibility:** costly — introduces persistent per-device profile schema in `SettingsV2` / SQLite coordinated across `equalizer.py`, `dock.py`, and `volume.py`.
- **D-06:** Priority order: **Per-game EQ profile overrides Bluetooth profile** (Bluetooth acts as the device baseline; game-specific EQ temporarily overrides it while the game runs).
- **D-07:** Bind profiles to a **normalized Bluetooth MAC / sink prefix** (e.g. `bluez_output.XX_XX_XX_XX_XX_XX`) rather than the full codec-suffixed sink name, so switching between A2DP/headset profiles still matches the same device.
- **D-08:** On Bluetooth disconnect, **automatically restore the saved baseline** (previous global EQ, volume, and latency offset) and show a brief toast notification on each auto-switch.
- **D-09:** Provide a **1-click `"Save current BT device as profile"`** action in `Settings > Audio & DSP` that snapshots the current EQ, preamp, volume, and latency offset into a new editable profile.
- **D-10:** Default behavior is **smooth fade-to-mute via `_duck_reasons`** (no extra Spotify API calls), exposed as an **explicit setting** allowing users to switch between **Fade-to-Mute** and **Pause / Resume**.
- **D-11:** Default state is **OFF**, configurable via a **global toggle in `Settings > Audio & DSP`** plus a **per-game override in `GameEqModal.tsx` / `soundtrack.py`**.
- **D-12:** **Do NOT mute when Deckify's own QAM or Expanded Modal is open** — only trigger auto-mute on external overlays or Alt-Tab so users retain audio feedback while adjusting playback/EQ inside Deckify.
- **D-13:** Default action on sustained game audio peaks is **Pause**, with a setting allowing users to choose **Pause** or **Strong Duck** (via the PipeWire fader).
- **D-14:** Use **configurable threshold, hold duration (hysteresis), and auto-resume** after game audio drops back below threshold for a quiet window, preventing false triggers from brief explosions or UI chimes.
- **D-15:** Run the `parec` audio-peak monitor **only while a game is actively running AND `DSP-04` is enabled** — zero background CPU/battery overhead outside games, and stop cleanly on game exit or suspend.
- **D-16:** Build an interactive **visual pulse + audible click-test** calibration helper with **`A`-button tap timing** plus a **fine-adjust slider (`-500 ms` to `+500 ms`)**.
- **D-17:** Apply the calibrated latency offset to **synced lyrics, karaoke (`klyric`), and HUD timing** (avoiding risky PipeWire sink port-latency mutations).
- **D-18:** Persist latency offsets **per sink / Bluetooth profile** (integrated with `DSP-02`, also supporting HDMI/TV sinks) with a **global fallback value**.
- **D-19:** Present the calibration helper as a **compact modal** launched from `Settings > Audio & DSP` and directly from a Bluetooth profile entry.
- **D-20:** Add all new Phase 42 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()` and use `flow-children="horizontal"` for all horizontal button/pill groups.
- **D-21:** Add a modular CDP verification script under `scripts/cdp-tests/` covering the Phase 42 DSP/EQ/BT/Calibration UI safely without breaking real audio settings.

### Agent's Discretion
- Exact initial 10-band curve values for the `TV / Soundbar` EQ preset (mild low-end warmth + vocal clarity suitable for TV/soundbar speakers).
- Exact `parec` RMS/peak sampling window, default dB threshold, attack/release hysteresis durations, and duck attenuation % for Cutscene Auto-Pause.
- Exact schema/storage placement for Bluetooth profiles and per-sink latency offsets (`SettingsV2` vs SQLite table in `StorageService`).
- Exact Web Audio API / pure-stdlib click synthesis approach for the Latency Calibration Helper modal.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| DSP-01 | Phase 999.2 Equalizer — manual custom preamp override slider in `SettingsTab`, `TV / Soundbar` preset, and automatic hide/replace of `Deck Speakers` on non-`acp5x` hardware. | `py_modules/features/equalizer.py` (`EQ_PRESETS`, `compute_preamp_db`, `generate_filter_chain_conf`, `build_pw_cli_params`), `py_modules/features/dock.py:599` (`has_internal_acp5x`), `src/features/settings/settingsCards.tsx:50-62,1399-1435`, `src/shared/components/EqBandFaders.tsx`. |
| DSP-02 | Configurable per-device Bluetooth Auto-Switching Audio Profiles (EQ/volume profile bound to Bluetooth device). | `py_modules/features/dock.py` (`classify_sink`, `_handle_sink_transitions`, `DOCK_HOTPLUG_DEBOUNCE_S`), normalized MAC prefix matching, `EqualizerManager` baseline vs ephemeral game override priority, `SettingsV2.audio` schema. |
| DSP-03 | Per-Game Auto-Mute on Alt-Tab / Steam Overlay toggle. | `SteamClient.Overlay.RegisterForOverlayActivated` already wired in `src/app/overlay/DeckifyOverlayWrapper.tsx:60`; `runtimeState.bigOpen` in `src/core/pluginRuntime.tsx:35` (add `qamOpen` tracking); `VolumeFader._duck_reasons` (`"overlay"`) in `py_modules/domains/playback/volume.py:281`; per-game override in `py_modules/features/soundtrack.py`. |
| DSP-04 | Cutscene Auto-Pause via active game sink audio-peak detection (configurable threshold & action). | Pure-stdlib `parec` capture pattern in `py_modules/features/spectrum.py:194-276` (with `LD_LIBRARY_PATH` stripping and `<100ms` termination), targeting **game** sink-inputs while strictly excluding `steamwebhelper`, `Chromium`, `librespot`, and `deckify_eq_out`. |
| DSP-05 | Live Audio Latency Calibration Helper for Bluetooth / TV AV sync. | `computeEffectiveLyricPosMs()` in `src/app/overlay/DeckifyOverlay.tsx:119-129`, `LyricsTab.tsx` karaoke (`klyric`) word timing, Web Audio API oscillator click + visual pulse modal, per-sink/BT profile persistence with global fallback. |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Pure-stdlib Python backend:** No third-party pip packages in `py_modules/`. All RMS/dBFS math, MAC normalization, and JSON/SQLite logic use Python stdlib only (`math`, `re`, `struct`, `asyncio`, `subprocess`).
- **`LD_LIBRARY_PATH` stripping:** Mandatory before spawning any external subprocess (`pactl`, `pw-cli`, `pw-dump`, `parec`, `pipewire`). Use `_build_deck_command()` and `env.pop("LD_LIBRARY_PATH", None)`.
- **`steamwebhelper` / `Chromium` PipeWire isolation:** Never inspect, mute, or capture `steamwebhelper` or `Chromium` sink-inputs.
- **Decky sandbox safety (`__name__ == "_"`):** Use `sys.modules.get(__name__)` when needed; never rely on `sys.modules[__name__]`.
- **Steam CEF CSP & D-pad navigation:** Horizontal pill/button groups MUST use `flow-children="horizontal"` (never `"row"`). No raw `https://i.scdn.co/` URLs.
- **9-locale i18n:** Add all new user-facing strings to all 9 locales in `src/i18n/locales/` (`de.ts`, `en.ts`, `es.ts`, `fr.ts`, `ja.ts`, `ko.ts`, `nl.ts`, `pt-BR.ts`, `zh-CN.ts`).
- **Typed RPC contract alignment:** `py_modules/contracts/rpc.py` (`RPC_SPECS`), `main.Plugin`, and `src/core/rpcClient.ts` must stay 1:1 aligned; regenerate generated TS/Valibot/meta files via `pnpm run codegen` and verify with `pnpm run codegen:check`.
- **Zero relaxed CI thresholds:** Preserve `ruff`, `mypy strict`, `vitest.config.ts`, `pytest`, bundle budget, and ESLint gates.

## Summary

Phase 42 extends Deckify's existing PipeWire audio stack across five tightly connected capabilities: manual preamp override + `TV / Soundbar` preset + `acp5x`-gated `Deck Speakers` hiding (`DSP-01`), per-device Bluetooth audio profiles with baseline restoration (`DSP-02`), overlay/Alt-Tab auto-mute respecting Deckify's own QAM and Expanded Modal (`DSP-03`), lifecycle-gated game-audio peak cutscene auto-pause (`DSP-04`), and a live AV latency calibration modal feeding synced lyrics, `klyric`, and HUD timing (`DSP-05`).

Every single foundational building block already exists in the codebase:
- `EqualizerManager` (`py_modules/features/equalizer.py`) already has `EQ_PRESETS`, `compute_preamp_db()`, `generate_filter_chain_conf()`, `build_pw_cli_params()`, and ephemeral game overrides.
- `DockAudioSwitcher` (`py_modules/features/dock.py`) already has `classify_sink()`, `has_internal_acp5x` detection (line 599), hotplug debouncing (`DOCK_HOTPLUG_DEBOUNCE_S = 1.8`), and sink-transition tracking (`_handle_sink_transitions()`).
- `VolumeFader` (`py_modules/domains/playback/volume.py`) already coordinates multi-reason PipeWire ducking via `self._duck_reasons: set[str]`.
- `DeckifyOverlayWrapper` (`src/app/overlay/DeckifyOverlayWrapper.tsx:60`) **already registers `SteamClient.Overlay.RegisterForOverlayActivated`**, and `runtimeState.bigOpen` (`src/core/pluginRuntime.tsx:35`) tracks the Expanded Modal.
- `SpectrumAnalyzer` (`py_modules/features/spectrum.py`) already implements the exact pure-Python `parec` capture + `<100ms` termination pattern needed for `DSP-04`.
- `DeckifyOverlay.tsx:119-129` already centralizes lyric timestamp calculation in `computeEffectiveLyricPosMs()`.

**Primary recommendation:** Store the new Phase 42 settings and bounded per-device Bluetooth profile / per-sink latency maps directly inside `SettingsV2.audio` (`py_modules/contracts/settings.py`) rather than introducing a SQLite v5 migration, keeping `backup.py`, `settings_rpc.py`, and existing `test_storage_v4.py` (`SCHEMA_VERSION == 4`) intact with minimal cross-layer churn.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| EQ manual preamp override, `tv_soundbar` preset, soft-clip calculation (`DSP-01`) | API / Backend (`equalizer.py`) | Browser / Client (`settingsCards.tsx`, `GameEqModal.tsx`) | PipeWire `filter-chain` config & live `pw-cli` updates execute in UID 1000 backend; UI displays controls & warning badge. |
| `acp5x` hardware detection (`DSP-01`) | API / Backend (`dock.py` / `volume.py`) | Browser / Client (`settingsCards.tsx`, `GameEqModal.tsx`) | Requires `pactl list sinks` inspection on host; exposed as capability flag (`has_acp5x`) to UI. |
| Bluetooth profile matching, auto-apply & baseline restore (`DSP-02`) | API / Backend (`dock.py` + new `bluetooth_profiles.py`) | Browser / Client (`AudioDspCategory.tsx`) | Hotplug events come from `pactl subscribe` in backend; priority coordination with `EqualizerManager` and `VolumeFader` must be atomic. |
| Steam Overlay / Alt-Tab detection (`DSP-03`) | Browser / Client (`DeckifyOverlayWrapper.tsx`, `pluginRuntime.tsx`) | API / Backend (`volume.py`, `soundtrack.py`) | `SteamClient.Overlay.RegisterForOverlayActivated` and Deckify modal/QAM open flags exist only in CEF frontend; backend executes duck/pause. |
| Cutscene Auto-Pause `parec` peak monitor (`DSP-04`) | API / Backend (new `cutscene.py`) | API / Backend (`soundtrack.py`, `volume.py`) | Host PipeWire `parec` capture must run in backend with `LD_LIBRARY_PATH` stripped and lifecycle-gated by `SoundtrackManager`. |
| Latency calibration click-test & tap timing (`DSP-05`) | Browser / Client (new `LatencyCalibrationModal.tsx`) | API / Backend (`settings_rpc.py`, `bluetooth_profiles.py`) | Sub-frame visual pulse + Web Audio click timing requires browser rendering loop; backend persists per-sink/BT profile offset. |
| Latency offset application (`DSP-05`) | Browser / Client (`DeckifyOverlay.tsx`, `LyricsTab.tsx`) | — | Per D-17, offset adjusts synced lyrics, `klyric`, and HUD timing directly — no PipeWire sink port-latency mutation. |

## Standard Stack

No new external npm or PyPI packages are required. Phase 42 is implemented 100% with the existing repository stack.

### Core (Existing In-Repo)
| Component | Version / Source | Purpose | Why Standard |
|-----------|-----------------|---------|--------------|
| Python stdlib (`asyncio`, `subprocess`, `struct`, `math`, `re`) | Python 3.11+ (3.13.13 local) | `parec` peak RMS/dBFS, BT MAC normalization, PipeWire `pw-cli`/`pactl` | Mandated by `GEMINI.md` pure-stdlib invariant `[VERIFIED: GEMINI.md:129]` |
| `pipewire` / `pactl` / `pw-cli` / `pw-dump` / `parec` | Host SteamOS | Real-time EQ filter-chain, sink switching, volume fader, game-audio peak capture | Already used in `equalizer.py`, `dock.py`, `volume.py`, `spectrum.py` |
| React 19 / `@decky/ui` 4.11.1 / `@decky/api` 1.1.3 | `package.json` | Settings cards, modals, D-pad spatial navigation, RPC events | Existing plugin UI stack `[VERIFIED: package.json:37,59]` |
| Web Audio API (`AudioContext`, `OscillatorNode`, `GainNode`) | Chromium CEF built-in | Click-test tone synthesis for Latency Calibration Helper modal | Zero-dependency, low-latency, safe fallback to visual-only if suspended `[ASSUMED]` |
| `valibot` 1.5.0 + `scripts/codegen.py` | `package.json` | Generated TS types, validators, and `SETTINGS_META` | Existing contract SSOT pipeline `[VERIFIED: package.json:12-13,64]` |

### Package Legitimacy Audit
Not applicable — **no external packages are installed** in Phase 42.

## Architecture Patterns

### System Architecture Diagram

```text
[Steam Client CEF]
  ├── SteamClient.Overlay.RegisterForOverlayActivated ──┐
  ├── runtimeState.bigOpen / runtimeState.qamOpen ──────┼──(suppress if Deckify UI open)──► RPC: set_overlay_muted / trigger_ducking("overlay")
  ├── Settings > Audio & DSP (AudioDspCategory.tsx) ────┼──► RPC: settings / BT profiles / preamp / latency
  ├── GameEqModal.tsx ──────────────────────────────────┼──► RPC: save_game_soundtrack_profile (auto_mute_overlay_override)
  └── LatencyCalibrationModal.tsx (Web Audio + pulse) ──┘
                                                                          │
                                                                          ▼
[Python Backend (UID 1000)]
  ├── settings_rpc.py / contracts/settings.py (SettingsV2.audio)
  ├── DockAudioSwitcher (dock.py)
  │     └── pactl subscribe ─► debounce(1.8s) ─► normalize_bt_mac(sink)
  │                                                ├── connect ─► snapshot baseline ─► apply BT profile (EQ + preamp + vol + latency)
  │                                                └── disconnect ─► restore baseline + emit toast event
  ├── EqualizerManager (equalizer.py)
  │     ├── Priority: Game Ephemeral EQ  >  BT Profile EQ  >  Global EQ
  │     └── Preamp: Auto (-max(0, max(bands))) | Manual (-12.0..+6.0 dB) ─► generate_filter_chain_conf + pw-cli
  ├── SoundtrackManager (soundtrack.py)
  │     └── Game launch/exit ─► manages ephemeral EQ, VolumeFader game override, and gates CutsceneDetector
  ├── CutsceneDetector (new py_modules/features/cutscene.py)
  │     └── ONLY when (game running && enabled) ─► parec (game sink-input only, excl. steamwebhelper/Chromium/librespot)
  │                                                 └─► RMS dBFS > threshold for hold_ms ─► Pause OR VolumeFader duck("cutscene")
  └── VolumeFader (volume.py)
        └── _duck_reasons: {"game", "voice", "overlay", "cutscene"} ─► cosine-eased pactl sink-input volume
                                                                          │
                                                                          ▼
[DeckifyOverlay.tsx & LyricsTab.tsx]
  └── effectivePosMs = anchor.posMs + elapsed + globalLyricsOffset - trackOffset + activeSinkLatencyOffsetMs
```

### Key Codebase Facts Verified This Session

1. **EQ Presets & Preamp (`py_modules/features/equalizer.py:40-48,76-88,100-104,202-209`)**
   Verbatim `EQ_PRESETS` from `py_modules/features/equalizer.py:40-48`:
   ```python
   EQ_PRESETS: dict[str, list[float]] = {
       "flat": [0.0] * 10,
       "bass": [5.0, 6.0, 4.5, 2.0, 0.0, 0.0, 0.5, 1.0, 1.5, 1.0],
       "vocal": [-2.0, -1.5, -1.0, 0.0, 1.5, 3.5, 4.5, 3.5, 1.5, 0.0],
       "gaming": [2.5, 2.0, 0.5, -2.5, -3.5, -3.0, -1.5, 1.0, 2.5, 2.0],
       "deck_speakers": [0.0, 1.5, 4.0, 2.5, -2.0, 0.0, 1.5, 3.0, 3.5, 2.0],
       "late_night": [4.0, 3.5, 2.0, 0.0, -0.5, -1.0, -1.5, -1.0, 2.0, 3.0],
       "custom": [0.0] * 10,
   }
   ```
   - `compute_preamp_db(bands)` (`py_modules/features/equalizer.py:76-83`) currently returns `-max_gain` if `max_gain > 0.0`, else `0.0`.
   - `_compute_preamp_mult(bands)` (`py_modules/features/equalizer.py:86-88`) calls `compute_preamp_db(bands)` directly without mode/override args. Extend with `preamp_mode: str = "auto", preamp_db: float | None = None` and pass through from `generate_filter_chain_conf()` (line 100) and `build_pw_cli_params()` (line 202).
   - Recommended `tv_soundbar` curve (mild low-end warmth + dialog clarity + smooth treble, Agent's Discretion):
     `"tv_soundbar": [2.5, 3.0, 2.0, 0.5, 0.0, 1.5, 2.5, 2.0, 1.0, 0.5]`
   - Soft clipping warning formula (`D-02`): `effective_preamp_db + max(bands) > 0.0` (compute both backend helper and frontend display without hard-clamping).
   - `EqualizerPreset` literals MUST be updated in **both** `py_modules/contracts/settings.py:81-87` and `src/contracts/types.ts:64` (plus `pnpm run codegen`).
   - Existing unit test `tests/unit/test_equalizer.py:39-43` asserts exact keys of `EQ_PRESETS` and must be updated to include `"tv_soundbar"`.

2. **`acp5x` Hardware Detection (`py_modules/features/dock.py:599`)**
   Verbatim line from `py_modules/features/dock.py:599`:
   ```python
   has_internal_acp5x = any("acp5x" in str(s.get("name", "")).lower() for s in sink_list)
   ```
   Reuse this exact helper logic in `get_audio_sinks()` (or expose `has_acp5x: bool` on `get_audio_sinks` response and/or `get_tv_hardware_context()`). In `settingsCards.tsx:50-62` and `GameEqModal.tsx:31-44`, hide `{ id: "deck_speakers" }` when `hasAcp5x === false`, while always showing `{ id: "tv_soundbar", label: "TV / Soundbar" }`. Note: default to showing `deck_speakers` only when `hasAcp5x !== false`? Safer during loading: show `tv_soundbar` always, hide `deck_speakers` strictly when `hasAcp5x === false` (explicitly reported by backend).

3. **Bluetooth Normalized MAC Prefix (`DSP-02`, D-07)**
   `py_modules/features/dock.py:21-34` already classifies `bluez_output.*` as `"bluetooth"`:
   ```python
   if name.startswith("bluez_output."):
       return "bluetooth"
   ```
   Add a pure helper:
   ```python
   _BT_PREFIX_RE = re.compile(r"^(bluez_output\.[0-9A-Fa-f]{2}(?:_[0-9A-Fa-f]{2}){5})")

   def normalize_bt_sink_prefix(sink_name: str | None) -> str | None:
       if not sink_name or not isinstance(sink_name, str):
           return None
       m = _BT_PREFIX_RE.match(sink_name.strip())
       return m.group(1).upper().replace("BLUEZ_OUTPUT.", "bluez_output.") if m else None
   ```
   This guarantees `bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink`, `bluez_output.AA_BB_CC_DD_EE_FF.headset-head-unit`, and `bluez_output.AA_BB_CC_DD_EE_FF.1` all map to the identical key `bluez_output.AA_BB_CC_DD_EE_FF`.

4. **Priority Order & Baseline Restore (`DSP-02`, D-06, D-08)**
   - **Priority:** `Per-game EQ override` > `Bluetooth profile` > `Global EQ`.
   - Keep `EqualizerManager._bt_baseline_preset` / `_bt_baseline_bands` / `_bt_baseline_preamp_mode` / `_bt_baseline_preamp_db` (or manage inside `BluetoothProfileManager`) separate from `_ephemeral_*` (game override).
   - When a BT profile activates:
     - Snapshot current global EQ/preamp/volume/latency into `_saved_baseline` (only once per BT session — never overwrite the baseline if switching between two BT codecs of the same device).
     - If a game ephemeral EQ override is **not** active, apply the BT profile EQ/preamp immediately.
     - If a game ephemeral EQ override **is** active, leave game EQ active and only update the fallback target so `clear_ephemeral_override()` on game exit restores the BT profile EQ instead of the pre-BT global EQ.
   - When the BT sink disconnects: restore `_saved_baseline` (EQ, preamp, volume, latency offset) and emit `bt_audio_profile_switched` event for a Decky toast notification.

5. **Steam Overlay / Alt-Tab Detection (`DSP-03`, D-10..D-12)**
   Already present in the codebase:
   - `src/app/overlay/DeckifyOverlayWrapper.tsx:60`: `win?.SteamClient?.Overlay?.RegisterForOverlayActivated((pid, appId, active) => ...)` `[VERIFIED: src/app/overlay/DeckifyOverlayWrapper.tsx:60-68]`
   - `src/core/pluginRuntime.tsx:35`: `runtimeState.bigOpen` tracks Expanded Modal visibility `[VERIFIED: src/core/pluginRuntime.tsx:35,109]`
   - **Missing piece for D-12:** Track `runtimeState.qamOpen` (via a lightweight `useEffect` mount/unmount in the QAM component) so `DSP-03` skips muting whenever `runtimeState.bigOpen || runtimeState.qamOpen` is `true`!
   - Also keep in mind: if Steam's overlay activates *because* the user opened the QAM to control Deckify, `qamOpen` becomes `true` shortly after (or before) `RegisterForOverlayActivated(..., true)`. Adding a tiny grace debounce (e.g. 150–250 ms) before firing auto-mute prevents a false mute blip when opening Deckify's own QAM!
   - On `VolumeFader._compute_target_sink_volume()` (`py_modules/domains/playback/volume.py:356-390`):
     - If `"overlay" in self._duck_reasons`: return `0.0` (smooth cosine fade-to-mute via existing `fade_to`).
     - If `"cutscene" in self._duck_reasons`: apply strong duck (e.g. `0.10` factor = 90% attenuation, configurable) combined with `min(...)` against game/voice duck factors.
     - Note: check `self._sleep_locked` guard first (existing pattern in `volume.py:418,453`).

6. **Game Sink-Input Audio-Peak Detection (`DSP-04`, D-13..D-15)**
   Reuse `py_modules/features/spectrum.py`'s exact subprocess pattern:
   - `shutil.which("parec")` check (`spectrum.py:235`)
   - `_build_deck_command([...])` + `env.pop("LD_LIBRARY_PATH", None)` (`spectrum.py:261-269`)
   - `_terminate_proc()` deterministic `<100ms` shutdown: `SIGTERM` (50ms) then `SIGKILL` (40ms) (`spectrum.py:194-210`).
   - **Crucial difference:** `resolve_game_sink_input_ids(pactl_stdout, exclude_pids)` must explicitly **EXCLUDE**:
     - `steamwebhelper` and `Chromium` (`GEMINI.md` hard invariant!)
     - `librespot` / `spotify` / `spotify_client` (and plugin player PIDs)
     - `deckify_eq_out` / `effect_output.deckify_eq` / `deckify_eq_sink`
     - `parec` itself
   - Pure-stdlib RMS → dBFS calculation on 16-bit LE mono PCM (`--rate=16000 --channels=1 --format=s16le --latency-msec=60`):
     - Window: 1600 samples (~100 ms, 3200 bytes) — very low CPU on Steam Deck.
     - `rms = math.sqrt(sum(s * s for s in samples) / len(samples)) / 32768.0`
     - `dbfs = 20.0 * math.log10(max(rms, 1e-6))`
   - Hysteresis state machine defaults (Agent's Discretion):
     - `cutscene_threshold_db`: default `-22.0 dB` (range `-48.0`..`-6.0 dB`)
     - `cutscene_hold_ms`: default `1500 ms` (range `500`..`5000 ms`) — must stay above threshold continuously before triggering
     - `cutscene_resume_ms`: default `2500 ms` (range `1000`..`10000 ms`) — quiet window before auto-resuming
     - `cutscene_action`: `"pause"` (default) or `"duck"`
     - `cutscene_duck_pct`: default `85` (% attenuation, i.e. 15% volume floor)
   - Track `self._paused_by_cutscene: bool` so auto-resume **only** resumes playback if Deckify itself paused it (never override a manual user pause!).

7. **Latency Offset Integration (`DSP-05`, D-16..D-19)**
   Verbatim from `src/app/overlay/DeckifyOverlay.tsx:119-129`:
   ```ts
   function computeEffectiveLyricPosMs(
     anchor: { posMs: number; atMs: number },
     lyricsOffsetMs: number,
     trackLyricsOffsetMs: number,
   ): number {
     const rawGlobal = Number.isFinite(lyricsOffsetMs) ? lyricsOffsetMs : 0;
     const clampedGlobal = Math.min(2000, Math.max(-2000, rawGlobal));
     const rawTrack = Number.isFinite(trackLyricsOffsetMs) ? trackLyricsOffsetMs : 0;
     const clampedTrack = Math.min(10000, Math.max(-10000, rawTrack));
     return anchor.posMs + Math.max(0, Date.now() - anchor.atMs) + clampedGlobal - clampedTrack;
   }
   ```
   - Add `sinkLatencyOffsetMs` (clamped `-500..+500 ms`) resolved as: `activeBtProfile.latency_offset_ms ?? sink_latency_offsets[activeSinkKey] ?? audio_latency_offset_ms ?? 0`.
   - Apply the same resolved offset inside `LyricsTab.tsx` (both line index lookup and `klyric` word highlighting) and `DeckifyOverlay.tsx`.
   - Sign convention: positive latency (e.g., `+180 ms` Bluetooth delay) delays lyrics/HUD display relative to `librespot` clock (i.e. subtract `sinkLatencyOffsetMs` from effective position so lyrics wait for the delayed audio to reach the ears!).

### Recommended Storage Schema (`SettingsV2.audio` — Avoids SQLite v5 Bump)

`tests/unit/test_storage_v4.py:148` explicitly asserts `SCHEMA_VERSION == 4`. Because BT profiles and per-sink latency offsets are small, user-curated config maps (typically 1–10 devices), adding them to `AudioSettings` in `py_modules/contracts/settings.py` gives free backup/restore, `SETTINGS_META` bounds, and zero SQLite migration risk:

- `eq_preamp_mode: Literal["auto", "manual"] = "auto"`
- `eq_preamp_db: float = 0.0` (`min=-12.0, max=6.0, step=0.5`)
- `bluetooth_audio_profiles: dict[str, dict[str, Any]] = field(default_factory=dict)` — keyed by normalized prefix `bluez_output.XX_XX_XX_XX_XX_XX`
- `audio_latency_offset_ms: int = 0` (`min=-500, max=500, step=10`)
- `sink_latency_offsets: dict[str, int] = field(default_factory=dict)` — keyed by sink name or normalized BT prefix
- `auto_mute_on_overlay: bool = False`
- `auto_mute_action: Literal["fade_mute", "pause"] = "fade_mute"`
- `cutscene_auto_pause_enabled: bool = False`
- `cutscene_action: Literal["pause", "duck"] = "pause"`
- `cutscene_threshold_db: float = -22.0` (`min=-48.0, max=-6.0, step=1.0`)
- `cutscene_hold_ms: int = 1500` (`min=500, max=5000, step=100`)
- `cutscene_resume_ms: int = 2500` (`min=1000, max=10000, step=250`)
- `cutscene_duck_pct: int = 85` (`min=50, max=95, step=5`)

Per-game override in `py_modules/features/soundtrack.py`:
- Add `"auto_mute_overlay_override": None` (`bool | None`) to `_PROFILE_DEFAULTS` and `_sanitize_profile()`.

### Anti-Patterns to Avoid
- **Never** mutate PipeWire sink port latencies (`node.latency` / `port.latency`) for `DSP-05` — explicitly forbidden by D-17.
- **Never** send Spotify Web API `pause`/`play` calls on rapid overlay toggles when `auto_mute_action == "fade_mute"` — use local PipeWire `VolumeFader._duck_reasons` (`D-10`).
- **Never** run `parec` in the background when no game is running or when `DSP-04` is disabled (`D-15`).
- **Never** match Bluetooth profiles by full codec-suffixed sink name (breaks when switching A2DP ↔ HSP/HFP).
- **Never** use `flow-children="row"` in any new component (`GEMINI.md` invariant).
- **Never** leave `tests/unit/test_equalizer.py` expecting only 7 presets after adding `tv_soundbar`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| PipeWire EQ filtering | Custom Python DSP biquad loop | `EqualizerManager` (`pipewire -c filter-chain`) | Already hardware-isolated with live `pw-cli` updates and crash recovery. |
| Smooth volume fade-to-mute | Custom `pactl` loop | `VolumeFader._duck_reasons` + `fade_to()` | Already implements cosine easing, sleep-lock priority, and sink-input caching. |
| `parec` capture lifecycle | Ad-hoc `Popen` wrapper | Pattern from `SpectrumAnalyzer` (`spectrum.py`) | Already handles `LD_LIBRARY_PATH` stripping, `shutil.which`, and `<100ms` SIGTERM/SIGKILL. |
| Sink hotplug monitoring | Polling `pactl list sinks` | `DockAudioSwitcher._monitor_loop()` (`pactl subscribe`) | Already event-driven with `1.8s` debounce and exponential backoff. |
| Settings bounds & TS types | Hand-edited `settingsMeta.ts` / `validators.ts` | `py_modules/contracts/settings.py` + `pnpm run codegen` | SSOT enforced by `pnpm run codegen:check`. |

## Common Pitfalls

### Pitfall 1: False Mute When Opening Deckify QAM
**What goes wrong:** Pressing the Steam QAM button triggers `SteamClient.Overlay.RegisterForOverlayActivated(..., true)` before/as Deckify's QAM mounts, muting music while the user tries to adjust EQ or skip tracks.
**How to avoid:** Track `runtimeState.qamOpen` (mount/unmount in QAM root) alongside `runtimeState.bigOpen`, and add a short debounce (200 ms) before emitting auto-mute so Deckify's own QAM opening cancels the mute trigger.

### Pitfall 2: `parec` Capturing `steamwebhelper` or `librespot` Audio (`DSP-04`)
**What goes wrong:** If `CutsceneDetector` attaches to the wrong sink-input or default monitor, Steam UI click sounds or Spotify music itself can trigger "cutscene detected" in a feedback loop!
**How to avoid:** Parse `pactl list sink-inputs` and explicitly exclude `steamwebhelper`, `Chromium`, `librespot`, `spotify`, `deckify_eq_out`, and `parec`. Only monitor sink-inputs belonging to other active applications while a game is running.

### Pitfall 3: Bluetooth Profile Overwriting Game EQ Override (`DSP-02`)
**What goes wrong:** Reconnecting a BT headset while a game with custom EQ is running resets the game's EQ back to the BT profile.
**How to avoid:** Respect `D-06` strictly: check `eq_mgr.has_ephemeral_override` before calling `apply_preset()`; store the BT profile as the fallback baseline so game exit restores it.

### Pitfall 4: Codec Suffix Mismatch on Bluetooth Reconnect (`DSP-02`)
**What goes wrong:** A profile saved while on `bluez_output.XX_XX_XX_XX_XX_XX.a2dp-sink` fails to match when the device reconnects as `.headset-head-unit`.
**How to avoid:** Always normalize through `normalize_bt_sink_prefix()` before storing, looking up, or matching profiles.

### Pitfall 5: `codegen:check` / `rpcClient` Drift
**What goes wrong:** Adding new settings fields or RPC methods directly in TS or `main.py` breaks CI contract checks.
**How to avoid:** Update `py_modules/contracts/settings.py` and `py_modules/contracts/rpc.py` first, run `pnpm run codegen`, and keep `RPC_SPECS`, `main.Plugin`, and `src/core/rpcClient.ts` 1:1 aligned.

### Pitfall 6: Preamp Sign / Latency Sign Inversion
**What goes wrong:** Adding `+latencyOffsetMs` instead of subtracting it makes lyrics appear *earlier* on high-latency Bluetooth headsets instead of waiting for delayed audio.
**How to avoid:** Write explicit unit tests verifying that positive latency offset (`+200 ms`) delays lyric line advancement by 200 ms, and manual preamp `+3.0 dB` with a `+4.0 dB` band flags `clipping_warning = True` (`3.0 + 4.0 = +7.0 > 0.0`).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Build, Vitest, ESLint, codegen | ✓ | v26.3.1 | — |
| pnpm | Package scripts | ✓ | 9.15.9 | — |
| Python 3 | Backend tests & codegen | ✓ | 3.13.13 | — |
| `parec` / `pactl` / `pw-cli` | Runtime on SteamOS / Steam Machine | Host only (mocked in unit tests) | SteamOS 3.5+ | Graceful no-op when `shutil.which("parec") is None` |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Python Test Runner | `python3 -m pytest` (unit & contract suites) |
| Frontend Test Runner | `pnpm exec vitest run` (Vitest 5.1.0) |
| Contract Codegen Check | `pnpm run codegen:check` |
| Typecheck / Lint / Build / Bundle | `pnpm run typecheck`, `pnpm run lint`, `pnpm run build`, `pnpm run check:bundle` |
| Live Steam Machine CDP Suite | `scripts/cdp-tests/22-phase42-audio-dsp.mjs` + `pnpm run cdp:bundle` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| DSP-01 | `tv_soundbar` preset, manual preamp override (`-12`..`+6 dB`), soft clip warning, `acp5x` detection | unit | `python3 -m pytest tests/unit/test_equalizer.py -x` | ✅ (extend) |
| DSP-01 | Settings preamp toggle/slider, clip badge, `Deck Speakers` hide on non-`acp5x` | unit | `pnpm exec vitest run src/features/settings/SettingsTab.test.tsx` | ✅ (extend) |
| DSP-02 | BT MAC normalization, profile CRUD, auto-apply on connect, baseline restore on disconnect, game>BT priority | unit | `python3 -m pytest tests/unit/test_bluetooth_profiles.py -x` | ❌ Wave 0 |
| DSP-03 | Overlay `_duck_reasons` mute vs pause/resume, per-game override, QAM/Expanded Modal suppression | unit | `python3 -m pytest tests/unit/test_overlay_automute.py -x` | ❌ Wave 0 |
| DSP-04 | `parec` game sink-input filtering (excl. `steamwebhelper`/`Chromium`/`librespot`), RMS dBFS, hysteresis, auto-resume | unit | `python3 -m pytest tests/unit/test_cutscene_detector.py -x` | ❌ Wave 0 |
| DSP-05 | Latency offset sign/clamping in `DeckifyOverlay` & `LyricsTab`, tap-timing calculation, BT profile fallback | unit | `pnpm exec vitest run src/features/settings/LatencyCalibrationModal.test.tsx` | ❌ Wave 0 |
| ALL | RPC & SettingsV2 contract alignment | contract | `pnpm run codegen:check && python3 -m pytest tests/contract -x` | ✅ |
| ALL | Full frontend bundle & read-only CDP smoke verification | build / cdp | `pnpm run typecheck && pnpm run lint && pnpm run build && pnpm run check:bundle && pnpm run cdp:bundle` | ✅ (add `22-phase42-audio-dsp.mjs`) |

### Sampling Rate
- **Per task commit:** Targeted `python3 -m pytest tests/unit/test_<module>.py -x` or `pnpm exec vitest run <file>`
- **Per wave merge:** `pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm run build && pnpm run check:bundle`
- **Phase gate:** Full unit/contract/vitest suites green + `22-phase42-audio-dsp.mjs` read-only CDP module bundled and verified.

### Wave 0 Gaps
- [ ] `tests/unit/test_bluetooth_profiles.py` — covers `DSP-02`
- [ ] `tests/unit/test_overlay_automute.py` — covers `DSP-03`
- [ ] `tests/unit/test_cutscene_detector.py` — covers `DSP-04`
- [ ] `src/features/settings/LatencyCalibrationModal.test.tsx` — covers `DSP-05`
- [ ] `scripts/cdp-tests/22-phase42-audio-dsp.mjs` — read-only Phase 42 CDP verification (`D-21`)

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | No auth/token changes in Phase 42 |
| V3 Session Management | no | No session changes |
| V4 Access Control | no | Local UID 1000 user settings only |
| V5 Input Validation | yes | Validate sink names (`_is_valid_sink_name`), BT MAC prefixes (`_BT_PREFIX_RE`), numeric bounds via `SETTINGS_META` & `clamp_eq_bands`, clamp preamp `-12.0..+6.0` and latency `-500..+500 ms` |
| V6 Cryptography | no | No cryptographic operations |

### Known Threat Patterns for Subprocess / PipeWire Stack
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Command / config injection via crafted sink name or BT profile key | Tampering | Strict regex allowlist `_BT_PREFIX_RE` and `_is_valid_sink_name()`, always pass argv list (`shell=False`) to `subprocess` |
| Hostile `LD_LIBRARY_PATH` poisoning system binaries | Elevation / Tampering | `env.pop("LD_LIBRARY_PATH", None)` before every `pactl`, `pw-cli`, `pw-dump`, `parec`, `pipewire` call |
| Orphaned `parec` background process draining battery / CPU | Denial of Service | Strict game-lifecycle gating (`D-15`) + `<100ms` SIGTERM/SIGKILL teardown on exit/unload |
| Accidental muting of Steam GamepadUI system sounds | Availability | Explicit exclusion of `steamwebhelper` and `Chromium` in all sink-input queries |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Web Audio API (`AudioContext`, `OscillatorNode`, `GainNode`) works inside SteamOS GamepadUI CEF for short click-test tones. | Standard Stack | Low — modal degrades gracefully to visual-only pulse if `AudioContext` is blocked or suspended. |

## Sources

### Primary (HIGH confidence — Read This Session)
- `py_modules/features/equalizer.py` (lines 1–739)
- `py_modules/features/dock.py` (lines 1–636)
- `py_modules/domains/playback/volume.py` (lines 1–768)
- `py_modules/features/spectrum.py` (lines 1–331)
- `py_modules/features/soundtrack.py` (lines 1–759)
- `py_modules/contracts/settings.py` (lines 1–375)
- `py_modules/contracts/rpc.py` (lines 295–410)
- `py_modules/core/storage.py` (lines 1–350, 390–480)
- `py_modules/core/settings_rpc.py` (lines 1–95)
- `src/app/overlay/DeckifyOverlayWrapper.tsx` (lines 1–100, 250–335)
- `src/app/overlay/DeckifyOverlay.tsx` (lines 115–195)
- `src/index.tsx` (lines 195–260)
- `src/features/settings/AudioDspCategory.tsx` (lines 1–103)
- `src/features/settings/settingsCards.tsx` (lines 48–75, 1395–1445)
- `src/features/soundtracks/GameEqModal.tsx` (lines 1–630)
- `src/shared/components/EqBandFaders.tsx` (lines 1–239)
- `package.json` (lines 1–89)
- `scripts/cdp-tests/21-phase41-studio.mjs` (lines 1–90)
- `GEMINI.md` (lines 1–291)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — zero external packages; verified in `package.json` and `py_modules/`
- Architecture: HIGH — all hooks (`RegisterForOverlayActivated`, `has_internal_acp5x`, `_duck_reasons`, `parec`, `computeEffectiveLyricPosMs`) verified directly in source
- Pitfalls: HIGH — grounded in repo invariants and existing unit test assertions

**Research date:** 2026-12-14
**Valid until:** 2027-01-13 (30 days — stable internal repo architecture)
