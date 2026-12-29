# Phase 51: CI Gate Recovery & Preemptive Backend Splits - Research

**Researched:** 2026-12-29
**Domain:** Python backend modularization, CI/release workflow hardening, static quality gates, repository hygiene
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Houd de diff zo klein mogelijk met nul nieuwe Tarjan SCC-cycli door expliciete eenrichtingsimports + re-exports in de 3 bronmodules te behouden:
  - `py_modules/domains/audio/lifecycle.py` (804 regels → onder 800) importeert/re-exporteert uit `py_modules/domains/audio/spotify_client_lifecycle.py`
  - `py_modules/core/settings_rpc_groups.py` (699 regels) importeert/re-exporteert uit `py_modules/core/settings_rpc_validators.py`
  - `py_modules/integrations/spotify/oauth_server.py` (718 regels) importeert/re-exporteert uit `py_modules/integrations/spotify/oauth_profiles.py`
- **D-02:** Bestaande `rpc/`-callers en `unittest.mock.patch`-targets blijven ongewijzigd; waar tests direct op de bronmodule patchen, wordt een minimale forwarding-shim behouden zodat geen enkele bestaande test breekt.
- **D-03:** Verplaats de default baseline van `scripts/check_test_parity.py` van het gearchiveerde `.planning/phases/50-.../50-PARITY-BASELINE.json` naar `scripts/test_parity_baseline.json` (naast `scripts/bench_baseline.json` en `scripts/coverage_ratchet.json`) en genereer een vers `--snapshot` op basis van de huidige test-tellingen.
- **D-04:** Los alle 9 live `ruff`-fouten op (8 auto-fixable `I001`/`UP012` + 1 `E501` in `py_modules/core/resilience_bookmarks.py:290`).
- **D-05:** Verwijder de verouderde `"src/core/fuzz.test.ts": 1` entry uit `ALLOWLIST_CONSOLE_LOG` in `scripts/check_test_theater.py` (er staan geen `console.log`-aanroepen meer in `src/core/fuzz.test.ts`).
- **D-06:** Dedupliceer `.github/workflows/ci.yml`: vervang de 7 losse `python3 scripts/check_coverage_ratchet.py --layer <X>` aanroepen (na de initiële `pytest --cov`-run) door één enkele run met `--all --from-json` op basis van de JSON-coverage-output.
- **D-07:** Upgrade `.github/workflows/release.yml` op alle 3 jobs van `node-version: 20` naar `node-version: 22` en maak de volledige verificatiegates blokkerend: `codegen:check`, `typecheck`, `ruff`, `check_file_size.py`, `check_import_layering.py`, `check_test_parity.py`, `check_test_theater.py`, `pytest` coverage `--all --from-json`, Vitest en bundle check.
- **D-08:** SSH canary in `.github/workflows/release.yml` blijft draaien als `bash scripts/steam-machine-test.sh --verify-only` tenzij de vereiste SSH-secrets in de environment aanwezig zijn (secret-gated live canary).
- **D-09:** Verplaats alle 3 stale todos uit `.planning/todos/pending/` naar `.planning/todos/completed/` met een korte resolved/superseded notitie als archief:
  - `2026-11-21-investigate-decky-loader-breakage-after-steam-update.md` (al `status: resolved`)
  - `industry-standards-research-milestone.md` (superseded door v0.8/v0.9 milestones)
  - `monolith-decomposition-inventory.md` (afgerond in Phases 31 en 50.1)

### the agent's Discretion
- Exacte keuze welke hulpfuncties/validators/profile-helpers per bronmodule verhuizen naar de nieuwe sibling-module, zolang `check_file_size.py` en `check_import_layering.py` slagen met ruime headroom onder 800 regels en nul nieuwe SCC-cycli.
- Exacte opmaak/volgorde van stappen en caching binnen `.github/workflows/ci.yml` en `.github/workflows/release.yml`, zolang alle gates deterministisch en eenmalig draaien.

### Folded Todos
- **Monolith decomposition and dead-code inventory** (`.planning/todos/pending/monolith-decomposition-inventory.md`, match-score 0.4): oorspronkelijk voor Phase 31; de 7 genoemde monolieten zijn al gesplitst in Phases 31 en 50.1. Wordt in Phase 51 samen met de andere 2 stale todos naar `.planning/todos/completed/` verplaatst (`CI-05`).

