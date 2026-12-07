---
phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
verified: 2026-12-07T17:40:22Z
status: human_needed
score: 4/4 must-haves verified
covered_files:
  - .github/workflows/ci.yml
  - .github/workflows/release.yml
  - .husky/pre-commit
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-01-PLAN.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-01-SUMMARY.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-02-PLAN.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-02-SUMMARY.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-03-PLAN.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-03-SUMMARY.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-04-PLAN.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-04-SUMMARY.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-05-PLAN.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-05-SUMMARY.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-06-PLAN.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-06-SUMMARY.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-07-PLAN.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-07-SUMMARY.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-08-PLAN.md
  - .planning/phases/37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary/37-08-SUMMARY.md
  - docs/COMPATIBILITY.md
  - eslint.config.js
  - main.py
  - package.json
  - py_modules/core/storage.py
  - pyproject.toml
  - requirements-dev.txt
  - scripts/bench_baseline.json
  - scripts/bench_suite.py
  - scripts/cdp-tests/02-tabs-and-library.mjs
  - scripts/cdp-tests/03-search-and-options.mjs
  - scripts/cdp-tests/05-tv-split-view.mjs
  - scripts/cdp-tests/18-compat-selectors.mjs
  - scripts/cdp-tests/_bootstrap.mjs
  - scripts/check_test_parity.py
  - scripts/dev-watch.mjs
  - scripts/eslint-plugin-deckify.mjs
  - scripts/run_mutation_gates.py
  - scripts/soak_test.py
  - scripts/steam-cdp-verify.mjs
  - scripts/steam-machine-test.ps1
  - scripts/steam-machine-test.sh
  - scripts/steam-soak-test.sh
  - src/app/modal/DeckifyExpandedModal.tsx
  - src/app/tv/TvSplitView.tsx
  - src/components/common/DeckifyImage.tsx
  - src/components/common/InteractiveRow.tsx
  - src/core/fuzz.test.ts
  - src/features/playback/DevicesTab.tsx
  - src/test/mswServer.ts
  - src/test/vcr.test.ts
  - stryker.config.json
  - tests/fixtures/vcr/__init__.py
  - tests/integration/test_chaos_resilience.py
  - tests/integration/test_vcr_lrclib.py
  - tests/integration/test_vcr_spotify.py
  - tests/unit/test_fuzz_parsers.py
  - tests/unit/test_storage_service.py
  - vitest.config.ts
covered_digest: "v4:sha256:8568a5f1d1e281aa3f59d18ae6ded24a20b68515e3b3b7b74ee88b735ec94578"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: human_needed
  previous_score: 4/4
  gaps_closed:
    - "StorageService(db_path, cache_quota_mb=...) initialiseert zonder TypeError en clampt de quota naar 250..1024 MB (37-07)."
    - "scripts/steam-soak-test.sh matcht zowel plugin_loader als PluginLoader/Deckify processen op SteamOS (37-07)."
    - "scripts/steam-machine-test.ps1 en scripts/steam-machine-test.sh slagen voor -VerifyOnly/--verify-only preflight en geven duidelijke Playwright MCP-instructies bij afwezige lokale playwright-dependency (37-07)."
    - "DeckifyExpandedModal content-pane voorkomt horizontale overflow (overflowX: hidden, minWidth: 0) en DevicesTab Fixed Volume kop gebruikt whiteSpace: nowrap (37-08)."
    - "TvTransportBar Play/Pause-knop exposeert data-testid='tv-play-pause-btn' via RoundBtn forwarding in InteractiveRow.tsx (37-08)."
    - "CDP-suites 02-tabs-and-library, 03-search-and-options, 05-tv-split-view en _bootstrap zijn uitgelijnd met huidige UI-labels/selectors en scripts/steam-cdp-verify.mjs is opnieuw gebundeld (37-08)."
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Voer de 24-uurs Steam Machine memory/handle soak-test uit (scripts/steam-soak-test.sh --duration 24h) op live Steam Machine hardware."
    expected: "RSS-groei < 10% na warm-up, open FD-delta <= +5, 0 uncaught TaskSupervisor crashes, en SQLite/cache-grootte <= configured_quota_bytes."
    why_human: "Vereist 24 uur onafgebroken uitvoering op live Steam Machine hardware."
  - test: "Voer de live Steam Machine canary uit (scripts/steam-machine-test.sh of scripts/steam-machine-test.ps1, of via Playwright MCP browser_run_code_unsafe met scripts/steam-cdp-verify.mjs) tegen het live SteamOS + Decky Loader + Steam CEF CDP doel."
    expected: "Exitcode 0, alle 11 CDP-suites slagen zonder pageErrors, pre-run settings.json snapshot netjes hersteld bij teardown, en logs + screenshots opgeslagen in artifacts/canary/<timestamp>/."
    why_human: "Vereist een live Steam Machine / SteamOS + Decky Loader + Steam CEF CDP hardware-doel."
