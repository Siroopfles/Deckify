---
phase: 47-security-root-hardening
plan: "04"
subsystem: features-ecosystem
tags: [security, root-hardening, voice, local-player, backup, equalizer, pocket-mode, home-assistant, safe-mode, wol, flatpak, soundtrack]
requirements-completed: [RPC-02, DOM-16, FEAT-01, FEAT-02, FEAT-04, FEAT-05, FEAT-06, FEAT-07, FEAT-08, FEAT-09, FEAT-10, FEAT-11, FEAT-13, FEAT-16, FEAT-18, FEAT-19]
key-files:
  created:
    - .planning/phases/47-security-root-hardening/47-04-SUMMARY.md
  modified:
    - py_modules/features/voice/models.py
    - py_modules/features/voice/engine.py
    - py_modules/features/voice/recorder.py
    - py_modules/features/voice/service.py
    - py_modules/features/voice/intent.py
    - py_modules/rpc/ecosystem_mixin.py
    - py_modules/contracts/rpc.py
    - src/core/rpc/ecosystem.ts
    - py_modules/domains/playback/local_player.py
    - py_modules/features/backup.py
    - py_modules/features/cutscene.py
    - py_modules/features/equalizer.py
    - py_modules/features/pocket_mode.py
    - py_modules/features/ha_emitter.py
    - py_modules/features/safe_mode.py
    - py_modules/features/wol.py
    - py_modules/features/flatpak_installer.py
    - py_modules/features/soundtrack.py
status: complete
actuals:
  tasks: 3
  commits: 3
plan_head_before: 80ede40eb18e486baac7b3fab6f408007c851f4d
plan_head_after: 85c169fe7a6ea8fccd9009cab858c6da6e141d20
executed_on_branch: muse/phase-47-verify-47-01
executed_at: 2026-12-17
---

# Phase 47 Plan 04: Voice/local_player/backup + feature hardening — Summary

Wave-2 feature-hardening is uitgevoerd in drie atomaire taak-commits op
de Muse trial-branch: voice installer/engine/recorder fail-closed met
gepinde release-verificatie (D-01/D-03), `local_player` strikt lokaal
met private mpv IPC (D-02), symlink-veilige atomaire backup met
redacted-key-preservatie, en cutscene/equalizer/pocket_mode/ha_emitter
(D-05)/safe_mode/wol/flatpak/soundtrack met absolute binaries,
UID-1000 spawns en LAN-only HA. Hardware-UAT op Deck/Machine staat nog
open (zie onder); de voice-binary-pin is bewust leeg fail-closed
(open punt, zie Known Issues).

## Tasks

1. **Voice: pinned installer (D-01), fail-closed UID-1000
   engine/recorder (D-03), intent bounds (FEAT-18)** — commit
   `07a9c66c`:
   - `models.py`: `PINNED_WHISPER_CLI_URL`/`PINNED_WHISPER_CLI_SHA256`
     zijn lege fail-closed sentinels — er is geen verifieerbare
     officiële whisper.cpp Linux-binary-release met gepubliceerde
     SHA-256 gevonden, en er is geen URL/checksum verzonnen.
     `install_binary()` accepteert geen caller-URL/SHA meer, dest is
     gepind op `CACHE_DIR/voice_bin/whisper-cli`, lege pin geeft
     `pinned_release_unavailable` en downloadt niets.
     `download_model` accepteert evenmin caller-overrides (alleen de
     gepinde `WHISPER_MODELS`-catalogus; lege catalogus-digests
     blijven fail-closed).
   - Download-guard: exacte HTTPS-host-allowlist (github.com,
     objects/release-assets.githubusercontent.com, huggingface.co +
     CDN-hosts), geen credentials/niet-443/fragment, redirects
     per-hop gevalideerd (max 5), proxy-env genegeerd,
     Content-Length + streaming byte-cap, symlink dest/dir
     geweigerd, fsync vóór replace, chmod `0o755` pas na
     SHA-256-verificatie.
   - RPC-sync D-01: `install_voice_binary()` zero-arg in mixin,
     contract-arity `()` en TS `installVoiceBinary()`; geen andere
     frontend-callers gevonden.
   - `engine.py`: geen `shutil.which`/PATH; alleen
     `CACHE_DIR/voice_bin/whisper-cli` en bekende
     `/usr/bin|/usr/local/bin` whisper/vosk/sherpa als echte
     executable non-symlink; arbitraire custom paths geweigerd;
     `/usr/bin/pactl`; alle spawns via `_build_deck_command`
     (runuser UID 1000, `LD_*` gestript, PATH gepind, fail-closed);
     transcribe weigert onbekende binaries.
   - `recorder.py`: `/usr/bin/parec` via `_build_deck_command`
     fail-closed; temp WAV in private `0o700` deck-owned dir,
     bestand `0o600`, file+dir altijd opgeruimd.
   - `service.py`/`intent.py`: sessie-flag synchroon geclaimd vóór
     elke await (concurrent starts kunnen nooit dubbel spawnen);
     resolver/lister-fouten fail-clean unavailable; transcript max
     500 tekens/control-gestript, query max 200.
   - Verify: 121 passed (voice + service + contract).