### Deferred Ideas (OUT OF SCOPE)
Geen — de discussie bleef volledig binnen de scope van Phase 51.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| CI-01 | Split `py_modules/domains/audio/lifecycle.py` (804L) into `spotify_client_lifecycle.py` plus preemptive one-way splits for `settings_rpc_groups.py` (`settings_rpc_validators.py`) and `oauth_server.py` (`oauth_profiles.py`); `check_file_size.py` and `check_import_layering.py` pass with zero new SCC cycles. | Exact line counts, cohesive boundaries, `mock.patch` call-site audit, and upward-import allowlist constraints verified directly on source files. |
| CI-02 | Relocate `check_test_parity.py`'s baseline JSON to a durable path outside `.planning/phases/` and fix all 9 live `ruff` errors. | `DEFAULT_BASELINE` verified at `scripts/check_test_parity.py:12-15`; dependent unit test found at `tests/unit/test_check_test_parity.py:20-25`; `resilience_bookmarks.py:290` E501 verified verbatim. |
| CI-03 | Deduplicate `ci.yml` pytest coverage from 8x to 1x (`--all --from-json`); align `release.yml` to Node 22, full verification gates, and gated SSH canary handling. | `check_coverage_ratchet.py` already implements `evaluate_all_from_json()` and `--all --from-json`. Exact line numbers verified in `ci.yml` (116–131) and `release.yml` (27, 99, 131, 43). |
| CI-05 | Clean up the 3 stale todos in `.planning/todos/pending/` and remove the stale `fuzz.test.ts` console-log allowlist entry in `scripts/check_test_theater.py`. | Confirmed 0 `console.log` calls in `src/core/fuzz.test.ts`. Verified `.planning/todos/` currently contains `done/` and `pending/` (not `completed/`). |
</phase_requirements>

## Summary

Phase 51 herstelt de gebroken CI-gates van de repository en voert drie eenrichtings- en cyclusvrije backend-splits uit zodat Phases 52 (`AUTH`), 53 (`AUDIO`) en 54 (`UX`) veilig kunnen werken met ruime headroom onder de 800-regelgrens van `scripts/check_file_size.py`. Alle drie de doelmodules (`lifecycle.py`, `settings_rpc_groups.py`, `oauth_server.py`) blijken in de live repo zelfs dichter bij of over de 800-regelgrens te zitten dan in `CONTEXT.md` genoteerd: `lifecycle.py` is **804** regels (en faalt `check_file_size.py` direct), `settings_rpc_groups.py` is **760** regels (CONTEXT noemde 699), en `oauth_server.py` is **798** regels (CONTEXT noemde 718 — slechts 2 regels onder het budget!).

Door een uitgebreide audit van alle `unittest.mock.patch`-aanroepen in `tests/` is bevestigd dat tests direct module-attributen patchen op `lifecycle` (o.a. `SPOTIFY_CLIENT_CONFIG_DIR`, `os`, `decky`, `asyncio`, `time`, `_m`, `_wait_proc_nonblocking`, `_build_deck_command`, `_exec`), op `settings_rpc_groups` (`resolve_allowed_user_dir`, `_m`, `_exec`, `safe_mode`), en op `oauth_server` (`get_active_storage`, `get_playback_fsm`, `decky.emit`, `_save_settings`, `_exec`, `_ensure_ssl_cert`, `_get_mdns_host`). De veiligste en kleinste diff is daarom een eenrichtings-extractie naar de 3 nieuwe sibling-modules met **dunne forwarding-wrappers** in de bronmodules die runtime-dependencies via keyword-argumenten doorgeven — nul nieuwe Tarjan SCC-cycli, nul `sys.modules`-hacks, en nul gebroken test-patches.

Daarnaast zijn drie concrete verrassingen ontdekt die de planner expliciet moet afhandelen: (1) `tests/unit/test_check_test_parity.py:20-25` test hardcoded op de oude Phase 50 baseline-string en moet mee worden bijgewerkt naar `scripts/test_parity_baseline.json`; (2) de bestaande todo-archiefmap is `.planning/todos/done/` (niet `.planning/todos/completed/`); en (3) in de lokale Termux-omgeving ontbreken `ruff` en `mypy`, waardoor de 8 auto-fixable `ruff`-fouten (`I001`/`UP012`) alleen via CI of op een host met `ruff` definitief geverifieerd kunnen worden (terwijl `resilience_bookmarks.py:290` `E501` direct handmatig gefixt kan worden).

**Primary recommendation:** Voer de 3 backend-splits uit met pure eenrichtingsimports + dunne forwarding-wrappers (zodat bestaande `mock.patch`-targets ongewijzigd werken), update `check_test_parity.py` én `tests/unit/test_check_test_parity.py` samen, dedupliceer `ci.yml` via `--cov-report=json:coverage.json` + `--all --from-json`, en upgrade `release.yml` naar Node 22 met alle blokkerende gates.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Audio engine / Spotify Client lifecycle (`lifecycle.py` → `spotify_client_lifecycle.py`) | API / Backend (`py:domains`) | — | Process spawning, Flatpak/KWin display management en prefs schrijven horen in `py_modules/domains/audio/`. |
| SettingsV2 validation tables & pure normalizers (`settings_rpc_groups.py` → `settings_rpc_validators.py`) | API / Backend (`py:core`) | — | Pure validatie mag alleen `contracts`/`core` importeren; geen upward imports naar `features`/`integrations`/`domains`. |
| Spotify profile switching & Steam user binding (`oauth_server.py` → `oauth_profiles.py`) | API / Backend (`py:integrations`) | — | Profiel-switch en token-sync horen bij de Spotify OAuth-integratielaag. |
| Static quality gates & baselines (`scripts/`) | Tooling / CI | — | Repository-brede verificatie op file-size, layering, test parity, test theater en coverage ratchet. |
| CI & Release pipelines (`.github/workflows/`) | Tooling / CI | — | Deterministische, eenmalige uitvoering op Node 22 + Python 3.11 en secret-gated live canary. |

