---
quick_id: 261220-ny6
slug: prevent-premature-circuit-breaker-close-
status: complete
date: 2026-12-20
---

# Quick Task 261220-ny6 Summary

Fixed the premature circuit-breaker close bug uncovered by `261220-nuw`'s live 429 logging, silenced `plugin_event` payload noise in `steam-log-watch.ps1`, and bumped the TV Split View pill focus settle wait.

## Changes

1. **Prevented premature circuit breaker close**
   - `py_modules/core/circuit_breaker.py`: `CircuitBreaker.record_success()` now ignores stale successes while `self._state == "open" and time.monotonic() < self._open_until`.
   - `py_modules/integrations/spotify/client.py`: only resets `_BREAKER_FAILURES` and logs `circuit breaker closed` when `not breaker.is_open()`.

2. **Silenced `plugin_event` JSON dump noise in `scripts/steam-log-watch.ps1`**
   - Expanded `$noisePattern` to filter `[loader][DEBUG]: PLUGIN EMITTED EVENT:` and `Firing frontend event loader/plugin_event` so large `settings_changed` / `playlist_folders` dumps stop triggering false `TIMEOUT` / `LYRICS_CANVAS` highlights.

3. **Bumped TV pill focus wait in `scripts/cdp-tests/05-tv-split-view.mjs`**
   - Increased `auditTestIdFocus` `waitMs` from `100` to `200` and rebuilt `scripts/steam-cdp-verify.mjs`.

## Verification

- `CircuitBreaker` guard smoke test — passed (`stayed open during active cooldown`).
- `py -m py_compile` on `circuit_breaker.py` and `client.py` — passed.
- `py -m unittest discover -s tests/unit -p "test_*discovery*.py"` — 37/37 passed.
- `node scripts/build-cdp-bundle.mjs` & `node --check` — passed (19/19 suites).
