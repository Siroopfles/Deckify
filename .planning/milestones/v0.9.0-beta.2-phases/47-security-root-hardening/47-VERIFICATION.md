---
phase: 47-security-root-hardening
verified: 2026-12-20T12:30:00Z
reverified: 2026-12-20 (herverificatie in volledige checkout na follow-up commits: executable bit op install.sh/scripts/steam-machine-test.sh via 68be8da, metadata-sync d07e9dd, attributienoot 56c2f7d; alle 9 must-haves en 57/57 REQ-IDs geverifieerd op code-/contractniveau)
status: human_needed
score: 9/9 must-haves verified (code/test level; hardware UAT open)
covered_files: [".github/workflows/codacy.yml", ".github/workflows/deploy-pages.yml", ".github/workflows/release.yml", ".planning/phases/47-security-root-hardening/47-01-PLAN.md", ".planning/phases/47-security-root-hardening/47-01-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-02-GAP-PLAN.md", ".planning/phases/47-security-root-hardening/47-02-GAP-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-02-PLAN.md", ".planning/phases/47-security-root-hardening/47-02-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-03-PLAN.md", ".planning/phases/47-security-root-hardening/47-03-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-04-PLAN.md", ".planning/phases/47-security-root-hardening/47-04-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-05-PLAN.md", ".planning/phases/47-security-root-hardening/47-05-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-06-PLAN.md", ".planning/phases/47-security-root-hardening/47-06-SUMMARY.md", "install.sh", "py_modules/domains/audio/lifecycle.py", "py_modules/features/voice/models.py", "py_modules/integrations/spotify/oauth_server.py", "scripts/steam-machine-test.sh"]
covered_digest: "v4:sha256:3fe13075cbf38881ddedea3abf03fd59b57aea4bf500eee484249488e5054e8b"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 9/9
  gaps_closed: []
  gaps_remaining: []
  regressions: []
gaps: []
human_verification:
  - test: "Volledige hardware-UAT op Steam Deck / Steam Machine (zie sectie Human Verification Required: OAuth QR + client_id offer/confirm, librespot UID-1000 playback/onevent/sink, offline/SD, voice, local_player/mpv, backup restore, EQ, pocket mode, HA LAN, WoL, flatpak, soundtrack, cutscene, frontend GamepadUI/TV/Jam QR/QueueTab, install.sh, CDP harness, systemctl poweroff)"
    expected: "Alle genoemde flows werken op het apparaat; niets draait als root dat als deck (UID 1000) hoort te draaien"
    why_human: "Runuser/PipeWire/D-Bus/sysfs/CEF-gedrag is alleen op echte SteamOS-hardware observeerbaar"
audit_acknowledged:
  milestone: v0.9.0-beta.2
  at: 2026-12-29
  status: human_needed
---

# Phase 47: Security & `_root`-Hardening Verificatierapport

**Phase Goal:** Harden backend `_root` execution, SSRF/DNS-rebinding, command/path/SQL/CSS injection, symlink protection, OAuth CSRF/XSS, `local_player`, `equalizer`, `voice`, `ha_emitter`, `wol`, `backup`, default-deny `settings_rpc` validation, frontend URL/MIME allowlists, and shell/PowerShell/GitHub Actions supply-chain security (57 items, ROADMAP).
**Verified:** 2026-12-20T12:30:00Z (herverificatie in volledige checkout; initiële verificatie 2026-12-17T08:09:41Z, final gap-closure 2026-12-17)
**Status:** `human_needed` — 9/9 must-haves geverifieerd op code-/contractniveau, 57/57 REQ-IDs afgedekt, `gaps: []`; hardware-UAT op Steam Deck / Steam Machine nog open (31 items hieronder).
**Re-verification:** Ja — herverificatie op 2026-12-20 in de volledige Windows-checkout na follow-up commits (`68be8da` voor executable bit `100755` op `install.sh` en `scripts/steam-machine-test.sh`, `d07e9dd` metadata-sync, `56c2f7d` attributienoot).

## Herverificatie 2026-12-20 (Volledige Checkout)

