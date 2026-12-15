# Phase 43: Offline Voice Search - Research

**Researched:** 2026-12-14
**Domain:** Offline push-to-talk voice search on SteamOS (PipeWire `parec`, external `whisper.cpp` / `whisper-cli`, pure-stdlib EN/NL intent parser, Decky UI/RPC integration)
**Confidence:** HIGH (in-repo architecture & constraints verified directly via `Read`; `whisper-cli` CLI flags verified via official `ggml-org/whisper.cpp` docs)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Primary offline STT engine is external **`whisper.cpp` (`whisper-cli`)** with automatic detection of installed system binaries (optional fallback to `vosk` / `sherpa-onnx` if detected) and graceful fallback when none is available. — **Reversibility:** costly — introduces an external STT subprocess adapter and model lifecycle manager wired to Settings, `StorageDashboardCard`, and RPC contracts.
- **D-02:** Offer **`whisper.cpp` multilingual models**: **`tiny` (~75 MB)**, **`base` (~142 MB)**, and **`small` (~466 MB)**, with a clear storage/speed warning (especially for `small` on handheld Steam Deck). Store models inside Deckify's data/cache directory and expose disk usage + removal in **`StorageDashboardCard`**.
- **D-03:** Binary resolution order: (1) auto-detect `whisper-cli` on `PATH`, (2) user-configurable custom binary path in Settings, (3) optional **SHA256-verified binary installation** / clear setup instructions when missing. Never bundle Python/PyPI STT deps (`pure-stdlib` invariant), never place files in `bin/py_modules/`, and always strip `LD_LIBRARY_PATH` when spawning subprocesses.
- **D-04:** Provide three entry points: (1) **mic button inside `SearchTab`**, (2) **configurable controller chord** in `src/core/chords.ts` (unbound by default), and (3) a **compact button in `QuickAccessMenu`**.
- **D-05:** Recording UX uses **tap-to-toggle** with automatic stop after **~1.5s silence** (or second press) and a **hard 8s timeout** — reliable across both `@decky/ui` buttons and controller chords.
- **D-06:** Feedback: render an **inline Listening/Processing status bar** (with live audio level meter) inside `SearchTab`, and emit a **`SilentBanner` toast** (`pointerEvents: "none"`) when triggered via in-game chord so focus is never stolen.
- **D-07:** Smart action routing: explicit **`"Play ..."` / `"Speel ..."`** commands **auto-play the top match directly** (showing a toast, and falling back to populating `SearchTab` if no confident match is found); other/search queries populate `SearchTab` results.
- **D-08:** Build a **pure-stdlib EN + NL intent parser** supporting: `play` / `speel`, `search` / `zoek`, `pause` / `pauze`, `resume` / `hervat`, `next` / `skip` / `volgende`, `previous` / `vorige`, and `like` / `favoriet`.
- **D-09:** Temporarily **duck Deckify playback volume via `_duck_reasons`** while the microphone is actively recording and restore immediately on stop so music does not drown out speech recognition.
- **D-10:** When Spotify is offline (Travel Mode / no network), **fall back to searching the Phase 40 local MP3/FLAC library** (`local_music`).
- **D-11:** Recognition language defaults to **auto-detect / Deckify UI language** with an explicit override dropdown in Settings.
- **D-12:** Microphone selection defaults to the **active PipeWire default source**, with an optional dropdown selector in Settings (populated via `pactl list sources short`, excluding monitor sinks) for headset/USB mics.
- **D-13:** **Default state is OFF (opt-in)**. Capture to a **`0o600` temporary buffer** that is **immediately unlinked** after transcription. Never log audio or raw user transcripts and never include them in Diagnostics Zip.
- **D-14:** On hardware without a microphone or without an installed STT binary (e.g., docked Steam Machine), render the **mic button dimmed** with a clear tooltip/toast (`"Microphone or whisper-cli unavailable"`) linking to the Voice Search setup card in Settings.
- **D-15:** Add all new Phase 43 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()` and use `flow-children="horizontal"` for all horizontal button/pill groups.
- **D-16:** Add a modular CDP verification script under `scripts/cdp-tests/` covering Voice Search UI states (idle, unavailable/fallback, settings card) safely without requiring live microphone input.

### the agent's Discretion
- Exact silence-detection RMS threshold, `parec` sample format (`16 kHz` mono `s16le` WAV for `whisper.cpp`), and deterministic `<100ms` termination timings (reuse `spectrum.py` / `cutscene.py` pattern).
- Exact `whisper.cpp` CLI flags (`-m`, `-f`, `-l`, `-nt`, etc.) and output cleanup (stripping timestamps/brackets).
- Exact location inside `SettingsTab` categories (e.g. `ControlsChordsCategory` or `GeneralCategory` / `AudioDspCategory`) and exact `StorageDashboardCard` bucket label.
- Exact SHA256-pinned release URL/fallback handling for optional `whisper-cli` and model downloads.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| VOICE-01 | Offline push-to-talk voice search (`"Play Synthwave"`) using Steam Deck microphone with local-only processing and graceful fallback when unavailable. | Reuses `parec` capture & `<100ms` termination (`spectrum.py`/`cutscene.py`), existing `"voice"` duck reason in `VolumeFader._duck_reasons` (`volume.py:384`), `search_spotify()` (`discovery.py:37`), `StorageService.list_local_tracks()` (`storage.py:1623`), `CHORD_ACTIONS` (`chords.ts:66`), `StorageDashboardCard`, and `whisper-cli` subprocess adapter with `0o600` temp WAV cleanup. |
</phase_requirements>

## Summary

Phase 43 fits remarkably cleanly into Deckify's existing architecture because almost every building block is already present in the codebase:
- **Temporary ducking already supports `"voice"`:** `VolumeFader._compute_target_sink_volume()` in `py_modules/domains/playback/volume.py:384-392` already handles `"voice" in self._duck_reasons` and `VolumeFader.set_duck_reason("voice", True/False)` cleanly coordinates with `"game"`, `"overlay"`, and `"cutscene"` duck reasons.
- **PipeWire `parec` capture & RMS math already exist:** `py_modules/features/spectrum.py:194-210` and `py_modules/features/cutscene.py:117-127,219-241` provide the exact pure-stdlib `compute_pcm_dbfs()` helper and deterministic `<100ms` termination sequence (`SIGTERM` 50ms → `SIGKILL` 40ms) with `LD_LIBRARY_PATH` stripped.
- **Local library offline fallback already exists:** `StorageService.list_local_tracks(query)` in `py_modules/core/storage.py:1623-1640` performs case-insensitive substring matching across `title`, `artist`, `album`, and `path` for Phase 40's local MP3/FLAC index.
- **No external Python/npm packages are needed:** The entire backend is pure Python stdlib (`asyncio`, `wave`, `struct`, `math`, `tempfile`, `re`, `hashlib`, `urllib.request`, `shutil`, `os`). The frontend reuses `@decky/ui`, `react-icons` (`FaMicrophone`, `FaMicrophoneSlash`, `FaStop`), `rpcClient`, and existing `SilentBanner` / `useTranslation()` infrastructure.

**Primary recommendation:** Create a focused `py_modules/features/voice/` package (`engine.py` for binary/source detection & `whisper-cli` subprocess adapter, `recorder.py` for `parec` capture with silence detection & `0o600` temp WAV lifecycle, `intent.py` for pure-stdlib EN/NL command parsing, `models.py` for `tiny`/`base`/`small` model lifecycle & SHA256 verification, and `service.py` orchestrating ducking, transcription, smart routing, and offline fallback), wire typed RPCs through `RPC_SPECS` + `codegen.py` + `rpcClient.ts` + `main.Plugin`, and keep the UI strictly opt-in (OFF by default) with dimmed graceful fallback.

## Project Constraints (from GEMINI.md)

- **Pure-stdlib Python:** No pip/PyPI STT dependencies (`whisper`, `faster-whisper`, `vosk`, `sounddevice`, `pyaudio`). Only Python standard library modules. [VERIFIED: GEMINI.md:129]
- **Subprocess environment isolation:** Always strip `LD_LIBRARY_PATH` (`env.pop("LD_LIBRARY_PATH", None)`) when spawning `parec`, `pactl`, `whisper-cli`, or any external binary. [VERIFIED: GEMINI.md:225]
- **UID 1000 `deck` / PipeWire isolation:** Run PipeWire/PulseAudio commands with `_build_deck_command(...)` respecting `PULSE_SERVER` and `XDG_RUNTIME_DIR` for UID 1000 `deck`. Never touch `steamwebhelper`/`Chromium` sink inputs. [VERIFIED: GEMINI.md:15,228]
- **No `bin/py_modules/`:** Never place Python modules under `bin/py_modules/`. [VERIFIED: GEMINI.md:229]
- **Decky Loader sandbox safety:** Never assume `sys.modules[__name__]` exists (`__name__ == "_"`). Use `sys.modules.get(__name__)`. [VERIFIED: GEMINI.md:227]
- **Spatial navigation:** All horizontal button/pill groups MUST use `flow-children="horizontal"`, never `flow-children="row"`. [VERIFIED: GEMINI.md:224]
- **i18n across 9 locales:** All user-facing strings must be defined in `en.ts` and translated across all 9 locales (`de`, `en`, `es`, `fr`, `ja`, `ko`, `nl`, `pt-BR`, `zh-CN`) via `useTranslation()`. [VERIFIED: src/i18n/locales/]
- **RPC alignment:** All frontend RPC calls go through `src/core/rpcClient.ts` aligned 1:1 with `py_modules/contracts/rpc.py` (`RPC_SPECS`) and `main.Plugin`. [VERIFIED: STATE.md:176]
- **No relaxed CI gates:** Maintain `ruff`, `mypy strict`, `vitest` 95%, `pytest --cov-fail-under=95`, Bandit HIGH/CRITICAL, and bundle budget. [VERIFIED: REQUIREMENTS.md:63]
- **CDP verification:** Add a modular read-only script under `scripts/cdp-tests/23-phase43-voice-search.mjs` and rebuild `scripts/steam-cdp-verify.mjs` via `node scripts/build-cdp-bundle.mjs`. [VERIFIED: GEMINI.md:283]

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Mic enumeration (`pactl list sources short`) & STT binary detection | API / Backend (`py_modules/features/voice/engine.py`) | Browser / Client (capability status display) | Requires host OS `PATH`, `pactl`, and UID 1000 PipeWire access. |
| Audio capture (`parec`), silence detection, `0o600` temp WAV & unlink | API / Backend (`py_modules/features/voice/recorder.py`) | Browser / Client (live RMS meter via `decky.emit`) | Subprocess lifecycle, deterministic `<100ms` kill, and `0o600` filesystem security belong in Python backend. |
| Playback volume ducking during capture | API / Backend (`VolumeFader._duck_reasons`) | — | Existing `set_duck_reason("voice", active)` already lives in `py_modules/domains/playback/volume.py`. |
| Offline STT transcription (`whisper-cli`) & model download/SHA256 | API / Backend (`py_modules/features/voice/models.py`) | — | Subprocess invocation with `LD_LIBRARY_PATH` stripped and disk storage inside `CACHE_DIR/voice_models/`. |
| EN/NL intent parsing & smart routing (Spotify / local fallback) | API / Backend (`py_modules/features/voice/intent.py`, `service.py`) | Browser / Client (populate `SearchTab` query/results) | Keeps parsing deterministic, unit-testable, and private (no raw transcript logging). |
| Push-to-talk entry points (`SearchTab`, `QuickAccessMenu`, chord) & status feedback | Browser / Client (`SearchTab.tsx`, `QuickAccessMenu.tsx`, `chords.ts`) | API / Backend (state events `voice_search_state`) | Handles controller focus, `SilentBanner` non-stealing toast, and dimmed unavailable UI. |
| Storage usage reporting & model deletion | API / Backend (`get_storage_usage` in `settings_rpc.py`) | Browser / Client (`StorageDashboardCard.tsx`) | Reuses existing lazy storage dashboard and confirmation modal pattern. |

## Standard Stack

### Core (Zero New Dependencies)
| Component | Version / Source | Purpose | Why Standard |
|-----------|-----------------|---------|--------------|
| Python stdlib | 3.11+ (`asyncio`, `wave`, `struct`, `math`, `tempfile`, `re`, `hashlib`, `urllib.request`) | Capture pipeline, WAV framing, RMS silence detection, EN/NL parser, SHA256 model check | Hard pure-stdlib invariant [VERIFIED: GEMINI.md:129] |
| `parec` + `pactl` | SteamOS system binaries (PipeWire PulseAudio shim) | 16 kHz mono `s16le` mic capture & source listing | Already used in `spectrum.py` & `cutscene.py` [VERIFIED: py_modules/features/cutscene.py:209] |
| `whisper.cpp` (`whisper-cli`) | External user/optional binary (`ggml-org/whisper.cpp`) | Offline multilingual STT (`tiny`/`base`/`small` GGML models) | Locked decision D-01 [CITED: github.com/ggml-org/whisper.cpp] |
| `@decky/ui` + `react-icons` | `^4.11.1` / `^5.5.0` (already installed) | SearchTab mic button, inline status bar, QAM button, Settings card | Existing repo stack [VERIFIED: package.json:37,62] |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `whisper-cli` (external) | `vosk` / `sherpa-onnx` CLI | D-01 locks `whisper-cli` as primary with optional auto-detection fallback for `vosk` / `sherpa-onnx` if present on `PATH`. |
| Python `pip` packages (`faster-whisper`) | Pure-stdlib subprocess | Forbidden by hard pure-stdlib invariant (no PyPI deps, no `bin/py_modules/`). |

**Installation:** No `npm install` or `pip install` required.

## Architecture Patterns

### System Architecture Diagram

```text
[SearchTab Mic Btn] ──┐
[QAM Compact Btn]   ──┼──> rpcClient.startVoiceSearch() / stopVoiceSearch()
[Controller Chord]  ──┘            │
                                   ▼
                     ┌──────────────────────────┐
                     │   VoiceSearchService     │
                     │  (feature-gated, opt-in) │
                     └──────┬────────────┬──────┘
                            │            │
         set_duck_reason    ▼            ▼  parec (16kHz s16le mono)
        ("voice", True)  VolumeFader   VoiceRecorder
                         (volume.py)   - RMS dBFS meter -> decky.emit("voice_search_level")
                                       - ~1.5s silence auto-stop / 8s hard timeout
                                       - <100ms SIGTERM(50ms)->SIGKILL(40ms)
                                       - 0o600 tempfile.mkstemp WAV
                                              │
                                              ▼
                                 whisper-cli -m <model> -f <wav> -l <lang> -nt -np -t 4
                                 (LD_LIBRARY_PATH stripped; finally: os.unlink(wav))
                                              │
                                              ▼
                                    parse_voice_intent(text)
                                    (pure-stdlib EN + NL)
                                       │            │
                     playback cmd      │            │  play / search query
                     (pause/resume/    │            │
                      next/prev/like)  ▼            ▼
                              Plugin playback   Online? ──yes──> search_spotify()
                              action + toast       │               │
                                                   no              ├─ "play"/"speel" + confident match -> play_uri() + toast
                                                   ▼               └─ else -> populate SearchTab
                                       storage.list_local_tracks()
                                       (Phase 40 fallback)
                                                   │
                                                   ├─ "play"/"speel" + match -> play_local_track() + toast
                                                   └─ else -> populate SearchTab (local source)