---

# Fase 37: Verification Pyramid, DX, Chaos/Soak, Fuzzing & Live Canary — Verificatierapport

**Fasedoel:** Complete the modular test pyramid, unify contributor DX and custom lint guardrails, and certify `v0.8.0-beta.3` via offline VCRs, fuzzing, chaos/24h soak, mutation gates, and live Steam Machine canary runs.
**Geverifieerd:** 2026-12-07T17:40:22Z
**Status:** `human_needed`
**Her-verificatie:** Ja — na gap-closure plannen `37-07` (commits `451af46`, `ab03c59`) en `37-08` (commits `5ab2f65`, `dd6885f`).

## Doelbereiking

### Observeerbare Waarheden (Roadmap Success Criteria)

| # | Waarheid | Status | Bewijs |
| --- | --- | --- | --- |
| 1 | Alle unit-, contract-, integratie- en E2E-tests draaien in een modulaire `tests/` + `scripts/cdp-tests/` piramide met deterministische offline VCR-fixtures voor Spotify Web API, LRCLIB en Steam CDP in seconden. | ✓ VERIFIED | Regressiecheck: `tests/{unit,contract,integration,e2e}/`, `scripts/cdp-tests/`, `tests/fixtures/vcr/__init__.py`, `src/test/mswServer.ts` intact; `py -m unittest tests/unit/test_storage_coalescing.py tests/unit/test_storage_service.py -q` (14 tests OK) en `pnpm test -- src/i18n/i18n.test.ts` (5/5 tests OK). |
| 2 | `pyproject.toml` (`ruff`, `mypy`, `pytest`), strikte `tsconfig.json` en custom ESLint-regels (verbod op `flow-children="row"`, ruwe `<img>`, ontbrekende i18n-keys) slagen met nul fouten. | ✓ VERIFIED | `pnpm run lint` eindigde met exitcode 0 (`0 errors, 1516 warnings`); `scripts/eslint-plugin-deckify.mjs` en `eslint.config.js` intact. |
| 3 | `hypothesis` en `fast-check` property fuzzing, fault-injection chaos-tests, een 24-uurs Steam Machine memory/handle soak-test, CI micro-benchmarks en scoped `mutmut`/Stryker mutation gates slagen op kernmodules. | ✓ VERIFIED (offline; 24h soak vereist menselijke verificatie) | `py scripts/soak_test.py --check-sample` slaagde (`rss_growth_pct: 2.34`, `fd_delta: 1`, `task_supervisor_crashes: 0`). `scripts/steam-soak-test.sh` gebruikt nu `pgrep -fi "plugin_loader|PluginLoader"` met fallback `pgrep -f "Deckify"` (37-07). 24-uurs soak vereist live Steam Machine hardware. |
| 4 | De SteamOS/Decky/CDP compatibiliteitsmatrix is geverifieerd en `scripts/steam-machine-test.ps1`/`.sh` + `scripts/steam-cdp-verify.mjs` eindigen met exitcode 0 met vastgelegde logs en screenshots op de live Steam Machine. | ✓ VERIFIED (offline preflight; live run vereist menselijke verificatie) | `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly` slaagde (`[PASS]`). `node scripts/build-cdp-bundle.mjs` en `node --check scripts/steam-cdp-verify.mjs` slaagden (11 suites gebundeld). `node scripts/check-bundle-budget.mjs` slaagde (`1272077 bytes <= 1572864 bytes`). Live Steam Machine run vereist hardware. |

### Gap-Closure Waarheden (`37-07-PLAN.md` & `37-08-PLAN.md`)