## Standard Stack

Phase 51 installeert **geen** nieuwe runtime- of dev-packages (consistent met de `v0.9.0-beta.3` Out-of-Scope regel voor nieuwe dependencies en pure-stdlib Python invariant).

### Core (Existing Repo Tools)
| Tool | Version / Source | Purpose | Why Standard |
|------|------------------|---------|--------------|
| Python | `3.11` in CI (`[VERIFIED: .github/workflows/ci.yml:100]`), `3.13.13` lokaal | Backend runtime & check-scripts | Pure-stdlib repo-invariant |
| Node.js | `22` (`[VERIFIED: .github/workflows/ci.yml:29]`; `release.yml` nog op `20`) | Frontend build, ESLint, Vitest, codegen | Verplicht om `ci.yml` en `release.yml` gelijk te trekken |
| `pnpm` | `9` in CI (`9.15.9` lokaal) | JS package manager & script runner | Frozen lockfile in alle workflows |
| `pytest` + `pytest-cov` | `requirements-dev.txt` | Python test pyramid & JSON coverage output | Bestaand coverage-rapportmechanisme voor `check_coverage_ratchet.py` |
| `ruff` | `requirements-dev.txt` (`pyproject.toml` `target-version = "py311"`, `line-length = 120`) | Python linting (`E`, `F`, `I`, `UP`, `B`, `SIM`) | Repo-linter |
| `scripts/check_file_size.py` | In-repo | 800-line per-layer budget gate | Bestaande CI-gate (`compliance` job) |
| `scripts/check_import_layering.py` | In-repo | AST upward-import & Tarjan SCC gate | Bestaande CI-gate (`compliance` job) |
| `scripts/check_test_parity.py` | In-repo | Test/assertion count ratchet | Bestaande CI-gate (`test-backend` job) |
| `scripts/check_test_theater.py` | In-repo | 6 static test-theater checks + `--check-sleeps` | Bestaande CI-gate (`test-backend` job) |
| `scripts/check_coverage_ratchet.py` | In-repo | Per-layer coverage ratchet via `--all --from-json` | Ondersteunt JSON-evaluatie zonder herhaalde pytest runs |

**Installation:** Geen nieuwe installatie vereist.

## Package Legitimacy Audit

> **N/A** — Phase 51 installeert geen externe packages (`npm`, `PyPI` of `crates`). Alle wijzigingen gebruiken uitsluitend bestaande repo-tooling en Python stdlib.

## Architecture Patterns

### System Architecture Diagram

```mermaid
flowchart LR
    subgraph AudioDomain["py_modules/domains/audio/"]
        LC["lifecycle.py (~500L)\n(librespot + monitor + forwarding wrappers)"]
        SCL["spotify_client_lifecycle.py (~360L)\n(KWin, Flatpak, prefs, CDP sync)"]
        LC -->|"one-way import"| SCL
    end

    subgraph CoreSettings["py_modules/core/"]
        SRG["settings_rpc_groups.py (~360L)\n(orchestration, equalizer, safe_mode)"]
        SRV["settings_rpc_validators.py (~400L)\n(pure tables & normalizers)"]
        SRG -->|"one-way import"| SRV
    end

    subgraph SpotifyInt["py_modules/integrations/spotify/"]
        OS["oauth_server.py (~580L)\n(HTTPS PKCE server + token refresh)"]
        OP["oauth_profiles.py (~220L)\n(profile upsert, switch, steam user)"]
        OS -->|"one-way import"| OP
    end

    subgraph CIGates["CI & Release Gates"]
        PYTEST["pytest --cov --cov-report=json:coverage.json"]
        RATCHET["check_coverage_ratchet.py --all --from-json coverage.json"]
        PARITY["check_test_parity.py -> scripts/test_parity_baseline.json"]
        THEATER["check_test_theater.py (no fuzz.test.ts entry)"]
        PYTEST --> RATCHET
    end
```

### Split Plan 1: `py_modules/domains/audio/lifecycle.py` (804L → ~500L) + `spotify_client_lifecycle.py` (~360L)
- **Verified line count:** `804` regels `[VERIFIED: py_modules/domains/audio/lifecycle.py:1-804]`. Faalt live `check_file_size.py`:
  `ERROR: File size exceeds layer budget: py_modules/domains/audio/lifecycle.py (py:domains) has 804 lines > budget 800`.
- **Callers (ongewijzigd via re-exports):**
  - `main.py:65` — `from py_modules.domains.audio import lifecycle`
  - `py_modules/rpc/audio_mixin.py:12,44-66,231-245` — calls `_write_spotify_client_prefs`, `_sync_spotify_client_quality_cdp`, `_sync_spotify_client_crossfade_cdp`, `start_spotify_client`, `stop_spotify_client`, `start_librespot`, `stop_librespot`, `_kill_spotify_client`, `_kill_librespot`, `_kill_stale_librespot`, `_write_pid`, `_clear_pid`
  - `py_modules/rpc/playback_mixin.py:13,350` — calls `_monitor_process`
