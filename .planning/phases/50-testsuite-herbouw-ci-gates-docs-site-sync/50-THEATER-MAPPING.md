# Phase 50 — Theater Mapping & Sleep Inventory

**Status:** Wave 1 baseline (D-01, TEST-04, TEST-06, TEST-07, TEST-10, TEST-12)
**Regel (D-01):** Geen theater-test wordt verwijderd zonder mapping-verwijzing naar een vervangende echte test of AST-gate. Een invariant-grep krijgt pas de status `vervangen` zodra de bijbehorende 50-13-fixture bestaat en groen is; tot dan blijft de status expliciet `verwezen-naar-50-13 (open)`.

## Samenvatting van de inventaris (gemeten tegen HEAD)

| Categorie | Aantal | Primaire eigenaar-plannen |
|-----------|--------|---------------------------|
| File-grep tests in `tests/e2e/test_e2e_requirements.py` | 36 → 0 (bestand verwijderd) | 50-04 (gedrag) / 50-13 (invariant-gates, open) / 50-09..50-11 (RTL) |
| Overige gedrag/contract-tests in `tests/e2e/test_e2e_requirements.py` | 116 → 0 (gemigreerd naar `tests/integration/test_e2e_behavior.py`) | 50-04 |
| Methods in `tests/unit/test_century_coverage.py` | 7 | 50-05 (splits naar module-groep gedragstests) |
| `tests/unit/featureKillSwitches.test.tsx` (329 r.) | 1 bestand | 50-09 (verhuis naar `src/features/featureKillSwitches.test.tsx`) |
| No-assert Python testfuncties (AST-check) | 7 | 50-05 |
| Private `._*` patches in Python tests (zonder `--` motivatie) | 872 (68 bestanden) | 50-05, 50-06, 50-07, 50-08 |
| `sys.modules` mutaties buiten `tests/conftest.py` | 18 (17 test-setup + 1 string-literal) | 50-05 |
| Cross-test imports (`from test_* import`) | 0 (reeds opgelost door `tests/conftest.py`) | 50-02 gate |
| Handmatige `vi.mock("react", ...)` in FE-tests | 56 | 50-09, 50-10, 50-11 |
| `console.log` in tests (`src/core/fuzz.test.ts:37`) | 1 | 50-04 |
| Stale/overige `skipTest` calls in Python tests | 6 (waarvan 2 stale in `test_images.py`) | 50-05 |
| `pragma: no cover` zonder `-- reden` | 5 | 50-06, 50-07, 50-08 |
| `time.sleep` / `asyncio.sleep` calls in Python tests | 89 totaal (75 non-zero real sleeps, 14 `yield(0)`) | 50-04 (6), 50-06 (37), 50-07 (13), 50-08 (33) |

---

## 1. `tests/e2e/test_e2e_requirements.py` — 36 file-grep tests (TEST-04, D-01)

