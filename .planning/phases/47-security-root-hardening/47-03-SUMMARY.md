---
phase: 47-security-root-hardening
plan: "03"
subsystem: audio-library-domains
tags: [security, root-hardening, librespot, uid-1000, offline, outbox, audio-features]
requirements-completed: [DOM-01, DOM-02, DOM-03, DOM-04, DOM-10, DOM-11, DOM-13]
key-files:
  created:
    - .planning/phases/47-security-root-hardening/47-03-SUMMARY.md
  modified:
    - py_modules/domains/audio/lifecycle.py
    - py_modules/domains/audio/engine.py
    - py_modules/domains/audio/device.py
    - py_modules/domains/library/offline.py
    - py_modules/domains/library/audio_features.py
    - py_modules/core/config.py
    - py_modules/core/storage.py
    - tests/unit/test_domain_playback_audio_coverage_38.py
    - tests/unit/test_offline_downloads.py
    - tests/unit/test_offline_outbox.py
    - tests/unit/test_audio_features.py
status: complete
actuals:
  tasks: 2
  commits: 2
plan_head_before: e2fbdfc8b0ade7c502dd265d67b9c721a85adb69
plan_head_after: ef0c337e665cade58adeef9ae332f721b8402c47
executed_on_branch: muse/phase-47-verify-47-01
executed_at: 2026-12-17
---

# Phase 47 Plan 03: Audio/librespot UID-1000 drop, offline storage/outbox, audio_features — Summary

Audio- en library-domeinen zijn gehard: stale-librespot cleanup signaleert
alleen een geverifieerde PID > 1, librespot start uitsluitend als `deck`
(UID 1000) via `runuser` en faalt gesloten als de privilege-drop niet lukt
(D-06), `offline_storage_path` is canoniek beperkt tot `/home/deck` en
`/run/media/deck` (D-07), outbox-replay bewaart onbekende mutaties en
valideert/quote Spotify-IDs, en `audio_features` blokkeert redirects,
begrenst de totale tijd op 10s en vergiftigt de 24h negative cache niet
bij transiente fouten. Beide taken zijn atomair gecommit op de Muse
trial-branch; hardware-UAT op Deck/Machine staat nog open (zie onder).

## Tasks

1. **Audio domain: safe PID kills, fail-closed UID-1000 librespot drop
   (D-06), absolute binary paths, narrow sink/CDP matching** — commit
   `9e7383f6`:
   - DOM-01: `_kill_stale_librespot` weigert PID ≤ 1/negatief/bool en
     verifieert `/proc/<pid>/cmdline` (directe `librespot`-binary of de
     `runuser`/`env`-wrapper met de binary als exact argv-element) vóór
     SIGTERM; alleen de geverifieerde PID wordt gesignaleerd, nooit
     `killpg` — PID-hergebruik kan geen vreemd proces raken.
     `_write_pid` guardt pid > 1 en schrijft `0o600` met `O_NOFOLLOW`.
   - DOM-02/D-06: librespot start strikt via `_build_deck_command`
     (`runuser` naar deck UID 1000, geschoonde env, `LD_LIBRARY_PATH`
     gestript, `shell=False` argv); privilege-drop-fout = fail-closed
     met error-emit, nooit als root starten; `LIBRESPOT_BIN` moet
     absoluut zijn.
   - D-06: `--onevent` socket + emitter verhuizen naar een private
     `onevent/`-subdir (`0o700`, chown deck als root, symlink-weigerend),
     socketbestand zelf deck-owned `0o600` zodat de deck-emitter kan
     verbinden zonder de runtime-dir (SSL-key/PID-files) te delen;
     librespot system-cache eveneens `0o700` deck-owned, bestaande
     entries ge-chownd zonder symlinks te volgen zodat credentials de
     UID-drop overleven.
   - DOM-10: absolute `/usr/bin/pactl|flatpak|kwin_wayland|openssl|
     systemctl|busctl` in het hele audio-domein; SSL-key altijd `0o600`
     (bestaand én nieuw), gesymlinkte cert/key geweigerd, openssl met
     `shell=False` + timeout.
   - DOM-11: sink-PID-match alleen op exact `application.process.id`
     met geverifieerde PIDs > 1; identity-match alleen op exacte
     `application.name`/`node.name`/binary-basename allowlist-waarden
     (media-title substring-spoofing matcht niet meer);
     `steamwebhelper`/Chromium altijd eerst uitgesloten;
     `_parse_pactl_sink_inputs` gebruikt dezelfde exacte matching.
   - DOM-11: `_cdp_call` valideert het raw WebSocket-doel strikt:
     `ws://`, hostname exact `127.0.0.1` of `localhost`, geen
     credentials/fragment/control-chars, geldige poort;
     `_cdp_get_page_target` valideert zijn poort.
   - Tests: 8 nieuwe tests; coverage-bestand 36 passed.

