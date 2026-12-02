---
phase: quick-261202-dng
plan: 01
status: complete
---

# Summary: Dependabot PR #3 & GitHub Code Scanning Security Fixes

- Merged Dependabot PR `Siroopfles/Deckify#3` (`bc388ba`) and pulled `main`.
- **Critical (`py/command-line-injection`):** Validated `DECK_USER`, `DECK_UID`, `extra_env` keys, and command arguments in `py_modules/common.py`; validated sink targets in `py_modules/engine.py`, virtual X display in `main.py`, D-Bus socket & `mpris-proxy` path in `py_modules/mpris.py`, and replaced `shutil.which` / `os.environ` in `tests/test_uninstall.py`.
- **High:** Fixed multi-character HTML tag stripping & double-unescaping in `src/components/tabs/DiscoveryTab.tsx`, backslash escaping in `src/hooks/useGrabMoveOrder.ts`, ReDoS patterns in `py_modules/vdf_parser.py` & `py_modules/rpc_library.py`, `0o750` emitter permissions in `py_modules/resilience.py`, `O_NOFOLLOW` + symlink checks in `py_modules/vdf_parser.py` & `main.py`, and removed root-owned plugin `chown` to unprivileged user in `main.py` & `install.sh`.
- **Medium & Low:** Enforced `0o600` on `settings.json` in `py_modules/common.py`, added OAuth `state` verification and `client_id` validation in `main.py`, switched NetEase lyrics to HTTPS in `py_modules/spotify.py`, and pinned 3rd-party GitHub Actions to commit SHAs with explicit `permissions: contents: read` in `.github/workflows/ci.yml` and `.github/workflows/release.yml`.
- **Verification:** Ran 109 targeted Python unit tests (`tests/test_uninstall.py`, `tests/test_py_modules.py`, `tests/test_resilience.py`, `tests/test_mpris.py`, `tests/test_plugin_lifecycle.py`, `tests/test_final_coverage.py`, `tests/test_token_refresh.py`) — all 109 passed. Frontend `pnpm` is not installed in this container.