| Test / Method | Regel | Gedrag dat bewezen moet worden | Vervangende test of gate | Plan | Status |
|---------------|-------|---------------------------------|--------------------------|------|--------|
| `TestTier1FeatureCoverage.test_r1_release_workflow_copies_py_modules` | L120 | Release workflow kopieert `py_modules` | AST/YAML-gate of release-structuur check in `scripts/` | 50-13 | verwezen-naar-50-13 (open) |
| `TestTier1FeatureCoverage.test_r1_release_tarball_structure_includes_py_modules` | L129 | Release tarball bevat `py_modules` | Packaging-integratietest / gate | 50-13 | verwezen-naar-50-13 (open) |
| `TestTier1FeatureCoverage.test_r1_deploy_script_syncs_py_modules` | L137 | `deploy.sh` synct `py_modules` | `bash -n` in `tests/integration/test_e2e_behavior.py` + subprocess-test `50-14` | 50-04 / 50-14 | deels-vervangen (syntax; inhoud 50-14) |
| `TestTier1FeatureCoverage.test_r1_install_script_targets_siroopfles_repo` | L146 | `install.sh` target `Siroopfles/Deckify` | `bash -n` in `tests/integration/test_e2e_behavior.py` + subprocess-test `50-14` | 50-04 / 50-14 | deels-vervangen (syntax; inhoud 50-14) |
| `TestTier1FeatureCoverage.test_r1_ci_workflow_executes_python_unittests` | L156 | `ci.yml` draait pytest | YAML-config check / compliance-gate | 50-13 | verwezen-naar-50-13 (open) |
| `TestTier1FeatureCoverage.test_r1_ci_workflow_executes_vitest` | L165 | `ci.yml` draait vitest | YAML-config check / compliance-gate | 50-13 | verwezen-naar-50-13 (open) |
| `TestTier1FeatureCoverage.test_r2_app_eliminates_75ms_gamepad_polling_interval` | L177 | Geen 75ms gamepad-polling loop | Gedragstest met fake timers op overlay/runtime | 50-09 | open |
| `TestTier1FeatureCoverage.test_r2_dashboard_subscribes_to_sse_events` | L204 | Dashboard abonneert op SSE-events | RTL-componenttest met event-dispatch | 50-09 / 50-10 | open |
| `TestTier1FeatureCoverage.test_r3_modal_sidebar_navigation_labels_english` | L231 | Sidebar-navigatielabels via i18n | i18n-locale parity + RTL-render test | 50-09 | open |
| `TestTier1FeatureCoverage.test_r3_modal_footer_controller_legend_english` | L240 | Footer controller-legend via i18n | RTL-render test | 50-09 | open |
| `TestTier1FeatureCoverage.test_r3_modal_action_menu_labels_english` | L246 | Action menu labels via i18n | RTL-render test | 50-10 | open |
| `TestTier1FeatureCoverage.test_r3_modal_toasts_and_notifications_english` | L255 | Toasts/notifications via i18n | RTL-render test / `pluginRuntime` test | 50-09 | open |
| `TestTier1FeatureCoverage.test_r3_modal_settings_labels_and_toggles_english` | L263 | Settings labels/toggles via i18n | `SettingsTab` sectie-tests (gesplitst) | 50-11 | open |
| `TestTier1FeatureCoverage.test_r6_toast_notification_renders_album_artwork` | L471 | Toast rendert album artwork | RTL-render test van toast component | 50-09 | open |
| `TestTier1FeatureCoverage.test_r9_queue_items_have_click_to_play_binding` | L650 | Queue-items triggeren play bij klik | RTL-interactietest van QueueTab | 50-10 | open |
| `TestTier1FeatureCoverage.test_r10_gamepad_y_button_opens_action_menu` | L676 | Gamepad Y opent action menu | RTL/event-test op action menu handler | 50-10 | open |
| `TestTier1FeatureCoverage.test_r10_gamepad_x_button_toggles_focused_track_like` | L691 | Gamepad X togglet like van gefocuste track | RTL/event-test op like handler | 50-10 | open |
| `TestTier1FeatureCoverage.test_r10_universal_heart_indicator_in_playlist_view` | L705 | Hart-indicator in playlist view | RTL-render test van Playlist view | 50-10 | open |
| `TestTier1FeatureCoverage.test_r10_universal_heart_indicator_in_search_view` | L713 | Hart-indicator in search view | RTL-render test van SearchTab | 50-10 | open |
| `TestTier1FeatureCoverage.test_r10_universal_heart_indicator_in_queue_view` | L718 | Hart-indicator in queue view | RTL-render test van QueueTab | 50-10 | open |
| `TestTier1FeatureCoverage.test_r10_universal_heart_indicator_in_album_and_top_views` | L723 | Hart-indicator in album/top views | RTL-render test van AlbumsTab/Top | 50-10 | open |
| `TestTier1FeatureCoverage.test_r11_interactive_seek_bar_element_in_modal` | L766 | Interactieve seek bar in modal | RTL-interactietest van seek bar | 50-09 | open |
| `TestTier1FeatureCoverage.test_r12_cdp_evaluate_parameter_ordering_in_set_native_playlist_mix` | L778 | CDP parameter-volgorde in `set_native_playlist_mix` | `tests/integration/test_e2e_behavior.py::TestFeaturesIntegrationsAndMainBehavior::test_r12_native_mix_cdp_parameter_ordering_and_states` | 50-04 | vervangen |
| `TestTier2BoundaryAndCornerCases.test_r1_b1_deploy_script_handles_dashboard_only_flag` | L849 | `deploy.sh` ondersteunt dashboard-only vlag | `bash -n` in `tests/integration/test_e2e_behavior.py` + subprocess-test `50-14` | 50-04 / 50-14 | deels-vervangen (syntax; inhoud 50-14) |
| `TestTier2BoundaryAndCornerCases.test_r1_b3_release_yml_handles_py_modules_recursive_copy` | L868 | `release.yml` kopieert `py_modules` recursief | YAML-gate in `scripts/` | 50-13 | verwezen-naar-50-13 (open) |
| `TestTier2BoundaryAndCornerCases.test_r1_b4_ci_yml_handles_clean_python_and_node_dependencies` | L873 | `ci.yml` installeert schone Python/Node deps | YAML-gate in `scripts/` | 50-13 | verwezen-naar-50-13 (open) |
| `TestTier2BoundaryAndCornerCases.test_r1_b5_deploy_script_handles_spaces_and_quotes` | L878 | `deploy.sh` escapet spaties en quotes | `bash -n` in `tests/integration/test_e2e_behavior.py` + subprocess-test `50-14` | 50-04 / 50-14 | deels-vervangen (syntax; inhoud 50-14) |
| `TestTier2BoundaryAndCornerCases.test_r3_b1_no_mixed_dutch_english_hybrid_strings` | L932 | Geen gemengde NL/EN strings | i18n-locale check (`codegen:check` / eslint) | 50-09 | open |
| `TestTier2BoundaryAndCornerCases.test_r3_b2_dynamic_templates_with_placeholders_english` | L938 | Dynamische templates met placeholders kloppen | i18n-locale check | 50-09 | open |
| `TestTier2BoundaryAndCornerCases.test_r3_b3_case_variations_aan_uit_fully_removed` | L944 | Geen NL `AAN`/`UIT` in EN locale | i18n-locale test | 50-09 | open |
| `TestTier2BoundaryAndCornerCases.test_r3_b4_nested_dialog_and_prompt_labels_english` | L950 | Geneste dialog/prompt labels in EN | RTL-render test | 50-09 | open |
| `TestTier2BoundaryAndCornerCases.test_r3_b5_pluralization_and_units_english` | L955 | Pluralisatie en eenheden in EN | i18n `plural()` unit-test | 50-09 | open |
| `TestTier4RealWorldScenarios.test_tier4_scenario4_packaging_deployment_and_ci_pipeline` | L1555 | Packaging/deploy/CI-keten consistent | Gate-scripts (`check_decky_compliance.py`) + shell-tests | 50-13 / 50-14 | verwezen-naar-50-13 (open) |
| `TestTier4RealWorldScenarios.test_ducking_frontend_exit_debounce_and_pill_badge` | L1668 | Ducking exit debounce en pill badge | RTL + fake timers test | 50-09 | open |
| `TestTier4RealWorldScenarios.test_ducking_settings_tab_card_ui` | L1711 | Ducking settings kaart | `SettingsTab` sectie-test | 50-11 | open |
| `TestTier4RealWorldScenarios.test_sound01_frontend_soundtracks_ui_and_qam_bind_contracts` | L1757 | Soundtracks UI & QAM bind contracts | RTL-componenttest van SoundtracksTab | 50-10 | open |