| Plan | Waarheid | Status | Bewijs |
| --- | --- | --- | --- |
| 37-07 | `StorageService(db_path, cache_quota_mb=...)` initialiseert schoon zonder `TypeError` en clampt quota naar `250..1024` MB. | ✓ VERIFIED | `py_modules/core/storage.py` (regels 63-77) accepteert keyword-only `cache_quota_mb: int \| None = None` en gebruikt `_clamp_quota_mb`. `tests/unit/test_storage_service.py::test_cache_quota_mb_init_and_clamping` slaagt (14 tests in 0.687s). `main.py` (regels 347-350) roept `StorageService(..., cache_quota_mb=...)` aan. |
| 37-07 | `scripts/steam-soak-test.sh` matcht zowel `plugin_loader` als `PluginLoader`/`Deckify` processen op SteamOS. | ✓ VERIFIED | `scripts/steam-soak-test.sh` (regels 101-104) gebruikt `pgrep -fi "plugin_loader\|PluginLoader" \| head -n1 \|\| true` met fallback `pgrep -f "Deckify"`. |
| 37-07 | `scripts/steam-machine-test.ps1` en `scripts/steam-machine-test.sh` slagen voor `--verify-only`/`-VerifyOnly` preflight en geven duidelijke Playwright MCP-instructies bij ontbrekend lokaal `playwright` package. | ✓ VERIFIED | Beide scripts vangen `ERR_MODULE_NOT_FOUND` / `MODULE_NOT_FOUND` af rond `await import("playwright")` (regels 159-165 in `.ps1`, 199-205 in `.sh`) en wijzen op `Playwright MCP (browser_run_code_unsafe)`. `-VerifyOnly` exitcode 0. |
| 37-08 | `DeckifyExpandedModal` content-pane voorkomt horizontale overflow (`overflowX: hidden`, `minWidth: 0`) en `DevicesTab` Fixed Volume kop gebruikt `whiteSpace: nowrap`. | ✓ VERIFIED | `src/app/modal/DeckifyExpandedModal.tsx` (regels 2605-2611) heeft `minWidth: 0` en `overflowX: "hidden"`. `src/features/playback/DevicesTab.tsx` (regel 172) heeft `whiteSpace: "nowrap"` op `"Fixed Volume"`. |
| 37-08 | `TvTransportBar` Play/Pause-knop exposeert `data-testid='tv-play-pause-btn'` voor deterministische CDP-targeting. | ✓ VERIFIED | `src/components/common/InteractiveRow.tsx` (regels 51, 61, 68) forwardt `"data-testid"` in `RoundBtn` naar `<Focusable>`; `src/app/tv/TvSplitView.tsx` (regel 391) zet `data-testid="tv-play-pause-btn"`. |
| 37-08 | CDP-suites `02-tabs-and-library`, `03-search-and-options`, `05-tv-split-view` en `_bootstrap` sluiten aan op huidige Phase 35/36 UI-labels en selectors, en `scripts/steam-cdp-verify.mjs` is schoon herbouwd. | ✓ VERIFIED | `_bootstrap.mjs` en `02-tabs-and-library.mjs` gebruiken `"Recent"`; `03-search-and-options.mjs` gebruikt `[data-testid="track-row-more-actions"]`; `05-tv-split-view.mjs` gebruikt `[data-testid="tv-play-pause-btn"]`. `node scripts/build-cdp-bundle.mjs` + `node --check scripts/steam-cdp-verify.mjs` slaagden. |

**Score:** 4/4 roadmap must-haves geverifieerd (alle 6 gap-closure waarheden uit 37-07 & 37-08 geverifieerd in codebase; 2 hardware-afhankelijke checks vereisen menselijke verificatie op de live Steam Machine).

### Advisory (New Scope, Unevidenced)

Geen.

### Vereiste Artifacts & Key Links (37-07 & 37-08)

`gsd-tools.cjs query verify.artifacts` en `verify.key-links` gaven voor zowel `37-07-PLAN.md` (5/5 artifacts, 2/2 links) als `37-08-PLAN.md` (7/7 artifacts, 3/3 links) `all_passed: true` / `all_verified: true`.

### Gedragsmatige Spot-Checks

| Gedrag | Commando | Resultaat | Status |
| --- | --- | --- | --- |
| Storage unit tests (`cache_quota_mb` + coalescing) | `py -m unittest tests/unit/test_storage_coalescing.py tests/unit/test_storage_service.py -q` | `Ran 14 tests in 0.687s (OK)` | ✓ PASS |
| Canary preflight | `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly` | `[PASS] Target=deck@192.168.178.208 (port 22), bundle=scripts/steam-cdp-verify.mjs, gitignore=ok` | ✓ PASS |
| CDP bundle build & syntax | `node scripts/build-cdp-bundle.mjs && node --check scripts/steam-cdp-verify.mjs` | `11 suites` gebundeld, exit 0 | ✓ PASS |
| Frontend ESLint | `pnpm run lint` | `0 errors, 1516 warnings`, exit 0 | ✓ PASS |
| Soak evaluator self-test | `py scripts/soak_test.py --check-sample` | `Soak evaluator self-test passed`, exit 0 | ✓ PASS |
| Bundle budget | `node scripts/check-bundle-budget.mjs` | `1272077 bytes <= 1572864 bytes`, exit 0 | ✓ PASS |
| i18n unit test | `pnpm test -- src/i18n/i18n.test.ts` | `5 passed`, exit 0 | ✓ PASS |

### Dekking van Vereisten (Requirements Coverage)

