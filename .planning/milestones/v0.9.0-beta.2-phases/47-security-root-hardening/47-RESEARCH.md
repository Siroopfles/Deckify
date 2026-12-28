# Phase 47: Security & `_root`-Hardening - Research

**Researched:** 2026-12-15
**Domain:** SteamOS Decky Loader plugin security hardening (`_root`/UID-1000 separation, SSRF/DNS-rebinding, command/path/SQL/CSS injection, symlink safety, OAuth CSRF/XSS, default-deny RPC validation, frontend URL/MIME allowlists, GitHub Actions/script supply-chain pinning)
**Confidence:** HIGH (all 57 audit IDs mapped to exact files/lines from `Deckify Complete Audit Report.md` and verified against repository source files)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** `install_voice_binary(url, sha256)` verliest de vrije URL-parameter; downloads worden uitsluitend gepind naar hardcoded officiële HTTPS-releases met verplichte, niet-lege SHA-256-verificatie vóór `chmod 0o755` / atomische plaatsing. — **Reversibility:** costly — wijzigt de RPC-signatuur tussen backend en frontend callers/tests.
- **D-02:** `local_player.py` accepteert uitsluitend gevalideerde lokale audiobestanden binnen toegestane muziekmappen; geen willekeurige URL's of `ytdl://`, en de mpv IPC-socket staat in een private `0o700` runtime-directory in plaats van `/tmp/local_mpv.sock`.
- **D-03:** Voice `engine.py` en `recorder.py` werken fail-closed: alleen bekende absolute binary-paden of een geverifieerde eigen install-directory (geen `PATH`-fallback), draaien als `deck` (UID 1000) met geschoonde environment (`LD_LIBRARY_PATH` gestript), en schrijven tijdelijke WAV-opnames in een private `0o700` directory die direct na gebruik worden verwijderd.
- **D-04:** De OAuth callback-server houdt mobiele QR-login werkend maar maakt `/auth` read-only (`spotify_client_id` mag nooit via LAN HTTP worden gemuteerd, uitsluitend via Decky RPC), vereist een eenmalige session-nonce in de QR-URL, valideert `_oauth_state` altijd fail-closed (nooit bypass bij `None`), en stopt automatisch na 5 minuten inactiviteit. Foutieve `/callback`-requests mogen de server niet sluiten (LAN DoS).
- **D-05:** `ha_emitter.py` staat privé LAN-IP's (`192.168.0.0/16`, `10.0.0.0/8`, `172.16.0.0/12`, `.local`) toe zodat Home Assistant op het thuisnetwerk blijft werken. Loopback (`127.0.0.0/8`, `::1`), link-local / cloud-metadata (`169.254.0.0/16`), HTTP-redirects en `HTTP_PROXY`/`HTTPS_PROXY` environment-overrides worden altijd geblokkeerd.
- **D-06:** `librespot` dropt altijd naar `deck` (UID 1000) via `runuser` met geschoonde environment en een `0o700` `--onevent` socket-directory; fail-closed als privilege-drop mislukt (nooit als `root` opstarten). — **Reversibility:** costly — beïnvloedt audio/D-Bus/environment op SteamOS als `runuser` of permissies afwijken; vereist live Steam Machine verificatie.
- **D-07:** `offline_storage_path` en `add_local_music_folder` accepteren uitsluitend canonieke paden (na `os.path.realpath`) binnen `/home/deck` en `/run/media/deck` (externe SD-kaarten). Symlinks die naar systeemmappen (`/etc`, `/usr`, `/var`, `/root`, `/proc`, `/sys`, e.d.) wijzen worden geweigerd.
- **D-08:** Alle GitHub Actions worden gepind op volledige commit-SHA's; `librespot` wordt gepind op een vaste tag/commit + verplichte SHA-256-checksum; de hardcoded upstream CNAME `deckify.advinn.co` wordt verwijderd. — **Reversibility:** costly — toekomstige Action- en `librespot`-upgrades vereisen expliciete SHA-updates.
- **D-09:** `install.sh` downloadt standaard de nieuwste GitHub Release-tag met verplichte SHA-256-verificatie (geen mutable `main`-branch meer). Ontwikkelaars kunnen een expliciete `--ref`-flag meegeven.