De overige **116** gedrag/contract-tests in `tests/e2e/test_e2e_requirements.py` zijn in plan **50-04** gemigreerd naar echte integratie-/gedragstests in `tests/integration/test_e2e_behavior.py` (21 test-methodes, 0 real sleeps, 0 `sys.modules`-mutaties), en `tests/e2e/test_e2e_requirements.py` is verwijderd.

**Status `50-04` (TEST-06):**
- `src/core/fuzz.test.ts`: top-level `console.log` verwijderd (TEST-13); `invokeValidated` fuzz voert nu echte untrusted payloads via hoisted mock in plaats van 100× `null` en assert fail-closed `validation_error` / gevalideerde output.
- `tests/unit/test_kill_switch_behavior.py`: toegevoegd — assert per-feature isolatie, lifecycle start/stop, quarantine-emissie en afwijzing van onbekende feature-ID's op `FeatureRegistry`.
- `src/features/featureKillSwitches.test.tsx`: in plan `50-09` verhuisd uit `tests/unit/` en gemigreerd naar RTL.

---

## 2. `tests/unit/test_century_coverage.py` — 7 padding-methods (TEST-07, D-01)

| Method | Regel | Gedrag dat bewezen moet worden | Vervangende test-locatie | Plan | Status |
|--------|-------|---------------------------------|--------------------------|------|--------|
| `CenturyCoverageTests.test_images_full_coverage` | L36 | Redirect-validatie, content-type/size-limit, SSRF block, folder tree proxy | `tests/unit/test_core_behavior.py::TestImageProxyBehavior` | 50-05 | vervangen |
| `CenturyCoverageTests.test_spotify_full_coverage` | L106 | Empty POST body, rootlist folder parsing, error paths | `tests/unit/test_core_behavior.py::TestSpotifyClientEdgeCases` (en VCR `50-03`) | 50-05 / 50-03 | vervangen |
| `CenturyCoverageTests.test_device_monitor_retry_and_eof` | L124 | Device monitor retry & EOF handling | `tests/unit/test_domains_behavior.py::TestAudioDeviceMonitorBehavior` | 50-05 | vervangen |
| `CenturyCoverageTests.test_engine_full_coverage` | L156 | Audio engine start/stop/fallback paden | `tests/unit/test_domains_behavior.py::TestAudioEngineBehavior` | 50-05 | vervangen |
| `CenturyCoverageTests.test_main_system_helpers_and_paths` | L256 | `main.py` systeem-helpers en padresolutie | `tests/unit/test_core_behavior.py::TestCoreSettingsAndCommandBehavior` & `tests/unit/test_domains_behavior.py::TestPluginDomainBehavior` (restant 50-07) | 50-05 / 50-07 | vervangen |
| `CenturyCoverageTests.test_main_settings_and_playback_branches` | L326 | Settings- en playback-branches op `Plugin` | `tests/unit/test_domains_behavior.py::TestPluginDomainBehavior` (restant 50-07) | 50-05 / 50-07 | vervangen |
| `CenturyCoverageTests.test_main_century_final_lines` | L528 | Overige `Plugin` edge-case branches | `tests/unit/test_domains_behavior.py::TestPluginDomainBehavior` (restant 50-07) | 50-05 / 50-07 | vervangen |

