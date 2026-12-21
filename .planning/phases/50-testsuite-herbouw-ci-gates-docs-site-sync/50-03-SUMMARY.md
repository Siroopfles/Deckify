---
phase: 50-testsuite-herbouw-ci-gates-docs-site-sync
plan: 03
subsystem: testing
tags: [vcrpy, integration-tests, spotify, lrclib, images-proxy, ha-emitter, offline-cassettes]
status: complete
requires:
  - 50-01
  - 50-02
provides:
  - hard vcrpy import in tests/fixtures/vcr/__init__.py without HAS_VCR skip flag
  - real-client VCR cassette tests for Spotify Web API and LRCLIB lyrics client
  - real-client VCR cassette tests for Home Assistant webhook emitter and Spotify image proxy
  - scrubbed error-path cassettes for Spotify, LRCLIB, HA webhooks, and image proxy
affects:
  - 50-05
  - 50-07
  - 50-19
tech-stack:
  added: []
  patterns:
    - "vcrpy 9.4.2 with record_mode='none' and match_on=['method','scheme','host','port','path','query']"
    - "Thin _PropagatingExitProxy wrapper in test_vcr_images_proxy.py to work around vcrpy 9.4.2 VCRHTTPResponse.__exit__ returning True"
key-files:
  created:
    - tests/fixtures/vcr/python/spotify_error_paths.yaml
    - tests/fixtures/vcr/python/lrclib_error_paths.yaml
    - tests/fixtures/vcr/python/ha_webhook_events.yaml
    - tests/fixtures/vcr/python/images_proxy_cover.yaml
    - tests/integration/test_vcr_ha_emitter.py
    - tests/integration/test_vcr_images_proxy.py
  modified:
    - tests/fixtures/vcr/__init__.py
    - tests/integration/test_vcr_spotify.py
    - tests/integration/test_vcr_lrclib.py
    - .husky/pre-commit
decisions:
  - "vcrpy intercepts _urlopen_no_redirect custom opener natively at http.client level; no transport seam added to py_modules/integrations/spotify/client.py (T-50-07)."
  - "Hard import of vcr in tests/fixtures/vcr/__init__.py; missing vcrpy now fails loudly with ImportError instead of silent skip (D-04)."
  - "CDP client has no HTTP transport (no VCR test) and OAuth server keeps tests/integration/test_oauth_socket_e2e.py as socket-level coverage."
  - "In images/proxy.py tests, _PinnedHTTPSHandler.https_open is adapted to call http.client.HTTPSConnection via _PropagatingExitProxy because vcrpy replaces HTTPSConnection (breaking static super() in _PinnedHTTPSConnection) and VCRHTTPResponse.__exit__ returns True (swallowing RuntimeError)."
plan_head_before: 28ae2ec6bbb305142166a57d2cef8b6c39d4d572
plan_head_after: bd896593ecd6c05702067e3a50f1a5a67b06544b
commits: 3
actuals:
  tokens: 4500
  tasks: 3
  commits: 3
metrics:
  duration: "8m"
  completed_date: "2026-12-21"
---

# Phase 50 Plan 03: VCR-tests herschrijven tegen echte HTTP-clients Summary

VCR-tests herschreven van kale `urllib.request.urlopen`-aanroepen met stille `HAS_VCR`-skips naar harde `vcrpy`-imports die Deckify's echte HTTP-clients (`_spotify_api_request`, `_http_lrclib_request`, `HomeAssistantEmitter._send_webhook_sync`, `image_proxy.get_image`) offline door gescrubde cassettes rijden.

## Tasks Completed

| Task | Name | Commit | Result |
|------|------|--------|--------|
| 1 | VCR-spike: bewijs dat `vcrpy` custom-opener verkeer onderschept en verwijder `HAS_VCR` | `73c54f6` | Spike groen (`2 passed`) zonder wijziging aan `client.py` |
| 2 | Spotify- en LRCLIB-VCR-tests herschrijven tegen echte clients (en spike verwijderen) | `7c44231` | `15 passed in 1.05s` (incl. 401/429/invalid JSON/404/method-mismatch) |
| 3 | VCR-dekking uitbreiden naar `images/proxy` en `ha_emitter` | `bd89659` | `9 passed in 0.92s`, `check_test_theater.py` (6 checks) PASSED |

