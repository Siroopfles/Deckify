# Phase 47: Security & `_root`-Hardening - Context

**Gathered:** 2026-12-15
**Status:** Ready for planning

<domain>
## Phase Boundary

Hardening van alle 57 security- en privilege-bevindingen uit `Deckify Complete Audit Report.md`:
- Backend `_root`/UID-1000-scheiding, veilige PID-kills, absolute binary-paden (`PATH`-hijacking), en symlink-bescherming (`DOM-01/02/03/10`, `FEAT-04/05/06/09/11`, `INT-21`)
- Voice binary installer & `local_player` RCE/SSRF-hardening (`RPC-02`, `FEAT-08/09/18`, `DOM-16`)
- OAuth CSRF/XSS/LAN-mutatie & SSRF/DNS-rebinding (`INT-01/02/03/10/11/14/15/16/17/18/22/24/29`, `DOM-11/13`, `FEAT-07/16`)
- Default-deny `settings_rpc`-validatie, SQLite identifier-injectie, log-redactie & `backup.py` hardening (`CORE-04/05/07/09`, `RPC-06/07`, `FEAT-01/02/10/19`, `CONT-05/08`)
- Frontend URL/MIME-allowlists, CSS-selector escaping & `<QRCodeSVG>`-validatie (`FE-CORE-17`, `APP-03/22/25`, `FE-FEAT-02`, `SH-03/04/05`)
- Scripts, PowerShell & GitHub Actions supply-chain pinning (`OPS-03/04/05/06`)

Nieuwe features, brede codegen-unificatie en de 131 `invokeOk`-migraties vallen buiten deze fase (worden in Phase 48/49 opgepakt).

</domain>

<decisions>
## Implementation Decisions

### Voice & `local_player` hardening (`RPC-02`, `FEAT-08`, `FEAT-09`, `FEAT-18`, `DOM-16`)
- **D-01:** `install_voice_binary(url, sha256)` verliest de vrije URL-parameter; downloads worden uitsluitend gepind naar hardcoded officiële HTTPS-releases met verplichte, niet-lege SHA-256-verificatie vóór `chmod 0o755` / atomische plaatsing. — **Reversibility:** costly — wijzigt de RPC-signatuur tussen backend en frontend callers/tests.
- **D-02:** `local_player.py` accepteert uitsluitend gevalideerde lokale audiobestanden binnen toegestane muziekmappen; geen willekeurige URL's of `ytdl://`, en de mpv IPC-socket staat in een private `0o700` runtime-directory in plaats van `/tmp/local_mpv.sock`.
- **D-03:** Voice `engine.py` en `recorder.py` werken fail-closed: alleen bekende absolute binary-paden of een geverifieerde eigen install-directory (geen `PATH`-fallback), draaien als `deck` (UID 1000) met geschoonde environment (`LD_LIBRARY_PATH` gestript), en schrijven tijdelijke WAV-opnames in een private `0o700` directory die direct na gebruik worden verwijderd.

### LAN OAuth & Home Assistant SSRF-beleid (`INT-01`, `INT-02`, `INT-03`, `INT-10`, `INT-11`, `FEAT-07`, `FEAT-16`)
- **D-04:** De OAuth callback-server houdt mobiele QR-login werkend maar maakt `/auth` read-only (`spotify_client_id` mag nooit via LAN HTTP worden gemuteerd, uitsluitend via Decky RPC), vereist een eenmalige session-nonce in de QR-URL, valideert `_oauth_state` altijd fail-closed (nooit bypass bij `None`), en stopt automatisch na 5 minuten inactiviteit. Foutieve `/callback`-requests mogen de server niet sluiten (LAN DoS).
- **D-05:** `ha_emitter.py` staat privé LAN-IP's (`192.168.0.0/16`, `10.0.0.0/8`, `172.16.0.0/12`, `.local`) toe zodat Home Assistant op het thuisnetwerk blijft werken. Loopback (`127.0.0.0/8`, `::1`), link-local / cloud-metadata (`169.254.0.0/16`), HTTP-redirects en `HTTP_PROXY`/`HTTPS_PROXY` environment-overrides worden altijd geblokkeerd.

### `_root`-scheiding & pad-allowlists (`DOM-02`, `DOM-03`, `RPC-06`, `FEAT-06`)
- **D-06:** `librespot` dropt altijd naar `deck` (UID 1000) via `runuser` met geschoonde environment en een `0o700` `--onevent` socket-directory; fail-closed als privilege-drop mislukt (nooit als `root` opstarten). — **Reversibility:** costly — beïnvloedt audio/D-Bus/environment op SteamOS als `runuser` of permissies afwijken; vereist live Steam Machine verificatie.
- **D-07:** `offline_storage_path` en `add_local_music_folder` accepteren uitsluitend canonieke paden (na `os.path.realpath`) binnen `/home/deck` en `/run/media/deck` (externe SD-kaarten). Symlinks die naar systeemmappen (`/etc`, `/usr`, `/var`, `/root`, `/proc`, `/sys`, e.d.) wijzen worden geweigerd.

