# Requirements: Deckify v0.9.0-beta.2 — Audit Remediation & 1.0 Hardening

**Bron:** [Deckify Complete Audit Report.md](../docs/internal/Deckify%20Complete%20Audit%20Report.md) (12 mappen, **272** bevindingen, totaalscore nulmeting **4,9 / 10**)
**Aangevuld met:** 8 doorgeschoven UAT/verification-items uit `v0.9.0-beta.1` (`DEF-01`..`DEF-08`)
**Totaal aantal traceerbare requirements:** **280** (0 ontbrekend, 0 dubbel)

---

## Phase 46 — Stop de Bloeding: Kritieke Data-Loss, Shutdown, Loops & Release-Integriteit (27 items)

- [ ] **CORE-02** `CRITICAL` (Map 1) — `factory_reset()` roept niet-bestaande `_stop_librespot` aan en laat OAuth-tokens in RAM staan
- [ ] **RPC-01** `CRITICAL` (Map 2) — `_get_soundtrack_manager()` overschrijft `_bt_profile_manager` en `_cutscene_detector` bij elke aanroep
- [ ] **DOM-05** `CRITICAL` (Map 4) — Permanent dataverlies in `clean_playlist_tracks` (undo-snapshot pas na alle batches & ontbrekende `position` wist alle kopieën)
- [ ] **DOM-06** `CRITICAL` (Map 4) — Permanent dataverlies in `undo_playlist_clean` (gemarkeerd als `restored` vóór API-calls & omgekeerde volgorde)
- [ ] **DOM-07** `CRITICAL` (Map 4) — `scan_playlist_issues` haalt nooit `snapshot_id` op en stuurt geen `market=from_token` mee
- [ ] **FEAT-03** `CRITICAL` (Map 5) — Clock-domein mismatch (`CLOCK_BOOTTIME` vs `time.time()`) breekt `end_of_track` sleep timer
- [ ] **FE-CORE-01** `CRITICAL` (Map 5) — `reorderPlaylistTracks` stuurt 7 args naar 5-arg Python-methode (+ foutieve kwarg `track_uri=`) -> gegarandeerde `TypeError`
- [ ] **FE-CORE-02** `CRITICAL` (Map 5) — `reorderQueueTrack` stuurt `tracks[]` als 3e arg `track_uid: str` (+ niet-bestaande kwarg `track_uid=`) -> gegarandeerde crash
- [ ] **FE-CORE-03** `CRITICAL` (Map 5) — `setSleepTimer(minutes, endOfTrack, fadeOut)` vs `(minutes, shutdown_on_finish, end_of_track)` -> `endOfTrack=true` zet Steam Deck uit
- [ ] **FE-CORE-04** `CRITICAL` (Map 5) — `restoreProfileBackup` noemt 4e arg `allow_unverified` als `dryRun` -> `dryRun=true` overschrijft profiel destructief zonder checksum
- [ ] **FE-CORE-06** `CRITICAL` (Map 5) — `createStoreHook` geeft ongecachete derived selector door aan `useSyncExternalStore` -> infinite re-render loop
- [ ] **FE-CORE-10** `HIGH` (Map 5) — Omgekeerde `startRadio`-args, `console.warn` lekt raw RPC payloads, AbortSignal-race, onveilige union-casts, geen RPC-timeout, 131 `invokeOk`-bypasses
- [ ] **APP-01** `CRITICAL` (Map 5) — Onvoorwaardelijke `closeModal()` in unmount-effect veroorzaakt double-close / modal-corruptie
- [ ] **APP-02** `CRITICAL` (Map 5) — `loadLikedTracks` afhankelijk van `likedTracksLength` veroorzaakt dubbele fetches en overschrijft paginering terug naar offset `0`
- [ ] **APP-04** `CRITICAL` (Map 5) — Inline `onSwitched` op `QamProfileSwitcher` triggert bij elke playback-clock tick `getProfiles`, `notifyActiveSteamUser` en listener-churn
- [ ] **APP-07** `CRITICAL` (Map 5) — Pocket Mode luistert alleen naar keyboard `keydown`/`keyup` (geen gamepad-input op Steam Deck -> volledige lockout-trap)
- [ ] **APP-08** `CRITICAL` (Map 5) — `pocketModeActive` ontbreekt in `anyHudVisible` -> Gamescope `SetComposition(1)` wordt uitgezet over games
- [ ] **APP-09** `CRITICAL` (Map 5) — Wall-clock jump na suspend veroorzaakt instant pocket-unlock; geen `pointerId`/capture of `blur`-reset
- [ ] **FE-FEAT-01** `CRITICAL` (Map 5) — `position ?? 0` fallback + ontbrekende deduplicatie kan per ongeluk track #0 verwijderen
- [ ] **FE-FEAT-06** `CRITICAL` (Map 5) — Geen focus-trap, geen initiële focus en geen `onCancelButton`/`Escape`-handler
- [ ] **FE-FEAT-07** `CRITICAL` (Map 5) — `dryRun` vs `allow_unverified` contract-mismatch (silent integrity bypass bij restore)
- [ ] **FE-FEAT-08** `CRITICAL` (Map 5) — Sleep Timer `endOfTrack` vs `shutdown_on_finish` mismatch + Power-Off toggle start stiekem 30m timer / vernietigt End-of-Track
- [ ] **SH-02** `CRITICAL` (Map 5) — Unmemoized `t` & `plural` in `useTranslation()` veroorzaken oneindige RPC-/listener-loop in `QamProfileSwitcher` en invalideren 7 `useCallback`s
- [ ] **TEST-01** `CRITICAL` (Map 5) — Test roept eerst `codegen.write_all()` op `ROOT` aan vóór `--check`, waardoor drift stilletjes wordt gemaskeerd
- [ ] **OPS-01** `CRITICAL` (Map 5) — `git checkout -B main origin/main` vóór packaging verpakt ongeteste `origin/main` code onder een release-tag + SLSA-attestatie
- [ ] **OPS-02** `CRITICAL` (Map 5) — Stryker verwijst naar niet-bestaand `src/utils/playback.ts` (verplaatst naar `src/shared/utils/playback.ts`) -> mutation-gate faalt altijd
- [ ] **OPS-07** `HIGH` (Map 5) — Gitleaks sluit volledige `tests/` & `.planning/` mappen uit; runtime `settings.json` gecommit in repo-root; `.env.*`/`*.pem`/`*.key` ontbreken in `.gitignore`

## Phase 47 — Security & `_root`-Hardening (Backend, Frontend, Scripts & Supply-Chain) (57 items)