```

### Recommended Module Structure
```text
py_modules/features/voice/
├── __init__.py       # Re-exports VoiceSearchService, parse_voice_intent, WHISPER_MODELS
├── engine.py         # Binary resolution (whisper-cli > custom path > vosk/sherpa-onnx), pactl source list (exclude .monitor)
├── models.py         # WHISPER_MODELS metadata (tiny/base/small), CACHE_DIR/voice_models/, SHA256-verified download/delete/usage
├── recorder.py       # parec 16kHz mono s16le capture, RMS dBFS, ~1.5s silence stop, 8s hard timeout, <100ms kill, 0o600 WAV + unlink
├── intent.py         # Pure-stdlib EN/NL intent parser (play/speel, search/zoek, pause/pauze, resume/hervat, next/skip/volgende, previous/vorige, like/favoriet)
└── service.py        # Orchestrator: opt-in gate, "voice" ducking, transcription, smart routing, offline local_music fallback, state/level emits
```

### Pattern 1: Exact `whisper-cli` Invocation & Output Cleanup
**What:** Run `whisper-cli` with stdout-only minimal flags and sanitize timestamps/blank artifacts.
**Source:** Verified against `github.com/ggml-org/whisper.cpp` docs (`-m`, `-f`, `-l`, `-nt`, `-np`, `-t`).
```python
def build_whisper_cmd(
    binary_path: str,
    model_path: str,
    wav_path: str,
    language: str = "auto",
    threads: int = 4,
) -> list[str]:
    lang = language if language in ("auto", "en", "nl", "de", "fr", "es", "pt", "ja", "ko", "zh") else "auto"
    return [
        binary_path,
        "-m", model_path,
        "-f", wav_path,
        "-l", lang,
        "-nt",   # --no-timestamps
        "-np",   # --no-prints (suppress loading/system chatter)
        "-t", str(max(1, min(8, int(threads)))),
    ]
