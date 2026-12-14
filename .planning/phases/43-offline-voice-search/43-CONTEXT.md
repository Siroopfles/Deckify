# Phase 43: Offline Voice Search - Context

**Gathered:** 2026-12-14
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver Phase 43 inside Deckify (`VOICE-01`):
- **Offline Push-to-Talk Voice Search (`VOICE-01`):** Local-only push-to-talk voice search (e.g., `"Play Synthwave"`, `"Speel Queen"`) using the Steam Deck / Steam Machine microphone via PipeWire (`parec`) and an external offline STT binary (`whisper.cpp` / `whisper-cli` primary, detectable alternatives fallback), with zero cloud audio upload and graceful fallback when no microphone or STT engine is available.

Out of scope for Phase 43: TV Corner Mini-HUD / Spotify Canvas / Pocket Mode (`ECO-01`..`ECO-06`), Safe Mode Recovery (`SAFE-01`), Layout Portability (`SAFE-02`), always-on wake-word listening.

</domain>

<decisions>
## Implementation Decisions

### Speech Recognition Engine & Setup (`VOICE-01`)
- **D-01:** Primary offline STT engine is external **`whisper.cpp` (`whisper-cli`)** with automatic detection of installed system binaries (optional fallback to `vosk` / `sherpa-onnx` if detected) and graceful fallback when none is available. — **Reversibility:** costly — introduces an external STT subprocess adapter and model lifecycle manager wired to Settings, `StorageDashboardCard`, and RPC contracts.
- **D-02:** Offer **`whisper.cpp` multilingual models**: **`tiny` (~75 MB)**, **`base` (~142 MB)**, and **`small` (~466 MB)**, with a clear storage/speed warning (especially for `small` on handheld Steam Deck). Store models inside Deckify's data/cache directory and expose disk usage + removal in **`StorageDashboardCard`**.
- **D-03:** Binary resolution order: (1) auto-detect `whisper-cli` on `PATH`, (2) user-configurable custom binary path in Settings, (3) optional **SHA256-verified binary installation** / clear setup instructions when missing. Never bundle Python/PyPI STT deps (`pure-stdlib` invariant), never place files in `bin/py_modules/`, and always strip `LD_LIBRARY_PATH` when spawning subprocesses.

### Push-to-Talk Activation & UI
- **D-04:** Provide three entry points: (1) **mic button inside `SearchTab`**, (2) **configurable controller chord** in `src/core/chords.ts` (unbound by default), and (3) a **compact button in `QuickAccessMenu`**.
- **D-05:** Recording UX uses **tap-to-toggle** with automatic stop after **~1.5s silence** (or second press) and a **hard 8s timeout** — reliable across both `@decky/ui` buttons and controller chords.
- **D-06:** Feedback: render an **inline Listening/Processing status bar** (with live audio level meter) inside `SearchTab`, and emit a **`SilentBanner` toast** (`pointerEvents: "none"`) when triggered via in-game chord so focus is never stolen.

### Command Parsing & Execution Action
- **D-07:** Smart action routing: explicit **`"Play ..."` / `"Speel ..."`** commands **auto-play the top match directly** (showing a toast, and falling back to populating `SearchTab` if no confident match is found); other/search queries populate `SearchTab` results.
- **D-08:** Build a **pure-stdlib EN + NL intent parser** supporting: `play` / `speel`, `search` / `zoek`, `pause` / `pauze`, `resume` / `hervat`, `next` / `skip` / `volgende`, `previous` / `vorige`, and `like` / `favoriet`.
- **D-09:** Temporarily **duck Deckify playback volume via `_duck_reasons`** while the microphone is actively recording and restore immediately on stop so music does not drown out speech recognition.
- **D-10:** When Spotify is offline (Travel Mode / no network), **fall back to searching the Phase 40 local MP3/FLAC library** (`local_music`).

### Microphone Selection, Privacy & Fallback
- **D-11:** Recognition language defaults to **auto-detect / Deckify UI language** with an explicit override dropdown in Settings.
- **D-12:** Microphone selection defaults to the **active PipeWire default source**, with an optional dropdown selector in Settings (populated via `pactl list sources short`, excluding monitor sinks) for headset/USB mics.
- **D-13:** **Default state is OFF (opt-in)**. Capture to a **`0o600` temporary buffer** that is **immediately unlinked** after transcription. Never log audio or raw user transcripts and never include them in Diagnostics Zip.
- **D-14:** On hardware without a microphone or without an installed STT binary (e.g., docked Steam Machine), render the **mic button dimmed** with a clear tooltip/toast (`"Microphone or whisper-cli unavailable"`) linking to the Voice Search setup card in Settings.