- **Functions to extract to `spotify_client_lifecycle.py`:**
  - Constants: `_KWIN_BIN = "/usr/bin/kwin_wayland"`, `_FLATPAK_BIN = "/usr/bin/flatpak"`
  - `_write_spotify_client_prefs` (lines 125–176, ~52L)
  - `_sync_spotify_client_quality_cdp` (lines 179–226, ~48L)
  - `_sync_spotify_client_crossfade_cdp` (lines 229–290, ~62L)
  - `start_spotify_client` (lines 293–383, ~91L)
  - `stop_spotify_client` (lines 386–395, ~10L)
  - `_kill_stale_kwin_spotify` (lines 553–588, ~36L)
  - `_kill_spotify_client` (lines 591–621, ~31L)
  - Totaal ~330 regels verplaatst → `lifecycle.py` daalt van 804 naar ~480–510 regels (ca. 300 regels headroom onder 800).
- **Critical `mock.patch` preservation:** Tests patchen direct op `lifecycle`:
  - `test_py_r7_domains_b.py:349` patches `audio_lifecycle.SPOTIFY_CLIENT_CONFIG_DIR`
  - `test_domains_library_audio_cov50.py` patches `lifecycle.os.*`, `lifecycle.decky.logger.warning`, `lifecycle._m`, `lifecycle._wait_proc_nonblocking`, `lifecycle.decky.emit`
  - `test_rpc_layer_coverage.py` patches `audio_mixin.lifecycle._write_spotify_client_prefs`, `_kill_spotify_client`, `start_spotify_client`, `stop_spotify_client`
  - **Pattern:** Laat dunne wrappers in `lifecycle.py` de runtime-dependencies (`_m_fn`, `os_mod`, `decky_mod`, `asyncio_mod`, `subprocess_mod`, `glob_mod`, `time_mod`, `config_dir`, `wait_proc`) expliciet doorgeven als keyword-argumenten aan de `_impl` functies in `spotify_client_lifecycle.py`. **Geen** top-level import van `lifecycle` in `spotify_client_lifecycle.py` (nul SCC-cycli!).

### Split Plan 2: `py_modules/core/settings_rpc_groups.py` (760L → ~360L) + `settings_rpc_validators.py` (~400L)
- **Verified line count:** `760` regels `[VERIFIED: py_modules/core/settings_rpc_groups.py:1-760]` *(CONTEXT.md vermeldde 699 — werkelijke omvang is 760)*.
- **Caller:** `py_modules/core/settings_rpc.py:20` importeert uit `py_modules.core.settings_rpc_groups`.
- **Import-layering constraint (`CRITICAL`):** `LEGACY_UPWARD_ALLOWLIST` in `scripts/check_import_layering.py:67-72` heeft een entry voor `("py_modules/core/settings_rpc_groups.py", "core", "features")` (voor `equalizer` en `safe_mode`) en `integrations`. **`settings_rpc_validators.py` staat NIET op de allowlist**, dus deze module mag uitsluitend `contracts` en `core` importeren (geen `domains`, `features` of `integrations`).
- **Move to `settings_rpc_validators.py` (pure validation, zero upward imports):**
  - `_SettingFlags`, `_Normalized`
  - Alle constante sets/dicts/regexes: `_BOOL_SETTING_KEYS`, `_STRICT_BOOL_SETTING_KEYS`, `_INT_CLAMP_SETTINGS`, `_FLOAT_DURATION_KEYS`, `_FLOAT_RANGE_SETTINGS`, `_STRICT_ENUM_SETTINGS`, `_CORNER_POSITIONS`, `_MAC_ADDRESS_RE`, `_CLIENT_ID_RE`, `_SPOTIFY_URI_OR_ID_RE`, `_VOICE_LANG_RE`, `_HOSTNAME_RE`
  - Pure helpers: `_is_valid_host_or_ip`, `_has_control_chars`, `_err`, `_validate_setting_key`, `_clean_text_list`, `_normalize_eco_timeout`
  - Pure normalizers: `_normalize_numeric_and_duration_setting`, `_normalize_string_and_path_setting`, `_normalize_collection_setting`, `_normalize_enum_and_collection_setting`, `_normalize_toggle_setting`
- **Keep in `settings_rpc_groups.py` (touches `features.equalizer` / `features.safe_mode` / runtime subsystems):**
  - `_m`, `_normalize_audio_quality`, `_normalize_audio_and_engine_setting`, `_normalize_cache_quota`, `_normalize_setting`, `_DOCK_SETTING_KEYS`, `_apply_setting_side_effects`, `run_safe_mode_diagnostics`, `activate_safe_mode`, `restore_safe_mode_snapshot`, `get_safe_mode_status`
  - Dunne forwarding-wrappers (of re-exports) voor de verplaatste symbolen zodat `settings_rpc.py` en alle tests (`test_py_r7_core.py`, `test_py_r8_core_int.py`, `test_settings_rpc_groups_coverage.py`, `test_core_storage_settings_cov50.py`) ongewijzigd blijven.
