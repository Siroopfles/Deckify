# Phase 43: Offline Voice Search - Pattern Map

**Mapped:** 2026-12-14
**Files analyzed:** 25 (8 new, 17 modified / extended incl. 9 locales)
**Analogs found:** 23 / 25

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `py_modules/features/voice/__init__.py` | utility (barrel) | n/a | `py_modules/features/local_music/__init__.py` | exact |
| `py_modules/features/voice/engine.py` | service | request-response (subprocess) | `py_modules/features/cutscene.py` | role-match |
| `py_modules/features/voice/models.py` | service | file-I/O | `py_modules/core/settings_rpc.py` (`_clear_dir_safely`, `get_storage_usage`) | role-match |
| `py_modules/features/voice/recorder.py` | service | streaming (PipeWire `parec`) | `py_modules/features/cutscene.py` & `py_modules/features/spectrum.py` | exact |
| `py_modules/features/voice/intent.py` | utility | transform | none (pure-stdlib EN/NL parser) | no-analog |
| `py_modules/features/voice/service.py` | service | event-driven + request-response | `py_modules/domains/playback/volume.py` & `py_modules/core/storage.py` | role-match |
| `tests/unit/test_voice_search.py` | test | unit | none (new feature package tests; follow repo `pytest` style) | no-analog |
| `scripts/cdp-tests/23-phase43-voice-search.mjs` | test | request-response (CDP DOM check) | `scripts/cdp-tests/22-phase42-audio-dsp.mjs` | exact |
| `py_modules/contracts/settings.py` | config / contract | n/a | `py_modules/contracts/settings.py` (in-place) | exact |
| `py_modules/core/config.py` | config | file-I/O | `py_modules/core/config.py` (in-place) | exact |
| `py_modules/core/settings_rpc.py` | controller (RPC) | request-response + file-I/O | `py_modules/core/settings_rpc.py` (lines 361-430) | exact |
| `py_modules/contracts/rpc.py` | config / contract | n/a | `py_modules/contracts/rpc.py` (lines 448-457) | exact |
| `main.py` | controller | request-response | `py_modules/contracts/rpc.py` (`Plugin` methods mirror) | exact |
| `src/core/rpcClient.ts` | utility (RPC client) | request-response | `src/core/rpcClient.ts` (lines 450-520) | exact |
| `src/contracts/types.ts` | config / types | n/a | `src/contracts/types.ts` (lines 306-340) | exact |
| `src/core/chords.ts` | config / utility | event-driven | `src/core/chords.ts` (lines 66-86) | exact |
| `src/features/library/SearchTab.tsx` | component | request-response + event-driven | `src/features/library/SearchTab.tsx` (in-place) | exact |
| `src/app/qam/QuickAccessMenu.tsx` | component | request-response + event-driven | `src/app/qam/QuickAccessMenu.tsx` (in-place) | exact |
| `src/features/settings/ControlsChordsCategory.tsx` | component | CRUD (settings) | `src/features/settings/ControlsChordsCategory.tsx` (lines 22-71) | exact |
| `src/features/settings/StorageDashboardCard.tsx` | component | CRUD (storage) | `src/features/settings/StorageDashboardCard.tsx` (lines 36-140) | exact |
| `src/i18n/locales/*.ts` (9 locales) | config | n/a | existing locale files | exact |
| `tests/contract/test_plugin_api.py` | test | contract | existing file (extend) | exact |
| `src/core/chords.test.ts` | test | unit | existing file (extend) | exact |
| `src/features/library/SearchTab.test.tsx` | test | unit | existing file (extend) | exact |
| `src/features/settings/SettingsTab.test.tsx` | test | unit | existing file (extend) | exact |

## Pattern Assignments

### `py_modules/features/voice/__init__.py` (utility / barrel)

**Analog:** `py_modules/features/local_music/__init__.py`

**Re-export pattern** (lines 1-33):
```python
"""Pure-stdlib local music metadata parser and symlink-safe library scanner."""

from py_modules.features.local_music.metadata import (
    ...
)
from py_modules.features.local_music.scanner import (
    ...
)

__all__ = [
    ...
]
```
Apply identically to re-export `VoiceSearchService`, `parse_voice_intent`, and `WHISPER_MODELS`.

---

### `py_modules/features/voice/recorder.py` (service, streaming PipeWire `parec`)

