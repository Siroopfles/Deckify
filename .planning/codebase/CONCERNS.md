---
last_mapped_commit: 76dfeadcd678503a8be4a399ce9875758687d9df
last_mapped_at: 2026-12-29
---
# Codebase Concerns

**Analysis Date:** 2026-12-29

## Tech Debt

**`py_modules/domains/audio/lifecycle.py` overschrijdt bestandsgroottebudget (CI-gate faalt):**
- Issue: `py scripts/check_file_size.py` faalt met exitcode `1` omdat `py_modules/domains/audio/lifecycle.py` (`py:domains`) **804 regels** telt tegen een hard budget van **800**.
- Files: `py_modules/domains/audio/lifecycle.py`, `scripts/check_file_size.py`
- Impact: Blokkeert de `check_file_size.py`-gate in `.github/workflows/ci.yml:277`.
- Fix approach: Splits de monitoring-/herstartlus of PID-/socket-verificatiehelpers uit `py_modules/domains/audio/lifecycle.py` (bijv. lijnen 735-804 naar een eigen submodule onder `py_modules/domains/audio/`) zodat het bestand ruim onder de 750 regels blijft.

**`scripts/check_test_parity.py` verwijst naar gearchiveerde baseline:**
- Issue: `DEFAULT_BASELINE` in `scripts/check_test_parity.py:12-15` verwijst naar `.planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-PARITY-BASELINE.json`, dat na archivering is verplaatst naar `.planning/milestones/v0.9.0-beta.2-phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-PARITY-BASELINE.json`. Standaarduitvoering faalt met `exit 1`.
- Files: `scripts/check_test_parity.py:12-15`, `.github/workflows/ci.yml:109`
- Impact: De parity-gate in CI (`.github/workflows/ci.yml:109`) breekt zonder expliciet `--baseline`-pad.
- Fix approach: Werk `DEFAULT_BASELINE` bij naar het gearchiveerde pad onder `.planning/milestones/v0.9.0-beta.2-phases/...` of verplaats de baseline naar een stabiel pad buiten `.planning/phases/`.

**Stryker mutation target wijst naar 2-regelige barrel:**
- Issue: `stryker.config.json:7` configureert `"src/core/rpcClient.ts"` als mutatiedoel, maar `src/core/rpcClient.ts` bestaat uitsluitend uit `export * from "./rpc/index";` (2 regels).
- Files: `stryker.config.json:5-9`, `src/core/rpcClient.ts:1-2`
- Impact: De daadwerkelijke RPC-clientvalidatie en foutafhandeling in `src/core/rpc/*.ts` wordt niet gemuteerd door de nachtelijke mutation gate (`.github/workflows/ci.yml:338`).
- Fix approach: Vervang `"src/core/rpcClient.ts"` in `stryker.config.json` door concrete implementatiebestanden (zoals `src/core/rpc/base.ts` en `src/core/rpc/validators.ts`).

**Versiedrift tussen manifesten en voltooide milestone:**
- Issue: `package.json:3` (`"0.8.0-beta.6"`), `pyproject.toml:3` (`"0.8.0b6"`) en de controle-output van `scripts/check-docs-sync.mjs` staan nog op `0.8.0-beta.6` na afronding van milestone `v0.9.0-beta.2`.
- Files: `package.json:3`, `pyproject.toml:3`, `scripts/check-docs-sync.mjs`
- Impact: Releases, changelogs, documentatie en bugreports rapporteren een verouderde pre-releaseversie.
- Fix approach: Synchroniseer het versienummer in `package.json`, `pyproject.toml` en de door `check-docs-sync.mjs` gecontroleerde documenten bij de release-bump.