- **Critical `mock.patch` preservation:** `test_core_storage_settings_cov50.py` patches `py_modules.core.settings_rpc_groups.resolve_allowed_user_dir`. Pass `resolve_dir=resolve_allowed_user_dir` vanuit de dunne wrappers in `settings_rpc_groups.py` (voor `_normalize_collection_setting` en `_normalize_string_and_path_setting`).
- **Headroom for Phase 53 (`AUDIO-01`):** Phase 53 voegt 22 missende `DEFAULT_SETTINGS`-validators toe aan `settings_rpc_validators.py`; na de split heeft dat bestand ~400 regels headroom.

### Split Plan 3: `py_modules/integrations/spotify/oauth_server.py` (798L → ~570L) + `oauth_profiles.py` (~230L)
- **Verified line count:** `798` regels `[VERIFIED: py_modules/integrations/spotify/oauth_server.py:1-798]` *(CONTEXT.md vermeldde 718 — werkelijke omvang is 798, slechts 2 regels onder het budget!)*.
- **Caller:** `main.py:125`, `py_modules/rpc/settings_mixin.py:20,278,298,376-432`.
- **Move to `oauth_profiles.py`:**
  - `_update_active_profile_tokens` (lines 589–602, ~14L)
  - `_get_profile_switch_lock` (lines 671–673, ~3L)
  - `switch_active_profile` (lines 676–777, ~102L)
  - `handle_active_steam_user` (lines 780–798, ~19L)
  - Optioneel (voor extra headroom voor Phase 52 `AUTH-01..05`): extract de `add_account` profiel-upsert-logica uit `_complete_oauth_callback` (lines 396–470, ~75L) als helper `complete_add_account_profile(...)` in `oauth_profiles.py`.
  - Resultaat: `oauth_server.py` daalt van 798 naar ~580–660 regels (140–220 regels headroom voor Phase 52).
- **Critical `mock.patch` preservation:** `test_py_r7_integrations_b.py:231-235` patches `oauth_server.get_active_storage`, `oauth_server.get_playback_fsm`, en `oauth_server.decky.emit` rond `oauth_server.switch_active_profile(plugin, "p2")`. Laat de dunne wrapper in `oauth_server.py` deze expliciet doorgeven aan `oauth_profiles.switch_active_profile(...)`.

### Anti-Patterns to Avoid
- **Wederzijdse imports tussen bronmodule en nieuwe sibling:** Dit creëert direct een nieuwe Tarjan SCC-cyclus en laat `scripts/check_import_layering.py` falen.
- **Upward imports in `settings_rpc_validators.py`:** `features` / `domains` / `integrations` importeren vanuit een nieuw `py_modules/core/*` bestand faalt `check_import_layering.py` omdat alleen `settings_rpc_groups.py` op `LEGACY_UPWARD_ALLOWLIST` staat.
- **`pragma: no cover` zonder `-- <reason>` op dezelfde regel:** `scripts/check_test_theater.py` faalt onmiddellijk als de E501-fix in `resilience_bookmarks.py:290` het commentaar naar een andere regel verplaatst zonder `-- <reason>`.
- **Vergeten van `tests/unit/test_check_test_parity.py`:** Die unit test faalt zodra `DEFAULT_BASELINE` in `scripts/check_test_parity.py` verandert.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Coverage ratchet uit 1 pytest run | Eigen JSON-parser in `ci.yml` / bash | `scripts/check_coverage_ratchet.py --all --from-json coverage.json` | Al volledig geïmplementeerd en unit-getest (`evaluate_all_from_json`) `[VERIFIED: scripts/check_coverage_ratchet.py:106-147]`. |
| Test parity baseline JSON | Handmatig tellen van tests | `python3 scripts/check_test_parity.py --snapshot` | Deterministic AST/regex counting incl. `it.skip`/`it.todo`-exclusie `[VERIFIED: scripts/check_test_parity.py:114-118]`. |
| File-size & SCC cycle checks | Handmatige `wc -l` / grep | `python3 scripts/check_file_size.py` & `python3 scripts/check_import_layering.py` | Handhaaft exact dezelfde per-layer budgetten en Tarjan SCC-regels als CI. |
| Offline release canary preflight | Nieuwe mock-SSH check | `bash scripts/steam-machine-test.sh --verify-only` | Bestaat al en wordt door `release.yml:43` en `steam-machine-smoke.sh` gebruikt. |

**Key insight:** Alle bouwstenen voor `CI-02` en `CI-03` bestaan al in `scripts/`. De enige benodigde wijzigingen zijn bedrading, baseline-locatie, en opruimen van verouderde configuratie.

## Common Pitfalls

