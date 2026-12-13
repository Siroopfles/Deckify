# Phase 31: Foundation, Directory Layout & Monolith Decomposition - Pattern Map

**Mapped:** 2026-12-03
**Files analyzed:** 42 (new core/contract/test/ADR files, 7 decomposed monoliths, and relocated backend/frontend domain modules)
**Analogs found:** 33 / 42

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `py_modules/contracts/features.py` | model | request-response | `py_modules/common.py` | role-match |
| `py_modules/core/app_context.py` | service | request-response | `py_modules/common.py` (`_MAIN_MODULE`) | role-match |
| `py_modules/core/feature_registry.py` | service | event-driven | `py_modules/eco.py` (`PowerGovernor`) | role-match |
| `py_modules/core/config.py` | config | file-I/O | `py_modules/common.py` | exact |
| `py_modules/core/process.py` | utility | request-response | `py_modules/common.py` (`_exec`, `_build_deck_command`) | exact |
| `py_modules/core/resilience.py` | service | event-driven | `py_modules/resilience.py` | exact |
| `py_modules/core/decky_shim.py` | utility | request-response | `py_modules/common.py` (lines 15-38) | exact |
| `py_modules/domains/playback/{controls,queue,lyrics,radio,volume}.py` | controller | request-response | `py_modules/rpc_playback.py` | exact |
| `py_modules/domains/library/{playlists,catalog,podcasts,discovery,offline,jam}.py` | controller | CRUD | `py_modules/rpc_library.py` | exact |
| `py_modules/domains/audio/{engine,device}.py` | service | event-driven | `py_modules/engine.py`, `py_modules/device.py` | exact |
| `py_modules/integrations/cdp/{client,player,library,discovery,offline,cache}.py` | integration | request-response | `py_modules/cdp_bridge.py` | exact |
| `py_modules/integrations/mpris/{dbus_wire,service,worker}.py` | integration | event-driven | `py_modules/mpris.py` | exact |
| `py_modules/integrations/{spotify,images,steam}/` | integration | request-response | `py_modules/{spotify,images,vdf_parser,input_watch}.py` | exact |
| `py_modules/features/{eco,soundtrack,equalizer,dock,spectrum,romanize,cjk_tables,stats,backup}.py` | service | event-driven | `py_modules/eco.py` | exact |
| `py_modules/features/sleep_timer.py` | service | event-driven | `main.py` (sleep timer task) + `py_modules/eco.py` | role-match |
| `py_modules/{eco,common,...}.py` (legacy shims) | utility | request-response | `py_modules/__init__.py` | role-match |
| `main.py` | controller | request-response | `main.py` | exact |
| `src/index.tsx` | component | event-driven | `src/index.tsx` | exact |
| `src/app/qam/QuickAccessMenu.tsx` | component | event-driven | `src/index.tsx` | exact |
| `src/app/modal/DeckifyExpandedModal.tsx` | component | request-response | `src/components/DeckifyExpandedModal.tsx` | exact |
| `src/app/overlay/{DeckifyOverlay,SilentBanner}.tsx` | component | event-driven | `src/components/{DeckifyOverlay,SilentBanner}.tsx` | exact |
| `src/app/tv/TvSplitView.tsx` | component | event-driven | `src/components/TvSplitView.tsx` | exact |
| `src/features/settings/SettingsTab.tsx` (Modules / Advanced section) | component | CRUD | `src/components/tabs/SettingsTab.tsx` | exact |
| `src/features/{playback,library,soundtracks,stats}/` | component | request-response | `src/components/tabs/*` | exact |
| `src/shared/{components,hooks,utils}/` | utility | request-response | `src/components/common/*`, `src/hooks/*`, `src/utils/*` | exact |
| `src/contracts/types.ts` | model | request-response | `src/types.ts` | exact |
| `tests/unit/test_app_context.py` | test | request-response | `tests/test_eco.py` | role-match |
| `tests/unit/test_feature_registry.py` | test | event-driven | `tests/test_eco.py` | exact |
| `tests/unit/test_architecture_layout.py` | test | file-I/O | `tests/test_eco.py` | role-match |
| `docs/adr/0001`–`0005` + `docs/adr/README.md` | docs | — | — | no analog |
| `contracts/README.md` | docs | — | — | no analog |

---

## Pattern Assignments

### `py_modules/core/app_context.py` (service, request-response)

**Analog:** `py_modules/common.py` (lines 545-600) & `py_modules/resilience.py` (lines 616-625)

