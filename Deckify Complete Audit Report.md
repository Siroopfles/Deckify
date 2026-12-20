# Deckify — Volledig Principal-Level Code Audit Rapport

**Repository:** `siroopfles/deckify` (SteamOS / Decky Loader Spotify & Local Music Plugin) **Versie:** `0.8.0-beta.6` (branch `gsd/phase-45.1-address-tech-debt-v0-9-0-beta-1-tv-lyrics-metadata-cleanup`) **Scope:** Volledige, bestand-voor-bestand audit over alle 12 mappen van de codebase (Python backend, RPC-laag, integraties, domeinen, features, contracten, React/TypeScript frontend, i18n/shared, testsuites, scripts, CI/CD, configs en documentatie).

## Executive Summary

Deckify is een ambitieuze, feature-rijke SteamOS/Decky Loader-plugin met een duidelijke domeinscheiding (`core`, `rpc`, `integrations`, `domains`, `features`, `contracts`, `src/core`, `src/app`, `src/features`, `src/shared`). Onder die structuur schuilen echter **systemische risico's** in vier kerndomeinen:

1. **Privilege- & Security-oppervlak in `root`\-context:** Decky Loader draait Python-backends als `root`. Toch start Deckify `librespot` (een netwerk-daemon met `--onevent` shell-script) als `root`, laat `install_voice_binary(url, sha256)` willekeurige binaries downloaden en `chmod 0o755` geven, gebruikt `subprocess` op 15+ plekken ongekwalificeerde binary-namen (`systemctl`, `pactl`, `busctl`, `openssl`, `flatpak`) zonder `SAFE_PATH`, en valideert bestands-/opslagpaden (`offline_storage_path`, `add_local_music_folder`, `shortcuts.vdf` `icon_path`, `local_player.py`) onvoldoende tegen symlinks, path traversal en Flatpak sandbox-escapes.  
2. **Stille datacorruptie & concurrency-races:** `factory_reset()` laat OAuth-tokens in RAM en processen actief; `_save_settings_impl()` schrijft platte v1-JSON en veroorzaakt een eindeloze migratieloop; `clean_playlist_tracks()` / `undo_playlist_clean()` kunnen honderden tracks permanent verliezen bij gedeeltelijke batch-fouten; OAuth token-refresh racet met account-switching; en meerdere SQLite/JSON-schrijfpaden missen locks of draaien synchroon op de `asyncio` event loop.  
3. **Frontend- & Contract-drift:** De 3-way contractketen (JSON schemas ↔ Python ↔ TypeScript) vertoont ernstige drift (verkeerde RPC-signatures, ontbrekende velden, `snake_case`/`camelCase`\-mismatches). In React/TypeScript veroorzaken ongeguarde `useEffect`\-loops, lekkende timers/listeners en ongevalideerde `data:`/URL-injecties stabiliteits- en UI-problemen op de Steam Deck.  
4. **Schijnzekerheid in tests & CI/CD:** De testsuite (184 bestanden, 2.031 tests) bevat tests die op verouderde/geïnventeerde mocks leunen, kritieke root/security/concurrency-paden niet dekken, en een CI-pipeline met supply-chain risico's (ongepinde Actions, onvolledige checks).

## Repo Health Score (1–10)

| Categorie | Score | Toelichting |
| :---- | :---: | :---- |
| Bugs, Edge Cases & Stabiliteit | **4,5 / 10** | Kritieke bugs in playlist-cleaner/undo, OAuth token-races, `factory_reset`, suspend/resume (beide dood op Linux), `local_player` handoff en frontend state-races. |
| Security & Privacy | **3,5 / 10** | Meerdere `root`\-context risico's (`librespot` als root, `install_voice_binary` RCE-primitief, `PATH`\-hijacking, Flatpak `--filesystem=/`, OAuth CSRF/XSS, SSRF/DNS rebinding, unredacted `decky.logger`). |
| Architectuur & Codekwaliteit | **6,0 / 10** | Goede high-level domeinindeling en contract-opzet, maar sterke drift tussen lagen, god-functions (400–1400 regels), en forse DRY-duplicatie. |
| Performance & Schaalbaarheid | **5,0 / 10** | Veel synchrone disk-, sysfs- en SQLite-I/O direct op de `asyncio` event loop, N+1 API/CDP-watervallen, en React re-render cascades in `TvSplitView` & `QuickAccessMenu`. |
| Config, Build & CI/CD | **5,0 / 10** | Werkende build/release-pipelines, maar ongepinde GitHub Actions, ontbrekende security/contract-gates en drift in root-configs & scripts. |
| Tests & Betrouwbaarheid | **4,5 / 10** | Grote hoeveelheid tests (2.031), maar hoge mock-koppeling, ontbrekende integratie-/concurrency-/security-dekking en blinde vlekken op de gevaarlijkste codepaden. |
| Documentatie & DX | **6,0 / 10** | Uitgebreide docs en i18n-structuur, maar verouderde architectuurclaims, ontbrekende/afwijkende vertaalsleutels en site-security/metadata-issues. |
| **Totaal (Gewogen Gemiddelde)** | **4,9 / 10** | **Functioneel rijk, maar niet veilig of stabiel genoeg voor een 1.0-release zonder eerst Fase 1 en Fase 2 van het actieplan op te lossen.** |

## Map 1 — `main.py` & `py_modules/core/` (incl. `migrations/`)

### CORE-01 — 23 `SettingsV2`\-keys ontbreken in `DEFAULT_SETTINGS`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/core/config.py:118-227`, `796-813`, `816-825`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `V1_TO_V2_MAP` bevat 131 keys, maar `DEFAULT_SETTINGS` definieert er slechts 108\. De 23 ontbrekende keys zijn: `audio_features_badges_enabled`, `audio_features_external_fallback`, `audio_features_key_format`, `audio_latency_offset_ms`, `auto_mute_action`, `auto_mute_on_overlay`, `auto_pause_on_sink_loss`, `bluetooth_audio_profiles`, `cutscene_action`, `cutscene_auto_pause_enabled`, `cutscene_duck_pct`, `cutscene_hold_ms`, `cutscene_resume_ms`, `cutscene_threshold_db`, `device_name_customized`, `eq_preamp_db`, `eq_preamp_mode`, `lyrics_karaoke_enabled`, `lyrics_translation_enabled`, `normalisation_gain_type`, `onboarding_completed`, `sink_latency_offsets`, `ui_language`.  
- **Impact:** Bij eerste start (`settings.json` bestaat niet) ontbreken deze 23 keys in `plugin._settings`, en `set_setting_value()` geeft `default_val = None` door aan `_clamp_with_field_meta()`, waardoor fallback-/type-clamping en reset-naar-default stuklopen.  
- **Concrete fix:** Synchroniseer `DEFAULT_SETTINGS` met de defaults uit `SETTINGS_DOMAIN_CLASSES` (single source of truth) of vul alle 23 ontbrekende keys expliciet aan in `DEFAULT_SETTINGS`.

### CORE-02 — `factory_reset()` roept niet-bestaande `_stop_librespot` aan en laat OAuth-tokens in RAM staan

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/core/privacy.py:181-188`, `268-271`  
- **Categorie:** Security & Privacy / Bugs  
- **Oorzaak:** Regel 181 zoekt `getattr(plugin, "_stop_librespot", None)`, maar de daadwerkelijke methoden op `Plugin` heten `stop_librespot` / `_kill_librespot` (en `stop_spotify_client` / `_kill_spotify_client`). Daarnaast reset regel 270 enkel `plugin._tokens = {}`, terwijl `Plugin` en `lifecycle_orchestrator.py:137-139` tokens opslaan in `plugin._access_token`, `plugin._refresh_token` en `plugin._token_expires_at`.  
- **Impact:** Na een factory reset blijven `librespot` / Spotify Client actief doorlopen en blijven actieve OAuth-tokens in RAM staan (`get_status()` blijft `"authenticated": True` teruggeven).  
- **Concrete fix:**

```py
for stop_attr in ("stop_librespot", "_kill_librespot", "stop_spotify_client", "_kill_spotify_client"):
    stop_fn = getattr(plugin, stop_attr, None)
    if callable(stop_fn):
        res = stop_fn()
        if inspect.isawaitable(res):
            await res
plugin._settings = copy.deepcopy(DEFAULT_SETTINGS)
plugin._tokens = {}
plugin._access_token = None
plugin._refresh_token = None
plugin._token_expires_at = 0
```

### CORE-03 — `_save_settings_impl()` schrijft platte v1 JSON en triggert eindeloze v1→v2 migratieloop

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/core/config.py:831-840` vs. `748-754`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `_save_settings_impl()` schrijft `payload` als platte v1-dict zonder `"schema_version": 2` en zonder conversie via `flat_to_v2()`. Bij de volgende start ziet `load_settings_v2()` (regel 748\) dat `saved.get("schema_version") != 2` en draait telkens opnieuw `migrate_v1_to_v2()`.  
- **Impact:** Elke save+herstart herschrijft `settings.json`, triggert onnodige migratie-I/O en maakt schema-v2-validatie bij opslag effectief dood.  
- **Concrete fix:** Converteer in `_save_settings_impl()` naar v2 met `sanitize_v2_settings(payload) if payload.get("schema_version") == 2 else flat_to_v2(payload)` voordat `atomic_write_json(target_file, v2_payload, mode=0o600)` wordt aangeroepen.

### CORE-04 — `_allowed_cache_roots()` neemt `settings_dir` op als verwijderbare cache-root

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/core/storage.py:613-621`, `py_modules/core/lifecycle_orchestrator.py:112-115`  
- **Categorie:** Security & Privacy / Data Loss  
- **Oorzaak:** `_init_storage()` instantieert `StorageService(os.path.join(settings_dir, "deckify.db"), ...)` zonder `cache_root`. In `_allowed_cache_roots()` valt `else:` terug op `Path(self._db_path).resolve().parent`, wat de volledige `settings_dir` is (met `settings.json`, `tokens.json`, `profiles.json`, `deckify.db`).  
- **Impact:** `_is_safe_cache_file()` en `_unlink_if_exists()` staan verwijdering toe van kritieke configuratie-, token- en databasebestanden zodra een `cache_index.file_path`\-entry naar `settings_dir` verwijst.  
- **Concrete fix:** Verwijder de `Path(self._db_path).resolve().parent`\-fallback uit `_allowed_cache_roots()` en sta uitsluitend `CACHE_DIR` en een expliciet meegegeven `self._cache_root` toe.

### CORE-05 — Secret-redactie in `setup_logging()` wordt nooit toegepast op `decky.logger`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/core/logging.py:105-134`, `py_modules/core/lifecycle_orchestrator.py:45-48`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** `setup_logging(log_dir)` koppelt `RedactingFilter`, `CorrelationIdFilter` en `RedactingFormatter` standaard alleen aan `logging.getLogger("deckify")`. De volledige codebase logt echter via `decky.logger`.  
- **Impact:** Alle logs via `decky.logger` missen secret-redactie (OAuth-tokens, Bearer headers, `code_verifier`, HA-wachtwoorden) en correlation IDs.  
- **Concrete fix:** Koppel `RedactingFilter()` aan `decky.logger` én aan alle bestaande handlers op `decky.logger` tijdens `setup_logging()`.

### CORE-06 — `CircuitBreaker.record_failure()` kan `OverflowError` gooien bij aanhoudende fouten

- **Ernst:** `MEDIUM`  
- **Bestand & Regels:** `py_modules/core/circuit_breaker.py:117-119`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `raw = self.base_cooldown_s * (2 ** max(0, self._failures - 1))` begrenst de exponent niet voordat er met `float` wordt vermenigvuldigd. Bij `self._failures > 1024` crasht dit met `OverflowError`.  
- **Impact:** Bij langdurige offline/outage-periodes crasht de circuit breaker zelf in plaats van `max_cooldown_s` te retourneren.  
- **Concrete fix:** Begrens de exponent: `exponent = min(max(0, self._failures - 1), 30)`.

### CORE-07 — SQLite `PRAGMA table_info({table_name})` identifier-injectie (3 plekken)

- **Ernst:** `MEDIUM`  
- **Bestand & Regels:** `py_modules/core/db.py:49-51`, `py_modules/core/storage.py:124-126`, `py_modules/core/migrations/v3.py:16-18`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** `conn.execute(f"PRAGMA table_info({table_name})")` interpoleert `table_name` direct zonder identifier-validatie.  
- **Impact:** SQL-injectieprimitief zodra een dynamische of externe tabelnaam wordt doorgegeven.  
- **Concrete fix:** Valideer `table_name` strikt tegen `^[A-Za-z_][A-Za-z0-9_]*$` en quote als `PRAGMA table_info("{table_name}")`.

### CORE-08 — Unlocked check-then-act in `require_conn()` / `_require_conn()` (TOCTOU race)

- **Ernst:** `MEDIUM`  
- **Bestand & Regels:** `py_modules/core/db.py:118-123`, `py_modules/core/storage.py:154-159`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Zowel `SqliteDatabase.require_conn()` als `StorageService._require_conn()` lezen `self._conn` en `self._initialized` buiten `self._lock`.  
- **Impact:** Gelijktijdige `close()` op een andere thread leidt tot `RuntimeError` of `sqlite3.ProgrammingError: Cannot operate on a closed database`.  
- **Concrete fix:** Wikkel de volledige check-and-init in `with self._lock:`.

### CORE-09 — `settings_rpc.py` lekt ruwe `str(e)` in 14 brede `except Exception`\-blokken

- **Ernst:** `MEDIUM`  
- **Bestand & Regels:** `py_modules/core/settings_rpc.py:453-455, 502-504, 520-522, 981-983, 993-995, 1023-1025, 1035-1037, 1057-1059, 1092-1094, 1149-1151, 1169-1171, 1186-1188, 1195-1197, 1204-1206`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** 14 RPC-handlers vangen `Exception as e` en retourneren direct `{"ok": False, "error": str(e)}`, waarmee ze de centrale redactie van `@rpc_safe` omzeilen.  
- **Impact:** Interne bestandspaden, OS-/SQLite-foutmeldingen of gevoelige parameters lekken ongefilterd naar de frontend.  
- **Concrete fix:** Laat `@rpc_safe` uitzonderingen afhandelen of retourneer een generieke foutcode (bijv. `"operation_failed"`).

### CORE-10 — `_uninstall` laat `TaskSupervisor` en achtergrondtaken actief draaien na `_close_storage()`

- **Ernst:** `MEDIUM`  
- **Bestand & Regels:** `main.py:342-346`, `py_modules/core/lifecycle_orchestrator.py:255-266, 279-292`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `Plugin._uninstall()` roept `teardown_plugin_subsystems(..., include_supervisor_and_timers=False)` aan, waardoor `_supervisor.shutdown()` en achtergrondtaken worden overgeslagen terwijl `_close_storage()` wél draait.  
- **Impact:** Achtergrondtaken (`cache_eviction`, `periodic_watchdog`) blijven draaien tegen een gesloten SQLite-verbinding tijdens uninstall.  
- **Concrete fix:** Geef in `main.py:345` `include_supervisor_and_timers=True` mee zodat alle taken vóór `_close_storage()` stoppen.

## Map 2 — `py_modules/rpc/`

### RPC-01 — `_get_soundtrack_manager()` overschrijft `_bt_profile_manager` en `_cutscene_detector` bij elke aanroep

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/rpc/ecosystem_mixin.py:60-65`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Regels 63–64 (`self._bt_profile_manager = BluetoothProfileManager(self)` en `self._cutscene_detector = CutsceneDetector(self)`) staan buiten het `if not getattr(self, "_soundtrack_manager", None):`\-blok.  
- **Impact:** Elke aanroep van `_get_soundtrack_manager()` vernietigt de actieve `BluetoothProfileManager` en vervangt `CutsceneDetector` zonder `.stop()` op de vorige instantie (gelekte PipeWire-monitoring/taken).  
- **Concrete fix:** Verwijder regels 63–64 uit `_get_soundtrack_manager()`; beide managers worden al in `Plugin.__init__()` (`main.py:238-239`) geïnitialiseerd.

### RPC-02 — `install_voice_binary(url, sha256)` staat download & `chmod 0o755` van willekeurige binaries toe (RCE-primitief)

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/rpc/ecosystem_mixin.py:165-173` (i.c.m. `py_modules/features/voice/models.py:126-166, 222-253`)  
- **Categorie:** Security & Privacy (Arbitrary Code Execution)  
- **Oorzaak:** Zowel `url` als `sha256` worden zonder allowlist direct van de RPC-caller geaccepteerd en doorgegeven aan `install_binary()`, dat het bestand downloadt, `chmod 0o755` zet en atomair wegschrijft naar `CACHE_DIR/voice_bin/whisper-cli`. Omdat de caller beide waarden levert, biedt de SHA-256 check nul authenticiteit.  
- **Impact:** Elke caller met RPC-toegang kan een willekeurig uitvoerbaar bestand installeren als `whisper-cli`, dat vervolgens bij voice search wordt uitgevoerd.  
- **Concrete fix:** Vervang vrije `(url, sha256)`\-parameters door een server-side gepinde allowlist van goedgekeurde release-ID's met vaste HTTPS-URL's en hardcoded SHA-256-hashes.

### RPC-03 — `refresh_local_track_metadata()` crasht gegarandeerd (`TypeError`/`AttributeError`) en wist `cover_key`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/rpc/library_mixin.py:425-463` (i.c.m. `py_modules/features/local_music/metadata.py:58, 684` en `py_modules/core/storage.py:1218`)  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** (1) Regel 441 roept `parse_audio_metadata(clean_path, allowed_roots=roots)` aan terwijl de signature `parse_audio_metadata(audio_path, root_dir="")` is (`TypeError`). (2) Geen `if meta is None:`\-check. (3) Regel 451 gebruikt `meta.track_no` i.p.v. `meta.track_number` (`AttributeError`) en sleutel `"track_no"` i.p.v. `"track_number"`. (4) Regel 455 zet `"cover_key": None`, wat bestaande albumhoezen wist.  
- **Impact:** De RPC faalt altijd met een exception; zelfs na reparatie van de signature gaan tracknummer en albumhoes verloren.  
- **Concrete fix:** Roep `parse_audio_metadata(clean_path, root_dir=containing_root)` aan, controleer `if meta is None:`, gebruik `"track_number": meta.track_number`, en behoud de bestaande `cover_key` uit SQLite.

### RPC-04 — `enter_pocket_mode()` leest verkeerd attribuut `_active_app_id` i.p.v. `_active_game_app_id`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/rpc/ecosystem_mixin.py:197-209` (i.c.m. `py_modules/features/soundtrack.py:77`)  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Regel 201 leest `bool(getattr(sm, "_active_app_id", None))`, maar `SoundtrackManager` slaat de actieve game op in `self._active_game_app_id`.  
- **Impact:** `is_game_running` is altijd `False`, waardoor Pocket Mode de beveiliging tegen schermdimming tijdens een actieve game omzeilt.  
- **Concrete fix:** Wijzig naar `is_game_running = bool(getattr(sm, "_active_game_app_id", None))`.

### RPC-05 — `get_track_canvas()` roept niet-bestaande `pg.get_status()` aan i.p.v. `pg.get_status_dict()`

- **Ernst:** `MEDIUM`  
- **Bestand & Regels:** `py_modules/rpc/playback_mixin.py:195-200` (i.c.m. `py_modules/features/eco.py:279`)  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Regel 197 checkt `hasattr(pg, "get_status")`, maar `PowerGovernor` definieert uitsluitend `get_status_dict()`.  
- **Impact:** `eco_status` blijft altijd `None`, waardoor Eco Mode Spotify Canvas-video's nooit onderdrukt.  
- **Concrete fix:** Wijzig naar `if pg is not None and hasattr(pg, "get_status_dict"): eco_status = pg.get_status_dict()`.

### RPC-06 — `add_local_music_folder()` valideert pad niet tegen systeemmappen, symlinks of niet-bestaande paden

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/rpc/library_mixin.py:466-480`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** Alleen control-characters worden geweigerd; er is geen check op bestaand pad, directory-type, symlink-resolutie of toegestane roots (`DECK_HOME`, `/run/media`).  
- **Impact:** Door `/` of `/etc` toe te voegen kan de local music scanner het volledige bestandssysteem doorzoeken en omzeilt `is_path_within_roots()` in andere handlers de padbeperking.  
- **Concrete fix:** Resolveer het pad met `Path(os.path.expanduser(path.strip())).resolve(strict=True)` en sta alleen bestaande directories onder `Path(DECK_HOME).resolve()` of `Path("/run/media").resolve()` toe.

### RPC-07 — 27 brede `except Exception`\-blokken lekken ruwe `str(e)` naar RPC-callers (incl. `save_ha_secrets`)

- **Ernst:** `MEDIUM`  
- **Bestand & Regels:** `py_modules/rpc/ecosystem_mixin.py` (19×, o.a. 112-113, 282-283 `save_ha_secrets`, 344-345), `py_modules/rpc/library_mixin.py` (5×: 513-515, 531-533, 539-541, 557-559, 568-570), `py_modules/rpc/playback_mixin.py` (3×: 206-207, 320-322, 340-342)  
- **Categorie:** Security & Privacy  
- **Oorzaak:** Ondanks `@rpc_safe` vangen deze 27 handlers `Exception` lokaal af en retourneren ruwe `str(e)`.  
- **Impact:** Interne paden, netwerkfouten of mogelijke secret-fragmenten lekken ongefilterd naar de frontend.  
- **Concrete fix:** Verwijder redundante lokale `try/except Exception` zodat `@rpc_safe` fouten gestructureerd en geredacteerd afhandelt, of gebruik vaste foutcodes.

### RPC-08 — Blokkerende synchrone SQLite/disk-I/O op de asyncio event loop in `SettingsRpcMixin`

- **Ernst:** `LOW`  
- **Bestand & Regels:** `py_modules/rpc/settings_mixin.py:230, 238, 312, 318, 349, 382`  
- **Categorie:** Performance & Schaalbaarheid  
- **Oorzaak:** `get_cache_usage`, `clear_all_cache`, `remove_profile`, `rename_profile` en `link_profile_to_steam_user` roepen synchrone `storage.*` / `pm.*`\-methoden direct aan zonder `await _exec(...)`.  
- **Impact:** Blokkeert de event loop tijdens cache-opruiming of profielmutaties.  
- **Concrete fix:** Offload via `await _exec(...)`.

### RPC-09 — Ongevalideerde `sink_key` en ongevangen `OverflowError` in `set_sink_latency_offset()`

- **Ernst:** `LOW`  
- **Bestand & Regels:** `py_modules/rpc/audio_mixin.py:201-221`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `int(round(float(offset_ms)))` vangt geen `OverflowError` (`"inf"`), en `sink_key` heeft geen lengte-, teken- of dict-groottebeperking.  
- **Impact:** Crash bij `inf`\-input en onbegrensde groei van `settings.json`.  
- **Concrete fix:** Controleer `math.isfinite(val)` en begrens `sink_key` (max 128 tekens) en max 64 entries.

### RPC-10 — Gedupliceerde ongebruikte import-boilerplate (\~40+ `# noqa: F401` per mixin)

- **Ernst:** `LOW`  
- **Bestand & Regels:** `py_modules/rpc/audio_mixin.py:5-51`, `ecosystem_mixin.py:5-52`, `library_mixin.py:5-53`, `playback_mixin.py:5-69`, `settings_mixin.py:5-51`  
- **Categorie:** Architectuur & Codekwaliteit  
- **Oorzaak:** Restant van de extractie uit `main.py`.  
- **Impact:** Verhoogde startup-koppeling en risico op circulaire imports.  
- **Concrete fix:** Verwijder alle ongebruikte imports per mixin.

## Map 3 — `py_modules/integrations/` (Spotify, Images, Steam, CDP, MPRIS)

### INT-01 — OAuth CSRF-bypass wanneer `_oauth_state` `None` is

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/integrations/spotify/oauth_server.py:168-173, 185`  
- **Categorie:** Security & Privacy (OAuth CSRF & PKCE)  
- **Oorzaak:** `_handle_oauth_callback` controleert `state` alleen `if self._oauth_state is not None:` en geeft `self._pkce_verifier` zonder `None`\-check door aan `_spotify_token_request`.  
- **Impact:** Directe aanroep naar `/callback?code=...` vóór `/auth` (of na reset) omzeilt OAuth CSRF-protectie (login CSRF / account fixation).  
- **Concrete fix:** Eis dat zowel `self._oauth_state` als `self._pkce_verifier` niet-leeg zijn voordat de `secrets.compare_digest`\-verificatie slaagt; retourneer anders HTTP 400 `"No active OAuth flow."`.

### INT-02 — Unescaped HTML (XSS) en interne foutlekkage in `_send_http_response`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/integrations/spotify/oauth_server.py:384-386, 159, 245, 301`  
- **Categorie:** Security & Privacy (XSS / Information Disclosure)  
- **Oorzaak:** `_send_http_response` bouwt `f"<html><body><h2>{body}</h2></body></html>"` zonder `html.escape()` en krijgt op regels 159/245/301 dynamische foutmeldingen (`f"Error: {e}"`).  
- **Impact:** Reflected/error-based XSS en lekkage van interne Python-exceptions naar LAN-clients.  
- **Concrete fix:** Escape altijd met `escape(str(body), quote=True)` en vervang `f"Error: {e}"` door een generieke foutmelding.

### INT-03 — Cross-account token-corruptie door gescheiden locks (`_ensure_token` vs. `switch_active_profile` vs. `logout_spotify`)

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/integrations/spotify/oauth_server.py:422-504, 515-614, 92-106`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit (Race Condition)  
- **Oorzaak:** `_ensure_token` gebruikt `_token_refresh_lock`, `switch_active_profile` gebruikt `_get_profile_switch_lock`, en `logout_spotify` gebruikt geen lock. Een in-flight refresh van profiel A schrijft na een switch terug naar `pm.get_active_profile_id()` (profiel B) of wist profiel B bij `invalid_grant`.  
- **Impact:** Credentials van profiel A overschrijven profiel B, of een uitgelogde sessie herstelt zichzelf.  
- **Concrete fix:** Gebruik één gedeelde lock voor token-refresh, profielwissel en logout, leg `expected_profile_id` en `expected_refresh` vast vóór de netwerkcall en verifieer ongewijzigde staat na `await`.

### INT-04 — `_CACHE_LOCK` overschreven/geshadowd: lyrics disk-I/O blokkeert alle Spotify API-calls

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/integrations/spotify/client.py:42, 379`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit / Performance  
- **Oorzaak:** `_CACHE_LOCK = threading.Lock()` op regel 42 (voor `_GET_CACHE`/`_INFLIGHT_GETS`) wordt op regel 379 overschreven voor `_LYRICS_CACHE`.  
- **Impact:** Synchrone lyrics disk-I/O binnen `with _CACHE_LOCK:` blokkeert alle Spotify Web API-requests inclusief `PRIORITY_USER` play/pause/volume/seek-commando's.  
- **Concrete fix:** Splits in `_GET_CACHE_LOCK` en `_LYRICS_CACHE_LOCK` en voer disk-I/O buiten de in-memory cache-lock uit.

### INT-05 — Permanente D-Bus stream-desynchronisatie bij malformed headers

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/integrations/mpris/dbus_wire.py:528-545`, `py_modules/integrations/mpris/service.py:499-505`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit (D-Bus Framing)  
- **Oorzaak:** `read_dbus_message_from_stream()` gooit `ValueError` vóór het uitlezen van de body-bytes, waarna `MprisDbusSession.run()` de fout vangt en `continue` uitvoert.  
- **Impact:** Ongelezen payload-bytes blijven in de stream; elke volgende header-read leest midden in de oude payload (permanente error-loop).  
- **Concrete fix:** Sluit de sessie (`break`) direct bij elke `(struct.error, ValueError)` op de byte-stream.

### INT-06 — Unhandled `IndexError` en `RecursionError` in `DbusUnmarshaller.read()` crashen MPRIS reader loop

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/integrations/mpris/dbus_wire.py:185-236, 239-247, 411-414`, `py_modules/integrations/mpris/service.py:503-505`  
- **Categorie:** Security & Stabiliteit (DoS)  
- **Oorzaak:** Lege variant-signature `""` veroorzaakt `IndexError` op `sig[0]`; diep geneste signatures (`"a" * 1000 + "y"`) veroorzaken `RecursionError`. Beide vallen langs `except (struct.error, ValueError)` heen.  
- **Impact:** Eén malformed lokaal D-Bus bericht crasht de MPRIS-integratie permanent.  
- **Concrete fix:** Valideer dat variant-signatures exact 1 compleet type bevatten (niet leeg) en handhaaf `MAX_CONTAINER_DEPTH = 64`.

### INT-07 — Blocking `subprocess.Popen.wait(timeout=2.0)` op event loop \+ zombie-processen in MPRIS

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/integrations/mpris/service.py:732-741, 777-781, 788-798`  
- **Categorie:** Performance & Stabiliteit  
- **Oorzaak:** `_stop_mpris_proxy()` roept synchroon `self._proxy_proc.wait(timeout=2.0)` aan op de asyncio event loop; na `kill()` op zowel `_proxy_proc` als `_worker_proc` wordt nooit gewacht (`wait()`).  
- **Impact:** Tot 2 seconden event-loop freeze en zombie-processen.  
- **Concrete fix:** Gebruik `asyncio.create_subprocess_exec` voor `_proxy_proc` en `await asyncio.wait_for(proc.wait(), timeout=2.0)` ná zowel `terminate()` als `kill()`.

### INT-08 — Socket- en task-leaks bij gefaalde MPRIS `register()` en `MprisDbusSession.close()`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/integrations/mpris/service.py:159-178, 532-540, 714-722`, `py_modules/integrations/mpris/worker.py:31-40`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `_reader_task` start vóór `Hello`/`RequestName`, maar bij falen roepen `_start_inprocess_session` en `_run_worker_main` geen `await session.close()` aan; `close()` mist `await self.writer.wait_closed()`.  
- **Impact:** Gelekte Unix socket file descriptors en wees-reader tasks bij D-Bus herstarts.  
- **Concrete fix:** Roep `await session.close()` altijd aan in het foutpad en voeg `await self.writer.wait_closed()` toe in `close()`.

### INT-09 — MPRIS worker subprocess leak & permanente herstart-blokkade na crash of handshake-fout

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/integrations/mpris/service.py:635-637, 651-701`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Bij handshake-fout wordt `_worker_proc` niet beëindigd; bij worker-EOF blijft `self._running = True` staan zonder reap of `_emit_status()`, waardoor `start()` direct terugkeert op `if self._running: return`.  
- **Impact:** Eén worker-crash breekt MPRIS definitief tot plugin-herstart.  
- **Concrete fix:** Reap `_worker_proc` altijd in de `finally:` van `_read_worker_loop()`, zet `self._running = False` en roep `await self._emit_status()` aan.

### INT-10 — OAuth-server stopt bij elke foutieve `/callback` (LAN DoS) & deadlock-risico op `wait_closed()`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/spotify/oauth_server.py:161-303, 405-408`  
- **Categorie:** Security & Stabiliteit  
- **Oorzaak:** `finally:` stopt de server ook bij 400/invalid state, en roept `await self._oauth_server.wait_closed()` aan vanuit de actieve connection handler.  
- **Impact:** Eén foutieve LAN-request breekt QR-login af; `wait_closed()` in handler kan deadlocken op Python 3.12+.  
- **Concrete fix:** Stop de server uitsluitend na succesvolle callback via een losse `asyncio.create_task(self._stop_oauth_server())`.

### INT-11 — Ongeauthenticeerde LAN-mutatie van `spotify_client_id` & OAuth-lockout via `GET /auth`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/spotify/oauth_server.py:63, 334-349`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** In QR-modus (`0.0.0.0`) accepteert `GET /auth?client_id=...` zonder sessietoken een nieuwe `spotify_client_id`, schrijft deze direct naar schijf en vergrendelt de flow (HTTP 409).  
- **Impact:** Elke LAN-host kan tijdens QR-login de Client ID overschrijven en de gebruiker uitsluiten.  
- **Concrete fix:** Voeg een random per-sessie nonce toe aan de QR-URL, gebruik `POST` met CSRF-token en sla `spotify_client_id` pas op na succesvolle token-exchange.