- [ ] **CORE-04** `CRITICAL` (Map 1) — `_allowed_cache_roots()` neemt `settings_dir` op als verwijderbare cache-root
- [ ] **CORE-05** `HIGH` (Map 1) — Secret-redactie in `setup_logging()` wordt nooit toegepast op `decky.logger`
- [ ] **CORE-07** `MEDIUM` (Map 1) — SQLite `PRAGMA table_info({table_name})` identifier-injectie (3 plekken)
- [ ] **CORE-09** `MEDIUM` (Map 1) — `settings_rpc.py` lekt ruwe `str(e)` in 14 brede `except Exception`-blokken
- [ ] **RPC-02** `CRITICAL` (Map 2) — `install_voice_binary(url, sha256)` staat download & `chmod 0o755` van willekeurige binaries toe (RCE-primitief)
- [ ] **RPC-06** `HIGH` (Map 2) — `add_local_music_folder()` valideert pad niet tegen systeemmappen, symlinks of niet-bestaande paden
- [ ] **RPC-07** `MEDIUM` (Map 2) — 27 brede `except Exception`-blokken lekken ruwe `str(e)` naar RPC-callers (incl. `save_ha_secrets`)
- [ ] **INT-01** `CRITICAL` (Map 3) — OAuth CSRF-bypass wanneer `_oauth_state` `None` is
- [ ] **INT-02** `CRITICAL` (Map 3) — Unescaped HTML (XSS) en interne foutlekkage in `_send_http_response`
- [ ] **INT-03** `CRITICAL` (Map 3) — Cross-account token-corruptie door gescheiden locks (`_ensure_token` vs. `switch_active_profile` vs. `logout_spotify`)
- [ ] **INT-10** `HIGH` (Map 3) — OAuth-server stopt bij elke foutieve `/callback` (LAN DoS) & deadlock-risico op `wait_closed()`
- [ ] **INT-11** `HIGH` (Map 3) — Ongeauthenticeerde LAN-mutatie van `spotify_client_id` & OAuth-lockout via `GET /auth`
- [ ] **INT-14** `HIGH` (Map 3) — Onbegrensde `resp.read()` en onbeveiligde HTTP-redirects (`Authorization`-forwarding)
- [ ] **INT-15** `HIGH` (Map 3) — Ontbrekende `context=_API_SSL_CTX` in `_fetch_netease_lyrics`
- [ ] **INT-16** `HIGH` (Map 3) — Niet-atomische cache-writes en ontbrekende cache-read validatie in `_fetch_spotify_image`
- [ ] **INT-17** `HIGH` (Map 3) — Validatie-bypass via `or raw` / `or url.strip()` in image proxy
- [ ] **INT-18** `HIGH` (Map 3) — Ruime domein-allowlist en ontbrekende DNS/IP-validatie (DNS Rebinding / SSRF)
- [ ] **INT-21** `HIGH` (Map 3) — Ongekwalificeerd `"systemctl"`-pad in root-proces (`PATH`-hijacking) + zombie/vals `ok: True`
- [ ] **INT-22** `HIGH` (Map 3) — Symlink-following, onbegrensde reads & root file-read via `icon_path` in `vdf_parser.py`
- [ ] **INT-24** `HIGH` (Map 3) — `validate_canvas_url` backslash-bypass (SSRF / willekeurige media-origin)
- [ ] **INT-29** `MEDIUM` (Map 3) — Ontbrekende `import urllib.error`; niet-ge-awaited `writer.wait_closed()`, foutieve HTTP reason phrases (`404 OK`), ontbrekende security headers (`Cache-Control: no-store`, `X-Frame-Options: DENY`); blocking disk/SSL/...
- [ ] **DOM-01** `CRITICAL` (Map 4) — Willekeurige proces-beëindiging (PID-reuse & `PID <= 1` / `-1` systeemcrash) als `root`
- [ ] **DOM-02** `CRITICAL` (Map 4) — `librespot` (netwerk-daemon + `--onevent` shell-script) draait als `root`
- [ ] **DOM-03** `CRITICAL` (Map 4) — Willekeurige `root`-bestandssysteemtoegang, symlink-kwetsbaarheid & Flatpak sandbox-escape in `offline_storage_path`
- [ ] **DOM-04** `CRITICAL` (Map 4) — Outbox replay verwijdert onbekende mutatietypes stilzwijgend & bevat API path injection
- [ ] **DOM-10** `HIGH` (Map 4) — `PATH`-hijacking als `root` & onbeschermde `SSL_KEY`-permissies in audio-domein
- [ ] **DOM-11** `HIGH` (Map 4) — Te brede PID-matching in `resolve_spotify_sink_input_ids()` & onveilige raw WebSocket in `_cdp_call()`
- [ ] **DOM-13** `HIGH` (Map 4) — SSRF via redirects, 24-uurs negatieve cache-vergiftiging & 10s timeout-overschrijding in `audio_features.py`
- [ ] **DOM-16** `HIGH` (Map 4) — `local_player.py`: Arbitrary file/URL playback (SSRF/`ytdl://`), voorspelbaar `/tmp/local_mpv.sock`, proces-leaks, blocking I/O & races
- [ ] **FEAT-01** `CRITICAL` (Map 5) — Symlink-following & voorspelbare temp-filenaam in `root`-context in `backup.py`
- [ ] **FEAT-02** `CRITICAL` (Map 5) — `_sanitize_imported_settings` laat `.v1.bak`-bestanden achter, racet over threads & laadt `tokens.json`
- [ ] **FEAT-04** `CRITICAL` (Map 5) — `cutscene.py` draait `pactl`/`parec` als `root` zonder `_build_deck_command` (`PATH`-hijacking + `Connection refused`)
- [ ] **FEAT-05** `CRITICAL` (Map 5) — `equalizer.py` `cleanup_stale_process()` doodt systeem-PipeWire-daemon & volgt symlinks als `root`
- [ ] **FEAT-06** `CRITICAL` (Map 5) — Sysfs-symlinkcheck breekt `pocket_mode.py` op echte SteamOS-hardware + TOCTOU in `root`-context
- [ ] **FEAT-07** `CRITICAL` (Map 5) — SSRF via HTTP-redirects, DNS rebinding en `HTTP_PROXY` in `ha_emitter.py`
- [ ] **FEAT-08** `CRITICAL` (Map 5) — Voice `models.py`: SSRF, redirects & willekeurige file-overwrite + `chmod 0o755` (RCE/LPE-primitief)
- [ ] **FEAT-09** `CRITICAL` (Map 5) — Voice `engine.py`/`recorder.py`: willekeurige binary-executie en `PATH`/`LD_PRELOAD`-hijacking als `root`
- [ ] **FEAT-10** `HIGH` (Map 5) — `backup.py`: secret-leak (`ha_webhook_url`), stille wipe van 6 redacted keys bij `replace`, `/root/Downloads` bug & niet-atomaire restore
- [ ] **FEAT-11** `HIGH` (Map 5) — `safe_mode.py`: blocking I/O op event loop, kapotte rollback ("vast in Safe Mode") & symlink-following
- [ ] **FEAT-13** `HIGH` (Map 5) — `equalizer.py`: 64 KB `stderr=PIPE` deadlock, `runuser` orphan-processen, PipeWire config-injectie (``) & BT-profiel reset
- [ ] **FEAT-16** `HIGH` (Map 5) — `pocket_mode.py`, `flatpak_installer.py`, `ha_emitter.py`, `wol.py` & `soundtrack.py`: crash-recovery, orphan flatpak, MQTT-botsing/cleartext, WoL SSRF & lifecycle-races
- [ ] **FEAT-18** `HIGH` (Map 5) — `voice/`: re-entrancy races, onwerkende fallback-engines, `TimeoutError` bug, zombie-processen, lege SHA-256 hashes, `/tmp` WAV-leks & kapotte intent-parsing
- [ ] **FEAT-19** `MEDIUM` (Map 5) — Unhashable `id` crash in `_merge_playlist_folders`; `2.0 == 2` in `_verify_envelope`; onbegrensde tag-lengte; `list_backups` hasht elke backup (tot 10 MB) bij iedere opvraag; `/tmp` toegestaan in `_is_existing_safe_of...
- [ ] **CONT-05** `HIGH` (Map 5) — 36 van 108 setting-keys (o.a. paden, MQTT, webhooks, WoL, kill-switches) missen security/bounds-validatie
- [ ] **CONT-08** `HIGH` (Map 5) — `_sanitize_flat_settings()` reset geldige `eq_preset="tv_soundbar"` naar `"flat"`; `NaN`/`Infinity` en `bool`-bypass
- [ ] **FE-CORE-17** `MEDIUM` (Map 5) — `http://127.0.0.1` prefix-bypass, `data:text/html`-risico en unhandled rejection in image/URL-helper
- [ ] **APP-03** `CRITICAL` (Map 5) — Ongevalideerde/ongequote `artwork` geïnterpoleerd in `backgroundImage: url(${artwork})`
- [ ] **APP-22** `HIGH` (Map 5) — `canvasUrl`-check gebruikt alleen `startsWith("https://")` zonder `URL`-parsing of Spotify CDN allowlist (`scdn.co`)
- [ ] **APP-25** `HIGH` (Map 5) — `resolveSafeCoverUrl` prefix-bypass (`127.0.0.1.evil.com`) + `data:image/svg+xml`; `tvConnectedBox` niet reactief; geen `registerThemeDocument`; `useEcoActive` zonder init; lyrics unmount/retry-bugs; RPC in state-upda...
- [ ] **FE-FEAT-02** `CRITICAL` (Map 5) — Unescaped `data-row-key` in `document.querySelector` (CSS selector injection + `DOMException`)
- [ ] **SH-03** `HIGH` (Map 5) — Prefix-bypass op `http://127.0.0.1.attacker.tld`, onbeperkte `data:`-URI's (SVG/HTML), en stale artwork tijdens laden nieuwe `src`
- [ ] **SH-04** `HIGH` (Map 5) — Ongevalideerde `jamSession.join_url` in `<QRCodeSVG>` (phishing/crash bij >2.3 KB zonder ErrorBoundary)
- [ ] **SH-05** `HIGH` (Map 5) — Geen `https:`/raster-MIME-check en niet-annuleerbare FIFO-queue (head-of-line blocking bij `VirtualList`-scroll)
- [ ] **OPS-03** `HIGH` (Map 5) — `librespot` gepind op mutable tag `v0.8.0`; ongepinde GitHub Actions (`@v3`/`@v4`); hardcoded upstream CNAME `deckify.advinn.co`; ontbrekende security-gates in `release.yml`
- [ ] **OPS-04** `HIGH` (Map 5) — Remote command injection & SSH/SCP option injection in `deploy.sh`; `Invoke-Expression $Command` in `steam-cdp-test.ps1`
- [ ] **OPS-05** `HIGH` (Map 5) — sh` vanaf mutable `main`
- [ ] **OPS-06** `HIGH` (Map 5) — Host-side `eval()` op `steam-cdp-verify.mjs` (+ kapotte `-OutDir`); 6× `new Function()` in Steam CEF-context

## Phase 48 — Contract-, Codegen- & i18n-Unificatie (Single Source of Truth) (30 items)

- [ ] **CORE-01** `HIGH` (Map 1) — 23 `SettingsV2`-keys ontbreken in `DEFAULT_SETTINGS`
- [ ] **CORE-03** `HIGH` (Map 1) — `_save_settings_impl()` schrijft platte v1 JSON en triggert eindeloze v1→v2 migratieloop
- [ ] **RPC-03** `HIGH` (Map 2) — `refresh_local_track_metadata()` crasht gegarandeerd (`TypeError`/`AttributeError`) en wist `cover_key`
- [ ] **RPC-04** `HIGH` (Map 2) — `enter_pocket_mode()` leest verkeerd attribuut `_active_app_id` i.p.v. `_active_game_app_id`
- [ ] **RPC-05** `MEDIUM` (Map 2) — `get_track_canvas()` roept niet-bestaande `pg.get_status()` aan i.p.v. `pg.get_status_dict()`
- [ ] **CONT-01** `CRITICAL` (Map 5) — 5 kapotte cross-file `$ref`-verwijzingen naar modellen in andere schema-bestanden
- [ ] **CONT-02** `CRITICAL` (Map 5) — 23 `SettingsV2`-keys ontbreken in `DEFAULT_SETTINGS`, waardoor `set_setting()` ze afwijst
- [ ] **CONT-03** `CRITICAL` (Map 5) — 6 strikte `@contract(passthrough=False)` / `v.strictObject` RPC-responses geschonden door backend
- [ ] **CONT-04** `CRITICAL` (Map 5) — Alle 12 `default_factory`-collecties krijgen `"default": null` door negeren `f.default_factory`
- [ ] **CONT-06** `HIGH` (Map 5) — `FieldMeta` (`min`/`max`/`step`/`options`) wordt gestript en `int`/`float` mappen beide naar `v.number()`
- [ ] **CONT-07** `HIGH` (Map 5) — 4 ontbrekende publieke RPC's, 6 arity-mismatches en 2 type-mismatches t.o.v. `Plugin`
- [ ] **CONT-09** `HIGH` (Map 5) — Enum-drift (`"auto_pause"` vs `"pause"`), 25 ontbrekende `EngineSettings`-velden, 17 onveilige `as unknown as` casts
- [ ] **CONT-10** `HIGH` (Map 5) — Default-drift tussen `settingsMeta.ts` en `config.py`; `preferred_podcast_speed` float default vs string options
- [ ] **CONT-11** `MEDIUM` (Map 5) — 21+ nullability-mismatches in `RPC_SPECS` en ontbrekende `methods`-definities in `rpc.schema.json`
- [ ] **CONT-12** `MEDIUM` (Map 5) — `toast_position` mist `enum`-constraint en gebruikt underscore vs hyphen mismatch
- [ ] **CONT-13** `MEDIUM` (Map 5) — Niet-uitgelijnde `min`/`max`/`step` op `audio.bitrate` (96..320 step 64) en `cache_quota_mb` (250..1024 step 64)
- [ ] **CONT-14** `MEDIUM` (Map 5) — `ChordBindingsMap` mist `voice_search`
- [ ] **CONT-15** `MEDIUM` (Map 5) — `normalizeFeatureStatuses` en `isFeatureActive` crashen op `[null]`
- [ ] **CONT-16** `MEDIUM` (Map 5) — `FeatureStatus` mist `@contract(passthrough=False)`
- [ ] **CONT-17** `LOW` (Map 5) — Inconsistente `ok`-requiredness en `RepeatResult.repeat_state` mist enum-beperking
- [ ] **CONT-18** `LOW` (Map 5) — Verouderde README, ontbrekende `RpcEnvelope`-export, `SyncedLine.timeMs` camelCase, 22.5KB niet-tree-shakeable `SETTINGS_META`, mixed CRLF/LF
- [ ] **FE-CORE-23** `MEDIUM` (Map 5) — 10 foutief benoemde RPC-parameters (`playAiDj`, `removeQueueTrack`, `controlPlayback`, e.a.)
- [ ] **FE-CORE-25** `MEDIUM` (Map 5) — Ontbrekende client-side validatie op URL's, SHA-256 checksums en bestandsnamen
- [ ] **FE-FEAT-09** `CRITICAL` (Map 5) — 6 UI-setting keys (`ui_language`, `audio_latency_offset_ms`, `audio_features_*`, `lyrics_translation_enabled`) ontbreken in `DEFAULT_SETTINGS` -> backend weigert altijd
- [ ] **SH-14** `HIGH` (Map 5) — Ongeschermde `SteamClient.Settings.GetCurrentLanguage()` in render-pad; subscription-gap (tearing); `setUiLanguage("auto")` preloadt non-EN niet; directe `translate()` zonder `useTranslation()`
- [ ] **SH-16** `MEDIUM` (Map 5) — Suspend/resume tijdsprong & stale `scrubDelta` in `usePlaybackClock`; `boot_id`/conditional hook in `usePlaybackStatus`; dubbele rAF & `uid`-collisie in `useGrabMoveOrder`; `NaN` infinite repeat in `triggerController`...
- [ ] **SH-17** `LOW` (Map 5) — `alt=""` op `DeckifyImage`; `formatMs(Infinity)`; hardcoded Engelse strings in `CollectionActionModal`; `PluralPrefix` mist `localMusic.trackCount`; 84 ongebruikte i18n-keys (14,9%) + enkele onvertaalde strings
- [ ] **TEST-02** `CRITICAL` (Map 5) — 23 ontbrekende `SettingsV2`-keys (tautologische `.get(key, default)`), 5 kapotte `$ref`s, 6 `RPC_SPECS` arity-mismatches en 4 FE↔BE parameter-swaps allemaal gemist
- [ ] **TEST-03** `CRITICAL` (Map 5) — 27 gegenereerde `v.strictObject`-schema's worden nergens tegen backend-payloads getest
- [ ] **OPS-08** `HIGH` (Map 5) — ESLint mist `*.t(...)` (5× in Modal) en `flow-children={"row"}`; foutgevoelige `mutmut`-scoreparser + Windows PATH-crash

## Phase 49 — Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits (142 items)

- [ ] **CORE-06** `MEDIUM` (Map 1) — `CircuitBreaker.record_failure()` kan `OverflowError` gooien bij aanhoudende fouten
- [ ] **CORE-08** `MEDIUM` (Map 1) — Unlocked check-then-act in `require_conn()` / `_require_conn()` (TOCTOU race)
- [ ] **CORE-10** `MEDIUM` (Map 1) — `_uninstall` laat `TaskSupervisor` en achtergrondtaken actief draaien na `_close_storage()`
- [ ] **RPC-08** `LOW` (Map 2) — Blokkerende synchrone SQLite/disk-I/O op de asyncio event loop in `SettingsRpcMixin`
- [ ] **RPC-09** `LOW` (Map 2) — Ongevalideerde `sink_key` en ongevangen `OverflowError` in `set_sink_latency_offset()`
- [ ] **RPC-10** `LOW` (Map 2) — Gedupliceerde ongebruikte import-boilerplate (~40+ `# noqa: F401` per mixin)
- [ ] **INT-04** `CRITICAL` (Map 3) — `_CACHE_LOCK` overschreven/geshadowd: lyrics disk-I/O blokkeert alle Spotify API-calls
- [ ] **INT-05** `CRITICAL` (Map 3) — Permanente D-Bus stream-desynchronisatie bij malformed headers
- [ ] **INT-06** `CRITICAL` (Map 3) — Unhandled `IndexError` en `RecursionError` in `DbusUnmarshaller.read()` crashen MPRIS reader loop
- [ ] **INT-07** `CRITICAL` (Map 3) — Blocking `subprocess.Popen.wait(timeout=2.0)` op event loop + zombie-processen in MPRIS
- [ ] **INT-08** `CRITICAL` (Map 3) — Socket- en task-leaks bij gefaalde MPRIS `register()` en `MprisDbusSession.close()`
- [ ] **INT-09** `CRITICAL` (Map 3) — MPRIS worker subprocess leak & permanente herstart-blokkade na crash of handshake-fout
- [ ] **INT-12** `HIGH` (Map 3) — Single-flight `_INFLIGHT_GETS` negeert timeout en deelt mutable `Exception` over threads
- [ ] **INT-13** `HIGH` (Map 3) — Gedeelde mutable cache-dicts en stale GET-write na `PUT`/`POST`/`DELETE`
- [ ] **INT-19** `HIGH` (Map 3) — `TRITON_0X42_B0_BITS` overschrijft A, D-pad Up en Trackpad Clicks en dupliceert L5/R5
- [ ] **INT-20** `HIGH` (Map 3) — Synchrone, ongecachete sysfs-scans op event loop bij elke knopdruk én elke 5s
- [ ] **INT-23** `HIGH` (Map 3) — `_iter_vdf_tokens()` breekt op `//`-commentaar & escapes; dubbele disk-scans & unlocked cache in `vdf_parser.py`
- [ ] **INT-25** `HIGH` (Map 3) — `wait_for_cdp_ready` triggert zijn eigen circuit breaker tijdens opstarten
- [ ] **INT-26** `HIGH` (Map 3) — `cdp_remove_all_offline_downloads` wist lokale cache ook bij fout; valse `"downloaded"` & RMW-race in `cdp_get_offline_status`
- [ ] **INT-27** `HIGH` (Map 3) — Schrijfrace in `save_discovery_mixes_cache`, ongelockte DOM-navigatie (`hist.push`), breaker-bypass & N+1 awaits in CDP
- [ ] **INT-28** `HIGH` (Map 3) — MPRIS protocol-, concurrency- & security-gebreken (`dbus_wire.py`, `service.py`, `worker.py`)
- [ ] **INT-30** `MEDIUM` (Map 3) — LRCLIB HTTP 429 gooit onafgevangen `RuntimeError` die hele lyrics-waterfall stopt; `_pace_outgoing_request` negeert `False` van `_SCHEDULER.acquire()`; `urllib.parse.quote` gebruikt `safe='/'` (breekt `AC/DC`); gelekt...
- [ ] **INT-31** `MEDIUM` (Map 3) — FD-lek als `loop.add_reader()` faalt; fantoom-knopdrukken bij start/gemengde report IDs; out-of-order async event-aflevering; niet-herkende hergebruikte `/dev/hidraw*`-paden na reconnect.
- [ ] **INT-32** `MEDIUM` (Map 3) — Dubbele `probe_drm_connected()` in `snapshot()` (TOCTOU); non-KDE desktops foutief als `"headless"`; `_resolve_has_battery()` vangt alleen `OSError`.
- [ ] **INT-33** `MEDIUM` (Map 3) — `parse_binary_vdf()` stopt bij geldige Valve-types (`PTR`/`WSTRING`/`COLOR`/`UINT64`); case-sensitive key lookups; non-string `appname` crasht buiten `try/except`; ontbrekende `stat.S_ISREG`-check.
- [ ] **INT-34** `MEDIUM` (Map 3) — `OverflowError` in `_normalize_offline_progress` op `inf`; `_safe_image_url` laat `data:image/svg+xml` toe en wordt overgeslagen op API-paden; dubbele HTML-unescaping & truncatie op los `<` in `_strip_html`; unlocked ...
- [ ] **INT-35** `MEDIUM` (Map 3) — `cdp_start_spotify_jam` tot 56 awaits + zwevende Jam-sessie bij timeout; ongevalideerde `join_url`; `cdp_remove_from_queue` false negatives bij gevulde queue; `cdp_set_playlist_mix` meldt altijd `ok: True`.
- [ ] **INT-36** `MEDIUM` (Map 3) — Paginatie-stopconditie `tracks.length >= total` bij `offset > 0`; ontbrekende inputvalidatie (`None` → `"None"`); N+1 `getAvailability`; stale DOM-scrape in `_CATEGORY_PLAYLISTS_DOM_JS`; zware DRY-duplicatie.
- [ ] **INT-37** `MEDIUM` (Map 3) — Blocking `stdout.write` in worker; `HDR_INTERFACE` onterecht verplicht; verkeerde D-Bus error names; ontbrekende `PropertiesChanged` voor `CanSeek`; `getuid()` vs `geteuid()`; misleidende `"proxy_unavailable"` status;...
- [ ] **INT-38** `LOW` (Map 3) — `mode` ontbreekt in `steam/__init__.py`; $O({N}^{2})$ `queue.shift()` in `resolveRegistry`; eager token-fetches in browse categories; geen negative canvas cache; inconsistente `fully_played`-check; stille `description...
- [ ] **INT-39** `LOW` (Map 3) — (groepsbevinding INT-38..INT-41) `mode` ontbreekt in `steam/__init__.py`; $O({N}^{2})$ `queue.shift()` in `resolveRegistry`; eager token-fetches in browse categories; geen negative canvas cache; inconsistente `fully_p...
- [ ] **INT-40** `LOW` (Map 3) — (groepsbevinding INT-38..INT-41) `mode` ontbreekt in `steam/__init__.py`; $O({N}^{2})$ `queue.shift()` in `resolveRegistry`; eager token-fetches in browse categories; geen negative canvas cache; inconsistente `fully_p...
- [ ] **INT-41** `LOW` (Map 3) — (groepsbevinding INT-38..INT-41) `mode` ontbreekt in `steam/__init__.py`; $O({N}^{2})$ `queue.shift()` in `resolveRegistry`; eager token-fetches in browse categories; geen negative canvas cache; inconsistente `fully_p...
- [ ] **DOM-08** `HIGH` (Map 4) — Beide suspend/resume-mechanismen zijn volledig dood op Linux (`busctl` multi-line parse & `CLOCK_MONOTONIC`)
- [ ] **DOM-09** `HIGH` (Map 4) — Zelf-annulering in `_monitor_process()`, zombie-processen & ontbrekende start-lock in audio lifecycle
- [ ] **DOM-12** `HIGH` (Map 4) — Outbox replay race, `_exec(..., timeout=6.0)` stript `timeout` & blocking I/O in library-domein
- [ ] **DOM-14** `HIGH` (Map 4) — API path injection, paginatie- & null-crashes in `catalog.py`, `playlists.py` & `discovery.py`
- [ ] **DOM-15** `HIGH` (Map 4) — Cross-profile privacy leak, cache-poisoning & N+1 watervallen in `discovery.py` + blocking I/O in `playlists.py`/`discovery.py`
- [ ] **DOM-17** `HIGH` (Map 4) — `pause_if_active()` & FSM user-intent bugs breken Spotify-overdracht en veroorzaken UI-flicker
- [ ] **DOM-18** `HIGH` (Map 4) — `_poll_api_loop` crasht permanent bij exceptie, lost-wakeup race, premature `_poll_track_id` & JSON `null`-crashes
- [ ] **DOM-19** `HIGH` (Map 4) — Queue-mutaties & Radio: gekaapte trackwissels, onbeschermde CDP-calls & onafgevangen `SpotifyRateLimitError`
- [ ] **DOM-20** `HIGH` (Map 4) — `volume.py`: ongevalideerd `pactl`-volume (>150%/negatief), omzeilde `TaskSupervisor`, subprocess-leaks, false-positive `"steam"` voice-ducking & fade-desync
- [ ] **DOM-21** `MEDIUM` (Map 4) — `prefs`-injectie via `"`/``; ontbrekende `timeout` op `openssl` & `flatpak kill`; niet-atomaire `O_TRUNC` op `prefs`; ongevalideerde X.509 `-subj`; stille `pactl`-fouten & brede `media.name`-match; monitor start vóór ...
- [ ] **DOM-22** `MEDIUM` (Map 4) — Key-mismatch bij `paused_low_space` + onbeschermde pause-loop blokkeert `low_disk_space`-emissie; `AttributeError` als `plugin is None`; stille 1000-item grens in outbox.
- [ ] **DOM-23** `MEDIUM` (Map 4) — `_safe_float` accepteert `NaN`/`Inf` → ongeldige JSON voor frontend.
- [ ] **DOM-24** `MEDIUM` (Map 4) — `get_followed_artists` kapt af bij 50; N+1 en 50-track cap in `get_artist_all_tracks`; sequentiële calls in `get_album_tracks`/`get_show_episodes`; `jam.py` mist CDP-retry & consistente `"ok"`-key; ongevalideerde `off...
- [ ] **DOM-25** `MEDIUM` (Map 4) — `cdp_res.get("ok")` zonder `isinstance(..., dict)`; `remove_track_from_playlist` `int(position)` buiten `try` + botsende offline dedupe-key; `_cleanup_deleted_playlist_refs` zoekt `"folders"` i.p.v. `"subfolders"` en ...
- [ ] **DOM-26** `MEDIUM` (Map 4) — Oude disk-cache overschrijft verse Web API mixes en plakt `" · Cached"` op live data; `_is_within_last_n_days` matcht jaar-precisie het hele jaar; browse categories omzeilen image proxy en verbergen 429's.
- [ ] **DOM-27** `MEDIUM` (Map 4) — `toggle_like_track` roept API aan met `token=None` als offline storage ontbreekt; FSM-mutatie zonder rollback bij API-fout; onbehandelde `int()`-crashes; synchrone disk/DMI-I/O op event loop; `quick_play_pinned` start...
- [ ] **DOM-28** `MEDIUM` (Map 4) — `_send_mpv_ipc` breekt op asynchrone mpv-events en negeert fouten; `queue_paths.index()` veroorzaakt loops bij duplicaten; `record_user_intent` erft ongerelateerde `target_state`/`target_position_ms`; corrupte `lyrics...
- [ ] **DOM-29** `MEDIUM` (Map 4) — Synchrone storage-flushes en per-tick offline-cache reads; kapotte `_maybe_trigger_local_crossfade`; `_mark_seen()` vóór fetch; LRCLIB gekoppeld aan Spotify breaker; `_poll_track_uri` bestaat niet; dubbele liked-check...
- [ ] **DOM-30** `MEDIUM` (Map 4) — Ongevalideerde `seed_uri`; verkeerde Tier 3 resolutievolgorde; ongequote `genre:`/`artist:` filters; N+1 radio waterval; zwakke `sink_name`-validatie; `NaN`/`Inf` crash in `set_volume`; `_poll_volume or 80` maakt 0% →...
- [ ] **DOM-31** `LOW` (Map 4) — Onbegrensde `_metadata_lookup`; ontbrekende `_seq`-increment & shallow copy in FSM; ongebruikte imports, CRLF-regeleindes, gelekte privé-internals in `__all__` en 3× gedupliceerde engine wake-up logica.
- [ ] **DOM-32** `LOW` (Map 4) — (groepsbevinding DOM-31..DOM-37) Onbegrensde `_metadata_lookup`; ontbrekende `_seq`-increment & shallow copy in FSM; ongebruikte imports, CRLF-regeleindes, gelekte privé-internals in `__all__` en 3× gedupliceerde engi...
- [ ] **DOM-33** `LOW` (Map 4) — (groepsbevinding DOM-31..DOM-37) Onbegrensde `_metadata_lookup`; ontbrekende `_seq`-increment & shallow copy in FSM; ongebruikte imports, CRLF-regeleindes, gelekte privé-internals in `__all__` en 3× gedupliceerde engi...
- [ ] **DOM-34** `LOW` (Map 4) — (groepsbevinding DOM-31..DOM-37) Onbegrensde `_metadata_lookup`; ontbrekende `_seq`-increment & shallow copy in FSM; ongebruikte imports, CRLF-regeleindes, gelekte privé-internals in `__all__` en 3× gedupliceerde engi...
- [ ] **DOM-35** `LOW` (Map 4) — (groepsbevinding DOM-31..DOM-37) Onbegrensde `_metadata_lookup`; ontbrekende `_seq`-increment & shallow copy in FSM; ongebruikte imports, CRLF-regeleindes, gelekte privé-internals in `__all__` en 3× gedupliceerde engi...
- [ ] **DOM-36** `LOW` (Map 4) — (groepsbevinding DOM-31..DOM-37) Onbegrensde `_metadata_lookup`; ontbrekende `_seq`-increment & shallow copy in FSM; ongebruikte imports, CRLF-regeleindes, gelekte privé-internals in `__all__` en 3× gedupliceerde engi...
- [ ] **DOM-37** `LOW` (Map 4) — (groepsbevinding DOM-31..DOM-37) Onbegrensde `_metadata_lookup`; ontbrekende `_seq`-increment & shallow copy in FSM; ongebruikte imports, CRLF-regeleindes, gelekte privé-internals in `__all__` en 3× gedupliceerde engi...
- [ ] **FEAT-12** `HIGH` (Map 5) — `stats.py` & `sleep_timer.py`: totale stats-wipe bij leesfout, `game_name=None` crash, concurrent timer-race & ingeslikte `CancelledError`
- [ ] **FEAT-14** `HIGH` (Map 5) — `cutscene.py`, `spectrum.py` & `dock.py`: zombie/orphan processen, event-loop FFT/latency-oploop & oneindige `stop()`-hang
- [ ] **FEAT-15** `HIGH` (Map 5) — `eco.py` & `bluetooth_profiles.py`: races zonder lock, blocking sysfs, verkeerde BT-sink fallback & globale latency-corruptie
- [ ] **FEAT-17** `HIGH` (Map 5) — `local_music/` & `romanize.py`: dataverlies bij unmounted SD-kaart, FLAC 16 MB/CPU DoS, foute CJK-detectie & dubbele scans
- [ ] **FEAT-20** `MEDIUM` (Map 5) — `_read_log_tail` leest hele log vanaf byte 0; `_check_error_log` negeert `enabled_map`; `StatsTracker` accepteert ongeldige/toekomstige datums, telt Repeat-One maar 1× en herschrijft elke 30s de volledige JSON onder `...
- [ ] **FEAT-21** `MEDIUM` (Map 5) — Verkeerd attribuut `_librespot_proc` (PID-exclusie werkt niet); audio blijft geduckt bij EOF/disable; overbodige `pw-cli` na start en 50 ms `runuser`-polling.
- [ ] **FEAT-22** `MEDIUM` (Map 5) — Dubbele sink-switch bij USB+HDMI dock; `_restore_pre_dock` negeert FSM; blocking hardware-reads in `get_tv_hardware_context`; `PowerGovernor._monitor_loop` reset `_running` niet in `finally`.
- [ ] **FEAT-23** `MEDIUM` (Map 5) — `_sanitize_profile` wist alle Spotify `https://` cover-URL's (en laat `javascript:` door!); ongevalideerde `item_id` in API-pad; `OverflowError`/`bool`-coercie; dode `unbound_policy == "pause"` voor EQ-only profielen.
- [ ] **FEAT-24** `MEDIUM` (Map 5) — Debounce-cancellation breekt lopende `_dispatch_payload()` af en lekt sibling-futures; MQTT-topicvalidatie mist `+`/`#`/`x00`.
- [ ] **FEAT-25** `MEDIUM` (Map 5) — Latin-1 superscript `ValueError` in `_parse_year`; onnodige 8 MB ID3v2-kopieën; TOCTOU in `find_folder_cover`; 1 groot Vorbis-comment breekt resterende tags af; ID3 compressie/encryptie-flags genegeerd; MP3 false-sync...
- [ ] **FEAT-26** `MEDIUM` (Map 5) — $O(Ntimes M)$ `align_romalrc_to_lines`; NFD Hangul ongeromaniseerd; kapotte sokuon op Kanji + dode 4-char key `"愛してる"`.
- [ ] **FEAT-27** `MEDIUM` (Map 5) — `parec` EOF geeft `ok: True`; vastgelopen `"error"`/`"routing"` states; `_dispatch_playback_intent` silent `ok: True`; `score_match` auto-play false positives; TOCTOU in `delete_voice_model` + ontbrekende `fsync`.
- [ ] **FEAT-28** `LOW` (Map 5) — Dead state (`_running`, `_initial_track_id`), `None`-crash in `_normalize_cached_index`, UTF-16 BOM-lekkage, lege ID3-frames in `setdefault`, `align_romalrc_to_lines` dropt extra keys, CRLF in `cjk_tables.py`, gedupli...
- [ ] **FEAT-29** `LOW` (Map 5) — (groepsbevinding FEAT-28..FEAT-30) Dead state (`_running`, `_initial_track_id`), `None`-crash in `_normalize_cached_index`, UTF-16 BOM-lekkage, lege ID3-frames in `setdefault`, `align_romalrc_to_lines` dropt extra key...
- [ ] **FEAT-30** `LOW` (Map 5) — (groepsbevinding FEAT-28..FEAT-30) Dead state (`_running`, `_initial_track_id`), `None`-crash in `_normalize_cached_index`, UTF-16 BOM-lekkage, lege ID3-frames in `setdefault`, `align_romalrc_to_lines` dropt extra key...
- [ ] **FE-CORE-05** `CRITICAL` (Map 5) — Onvolledige `dispose()` laat `wrapper`/`innerWrapper` actief op gestapelde plugin-patches of gemounte Fibers
- [ ] **FE-CORE-07** `HIGH` (Map 5) — `DeckifyRouteOpener` annuleert eigen timeout; Game-launch race wist Game B; enkele `try` in `onDismount` lekt bussen/styles
- [ ] **FE-CORE-08** `HIGH` (Map 5) — Permanente modal-lockout bij throw; volume-chord race; ontbrekende seq-guard in track-notificaties; `unregisterHandle` abort
- [ ] **FE-CORE-09** `HIGH` (Map 5) — Unhandled promise rejections, ontbrekende ref-counting in `registerThemeDocument`, ongeldige CSS `clamp(0.875, 1vw, 1.35)`
- [ ] **FE-CORE-11** `HIGH` (Map 5) — `SELECT`/`START` triggeren `STEAM_GUIDE` chords in games; `isValidButtonId(0)` accepteert `INVALID`; stuck-button state op gemiste `onButtonUp`
- [ ] **FE-CORE-12** `HIGH` (Map 5) — Geen `try/catch` in render-wrappers + in-place ReactElement/array-mutatie kan Steam Main Menu crashen; `REVISION` wist `s.entries` niet
- [ ] **FE-CORE-13** `HIGH` (Map 5) — `notify()` zonder error-isolatie; gedeelde mutable arrays bij `reset()`; stale credentials/track/duration; `lastSyncedAt` breekt `shallowEqual`
- [ ] **FE-CORE-14** `MEDIUM` (Map 5) — `SteamMenuPositionPickerModal` rendert dubbele `2px solid` focus-outline
- [ ] **FE-CORE-15** `MEDIUM` (Map 5) — Dubbele `applyThemeBusSync` + niet-geannuleerde init-RPC bij snelle unmount
- [ ] **FE-CORE-16** `MEDIUM` (Map 5) — `parseLrc` faalt op multi-timestamp regels en timestamps `>= 100` minuten
- [ ] **FE-CORE-18** `MEDIUM` (Map 5) — Cross-track like rollback en ontbrekende sequence-guard bij lyrics-toggle
- [ ] **FE-CORE-19** `MEDIUM` (Map 5) — Dubbele notificaties (zowel toast als banner voor dezelfde fout/gebeurtenis)
- [ ] **FE-CORE-20** `MEDIUM` (Map 5) — Onbegrensde `bannerBus`-maps en niet-monotone `Date.now()`-klok
- [ ] **FE-CORE-21** `MEDIUM` (Map 5) — Redundante `:root` style-mutaties en herhaalde canvas-kleurextracties voor dezelfde albumcover
- [ ] **FE-CORE-22** `MEDIUM` (Map 5) — Contrastbug: `--deckify-surface-hover` heeft exact dezelfde kleurwaarde als `--deckify-text-muted`
- [ ] **FE-CORE-24** `MEDIUM` (Map 5) — Stilzwijgend inslikken van errors, overlappende async-races, `NaN` in `step()`, cross-realm `isAbortError`
- [ ] **FE-CORE-26** `MEDIUM` (Map 5) — Reserved-chord inconsistentie, ontbrekende Push-to-Talk `onRelease`, `disarmed` blokkeert lagere kandidaten
- [ ] **FE-CORE-27** `LOW` (Map 5) — 32-tree retentie in `steamMenu.tsx`; `shallowEqual` null-guard, `NaN`-volume, niet-atomische `navigateModalBack`, no-op re-renders in `patchSettings`, `*ForTest`-exports in prod-barrel
- [ ] **FE-CORE-28** `LOW` (Map 5) — `formatMs(Infinity)` retourneert `"Infinity:NaN"` i.p.v. veilige fallback `"0:00"`
- [ ] **APP-05** `CRITICAL` (Map 5) — "Add Account" start OAuth QR maar gooit `landing_url` weg (geen QR getoond + unhandled rejection)
- [ ] **APP-06** `CRITICAL` (Map 5) — `useSpectrumBands()` in root triggert 15–60 Hz full-tree re-renders en blijft luisteren wanneer visualizer uit staat
- [ ] **APP-10** `CRITICAL` (Map 5) — Permanente 500ms `SetComposition(1)` IPC-loop + ongeconditioneerde 4s backend-polling zonder in-flight guard tijdens gamen
- [ ] **APP-11** `HIGH` (Map 5) — Geen sequence-guards in `fetchLyrics` en drilldown-loaders (`handleOpenPlaylist`/`Album`/`Artist`/`Show`); `albumTracks` niet geleegd
- [ ] **APP-12** `HIGH` (Map 5) — `contentPaneRef` op verkeerde niet-scrollende container -> `scrollTop` altijd `0`
- [ ] **APP-13** `HIGH` (Map 5) — B-knop sluit app bij open overlays; L1/R1/L2/R2/X/Y niet onderdrukt tijdens 4 overlays; ontbrekende `inert={blocked}` laat focus ontsnappen
- [ ] **APP-14** `HIGH` (Map 5) — Root `currentPositionMs` + inline ref + niet-opgeruimde `vgp_onok`/`vgp_oncancel` + onstabiele deps + 16-tab prop-allocaties
- [ ] **APP-15** `HIGH` (Map 5) — `handlePlayQueueTrack` zonder rollback; `NaN`-corruptie in seek/volume; dubbele seeks na trackwissel; dode `currentLineIndex` (`-1`)
- [ ] **APP-16** `HIGH` (Map 5) — `findLocalDeckDevice` valt terug op willekeurig `!d.is_active` apparaat (kaapt muziek naar TV/telefoon)
- [ ] **APP-17** `HIGH` (Map 5) — Overlappende 3s-polling zonder in-flight/unmount/eco-guard; `applyPlaybackSnapshot` wist `trackMeta`/`activeDeviceId` nooit bij idle/profile-switch
- [ ] **APP-18** `HIGH` (Map 5) — 2176-regelig god-component met `usePlaybackClock()` op root-niveau re-rendert hele QAM op elke tick
- [ ] **APP-19** `HIGH` (Map 5) — Ontbrekende `try/catch`/rollback op optimistische toggles; multi-step skip gooit `>1` stappen weg; verlopen `qrUrl` nooit gewist na login
- [ ] **APP-20** `HIGH` (Map 5) — Index-koppeling LRC/Klyric veroorzaakt desync; karaoke onderdrukt romanisatie; stale Canvas-video bij trackwissel; `spectrumReason` blijft hangen; stale `handleSeekDelta`; ongememoïseerde $O(Ntimes M)$ lyric-parse op ...
- [ ] **APP-21** `HIGH` (Map 5) — Dubbele `mousemove`-listeners in `useBurnInGuard`; geen B-knop exit; plain lyrics niet scrollbaar; ontbrekende `Focusable`/autoFocus; hardcoded px breekt 800p & 4K
- [ ] **APP-23** `HIGH` (Map 5) — Canvas `<video>` blijft decoderen bij `opacity: 0`/pauze/suspend; permanente `backdropFilter: blur(12px)` blijft actief bij onzichtbare overlay
- [ ] **APP-24** `HIGH` (Map 5) — `top_right` vs `top-right` mismatch + dubbele `margin: edge`; lyrics-sync stale bij pauze/seek/resume + ongesorteerde LRC-breuk + schokkerige 4s progress-bar
- [ ] **APP-26** `MEDIUM` (Map 5) — `applyLyricsResponse` metadata-bug; `toJamSessionState` te streng; `addEventListener`-leaks (regels 1682, 1871); 11 RPC-handlers zonder `try/catch`; ontbrekende seq-guards; stale `handleToggleMix`/`handleNudgeOffset`/...
- [ ] **APP-27** `MEDIUM` (Map 5) — Push-events zonder poll-epoch; `useQamEventSubscriptions` cleanup-risico; `PinnedPill` dubbele activatie + `blur()`-focusverlies; `backendStop` negeert fouten; ongevalideerde `landing_url` in QR; Voice Search onbereik...
- [ ] **APP-28** `MEDIUM` (Map 5) — `trackUri` negeert `id`; `scrollIntoView` scrollt ancestors; `<video>` pauzeert niet bij pauze/dim; 16 permanente `willChange`-lagen; `useBurnInGuard` mist gamepad-acties; `DeckifyImage` `127.0.0.1`-bypass; `DeckifyEr...
- [ ] **APP-29** `LOW` (Map 5) — Ontbrekende React `key`-props; `toastMsg` blokkeert pointer-events; `escapeCssAttr` mist newlines; `NaN%` in `QamDjInterludeProgress`; mid-file imports & hardcoded Engelse strings; dode `TvTopBarProps`; `syncStatus` w...
- [ ] **FE-FEAT-03** `CRITICAL` (Map 5) — `controllerRef` is een plain object i.p.v. `useRef` -> abort werkt nooit, geen unmount-cleanup
- [ ] **FE-FEAT-04** `CRITICAL` (Map 5) — `parseKlyric` verdubbelt absolute NetEase YRC-timestamps en kapt woorden met haakjes af
- [ ] **FE-FEAT-05** `CRITICAL` (Map 5) — `status?.volume
- [ ] **FE-FEAT-10** `HIGH` (Map 5) — `ArtistsTab` plain `controllerRef` + Load More zonder guard; `DiscoveryTab` `useNewDrops`/`useDiscoveryFeed` abort-races; `LikedSongsTab` audio-features race/NaN + Load More zonder guard
- [ ] **FE-FEAT-11** `HIGH` (Map 5) — Cleaner sluitbaar tijdens mutatie + dubbele undo; Picker tab/search races + geen paging; focus-escape & dubbele cancel-handlers in custom modals
- [ ] **FE-FEAT-12** `HIGH` (Map 5) — Path traversal & onveilige `local-cover://` constructie; `loadLibrary`/`runScan` races & dubbele mount-fetch; geen virtualisatie (DOM-explosie bij 1000+ tracks)
- [ ] **FE-FEAT-13** `HIGH` (Map 5) — `useVirtualListJump` return-waarde weggegooid; Voice Search startup-race, dubbele sessies & geen stop bij unmount; 15–60 Hz `voiceLevel` re-render storm
- [ ] **FE-FEAT-14** `HIGH` (Map 5) — Dubbele delete/create & unhandled rejections; stale audio-features & Smart Shuffle bij playlist-wissel; L2/R2 jump-index mismatch bij filters
- [ ] **FE-FEAT-15** `HIGH` (Map 5) — Geneste `InteractiveRow` in `QueueTab` start playback bij Remove/Reorder + onbereikbare Like/Options; `LyricsTab` 4 Hz full-list re-render, seek negeert `sinkLatencyOffsetMs` & auto-scroll vecht met D-pad; `LRC_TIMEST...
- [ ] **FE-FEAT-16** `HIGH` (Map 5) — `ProgressScrubBar` stale closures + focus-trap + `0/0` NaN; `VolumeBar` geen D-pad; `<video>` mist CEF-cleanup & CDN-allowlist; `DevicesTab` permanente `optimisticVolumes` + `loadDevices` race
- [ ] **FE-FEAT-17** `HIGH` (Map 5) — Onboarding QR-fallback gooit resultaat weg & `handleFinish` maskeert fouten; `StatsTab` geen unmount-cleanup + oude range zichtbaar; `ResetStatsConfirmModal` sluitbaar tijdens `isBusy`
- [ ] **FE-FEAT-18** `HIGH` (Map 5) — `BackupManagerCard` niet-focusbare `<span>` ref, preview-fout schakelt integrity-warning uit, source/preview races; `ChordBindingsCard` stuck `chordRecordingActive`; `AccountsCard` stille delete-fout + dode OAuth-fall...
- [ ] **FE-FEAT-19** `HIGH` (Map 5) — SafeMode omgekeerde destructieve knopvolgorde + ontbrekende `runningDiagnostics`-guard + genegeerde `blocked`-reden; Storage wist Voice models zonder bevestiging + onveilige ID-normalisatie
- [ ] **FE-FEAT-20** `HIGH` (Map 5) — `useEscapeAndRestoreFocus` focus-thrashing; `useSettingsEventListeners` listener-churn + ongedebouncede sliders + `onPhase21` zonder rollback; 2637-regel god-file met ontbrekende `try/catch` en voorbarige toasts
- [ ] **FE-FEAT-21** `HIGH` (Map 5) — Dubbele kliktoon per tap + oscillator-lek + side-effect in updater + native range-slider; `GameEqModal` preview/save/discard race; `SoundtracksTab` geen rollback + side-effect in updater; `EQ_OVERRIDE_OPTIONS` mist `"...
- [ ] **FE-FEAT-22** `HIGH` (Map 5) — Latency Calibration stuk in zoekresultaten; `binaryPath` synct nooit + RPC per toetsaanslag; `ha_mqtt_port` onbewerkbaar + default topic-mismatch (`deckify/state` vs `deckify/events`); `WolSettingsCard` wist form bij ...
- [ ] **FE-FEAT-23** `MEDIUM` (Map 5) — `AlbumsTab` module-level abort; ontbrekende `onCancelButton` in detail-views; `AudioFeaturesFilterModal` `clamp(NaN)`; `DiscoveryTab` `startIdx`-mismatch & `refreshFocused` re-renders; `LikedSongsTab` ongememoïseerde ...
- [ ] **FE-FEAT-24** `MEDIUM` (Map 5) — `DevicesTab` WoL zonder MAC/IP/port-check; `NowPlayingTab` achterlopende chapters; `QueueTab` refs niet opgeruimd; `Onboarding` Flatpak race/`NaN%`; `StatsTab` onbewaakte `play_count`; `LyricsTab` dubbele `setSetting`...
- [ ] **FE-FEAT-25** `LOW` (Map 5) — `stripHtmlTags` decodeert ná strip; `??` i.p.v. `
- [ ] **SH-01** `CRITICAL` (Map 5) — Multi-gamepad thrashing (controller 1 reset controller 0) & stuck disarmed trigger door ontbrekende `vgp_onbuttonup`
- [ ] **SH-06** `HIGH` (Map 5) — rAF-race op `scrollToIndex`, pinned items buiten DOM-volgorde, `getItemKey` crash bij krimpende `items`
- [ ] **SH-07** `HIGH` (Map 5) — Geneste `<Focusable>`/`<InteractiveRow>`, $O(Ntimes V)$ array-allocatie elke render & off-by-one `startIdx` bij ontbrekende URI
- [ ] **SH-08** `HIGH` (Map 5) — Niet-atomische 2-staps folder-move (verweesde playlists) + ontbrekende mutatie-locks & `try/catch` in beide modals
- [ ] **SH-09** `HIGH` (Map 5) — Post-seek suppression slikt `trackId`/`isPlaying`-wijzigingen door; `setInterval`-lek & StrictMode-breuk; `startTicker()` reset elke 1.5s
- [ ] **SH-10** `HIGH` (Map 5) — Overlappende 1.5s-polls zonder in-flight/unmount/gen-guard; impure `setStatus`-updaters corrumperen `authoritativeRef` tijdens optimistic intent
- [ ] **SH-11** `HIGH` (Map 5) — Stale `startGrabIndexRef`/`preGrabSnapshotRef` & ontbrekende error-rollback bij reject; stale fetch race & unmount-leak in `useFeatureStatuses`
- [ ] **SH-12** `HIGH` (Map 5) — Permanente 60fps rAF-loop zelfs als `enabled=false`/`suppressed=true` + listener-leak bij throwing `Unregister`; stale `focusedIndexRef.current` return
- [ ] **SH-13** `HIGH` (Map 5) — Onopgevangen canvas taint (`SecurityError`), circulaire hue-bug (`0°`+`360°` -> cyaan i.p.v. rood), `NaN` CSS-kleuren; `chime.ts` hergebruikt `closed` `AudioContext`, async `resume()` audio-burst & ontbrekende disconn...
- [ ] **SH-15** `MEDIUM` (Map 5) — `imagePipeline` sync-throw slot-lek & onbegrensde RAM-cache; `InteractiveRow` dubbele fire + `style` overschrijft focus; `DeckifyImage` `fallback` vóór `isLoading`; `CollectionActionModal`/`TrackActionModal`/`FolderPi...