2. **local_player local-only + private mpv IPC (D-02), symlink-safe
   atomic backup** — commit `54afdfee`:
   - `local_player.py` (DOM-16/D-02): alleen canonieke echte
     audiobestanden (mp3/flac/ogg/oga/opus/m4a/aac/wav/wma/aiff/aif)
     in toegestane mappen (`DECK_HOME/Music`, Steam music dir,
     settings `local_music_dirs` gevalideerd naar
     `/home/deck|/run/media/deck` per D-07); elke URI-scheme
     (ytdl/https/file), relatief pad, niet-audio extensie,
     ontbrekend/niet-regulier bestand en symlink-escape geweigerd;
     queue + `play_next` dezelfde validatie. mpv IPC socket in
     private `0o700` deck-owned mkdtemp-dir (opgeruimd bij stop),
     mpv `--no-config --no-ytdl`; decoders alleen absolute
     `/usr/bin|/usr/local/bin`, spawn via `_build_deck_command`
     fail-closed, `shell=False`; `play_file` geserialiseerd met
     asyncio-lock.
   - `backup.py`: writes via `atomic_write_json` (random temp +
     fsync + replace, `0o600`), symlink-target geweigerd, geen
     voorspelbare `<path>.<pid>.tmp`; delete weigert symlinks.
     Import-sanitizing in-memory (geen temp-file/.v1.bak/race,
     tokens.json nooit geladen). `ha_webhook_url` in
     `REDACTED_SETTING_KEYS`; restore (replace+merge) preserveert
     on-disk redacted keys i.p.v. sanitizer-defaults;
     `DOWNLOADS_DIR = DECK_HOME/Downloads` (nooit `/root`).
     Unhashable folder-ids crashen niet meer, envelope eist
     `type(schema_version) is int`, tag max 64, `list_backups`
     cache op (path,size,mtime_ns), offline-dir alleen
     `/home/deck|/run/media/deck`.
   - Verify: 27 passed (local_player + backup), ruff clean.

3. **Cutscene/EQ/pocket/HA/safe_mode/WoL/flatpak/soundtrack** —
   commit `85c169fe`:
   - `cutscene.py` (FEAT-04): `/usr/bin/pactl` + `/usr/bin/parec`
     absoluut, spawns via `_build_deck_command` fail-closed,
     `LD_*` gestript + PATH gepind, `shell=False`,
     `start_new_session=True`.
   - `equalizer.py` (FEAT-05/13): absolute
     pactl/pw-dump/pw-cli/pipewire; strikte sink-naam-allowlist
     (geen quote/brace/newline-injectie in filter-chain conf);
     pid-file `O_NOFOLLOW` `0o600` + symlink-weigering;
     `cleanup_stale_process` signaleert alleen PID > 1 met exacte
     cmdline `pipewire -c <onze conf>` (runuser/env-wrapper
     toegestaan) — systeem-pipewire/PID-reuse/onleesbare cmdline
     fail-closed; conf-write atomisch `0o600`; `stderr=DEVNULL`
     (geen PIPE-deadlock); stop via process-group
     SIGTERM→SIGKILL.
   - `pocket_mode.py` (FEAT-06/16): SteamOS kernel-symlinks
     (`/sys/class/backlight` → `/sys/devices`) toegestaan, escapes
     geweigerd; sysfs via dir_fd+`O_NOFOLLOW`, alleen
     `brightness`/`max_brightness`; `/usr/bin/brightnessctl`
     absoluut; snapshot-load `O_NOFOLLOW`; `enter()` herstelt
     vorige brightness bij apply-fout.
   - `ha_emitter.py` (FEAT-07/16, D-05): alleen RFC1918 + `.local`;
     loopback/link-local/metadata (169.254.169.254)/multicast/
     unspecified/reserved altijd geblokkeerd, ook met
     `ha_allow_non_local` (dat alleen publieke hosts toestaat);
     webhook-URL control-char/fragment/poort-validatie;
     DNS-rebinding-guard op resolved adressen bij webhook+MQTT;
     opener met lege ProxyHandler (proxy-env genegeerd) + alle
     redirects geweigerd + default SSL-context; secrets
     symlink-weigering/`O_NOFOLLOW`; MQTT client-id met
     pid-suffix.
   - `safe_mode.py` (FEAT-11): log-tail + settings.json
     `O_NOFOLLOW`, symlink-settings als issue; activate via
     `asyncio.to_thread` met rollback bij disable-fout; restore
     per-feature try/except, snapshot/active altijd
     gewist+persist, `failed_features` gerapporteerd, nooit stuck.
   - `wol.py` (FEAT-16): check_host alleen RFC1918/`.local`,
     broadcast alleen 255.255.255.255 of RFC1918;
     `/usr/bin/ping` absoluut via deck-command.
   - `flatpak_installer.py` (FEAT-16): `/usr/bin/flatpak` overal,
     `shell=False`, `start_new_session=True`, process-group
     SIGTERM→SIGKILL, cancel/CancelledError ruimt child-group op.
   - `soundtrack.py` (FEAT-16): lifecycle-lock +
     generation-counter; delayed launch/exit checken generation +
     pending-app-id, `cancel_all` invalideert generation.
   - Verify: 140 passed (cutscene/equalizer/pocket/ha/wol/
     safe_mode), py_compile ok, ruff clean behalve pre-existing
     findings in equalizer/flatpak_installer/ha_emitter.