### INT-12 — Single-flight `_INFLIGHT_GETS` negeert timeout en deelt mutable `Exception` over threads

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/spotify/client.py:257-261`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Returnwaarde van `event.wait(timeout=15.0)` wordt genegeerd (volger krijgt stil `None` terug), en dezelfde `Exception`\-instantie wordt gelijktijdig in meerdere threads ge-raised.  
- **Impact:** Stille `None`\-responses alsof Spotify HTTP 204 gaf en `__traceback__`\-races.  
- **Concrete fix:** Gooi `TimeoutError` als `wait()` `False` geeft en instantieer per volger een nieuwe exception met `from err`.

### INT-13 — Gedeelde mutable cache-dicts en stale GET-write na `PUT`/`POST`/`DELETE`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/spotify/client.py:232-235, 247, 261, 289-299`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Ruwe dict-referenties uit `_GET_CACHE` worden teruggegeven zonder kopie, en een in-flight GET schrijft na een `PUT`/`POST`/`DELETE` zijn oude payload alsnog in de geleegde cache.  
- **Impact:** Cache-corruptie en tot 2s verouderde playback-state na play/pause.  
- **Concrete fix:** Gebruik een generatieteller `_GET_CACHE_GEN` (verhoogd bij mutaties) en retourneer `copy.deepcopy(payload)`.

### INT-14 — Onbegrensde `resp.read()` en onbeveiligde HTTP-redirects (`Authorization`\-forwarding)

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/spotify/client.py:275-288, 750-751, 813-826, 862-863, 887-888`; `py_modules/integrations/spotify/auth.py:25-26`  
- **Categorie:** Security & Privacy / Stabiliteit  
- **Oorzaak:** Standaard `urllib.request.urlopen` volgt redirects zonder `Authorization` te strippen of scheme-downgrades te blokkeren, en `resp.read()` heeft geen byte-limiet.  
- **Impact:** OOM-risico en mogelijk lekken van `Bearer`\-tokens of `refresh_token`/`code_verifier` bij redirects.  
- **Concrete fix:** Schakel redirects uit voor Spotify Auth/API via een custom `HTTPRedirectHandler` en lees altijd begrensd (`MAX_API_RESPONSE_BYTES = 5 MiB`).

### INT-15 — Ontbrekende `context=_API_SSL_CTX` in `_fetch_netease_lyrics`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/spotify/client.py:813, 825`  
- **Categorie:** Security & Privacy / Bugs  
- **Oorzaak:** Beide `urlopen`\-calls in `_fetch_netease_lyrics` missen `context=_API_SSL_CTX`.  
- **Impact:** Afwijkend TLS-beleid en stille fouten op SteamOS/Decky Loader.  
- **Concrete fix:** Geef `context=_API_SSL_CTX` mee aan beide aanroepen.

### INT-16 — Niet-atomische cache-writes en ontbrekende cache-read validatie in `_fetch_spotify_image`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/images/proxy.py:204-223, 238-243`  
- **Categorie:** Security & Privacy / Bugs  
- **Oorzaak:** `.meta` en `.bin` worden niet-atomisch met standaard permissies geschreven, en bij cache-hit worden `content_type` en bestandsgrootte niet gevalideerd.  
- **Impact:** Torn reads, mogelijk ongeldige/gevaarlijke `data:` URIs en onbegrensde RAM-load.  
- **Concrete fix:** Schrijf via `atomic_write_bytes(..., mode=0o600)` (eerst `.bin`, dan `.meta`) en valideer bij hit `content_type in _ALLOWED_IMAGE_TYPES` en grootte `<= _get_max_image_bytes()`.

### INT-17 — Validatie-bypass via `or raw` / `or url.strip()` in image proxy

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/images/proxy.py:264, 274, 311`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** `_proxy_spotify_image_url(raw) or raw` valt bij een afgewezen URL terug op de ongefilterde input.  
- **Impact:** `javascript:`, `file://`, `http://` of vreemde domeinen omzeilen de validatie.  
- **Concrete fix:** Retourneer `_proxy_spotify_image_url(raw)` direct (of `""` bij `None`).

### INT-18 — Ruime domein-allowlist en ontbrekende DNS/IP-validatie (DNS Rebinding / SSRF)

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/images/proxy.py:27-61, 225-229`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** Root-domeinen (`spotify.com`, `steampowered.com`) zijn volledig toegestaan en opgeloste IP's worden niet op `is_global` gecontroleerd.  
- **Impact:** SSRF via DNS rebinding naar loopback/private netwerken of open redirects.  
- **Concrete fix:** Beperk allowlist tot specifieke image-CDN hosts en verifieer `ipaddress.ip_address(ip).is_global` vóór connectie.

### INT-19 — `TRITON_0X42_B0_BITS` overschrijft A, D-pad Up en Trackpad Clicks en dupliceert L5/R5

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/steam/input_watch.py:71-77` (i.c.m. `34-58`)  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `**VALVE_B0_BITS` gevolgd door overrides op keys `7, 8, 17, 18` wist A (1), D-pad Up (9), LPad/RPad Click (20/22) en laat L5 (24) & R5 (26) dubbel gemapt staan.  
- **Impact:** Onbruikbare knoppen en conflicterende L5/R5-events op Steam Controller 2026 / Triton.  
- **Concrete fix:** Definieer `TRITON_0X42_B0_BITS` expliciet zonder `**VALVE_B0_BITS` en test uniekheid van alle waarden.

### INT-20 — Synchrone, ongecachete sysfs-scans op event loop bij elke knopdruk én elke 5s

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/steam/input_watch.py:262-269, 350-379, 434, 451, 472, 486`; `py_modules/integrations/steam/mode.py:84-93`  
- **Categorie:** Performance & Schaalbaarheid  
- **Oorzaak:** `is_emission_allowed()` roept twee keer per knoptransitie synchroon `detect_steamos_mode()` (DRM/power sysfs) aan; `rescan()` doet elke 5s synchrone `glob` \+ `os.open` op de event loop.  
- **Impact:** Event-loop stalls en CPU-pieken bij controller-input.  
- **Concrete fix:** Cache de mode met 5s TTL en voer `discover_devices()` en mode-detectie uit via `asyncio.to_thread()`.

### INT-21 — Ongekwalificeerd `"systemctl"`\-pad in root-proces (`PATH`\-hijacking) \+ zombie/vals `ok: True`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/steam/system.py:51-61`  
- **Categorie:** Security & Stabiliteit  
- **Oorzaak:** `subprocess.Popen(["systemctl", "poweroff"], shell=False)` gebruikt geen absoluut pad, wacht niet op `returncode`, en retourneert altijd `{"ok": True}`.  
- **Impact:** Privilege escalation bij `PATH`\-manipulatie, zombie-proces en valse succesmelding bij systemd inhibitor locks.  
- **Concrete fix:** Gebruik `/usr/bin/systemctl` (met fallback `/bin/systemctl`, niet-symlink) en `subprocess.run(..., capture_output=True, timeout=3)` met `returncode`\-check.

### INT-22 — Symlink-following, onbegrensde reads & root file-read via `icon_path` in `vdf_parser.py`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/steam/vdf_parser.py:182-187, 222, 227, 247-274, 285-288, 360, 369`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** `_read_text()` opent zonder `O_NOFOLLOW`, `S_ISREG` of groottebeperking; `icon_path` uit `shortcuts.vdf` wordt zonder pad-containment als root uitgelezen en als base64 `data:` URI teruggestuurd.  
- **Impact:** DoS via symlinks naar `/dev/zero`/FIFO's en willekeurige exfiltratie van `.png/.jpg/.webp`\-bestanden met root-rechten.  
- **Concrete fix:** Gebruik `_read_bounded_vdf` (met `S_ISREG`) in `_read_text()` en beperk `icon_path` via `os.path.realpath()` tot `DECK_HOME`, `/run/media`, `/usr/share/icons` en `/usr/share/pixmaps`.

### INT-23 — `_iter_vdf_tokens()` breekt op `//`\-commentaar & escapes; dubbele disk-scans & unlocked cache in `vdf_parser.py`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/steam/vdf_parser.py:28, 117-146, 175-179, 292-309, 374-396`  
- **Categorie:** Bugs, Edge Cases & Performance  
- **Oorzaak:** `//`\-comments worden als tokens geparset; `\n`/`\t` worden `n`/`t`; `~/.steam/steam` (symlink naar `~/.local/share/Steam`) veroorzaakt dubbele scans; `_collect_shortcuts_mtimes()` globt op elke cache-hit; fouten cachen `[]` voor 30s; `_games_cache` mist een `threading.Lock`.  
- **Impact:** Corrupte VDF-parses, 2× disk-I/O, cache-poisoning en thread-races.  
- **Concrete fix:** Ondersteun `//`\-commentaar en escapes, dedupliceer `_steam_roots()` met `os.path.realpath()`, bescherm `_games_cache` met een lock en cache geen foutresultaten.

### INT-24 — `validate_canvas_url` backslash-bypass (SSRF / willekeurige media-origin)

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/cdp/canvas.py:32-63`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** `urllib.parse.urlparse("https://evil.example\\a.scdn.co/x.mp4")` ziet een hostname eindigend op `.scdn.co`, maar CEF/WHATWG normaliseert `\` naar `/` en laadt van `evil.example`. Poorten worden niet gevalideerd.  
- **Impact:** Volledige omzeiling van de Spotify CDN-allowlist.  
- **Concrete fix:** Weiger `\` in URLs, valideer `hostname` strikt tegen DNS-regex en eis `parsed.port in (None, 443)`.

### INT-25 — `wait_for_cdp_ready` triggert zijn eigen circuit breaker tijdens opstarten

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/cdp/client.py:148-196`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Elke 0.5s startup-probe roept `breaker.record_failure()` aan op de gedeelde `"steam_cdp"` circuit breaker.  
- **Impact:** De breaker slaat OPEN nog voordat Spotify klaar is met starten, wat alle daaropvolgende CDP-calls blokkeert.  
- **Concrete fix:** Voeg `use_breaker: bool = True` toe aan `evaluate_with_registry()` en geef `use_breaker=False` mee vanuit `wait_for_cdp_ready()`.

### INT-26 — `cdp_remove_all_offline_downloads` wist lokale cache ook bij fout; valse `"downloaded"` & RMW-race in `cdp_get_offline_status`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/cdp/offline.py:231-291, 348-356`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `save_offline_downloads_cache({})` draait vóór `if res.get("ok"):`; `cdp_get_offline_status` doet een ongelockte read-modify-write over een 4s CDP-call en markeert `availability: false` in de `else:`\-tak als `"downloaded"` (100%).  
- **Impact:** Vernietigde offline-cache bij fouten, verloren toggles en spook-downloads.  
- **Concrete fix:** Wis de cache alleen bij `res.get("ok")`, behandel `availability: false` expliciet als `"not_downloaded"`, en merge atomair onder `_OFFLINE_CACHE_LOCK`.

### INT-27 — Schrijfrace in `save_discovery_mixes_cache`, ongelockte DOM-navigatie (`hist.push`), breaker-bypass & N+1 awaits in CDP

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/cdp/cache.py:29-44`; `discovery.py:60-152, 284-296, 484-491, 612-816`; `library.py:70-94`  
- **Categorie:** Bugs, Performance & Architectuur  
- **Oorzaak:** `save_discovery_mixes_cache` deelt één `.{pid}.tmp` zonder lock; DOM-scrapes roepen ongelockt `hist.push()` aan; `cdp_fetch_folder_tree` omzeilt `evaluate_with_registry()`/breaker; `cdp_fetch_discovery_mixes` doet tot 50 sequentiële `await getMetadata()` calls en mist `break` in de `HomeAPI`\-loop.  
- **Impact:** Corrupte cache-JSON, verkeerde gescrapete pagina's, 6s hangs bij open breaker en 16s+ timeouts.  
- **Concrete fix:** Lock+thread-ID in `save_discovery_mixes_cache`, procesbrede `_DOM_NAV_LOCK`, routeer `cdp_fetch_folder_tree` via `evaluate_with_registry()`, en paralleliseer `getMetadata` met `Promise.allSettled`.

### INT-28 — MPRIS protocol-, concurrency- & security-gebreken (`dbus_wire.py`, `service.py`, `worker.py`)

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/integrations/mpris/dbus_wire.py:239-247, 285-297, 328-335, 390-410, 425-438`; `service.py:116-125, 180-184, 394-441, 490-493, 520-521, 545-564, 620-624, 693-694, 844-877, 895-919, 940-941, 986-1002`; `worker.py:24-80`  
- **Categorie:** Bugs, Security & Performance  
- **Oorzaak:** (1) Array bounds overrun (`self.pos != end_pos` niet gecontroleerd). (2) Head-of-line blocking op Spotify HTTP-calls in D-Bus/worker reader loops. (3) Worker ontvangt geen positie-updates zonder property-wijziging en `on_onevent`\-positie wordt direct overschreven. (4) Ongelockte `stdin.write()`\+`drain()` race. (5) `worker.py` valideert `DBUS_SESSION_BUS_ADDRESS` niet en detecteert D-Bus disconnect niet (`run_in_executor(stdin.readline)` blokkeert shutdown). (6) `Properties.Set` negeert `variant[0]` en converteert `Volume=NaN` naar `1.0` (100%\!). (7) Geen NUL-byte check in `DbusMarshaller`, geen timeout op `authenticate()`, `SetPosition` accepteert `NO_TRACK_PATH`, en `str(e)` lekt over D-Bus.  
- **Impact:** 100%-volume pieken, vastlopende D-Bus clients, positie-desync, socket-misbruik en disconnect op NUL-bytes.  
- **Concrete fix:** Controleer `self.pos == end_pos`, dispatch commands asynchroon, gebruik `_worker_stdin_lock`, valideer `DBUS_SESSION_BUS_ADDRESS` met `S_ISSOCK`, gebruik `connect_read_pipe` in worker, valideer `variant[0]` \+ `math.isfinite()`, strip `\x00`, voeg 5s timeout toe op `authenticate()`, blokkeer `NO_TRACK_PATH` in `SetPosition`, en verberg interne foutteksten over D-Bus.

### INT-29 t/m INT-41 — Overige MEDIUM & LOW bevindingen in `py_modules/integrations/`

- **INT-29 (`MEDIUM`, `oauth_server.py:3-13, 112-160, 163-167, 275, 369-382, 464`):** Ontbrekende `import urllib.error`; niet-ge-awaited `writer.wait_closed()`, foutieve HTTP reason phrases (`404 OK`), ontbrekende security headers (`Cache-Control: no-store`, `X-Frame-Options: DENY`); blocking disk/SSL/SQLite op event loop; ontbrekende OAuth `?error=`\-afhandeling.  
- **INT-30 (`MEDIUM`, `spotify/client.py:208-211, 654-659, 759-766, 816-825, 867-872, 883-885, 963-1022`):** LRCLIB HTTP 429 gooit onafgevangen `RuntimeError` die hele lyrics-waterfall stopt; `_pace_outgoing_request` negeert `False` van `_SCHEDULER.acquire()`; `urllib.parse.quote` gebruikt `safe='/'` (breekt `AC/DC`); gelekte `.tmp`\-bestanden in `_put_cached_lyrics`.  
- **INT-31 (`MEDIUM`, `steam/input_watch.py:200-207, 353-378, 408-417, 442-448, 490-499`):** FD-lek als `loop.add_reader()` faalt; fantoom-knopdrukken bij start/gemengde report IDs; out-of-order async event-aflevering; niet-herkende hergebruikte `/dev/hidraw*`\-paden na reconnect.  
- **INT-32 (`MEDIUM`, `steam/mode.py:74-81, 84-93, 97-114, 162-170`):** Dubbele `probe_drm_connected()` in `snapshot()` (TOCTOU); non-KDE desktops foutief als `"headless"`; `_resolve_has_battery()` vangt alleen `OSError`.  
- **INT-33 (`MEDIUM`, `steam/vdf_parser.py:18-23, 53-71, 193-212, 254-265, 315-326, 349, 356-369`):** `parse_binary_vdf()` stopt bij geldige Valve-types (`PTR`/`WSTRING`/`COLOR`/`UINT64`); case-sensitive key lookups; non-string `appname` crasht buiten `try/except`; ontbrekende `stat.S_ISREG`\-check.  
- **INT-34 (`MEDIUM`, `cdp/cache.py:51-56`, `client.py:24-69, 75`, `canvas.py:29, 76-93`):** `OverflowError` in `_normalize_offline_progress` op `inf`; `_safe_image_url` laat `data:image/svg+xml` toe en wordt overgeslagen op API-paden; dubbele HTML-unescaping & truncatie op los `<` in `_strip_html`; unlocked `_canvas_cache`.  
- **INT-35 (`MEDIUM`, `cdp/player.py:290-301, 495-504, 720-725, 790-804, 870-901`):** `cdp_start_spotify_jam` tot 56 awaits \+ zwevende Jam-sessie bij timeout; ongevalideerde `join_url`; `cdp_remove_from_queue` false negatives bij gevulde queue; `cdp_set_playlist_mix` meldt altijd `ok: True`.  
- **INT-36 (`MEDIUM`, `cdp/library.py:105, 135-136, 179-180, 199-203, 263-264, 294-295`, `offline.py:202-228`, `discovery.py:67-90, 193-606, 791-806, 1107-1185`):** Paginatie-stopconditie `tracks.length >= total` bij `offset > 0`; ontbrekende inputvalidatie (`None` → `"None"`); N+1 `getAvailability`; stale DOM-scrape in `_CATEGORY_PLAYLISTS_DOM_JS`; zware DRY-duplicatie.  
- **INT-37 (`MEDIUM`, `mpris/worker.py:27-29`, `service.py:88, 220, 313-486, 596-604, 642-649, 774-784, 963-969`):** Blocking `stdout.write` in worker; `HDR_INTERFACE` onterecht verplicht; verkeerde D-Bus error names; ontbrekende `PropertiesChanged` voor `CanSeek`; `getuid()` vs `geteuid()`; misleidende `"proxy_unavailable"` status; ongecontroleerde `mpris-proxy` exit.  
- **INT-38 t/m INT-41 (`LOW`, `steam/__init__.py`, `cdp/client.py:89-103`, `cdp/discovery.py:896-909`, `cdp/canvas.py:164-184`, `cdp/library.py:318, 375-423`):** `mode` ontbreekt in `steam/__init__.py`; $O({N}^{2})$ `queue.shift()` in `resolveRegistry`; eager token-fetches in browse categories; geen negative canvas cache; inconsistente `fully_played`\-check; stille `description`\-update fouten.

## Map 4 — `py_modules/domains/` (Audio, Library, Playback)

### DOM-01 — Willekeurige proces-beëindiging (PID-reuse & `PID <= 1` / `-1` systeemcrash) als `root`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/domains/audio/lifecycle.py:486-501`  
- **Categorie:** Security & Stabiliteit  
- **Oorzaak:** `_kill_stale_librespot()` leest een integer uit `LIBRESPOT_PID_FILE` en stuurt als `root` direct `os.kill(old_pid, 15)` zonder `old_pid > 1`\-check en zonder `/proc/<pid>/cmdline` te verifiëren.  
- **Impact:** PID-reuse doodt willekeurige processen; een corrupt PID-bestand met `-1` stuurt als `root` `SIGTERM` naar **alle processen op het systeem**.  
- **Concrete fix:** Open met `O_NOFOLLOW`, eis `old_pid > 1` en verifieer `"librespot"` in `/proc/{old_pid}/cmdline`, wacht vervolgens op exit met `SIGKILL`\-escalatie.

### DOM-02 — `librespot` (netwerk-daemon \+ `--onevent` shell-script) draait als `root`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/domains/audio/lifecycle.py:374-387`  
- **Categorie:** Security & Privacy (Privilege Separation)  
- **Oorzaak:** In tegenstelling tot `start_spotify_client()` start `start_librespot()` de binary rechtstreeks onder Decky's `root`\-proces zonder `_build_deck_command()`.  
- **Impact:** Elke kwetsbaarheid in `librespot` of manipulatie van `ONEVENT_EMITTER_SCRIPT` leidt tot directe `root` code-executie.  
- **Concrete fix:** Start `librespot` via `_build_deck_command(cmd, extra_env={"DECKIFY_EVENT_SOCK": ONEVENT_SOCK_FILE})`.

### DOM-03 — Willekeurige `root`\-bestandssysteemtoegang, symlink-kwetsbaarheid & Flatpak sandbox-escape in `offline_storage_path`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/domains/audio/engine.py:547-566, 599-620`; `py_modules/domains/library/offline.py:64-67, 205-219`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** `validate_offline_storage_path()` gebruikt `abspath()` i.p.v. `realpath()`, heeft geen root-allowlist, draait `os.makedirs` \+ voorspelbare `.deckify_write_test_{pid}` als `root`, geeft `:`\-opties door aan `flatpak override --user --filesystem={resolved}`, en overschrijft Spotify `prefs` zonder `O_NOFOLLOW`/`chown` of `"`\-escaping.  
- **Impact:** Een pad als `/` of `/etc` geeft de Spotify Flatpak onbeperkte host-toegang (`--filesystem=/`) en maakt `prefs` onschrijfbaar voor gebruiker `deck`.  
- **Concrete fix:** Forceer `os.path.realpath()` binnen `(DECK_HOME, "/run/media")`, blokkeer `\x00\n\r:"\\` en `.ssh`/`.gnupg`/`.config/systemd`, gebruik `NamedTemporaryFile`, en schrijf `prefs` atomair met `O_NOFOLLOW` \+ `fchown(DECK_UID, DECK_UID)`.

### DOM-04 — Outbox replay verwijdert onbekende mutatietypes stilzwijgend & bevat API path injection

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/domains/library/offline.py:262, 455-508`  
- **Categorie:** Bugs, Edge Cases & Security  
- **Oorzaak:** Ontbrekende `else:`\-tak laat onbekende `mutation_type`s doorvallen naar `delete_outbox_mutation` \+ `replayed += 1`; lege `tid`/`pid`/`uri` worden niet afgewezen; `pid` wordt ongequote in `playlists/{pid}/items` geïnterpoleerd; `400`/`422` ontbreken in `PERMANENT_OUTBOX_HTTP_CODES`.  
- **Impact:** Stil dataverlies, oneindige retries op HTTP 400 en Spotify API path injection.  
- **Concrete fix:** Voeg `400, 422` toe aan `PERMANENT_OUTBOX_HTTP_CODES`, voeg een `else: mark_outbox_failed(...)`\-tak toe, valideer alle velden en gebruik `urllib.parse.quote(pid, safe="")`.

### DOM-05 — Permanent dataverlies in `clean_playlist_tracks` (undo-snapshot pas na alle batches & ontbrekende `position` wist alle kopieën)

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/domains/library/playlists.py:1254-1325`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit (Data Loss)  
- **Oorzaak:** `save_cleaner_snapshot()` staat na de batch-loop (bij fout in batch 2+ gaat de undo voor batch 1 verloren); ontbrekende/ongeldige `position` wordt stil weggelaten, waardoor Spotify `DELETE` **alle** kopieën van die track-URI verwijdert (incl. de keeper).  
- **Impact:** Onherstelbaar verlies van honderden playlist-tracks.  
- **Concrete fix:** Weiger items zonder geldige `position >= 0`, dedupliceer posities, houd `actually_removed` bij en sla bij gedeeltelijk falen alsnog een undo-snapshot op voor `actually_removed`.

### DOM-06 — Permanent dataverlies in `undo_playlist_clean` (gemarkeerd als `restored` vóór API-calls & omgekeerde volgorde)

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/domains/library/playlists.py:1359-1412`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit (Data Loss)  
- **Oorzaak:** `mark_cleaner_snapshot_restored()` wordt aangeroepen vóórdat één `POST` is geslaagd (één netwerkfout verbrandt de undo permanent), en door `reverse=True` bij opslag worden tracks in omgekeerde volgorde onderaan hersteld.  
- **Impact:** Permanente vernietiging van de enige undo-snapshot bij fouten en verlies van volgorde.  
- **Concrete fix:** Gebruik een per-`undo_id` `asyncio.Lock`, markeer pas als `restored` na succesvolle batches (of rollback bij 0 hersteld), en sorteer oplopend op `position`.

### DOM-07 — `scan_playlist_issues` haalt nooit `snapshot_id` op en stuurt geen `market=from_token` mee

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/domains/library/playlists.py:1036-1068, 1126-1148`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit (Data Loss / Broken Feature)  
- **Oorzaak:** Het `/tracks` paging-object bevat geen `snapshot_id` (alleen `GET playlists/{pid}` heeft die), waardoor `DELETE` zonder optimistische lock draait. Zonder `market="from_token"` vult Spotify `is_playable`/`restrictions` nooit in.  
- **Impact:** Verschuivende indices tussen scan en clean verwijderen verkeerde tracks; dead/region-locked track detectie werkt niet.  
- **Concrete fix:** Haal eerst `GET playlists/{pid}?fields=snapshot_id` op en stuur `market="from_token"` mee bij elke track-pagina.

### DOM-08 — Beide suspend/resume-mechanismen zijn volledig dood op Linux (`busctl` multi-line parse & `CLOCK_MONOTONIC`)

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/audio/device.py:130, 141-153`; `py_modules/domains/audio/lifecycle.py:519-547`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `SuspendResumeMonitor` zoekt `PrepareForSleep` én `true`/`false` op dezelfde regel (ze staan op aparte regels), en `_monitor_process()` gebruikt `time.monotonic()` (`CLOCK_MONOTONIC` stopt tijdens Linux S3/s2idle suspend).  
- **Impact:** `on_sleep`/`on_resume` vuren nooit op SteamOS.  
- **Concrete fix:** Gebruik `busctl --system --json=short monitor org.freedesktop.login1` en `time.clock_gettime(time.CLOCK_BOOTTIME)`.

### DOM-09 — Zelf-annulering in `_monitor_process()`, zombie-processen & ontbrekende start-lock in audio lifecycle

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/audio/lifecycle.py:206-299, 310-405, 428-483, 581-588`; `py_modules/domains/audio/device.py:106-114, 127-168`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `_monitor_process()` roept `start_spotify_client()` aan, dat `_stop_monitor()` aanroept en zo **zichzelf annuleert**; `kill()` wordt niet gevolgd door `wait()` en process-groups (`start_new_session`/`os.killpg`) ontbreken; `SuspendResumeMonitor` heeft een 100%-CPU fork-loop bij `busctl` EOF; `start_spotify_client`/`start_librespot` missen een `asyncio.Lock` en checken `kwin_process.poll()` niet.  
- **Impact:** Crash-recovery faalt, zombie- en zwevende `kwin_wayland`\-processen, en dubbele audio-engines.  
- **Concrete fix:** Voeg `_from_monitor=True` en `self._engine_lock = asyncio.Lock()` toe, gebruik `terminate_process_tree()`, en voeg backoff \+ `wait_for(..., timeout=2)` toe aan `SuspendResumeMonitor`.

### DOM-10 — `PATH`\-hijacking als `root` & onbeschermde `SSL_KEY`\-permissies in audio-domein

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/audio/device.py:46-68, 87, 123, 130`; `engine.py:146, 278, 302, 599`; `lifecycle.py:227, 261, 441`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** Relatieve binary-namen (`openssl`, `systemctl`, `busctl`, `pactl`, `flatpak`) in `root`\-context; `SSL_KEY` wordt zonder `O_NOFOLLOW` of `chmod 0o600` aangemaakt.  
- **Impact:** Privilege escalation via `PATH` en mogelijk leesbare TLS private key.  
- **Concrete fix:** Resolveer binaries via vaste `SAFE_PATH = "/usr/bin:/bin:/usr/sbin:/sbin"` en forceer `os.chmod(SSL_KEY, 0o600)`.

### DOM-11 — Te brede PID-matching in `resolve_spotify_sink_input_ids()` & onveilige raw WebSocket in `_cdp_call()`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/audio/engine.py:243-247, 344-446`; `lifecycle.py:504-509`  
- **Categorie:** Bugs & Security  
- **Oorzaak:** Pass 1 matcht `f'"{p}"'` op het hele `pactl`\-blok i.p.v. `application.process.id`; `_cdp_call()` mist `101`\-check, host-validatie (`127.0.0.1`), totale deadline (hangt oneindig bij CDP-events) en Close-frame handling; `_write_pid()` mist `O_NOFOLLOW`.  
- **Impact:** Verkeerde game-audio streams worden gekaapt, vastlopende threads en symlink-overwrite op PID-file.  
- **Concrete fix:** Match op `application.process.id\s*=\s*"(\d+)"`, valideer `ws://127.0.0.1` \+ totale deadline \+ `HTTP/1.1 101`, en schrijf PID atomair met `O_NOFOLLOW` (`0o600`).

### DOM-12 — Outbox replay race, `_exec(..., timeout=6.0)` stript `timeout` & blocking I/O in library-domein

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/library/offline.py:131-140, 214, 248, 382-523`; `jam.py:18-20`; `catalog.py:109, 215`; `podcasts.py:63-73, 139, 205`  
- **Categorie:** Bugs & Performance  
- **Oorzaak:** `replay_offline_mutations` mist een `asyncio.Lock` (dubbele replays/verkeerde deletes); `_exec` popt `timeout=6.0` waardoor `wait_for_cdp_ready` altijd 12s pollt en onafgevangen `TimeoutError` gooit; synchrone SQLite/disk-I/O op event loop; `podcasts.py` mist 403 CDP-fallback en overschrijft 49 geldige episodes bij 1 `null`.  
- **Impact:** Verkeerde track-deletions, crashes/thread-leaks, UI-freezes en kapotte podcast-fallback.  
- **Concrete fix:** Voeg `_OUTBOX_REPLAY_LOCK` toe, gebruik `functools.partial(cdp_client.wait_for_cdp_ready, timeout=6.0)`, offload disk/SQLite via `_exec`, en trigger podcast CDP-fallback expliciet op HTTP 403\.

### DOM-13 — SSRF via redirects, 24-uurs negatieve cache-vergiftiging & 10s timeout-overschrijding in `audio_features.py`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/library/audio_features.py:122-134, 155-169, 265-290, 327-366`  
- **Categorie:** Security, Bugs & Performance  
- **Oorzaak:** `_fetch_reccobeats_chunk` volgt willekeurige HTTP-redirects en heeft onbegrensde `resp.read()`; tijdelijke 429/5xx/timeouts vergiftigen de 24-uurs negatieve SQLite-cache; onbegrensde sequentiële chunks (\>125s) overschrijden `_exec`'s 10s timeout.  
- **Impact:** SSRF/OOM-risico, 24 uur ontbrekende BPM/Key-data na één hickup en permanente timeouts bij grote playlists.  
- **Concrete fix:** Blokkeer redirects met `_NoRedirectHandler` \+ 1 MiB limiet, schrijf negatieve cache alleen voor bevestigde HTTP 200-chunks, en voeg een `MAX_TRACK_IDS_PER_CALL = 200` \+ 7.5s tijdsbudget toe.

### DOM-14 — API path injection, paginatie- & null-crashes in `catalog.py`, `playlists.py` & `discovery.py`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/library/catalog.py:25-58, 99-101, 126-142, 176-207, 233-255, 399-416`; `playlists.py:220-299, 439-474, 657-661, 772-971`; `discovery.py:55-56, 258-285, 333-372, 708-716, 865-869, 1294-1296`  
- **Categorie:** Security & Bugs  
- **Oorzaak:** `album_id`, `artist_id`, `playlist_id` worden ongequote geïnterpoleerd; `get_liked_tracks` vergelijkt `len(tracks) >= total` i.p.v. `cur_offset >= total`; `reorder_playlist_tracks` berekent `insert_before` fout bij `range_length > 1`; `t.get("album", {}).get(...)` crasht op `"album": null`; `search_spotify` herhaalt bij 400/403 exact dezelfde `limit=10`\-call; `get_playlist_tracks` kapt stil af op 1000 tracks (breekt `smart_shuffle_playlist`).  
- **Impact:** Endpoint-injectie, crashes op lokale/episode-tracks, kapotte multi-track reorder en afgekapte playlists.  
- **Concrete fix:** Valideer/quote alle Spotify IDs centraal, gebruik `(t.get("album") or {})`, corrigeer `insert_before = dst + length if dst > src else dst`, gebruik `cur_offset >= total` en geef `truncated`/`has_more` terug.

### DOM-15 — Cross-profile privacy leak, cache-poisoning & N+1 watervallen in `discovery.py` \+ blocking I/O in `playlists.py`/`discovery.py`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/library/discovery.py:297, 561, 616-727, 865-879, 925-977, 1203-1368`; `playlists.py:95, 335-448, 516-701, 935, 1320-1453`  
- **Categorie:** Security, Privacy & Performance  
- **Oorzaak:** `_DISCOVERY_CACHE`\-keys missen `profile_id` (persoonlijke data lekt na account-switch) en cachen 403/fallback-responses tot 4 uur; `get_new_drops` mist lock en `try/finally` (`scanning` blijft `True`); 4 secties in `get_discovery_feed` \+ 12 CDP prefetches \+ 30 N+1 playlist-calls draaien sequentieel; SQLite/disk-I/O draait synchroon op de event loop.  
- **Impact:** Privacy-lek tussen profielen, vastzittende scans en 10–30s laadtijden.  
- **Concrete fix:** Prefix cache-keys met `profile_id`, cache geen fout/fallback-states, voeg per-profiel lock \+ `try/finally` toe aan `get_new_drops`, paralleliseer met `asyncio.gather` en offload disk/SQLite via `_exec`.