## Phase 50 — Testsuite-Herbouw, CI-Gates, Docs & Site-Sync (16 items)

- [ ] **TEST-04** `CRITICAL` (Map 5) — 0 echte E2E-tests: 36 statische file-greps, 36 pure tautologieën (0 regels productiecode geraakt), 80 gemockte Python-unittests
- [ ] **TEST-05** `CRITICAL` (Map 5) — VCR-tests testen kale `urllib.request.urlopen` i.p.v. Deckify's eigen HTTP-clients en skippen stil zonder `vcrpy`
- [x] **TEST-06** `CRITICAL` (Map 5) — Kill-switch test checkt altijd `GeneralCategory` (`0` matches); `invokeValidated` fuzz-test negeert `untrusted` (test 100× `null`); `SettingsTab` listener-cleanup test gooit cleanup weg en assert niets
- [ ] **TEST-07** `HIGH` (Map 5) — 876 patches op interne `._private`-attributen + `test_century_coverage.py` (692r) pure coverage-padding met assertion-loze branch-hits
- [ ] **TEST-08** `HIGH` (Map 5) — Python CI-coverage sluit `features`, `integrations`, `rpc` & `main.py` uit (19 modules met 0 tests); Vitest sluit 4 van 6 `src/`-lagen uit (62/117 bestanden zonder unit-test, 74/172 `rpcClient`-methodes ongetest)
- [ ] **TEST-09** `HIGH` (Map 5) — Negeert `flags: ["_root"]` en `subprocess`/security; geen file-size budgets (god-files tot 3471r); geen import-layering; ESLint-regels op `"warn"` zonder `--max-warnings=0`
- [x] **TEST-10** `HIGH` (Map 5) — 52 echte `time.sleep`/`asyncio.sleep` calls in Python zonder fake clock; 47 FE-tests mocken `react` handmatig (index-gebaseerde state-hacks, geen DOM/RTL)
- [x] **TEST-11** `HIGH` (Map 5) — `.tsx`-test in Python-map valt buiten `tsc` en `eslint`
- [x] **TEST-12** `MEDIUM` (Map 5) — 21 cross-test `from test_token_refresh import main` imports; `sys.modules`/`sys.path` mutaties; 7 no-assert tests + 2 stale `skipTest`s + 1 unawaited `AsyncMock`; dubbele/verweesde FE-tests (`src/chords.test.ts`, `ste...
- [ ] **TEST-13** `LOW` (Map 5) — Verouderde testnaam; hardcoded manifest-mock; 3188-regelige `SettingsTab.test.tsx`; top-level `console.log` in `fuzz.test.ts`
- [ ] **OPS-09** `HIGH` (Map 5) — Verkeerde verplichte CI-checknaam (`Python Unit Tests` -> `Python Verification Pyramid`); `SECURITY.md` vermeldt `v0.2-beta` & misleidende `_root`-claim; verouderde interne AI/GSD-bestanden in publieke repo-root
- [ ] **OPS-10** `MEDIUM` (Map 5) — Top-level `security-events: write`; ongepinde pip/cargo CI-tools; non-blocking Codacy (`2147483647`); beperkte Bandit/Semgrep & geen ShellCheck; `--max-warnings=122`; `.coveragerc` schakelt `fail_under=95` uit; volled...
- [x] **OPS-11** `MEDIUM` (Map 5) — Zwakke checksum/URL-check & ontbrekende `set -u`/traps in `install.sh`; `..`-traversal & verweesde `librespot` in `uninstall.sh`; `pipefail`-crash & hardcoded `deck:deck` in `deploy.sh`; hardcoded privé-LAN-IP `192.16...
- [ ] **OPS-12** `MEDIUM` (Map 5) — `site/index.html` root-fallback & dode `plugin.json`-check; `check_test_parity.py` mist `tests/*.test.tsx`, telt `it.skip` mee & heeft oude Phase 37 baseline; `bench_suite.py` meet dummy `base64` & skipt stil; bundle-...
- [ ] **OPS-13** `MEDIUM` (Map 5) — `site/index.html` mist CSP, gebruikt inline `onclick`/`innerHTML` & adverteert dode "Web Dashboard"; kapot `unittest`-commando i.p.v. `pytest`; Node 20 vs 22; fantoomreferenties naar `spotifyd`; `CHANGELOG.md` mist `0...
- [ ] **OPS-14** `LOW` (Map 5) — Node 20 vs 22 & geneste `__pycache__` in release; `@rollup/rollup-linux-x64-musl` drift; legacy `moduleResolution: node`; `.pyc` in `scripts/`; ontsnapte pipes/CRLF in `generate_licenses.py`; `rel="noopener"` zonder `...

## Phase 51 — Deferred `v0.9.0-beta.1` UAT & Verification Closure (8 items)

- [ ] **DEF-01** `HIGH` (Phase 42) — Complete `42-UAT.md` (2 pending scenarios — Audio DSP 2.0, BT profiles & Smart Ducking)
- [ ] **DEF-02** `HIGH` (Phase 44) — Complete `44-UAT.md` (2 pending scenarios — TV immersion, Canvas, Pocket Mode & ecosystem)
- [ ] **DEF-03** `HIGH` (Phase 45) — Complete `45-UAT.md` (1 pending scenario — Safe Mode Recovery & Layout Portability)
- [ ] **DEF-04** `MEDIUM` (Phase 39) — Resolve `39-VERIFICATION.md` (`human_needed` — UI/UX Revamp & Settings Overhaul)
- [ ] **DEF-05** `MEDIUM` (Phase 41) — Resolve `41-VERIFICATION.md` (`human_needed` — Playlist Studio, Discovery, Lyrics & Podcasts)
- [ ] **DEF-06** `MEDIUM` (Phase 42) — Resolve `42-VERIFICATION.md` (`human_needed` — Audio DSP 2.0 & Bluetooth Profiles)
- [ ] **DEF-07** `MEDIUM` (Phase 44) — Resolve `44-VERIFICATION.md` (`human_needed` — TV Immersion, Canvas, Pocket Mode & Ecosystem)
- [ ] **DEF-08** `MEDIUM` (Phase 45) — Resolve `45-VERIFICATION.md` (`human_needed` — Safe Mode Recovery & Layout Portability)

## Phase 46 Follow-Ups (Tracked for Phases 48–51)

- [ ] **P46-FU-01** `MEDIUM` (from `DOM-05` / Phase 46-01) — Add snapshot-update API to `storage` so a mid-batch DELETE failure in `clean_playlist_tracks` trims un-deleted items from the saved undo snapshot (target: Phase 49)
- [ ] **P46-FU-02** `HIGH` (from `FE-CORE-10` / Phase 46-02 `D-06`) — Migrate the remaining 131 `invokeOk` bypasses to validated RPC schemas (target: Phase 48/49)
- [ ] **P46-FU-03** `MEDIUM` (from Phase 46 closeout) — Complete live Steam Machine deploy/CDP check for Phase 46 fixes, promote `46-VALIDATION.md` from `draft` (`/gsd-validate-phase 46`), and run `/gsd-secure-phase 46` (target: Phase 50/51)

*(Note: `tests/unit/test_features.py` needing `PYTHONPATH=tests/unit` due to bare `from test_token_refresh import main` is already tracked under **TEST-12** in Phase 50; repo `SECURITY.md` sync is already tracked under **OPS-09** in Phase 50.)*

---

## Traceability Matrix (Per Phase)

| Phase | Focus | Count |
|---|---|---:|
| Phase 46 | Stop de Bloeding: Kritieke Data-Loss, Shutdown, Loops & Release-Integriteit | 27 |
| Phase 47 | Security & `_root`-Hardening (Backend, Frontend, Scripts & Supply-Chain) | 57 |
| Phase 48 | Contract-, Codegen- & i18n-Unificatie (Single Source of Truth) | 30 |
| Phase 49 | Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits | 142 |
| Phase 50 | Testsuite-Herbouw, CI-Gates, Docs & Site-Sync | 16 |
| Phase 51 | Deferred `v0.9.0-beta.1` UAT & Verification Closure | 8 |
| **Total** | **100% coverage of audit report + deferred items** | **280** |