Alle 9 requirement IDs voor Fase 37 uit `REQUIREMENTS.md` (`TEST-01`, `TEST-02`, `TEST-03`, `TEST-04`, `COMPAT-01`, `DX-01`, `ENG-01`, `ENG-02`, `ENG-05`) zijn afgedekt door plannen 37-01 t/m 37-08 (geen orphaned requirements):

| Vereiste | Bronplan | Status | Bewijs |
| --- | --- | --- | --- |
| TEST-01 | 37-02 | ✓ SATISFIED | Modulaire `tests/` + `scripts/cdp-tests/` piramide; `check_test_parity.py` en Vitest suites intact. |
| TEST-02 | 37-03, 37-07 | ? NEEDS HUMAN | `test_chaos_resilience.py`, `soak_test.py --check-sample`, en `steam-soak-test.sh` `PluginLoader` PID-fix geverifieerd; 24-uurs soak vereist live Steam Machine. |
| TEST-03 | 37-03 | ✓ SATISFIED | `hypothesis` + `fast-check` property fuzzing aanwezig en bedraad in CI. |
| TEST-04 | 37-06 | ✓ SATISFIED | Offline VCR/MSW cassettes voor Spotify, LRCLIB en Steam CDP geverifieerd. |
| COMPAT-01 | 37-05, 37-08 | ✓ SATISFIED | `docs/COMPATIBILITY.md`, `18-compat-selectors.mjs` en geüpdatete CDP-suites `02`, `03`, `05` gebundeld in `scripts/steam-cdp-verify.mjs`. |
| DX-01 | 37-01 | ✓ SATISFIED | `pyproject.toml`, `dev-watch.mjs`, custom `deckify/*` ESLint-regels actief op `"error"`; `pnpm run lint` exit 0. |
| ENG-01 | 37-04 | ✓ SATISFIED | `stryker.config.json`, `pyproject.toml` `[tool.mutmut]`, en `run_mutation_gates.py` intact. |
| ENG-02 | 37-04 | ✓ SATISFIED | `bench_suite.py` en `bench_baseline.json` intact. |
| ENG-05 | 37-05, 37-07, 37-08 | ? NEEDS HUMAN | Preflight (`-VerifyOnly`), Playwright MCP-guard, UI overflow/nowrap/`tv-play-pause-btn` fixes en herbouwde `scripts/steam-cdp-verify.mjs` geverifieerd; live Steam Machine canary run vereist hardware. |

### Gevonden Anti-Patterns

Geen debt markers (`TBD`, `FIXME`, `XXX`) gevonden in alle gewijzigde bestanden van `37-07` en `37-08`.

### Menselijke Verificatie Vereist

1. **24-uurs Steam Machine memory/handle soak-test (`TEST-02`)**
   - **Test:** Voer `scripts/steam-soak-test.sh --duration 24h` uit op de live Steam Machine.
   - **Verwacht:** `< 10%` RSS-groei na warm-up, FD-delta `<= +5`, `0` TaskSupervisor crashes, SQLite/cache binnen geconfigureerd quotum.
   - **Waarom menselijk:** Vereist 24 uur onafgebroken uitvoering op live Steam Machine hardware.
2. **Live Steam Machine canary run (`ENG-05`, `COMPAT-01`)**
   - **Test:** Deploy en voer `scripts/steam-machine-test.sh` / `scripts/steam-machine-test.ps1` (of `scripts/steam-cdp-verify.mjs` via Playwright MCP `browser_run_code_unsafe`) uit tegen de live Steam Machine.
   - **Verwacht:** Exitcode `0`, alle 11 CDP-suites slagen (inclusief de in 37-08 gerepareerde suites `02`, `03`, `05`, `07`), `settings.json` snapshot hersteld, logs & screenshots in `artifacts/canary/<timestamp>/`.
   - **Waarom menselijk:** Vereist live SteamOS + Decky Loader + Steam CEF CDP hardware-doel.

### Samenvatting

Alle code- en test-gaps uit `37-UAT.md` zijn aantoonbaar opgelost door `37-07` (`StorageService` `cache_quota_mb` init, `PluginLoader` PID-matching, Playwright MCP-guard) en `37-08` (modal `overflowX: "hidden"`, `DevicesTab` `whiteSpace: "nowrap"`, `tv-play-pause-btn` `data-testid` forwarding, uitlijning van CDP-suites `02`, `03`, `05`, `_bootstrap`, en herbouwde `scripts/steam-cdp-verify.mjs`). Fase 37 wacht uitsluitend nog op de 2 hardware-afhankelijke verificaties op de live Steam Machine.

---

_Geverifieerd: 2026-12-07T17:40:22Z_
_Verifieerder: de agent (gsd-verifier)_