**Analogs:** `py_modules/features/cutscene.py` (lines 117-127, 180-241) and `py_modules/features/spectrum.py` (lines 194-210)

**Pure-stdlib PCM dBFS helper — REUSE directly, do not rewrite** (`cutscene.py` lines 117-127):
```python
def compute_pcm_dbfs(pcm_bytes: bytes) -> float:
    """Compute RMS level in dBFS from 16-bit signed little-endian mono PCM bytes."""
    if not pcm_bytes or len(pcm_bytes) < 2:
        return -120.0

    sample_count = len(pcm_bytes) // 2
    usable_len = sample_count * 2
    samples = struct.unpack(f"<{sample_count}h", pcm_bytes[:usable_len])
    mean_square = sum(s * s for s in samples) / sample_count
    rms = math.sqrt(mean_square) / 32768.0
    return 20.0 * math.log10(max(rms, 1e-6))
```

**Sanitized subprocess environment** (`cutscene.py` lines 180-184):
```python
def _build_sanitized_env(base_env: dict[str, str] | None = None) -> dict[str, str]:
    """Return a subprocess environment copy with ``LD_LIBRARY_PATH`` removed."""
    env = dict(os.environ if base_env is None else base_env)
    env.pop("LD_LIBRARY_PATH", None)
    return env
```

**Deterministic `<100ms` async subprocess termination** (`spectrum.py` lines 194-210):
```python
    async def _terminate_proc(self) -> None:
        """Terminate parec deterministically within <100ms (SIGTERM 50ms + SIGKILL 40ms)."""
        proc = self._proc
        self._proc = None
        if proc is None or proc.returncode is not None:
            return
        try:
            proc.terminate()
            await asyncio.wait_for(proc.wait(), timeout=0.05)
        except (TimeoutError, ProcessLookupError):
            try:
                proc.kill()
                await asyncio.wait_for(proc.wait(), timeout=0.04)
            except Exception:
                pass
        except Exception:
            pass
```

**Sync termination variant** (`cutscene.py` lines 219-241): uses `proc.terminate(); proc.wait(timeout=0.05)` then `proc.kill(); proc.wait(timeout=0.04)`.

**Privacy-safe `0o600` temp WAV** (from RESEARCH.md Pattern 2): use `tempfile.mkstemp(prefix="deckify-voice-", suffix=".wav")` + `os.fchmod(fd, 0o600)` + stdlib `wave.open` (1 ch, 2 bytes `s16le`, `16000` Hz) + unconditional `os.unlink(wav_path)` inside `finally`.

---

### `py_modules/features/voice/service.py` (service, event-driven + request-response)

**Analogs:** `py_modules/domains/playback/volume.py` (lines 384-392, 478-480) and `py_modules/core/storage.py` (lines 1623-1643)

**Existing `"voice"` duck reason — REUSE directly** (`volume.py` lines 384-392, 478-480):
```python
        if "voice" in self._duck_reasons:
            if settings.get("ducking_mode", "proportional") == "proportional":
                atten_pct = float(settings.get("ducking_proportional_pct", 50))
                voice_factor = ceiling_factor * max(0.05, 1.0 - (atten_pct / 100.0))
            else:
                voice_vol = float(settings.get("voice_ducking_volume", 25))
                base_spotify_vol = float(getattr(self.plugin, "_poll_volume", 80) or 80)
                voice_factor = min(1.0, voice_vol / max(1.0, base_spotify_vol))
            final_factor = min(in_game_factor, voice_factor)
```
```python
    async def set_duck_reason(self, reason: str, active: bool) -> None:
        """Toggle a named duck reason (e.g. 'overlay', 'cutscene') while respecting sleep lock."""
        await self.set_ducking(bool(active), reason=str(reason))
```
Call `await fader.set_duck_reason("voice", True)` before capture and `await fader.set_duck_reason("voice", False)` in `finally`.

**Offline local library fallback — REUSE directly** (`storage.py` lines 1623-1643):
```python
    def list_local_tracks(self, query: str = "") -> list[dict[str, Any]]:
        """List shared local tracks, optionally filtered by case-insensitive substring query."""
        q = str(query or "").strip().lower()
        ...
```
Performs case-insensitive `LIKE` matching across `title`, `artist`, `album`, and `path`.

---

### `py_modules/contracts/settings.py` (config / contract)

**Analog:** `py_modules/contracts/settings.py` (lines 13-80)