### DOM-16 — `local_player.py`: Arbitrary file/URL playback (SSRF/`ytdl://`), voorspelbaar `/tmp/local_mpv.sock`, proces-leaks, blocking I/O & races

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/playback/local_player.py:81, 110-142, 185-221, 260-263, 344-539, 545-635`  
- **Categorie:** Security, Bugs & Performance  
- **Oorzaak:** `play_file()` valideert pad/schema niet (`http://`, `ytdl://`, systeempaden passeren `--`); `/tmp/local_mpv.sock` heeft geen `0o700`\-privémap (mpv IPC `run`\-commando \= RCE); `_terminate_proc`/`ffplay` gebruiken `proc.kill()`/`os.kill()` i.p.v. `os.killpg()`; `proc.wait(2.5s)` \+ IPC-sockets \+ SQLite blokkeren de event loop; geen `asyncio.Lock`.  
- **Impact:** Willekeurige file/SSRF-playback, lokale privilege/command-executie via `/tmp`, wees-decoders, event-loop freezes en start/stop-races.  
- **Concrete fix:** Valideer lokaal regulier bestand binnen toegestane muziekroots \+ audio-extensie, maak per-instantie `mkdtemp(0o700)` voor IPC-socket, gebruik `os.killpg()`, offload I/O naar `_exec`, en voeg `self._op_lock = asyncio.Lock()` toe.

### DOM-17 — `pause_if_active()` & FSM user-intent bugs breken Spotify-overdracht en veroorzaken UI-flicker

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/playback/local_player.py:484-492`; `controls.py:117, 344-347, 595`; `fsm.py:29-45, 229-261`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `pause_if_active()` laat `is_active = True` staan (breekt `toggle_like_track`) en stuurt een prioriteit-4 `local_player`\-event dat Spotify 5s lang blokkeert; in `fsm.py` overschrijft een stale `auth_source`\-event toch `self._state` en wist `seek`\-intents direct.  
- **Impact:** Vastzittende UI-status bij overgang lokaal → Spotify, gebroken Like-knop en terugspringende play/seek-status.  
- **Concrete fix:** Zet `is_active = False` zonder prio-4 FSM-event bij handoff, en blokkeer conflicterende stale states ook van `auth_source` zolang een intent actief is.

### DOM-18 — `_poll_api_loop` crasht permanent bij exceptie, lost-wakeup race, premature `_poll_track_id` & JSON `null`\-crashes

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/playback/polling.py:322-323, 360-378, 512, 521-523, 592-595, 619-634`; `queue.py:145-149`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Geen `except Exception:` in `while True:`; `_poll_wake_event.clear()` staat ná `_poll_playback()` (wist `device_changed`\-wakeup); `_poll_track_id` wordt gezet vóór `_check_tracks_liked`; `artists`/`album`/`device` crashen op JSON `null`.  
- **Impact:** Permanent bevroren playback-polling, vertraagde UI-updates en vastzittende track-metadata.  
- **Concrete fix:** Voeg `except Exception:` toe in de poll-loop, zet `.clear()` vóór `_poll_playback()`, update `_poll_track_id` ná metadata-emissie, en guard alle `null`\-velden.

### DOM-19 — Queue-mutaties & Radio: gekaapte trackwissels, onbeschermde CDP-calls & onafgevangen `SpotifyRateLimitError`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/playback/queue.py:284-314, 358-362, 409-415, 433-436`; `radio.py:246-247, 481-490`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `flush_pending_queue_override` vuurt ook na handmatige trackwissel en negeert verwijdering van laatste item (`cleared=False`); CDP queue-calls missen `try/except` & timeout; `start_radio` vangt `SpotifyRateLimitError` niet af.  
- **Impact:** Handmatige muziek wordt gekaapt/gepauzeerd; CDP-fouten en 429's crashen RPC's.  
- **Concrete fix:** Geef `cleared=(len(mutated) == 0)` mee, invalideer pending override bij expliciete `play_tracks`, wrap CDP-calls met `timeout=4` \+ `try/except`, en vang `SpotifyRateLimitError` af in `start_radio`.

### DOM-20 — `volume.py`: ongevalideerd `pactl`\-volume (\>150%/negatief), omzeilde `TaskSupervisor`, subprocess-leaks, false-positive `"steam"` voice-ducking & fade-desync

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/domains/playback/volume.py:76-119, 179-196, 277, 311, 342, 527-575, 611-644`  
- **Categorie:** Security, Bugs & Performance  
- **Oorzaak:** `set_pa_volume_percent` clampt `percent` niet en negeert `returncode`; `VolumeFader` gebruikt `self.plugin` i.p.v. `_plugin`, waardoor `spawn_supervised` altijd op onbeheerde `create_task` terugvalt; 5× `subprocess.run` missen eigen `timeout` (thread/proces-leak); `"steam"`\-substring matcht Steam Deck/Game Recording (permanente ducking); `_execute_fade` zet volume optimistisch zonder sink-ID en slaat eindvolume over na re-discovery.  
- **Impact:** Gehoor-/clipping-risico, lekkende `pactl`\-processen/threads, onterechte permanente ducking en vastzittend volume.  
- **Concrete fix:** Clamp `percent` op `0..150`, geef `self.plugin` door aan `spawn_supervised`, zet `timeout=` op elke `subprocess.run`, parse `pactl`\-properties specifiek i.p.v. brede `"steam"`\-substring, en pas eindvolume toe na sink re-discovery.

### DOM-21 t/m DOM-37 — Overige MEDIUM & LOW bevindingen in `py_modules/domains/`

- **DOM-21 (`MEDIUM`, `audio/engine.py:569-586`, `device.py:49-64, 85-87, 100-125`, `lifecycle.py:37-86, 216, 288-289, 321, 360, 442`):** `prefs`\-injectie via `"`/`\`; ontbrekende `timeout` op `openssl` & `flatpak kill`; niet-atomaire `O_TRUNC` op `prefs`; ongevalideerde X.509 `-subj`; stille `pactl`\-fouten & brede `media.name`\-match; monitor start vóór CDP-ready.  
- **DOM-22 (`MEDIUM`, `library/offline.py:155-172, 213, 243, 417`):** Key-mismatch bij `paused_low_space` \+ onbeschermde pause-loop blokkeert `low_disk_space`\-emissie; `AttributeError` als `plugin is None`; stille 1000-item grens in outbox.  
- **DOM-23 (`MEDIUM`, `library/audio_features.py:94-110`):** `_safe_float` accepteert `NaN`/`Inf` → ongeldige JSON voor frontend.  
- **DOM-24 (`MEDIUM`, `library/catalog.py:126-137, 163-184, 340-373`, `podcasts.py:28-59, 120-124, 163-202`, `jam.py:25-53`):** `get_followed_artists` kapt af bij 50; N+1 en 50-track cap in `get_artist_all_tracks`; sequentiële calls in `get_album_tracks`/`get_show_episodes`; `jam.py` mist CDP-retry & consistente `"ok"`\-key; ongevalideerde `offset`/`int()` in `podcasts.py`.  
- **DOM-25 (`MEDIUM`, `library/playlists.py:62-84, 488, 591-705, 746-986`):** `cdp_res.get("ok")` zonder `isinstance(..., dict)`; `remove_track_from_playlist` `int(position)` buiten `try` \+ botsende offline dedupe-key; `_cleanup_deleted_playlist_refs` zoekt `"folders"` i.p.v. `"subfolders"` en schoont `spotify_folder_tree` niet op.  
- **DOM-26 (`MEDIUM`, `library/discovery.py:432-438, 661-680, 1029-1165`):** Oude disk-cache overschrijft verse Web API mixes en plakt `" · Cached"` op live data; `_is_within_last_n_days` matcht jaar-precisie het hele jaar; browse categories omzeilen image proxy en verbergen 429's.  
- **DOM-27 (`MEDIUM`, `playback/controls.py:124-187, 358-400, 493, 589, 819-905`):** `toggle_like_track` roept API aan met `token=None` als offline storage ontbreekt; FSM-mutatie zonder rollback bij API-fout; onbehandelde `int()`\-crashes; synchrone disk/DMI-I/O op event loop; `quick_play_pinned` start altijd `librespot` en `pull_playback_to_deck` pauzeert `local_player` niet.  
- **DOM-28 (`MEDIUM`, `playback/local_player.py:214-232, 370-378, 529-596`, `fsm.py:166-179`, `lyrics.py:73-87`, `lyrics_offsets.py:28-35, 106-125`):** `_send_mpv_ipc` breekt op asynchrone mpv-events en negeert fouten; `queue_paths.index()` veroorzaakt loops bij duplicaten; `record_user_intent` erft ongerelateerde `target_state`/`target_position_ms`; corrupte `lyrics_offsets.json` wist stil alle offsets; onterecht `queued: True` op JSON-fallback.  
- **DOM-29 (`MEDIUM`, `playback/polling.py:35-48, 122-129, 327-608`, `prefetch.py:133-186`, `queue.py:110-112, 226-234, 372, 421`):** Synchrone storage-flushes en per-tick offline-cache reads; kapotte `_maybe_trigger_local_crossfade`; `_mark_seen()` vóór fetch; LRCLIB gekoppeld aan Spotify breaker; `_poll_track_uri` bestaat niet; dubbele liked-check & stale `_last_queue_items`.  
- **DOM-30 (`MEDIUM`, `playback/radio.py:338, 370, 417-434, 461, 496-497`, `volume.py:31, 56-59, 136-148, 239-241, 303-787`):** Ongevalideerde `seed_uri`; verkeerde Tier 3 resolutievolgorde; ongequote `genre:`/`artist:` filters; N+1 radio waterval; zwakke `sink_name`\-validatie; `NaN`/`Inf` crash in `set_volume`; `_poll_volume or 80` maakt 0% → 80% en `boost_pa_volume` racet met fades.  
- **DOM-31 t/m DOM-37 (`LOW`, `playback/__init__.py`, `controls.py`, `fsm.py`, `local_player.py`, `library/__init__.py`):** Onbegrensde `_metadata_lookup`; ontbrekende `_seq`\-increment & shallow copy in FSM; ongebruikte imports, CRLF-regeleindes, gelekte privé-internals in `__all__` en 3× gedupliceerde engine wake-up logica.

## Map 5 — `py_modules/features/` (Backup, Safe Mode, Stats, Sleep Timer, Audio/Hardware, Ecosystem, Local Music, Voice)

### FEAT-01 — Symlink-following & voorspelbare temp-filenaam in `root`\-context in `backup.py`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/features/backup.py:243-259`  
- **Categorie:** Security & Privacy / Stabiliteit  
- **Oorzaak:** `_write_json_0600` opent `f"{target_path}.{os.getpid()}.tmp"` zonder `O_NOFOLLOW`, `O_EXCL` of `fsync`.  
- **Impact:** In door `deck` schrijfbare mappen (zoals Downloads) kan een vooraf geplaatste symlink elk systeembestand als `root` overschrijven; gelijktijdige threads botsen op dezelfde PID-naam.  
- **Concrete fix:** Verwijder `_write_json_0600` en gebruik `py_modules.core.atomic_io.atomic_write_json`.

### FEAT-02 — `_sanitize_imported_settings` laat `.v1.bak`\-bestanden achter, racet over threads & laadt `tokens.json`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/features/backup.py:527-541` (i.c.m. `py_modules/core/config.py:690-754, 816-825`)  
- **Categorie:** Bugs, Edge Cases & Security  
- **Oorzaak:** Schrijft flat settings naar `.validate-{pid}.tmp` en roept `_load_settings()` aan, wat `migrate_v1_to_v2()` (blijvende `.v1.bak`\-vervuiling) en `load_tokens()` in `self._backups_dir` triggert.  
- **Impact:** Read-only `preview_profile_backup` schrijft blijvend naar schijf; gelijktijdige calls botsen op hetzelfde bestand.  
- **Concrete fix:** Roep in-memory `_sanitize_flat_settings(stripped)` uit `core/config.py` direct aan zonder schijf-I/O.

### FEAT-03 — Clock-domein mismatch (`CLOCK_BOOTTIME` vs `time.time()`) breekt `end_of_track` sleep timer

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/features/sleep_timer.py:164-175` (i.c.m. `polling.py:234, 286` en `local_player.py:304`)  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** Trekt `_poll_updated_at` (gezet via `time.time()`, \~1.79×10⁹) af van `monotonic_now()` (`CLOCK_BOOTTIME`).  
- **Impact:** `elapsed_ms` wordt altijd op `0.0` geklemd; de sleep timer telt tussen polls niet af en schiet door naar de volgende track.  
- **Concrete fix:** Gebruik uniform `monotonic_now()` voor `_poll_updated_at` of normaliseer defensief in `sleep_timer.py`.

### FEAT-04 — `cutscene.py` draait `pactl`/`parec` als `root` zonder `_build_deck_command` (`PATH`\-hijacking \+ `Connection refused`)

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/features/cutscene.py:185-189, 208-222, 263-275, 289, 311-317`  
- **Categorie:** Security & Privacy / Bugs  
- **Oorzaak:** Gebruikt `shutil.which("parec")`/`shutil.which("pactl")` direct onder `root` zonder `XDG_RUNTIME_DIR`/`PULSE_SERVER` van `deck`.  
- **Impact:** `PATH`\-hijacking als `root` én falende PipeWire-toegang op SteamOS.  
- **Concrete fix:** Gebruik `_build_deck_command(["/usr/bin/parec", ...])` en `_build_deck_command(["/usr/bin/pactl", ...])`.

### FEAT-05 — `equalizer.py` `cleanup_stale_process()` doodt systeem-PipeWire-daemon & volgt symlinks als `root`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/features/equalizer.py:368-376, 390-431, 542-543`  
- **Categorie:** Security & Privacy / Bugs  
- **Oorzaak:** Checkt alleen of `"pipewire"` in `/proc/<pid>/cmdline` staat (en killt zelfs als `cmdline` ontbreekt\!); `_write_pid` en `_start_process` schrijven zonder `O_NOFOLLOW` of atomaire `os.replace`.  
- **Impact:** Kan de volledige SteamOS-audiostack doden bij PID-reuse/manipulatie en symlinks als `root` overschrijven.  
- **Concrete fix:** Eis dat `/proc/{pid}/cmdline` leesbaar is én zowel `"pipewire"` als `os.path.basename(self.conf_path)` bevat; schrijf atomair via `tempfile.mkstemp` \+ `os.replace`.

### FEAT-06 — Sysfs-symlinkcheck breekt `pocket_mode.py` op echte SteamOS-hardware \+ TOCTOU in `root`\-context

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/features/pocket_mode.py:35-42, 52-64, 82-109`  
- **Categorie:** Bugs & Security  
- **Oorzaak:** `/sys/class/backlight/amdgpu_bl0` is op Linux een kernel-symlink naar `/sys/devices/...`. `os.path.realpath` faalt de `commonpath == "/sys/class/backlight"`\-check op echte hardware altijd. Bovendien mist `_write_sysfs_int` `dir_fd` \+ `O_NOFOLLOW`.  
- **Impact:** OLED Pocket Mode werkt op echte Steam Deck-hardware helemaal niet.  
- **Concrete fix:** Sta voor `/sys/class/backlight` symlinks naar `/sys/devices/` toe en open `brightness` via `dir_fd` \+ `os.O_NOFOLLOW`.

### FEAT-07 — SSRF via HTTP-redirects, DNS rebinding en `HTTP_PROXY` in `ha_emitter.py`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/features/ha_emitter.py:41-75, 261-279, 293-322`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** `urllib.request.urlopen()` volgt 3xx-redirects zonder hervalidatie, respecteert omgevingsproxies (kan `Authorization: Bearer` exfiltreren), en `is_local_or_lan_host` checkt alleen de hostnaamstring (`".local"` slaagt) zonder IP-pinning.  
- **Impact:** Volledige bypass van de RFC1918/localhost-bescherming en mogelijke token-exfiltratie.  
- **Concrete fix:** Gebruik `ProxyHandler({})`, een `_NoRedirectHandler` en resolve/pin IP-adressen via `socket.getaddrinfo()` met `ip.is_loopback or ip.is_private or ip.is_link_local`.

### FEAT-08 — Voice `models.py`: SSRF, redirects & willekeurige file-overwrite \+ `chmod 0o755` (RCE/LPE-primitief)

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/features/voice/models.py:69-76, 126-253`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** `_validate_https_url` heeft geen host-allowlist of IP-check; `urlopen` volgt redirects; `install_binary` accepteert willekeurige `url`, `expected_sha256` en `dest_path`, zet `chmod 0o755` en overschrijft atomair als `root`.  
- **Impact:** SSRF, HTTPS-downgrade en willekeurige binaire code-executie als `root`.  
- **Concrete fix:** Voeg `ALLOWED_DOWNLOAD_HOSTS` \+ `_SafeRedirectHandler` \+ publieke IP-validatie toe en beperk `install_binary` tot een vaste beheerde bin-directory.

### FEAT-09 — Voice `engine.py`/`recorder.py`: willekeurige binary-executie en `PATH`/`LD_PRELOAD`\-hijacking als `root`

- **Ernst:** `CRITICAL`  
- **Bestand & Regels:** `py_modules/features/voice/engine.py:51-72, 104, 123, 213, 223, 320`; `recorder.py:72, 148-166`  
- **Categorie:** Security & Privacy  
- **Oorzaak:** `validate_binary_path` accepteert elk uitvoerbaar bestand op het systeem; `build_sanitized_env` stript alleen `LD_LIBRARY_PATH` (laat `LD_PRELOAD`, `LD_AUDIT`, `PATH` intact); `pactl`/`parec`/`whisper-cli` worden via `PATH` opgezocht.  
- **Impact:** Directe `root` code-executie via manipulatie van `voice_search_binary_path`, `PATH` of `LD_PRELOAD`.  
- **Concrete fix:** Strip alle `LD_*`/`GCONV_PATH`/`LOCPATH` env vars, dwing `PATH = "/usr/bin:/bin:/usr/local/bin"` af en beperk `validate_binary_path` tot een vaste allowlist zonder group/world-write rechten.

### FEAT-10 — `backup.py`: secret-leak (`ha_webhook_url`), stille wipe van 6 redacted keys bij `replace`, `/root/Downloads` bug & niet-atomaire restore

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/features/backup.py:30, 37-49, 67-68, 89-119, 399-403, 528-532, 767-884`  
- **Categorie:** Security & Bugs  
- **Oorzaak:** `ha_webhook_url` wordt niet geredacteerd en `voice_search_binary_path`/`local_music_dirs` worden niet beschermd; 6 `REDACTED_SETTING_KEYS` ontbreken in `PRESERVED_LOCAL_SETTING_KEYS` (worden gewist bij `replace`); `DOWNLOADS_DIR` gebruikt `~` (`/root/Downloads`) i.p.v. `DECK_HOME`; `scope="layout"` negeert `mode="merge"`; `StatsTracker.import_data()` muteert vóór settings-save en `merge` maakt geen safety-backup; dode `offline_storage_path`\-warning.  
- **Impact:** Credential-leaks, dataverlies bij restore en onzichtbare Downloads-backups.  
- **Concrete fix:** Voeg `ha_webhook_url` toe aan `REDACTED_SETTING_KEYS`, neem alle redacted keys \+ lokale exec-paden op in `PRESERVED_LOCAL_SETTING_KEYS`, gebruik `DECK_HOME/Downloads`, maak altijd een safety-backup en importeer stats pas ná succesvolle settings-save.

### FEAT-11 — `safe_mode.py`: blocking I/O op event loop, kapotte rollback ("vast in Safe Mode") & symlink-following

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/features/safe_mode.py:368-375, 564-631`  
- **Categorie:** Performance, Bugs & Security  
- **Oorzaak:** `run_diagnostics` (socket/pactl/SQLite/volledige log-read) en `_persist_settings` draaien synchroon op de event loop; één uitzondering in `registry.set_enabled()` breekt `restore_safe_mode_snapshot` af vóór `safe_mode_active = False`; `_check_storage_integrity` mist `O_NOFOLLOW` en groottebeperking.  
- **Impact:** Event-loop freezes, gebruikers permanent opgesloten in Safe Mode, en DoS via symlinks.  
- **Concrete fix:** Offload met `asyncio.to_thread()`, vang fouten per feature af tijdens rollback, en open settings met `O_NOFOLLOW` \+ `S_ISREG` \+ 10 MB limiet.

### FEAT-12 — `stats.py` & `sleep_timer.py`: totale stats-wipe bij leesfout, `game_name=None` crash, concurrent timer-race & ingeslikte `CancelledError`

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/features/stats.py:124-128, 210-223, 359-360`; `sleep_timer.py:40-52, 111-147, 210-214`  
- **Categorie:** Bugs, Edge Cases & Stabiliteit  
- **Oorzaak:** `_load_unlocked` slikt leesfouten in en laat `_save_unlocked` 30s later alle historische stats leeg overschrijven; `game_name.strip()` crasht op `None`; `SleepTimerManager.set_timer`/`stop` missen een `asyncio.Lock` en `CancelledError` wordt niet ge-re-raised (en `release_sleep_lock` is niet ge-shield).  
- **Impact:** Onomkeerbaar verlies van Deck Wrapped-historie, dubbele timers of permanent op 0% gelockte audio.  
- **Concrete fix:** Quarantaineer corrupte JSON \+ blokkeer lege overwrite na SQLite-leesfout; voeg `self._lock = asyncio.Lock()` \+ `asyncio.shield(release_sleep_lock)` \+ `raise` bij `CancelledError` toe.

### FEAT-13 — `equalizer.py`: 64 KB `stderr=PIPE` deadlock, `runuser` orphan-processen, PipeWire config-injectie (`\`) & BT-profiel reset

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/features/equalizer.py:136-142, 177-179, 545-552, 738-753, 822-882`  
- **Categorie:** Bugs & Security  
- **Oorzaak:** `stderr=subprocess.PIPE` wordt nooit uitgelezen (deadlock bij 64 KB); `kill()` zonder `start_new_session`/`killpg` lekt `pipewire`\-processen; `_is_valid_sink_name` laat `\` door (SPA-JSON config-injectie); `clear_preview()` en `route_librespot_to_eq()` wissen BT-EQ; `stop()` draait buiten `self._lock`.  
- **Impact:** Bevroren `deckify_eq_sink`, geweesde PipeWire-instanties, config-injectie en verloren BT-profielen.  
- **Concrete fix:** Gebruik `stderr=subprocess.DEVNULL`, `start_new_session=True` \+ `os.killpg`, strikte allowlist-regex `^[A-Za-z0-9._:@/-]{1,256}$`, en herstel BT-profiel in `clear_preview()`/`route_librespot_to_eq()`.

### FEAT-14 — `cutscene.py`, `spectrum.py` & `dock.py`: zombie/orphan processen, event-loop FFT/latency-oploop & oneindige `stop()`\-hang

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/features/cutscene.py:224-246, 326, 354, 415-430`; `spectrum.py:47-93, 96-112, 197-213, 274-320`; `dock.py:79-115, 176-182, 226-239, 274, 502, 627`  
- **Categorie:** Bugs & Performance  
- **Oorzaak:** `CutsceneDetector.stop()` wacht eerst op gecancelde read-thread en roept sync `proc.wait()` op event loop; `spectrum.py` lekt `pactl` bij timeout, draait 1024-punts pure-Python FFT \~23×/sec op de event loop zonder pipe-draining (oplopende visuele lag); `DockAudioSwitcher.stop()` heeft geen timeout/`kill()` en `get_detailed_sinks()` (7–11s) time-out structureel in 4s `_exec`.  
- **Impact:** Hangende plugin-unload, CPU/accu-drain, oplopende visualizer-vertraging en `TimeoutError`\-crashes bij dock hotplug.  
- **Concrete fix:** Migreer `CutsceneDetector` naar `asyncio.create_subprocess_exec`, kill+wait bij timeouts, drain `parec`\-pipe en precompute FFT-twiddles, en maak `get_detailed_sinks()` native async met parallelle `asyncio.gather`.

### FEAT-15 — `eco.py` & `bluetooth_profiles.py`: races zonder lock, blocking sysfs, verkeerde BT-sink fallback & globale latency-corruptie

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `py_modules/features/eco.py:190, 227-238, 256-277`; `bluetooth_profiles.py:123-150, 185-309`  
- **Categorie:** Bugs & Performance  
- **Oorzaak:** `PowerGovernor.wake_for_playback()` draait buiten `_eval_lock` (racet met `stop_librespot`) en `read_power_supply_state()` blokkeert elke 5s de event loop; `_resolve_active_bt_prefix()` valt bij lege `default_sink` blind terug op de eerste BT-sink (past BT-profiel toe op speakers/USB-DAC); `BluetoothProfileManager` mist een `asyncio.Lock`, past wijzigingen niet live toe en overschrijft globale `audio_latency_offset_ms` bij disconnect.  
- **Impact:** Gestopte audio bij play, BT-volume/EQ op verkeerde speakers en corrupte latency-instellingen.  
- **Concrete fix:** Lock `wake_for_playback()`, offload sysfs naar `to_thread`, verwijder de blinde BT-sink fallback en voeg `self._lock` \+ live re-apply toe aan `BluetoothProfileManager`.

### FEAT-16 — `pocket_mode.py`, `flatpak_installer.py`, `ha_emitter.py`, `wol.py` & `soundtrack.py`: crash-recovery, orphan flatpak, MQTT-botsing/cleartext, WoL SSRF & lifecycle-races

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `pocket_mode.py:168-186, 208-224`; `flatpak_installer.py:280-318, 385-419`; `ha_emitter.py:268-320`; `wol.py:37-54, 153-252`; `soundtrack.py:76, 359-396, 585-673`  
- **Categorie:** Bugs, Security & Architectuur  
- **Oorzaak:** (1) `pocket_mode` slaat `backlight_controlled: False` op vóór dimmen en wist snapshot bij mislukte restore (scherm blijft zwart op 0%). (2) `flatpak_installer` mist `start_new_session`/timeout (orphan `flatpak` houdt repo-lock). (3) `ha_emitter` hergebruikt `deckify-{pid}` als MQTT `client_id` (broker disconnects) en stuurt cleartext credentials zonder TLS bij `allow_non_local=True`. (4) `wol.py` laat willekeurige externe IP's/poorten scannen en broadcasten. (5) `soundtrack.py` racet over `await get_player_state()`, laat exit van game A game B slopen, en reset `_active_game_app_id` niet in `finally`. (6) `soundtrack.py`, `flatpak_installer.py` en `ha_emitter.py` omzeilen `TaskSupervisor` door `spawn_supervised(self, ...)`.  
- **Impact:** Zwart scherm na crash, hangende Flatpak-locks, gelekte credentials, port-scanning en vastgelopen game-soundtracks.  
- **Concrete fix:** Schrijf `backlight_controlled: True` vóór dimmen; gebruik `start_new_session` \+ `terminate_process_tree`; random `client_id` \+ TLS/HTTPS bij non-local; beperk WoL tot RFC1918/LAN; voeg `_lifecycle_seq` \+ `try/finally` \+ juiste `supervisor`\-referentie toe.

### FEAT-17 — `local_music/` & `romanize.py`: dataverlies bij unmounted SD-kaart, FLAC 16 MB/CPU DoS, foute CJK-detectie & dubbele scans

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `local_music/scanner.py:73-77, 124-130, 141-228`; `local_music/metadata.py:13, 597-624`; `romanize.py:28, 89-95, 297-298`  
- **Categorie:** Bugs, Security & Performance  
- **Oorzaak:** Niet-gemounte SD-kaarten wissen gecachete tracks uit SQLite; `MAX_FLAC_BLOCK_BYTES` (16 MiB) is dode code voor 24-bit `blk_len` en FLAC-bloklus heeft geen cap (CPU/RAM DoS); `・`/`ー` in `_RE_KATAKANA` kapen Chinese/Koreaanse scriptdetectie; overlappende/gesymlinkte roots worden dubbel gescand.  
- **Impact:** Verlies van lokale bibliotheek bij losgekoppelde SD-kaart, scanner-DoS en kapotte CJK-romanisatie.  
- **Concrete fix:** Verwijder alleen DB-entries binnen daadwerkelijk gescande `resolved_roots`, begrens FLAC tot 256 blokken & per-type limieten, sluit U+30A0/30FB/30FC uit `_RE_KATAKANA` en dedupliceer `resolved_roots`.

### FEAT-18 — `voice/`: re-entrancy races, onwerkende fallback-engines, `TimeoutError` bug, zombie-processen, lege SHA-256 hashes, `/tmp` WAV-leks & kapotte intent-parsing

- **Ernst:** `HIGH`  
- **Bestand & Regels:** `voice/service.py:382-504`; `voice/engine.py:31-45, 122-130, 173-190, 268-280`; `voice/recorder.py:25-47, 97-113`; `voice/models.py:24-49, 126-198`; `voice/intent.py:10-69, 99-123`  
- **Categorie:** Bugs, Security & Performance  
- **Oorzaak:** Async gap tussen `if self._listening:` en `self._listening = True` \+ reset vóór transcriptie; `vosk`/`sherpa_onnx` krijgen Whisper-flags; `except TimeoutError` mist `asyncio.TimeoutError` (\<3.11); 40 ms `SIGKILL`\-timeout laat zombies achter; onbegrensde blocking downloads \+ lege SHA-256 \+ mutabele `/resolve/main/`\-URL's; stemopnamen blijven na crash in `/tmp`; `"play please"`/`"Play, ..."` worden letterlijke zoekopdrachten.  
- **Impact:** Overlappende opnamen, onbruikbare model-downloads, gelekte gebruikersstemmen in `/tmp` en falende spraakcommando's.  
- **Concrete fix:** Synchrone `"starting"`\-guard \+ `try/finally`, verwijder onwerkende fallbacks, verhoog reap-timeout naar 2s, pin HuggingFace commit-SHAs \+ digests \+ max\_bytes, gebruik privé `0o700` temp-dir met startup-cleanup, en vervang prefix-matching door woordgrens-regexes.

### FEAT-19 t/m FEAT-30 — Overige MEDIUM & LOW bevindingen in `py_modules/features/`

- **FEAT-19 (`MEDIUM`, `backup.py:207-225, 318-353, 444-498`):** Unhashable `id` crash in `_merge_playlist_folders`; `2.0 == 2` in `_verify_envelope`; onbegrensde tag-lengte; `list_backups` hasht elke backup (tot 10 MB) bij iedere opvraag; `/tmp` toegestaan in `_is_existing_safe_offline_dir`.  
- **FEAT-20 (`MEDIUM`, `safe_mode.py:25-38, 162-169, 426-440, 567`, `stats.py:19-20, 146, 225-233, 268-269, 387-429, 458-498`):** `_read_log_tail` leest hele log vanaf byte 0; `_check_error_log` negeert `enabled_map`; `StatsTracker` accepteert ongeldige/toekomstige datums, telt Repeat-One maar 1× en herschrijft elke 30s de volledige JSON onder `self._lock`.  
- **FEAT-21 (`MEDIUM`, `cutscene.py:248-255, 327-350`, `equalizer.py:477-493, 646-656`):** Verkeerd attribuut `_librespot_proc` (PID-exclusie werkt niet); audio blijft geduckt bij EOF/disable; overbodige `pw-cli` na start en 50 ms `runuser`\-polling.  
- **FEAT-22 (`MEDIUM`, `dock.py:353, 379-398, 464-496, 553-584, 634-638`, `eco.py`):** Dubbele sink-switch bij USB+HDMI dock; `_restore_pre_dock` negeert FSM; blocking hardware-reads in `get_tv_hardware_context`; `PowerGovernor._monitor_loop` reset `_running` niet in `finally`.  
- **FEAT-23 (`MEDIUM`, `soundtrack.py:55-58, 135-147, 194-199, 268-282, 523-547, 695-738`):** `_sanitize_profile` wist alle Spotify `https://` cover-URL's (en laat `javascript:` door\!); ongevalideerde `item_id` in API-pad; `OverflowError`/`bool`\-coercie; dode `unbound_policy == "pause"` voor EQ-only profielen.  
- **FEAT-24 (`MEDIUM`, `ha_emitter.py:337-413`):** Debounce-cancellation breekt lopende `_dispatch_payload()` af en lekt sibling-futures; MQTT-topicvalidatie mist `+`/`#`/`\x00`.  
- **FEAT-25 (`MEDIUM`, `local_music/metadata.py:245-313, 369-431, 518-521, 665-677`, `scanner.py:172-200`):** Latin-1 superscript `ValueError` in `_parse_year`; onnodige 8 MB ID3v2-kopieën; TOCTOU in `find_folder_cover`; 1 groot Vorbis-comment breekt resterende tags af; ID3 compressie/encryptie-flags genegeerd; MP3 false-sync; corrupte tracks blijven in cache; 20× dubbele folder-cover reads & opslag.  
- **FEAT-26 (`MEDIUM`, `romanize.py:29-31, 115, 222-258, 341, 369-376`, `cjk_tables.py:200`):** $O(N\times M)$ `align_romalrc_to_lines`; NFD Hangul ongeromaniseerd; kapotte sokuon op Kanji \+ dode 4-char key `"愛してる"`.  
- **FEAT-27 (`MEDIUM`, `voice/recorder.py:239-280`, `service.py:22, 49-55, 252-328, 431-484`, `models.py:157-166, 306-321`):** `parec` EOF geeft `ok: True`; vastgelopen `"error"`/`"routing"` states; `_dispatch_playback_intent` silent `ok: True`; `score_match` auto-play false positives; TOCTOU in `delete_voice_model` \+ ontbrekende `fsync`.  
- **FEAT-28 t/m FEAT-30 (`LOW`, diverse bestanden in `py_modules/features/`):** Dead state (`_running`, `_initial_track_id`), `None`\-crash in `_normalize_cached_index`, UTF-16 BOM-lekkage, lege ID3-frames in `setdefault`, `align_romalrc_to_lines` dropt extra keys, CRLF in `cjk_tables.py`, gedupliceerde terminate-helpers en strakke koppeling aan private plugin-attributen.