## Verification

- 47-04 VALIDATION-suite (alle 11 testbestanden taak 1–3):
  **288 passed** (121 + 27 + 140).
- Regressie 47-01: **38 passed**; 47-02: **30 + 42 passed**
  (+58 subtests); 47-03: **78 passed**.
- `test_github_env.py` bewust rood op deze branch (47-06 task 1
  geblokkeerd), geen regressie van dit plan; niet in de gates
  opgenomen.
- py_compile op alle gewijzigde Python ok; ruff geen nieuwe
  findings (pre-existing E501/F811/E402/SIM/UP in
  equalizer/flatpak_installer/ha_emitter genoteerd, niet
  aangeraakt buiten scope).

## Deviations

- **Rule 1 (stale tests, taak 1):** `tests/contract/test_plugin_api.py`
  mocks bijgewerkt na 47-01/02-hardening (lyrics opener-mock naar
  `_urlopen_no_redirect`, shutdown naar `/usr/bin/systemctl` via
  `subprocess.run`, scan-error redactie) — productiegedrag was
  correct, tests waren stale.
- **Rule 1 (stale tests, taak 3):** drie
  `TestMainEqualizerIntegration` start_librespot-tests mocken nu de
  47-03 private-dir prep (`_prepare_librespot_cache_dir`/
  `_prepare_onevent_socket_dir`); productie niet verzwakt.
- **D-01 open punt (geen deviation, plan-aanname A1):** geen
  verifieerbare officiële voice-binary-release + SHA-256 gevonden;
  pin bewust leeg fail-closed i.p.v. verzonnen URL/checksum.
- Geen Rule 3/4-deviations; geen package-installs; geen nieuwe
  dependencies (pure-stdlib); geen continue polling toegevoegd;
  zero feature loss nagestreefd (bestaande features blijven werken
  binnen de geharde grenzen).

## Known Issues / Hardware-UAT (verplicht, nog open)

1. **Voice install (open punt):** binary-install en model-download
   zijn fail-closed tot er een geverifieerde officiële pin
   (URL + SHA-256) wordt ingevuld; voice werkt alleen met een
   reeds aanwezige toegestane binary. Op Deck verifiëren: engine
   detectie, recorder WAV-permissies, sessie start/stop, intent.
2. **local_player/mpv:** lokale audio uit Music/SD speelt, mpv IPC
   socket in `0o700` dir verbindt als deck, queue/play_next,
   URL-paden worden netjes geweigerd.
3. **Backup restore:** echte backup maken/restoren (replace +
   merge), HA-webhook/token blijven behouden, Downloads-pad klopt.
4. **Equalizer:** PipeWire filter-chain start als deck, preset
   wisselen + flat teardown, geen systeem-pipewire geraakt,
   BT-profiel behouden.
5. **Pocket mode:** echte sysfs-backlight dim/restore op Deck
   (kernel-symlinkpad), brightnessctl-fallback.