**FieldMeta + Literal contract pattern** (`settings.py` lines 20-26, 72-80):
```python
    audio_backend: Annotated[
        Literal["librespot", "spotify_client"],
        FieldMeta(
            options=("librespot", "spotify_client"),
            description="Active Spotify Connect playback engine",
        ),
    ] = "librespot"
```
Follow this exact pattern for `voice_search_enabled: bool = False`, `voice_search_binary_path: str = ""`, `voice_search_model: Literal["tiny", "base", "small"] = "base"`, `voice_search_language: str = "auto"`, and `voice_search_mic_source: str = ""`.

---

### `py_modules/core/settings_rpc.py` (controller, storage usage)

**Analog:** `py_modules/core/settings_rpc.py` (lines 361-428)

**Storage bucket + safe clear pattern** (`settings_rpc.py` lines 390-428):
```python
        payload: dict[str, Any] = {
            "ok": True,
            "image_cache": {**_scan_cache_dir(image_dir), "path": image_dir},
            "lyrics_cache": {**_scan_cache_dir(lyrics_dir), "path": lyrics_dir},
            "spotify_cache": {**spotify_total, "path": spotify_dirs[0]},
            "offline_summary": {"count": offline["files"], "bytes": offline["bytes"]},
            "disk": {
                "free_bytes": int(common.get_disk_free_bytes(disk_path)),
                "total_bytes": total_bytes,
                "path": disk_path,
            },
        }
```
```python
def _clear_dir_safely(cache_dir: str) -> tuple[int, int, list[str]]:
    """Delete top-level regular files in ``cache_dir`` validated via resolve_safe_cache_path."""
    from py_modules.core.paths import resolve_safe_cache_path
```
Add `voice_models` bucket scanning `os.path.join(str(common.CACHE_DIR), "voice_models")` and run via `_m("_exec", _exec)(_run)`.

---

### `py_modules/contracts/rpc.py` (config / contract)

**Analog:** `py_modules/contracts/rpc.py` (lines 448-457)

**RPC_SPECS entry pattern:**
```python
    # Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking (DSP-01..DSP-05)
    "get_bt_audio_profiles": RpcMethodSpec("get_bt_audio_profiles", (), "GenericOkResult"),
    "save_bt_audio_profile": RpcMethodSpec("save_bt_audio_profile", ("str", "dict[str, Any]"), "GenericOkResult"),
    "set_overlay_muted": RpcMethodSpec("set_overlay_muted", ("bool",), "GenericOkResult"),
```
Mirror every new Phase 43 RPC 1:1 in `py_modules/contracts/rpc.py`, `main.py`, and `src/core/rpcClient.ts`.

---

### `src/core/rpcClient.ts` (utility / RPC client)

**Analog:** `src/core/rpcClient.ts` (lines 450-515)

**Typed `invokeOk` wrapper pattern:**
```typescript
  getSavedAlbums: (
    offset: number,
  ): Promise<GenericOkResult & { albums?: AlbumItem[]; total?: number }> =>
    invokeOk("get_saved_albums", offset),
```

---

### `src/core/chords.ts` & `src/contracts/types.ts` (config / event-driven)

**Analogs:** `src/contracts/types.ts` (lines 306-316) and `src/core/chords.ts` (lines 66-86)

**Chord registry pattern:**
```typescript
export type ChordActionId =
  | "previous"
  | "next"
  | "play_pause"
  | "volume_up"
  | "volume_down"
  | "toggle_like"
  | "cycle_pinned"
  | "toggle_lyrics";
```
```typescript
export const CHORD_ACTIONS: ReadonlyArray<ChordActionMeta> = [
  ...
  { id: "toggle_lyrics", label: "Toggle Lyrics HUD" },
];

export const DEFAULT_CHORD_BINDINGS: Record<ChordActionId, number[]> = {
  ...
  toggle_lyrics: [],
};
```
Add `"voice_search"` to `ChordActionId`, `{ id: "voice_search", label: "Voice Search (Push-to-Talk)" }` to `CHORD_ACTIONS`, and `voice_search: []` (unbound by default per D-04).

---

### `src/features/settings/ControlsChordsCategory.tsx` (component, CRUD)

**Analog:** `src/features/settings/ControlsChordsCategory.tsx` (lines 22-63)

