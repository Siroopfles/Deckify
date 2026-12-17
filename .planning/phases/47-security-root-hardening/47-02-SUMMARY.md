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
- DNS `is_global` TOCTOU: closed by gap closure #4 below (connection
  pinning implemented; the earlier "architectural change (Rule 4)"
  assessment was revisited and found bounded within `proxy.py`).
- A DNS resolution failure in the pre-fetch check is left to the pinned
  connection attempt, which fails closed; every address that does
  resolve must be global.
- No live Steam Deck / Steam Machine check was run. Still to prove
  on-device: real QR OAuth login over LAN with the nonce URL (phone
  browser, self-signed cert flow), client_id pre-configuration UX,
  image proxy covers in GamepadUI, Canvas playback, and
  `/usr/bin/systemctl poweroff` on SteamOS.
- 2 pre-existing ruff `I001` import-sort findings in `proxy.py`/`client.py`:
  fixed by gap closure #4 below. 12 further `I001` findings elsewhere in
  `py_modules/`/`main.py` remain (same decky-first pattern, outside this
  plan's files; suitable for phase 50 hygiene).

## Gap closure #4 (2026-12-17, Djes: "alle problemen oplossen", local only)

Executed locally in the reconstructed tree; no GitHub requests were made
(HTTP 429 hard stop) and nothing was committed or pushed — the parent
agent pushes later. Files changed: `proxy.py`, `client.py`,
`tests/unit/test_images.py`, this summary.

### A. Ruff I001 in `proxy.py` + `client.py` — fixed
The decky-first import was **not** a config-sanctioned convention:
`pyproject.toml` selects ruff `I` with no isort exception, 14 `I001`
findings existed repo-wide, and the majority of the 41 `decky_shim`
imports already sit in sorted position (e.g. `oauth_server.py`,
`storage.py`). It is also not load-bearing in these two files:
`main.py` strips `LD_LIBRARY_PATH` before importing `py_modules`, and
`config.py` (imported before `decky_shim` in the sorted order)
transitively imports the shim, so its side effect still runs before any
module body. `ruff check --select I001 --fix` on exactly the two files
moved only the `decky` import into sorted position; both files are now
fully ruff-clean. 12 `I001` findings in other files remain untouched
(out of scope for this plan).

### B. DNS `is_global` TOCTOU — connection pinning implemented
Assessment: bounded within the existing architecture, no Rule 4 change
(pure stdlib, one module, no API/contract change), so implemented
rather than documented as accepted risk:

- `_resolve_public_addresses(host, port)` resolves once and requires
  **every** answer to be `is_global` (mixed public+private rejected
  whole, as before); zone-scoped addresses are refused (scope cannot
  ride an IP-literal connect; global CDN addresses never need one);
  resolution failure/empty answer fails closed.
- `_PinnedHTTPSConnection(http.client.HTTPSConnection).connect()`
  re-checks the exact-host allowlist, resolves+validates, then opens
  TCP via `socket.create_connection((ip_literal, port), ...)` trying
  each validated address in order — no second unchecked resolution
  exists for a rebinding attacker to win. TLS wraps with
  `server_hostname=self.host`, so SNI and certificate hostname
  verification stay on the allowlisted hostname (not the IP), and
  `http.client` still derives the `Host` header from `self.host`.
  A TLS failure on the first reachable IP propagates (no silent retry
  across IPs, mirroring stdlib).
- `_PinnedHTTPSHandler` supplies that connection class for the initial
  request and every redirect hop (urllib re-dispatches `https_open`
  per hop), so redirects are resolved/validated/pinned independently;
  `_ImageRedirectHandler` + pre-fetch `_assert_public_host` remain as
  defense in depth (fail-fast before connect).
- Proxy env is now ignored for image fetch (`ProxyHandler({})`, same
  posture as `ha_emitter.py` and voice downloads) and CONNECT tunnels
  are refused in `connect()`: a proxy would resolve the hostname
  itself and silently defeat pinning. Behavior note: a Deck relying on
  `https_proxy` for CDN egress would now connect directly.
- Residual risk, honestly: none for the check→connect window on this
  path (the connected IP is by construction from the validated set).
  What pinning does not change: a globally routable but
  attacker-controlled answer for an allowlisted hostname is still
  stopped only by TLS certificate validation for that hostname —
  which is the correct control there. Other HTTP clients
  (`client.py`/`auth.py` Spotify API, lyrics) still resolve inside
  urllib; they use fixed API hostnames with redirects refused and
  bounded reads, and were out of scope for this gap item.

Evidence (tree `.venv`, Python 3.12):
- `ruff check proxy.py client.py` — All checks passed (was 2× I001).
- `pytest tests/unit/test_images.py` — **23 passed, 29 subtests**
  (6 new `TestImageDnsPinning47Gap` tests: pin+TLS-hostname, rebinding
  second resolution to 169.254.169.254 refused with no socket opened,
  mixed answer rejected, next-IP fallback, non-allowlisted host +
  tunnel refused pre-resolve, handler/opener wiring).
- `pytest test_images + test_vdf_parser + test_cdp_canvas` —
  **48 passed, 58 subtests** (47-02 suite, was 42 before the 6 new).
- Local TLS smoke (throwaway, not committed): real
  `_PinnedHTTPSConnection` against a local HTTPS server with a cert
  for `i.scdn.co` (resolve monkeypatched to the pinned IP) — 200,
  SNI `i.scdn.co`, `Host` on hostname; same cert presented for
  `mosaic.scdn.co` correctly rejected with
  `SSLCertVerificationError`.
- Pre-existing, unrelated: `test_token_refresh.py::
  test_reauthorization_resets_backoff` fails in this tree with and
  without these changes (verified by restoring the original files);
  `test_multi_account_oauth.py` green within the same run
  (35 passed, 1 pre-existing failure). One pre-existing ruff `SIM117`
  in `test_images.py` (untouched block) also remains.
- Still needs on-device proof (UAT): real Spotify/Steam covers load
  in GamepadUI through the pinned path, incl. a redirecting CDN host
  and IPv6-only network if available.

## Known Stubs
None.

## Self-Check: PASSED

## TOCTOU closure push (2026-12-17)

DNS connection-pinning + ruff I001 pushed in `c9b90fe9`/`ebfea0dd`; test_images 23 passed, 47-02 suite 78 passed.