---

## 3. `tests/unit/featureKillSwitches.test.tsx` (TEST-06, TEST-11, D-03)

| Bestand | Regels | Probleem | Vervangende test | Plan | Status |
|---------|--------|----------|------------------|------|--------|
| `tests/unit/featureKillSwitches.test.tsx` | 329 | Staat in Python-testmap buiten `tsc`/`eslint` (`tsconfig.json` includes alleen `src`); kill-switch assert checkt foutief altijd `GeneralCategory` | Verhuizen naar `src/features/featureKillSwitches.test.tsx` met echte RTL-renders en per-feature assert | 50-09 | open |

---

## 4. No-assert Python testfuncties (TEST-04, TEST-06)

| Bestand | Regel | Functie | Actie / vervanging | Plan | Status |
|---------|-------|---------|--------------------|------|--------|
| `tests/unit/test_core_coverage_38.py` | L84 | `test_wait_process_no_wait_fn` | Expliciete `assertIsNone` op return toegevoegd | 50-05 | vervangen |
| `tests/unit/test_device_and_engine.py` | L113 | `test_suspend_resume_monitor_loop_busctl_missing` | Expliciete `assertIsNone` op loop-exit toegevoegd | 50-05 | vervangen |
| `tests/unit/test_images.py` | L35 | `test_spotify_cdn_domains` | Stale `skipTest` vervangen door echte allowlist-assert (`assertTrue` + `assertIsNone`) | 50-05 | vervangen |
| `tests/unit/test_images.py` | L149 | `test_steam_cdn_domains_are_allowed` | Expliciete `assertIsNone` per Steam CDN host toegevoegd | 50-05 | vervangen |
| `tests/unit/test_py_modules.py` | L117 | `test_validate_image_url_accepts_valid_hosts` | Expliciete `assertIsNone` per geldige host toegevoegd | 50-05 | vervangen |
| `tests/unit/test_supervisor.py` | L78 | `test_spawn_supervised_resolves_through_subsystem_plugin` | Expliciete asserts op `done.is_set()` en spawned taak toegevoegd | 50-05 | vervangen |
| `tests/unit/test_voice_search_service.py` | L308 | `test_recorder_safe_unlink_ignores_missing` | Expliciete asserts dat `safe_unlink` `None` retourneert en pad niet bestaat | 50-05 | vervangen |

---

## 5. Private `._*` patches (TEST-07)

Totaal gemeten: **872** patch-regels zonder `--` motivatie over **68** bestanden. Top-15 grootste bestanden:

| Bestand | Aantal | Eigenaar-plan |
|---------|--------|---------------|
| `tests/unit/test_domain_library_coverage_38.py` | 163 | 50-05 / 50-08 |
| `tests/unit/test_domain_playback_audio_coverage_38.py` | 153 | 50-05 / 50-08 |
| `tests/unit/test_equalizer.py` | 57 | 50-06 |
| `tests/unit/test_discovery.py` | 45 | 50-08 |
| `tests/e2e/test_e2e_requirements.py` | 34 | 50-04 |
| `tests/unit/test_dock.py` | 30 | 50-06 |
| `tests/unit/test_plugin_lifecycle.py` | 26 | 50-07 |
| `tests/unit/test_multi_account_oauth.py` | 22 | 50-07 |
| `tests/unit/test_soundtrack.py` | 20 | 50-06 |
| `tests/unit/test_py_modules.py` | 19 | 50-07 |
| `tests/unit/test_phase25_radio_search.py` | 17 | 50-08 |
| `tests/contract/test_plugin_api.py` | 14 | 50-08 |
| `tests/unit/test_playlist_cleaner.py` | 14 | 50-08 |
| `tests/unit/test_queue_studio.py` | 14 | 50-08 |
| `tests/unit/test_features.py` | 12 | 50-05 / 50-06 |