**Settings entry registration pattern:**
```typescript
    {
      id: "controls-chords",
      categoryId: "controls_chords",
      title: "Notifications & Chords",
      keywords: "chord shortcut button binding notifications toast gamepad steam qam",
      node: renderNotificationsChordsCard({ ... }),
    },
```
Add a `controls-voice-search` entry with `keywords: "voice microphone whisper stt speech spraak"`.

---

### `src/features/settings/StorageDashboardCard.tsx` (component, CRUD)

**Analog:** `src/features/settings/StorageDashboardCard.tsx` (lines 8-42, 75-93)

**Storage row + confirmation modal pattern:**
```typescript
interface StorageRow {
  id: "image" | "lyrics" | "spotify" | "offline";
  label: string;
  bytes: number;
  detail: string;
  color: string;
}
```
Extend `StorageRow["id"]` union with `"voice_models"`. Keep `flow-children="horizontal"` on modal/action button groups (line 75).

---

### `scripts/cdp-tests/23-phase43-voice-search.mjs` (test, CDP)

**Analog:** `scripts/cdp-tests/22-phase42-audio-dsp.mjs` (lines 1-120)

**Read-only CDP module pattern:**
- Export `name = "23-phase43-voice-search"` and `async function run(ctx)`.
- Record `initialErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0`.
- Query inside `[data-testid="deckify-modal-shell"] || [data-deckify-modal-shell="true"] || [role="dialog"] || document`.
- Assert `scope.querySelectorAll('[flow-children="row"]').length === 0` and zero new `pageerror`s.
- Do not mutate settings or trigger live microphone input.
- Rebuild bundle with `node scripts/build-cdp-bundle.mjs`.

---

## Shared Patterns

### Subprocess Environment Isolation (`LD_LIBRARY_PATH` stripping)
**Source:** `py_modules/features/cutscene.py` (lines 180-184)
**Apply to:** `engine.py` (`pactl`, `whisper-cli`) and `recorder.py` (`parec`). Always strip `LD_LIBRARY_PATH` and use `create_subprocess_exec(*argv)` list form (never `shell=True`).

### Deterministic `<100ms` Subprocess Teardown
**Source:** `py_modules/features/spectrum.py` (lines 194-210)
**Apply to:** `recorder.py` (`parec` stop/timeout/cancel) and `engine.py` (`whisper-cli` timeout/cancel). `SIGTERM` 50ms → `SIGKILL` 40ms.

### Spatial Navigation (`flow-children="horizontal"`)
**Source:** `src/features/settings/StorageDashboardCard.tsx` (line 75) & `GEMINI.md` (line 224)
**Apply to:** All new horizontal button/pill/status groups in `SearchTab.tsx`, `QuickAccessMenu.tsx`, `ControlsChordsCategory.tsx`, and `StorageDashboardCard.tsx`. Never use `flow-children="row"`.

### Privacy & Logging Guardrail
**Source:** `43-CONTEXT.md` (D-13) & `GEMINI.md` (line 124)
**Apply to:** All files in `py_modules/features/voice/`. Never log raw audio bytes or raw user transcripts; always unlink `0o600` temp WAVs in `finally`; never include `voice_models` or temp WAVs in Diagnostics Zip.

### Error Handling & i18n
**Source:** `GEMINI.md` (lines 112-117, 134) & `43-CONTEXT.md` (D-15)
**Apply to:** All new RPCs return `{ "ok": False, "error": ... }` on failure without crashing the event loop; all user-facing strings added across all 9 locales via `useTranslation()`.

## No Analog Found

Files with no close match (planner should use `43-RESEARCH.md` patterns directly):

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `py_modules/features/voice/intent.py` | utility | transform | First pure-stdlib EN/NL voice intent parser in repo; follow RESEARCH.md D-08 spec (`play`/`speel`, `search`/`zoek`, `pause`/`pauze`, `resume`/`hervat`, `next`/`skip`/`volgende`, `previous`/`vorige`, `like`/`favoriet`). |
| `tests/unit/test_voice_search.py` | test | unit | New feature package test suite; mock `parec`, `pactl`, `whisper-cli`, `VolumeFader`, and `StorageService`. |

## Metadata

**Analog search scope:** `py_modules/features/`, `py_modules/domains/playback/`, `py_modules/core/`, `py_modules/contracts/`, `src/core/`, `src/contracts/`, `src/features/settings/`, `src/features/library/`, `src/app/qam/`, `scripts/cdp-tests/`
**Files scanned:** 17 (all verified git-tracked via `git ls-files`)
**Pattern extraction date:** 2026-12-14