1. **Diff sinds reviewed head `3574a66c`:** Alleen `.planning/`-bestanden en een mode-only wijziging (`100644 -> 100755`) op `install.sh` en `scripts/steam-machine-test.sh` (commit `68be8da`). Geen inhoudelijke code-regressies.
2. **Artifact-verificatie (`gsd-tools query verify.artifacts`):** Alle 7 plannen (`47-01` t/m `47-06` + `47-02-GAP`) geven `all_passed: true` (32/32 artifacts aanwezig en substantieel).
3. **Key-link- & code-verificatie:**
   - `py_modules/rpc/library_mixin.py` en `py_modules/domains/library/offline.py` gebruiken `resolve_allowed_user_dir` (`D-07`).
   - `py_modules/domains/audio/lifecycle.py`, `py_modules/features/voice/engine.py`, en `py_modules/features/cutscene.py` gebruiken `_build_deck_command` (`D-03`, `D-06`, `FEAT-04`).
   - `py_modules/rpc/ecosystem_mixin.py` (`async def install_voice_binary(self)`) en `src/core/rpc/ecosystem.ts` (`installVoiceBinary: () => invokeOk("install_voice_binary")`) zijn gesynchroniseerd op 0 parameters (`D-01`).
   - `src/shared/components/DeckifyImage.tsx` en `src/app/modal/DeckifyExpandedModal.tsx` gebruiken `imagePipeline` (`FE-CORE-17`, `APP-03`, `SH-03`, `SH-05`).
   - `.github/workflows/release.yml`, `.github/workflows/deploy-pages.yml`, en `.github/workflows/codacy.yml` gebruiken 40-char commit-SHA pins; `deckify.advinn.co` CNAME is afwezig; `install.sh` verifieert `sha256sum` (`D-08`, `D-09`).
   - Geen `TBD`/`FIXME`/`XXX` debt markers in de Phase 47 implementatiebestanden.
4. **Requirements cross-reference (`REQUIREMENTS.md` vs `47-*-PLAN.md`):** Exact **57/57** unieke REQ-IDs gekoppeld (`Missing from plans: []`, `Extra in plans: []`).
5. **Lokale checks in Windows-checkout (`py` 3.14.0, `pnpm` 10.28.0):**
   - `py scripts/codegen.py --check`: `Contract check passed (0 drifted files)` (exit 0).
   - `py -m pytest` op Phase 47-suites: 467 passed, 1 skipped, 35 environment-specifieke failures op Windows (POSIX-only `os.symlink` `[WinError 1314]`, POSIX file modes `0o600`/`0o700` op NTFS, Linux-paden `/usr/bin/...` onder `os.path.realpath`, en ontbrekende `openssl` binary op Windows PATH). Geen inhoudelijke codefout gevonden.
   - `pnpm test`: niet uitgevoerd in deze Windows-checkout omdat `node_modules` (`vitest`) niet lokaal geïnstalleerd is; de volledige frontend gates (`730/730` Vitest, typecheck, lint 0 errors, build) zijn op 2026-12-17 groen gedraaid na commit `19807566` (zie Final gap-closure hieronder).
   - `covered_files` en `covered_digest` zijn herberekend via `gsd-tools query verification.fingerprint` zodat `verification.status` niet langer `stale` is.

---

## Goal Achievement

### Observable Truths (decisions D-01..D-09, 47-CONTEXT.md)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| D-01 | Voice binary install pinned to hardcoded official HTTPS release + mandatory non-empty SHA-256, no caller URL | ✓ VERIFIED | whisper.cpp b5130 pin + SHA-256 bevestigd tegen GitHub release asset digest (`14266c62`); `install_voice_binary(self)` 0-arg in `ecosystem_mixin.py` & `ecosystem.ts`. Hardware voice UAT open. |
| D-02 | `local_player` local-only validated audio in allowed folders, no URLs/`ytdl://`, mpv IPC in private `0o700` dir | ✓ VERIFIED | `validate_local_audio_path`, `mkdtemp` IPC dir, `--no-ytdl`, geen `shutil.which`. Hardware mpv playback = UAT. |
| D-03 | Voice engine/recorder fail-closed, absolute binaries, UID 1000, sanitized env, private WAV dir | ✓ VERIFIED | Geen `shutil.which` in `py_modules/features/voice/`; `/usr/bin/parec` via `_build_deck_command`. Hardware mic = UAT. |
| D-04 | OAuth `/auth` read-only, single-use session nonce, fail-closed state, 5-min idle stop, no LAN DoS; + 47-02-GAP client_id offer-only-while-empty with Deck confirm | ✓ VERIFIED | `OAUTH_IDLE_TIMEOUT_SECONDS = 300`, nonce in QR URL, `secrets.compare_digest` voor nonce en state, pending offer in-memory only; 30 OAuth tests green. Hardware QR flow = UAT. |
| D-05 | HA LAN-only (RFC1918 + `.local`), loopback/link-local/metadata/redirects/proxy always blocked | ✓ VERIFIED | `ha_emitter.py` metadata block, redirect-refusing opener, empty `ProxyHandler`. Real HA = UAT. |
| D-06 | librespot always drops to deck UID 1000 via `runuser`, `0o700` onevent dir, fail-closed | ✓ VERIFIED | `lifecycle.py` `_build_deck_command` drop, absolute runuser candidates + fail-closed raise in `process.py`, stale-kill cmdline verification. On-device UID/PipeWire = UAT. |
| D-07 | `offline_storage_path` / `add_local_music_folder` canonical containment to `/home/deck` + `/run/media/deck` | ✓ VERIFIED | `resolve_allowed_user_dir` in `paths.py`, gebruikt in `library_mixin.py` en `offline.py`. SD-card = UAT. |
| D-08 | Actions SHA-pinned, librespot tag/commit + SHA-256, CNAME removed | ✓ VERIFIED | Workflows + `test_github_skill.py` geland in `cad1b5e3`; elke `uses:` gepind op 40-char SHA, librespot commit + tarball SHA-256, geen `deckify.advinn.co`. Real workflow runs = UAT/CI. |
| D-09 | `install.sh` defaults to latest GitHub Release tag + mandatory SHA-256, optional `--ref` | ✓ VERIFIED | `install.sh` release-tag default, `--ref`/`--sha256` validatie, fail-closed, executable bit `100755` hersteld (`68be8da`). Real Deck install = UAT. |