```
Note: Strip any residual `[00:00:00.000 --> ...]` lines, `[BLANK_AUDIO]`, `(music)`, `[Music]`, and surrounding whitespace from stdout before intent parsing. Never log the raw transcript!

### Pattern 2: Privacy-Safe `0o600` Temp WAV Buffer
**What:** Create temp WAV with restrictive permissions using `os.open` / `tempfile.mkstemp`, write standard 44-byte RIFF/WAVE PCM header via stdlib `wave`, and unlink unconditionally in `finally`.
```python
fd, wav_path = tempfile.mkstemp(prefix="deckify-voice-", suffix=".wav")
try:
    os.fchmod(fd, 0o600)
    with os.fdopen(fd, "wb") as raw:
        with wave.open(raw, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)  # s16le
            wf.setframerate(16000)
            wf.writeframes(pcm_bytes)
    # run whisper-cli against wav_path
finally:
    try:
        os.unlink(wav_path)
    except FileNotFoundError:
        pass
```

### Pattern 3: Reuse Existing `VolumeFader` `"voice"` Reason
**What:** `py_modules/domains/playback/volume.py:384` already supports `"voice"` in `self._duck_reasons`!
```python
fader = getattr(self._plugin, "_volume_fader", None)
if fader is not None and hasattr(fader, "set_duck_reason"):
    await fader.set_duck_reason("voice", True)
