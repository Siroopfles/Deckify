## Summary

<!-- Describe what this PR changes and why. All PRs target Siroopfles/Deckify. -->

Closes #

## 8 Hard Platform Invariants Checklist

- [ ] **Pure-stdlib Python runtime:** No compiled C-extensions or third-party `pip` runtime dependencies added to `main.py` or `py_modules/`.
- [ ] **UID 1000 (`deck`) privilege split:** Child processes (`librespot`, `pactl`, `pipewire`, `pw-cli`, `mpris` worker) drop privileges to `deck` (`UID 1000`) and use `shell=False` argv lists.
- [ ] **Steam CEF CSP Base64 proxy:** No direct external `https://i.scdn.co/` image URLs rendered in GamepadUI; all images use the backend Base64 proxy.
- [ ] **`LD_LIBRARY_PATH` stripping:** Subprocess calls strip `LD_LIBRARY_PATH`.
- [ ] **`__name__ == "_"` safety:** `main.py` / runtime code uses `sys.modules.get(__name__)` safely.
- [ ] **No `bin/py_modules/` tree:** No duplicate Python modules placed under `bin/`.
- [ ] **`steamwebhelper` / `Chromium` PipeWire isolation:** Audio sink-input inspection/fading ignores `steamwebhelper` and `Chromium`.
- [ ] **Spotify rate-limit discipline:** No continuous polling of heavy library/playlist/queue endpoints.

## Zero Feature Loss & UI/UX Checklist

- [ ] Preserves all existing `v0.7` user-facing features with zero regressions.
- [ ] Controller spatial navigation preserved (`flow-children="horizontal"` for horizontal groups; `pointerEvents: "none"` on HUD overlay).

## Verification & Security Checklist

- [ ] `pnpm test` passes
- [ ] `python3 -m unittest discover -s tests -p "test_*.py"` passes
- [ ] `pnpm codegen:check` passes (if contracts changed)
- [ ] `pnpm lint`, `pnpm typecheck`, and `pnpm build` pass
- [ ] No hardcoded secrets, unredacted token logging, or path-traversal regressions