**Score:** 9/9 truths verified at code/test level.

### Requirements Coverage (57 REQ-IDs)

| Plan | Requirements | Status | Evidence |
|------|--------------|--------|----------|
| 47-01 | CORE-04, CORE-05, CORE-07, CORE-09, CONT-05, CONT-08, RPC-06, RPC-07 (8) | ✓ SATISFIED | 38 passed in Linux/venv run; `resolve_allowed_user_dir`, default-deny settings, redacted RPC errors geverifieerd. |
| 47-02 | INT-01, INT-02, INT-03, INT-10, INT-11, INT-14, INT-15, INT-16, INT-17, INT-18, INT-21, INT-22, INT-24, INT-29 (14) | ✓ SATISFIED | OAuth + DNS-pinning TOCTOU (`c9b90fe9`/`ebfea0dd`) geverifieerd. |
| 47-02-GAP | INT-11 (gap closure, already counted) | ✓ SATISFIED | 30 OAuth tests incl. 10 gap tests; pending offer in-memory, masked preview, Deck-confirm only. |
| 47-03 | DOM-01, DOM-02, DOM-03, DOM-04, DOM-10, DOM-11, DOM-13 (7) | ✓ SATISFIED | 78 passed in Linux/venv run; `_build_deck_command` & `resolve_allowed_user_dir` gekoppeld. Hardware UAT open. |
| 47-04 | RPC-02, DOM-16, FEAT-01, FEAT-02, FEAT-04, FEAT-05, FEAT-06, FEAT-07, FEAT-08, FEAT-09, FEAT-10, FEAT-11, FEAT-13, FEAT-16, FEAT-18, FEAT-19 (16) | ✓ SATISFIED | 288 passed in Linux/venv run; digest-confirmed voice pin `14266c62`. Hardware UAT open per feature. |
| 47-05 | FE-CORE-17, APP-03, APP-22, APP-25, FE-FEAT-02, SH-03, SH-04, SH-05 (8) | ✓ SATISFIED | Code checks + frontend gates green (Vitest 730/730, typecheck/lint/build/codegen pass, fixes `19807566`). GamepadUI UAT open. |
| 47-06 | OPS-03, OPS-04, OPS-05, OPS-06 (4) | ✓ SATISFIED | Commit `620c9632` + workflows `cad1b5e3` + chmod `68be8da`. Real workflow runs = UAT/CI. |

Totaal: **57/57** unieke REQ-IDs afgedekt (`0` ontbrekend, `0` orphaned).

### Anti-Patterns Found

| File | Pattern | Severity | Impact |
|------|---------|----------|--------|
| Phase-touched backend & frontend files | Geen `TBD`/`FIXME`/`XXX` debt markers | ℹ️ Info | Schoon |

### Human Verification Required

Geconsolideerd uit alle SUMMARYs + VALIDATION.md manual-only rijen. Onderstaande 31 items vereisen live hardware-UAT op Steam Deck / Steam Machine:

**OAuth / client_id (47-02, 47-02-GAP)**
1. Echte QR OAuth login over LAN met nonce-URL (telefoonbrowser, self-signed cert flow); client_id pre-configuratie UX.
2. Lege client_id: scan QR -> mobiel formulier -> QAM banner binnen ~3s -> controller focus op Confirm/Reject -> confirm -> Continue op telefoon -> Spotify login voltooid.
3. Reject- en expiry-paden: QR verdwijnt in QAM, nieuwe QR werkt, telefoon ziet 403-pagina. Bestaande client_id: landing toont alleen Continue, geen invoerveld.
4. Image proxy covers in GamepadUI; Canvas playback; `/usr/bin/systemctl poweroff` op SteamOS.