### Agent's Discretion
- Overige 47 onambigue security-fixes (`CORE-04/05/07/09`, `RPC-07`, `INT-02/03/14/15/16/17/18/21/22/24/29`, `DOM-01/04/10/11/13`, `FEAT-01/02/04/05/06/10/11/13/19`, `CONT-05/08`, `FE-CORE-17`, `APP-03/22/25`, `FE-FEAT-02`, `SH-03/04/05`, `OPS-04/06`) volgen direct de concrete fixes uit het auditrapport zonder open productkeuzes.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope. Nieuwe features, brede codegen-unificatie en de 131 `invokeOk`-migraties vallen buiten Phase 47 (Phase 48/49).
</user_constraints>

## Project Constraints (from GEMINI.md)
- Pure-stdlib Python backend (geen nieuwe externe Python dependencies).
- Steam CEF CSP: geen directe externe image-URL's (`https://i.scdn.co/`) of `data:image/svg+xml`; gebruik interne base64 proxy.
- `LD_LIBRARY_PATH`-stripping verplicht vóór subprocess-launches; `os.environ.pop("LD_LIBRARY_PATH", None)`.
- Decky Loader sandbox: `main.py` draait als `__name__ == "_"`.
- PipeWire UI stream isolation: negeer altijd `steamwebhelper` / `Chromium` streams.
- Verplichte live Steam Machine verificatie (`scripts/steam-machine-test.ps1` / `steam-machine-test.sh`) voor `_root`-scheiding en `librespot` UID 1000 drop (`D-06`).
- Nooit dubbele Python-modules onder `bin/py_modules/`.

## Summary

Phase 47 remediates all **57** security and `_root` privilege-hardening findings from `Deckify Complete Audit Report.md` (lines 70–1628). Every finding was located (57/57) and cross-checked against existing repo helpers.

The codebase already provides strong reusable primitives in `py_modules/core/`:
- `atomic_write_bytes` / `atomic_write_json` / `quarantine_corrupt_file` (`py_modules/core/atomic_io.py:10-75`) [VERIFIED: py_modules/core/atomic_io.py:10-75]
- `resolve_safe_cache_path` (`py_modules/core/paths.py:7-33`) [VERIFIED: py_modules/core/paths.py:7-33]
- `spawn_deck_subprocess_env` / `_build_deck_command` (`py_modules/core/process.py:42-78`) [VERIFIED: py_modules/core/process.py:42-78]

**Key discovery in `py_modules/core/process.py`:** `spawn_deck_subprocess_env` currently only strips `LD_LIBRARY_PATH` (leaving `LD_PRELOAD`, `LD_AUDIT`, `GCONV_PATH`, `LOCPATH`, and untrusted `PATH` intact), and `_build_deck_command` invokes unqualified `"runuser"` and `"env"` (`py_modules/core/process.py:42-78`). Hardening this single module in Wave 1 strengthens every UID-1000 caller across Wave 2 (`DOM-02`, `FEAT-04`, `FEAT-09`, `FEAT-13`).

**Key cross-layer contract touch (D-01):** Removing free `(url, sha256)` from `install_voice_binary` touches 5 locations across backend, contract, frontend, and contract tests:
1. `py_modules/features/voice/models.py` (`install_binary`)
2. `py_modules/rpc/ecosystem_mixin.py:167` (`async def install_voice_binary(self, url: str, sha256: str) -> dict:`)
3. `py_modules/contracts/rpc.py:620` (`"install_voice_binary": RpcMethodSpec("install_voice_binary", ("str", "str"), "GenericOkResult")`)
4. `src/core/rpc/ecosystem.ts:59-63` (`installVoiceBinary`)
5. `tests/contract/test_plugin_api.py:920` (`"install_voice_binary": 2`)