Alle overige 53 bestanden met <12 patches worden afgedekt door de krimpen-only allowlist in `scripts/check_test_theater.py` en per laag gemigreerd naar publieke seams of expliciet gemotiveerde comments (`-- <reden>`).

---

## 6. `sys.modules` mutaties buiten `tests/conftest.py` (TEST-12)

Cross-test imports (`from test_* import`): **0** resterend (`tests/conftest.py` verzorgt de centrale `decky`-stub).
`sys.modules` mutaties buiten `tests/conftest.py`: **6** resterend (was 18: 11 redundant `decky`-stubs verwijderd in 50-05; 1 in `tests/e2e/test_e2e_requirements.py` voor 50-04; 5 in bestanden met pre-existing failures die in 50-06/50-07/50-08 worden opgelost; 1 string-literal in `tests/unit/test_architecture_layout.py:60`):

| Bestand | Regel | Code | Eigenaar-plan |
|---------|-------|------|---------------|
| `tests/e2e/test_e2e_requirements.py` | L29 | `sys.modules.setdefault(` | 50-04 |
| `tests/integration/test_spotify.py` | L15 | `sys.modules.setdefault(` | 50-05 / 50-07 |
| `tests/unit/test_app_context.py` | L7 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_architecture_layout.py` | L60 | string-literal (invariant-tekst, geen mutatie) | geen (allowlist) |
| `tests/unit/test_rate_limiter_scheduler.py` | L11 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_backup.py` | L11 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_connect_hub.py` | L12 | `sys.modules["decky"] = MagicMock()` | 50-05 |
| `tests/unit/test_core_coverage_38.py` | L32 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_discovery.py` | L12 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_domain_playback_audio_coverage_38.py` | L28 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_lyrics_2.py` | L10 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_pinned_playlists.py` | L9 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_py_modules.py` | L11 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_soundtrack.py` | L8 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_stats.py` | L11 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_token_refresh.py` | L11 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_vdf_parser.py` | L10 | `sys.modules.setdefault(` | 50-05 |
| `tests/unit/test_volume.py` | L8 | `sys.modules.setdefault(` | 50-05 |

---

## 7. Overig theater: `react`-mocks, `console.log`, `skipTest`, `pragma: no cover`

- **Handmatige `vi.mock("react", ...)`:** 56 occurrences in `src/**/*.test.{ts,tsx}` — migratie naar jsdom + `@testing-library/react` in plannen **50-09** (`app`/`shared`/`i18n`), **50-10** (`features/library` e.a.) en **50-11** (`SettingsTab`).
- **`console.log` in tests:** `src/core/fuzz.test.ts:37` — **verwijderd in plan 50-04**.
- **`skipTest` calls (6 → 4):**
  - `tests/unit/test_images.py:38` — stale: `"Waiting for ALLOWED_SPOTIFY_DOMAINS in Task 2"` → **vervangen in 50-05**.
  - `tests/unit/test_images.py:58` — stale: `"Waiting for mosaic normalization in Task 2"` → **vervangen in 50-05**.
  - `tests/unit/test_backup.py:449`, `tests/unit/test_steamos_mode.py:124`, `tests/unit/test_storage_dashboard.py:62,85` — platform-afhankelijke symlink-skips (behouden of guard op echte capability met documentatie).
- **`pragma: no cover` zonder `-- reden` (5):**
  - `py_modules/core/config.py:151,152` → **50-08**
  - `py_modules/features/wol.py:105` (heeft `-` i.p.v. `--`) → **50-06**
  - `py_modules/domains/audio/lifecycle.py:546` → **50-08**
  - `main.py:28` → **50-07**
- **Unawaited AsyncMock:** wordt bewaakt via pytest `-W error::RuntimeWarning` tijdens laag-plannen **50-05**..**50-08**; eventuele bevindingen worden daar opgelost.

---

## 8. Volledige sleep-inventaris (TEST-10)

Alle **89** `time.sleep`/`asyncio.sleep`-calls in `tests/` (waarvan **75** non-zero real sleeps en **14** event-loop `yield(0)` calls). Toewijzing: `rpc`/`features` → **50-06**, `integrations`/`main` → **50-07**, `core`/`contracts`/`domains` → **50-08**, `test_e2e_requirements.py` → **50-04**.