## Map 6: `contracts/`, `py_modules/contracts/`, `src/contracts/`

`scripts/codegen.py --check` rapporteert 0 gedrifte bestanden, maar de onderliggende codegenerator, dataclasses en handgeschreven TypeScript-contracten (`src/contracts/types.ts`) bevatten structurele fouten waardoor strikte RPC-validatie faalt, 23 settings onmogelijk op te slaan zijn en gevaarlijke instellingen ongevalideerd doorgelaten worden.

### Overzicht Bevindingen Map 6

| ID | Severity | Categorie | Locatie | Kernprobleem |
| :---- | :---- | :---- | :---- | :---- |
| `CONT-01` | CRITICAL | Schema / Codegen | `contracts/rpc.schema.json:467,637,796,808,850`, `scripts/codegen.py:142-143` | 5 kapotte cross-file `$ref`\-verwijzingen naar modellen in andere schema-bestanden |
| `CONT-02` | CRITICAL | Contract / Config | `py_modules/contracts/settings.py:15-404`, `py_modules/core/config.py:118-227`, `py_modules/rpc/settings_rpc.py:660-661` | 23 `SettingsV2`\-keys ontbreken in `DEFAULT_SETTINGS`, waardoor `set_setting()` ze afwijst |
| `CONT-03` | CRITICAL | Runtime Contract | `py_modules/contracts/playback.py:85-135`, `src/contracts/validators.ts:76-122` | 6 strikte `@contract(passthrough=False)` / `v.strictObject` RPC-responses geschonden door backend |
| `CONT-04` | CRITICAL | Codegen / Defaults | `src/contracts/settingsMeta.ts:176-180,200-204,214-218,674-698,772-776,796-800,850-854,878-882`, `scripts/codegen.py:307` | Alle 12 `default_factory`\-collecties krijgen `"default": null` door negeren `f.default_factory` |
| `CONT-05` | HIGH | Security / Validation | `py_modules/rpc/settings_rpc.py:883-895`, `contracts/settings.schema.json` | 36 van 108 setting-keys (o.a. paden, MQTT, webhooks, WoL, kill-switches) missen security/bounds-validatie |
| `CONT-06` | HIGH | Codegen / Type Safety | `scripts/codegen.py:101-102,188-189,208-209` | `FieldMeta` (`min`/`max`/`step`/`options`) wordt gestript en `int`/`float` mappen beide naar `v.number()` |
| `CONT-07` | HIGH | RPC Contract Drift | `py_modules/contracts/rpc.py:442-648` | 4 ontbrekende publieke RPC's, 6 arity-mismatches en 2 type-mismatches t.o.v. `Plugin` |
| `CONT-08` | HIGH | Config Sanitization | `py_modules/core/config.py:553-554`, `py_modules/rpc/settings_rpc.py:613-623,728-732,789-793` | `_sanitize_flat_settings()` reset geldige `eq_preset="tv_soundbar"` naar `"flat"`; `NaN`/`Infinity` en `bool`\-bypass |
| `CONT-09` | HIGH | TypeScript Drift | `src/contracts/types.ts:320-428,384` | Enum-drift (`"auto_pause"` vs `"pause"`), 25 ontbrekende `EngineSettings`\-velden, 17 onveilige `as unknown as` casts |
| `CONT-10` | HIGH | Defaults / Options | `src/contracts/settingsMeta.ts`, `py_modules/core/config.py` | Default-drift tussen `settingsMeta.ts` en `config.py`; `preferred_podcast_speed` float default vs string options |
| `CONT-11` | MEDIUM | RPC Schema | `py_modules/contracts/rpc.py`, `contracts/rpc.schema.json` | 21+ nullability-mismatches in `RPC_SPECS` en ontbrekende `methods`\-definities in `rpc.schema.json` |
| `CONT-12` | MEDIUM | Contract / UI | `contracts/settings.schema.json`, `src/app/DeckifyOverlayWrapper.tsx:392` | `toast_position` mist `enum`\-constraint en gebruikt underscore vs hyphen mismatch |
| `CONT-13` | MEDIUM | Bounds / Step | `py_modules/contracts/settings.py` | Niet-uitgelijnde `min`/`max`/`step` op `audio.bitrate` (96..320 step 64\) en `cache_quota_mb` (250..1024 step 64\) |
| `CONT-14` | MEDIUM | Type Safety | `src/contracts/types.ts` | `ChordBindingsMap` mist `voice_search` |
| `CONT-15` | MEDIUM | Runtime Crash | `src/contracts/types.ts:786-802` | `normalizeFeatureStatuses` en `isFeatureActive` crashen op `[null]` |
| `CONT-16` | MEDIUM | Contract Strictness | `py_modules/contracts/` | `FeatureStatus` mist `@contract(passthrough=False)` |
| `CONT-17` | LOW | Schema Consistency | `contracts/rpc.schema.json` | Inconsistente `ok`\-requiredness en `RepeatResult.repeat_state` mist enum-beperking |
| `CONT-18` | LOW | Maintainability / Bundle | `contracts/README.md`, `src/contracts/types.ts:546-575`, `src/contracts/settingsMeta.ts` | Verouderde README, ontbrekende `RpcEnvelope`\-export, `SyncedLine.timeMs` camelCase, 22.5KB niet-tree-shakeable `SETTINGS_META`, mixed CRLF/LF |

### Kritieke & Hoge Bevindingen (Detail & Fixes)

#### `CONT-01` \[CRITICAL\] — 5 kapotte cross-file `$ref`\-verwijzingen in `contracts/rpc.schema.json`

- **Locatie:** `contracts/rpc.schema.json:467,637,796,808,850` en `scripts/codegen.py:142-143`  
- **Oorzaak:** `scripts/codegen.py` genereert lokale `#/$defs/<Type>`\-verwijzingen voor `SpotifyDevice`, `SyncedLine`, `QueueItem` en `FeatureStatus`, terwijl die types in andere JSON Schema-bestanden staan en niet in `$defs` van `rpc.schema.json` zijn opgenomen.  
- **Impact:** Elke standaard JSON Schema-validator (Ajv, `jsonschema`, IDE-validatie) faalt op `rpc.schema.json` met onoplosbare referenties.  
- **Fix:** Laat `scripts/codegen.py` voor elk doelbestand transitief alle gerefereerde dataclasses verzamelen en meeschrijven in `$defs`, of gebruik expliciete relatieve file-refs (`playback.schema.json#/$defs/SpotifyDevice`).

#### `CONT-02` \[CRITICAL\] — 23 `SettingsV2`\-keys ontbreken in `DEFAULT_SETTINGS`

- **Locatie:** `py_modules/contracts/settings.py:15-404`, `py_modules/core/config.py:118-227`, `py_modules/rpc/settings_rpc.py:660-661`  
- **Oorzaak:** `set_setting()` valideert keys tegen `DEFAULT_SETTINGS` in `config.py` in plaats van tegen de canonieke `SettingsV2`\-contractdefinitie. 23 nieuwe of geneste `SettingsV2`\-keys ontbreken in `DEFAULT_SETTINGS`.  
- **Impact:** Elke poging vanuit de UI om een van deze 23 instellingen op te slaan wordt door de backend afgewezen met `unknown setting`.  
- **Fix:** Genereer `DEFAULT_SETTINGS` direct uit `SettingsV2` (single source of truth) of voeg een CI-contracttest toe die `set(DEFAULT_SETTINGS.keys()) == set(SettingsV2.flat_keys())` afdwingt.

#### `CONT-03` \[CRITICAL\] — 6 strikte RPC-returncontracten geschonden door werkelijke backend-responses

- **Locatie:** `py_modules/contracts/playback.py:85-135`, `src/contracts/validators.ts:76-122`  
- **Oorzaak:** Zes contracten zijn gemarkeerd als `@contract(passthrough=False)` (Valibot `v.strictObject`), maar de backend retourneert extra of afwijkende velden:  
  - `StatusResponse`: retourneert extra `binary_found` en `last_event`; gedeclareerde velden `engine_settings` en `travel_mode_show_when_online` zijn dood.  
  - `StartEngineResult`: extra `audio_backend`, `message`.  
  - `StartOAuthResult`: extra `purpose`.  
  - `DuckingMutationResult`: extra `skipped`, `ducked`.  
  - `LyricsOffsetResult`: extra `error`, `track_id`.  
  - `TravelModeResult`: extra `success`, `travel_mode_manual`.  
- **Impact:** `invokeValidated()` gooit uitzonderingen in dev/test en spamt `console.warn` bij elke poll/actie in productie.  
- **Fix:** Synchroniseer de dataclass-velden met de daadwerkelijke backend-returnwaarden (verwijder dode velden, voeg echte velden getypeerd toe) en draai `scripts/codegen.py`.

#### `CONT-04` \[CRITICAL\] — `settingsMeta.ts` genereert `"default": null` voor alle 12 `default_factory`\-collecties

- **Locatie:** `src/contracts/settingsMeta.ts:176-180,200-204,214-218,674-698,772-776,796-800,850-854,878-882`, `scripts/codegen.py:307`  
- **Oorzaak:** `scripts/codegen.py:307` leest alleen `f.default` en negeert `f.default_factory`, waardoor `list`/`dict`\-settings als `null` worden geëmit.  
- **Impact:** UI-resetknoppen en fallback-logica die `SETTINGS_META[key].default` gebruiken schrijven `null` naar collectie-settings, wat `.map()`/`Object.keys()` crashes veroorzaakt.  
- **Fix:** Evalueer `f.default_factory()` in `scripts/codegen.py` wanneer `f.default is dataclasses.MISSING` en `f.default_factory is not dataclasses.MISSING`.

#### `CONT-05` \[HIGH\] — Geen security- of bounds-validatie op 36 van de 108 settings

- **Locatie:** `py_modules/rpc/settings_rpc.py:883-895`, `contracts/settings.schema.json`  
- **Oorzaak:** 36 keys vallen door de `if/elif`\-keten naar `return value, None`, waaronder `offline_storage_path`, `voice_search_binary_path`, `local_music_dirs`, `ha_webhook_url`, `ha_mqtt_*`, `wol_hosts`, `feature_kill_switches` en `safe_mode_*`.  
- **Impact:** Willekeurige paden (path traversal / binary hijacking), ongeldige/interne SSRF-URL's en ongecontroleerde collecties worden ongefilterd geaccepteerd en opgeslagen.  
- **Fix:** Vervang de fallthrough door een default-deny validator per key op basis van `SettingsV2` metadata, inclusief strikte pad-allowlists, URL-scheme checks (`https://` / private-LAN policy) en max lengte/aantal elementen.

#### `CONT-06` \[HIGH\] — `codegen.py` stript `FieldMeta`\-constraints en verliest `int`\-distinctie

- **Locatie:** `scripts/codegen.py:101-102,188-189,208-209`  
- **Oorzaak:** `FieldMeta` (`min`, `max`, `step`, `options`) wordt niet vertaald naar JSON Schema (`minimum`/`maximum`/`multipleOf`/`enum`) of Valibot (`v.minValue`/`v.maxValue`/`v.integer`/`v.finite`). Zowel `int` als `float` mappen naar `v.number()`.  
- **Impact:** Alle 63 integer-velden accepteren `1.5`, `NaN` en `Infinity` op de RPC-grens.  
- **Fix:** Emit `v.pipe(v.number(), v.finite(), v.integer(), ...)` voor `int` en `v.pipe(v.number(), v.finite(), ...)` voor `float`, en projecteer alle `FieldMeta`\-grenzen naar zowel JSON Schema als Valibot.

#### `CONT-07` \[HIGH\] — `RPC_SPECS` vs `Plugin`: ontbrekende RPC's, arity- en type-mismatches

- **Locatie:** `py_modules/contracts/rpc.py:442-648`  
- **Oorzaak:** Handmatig bijgehouden `RPC_SPECS` wijkt af van de feitelijke `Plugin`\-methodes:  
  - 4 ontbrekende publieke RPC's: `get_sleep_timer_status`, `play_track`, `set_native_mix`, `toggle_like`.  
  - 6 arity-mismatches: `get_playlist_tracks` (3 vs 4), `manage_playlist_folder` (4 vs 5), `play_tracks` (4 vs 5), `reorder_playlist_tracks` (7 vs 5), `reorder_queue_track` (3 vs 4), `smart_shuffle_playlist` (3 vs 4).  
  - 2 type-mismatches: `set_eq_bands` en `preview_eq_bands` declareren `list[int]` i.p.v. `list[float]`.  
- **Impact:** Frontend-wrappers die uit `RPC_SPECS` zijn afgeleid veroorzaken runtime `TypeError`s in Python.  
- **Fix:** Introspecteer `Plugin`\-methodesignatures met `inspect.signature()` in een verplichte contracttest zodat elke arity-, naam- of type-afwijking CI direct laat falen.

#### `CONT-08` \[HIGH\] — `_sanitize_flat_settings()` vernietigt geldige EQ-preset; `NaN`/`Infinity` en `bool`\-bypass

- **Locatie:** `py_modules/core/config.py:553-554`, `py_modules/rpc/settings_rpc.py:613-623,728-732,789-793`  
- **Oorzaak:** De allowlist voor `eq_preset` in `_sanitize_flat_settings()` mist `"tv_soundbar"` en reset deze naar `"flat"`. In `settings_rpc.py` faalt `isinstance(value, (int, float))` op `bool` (want `isinstance(True, int) is True`, dus `True -> 1`) en mist `math.isfinite(value)`.  
- **Impact:** Gebruikers met TV/Soundbar-EQ verliezen hun preset bij elke herstart; `NaN`/`Infinity` kunnen JSON-serialisatie of audio-DSP breken.  
- **Fix:** Deel de preset-allowlist uit één constante, controleer altijd `not isinstance(value, bool)` vóór numerieke checks, en eis `math.isfinite(value)`.

#### `CONT-09` \[HIGH\] — Handgeschreven `src/contracts/types.ts` gedrift t.o.v. backend en Valibot-validators

- **Locatie:** `src/contracts/types.ts:320-428,384`  
- **Oorzaak:** `types.ts` wordt met de hand onderhouden: `soundtrack_unbound_policy` gebruikt `"auto_pause"` i.p.v. backend `"pause"`, `EngineSettings` mist 25 `SettingsV2`\-velden en bevat 1 niet-bestaand veld (`spotify_client_installed`), en nullability-drift dwingt 17 onveilige `as unknown as v.BaseSchema<...>` casts af (waarbij `InstalledGamesSchema` zelfs `{ ok: false }` doorlaat als `InstalledGame[]`).  
- **Impact:** TypeScript geeft schijnveiligheid terwijl runtime-objecten ontbrekende keys of fout-objecten bevatten.  
- **Fix:** Genereer TypeScript-interfaces direct vanuit `scripts/codegen.py` (of leid ze af met `v.InferOutput<typeof Schema>`) en verwijder alle `as unknown as` casts.

#### `CONT-10` \[HIGH\] — Default-drift tussen `settingsMeta.ts` en `config.py` \+ type-mismatch `preferred_podcast_speed`

- **Locatie:** `src/contracts/settingsMeta.ts`, `py_modules/core/config.py`  
- **Oorzaak:** Meerdere defaults in `settingsMeta.ts` wijken af van `config.py`, en `preferred_podcast_speed` heeft een numerieke `default: 1.0` tegenover string `options: ["1.0", ...]`.  
- **Impact:** Dropdowns herkennen de standaardwaarde niet als geselecteerd en UI-resets zetten andere waarden dan de backend.  
- **Fix:** Unificeer defaults in `SettingsV2` en maak `preferred_podcast_speed` consistent numeriek (of string) in zowel `default` als `options`.

### Medium & Low Bevindingen (Compact)

- **`CONT-11` \[MEDIUM\]** (`py_modules/contracts/rpc.py`, `contracts/rpc.schema.json`): 21+ nullability-mismatches in `RPC_SPECS` en ontbrekende `methods`\-sectie in `rpc.schema.json`. Fix: genereer `methods` uit `RPC_SPECS` en synchroniseer `Optional[...]`.  
- **`CONT-12` \[MEDIUM\]** (`contracts/settings.schema.json`, `src/app/DeckifyOverlayWrapper.tsx:392`): `toast_position` mist een `enum`\-constraint en mixt underscores (`top_right`) met hyphens (`top-right`). Fix: leg één canonieke enum vast in `SettingsV2` en migreer oude waarden.  
- **`CONT-13` \[MEDIUM\]** (`py_modules/contracts/settings.py`): `audio.bitrate` (`96..320`, step `64`) en `cache_quota_mb` (`250..1024`, step `64`) zijn niet deelbaar op de grenzen, waardoor sliders de bovengrens nooit exact bereiken. Fix: gebruik expliciete discrete opties voor bitrate (`96, 160, 320`) en align `cache_quota_mb` (`256..1024`, step `64`).  
- **`CONT-14` \[MEDIUM\]** (`src/contracts/types.ts`): `ChordBindingsMap` mist `voice_search`, waardoor bindings hiervoor ongetypeerd zijn. Fix: voeg `voice_search` toe aan het gegenereerde binding-type.  
- **`CONT-15` \[MEDIUM\]** (`src/contracts/types.ts:786-802`): `normalizeFeatureStatuses` en `isFeatureActive` crashen met een `TypeError` wanneer de array `[null]` bevat. Fix: filter non-object entries (`entry != null && typeof entry === "object"`) vóór property-access.  
- **`CONT-16` \[MEDIUM\]** (`py_modules/contracts/`): `FeatureStatus` mist `@contract(passthrough=False)`, waardoor onbekende velden stilzwijgend doorkomen. Fix: voeg `@contract(passthrough=False)` toe.  
- **`CONT-17` \[LOW\]** (`contracts/rpc.schema.json`): Inconsistente `ok`\-requiredness tussen RPC-resultaten en `RepeatResult.repeat_state` mist een enum (`"off" | "track" | "context"`). Fix: harmoniseer `ok` in de basis-envelope en voeg `Literal["off", "track", "context"]` toe.  
- **`CONT-18` \[LOW\]** (`contracts/README.md`, `src/contracts/types.ts:546-575`, `src/contracts/settingsMeta.ts`): Verouderde README, ontbrekende `RpcEnvelope`\-export, inconsistente camelCase `SyncedLine.timeMs`, 22.5KB niet-tree-shakeable `SETTINGS_META`\-object en mixed CRLF/LF in `types.ts`. Fix: normaliseer LF via `.gitattributes`, exporteer `RpcEnvelope`, splits `SETTINGS_META` of lazy-load in Settings, en werk `contracts/README.md` bij.

## Map 7: `src/core/`, `src/index.tsx`, `src/types.d.ts`, `src/utils.ts`

De frontend-kern bevat vier directe RPC-contractbreuken (waaronder twee met gevaarlijke neveneffecten: onbedoelde Steam Deck shutdown en destructieve backup-restore zonder checksum-check), een potentiële React infinite-render loop in `storeFactory.ts`, en kwetsbare lifecycle-/menu-patching op Steam's hoofdmenu.

### Overzicht Bevindingen Map 7

| ID | Severity | Categorie | Locatie | Kernprobleem |
| :---- | :---- | :---- | :---- | :---- |
| `FE-CORE-01` | CRITICAL | RPC Contract | `src/core/rpc/library.ts:106-117`, `py_modules/rpc/library_mixin.py:131-146` | `reorderPlaylistTracks` stuurt 7 args naar 5-arg Python-methode (+ foutieve kwarg `track_uri=`) \-\> gegarandeerde `TypeError` |
| `FE-CORE-02` | CRITICAL | RPC Contract | `src/core/rpc/playback.ts:97-102`, `py_modules/rpc/playback_mixin.py:125-138` | `reorderQueueTrack` stuurt `tracks[]` als 3e arg `track_uid: str` (+ niet-bestaande kwarg `track_uid=`) \-\> gegarandeerde crash |
| `FE-CORE-03` | CRITICAL | RPC / Destructive | `src/core/rpc/playback.ts:174-179`, `py_modules/rpc/playback_mixin.py:166-177` | `setSleepTimer(minutes, endOfTrack, fadeOut)` vs `(minutes, shutdown_on_finish, end_of_track)` \-\> `endOfTrack=true` zet Steam Deck uit |
| `FE-CORE-04` | CRITICAL | RPC / Data Loss | `src/core/rpc/settings.ts:170-176` | `restoreProfileBackup` noemt 4e arg `allow_unverified` als `dryRun` \-\> `dryRun=true` overschrijft profiel destructief zonder checksum |
| `FE-CORE-05` | CRITICAL | Steam UI Patch | `src/core/steamMenu.tsx:178-217,224-230` | Onvolledige `dispose()` laat `wrapper`/`innerWrapper` actief op gestapelde plugin-patches of gemounte Fibers |
| `FE-CORE-06` | CRITICAL | React State | `src/core/stores/storeFactory.ts:78-89` | `createStoreHook` geeft ongecachete derived selector door aan `useSyncExternalStore` \-\> infinite re-render loop |
| `FE-CORE-07` | HIGH | Lifecycle / Races | `src/index.tsx:50-61,215-249,285-302` | `DeckifyRouteOpener` annuleert eigen timeout; Game-launch race wist Game B; enkele `try` in `onDismount` lekt bussen/styles |
| `FE-CORE-08` | HIGH | Runtime / Concurrency | `src/core/pluginRuntime.tsx:114-124,279-291,315-342,503-511,692-695,748-757,873-892` | Permanente modal-lockout bij throw; volume-chord race; ontbrekende seq-guard in track-notificaties; `unregisterHandle` abort |
| `FE-CORE-09` | HIGH | Theme / CSS | `src/core/themeBus.ts:25,65-77,130-145`, `src/core/styles.ts:20,130` | Unhandled promise rejections, ontbrekende ref-counting in `registerThemeDocument`, ongeldige CSS `clamp(0.875, 1vw, 1.35)` |
| `FE-CORE-10` | HIGH | RPC / Security | `src/core/rpc/playback.ts:123-126`, `src/core/rpc/base.ts:120-145`, `src/core/rpc/settings.ts:108-113,235-240`, `src/core/rpc/coalesce.ts:126-128` | Omgekeerde `startRadio`\-args, `console.warn` lekt raw RPC payloads, AbortSignal-race, onveilige union-casts, geen RPC-timeout, 131 `invokeOk`\-bypasses |
| `FE-CORE-11` | HIGH | Input / Chords | `src/core/chords.ts:12,44-49,58,228-244,368-477` | `SELECT`/`START` triggeren `STEAM_GUIDE` chords in games; `isValidButtonId(0)` accepteert `INVALID`; stuck-button state op gemiste `onButtonUp` |
| `FE-CORE-12` | HIGH | Steam UI Stability | `src/core/steamMenu.tsx:120-160,178-199,224-230` | Geen `try/catch` in render-wrappers \+ in-place ReactElement/array-mutatie kan Steam Main Menu crashen; `REVISION` wist `s.entries` niet |
| `FE-CORE-13` | HIGH | Stores Integrity | `src/core/stores/storeFactory.ts:40-44`, `authStore.ts:31-50`, `playbackStore.ts:44-61` | `notify()` zonder error-isolatie; gedeelde mutable arrays bij `reset()`; stale credentials/track/duration; `lastSyncedAt` breekt `shallowEqual` |
| `FE-CORE-14` | MEDIUM | UI / Focus | `src/index.tsx:119` | `SteamMenuPositionPickerModal` rendert dubbele `2px solid` focus-outline |
| `FE-CORE-15` | MEDIUM | Lifecycle / Perf | `src/index.tsx` | Dubbele `applyThemeBusSync` \+ niet-geannuleerde init-RPC bij snelle unmount |
| `FE-CORE-16` | MEDIUM | Parsing | `src/utils.ts:15-31` | `parseLrc` faalt op multi-timestamp regels en timestamps `>= 100` minuten |
| `FE-CORE-17` | MEDIUM | Security / Runtime | `src/core/pluginRuntime.tsx:764-781` | `http://127.0.0.1` prefix-bypass, `data:text/html`\-risico en unhandled rejection in image/URL-helper |
| `FE-CORE-18` | MEDIUM | State Sync | `src/core/pluginRuntime.tsx` | Cross-track like rollback en ontbrekende sequence-guard bij lyrics-toggle |
| `FE-CORE-19` | MEDIUM | UX / Notifications | `src/core/pluginRuntime.tsx` | Dubbele notificaties (zowel toast als banner voor dezelfde fout/gebeurtenis) |
| `FE-CORE-20` | MEDIUM | Memory / Time | `src/core/bannerBus.ts:30-31` | Onbegrensde `bannerBus`\-maps en niet-monotone `Date.now()`\-klok |
| `FE-CORE-21` | MEDIUM | Perf / Rendering | `src/core/themeBus.ts` | Redundante `:root` style-mutaties en herhaalde canvas-kleurextracties voor dezelfde albumcover |
| `FE-CORE-22` | MEDIUM | Accessibility | `src/core/styles.ts:8,10` | Contrastbug: `--deckify-surface-hover` heeft exact dezelfde kleurwaarde als `--deckify-text-muted` |
| `FE-CORE-23` | MEDIUM | RPC Maintenance | `src/core/rpc/` | 10 foutief benoemde RPC-parameters (`playAiDj`, `removeQueueTrack`, `controlPlayback`, e.a.) |
| `FE-CORE-24` | MEDIUM | Async / Coalesce | `src/core/rpc/coalesce.ts` | Stilzwijgend inslikken van errors, overlappende async-races, `NaN` in `step()`, cross-realm `isAbortError` |
| `FE-CORE-25` | MEDIUM | Client Validation | `src/core/rpc/settings.ts` | Ontbrekende client-side validatie op URL's, SHA-256 checksums en bestandsnamen |
| `FE-CORE-26` | MEDIUM | Input / Chords | `src/core/chords.ts` | Reserved-chord inconsistentie, ontbrekende Push-to-Talk `onRelease`, `disarmed` blokkeert lagere kandidaten |
| `FE-CORE-27` | LOW | Memory / Stores | `src/core/steamMenu.tsx`, `src/core/stores/` | 32-tree retentie in `steamMenu.tsx`; `shallowEqual` null-guard, `NaN`\-volume, niet-atomische `navigateModalBack`, no-op re-renders in `patchSettings`, `*ForTest`\-exports in prod-barrel |
| `FE-CORE-28` | LOW | Edge Case | `src/utils.ts` | `formatMs(Infinity)` retourneert `"Infinity:NaN"` i.p.v. veilige fallback `"0:00"` |

### Kritieke & Hoge Bevindingen (Detail & Fixes)

#### `FE-CORE-01` \[CRITICAL\] — `reorderPlaylistTracks` arity- en kwarg-mismatch

- **Locatie:** `src/core/rpc/library.ts:106-117`, `py_modules/rpc/library_mixin.py:131-146`, `py_modules/features/playlists.py:843`  
- **Oorzaak:** De frontend stuurt 7 positionele argumenten terwijl `library_mixin.py` er 5 verwacht; bovendien geeft de mixin een ongeldige keyword-argument `track_uri=` door aan `playlists.py:843`.  
- **Impact:** Playlist-herordening crasht gegarandeerd met een Python `TypeError`.  
- **Fix:** Harmoniseer de 5-parameter signature over `library.ts`, `RPC_SPECS`, `library_mixin.py` en `playlists.py` (en fix de kwarg-naam) met een end-to-end contracttest.

#### `FE-CORE-02` \[CRITICAL\] — `reorderQueueTrack` stuurt `tracks[]` als `track_uid: str`

- **Locatie:** `src/core/rpc/playback.ts:97-102`, `py_modules/rpc/playback_mixin.py:125-138`, `py_modules/features/queue.py:323`  
- **Oorzaak:** `reorderQueueTrack` geeft een array `tracks[]` mee op positie 3 waar Python `track_uid: str` verwacht, en `playback_mixin.py` stuurt bovendien een niet-bestaande kwarg `track_uid=` door naar `queue.py:323`.  
- **Impact:** Wachtrij-herordening crasht altijd.  
- **Fix:** Align de parameters van `reorder_queue_track` tussen `playback.ts`, `playback_mixin.py` en `queue.py` op exact één contract (bijv. `from_index: int, to_index: int, expected_uri: str | None`).

#### `FE-CORE-03` \[CRITICAL\] — `setSleepTimer` parameter-verwisseling veroorzaakt onbedoelde Steam Deck shutdown

- **Locatie:** `src/core/rpc/playback.ts:174-179`, `py_modules/rpc/playback_mixin.py:166-177`  
- **Oorzaak:** TypeScript declareert `setSleepTimer(minutes, endOfTrack, fadeOut)`, maar Python ontvangt `(minutes, shutdown_on_finish, end_of_track)`.  
- **Impact:** Een gebruiker die "Stop aan het einde van dit nummer" (`endOfTrack = true`) aanzet, activeert onbedoeld `shutdown_on_finish = True` en laat de Steam Deck afsluiten.  
- **Fix:** Pas `setSleepTimer` aan op de exacte backend-volgorde `(minutes, shutdownOnFinish, endOfTrack)` of schakel over op één named options-object met strikte Valibot- en Pydantic/dataclass-validatie.

#### `FE-CORE-04` \[CRITICAL\] — `restoreProfileBackup` behandelt `dryRun=true` als `allow_unverified=True`

- **Locatie:** `src/core/rpc/settings.ts:170-176`  
- **Oorzaak:** De 4e parameter van de Python-RPC is `allow_unverified: bool`, maar `settings.ts` noemt deze `dryRun` en serialiseert `undefined` als `null`.  
- **Impact:** Een gebruiker of caller die een veilige dry-run denkt uit te voeren (`dryRun = true`) overschrijft in werkelijkheid het actieve profiel destructief zónder checksum-verificatie.  
- **Fix:** Hernoem de parameter naar `allowUnverified` (default `false`), implementeer desgewenst een aparte `preview_profile_backup` RPC voor dry-runs, en blokkeer `allow_unverified=True` achter expliciete bevestiging.

#### `FE-CORE-05` \[CRITICAL\] — Onvolledige `dispose()` in `steamMenu.tsx` breekt gestapelde plugin-patches

- **Locatie:** `src/core/steamMenu.tsx:178-217,224-230`  
- **Oorzaak:** `dispose()` herstelt alleen de buitenste referentie zonder `disposed`\-vlag of `PATCH_MARKER`. Als een andere Decky-plugin na Deckify dezelfde Steam-menucomponent patcht, of als React Fibers nog naar `wrapper`/`innerWrapper` verwijzen, blijven Deckify-wrappers actief draaien na unload.  
- **Impact:** Geheugenlekken, dubbele menu-items na herladen en crashes bij plugin-updates.  
- **Fix:** Voeg een `disposed = false` guard toe aan zowel `wrapper` als `innerWrapper` die bij `disposed === true` direct de originele functie delegeert, en gebruik een symbolische `PATCH_MARKER` om dubbele patching te voorkomen.

