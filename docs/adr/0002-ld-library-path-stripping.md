# 0002: Strip Decky `LD_LIBRARY_PATH` at Startup

- Status: Accepted
- Date: 2026-12-03

## Context and Problem Statement

Decky Loader (`plugin_loader`) is packaged with PyInstaller and injects `LD_LIBRARY_PATH` into its Python runtime environment pointing to its own bundled shared libraries (such as older `libssl` and `libcrypto`). When Deckify spawns SteamOS system binaries or bundled executables (`librespot`, `spotifyd`, `pactl`, `openssl`, `dbus-send`) from `main.py` or `py_modules/`, those subprocesses inherit Decky Loader's `LD_LIBRARY_PATH` and dynamically link against PyInstaller's incompatible shared libraries instead of SteamOS system libraries, causing immediate symbol-lookup failures or crashes.

## Decision Drivers

- **Subprocess reliability:** Audio engines (`librespot`), PipeWire/PulseAudio CLI tools (`pactl`), and `openssl` must execute reliably on SteamOS 3.5–3.7+.
- **Zero interference with Decky Loader:** The fix must not break Decky Loader's own already-loaded Python runtime.
- **Fail-safe ordering:** `LD_LIBRARY_PATH` must be cleared before any submodule imports or background subprocesses are spawned.

## Considered Options

1. **Strip `LD_LIBRARY_PATH` at import time in `main.py` and in subprocess helper wrappers**
2. **Pass `env` overrides only to individual `subprocess` calls**
3. **Bundle static binaries for every system tool (`pactl`, `openssl`, `dbus-send`)**

## Decision Outcome

Chosen option: **Strip `LD_LIBRARY_PATH` at import time in `main.py` and in subprocess helper wrappers**, because clearing `LD_LIBRARY_PATH` via `os.environ.pop("LD_LIBRARY_PATH", None)` early in `main.py` (before importing submodules or spawning any child process) ensures every subprocess spawned by Deckify inherits a clean dynamic-linker environment.

### Consequences

- **Positive:**
  - `librespot`, `spotifyd`, `pactl`, `openssl`, and `mpris` worker subprocesses link cleanly against SteamOS system libraries.
  - Prevents subtle ABI mismatches across SteamOS updates without duplicating environment sanitization at every call site.
- **Negative:**
  - If a future external binary genuinely required a custom library path, it would need an explicit per-process `env` override rather than relying on inherited `LD_LIBRARY_PATH`.

## Pros and Cons of the Options

### Option 1: Strip `LD_LIBRARY_PATH` at import time in `main.py` and subprocess wrappers

- **Good, because** it guarantees a clean environment for all child processes from the moment `main.py` loads.
- **Good, because** Decky Loader's Python process has already loaded its own libraries, so popping `LD_LIBRARY_PATH` does not affect the host interpreter.
- **Bad, because** it mutates the process-wide `os.environ` dictionary (requiring explicit documentation so contributors do not remove the line).

### Option 2: Pass `env` overrides only to individual `subprocess` calls

- **Good, because** it avoids mutating `os.environ` globally.
- **Bad, because** any new `subprocess.Popen` / `asyncio.create_subprocess_exec` call that forgets to strip `LD_LIBRARY_PATH` will silently crash on SteamOS while appearing to work in desktop dev environments.

### Option 3: Bundle static binaries for every system tool

- **Good, because** static binaries ignore `LD_LIBRARY_PATH`.
- **Bad, because** shipping static `pactl`/`openssl` binaries bloats the plugin, violates SteamOS host integration, and is unnecessary when system tools are already present.

## References

- `main.py` (`os.environ.pop("LD_LIBRARY_PATH", None)` at module top-level)
- `py_modules/core/process.py` (`_build_deck_command`, `_exec_impl`)
- `GEMINI.md` / `.planning/codebase/ARCHITECTURE.md` (Process Environment Isolation)