### Pitfall 1: Stale line counts in `51-CONTEXT.md`
**What goes wrong:** Plannen met 699L (`settings_rpc_groups.py`) en 718L (`oauth_server.py`) onderschat hoeveel functies verplaatst moeten worden om ruime headroom voor Phases 52 & 53 te krijgen.
**Why it happens:** Eerdere meting was van vóór recente toevoegingen; actuele tellingen zijn `lifecycle.py` = **804L**, `settings_rpc_groups.py` = **760L**, `oauth_server.py` = **798L**.
**How to avoid:** Verplaats voor `oauth_server.py` ook de `add_account` upsert-helper (niet alleen `switch_active_profile`), zodat `oauth_server.py` onder ~600L zakt vóór Phase 52 (`AUTH-01..05`).

### Pitfall 2: `tests/unit/test_check_test_parity.py` breekt bij `DEFAULT_BASELINE`-wijziging
**What goes wrong:** Na het verplaatsen van `DEFAULT_BASELINE` naar `scripts/test_parity_baseline.json` faalt `test_default_baseline_points_to_phase_50` (`tests/unit/test_check_test_parity.py:20-25`).
**How to avoid:** Hernoem en update die assertion in dezelfde taak als `scripts/check_test_parity.py`.

### Pitfall 3: `.planning/todos/completed/` bestaat niet (bestaande map is `.planning/todos/done/`)
**What goes wrong:** `mv` naar `.planning/todos/completed/` faalt of splitst het todo-archief over twee mappen (`done/` met 20 bestaande items vs nieuw `completed/`).
**How to avoid:** Controleer of D-09 letterlijk `.planning/todos/completed/` moet aanmaken of aansluit bij de bestaande conventie `.planning/todos/done/`. Documenteer de keuze expliciet in het plan.

### Pitfall 4: `ruff` ontbreekt in lokale Termux-omgeving
**What goes wrong:** `ruff check .` geeft `command not found` (exit 127) in deze workspace; `mypy` ontbreekt ook.
**How to avoid:** Fix `py_modules/core/resilience_bookmarks.py:290` (`E501`) handmatig zonder het `# pragma: no cover -- overridden` commentaar los te koppelen, inspecteer imports/types op `I001`/`UP012` alleen waar aantoonbaar veilig, en voeg een duidelijke verificatienoot/checkpoint toe voor `ruff check .` in CI (of op een machine met `ruff`).

### Pitfall 5: `coverage.json` achtergelaten in werkdirectory
**What goes wrong:** `--cov-report=json:coverage.json` maakt een ongetrackt bestand in de repo-root (`.gitignore` negeert `coverage` en `.coverage`, niet `coverage.json` `[VERIFIED: .gitignore:17-18]`).
**How to avoid:** Schrijf het rapport naar `${{ runner.temp }}/coverage.json` (of `coverage/coverage.json`, want `coverage` staat al in `.gitignore`!) zodat de werkdirectory schoon blijft.

## Code Examples

### 1. Deduplicated coverage ratchet in `.github/workflows/ci.yml`
```yaml
      - name: Run pytest pyramid with unified coverage config
        run: python3 -m pytest tests/unit tests/contract tests/integration tests/e2e --cov --cov-report=term-missing:skip-covered --cov-report=json:coverage/coverage.json
      - name: Coverage ratchet (all layers)
        run: python3 scripts/check_coverage_ratchet.py --all --from-json coverage/coverage.json
```
*(Source: `scripts/check_coverage_ratchet.py:137-147` en `.gitignore:17`)*

### 2. Node 22 + blocking verification gates in `.github/workflows/release.yml`
```yaml
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 22
          cache: pnpm
```
In job `verify` (blokerend, geen `continue-on-error`):
```yaml
      - run: pnpm run codegen:check
      - run: pnpm run lint
      - run: pnpm run typecheck
      - run: ruff check .
      - run: python3 scripts/check_file_size.py
      - run: python3 scripts/check_import_layering.py
      - run: python3 scripts/check_test_parity.py
      - run: python3 scripts/check_test_theater.py
      - run: python3 scripts/check_test_theater.py --check-sleeps
      - run: pnpm exec vitest run --coverage --coverage.reporter=text --coverage.reporter=json-summary
      - run: python3 -m pytest tests/unit tests/contract tests/integration tests/e2e --cov --cov-report=term-missing:skip-covered --cov-report=json:coverage/coverage.json
      - run: python3 scripts/check_coverage_ratchet.py --all --from-json coverage/coverage.json
      - run: pnpm run build
      - run: pnpm run check:bundle
      - name: Verify mutation gate config
        run: python3 scripts/run_mutation_gates.py --check-config
      - name: Verify live canary script and compatibility matrix
        run: |
          test -f docs/COMPATIBILITY.md
          bash scripts/steam-machine-test.sh --verify-only
```
*(Voor D-08 secret-gated live canary: als de benodigde SSH-secrets niet gezet zijn, draait altijd `--verify-only`.)*