6. **HA:** webhook + MQTT naar echte LAN-Home-Assistant
   (RFC1918/`.local`), loopback/metadata/redirect geblokkeerd,
   proxy-env genegeerd.
7. **WoL:** magic packet + ping-check naar LAN-host.
8. **Flatpak installer:** echte install + cancel zonder orphan
   processen.
9. **Soundtrack:** app-lifecycle launch/exit zonder stale races
   op Deck/Machine.
10. **Cutscene:** parec/pactl als deck tijdens game, ducking werkt.

## GSD fidelity notes

- Verse-context executor, per taak precondition read-only, verify en
  atomaire commit (`fix(47-04): ... task 1/2/3`), daarna deze
  docs-commit. Muse is geen ondersteunde GSD-runtime: geen
  letterlijke `/gsd-*` commando's of hooks; gates zijn expliciet
  geëmuleerd volgens `gsd_workflow` skill + GSD Core v1.25.0
  definities.
- Commits via de GitHub-connector snapshot-push onder Djes'
  identiteit met de afgesproken attribution-regel in de
  commit-body; alleen op `muse/phase-47-verify-47-01`, geen
  main/GSD-branch/PR/merge. Djes reviewt de branch zelf vóór merge
  naar de GSD-branch.
- Lokale tree is partieel gereconstrueerd van de branch (ontbrekende
  bestanden read-only opgehaald, niet meegepusht); niet-gepushte
  47-06 task-1 bestanden (`.github/workflows/*`,
  `test_github_skill.py`) zijn nooit in een manifest opgenomen of
  gewijzigd. STATE/VALIDATION handmatig waarheidsgetrouw bijgewerkt.

## Self-Check: PASSED

- Task-commits bestaan op de branch: `07a9c66c` (task 1),
  `54afdfee` (task 2), `85c169fe` (task 3), head vóór docs-commit
  `85c169fe`.
- Alle plan-`must_haves` hebben geautomatiseerde tests;
  hardware-afhankelijke delen en de lege voice-pin staan expliciet
  als UAT/open punt hierboven, niet als groen geclaimd.

## Gap closure gap 2 (voice-pin D-01) — 2026-12-17, lokaal, niet gepusht

Executor #2 op verzoek van Djes ("alle problemen oplossen"). GitHub
HTTP 429 was een harde stop: geen enkele GitHub-connector/API-request
of push in deze taak; alleen lokaal in de tree + websearch/webfetch.
Branch-head `9aef556d` is niet opnieuw gecheckt (al bevestigd).
VERIFICATION.md/STATE.md zijn niet aangeraakt (eindverifier).

### Onderzoek: officiële pin bestaat wél (correctie op plan-aanname A1)

- `ggml-org/whisper.cpp` publiceert sinds de v1.9-lijn een officiële
  Linux x86_64 binary: `whisper-bin-ubuntu-x64.tar.gz`
  (ubuntu-22.04, glibc 2.34+, `GGML_NATIVE=OFF` +
  `GGML_CPU_ALL_VARIANTS=ON` dispatch, `CMAKE_INSTALL_RPATH=$ORIGIN`;
  bron: upstream `release.yml` ubuntu-cpu job). Semver-tags
  v1.9.0–v1.9.2 droegen de assets; v1.9.3+ zijn source-only en de
  binaries landen op de bijbehorende `bNNNN` build-tags
  (b5130 == v1.9.4, commit `927cfce3`; b5454 == v1.9.5; releases-pagina
  bevestigt b5907/v1.9.6 als actueel, opgehaald 2026-12-17).
- Het is een **tarball** (`whisper-bin-ubuntu-x64/whisper-cli` +
  `libwhisper.so*`/`libggml*.so*` CPU-varianten + LICENSE), geen losse
  binary: alleen URL+SHA invullen in het oude mechanisme had een
  tarball als `whisper-cli` geplaatst (feature kapot). Daarom is
  veilige extractie geïmplementeerd (zie onder).
- Geen upstream checksums-bestand gevonden. Release-artifacts dragen
  GitHub-attestations sinds ggml-org/whisper.cpp#3996 (gemerged
  2026-08-20; `gh attestation verify --repo ggml-org/whisper.cpp`).
  De officiële asset-digest kon in deze taak niet worden opgehaald:
  GitHub-API geblokkeerd (429) en de gefetchte release-pagina toont
  geen asset-lijst/digests.
