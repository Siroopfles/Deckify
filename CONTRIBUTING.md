# Contributing to Deckify

Thank you for your interest in contributing to **Deckify**, an open-source Spotify client and Decky Loader plugin for Valve's Steam Deck and SteamOS-based Steam Machines.

All pull requests target **`Siroopfles/Deckify`** (`https://github.com/Siroopfles/Deckify`).

---

## Development Setup

### Prerequisites

- **Node.js** 20+ and **pnpm** 9+
- **Python** 3.11+
- **Git**

### Getting Started

1. Fork and clone the repository:

   ```bash
   git clone https://github.com/Siroopfles/Deckify.git
   cd Deckify
   ```

2. Install JavaScript/TypeScript dependencies (also sets up Husky pre-commit hooks):

   ```bash
   pnpm install
   ```

3. Run the verification suite:

   ```bash
   # Python backend unit tests
   python3 -m unittest discover -s tests -p "test_*.py"   # or `py -m unittest` on Windows

   # Frontend Vitest suite
   pnpm test

   # Python <-> TypeScript contract codegen check
   pnpm codegen:check

   # Lint, typecheck, and Rollup bundle build
   pnpm lint
   pnpm typecheck
   pnpm build
   ```

If you modify Python contracts in `py_modules/contracts/`, regenerate TypeScript schemas and types with:

```bash
pnpm codegen
```

---

## The 8 Hard Platform Invariants

Every change to Deckify **must** preserve these 8 SteamOS / Decky Loader invariants:

1. **Pure-Stdlib Python Runtime:** Runtime plugin code (`main.py`, `py_modules/`) must use Python's standard library only — zero compiled C-extensions or third-party runtime `pip` packages inside the Decky sandbox.
2. **UID 1000 (`deck`) Privilege Split:** `plugin.json` retains `flags: ["_root"]` strictly for read-only `/dev/hidraw*` and `/dev/input/event*` controller chord listeners. All non-root child processes (`librespot`, `pactl`, `pipewire`, `pw-cli`, `mpris` worker) must drop privileges to `deck` (`UID 1000`) and use `shell=False` argv lists.
3. **Steam CEF Content Security Policy (CSP) Base64 Proxy:** Steam GamepadUI blocks external CDN image URLs (`https://i.scdn.co/`). All cover art and local Non-Steam grid artwork must be served through the backend Base64 image proxy.
4. **`LD_LIBRARY_PATH` Stripping:** Decky Loader's bundled Python libraries conflict with SteamOS system binaries. Always strip `LD_LIBRARY_PATH` before spawning subprocesses.
5. **`__name__ == "_"` Sandbox Safety:** Decky Loader executes `main.py` with `__name__ == "_"`. Never index `sys.modules[__name__]` directly; use `sys.modules.get(__name__)` with a safe fallback.
6. **No Duplicate `bin/py_modules/` Trees:** Never place duplicate Python module trees under `bin/` — `bin/` in `sys.path` will shadow primary plugin modules.
7. **`steamwebhelper` / `Chromium` PipeWire Stream Isolation:** PipeWire/PulseAudio sink-input inspection and volume faders must explicitly ignore `steamwebhelper` and `Chromium` streams so Steam UI interface sounds are never muted.
8. **Spotify Web API Rate-Limit Discipline:** Respect Spotify API quotas via the token-bucket scheduler and circuit breaker. Never continuously poll heavy library, playlist, or queue endpoints.

In addition, **Zero Feature Loss** applies across all existing Deckify capabilities (controller-first `flow-children="horizontal"` spatial navigation, `pointerEvents: "none"` on the Gamescope HUD overlay, PipeWire EQ/ducking, MPRIS2, lyrics, podcasts, offline/travel mode, and profile backups).

---

## Commit & Pull Request Process

### Conventional Commits

Deckify uses [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` — New user-facing feature
- `fix:` — Bug fix
- `docs:` — Documentation changes
- `style:` — Formatting / whitespace (no logic change)
- `refactor:` — Code restructuring without behavior change
- `perf:` — Performance improvement
- `test:` — Adding or updating tests
- `chore:` / `ci:` / `build:` — Tooling, CI, or build maintenance

### Pull Request Checklist

1. Create a feature branch from `main` in your fork of `Siroopfles/Deckify`.
2. Ensure `pnpm test`, `python3 -m unittest discover -s tests -p "test_*.py"`, `pnpm codegen:check`, `pnpm lint`, `pnpm typecheck`, and `pnpm build` all pass.
3. Verify `.husky/pre-commit` passes cleanly (if `gitleaks` or `bandit` are installed locally, they will run on staged files; GitHub Actions CI enforces all SAST and audit gates unconditionally).
4. Open a PR targeting **`Siroopfles/Deckify`** (`main`) and complete the PR template checklist.

---

## Code of Conduct

Please note that this project is released with a [Contributor Code of Conduct](CODE_OF_CONDUCT.md). By participating in this project you agree to abide by its terms.