### Internationalization (i18n) & Live Verification
- **D-15:** Add all new Phase 43 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()` and use `flow-children="horizontal"` for all horizontal button/pill groups.
- **D-16:** Add a modular CDP verification script under `scripts/cdp-tests/` covering Voice Search UI states (idle, unavailable/fallback, settings card) safely without requiring live microphone input.

### Agent's Discretion
- Exact silence-detection RMS threshold, `parec` sample format (`16 kHz` mono `s16le` WAV for `whisper.cpp`), and deterministic `<100ms` termination timings (reuse `spectrum.py` / `cutscene.py` pattern).
- Exact `whisper.cpp` CLI flags (`-m`, `-f`, `-l`, `-nt`, etc.) and output cleanup (stripping timestamps/brackets).
- Exact location inside `SettingsTab` categories (e.g. `ControlsChordsCategory` or `GeneralCategory` / `AudioDspCategory`) and exact `StorageDashboardCard` bucket label.
- Exact SHA256-pinned release URL/fallback handling for optional `whisper-cli` and model downloads.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase Requirements & Roadmap
- `.planning/ROADMAP.md` — Phase 43 scope (`VOICE-01`)
- `.planning/REQUIREMENTS.md` — Traceability and definition for `VOICE-01`

### Project Constraints & Standards
- `GEMINI.md` — Hard platform invariants (pure-stdlib Python, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire isolation, no `bin/py_modules/`, `flow-children="horizontal"`, 9-locale i18n, live Steam Machine CDP verification rules)

### Prior Phase Context
- `.planning/phases/40-local-music-library-multi-account-switcher/40-CONTEXT.md` — Local MP3/FLAC music library (`local_music`) used for offline fallback
- `.planning/phases/42-audio-dsp-2-0-bluetooth-profiles-smart-ducking/42-CONTEXT.md` — Existing `parec` capture & `_duck_reasons` patterns

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/features/spectrum.py` & `py_modules/features/cutscene.py` — Pure-stdlib `parec` PipeWire capture pattern with deterministic `<100ms` termination (`SIGTERM` 50ms -> `SIGKILL` 40ms).
- `py_modules/domains/playback/volume.py` — Multi-reason PipeWire volume fader (`self._duck_reasons: set[str]`) for clean temporary ducking during mic capture.
- `py_modules/domains/library/discovery.py` — Existing `search_spotify()` helper for track/artist/album/playlist lookup.
- `py_modules/features/local_music/` — Phase 40 local MP3/FLAC library search for offline voice fallback.
- `src/core/chords.ts` — Existing `CHORD_ACTIONS` registry (8 actions currently) to add optional `voice_search` chord.
- `src/features/library/SearchTab.tsx` — Existing search view hosting the mic button and inline Listening/Processing status bar.
- `src/features/settings/StorageDashboardCard.tsx` — Existing storage dashboard to display/remove downloaded Whisper models.
- `src/app/qam/QuickAccessMenu.tsx` — Existing QAM panel for the compact push-to-talk button.

### Established Patterns
- All external subprocesses MUST strip `LD_LIBRARY_PATH` (`env.pop("LD_LIBRARY_PATH", None)`).
- All PipeWire commands respect `PULSE_SERVER` / `XDG_RUNTIME_DIR` for UID 1000 `deck` user space.
- All horizontal pill/button groups MUST use `flow-children="horizontal"` (never `"row"`).
- All frontend RPC calls go through `src/core/rpcClient.ts` (1:1 aligned with `RPC_SPECS` and `main.Plugin`).
- All user-facing strings must be added across all 9 locales via `useTranslation()`.

### Integration Points
- `py_modules/features/voice/` (or `py_modules/features/voice_search.py`) — STT binary/model manager, `parec` mic recorder with silence detection, EN/NL intent parser, and privacy-safe `0o600` temp buffer cleanup.
- `py_modules/contracts/rpc.py` & `src/core/rpcClient.ts` — Typed RPC contracts for voice status/capability check, start/stop capture, model/binary management, and source listing.
- `src/features/library/SearchTab.tsx`, `src/app/qam/QuickAccessMenu.tsx`, `src/core/chords.ts`, and `src/features/settings/` — Entry points, status feedback, setup card, and `StorageDashboardCard` integration.

</code_context>

<specifics>
## Specific Ideas

- Keep voice search strictly opt-in (OFF by default) and strictly local — zero audio or transcripts ever leave the device or appear in logs / Diagnostics Zip.
- Reuse Phase 40's local music library automatically when Spotify is offline so voice search stays genuinely useful in Travel Mode.
- When `whisper-cli` or a microphone is absent, keep the UI helpful and non-intrusive (dimmed mic button + tooltip/toast linking to Settings).

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 43-Offline Voice Search*
*Context gathered: 2026-12-14*
