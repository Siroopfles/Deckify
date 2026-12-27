---
phase: 50
phase_name: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync
status: all_fixed
fix_scope: all
findings_in_scope: 22
fixed: 22
skipped: 0
iteration: 1
---

# Code Review Fix Report — Fase 50

## Overzicht

- **Scope:** `all` (`Warning` + `Info`)
- **Totaal in scope:** 22 bevindingen
- **Opgelost / geverifieerd:** **22/22** bevindingen (alle directe bugs, gate-bypasses, shell-fixes, testtheater-fixes, Info-cleanups, contract-sync verificatie, de `DeckifyExpandedModal` DAG-opsplitsing en volledige `WR-09` audit & opschoning van alle `v8 ignore`-blokken over heel `src/`)
- **Overgeslagen:** 0 bevindingen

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

- **WR-09 (volledig afgerond):** Alle 277 in Fase 50 toegevoegde `/* v8 ignore start */`-blokken in `src/` geaudit en opgeschoond over 50+ bestanden in 6 gepushte commits (`a26c87b`, `5f0708c`, `48184ef`, `83609d2`, `fff2fe1`, `144f877` + deze eind-batch over de laatste 30 bestanden). Alle logica-blokken zijn verwijderd en voorzien van gerichte unit tests; alleen aantoonbaar onbereikbare `SSR:` / `unreachable:` / `invariant:` guards zijn met expliciete reden behouden.

## Verificatie

- `bash -n scripts/steam-machine-smoke.sh && sh -n install.sh && sh -n uninstall.sh` — **OK**
- `python3 scripts/check_import_layering.py` — **PASSED**
- `python3 scripts/check_decky_compliance.py` — **PASSED**
- `python3 scripts/check_test_theater.py` — **PASSED**
- `pytest -q tests/unit/test_domains_gap50_playback.py tests/unit/test_py_r7_domains_c.py tests/unit/test_domains_gap50_library.py` — **57 passed** (met gefixte `test_py_r7_domains_c.py`: 13/13)
- `pnpm exec vitest run src/app/overlay/pocketModeInput.test.ts` — **11 passed**