#### `FE-CORE-06` \[CRITICAL\] — `createStoreHook` veroorzaakt React infinite re-render loop

- **Locatie:** `src/core/stores/storeFactory.ts:78-89`  
- **Oorzaak:** `createStoreHook` geeft `() => selector(store.getState())` direct door als `getSnapshot` aan `useSyncExternalStore`. Wanneer `selector` een nieuw object of nieuwe array retourneert, detecteert React elke render een nieuwe referentie.  
- **Impact:** `Maximum update depth exceeded` crash zodra een component een afgeleide selector met object/array gebruikt.  
- **Fix:** Cache de laatste `(state, selectedValue)` binnen `useRef` met `shallowEqual`\-vergelijking (zoals `useShallow` in Zustand), zodat `getSnapshot` stabiele referenties retourneert zolang de inhoud gelijk blijft.

#### `FE-CORE-07` \[HIGH\] — Lifecycle-races en lekkende cleanups in `src/index.tsx`

- **Locatie:** `src/index.tsx:50-61,215-249,285-302`  
- **Oorzaak:** `DeckifyRouteOpener` roept `NavigateBack()` aan waardoor de component direct unmount en de eigen `setTimeout(openExpandedView, 100)` wordt geannuleerd. In `setupAppLifetimeListener` kan een trage `await` een nieuw gestarte Game B overschrijven of timers lekken na dismount. In `onDismount` wikkelt één enkele `try`\-block alle cleanups, waardoor één fout alle overige teardown-stappen (bussen, styles, listeners) overslaat.  
- **Impact:** Route-navigatie opent de uitgebreide view niet betrouwbaar; game-soundtracks raken uit sync; reload laat spook-listeners achter.  
- **Fix:** Verplaats de `openExpandedView`\-trigger buiten de unmounting route-component; gebruik een monotone generatieteller \+ `disposed`\-vlag in `setupAppLifetimeListener`; isoleer elke cleanup in `onDismount` met een eigen `try/catch`\-helper.

#### `FE-CORE-08` \[HIGH\] — Modal-lockout, volume-chord race en ontbrekende seq-guard in `pluginRuntime.tsx`

- **Locatie:** `src/core/pluginRuntime.tsx:114-124,279-291,315-342,503-511,692-695,748-757,873-892`  
- **Oorzaak:** Als `showModal` in `openExpandedView` gooit, wordt de open-lock nooit gereset (permanente lockout \+ blijvende chord-suppressie). `handleVolumeChord` heeft een read-modify-write race die snelle volumestappen dropt en de like-state overschrijft. `handleTrackMetadataNotification` mist een sequence-guard en een `try/catch` rond `showTrackToaster`. Een gooiende handle in `unregisterHandle` breekt chord-cleanup af.  
- **Impact:** Gebruiker kan de uitgebreide speler niet meer openen zonder Steam-herstart; volume-chords voelen kapot aan; track-toasts tonen verouderde metadata.  
- **Fix:** Gebruik `try/finally` rond `showModal`; serialiseer volume-deltas via een coalescing queue zonder like-state te muteren; voeg een `metadataSeq`\-teller \+ `try/catch` toe; vang fouten per handle in `unregisterHandle`.

#### `FE-CORE-09` \[HIGH\] — `themeBus.ts` unhandled rejections & ontbrekende ref-counting; ongeldige CSS `clamp()`

- **Locatie:** `src/core/themeBus.ts:25,65-77,130-145`, `src/core/styles.ts:20,130`  
- **Oorzaak:** `syncThemeFromState` laat async promises onafgehandeld. `registerThemeDocument` gebruikt een `Set` i.p.v. ref-counting per `Document`, waardoor het unmounten van één sibling-component de theme-updates voor het hele venster uitschakelt. `styles.ts` gebruikt `clamp(0.875, 1vw, 1.35)` — het mixen van `<number>` en `<length>` maakt de hele property Invalid At Computed Value Time (IACVT).  
- **Impact:** Theme-updates stoppen plotseling in overlay/QAM; schaalbare typografie/layout valt terug op browser-defaults.  
- **Fix:** Vang rejections af in `syncThemeFromState`, vervang `Set<Document>` door `Map<Document, number>` met ref-counting, en corrigeer naar `clamp(0.875rem, 1vw, 1.35rem)`.

#### `FE-CORE-10` \[HIGH\] — `startRadio` omgekeerde args, payload-lek in `console.warn`, AbortSignal-race en 131 `invokeOk`\-bypasses

- **Locatie:** `src/core/rpc/playback.ts:123-126`, `src/core/rpc/base.ts:120-145`, `src/core/rpc/settings.ts:108-113,235-240`, `src/core/rpc/coalesce.ts:126-128`  
- **Oorzaak:** `startRadio` draait `(seedName, seedArtist, seedUri)` om t.o.v. Python `(seed_uri, seed_name, artist_name)`. `base.ts:134` logt `parsed.issues` inclusief `issue.input` (raw RPC payloads met mogelijke tokens/PII). `invokeValidatedWithSignal` vuurt de RPC zelfs bij een al-geaborteerd signal, en `withAbortSignal` veroorzaakt `unhandledrejection`. Daarnaast ontbreekt een standaard RPC-timeout, zijn er onveilige union-casts in `getImage`/`getInstalledGames`, en omzeilen 131 `invokeOk`\-aanroepen Valibot-validatie volledig.  
- **Impact:** Radio-start faalt; gevoelige data kan in Decky-logs lekken; hangende backend-calls blokkeren UI-flows oneindig.  
- **Fix:** Herstel de `startRadio`\-parametervolgorde; strip `input` uit Valibot-warnings; check `signal?.aborted` vóór `call()`; voeg een configureerbare RPC-timeout toe (bijv. 15s); vervang `invokeOk` stapsgewijs door `invokeValidated`.

#### `FE-CORE-11` \[HIGH\] — `chords.ts` triggert chords op `SELECT`/`START` en heeft stuck-button lek

- **Locatie:** `src/core/chords.ts:12,44-49,58,228-244,368-477`  
- **Oorzaak:** `SELECT` en `START` worden behandeld als `STEAM_GUIDE`\-equivalente modifiers, `isValidButtonId(0)` accepteert `INVALID` (`0`), en niet-guide knoppen hebben geen timeout of focus-loss reset wanneer een `onButtonUp`\-event gemist wordt.  
- **Impact:** Normaal gamen (kaart/pauzemenu openen met Select/Start) triggert onbedoeld Deckify-acties; één gemiste button-up maakt een knop permanent "ingedrukt" tot herstart.  
- **Fix:** Beperk de modifier strikt tot de echte Steam/QAM-knop (of een expliciet gekozen modifier), wijs button ID `0` af, en voeg een watchdog-timeout (bijv. 10s) \+ window-blur/focus reset toe voor alle ingedrukte knoppen.

#### `FE-CORE-12` \[HIGH\] — `steamMenu.tsx` kan Steam Main Menu crashen door ongeïsoleerde mutaties

- **Locatie:** `src/core/steamMenu.tsx:120-160,178-199,224-230`  
- **Oorzaak:** Render-wrappers missen `try/catch` en muteren ReactElements en children-arrays in-place; bovendien wist een `REVISION`\-bump de bestaande `s.entries` niet.  
- **Impact:** Een onverwachte Steam-clientupdate crasht het hele Steam-hoofdmenu (zwart scherm) in plaats van gracieus terug te vallen.  
- **Fix:** Wikkel elke wrapper in `try/catch` met fallback naar het originele resultaat, kloon arrays/elementen met `React.cloneElement` i.p.v. in-place mutatie, en reset `s.entries` bij een `REVISION`\-wijziging.

#### `FE-CORE-13` \[HIGH\] — Store-integriteitsfouten in `storeFactory.ts`, `authStore.ts` en `playbackStore.ts`

- **Locatie:** `src/core/stores/storeFactory.ts:40-44`, `src/core/stores/authStore.ts:31-50`, `src/core/stores/playbackStore.ts:44-61`  
- **Oorzaak:** `notify()` itereert direct over de live listener-set zonder `try/catch`, waardoor een fout in één subscriber alle volgende blokkeert. `{ ...initialState }` deelt mutable arrays met `reset()`. `markUnauthenticated()` laat `hasSpotifyCredentials: true` staan. `setPlaybackStatus(null)` laat oude track/progress staan, mist een out-of-order `syncedAt`\-guard, synct nooit `durationMs`, en muteert `lastSyncedAt` elke poll waardoor `shallowEqual` altijd faalt.  
- **Impact:** Stale UI na uitloggen of stoppen van muziek, onnodige re-renders elke seconde en potentieel corrupte initial state.  
- **Fix:** Maak een snapshot `[...listeners]` met per-listener `try/catch` in `notify()`; gebruik `structuredClone(initialState)` bij init/reset; reset alle auth- en playback-velden volledig; voeg een `syncedAt`\-guard toe en sluit `lastSyncedAt` uit van UI-selectors.

### Medium & Low Bevindingen (Compact)

- **`FE-CORE-14` \[MEDIUM\]** (`src/index.tsx:119`): `SteamMenuPositionPickerModal` toont een dubbele `2px solid` focus-outline. Fix: laat één consistente focus-ring over via de gedeelde focus-klasse.  
- **`FE-CORE-15` \[MEDIUM\]** (`src/index.tsx`): Dubbele `applyThemeBusSync`\-aanroep bij startup en niet-geannuleerde init-RPC bij snelle plugin-unmount. Fix: ontdubbel init-sync en koppel een `AbortController` aan plugin-lifecycle.  
- **`FE-CORE-16` \[MEDIUM\]** (`src/utils.ts:15-31`): `parseLrc` ondersteunt geen multi-timestamp regels (`[00:12.00][01:05.00]Refrein`) en faalt op `>= 100` minuten (`[102:30.00]`). Fix: match alle `[(\d{2,}):(\d{2})(?:\.(\d{1,3}))?]`\-tags op een regel en dupliceer de tekst per timestamp.  
- **`FE-CORE-17` \[MEDIUM\]** (`src/core/pluginRuntime.tsx:764-781`): `url.startsWith("http://127.0.0.1")` is kwetsbaar voor prefix-bypass (`http://127.0.0.1.evil.com`), accepteert `data:text/html` en laat rejections onafgehandeld. Fix: parse met `new URL()`, controleer exacte `hostname === "127.0.0.1"` en beperk `data:` strikt tot `data:image/(png|jpeg|webp);base64,`.  
- **`FE-CORE-18` \[MEDIUM\]** (`src/core/pluginRuntime.tsx`): Optimistische like-rollback kan bij snelle trackwissel de verkeerde track terugdraaien, en lyrics-toggle mist een sequence-guard. Fix: koppel rollback aan `trackUri` en voeg een monotone `lyricsSeq` toe.  
- **`FE-CORE-19` \[MEDIUM\]** (`src/core/pluginRuntime.tsx`): Dezelfde fout/gebeurtenis triggert zowel een Steam-toast als een in-app banner. Fix: routeer notificaties via één centrale policy (banner als QAM/modal open is, anders toast).  
- **`FE-CORE-20` \[MEDIUM\]** (`src/core/bannerBus.ts:30-31`): Maps in `bannerBus` groeien onbegrensd en gebruiken `Date.now()` (gevoelig voor NTP/kloksprongen). Fix: begrens map-grootte (LRU/TTL) en gebruik `performance.now()`.  
- **`FE-CORE-21` \[MEDIUM\]** (`src/core/themeBus.ts`): Herhaalde identieke `:root` CSS-variabele mutaties en dubbele canvas-kleurextracties voor dezelfde albumcover. Fix: memoize laatste cover-URL en schrijf CSS-variabelen alleen bij gewijzigde waarden.  
- **`FE-CORE-22` \[MEDIUM\]** (`src/core/styles.ts:8,10`): `--deckify-surface-hover` heeft dezelfde kleur als `--deckify-text-muted`, waardoor secundaire tekst op hover onleesbaar wordt. Fix: verhoog het contrast tot minimaal WCAG AA (`>= 4.5:1`).  
- **`FE-CORE-23` \[MEDIUM\]** (`src/core/rpc/`): 10 RPC-wrappers hebben verwarrend of foutief benoemde parameters (`playAiDj`, `removeQueueTrack`, `controlPlayback`, e.a.). Fix: align parameternamen met `RPC_SPECS`.  
- **`FE-CORE-24` \[MEDIUM\]** (`src/core/rpc/coalesce.ts`): Stilzwijgende error-swallowing, overlappende async-races, `NaN`\-propagatie in `step()`, en `instanceof DOMException` breekt cross-realm `isAbortError`. Fix: check `err?.name === "AbortError"`, guard `Number.isFinite()` in `step()`, en serialiseer inflight calls.  
- **`FE-CORE-25` \[MEDIUM\]** (`src/core/rpc/settings.ts`): Ontbrekende client-side validatie op URL's, SHA-256 checksums en bestandsnamen vóór RPC-aanroep. Fix: voeg lichte Valibot-prevalidatie toe voor directe UI-feedback.  
- **`FE-CORE-26` \[MEDIUM\]** (`src/core/chords.ts`): Inconsistente reserved-chord checks, ontbrekende Push-to-Talk `onRelease`\-callback en `disarmed`\-status blokkeert lagere prioriteit-kandidaten. Fix: centraliseer reserved-list, vuur `onRelease` gegarandeerd op button-up/cancel, en reset `disarmed` per chord-kandidaat.  
- **`FE-CORE-27` \[LOW\]** (`src/core/steamMenu.tsx`, `src/core/stores/`): 32-tree retentie in `steamMenu.tsx`; `shallowEqual` mist null-guard; `NaN`\-volume wordt opgeslagen; `navigateModalBack` is niet atomisch; `patchSettings` triggert re-renders bij identieke waarden; `*ForTest`\-exports lekken via de productie-barrel. Fix: verlaag retentie/gebruik `WeakMap`, voeg null/finite/no-op guards toe en verplaats test-helpers naar `*.test-utils.ts`.  
- **`FE-CORE-28` \[LOW\]** (`src/utils.ts`): `formatMs(Infinity)` retourneert `"Infinity:NaN"`. Fix: voeg `if (!Number.isFinite(ms) || ms < 0) return "0:00";` toe bovenaan `formatMs`.

## Map 8: `src/app/` (Modal, QAM, TV Split View & Overlays)

De vier hoofdschermen in `src/app/` (`DeckifyExpandedModal.tsx` met 3472 regels, `QuickAccessMenu.tsx` met 2176 regels, `TvSplitView.tsx` met 988 regels en de overlay-suite) vertonen zware god-component-architectuur, continue render- en RPC-stormen, gamepad lockout-traps in Pocket Mode en TV-modus, en directe security-/URL-injectierisico's.

### Overzicht Bevindingen Map 8

| ID | Severity | Categorie | Locatie | Kernprobleem |
| :---- | :---- | :---- | :---- | :---- |
| `APP-01` | CRITICAL | React Lifecycle | `src/app/modal/DeckifyExpandedModal.tsx:2291-2294` | Onvoorwaardelijke `closeModal()` in unmount-effect veroorzaakt double-close / modal-corruptie |
| `APP-02` | CRITICAL | Infinite Loop / Paging | `src/app/modal/DeckifyExpandedModal.tsx:818-828,2343-2353` | `loadLikedTracks` afhankelijk van `likedTracksLength` veroorzaakt dubbele fetches en overschrijft paginering terug naar offset `0` |
| `APP-03` | CRITICAL | Security / CSS Injection | `src/app/modal/DeckifyExpandedModal.tsx:3167` | Ongevalideerde/ongequote `artwork` geïnterpoleerd in `backgroundImage: url(${artwork})` |
| `APP-04` | CRITICAL | Performance / RPC Storm | `src/app/qam/QuickAccessMenu.tsx:1857-1890,1965` | Inline `onSwitched` op `QamProfileSwitcher` triggert bij elke playback-clock tick `getProfiles`, `notifyActiveSteamUser` en listener-churn |
| `APP-05` | CRITICAL | Broken Flow / OAuth | `src/app/qam/QuickAccessMenu.tsx:1894-1906,1925-1930,747-771` | "Add Account" start OAuth QR maar gooit `landing_url` weg (geen QR getoond \+ unhandled rejection) |
| `APP-06` | CRITICAL | Performance / 4K TV | `src/app/tv/TvSplitView.tsx:144-162,885,926-987` | `useSpectrumBands()` in root triggert 15–60 Hz full-tree re-renders en blijft luisteren wanneer visualizer uit staat |
| `APP-07` | CRITICAL | Gamepad Lockout | `src/app/overlay/PocketModeOverlay.tsx:73-121` | Pocket Mode luistert alleen naar keyboard `keydown`/`keyup` (geen gamepad-input op Steam Deck \-\> volledige lockout-trap) |
| `APP-08` | CRITICAL | Gamescope / Overlay | `src/app/overlay/DeckifyOverlayWrapper.tsx:438-440` | `pocketModeActive` ontbreekt in `anyHudVisible` \-\> Gamescope `SetComposition(1)` wordt uitgezet over games |
| `APP-09` | CRITICAL | Suspend / Touch Trap | `src/app/overlay/PocketModeOverlay.tsx:46-66,73-121,128-167` | Wall-clock jump na suspend veroorzaakt instant pocket-unlock; geen `pointerId`/capture of `blur`\-reset |
| `APP-10` | CRITICAL | Performance / Gaming | `src/app/overlay/DeckifyOverlayWrapper.tsx:129-150,211-218` | Permanente 500ms `SetComposition(1)` IPC-loop \+ ongeconditioneerde 4s backend-polling zonder in-flight guard tijdens gamen |
| `APP-11` | HIGH | Async Race | `src/app/modal/DeckifyExpandedModal.tsx:1478-1508,1559-1609,1731-1747` | Geen sequence-guards in `fetchLyrics` en drilldown-loaders (`handleOpenPlaylist`/`Album`/`Artist`/`Show`); `albumTracks` niet geleegd |
| `APP-12` | HIGH | Scroll / DOM | `src/app/modal/DeckifyExpandedModal.tsx:441,2384,2418,2428,2469-2480` | `contentPaneRef` op verkeerde niet-scrollende container \-\> `scrollTop` altijd `0` |
| `APP-13` | HIGH | Gamepad / Focus Trap | `src/app/modal/DeckifyExpandedModal.tsx:345-359,2463-2467,2727-2730,2784-2791,3111-3118,3350-3373` | B-knop sluit app bij open overlays; L1/R1/L2/R2/X/Y niet onderdrukt tijdens 4 overlays; ontbrekende `inert={blocked}` laat focus ontsnappen |
| `APP-14` | HIGH | Performance / Leaks | `src/app/modal/DeckifyExpandedModal.tsx:1982-2001,2296,2417-2443,2509-2512,2809-2989` | Root `currentPositionMs` \+ inline ref \+ niet-opgeruimde `vgp_onok`/`vgp_oncancel` \+ onstabiele deps \+ 16-tab prop-allocaties |
| `APP-15` | HIGH | Optimistic / Seek / NaN | `src/app/modal/DeckifyExpandedModal.tsx:123-147,198,1208-1223,1450-1456,2404-2406` | `handlePlayQueueTrack` zonder rollback; `NaN`\-corruptie in seek/volume; dubbele seeks na trackwissel; dode `currentLineIndex` (`-1`) |
| `APP-16` | HIGH | Device Hijack | `src/app/modal/modalDataHelpers.ts:38-48`, `src/app/qam/qamSnapshotHelpers.ts:119-126` | `findLocalDeckDevice` valt terug op willekeurig `!d.is_active` apparaat (kaapt muziek naar TV/telefoon) |
| `APP-17` | HIGH | Polling / State Leak | `src/app/qam/QuickAccessMenu.tsx:1486-1546`, `src/app/qam/qamSnapshotHelpers.ts:68,85-112` | Overlappende 3s-polling zonder in-flight/unmount/eco-guard; `applyPlaybackSnapshot` wist `trackMeta`/`activeDeviceId` nooit bij idle/profile-switch |
| `APP-18` | HIGH | God-Component / Perf | `src/app/qam/QuickAccessMenu.tsx:1417-1482,1955-2175` | 2176-regelig god-component met `usePlaybackClock()` op root-niveau re-rendert hele QAM op elke tick |
| `APP-19` | HIGH | State / Error Handling | `src/app/qam/QuickAccessMenu.tsx:392-446,747-771,1555-1612,1682-1686,1766-1786` | Ontbrekende `try/catch`/rollback op optimistische toggles; multi-step skip gooit `>1` stappen weg; verlopen `qrUrl` nooit gewist na login |
| `APP-20` | HIGH | TV Lyrics / Karaoke | `src/app/tv/TvSplitView.tsx:451,654-716,896-919` | Index-koppeling LRC/Klyric veroorzaakt desync; karaoke onderdrukt romanisatie; stale Canvas-video bij trackwissel; `spectrumReason` blijft hangen; stale `handleSeekDelta`; ongememoïseerde $O(N\times M)$ lyric-parse op 4 Hz |
| `APP-21` | HIGH | TV GPU / Gamepad / Layout | `src/app/tv/TvSplitView.tsx:164-196,329-361,504-550,684,927-957` | Dubbele `mousemove`\-listeners in `useBurnInGuard`; geen B-knop exit; plain lyrics niet scrollbaar; ontbrekende `Focusable`/autoFocus; hardcoded px breekt 800p & 4K |
| `APP-22` | HIGH | Security / Video URL | `src/app/tv/TvSplitView.tsx:482-484,503,911` | `canvasUrl`\-check gebruikt alleen `startsWith("https://")` zonder `URL`\-parsing of Spotify CDN allowlist (`scdn.co`) |
| `APP-23` | HIGH | GPU / Battery | `src/app/overlay/DeckifyOverlay.tsx:293-311,504-518,623-628` | Canvas `<video>` blijft decoderen bij `opacity: 0`/pauze/suspend; permanente `backdropFilter: blur(12px)` blijft actief bij onzichtbare overlay |
| `APP-24` | HIGH | Overlay Positie & Sync | `src/app/overlay/DeckifyOverlay.tsx:123-130,167-218,447-502`, `src/app/overlay/DeckifyOverlayWrapper.tsx:389-394` | `top_right` vs `top-right` mismatch \+ dubbele `margin: edge`; lyrics-sync stale bij pauze/seek/resume \+ ongesorteerde LRC-breuk \+ schokkerige 4s progress-bar |
| `APP-25` | HIGH | Security / Overlay Lifecycle | `src/app/overlay/SilentBanner.tsx:40-46,54-89,186-199`, `src/app/overlay/DeckifyOverlayWrapper.tsx:153,237-252,335-384,415-463` | `resolveSafeCoverUrl` prefix-bypass (`127.0.0.1.evil.com`) \+ `data:image/svg+xml`; `tvConnectedBox` niet reactief; geen `registerThemeDocument`; `useEcoActive` zonder init; lyrics unmount/retry-bugs; RPC in state-updater; `SilentBanner` zonder queue/eco-check; 50ms interval in `PocketModeOverlay` |
| `APP-26` | MEDIUM | Modal Edge Cases | `src/app/modal/DeckifyExpandedModal.tsx`, `src/app/modal/modalDataHelpers.ts` | `applyLyricsResponse` metadata-bug; `toJamSessionState` te streng; `addEventListener`\-leaks (regels 1682, 1871); 11 RPC-handlers zonder `try/catch`; ontbrekende seq-guards; stale `handleToggleMix`/`handleNudgeOffset`/`netSteps=0`; TV-exit niet gepersisteerd; verkeerde controller-legend; god-component polling |
| `APP-27` | MEDIUM | QAM Edge Cases | `src/app/qam/QuickAccessMenu.tsx` | Push-events zonder poll-epoch; `useQamEventSubscriptions` cleanup-risico; `PinnedPill` dubbele activatie \+ `blur()`\-focusverlies; `backendStop` negeert fouten; ongevalideerde `landing_url` in QR; Voice Search onbereikbaar bij idle |
| `APP-28` | MEDIUM | TV & Overlay Edge Cases | `src/app/tv/TvSplitView.tsx`, `src/app/overlay/*` | `trackUri` negeert `id`; `scrollIntoView` scrollt ancestors; `<video>` pauzeert niet bij pauze/dim; 16 permanente `willChange`\-lagen; `useBurnInGuard` mist gamepad-acties; `DeckifyImage` `127.0.0.1`\-bypass; `DeckifyErrorBoundary` te diep; `NaN` `holdDurationMs` lockout; inline `<style>`; `overlayMuted` blijft hangen |
| `APP-29` | LOW | Hygiëne / Typing | `src/app/modal/*`, `src/app/qam/*`, `src/app/tv/*`, `src/app/overlay/*` | Ontbrekende React `key`\-props; `toastMsg` blokkeert pointer-events; `escapeCssAttr` mist newlines; `NaN%` in `QamDjInterludeProgress`; mid-file imports & hardcoded Engelse strings; dode `TvTopBarProps`; `syncStatus` wist `track: null` niet |

### Kritieke & Hoge Bevindingen (Detail & Fixes)

#### `APP-01` \[CRITICAL\] — Onvoorwaardelijke `closeModal()` in unmount-effect

- **Locatie:** `src/app/modal/DeckifyExpandedModal.tsx:2291-2294`  
- **Oorzaak:** `useEffect(() => () => { closeModalRef.current?.(); }, []);` vuurt `closeModal()` nogmaals zodra React de modal unmount.  
- **Impact:** Double-close in geneste modal-stacks sluit onbedoeld een nieuw geopende of onderliggende modal; onder React StrictMode sluit de modal direct bij mount.  
- **Fix:** Verwijder dit effect volledig; `ModalRootAny` krijgt `closeModal` al via `closeModal={closeModal}` en `onCancel={closeModal}` (`:2507`).

#### `APP-02` \[CRITICAL\] — `loadLikedTracks` dependency-loop breekt paginering volledig

- **Locatie:** `src/app/modal/DeckifyExpandedModal.tsx:818-828,2343-2353`  
- **Oorzaak:** `loadLikedTracks` heeft `likedTracksLength` in zijn `useCallback`\-deps, terwijl `useModalTabLoadEffects` `loadLikedTracks` in zijn `useEffect`\-deps heeft en `loadLikedTracks(false)` (offset `0`) aanroept.  
- **Impact:** Na elke "Load more" groeit `likedTracksLength` (50 \-\> 100), krijgt `loadLikedTracks` een nieuwe referentie en reset `useEffect` de lijst direct terug naar de eerste 50 tracks.  
- **Fix:** Lees de lengte uit een `likedTracksLenRef` i.p.v. uit de `useCallback`\-deps en controleer `typeof res.total === "number"`.

#### `APP-03` \[CRITICAL\] — CSS-injectie via ongevalideerde `artwork` in `backgroundImage: url(...)`

- **Locatie:** `src/app/modal/DeckifyExpandedModal.tsx:3167`  
- **Oorzaak:** Externe metadata-URL (`artwork`) wordt ongequote geïnterpoleerd in `url(${artwork})`.  
- **Impact:** Haakjes/quotes breken de achtergrond of maken CSS `url(...)`\-injectie mogelijk via kwaadwillende podcast-RSS of lokale ID3-tags.  
- **Fix:** Valideer met `/^(https?:\/\/|data:image\/)/i` en escape `\`/`"`/newlines met `url("${escaped}")`, of gebruik een `<img>` met `objectFit: "cover"`.

#### `APP-04` \[CRITICAL\] — RPC-storm op elke playback-tick door inline `onSwitched` op `QamProfileSwitcher`

- **Locatie:** `src/app/qam/QuickAccessMenu.tsx:1857-1890,1965`  
- **Oorzaak:** `<QamProfileSwitcher onSwitched={() => void refreshStatus()} />` maakt op elke tick van `usePlaybackClock()` (`:2130`) een nieuwe functiereferentie aan. `QamProfileSwitcher` heeft `onSwitched` in zijn `useEffect`\-deps (`:1890`), waardoor elke tick de `profiles_changed`\-listener herregistreert en `getProfiles()` \+ `notifyActiveSteamUser()` opnieuw afvuurt.  
- **Impact:** Continue RPC-storm en event-listener churn tijdens het afspelen.  
- **Fix:** Geef de stabiele `refreshStatus` direct door en gebruik een `onSwitchedRef` \+ `cancelled`\-flag in `QamProfileSwitcher`.

#### `APP-05` \[CRITICAL\] — "Add Account" QR-flow gooit `landing_url` weg

- **Locatie:** `src/app/qam/QuickAccessMenu.tsx:1894-1906,1925-1930,747-771`  
- **Oorzaak:** `rpcClient.startOAuth("qr", "add_account")` negeert het resultaat (`landing_url`), mist `try/catch` en `QamAuthAndAlerts` toont alleen QR wanneer `!authenticated || needsReauth`.  
- **Impact:** Backend start een OAuth-server, maar de gebruiker ziet nooit een QR-code of foutmelding.  
- **Fix:** Sla de gevalideerde `landing_url` op in `addAccountQrUrl`\-state in `QamProfileSwitcher`, render `<QRCodeSVG>` \+ Cancel-knop en reset bij `profiles_changed`.

#### `APP-06` \[CRITICAL\] — `useSpectrumBands()` in root `TvSplitView` veroorzaakt 15–60 Hz full-tree re-renders

- **Locatie:** `src/app/tv/TvSplitView.tsx:144-162,885,926-987`  
- **Oorzaak:** `useSpectrumBands()` draait op root-niveau en blijft onvoorwaardelijk geabonneerd op `spectrum_bands`, zelfs als visualizer uit of `animationsSuspended` aan staat.  
- **Impact:** 15–60× per seconde volledige boom-reconciliatie op 4K TV, inclusief `<video>`, `getSemanticThemeVars()` en ongememoïseerde lyric-parsing.  
- **Fix:** Verplaats `useSpectrumBands(active)` naar een leaf-component rondom `SpectrumVisualizer` en koppel de subscription aan `enabled && !animationsSuspended`.

#### `APP-07` \[CRITICAL\] — Pocket Mode gamepad lockout-trap

- **Locatie:** `src/app/overlay/PocketModeOverlay.tsx:73-121`  
- **Oorzaak:** Alleen `window.addEventListener("keydown"/"keyup")` voor `"y"`, `"a"`, `"b"` (zonder `preventDefault`/`stopPropagation`). Fysieke Steam Deck-knoppen sturen geen DOM `KeyboardEvent`.  
- **Impact:** Gebruikers met enkel controller (gedockt of touchscreen uit) zitten permanent opgesloten achter het zwarte `zIndex: 10050`\-scherm.  
- **Fix:** Voeg `SteamClient.Input` / `navigator.getGamepads()`\-detectie toe (alleen wanneer `active === true`) voor Y of A+B, en onderschep `keydown`/`keyup` in de capture-fase met `preventDefault()` \+ `stopPropagation()`.

#### `APP-08` \[CRITICAL\] — Pocket Mode mist Gamescope `SetComposition(1)`

- **Locatie:** `src/app/overlay/DeckifyOverlayWrapper.tsx:438-440`  
- **Oorzaak:** `anyHudVisible` controleert `pocketModeActive` niet.  
- **Impact:** Zodra de HUD verbergt, schakelt Gamescope compositie naar `0`, waardoor Pocket Mode verdwijnt of touch-input doorlekt naar de game.  
- **Fix:** `const anyHudVisible = pocketModeActive || ((bannerVisible || (cfg.overlayEnabled && overlayVisible)) && !modalOpen);`.

#### `APP-09` \[CRITICAL\] — Pocket Mode suspend/wake wall-clock jump & multi-touch/blur-trap

- **Locatie:** `src/app/overlay/PocketModeOverlay.tsx:46-66,73-121,128-167`  
- **Oorzaak:** `nowMs() - holdStartRef.current` springt na wake-from-suspend over `safeDuration` heen; geen `pointerId`/`setPointerCapture` tracking; geen `blur`/`visibilitychange`\-reset.  
- **Impact:** Onbedoelde instant unlock in broekzak na suspend, gebroken multi-touch en hangende hold-state bij focusverlies.  
- **Fix:** Accumuleer begrensde tick-delta's (`Math.min(delta, PROGRESS_TICK_MS * 3)`), track actieve `pointerId` met `setPointerCapture` en reset op `blur`/`visibilitychange`.

#### `APP-10` \[CRITICAL\] — 500ms Gamescope IPC-loop \+ ongeconditioneerde 4s backend-polling tijdens gamen