try:
    # record audio with parec
    ...
finally:
    if fader is not None and hasattr(fader, "set_duck_reason"):
        await fader.set_duck_reason("voice", False)
```
When the mic stops (silence, second tap, 8s timeout, cancel, or exception), `finally` guarantees immediate restoration of playback volume.

### Pattern 4: PipeWire Source Enumeration (Excluding Monitor Sinks)
**What:** Run `pactl list sources short` via `_build_deck_command` with `LD_LIBRARY_PATH` stripped. Parse tab-separated columns (`index\tname\tmodule\tspec\tstate`). Skip any source whose name ends with `.monitor` (those are output monitor loopback sinks, not microphones). Also check `pactl get-default-source` to mark the active default.

### Pattern 5: Settings Schema, `CHORD_ACTIONS`, and `StorageDashboardCard` Integration
- **Settings keys** (in `py_modules/contracts/settings.py` + `py_modules/core/config.py` `DEFAULT_SETTINGS` + `py_modules/core/settings_rpc.py`):
  - `voice_search_enabled: bool = False` (D-13: strictly OFF by default)
  - `voice_search_binary_path: str = ""` (D-03: optional custom override)
  - `voice_search_model: Literal["tiny", "base", "small"] = "base"` (D-02)
  - `voice_search_language: str = "auto"` (D-11: `"auto"` or UI locale code)
  - `voice_search_mic_source: str = ""` (D-12: `""` = PipeWire default source)
- **Chord action** (in `src/contracts/types.ts:306` `ChordActionId` and `src/core/chords.ts:66` `CHORD_ACTIONS` + `DEFAULT_CHORD_BINDINGS`):
  - Add `"voice_search"` to `ChordActionId`, `{ id: "voice_search", label: "Voice Search (Push-to-Talk)" }` to `CHORD_ACTIONS`, and `voice_search: []` (unbound by default per D-04) to `DEFAULT_CHORD_BINDINGS`.
- **Storage bucket** (in `py_modules/core/settings_rpc.py:361` `get_storage_usage` + `src/features/settings/StorageDashboardCard.tsx:36` `StorageRow`):
  - Add optional `voice_models: { bytes, files, path, models: [...] }` bucket to `get_storage_usage()` scanning `os.path.join(str(common.CACHE_DIR), "voice_models")`.
  - Add `"voice_models"` row to `StorageDashboardCard` with clear/delete action per model or all models.
- **Settings UI location:** Place the Voice Search setup card inside `ControlsChordsCategory.tsx` (alongside Notifications & Chords / Controller Navigation) — it owns controller-driven input triggers. Add keywords so live Settings search finds it immediately (`voice microphone whisper stt speech spraak`).

### Anti-Patterns to Avoid
- **Logging transcripts or audio:** Even at `DEBUG` level, never write PCM bytes, WAV paths with content, or raw transcribed user text to `decky.logger`. Log only structured event metadata (e.g. `intent="play"`, `source="spotify"`, `duration_ms=2340`, `ok=True`).
- **Including voice files in Diagnostics Zip:** `py_modules/core/privacy.py` only zips redacted logs, sanitized settings, and runtime state; ensure `voice_models` binaries and any temp WAVs are never collected and add a test asserting this.
- **Using `flow-children="row"`:** Always use `flow-children="horizontal"` on mic/status/model pill groups.
- **Blocking the asyncio event loop:** Run `pactl`, `whisper-cli`, and model downloads in `asyncio.create_subprocess_exec` or executor threads (`_exec`), never blocking `subprocess.run` on the main loop.
- **Forgetting to unlink on cancel/timeout:** Always handle `asyncio.CancelledError` and subprocess timeouts inside `try ... finally` so temp WAVs never linger on disk and `_duck_reasons["voice"]` never sticks.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| PCM → dBFS math | Custom math loop | Reuse `compute_pcm_dbfs()` from `py_modules/features/cutscene.py:117` | Already pure-stdlib, tested, edge-case safe (returns `-120.0` on empty/short buffers). |
| Deterministic subprocess kill | Ad-hoc `proc.kill()` | Reuse 50ms `SIGTERM` → 40ms `SIGKILL` pattern from `spectrum.py:194-210` | Guarantees `<100ms` teardown when user taps stop or hits 8s timeout. |
| Volume ducking during mic capture | Manual `pactl set-sink-input-volume` | `VolumeFader.set_duck_reason("voice", True/False)` (`volume.py:478`) | Already handles `"voice"` alongside `"game"`, `"overlay"`, `"cutscene"`, and sleep lock. |
| Offline music search | Custom file crawler | `StorageService.list_local_tracks(query)` (`storage.py:1623`) | Already indexed by Phase 40 with case-insensitive matching on title/artist/album/path. |
| WAV file headers | Manual `struct.pack("RIFF...")` | Python stdlib `wave` module | Handles header byte-order and chunk sizes cleanly. |

## Common Pitfalls

### Pitfall 1: `parec` Captures Monitor Sink Instead of Microphone
**What goes wrong:** Passing a `.monitor` source records speakers/game audio instead of user speech.
**How to avoid:** Filter out any source name ending in `.monitor` when enumerating `pactl list sources short`. When `voice_search_mic_source` is empty, use `pactl get-default-source` and verify it is not a `.monitor` source.

### Pitfall 2: Whisper Hallucinations on Silence
**What goes wrong:** `whisper.cpp` outputs `[BLANK_AUDIO]`, `(silence)`, `[Music]`, or repeated punctuation on quiet clips.
**How to avoid:** (1) Skip invoking `whisper-cli` if the captured audio never crossed the speech RMS threshold (return `{ ok: False, reason: "no_speech" }`). (2) Strip bracketed/parenthesized annotations matching `^\[.*\]$` or `^\(.*\)$` and reject empty/whitespace-only results.

### Pitfall 3: `whisper-cli` Runs Slowly on Handheld Steam Deck
**What goes wrong:** Choosing `small` (~466 MB) causes noticeable 3–8s CPU transcription delays on the 4-core Zen 2 APU, and running without `-t 4` or timeout can stall.
**How to avoid:** Default to `base` (~142 MB) or `tiny` (~75 MB), display a clear storage/speed warning next to `small` in Settings (D-02), pass `-t 4`, and enforce a hard subprocess timeout (e.g., `20s`) with `<100ms` kill on timeout/cancel.

### Pitfall 4: `whisper-cli` Missing or Unexecutable After Download
**What goes wrong:** `LD_LIBRARY_PATH` from Decky Loader breaks `whisper-cli` shared libraries (`libstdc++`, `libgomp`), or downloaded binary lacks `+x`.
**How to avoid:** Always pop `LD_LIBRARY_PATH` before spawning, `chmod 0o755` downloaded binaries, and verify SHA256 before moving into place atomically (`os.replace`).

### Pitfall 5: `SearchTab` Focus Loss When Triggered via In-Game Chord
**What goes wrong:** Opening a modal or moving focus steals input from an active game.
**How to avoid:** When triggered from the controller chord (`source="chord"`), emit `voice_search_state` / `SilentBanner` toast (`pointerEvents: "none"`) only — never call focus grabs or open modals automatically.

### Pitfall 6: `RPC_SPECS` / `rpcClient.ts` / `main.Plugin` Drift
**What goes wrong:** Contract test `tests/contract/test_plugin_api.py` or `npm run codegen:check` fails if a new RPC is added to only one layer.
**How to avoid:** Add every new RPC to `py_modules/contracts/rpc.py`, `main.py` (`Plugin`), and `src/core/rpcClient.ts`, then run `npm run codegen` and `python3 -m pytest tests/contract`.

## Environment Availability

| Dependency | Required By | Available (Research Host) | Version | Fallback |
|------------|------------|---------------------------|---------|----------|
| `python3` | Unit & contract tests | ✓ | Termux Python 3.13 | — |
| `node` / `pnpm` | Build, lint, Vitest, CDP bundle | ✓ | — | — |
| `parec` / `pactl` | Live mic capture & source listing | ✗ (Termux host, target is SteamOS) | — | Mocked in unit tests; graceful unavailable state on Steam Machine without mic |
| `whisper-cli` | Live STT transcription | ✗ (optional external binary) | — | Graceful fallback UI + setup card (D-01, D-14) |

**Missing dependencies with no fallback:** None for development/testing (all unit/contract/Vitest/CDP tests run offline without mic or `whisper-cli`).

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Python test runner | `pytest` (`python3 -m pytest tests/unit tests/contract`) |
| Frontend test runner | `vitest` (`npx vitest run`) |
| Contract codegen check | `npm run codegen:check` |
| Typecheck / Lint / Bundle | `npm run typecheck && npm run lint && npm run build && npm run check:bundle` |
| CDP verification | `node scripts/build-cdp-bundle.mjs` + `scripts/cdp-tests/23-phase43-voice-search.mjs` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| VOICE-01 | Binary detection, `pactl` source parsing (excludes `.monitor`), `whisper-cli` cmd & output cleanup | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "engine or source or whisper" -x` | ❌ Wave 0 |
| VOICE-01 | EN/NL intent parser (`play`/`speel`, `search`/`zoek`, `pause`/`pauze`, `resume`/`hervat`, `next`/`skip`/`volgende`, `previous`/`vorige`, `like`/`favoriet`) | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "intent" -x` | ❌ Wave 0 |
| VOICE-01 | `parec` silence auto-stop (~1.5s), 8s hard timeout, `<100ms` kill, `0o600` temp WAV creation & unconditional unlink | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "recorder or privacy" -x` | ❌ Wave 0 |
| VOICE-01 | `"voice"` ducking set/restore, smart routing, offline Phase 40 `local_music` fallback, no transcript logging, not in Diagnostics Zip | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "service or fallback or diagnostics" -x` | ❌ Wave 0 |
| VOICE-01 | Model manager (`tiny`/`base`/`small` metadata, SHA256 verify/reject, disk usage, delete) | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "model" -x` | ❌ Wave 0 |
| VOICE-01 | 1:1 RPC contract alignment (`RPC_SPECS` ↔ `main.Plugin` ↔ `rpcClient.ts`) | contract | `python3 -m pytest tests/contract/test_plugin_api.py -x` | ✅ (extend) |
| VOICE-01 | Chord action `voice_search` (unbound default) | unit | `npx vitest run src/core/chords.test.ts` | ✅ (extend) |
| VOICE-01 | All 9 locales have every new `voiceSearch.*` key | unit | `npx vitest run src/i18n/i18n.test.ts` | ✅ (auto-checks) |
| VOICE-01 | `SearchTab` mic button (idle/listening/processing/unavailable), QAM button, Settings card, `StorageDashboardCard` voice models row | unit | `npx vitest run src/features/library/SearchTab.test.tsx src/features/settings/SettingsTab.test.tsx` | ✅ (extend) |
| VOICE-01 | Live Steam Machine UI verification (idle, unavailable/fallback, Settings card, zero `flow-children="row"`) | CDP | `node scripts/build-cdp-bundle.mjs --only 23-phase43-voice-search` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** Targeted `pytest` or `vitest` file for the edited module.
- **Per wave merge:** `python3 -m pytest tests/unit tests/contract && npx vitest run && npm run codegen:check`.
- **Phase gate:** Full suite + `npm run typecheck && npm run lint && npm run build && npm run check:bundle`.

