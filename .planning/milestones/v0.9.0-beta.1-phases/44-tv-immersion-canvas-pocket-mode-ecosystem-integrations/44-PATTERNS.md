# Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations - Pattern Map

**Mapped:** 2026-12-14
**Files analyzed:** 25 (7 new production/CDP files, 13 modified core/UI files, 5 new Python unit test files)
**Analogs found:** 24 / 25 (every new file has a git-tracked analog except the pure-stdlib MQTT 3.1.1 / HTTP Webhook outbound emitter protocol, which uses existing redaction/atomic-I/O analogs for storage and security)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `py_modules/integrations/cdp/canvas.py` | service | request-response | `py_modules/integrations/cdp/client.py` | exact |
| `py_modules/features/pocket_mode.py` | service | file-I/O | `py_modules/features/eco.py` | exact |
| `py_modules/features/wol.py` | utility | request-response | `py_modules/features/dock.py` | role-match |
| `py_modules/features/ha_emitter.py` | service | event-driven | `py_modules/core/atomic_io.py` + `py_modules/core/logging.py` | partial (no outbound MQTT/webhook analog) |
| `py_modules/features/flatpak_installer.py` | service | streaming | `py_modules/core/process.py` + `py_modules/features/voice/models.py` | role-match |
| `src/app/overlay/PocketModeOverlay.tsx` | component | event-driven | `src/app/overlay/DeckifyOverlay.tsx` | exact |
| `scripts/cdp-tests/24-phase44-eco.mjs` | test | request-response | `scripts/cdp-tests/23-phase43-voice-search.mjs` | exact |
| `src/app/overlay/DeckifyOverlay.tsx` | component | event-driven | `src/app/overlay/DeckifyOverlay.tsx` | self (modify) |
| `src/app/overlay/DeckifyOverlayWrapper.tsx` | provider | event-driven | `src/app/overlay/DeckifyOverlayWrapper.tsx` | self (modify) |
| `src/app/tv/TvSplitView.tsx` | component | event-driven | `src/app/tv/TvSplitView.tsx` | self (modify) |
| `src/features/playback/DevicesTab.tsx` | component | CRUD | `src/features/playback/DevicesTab.tsx` | self (modify) |
| `src/app/qam/QuickAccessMenu.tsx` | component | event-driven | `src/app/qam/QuickAccessMenu.tsx` | self (modify) |
| `src/core/chords.ts` | store | event-driven | `src/core/chords.ts` | self (modify) |
| `src/features/settings/AppearanceHudCategory.tsx` | component | CRUD | `src/features/settings/AppearanceHudCategory.tsx` | self (modify) |
| `src/features/settings/PlaybackEngineCategory.tsx` | component | streaming | `src/features/settings/PlaybackEngineCategory.tsx` | self (modify) |
| `src/features/settings/SystemStorageCategory.tsx` | component | CRUD | `src/features/settings/SystemStorageCategory.tsx` | self (modify) |
| `src/features/onboarding/OnboardingWizardModal.tsx` | component | streaming | `src/features/onboarding/OnboardingWizardModal.tsx` | self (modify) |
| `py_modules/core/config.py` | config | CRUD | `py_modules/core/config.py` | self (modify) |
| `py_modules/contracts/library.py` | model | CRUD | `py_modules/contracts/library.py` | self (modify) |
| `py_modules/features/backup.py` | service | file-I/O | `py_modules/features/backup.py` | self (modify) |
| `py_modules/core/logging.py` | utility | transform | `py_modules/core/logging.py` | self (modify) |
| `tests/unit/test_cdp_canvas.py` | test | request-response | `tests/unit/test_eco.py` | exact |
| `tests/unit/test_pocket_mode.py` | test | file-I/O | `tests/unit/test_eco.py` | exact |
| `tests/unit/test_wol.py` | test | request-response | `tests/unit/test_eco.py` | exact |
| `tests/unit/test_ha_emitter.py` | test | event-driven | `tests/unit/test_eco.py` | exact |
| `tests/unit/test_flatpak_installer.py` | test | streaming | `tests/unit/test_eco.py` | exact |

*All analog paths verified git-tracked via `git ls-files`.*

## Pattern Assignments

### `py_modules/integrations/cdp/canvas.py` (service, request-response)

**Analog:** `py_modules/integrations/cdp/client.py`

**Imports & URL validation pattern** (lines 12-15, 64-69):
```python
from py_modules.core.circuit_breaker import get_breaker
from py_modules.core.config import SPOTIFY_CDP_PORT, decky

DEFAULT_CDP_TIMEOUT = 4.0

def _safe_image_url(url: str | None) -> str:
    """Validate image URL scheme (https:// or data:) before returning to frontend."""
    raw = str(url or "").strip()
    if raw.startswith(("https://", "data:")):
        return raw
    return ""
```