- **Locatie:** `src/app/overlay/DeckifyOverlayWrapper.tsx:129-150,211-218`  
- **Oorzaak:** `setInterval(..., 500)` roept permanent `SteamClient.Window.SetComposition(1, [], 0)` aan zolang `anyHudVisible` true is; `setInterval(..., 4000)` pollt `backendGetStatus()` onvoorwaardelijk zonder in-flight guard of eco-vertraging.  
- **Impact:** Continu IPC/compositor-overhead en mogelijke request-opstapeling tijdens gamen op Steam Deck.  
- **Fix:** Zet `SetComposition` event-driven (state-change, `focus`, `visibilitychange`) en voeg een `inFlight`\-guard \+ adaptieve poll-interval (15s bij inactief/eco) toe.

#### `APP-11`..`APP-16` \[HIGH\] — Modal async races, scroll-container, gamepad focus-traps, re-render storm & `findLocalDeckDevice`

- **Locaties:** `src/app/modal/DeckifyExpandedModal.tsx`, `src/app/modal/modalDataHelpers.ts:38-48`, `src/app/qam/qamSnapshotHelpers.ts:119-126`  
- **Kern & Fixes:**  
  - Voeg `seqRef`\-guards toe aan `fetchLyrics`, `handleOpenPlaylist`, `handleOpenAlbum` (+ direct `setAlbumTracks([])`), `handleOpenArtist`, `handleLoadMoreArtistTracks` en `handleOpenShow`.  
  - Verplaats `contentPaneRef` naar het werkelijk scrollende element en herstel `scrollTop` via `requestAnimationFrame` ná `setMode(id)`.  
  - Vang `showOnboarding`, `folderPickerCollection`, `showAddToPlaylistModal` en `playlistPickerOpen` af in `handleModalCancelEvent` én in `suppressed` van trigger-navigatie; zet `inert={blocked}` op `renderModalMainLayout` en `renderModalActionLegend`.  
  - Memoize de ref-callback op `ModalRootAny`, ruim `vgp_onok`/`vgp_oncancel` op bij unmount, verplaats `currentPositionMs` naar de leaf-tabs en voeg `Number.isFinite(...)` guards \+ trackwissel-reset \+ rollback in `handlePlayQueueTrack` toe.  
  - Verwijder de gevaarlijke `devices.find((d) => !d.is_active)` fallback uit beide `findLocalDeckDevice`\-implementaties.

#### `APP-17`..`APP-19` \[HIGH\] — QAM polling/idle-reset, god-component, optimistische updates & verlopen QR

- **Locaties:** `src/app/qam/QuickAccessMenu.tsx`, `src/app/qam/qamSnapshotHelpers.ts:68,85-112`  
- **Kern & Fixes:**  
  - Voeg `mountedRef`, `statusInFlightRef`, `authSeqRef` en eco/hidden-throttling (`10s`) toe aan `useQamRefreshers` en paralleliseer `backendGetStatus` \+ `backendGetAuthStatus`.  
  - Laat `applyPlaybackSnapshot` en `applyMetadataSnapshot` expliciet `null` zetten op `trackMeta` en `activeDeviceId` zodat idle-state en profielwissels geen oude accountdata lekken.  
  - Verplaats `usePlaybackClock()` in `QamMiniPlayer` i.p.v. root `QuickAccessMenu`.  
  - Voeg `try/catch` \+ `res?.ok === false`\-check \+ `prev`\-rollback toe op alle optimistische toggles (`shuffle`, `repeat`, `like`, `transfer`, overlay/TV/travel); voer `Math.min(Math.abs(netSteps), 5)` skip-stappen uit; wis `qrUrl` zodra `authenticated && !needs_reauth`.

#### `APP-20`..`APP-22` \[HIGH\] — TV Split View karaoke/lyrics sync, GPU/gamepad/scaling & Canvas URL security

- **Locaties:** `src/app/tv/TvSplitView.tsx`  
- **Kern & Fixes:**  
  - Match `parsedKlyricLines` op timestamp-nabijheid (`matchKlyricWords`) i.p.v. array-index; respecteer `romanizeEnabled`/`romanizeDisplayStyle` ook op actieve karaoke-regels; reset `fetchedCanvasUrl(null)` direct bij `trackUri`\-wissel; zet `setSpectrumReason(payload.reason)` onvoorwaardelijk; lees live `clockController.positionMs` met `[0, durationMs]`\-clamp in `handleSeekDelta`; memoize `parseKlyric`/`parseTlyric`/`matchTlyricLine`.  
  - Verwijder dubbele `useBurnInGuard`\-listeners op de root `<div>`, throttle `mousemove` (`1s`) en registreer alleen wanneer `enabled`.  
  - Wikkel `TvSplitView` in `<Focusable onCancelButton={onExitTvMode}>` met horizontale/verticale `Focusable`\-panes, `autoFocus` en focusable/scrollbare `tv-lyrics-pane`; schaal artwork (`clamp(160px, 28vh, 380px)`) en lettergroottes met `--deckify-scale`.  
  - Valideer `canvasUrl` met `new URL()`, `protocol === "https:"`, geen credentials en host-allowlist `/^([a-z0-9-]+\.)?scdn\.co$/i`.

#### `APP-23`..`APP-25` \[HIGH\] — Overlay GPU/video-decoding, positie-mismatch, lyrics-sync & `SilentBanner` security/lifecycle

- **Locaties:** `src/app/overlay/DeckifyOverlay.tsx`, `DeckifyOverlayWrapper.tsx`, `PocketModeOverlay.tsx`, `SilentBanner.tsx`  
- **Kern & Fixes:**  
  - Koppel `shouldShowCanvas` en `backdropFilter` aan `isVisible && isPlaying && !ecoActive && !animationsSuspended`.  
  - Deel één `normalizeCornerPosition` (`top_right` \-\> `top-right`) en verwijder dubbele `margin: edge`.  
  - Herbereken `findActiveLyricIndex` ook bij `!isPlaying`/seek, bewaar geïnterpoleerde positie bij pauze en sorteer `syncedLyrics` op `timeMs`.  
  - Vervang `startsWith("http://127.0.0.1")` / `startsWith("data:")` in `SilentBanner` (en `DeckifyImage`) door `new URL()` met exact `hostname === "127.0.0.1"` en `/^data:image\/(png|jpe?g|webp|gif);base64,/i`.  
  - Maak `tvConnected` React state, registreer `registerThemeDocument`, laad initiële eco-status, voeg `cancelled`\-cleanup \+ retry-reset toe in `useOverlayLyricsSync`, verplaats Pocket Mode RPC's buiten de state updater, voeg een FIFO/priority-queue \+ `animationsSuspended` check toe in `SilentBanner`, en vervang de 50ms interval in `PocketModeOverlay` door een CSS-transition \+ enkele `setTimeout`.

### Medium & Low Bevindingen (Compact)

- **`APP-26` \[MEDIUM\]** (`src/app/modal/DeckifyExpandedModal.tsx`, `modalDataHelpers.ts`): `applyLyricsResponse` vergeet `setLyricsSource(null)` bij fout en overschrijft metadata vóór `keepExistingOnFailure`; `toJamSessionState` eist ten onrechte `join_url`; `addEventListener`\-leaks (`:1682-1683,1871-1873`); 11 async RPC-handlers zonder `try/catch`; ontbrekende seq-guards bij `handleClearQueue`/playlist-mutaties; stale `handleToggleMix`/`handleNudgeOffset` en `netSteps === 0 -> "previous"`; B-knop TV-exit persisteert setting niet; verkeerde controller-legend in `now_playing`/`lyrics` en `Y` wist zoekgeschiedenis; polling zonder in-flight guard.  
- **`APP-27` \[MEDIUM\]** (`src/app/qam/QuickAccessMenu.tsx`): Push-events missen poll-epoch tegen stale polls; `useQamEventSubscriptions` mist `cancelled`\-guard en gebruikt fragiele `handlersRef.current`\-delete; `PinnedPill` bindt zowel `onClick` als `onActivate` (dubbele trigger) en `blur()` verstoort focus; `backendStop()` negeert `res.ok === false` en `onRetry` start engine bij `auth_required`; `landing_url` ongevalideerd in `<QRCodeSVG>` en ruwe backend-errors op scherm; Voice Search onbereikbaar bij idle.  
- **`APP-28` \[MEDIUM\]** (`src/app/tv/TvSplitView.tsx`, `src/app/overlay/*`): `trackUri` negeert `activeTrack.id`; `computeEffectiveLineIndex` negeert `klyricRaw` zonder `clockController`; `scrollIntoView` scrollt ancestors; `<video>` pauzeert niet bij pauze/burn-in dim; 16 permanente `willChange`\-lagen; `useBurnInGuard` mist gamepad-acties; `DeckifyErrorBoundary` staat binnen de hooks i.p.v. eromheen; `NaN` `holdDurationMs` veroorzaakt permanente Pocket Mode lockout; inline `<style>` in `DeckifyOverlay`; `useOverlayVisibility` verbergt pauze nooit bij `autoHide=false`; `overlayMuted` blijft `true` bij unmount; `SilentBanner` fade-in vuurt niet \+ te krappe `HUD_CLEARANCE_OFFSET_PX`.  
- **`APP-29` \[LOW\]** (`src/app/*`): Ontbrekende React `key`\-props in `renderBundleOverlays`/`tabs`; `toastMsg` mist `pointerEvents: "none"`; `escapeCssAttr` mist newlines; dubbele timer-cleanup; `NaN%` in `QamDjInterludeProgress`; mid-file imports, dubbele device-dropdown, niet-refcounted `qamOpen`, hardcoded Engelse strings; dode `TvTopBarProps` en `clockController: unknown`; `syncStatus` wist `track: null` niet; `SilentBanner` negeert `payload.action`.

## Map 9: `src/features/` (Library, Local, Playback, Onboarding, Stats, Settings & Soundtracks)

Alle 40 feature-bestanden in `src/features/` zijn volledig gecontroleerd. De zwaarste risico's zitten in destructieve playlist-/backup-/sleep-timer-flows, CSS-selector-injectie in `QueueTab`, kapotte YRC-karaokeparsing, `controllerRef` plain-object bugs (abort werkt niet), ontbrekende `DEFAULT_SETTINGS`\-keys waardoor UI-toggles stilzwijgend falen, en een 2637-regelige god-file (`settingsCards.tsx`).

### Overzicht Bevindingen Map 9