### Wave 0 Gaps
- [ ] `tests/unit/test_voice_search.py` — comprehensive pure-stdlib backend tests for `engine`, `models`, `recorder`, `intent`, and `service` (mocking `parec`, `pactl`, `whisper-cli`, `VolumeFader`, `StorageService`).
- [ ] `scripts/cdp-tests/23-phase43-voice-search.mjs` — read-only CDP verification module checking idle/unavailable mic state, Voice Search Settings card, `StorageDashboardCard`, and zero `flow-children="row"`.

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | Local-only microphone feature; reuses existing Spotify auth when online. |
| V3 Session Management | no | No new sessions or tokens. |
| V4 Access Control | yes | Opt-in default OFF (`voice_search_enabled=False`); `0o600` temp WAV file mode; validate custom binary path is an existing executable regular file (reject shell metacharacters, always `exec` list form — never `shell=True`). |
| V5 Input Validation | yes | Validate `model_id` against allow-list `("tiny", "base", "small")`; validate `language` against allow-list; validate `mic_source` rejects leading `-` and `.monitor`; sanitize `whisper-cli` stdout. |
| V6 Cryptography | yes | Verify downloaded models / optional `whisper-cli` binary against pinned `SHA256` digests using `hashlib.sha256` before atomic `os.replace`. |
| V9 Privacy / Logging | yes | Immediately unlink temp WAV in `finally`; never log audio bytes or raw transcripts; verify Diagnostics Zip excludes voice audio/transcripts/models. |