**Core CDP evaluation pattern with circuit breaker** (lines 136-173):
```python
def evaluate_with_registry(
    body_js: str,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    if eval_fn is None:
        from py_modules.domains.audio.engine import _cdp_evaluate
        eval_fn = _cdp_evaluate

    breaker = get_breaker("steam_cdp")
    if not breaker.allow_request():
        decky.logger.debug("steam_cdp circuit breaker open; short-circuiting CDP evaluation")
        return {"ok": False, "error": "CDP circuit breaker open"}
    # ... wraps body_js with _REGISTRY_PREAMBLE_JS and try/catch ...
```
Copy `evaluate_with_registry()` directly and add a strict `https://` allowlist check for Canvas MP4 URLs (never return raw `http://` or unvalidated schemes to CEF).

---

### `py_modules/features/pocket_mode.py` (service, file-I/O)

**Analog:** `py_modules/features/eco.py` + `py_modules/core/atomic_io.py`

**Sysfs reader pattern** (`py_modules/features/eco.py`, lines 15-54):
```python
def _read_sysfs_attr(path: str) -> str:
    try:
        with open(path, encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""
```
Mirror `os.scandir(sysfs_root)` scanning `/sys/class/backlight/*` for `brightness` and `max_brightness` with `OSError` fallback (returning gracefully on desktop/missing sysfs).

**Crash-safe snapshot persistence pattern** (`py_modules/core/atomic_io.py`, lines 52-61):
```python
def atomic_write_json(
    target_path: str,
    data: object,
    mode: int = 0o600,
    indent: int = 2,
    sort_keys: bool = False,
) -> None:
    """Serialize data to JSON in memory and write it atomically to target_path."""
    raw = json.dumps(data, indent=indent, sort_keys=sort_keys)
    atomic_write_bytes(target_path, raw.encode("utf-8"), mode=mode)
```
Write `{ active, backlight_dir, previous_brightness, max_brightness, saved_at }` atomically **before** lowering brightness, and call `restore_if_stale()` during `main.py` `_main()` startup.

---

### `py_modules/features/wol.py` (utility, request-response)

**Analog:** `py_modules/features/dock.py` + `py_modules/core/process.py`

**Subprocess fallback pattern** (`py_modules/features/dock.py`, lines 77-87):
```python
def get_detailed_sinks() -> tuple[list[dict], str]:
    default_sink = ""
    try:
        def_cmd, def_env = _build_deck_command(["pactl", "get-default-sink"])
        def_env.pop("LD_LIBRARY_PATH", None)
        def_proc = subprocess.run(def_cmd, env=def_env, capture_output=True, text=True, timeout=3)
        if def_proc.returncode == 0:
            default_sink = (def_proc.stdout or "").strip()
    except Exception:
        default_sink = ""
```
Reuse `_build_deck_command()` if invoking `ping -c 1 -W 1 <validated_host>` (never `shell=True`). For the magic packet itself, use pure-stdlib `socket.socket(socket.AF_INET, socket.SOCK_DGRAM)` with `SO_BROADCAST` and strict MAC regex validation (see `44-RESEARCH.md` lines 256-274).

---

### `py_modules/features/ha_emitter.py` (service, event-driven)

**Analog:** `py_modules/core/atomic_io.py` (secret file) + `py_modules/features/backup.py` & `py_modules/core/logging.py` (redaction)

*Note: No existing outbound MQTT 3.1.1 or HTTP webhook emitter exists in the repo; follow `44-RESEARCH.md` lines 194-201 & 276-298 for pure-stdlib `urllib.request` POST + `socket`/`struct` MQTT 3.1.1 QoS 0 framing and RFC1918/localhost validation.*

**`0o600` secret persistence pattern** (`py_modules/core/atomic_io.py`, lines 52-61): store optional bearer token / MQTT credentials in `{DECKY_PLUGIN_SETTINGS_DIR}/ha_secrets.json` via `atomic_write_json(..., mode=0o600)` — never inside `settings.json`.

**Redaction guard updates** (`py_modules/features/backup.py`, lines 36-45):
```python
REDACTED_SETTING_KEYS = frozenset({
    "access_token",
    "refresh_token",
    "token_expires_at",
    "active_game_override_snapshot",
    "spotify_client_id",
    "spotify_folder_tree",
    "profiles",
    "active_profile_id",
})
```
Add `ha_webhook_token`, `ha_mqtt_password`, `ha_mqtt_username` here (automatically inherited by `py_modules/core/privacy.py` Diagnostics Zip export) AND in `py_modules/core/logging.py` lines 31-39 (`_SECRET_PATTERNS`).

---

### `py_modules/features/flatpak_installer.py` (service, streaming)

**Analog:** `py_modules/core/process.py` + `py_modules/features/voice/models.py`