**Primary recommendation:** Execute Phase 47 in **6 cohesive plans across 2 conflict-free waves** (Wave 1: 4 parallel plans — Core/Settings, Integrations/OAuth, Frontend Security, Supply-Chain/Scripts; Wave 2: 2 parallel plans — Domain `_root`/Paths/Outbox, Features/Voice/`local_player`/`backup`/`ha_emitter`/`equalizer`).

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| UID-1000 privilege drop (`runuser`, sanitized env, safe `PATH`) | Backend (`py_modules/core/process.py`) | Domains/Features | Single choke point for `LD_*` stripping and absolute `runuser`/`env` |
| Cache/path containment & atomic `0o600` writes | Backend (`py_modules/core/paths.py`, `atomic_io.py`, `storage.py`) | Backup/Offline/VDF | Prevents root symlink-overwrite and settings-dir deletion |
| Default-deny RPC/settings validation & error redaction | Backend (`py_modules/core/settings_rpc.py`, `config.py`, `rpc/*_mixin.py`) | `@rpc_safe` | Keeps raw `str(e)` and unvalidated paths/URLs off the RPC boundary |
| OAuth CSRF/XSS/LAN-nonce & SSRF/DNS-rebinding guards | Backend (`py_modules/integrations/`, `ha_emitter.py`, `wol.py`, `audio_features.py`) | — | Server-side enforcement of origin/IP/redirect/proxy policies |
| Frontend URL/MIME allowlists, `CSS.escape`, QR validation | Frontend (`src/core/`, `src/app/`, `src/features/`, `src/shared/`) | — | Defense-in-depth in Steam CEF renderer |
| Actions SHA pinning, `install.sh` & SSH/CDP script safety | CI/Scripts (`.github/workflows/`, `deploy.sh`, `install.sh`, `scripts/`) | — | Supply-chain integrity and host-side injection prevention |

<phase_requirements>
## Phase Requirements (57/57 Mapped to Plans)

| Plan | Wave | Req IDs | Primary Files |
|------|------|---------|---------------|
| **47-01** | 1 | `CORE-04`, `CORE-05`, `CORE-07`, `CORE-09`, `CONT-05`, `CONT-08`, `RPC-06`, `RPC-07` (8) | `py_modules/core/{storage,db,logging,process,config,settings_rpc,lifecycle_orchestrator}.py`, `py_modules/core/migrations/v3.py`, `py_modules/rpc/{library_mixin,playback_mixin,ecosystem_mixin}.py` |
| **47-02** | 1 | `INT-01`, `INT-02`, `INT-03`, `INT-10`, `INT-11`, `INT-14`, `INT-15`, `INT-16`, `INT-17`, `INT-18`, `INT-21`, `INT-22`, `INT-24`, `INT-29` (14) | `py_modules/integrations/spotify/{oauth_server,client,auth}.py`, `py_modules/integrations/images/proxy.py`, `py_modules/integrations/steam/{system,vdf_parser}.py`, `py_modules/integrations/cdp/canvas.py` |
| **47-05** | 1 | `FE-CORE-17`, `APP-03`, `APP-22`, `APP-25`, `FE-FEAT-02`, `SH-03`, `SH-04`, `SH-05` (8) | `src/core/pluginRuntime.tsx`, `src/app/modal/DeckifyExpandedModal.tsx`, `src/app/tv/TvSplitView.tsx`, `src/app/overlay/{DeckifyOverlay,SilentBanner}.tsx`, `src/features/playback/QueueTab.tsx`, `src/shared/components/{DeckifyImage,JamQrModal,imagePipeline}.{ts,tsx}` |
| **47-06** | 1 | `OPS-03`, `OPS-04`, `OPS-05`, `OPS-06` (4) | `.github/workflows/{release,deploy-pages,codacy}.yml`, `deploy.sh`, `install.sh`, `scripts/{steam-cdp-test.ps1,steam-machine-test.sh,steam-machine-test.ps1,steam-cdp-verify.mjs}`, `scripts/cdp-tests/21-phase41-studio.mjs` |
| **47-03** | 2 | `DOM-01`, `DOM-02`, `DOM-03`, `DOM-04`, `DOM-10`, `DOM-11`, `DOM-13` (7) | `py_modules/domains/audio/{lifecycle,engine,device}.py`, `py_modules/domains/library/{offline,audio_features}.py` |
| **47-04** | 2 | `RPC-02`, `DOM-16`, `FEAT-01`, `FEAT-02`, `FEAT-04`, `FEAT-05`, `FEAT-06`, `FEAT-07`, `FEAT-08`, `FEAT-09`, `FEAT-10`, `FEAT-11`, `FEAT-13`, `FEAT-16`, `FEAT-18`, `FEAT-19` (16) | `py_modules/features/voice/{models,engine,recorder,service,intent}.py`, `py_modules/rpc/ecosystem_mixin.py` (`install_voice_binary`), `py_modules/contracts/rpc.py`, `src/core/rpc/ecosystem.ts`, `tests/contract/test_plugin_api.py`, `py_modules/domains/playback/local_player.py`, `py_modules/features/{backup,cutscene,equalizer,pocket_mode,ha_emitter,wol,flatpak_installer,soundtrack,safe_mode}.py` |
</phase_requirements>