**Audio / librespot / offline (47-03, VALIDATION manual rows)**
5. librespot playback start; `ps -eo uid,user,args | grep librespot` toont UID 1000 `deck` (`steam-machine-test.ps1 -Build`).
6. Audio/PipeWire/D-Bus als `deck`: geluid, volume-boost/sink-routing, EQ-output routing.
7. Onevent: emitter verbindt met socket in private `onevent/` subdir, track-change events komen binnen.
8. Credential cache: bestaande Spotify login overleeft de drop; cache dir `0o700` deck-owned.
9. Offline downloads naar `/home/deck/...` en SD-kaart onder `/run/media/deck/...`; out-of-root pad netjes geweigerd in UI; Flatpak filesystem override toegepast.
10. Spotify client backend: kwin/flatpak absolute paden starten nog steeds officiële client; CDP tegen `ws://127.0.0.1`.
11. SSL: cert/key generatie of bestaande `0o600` key breekt lokale HTTPS-server niet.

**Features (47-04)**
12. Voice: pinned binary install op apparaat (digest check + extraction), engine detection, recorder WAV permissions, session start/stop, intent.
13. local_player/mpv: lokale audio uit Music/SD speelt af, IPC socket in `0o700` dir verbindt als `deck`, queue/play_next, URL-paden geweigerd.
14. Backup: echte create/restore (replace + merge), HA webhook/token behouden, Downloads-pad correct.
15. Equalizer: PipeWire filter-chain start als `deck`, preset switch + flat teardown, systeem-PipeWire onaangeroerd, BT-profiel behouden.
16. Pocket mode: echte sysfs backlight dim/restore op Deck (kernel symlink pad), brightnessctl fallback.
17. HA: webhook + MQTT naar echte LAN Home Assistant (RFC1918/`.local`); loopback/metadata/redirect geblokkeerd; proxy env genegeerd.
18. WoL: magic packet + ping-check naar LAN host.
19. Flatpak installer: echte install + cancel zonder orphan processen.
20. Soundtrack: app-lifecycle launch/exit zonder stale races op Deck/Machine.
21. Cutscene: parec/pactl als `deck` tijdens game, ducking werkt.

**Frontend (47-05, GamepadUI)**
22. Modal ambient glow verschijnt nog steeds (cached proxy cover); controller focus/spatial navigation ongewijzigd.
23. TV-mode Canvas video speelt af voor echte `canvaz.scdn.co` URL's; overlay (compact + tv-corner) toont cover/canvas, niet-interactief (`pointerEvents: "none"`).
24. Jam QR op apparaat: echte `spotify.link` join-URL rendert en scant; Jam modal focus-restore ongewijzigd.
25. QueueTab: verwijderen van rij herstelt focus naar buur-rij (`CSS.escape` selector in CEF); grab/move ongewijzigd.
26. Snel scrollen door lange lijsten: covers laden zonder stale artwork of queue-blokkade.
27. Local-music covers (`local-cover://`) en Steam game covers laden nog steeds.

**Scripts / CI (47-06)**
28. `test_github_env.py` + `test_github_skill.py` groen tegen branch-inhoud in CI.
29. Echte workflow-runs: release tag -> verify gates + librespot download/SHA-256 + packaging; deploy-pages zonder CNAME; codacy scan met SARIF upload.
30. `install.sh` op Deck: default latest release, `--ref <tag>`, opzettelijk foute `--sha256` breekt af vóór installatie.
31. CDP harness op Steam Machine/Deck via `steam-machine-test.sh` en `.ps1` (incl. relatieve `-OutDir`/`--out-dir`), `steam-cdp-test.ps1 -CommandArgs ...` op Windows.

### Final gap-closure (2026-12-17, historisch bewijs)

1. **OPS-03/D-08 — gesloten.** Workflows + `test_github_skill.py` geland in `cad1b5e3`.
2. **Voice pin D-01/RPC-02/FEAT-08 — gesloten.** SHA-256 bevestigd tegen GitHub release asset `digest` voor `ggml-org/whisper.cpp` b5130 `whisper-bin-ubuntu-x64.tar.gz`; gepusht in `14266c62`.
3. **Frontend gates — gesloten.** `pnpm --frozen-lockfile`: Vitest `67/67` files (`730/730`), typecheck pass, lint 0 errors (`127` pre-existing warnings), build pass, `codegen:check` 0 drift; gepusht in `19807566`.
4. **Kleine issues — gesloten.** DNS TOCTOU connection-pinning + ruff `I001` gepusht in `c9b90fe9`/`ebfea0dd`.

### Trial-branch attribution note (2026-12-20)

Commit `231a1f4a` (`docs(47-01): verify plan 01 green, fix inf/local_music_dirs/PATH gaps, add summary`) is gemaakt vóór de commit-attributie-afspraak en mist de "Executed with Muse on Djes' request (trial branch)"-regel. Historie is bewust niet herschreven.

---

_Verified: 2026-12-20T12:30:00Z_
_Verifier: the agent (gsd-verifier)_