**Python import-layering allowlist & circulaire afhankelijkheden:**
- Issue: `scripts/check_import_layering.py:34-129` staat **15 opwaartse laagschendingen** (`core` importeert `domains`/`features`/`integrations`) en **7 circulaire module-SCC's** toe als legacy baseline.
- Files: `scripts/check_import_layering.py`, `py_modules/core/lifecycle_orchestrator.py`, `py_modules/core/privacy.py`, `py_modules/core/profiles.py`, `py_modules/core/resilience.py`, `py_modules/core/settings_rpc.py`, `py_modules/core/settings_rpc_groups.py`, `py_modules/core/subsystems.py`, `py_modules/core/storage*.py`, `py_modules/domains/audio/engine.py`, `py_modules/integrations/cdp/*.py`, `py_modules/integrations/spotify/client.py`, `py_modules/integrations/spotify/lyrics_client.py`, `py_modules/domains/library/discovery*.py`, `py_modules/domains/library/playlists*.py`, `py_modules/domains/playback/*.py`, `py_modules/features/dock.py`, `py_modules/features/eco.py`, `py_modules/integrations/mpris/service.py`, `py_modules/integrations/mpris/worker_manager.py`
- Impact: Moeilijker geïsoleerd testen, verhoogd risico op import-volgorde-bugs en verplichte lazy imports of proxy-modules.
- Fix approach: Verplaats orchestratielogica uit `py_modules/core/` omhoog naar `py_modules/rpc/` of `main.py` en breek cycli met smalle `Protocol`-interfaces zodat de allowlists stap voor stap worden afgebouwd.

**Opwaartse TypeScript-import in `src/core/pluginRuntime.tsx`:**
- Issue: `src/core/pluginRuntime.tsx:5` onderdrukt `no-restricted-imports` om `../app/modal/DeckifyExpandedModal` vanuit `core` te importeren. Daarnaast bevatten 7 testbestanden `eslint-disable-next-line no-restricted-imports`.
- Files: `src/core/pluginRuntime.tsx:5-6`, `src/core/pluginRuntime.test.tsx:257,259`, `src/core/coreSettingsR16Gap50.test.tsx:130,132`, `src/core/coreSharedSniperR19.test.tsx:117`, `src/features/featureKillSwitches.test.tsx:50,52`, `src/features/settings/settingsSniperR18.test.tsx:135`
- Impact: Doorbreekt de architectuurrichting `app -> features -> core/contracts/shared/i18n` uit `eslint.config.js:65-140`.
- Fix approach: Registreer de modal-opener via dependency injection vanuit `src/app/` of `src/index.tsx` zodat `src/core/` niet meer van `src/app/` afhangt.

**Hoog aantal brede exception-handlers en stille catches:**
- Issue: In de Python-backend staan **442** brede `except Exception` / bare `except:` blokken verspreid over **84** bestanden (hoogste: `py_modules/rpc/ecosystem_mixin.py` 20, `py_modules/domains/playback/controls.py` 20, `py_modules/core/settings_rpc.py` 16, `py_modules/domains/playback/polling.py` 15, `py_modules/core/lifecycle_orchestrator.py` 15) en **40** stille `except ...: pass` blokken. In productie-TypeScript staan **85** lege/stille `.catch(...)` of `catch {}` handlers in **29** bestanden (hoogste: `src/features/onboarding/OnboardingWizardModal.tsx` 13, `src/core/pluginRuntime.tsx` 8, `src/index.tsx` 5, `src/features/settings/ChordBindingsCard.tsx` 5, `src/app/overlay/DeckifyOverlayWrapper.tsx` 5).
- Files: Bovenstaande modules in `py_modules/` en `src/`
- Impact: Programmeringsfouten (`TypeError`, `KeyError`, `AttributeError`) en mislukte RPC-aanroepen kunnen onopgemerkt worden weggevangen als `None`, lege fallback of stil falen.
- Fix approach: Beperk `except`-clausules tot specifieke fouttypes (`OSError`, `urllib.error.URLError`, `sqlite3.Error`, `json.JSONDecodeError`, `TimeoutError`) en log of meld gebruikersactie-fouten via `decky.logger` / `toaster.toast`.

**Ongevolgd lokaal coverage-artefact & gecommitte CDP-bundel:**
- Issue: `coverage.json` (2.06 MB) staat als untracked bestand in de reporoot omdat `.gitignore` wel `coverage`, `.coverage` en `htmlcov/` negeert maar niet `coverage.json`. Daarnaast wordt de gegenereerde `scripts/steam-cdp-verify.mjs` (**4.328 regels**, 180 KB) in git bijgehouden via `lint-staged` (`package.json:71-74`).
- Files: `coverage.json`, `.gitignore:18-21`, `scripts/steam-cdp-verify.mjs`, `package.json:71-74`
- Impact: Vervuilde working tree / risico op per ongeluk committen van 2 MB `coverage.json`; grote diff-ruis bij wijzigingen in `scripts/cdp-tests/*.mjs`.
- Fix approach: Voeg `coverage.json` toe aan `.gitignore` en overweeg `scripts/steam-cdp-verify.mjs` alleen te genereren tijdens CI/build/deploy.