**Total:** 8 + 14 + 8 + 4 + 7 + 16 = **57 items**. Zero file overlaps within Wave 1 or within Wave 2.

## Verified Source-Level Anchor Points

### Existing Reusable Helpers (`[VERIFIED]` via `read_file`)
- `py_modules/core/atomic_io.py:10-75` — `atomic_write_bytes(target_path, payload, mode=0o600)`, `atomic_write_json(...)`, `quarantine_corrupt_file(...)` (uses `NamedTemporaryFile`, `fsync`, `chmod`, `os.replace`, best-effort parent dir `fsync`).
- `py_modules/core/paths.py:7-33` — `resolve_safe_cache_path(cache_dir, filename)` rejects empty names, separators, `.`/`..`, NUL, inner symlinks, and escapes outside `cache_root`.
- `py_modules/core/process.py:42-78` — `spawn_deck_subprocess_env(extra_env)` and `_build_deck_command(cmd, extra_env)`. **Gap to fix in 47-01:** strip `LD_PRELOAD`, `LD_AUDIT`, `GCONV_PATH`, `LOCPATH`; pin `PATH=/usr/bin:/bin:/usr/local/bin`; resolve absolute `runuser`/`env` paths when `geteuid() == 0`.

### Verified Defect Sites (representative)
- `py_modules/core/storage.py:613-621` — `_allowed_cache_roots()` has `else: roots.append(Path(self._db_path).resolve().parent)` fallback (`CORE-04`).
- `py_modules/core/logging.py:105-134` — `setup_logging()` only attaches `RedactingFilter` to `logging.getLogger(logger_name)` (`"deckify"`), never `decky.logger` (`CORE-05`).
- `py_modules/core/db.py:50` & `py_modules/core/migrations/v3.py:17` (& `py_modules/core/storage.py:124-126`) — unvalidated `f"PRAGMA table_info({table_name})"` (`CORE-07`).
- `py_modules/rpc/ecosystem_mixin.py:166-175` — `install_voice_binary(self, url: str, sha256: str)` passes caller-controlled URL and hash directly to `install_binary()` (`RPC-02` / D-01).
- `py_modules/contracts/rpc.py:620` & `src/core/rpc/ecosystem.ts:59-63` — paired contract & frontend RPC wrapper for `install_voice_binary` (must update together in 47-04).
- `py_modules/features/voice/models.py:24-49, 126-175` — `WHISPER_MODELS` has mutable `/resolve/main/` URLs and empty `sha256: ""`; `_download_and_verify()` lacks host allowlist, redirect blocking, and size limit (`FEAT-08`, `FEAT-18`).

