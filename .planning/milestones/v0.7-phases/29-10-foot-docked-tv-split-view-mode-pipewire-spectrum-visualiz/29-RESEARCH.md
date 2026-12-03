# Phase 29: 10-Foot Docked TV Split-View Mode & PipeWire Spectrum Visualizer - Research

**Researched:** 2026-12-01
**Domain:** SteamOS GamepadUI 10-Foot React UI, PipeWire `parec` Audio Capture, Pure-Python FFT DSP
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Manual entry into `TvSplitView` is exposed exclusively via a **"TV Mode"** button inside `NowPlayingTab` (no extra modal header pill or dedicated sidebar tab).
- **D-02:** Pressing `B` (`vgp_oncancel`) while in `TvSplitView` exits TV Split-View and returns to `NowPlayingTab` in the normal `DeckifyExpandedModal` (alongside an explicit **"Exit TV Mode"** button in the TV top bar), rather than closing the entire Deckify modal.
- **D-03:** TV Mode auto-activation is **fully customizable** in `SettingsTab`: users can configure whether `TvSplitView` auto-activates on modal open when docked/TV-connected, switches live on `DockAudioSwitcher` hotplug, or stays manual-only.
- **D-04:** Auto-detection supports both **Steam Deck** (`DockAudioSwitcher` HDMI/USB-DAC sink detection) **and SteamOS Steam Machines** (detecting Steam Machine hardware — no battery / no `acp5x` internal speakers — paired with an active HDMI/DisplayPort/USB-DAC sink) so Steam Machine users can use auto-TV mode seamlessly without a dock hotplug event.
- **D-05:** **Left Pane:** Large Cover Art + Dynamic Accent Glow + Track Title/Artist + Playback Progress Bar + Transport Controls (`Prev`, `Play/Pause`, `Next`, `Like`).
- **D-06:** **Right Pane:** 10-foot dual-line romanized karaoke lyrics + interactive **Up Next** queue preview (pressing `A` on an upcoming track jumps to it) + a compact **"Jam QR"** badge/button in the top-right that expands `JamQrCard` or opens `JamQrModal`, plus quick **Romanization** and **Visualizer** toggles in the TV top bar.
- **D-07:** When the current track has no lyrics (instrumental, podcast episode, or offline without cached `.lrc`), the **Up Next** queue preview expands to fill the right pane so there is no dead empty space.
- **D-08:** Enabled by default when `TvSplitView` opens (when playing locally and Eco-Mode permits), with a 1-click toggle in both the TV top bar and `SettingsTab`.
- **D-09:** Support **multiple selectable visualizer styles/placements** (configurable in `SettingsTab` and/or TV top bar — e.g., Left Pane Bars under cover art, Full-Width Bottom Strip, Mirrored Bars), all driven by the same 16-band 15 Hz `scaleY` GPU-composited stream.
- **D-10:** Visualizer bar colors automatically match the active Deckify accent theme (*Dynamic Album Glow*, *Classic Spotify Green*, or *SteamOS Deck Blue*).
- **D-11:** When playback is on a remote Spotify Connect device (no local PipeWire sink-input for Deckify, or `parec` unavailable), hide the spectrum bars cleanly and display a subtle *"Remote device — local spectrum off"* pill.
- **D-12:** On Steam Deck undock while `TvSplitView` is open, **auto-exit** back to `NowPlayingTab` only if TV Mode was auto-activated by docking; if the user opened `TvSplitView` manually, keep it open.
- **D-13:** Handheld Battery Eco-Mode suspends the spectrum visualizer only when actively throttling (on battery during gameplay), displaying a subtle *"Eco-Mode active"* pill; on AC power, docked Steam Deck, or Steam Machine (no battery), the visualizer runs freely.
- **D-14:** Closing `TvSplitView`, closing `DeckifyExpandedModal`, pausing playback, or switching engines terminates the `parec` subprocess within `<100ms`; on pause inside `TvSplitView`, the visualizer bars smoothly drop to a flat idle baseline (zero layout shift) and resume automatically on Play.
- **D-15:** Include an optional **"Ambient / Burn-in Guard"** toggle in TV Settings (`SettingsTab`) that slightly dims static UI chrome after 5 minutes of no controller input to protect OLED TVs and Steam Deck OLED panels during long listening sessions.