### 3. Clean `E501` wrap for `py_modules/core/resilience_bookmarks.py:290`
Momenteel (145 tekens):
```python
    async def _invoke_play_tracks(self, context_uri: str, offset_uri: str, position_ms: int) -> dict[str, Any]:  # pragma: no cover -- overridden
        return {"ok": False, "error": "play_tracks not configured"}
```
Voorstel (max <120 tekens, en `# pragma: no cover -- overridden` blijft op de `def`-regel zodat `check_test_theater.py` slaagt):
```python
    async def _invoke_play_tracks(  # pragma: no cover -- overridden
        self, context_uri: str, offset_uri: str, position_ms: int
    ) -> dict[str, Any]:
        return {"ok": False, "error": "play_tracks not configured"}
```

### 4. Thin forwarding wrapper preserving `mock.patch` targets (D-01, D-02)
```python
# In py_modules/integrations/spotify/oauth_server.py
from py_modules.integrations.spotify import oauth_profiles as _oauth_profiles

async def switch_active_profile(plugin: Any, profile_id: str) -> dict[str, Any]:
    return await _oauth_profiles.switch_active_profile(
        plugin,
        profile_id,
        get_storage=get_active_storage,
        get_fsm=get_playback_fsm,
        emit=decky.emit,
    )
```

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | De 8 auto-fixable `ruff`-fouten (`I001`/`UP012`) uit D-04 kunnen in deze Termux-omgeving niet lokaal worden opgesomd of geverifieerd omdat `ruff` niet geïnstalleerd is. | Summary / Pitfall 4 / Environment Availability | Executor moet `ruff check .` in CI of op een host met `ruff` draaien om 0 errors te bevestigen. |
| A2 | `release.yml` heeft momenteel geen vaste SSH-secret-namen gedefinieerd; D-08 ("secret-gated live canary") kan gestuurd worden via aanwezigheid van bijv. `DECKIFY_CANARY_SSH_HOST` + `DECKIFY_CANARY_SSH_KEY` (of `vars.CANARY_RUNNER_ENABLED` zoals in `canary.yml:19`). | Open Questions | Alleen relevant als live SSH canary daadwerkelijk vanuit GitHub-hosted release runner moet draaien. |

## Open Questions (RESOLVED)

1. **Todo-archiefmap: `.planning/todos/completed/` vs `.planning/todos/done/` — RESOLVED**
   - Wat we weten: `51-CONTEXT.md` (D-09) noemt `.planning/todos/completed/`, terwijl in de repo momenteel `.planning/todos/done/` (20 afgeronde todos) en `.planning/todos/pending/` (3 todos) bestaan `[VERIFIED: .planning/todos/]`.
   - Besluit: Gebruik de bestaande conventie `.planning/todos/done/` om het todo-archief niet over twee mappen te versplitsen (zie `51-02-PLAN.md` Task 3, met expliciete reconciliatie-notitie t.o.v. D-09).
2. **SSH-secret-namen in `release.yml` (D-08) — RESOLVED**
   - Wat we weten: `.github/workflows/canary.yml:19` gebruikt `runs-on: [self-hosted, steam-machine]` en `vars.CANARY_RUNNER_ENABLED == 'true'`. `release.yml:43` gebruikt `bash scripts/steam-machine-test.sh --verify-only` zonder SSH-secrets.
   - Besluit: `release.yml` blijft standaard op `bash scripts/steam-machine-test.sh --verify-only` draaien en gatet een eventuele live SSH-canary expliciet achter `vars.CANARY_RUNNER_ENABLED == 'true'` / aanwezige SSH-secrets (`DECKIFY_CANARY_SSH_HOST`, `DECKIFY_CANARY_SSH_KEY`) (zie `51-03-PLAN.md` Task 2).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| `python3` | Scripts & pytest | ✓ | `3.13.13` | — |
| `pytest` | Python test verification | ✓ | Installed | — |
| `node` | Bundle/docs checks & Vitest | ✓ | `v26.3.1` | — |
| `pnpm` | JS scripts | ✓ | `9.15.9` | — |
| `ruff` | `CI-02` lint verification | ✗ | — | Fix `resilience_bookmarks.py:290` handmatig; verifieer `ruff check .` in CI of host met `ruff` |
| `mypy` | Optional local typecheck | ✗ | — | Draait in CI `test-backend` job |