### Audit-Cited Locations (exact line ranges in `Deckify Complete Audit Report.md`)
- **CORE/RPC/CONT (47-01):** `py_modules/core/settings_rpc.py` (14 `except Exception` blocks returning `str(e)`, 36-key fallthrough at `:883-895`, `bool`/`NaN` check at `:613-623,728-732,789-793`), `py_modules/core/config.py:553-554` (missing `"tv_soundbar"`), `py_modules/rpc/library_mixin.py:466-480,513-570`, `py_modules/rpc/playback_mixin.py:206-207,320-322,340-342`, `py_modules/rpc/ecosystem_mixin.py` (19× `str(e)` leaks).
- **Integrations (47-02):** `oauth_server.py` (`INT-01/02/03/10/11/29`), `spotify/client.py` & `auth.py` (`INT-14/15`), `images/proxy.py` (`INT-16/17/18`), `steam/system.py:51-61` (`INT-21`), `steam/vdf_parser.py` (`INT-22`), `cdp/canvas.py:32-63` (`INT-24`).
- **Domains (47-03):** `audio/lifecycle.py` (`DOM-01/02/10/11`), `audio/engine.py` (`DOM-03/10/11`), `audio/device.py` (`DOM-10`), `library/offline.py` (`DOM-03/04`), `library/audio_features.py` (`DOM-13`).
- **Features (47-04):** `backup.py` (`FEAT-01/02/10/19`), `cutscene.py` (`FEAT-04`), `equalizer.py` (`FEAT-05/13`), `pocket_mode.py` (`FEAT-06/16`), `ha_emitter.py` (`FEAT-07/16`), `voice/{models,engine,recorder,service,intent}.py` (`RPC-02`, `FEAT-08/09/18`), `local_player.py` (`DOM-16`), `safe_mode.py` (`FEAT-11`), `wol.py`, `flatpak_installer.py`, `soundtrack.py` (`FEAT-16`).
- **Frontend (47-05):** `src/core/pluginRuntime.tsx:764-781` (`FE-CORE-17`), `DeckifyExpandedModal.tsx:3167` (`APP-03`), `TvSplitView.tsx` (`APP-22`), `DeckifyOverlay.tsx` / `SilentBanner.tsx` (`APP-25`), `QueueTab.tsx` (`FE-FEAT-02`), `DeckifyImage.tsx` (`SH-03`), `JamQrModal.tsx` (`SH-04`), `imagePipeline.ts` (`SH-05`).
- **OPS (47-06):** `.github/workflows/{release,deploy-pages,codacy}.yml` (`OPS-03`), `deploy.sh` & `scripts/steam-cdp-test.ps1` (`OPS-04`), `install.sh` (`OPS-05`), `scripts/steam-machine-test.{sh,ps1}`, `scripts/steam-cdp-verify.mjs`, `scripts/cdp-tests/21-phase41-studio.mjs` (`OPS-06`).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Atomic `0o600` file writes | Custom `f"{path}.{pid}.tmp"` writes | `py_modules/core/atomic_io.py:atomic_write_json` / `atomic_write_bytes` | Handles `mkstemp`, `fsync`, `chmod`, `os.replace`, and parent dir `fsync` |
| Cache path traversal protection | Ad-hoc `startswith()` checks | `py_modules/core/paths.py:resolve_safe_cache_path` | Rejects symlinks, dot-segments, NUL, and escapes while preserving symlinked `CACHE_DIR` |
| UID-1000 subprocess execution | Direct `subprocess.Popen` as `root` | `py_modules/core/process.py:_build_deck_command` | Centralizes `runuser -u deck`, sanitized env, and `XDG_RUNTIME_DIR`/`PULSE_SERVER` |
| Settings sanitization in backup preview | Writing temp `.validate-{pid}.tmp` and calling `_load_settings()` | Direct in-memory `_sanitize_flat_settings()` from `py_modules/core/config.py` | Avoids `.v1.bak` pollution, thread races, and loading `tokens.json` |
| CSS selector attribute escaping | String interpolation `'[data-row-key="' + key + '"]'` | `CSS.escape(key)` (with fallback helper for older/mocked DOMs) | Prevents CSS selector injection and `DOMException` |