**Groot aantal productiebestanden vlak onder het 800-regels budget + legacy allowlist:**
- Issue: Naast `lifecycle.py` (804) zitten **14** handgeschreven productiebestanden tussen 755 en 798 regels. Bovendien bevat `scripts/check_file_size.py:42-67` nog 14 allowlist-entries (10 grote `py:test`-bestanden tot 2.024 regels, 2 gegenereerde contractbestanden en 2 `ts:test`-bestanden).
- Files: `py_modules/integrations/spotify/oauth_server.py` (798), `src/app/overlay/DeckifyOverlay.tsx` (791), `src/features/settings/settingsAudioCards.tsx` (785), `py_modules/domains/playback/local_player.py` (781), `py_modules/features/soundtrack.py` (776), `py_modules/integrations/spotify/lyrics_client.py` (774), `py_modules/domains/library/discovery_releases.py` (772), `src/features/settings/ChordBindingsCard.tsx` (765), `src/features/library/SearchTab.tsx` (765), `src/features/library/PlaylistsTab.tsx` (763), `py_modules/core/settings_rpc_groups.py` (760), `py_modules/core/settings_rpc.py` (758), `py_modules/domains/playback/controls.py` (757), `src/app/modal/modalOverlays.tsx` (755)
- Impact: Elke kleine bugfix kan direct de `check_file_size.py`-gate breken.
- Fix approach: Splits deze modules proactief wanneer een feature of bugfix ze aanraakt, beginnend bij `oauth_server.py` (slechts 2 regels speling) en `DeckifyOverlay.tsx` (9 regels speling).

## Known Bugs

**OAuth QR "Add Account"-flow gooit `landing_url` weg (`APP-05`):**
- Symptoms: Wanneer een gebruiker via de Quick Access Menu-dropdown (`__add_account__`), de QAM-knop (`qam-add-account-btn`) of de onboardingwizard op "Add Account" / inloggen klikt, wordt er geen QR-code-modal getoond en verschijnt er bij een RPC-fout geen foutmelding.
- Files: `src/app/qam/QuickAccessMenu.tsx:357-359`, `src/app/qam/QuickAccessMenu.tsx:424`, `src/app/modal/modalTabRenderer.tsx:360-372`, `src/features/onboarding/OnboardingWizardModal.tsx:435`
- Trigger: Klik op "Add Account" in QAM (`profiles.length === 1` of dropdown-optie `"__add_account__"`) of klik op login in `OnboardingWizardModal` geopend vanuit `modalTabRenderer.tsx`.
- Workaround: Start de QR-flow via `AccountsCard` in Instellingen of `QamPinnedQueueSection`, waar `landing_url` wel wordt verwerkt.
- Fix approach: Vang het resultaat `{ ok, landing_url, error }` af in `QuickAccessMenu.tsx` (en voeg foutafhandeling/toast toe op beide plekken), en geef een `onStartLogin`-callback mee aan `<OnboardingWizardModal>` in `src/app/modal/modalTabRenderer.tsx:360-372`.