**UID 1000 `deck` command wrapper** (`py_modules/core/process.py`, lines 49-85):
```python
def spawn_deck_subprocess_env(extra_env: dict[str, str] | None = None) -> dict[str, str]:
    strip_ld_library_path()
    env = os.environ.copy()
    env.pop("LD_LIBRARY_PATH", None)
    env["XDG_RUNTIME_DIR"] = XDG_RUNTIME_DIR
    env["DBUS_SESSION_BUS_ADDRESS"] = DBUS_SESSION_BUS_ADDRESS
    env["PULSE_SERVER"] = PULSE_SERVER
    env["HOME"] = DECK_HOME
    ...

def _build_deck_command(cmd: list[str], extra_env: dict[str, str] | None = None) -> tuple[list[str], dict[str, str]]:
    ...
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        ...
        return ["runuser", "-u", safe_user, "--", "env", *env_args, *safe_cmd], env
    return safe_cmd, env
```
Call `_build_deck_command(["flatpak", "install", "--user", "-y", "flathub", SPOTIFY_FLATPAK_ID])` where `SPOTIFY_FLATPAK_ID = "com.spotify.Client"` (`py_modules/core/config.py:84`). Reuse `py_modules/features/voice/models.py` conventions for strict identifier validation and lifecycle state (`idle` / `installing` / `completed` / `cancelled` / `error`).

---

### `src/app/overlay/PocketModeOverlay.tsx` & `DeckifyOverlay.tsx` (component, event-driven)

**Analog:** `src/app/overlay/DeckifyOverlay.tsx`

**Imports & theme vars pattern** (lines 1-8):
```typescript
import { FC, useState, useEffect, useRef } from "react";
import { FaMusic, FaPlay, FaPause } from "react-icons/fa";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { FeatureStatus, SyncedLine, isFeatureActive } from "../../contracts/types";
import { getThemeCssVars, useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
```
- `DeckifyOverlay.tsx` (lines 21-41): extend `DeckifyOverlayProps` with `displayMode?: "compact" | "tv-corner"`, `alwaysVisible?: boolean`, `canvasUrl?: string | null`, and `ecoActive?: boolean`. Keep `pointerEvents: "none"` and `DeckifyErrorBoundary mode="silent"`.
- `PocketModeOverlay.tsx`: pure `#000000` fullscreen overlay (`position: "fixed", inset: 0, zIndex: 10050`), catches stray inputs, renders subtle dim unlock hint (`hold Y or B+A for 2s`) with progress ring, lets `volume_up`/`volume_down`/`previous`/`next` chords pass through.

---

### `src/app/overlay/DeckifyOverlayWrapper.tsx` (provider, event-driven)

**Analog:** self-modified (`src/app/overlay/DeckifyOverlayWrapper.tsx`, lines 152-224)

**Status sync & event subscription pattern** (lines 186-220):
```typescript
backendGetStatus().then(syncStatus).catch(() => {});

const unsubMeta = addEventListener<[TrackMeta | null | undefined]>("track_metadata", (meta) => { ... });
const unsubLibre = addEventListener<[LibrespotEventPayload | null | undefined]>("librespot_event", (ev) => { ... });
const unsubSettings = addEventListener<[Partial<EngineSettings> | null | undefined]>("settings_changed", (st) => { ... });
```
Add `eco_status_changed` / `canvas_url` handling and `displayMode` derivation (`settings.tv_mini_hud_mode === "auto"` -> `tv-corner` when `status.tv_context?.is_tv_connected`).

---

### `src/core/chords.ts`, `py_modules/core/config.py`, `py_modules/contracts/library.py` (store/config/model)

**Existing chord action definitions** — update ALL 4 places in sync so `pocket_mode` persists cleanly:
- `src/core/chords.ts` (lines 66-88):
```typescript
export const CHORD_ACTIONS: ReadonlyArray<ChordActionMeta> = [
  ...
  { id: "toggle_lyrics", label: "Toggle Lyrics HUD" },
  { id: "voice_search", label: "Voice Search (Push-to-Talk)" },
];
```
- `py_modules/core/config.py` (lines 90-115):
```python
CHORD_ACTION_IDS = (
    "previous",
    "next",
    "play_pause",
    "volume_up",
    "volume_down",
    "toggle_like",
    "cycle_pinned",
    "toggle_lyrics",
)
```
  *(Note: `voice_search` is currently missing in `config.py` and `library.py` — make sure `"pocket_mode"` is added to both so saved bindings are not silently dropped on reload.)*
- `py_modules/contracts/library.py` (lines 128-140): add `pocket_mode: list[int] | None = None` to `ChordBindingsMap`.

---

### Settings Category Integration Patterns

**Analog:** `src/features/settings/AppearanceHudCategory.tsx`, `PlaybackEngineCategory.tsx`, `SystemStorageCategory.tsx`

