---
phase: "47"
slug: "security-root-hardening"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 3
created: "2026-12-20"
---

# Phase 47 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Decky RPC caller -> `settings_rpc` / `rpc/*_mixin` | RPC-aanroepen vanuit de frontend naar het geprivilegieerde `_root` Python-proces | JSON-instellingswaarden, mappaden, URL's, foutmeldingen |
| `StorageService` -> filesystem | Cache-opschoning en bestandsbeheer onder `_root`-rechten | Cache-paden en SQLite-tabelnamen |
| `_root` plugin -> UID-1000 subprocess (`runuser`) | Omgevingsvariabelen en argumenten naar kindprocessen (`librespot`, `mpv`, `whisper-cli`, `parec`, `pactl`, `flatpak`) | `PATH`, `LD_*`, `GCONV_PATH`, `LOCPATH`, `HOME`, CLI-argumenten |
| Plugin internals -> `decky.logger` | Interne logging van netwerk- en configuratiestatus | OAuth-tokens, Authorization-headers, HA-secrets |
| LAN HTTP client -> `oauth_server.py` | Ongeauthenticeerde LAN-verzoeken naar `/`, `/pending-client-id`, `/auth` en `/callback` | `nonce`, `state`, `code`, `client_id` (max 1024B POST), HTTP-headers |
| Remote HTTP/CDN -> `spotify/client.py`, `images/proxy.py`, `cdp/canvas.py`, `audio_features.py` | Externe API's, CDN's, DNS-antwoorden en HTTP-redirects | HTTPS-URL's, DNS IP's, HTTP-responses en binaire afbeeldingen |
| `_root` plugin -> OS / Steam / sysfs | Procesbeheer, systeemcommando's en Steam/sysfs-bestanden | PID's, `/proc/<pid>/cmdline`, `systemctl`, VDF/`icon_path`, `/sys/class/backlight` |
| RPC caller -> `voice/models.py` & `local_player.py` | Binary-installatie en lokale audioweergave | Gepinde GitHub/HF-release-tarballs (SHA-256) en lokale audiobestanden |
| Backup-archief / Config -> `backup.py`, `ha_emitter.py`, `wol.py` | JSON-backups en uitgaande LAN-webhook/WoL-verzoeken | Instellingen, `ha_webhook_url`, RFC1918/`.local`-doelen |
| Backend RPC -> Steam CEF renderer | Artwork-URL's, `canvasUrl`, Jam `join_url` en `data-row-key` in React-componenten | `data:`/`https:`-URI's, CSS `url(...)`, DOM-selectors, QR-payloads |
| CI/CD, GitHub Releases & Developer CLI -> `install.sh`, `deploy.sh`, CDP-harness | Externe GitHub Actions, `librespot`-broncode, release-tarballs, SSH/SCP en CEF-evaluatie | Action-SHAs, SHA-256 checksums, CLI-argumenten, JS-evaluatie |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-47-01 | Tampering | `py_modules/core/storage.py`, `db.py`, `migrations/v3.py` | critical | mitigate | `_allowed_cache_roots()` (L616) zonder `db_path.parent`-fallback; `_safe_table_info()` met `_SQLITE_IDENT_RE` (`^[A-Za-z_][A-Za-z0-9_]*$`) in `db.py:18-25`, `v3.py:8-14`, `storage.py:128`. | closed |
| T-47-02 | Information Disclosure | `py_modules/core/logging.py`, `settings_rpc.py`, `rpc/*_mixin.py` | high | mitigate | `RedactingFilter` gekoppeld aan `decky.logger` in `logging.py:155`; geen rauwe `str(e)`/`str(exc)`-returns meer in `settings_rpc.py` en `rpc/*_mixin.py`. | closed |
| T-47-03 | Elevation of Privilege | `py_modules/core/process.py` | high | mitigate | `_STRIPPED_ENV_VARS` (`LD_LIBRARY_PATH`, `LD_PRELOAD`, `LD_AUDIT`, `GCONV_PATH`, `LOCPATH`), `_SAFE_PATH`, en absolute `runuser`/`/usr/bin/env` in `_build_deck_command()` (`process.py:21-115`). | closed |
| T-47-04 | Tampering | `py_modules/core/settings_rpc.py`, `config.py`, `paths.py`, `rpc/library_mixin.py` | high | mitigate | Default-deny validatie (`settings_rpc.py:1190`), `math.isfinite` & `tv_soundbar` (`config.py:444-576`), `resolve_allowed_user_dir()` (`paths.py:57-96`, `library_mixin.py:473`). | closed |
| T-47-05 | Spoofing | `py_modules/integrations/spotify/oauth_server.py` | critical | mitigate | Fail-closed `_oauth_state` + `secrets.compare_digest` (`L439`), single-use `_oauth_session_nonce` (`L69, L298-304, L662`) op read-only `/auth`. | closed |
| T-47-06 | Tampering | `py_modules/integrations/spotify/oauth_server.py` | critical | mitigate | `html.escape(..., quote=True)` (`L722`), `Cache-Control: no-store` & `X-Frame-Options: DENY` (`L684-708`), statische foutmeldingen zonder interne lekken. | closed |
| T-47-07 | Denial of Service | `py_modules/integrations/spotify/oauth_server.py`, `auth.py` | high | mitigate | Ongeldige `/callback` stopt server niet; `OAUTH_IDLE_TIMEOUT_SECONDS = 300` (`L36, L730-735`); gedeelde `_get_token_lifecycle_lock()` (`auth.py:61`). | closed |
| T-47-08 | Information Disclosure | `images/proxy.py`, `spotify/client.py`, `cdp/canvas.py` | high | mitigate | `_NoRedirectHandler` + `_read_bounded()` + `_API_SSL_CTX` (`client.py:32-46, L841-854`); `_PinnedHTTPSConnection` + `is_global` (`proxy.py:97, L119-181`); `validate_canvas_url()` zonder backslash (`canvas.py:32, L186`). | closed |
| T-47-09 | Elevation of Privilege | `steam/system.py`, `steam/vdf_parser.py` | high | mitigate | Absolute `SYSTEMCTL_PATH = "/usr/bin/systemctl"` (`system.py:52`); `O_NOFOLLOW`, bounded reads en root-containment (`vdf_parser.py:286, L349`). | closed |
| T-47-G1 | Tampering | `oauth_server.py`, `rpc/settings_mixin.py` | high | mitigate | Leeg-check op `spotify_client_id` bij zowel `POST /pending-client-id` (`L353`) als `confirm_pending_client_id` (`L166-171`). | closed |
| T-47-G2 | Spoofing | `oauth_server.py` | high | mitigate | Geldige `_oauth_session_nonce` via `secrets.compare_digest` vereist (`L347-352`) en max 1 pending-aanbod per sessie (`L358`). | closed |
| T-47-G3 | Spoofing | `oauth_server.py`, `src/app/qam/QuickAccessMenu.tsx` | medium | mitigate | Expliciete Deck-bevestiging met gemaskeerd preview (`QuickAccessMenu.tsx:796-812`), 300s expiry (`L43`) en nonce-invalidatie bij reject (`L190`). | closed |
| T-47-G4 | Information Disclosure | `oauth_server.py`, `rpc/settings_mixin.py` | medium | mitigate | Alleen in-memory pending-state; masker in `get_pending_client_id` (`L144-155`); waarde-vrije logs (`L177, L381`); POST i.p.v. GET. | closed |
| T-47-G5 | Denial of Service | `oauth_server.py` | medium | mitigate | Max 1 pending-aanbod (`L358`), max 5 ongeldige formaat-pogingen waarna nonce vervalt (`L365-370`). | closed |
| T-47-G6 | Denial of Service | `oauth_server.py` | medium | mitigate | Strikte `POST`-methode, `application/x-www-form-urlencoded` Content-Type-check (`L341-344`) en 1024-byte body-limiet. | closed |
| T-47-G7 | Tampering | `oauth_server.py` | medium | mitigate | Strikte 32-hex validatie (`_CLIENT_ID_HEX_RE`), geen echo van aangeboden waarde in `_pending_submitted_page_html` (`L401`), `html.escape` op `nonce`/`redirect_uri`. | closed |
| T-47-10 | Elevation of Privilege | `py_modules/domains/audio/lifecycle.py` | critical | mitigate | `librespot` start uitsluitend via `_build_deck_command()` (`L472`) als `deck` (UID 1000) met `0o700` `--onevent`/cache-dirs (`L68-102`), fail-closed. | closed |
| T-47-11 | Denial of Service | `py_modules/domains/audio/lifecycle.py` | critical | mitigate | `_kill_stale_librespot()` (`L594`) weigert PID `<= 1` en verifieert `/proc/<pid>/cmdline` vóór SIGTERM; `O_NOFOLLOW` `0o600` PID-files (`L629`). | closed |
| T-47-12 | Tampering | `py_modules/domains/library/offline.py` | critical | mitigate | `resolve_allowed_user_dir()` (`L75-77, L222-224`); onbekende outbox-mutaties bewaard als dead-letter (`L505`); `_SPOTIFY_ID_RE` + `quote(val, safe="")` (`L289-298`). | closed |
| T-47-13 | Information Disclosure | `audio/engine.py`, `audio/device.py`, `library/audio_features.py` | high | mitigate | Absolute paden & `0o600` SSL-keys (`device.py:52-54`); narrow PID-matching & `steamwebhelper`-exclusie + loopback `_cdp_call` (`engine.py:78-252, L366`); `_NoRedirectHandler` & 10s deadline zonder transiente 24h cache (`audio_features.py:27-48, L300-329`). | closed |
| T-47-14 | Elevation of Privilege | `py_modules/features/voice/models.py`, `ecosystem_mixin.py`, `contracts/rpc.py`, `src/core/rpc/ecosystem.ts` | critical | mitigate | Zero-arg `install_voice_binary` (`ecosystem_mixin.py:173`, `rpc.py:641`, `ecosystem.ts:59`); gepinde URL + SHA-256 verificatie vóór extractie (`models.py:43-48, L464-539`); G-47-12 fix geverifieerd: `_extract_pinned_archive()` (`L380-461`) valideert prefix, member-allowlist, symlinks, `O_CREAT\|O_EXCL`, groottes en swapt staging atomisch met rollback. | closed |
| T-47-15 | Elevation of Privilege | `voice/engine.py`, `recorder.py`, `cutscene.py` | critical | mitigate | Geen `shutil.which`/PATH fallback; absolute paden via `_build_deck_command()` (`engine.py:248, L374`, `recorder.py:177`, `cutscene.py:269, L315`); `0o700` temp WAV-dir (`recorder.py:48`). | closed |
| T-47-16 | Tampering | `py_modules/domains/playback/local_player.py` | high | mitigate | Alleen canonieke lokale audiobestanden in toegestane mappen (geen URL's/`ytdl://`), `--no-ytdl` (`L225`), `0o700` mpv IPC-dir (`L205-209`), `_build_deck_command()` (`L519`). | closed |
| T-47-17 | Information Disclosure | `py_modules/features/backup.py` | critical | mitigate | `atomic_write_json(..., mode=0o600)` (`L270`), symlink-weigering, in-memory `_sanitize_flat_settings()` (`L563`), `ha_webhook_url` in `REDACTED_SETTING_KEYS` (`L49, L106`), behoud van redacted keys bij restore (`L907`). | closed |
| T-47-18 | Denial of Service | `equalizer.py`, `safe_mode.py`, `pocket_mode.py` | critical | mitigate | Cmdline-geverifieerde `cleanup_stale_process()` & `start_new_session=True` (`equalizer.py:410, L579`); `/sys/devices` symlink-toegestaan + `dir_fd`+`O_NOFOLLOW` (`pocket_mode.py:61-69`); `O_NOFOLLOW` + `asyncio.to_thread` + rollback (`safe_mode.py:167, L375, L571-664`). | closed |
| T-47-19 | Information Disclosure | `ha_emitter.py`, `wol.py`, `flatpak_installer.py`, `soundtrack.py` | critical | mitigate | RFC1918/`.local` toegestaan, `127.0.0.0/8` & `169.254.169.254` geblokkeerd, `ProxyHandler({})` + no-redirect (`ha_emitter.py:54-66, L193`); `/usr/bin/ping` + `--` (`wol.py:242`); `/usr/bin/flatpak` + `start_new_session=True` (`flatpak_installer.py:30, L286`); lock + generation-counter (`soundtrack.py`). | closed |
| T-47-20 | Tampering | `DeckifyExpandedModal.tsx`, `QueueTab.tsx` | critical | mitigate | `safeCssBackgroundImage()` (`DeckifyExpandedModal.tsx:3149`); `escapeCssAttrValue()` met `CSS.escape()` (`QueueTab.tsx:40-43, L365`). | closed |
| T-47-21 | Information Disclosure | `pluginRuntime.tsx`, `DeckifyOverlay.tsx`, `SilentBanner.tsx`, `DeckifyImage.tsx`, `imagePipeline.ts` | high | mitigate | Gedeelde `new URL()`-hostname-check & strikte raster-MIME-regex `isSafeImageDataUri()` (`imagePipeline.ts:63-99`) toegepast in alle 4 componenten. | closed |
| T-47-22 | Spoofing | `TvSplitView.tsx`, `JamQrModal.tsx` | high | mitigate | `isValidCanvasUrl()` (`TvSplitView.tsx:487, L915`); `isValidJamJoinUrl()` (`https:` + `spotify.link`/`open.spotify.com` <= 2048 chars) + `JamQrErrorBoundary` (`JamQrModal.tsx:24-144`). | closed |
| T-47-23 | Denial of Service | `src/shared/components/imagePipeline.ts`, `DeckifyImage.tsx` | medium | mitigate | `ImageRequestQueue.enqueue(..., signal)` annuleert gequeue-de requests via `AbortController` (`imagePipeline.ts:195-227`, `DeckifyImage.tsx:96-98`). | closed |
| T-47-24 | Tampering | `.github/workflows/release.yml`, `deploy-pages.yml`, `codacy.yml` | high | mitigate | Alle `uses:` gepind op 40-hex SHAs; `librespot` gepind op commit `d36f9f1907e8cc9d68a93f8ebc6b627b1bf7267d` met `sha256sum -c -` (`release.yml:11-12, L54`); `deckify.advinn.co` CNAME verwijderd uit `deploy-pages.yml`. | closed |
| T-47-25 | Tampering | `install.sh` | high | mitigate | Standaard laatste GitHub Release-tag (optionele `--ref` release-tag) met verplichte `SHA256SUMS.txt` + `sha256sum -c -` verificatie (`install.sh:5-125`). | closed |
| T-47-26 | Elevation of Privilege | `deploy.sh`, `scripts/steam-cdp-test.ps1`, `steam-machine-test.{sh,ps1}` | high | mitigate | Input-validatie, `--` separatoren en `printf '%q'` (`deploy.sh:83-87`, `steam-machine-test.sh:97-98`); `Invoke-Expression` verwijderd en vervangen door `-CommandArgs` (`steam-cdp-test.ps1:14-65`). | closed |
| T-47-27 | Elevation of Privilege | `scripts/steam-cdp-verify.mjs`, `scripts/cdp-tests/21-phase41-studio.mjs` | high | mitigate | Host-side `eval()` verwijderd en `-OutDir` vooraf absoluut geresolveerd (`steam-machine-test.ps1:59-61`); alle `new Function()`-aanroepen verwijderd uit `21-phase41-studio.mjs` en `steam-cdp-verify.mjs`. | closed |
| T-47-SC | Tampering | Repository-wide (`package.json`, `py_modules/`) | high | mitigate | Pure-stdlib Python en bestaande dependencies gebruikt; geen nieuwe npm-, pip- of cargo-packages toegevoegd. | closed |

*Status: open · closed · open — below low threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

No accepted risks.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-20 | 35 | 35 | 0 | gsd-security-auditor (ASVS Level 3) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-20