**UTF-8 mojibake (dubbel gecodeerde tekst) in 6 van de 8 taalbestanden:**
- Symptoms: In Duitse, Spaanse, Franse, Japanse, Braziliaans-Portugese en Chinees-vereenvoudigde vertalingen tussen circa regel 116 en 194 verschijnen verminkte tekens zoals `Suche lÃ¶schen`, `Motor de reproducciÃ³n`, `GÃ©nÃ©ral`, `æ“\x8dä½œ & ã‚³ãƒ¼ãƒ‰`, `Mecanismo de reproduÃ§Ã£o` en `æ\xad£åœ¨åŠ\xa0è½½å\xad˜å‚¨ä¿¡æ\x81¯...`.
- Files:
  - `src/i18n/locales/de.ts` (12 regels, bereik 123–192; bijv. `L123: 'searchClear: "Suche lÃ¶schen"'`)
  - `src/i18n/locales/es.ts` (31 regels, bereik 117–188; bijv. `L117: 'playbackEngine: "Motor de reproducciÃ³n"'`)
  - `src/i18n/locales/fr.ts` (32 regels, bereik 116–194; bijv. `L116: 'general: "GÃ©nÃ©ral"'`)
  - `src/i18n/locales/ja.ts` (18 regels, bereik 120–192; bijv. `L120: 'controlsChords: "æ“\x8dä½œ & ã‚³ãƒ¼ãƒ‰"'`)
  - `src/i18n/locales/pt-BR.ts` (29 regels, bereik 117–192; bijv. `L117: 'playbackEngine: "Mecanismo de reproduÃ§Ã£o"'`)
  - `src/i18n/locales/zh-CN.ts` (23 regels, bereik 130–192; bijv. `L130: 'loading: "æ\xad£åœ¨åŠ\xa0è½½å\xad˜å‚¨ä¿¡æ\x81¯..."'`)
  *(145 getroffen regels totaal; `src/i18n/locales/en.ts` en `src/i18n/locales/nl.ts` zijn schoon.)*
- Trigger: Activeer een van de zes getroffen talen en open Instellingen, Cachebeheer, Decky-status, Onboardingwizard, Steam-menu-positiepicker of mapbeheer.
- Workaround: Gebruik `en` of `nl` als interfacetaal.
- Fix approach: Herstel de UTF-8-decodering van deze 145 regels en voeg een CI-/unit-testcheck toe die dubbele UTF-8/CP1252-mojibake in `src/i18n/locales/*.ts` blokkeert.

## Security Considerations

**Root-rechten via `_root` plugin-vlag in Decky Loader:**
- Risk: `plugin.json:4` zet `"flags": ["_root"]`, waardoor `main.py` en alle Python-modules als `root` draaien op SteamOS. Elke command-injection, symlink-race of ongevalideerde pad-invoer heeft root-impact.
- Files: `plugin.json:4`, `py_modules/core/process.py`, `py_modules/domains/audio/lifecycle.py`, `py_modules/core/privacy.py`
- Current mitigation: Subprocessen gebruiken `shell=False` en droppen rechten naar UID 1000 via `_build_deck_command`, `LD_LIBRARY_PATH` wordt gestript, Bandit en Semgrep draaien in CI (`.github/workflows/ci.yml:188-222`), en er is padvalidatie (`resolve_allowed_user_dir`).
- Recommendations: Rond de openstaande 31-items hardware-UAT van Phase 47 (`47-VERIFICATION.md`, `status: human_needed`) af op echte SteamOS-hardware en verifieer periodiek dat geen enkele nieuwe `subprocess`-aanroep buiten `_build_deck_command` om als `root` draait.

**LAN-binding (`0.0.0.0`) tijdens mobiele QR OAuth-sessie:**
- Risk: Tijdens `mode="qr"` luistert de ingebouwde HTTPS-server op `0.0.0.0` (alle netwerkinterfaces), waardoor andere apparaten op hetzelfde LAN/Wi-Fi de OAuth-landingspagina kunnen bereiken zolang de sessie openstaat.
- Files: `py_modules/integrations/spotify/oauth_server.py:91-112`
- Current mitigation: `127.0.0.1` is de standaard voor `mode="local"`; QR-modus is begrensd met een eenmalige sessie-nonce (`secrets.token_urlsafe(24)`), auto-shutdown timer (`oauth_auto_shutdown`) en `pending_client_id` blijft alleen in geheugen tot bevestiging op de Deck.
- Recommendations: Zorg dat firewall-/timeout-gedrag en nonce-afwijzing in de Phase 47 hardware-UAT op een gedeeld netwerk worden geverifieerd.