- Gekozen pin: `https://github.com/ggml-org/whisper.cpp/releases/download/b5130/whisper-bin-ubuntu-x64.tar.gz`
  met SHA-256
  `53e7fd8b5764edad916b8848dd0af6abb1ff1d3b86c899e79c78652412536c32`,
  de pin die edjafarov/kiagent-core commit `09a9c28b` voor exact dit
  asset vastlegt. **Verplicht vóór merge/push:** parent/Djes bevestigt
  deze digest tegen de GitHub asset-digest en/of
  `gh attestation verify --repo ggml-org/whisper.cpp whisper-bin-ubuntu-x64.tar.gz`.
  Klopt de digest niet, dan faalt install fail-closed met
  `sha256_mismatch` en wordt er niets geplaatst — geen RCE-pad, wel
  een kapotte install tot de pin gecorrigeerd is. Er is geen hash
  verzonnen; herkomst staat ook in de code-comment in `models.py`.
- Deckify-release-workflow-route (zelf bouwen/hosten) is daarom niet
  nodig en niet aangemaakt; `~/workspace/deckify-47-06-workflows/`
  bestond niet en is niet gebruikt.

### Implementatie (lokaal)

- `py_modules/features/voice/models.py`: pin ingevuld (boven);
  `install_binary()` downloadt het archief naar een staging-dir in
  `CACHE_DIR`, verifieert SHA-256 vóór enige extractie/chmod, extraheert
  met pure-stdlib `tarfile` + handmatige member-validatie (alleen
  prefix `whisper-bin-ubuntu-x64/`, allowlist
  `whisper-cli|LICENSE|libwhisper.so*|libggml*.so*`, geen
  hardlinks/devices/nested/traversal, symlinks alleen naar allowlisted
  basename uit hetzelfde archief, caps op members/per-file/totaal,
  `whisper-server` e.d. worden niet geïnstalleerd, vereiste
  cli+libwhisper+libggml-cpu aanwezig), en swapt de staging-dir pas
  bij volledig succes atomisch naar `voice_bin` (oude install blijft
  staan bij elke fout, rollback bij swap-fout). Lege pin blijft
  fail-closed (`pinned_release_unavailable`, geen download).
  Engine/recorder ongewijzigd: UID-1000, `LD_*` gestript, libs via
  `$ORIGIN` naast de CLI.
- Model-catalogus: `WHISPER_MODELS` digests ingevuld en URLs gepind op
  HF-revisie `5359861c739e955e79d9a303bcbc70fb988958b1`
  (ggerganov/whisper.cpp; HF-org is niet mee verhuisd naar ggml-org):
  tiny `be07e048…e1b21` (officiële HF blob-pagina + mirrors),
  base `60ed5bc3…2efe`, small `1be3a9b2…87b` (Hub LFS/Xet-hashes,
  gecorroborerd via cgerdes/whisper.cpp-mirror,
  Rekody/rekody-models, Glimpse-Dictation mirrors). Lege digest blijft
  fail-closed in `download_model`.
- `tests/unit/test_voice_search.py`: pin niet-leeg + officiële
  ggml-org HTTPS-URL + hash-formaat/exacte model-digests, lege pin
  fail-closed zonder download, tarball-install met libs/symlink/chmod
  0o755 + server niet geïnstalleerd, mismatch vervangt niets, nieuwe
  test: symlink-escape en traversal-archief geweigerd zonder plaatsing.

### Verify (lokaal, tree-venv)

- `test_voice_search.py + test_voice_search_service.py +
  contract/test_plugin_api.py`: **122 passed** (was 121; +1 nieuwe
  malicious-archive test).
- `ruff check` op gewijzigde bestanden: schoon. `py_compile` ok.
- Niet gedaan: echte download van het asset (GitHub-verbod/429),
  Deck-hardware-UAT (glibc/CPU-dispatch/`$ORIGIN`-libs als UID 1000),
  frontend-gates. Known Issue 1 hierboven is hiermee op code-niveau
  gesloten zodra de digest-herbevestiging + push + UAT gedaan zijn.

### GSD-afwijking

Muse is geen ondersteunde GSD-runtime: geen letterlijke `/gsd-*`
commando's/hooks; executor-rol geëmuleerd per `gsd_workflow` skill.
Geen atomaire commits/push mogelijk in deze taak (429); parent pusht
later in een nieuwe taak, met attribution-regel in de commit-body.

## Digest confirmation + push (2026-12-17)

Pinned whisper SHA-256 re-confirmed exact match against GitHub release asset digest (ggml-org/whisper.cpp b5130, 9,793,438 bytes) and pushed in `14266c62`. Voice/contract suites 122 passed.