**What it replaces:** Global `common._MAIN_MODULE = sys.modules.get(__name__)` (`main.py:72`) and `common._get_main_attr` (`py_modules/common.py:548-555`), which are currently only used for `_save_settings` and `_exec`:
```python
# py_modules/common.py:545-555
_MAIN_MODULE = None


def _get_main_attr(name):
    if _MAIN_MODULE and hasattr(_MAIN_MODULE, name):
        return getattr(_MAIN_MODULE, name)
    import sys
    main_mod = sys.modules.get("main")
    if main_mod and hasattr(main_mod, name):
        return getattr(main_mod, name)
    return None
```
**DI Pattern to follow:** Replace hidden module lookups with an explicit stdlib `@dataclass` `AppContext` constructed in `main.py:Plugin._main()` and passed to domain/feature constructors (`settings`, `save_settings`, `exec_fn`, `logger`, `emit`, `feature_registry`, `services`).

---

### `py_modules/core/feature_registry.py` (service, event-driven)

**Analog:** `py_modules/eco.py` (`PowerGovernor`, lines 56-112)

**Imports & logger pattern** (`py_modules/eco.py:1-8`):
```python
import asyncio
import os
import time

from py_modules.common import decky
```

**Lifecycle `start()` / `stop()` pattern** (`py_modules/eco.py:85-102`):
```python
    def start(self) -> None:
        """Start the background power-supply supervision loop."""
        if self._running:
            return
        self._running = True
        self._monitor_task = asyncio.create_task(self._monitor_loop())

    async def stop(self) -> None:
        """Stop the background power-supply supervision loop."""
        self._running = False
        if self._monitor_task:
            self._monitor_task.cancel()
            try:
                await self._monitor_task
            except asyncio.CancelledError:
                pass
            self._monitor_task = None
```
**Extension for Phase 31:** Wrap every `start()`, `stop()`, and `run_guarded(feature_id, fn)` in isolated `try/except` boundaries; validate `feature_id` against `OPTIONAL_FEATURE_IDS` (12 modules); on exception mark `quarantined = True`, record `last_error`, log via `decky.logger.error(...)`, and emit a single session fault notification without crashing `Plugin`.

---

### `py_modules/core/config.py`, `process.py`, `decky_shim.py` (config / utility)

**Analog:** `py_modules/common.py` (lines 15-43, 558-600)

**Decky fallback shim pattern** (`py_modules/common.py:15-38`):
```python
async def _async_noop(*a, **k):
    pass

try:
    import decky
except ImportError:
    import tempfile
    from types import SimpleNamespace
    _default_settings_dir = "/home/deck/homebrew/settings/Deckify" if os.path.isdir("/home/deck/homebrew/settings/Deckify") else tempfile.gettempdir()
    _default_plugin_dir = "/home/deck/homebrew/plugins/Deckify" if os.path.isdir("/home/deck/homebrew/plugins/Deckify") else tempfile.gettempdir()
    _default_runtime_dir = "/home/deck/homebrew/data/Deckify" if os.path.isdir("/home/deck/homebrew/data/Deckify") else tempfile.gettempdir()
    decky = SimpleNamespace(
        DECKY_PLUGIN_SETTINGS_DIR=_default_settings_dir,
        DECKY_PLUGIN_DIR=_default_plugin_dir,
        DECKY_PLUGIN_RUNTIME_DIR=_default_runtime_dir,
        logger=SimpleNamespace(
            info=lambda *a, **k: None,
            warning=lambda *a, **k: None,
            error=lambda *a, **k: None,
            debug=lambda *a, **k: None,
        ),
        emit=_async_noop,
    )
```

**`LD_LIBRARY_PATH` stripping pattern** (`py_modules/common.py:39-42`, `main.py:26-29`):
```python
# Decky Loader (PyInstaller) injects LD_LIBRARY_PATH pointing to its bundled
# libs which are older than the system's.  Subprocesses like openssl and
# librespot then load the wrong libssl/libcrypto and crash.  Strip it early.
os.environ.pop("LD_LIBRARY_PATH", None)
```

**Atomic `0o600` settings save pattern** (`py_modules/common.py:558-567`):
```python
def _save_settings_impl(settings: dict, settings_file: str | None = None) -> None:
    target_file = settings_file or SETTINGS_FILE
    os.makedirs(os.path.dirname(target_file), exist_ok=True)
    fd = os.open(target_file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(settings, f, indent=2)
    try:
        os.chmod(target_file, 0o600)
    except OSError:
        pass
```

---

### `py_modules/domains/playback/{controls,queue,lyrics,radio,volume}.py` (controller, request-response)

**Analog:** `py_modules/rpc_playback.py` (lines 1-65)

