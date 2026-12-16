---
phase: 47-security-root-hardening
plan: 02
subsystem: integrations
tags: [security, oauth, ssrf, dns-rebinding, image-proxy, vdf, canvas]
requirements-completed: [INT-01, INT-02, INT-03, INT-10, INT-11, INT-14, INT-15, INT-16, INT-17, INT-18, INT-21, INT-22, INT-24, INT-29]
key-files:
  modified:
    - py_modules/integrations/spotify/oauth_server.py
    - py_modules/integrations/spotify/client.py
    - py_modules/integrations/spotify/auth.py
    - py_modules/integrations/images/proxy.py
    - py_modules/integrations/steam/system.py
    - py_modules/integrations/steam/vdf_parser.py
    - py_modules/integrations/cdp/canvas.py
    - tests/unit/test_multi_account_oauth.py
    - tests/unit/test_images.py
    - tests/unit/test_vdf_parser.py
    - tests/unit/test_cdp_canvas.py
    - tests/unit/test_security_hardening.py
  created:
    - .planning/phases/47-security-root-hardening/47-02-SUMMARY.md
status: complete
actuals:
  tasks: 2
  commits: 3
plan_head_before: 231a1f4aabf61ea1eba11dfd39ea73f0f2a64a4d
plan_head_after: 21a8dfc8d97da32cc76755fae118805b63cc1052
executed_on_branch: muse/phase-47-verify-47-01
executed_at: 2026-12-16
---

# Phase 47 Plan 02: Integrations security hardening Summary

External integrations hardened: the Spotify OAuth LAN server is fail-closed
(state/PKCE never bypassed on `None`), `/auth` is read-only behind a
single-use session nonce in the QR/landing URL and never mutates
`spotify_client_id` over LAN HTTP, invalid callbacks no longer stop the
server, HTML is escaped with security headers and accurate reason phrases,
and token refresh/profile switch/logout/callback exchange serialize on one
unified token lifecycle lock. Spotify/lyrics HTTP clients refuse redirects
and bound every read (NetEase included, via the `_API_SSL_CTX` opener), the
image proxy enforces exact CDN hostnames plus DNS `is_global` checks with
atomic cache writes and validated cache reads, `systemctl` is invoked by
absolute path with return-code verification, VDF/icon reads are bounded,
symlink-refusing and root-contained, and Canvas URL validation rejects
backslash bypasses.