## Common Pitfalls

1. **Breaking SteamOS hardware sysfs access (`FEAT-06`):** On real SteamOS, `/sys/class/backlight/amdgpu_bl0` is a kernel symlink into `/sys/devices/...`. Calling `os.path.realpath` and asserting `commonpath == "/sys/class/backlight"` breaks Pocket Mode completely. Explicitly allow `/sys/devices/` targets and open `brightness` with `dir_fd` + `os.O_NOFOLLOW`.
2. **Breaking Home Assistant LAN webhooks (`D-05` / `FEAT-07`):** Over-strict `ip.is_global` blocking in `ha_emitter.py` breaks local HA instances on `192.168.0.0/16`, `10.0.0.0/8`, `172.16.0.0/12`, or `.local`. Allow RFC1918 + `.local` while unconditionally blocking `127.0.0.0/8`, `::1`, `169.254.0.0/16`, HTTP redirects, and `HTTP_PROXY`/`HTTPS_PROXY`.
3. **Breaking `librespot` audio/D-Bus on SteamOS (`D-06` / `DOM-02`):** Dropping `librespot` to `deck` (UID 1000) requires valid `XDG_RUNTIME_DIR`, `DBUS_SESSION_BUS_ADDRESS`, `PULSE_SERVER`, `HOME`, and a `0o700` `--onevent` socket dir owned by `deck`. Must be verified live on Steam Machine (`scripts/steam-machine-test.ps1 -Build`).
4. **Blocking `run_command` / `wait_closed()` deadlock in OAuth server (`INT-10`):** Calling `await self._oauth_server.wait_closed()` inside an active connection handler deadlocks on Python 3.12+. Stop only via `asyncio.create_task(self._stop_oauth_server())` and only on a valid callback.
5. **Prefix-bypass on localhost/data URLs (`FE-CORE-17`, `APP-25`, `SH-03`):** `url.startsWith("http://127.0.0.1")` matches `http://127.0.0.1.evil.com`; `url.startsWith("data:")` matches `data:text/html` and `data:image/svg+xml`. Always parse with `new URL()` (`hostname === "127.0.0.1"`) and restrict `data:` to raster MIME regex `/^data:image\/(png|jpe?g|gif|webp|avif|bmp);base64,/i`.
6. **Python `isinstance(True, int) is True` (`CONT-08`):** Check `not isinstance(value, bool)` before `isinstance(value, (int, float))` and always enforce `math.isfinite(value)`.
7. **Silent contract drift on `install_voice_binary` (`D-01`):** Updating `ecosystem_mixin.py` without updating `py_modules/contracts/rpc.py:620`, `src/core/rpc/ecosystem.ts:59-63`, and `tests/contract/test_plugin_api.py:920` breaks CI contract tests and frontend RPC calls.
8. **Wave 1/2 ordering on shared files:** `py_modules/rpc/ecosystem_mixin.py` is touched by `47-01` (`RPC-07`) and `47-04` (`RPC-02`). Keeping `47-04` in Wave 2 prevents merge conflicts completely.