**Imports & cache pattern** (`py_modules/rpc_playback.py:17-42`):
```python
from py_modules.common import (
    ALLOWED_PLAYBACK_SPEEDS,
    _exec,
    _save_settings,
    decky,
)
from py_modules.spotify import (
    SpotifyRateLimitError,
    _spotify_api_request,
    _parse_spotify_error,
)

_RADIO_CACHE_LOCK = threading.Lock()
_RADIO_CACHE_TTL_S: float = 300.0
_RADIO_CACHE_MAX_SIZE: int = 32
_RADIO_CACHE: OrderedDict[tuple[str, str], tuple[float, list[str], str]] = OrderedDict()
```
**DI note:** Accept `ctx: AppContext` (or `plugin` with `ctx` fallback) so `_exec`, `_save_settings`, and `logger` are resolved via `ctx` rather than global `_MAIN_MODULE`.

---

### `py_modules/domains/library/{playlists,catalog,podcasts,discovery,offline,jam}.py` (controller, CRUD)

**Analog:** `py_modules/rpc_library.py` (lines 1-45)

**Imports pattern** (`py_modules/rpc_library.py:9-26`):
```python
from py_modules.common import (
    SPOTIFY_CDP_PORT,
    _exec,
    _save_settings,
    decky,
)
from py_modules.images import (
    _image_url,
    _proxy_folder_tree_images,
    _fetch_spotify_image,
)
from py_modules.spotify import (
    SpotifyRateLimitError,
    _spotify_api_request,
    _parse_spotify_error,
    _fetch_lyrics_sync,
)
```

---

### `py_modules/integrations/cdp/{client,player,library,discovery,offline,cache}.py` (integration, request-response)

**Analog:** `py_modules/cdp_bridge.py` (lines 1-60)

**Sanitization & `_REGISTRY_PREAMBLE_JS` pattern** (`py_modules/cdp_bridge.py:23-55`):
```python
def _strip_html(text: str | None) -> str:
    """Strip HTML tags and decode HTML entities, normalizing whitespace."""
    if text is None:
        return ""
    cleaned = re.sub(r"<[^>]+>", "", str(text))
    cleaned = html.unescape(cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _safe_image_url(url: str | None) -> str:
    """Validate image URL scheme (https:// or data:) before returning to frontend."""
    raw = str(url or "").strip()
    if raw.startswith(("https://", "data:")):
        return raw
    return ""
```
Move `_REGISTRY_PREAMBLE_JS` and CDP transport helpers into `client.py`, JSON cache persistence (`discovery_mixes.json`, `offline_downloads.json`) into `cache.py`, and domain queries into `player.py`, `library.py`, `discovery.py`, `offline.py`.

---

### `py_modules/integrations/mpris/{dbus_wire,service,worker}.py` (integration, event-driven)

**Analog:** `py_modules/mpris.py` (lines 1-27)

**Worker `sys.path` root resolution** (`py_modules/mpris.py:14-18` — **MUST update depth for 3-level nesting**):
```python
# py_modules/mpris.py:14-17 (OLD - 2 levels up)
# Ensure plugin root is on sys.path when invoked as `--worker` subprocess
_PLUGIN_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _PLUGIN_ROOT not in sys.path:
    sys.path.insert(0, _PLUGIN_ROOT)
```
In `py_modules/integrations/mpris/worker.py`, use `Path(__file__).resolve().parents[3]` (or walk up until `py_modules/` is found) so `--worker` subprocesses resolve the plugin root cleanly.

---

### `src/app/modal/DeckifyExpandedModal.tsx` & `src/index.tsx` (component, request-response / event-driven)

**Analogs:** `src/components/DeckifyExpandedModal.tsx` (lines 1-80) & `src/index.tsx` (lines 1-70)

**RPC callable & Decky UI pattern** (`src/components/DeckifyExpandedModal.tsx:74-80`):
```tsx
// RPC Callables
const backendPlayTracks = callable<[string | null, string | null, string[] | null, number], { ok: boolean; error?: string }>("play_tracks");
const backendControlPlayback = callable<[string, string], { ok: boolean; error?: string }>("control_playback");
const backendSetVolume = callable<[number], { ok: boolean; error?: string }>("set_volume");
```
**Legacy test compatibility:** Keep `src/components/DeckifyExpandedModal.tsx` re-exporting/composing so `src/components/DeckifyExpandedModal.test.tsx` `vi.mock("./tabs/...")` continues to pass until Phase 37 (`TEST-01`).

---

### `src/features/settings/SettingsTab.tsx` (component, CRUD)

**Analog:** `src/components/tabs/SettingsTab.tsx` (lines 1-80)