## Scope Boundaries (niet onder VCR)

- **CDP-client** (`py_modules/integrations/cdp/client.py`): geen HTTP-request/response-flow (WebSocket/CDP), dus bewust geen VCR-test.
- **OAuth-server** (`py_modules/integrations/spotify/oauth_server.py`): behoudt bestaande socket-level dekking in `tests/integration/test_oauth_socket_e2e.py`.
- **`py_modules/integrations/spotify/client.py`**: ongewijzigd; de spike bewees dat `vcrpy` `_urlopen_no_redirect` (`build_opener(_NoRedirectHandler(), HTTPSHandler(context=_API_SSL_CTX))`) direct op `http.client`-niveau onderschept, waardoor geen injecteerbare transport-seam nodig was (T-50-07).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Pre-commit hook passed non-test `__init__.py` and deleted test files directly to pytest**
- **Found during:** Task 1 & Task 2 commits
- **Issue:** `.husky/pre-commit` passed all staged `tests/*.py` paths directly to `pytest`, causing (a) `tests/fixtures/vcr/__init__.py` to be imported as top-level module `vcr` (shadowing installed `vcrpy`), and (b) deleted `tests/integration/test_vcr_spike.py` to fail pytest with `file or directory not found`.
- **Fix:** Tightened `.husky/pre-commit` to pass only `--diff-filter=ACMR` `tests/**/test_*.py` / `tests/test_*.py` as positional pytest args while still running `tests/contract` whenever any `tests/*.py` changes. No check was weakened.
- **Files modified:** `.husky/pre-commit`
- **Commits:** `73c54f6`, `7c44231`

**2. [Rule 1 - Test Adapter] `vcrpy 9.4.2` `VCRHTTPSConnection` and `VCRHTTPResponse.__exit__` incompatibilities in `test_vcr_images_proxy.py`**
- **Found during:** Task 3
- **Issue:** (a) `_PinnedHTTPSConnection` calls `super(HTTPSConnection, self).__init__(...)`, which raises `TypeError` when `vcrpy` replaces `http.client.HTTPSConnection` with `VCRHTTPSConnection`. (b) `vcr.stubs.VCRHTTPResponse.__exit__` returns `True`, silently swallowing `RuntimeError("Spotify returned an unsupported image format")` raised inside `with opener.open(...) as response:`.
- **Fix:** Added a test-local `_vcr_https_open` delegate (with `-- <reason>` comment for `check_test_theater.py`) and thin `_PropagatingExitProxy` returning `False` from `__exit__`, leaving `py_modules/integrations/images/proxy.py` and its DNS-pinning intact.
- **Files modified:** `tests/integration/test_vcr_images_proxy.py`
- **Commit:** `bd89659`

**3. [Rule 1 - Assertion Alignment] `_http_lrclib_request` catches `Exception` and records breaker failure**
- **Found during:** Task 2
- **Issue:** On an unrecorded URL, `_http_lrclib_request` catches `CannotOverwriteExistingCassetteException`, calls `breaker.record_failure()`, and returns `None` instead of re-raising.
- **Fix:** Asserted `result is None` and `breaker.failures == 1` against the real client behavior.
- **Files modified:** `tests/integration/test_vcr_lrclib.py`
- **Commit:** `7c44231`

## Verification

- `python3 -m pytest tests/integration/test_vcr_spotify.py tests/integration/test_vcr_lrclib.py -q` → `15 passed in 1.05s`
- `python3 -m pytest tests/integration/test_vcr_images_proxy.py tests/integration/test_vcr_ha_emitter.py -q` → `9 passed in 0.92s`
- `python3 scripts/check_test_theater.py` → `Test theater gate (6 checks) PASSED.`
- `gitleaks protect --staged --config .gitleaks.toml` (via pre-commit) → no leaks found on all 3 commits.

## Known Stubs

None.

## Self-Check: PASSED

- All created/modified test files and cassettes exist on disk.
- Commits `73c54f6`, `7c44231`, `bd89659` are ancestors of `HEAD`.
- Zero `HAS_VCR` or `@unittest.skipUnless` references remain anywhere in the repo.
