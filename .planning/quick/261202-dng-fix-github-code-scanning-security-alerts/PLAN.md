---
phase: quick-261202-dng
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - main.py
  - install.sh
  - py_modules/common.py
  - py_modules/engine.py
  - py_modules/mpris.py
  - py_modules/resilience.py
  - py_modules/rpc_library.py
  - py_modules/spotify.py
  - py_modules/vdf_parser.py
  - src/components/tabs/DiscoveryTab.tsx
  - src/hooks/useGrabMoveOrder.ts
  - tests/test_uninstall.py
  - .github/workflows/ci.yml
  - .github/workflows/release.yml
autonomous: true
---

# Quick Plan: Handle Dependabot PR #3 & Fix GitHub Code Scanning Alerts

1. Squash-merge Dependabot PR #3 (`Siroopfles/Deckify#3`) and pull `main`.
2. Harden command construction (`_build_deck_command`, `engine.py`, `mpris.py`, `main.py`, `tests/test_uninstall.py`) against command-line and path injection.
3. Fix High JS/Python/AI Scan alerts (XSS/double-escaping in `DiscoveryTab.tsx`, CSS escaping in `useGrabMoveOrder.ts`, ReDoS in `vdf_parser.py` & `rpc_library.py`, `0o750` in `resilience.py`, symlink/ownership hardening in `main.py`, `install.sh`, `vdf_parser.py`).
4. Fix Medium/Low alerts (`0o600` settings file in `common.py`, OAuth `state` + `client_id` validation in `main.py`, HTTPS for NetEase in `spotify.py`, pinned SHAs & `permissions` in `.github/workflows/ci.yml` & `release.yml`).
5. Run Python unit tests to verify all modified modules.