**Missing dependencies with fallback:**
- `ruff` (missing in Termux): `E501` in `resilience_bookmarks.py:290` is exact geverifieerd en handmatig fixbaar; de overige 8 `I001`/`UP012` meldingen vereisen een run met `ruff` (CI of desktop/Windows dev host).

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | `pytest` (Python) + `vitest` (TS) + repository static gate scripts |
| Config file | `pyproject.toml` (`[tool.pytest.ini_options]`, `[tool.coverage.run]`, `[tool.ruff]`) |
| Quick run command | `python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py && python3 scripts/check_test_theater.py && python3 scripts/check_test_parity.py` |
| Full suite command | `python3 -m pytest tests/unit/test_check_test_parity.py tests/unit/test_check_coverage_ratchet.py tests/unit/test_domains_library_audio_cov50.py tests/unit/test_settings_rpc_groups_coverage.py tests/unit/test_multi_account_oauth.py tests/unit/test_py_r7_domains_b.py tests/unit/test_py_r7_integrations_b.py tests/unit/test_py_r7_core.py tests/unit/test_py_r8_core_int.py tests/unit/test_core_storage_settings_cov50.py tests/unit/test_rpc_layer_coverage.py` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| CI-01 | 3 backend splits pass 800L cap & zero new Tarjan SCC cycles | static gate | `python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py` | ✅ |
| CI-01 | Existing callers & `mock.patch` targets remain green | unit | `python3 -m pytest tests/unit/test_domains_library_audio_cov50.py tests/unit/test_settings_rpc_groups_coverage.py tests/unit/test_multi_account_oauth.py tests/unit/test_py_r7_domains_b.py tests/unit/test_py_r7_integrations_b.py tests/unit/test_py_r7_core.py tests/unit/test_py_r8_core_int.py tests/unit/test_core_storage_settings_cov50.py tests/unit/test_rpc_layer_coverage.py` | ✅ |
| CI-02 | Durable baseline JSON outside `.planning/phases/` passes parity check | unit + static gate | `python3 scripts/check_test_parity.py && python3 -m pytest tests/unit/test_check_test_parity.py` | ✅ |
| CI-02 | `ruff` reports 0 errors across repo | lint | `ruff check .` | ❌ (missing locally; verify in CI) |
| CI-03 | `ci.yml` runs coverage pyramid once via `--all --from-json`; `release.yml` uses Node 22 & blocking gates | smoke / YAML inspection | `python3 scripts/check_coverage_ratchet.py --all --from-json coverage/coverage.json` (plus YAML validation) | ✅ |
| CI-05 | 3 stale todos archived; `fuzz.test.ts` removed from `ALLOWLIST_CONSOLE_LOG` | static gate | `python3 scripts/check_test_theater.py` | ✅ |

### Sampling Rate
- **Per task commit:** Relevant static gate + targeted pytest file(s)
- **Per wave merge:** Full quick gate sweep (`check_file_size.py`, `check_import_layering.py`, `check_test_theater.py`, `check_test_parity.py`) + targeted split tests
- **Phase gate:** All local gates green + `ruff check .` verified in CI / dev host

### Wave 0 Gaps
- Geen nieuwe testbestanden vereist; `scripts/test_parity_baseline.json` wordt gegenereerd via `python3 scripts/check_test_parity.py --snapshot`.

## Security Domain

`security_enforcement` is actief (ASVS level 3 in `.planning/config.json`).

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V5 Input Validation | yes | Alle verplaatste validators in `settings_rpc_validators.py` behouden identieke regexes, path containment (`resolve_allowed_user_dir`), control-char checks en strict bool/int/float clamping. |
| V14 Configuration / Build Integrity | yes | SHA-pinned GitHub Actions in `ci.yml` en `release.yml` blijven ongewijzigd; `release.yml` krijgt extra blokkerende verification gates en houdt SSH canary secret-gated. |

### Known Threat Patterns for this Phase
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Verzwakken van input-validatie tijdens refactor | Tampering | Identieke validator-logica verhuizen + bestaande contract/unit tests groen houden. |
| Per ongeluk weglaten van security checks in `release.yml` | Tampering | `codegen:check`, `ruff`, `check_file_size.py`, `check_import_layering.py`, `check_test_parity.py`, `check_test_theater.py`, coverage ratchet en `check:bundle` expliciet blokkerend in `verify`-job. |
| Onbedoeld exposen van `coverage.json` of SSH-credentials in git | Information Disclosure | Schrijf coverage JSON naar `coverage/coverage.json` (gitignored); gate live SSH canary op secrets/vars. |

## Sources

### Primary (HIGH confidence)
- `py_modules/domains/audio/lifecycle.py` (804L) — live inspectie & line count
- `py_modules/core/settings_rpc_groups.py` (760L) — live inspectie & line count
- `py_modules/integrations/spotify/oauth_server.py` (798L) — live inspectie & line count
- `py_modules/core/resilience_bookmarks.py:275-310` — E501 line 290 verbatim inspectie
- `scripts/check_file_size.py`, `scripts/check_import_layering.py`, `scripts/check_test_parity.py`, `scripts/check_test_theater.py`, `scripts/check_coverage_ratchet.py`
- `tests/unit/test_check_test_parity.py` — hardcoded baseline assertion ontdekt
- `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/workflows/canary.yml`
- Live command output: `check_file_size.py` (EXIT=1), `check_import_layering.py` (EXIT=0), `check_test_parity.py` (EXIT=1), `check_test_theater.py` (EXIT=0), `grep` op `src/core/fuzz.test.ts` (0 `console.log`)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — volledig in-repo tooling, geen nieuwe packages
- Architecture (3 splits): HIGH — exacte line counts, upward-import allowlist en `mock.patch` sites gecontroleerd
- Pitfalls: HIGH — 5 concrete, geverifieerde valkuilen ontdekt (incl. `test_check_test_parity.py`, stale line counts, `.planning/todos/done/`, ontbrekende lokale `ruff`, `coverage.json` gitignore)

**Research date:** 2026-12-29
**Valid until:** 2027-01-28 (repo-interne architectuur; 30 dagen)
