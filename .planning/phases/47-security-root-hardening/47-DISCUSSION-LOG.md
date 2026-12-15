# Phase 47: Security & `_root`-Hardening - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-15
**Phase:** 47-Security & `_root`-Hardening
**Areas discussed:** Voice & `local_player` hardening, LAN OAuth & Home Assistant SSRF-beleid, `_root`-scheiding & pad-allowlists, Supply-chain & upstream-referenties

---

## Voice & `local_player` hardening

| Option | Description | Selected |
|--------|-------------|----------|
| Verwijder vrije URL-parameter en pin naar officiële HTTPS-releases + SHA-256 | RCE-primitief volledig weg (`RPC-02`, `FEAT-08`) | ✓ |
| Behoud custom URL met GitHub Releases allowlist + SHA-256 | Breder aanvalsoppervlak | |
| Schakel automatische download helemaal uit | Alleen handmatige installatie | |

**User's choice:** Verwijder vrije URL-parameter en pin uitsluitend naar hardcoded officiële HTTPS-releases + verplichte SHA-256.

| Option | Description | Selected |
|--------|-------------|----------|
| Alleen gevalideerde lokale audiobestanden binnen toegestane muziekmappen; geen URL's/`ytdl://` en private `0o700` socket-dir | Veiligste optie voor `local_player.py` (`DOM-16`) | ✓ |
| Lokale bestanden + directe HTTPS-audiostreams | Geen `ytdl://`, eigen socket-dir | |
| Jij mag kiezen | Agent discretion | |

**User's choice:** Alleen gevalideerde lokale audiobestanden binnen toegestane muziekmappen; geen URL's/`ytdl://` en socket in private runtime-dir (`0o700`).

| Option | Description | Selected |
|--------|-------------|----------|
| Fail-closed: absolute binary-paden of geverifieerde eigen install-dir, als `deck` (UID 1000) met geschoonde env en `0o700` temp WAV-dir | Volledig hardened (`FEAT-09`, `FEAT-18`) | ✓ |
| Fallback naar PATH toestaan | Breder PATH-hijacking risico | |

**User's choice:** Fail-closed met absolute paden / eigen install-dir, UID 1000 `deck`, geschoonde env en `0o700` temp WAV-dir die direct wordt gewist.

---

## LAN OAuth & Home Assistant SSRF-beleid

| Option | Description | Selected |
|--------|-------------|----------|
| Read-only `/auth` + eenmalige session-nonce in QR-URL + auto-expiry (5 min); `spotify_client_id` alleen via Decky RPC | Behoudt mobiele QR-login veilig (`INT-01`, `INT-10`, `INT-11`) | ✓ |
| Bind OAuth-server alleen op `127.0.0.1` | Breekt mobiele QR-login via LAN | |
| Huidige LAN-flow met alleen strict state-check en auto-expiry | Minder sterk | |

**User's choice:** Read-only `/auth` + eenmalige session-nonce in QR-URL + auto-expiry (5 min); `spotify_client_id` nooit aanpassen via LAN HTTP (alleen via Decky RPC).

| Option | Description | Selected |
|--------|-------------|----------|
| Sta privé LAN-IP's toe voor HA; blokkeer altijd loopback, link-local/cloud-metadata, HTTP-redirects en `HTTP_PROXY`-env | Werkt out-of-the-box met HA (`FEAT-07`, `FEAT-16`) | ✓ |
| Blokkeer alle niet-publieke IP's + opt-in toggle | Extra stap voor HA-gebruikers | |
| Alleen HTTPS zonder IP-restricties | Breekt HTTP LAN HA | |

**User's choice:** Sta privé LAN-IP's (`192.168.x.x`, `10.x.x.x`, `172.16-31.x.x`, `.local`) toe; blokkeer altijd loopback, link-local/cloud-metadata (`169.254.x.x`), HTTP-redirects en `HTTP_PROXY`-env.

---

## `_root`-scheiding & pad-allowlists

| Option | Description | Selected |
|--------|-------------|----------|
| Altijd droppen naar `deck` (UID 1000) via `runuser` + geschoonde env en `0o700` `--onevent` socket-dir; fail-closed | Nooit `librespot` als `root` (`DOM-02`) | ✓ |
| Fallback naar `root` met waarschuwing | Hoger risico | |

**User's choice:** Altijd droppen naar `deck` (UID 1000) via `runuser` + geschoonde env en `0o700` `--onevent` socket-dir; fail-closed als drop mislukt.

| Option | Description | Selected |
|--------|-------------|----------|
| Alleen canonieke paden binnen `/home/deck` en `/run/media/deck` (SD-kaarten), geen symlinks naar systeemmappen | Ondersteunt SD-kaarten veilig (`DOM-03`, `RPC-06`) | ✓ |
| Alleen `/home/deck/Music` en `/home/deck/.local/share` | Blokkeert externe SD-kaarten | |
| Denylist van systeemmappen | Minder veilig dan allowlist | |

**User's choice:** Alleen canonieke paden (na `realpath`) binnen `/home/deck` en `/run/media/deck` (SD-kaarten), geen symlinks naar systeemmappen (`/etc`, `/usr`, `/var`, `/root`, `/proc`, `/sys`).

---

## Supply-chain & upstream-referenties

| Option | Description | Selected |
|--------|-------------|----------|
| Pin GitHub Actions op full commit-SHA, pin `librespot` + SHA-256, verwijder `deckify.advinn.co` CNAME | Volledige supply-chain pinning (`OPS-03`) | ✓ |
| Pin alleen `librespot` + verwijder CNAME | Actions blijven op major tags | |
| Behoud CNAME `deckify.advinn.co` | Blijft verwijzen naar upstream | |

**User's choice:** Pin alle GitHub Actions op volledige commit-SHA, pin `librespot` op commit/tag + verplichte SHA-256-checksum, en verwijder hardcoded upstream CNAME `deckify.advinn.co`.

| Option | Description | Selected |
|--------|-------------|----------|
| `install.sh` downloadt standaard nieuwste GitHub Release-tag + SHA-256; optionele `--ref` flag voor ontwikkelaars | Geen mutable `main` meer (`OPS-05`) | ✓ |
| Pin `install.sh` naar exacte huidige release-tag | Vereist bump bij elke release | |

**User's choice:** Laat `install.sh` standaard de nieuwste GitHub Release-tag + SHA-256 checksum downloaden; optionele `--ref` flag voor ontwikkelaars.

---

## Agent's Discretion

De overige 47 onambigue security-fixes uit `REQUIREMENTS.md` volgen direct de bewezen best-practice fixes uit het auditrapport zonder openstaande productkeuzes.

## Deferred Ideas

None — discussion stayed within phase scope.