## Security Domain (ASVS Level 3)

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | Yes | OAuth CSRF fail-closed `_oauth_state` + PKCE verifier non-null + `secrets.compare_digest` + single-use QR session nonce (`D-04`, `INT-01`, `INT-11`) |
| V3 Session Management | Yes | Unified lock across token refresh, profile switch, and logout (`INT-03`); 5-min OAuth auto-shutdown (`D-04`) |
| V4 Access Control | Yes | `_root` → UID 1000 `deck` drop via `runuser` (`D-06`, `DOM-02`, `FEAT-04`, `FEAT-09`); canonical path allowlists (`D-07`, `RPC-06`, `DOM-03`, `INT-22`) |
| V5 Input Validation | Yes | Default-deny `settings_rpc` validator (`CONT-05`), `math.isfinite`/non-bool (`CONT-08`), SQLite identifier regex (`CORE-07`), Spotify ID quoting (`DOM-04`), `CSS.escape` (`FE-FEAT-02`), URL/MIME/QR allowlists (`FE-CORE-17`, `APP-03/22/25`, `SH-03/04/05`) |
| V6 Cryptography | Yes | Mandatory non-empty SHA-256 verification before `chmod 0o755` (`D-01`, `D-08`, `D-09`), `0o600` TLS key & log/backup permissions (`DOM-10`, `CORE-05`), TLS context `_API_SSL_CTX` (`INT-15`) |
| V10/V14 Supply Chain & Config | Yes | Full commit-SHA pinning for GitHub Actions & `librespot` (`D-08`), release-tag + SHA-256 in `install.sh` (`D-09`), remove `eval()`/`new Function()`/`Invoke-Expression` (`OPS-04`, `OPS-06`) |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Python backend | `pytest` (108 test files under `tests/`) |
| Frontend | `vitest` (67 test files under `src/**/*.test.ts*`) |
| Lint / Build | `pnpm lint` (ESLint 10), `pnpm build` (Rollup → `dist/index.js`) |
| Quick backend run | `py -m pytest tests/unit/test_security_hardening.py -x` |
| Full backend run | `py -m pytest` |
| Quick frontend run | `pnpm test -- src/shared/components/DeckifyImage.test.ts` |
| Full frontend run | `pnpm test` |

### Plan → Existing Test Map
| Plan | Existing Tests | Gaps / New Assertions |
|------|----------------|-----------------------|
| **47-01** | `tests/unit/test_storage_service.py`, `tests/unit/test_logging_redaction.py`, `tests/unit/test_settings_v2_migration.py`, `tests/unit/test_security_hardening.py` | Add targeted unit tests for `_allowed_cache_roots` excluding `settings_dir`, `PRAGMA` identifier rejection, default-deny 36-key settings validation, `bool`/`NaN`/`tv_soundbar`, and `add_local_music_folder` symlink rejection |
| **47-02** | `tests/unit/test_multi_account_oauth.py`, `tests/unit/test_images.py`, `tests/unit/test_vdf_parser.py`, `tests/unit/test_cdp_canvas.py` | Add tests for `None` `_oauth_state` fail-closed, XSS escaping, LAN `/auth` read-only + nonce, DNS/IP `is_global` check, backslash canvas bypass, `/usr/bin/systemctl` path, and `vdf_parser` `O_NOFOLLOW`/root containment |
| **47-03** | `tests/unit/test_offline_downloads.py`, `tests/unit/test_offline_outbox.py`, `tests/unit/test_audio_features.py`, `tests/unit/test_domain_playback_audio_coverage_38.py` | Add tests for `_kill_stale_librespot` PID `<=1` / cmdline guard, `librespot` `runuser` fail-closed drop, outbox unknown-type preservation + `pid` quoting, and `audio_features` redirect/24h-poisoning guards |
| **47-04** | `tests/unit/test_voice_search.py`, `tests/unit/test_voice_search_service.py`, `tests/unit/test_local_player.py`, `tests/unit/test_backup.py`, `tests/unit/test_cutscene_detector.py`, `tests/unit/test_equalizer.py`, `tests/unit/test_pocket_mode.py`, `tests/unit/test_ha_emitter.py`, `tests/unit/test_wol.py`, `tests/unit/test_safe_mode.py`, `tests/contract/test_plugin_api.py` | Update `test_plugin_api.py:920` for new `install_voice_binary` arity (`D-01`); add tests for `ha_emitter` LAN-allow/loopback-metadata-block (`D-05`), `local_player` `0o700` IPC dir & no `ytdl://` (`D-02`), `backup.py` `ha_webhook_url` redaction & redacted-key preservation |
| **47-05** | `src/core/pluginRuntime.test.tsx`, `src/shared/components/DeckifyImage.test.ts`, `src/shared/components/JamQrModal.test.tsx`, `src/shared/components/imagePipeline.test.ts`, `src/features/playback/QueueTab.test.tsx`, `src/app/tv/TvSplitView.test.tsx`, `src/app/overlay/DeckifyOverlay.test.tsx`, `src/app/overlay/SilentBanner.test.tsx` | Add regression tests for `http://127.0.0.1.evil.com`, `data:image/svg+xml`, `data:text/html`, CSS `url(...)` escaping, `CSS.escape` on `data-row-key`, and `<QRCodeSVG>` host/length validation |
| **47-06** | `tests/unit/test_github_env.py`, `tests/unit/test_github_skill.py` + shell/PS1 syntax checks (`bash -n deploy.sh install.sh scripts/steam-machine-test.sh`) | Add static checks asserting full 40-char SHAs in workflows, no `Invoke-Expression`, no `eval()`/`new Function()` in CDP harness |