**RPC & UI component pattern** (`src/components/tabs/SettingsTab.tsx:1-3, 48-52`):
```tsx
import { FC, useState, useEffect, useCallback, useRef } from "react";
import { DialogButton, Focusable, SliderField, TextField, ToggleField } from "@decky/ui";
import { callable, addEventListener, removeEventListener } from "@decky/api";
...
const backendSetSetting = callable<[string, unknown], { ok: boolean; settings?: any; error?: string }>("set_setting");
```
Add *Modules / Advanced* section using `ToggleField` for each of the 12 `OPTIONAL_FEATURE_IDS`, displaying live enabled/quarantined fault state and calling `set_feature_enabled` RPC.

---

### `tests/unit/test_*.py` (test, unit)

**Analog:** `tests/test_eco.py` (lines 1-28)

**Decky mock & import pattern** (`tests/test_eco.py:1-21`):
```python
import asyncio
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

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
    from py_modules import common, eco
```

---

## Shared Patterns

### 1. Transitional Module-Alias Shims (Backend)
**Source:** `py_modules/common.py`, `tests/test_eco.py` (`patch("py_modules.eco.X")`)
**Apply to:** All 1:1 relocated modules under `py_modules/` (`eco`, `images`, `engine`, `input_watch`, `spotify`, `soundtrack`, `equalizer`, `dock`, `stats`, `backup`, `spectrum`, `romanize`, `cjk_tables`, `vdf_parser`, `volume`, `device`, `system`, `lyrics_offsets`, `resilience`, `auth`, `common`)
```python
import importlib
import sys

sys.modules[__name__] = importlib.import_module("py_modules.features.eco")
```
Binds the legacy module name to the exact same `ModuleType` object so `unittest.mock.patch("py_modules.<old>.<attr>")` mutates the real module's `__globals__`.

### 2. Backend RPC Error Envelope & Timeout Executor
**Source:** `main.py`, `py_modules/common.py:578-588`, `py_modules/rpc_playback.py`
**Apply to:** All domain RPC handlers and `FeatureRegistry` RPC endpoints (`get_feature_statuses`, `set_feature_enabled`)
- Never raise unhandled exceptions into the Decky event loop; catch and return `{"ok": False, "error": str(e)}`.
- Wrap blocking I/O in `ctx.exec_fn(...)` (`_exec_impl` with `asyncio.wait_for(..., timeout=10)`).

### 3. SteamOS GamepadUI Spatial Navigation & Kill-Switch UI Omission
**Source:** `GEMINI.md`, `eslint.config.js:40-49`, `src/components/DeckifyExpandedModal.tsx`
**Apply to:** All React components in `src/app/` and `src/features/`
- Horizontal button groups MUST use `flow-children="horizontal"` (never `flow-children="row"`).
- Omit disabled/quarantined optional module tabs/widgets from the render tree (rather than rendering disabled elements) and fall back `activeTab` to `"now_playing"` if the active tab's module is toggled off live.

### 4. Platform Invariants (Startup & Sandbox)
**Source:** `main.py:21-38, 72`, `py_modules/common.py:42`
**Apply to:** `main.py` and `py_modules/core/`
- `os.environ.pop("LD_LIBRARY_PATH", None)` at import time before subprocesses.
- `sys.modules.get(__name__)` (never `sys.modules[__name__]`) because Decky runs `main.py` with `__name__ == "_"`.
- Never create `bin/py_modules/`.

---

## No Analog Found

Files with no existing analog (planner should use RESEARCH.md / MADR templates):

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `docs/adr/README.md` | docs | — | First ADRs in repository (use full MADR format per D-10) |
| `docs/adr/0001-base64-csp-image-proxy.md` | docs | — | No existing ADR files in `docs/adr/` |
| `docs/adr/0002-ld-library-path-stripping.md` | docs | — | No existing ADR files in `docs/adr/` |
| `docs/adr/0003-steamwebhelper-pipewire-isolation.md` | docs | — | No existing ADR files in `docs/adr/` |
| `docs/adr/0004-spotify-cdp-platform-registry-bridge.md` | docs | — | No existing ADR files in `docs/adr/` |
| `docs/adr/0005-decky-main-sandbox-name.md` | docs | — | No existing ADR files in `docs/adr/` |
| `contracts/README.md` | docs | — | New root directory placeholder for Phase 32 JSON Schemas |
| `py_modules/contracts/__init__.py` | model | — | New package boundary for Phase 31/32 contracts |
| `tests/{unit,contract,integration,e2e}/__init__.py` | test | — | New test tier directories (use `tests/test_eco.py` for test structure) |

---

## Metadata

**Analog search scope:** `main.py`, `py_modules/`, `src/`, `tests/`
**Files scanned:** 12 primary analog files + full `git ls-files` tree
**Pattern extraction date:** 2026-12-03
