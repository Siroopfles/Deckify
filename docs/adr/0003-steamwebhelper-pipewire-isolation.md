# 0003: `steamwebhelper` / Chromium PipeWire Isolation

- Status: Accepted
- Date: 2026-12-03

## Context and Problem Statement

Deckify inspects and manipulates PipeWire/PulseAudio sink-inputs via `pactl list sink-inputs` for volume fading, voice-activity ducking, equalizer routing, and audio device switching. On SteamOS GamepadUI, Steam's interface click and navigation sounds are emitted by `steamwebhelper`, which registers in PipeWire/PulseAudio with `application.name = "Chromium"` or `application.process.binary = "steamwebhelper"`. If Deckify's sink-input matching accidentally selects or mutes a `steamwebhelper` / `"Chromium"` stream, PipeWire's `module-stream-restore` persists that muted/attenuated state across reboots, permanently silencing SteamOS UI navigation sounds.

## Decision Drivers

- **Preserve SteamOS system UI audio:** Deckify must never mute, duck, or route `steamwebhelper` or `"Chromium"` sink-inputs.
- **Persistence safety:** `module-stream-restore` in PipeWire/PulseAudio remembers per-application volume/mute changes permanently; a single wrong sink-input match causes lasting user-facing breakage.
- **Accurate Spotify stream targeting:** Deckify must still reliably match `librespot`, `spotify`, and Deckify equalizer output streams even when PIDs or stream names vary.

## Considered Options

1. **Explicit deny-list filter in sink-input parsing (`steamwebhelper` and `"chromium"`) before any PID/name matching**
2. **Allow-list-only matching by exact `librespot` PID**
3. **Resetting `module-stream-restore` state on unload**

## Decision Outcome

Chosen option: **Explicit deny-list filter in sink-input parsing (`steamwebhelper` and `"chromium"`) before any PID/name matching**, implemented in `py_modules/engine.py` (`_parse_pactl_sink_inputs`). Before any PID or application-name pass runs, every sink-input block containing `"steamwebhelper"` or `"chromium"` in `application.name` / `application.process.binary` is unconditionally excluded from `filtered_blocks`.

### Consequences

- **Positive:**
  - Guarantees Steam GamepadUI navigation sounds can never be muted, ducked, or redirected by Deckify volume, equalizer, or dock-switching logic.
  - Protects `module-stream-restore` state even if a fallback heuristic matches multiple streams.
- **Negative:**
  - If Spotify were ever run inside a generic Chromium browser tab under `application.name = "Chromium"`, it would be excluded from PipeWire sink-input control (acceptable because Deckify targets `librespot` and the native Spotify client).

## Pros and Cons of the Options

### Option 1: Explicit deny-list filter before PID/name matching

- **Good, because** it acts as a hard guardrail regardless of which caller requests sink-input IDs (volume fader, ducking, equalizer, dock switcher).
- **Good, because** it works alongside both PID matching and fallback application-name matching.
- **Bad, because** it requires maintaining the deny-list if Valve ever renames `steamwebhelper`.

### Option 2: Allow-list-only matching by exact `librespot` PID

- **Good, because** it only matches a known child PID.
- **Bad, because** external Spotify clients, Flatpak/system `spotify`, and PipeWire equalizer virtual sinks (`deckify_eq_out`) do not share `librespot`'s PID, breaking EQ and external-client volume control.

### Option 3: Resetting `module-stream-restore` state on unload

- **Good, because** it could undo accidental changes on plugin exit.
- **Bad, because** it is destructive to user-configured SteamOS audio levels and does not protect UI audio while Deckify is running.

## References

- `py_modules/engine.py` (`_parse_pactl_sink_inputs`, lines 186–197)
- `py_modules/volume.py` (`resolve_spotify_sink_input_ids`, `VolumeFader`, `VoiceActivityDetector`)
- `GEMINI.md` / `.planning/codebase/ARCHITECTURE.md` (PipeWire UI Stream Isolation)