All three categories use the same declarative `SettingsEntry[]` builder pattern:
```typescript
{
  id: "playback-engine",
  categoryId: "playback_engine",
  title: "Playback Engine",
  keywords: "engine backend librespot spotify client bitrate quality 320 160 96",
  node: renderPlaybackEngineCard({ ... }),
}
```
- `AppearanceHudCategory.tsx`: add TV Corner Mini-HUD mode/always-visible & Spotify Canvas opt-in + overlay sub-toggle.
- `PlaybackEngineCategory.tsx`: add 1-click Spotify Flatpak installer card (`D-15`).
- `SystemStorageCategory.tsx`: add Wake-on-LAN host manager & Home Assistant Webhook/MQTT emitter card.
- All horizontal button/pill groups MUST use `flow-children="horizontal"` (never `"row"`).

---

### `scripts/cdp-tests/24-phase44-eco.mjs` (test, CDP)

**Analog:** `scripts/cdp-tests/23-phase43-voice-search.mjs`

**Read-only CDP test module structure** (lines 17-45):
```javascript
export const name = "23-phase43-voice-search";

export async function run(ctx) {
  const initialErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;
  // ... openModalTab + ctx.bpm.evaluate checking data-testid & zero flow-children="row" ...
```
Follow the exact same contract: strictly read-only/safe DOM assertions (never trigger live Flatpak reinstall or destructive network mutations), verify zero `flow-children="row"`, verify zero new `pageerror` exceptions.

---

### `tests/unit/test_*.py` (test, Python unit)

**Analog:** `tests/unit/test_eco.py`

**`decky` stub & import pattern** (lines 1-21):
```python
with patch.dict(
    "sys.modules",
    {
        "decky": SimpleNamespace(
            DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
            logger=MagicMock(),
            emit=AsyncMock(),
        )
    },
):
    from py_modules.core import config as common
    from py_modules.features import eco
```
Use `tempfile.TemporaryDirectory()` for sysfs backlight fixtures, snapshot JSON files, and `ha_secrets.json` `0o600` permission checks.

## Shared Patterns

### UID 1000 `deck` Subprocess & `LD_LIBRARY_PATH` Stripping
**Source:** `py_modules/core/process.py` (lines 49-85)
**Apply to:** `flatpak_installer.py`, `pocket_mode.py` (`brightnessctl` fallback), `wol.py` (`ping` fallback)
Always call `_build_deck_command(cmd)` — never `shell=True`, never bare `subprocess.run` without stripping `LD_LIBRARY_PATH`.

### Secret Storage & Dual Redaction
**Source:** `py_modules/core/atomic_io.py` (lines 52-61), `py_modules/features/backup.py` (lines 36-45), `py_modules/core/logging.py` (lines 17-39)
**Apply to:** `ha_emitter.py` and any Settings/Diagnostics path handling HA bearer token or MQTT credentials.
Write credentials via `atomic_write_json(..., mode=0o600)` to a dedicated file outside `settings.json`, and register secret keys in both `REDACTED_SETTING_KEYS` and `_SECRET_PATTERNS`.

### Gamepad Navigation & 9-Locale i18n
**Source:** `GEMINI.md` / `src/i18n/locales/` / `scripts/cdp-tests/23-phase43-voice-search.mjs`
**Apply to:** All new/modified React components (`DeckifyOverlay`, `PocketModeOverlay`, `TvSplitView`, `NowPlayingTab`, `DevicesTab`, `QuickAccessMenu`, `AppearanceHudCategory`, `PlaybackEngineCategory`, `SystemStorageCategory`, `OnboardingWizardModal`).
- Use `flow-children="horizontal"` on every horizontal pill/button row (never `"row"`).
- Add all new user-facing strings to all 9 supported locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) via `useTranslation()`.

## No Analog Found

Files/sub-components with no close existing match (planner should follow `44-RESEARCH.md` patterns directly):

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `py_modules/features/ha_emitter.py` (MQTT 3.1.1 / Webhook wire protocol) | service | event-driven | No existing outbound HTTP webhook or raw TCP MQTT 3.1.1 publisher in the repository. Use pure-stdlib `urllib.request` + `socket`/`struct` + `ipaddress` RFC1918 guard from `44-RESEARCH.md` lines 194-201 & 276-298. |

## Metadata

**Analog search scope:** `py_modules/features/`, `py_modules/integrations/cdp/`, `py_modules/core/`, `py_modules/contracts/`, `src/app/`, `src/core/`, `src/features/settings/`, `src/features/onboarding/`, `src/features/playback/`, `scripts/cdp-tests/`, `tests/unit/`
**Files scanned:** 20+ existing files verified git-tracked
**Pattern extraction date:** 2026-12-14