**Dynamische `PRAGMA`-strings in SQLite-laag:**
- Risk: `PRAGMA table_info(...)` en `PRAGMA ...` gebruiken f-strings, die gevoelig worden voor SQL-injection als de voorafgaande validatie ooit wordt omzeild.
- Files: `py_modules/core/db.py:21-25`, `py_modules/core/db.py:153`, `py_modules/core/migrations/v3.py:14`
- Current mitigation: `_SQLITE_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")` en `ALLOWED_PRAGMAS`-allowlist beschermen de aanroepen.
- Recommendations: Houd deze allowlist-/regex-checks centraal in `py_modules/core/db.py` en vermijd het dupliceren van `_safe_table_info` in `py_modules/core/migrations/v3.py`.

**Hardcoded `/tmp/.X11-unix/X*`-glob & X11-socketdetectie:**
- Risk: Globben in `/tmp` is standaard gevoelig voor symlink-/race-patronen (`# nosec B108`).
- Files: `py_modules/domains/audio/lifecycle.py:310,334`
- Current mitigation: Alleen gebruikt om nieuw aangemaakte X11-displays te detecteren (`set(glob(...))`); opent of schrijft geen bestanden via deze paden.
- Recommendations: Houd de inspectie read-only en voorkom het openen of aanmaken van bestanden op basis van `/tmp`-globresultaten.

## Performance Bottlenecks

**Frontend-bundel zit bijna tegen het budgetplafond:**
- Problem: `dist/index.js` is **1.772.608 bytes (1,690 MB)** tegen de limiet van **1.835.008 bytes (1,75 MB)** — nog slechts **62.400 bytes (60,9 KB / 3,4%)** speling.
- Files: `scripts/check-bundle-budget.mjs:8`, `dist/index.js`
- Cause: Alle tabs, instellingenkaarten, modals, 8 volledige i18n-taalpakketten en `valibot`-schema's worden in één ESM-bundel gebouwd.
- Improvement path: Laad minder gebruikte tabs, modals en niet-actieve locale-bestanden dynamisch (lazy chunks) of controleer op duplicatie in de bundle in plaats van het budget opnieuw te verhogen.

**Seriële Vitest-uitvoering (`maxWorkers: 1`):**
- Problem: Tests draaien strikt sequentieel in één workerproces.
- Files: `vitest.config.ts:14-15`
- Cause: Bewuste mitigatie tegen CPU-/RAM-pieken en desktop-freezes op Windows-hosts.
- Improvement path: Houd `maxWorkers: 1` voor lokale Windows-runs, maar overweeg hogere parallelliteit via een CI-env-variabele op Linux-runners voor snellere PR-feedback.

## Fragile Areas

**SteamOS / Decky Loader update-koppeling en CEF CSP-grenzen:**
- Files: `package.json:37,62`, `plugin.json`, `py_modules/domains/audio/lifecycle.py`, `src/shared/components/DeckifyImage.tsx`
- Why fragile: Steam-clientupdates kunnen Decky Loader of CEF CDP-poort `9229` breken (zie opgelost incident `.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`, waar Decky `v4.0.0-pre2` nodig was). Daarnaast dwingt `@decky/ui` `^5.0.4` / `@decky/api` `^1.2.0` achterwaartse compatibiliteitszorg af voor oudere Decky 3.x-installaties.
- Safe modification: Draai bij elke SteamOS-/Decky-wijziging de modulaire CDP-verificatie (`node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs`) en breek de Base64 CSP-proxy (`DeckifyImage`) of `LD_LIBRARY_PATH`-stripping niet.
- Test coverage: Phase `47.5` (`@decky/ui` 5) mist `VERIFICATION.md` en `VALIDATION.md`; live hardware-UAT op zowel Decky 4.0.0 als Decky 3.3.1 fallback staat nog open.

**Spotify Desktop Client CDP- & ongedocumenteerde lyrics-integraties:**
- Files: `py_modules/integrations/cdp/*.py`, `py_modules/integrations/spotify/lyrics_client.py:496-518`
- Why fragile: `lyrics_client.py` roept de ongedocumenteerde NetEase-API (`https://music.163.com`) aan met een hardcoded Chrome 120 `User-Agent`-header. De CDP-bridge hangt af van interne objecten (`RecentlyPlayedAPI`, `RootlistAPI`, `TokenProvider`) van de officiële Spotify Flatpak-client.
- Safe modification: Houd strikte timeouts (2,5–3,5s), begrensde responsgroottes (`MAX_LYRICS_BYTES`) en een nette fallback naar `None`/LRCLIB in stand.
- Test coverage: Offlinetests mocken deze endpoints; live upstream-wijzigingen worden pas op hardware of in canary-runs ontdekt.