### Known Threat Patterns for Subprocess + Audio Stack
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Command injection via custom binary path / mic source | Tampering / EoP | Always use `create_subprocess_exec(*argv)` list form, never `shell=True`; reject arguments starting with `-`; verify `os.path.isfile` + `os.access(..., os.X_OK)`. |
| Stale voice recordings left on disk | Information Disclosure | `tempfile.mkstemp` + `os.fchmod(fd, 0o600)` + unconditional `os.unlink()` in `finally`. |
| Malicious / corrupted model or binary download | Tampering | Mandatory HTTPS + SHA256 digest verification before moving into `CACHE_DIR/voice_models/`. |
| Transcript leakage in bug reports | Information Disclosure | Never pass raw transcript strings to `decky.logger`; keep Diagnostics Zip strictly scoped to redacted logs + sanitized settings. |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Exact SHA256 hashes and release asset URLs for `ggml-tiny.bin`, `ggml-base.bin`, `ggml-small.bin`, and Linux `x86_64` `whisper-cli` release tarball should be pinned from upstream GitHub/HuggingFace releases during implementation. | D-02, D-03 | If a hardcoded URL moves or hash mismatches, the download fails cleanly (SHA256 gate rejects it) and UI shows manual setup instructions. |
| A2 | `vosk` / `sherpa-onnx` fallback detection checks for CLI binaries (`vosk-transcriber`, `sherpa-onnx-offline`) on `PATH` when `whisper-cli` is absent; full model download UI targets `whisper.cpp` primary. | D-01 | Low risk — users without `whisper-cli` still get graceful fallback & clear setup guidance. |