### Sampling Rate
- **Per task commit:** Targeted `py -m pytest <file> -x` or `pnpm test -- <file>`
- **Per wave merge:** `py -m pytest`, `pnpm test`, `pnpm lint`, `pnpm build`
- **Phase gate:** Full suite green + live Steam Machine verification (`powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build`) for `D-06` (`librespot` UID 1000 drop) and `FEAT-06` (sysfs backlight)

### Wave 0 Gaps
None — existing test infrastructure (108 pytest files, 67 Vitest files) covers every domain. Only new targeted test cases inside existing test files are needed.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Exact pinned upstream SHA-256 checksums for `whisper.cpp` (`tiny`/`base`/`small` models + `whisper-cli` binary) and `librespot` (`v0.8.0` commit SHA + release tarball checksum) are not present in repo today and must be fetched/verified during execution of `47-04` and `47-06`. | D-01, D-08, `FEAT-08/18`, `OPS-03` | Hardcoded placeholder or wrong SHA breaks downloads; fail-closed rejection must remain active until real SHAs are verified. |
| A2 | GitHub Actions 40-char commit SHAs for `release.yml`, `deploy-pages.yml`, and `codacy.yml` must be resolved from upstream tags during `47-06`. | D-08, `OPS-03` | Pinning wrong SHA fails CI workflow execution. |

## Sources

### Primary (HIGH confidence)
- `Deckify Complete Audit Report.md` — all 57 Phase 47 finding IDs verified (57/57 located, lines 70–1628)
- `.planning/phases/47-security-root-hardening/47-CONTEXT.md` — D-01 through D-09 locked decisions
- `.planning/REQUIREMENTS.md:39-98` — exact 57 requirement IDs
- Directly read repo files: `py_modules/core/atomic_io.py`, `py_modules/core/process.py`, `py_modules/core/paths.py`, `py_modules/core/storage.py:605-635`, `py_modules/core/logging.py:95-134`, `py_modules/core/db.py:40-60`, `py_modules/core/migrations/v3.py:1-35`, `py_modules/rpc/ecosystem_mixin.py:160-180`, `src/core/rpc/ecosystem.ts:55-70`, `py_modules/features/voice/models.py:1-60,120-175`

## Metadata

**Confidence breakdown:**
- File/function/line mapping: HIGH — all 57 IDs found and core helpers read verbatim
- Wave decomposition & zero-conflict plan: HIGH — verified disjoint file sets per wave
- Upstream SHAs / checksums (D-01, D-08): MEDIUM — must be fetched/verified against live upstream releases during execution

**Research date:** 2026-12-15
**Valid until:** 2027-01-14 (stable internal codebase audit remediation)