**`mypy` strict-typechecking dekt niet de hele Python-backend:**
- Files: `pyproject.toml:54-76`, `.github/workflows/ci.yml:106-107`
- Why fragile: CI voert `mypy py_modules/contracts py_modules/core` uit; `py_modules/domains`, `py_modules/features`, `py_modules/integrations`, `py_modules/rpc` en `main.py` worden in CI niet door `mypy` gecontroleerd.
- Safe modification: Voeg expliciete type-annotaties toe bij refactors en breid `[[tool.mypy.overrides]]` gefaseerd uit per laag.
- Test coverage: Typefouten in domains/features/integrations/rpc kunnen CI passeren en pas runtime boven water komen.

## Scaling Limits

**Spotify Web API Development Mode quota & limieten:**
- Current capacity: Max **5** geautoriseerde gebruikers per Client ID, max **25** apps per developer-account die **één gedeelde quota pool** delen, en `GET /v1/search` beperkt tot max `limit=10` (zie `docs/SPOTIFY_RATE_LIMITS.md`).
- Limit: Bursts over het rolling 30s-venster of overschrijding van de gedeelde dagquota leiden tot `HTTP 429` met `Retry-After` die kan oplopen tot >20 uur (`QUOTA_EXCEEDED`). Verwijderde/beperkte endpoints (`/v1/recommendations`, `/v1/audio-features`, `/v1/artists/{id}/related-artists`, bulk multi-get) geven `403`/`404`.
- Scaling path: Respecteer `Retry-After` zonder vroege circuit-breaker-sluiting, houd polling beperkt tot actieve playback-state en gebruik lokale SQLite-caches of de Spotify Desktop Client CDP-bridge als fallback.

**SQLite-opslag en single-file bundeling:**
- Current capacity: Lokale cache via SQLite WAL (`deckify.db`) en `StorageService` met geclampte cache-quota (`250..1024 MB`).
- Limit: Grote lokale bibliotheken of offline caches groeien richting de quota-limiet; een te grote frontend-bundel raakt direct het 1,75 MB budget.
- Scaling path: Handhaaf LRU/TTL-evictie in `py_modules/core/storage_cache.py` en splits frontend-bundelroutes lazy op.

## Dependencies at Risk

**Major-versieverschil tussen `react` en `@types/react`:**
- Risk: `package.json:55-56` gebruikt `react: 18.3.1` en `react-dom: 18.3.1` in `devDependencies`, terwijl `@types/react: ^19.3.3` en `@types/react-dom: ^19.3.0` (`package.json:44-45`) op major versie 19 staan.
- Impact: `tsc --noEmit` en Vitest kunnen React 19-types accepteren voor code die op een React 18-runtime (of Decky Loader-hostruntime) draait, wat pas runtime tot fouten leidt.
- Migration plan: Lijn `@types/react` en `@types/react-dom` uit met de werkelijke runtime-versie die Decky Loader / SteamOS CEF levert.

**Transitive overrides in `package.json`:**
- Risk: `package.json:77-84` bevat 6 handmatige `pnpm.overrides` (`cross-spawn`, `flatted`, `glob`, `minimatch`, `picomatch` 2x) om kwetsbaarheden in transitieve dependencies te patchen.
- Impact: Kan bij dependency-upgrades ongemerkt verouderen of incompatibele subversies afdwingen.
- Migration plan: Controleer bij Dependabot-/upgrade-PR's of upstream packages de kwetsbare ranges al hebben opgelost en ruim overbodige overrides op.

**`@decky/ui` 5 / `@decky/api` 1.2 compatibiliteit:**
- Risk: De upgrade in Phase `47.5` (`package.json:37,62`) is code-compleet maar nog niet op fysieke hardware geverifieerd tegen zowel Decky 4.0.0 / SteamOS 3.9.8 als Decky 3.3.1.
- Impact: UI-regressies, focusverlies of RPC-incompatibiliteit op SteamOS-apparaten met stabiele Decky 3.x-releases.
- Migration plan: Maak `47.5-VERIFICATION.md` en `47.5-VALIDATION.md` compleet met een live testmatrix voor Decky 4.x en 3.x.