## Open Questions

1. **SHA256-pinned `whisper-cli` & GGML model URLs**
   - What we know: `ggml-org/whisper.cpp` hosts models on HuggingFace (`ggerganov/whisper.cpp`) and prebuilt releases on GitHub Releases.
   - Recommendation: Keep URLs and SHA256 constants centralized in `py_modules/features/voice/models.py` with HTTPS-only validation and graceful offline/mismatch errors showing clear manual install instructions.

2. **Confident match threshold for `"Play ..."` / `"Speel ..."` auto-play (D-07)**
   - What we know: Users expect `"Play Synthwave"` or `"Speel Queen"` to immediately start playback when there is a clear top match, and fall back to populating `SearchTab` when ambiguous or empty.
   - Recommendation: Auto-play if `tracks[0]` (or `artists[0]`/`playlists[0]` when query matches) exists and its normalized name/artist has a strong match (exact, prefix, or token overlap ≥ 0.6); otherwise return `action="search"` and populate `SearchTab`.

## Sources

### Primary (HIGH confidence)
- `py_modules/domains/playback/volume.py:272-480` — `VolumeFader._duck_reasons` (including existing `"voice"` reason at line 384) and `set_duck_reason()`.
- `py_modules/features/spectrum.py:194-210` — `<100ms` `parec` termination pattern (`SIGTERM` 50ms → `SIGKILL` 40ms).
- `py_modules/features/cutscene.py:117-127,206-241` — `compute_pcm_dbfs()` pure-stdlib RMS helper and `LD_LIBRARY_PATH`-stripped `parec` invocation.
- `py_modules/domains/library/discovery.py:37-250` — `search_spotify()` helper.
- `py_modules/core/storage.py:1623-1640` — `StorageService.list_local_tracks(query)` for Phase 40 offline fallback.
- `py_modules/contracts/rpc.py:370-457` — `RPC_SPECS` registry.
- `src/core/chords.ts:66-86` & `src/contracts/types.ts:306-316` — `CHORD_ACTIONS` & `ChordActionId`.
- `src/features/settings/StorageDashboardCard.tsx:36-180` & `py_modules/core/settings_rpc.py:361-417` — storage usage buckets & card UI.
- `py_modules/core/privacy.py:374-452` — Diagnostics Zip contents & sanitization.
- `scripts/cdp-tests/22-phase42-audio-dsp.mjs` & `scripts/build-cdp-bundle.mjs` — CDP test module pattern.
- `github.com/ggml-org/whisper.cpp` — `whisper-cli` flags (`-m`, `-f`, `-l`, `-nt`, `-np`, `-t`) and GGML model sizes (`tiny` ~75 MiB, `base` ~142 MiB, `small` ~466 MiB).

### Secondary (LOW confidence — flagged in Assumptions Log)
- Specific pinned SHA256 digests / release asset URLs for optional runtime downloads (to be pinned verbatim during implementation).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — zero new dependencies; pure-stdlib + existing SteamOS binaries.
- Architecture: HIGH — every reuse point verified directly by reading the repo files.
- Pitfalls: HIGH — grounded in Deckify's hard invariants and `whisper.cpp` runtime behavior.

**Research date:** 2026-12-14
**Valid until:** 2027-01-13 (30 days for stable internal architecture)