### Supply-chain & upstream-referenties (`OPS-03`, `OPS-04`, `OPS-05`, `OPS-06`)
- **D-08:** Alle GitHub Actions worden gepind op volledige commit-SHA's; `librespot` wordt gepind op een vaste tag/commit + verplichte SHA-256-checksum; de hardcoded upstream CNAME `deckify.advinn.co` wordt verwijderd. — **Reversibility:** costly — toekomstige Action- en `librespot`-upgrades vereisen expliciete SHA-updates.
- **D-09:** `install.sh` downloadt standaard de nieuwste GitHub Release-tag met verplichte SHA-256-verificatie (geen mutable `main`-branch meer). Ontwikkelaars kunnen een expliciete `--ref`-flag meegeven.

### Agent's Discretion
- **Overige onambigue security-fixes (47 items):** `CORE-04/05/07/09`, `RPC-07`, `INT-02/03/14/15/16/17/18/21/22/24/29`, `DOM-01/04/10/11/13`, `FEAT-01/02/04/05/06/10/11/13/19`, `CONT-05/08`, `FE-CORE-17`, `APP-03/22/25`, `FE-FEAT-02`, `SH-03/04/05`, `OPS-04/06` volgen direct de bewezen best-practice fixes uit het auditrapport zonder openstaande productkeuzes (o.a. exacte Spotify CDN hostnames + raster-MIME allowlists, `CSS.escape()` op `data-row-key`, behoud van redacted keys bij backup-restore `replace`, en verwijderen van `eval()`/`new Function()`/`Invoke-Expression`).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Audit & Requirements
- `Deckify Complete Audit Report.md` — Bronrapport met alle 272 bevindingen (Phase 47 dekt 57 items)
- `.planning/REQUIREMENTS.md` — Phase 47 sectie (regels 39–98) met exacte ID's en omschrijvingen
- `.planning/ROADMAP.md` — Milestone `v0.9.0-beta.2` en Phase 46–51 indeling

### Backend Security & `_root` Hardening
- `py_modules/features/voice/` — `models.py`, `engine.py`, `recorder.py` (`RPC-02`, `FEAT-08/09/18`)
- `py_modules/integrations/spotify/oauth_server.py` — OAuth callback-server, CSRF-state, HTML-escaping, LAN-hardening (`INT-01/02/03/10/11/29`)
- `py_modules/features/ha_emitter.py` — Home Assistant webhook/MQTT SSRF-bescherming (`FEAT-07/16`)
- `py_modules/features/backup.py` — Symlink-bescherming, secret-redactie & atomische restore (`FEAT-01/02/10/19`)
- `py_modules/core/settings_rpc.py` — Default-deny validatie voor 36 ontbrekende setting-keys & error-redactie (`CORE-09`, `CONT-05/08`)

### Scripts, CI & Supply-Chain
- `.github/workflows/` — GitHub Actions commit-SHA pinning & `release.yml` security gates (`OPS-03`)
- `deploy.sh` — SSH/SCP option & remote command injection fixes (`OPS-04`)
- `install.sh` — Release-tag + SHA-256 verificatie i.p.v. mutable `main` (`OPS-05`)
- `scripts/steam-cdp-verify.mjs` — Host-side `eval()` & CEF `new Function()` verwijdering (`OPS-06`)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/core/common.py` (en `_build_deck_command` / `runuser` helpers): hergebruiken voor UID 1000 `deck`-executie met `LD_LIBRARY_PATH`-stripping
- `py_modules/core/storage.py`: SQLite WAL & veilige query-patronen
- Bestaande `steam-machine-test` workflow (`.agents/skills/steam-machine-test/SKILL.md`): verplicht voor live verificatie van `librespot` UID 1000 drop, PipeWire en CEF CDP

### Established Patterns
- Pure-stdlib Python backend (geen nieuwe externe Python dependencies)
- Steam CEF CSP Base64 image proxy (geen directe `https://i.scdn.co/` `<img>`-URL's, geen `data:image/svg+xml`)
- Structured error envelopes (`{ "success": False, "error": "..." }` of `{ "ok": False, ... }`) zonder ruwe `str(e)` naar RPC-callers

### Integration Points
- `py_modules/integrations/spotify/oauth_server.py` <-> `src/core/rpc/settings.ts` (client ID uitsluitend via Decky RPC)
- `py_modules/features/voice/` <-> frontend voice install/search UI
- `py_modules/features/backup.py` <-> `settings_rpc` redactie

</code_context>

<specifics>
## Specific Ideas

- Behoud volledige werking van Home Assistant op LAN (`192.168.x.x`/`10.x.x.x`/`172.16-31.x.x`/`.local`) en SD-kaarten onder `/run/media/deck` terwijl systeemmappen, loopback en cloud-metadata hard worden geblokkeerd.
- Alle wijzigingen die `_root`-scheiding of `librespot` raken moeten live op de Steam Machine geverifieerd worden.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 47-Security & `_root`-Hardening*
*Context gathered: 2026-12-15*