| ID | Severity | Categorie | Locatie | Kernprobleem |
| :---- | :---- | :---- | :---- | :---- |
| `FE-FEAT-01` | CRITICAL | Destructive Bug | `src/features/library/PlaylistCleanerModal.tsx:64,81,198-211` | `position ?? 0` fallback \+ ontbrekende deduplicatie kan per ongeluk track \#0 verwijderen |
| `FE-FEAT-02` | CRITICAL | Security / Crash | `src/features/playback/QueueTab.tsx:347-354` | Unescaped `data-row-key` in `document.querySelector` (CSS selector injection \+ `DOMException`) |
| `FE-FEAT-03` | CRITICAL | Race / Abort Bug | `src/features/playback/LyricsTab.tsx:592-598` | `controllerRef` is een plain object i.p.v. `useRef` \-\> abort werkt nooit, geen unmount-cleanup |
| `FE-FEAT-04` | CRITICAL | Parsing Bug | `src/features/playback/lyricsParsing.ts:22,47-61` | `parseKlyric` verdubbelt absolute NetEase YRC-timestamps en kapt woorden met haakjes af |
| `FE-FEAT-05` | CRITICAL | Playback Bug | `src/features/playback/NowPlayingTab.tsx:1017` | \`status?.volume |
| `FE-FEAT-06` | CRITICAL | Gamepad Trap | `src/features/onboarding/OnboardingWizardModal.tsx:249-277` | Geen focus-trap, geen initiële focus en geen `onCancelButton`/`Escape`\-handler |
| `FE-FEAT-07` | CRITICAL | RPC / Data Loss | `src/features/settings/BackupManagerCard.tsx:613`, `src/core/rpc/settings.ts:170-176` | `dryRun` vs `allow_unverified` contract-mismatch (silent integrity bypass bij restore) |
| `FE-FEAT-08` | CRITICAL | RPC / Destructive | `src/features/settings/settingsCards.tsx:1757-1760,1782-1798` | Sleep Timer `endOfTrack` vs `shutdown_on_finish` mismatch \+ Power-Off toggle start stiekem 30m timer / vernietigt End-of-Track |
| `FE-FEAT-09` | CRITICAL | Contract / Config | `src/features/settings/AppearanceHudCategory.tsx:146-153,262,277,301,306`, `GeneralCategory.tsx:58`, `AudioDspCategory.tsx:46-47` | 6 UI-setting keys (`ui_language`, `audio_latency_offset_ms`, `audio_features_*`, `lyrics_translation_enabled`) ontbreken in `DEFAULT_SETTINGS` \-\> backend weigert altijd |
| `FE-FEAT-10` | HIGH | Library Races & Focus | `src/features/library/ArtistsTab.tsx:116-122,333-340`, `DiscoveryTab.tsx:663-680,753-806`, `LikedSongsTab.tsx:195-235,345-352` | `ArtistsTab` plain `controllerRef` \+ Load More zonder guard; `DiscoveryTab` `useNewDrops`/`useDiscoveryFeed` abort-races; `LikedSongsTab` audio-features race/NaN \+ Load More zonder guard |
| `FE-FEAT-11` | HIGH | Library Modals | `src/features/library/PlaylistCleanerModal.tsx:114,234-321,506-761`, `PlaylistPickerModal.tsx:106-143`, `AudioFeaturesFilterModal.tsx:49,116-143` | Cleaner sluitbaar tijdens mutatie \+ dubbele undo; Picker tab/search races \+ geen paging; focus-escape & dubbele cancel-handlers in custom modals |
| `FE-FEAT-12` | HIGH | Local Music Security & Perf | `src/features/local/LocalMusicTab.tsx:119-125,437-466,695-744,863-978` | Path traversal & onveilige `local-cover://` constructie; `loadLibrary`/`runScan` races & dubbele mount-fetch; geen virtualisatie (DOM-explosie bij 1000+ tracks) |
| `FE-FEAT-13` | HIGH | Search & Voice Races | `src/features/library/SearchTab.tsx:1539-1653` | `useVirtualListJump` return-waarde weggegooid; Voice Search startup-race, dubbele sessies & geen stop bij unmount; 15–60 Hz `voiceLevel` re-render storm |
| `FE-FEAT-14` | HIGH | Playlists Races & Errors | `src/features/library/PlaylistsTab.tsx:167-185,251-309,919-928,1311-1454` | Dubbele delete/create & unhandled rejections; stale audio-features & Smart Shuffle bij playlist-wissel; L2/R2 jump-index mismatch bij filters |
| `FE-FEAT-15` | HIGH | Playback Gamepad & Sync | `src/features/playback/QueueTab.tsx:298-362,388-430`, `LyricsTab.tsx:423-485`, `lyricsParsing.ts:23-39,74-82` | Geneste `InteractiveRow` in `QueueTab` start playback bij Remove/Reorder \+ onbereikbare Like/Options; `LyricsTab` 4 Hz full-list re-render, seek negeert `sinkLatencyOffsetMs` & auto-scroll vecht met D-pad; `LRC_TIMESTAMP_RE` faalt op multi-timestamp/`>=100m` |
| `FE-FEAT-16` | HIGH | NowPlaying & Devices | `src/features/playback/NowPlayingTab.tsx:336-361,467-647,806-828,1161-1181`, `DevicesTab.tsx:323-432` | `ProgressScrubBar` stale closures \+ focus-trap \+ `0/0` NaN; `VolumeBar` geen D-pad; `<video>` mist CEF-cleanup & CDN-allowlist; `DevicesTab` permanente `optimisticVolumes` \+ `loadDevices` race |
| `FE-FEAT-17` | HIGH | Onboarding & Stats | `src/features/onboarding/OnboardingWizardModal.tsx:139-229`, `src/features/stats/StatsTab.tsx:80-189,660-731` | Onboarding QR-fallback gooit resultaat weg & `handleFinish` maskeert fouten; `StatsTab` geen unmount-cleanup \+ oude range zichtbaar; `ResetStatsConfirmModal` sluitbaar tijdens `isBusy` |
| `FE-FEAT-18` | HIGH | Settings Modals & Chords | `src/features/settings/BackupManagerCard.tsx:115-118,230-239,400-402,663-727`, `ChordBindingsCard.tsx:89-189`, `AccountsCard.tsx:199-325` | `BackupManagerCard` niet-focusbare `<span>` ref, preview-fout schakelt integrity-warning uit, source/preview races; `ChordBindingsCard` stuck `chordRecordingActive`; `AccountsCard` stille delete-fout \+ dode OAuth-fallback \+ stale `activeProfileId` |
| `FE-FEAT-19` | HIGH | SafeMode & Storage | `src/features/settings/SafeModeRecoveryCard.tsx:130-199,422-564`, `StorageDashboardCard.tsx:129-148,284-309` | SafeMode omgekeerde destructieve knopvolgorde \+ ontbrekende `runningDiagnostics`\-guard \+ genegeerde `blocked`\-reden; Storage wist Voice models zonder bevestiging \+ onveilige ID-normalisatie |
| `FE-FEAT-20` | HIGH | Settings God-File & Rollback | `src/features/settings/settingsCards.tsx:334-364,1013-1179,1260-1365,2532-2549`, `SettingsTab.tsx:106-127`, `AppearanceHudCategory.tsx:75-154` | `useEscapeAndRestoreFocus` focus-thrashing; `useSettingsEventListeners` listener-churn \+ ongedebouncede sliders \+ `onPhase21` zonder rollback; 2637-regel god-file met ontbrekende `try/catch` en voorbarige toasts |
| `FE-FEAT-21` | HIGH | Web Audio & EQ Races | `src/features/settings/LatencyCalibrationModal.tsx:57-75,136-251,345-354`, `src/features/soundtracks/GameEqModal.tsx:329-479`, `SoundtracksTab.tsx:885-1001`, `soundtrackUtils.ts:15-29` | Dubbele kliktoon per tap \+ oscillator-lek \+ side-effect in updater \+ native range-slider; `GameEqModal` preview/save/discard race; `SoundtracksTab` geen rollback \+ side-effect in updater; `EQ_OVERRIDE_OPTIONS` mist `"tv_soundbar"` |
| `FE-FEAT-22` | HIGH | Settings Search & Inputs | `src/features/settings/SettingsTab.tsx:137`, `ControlsChordsCategory.tsx:51,168-177`, `SystemStorageCategory.tsx:83-106,385-409,650` | Latency Calibration stuk in zoekresultaten; `binaryPath` synct nooit \+ RPC per toetsaanslag; `ha_mqtt_port` onbewerkbaar \+ default topic-mismatch (`deckify/state` vs `deckify/events`); `WolSettingsCard` wist form bij fout \+ geen IPv4-check |
| `FE-FEAT-23` | MEDIUM | Library & Local Mediums | `src/features/library/*`, `src/features/local/LocalMusicTab.tsx` | `AlbumsTab` module-level abort; ontbrekende `onCancelButton` in detail-views; `AudioFeaturesFilterModal` `clamp(NaN)`; `DiscoveryTab` `startIdx`\-mismatch & `refreshFocused` re-renders; `LikedSongsTab` ongememoïseerde filter; `PlaylistsTab` stale form \+ ruwe `<input>` \+ unflattened folders; `SearchTab` offline "Load More" \+ render-side-effect; `LocalMusicTab` botsende albumnamen \+ ruwe `<input>`; `PodcastsTab` `NaN`/`Infinity` progress & gedeelde focus; `RecentTab` duplicate keys |
| `FE-FEAT-24` | MEDIUM | Playback, Settings & Soundtracks Mediums | `src/features/playback/*`, `src/features/settings/*`, `src/features/soundtracks/*` | `DevicesTab` WoL zonder MAC/IP/port-check; `NowPlayingTab` achterlopende chapters; `QueueTab` refs niet opgeruimd; `Onboarding` Flatpak race/`NaN%`; `StatsTab` onbewaakte `play_count`; `LyricsTab` dubbele `setSetting`; 5 destructieve modals sluitbaar tijdens busy; `ChordBindingsCard` omgekeerde Reset-knoppen; `AccountsCard`/`HaEmitter` raw `<input>`; `PrivacyDiagnosticsCard` wist `localStorage` niet; `settingsCards.tsx` dubbele focus-trap \+ onbevestigde Clear Cache/Outbox/BT Delete \+ `steamMenuPos` NaN; `SettingsTab` dubbele L2/R2; `SoundtracksTab` init-overwrite & ontbrekende `hasAcp5x`; `clampFromMeta` `NaN` |
| `FE-FEAT-25` | LOW | Hygiëne / Edge Cases | `src/features/*` | `stripHtmlTags` decodeert ná strip; `??` i.p.v. \` |

### Kritieke & Hoge Bevindingen (Detail & Fixes)

#### `FE-FEAT-01` \[CRITICAL\] — `PlaylistCleanerModal`: `position ?? 0` kan track \#0 vernietigen

- **Locatie:** `src/features/library/PlaylistCleanerModal.tsx:64,81,198-211`  
- **Oorzaak:** `normalizeDuplicates`/`normalizeDeadTracks` zetten `position: Number(entry.position ?? 0)`, en `selectedItems` dedupliceert niet op `${position}:${uri}` tussen Duplicates en Dead Tracks.  
- **Impact:** Een ontbrekende of corrupte `position` laat de destructieve cleaner track \#0 (het eerste nummer) verwijderen; dubbele posities vervalsen de selectie en breken de Spotify remove-call.  
- **Fix:** Filter items zonder `Number.isInteger(n) && n >= 0` positie uit en dedupliceer `selectedItems` op `${position}:${uri}`.

#### `FE-FEAT-02` \[CRITICAL\] — `QueueTab`: unescaped `data-row-key` in `document.querySelector`

- **Locatie:** `src/features/playback/QueueTab.tsx:347-354`  
- **Oorzaak:** `document.querySelector(\`\[data-row-key="\${adjacentRowKey}"\]\`)`mist`CSS.escape()`en draait in`rAF`vóórdat de async`onRemoveQueueTrack\` voltooid is.  
- **Impact:** `DOMException: SyntaxError` en CSS-selector-injectie op URIs/UIDs met quotes of backslashes; te vroege of unmounted focus-sprong.  
- **Fix:** Escape via `CSS.escape(key)` (met regex-fallback) en focus pas in `.finally()` na `Promise.resolve(onRemoveQueueTrack(...))`.

#### `FE-FEAT-03` \[CRITICAL\] — `LyricsTab`: `controllerRef` is een lokaal object i.p.v. `useRef`

- **Locatie:** `src/features/playback/LyricsTab.tsx:592-598`  
- **Oorzaak:** `const controllerRef: { current: AbortController | null } = { current: null };` wordt elke render opnieuw aangemaakt zonder unmount-cleanup.  
- **Impact:** Snelle provider-wissels aborten nooit de vorige fetch (race conditions \+ lek na unmount).  
- **Fix:** Vervang door `useRef<AbortController | null>(null)` \+ unmount `useEffect(() => () => controllerRef.current?.abort(), [])`.

#### `FE-FEAT-04` \[CRITICAL\] — `parseKlyric` verdubbelt NetEase YRC-timestamps en kapt tekst met haakjes af

- **Locatie:** `src/features/playback/lyricsParsing.ts:22,47-61`  
- **Oorzaak:** `startMs + Number(wm[1])` telt `startMs` ook op bij absolute NetEase YRC-timestamps (`(12000,500,0)`), en `[^()]*` breekt af op `(` of `)`.  
- **Impact:** YRC-karaoke loopt 2× vooruit en teksten als `(yeah)` verdwijnen.  
- **Fix:** Detecteer absolute YRC-timestamps (`wm[3] !== undefined || rawWordStart >= startMs`) en gebruik een non-greedy lookahead `([\s\S]*?)(?=\(\d+,\d+(?:,\d+)?\)|$)` voor woordtekst.

#### `FE-FEAT-05` \[CRITICAL\] — `NowPlayingTab`: `status?.volume || 50` verbergt `0%` mute

- **Locatie:** `src/features/playback/NowPlayingTab.tsx:1017`  
- **Oorzaak:** Falsy `0 || 50` evalueert naar `50`.  
- **Impact:** Mute (`0%`) toont visueel `50%` in de `VolumeBar`.  
- **Fix:** `Math.max(0, Math.min(100, status?.volume ?? 50))`.

#### `FE-FEAT-06` \[CRITICAL\] — `OnboardingWizardModal` mist focus-trap en `onCancelButton`

- **Locatie:** `src/features/onboarding/OnboardingWizardModal.tsx:249-277`  
- **Oorzaak:** Fullscreen overlay (`zIndex: 10020`) zonder initiële focus, focus-trap, focus-herstel of `onCancelButton`/`Escape`.  
- **Impact:** Gamepad-focus ontsnapt achter de wizard en B-knop bedient de onderliggende pagina.  
- **Fix:** Voeg een focus-trap/restore hook toe en bind `onCancelButton` (stap terug bij `step > 1`, anders `handleSkip()`).

#### `FE-FEAT-07` & `FE-FEAT-08` \[CRITICAL\] — Backup Restore (`dryRun` vs `allow_unverified`) & Sleep Timer (`endOfTrack` vs `shutdown_on_finish`)

- **Locaties:** `src/features/settings/BackupManagerCard.tsx:613`, `src/features/settings/settingsCards.tsx:1757-1760,1782-1798`  
- **Oorzaak & Impact:** Zie `FE-CORE-03` & `FE-CORE-04` voor de RPC-contractbreuken; aanvullend overschrijft `settingsCards.tsx:1788` ("End of Track") een actieve `shutdownOnFinish` met `false`, start de Power-Off toggle (`:1791-1797`) stiekem een 30-minuten timer als er geen timer loopt, vernietigt hij End-of-Track (`remaining = 0`), toont `formatSleepRemaining` `"Remaining: 0 min"` bij End-of-Track, en ontbreekt alle foutafhandeling.  
- **Fix:** Fix beide RPC-signatures, behoud `shutdownOnFinish` bij End-of-Track, blokkeer de Power-Off toggle zonder actieve timer (of bewaar als aparte voorkeur), herken `activeTimer?.end_of_track` in `formatSleepRemaining`, en check `res?.ok` in `try/catch`.

#### `FE-FEAT-09` \[CRITICAL\] — 6 Settings-UI keys ontbreken in `DEFAULT_SETTINGS`

- **Locatie:** `src/features/settings/AppearanceHudCategory.tsx:146-153,262,277,301,306`, `GeneralCategory.tsx:58`, `AudioDspCategory.tsx:46-47`  
- **Oorzaak:** `ui_language`, `audio_latency_offset_ms`, `audio_features_badges_enabled`, `audio_features_key_format`, `audio_features_external_fallback` en `lyrics_translation_enabled` ontbreken in `DEFAULT_SETTINGS` (`py_modules/core/config.py:118-227`).  
- **Impact:** `set_setting` weigert alle 6 met `unknown setting`, terwijl `onPhase21` geen rollback doet.  
- **Fix:** Voeg alle 6 (en de overige 17 uit `CONT-02`) toe aan `DEFAULT_SETTINGS` vanuit `SettingsV2` en vervang `onPhase21` door `c.updateSetting`.

#### `FE-FEAT-10`..`FE-FEAT-14` \[HIGH\] — Library, Local Music, Search & Playlists

- **Locaties:** `src/features/library/*`, `src/features/local/LocalMusicTab.tsx`  
- **Kern & Fixes:**  
  - Vervang plain `controllerRef` in `ArtistsTab.tsx` door `useRef` (apart voor Load More en Radio) \+ in-flight guards op Load More in `ArtistsTab` & `LikedSongsTab`.  
  - Voeg `seqRef`/abort-guards toe aan `useNewDrops`, `useDiscoveryFeed`, `LikedSongsTab.handleOpenAudioFilter` (+ reload na Load More & `Number.isFinite(rawCount)`), `PlaylistPickerModal` (tab-fetches & search), en `PlaylistsTab` (audio-features & Smart Shuffle \+ reset bij `activePlaylist?.id`\-wissel).  
  - Blokkeer sluiten van `PlaylistCleanerModal` tijdens `isMutating`, dedupliceer undo-kliks, en gebruik `ModalRoot`/`retainFocus` voor custom overlay-modals.  
  - Voeg strikte client-side pad-validatie (geen `..`, geen `\0`, geen `/etc`/`/proc`/`/sys`/`/dev`) en `SAFE_COVER_KEY` toe in `LocalMusicTab`, voeg debounce \+ `loadSeqRef` \+ `latestQueryRef` toe voor `loadLibrary`/`runScan`, en vervang `.map()`\-lijsten door `<VirtualList>`.  
  - Koppel `useVirtualListJump` in `SearchTab` echt door aan `<VirtualList>`, fix de Voice Search startup-race/dubbele sessies/unmount-stop, en isoleer `voiceLevel` in een aparte `<VoiceLevelMeter>`\-component.  
  - Voeg `busy`\-guards en error-handling toe op delete/create/folder-acties in `PlaylistsTab` en voed `tracksJump` met gefilterde `indexedTracks`.

#### `FE-FEAT-15`..`FE-FEAT-17` \[HIGH\] — Playback, Onboarding & Stats

- **Locaties:** `src/features/playback/*`, `src/features/onboarding/OnboardingWizardModal.tsx`, `src/features/stats/StatsTab.tsx`  
- **Kern & Fixes:**  
  - Haal Remove/Reorder/Like/Options in `QueueTab` uit de geneste `<InteractiveRow>` naar een horizontale `<Focusable>`\-rij met `stopPropagation()`.  
  - Memoize `<LyricLineItem>` in `LyricsTab`, neem `+ clampedSinkLatency` mee in lyric-seek, wikkel `SyncedLyricsList` in `<Focusable>` met auto-scroll pauze bij D-pad focus, en ondersteun multi-timestamp/`>=100m` in `LRC_TIMESTAMP_RE`.  
  - Fix stale closures, `suppressNextClickRef`, `durationMs === 0` (`NaN%`) en horizontale focus-trap in `ProgressScrubBar`; voeg `onGamepadDirection` toe aan `VolumeBar`; voeg `<video>` CEF-cleanup \+ Spotify CDN allowlist (`scdn.co`/`spotifycdn.com`) toe in `NowPlayingTab`.  
  - Wis `optimisticVolumes` met per-device seq in `DevicesTab` en voeg `requestIdRef`/rollback toe aan `useDevicesHub`.  
  - Fix `OnboardingWizardModal` OAuth-fallback, `handleFinish` foutmaskering en `handleCancelFlatpak` catch; voeg unmount-cleanup \+ range-loading state toe in `StatsTab` en blokkeer `ResetStatsConfirmModal` cancel tijdens `isBusy`.

#### `FE-FEAT-18`..`FE-FEAT-22` \[HIGH\] — Settings, Web Audio & Soundtracks

- **Locaties:** `src/features/settings/*`, `src/features/soundtracks/*`  
- **Kern & Fixes:**  
  - Fix `BackupManagerCard` `cancelBtnRef` (`<span>` \-\> focusable child), laat mislukte preview de integrity-warning forceren, en voeg `listReqIdRef`/`previewReqIdRef` toe.  
  - Wikkel `unregisterGamepadHandle` in `try/catch` in `ChordBindingsCard` zodat `setChordRecordingActive(false)` altijd draait.  
  - Fix `AccountsCard` stille delete-fout, wees-OAuth-fallback en `activeProfileId === null` handling.  
  - Zet `Cancel` vóór `Confirm Disable` in `SafeModeRecoveryCard`, voeg `runningDiagnostics`\-guards toe, reset `diagnostics` na restore en toon `res?.reason`.  
  - Voeg bevestigingsmodal \+ model-allowlist toe voor Voice Model-verwijdering in `StorageDashboardCard`.  
  - Fix `useEscapeAndRestoreFocus` (`onCancelRef`), splits `settingsCards.tsx` (2637r) op in domein-modules met `React.memo`, debounce sliders, voeg `try/catch` \+ rollback toe en fix `useSettingsEqState` `sig`\-formaat.  
  - Fix `LatencyCalibrationModal`: geen extra kliktoon bij al-actieve `AudioContext`, `osc.onended` disconnect, geen `setOffsetMs` in `setSamples`\-updater, `try/catch` op `onSave`, en `<Focusable onCancelButton>` \+ `<SliderField>`.  
  - Voeg `previewSeqRef` \+ `saving`\-lock toe in `GameEqModal`; voeg rollback \+ clean `scheduleSave` toe in `SoundtracksTab`; voeg `"tv_soundbar"` toe aan `EQ_OVERRIDE_OPTIONS`.  
  - Til `LatencyCalibrationModal` omhoog naar `SettingsTab` zodat zoekresultaten werken; sync & debounce `binaryPath` en HA-velden; fix `ha_mqtt_port` bewerkbaarheid & default topic `"deckify/events"`; wis `WolSettingsCard` alleen bij succes \+ IPv4-check.

### Medium & Low Bevindingen (Compact)

- **`FE-FEAT-23` \[MEDIUM\]** (`src/features/library/*`, `src/features/local/LocalMusicTab.tsx`): `AlbumsTab` module-level `activeAlbumRadioController` zonder unmount-cleanup; `AlbumsTab`/`ArtistsTab` detail-views missen `onCancelButton`; `AudioFeaturesFilterModal` `clamp(NaN)` & `returnFocusTarget` in deps; `DiscoveryTab` `startIdx`\-mismatch zonder URI, dubbele `onClick`\+`onActivate`, `refreshFocused` her-rendert alle carousels; `LikedSongsTab` ongememoïseerde `baseVisibleTracks` & `handleSmartShuffle` zonder unmount/toast; `PlaylistCleanerModal` stale selectie na scan-fout; `PlaylistPickerModal` ongeannuleerde `rAF`; `ArtistsTab` ongevirtualiseerde albums; `PlaylistsTab` stale form zonder `key`, ruwe `<input>` in folder-rename, unflattened folders in `VirtualList`; `SearchTab` offline "Load More", render-body side-effect in `useBrowseCategories`, hangende `skipNextDebounceRef`; `LocalMusicTab` botsende albumnamen, `useEscapeAndRestoreFocus` focus-reset, ruwe `<input>` \+ geneste buttons; `PodcastsTab` `NaN`/`Infinity` progress, gedeelde focus-index & niet-geresette `showFilter`; `RecentTab` duplicate React keys.  
- **`FE-FEAT-24` \[MEDIUM\]** (`src/features/playback/*`, `src/features/settings/*`, `src/features/soundtracks/*`): `DevicesTab` WoL zonder MAC/IP/poort-validatie & `broadcast_ip`\-fallback \+ lege `<Focusable>`; `NowPlayingTab` achterlopende `PodcastChaptersSection` & niet-focusbare `AudioFeaturesBadgesRow`; `QueueTab` refs niet gereset bij unmount; `OnboardingWizardModal` Flatpak race, `NaN%` & ongedebouncete volume-RPCs; `StatsTab` onbewaakte `play_count` & `onBlur`\-focusverlies; `LyricsTab` dubbele `setSetting` & `readKlyricWords` negatieve tijden; 5 destructieve settings-modals sluitbaar tijdens in-flight RPC; `ChordBindingsCard` omgekeerde Reset-knoppen & genegeerde `onSaveBindings`\-fouten; `AccountsCard` & `HaEmitterSettingsCard` raw `<input>`; `BackupManagerCard` `sourceDisabled` mist `s.creating`; `PrivacyDiagnosticsCard` wist `localStorage` niet; `settingsCards.tsx` geneste focus-trap in offline downloads, onbevestigde Clear Cache/Outbox/BT Delete, `CrossfadeSettingRow` stale rollback, `steamMenuPos` `NaN` & geen pad-validatie op `offlineStoragePath`; `SettingsTab` `searchResults` memo-invalidatie & dubbele L2/R2; `WolSettingsCard` toont altijd `invalidMac`; raw `e.target.value` op `TextField`; `SoundtracksTab` init-overwrite, ontbrekende `hasAcp5x` & `btnFocus` re-renders; `GameEqModal` stale state bij `isOpen`\-toggle; `FlatpakInstallerCard` unhandled `handleCancel`; `AudioFeaturesLyricsCard` statische `translate()`; `clampFromMeta` `NaN`\-doorvoer.  
- **`FE-FEAT-25` \[LOW\]** (`src/features/*`): `stripHtmlTags` decodeert `&lt;`/`&gt;` ná tag-stripping; `??` i.p.v. `||` in `getItemKey`; `PlaylistsTab` Travel Mode submappen & `s.cleanerPlaylist!` non-null assertion; `SearchTab` niet-focusable `×` & keyboard `x`/`y`; `DeckyHealthRow` korte "unavailable"-flash; ongebruikte `t`\-prop in `LatencyCalibrationModal`.

## Map 10: `src/shared/`, `src/i18n/`, `py_modules/assets/locales/`

Alle 18 componenten in `src/shared/components/`, alle 11 hooks/utils in `src/shared/hooks/` & `src/shared/utils/`, `src/i18n/` en alle 18 locale-bestanden (9 `.ts` \+ 9 `.json`, elk 563 leaf-keys) zijn volledig gecontroleerd. De grootste risico's zijn een unmemoized `t`\-functie in `useTranslation()` die een oneindige RPC-loop in `QuickAccessMenu` veroorzaakt, multi-gamepad trigger-thrashing in `useTriggerNavigation`, en URL-/SSRF-/MIME-validatiegaten in `DeckifyImage`, `imagePipeline` en `JamQrModal`.

### Overzicht Bevindingen Map 10

| ID | Severity | Categorie | Locatie | Kernprobleem |
| :---- | :---- | :---- | :---- | :---- |
| `SH-01` | CRITICAL | Gamepad / Trigger | `src/shared/hooks/useTriggerNavigation.ts:40-59,85-100,196-202` | Multi-gamepad thrashing (controller 1 reset controller 0\) & stuck disarmed trigger door ontbrekende `vgp_onbuttonup` |
| `SH-02` | CRITICAL | Infinite Loop / i18n | `src/i18n/index.ts:339-346`, `src/app/qam/QuickAccessMenu.tsx:1840,1856-1890` | Unmemoized `t` & `plural` in `useTranslation()` veroorzaken oneindige RPC-/listener-loop in `QamProfileSwitcher` en invalideren 7 `useCallback`s |
| `SH-03` | HIGH | Security / Image | `src/shared/components/DeckifyImage.tsx:53,58,69,81-87,107` | Prefix-bypass op `http://127.0.0.1.attacker.tld`, onbeperkte `data:`\-URI's (SVG/HTML), en stale artwork tijdens laden nieuwe `src` |
| `SH-04` | HIGH | Security / QR | `src/shared/components/JamQrModal.tsx:61,168,208` | Ongevalideerde `jamSession.join_url` in `<QRCodeSVG>` (phishing/crash bij \>2.3 KB zonder ErrorBoundary) |
| `SH-05` | HIGH | Security / Perf | `src/shared/components/imagePipeline.ts:43-84,95-118` | Geen `https:`/raster-MIME-check en niet-annuleerbare FIFO-queue (head-of-line blocking bij `VirtualList`\-scroll) |
| `SH-06` | HIGH | VirtualList / Focus | `src/shared/components/VirtualList.tsx:76-93,144-161` | rAF-race op `scrollToIndex`, pinned items buiten DOM-volgorde, `getItemKey` crash bij krimpende `items` |
| `SH-07` | HIGH | Gamepad / Perf | `src/shared/components/TrackRowItem.tsx:233,242-281` | Geneste `<Focusable>`/`<InteractiveRow>`, $O(N\times V)$ array-allocatie elke render & off-by-one `startIdx` bij ontbrekende URI |
| `SH-08` | HIGH | Data Loss / Modals | `src/shared/components/FolderPickerModal.tsx:77-98,116-129,184-186`, `TrackActionModal.tsx:227-237,461` | Niet-atomische 2-staps folder-move (verweesde playlists) \+ ontbrekende mutatie-locks & `try/catch` in beide modals |
| `SH-09` | HIGH | Clock / StrictMode | `src/shared/hooks/usePlaybackClock.ts:67-81,125,137-148,167,234-246,281-319,511-521` | Post-seek suppression slikt `trackId`/`isPlaying`\-wijzigingen door; `setInterval`\-lek & StrictMode-breuk; `startTicker()` reset elke 1.5s |
| `SH-10` | HIGH | Polling / Optimistic | `src/shared/hooks/usePlaybackStatus.ts:225-251,289-329` | Overlappende 1.5s-polls zonder in-flight/unmount/gen-guard; impure `setStatus`\-updaters corrumperen `authoritativeRef` tijdens optimistic intent |
| `SH-11` | HIGH | Grab / Feature Status | `src/shared/hooks/useGrabMoveOrder.ts:121-127,178-207`, `useFeatureStatuses.ts:17-58` | Stale `startGrabIndexRef`/`preGrabSnapshotRef` & ontbrekende error-rollback bij reject; stale fetch race & unmount-leak in `useFeatureStatuses` |
| `SH-12` | HIGH | Battery / VirtualJump | `src/shared/hooks/useTriggerNavigation.ts:121-129,187-195,215-219`, `useVirtualListJump.ts:28,36-39,60-64` | Permanente 60fps rAF-loop zelfs als `enabled=false`/`suppressed=true` \+ listener-leak bij throwing `Unregister`; stale `focusedIndexRef.current` return |
| `SH-13` | HIGH | Canvas / Audio | `src/shared/utils/accentTheme.ts:128-134,181,209-211`, `chime.ts:18-29,45-61,67-69` | Onopgevangen canvas taint (`SecurityError`), circulaire hue-bug (`0°`\+`360°` \-\> cyaan i.p.v. rood), `NaN` CSS-kleuren; `chime.ts` hergebruikt `closed` `AudioContext`, async `resume()` audio-burst & ontbrekende disconnect/dispose |
| `SH-14` | HIGH | i18n Runtime | `src/i18n/index.ts:86,113-138,199-211,315-331`, `DiscoveryTab.tsx`, `LyricsTab.tsx` | Ongeschermde `SteamClient.Settings.GetCurrentLanguage()` in render-pad; subscription-gap (tearing); `setUiLanguage("auto")` preloadt non-EN niet; directe `translate()` zonder `useTranslation()` |
| `SH-15` | MEDIUM | Shared Components | `src/shared/components/*` | `imagePipeline` sync-throw slot-lek & onbegrensde RAM-cache; `InteractiveRow` dubbele fire \+ `style` overschrijft focus; `DeckifyImage` `fallback` vóór `isLoading`; `CollectionActionModal`/`TrackActionModal`/`FolderPickerModal`/`JamQrModal` focus-restore & prototype-key bugs; `EqBandFaders` touch/clamp; `SkeletonLoader` render-body DOM-mutatie; `OfflineStatusUI` directe DOM-mutatie; dode `<Focusable>` in `ActionLegendBar`/`PlaybackStatusPill`; `Sidebar` re-render; `TrackFilterSortBar` OSK-popup |
| `SH-16` | MEDIUM | Shared Hooks & i18n | `src/shared/hooks/*`, `src/shared/utils/triggerController.ts`, `src/i18n/index.ts`, `src/i18n/locales/*.ts` | Suspend/resume tijdsprong & stale `scrubDelta` in `usePlaybackClock`; `boot_id`/conditional hook in `usePlaybackStatus`; dubbele rAF & `uid`\-collisie in `useGrabMoveOrder`; `NaN` infinite repeat in `triggerController`; `Ctrl+X`/`Y` in `useTriggerNavigation`; `clearLoadedLocales()` race \+ `undefined`/`NaN` in `interpolate()` \+ `in`\-prototype lookup \+ 8 dode `.ts`\-locales \+ dode `en.json` zonder sync-script |
| `SH-17` | LOW | Hygiëne / Dead Keys | `src/shared/components/*`, `src/i18n/types.ts`, `src/i18n/locales/*` | `alt=""` op `DeckifyImage`; `formatMs(Infinity)`; hardcoded Engelse strings in `CollectionActionModal`; `PluralPrefix` mist `localMusic.trackCount`; 84 ongebruikte i18n-keys (14,9%) \+ enkele onvertaalde strings |

### Kritieke & Hoge Bevindingen (Detail & Fixes)

#### `SH-01` \[CRITICAL\] — Multi-gamepad thrashing & stuck trigger state in `useTriggerNavigation.ts`

- **Locatie:** `src/shared/hooks/useTriggerNavigation.ts:40-59,85-100,196-202`  
- **Oorzaak:** `pollGamepadsOnce` roept per verbonden gamepad `controller.processTrigger()` aan op één gedeelde `TriggerController` (gamepad 1 met `0` reset gamepad 0 met `1.0` in dezelfde frame). Bovendien ontbreekt een `vgp_onbuttonup`\-listener, waardoor VGP-only paden `armed = false` (stuck disarmed) achterlaten.  
- **Impact:** Hold-to-repeat breekt bij gedockte Steam Deck \+ externe controller en VGP-triggers blijven hangen.  
- **Fix:** Aggregeer eerst `maxL2` en `maxR2` over alle verbonden gamepads en roep `processTrigger` éénmaal per side aan; voeg een `vgp_onbuttonup`\-listener toe die `0.0` doorgeeft met monotone `nowMs()`.

#### `SH-02` \[CRITICAL\] — Unmemoized `t` en `plural` in `useTranslation()` veroorzaken oneindige RPC-loop

- **Locatie:** `src/i18n/index.ts:339-346`, `src/app/qam/QuickAccessMenu.tsx:1840,1856-1890`, `src/features/local/LocalMusicTab.tsx:488,695,746,776,788`, `src/features/settings/AccountsCard.tsx:260`, `src/features/settings/SettingsTab.tsx:90`  
- **Oorzaak:** `useTranslation()` maakt bij elke render nieuwe `t` en `plural` closures aan zonder `useCallback`. `QamProfileSwitcher` heeft `t` in zijn `useEffect`\-deps (`[loadProfiles, onSwitched, t]`), waardoor `loadProfiles()` \-\> `setProfiles()` \-\> re-render \-\> nieuwe `t` \-\> `useEffect` opnieuw vuurt.  
- **Impact:** Oneindige RPC- en listener-loop in `QuickAccessMenu` en continue invalidatie van 7 `useCallback`\-hooks elders.  
- **Fix:** Wrap `t` en `plural` in `useCallback(..., [locale])` in `src/i18n/index.ts`.

#### `SH-03`..`SH-08` \[HIGH\] — `src/shared/components/` Security, VirtualList, TrackRowItem & Modals

- **Locaties:** `DeckifyImage.tsx`, `JamQrModal.tsx`, `imagePipeline.ts`, `VirtualList.tsx`, `TrackRowItem.tsx`, `FolderPickerModal.tsx`, `TrackActionModal.tsx`  
- **Kern & Fixes:**  
  - Vervang `startsWith("http://127.0.0.1")` / `startsWith("data:")` in `DeckifyImage.tsx` door `new URL()` (`hostname === "127.0.0.1"`) \+ `/^data:image\/(png|jpe?g|gif|webp|avif|bmp);base64,/i`, en reset `setDataUrl(null)` direct bij `src`\-wissel.  
  - Valideer `jamSession.join_url` in `JamQrModal.tsx` op `https:`, lengte `<= 512` en Spotify-hosts (`spotify.link`, `*.spotify.com`).  
  - Valideer `https:`\-URL's & raster `data:image/...` in `imagePipeline.ts` en voeg `AbortSignal`/annulering toe aan `ImageRequestQueue`.  
  - Guard `getItemKey` op `i >= 0 && i < items.length`, sorteer `computeVirtualEntries` op index en annuleer vorige `focusRafRef` in `VirtualList.tsx`.  
  - Vervang geneste `<InteractiveRow>` in `TrackRowItem.tsx` door een horizontale `<Focusable>`\-container met `React.memo`, en bereken `allUris`/`startIdx` pas in `onClick`.  
  - Maak folder-move atomisch (of rol terug bij stap 2\) en voeg `submitting`\-locks \+ `try/catch` toe in `FolderPickerModal.tsx` en `TrackActionModal.tsx`.

#### `SH-09`..`SH-13` \[HIGH\] — `src/shared/hooks/` & `src/shared/utils/` Concurrency, Battery & Audio

- **Locaties:** `usePlaybackClock.ts`, `usePlaybackStatus.ts`, `useGrabMoveOrder.ts`, `useFeatureStatuses.ts`, `useTriggerNavigation.ts`, `useVirtualListJump.ts`, `accentTheme.ts`, `chime.ts`  
- **Kern & Fixes:**  
  - Bypass het 1.8s post-seek suppression window bij `trackChanged || playStateChanged`; verplaats `startTicker()` van de constructor naar `useEffect` (`start()`/`stop()`) voor StrictMode; voorkom onnodige `setInterval`\-resets elke 1.5s.  
  - Voeg `inFlightRef`/`mountedRef`/`pollGenRef` toe aan `usePlaybackStatus` en verplaats `authoritativeRef`\-mutaties uit `setStatus`\-updaters.  
  - Rollback bij rejected `commitFn` \+ externe-mutatie-check in `useGrabMoveOrder`; voeg `mountedRef`/`reqIdRef` toe aan `useFeatureStatuses`.  
  - Draai de 60fps rAF-loop in `useTriggerNavigation` alleen als `enabled && !suppressed` \+ per-handle `try/catch` in cleanup; gebruik `useState` naast `ref` in `useVirtualListJump`.  
  - Wrap `drawImage`/`getImageData` in `try/catch` met `canvas.width = 0` cleanup, normaliseer `((hsl.h % 360) + 360) % 360` vóór bin-accumulatie en guard `Number.isFinite` in `accentTheme.ts`.  
  - Check `ctx.state === "closed"`, wacht op `ctx.resume()` vóór `scheduleChimeNote`, disconnect nodes in `osc.onended` en exporteer `disposeChimeContext()` in `chime.ts`.

#### `SH-14` \[HIGH\] — `src/i18n/index.ts` CEF-crash, tearing, auto-preload & niet-reactieve callers

- **Locatie:** `src/i18n/index.ts:86,113-138,199-211,315-331`, `src/features/library/DiscoveryTab.tsx`, `src/features/playback/LyricsTab.tsx`  
- **Oorzaak:** `SteamClient.Settings.GetCurrentLanguage?.()` wordt zonder `try/catch` in de render-body aangeroepen; `useState` \+ `useEffect` heeft een subscription-gap; `setUiLanguage("auto")` retourneert vroeg vóór `loadLocale(resolved)`; `DiscoveryTab` en `LyricsTab` roepen statische `translate()` aan.  
- **Fix:** Wrap `SteamClient`\-calls in `try/catch` en loop over alle `m_rgLocalesToUse`/`navigator.languages`; schakel over op `useSyncExternalStore`; preload `resolved !== "en"` ook als `next === currentUiLanguage`; gebruik `useTranslation()` in `DiscoveryTab` en `LyricsTab`.

### Medium & Low Bevindingen (Compact)

- **`SH-15` \[MEDIUM\]** (`src/shared/components/*`): `imagePipeline` sync-throw lekt queue-slots, `clearImageCache`\-race & geen byte-limiet; `InteractiveRow` dubbele `onClick`/`onActivate`, `style` overschrijft focusHalo & `aria-disabled` gedropt; `DeckifyImage` `fallback` vóór `isLoading` & `onError` wist cache niet; `CollectionActionModal`/`JamQrModal` `returnFocusTarget` in deps \+ dode rijen; `TrackActionModal` prototype-key (`__proto__`) & `localStorage`\-parse elke render; `FolderPickerModal` geen control-char/path-separator check of focus-restore; `EqBandFaders` ongekwantiseerde drag, touch `e.buttons === 0` & geen `[-12, 12]`\-clamp; `SkeletonLoader` DOM-mutatie in render-body; `OfflineStatusUI` directe `el.style.outline`\-mutatie; dode `<Focusable>` in `ActionLegendBar`/`PlaybackStatusPill`; `Sidebar` re-rendert alle 16 knoppen op elke tick; `TrackFilterSortBar` OSK-popup & ongebruikte `onResetAll`; `DeckifyErrorBoundary` reset `retryFocused` niet.  
- **`SH-16` \[MEDIUM\]** (`src/shared/hooks/*`, `src/shared/utils/triggerController.ts`, `src/i18n/*`): `usePlaybackClock` suspend/resume tijdsprong & stale `scrubDelta`; `usePlaybackStatus` `boot_id` in events & conditionele hook; `useGrabMoveOrder` 3× `scrollIntoView` & `uid`\-collisie; `triggerController` `NaN` oneindige repeat & `Date.now()` kloksprong; `useTriggerNavigation` `Ctrl+X`/`Ctrl+Y` & `contentEditable`; `i18n/index.ts` `clearLoadedLocales()` race, `undefined`/`NaN` in `interpolate()`, `in`\-prototype-lookup, 8 dode non-EN `.ts`\-bestanden (\~254 KB) \+ dode `en.json` zonder sync-mechanisme.  
- **`SH-17` \[LOW\]** (`src/shared/components/*`, `src/i18n/*`): `DeckifyImage` mist `alt=""` & `React.memo`; `formatMs(Infinity)`; `CollectionActionModal` hardcoded Engelse strings; `PluralPrefix` mist `localMusic.trackCount`; 84 ongebruikte i18n-keys (14,9%) en enkele onvertaalde Engelse termen in `de`/`nl`/`es`/`pt-BR`.

## Map 11: `tests/`, `src/test/`, `src/**/*.test.*` (Testsuite & QA-Vangnet)

De repository heeft een omvangrijke testsuite (**116** Python-testbestanden met **1.349** tests \+ **65** Vitest-bestanden met **682** tests), maar de audit legt een structureel vertrouwensprobleem bloot: **de contract-, compliance-, architectuur- en E2E-vangnetten vangen de meest kritieke bugs niet op** door zelf-overschrijvende drift-checks, tautologische assertions, coverage-padding, ontbrekende runtime-schemavalidatie en 0 echte E2E-tests.

### Overzicht Bevindingen Map 11

| ID | Severity | Categorie | Locatie | Kernprobleem |
| :---- | :---- | :---- | :---- | :---- |
| `TEST-01` | CRITICAL | Codegen Gate | `tests/unit/test_codegen_contracts.py:52-64` | Test roept eerst `codegen.write_all()` op `ROOT` aan vóór `--check`, waardoor drift stilletjes wordt gemaskeerd |
| `TEST-02` | CRITICAL | Contract Blindspot | `tests/contract/test_plugin_api.py:668-766,899-932`, `tests/unit/test_codegen_contracts.py:16-50` | 23 ontbrekende `SettingsV2`\-keys (tautologische `.get(key, default)`), 5 kapotte `$ref`s, 6 `RPC_SPECS` arity-mismatches en 4 FE↔BE parameter-swaps allemaal gemist |
| `TEST-03` | CRITICAL | Missing Schema Tests | `src/contracts/schemas.test.ts` (ontbreekt), `tests/contract/test_plugin_api.py` | 27 gegenereerde `v.strictObject`\-schema's worden nergens tegen backend-payloads getest |
| `TEST-04` | CRITICAL | E2E Theater | `tests/e2e/test_e2e_requirements.py:1-1940` | 0 echte E2E-tests: 36 statische file-greps, 36 pure tautologieën (0 regels productiecode geraakt), 80 gemockte Python-unittests |
| `TEST-05` | CRITICAL | VCR Theater | `tests/integration/test_vcr_spotify.py:69-90`, `test_vcr_lrclib.py:45-64` | VCR-tests testen kale `urllib.request.urlopen` i.p.v. Deckify's eigen HTTP-clients en skippen stil zonder `vcrpy` |
| `TEST-06` | CRITICAL | Tautological FE Tests | `tests/unit/featureKillSwitches.test.tsx:236-253`, `src/core/fuzz.test.ts:26-28,166-181`, `src/features/settings/SettingsTab.test.tsx:312-315,724-765` | Kill-switch test checkt altijd `GeneralCategory` (`0` matches); `invokeValidated` fuzz-test negeert `untrusted` (test 100× `null`); `SettingsTab` listener-cleanup test gooit cleanup weg en assert niets |
| `TEST-07` | HIGH | Over-Mocking | 62 Python-testbestanden (o.a. `test_domain_library_coverage_38.py`: 190, `test_domain_playback_audio_coverage_38.py`: 164\) | 876 patches op interne `._private`\-attributen \+ `test_century_coverage.py` (692r) pure coverage-padding met assertion-loze branch-hits |
| `TEST-08` | HIGH | Coverage Gate Gaps | `.github/workflows/ci.yml:96`, `vitest.config.ts:15-23`, `package.json:19` | Python CI-coverage sluit `features`, `integrations`, `rpc` & `main.py` uit (19 modules met 0 tests); Vitest sluit 4 van 6 `src/`\-lagen uit (62/117 bestanden zonder unit-test, 74/172 `rpcClient`\-methodes ongetest) |
| `TEST-09` | HIGH | Compliance & Arch Gaps | `tests/unit/test_decky_compliance.py`, `scripts/check_decky_compliance.py`, `tests/unit/test_architecture_layout.py`, `eslint.config.js:19-41` | Negeert `flags: ["_root"]` en `subprocess`/security; geen file-size budgets (god-files tot 3471r); geen import-layering; ESLint-regels op `"warn"` zonder `--max-warnings=0` |
| `TEST-10` | HIGH | Flaky Sleeps & Node Mocks | 20+ Python-testbestanden, 47 `.test.tsx`\-bestanden, `vitest.config.ts:11` | 52 echte `time.sleep`/`asyncio.sleep` calls in Python zonder fake clock; 47 FE-tests mocken `react` handmatig (index-gebaseerde state-hacks, geen DOM/RTL) |
| `TEST-11` | HIGH | Misplaced TS Test | `tests/unit/featureKillSwitches.test.tsx`, `vitest.config.ts:10-24`, `tsconfig.json:18` | `.tsx`\-test in Python-map valt buiten `tsc` en `eslint` |
| `TEST-12` | MEDIUM | Isolation & Cleanup Leaks | 29 Python-testbestanden, `tests/conftest.py:22-28`, 31 Vitest-bestanden | 21 cross-test `from test_token_refresh import main` imports; `sys.modules`/`sys.path` mutaties; 7 no-assert tests \+ 2 stale `skipTest`s \+ 1 unawaited `AsyncMock`; dubbele/verweesde FE-tests (`src/chords.test.ts`, `steamMenu.test.ts`, `TrackFilterSortBar.test.ts`); lekkende `vi.stubGlobal`/`vi.spyOn`; `msw-node.d.ts` verzwakt MSW v3 types |
| `TEST-13` | LOW | Test Hygiene | `tests/contract/test_chord_settings.py:27`, `src/test/deckyManifestMock.ts`, `SettingsTab.test.tsx`, `fuzz.test.ts:37` | Verouderde testnaam; hardcoded manifest-mock; 3188-regelige `SettingsTab.test.tsx`; top-level `console.log` in `fuzz.test.ts` |

### Kritieke & Hoge Bevindingen (Detail & Fixes)

#### `TEST-01` \[CRITICAL\] — `test_codegen_contracts.py` overschrijft repo vóór `--check`

- **Locatie:** `tests/unit/test_codegen_contracts.py:52-64`  
- **Oorzaak:** Regel 56 roept `codegen.write_all()` aan op de echte repo-root vóór `scripts/codegen.py --check`.  
- **Impact:** Bestaande codegen-drift wordt stilzwijgend gerepareerd voordat de gate kan falen.  
- **Fix:** Verwijder `codegen.write_all()` op `ROOT` en test drift-detectie uitsluitend in een tijdelijke kopie (`tmp_path`).

#### `TEST-02` & `TEST-03` \[CRITICAL\] — Waarom het contract-vangnet 38 structurele contractbugs miste

- **Locaties:** `tests/contract/test_plugin_api.py:668-766,899-932`, `tests/unit/test_codegen_contracts.py:16-50`, `src/contracts/schemas.test.ts` (ontbreekt)  
- **Oorzaak:**  
  1. `test_status_exposes_phase41_settings_defaults` (`:899-906`) gebruikt `settings.get("audio_features_badges_enabled", True)` — de fallback laat de test slagen wanneer de key ontbreekt; geen enkele test vergelijkt `SettingsV2` vs `DEFAULT_SETTINGS` (23 ontbrekende keys).  
  2. `test_codegen_contracts.py` doet geen `$ref`\-resolutiecheck op `*.schema.json` (5 gebroken `$ref`s in `rpc.schema.json`).  
  3. `test_all_rpc_specs_exposed_on_plugin` (`:668-672`) checkt alleen `callable(fn)`, nooit `inspect.signature(fn)` vs `spec.args` (6 arity-mismatches).  
  4. `test_rpc_client_wire_names_match_rpc_specs_and_plugin` (`:674-766`) checkt via regex alleen de eerste string-literal (wire-name), nooit argument-aantal of \-volgorde (4 gevaarlijke parameter-swaps: `setSleepTimer`, `restoreProfileBackup`, `reorderQueueTrack`, `reorderPlaylistTracks`).  
  5. `src/contracts/schemas.test.ts` bestaat niet en `test_plugin_api.py` valideert geen enkele `Plugin.*`\-response tegen `v.strictObject` (6 geschonden returnschema's).  
- **Fix:** Voeg harde set-pariteit (`SettingsV2 == DEFAULT_SETTINGS`), JSON `$ref`\-resolutie, `inspect.signature`\-arity \+ param-naam checks, en een echte `src/contracts/schemas.test.ts` (Valibot roundtrip tegen backend-fixtures) toe.

#### `TEST-04` & `TEST-05` \[CRITICAL\] — E2E- en VCR-theater

- **Locaties:** `tests/e2e/test_e2e_requirements.py:1-1940`, `tests/integration/test_vcr_spotify.py:69-90`, `tests/integration/test_vcr_lrclib.py:45-64`  
- **Oorzaak:** Van de 152 "E2E"-tests zijn er 36 statische `read_project_file`\-greps, 36 pure tautologieën (lokale `sanitize_track_title_spec` en `not True == False`), 80 gemockte Python-unittests en **0 echte E2E-tests**. De VCR-tests roepen rauwe `urllib.request.urlopen` aan i.p.v. Deckify's eigen Spotify/LRCLIB-clients en skippen stil zonder `vcrpy`.  
- **Fix:** Verwijder de 36 tautologieën, verplaats file-checks naar `test_repo_hygiene.py`, laat VCR-tests door `_spotify_api_request` en de echte LRCLIB-fetcher lopen (en faal CI als `vcrpy` ontbreekt), en voeg echte frontend→Valibot→Python roundtrip-tests toe.

#### `TEST-06` \[CRITICAL\] — 3 vals-positieve frontend-tests (`featureKillSwitches`, `fuzz.test.ts`, `SettingsTab.test.tsx`)

- **Locaties:** `tests/unit/featureKillSwitches.test.tsx:236-253`, `src/core/fuzz.test.ts:26-28,166-181`, `src/features/settings/SettingsTab.test.tsx:312-315,724-765`  
- **Oorzaak:** De kill-switch test rendert alleen `GeneralCategory` waar `BackupManagerCard`/`ChordBindingsCard` nooit staan (altijd 0 matches); `fuzz.test.ts` negeert `untrusted` in `invokeValidated` en test 100× hardcoded `null`; `SettingsTab.test.tsx` gooit de `useEffect`\-cleanup weg en assert `mockRemoveEventListener` nooit.  
- **Fix:** Assert eerst `length > 0` bij enabled en `0` bij disabled over alle categorieën; injecteer `untrusted` in de `@decky/api`\-mock; verzamel en draai effect-cleanups met een expliciete `removeEventListener`\-assertion.

#### `TEST-07`..`TEST-11` \[HIGH\] — Over-mocking, Coverage-gaten, Compliance/Arch-gaten, Flakes & Misplaced Test

- **Locaties:** `.github/workflows/ci.yml:96`, `vitest.config.ts:10-24`, `tests/unit/test_century_coverage.py`, `test_decky_compliance.py`, `test_architecture_layout.py`, `eslint.config.js`  
- **Kern & Fixes:**  
  - Vervang de 876 `._private`\-patches en de 6 god-methods in `test_century_coverage.py` stapsgewijs door grens-mocks op HTTP/subprocess/SQLite.  
  - Breid CI-coverage uit naar `--cov=py_modules --cov=main` (dicht de 19 ongeteste modules, m.n. `migrations/v1..v4`, `db.py`, `lifecycle_orchestrator.py`, `jam.py`, `rpc/*_mixin.py`) en in Vitest naar `src/**/*.{ts,tsx}` (+ unit-tests voor de 74 ongeteste `rpcClient`\-wrappers, `usePlaybackStatus`, `PlaylistCleanerModal`, `PrivacyDiagnosticsCard`).  
  - Voeg `plugin.json["flags"]`\-allowlist, AST `shell=True`/subprocess-check, file-size ratchet en import-layering checks toe aan `check_decky_compliance.py` en `test_architecture_layout.py`; zet `--max-warnings=0` op ESLint.  
  - Vervang de 52 echte `sleep`\-calls door `asyncio.Event` / `_FakeClock`; voeg `happy-dom` \+ `@testing-library/react` toe i.p.v. 47 handmatige `react`\-mocks; verplaats `tests/unit/featureKillSwitches.test.tsx` naar `src/features/settings/` met expliciete `vitest.config.ts` `include`.

### Medium & Low Bevindingen (Compact)

- **`TEST-12` \[MEDIUM\]**: Verwijder 29 `sys.path.insert`\-hacks (gebruik `pythonpath = ["."]` in `pyproject.toml`), vervang 21 `from test_token_refresh import main` imports door `import main`, isoleer `conftest.py` met `tmp_path`, fix 7 no-assert tests \+ 2 stale `skipTest`s \+ 1 unawaited `AsyncMock` (`filterwarnings = ["error::RuntimeWarning"]`); voeg `src/chords.test.ts` & `src/core/steamMenu.test.ts` samen en verplaats `TrackFilterSortBar.test.ts`; zet `clearMocks`/`restoreMocks`/`unstubGlobals: true` in `vitest.config.ts`; vervang echte `setTimeout`s in `DeckifyImage.test.ts` door fake timers; verwijder `src/test/msw-node.d.ts` en koppel `vcr.test.ts` aan echte applicatiecode.  
- **`TEST-13` \[LOW\]**: Hernoem `test_defaults_have_silent_banner_and_eight_chord_actions`; lees `plugin.json` in `deckyManifestMock.ts`; splits 3188-regelige `SettingsTab.test.tsx` op per card; verwijder top-level `console.log` in `fuzz.test.ts:37`.

## Map 12: `scripts/`, `.github/`, Root Configs, `docs/` & `site/`

De CI/CD-pipelines, installatie-/deploy-scripts, QA-gates, root-configuraties en publieke documentatie bevatten twee kritieke release-/gate-breuken (`release.yml` verpakt `origin/main` i.p.v. de release-tag; `run_mutation_gates.py` faalt direct op het verplaatste `src/utils/playback.ts`), meerdere command-/argument-injecties in shell- en PowerShell-scripts, en aanzienlijke documentatie-drift.

### Overzicht Bevindingen Map 12

| ID | Severity | Categorie | Locatie | Kernprobleem |
| :---- | :---- | :---- | :---- | :---- |
| `OPS-01` | CRITICAL | Supply Chain / Release | `.github/workflows/release.yml:169-215` | `git checkout -B main origin/main` vóór packaging verpakt ongeteste `origin/main` code onder een release-tag \+ SLSA-attestatie |
| `OPS-02` | CRITICAL | Broken CI Gate | `scripts/run_mutation_gates.py:68-70`, `stryker.config.json:6` | Stryker verwijst naar niet-bestaand `src/utils/playback.ts` (verplaatst naar `src/shared/utils/playback.ts`) \-\> mutation-gate faalt altijd |
| `OPS-03` | HIGH | Supply Chain | `.github/workflows/release.yml:8,47-50`, `deploy-pages.yml:31,39,41,44`, `codacy.yml:40,71` | `librespot` gepind op mutable tag `v0.8.0`; ongepinde GitHub Actions (`@v3`/`@v4`); hardcoded upstream CNAME `deckify.advinn.co`; ontbrekende security-gates in `release.yml` |
| `OPS-04` | HIGH | Command Injection | `deploy.sh:41-48,78,82,88-89,115,128`, `scripts/steam-cdp-test.ps1:49-53` | Remote command injection & SSH/SCP option injection in `deploy.sh`; `Invoke-Expression $Command` in `steam-cdp-test.ps1` |
| `OPS-05` | HIGH | Privilege Escalation | `install.sh:7-8,36,63-65,94-106`, `README.md:43,53,59` | `sudo tar -xzf` als `root` in user-writable map (Tar Slip/symlink race); ontbrekende `$HOME`\-validatie vóór `sudo rm -rf`; `curl | sh` vanaf mutable `main` |
| `OPS-06` | HIGH | Host/CEF `eval()` | `scripts/steam-machine-test.sh:208-209`, `steam-machine-test.ps1:168-169,187-190`, `scripts/cdp-tests/21-phase41-studio.mjs:76,113,181,202,225,261` | Host-side `eval()` op `steam-cdp-verify.mjs` (+ kapotte `-OutDir`); 6× `new Function()` in Steam CEF-context |
| `OPS-07` | HIGH | Secret Hygiene | `.gitleaks.toml:8-13`, `settings.json:1-142`, `.gitignore:22,82-87` | Gitleaks sluit volledige `tests/` & `.planning/` mappen uit; runtime `settings.json` gecommit in repo-root; `.env.*`/`*.pem`/`*.key` ontbreken in `.gitignore` |
| `OPS-08` | HIGH | Broken QA Gates | `scripts/eslint-plugin-deckify.mjs:14-16,40-51,69,86-108,125-128`, `scripts/run_mutation_gates.py:83-111,123,152` | ESLint mist `*.t(...)` (5× in Modal) en `flow-children={"row"}`; foutgevoelige `mutmut`\-scoreparser \+ Windows PATH-crash |
| `OPS-09` | HIGH | Docs / Security Drift | `docs/branch-protection.md:20-29`, `SECURITY.md:7,48`, `deckify_tech_debt_audit_gsd.md`, `GEMINI.md` | Verkeerde verplichte CI-checknaam (`Python Unit Tests` \-\> `Python Verification Pyramid`); `SECURITY.md` vermeldt `v0.2-beta` & misleidende `_root`\-claim; verouderde interne AI/GSD-bestanden in publieke repo-root |
| `OPS-10` | MEDIUM | CI & Tooling Hardening | `.github/workflows/ci.yml`, `codacy.yml:56`, `.semgrep.yml`, `.coveragerc`, `requirements-dev.txt`, `plugin.json:4` | Top-level `security-events: write`; ongepinde pip/cargo CI-tools; non-blocking Codacy (`2147483647`); beperkte Bandit/Semgrep & geen ShellCheck; `--max-warnings=122`; `.coveragerc` schakelt `fail_under=95` uit; volledige `_root`\-privileges |
| `OPS-11` | MEDIUM | Shell & Script Security | `install.sh`, `uninstall.sh`, `deploy.sh`, `scripts/steam-cdp-test.ps1:10`, `scripts/dev-watch.mjs`, `scripts/steam-machine-test.*`, `scripts/steam-soak-test.sh`, `scripts/soak_test.py` | Zwakke checksum/URL-check & ontbrekende `set -u`/traps in `install.sh`; `..`\-traversal & verweesde `librespot` in `uninstall.sh`; `pipefail`\-crash & hardcoded `deck:deck` in `deploy.sh`; hardcoded privé-LAN-IP `192.168.178.208`; SSH/SCP arg-injection & onbeveiligde `settings.backup.json`; FD-meting altijd `0` onder `_root` \+ blinde vlek voor OOM-restarts |
| `OPS-12` | MEDIUM | QA Script Blindspots | `scripts/check-docs-sync.mjs`, `scripts/check_test_parity.py`, `scripts/bench_suite.py`, `scripts/check-bundle-budget.mjs`, `scripts/build-cdp-bundle.mjs` | `site/index.html` root-fallback & dode `plugin.json`\-check; `check_test_parity.py` mist `tests/*.test.tsx`, telt `it.skip` mee & heeft oude Phase 37 baseline; `bench_suite.py` meet dummy `base64` & skipt stil; bundle-budget mist extra chunks & `0 bytes`; `dev-watch.mjs` dropt syncs; `build-cdp-bundle.mjs` `cwd`\-afhankelijk |
| `OPS-13` | MEDIUM | Site Security & Docs Drift | `site/index.html`, `README*.md`, `CONTRIBUTING.md`, `SUPPORT.md`, `CHANGELOG.md`, `docs/COMPATIBILITY.md`, `docs/adr/0001..0005*.md` | `site/index.html` mist CSP, gebruikt inline `onclick`/`innerHTML` & adverteert dode "Web Dashboard"; kapot `unittest`\-commando i.p.v. `pytest`; Node 20 vs 22; fantoomreferenties naar `spotifyd`; `CHANGELOG.md` mist `0.8.0-beta.6` \+ ruwe merge-conflicts; dode bestandspaden in 4 ADRs |
| `OPS-14` | LOW | Repo & Build Hygiene | `release.yml`, `deploy-pages.yml`, `package.json`, `tsconfig.json`, `eslint.config.js`, `vitest.config.ts`, `scripts/__pycache__/`, `generate_licenses.py`, `_bootstrap.mjs`, `site/index.html` | Node 20 vs 22 & geneste `__pycache__` in release; `@rollup/rollup-linux-x64-musl` drift; legacy `moduleResolution: node`; `.pyc` in `scripts/`; ontsnapte pipes/CRLF in `generate_licenses.py`; `rel="noopener"` zonder `noreferrer` & onbeschermde `localStorage`/`clipboard` in `site/index.html` |

### Kritieke & Hoge Bevindingen (Detail & Fixes)

#### `OPS-01` \[CRITICAL\] — `release.yml` schakelt naar `origin/main` vóór packaging

- **Locatie:** `.github/workflows/release.yml:169-215`  
- **Oorzaak:** De stap `Commit CHANGELOG.md back to main` draait `git checkout -B main origin/main` en keert daarna niet terug naar `$GITHUB_SHA`. De daaropvolgende packaging-stap verpakt dus bestanden van `origin/main` in plaats van de getagde release-commit.  
- **Impact:** Verkeerde, mogelijk ongeteste code wordt gebundeld en voorzien van een officiële SLSA-attestatie voor de tag.  
- **Fix:** Gebruik een tijdelijke `git worktree` in `/tmp/main-wt` voor de changelog-commit (of voer de changelog-push pas uit ná het assembleren en attesteren van de release-artifacts).

#### `OPS-02` \[CRITICAL\] — Kapotte mutation-gate door verplaatst Stryker-target

- **Locatie:** `scripts/run_mutation_gates.py:68-70`, `stryker.config.json:6`  
- **Oorzaak:** `stryker.config.json` noemt `src/utils/playback.ts`, maar dit bestand is verplaatst naar `src/shared/utils/playback.ts`. `run_mutation_gates.py --check-config` faalt direct met exitcode 1\.  
- **Impact:** `.github/workflows/release.yml:34` en `ci.yml:254` zijn stuk.  
- **Fix:** Update `stryker.config.json:6` naar `"src/shared/utils/playback.ts"` en laat `validate_config` zowel exacte paden als glob-patronen ondersteunen.

#### `OPS-03` \[HIGH\] — Supply-chain hiaten in `release.yml`, `deploy-pages.yml` en `codacy.yml`

- **Locaties:** `.github/workflows/release.yml:8,11-38,47-50`, `deploy-pages.yml:31,39,41,44`, `codacy.yml:40,71`  
- **Oorzaak:** `librespot` is gepind op mutable tag `v0.8.0` i.p.v. een 40-teken commit SHA; `deploy-pages.yml` (dat uitvoerbare `install.sh`/`uninstall.sh` publiceert) en `codacy.yml` gebruiken `@v3`/`@v4`; `deploy-pages.yml:39` schrijft hardcoded upstream-domein `deckify.advinn.co`; `release.yml` mist Gitleaks, Bandit, Semgrep, `pnpm audit`, `pip-audit`, `ruff` en `mypy`.  
- **Fix:** Pin `librespot` en alle Actions op volledige commit SHA's, verwijder/vervang de upstream `CNAME`, en hergebruik de security-gates uit `ci.yml` in `release.yml`.

#### `OPS-04` \[HIGH\] — Command injection in `deploy.sh` en `scripts/steam-cdp-test.ps1`

- **Locaties:** `deploy.sh:41-48,78,82,88-89,115,128`, `scripts/steam-cdp-test.ps1:49-53`  
- **Oorzaak:** `deploy.sh` interpoleert `REMOTE_PLUGIN_DIR` ontsnappingsvrij in `sudo`\-SSH-strings en geeft `DECK_USER`/`DECK_IP` zonder `--` door aan `ssh`/`scp`. `steam-cdp-test.ps1` voert `Invoke-Expression $Command` uit.  
- **Fix:** Valideer alle SSH-parameters op strikte regex, gebruik `--` bij `ssh`/`scp` en `printf '%q'` voor remote paden; vervang `Invoke-Expression` door `& $Executable @Arguments`.

#### `OPS-05` \[HIGH\] — Privilege-escalatie & ontbrekende `$HOME`\-check in `install.sh`

- **Locatie:** `install.sh:7-8,36,63-65,94-106`  
- **Oorzaak:** `sudo tar -xzf` pakt uit als `root` rechtstreeks in een user-writable map (Tar Slip / symlink race); `$HOME` wordt niet gevalideerd vóór `sudo mv`/`sudo rm -rf`; `curl | sh` vanaf mutable `main` mist een `main() { ... }; main "$@"` wrapper.  
- **Fix:** Valideer `$HOME` (absoluut, niet `/`, geen `..`), pak uit als unprivileged user met `--no-same-owner --no-same-permissions` in `$TMPDIR/extract`, valideer de payload en verplaats daarna met `sudo`; wikkel het script in `main() { ... }; main "$@"`.

#### `OPS-06` \[HIGH\] — Host-side `eval()` en 6× `new Function()` in CEF-tests

- **Locaties:** `scripts/steam-machine-test.sh:208-209`, `steam-machine-test.ps1:168-169,187-190`, `scripts/cdp-tests/21-phase41-studio.mjs:76,113,181,202,225,261`  
- **Oorzaak:** De canary-wrappers evalueren `steam-cdp-verify.mjs` met `eval()` (en breken `-OutDir` buiten de repo op Windows), en suite 21 gebruikt 6× `new Function()` in de Steam CEF-context.  
- **Fix:** Exporteer een reguliere ESM-runner zonder `eval()` en geef `inspectScopeInvariants` direct door aan `ctx.bpm.evaluate(inspectScopeInvariants)` zonder `toString()`/`new Function`.

#### `OPS-07` \[HIGH\] — Gitleaks-blinde vlekken & gecommitte runtime `settings.json`

- **Locaties:** `.gitleaks.toml:8-13`, `settings.json:1-142`, `.gitignore:22,82-87`  
- **Oorzaak:** `.gitleaks.toml` sluit `^tests/` en `^\.planning/` volledig uit; `settings.json` in repo-root is een lokaal test-artefact (`"/.var/app/..."`); `.gitignore` mist `/settings.json`, `.env.*`, `*.pem` en `*.key`.  
- **Fix:** `git rm settings.json`, voeg de secret-/runtime-patronen toe aan `.gitignore`, en vervang de brede Gitleaks-mappen door smalle fixture-allowlists.

#### `OPS-08` \[HIGH\] — Blinde vlekken in `eslint-plugin-deckify.mjs` & `run_mutation_gates.py`

- **Locaties:** `scripts/eslint-plugin-deckify.mjs:14-16,40-51,69,86-108,125-128`, `scripts/run_mutation_gates.py:83-111,123,152`  
- **Oorzaak:** `valid-i18n-key` mist member-calls zoals `navRt.t(...)` (5× in `DeckifyExpandedModal.tsx`); `no-flow-children-row` mist `flow-children={"row"}`; `run_mutation_gates.py` telt `timeout` als `killed`, gebruikt losse regex op `mutmut` v3 output en breekt op Windows PATH.  
- **Fix:** Match zowel `Identifier` als `MemberExpression(.t)` en `JSXExpressionContainer` in ESLint; gebruik `sys.executable -m mutmut` \+ `shutil.which("pnpm")` en verankerde status-parsing in `run_mutation_gates.py`.

#### `OPS-09` \[HIGH\] — Kritieke documentatie-drift & interne werkbestanden in publieke repo-root

- **Locaties:** `docs/branch-protection.md:20-29`, `SECURITY.md:7,48`, `deckify_tech_debt_audit_gsd.md`, `GEMINI.md`  
- **Oorzaak:** `docs/branch-protection.md` noemt `Python Unit Tests` (niet-bestaande check \-\> blokkeert PRs) en mist `Micro-Benchmarks`; `SECURITY.md` noemt `v0.2-beta` en suggereert dat alleen de chord-listener als `_root` draait (terwijl het hele `main.py`\-proces UID 0 is); `deckify_tech_debt_audit_gsd.md` en `GEMINI.md` zijn sterk verouderde interne AI/GSD-werkbestanden in de publieke root.  
- **Fix:** Update `docs/branch-protection.md` en `SECURITY.md` naar de werkelijkheid, en verwijder `deckify_tech_debt_audit_gsd.md` (en `GEMINI.md` of regenereer/verplaats naar `.gitignore`).

### Medium & Low Bevindingen (Compact)

- **`OPS-10` \[MEDIUM\]**: Beperk `ci.yml` top-level permissions tot `contents: read`; pin alle pip/cargo CI-tools; maak Codacy blocking of documenteer required Code Scanning; voeg `scripts/` toe aan Bandit, standaard rulesets aan Semgrep en `shellcheck` aan CI; verlaag `--max-warnings=122` richting `0` (ook in `release.yml`); verwijder `.coveragerc` zodat `pyproject.toml`'s `fail_under=95` geldt; minimaliseer/documenteer `_root`.  
- **`OPS-11` \[MEDIUM\]**: Versterk URL-prefix & geankerde `sha256sum`\-check \+ `set -u`/signal-traps in `install.sh`; fix `..`\-check en `librespot`\-stop in `uninstall.sh`; fix `pipefail`\-crash op `.vscode/settings.json` & hardcoded `deck:deck` in `deploy.sh`; verwijder hardcoded LAN-IP `192.168.178.208` uit `steam-cdp-test.ps1`; voeg `--` \+ parametervalidatie toe in alle SSH/SCP-scripts; zet `umask 077` & ruim `settings.backup.json` op; fix FD-meting (`sudo -n ls`) \+ PID-wissel/OOM-detectie in `steam-soak-test.sh`/`soak_test.py`.  
- **`OPS-12` \[MEDIUM\]**: Fix `check-docs-sync.mjs` (geen root-fallback voor `site/index.html`, codeblok-stripping, `SECURITY.md`/`docs/`/`branch-protection.md` meenemen); fix `check_test_parity.py` (`tests/*.test.tsx` meenemen, `skip`/`todo`/comments strippen, baseline updaten); laat `bench_suite.py` echte proxy meten en falen bij missende build/baseline; fix `check-bundle-budget.mjs` (alle chunks \+ `>= 1024 B`), `dev-watch.mjs` (dropped syncs) en `build-cdp-bundle.mjs` (`fileURLToPath` \+ multi-line imports).  
- **`OPS-13` \[MEDIUM\]**: Voeg strikte CSP \+ losse `site/app.js` zonder `onclick`/`innerHTML` toe aan `site/index.html` en vervang de dode "Web Dashboard"-claim; vervang `unittest` door `pytest` in README's & `CONTRIBUTING.md`; align Node 20/22; verwijder fantoomreferenties naar `spotifyd`; filter merge-conflicts & interne planningcommits uit `CHANGELOG.md` via `cliff.toml` en voeg `0.8.0-beta.6` toe; herstel dode paden in `docs/adr/0001..0005*.md` en `docs/COMPATIBILITY.md`.  
- **`OPS-14` \[LOW\]**: Top-level `permissions: {}`, Node 22 en `find ... __pycache__` in `release.yml`; `contents: read` in `deploy-pages.yml`; verwijder `@rollup/rollup-linux-x64-musl` uit `devDependencies` en `scripts/__pycache__/`; schakel `tsconfig.json` naar `moduleResolution: "bundler"`; escape Markdown-pipes & normaliseer LF in `generate_licenses.py`; harmoniseer `.ps1`/`.sh` exitcodes; configureerbare CDP-URL & `finally`\-cleanup in `_bootstrap.mjs`; `rel="noopener noreferrer"` & `try/catch` op `localStorage`/`clipboard` in `site/index.html`.

## Quick Wins vs. Structurele Refactoring

| Categorie | Concrete Items (met Audit-IDs) | Geschatte Inspanning | Directe Winst |
| :---- | :---- | :---- | :---- |
| **Quick Wins (\< 1 dag)** | Fix 4 destructieve/crashende RPC-contracten (`FE-CORE-01..04`, `FE-FEAT-07..08`: `setSleepTimer`, `restoreProfileBackup`, `reorderPlaylistTracks`, `reorderQueueTrack`); fix `useTranslation()` `useCallback` (`SH-02`) & inline `onSwitched` (`APP-04`); fix `closeModal()` unmount-loop (`APP-01`) & `loadLikedTracks` loop (`APP-02`); fix `status?.volume || 50` (`FE-FEAT-05`) & `PlaylistCleanerModal` `position ?? 0` (`FE-FEAT-01`); fix `release.yml` `git checkout` (`OPS-01`) & `stryker.config.json` (`OPS-02`); `git rm settings.json` (`OPS-07`); verwijder `codegen.write_all()` uit `test_codegen_contracts.py` (`TEST-01`) | 0,5 – 1 dag | Schakelt onbedoelde Steam Deck shutdown, destructieve backup-overwrite, oneindige RPC-loops en kapotte releases direct uit |
| **Quick Wins (1–2 dagen)** | Voeg 23 ontbrekende `SettingsV2`\-keys toe aan `DEFAULT_SETTINGS` (`CONT-02`, `FE-FEAT-09`); fix `findLocalDeckDevice` (`APP-16`), `CSS.escape` in `QueueTab` (`FE-FEAT-02`), `safeArtworkCssUrl` (`APP-03`), `http://127.0.0.1` prefix-bypass (`FE-CORE-17`, `APP-25`, `SH-03`), `canvasUrl` & `join_url` allowlists (`APP-22`, `FE-FEAT-16`, `SH-04`); fix Pocket Mode gamepad-unlock & `anyHudVisible` (`APP-07..09`); fix `plain controllerRef` (`FE-FEAT-03`, `FE-FEAT-10`) & `parseKlyric` YRC (`FE-FEAT-04`); fix `useTriggerNavigation` multi-gamepad (`SH-01`) & `accentTheme` hue-bug (`SH-13`) | 1 – 2 dagen | Dicht alle kritieke frontend-/security-/UX-lekken en herstelt broken settings, Pocket Mode en karaoke |
| **Structurele Refactoring (1–2 weken)** | Single Source of Truth codegen (`CONT-01..09`): genereer `DEFAULT_SETTINGS`, `RPC_SPECS`, JSON Schema's (met transitieve `$ref`s), Valibot-validators (incl. `FieldMeta`/`int`/`finite`), `settingsMeta.ts` (incl. `default_factory`) en TypeScript-types uit één bron \+ echte `schemas.test.ts` (`TEST-02..03`) | 3 – 5 dagen | Elimineert contract-drift tussen Python en TypeScript permanent bij de bron |
| **Structurele Refactoring (2–4 weken)** | Backend-hardening (`CORE-*`, `RPC-*`, `INT-*`, `DOM-*`, `FEAT-*`): privilege-scheiding (`_root` minimaliseren), default-deny setting-validatie (`CONT-05`), SSRF/path-traversal/symlink-hardening op alle integraties (OAuth, CDP, Voice, Local Music, HA/MQTT, WoL, Backups), en atomic SQLite/async lock-discipline | 1 – 2 weken | Maakt de SteamOS `_root`\-backend weerbaar tegen kwaadaardige metadata, netwerkinput en crashes |
| **Structurele Refactoring (2–4 weken)** | Frontend-ontvlechting (`APP-14`, `APP-18`, `FE-FEAT-20`): splits de 4 god-files (`DeckifyExpandedModal.tsx` 3472r, `settingsCards.tsx` 2637r, `QuickAccessMenu.tsx` 2176r, `SearchTab.tsx` 1798r) op in domein-modules, isoleer `usePlaybackClock`/`useSpectrumBands`/`voiceLevel` in leaf-componenten, en migreer de 47 handmatige React-mocks naar `happy-dom` \+ RTL (`TEST-10`) | 2 – 3 weken | Stopt 4–60 Hz full-tree re-render stormen (4K TV / batterijduur) en vervangt breekbare tests door echte gedragstests |

## 5-Fase Actieplan (Roadmap)

### Fase 1: Stop de Bloeding — Kritieke Data-Loss, Shutdown & Release-Fixes (Dag 1–2)

1. **RPC-contractbreuken herstellen:** Fix parametervolgorde en arity van `setSleepTimer` (`FE-CORE-03`, `FE-FEAT-08`), `restoreProfileBackup` (`FE-CORE-04`, `FE-FEAT-07`), `reorderPlaylistTracks` (`FE-CORE-01`), `reorderQueueTrack` (`FE-CORE-02`) en `startRadio` (`FE-CORE-10`).  
2. **Release- & CI-integriteit herstellen:** Verplaats changelog-commit in `.github/workflows/release.yml` naar een `git worktree` (`OPS-01`), fix `stryker.config.json` naar `src/shared/utils/playback.ts` (`OPS-02`), verwijder `codegen.write_all()` uit `test_codegen_contracts.py` (`TEST-01`), en verwijder `settings.json` uit git (`OPS-07`).  
3. **Directe crashes & oneindige loops stoppen:** Memoize `t`/`plural` in `useTranslation()` (`SH-02`), geef stabiele `refreshStatus` door aan `QamProfileSwitcher` (`APP-04`), verwijder unmount `closeModal()` (`APP-01`), fix `loadLikedTracks` dependency-loop (`APP-02`), fix `createStoreHook` snapshot-caching (`FE-CORE-06`), en fix `PlaylistCleanerModal` `position ?? 0` \+ deduplicatie (`FE-FEAT-01`).  
4. **SteamOS Lockout-traps oplossen:** Voeg gamepad-unlock \+ `anyHudVisible` \+ bounded delta's toe aan `PocketModeOverlay` (`APP-07..09`) en focus-trap/`onCancelButton` aan `OnboardingWizardModal` (`FE-FEAT-06`).

### Fase 2: Security & `_root`\-Hardening (Week 1\)

1. **Backend security (Maps 1–5):** Sluit alle SSRF-, command-injection-, path-traversal-, symlink- en OAuth/CDP/MQTT/WoL-lekken in `py_modules/` (`CORE-*`, `RPC-*`, `INT-*`, `DOM-*`, `FEAT-*`) en vervang de fallthrough in `settings_rpc.py` door default-deny validatie (`CONT-05`, `CONT-08`).  
2. **Frontend URL/CSS/DOM-security (Maps 7–10):** Vervang alle `startsWith("http://127.0.0.1")` en `startsWith("data:")` checks door strikte `new URL()` \+ raster-MIME allowlists (`FE-CORE-17`, `APP-25`, `SH-03`, `SH-05`), voeg `scdn.co`/`spotifycdn.com` allowlists toe voor Canvas-video's (`APP-22`, `FE-FEAT-16`) en `spotify.link`/`*.spotify.com` voor Jam QR (`SH-04`), fix `backgroundImage: url(${artwork})` (`APP-03`), en escape `data-row-key` met `CSS.escape()` (`FE-FEAT-02`).  
3. **Scripts & Pipelines (Map 12):** Fix command/argument injection in `deploy.sh` en `steam-cdp-test.ps1` (`OPS-04`), fix `sudo tar` & `$HOME`\-check in `install.sh` (`OPS-05`), verwijder `eval()`/`new Function()` uit canary-tests (`OPS-06`), pin `librespot` \+ alle GitHub Actions op SHA (`OPS-03`), en versmal `.gitleaks.toml` (`OPS-07`).

### Fase 3: Contract- & Codegen-Unificatie (Week 2\)

1. **Single Source of Truth (`scripts/codegen.py`):** Genereer `DEFAULT_SETTINGS` direct uit `SettingsV2` (dicht alle 23 ontbrekende keys uit `CONT-02` & `FE-FEAT-09`), evalueer `default_factory()` voor `settingsMeta.ts` (`CONT-04`), los alle 5 cross-file `$ref`s in `rpc.schema.json` op (`CONT-01`), projecteer `FieldMeta` \+ `v.integer()`/`v.finite()` (`CONT-06`), en synchroniseer alle 6 `v.strictObject`\-responses (`CONT-03`) en `RPC_SPECS`\-arities (`CONT-07`).  
2. **Harde Contract-Gates (`tests/contract/` & `src/contracts/schemas.test.ts`):** Voeg `SettingsV2 == DEFAULT_SETTINGS` pariteit, JSON `$ref`\-resolutie, `inspect.signature`\-arity/param-checks en een echte Vitest `schemas.test.ts` toe (`TEST-02..03`), en sluit de 74 ongeteste `rpcClient`\-wrappers aan (`TEST-08`).  
3. **i18n Single Source of Truth:** Genereer `py_modules/assets/locales/*.json` uit `src/i18n/locales/*.ts` (of verwijder de 8 dode `.ts`\-bestanden), migreer `useTranslation()` naar `useSyncExternalStore` \+ `try/catch` op `SteamClient` (`SH-14`), en fix `eslint-plugin-deckify.mjs` voor `*.t(...)` en `flow-children={"row"}` (`OPS-08`).

### Fase 4: Performance, Batterijduur & SteamOS Gamepad UX (Week 3–4)

1. **Render- en IPC-stormen elimineren:** Isoleer `usePlaybackClock()` (`APP-14`, `APP-18`), `useSpectrumBands()` (`APP-06`), en `voiceLevel` (`FE-FEAT-13`) in leaf-componenten; vervang de 500ms `SetComposition(1)`\-loop door event-driven updates en voeg in-flight/eco-guards toe op alle pollers (`APP-10`, `APP-17`, `SH-10`); pauzeer Canvas `<video>` & `backdropFilter` bij onzichtbare overlay/pauze/eco (`APP-23`); stop de 60fps `useTriggerNavigation` rAF-loop wanneer inactief (`SH-12`).  
2. **Audio, Lyrics & Gamepad UX polijsten:** Fix `parseKlyric` YRC \+ multi-timestamp LRC (`FE-FEAT-04`, `FE-FEAT-15`), `LatencyCalibrationModal` dubbele kliktoon & `<SliderField>` (`FE-FEAT-21`), `chime.ts` closed context/resume burst (`SH-13`), `useTriggerNavigation` multi-gamepad & `vgp_onbuttonup` (`SH-01`), `chords.ts` `SELECT`/`START` & stuck-button watchdog (`FE-CORE-11`), en vervang alle geneste `<InteractiveRow>`s en ruwe `<input>`\-velden door horizontale `<Focusable>`\-rijen en `@decky/ui` `<TextField>` (`FE-FEAT-15`, `FE-FEAT-23..24`, `SH-07`).  
3. **God-Components opsplitsen:** Splits `DeckifyExpandedModal.tsx`, `settingsCards.tsx`, `QuickAccessMenu.tsx`, `SearchTab.tsx` en `LocalMusicTab.tsx` (+ `<VirtualList>` in `LocalMusicTab`, `FE-FEAT-12`) op in gefocuste, `React.memo`\-gememoïseerde modules met file-size ratchets in `test_architecture_layout.py` (`TEST-09`).

### Fase 5: Testsuite-Herbouw, CI-Gates & Documentatie-Sync (Week 5–6)

1. **Testtheater opruimen:** Verwijder de 36 tautologische tests uit `test_e2e_requirements.py` (`TEST-04`), laat VCR-tests door Deckify's eigen Spotify/LRCLIB-clients lopen (`TEST-05`), fix de 3 vals-positieve frontend-tests (`TEST-06`), vervang de 52 echte `sleep`\-calls door `asyncio.Event`/`_FakeClock` (`TEST-10`), en ruim dubbele/verweesde testbestanden \+ `tests/unit/featureKillSwitches.test.tsx` op (`TEST-11..12`).  
2. **Echte Coverage & Compliance Gates:** Verwijder `.coveragerc` (`OPS-10`), zet Python CI-coverage op `--cov=py_modules --cov=main` en Vitest op `src/**/*.{ts,tsx}` (`TEST-08`), voeg unit-tests toe voor de 19 ongeteste Python-modules (`migrations/v1..v4`, `db.py`, `lifecycle_orchestrator.py`, `jam.py`, `rpc/*_mixin.py`), breid `check_decky_compliance.py` uit met AST `shell=True`/`flags`\-checks (`TEST-09`), en voeg `shellcheck` \+ `--max-warnings=0` toe aan CI (`OPS-10`).  
3. **Documentatie & Site synchroniseren:** Werk `docs/branch-protection.md`, `SECURITY.md`, `CHANGELOG.md` (via aangescherpte `cliff.toml`), `README*.md`, `CONTRIBUTING.md`, `SUPPORT.md`, `docs/COMPATIBILITY.md` en `docs/adr/0001..0005*.md` bij (`OPS-09`, `OPS-13`), voeg CSP \+ losse JS toe aan `site/index.html`, verwijder `deckify_tech_debt_audit_gsd.md` & verouderde `GEMINI.md`, en laat `scripts/check-docs-sync.mjs` voortaan ook `SECURITY.md`, ADRs en CI-checknamen bewaken.