2. **Library: offline storage path (D-07), outbox replay, audio_features
   SSRF/cache** — commit `ef0c337e`:
   - DOM-03/D-07: `validate_offline_storage_path` eist canoniek
     (realpath) binnen `/home/deck` of `/run/media/deck` via
     `resolve_allowed_user_dir(must_exist=False)`; `/etc`, `/root`,
     `/usr`, `/var`, `/tmp` en symlink-escapes geweigerd; her-validatie
     na `makedirs` (geracete symlink-swap), write-probe
     `O_EXCL|O_NOFOLLOW 0o600`. `allowed_roots` is test-only.
     `set_offline_storage_path` guardt vóór configureren/persisteren;
     `_get_offline_storage_path` gebruikt nooit een opgeslagen pad
     buiten de roots (valt terug op default cache-dir met warning).
   - DOM-04: onbekende mutatie-types worden bewaard als
     failed/dead-letter met uitleg in `last_error`, nooit stil
     verwijderd (en forceren geen token-fetch meer); playlist/track-IDs
     gevalideerd met `_SPOTIFY_ID_RE ^[A-Za-z0-9]{1,64}$` en
     percent-encoded via `quote(safe="")`, track-URIs strikt
     gevalideerd; ongeldige payloads bewaard als failed, nooit
     geïnterpoleerd (`../me/player` geweigerd).
   - DOM-04: storage-compaction ruimt groepen met onbekende/toekomstige
     mutatie-types nooit op.
   - DOM-13: ReccoBeats via redirect-blokkerende opener (elke 3xx
     geweigerd, incl. https-downgrade en metadata/loopback-doelen) met
     gepinde SSL-context en 1MB response-cap; één monotone 10s
     totaal-deadline begrenst Spotify+ReccoBeats chunks (per-chunk
     timeout = resterend budget, max 5s); transiente fouten
     (429/5xx/timeout/netwerk/redirect/oversized, rate-limit)
     onderdrukken 24h negative-cache writes, permanente 404/410 en
     voltooide not-found cachen nog wel negatief.
   - Tests: offline_downloads +3, outbox +2, audio_features +4;
     bestaande mocks bijgewerkt voor D-07 test-roots en de
     redirect-blokkerende opener; trio 42 passed (24+9+9).

## Verification

- `test_domain_playback_audio_coverage_38.py`: **36 passed** (47-03-01).
- `test_offline_downloads.py` (24) + `test_offline_outbox.py` (9) +
  `test_audio_features.py` (9): **42 passed** (47-03-02).
- Plan-verification samen: **78 passed**.
- Regressie 47-01 (storage/logging/settings/security): **38 passed**.
- Regressie 47-02: `test_multi_account_oauth.py` **30 passed**;
  images/vdf/cdp_canvas **42 passed + 58 subtests**.
- `py_compile` op alle gewijzigde Python: OK. `ruff`: geen nieuwe
  bevindingen (5 pre-existing: engine I001/F811, lifecycle F401 sys,
  storage I001, config SIM108 — geverifieerd tegen de pre-plan tree).
- Bekend rood, geen regressie van dit plan: `test_github_env.py` blijft
  rood op de branch tot de 47-06 task-1 workflow-bestanden kunnen landen
  (GitHub App mist `workflows`-permissie); die bestanden zijn in dit plan
  niet aangeraakt en nooit in een snapshot-manifest opgenomen.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Onevent-paden naar private subdir + cache-ownership**
- **Found during:** Task 1
- **Issue:** Socket/emitter lagen in de gedeelde runtime-dir; de socket
  werd root-owned `0o600` gebonden, dus de deck-emitter kon na de
  UID-1000-drop niet verbinden, en UID-1000 librespot kon zijn
  root-aangemaakte credential-cache niet lezen (gedwongen re-login).
- **Fix:** `config.py` `ONEVENT_DIR` private subdir (`0o700` deck),
  socket deck-owned `0o600`, cache-dir `0o700` deck met ownership-
  handover van bestaande entries (geen symlink-volging).
- **Files modified:** `py_modules/core/config.py`,
  `py_modules/domains/audio/lifecycle.py`