| # | Bestand | Regel | Type | Laag | Eigenaar-plan |
|---|---------|-------|------|------|---------------|
| 1 | `tests/e2e/test_e2e_requirements.py` | L1664 | real-sleep (`asyncio.sleep(0.01)`) | e2e | 50-04 |
| 2 | `tests/e2e/test_e2e_requirements.py` | L1803 | real-sleep (`asyncio.sleep(0.05)`) | e2e | 50-04 |
| 3 | `tests/e2e/test_e2e_requirements.py` | L1843 | real-sleep (`asyncio.sleep(0.05)`) | e2e | 50-04 |
| 4 | `tests/e2e/test_e2e_requirements.py` | L1847 | real-sleep (`asyncio.sleep(0.05)`) | e2e | 50-04 |
| 5 | `tests/e2e/test_e2e_requirements.py` | L1857 | real-sleep (`asyncio.sleep(0.05)`) | e2e | 50-04 |
| 6 | `tests/e2e/test_e2e_requirements.py` | L1864 | real-sleep (`asyncio.sleep(0.05)`) | e2e | 50-04 |
| 7 | `tests/integration/test_chaos_resilience.py` | L175 | real-sleep (`asyncio.sleep(3600)`) | core | 50-08 |
| 8 | `tests/integration/test_mpris.py` | L168 | real-sleep (`asyncio.sleep(0.01)`) | integrations | 50-07 |
| 9 | `tests/integration/test_mpris.py` | L254 | real-sleep (`asyncio.sleep(0.03)`) | integrations | 50-07 |
| 10 | `tests/integration/test_spotify.py` | L91 | real-sleep (`time.sleep(0.08)`) | integrations | 50-07 |
| 11 | `tests/unit/test_core_coverage_38.py` | L100 | yield(0) (`asyncio.sleep(0)`) | core | 50-08 |
| 12 | `tests/unit/test_core_coverage_38.py` | L107 | real-sleep (`asyncio.sleep(10)`) | core | 50-08 |
| 13 | `tests/unit/test_core_coverage_38.py` | L112 | real-sleep (`asyncio.sleep(0.01)`) | core | 50-08 |
| 14 | `tests/unit/test_core_coverage_38.py` | L114 | real-sleep (`asyncio.sleep(0.03)`) | core | 50-08 |
| 15 | `tests/unit/test_core_coverage_38.py` | L143 | real-sleep (`asyncio.sleep(10)`) | core | 50-08 |
| 16 | `tests/unit/test_core_coverage_38.py` | L156 | yield(0) (`asyncio.sleep(0)`) | core | 50-08 |
| 17 | `tests/unit/test_core_coverage_38.py` | L163 | real-sleep (`asyncio.sleep(10)`) | core | 50-08 |
| 18 | `tests/unit/test_core_coverage_38.py` | L198 | real-sleep (`asyncio.sleep(0.01)`) | core | 50-08 |
| 19 | `tests/unit/test_core_coverage_38.py` | L755 | real-sleep (`asyncio.sleep(0.01)`) | core | 50-08 |
| 20 | `tests/unit/test_core_coverage_38.py` | L826 | real-sleep (`asyncio.sleep(0.05)`) | core | 50-08 |
| 21 | `tests/unit/test_core_coverage_38.py` | L863 | yield(0) (`asyncio.sleep(0)`) | core | 50-08 |
| 22 | `tests/unit/test_cutscene_detector.py` | L327 | real-sleep (`asyncio.sleep(10.0)`) | features | 50-06 |
| 23 | `tests/unit/test_device_and_engine.py` | L407 | real-sleep (`time.sleep(sleep_s)`) | domains | 50-08 |
| 24 | `tests/unit/test_device_and_engine.py` | L433 | real-sleep (`asyncio.sleep(0.02)`) | domains | 50-08 |
| 25 | `tests/unit/test_dock.py` | L479 | real-sleep (`asyncio.sleep(0.12)`) | features | 50-06 |
| 26 | `tests/unit/test_dock.py` | L878 | yield(0) (`asyncio.sleep(0)`) | features | 50-06 |
| 27 | `tests/unit/test_domain_playback_audio_coverage_38.py` | L805 | yield(0) (`asyncio.sleep(0)`) | domains | 50-08 |
| 28 | `tests/unit/test_equalizer.py` | L284 | real-sleep (`asyncio.sleep(0.12)`) | features | 50-06 |
| 29 | `tests/unit/test_equalizer.py` | L291 | real-sleep (`asyncio.sleep(0.45)`) | features | 50-06 |
| 30 | `tests/unit/test_equalizer.py` | L380 | real-sleep (`asyncio.sleep(0.55)`) | features | 50-06 |
| 31 | `tests/unit/test_equalizer.py` | L406 | real-sleep (`asyncio.sleep(0.12)`) | features | 50-06 |
| 32 | `tests/unit/test_equalizer.py` | L594 | yield(0) (`asyncio.sleep(0)`) | features | 50-06 |
| 33 | `tests/unit/test_equalizer.py` | L597 | real-sleep (`asyncio.sleep(0.12)`) | features | 50-06 |
| 34 | `tests/unit/test_equalizer.py` | L630 | yield(0) (`asyncio.sleep(0)`) | features | 50-06 |
| 35 | `tests/unit/test_equalizer.py` | L633 | real-sleep (`asyncio.sleep(0.12)`) | features | 50-06 |
| 36 | `tests/unit/test_equalizer.py` | L655 | yield(0) (`asyncio.sleep(0)`) | features | 50-06 |
| 37 | `tests/unit/test_equalizer.py` | L658 | real-sleep (`asyncio.sleep(0.12)`) | features | 50-06 |
| 38 | `tests/unit/test_equalizer.py` | L667 | real-sleep (`asyncio.sleep(0.12)`) | features | 50-06 |
| 39 | `tests/unit/test_features.py` | L500 | real-sleep (`asyncio.sleep(10)`) | features | 50-06 |
| 40 | `tests/unit/test_features.py` | L529 | real-sleep (`asyncio.sleep(10)`) | features | 50-06 |
| 41 | `tests/unit/test_features.py` | L649 | real-sleep (`asyncio.sleep(0.02)`) | features | 50-06 |
| 42 | `tests/unit/test_final_coverage.py` | L478 | real-sleep (`asyncio.sleep(10)`) | main | 50-07 |
| 43 | `tests/unit/test_final_coverage.py` | L488 | real-sleep (`asyncio.sleep(10)`) | main | 50-07 |
| 44 | `tests/unit/test_flatpak_installer.py` | L264 | yield(0) (`asyncio.sleep(0)`) | features | 50-06 |
| 45 | `tests/unit/test_flatpak_installer.py` | L444 | yield(0) (`asyncio.sleep(0)`) | features | 50-06 |
| 46 | `tests/unit/test_flatpak_installer.py` | L479 | yield(0) (`asyncio.sleep(0)`) | features | 50-06 |
| 47 | `tests/unit/test_ha_emitter.py` | L260 | real-sleep (`asyncio.sleep(0.12)`) | features | 50-06 |
| 48 | `tests/unit/test_multi_account_oauth.py` | L303 | real-sleep (`asyncio.sleep(0.02)`) | integrations | 50-07 |
| 49 | `tests/unit/test_multi_account_oauth.py` | L455 | real-sleep (`asyncio.sleep(0.5)`) | integrations | 50-07 |
| 50 | `tests/unit/test_multi_account_oauth.py` | L580 | real-sleep (`asyncio.sleep(0.05)`) | integrations | 50-07 |
| 51 | `tests/unit/test_phase49_core_int_medium.py` | L231 | real-sleep (`asyncio.sleep(0.05)`) | core | 50-08 |
| 52 | `tests/unit/test_phase49_features_high.py` | L107 | real-sleep (`asyncio.sleep(0.05)`) | features | 50-06 |
| 53 | `tests/unit/test_phase49_features_high.py` | L145 | real-sleep (`asyncio.sleep(0.05)`) | features | 50-06 |
| 54 | `tests/unit/test_py_modules.py` | L110 | real-sleep (`time.sleep(0.5)`) | integrations | 50-07 |
| 55 | `tests/unit/test_rate_limiter_scheduler.py` | L70 | real-sleep (`time.sleep(0.03)`) | integrations | 50-07 |
| 56 | `tests/unit/test_rate_limiter_scheduler.py` | L101 | real-sleep (`time.sleep(0.005)`) | integrations | 50-07 |
| 57 | `tests/unit/test_rate_limiter_scheduler.py` | L142 | real-sleep (`time.sleep(0.2)`) | integrations | 50-07 |
| 58 | `tests/unit/test_resilience.py` | L183 | real-sleep (`asyncio.sleep(0.02)`) | core | 50-08 |
| 59 | `tests/unit/test_resilience.py` | L186 | real-sleep (`asyncio.sleep(0.02)`) | core | 50-08 |
| 60 | `tests/unit/test_resilience.py` | L193 | yield(0) (`asyncio.sleep(0)`) | core | 50-08 |
| 61 | `tests/unit/test_resilience.py` | L198 | real-sleep (`asyncio.sleep(0.12)`) | core | 50-08 |
| 62 | `tests/unit/test_resilience.py` | L438 | real-sleep (`asyncio.sleep(0.05)`) | core | 50-08 |
| 63 | `tests/unit/test_security_hardening.py` | L98 | real-sleep (`asyncio.sleep(3600)`) | core | 50-08 |
| 64 | `tests/unit/test_sleep_timer.py` | L104 | yield(0) (`asyncio.sleep(0)`) | features | 50-06 |
| 65 | `tests/unit/test_soundtrack.py` | L70 | real-sleep (`asyncio.sleep(0.2)`) | features | 50-06 |
| 66 | `tests/unit/test_soundtrack.py` | L571 | real-sleep (`asyncio.sleep(1.0)`) | features | 50-06 |
| 67 | `tests/unit/test_spectrum.py` | L127 | real-sleep (`asyncio.sleep(0.02)`) | features | 50-06 |
| 68 | `tests/unit/test_spectrum.py` | L151 | real-sleep (`asyncio.sleep(0.03)`) | features | 50-06 |
| 69 | `tests/unit/test_spectrum.py` | L197 | real-sleep (`asyncio.sleep(0.03)`) | features | 50-06 |
| 70 | `tests/unit/test_spectrum.py` | L221 | real-sleep (`asyncio.sleep(0.03)`) | features | 50-06 |
| 71 | `tests/unit/test_spectrum.py` | L234 | real-sleep (`asyncio.sleep(1.0)`) | features | 50-06 |
| 72 | `tests/unit/test_supervisor.py` | L40 | real-sleep (`asyncio.sleep(60)`) | core | 50-08 |
| 73 | `tests/unit/test_supervisor.py` | L64 | real-sleep (`asyncio.sleep(0.01)`) | core | 50-08 |
| 74 | `tests/unit/test_task_supervisor.py` | L32 | real-sleep (`asyncio.sleep(10)`) | core | 50-08 |
| 75 | `tests/unit/test_task_supervisor.py` | L38 | real-sleep (`asyncio.sleep(0.01)`) | core | 50-08 |
| 76 | `tests/unit/test_task_supervisor.py` | L40 | real-sleep (`asyncio.sleep(10)`) | core | 50-08 |
| 77 | `tests/unit/test_task_supervisor.py` | L67 | real-sleep (`asyncio.sleep(60)`) | core | 50-08 |
| 78 | `tests/unit/test_task_supervisor.py` | L91 | real-sleep (`time.sleep(30)` in subprocess cmd) | core | 50-08 |
| 79 | `tests/unit/test_task_supervisor.py` | L108 | real-sleep (`time.sleep(0.2)`) | core | 50-08 |
| 80 | `tests/unit/test_task_supervisor.py` | L135 | real-sleep (`time.sleep(0.25)`) | core | 50-08 |
| 81 | `tests/unit/test_token_refresh.py` | L58 | yield(0) (`asyncio.sleep(0)`) | integrations | 50-07 |
| 82 | `tests/unit/test_voice_search.py` | L485 | real-sleep (`asyncio.sleep(5)`) | features | 50-06 |
| 83 | `tests/unit/test_voice_search.py` | L490 | real-sleep (`asyncio.sleep(5)`) | features | 50-06 |
| 84 | `tests/unit/test_voice_search_service.py` | L50 | real-sleep (`asyncio.sleep(self._delay_sec)`) | features | 50-06 |
| 85 | `tests/unit/test_voice_search_service.py` | L58 | real-sleep (`asyncio.sleep(10.0)`) | features | 50-06 |
| 86 | `tests/unit/test_voice_search_service.py` | L380 | real-sleep (`asyncio.sleep(0.03)`) | features | 50-06 |
| 87 | `tests/unit/test_voice_search_service.py` | L499 | real-sleep (`asyncio.sleep(0.03)`) | features | 50-06 |
| 88 | `tests/unit/test_volume.py` | L206 | real-sleep (`asyncio.sleep(0.12)`) | domains | 50-08 |
| 89 | `tests/unit/test_volume.py` | L537 | real-sleep (`asyncio.sleep(0.01)`) | domains | 50-08 |

Totaal per eigenaar-plan: `50-04`: 6, `50-06`: 37, `50-07`: 13, `50-08`: 33. Geen sleep zonder eigenaar.