## Missing Critical Features

**OAuth QR-afhandeling in QAM en Onboarding ontbreekt:**
- Problem: `QuickAccessMenu.tsx` en `modalTabRenderer.tsx` (via `OnboardingWizardModal`) missen een herbruikbare QR-presentatie + foutafhandeling voor `rpcClient.startOAuth("qr", ...)`.
- Blocks: Volledige "Add Account"- en eerste-keer-login-ervaring buiten Instellingen.

**Hardware-UAT-sluiting voor v0.9.0-beta.1 / beta.2:**
- Problem: Phase 51 (`DEF-01`..`DEF-08`) heeft nog geen phase-directory en houdt 8 openstaande UAT-/verificatie-items vast (zie `.planning/milestones/v0.9.0-beta.2-MILESTONE-AUDIT.md`).
- Blocks: Volledige 1.0-gereedheid zonder `override_closeout`.

## Test Coverage Gaps

**Hoge dichtheid aan coverage-uitzonderingsmarkeringen:**
- What's not tested: Codepaden binnen **201** `v8 ignore start`-blokken (**402** `v8 ignore`-markeringen) verspreid over **79** productie-TS-bestanden (top: `src/features/library/PlaylistCleanerModal.tsx` 14, `src/features/settings/settingsSystemCards.tsx` 12, `src/features/playback/QueueTab.tsx` 12, `src/features/onboarding/OnboardingWizardModal.tsx` 12, `src/features/library/SearchTab.tsx` 12, `src/features/library/DiscoveryTab.tsx` 12, `src/app/overlay/DeckifyOverlayWrapper.tsx` 12) en **32** `pragma: no cover`-markeringen in **19** productie-Python-bestanden (top: `py_modules/domains/audio/lifecycle.py` 5, `py_modules/core/resilience_bookmarks.py` 4, `py_modules/features/voice/intent.py` 3, `py_modules/core/config.py` 3).
- Files: Bovenstaande modules + `vitest.config.ts:17-46` en `pyproject.toml:23-36`
- Risk: De harde 100%-coverage-gate garandeert niet dat gemarkeerde defensieve paden of error-branches werkelijk zijn getest (zoals de onafgevangen OAuth-fout in `OnboardingWizardModal.tsx:435`).
- Priority: High

**Ontbrekende & onvolledige verificatie- en Nyquist-statussen:**
- What's not tested:
  - Phase `47.5` (`@decky/ui` 5 / `@decky/api` 1.2): geen `VERIFICATION.md` en geen `VALIDATION.md`.
  - Phase `47` (security & `_root`): `47-VERIFICATION.md` staat op `human_needed` (31-item hardware-UAT open); `47-VALIDATION.md` staat nog op `draft`.
  - Phase `46`: `46-VALIDATION.md` heeft `nyquist_compliant: false`.
  - Openstaande deferred items (`DEF-01`..`DEF-08`): `42-UAT.md` (2 pending), `44-UAT.md` (2 pending), `45-UAT.md` (1 pending) en `39`/`41`/`42`/`44`/`45-VERIFICATION.md` (`human_needed`).
- Files: `.planning/milestones/v0.9.0-beta.2-MILESTONE-AUDIT.md`, `.planning/ROADMAP.md`
- Risk: Platformspecifieke regressies (SteamOS permissions, Decky 4/3-compatibiliteit, hardware-audio/focus) blijven ongedetecteerd tot eindgebruikers ze raken.
- Priority: High

**Overgeslagen Python-tests:**
- What's not tested: **21** `@pytest.mark.skip` / `skipif` / `xfail` / `unittest.skip`-decorators in `tests/` (0 in TypeScript `src/`).
- Files: `tests/`
- Risk: Platformspecifieke of voorwaardelijk overgeslagen testen kunnen stilzwijgend verouderen.
- Priority: Low

---

*Concerns audit: 2026-12-29*