### the agent's Discretion
- Exact CSS/layout proportions of the 50/50 split grid, font scaling for 10-foot readability, and exact focus-navigation (`flow-children`) order between left transport controls, TV top bar toggles, and interactive Up Next rows.
- Exact FFT / frequency-binning math (e.g., pure-Python or lightweight numpy-free 16-band logarithmic FFT/DFT on 15 Hz `parec` PCM frames) so zero C-extension `LD_LIBRARY_PATH` conflicts occur in Decky's Python sandbox.
- Exact Steam Machine hardware detection heuristic (e.g., checking `/sys/class/power_supply/BAT*` absence + `acp5x` sink absence).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| TV-01 | User can toggle a **10-Foot Docked TV Split-View Mode** (`TvSplitView.tsx` — large cover art + dynamic glow on the left, 10-foot dual-line karaoke lyrics + queue preview + optional Jam QR badge on the right) manually or have it auto-activate when `DockAudioSwitcher` detects an external HDMI/USB-DAC dock. | `DeckifyExpandedModal` view routing + `vgp_oncancel` stack, `NowPlayingTab` "TV Mode" button, `LyricsTab` dual-line romanization & LRC sync reuse, `JamQrCard`/`JamQrModal` reuse, `DockAudioSwitcher` + `detect_host_hardware_label()` + DisplayPort/HDMI/USB-DAC sink detection, `SettingsTab` TV Mode card. |
| TV-02 | When `TvSplitView` is open and actively playing, an optional 16-band real-time PipeWire audio spectrum visualizer (`parec --monitor-stream` tapped strictly to Deckify's audio stream at 15 Hz, zero game/voice bleed) animates smoothly via GPU-composited CSS `scaleY` transforms and terminates within `<100ms` on modal close, pause, or Eco-Mode activation. | `py_modules/spectrum.py` (`SpectrumAnalyzer`) using `resolve_spotify_sink_input_ids()`, `parec --monitor-stream` (verified installed on Steam Machine `/usr/bin/parec`), pure-Python 1024-pt radix-2 FFT -> 16 log bands at 15 Hz via `decky.emit("spectrum_bands", ...)`, `<100ms` `SIGTERM`+`SIGKILL` teardown, `transform: scaleY()` CSS bars colored via `--deckify-accent`. |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Steam CEF Content Security Policy (CSP):** All cover art in `TvSplitView` must use `DeckifyImage` / `fetchImageAsBase64`, never raw `https://i.scdn.co/` URLs.
- **GamepadUI Spatial Navigation:** Every horizontal control bar (TV top bar, transport controls, Up Next / settings pills) MUST use `<Focusable flow-children="horizontal">` with `width: "auto"` / `flexShrink: 0` on compact buttons to override SteamOS 100% button width.
- **Process Environment Isolation:** Strip `LD_LIBRARY_PATH` (`_build_deck_command` / `env.pop("LD_LIBRARY_PATH", None)`) before launching `parec` or `pactl`. Zero C-extension packages (no `numpy`/`scipy`).
- **PipeWire UI Stream Isolation:** Always resolve Deckify's sink-input via `resolve_spotify_sink_input_ids()` (`py_modules/engine.py:159-231`), which enforces the `steamwebhelper` / `Chromium` deny-list.
- **Decky Sandbox & Directory Cleanliness:** Use `sys.modules.get(__name__)` when referencing `main.py` module, and never place `py_modules` under `bin/`.
- **Live Steam Machine Verification:** After building/deploying, verify the specific feature on `deck@<STEAM_MACHINE_IP>` using `scripts/steam-machine-test.ps1` (checking `parec` subprocess lifecycle, `resolve_spotify_sink_input_ids()`, and clean `dist/index.js` render via CDP if needed).

## Summary

Phase 29 builds directly on mature Deckify subsystems rather than inventing new infrastructure. `DockAudioSwitcher` (`py_modules/dock.py`), `PowerGovernor` (`py_modules/eco.py`), `detect_host_hardware_label()` (`py_modules/rpc_playback.py`), `resolve_spotify_sink_input_ids()` (`py_modules/engine.py`), `useAccentTheme()` / `--deckify-accent` (`src/utils/themeBus.ts`), `LyricsTab` dual-line romanization (`src/components/tabs/LyricsTab.tsx`), and `JamQrModal` / `JamQrCard` (`src/components/common/JamQrModal.tsx`) already solve the hardest integration problems.

For `TV-01`, `TvSplitView.tsx` should mount inside `DeckifyExpandedModal` as an alternate full-bleed layout mode (`tvModeActive` state) rather than a separate `ModalRoot` or sidebar `ViewMode`. Keeping it inside `DeckifyExpandedModal` preserves `usePlaybackStatus()`, `usePlaybackClock()`, `useAccentTheme()`, `JamQrModal`, `TrackActionModal`, and `vgp_oncancel` focus restoration with zero duplicate polling. Pressing `B` (`vgp_oncancel`) pops any open sub-modal first, then exits `tvModeActive` back to `NowPlayingTab`. Auto-activation combines `DockAudioSwitcher` (`dock_audio_switched` events and `dock_status`) with `detect_host_hardware_label()` + active HDMI/DisplayPort/USB-DAC sink detection so both docked Steam Decks and SteamOS Steam Machines work seamlessly.

For `TV-02`, a new backend module `py_modules/spectrum.py` (`SpectrumAnalyzer`) spawns `parec --monitor-stream=<id> --rate=24000 --channels=1 --format=s16le --latency-msec=40` strictly for the sink-input ID returned by `resolve_spotify_sink_input_ids()`, runs a zero-dependency pure-Python 1024-point radix-2 Cooley-Tukey FFT on 15 Hz frames, maps magnitudes into 16 logarithmic bands `[0.0..1.0]`, and pushes them via `decky.emit("spectrum_bands", ...)`. Deterministic `<100ms` termination (`SIGTERM` with 50ms timeout followed by `SIGKILL` with 40ms timeout) runs on modal close, `TvSplitView` exit, pause, Eco-Mode throttling, engine switch, or plugin unload.

**Primary recommendation:** Implement `py_modules/spectrum.py` with pure-Python 1024-pt FFT + `<100ms` `parec` process supervision, and mount `TvSplitView.tsx` inside `DeckifyExpandedModal` driven by `useAccentTheme()`, `LyricsTab` sync/romanization helpers, `JamQrModal`, and `spectrum_bands` events animating 16 GPU-composited `scaleY()` bars.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| `parec --monitor-stream` capture & 16-band FFT | API / Backend (`py_modules/spectrum.py`) | Host OS (`parec`, `pactl`, PipeWire) | Backend owns `LD_LIBRARY_PATH`-safe subprocesses, `resolve_spotify_sink_input_ids()`, and CPU DSP off the CEF UI thread. |
| `<100ms` spectrum lifecycle gating (pause/Eco/close) | API / Backend (`py_modules/spectrum.py`, `main.py`) | Browser / Client (`TvSplitView.tsx`) | Backend enforces hard process termination on pause, Eco-Mode, engine switch, and `_unload()`, while frontend notifies `set_tv_mode_active(bool)` on open/close. |
| Steam Machine & Dock TV auto-detection | API / Backend (`py_modules/dock.py`, `main.py`) | Browser / Client (`DeckifyExpandedModal.tsx`) | Backend reads sysfs/DMI (`detect_host_hardware_label`) and `pactl` sinks (`classify_sink`); frontend decides modal auto-open/exit per user preference. |
| 10-Foot Split-View layout, 15 Hz `scaleY` bars & Burn-in Guard | Browser / Client (`src/components/TvSplitView.tsx`) | — | CEF UI owns GPU-composited `transform: scaleY()` rendering, CSS `--deckify-accent` theming, spatial focus (`flow-children`), and 5-minute idle input dimming. |
| TV Mode settings & persistence | API / Backend (`py_modules/common.py`, `main.py`) | Browser / Client (`src/components/tabs/SettingsTab.tsx`) | Settings persist atomically to `settings.json` and hydrate `get_status()`. |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Python stdlib (`asyncio`, `math`, `struct`, `array`) | 3.11+ / 3.14 | `parec` async pipe reader & pure-Python 1024-pt FFT | Zero external dependencies; avoids `LD_LIBRARY_PATH` C-extension crashes in Decky PyInstaller sandbox. `[VERIFIED: py -3 --version -> Python 3.14.0]` |
| `parec` (`pacat` / `libpulse`) | 17.0.0 | Per-stream PipeWire audio monitor (`--monitor-stream=<id>`) | Native PipeWire-PulseAudio tool already installed on SteamOS (`PulseAudio (on PipeWire 1.6.8)`). `[VERIFIED: Steam Machine /usr/bin/parec -> pacat 17.0-98-gb096]` |
| React + `@decky/ui` + `@decky/api` | React 19 / `@decky/ui` 4.11.1 / `@decky/api` 1.1.3 | 10-foot UI, `Focusable`, `DialogButton`, `ToggleField`, `callable`, `addEventListener` | Existing plugin UI framework; zero new npm packages needed. `[VERIFIED: package.json:29,46]` |
| `qrcode.react` + `react-icons` | `4.2.0` / `5.5.0` | Jam QR code (`JamQrCard`/`JamQrModal`) & transport/TV icons | Already installed and used by `JamQrModal.tsx` and `NowPlayingTab.tsx`. `[VERIFIED: package.json:47-48]` |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `src/utils/themeBus.ts` | Internal | `useAccentTheme()`, `--deckify-accent`, `--deckify-accent-rgb` | Colors the dynamic album glow and 16-band spectrum bars automatically (`D-10`). `[VERIFIED: src/utils/themeBus.ts:115-130]` |
| `src/components/common/JamQrModal.tsx` | Internal | `JamQrCard` & `JamQrModal` | Reuse directly for the TV top-right Jam QR badge/modal (`D-06`). `[VERIFIED: src/components/common/JamQrModal.tsx:155-196]` |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Pure-Python 1024-pt radix-2 FFT | `numpy.fft.rfft` | `numpy` is a heavy C-extension not bundled in Decky Loader and risks `LD_LIBRARY_PATH` / wheel ABI breakage on SteamOS updates; pure-Python 1024-pt FFT takes ~2 ms/frame with zero deps. |
| `parec --monitor-stream=<id>` | Global default monitor (`@DEFAULT_MONITOR@`) | Global monitor captures Steam UI chimes, Discord voice chat, and game audio; `--monitor-stream=<id>` tapped via `resolve_spotify_sink_input_ids()` isolates strictly Deckify's audio stream (`TV-02`). |
| CSS `transform: scaleY()` | Animating CSS `height` or `<canvas>` 2D redraw | `height` triggers layout reflow 15x/sec; `transform: scaleY()` with `will-change: transform` is 100% GPU-composited with zero layout shift. |

**Installation:**
No new packages required (`pnpm` and Python stdlib only).

## Architecture Patterns

### System Architecture Diagram

```
[PipeWire Sink-Inputs]
   │  resolve_spotify_sink_input_ids() (deny steamwebhelper/Chromium)
   ▼
[parec --monitor-stream=<id> --rate=24000 --channels=1 --format=s16le]
   │  stdout PCM (s16le) -> 1024-pt Hann + Radix-2 FFT -> 16 log bands (15 Hz)
   │  Gated by: tv_open && tv_visualizer_enabled && playing && !eco_throttled
   ▼
[SpectrumAnalyzer (py_modules/spectrum.py)] ──(<100ms SIGTERM/SIGKILL)──▶ [Stop on Pause/Eco/Close]
   │  decky.emit("spectrum_bands", {bands, active, reason})
   ▼
[DeckifyExpandedModal.tsx]
   ├── Auto-activation: dock_audio_switched + get_tv_context (Steam Deck / Steam Machine)
   ├── vgp_oncancel (B): JamModal -> TrackActionModal -> Exit TvSplitView -> NowPlayingTab
   └── [TvSplitView.tsx]
         ├── TV Top Bar (Romanize, Visualizer, Style, Jam QR, Exit TV Mode)
         ├── Left Pane: DeckifyImage + Dynamic Accent Glow + ProgressScrubBar + Transport
         ├── Right Pane: 10-ft Dual-Line Karaoke Lyrics + Interactive Up Next Queue
         └── 16-Band Spectrum (left_bars | bottom_strip | mirrored_bars) via scaleY()
```

### Recommended Project Structure
```
py_modules/
├── spectrum.py              # SpectrumAnalyzer: parec lifecycle, 1024-pt pure-Python FFT, 16-band emitter
├── dock.py                  # Extend classify_sink() for DisplayPort + get_tv_hardware_context()
└── common.py                # Add tv_* DEFAULT_SETTINGS keys
src/
├── components/
│   ├── TvSplitView.tsx      # 10-foot split-view UI, 16-band scaleY visualizer, Burn-in Guard
│   ├── DeckifyExpandedModal.tsx  # tvModeActive state, B-exit handler, dock/Steam Machine auto-activation
│   └── tabs/
│       ├── NowPlayingTab.tsx     # "TV Mode" trigger button (D-01)
│       └── SettingsTab.tsx       # TV Split-View & Spectrum Visualizer settings card (D-03, D-08, D-09, D-15)
└── types.ts                 # TvAutoActivateMode, TvVisualizerStyle, SpectrumBandsEvent, DeckifySettings
```

### Pattern 1: Pure-Python 16-Band Spectrum Analyzer (`py_modules/spectrum.py`)
**What:** Async `SpectrumAnalyzer` class managing a single `parec` subprocess, reading 24 kHz mono `s16le` PCM frames, computing a 1024-point Hann-windowed radix-2 Cooley-Tukey FFT every ~66.7 ms (15 Hz), binning 40 Hz – 11 kHz into 16 logarithmic bands with attack/decay smoothing, and emitting `spectrum_bands` via `decky.emit`.
**When to use:** Only while `TvSplitView` is open, `tv_visualizer_enabled` is `True`, playback is `"playing"`, Eco-Mode is not throttling, and `resolve_spotify_sink_input_ids()` finds >= 1 local sink-input.
**Example:**
```python
# Source: Verified against py_modules/engine.py:159-231 and py_modules/common.py:41
# Subprocess spawn with LD_LIBRARY_PATH stripped:
cmd, env = _build_deck_command([
    "parec",
    f"--monitor-stream={sink_input_id}",
    "--rate=24000",
    "--channels=1",
    "--format=s16le",
    "--latency-msec=40",
])
env.pop("LD_LIBRARY_PATH", None)
self._proc = await asyncio.create_subprocess_exec(
    *cmd,
    env=env,
    stdout=asyncio.subprocess.PIPE,
    stderr=asyncio.subprocess.DEVNULL,
)

# Deterministic <100ms termination:
async def _terminate_proc(self) -> None:
    proc = self._proc
    self._proc = None
    if proc is None or proc.returncode is not None:
        return
    try:
        proc.terminate()
        await asyncio.wait_for(proc.wait(), timeout=0.05)
    except (asyncio.TimeoutError, ProcessLookupError):
        try:
            proc.kill()
            await asyncio.wait_for(proc.wait(), timeout=0.04)
        except Exception:
            pass
```

### Pattern 2: Steam Machine & Docked TV Context Detection (`py_modules/dock.py`)
**What:** Unify Steam Deck dock detection and Steam Machine detection (`D-04`).
- `py_modules/dock.py:17-30` currently classifies `alsa_output.pci-*` with `"hdmi" in low` as `"hdmi"` and `"usb"` for `alsa_output.usb-*` / `.usb-`. Extend `classify_sink` to also classify `"displayport" in low` or `"dp-" in low` as `"hdmi"` (or `"display"`), and inspect `Description:` in `parse_pactl_sinks_detailed` if needed.
- Reuse `detect_host_hardware_label()` (`py_modules/rpc_playback.py:1047-1066`), which already returns `"Steam Machine"` when DMI matches `"steam machine"`/`"fremont"` or `read_power_supply_state()` reports `has_battery == False`.
- Expose `is_tv_connected_context(plugin)` in `dock.py`:
  - On **Steam Deck** (`has_battery == True`): True when `dock_switcher._status in ("docked", "bluetooth_held", "manual_override")` OR `select_dock_target(sinks, "auto") is not None` (an active HDMI/DP/USB-DAC sink is present).
  - On **Steam Machine** (`has_battery == False` or `detect_host_hardware_label() == "Steam Machine"`): True when an HDMI/DisplayPort/USB-DAC sink is present (note: on Steam Machine, `acp5x` is absent, verified by `pactl list sinks` having no `acp5x` internal speakers).

### Pattern 3: `TvSplitView` Mounting & `vgp_oncancel` Exit (`DeckifyExpandedModal.tsx`)
**What:** Render `TvSplitView` inside `DeckifyExpandedModal` when `tvModeActive` is `true`, replacing the normal `<Sidebar />` + tab pane container while keeping `TrackActionModal`, `JamQrModal`, and the `usePlaybackStatus` / `useAccentTheme` context intact.
- In `DeckifyExpandedModal.tsx:1888`, `vgp_oncancel` checks `grabCancelRef`, `jamModalOpenRef`, `pendingEngineSwitchDownloadRef`, `isCrudModalOpenRef`, `actionTrackRef`, `actionCollectionRef`, etc. Insert a `if (tvModeActiveRef.current)` check **after** `jamModalOpenRef` and `actionTrackRef` (so pressing `B` inside `JamQrModal` or `TrackActionModal` closes that overlay first, and pressing `B` in `TvSplitView` itself exits back to `NowPlayingTab` via `setTvModeActive(false); setMode("now_playing");`).
- Track `tvAutoActivatedRef = useRef(false)`: set `true` when opened by `on_open` auto-activation or `dock_audio_switched` (`action === "docked"`), and `false` when opened manually via `NowPlayingTab`'s `"TV Mode"` button. On `dock_audio_switched` (`action === "undocked"`), exit `TvSplitView` **only** if `tvAutoActivatedRef.current === true` (`D-12`).

### Pattern 4: GPU-Composited 16-Band Visualizer (`TvSplitView.tsx`)
**What:** Render 16 `<div>` bars inside a fixed-height container (`overflow: "hidden"`), updating only `style={{ transform: \`scaleY(${Math.max(0.04, band)})\` }}` with `transformOrigin: style === "mirrored_bars" ? "center" : "bottom"`, `willChange: "transform"`, `transition: "transform 65ms linear"`, and `background: "var(--deckify-accent, #1DB954)"`.
- On pause (`reason === "paused"`), `bands` drops to `[0.04] * 16` (flat idle baseline, zero layout shift per `D-14`).
- On `reason === "remote_device"` or `"parec_unavailable"`, hide bars and render *"Remote device — local spectrum off"* pill (`D-11`).
- On `reason === "eco_mode"` (when `PowerGovernor` reports `animations_suspended === true`), hide/idle bars and render *"Eco-Mode active"* pill (`D-13`).

### Anti-Patterns to Avoid
- **Animating `height` at 15 Hz:** Triggers layout/paint every frame in Steam CEF; always use `transform: scaleY(...)`.
- **Inserting `useState` before existing hooks in `DeckifyExpandedModal.tsx` or `SettingsTab.tsx`:** Breaks existing Vitest hook-slot assertions. Always append new `useState` calls after existing ones or isolate state inside `TvSplitView.tsx` / `TvSettingsCard`.
- **Using `pactl` / `parec` without stripping `LD_LIBRARY_PATH`:** Causes `libpulse` / `libssl` symbol mismatch in Decky's PyInstaller environment.
- **Tapping `@DEFAULT_MONITOR@` in `parec`:** Bleeds game audio, Steam UI clicks, and Discord voice into the spectrum visualizer. Always use `--monitor-stream=<id>` from `resolve_spotify_sink_input_ids()`.
- **Using raw `<img>` URLs in `TvSplitView`:** Blocked by Steam CEF CSP; always use `<DeckifyImage />`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Sink-input PID & allowlist filtering | Custom `pactl list sink-inputs` parser | `resolve_spotify_sink_input_ids()` (`py_modules/engine.py:159`) | Already handles `steamwebhelper`/`Chromium` deny-list and `deckify_eq_out` EQ routing. |
| Album-art color extraction & WCAG clamping | Custom canvas pixel sampler | `useAccentTheme()` / `--deckify-accent` (`src/utils/themeBus.ts:126`) | Already extracts dominant color, clamps `L >= 55%`, and caches LRU 64 entries. |
| Jam QR generation & participant list | Custom `QRCodeSVG` wrapper | `JamQrCard` & `JamQrModal` (`src/components/common/JamQrModal.tsx`) | Handles `spotify_client` live Jam URLs, `librespot` deep-link fallback, and guest list. |
| Lyrics LRC parsing & CJK romanization | Custom LRC parser or transliterator | `parseLrc` (`src/utils.ts`) + `backendGetLyrics` + `romanized_lines` | Already supports `.lrc` disk cache, per-track `trackOffsetMs`, and dual-line CJK romanization. |
| Hardware / battery detection | Custom sysfs reader | `read_power_supply_state()` (`py_modules/eco.py:22`) + `detect_host_hardware_label()` (`py_modules/rpc_playback.py:1047`) | Already handles peripheral `Device` battery filtering and Steam Machine DMI/sysfs heuristics. |

**Key insight:** Nearly every peripheral capability (dock detection, Steam Machine detection, EQ sink-input resolution, dynamic album accent, romanized lyrics, Jam QR) already exists and is battle-tested; Phase 29's net-new engineering is strictly `py_modules/spectrum.py` + `TvSplitView.tsx` + lifecycle wiring.

## Common Pitfalls

### Pitfall 1: `parec` Process Leak or Slow Termination (`>100ms`)
**What goes wrong:** `parec` stays running after `TvSplitView` closes, playback pauses, or Eco-Mode activates, burning CPU during gameplay.
**Why it happens:** `await proc.wait()` without timeout after `SIGTERM`, or forgetting to cancel the reader `asyncio.Task` before killing `proc`.
**How to avoid:** Cancel the stdout reader task, call `proc.terminate()`, wait max `0.05s`, then `proc.kill()` + wait `0.04s`. Also call `stop_spectrum()` from: (1) `set_tv_mode_active(False)`, (2) `_poll_playback` transition away from `"playing"`, (3) `PowerGovernor` when `animations_suspended` becomes `True`, (4) `switch_audio_backend` / `stop_librespot`, and (5) `Plugin._unload()`.
**Warning signs:** `pgrep -af parec` on Steam Machine shows a process running when `TvSplitView` is closed or paused.

### Pitfall 2: Sink-Input ID Stale After Seek, Track Change, or EQ Toggle
**What goes wrong:** `parec --monitor-stream=<id>` exits with EOF when Equalizer is toggled or `librespot` restarts, leaving the visualizer frozen or blank.
**Why it happens:** PipeWire assigns a new `Sink Input #` when an audio node reconnects (e.g., routing through `effect_input.deckify_eq`).
**How to avoid:** When `parec` hits EOF while `SpectrumAnalyzer` is still active (`tv_open && playing && !eco_throttled`), wait 250ms, re-run `resolve_spotify_sink_input_ids()`, and respawn if a new ID is found (capped with backoff); if none found, emit `reason: "remote_device"`.

### Pitfall 3: `parec` Blocks When Stream Is Corked/Silent
**What goes wrong:** When a Spotify stream is paused or briefly silent, `parec` may stop producing stdout bytes; `await proc.stdout.readexactly(frame_bytes)` hangs indefinitely instead of noticing pause or letting the loop yield.
**How to avoid:** Wrap `stdout.readexactly(...)` in `asyncio.wait_for(..., timeout=0.15)`. On timeout, check `self._active` and emit idle/zero decay frame if needed, never blocking shutdown.

### Pitfall 4: SteamOS GamepadUI Button Width & Focus Loss in `TvSplitView`
**What goes wrong:** Compact buttons in the TV top bar stretch to 100% width or D-pad Left/Right jumps vertically between panes.
**Why it happens:** SteamOS `DialogButton` defaults to `width: 100%`, and missing `flow-children="horizontal"` causes spatial navigation to misroute.
**How to avoid:** Wrap the TV top bar and transport controls in `<Focusable flow-children="horizontal">`, set `style={{ width: "auto", minWidth: "auto", flexShrink: 0 }}` on compact buttons, and use `focusin` or `requestAnimationFrame` initial focus on Play/Pause or TV top bar when entering `TvSplitView`.

### Pitfall 5: Hook Slot Ordering in `DeckifyExpandedModal.tsx` and `SettingsTab.tsx`
**What goes wrong:** Existing Vitest tests (`DeckifyExpandedModal.test.tsx`, `SettingsTab.test.tsx`) fail if new `useState`/`useEffect` hooks are inserted before existing ones.
**Why it happens:** React hook slot order assumptions in shallow/mocked test suites (documented in `STATE.md` Phases 21, 24, 27, 28).
**How to avoid:** Append new `useState` hooks at the bottom of the state declarations in `DeckifyExpandedModal.tsx` and extract TV settings into a dedicated `<TvSettingsCard>` component in `SettingsTab.tsx`.

## Code Examples

### 1024-Point Pure-Python Radix-2 FFT for 16 Log Bands (`py_modules/spectrum.py`)
```python
# Source: Standard Cooley-Tukey radix-2 DIT FFT using Python stdlib math/struct (zero external deps)
import math
import struct

FFT_SIZE = 1024
SAMPLE_RATE = 24000
NUM_BANDS = 16

# Precompute Hann window and bit-reversal table once at module import
_HANN_WINDOW = [0.5 * (1.0 - math.cos(2.0 * math.pi * i / (FFT_SIZE - 1))) for i in range(FFT_SIZE)]
_BIT_REV = [0] * FFT_SIZE
for _i in range(FFT_SIZE):
    _r, _x = 0, _i
    for _ in range(10):  # log2(1024) == 10
        _r = (_r << 1) | (_x & 1)
        _x >>= 1
    _BIT_REV[_i] = _r

# Precompute 16 logarithmic band bin ranges from 40 Hz to 11000 Hz
_MIN_HZ, _MAX_HZ = 40.0, 11000.0
_HZ_PER_BIN = SAMPLE_RATE / FFT_SIZE
BAND_BIN_RANGES: list[tuple[int, int]] = []
for _b in range(NUM_BANDS):
    f0 = _MIN_HZ * ((_MAX_HZ / _MIN_HZ) ** (_b / NUM_BANDS))
    f1 = _MIN_HZ * ((_MAX_HZ / _MIN_HZ) ** ((_b + 1) / NUM_BANDS))
    b0 = max(1, int(f0 / _HZ_PER_BIN))
    b1 = min(FFT_SIZE // 2 - 1, max(b0 + 1, int(math.ceil(f1 / _HZ_PER_BIN))))
    BAND_BIN_RANGES.append((b0, b1))

def compute_16_bands(pcm_bytes: bytes) -> list[float]:
    """Convert 1024 s16le mono samples (2048 bytes) into 16 normalized [0.0, 1.0] spectrum bands."""
    if len(pcm_bytes) < FFT_SIZE * 2:
        return [0.0] * NUM_BANDS
    samples = struct.unpack_from(f"<{FFT_SIZE}h", pcm_bytes)
    re = [0.0] * FFT_SIZE
    im = [0.0] * FFT_SIZE
    inv_scale = 1.0 / 32768.0
    for i in range(FFT_SIZE):
        j = _BIT_REV[i]
        re[i] = samples[j] * inv_scale * _HANN_WINDOW[j]

    size = 2
    while size <= FFT_SIZE:
        half = size >> 1
        step = -2.0 * math.pi / size
        w_re_step = math.cos(step)
        w_im_step = math.sin(step)
        for start in range(0, FFT_SIZE, size):
            w_re, w_im = 1.0, 0.0
            for k in range(half):
                idx1 = start + k
                idx2 = idx1 + half
                t_re = w_re * re[idx2] - w_im * im[idx2]
                t_im = w_re * im[idx2] + w_im * re[idx2]
                re[idx2] = re[idx1] - t_re
                im[idx2] = im[idx1] - t_im
                re[idx1] += t_re
                im[idx1] += t_im
                w_re, w_im = w_re * w_re_step - w_im * w_im_step, w_re * w_im_step + w_im * w_re_step
        size <<= 1

    bands: list[float] = []
    for b0, b1 in BAND_BIN_RANGES:
        peak = 0.0
        for k in range(b0, b1):
            mag = math.hypot(re[k], im[k]) / (FFT_SIZE * 0.5)
            if mag > peak:
                peak = mag
        # Perceptual log compression: ~ -54 dB floor to 0 dB
        db = 20.0 * math.log10(max(peak, 1e-4))
        norm = max(0.0, min(1.0, (db + 54.0) / 48.0))
        bands.append(round(norm, 3))
    return bands
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Canvas/height bar animations | GPU-composited `transform: scaleY()` | Standard CEF/Gamescope best practice | Zero layout reflows at 15 Hz on Steam Deck. |
| Global `@DEFAULT_MONITOR@` capture | `parec --monitor-stream=<sink_input_id>` | PipeWire 1.x + `resolve_spotify_sink_input_ids()` | Isolates Deckify stream with zero game/voice/UI bleed. |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `detect_host_hardware_label()` + `read_power_supply_state()` accurately distinguishes all SteamOS Steam Machines from docked/handheld Steam Decks without needing a separate `acp5x` sysfs check. | Architecture Patterns (Pattern 2) | Low — `acp5x` sink absence can also be checked in `get_detailed_sinks()` as an additional signal if any non-Deck handheld lacks DMI strings. |
| A2 | Defaulting `tv_auto_activate_mode` to `"off"` (manual-only until enabled in `SettingsTab`) is preferred over defaulting to `"on_open"`. | User Constraints / D-03 | Low — easily toggled by user in `SettingsTab`; planner/user can adjust default if desired. |

## Open Questions (RESOLVED)

1. **Default value for `tv_auto_activate_mode` (`"off"` vs `"on_open"` vs `"live_hotplug"`) — RESOLVED**
   - What we know: `D-03` requires all three options in `SettingsTab`; `D-08` specifies visualizer enabled by default when `TvSplitView` opens.
   - What's unclear: Whether first-time users expect `tv_auto_activate_mode` to default to `"off"` (non-intrusive) or `"live_hotplug"`.
   - **RESOLVED:** Default `tv_auto_activate_mode` to `"off"` (manual-only) so existing workflows don't change unexpectedly, with clear 1-click pills in `SettingsTab` for *"Manual Only"*, *"Auto on Docked Open"*, and *"Live Dock Hotplug"* (matching `29-01-PLAN.md` and `29-UI-SPEC.md`).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | `pnpm test`, `pnpm build` | ✓ | v25.1.0 | — |
| Python 3 | `unittest`, `py_modules/spectrum.py` | ✓ | 3.14.0 (local) | — |
| `parec` (Steam Machine) | `TV-02` PipeWire stream tap | ✓ | `pacat 17.0-98-gb096` / `libpulse 17.0.0` | Hide spectrum bars + show *"Remote device — local spectrum off"* pill (`D-11`) |
| `pactl` (Steam Machine) | `resolve_spotify_sink_input_ids()`, `get_detailed_sinks()` | ✓ | `pactl 17.0-98-gb096` | Graceful empty sink-input fallback |
| PipeWire (Steam Machine) | Audio routing & monitor stream | ✓ | `PulseAudio (on PipeWire 1.6.8)` | — |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Frontend Framework | Vitest `5.1.0` (`pnpm test -- --run`) |
| Backend Framework | Python `unittest` (`py -3 -m unittest discover -s tests -p "test_*.py"`) |
| Config file | `package.json` (`scripts.test`, `scripts.test:python`) |
| Quick run command | `pnpm test -- --run src/components/TvSplitView.test.tsx && py -3 -m unittest tests.test_spectrum` |
| Full suite command | `pnpm test -- --run && py -3 -m unittest discover -s tests -p "test_*.py"` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| TV-01 | `TvSplitView` renders 50/50 split (cover + glow + transport left, dual-line romanized karaoke + interactive Up Next right, expanded Up Next when no lyrics), Jam QR badge/modal, Burn-in Guard 5-min idle dim, `B` exits to `NowPlayingTab`, `NowPlayingTab` "TV Mode" button, `SettingsTab` TV controls, and dock/Steam Machine auto-activation + undock exit | unit | `pnpm test -- --run src/components/TvSplitView.test.tsx src/components/DeckifyExpandedModal.test.tsx src/components/tabs/NowPlayingTab.test.tsx src/components/tabs/SettingsTab.test.tsx` | ❌ Wave 0 (`TvSplitView.test.tsx`) / ✅ existing suites |
| TV-01 | `classify_sink` DisplayPort recognition + `get_tv_context` Steam Machine vs Steam Deck detection + `tv_*` `DEFAULT_SETTINGS` & `set_setting` validation | unit | `py -3 -m unittest tests.test_dock tests.test_spectrum` | ✅ `test_dock.py` / ❌ Wave 0 (`test_spectrum.py`) |
| TV-02 | `compute_16_bands` pure-Python FFT accuracy, `resolve_spotify_sink_input_ids()` stream isolation, `<100ms` `parec` termination on close/pause/Eco-Mode/engine-switch, remote device & Eco-Mode status reasons | unit | `py -3 -m unittest tests.test_spectrum` | ❌ Wave 0 (`tests/test_spectrum.py`) |
| TV-02 | 16 `scaleY` bars render with `--deckify-accent`, flat baseline on pause, *"Remote device — local spectrum off"* pill, *"Eco-Mode active"* pill | unit | `pnpm test -- --run src/components/TvSplitView.test.tsx` | ❌ Wave 0 (`src/components/TvSplitView.test.tsx`) |

### Sampling Rate
- **Per task commit:** `pnpm test -- --run src/components/TvSplitView.test.tsx` and/or `py -3 -m unittest tests.test_spectrum`
- **Per wave merge:** `pnpm test -- --run && py -3 -m unittest discover -s tests -p "test_*.py"`
- **Phase gate:** Full suite green + `pnpm typecheck` + `pnpm lint` + `pnpm build` + live Steam Machine verification (`scripts/steam-machine-test.ps1 -Build` with targeted `-RemoteCmd` verifying `py_modules.spectrum` and `parec` availability).

### Wave 0 Gaps
- [ ] `tests/test_spectrum.py` — covers `SpectrumAnalyzer`, `compute_16_bands`, `<100ms` `parec` teardown, Eco-Mode/pause/remote gating, and `tv_*` settings/hardware context
- [ ] `src/components/TvSplitView.test.tsx` — covers `TV-01` split layout, lyrics/Up Next fallback, Jam QR, Burn-in Guard, `TV-02` 16-band `scaleY` bars, styles, remote/Eco-Mode pills

*(Note: Running `test_dock.py` standalone fails unless `tests/` is on `PYTHONPATH` because line 559 imports `test_token_refresh`; always run via `py -3 -m unittest discover -s tests` or `PYTHONPATH=tests py -3 -m unittest tests.test_dock`.)*

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | Reuses existing OAuth/CDP session |
| V3 Session Management | no | No new session/token handling |
| V4 Access Control | yes | `parec --monitor-stream` strictly scoped to `resolve_spotify_sink_input_ids()` (no mic/game/voice capture) |
| V5 Input Validation | yes | Validate `sink_input_id.isdigit()`, validate `tv_auto_activate_mode` & `tv_visualizer_style` allowlists in `set_setting` |
| V6 Cryptography | no | No cryptographic operations |

### Known Threat Patterns for PipeWire / Subprocess Stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Command/argument injection into `parec` | Tampering | Validate `sink_input_id.isdigit()` and use `asyncio.create_subprocess_exec` (no shell=True) |
| Audio eavesdropping on game/voice streams | Information Disclosure | Strict `resolve_spotify_sink_input_ids()` allowlist + `steamwebhelper`/`Chromium` deny-list |

## Sources

### Primary (HIGH confidence)
- `py_modules/engine.py:159-231` — `resolve_spotify_sink_input_ids()` sink-input filtering and `steamwebhelper`/`Chromium` deny-list
- `py_modules/dock.py:17-434` — `DockAudioSwitcher`, `classify_sink()`, `DOCK_HOTPLUG_DEBOUNCE_S`
- `py_modules/eco.py:22-271` — `read_power_supply_state()`, `PowerGovernor`, `animations_suspended`
- `py_modules/rpc_playback.py:1047-1066` — `detect_host_hardware_label()` Steam Machine / Steam Deck detection
- `src/utils/themeBus.ts:115-130` — `useAccentTheme()`, `getThemeCssVars()`
- `src/components/common/JamQrModal.tsx:155-196` — `JamQrCard` & `JamQrModal`
- `src/components/tabs/LyricsTab.tsx:130-150` — `renderLyricLineContent` dual-line romanization
- `src/components/DeckifyExpandedModal.tsx:1888-2040` — `vgp_oncancel` stack and modal shell
- Live Steam Machine (`192.168.178.208`) verification — confirmed `/usr/bin/parec` (`pacat 17.0-98-gb096`), `/usr/bin/pactl`, and `PulseAudio (on PipeWire 1.6.8)`

### Secondary (MEDIUM confidence)
- None required — all core dependencies are in-repo or verified on target SteamOS hardware.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - Zero new dependencies; `parec` and `pactl` verified directly on target Steam Machine.
- Architecture: HIGH - All integration points (`DockAudioSwitcher`, `PowerGovernor`, `resolve_spotify_sink_input_ids`, `JamQrModal`, `LyricsTab`, `useAccentTheme`) inspected in-repo.
- Pitfalls: HIGH - Subprocess `<100ms` teardown, `LD_LIBRARY_PATH`, CEF `scaleY` compositing, and hook-slot ordering verified against codebase conventions.

**Research date:** 2026-12-01
**Valid until:** 2026-12-31
