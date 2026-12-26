---
phase: 50
phase_name: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync
status: partial
fix_scope: all
findings_in_scope: 22
fixed: 21
skipped: 1
iteration: 1
---

# Code Review Fix Report — Fase 50

## Overzicht

- **Scope:** `all` (`Warning` + `Info`)
- **Totaal in scope:** 22 bevindingen
- **Opgelost / geverifieerd:** 21 bevindingen (alle directe bugs, gate-bypasses, shell-fixes, testtheater-fixes, Info-cleanups, contract-sync verificatie en de `DeckifyExpandedModal` → `modalCoreHooks` + `modalDataHelpers` opsplitsing)
- **Overgeslagen:** 1 bevinding (`WR-09`: 277 `/* v8 ignore start */`-blokken verspreid over 88 bestanden in `src/`)

## Opgelost (19)

- **WR-01** (`src/app/overlay/pocketModeInput.ts`, `pocketModeInput.test.ts`): Leest nu `msg.bS` (plus ondersteuning voor de 3-arg `(ctrlIdx, nA, bS)`-callback) i.p.v. `msg.bA`; unit test gecontroleerd op exacte mapping (`13, true`).
- **WR-02** (`scripts/steam-machine-smoke.sh`): Remote SSH-paden worden nu geëscaped met `printf '%q'` (`REMOTE_PLUGIN_DIR_Q`, `REMOTE_LOGS_DIR_Q`).
- **WR-03** (`scripts/steam-machine-smoke.sh`): `RUNNER_DIR` wordt nu geïnitialiseerd en verwijderd in `cleanup()`.
- **WR-04** (`scripts/steam-machine-smoke.sh`): Log-controle checkt nu zowel `deckify.latest.log` als `plugin_loader.journal.log` op `Traceback` en `ERROR`.
- **WR-05** (`scripts/check_import_layering.py`): Controleert nu ook geïmporteerde submodules/aliases bij `from ... import ...`.
- **WR-06** (`scripts/check_decky_compliance.py`): Trackt `from subprocess import ...` / `from os import system` aliases en negeert comment-regels bij `UID_DROP_RE` / `LD_STRIP_RE`.
- **WR-07** (`scripts/check_test_theater.py`): `[private-patch]` vereist nu een echte reden-comment (`#.*--\s*\S+`) i.p.v. elke `"--"`-substring.
- **WR-08** (`src/app/modal/*`): Alle 10 gedeelde leaf-helpers verplaatst naar `src/app/modal/modalDataHelpers.ts` (234 regels), de 8 leaf-hooks uit `DeckifyExpandedModal.tsx` geëxtraheerd naar `src/app/modal/modalCoreHooks.ts` (712 regels; `DeckifyExpandedModal.tsx` is nu een 52-regelige orchestrator zonder enige inkomende import vanuit andere modal-modules), en type-only imports omgezet naar `import type`. Alle 4 modal-testmocks (`modalDrilldowns.test.ts`, `modalDrilldownsGap50.test.ts`, `modalHelpersR5Gap50.test.tsx`, `modalExpandedR12Gap50B.test.tsx`) geüpdatet. `tsc --noEmit`: 0 errors, `check_file_size.py`: PASSED, 16/16 modal-testbestanden groen (100/100 tests).
- **WR-10** (`tests/unit/test_domains_gap50_playback.py`): Verving `assert True` door expliciete `is None`-asserties.
- **WR-11** (`tests/unit/test_py_r7_domains_c.py`): Verwijderde de interne `_UNDO_ID_RE`-mock (met geldige 32-char hex undo-ID) en verving de `or`-assertie door de exacte return-dict.
- **WR-12** (`tests/unit/test_domains_gap50_library.py`): Verving `assert isinstance(res, dict)` door exacte checks op `ok`, `features` en `total_count`.
- **IN-01** (`.github/workflows/ci.yml`): Voegde `scripts/steam-machine-smoke.sh` toe aan de ShellCheck CI-stap.
- **IN-02** (`install.sh`, `uninstall.sh`): Escape + anker regex (`^<path>( |$)`) voor `pgrep -f` / `pkill -f` op `librespot`.
- **IN-03** (`scripts/check_test_theater.py`): `check_pragmas` filtert nu expliciet op `.ts`, `.tsx`, `.js`, `.jsx`.
- **IN-04** (`scripts/steam-machine-smoke.sh`): Gebruikt `/home/${DECK_USER}` en `$(id -u)` i.p.v. hardgecodeerde `/home/deck` en `/run/user/1000`.
- **IN-05** (`scripts/check_decky_compliance.py`): Strakke regex voor `pointerEvents: "none"` in `DeckifyOverlay.tsx`.
- **IN-06** (`py_modules/integrations/mpris/worker_manager.py`): Verwijderde redundante `TimeoutError` uit `except (TimeoutError, Exception)` en gebruikte consistent `TimeoutError`.
- **IN-07** (`py_modules/contracts/rpc.py`): Geverifieerd met `python3 scripts/codegen.py --check` — `Contract check passed (0 drifted files).`
- **IN-08** (`tests/unit/test_domains_gap50_library.py`): Verving brede `or`-asserties door `assert res["status"]["rate_limited"] is True`.
- **IN-09** (`site/app.js`): Voegde `.catch(function () {})` toe aan `navigator.clipboard.writeText(...)`.
- **IN-10** (`src/features/library/PlaylistsTab.tsx`): Verplaatste `onReset` naar een `useRef` en verwijderde de `eslint-disable`-onderdrukking.

## Overgeslagen / Follow-up (1)

- **WR-09** (oorspronkelijk 277 `/* v8 ignore start */`-blokken verspreid over 88 bestanden in `src/`):
  - **Batch 1 — opgelost (`a26c87b`):** `src/app/modal/modalDrilldowns.ts` (10 → 0 `v8 ignore`-blokken, **100/100/100/100** coverage, 23/23 tests).
  - **Batch 2 — opgelost (deze commit):** `src/features/library/SearchTab.tsx` (echte tests toegevoegd voor non-promise voice status RPC, null response, unmount tijdens listening en stale searches; overgebleven `v8 ignore`-guards aantoonbaar onbereikbaar/redundant gedocumenteerd; **100/100/100/100** coverage, 97/97 tests).
  - **Resterende follow-up:** ~265 `/* v8 ignore start */`-blokken in 86 overige bestanden (top: `OnboardingWizardModal.tsx` 9×, `DiscoveryTab.tsx` 8×, `DeckifyOverlayWrapper.tsx` 7×, `PlaylistCleanerModal.tsx` 7×, `QueueTab.tsx` 7×, `settingsSystemCards.tsx` 7×, `usePlaybackStatus.ts` 7×, `useTriggerNavigation.ts` 7×). Omdat `vitest.config.ts` 100% per-file coverage afdwingt, is dit geparkeerd als aparte vervolgtaak met gerichte unit tests per bestand.

## Verificatie

- `bash -n scripts/steam-machine-smoke.sh && sh -n install.sh && sh -n uninstall.sh` — **OK**
- `python3 scripts/check_import_layering.py` — **PASSED**
- `python3 scripts/check_decky_compliance.py` — **PASSED**
- `python3 scripts/check_test_theater.py` — **PASSED**
- `pytest -q tests/unit/test_domains_gap50_playback.py tests/unit/test_py_r7_domains_c.py tests/unit/test_domains_gap50_library.py` — **57 passed** (met gefixte `test_py_r7_domains_c.py`: 13/13)
- `pnpm exec vitest run src/app/overlay/pocketModeInput.test.ts` — **11 passed**