## Tasks
1. **INT-01/02/03/10/11/29 — OAuth LAN server + unified token lock** (7c634bb9):
   `_oauth_session_nonce = secrets.token_urlsafe(24)` per session, carried in
   the landing URL (`/?nonce=...`); landing page and `/auth` require it,
   `/auth` consumes it once and only redirects with the Decky-RPC-configured
   client_id (query `client_id` is ignored, never persisted; the landing
   form no longer offers a client_id input per D-04). `/callback` requires
   non-empty expected state + `secrets.compare_digest` match + non-empty
   PKCE verifier, consumes both, and exchanges under the token lifecycle
   lock. Only a successful callback schedules `asyncio.create_task` stop;
   invalid/malformed callbacks keep the server alive. Idle auto-shutdown is
   `OAUTH_IDLE_TIMEOUT_SECONDS = 300` with activity tracking.
   `_send_html`/`_send_http_response` escape via `html.escape(..., quote=True)`,
   use `http.HTTPStatus(status).phrase`, send `Cache-Control: no-store`,
   `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and CSP, return
   static error text instead of leaked `str(e)`, and await
   `writer.wait_closed()`. `auth.py` adds a reentrant
   `TokenLifecycleLock` + `_get_token_lifecycle_lock()` shared by
   `_ensure_token`, `switch_active_profile`, `logout_spotify` and the
   callback exchange (reentrancy avoids deadlock when profile-switch pause
   triggers a refresh in the same task).
2. **INT-14/15/16/17/18/21/22/24 — HTTP clients, image proxy, systemctl,
   VDF, Canvas** (c7f72d6a): `_NoRedirectHandler` + `_read_bounded()` in
   `client.py` for the Spotify API (10 MB cap) and all lyrics providers
   (2 MB cap; NetEase search+lyric now use the `_API_SSL_CTX` opener).
   Image proxy: exact hostname allowlist (plan list + exact Steam cover
   hosts; no suffix matching), backslash/control-char rejection, validated
   `spotify:image:`/mosaic ids, `_assert_public_host()` DNS `is_global`
   check before fetch and on redirect, atomic `0o600` cache writes,
   cache-read validation (content type, size, symlink), and raw URL
   fallbacks removed from `_image_url`/`get_cached_image_file_uri`.
   `steam/system.py`: absolute `/usr/bin/systemctl` with existence check,
   `subprocess.run` return-code verification and `LD_LIBRARY_PATH`
   stripping. `vdf_parser.py`: `_read_text` bounded + `O_NOFOLLOW`,
   `icon_path` canonical containment to deck home / `/run/media/deck` /
   Steam config roots with system trees and symlinked parents rejected.
   `canvas.py`: backslash and non-443 port rejection.
   Plus a small ruff cleanup commit (21a8dfc8: unused `sys` import, long line).

## Verification (2026-12-16, Muse trial branch `muse/phase-47-verify-47-01`)
Executed in a reconstructed tree (full `py_modules` + `main.py` +
`tests/conftest.py` fetched from the branch head via the GitHub connector;
no git checkout/credentials), pytest 9.2.0 / Python 3.12. Per-task verify
ran before each atomic commit; overall verification after both tasks:

- `python -m pytest tests/unit/test_multi_account_oauth.py -x` — **20 passed** (10 existing + 10 new 47-02 tests)
- `python -m pytest tests/unit/test_images.py tests/unit/test_vdf_parser.py tests/unit/test_cdp_canvas.py -x` — **42 passed, 58 subtests passed**
- 47-01 regression: `test_storage_service.py + test_logging_redaction.py` — **20 passed**; `test_settings_v2_migration.py + test_security_hardening.py` — **18 passed** (38 total, unchanged)
- `py_compile` on all changed source/test files — clean
- `ruff check` on changed source files — 2 pre-existing `I001` import-sort findings remain (`proxy.py`, `client.py` decky-first import pattern, repo-wide style); findings introduced by this plan were fixed in 21a8dfc8
- `gsd-tools` (GSD Core v1.25.0, installed locally with Djes' approval) was
  used for orientation/validation (`init execute-phase 47`,
  `phase-plan-index 47`, `progress`); `verify-summary` was run and only
  failed on environment artifacts (no git history in the reconstructed
  tree, so referenced commits/paths cannot resolve locally). No literal
  `/gsd-*` slash-command or hook ran inside Muse — the executor role
  was performed by Muse following the GSD Core workflow definitions.
- CI note: `.github/workflows/ci.yml` only triggers toward `main`, so no CI
  evidence exists for this branch; the local runs above are the evidence.
- Full project gates (`pnpm test`, lint, typecheck, build, full Python
  suite) were not run: the reconstructed tree has no frontend/`node_modules`
  and only the targeted Python suites were fetched. 47-02 touches no
  frontend or contract files.

## Deviations (GSD executor rules)
- [Rule 2] `auth.py` `_spotify_token_request` got the same no-redirect +
  bounded-read treatment in task 2: the token form body (auth code/PKCE
  verifier) must never forward to a redirect target. Threat-model
  mitigation T-47-08, same requirement family (INT-14).
- [Rule 1] `tests/unit/test_security_hardening.py` (47-01 file, outside the
  plan's files_modified) updated for the nonce landing URL and 300s idle
  timeout; its old assertions encoded the pre-hardening behavior.
- [Rule 1] Existing image tests that asserted bare-domain/suffix hosts
  (`spotify.com`, `scdn.co`, `spotifycdn.com`) were updated to the exact-host
  allowlist, and fetch tests now mock public DNS (the sandbox resolver
  returns non-global answers, which the new SSRF check correctly rejects).
- [Design within D-04] The landing page no longer accepts a typed
  client_id: D-04 forbids LAN mutation, so first-time QR login now requires
  the client_id to be set in Deckify settings via Decky RPC first. The
  landing page says so explicitly when no client_id is configured.
- [Design within plan] Exact image host allowlist keeps exact Steam cover
  hosts (game covers use this proxy) to preserve zero feature loss; suffix
  matching is gone.
- No Rule 4 architectural change was needed; no package installs.

## Known issues / open verification
- DNS `is_global` check has an inherent TOCTOU window between resolution
  and connect under urllib; connection pinning would be an architectural
  change (Rule 4) and was not attempted.
- A DNS resolution failure is left to the connection attempt (which then
  fails); every address that does resolve must be global.
- No live Steam Deck / Steam Machine check was run. Still to prove
  on-device: real QR OAuth login over LAN with the nonce URL (phone
  browser, self-signed cert flow), client_id pre-configuration UX,
  image proxy covers in GamepadUI, Canvas playback, and
  `/usr/bin/systemctl poweroff` on SteamOS.
- 2 pre-existing ruff `I001` import-sort findings in `proxy.py`/`client.py`
  left untouched (repo-wide decky-first pattern; suitable for 47-06/50).

## Known Stubs
None.

## Self-Check: PASSED