- **Commit:** `9e7383f6`

**2. [Rule 2 - Missing critical functionality] Compaction bewaart onbekende mutaties**
- **Found during:** Task 2
- **Issue:** `storage._compact_outbox_unlocked` verwijderde in de
  else-tak alle behalve de laatste rij per `resource_key`; een onbekende
  mutatie met gedeelde key kon zo vóór replay worden weggecompacteerd.
- **Fix:** groepen met een type buiten `ALLOWED_OUTBOX_MUTATION_TYPES`
  worden nooit gecompacteerd.
- **Files modified:** `py_modules/core/storage.py`
- **Commit:** `ef0c337e`

**3. [Rule 1 - Bug] Flatpak-assertie + te lange testregels**
- `test_offline_downloads.py` assertte `"flatpak"` als argv-element;
  bijgewerkt naar `/usr/bin/flatpak` in task 1. Drie E501-regels in de
  task-1-tests ingekort in task 2.

Geen Rule 3/4-deviations; geen package-installs; geen nieuwe dependencies
(pure-stdlib); geen continue polling toegevoegd.

## Known Issues / Hardware-UAT (verplicht, nog open)

Muse kan niet op echte Steam Deck/Machine hardware testen. Vóór merge
naar de GSD-branch moet Djes live verifiëren:

1. **UID-1000 runuser-route:** librespot playback start, en
   `ps -eo uid,user,args | grep librespot` toont UID 1000 `deck`
   (plan-note: `steam-machine-test.ps1 -Build`).
2. **Audio/PipeWire/D-Bus als deck:** geluid, volume-boost/sink-routing
   (exacte sink-identity matching tegen echte `pactl list sink-inputs`
   output — node/application-namen op SteamOS), EQ-output routing.
3. **Onevent:** emitter verbindt met de socket in de private `onevent/`
   subdir; track-change events komen aan (poll-interval zakt naar
   onevent-modus), geen fallback-polling door een kapotte socket.
4. **Credential-cache:** bestaande Spotify-login overleeft de drop
   (geen re-login prompt); cache-dir is `0o700` deck-owned.
5. **Offline/SD-kaart:** offline downloads naar `/home/deck/...` én naar
   een SD-kaart onder `/run/media/deck/...` werken; een pad buiten die
   roots wordt in de UI netjes geweigerd; Flatpak filesystem-override
   wordt toegepast.
6. **Spotify-client backend:** kwin/flatpak absolute paden starten de
   officiële client nog; CDP werkt tegen `ws://127.0.0.1`.
7. **SSL:** cert/key generatie of bestaande key met `0o600` breekt de
   lokale HTTPS-server niet.

## GSD fidelity notes

- Verse-context executor, per taak precondition read-only, verify en
  atomaire commit (`fix(47-03): ... task 1/2`), daarna deze docs-commit.
  Task 1 is `type="tracer" tdd="true"` in het plan: de tracer-slice is
  als één atomaire commit uitgevoerd en de verify daarna opnieuw
  gedraaid (36 passed) vóór task 2 — geen aparte RED/GREEN-commits,
  omdat de bestaande testbestanden eerst van de branch gereconstrueerd
  moesten worden en de nieuwe tests samen met de fix landen; dat is een
  afwijking van strikte TDD-gate-volgorde.
- Muse is geen ondersteunde GSD-runtime: geen letterlijke `/gsd-*`
  commando's of hooks; gates zijn expliciet geëmuleerd. Commits lopen
  via de GitHub-connector snapshot-push onder Djes' identiteit met de
  afgesproken attribution-regel in de commit-body; alleen op
  `muse/phase-47-verify-47-01`, geen main/GSD-branch/PR/merge.
- STATE/VALIDATION zijn handmatig waarheidsgetrouw bijgewerkt (geen
  `gsd-tools` state-queries tegen een volledige checkout; de lokale tree
  is partieel gereconstrueerd van de branch).

## Self-Check: PASSED

- Task-commits bestaan op de branch: `9e7383f6` (task 1), `ef0c337e`
  (task 2), head vóór docs-commit `ef0c337e`.
- Alle plan-`must_haves` (DOM-01/02/03/04/10/11/13) hebben
  geautomatiseerde tests; hardware-afhankelijke delen staan expliciet
  als UAT hierboven, niet als groen geclaimd.
- Geen stubs/TODO/FIXME geïntroduceerd in gewijzigde bronbestanden
  (gescand).
