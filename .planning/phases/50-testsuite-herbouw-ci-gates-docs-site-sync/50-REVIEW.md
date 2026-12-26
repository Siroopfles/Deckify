---
phase: 50
phase_name: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync
status: issues_found
depth: standard
depth_requested: deep
depth_downgraded: true
diff_base: d240acc9c400ced4f3341dc44df26f6cdede6f3d
files_reviewed: 535
scope_source: SUMMARY.md + phase-range (degraded: no-task-commit-rows)
critical: 0
warning: 12
info: 10
total: 22
---

# Code Review — Fase 50: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync

> **Scope & diepte:** 535 bestanden in scope (335 testbestanden, 52 Python-productiebestanden, 110 TS/JS/TSX-productiebestanden, 38 CI/docs/config-bestanden). Vanwege de omvang is de diepte automatisch teruggezet van `deep` naar `standard` (`diff_base: d240acc9c400ced4f3341dc44df26f6cdede6f3d..HEAD`).
> **Opmerking over scope:** `50-07-SUMMARY.md` en `50-08-SUMMARY.md` bevatten geen leesbare task-commit-regels, waardoor `evaluation-scope` is teruggevallen op `phase-range` (`status: degraded`). `src/features/settings/SettingsTab.test.tsx` bestond niet meer op schijf en is uitgefilterd.

---

## Samenvatting

Geen **Critical** security- of crash-bugs gevonden in `main.py`, `py_modules/`, `.github/workflows/*` of `site/app.js`. Wel zijn **12 Warning**-bevindingen en **10 Info**-bevindingen vastgesteld:

- **Functionele bug (frontend):** `pocketModeInput.ts` leest `msg.bA` in plaats van `msg.bS`, waardoor L1+R1 Pocket Mode-unlock via `RegisterForControllerInputMessages` op echte Steam Deck-hardware stilzwijgend niet werkt (gemaskeerd door de eigen unit test).
- **CI & gate-bypasses:** Drie nieuwe/aangepaste gate-scripts (`check_import_layering.py`, `check_decky_compliance.py`, `check_test_theater.py`) bevatten concrete bypasses, en `scripts/steam-machine-smoke.sh` heeft een SSH-quoting risico, een temp-dir lek en een incomplete log-controle.
- **Architectuur & dekking (frontend):** De opsplitsing van `DeckifyExpandedModal` heeft een 4-weg circulaire import geïntroduceerd, en er zijn 277 `/* v8 ignore start */`-blokken toegevoegd om de nieuwe 100%-gate te halen (waarvan een deel echte runtime-logica afdekt).
- **Testtheater (Python):** 1× `assert True`, 1× interne regex-mock met ambigue `or`-assertie en 1× zwakke `isinstance`-only assertie.

---

## Warning

### WR-01: Pocket Mode negeert SteamClient controller-input (`msg.bA` i.p.v. `msg.bS`)
- **Bestand:** `src/app/overlay/pocketModeInput.ts:48-55` (gemaskeerd in `src/app/overlay/pocketModeInput.test.ts:83-84`)
- **Code:**
  ```ts
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const msg = raw as { nA?: unknown; bA?: unknown };
    const mapped = typeof msg.nA === "number" ? mapControllerInputButton(msg.nA) : null;
    if (mapped !== null && typeof msg.bA === "boolean") onButton(mapped, msg.bA);
  }
  ```
- **Probleem:** Bij de extractie uit `PocketModeOverlay.tsx` is een veldnaam-bug meegenomen. SteamClient's `RegisterForControllerInputMessages`-payload gebruikt `{ nA, bS }` (zoals bevestigd in `src/core/pluginRuntime.tsx:611-614` en `src/core/pluginRuntime.test.tsx:1378-1424`), en ondersteunt ook de 3-argument `(ctrlIdx, nA, bS)` callbackvorm. Omdat `typeof msg.bA === "boolean"` op echte hardware altijd `false` is, werkt L1+R1 Pocket Mode-unlock via deze listener niet.
- **Fix:** Lees `bS` (en ondersteun optioneel de 3-arg `(arg0, arg1, arg2)`-signature net als `pluginRuntime.tsx:608-621`), en pas `pocketModeInput.test.ts` aan om `{ nA, bS }` te testen.

### WR-02: Niet-geëscapete single-quoted paden in remote SSH-commando's
- **Bestand:** `scripts/steam-machine-smoke.sh:148,158-159,188,196`
- **Code:**
  ```bash
  REMOTE_PLUGIN_DIR="${DECK_DIR}/homebrew/plugins/${PLUGIN_NAME}"
  if ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "test ! -d '${REMOTE_PLUGIN_DIR}/bin/py_modules'"; then
  REMOTE_DIST_SHA=$(ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "sha256sum '${REMOTE_PLUGIN_DIR}/dist/index.js'" | awk '{print $1}')
  ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "cd '${REMOTE_PLUGIN_DIR}' && python3 -c ..."
  ```
- **Probleem:** `DECK_DIR` en `PLUGIN_NAME` komen uit `.vscode/settings.json` (of defaults) en worden binnen enkele aanhalingstekens in remote SSH-commando's geïnterpoleerd. Een `'` in een van deze waarden breekt uit de quoting en leidt tot command injection op de remote host.
- **Fix:** Escape de remote paden met `printf '%q'` (net als in `deploy.sh:83-86`) zonder ze in extra single quotes te wikkelen.

### WR-03: `RUNNER_DIR` lekt in repository-root bij fout of signaal
- **Bestand:** `scripts/steam-machine-smoke.sh:232,290`
- **Code:**
  ```bash
  RUNNER_DIR=$(mktemp -d "${REPO_ROOT}/.cdp-smoke.XXXXXX")
  ...
  rm -rf "${RUNNER_DIR}"
  ```
- **Probleem:** `cleanup()` (regels 102–122) ruimt `TUNNEL_PID` en `settings.json` op, maar verwijdert `RUNNER_DIR` niet. Elke fout of interrupt tussen regel 232 en 290 laat een `.cdp-smoke.XXXXXX`-map achter in `${REPO_ROOT}`.
- **Fix:** Initialiseer `RUNNER_DIR=""` vóór `cleanup()` en voeg `if [[ -n "${RUNNER_DIR}" ]]; then rm -rf "${RUNNER_DIR}"; fi` toe in `cleanup()`.

### WR-04: Smoke log-controle negeert `plugin_loader.journal.log` en `ERROR`-regels
- **Bestand:** `scripts/steam-machine-smoke.sh:193-203`
- **Code:**
  ```bash
  # 8. Capture journalctl + latest Decky log and check for Traceback/ERROR
  if grep -E "Traceback \(most recent call last\)" "${OUT_DIR}/logs/deckify.latest.log" >/dev/null 2>&1; then
    echo "[FAIL] Traceback found in latest Deckify log" >&2
    exit 1
  fi
  ```
- **Probleem:** Hoewel beide logs worden opgeslagen, wordt `plugin_loader.journal.log` nooit gecontroleerd op `Traceback`, en wordt geen van beide logs gecontroleerd op `ERROR` zoals gedocumenteerd in de script-header (regel 9).
- **Fix:** Controleer ook `"${OUT_DIR}/logs/plugin_loader.journal.log"` en align de `ERROR`-check met het gedocumenteerde contract.

### WR-05: Import-layering gate bypass voor `from py_modules import <layer>` en `from .. import <layer>`
- **Bestand:** `scripts/check_import_layering.py:255-268`
- **Code:**
  ```python
  tgt = _layer_of_import(node.module or "", rel, node.level)
  if tgt:
      import_targets.append((tgt, node.lineno, node.module or "."))
  ```
- **Probleem:** `_layer_of_import` inspecteert alleen `node.module`, niet elk geïmporteerd `alias.name`. Een verboden opwaartse import zoals `from py_modules import domains` of `from .. import rpc` (vanuit `core`) geeft `tgt = None` terug en omzeilt de gate.
- **Fix:** Evalueer voor `ast.ImportFrom` ook `_layer_of_import` op `f"{node.module}.{alias.name}"` (of `alias.name` bij relatieve imports met `node.module is None`) voor alle niet-`*` aliases.

### WR-06: Compliance-gate bypass via `from`-imports en comment-matching
- **Bestand:** `scripts/check_decky_compliance.py:165-171,208,213-220`
- **Code:**
  ```python
  def _call_name(node: ast.Call) -> str:
      fn = node.func
      if isinstance(fn, ast.Name):
          return fn.id
      if isinstance(fn, ast.Attribute) and isinstance(fn.value, ast.Name):
          return f"{fn.value.id}.{fn.attr}"
      return ""
  ...
  has_uid_drop = bool(UID_DROP_RE.search(src)) or rel in uid_allow
  has_ld_strip = bool(LD_STRIP_RE.search(src))
  ```
- **Probleem:**
  1. `from subprocess import run, Popen` en `from os import system` leveren kale namen op (`"run"`, `"system"`), waardoor de `subprocess.*`- en `os.system`/`eval`/`exec`-checks worden omzeild.
  2. `UID_DROP_RE` en `LD_STRIP_RE` scannen ruwe brontekst inclusief comments; het noemen van `sudo`, `1000` of `LD_LIBRARY_PATH` in een comment bevredigt Invariant 2 en 4 voor het hele bestand.
- **Fix:** Houd `ImportFrom`-aliases bij in de AST-walker en strip comments/docstrings vóór regex-matching (of controleer helper-aanroepen direct in de AST).

### WR-07: `[private-patch]`-check omzeild door elke `"--"`-substring op de regel
- **Bestand:** `scripts/check_test_theater.py:307`
- **Code:**
  ```python
  if PRIVATE_PATCH_RE.search(line) and "--" not in line
  ```
- **Probleem:** Elke regel die ergens `--` bevat (bijv. een CLI-flag `"--flag"` of een lege `# --`) omzeilt de gate stilzwijgend, in tegenstelling tot Check 1 (`PRAGMA_PY_REASON_RE`) die `--\s*\S+` vereist. Daarnaast worden multiline `patch(\n  "a._b"\n)`-aanroepen gemist.
- **Fix:** Vereis een echte reden-comment via `re.search(r"#.*--\s*\S+", line)`.

### WR-08: 4-weg circulaire afhankelijkheid across `src/app/modal/*`
- **Bestanden:**
  - `src/app/modal/modalChordHandlers.ts:13-15`
  - `src/app/modal/modalDrilldowns.ts:14-17`
  - `src/app/modal/modalTabRenderer.tsx:27-30`
  - `src/app/modal/DeckifyExpandedModal.tsx:27-29`
- **Probleem:** Alle vier modules importeren wederzijds runtime-hooks/constanten van elkaar na de `max-lines-per-function`-split. Hoewel er op dit moment geen TDZ-crash optreedt (referenties zitten in functie-bodies), maakt deze 4-weg cycle de module-initialisatievolgorde fragiel bij bundlers en toekomstige wijzigingen.
- **Fix:** Verplaats gedeelde constanten/types/core-hooks (`SEEK_ACCUMULATION_WINDOW_MS`, `useModalCoreRefs`, `useModalCoreState`) naar een leaf-module (bijv. `modalCore.ts`) zodat de afhankelijkheidsgraaf acyclisch is.

### WR-09: 277 nieuwe `/* v8 ignore start */`-blokken voor de 100%-coverage gate
- **Bestanden:** Verspreid door `src/` (o.a. `src/app/modal/DeckifyExpandedModal.tsx:86-88`, `src/app/modal/modalDrilldowns.ts:360-365`, `src/app/modal/modalDrilldowns.ts:465-481`, `src/app/modal/modalTabRenderer.tsx:466-468`, `src/app/qam/QamControlsLeaf.tsx:591-596`)
- **Probleem:** `vitest.config.ts` heeft de drempels netjes verhoogd naar 100% zonder bestanden uit te sluiten, maar `git diff` toont 277 toegevoegde `/* v8 ignore start */`-blokken. Een aanzienlijk deel verbergt échte runtime-logica (foutfeedback bij playback, queue-rollback guards, repeat-state cycling, mislukte toggle-rollbacks) in plaats van onbereikbare omgevings-guards.
- **Fix:** Vervang `v8 ignore` rond bedrijfslogica door gerichte unit tests; reserveer `v8 ignore` strikt voor onbereikbare omgevings-guards (bijv. `typeof document === "undefined"`).

### WR-10: Vacuous `assert True` testtheater
- **Bestand:** `tests/unit/test_domains_gap50_playback.py:296-300`
- **Code:**
  ```python
  def test_queue_null_plugin_guards():
      queue._invalidate_optimistic_queue(None)
      queue._set_optimistic_queue_snapshot(None, [])
      queue._schedule_deferred_queue_override(None, [])
      assert True
  ```
- **Probleem:** Letterlijke `assert True` die geen postconditie of contract verifieert.
- **Fix:** Verwijder `assert True` en assert het observeerbare gedrag (retourneert `None` zonder exception en muteert geen globale queue-state).

### WR-11: Interne regex-mock + ambigue `or`-assertie
- **Bestand:** `tests/unit/test_py_r7_domains_c.py:234-239`
- **Code:**
  ```python
  with (
      patch.object(playlists_cleaner, "_resolve_storage", return_value=store),  # -- mock internal seam
      patch.object(playlists_cleaner, "_UNDO_ID_RE", MagicMock(match=lambda s: True)),  # -- mock internal seam
      patch.object(playlists_cleaner, "_exec", new=AsyncMock(return_value={"snapshot_id": "s2"})),  # -- seam
  ):
      res_undo = await playlists_cleaner.undo_playlist_clean(plugin, "00000000-0000-0000-0000-000000000001")
  assert res_undo["ok"] is True or res_undo == {"ok": False, "error": "Undo snapshot already restored"}
  ```
- **Probleem:** Mocking van `_UNDO_ID_RE` omzeilt invoervalidatie terwijl het argument al een geldige UUID is, en de `or`-assertie accepteert zowel succes als een specifieke fout, waardoor een verkeerde branch niet faalt.
- **Fix:** Verwijder de patch op `_UNDO_ID_RE` en assert het exacte verwachte resultaat (`assert res_undo == {"ok": False, "error": "Undo snapshot already restored"}`).

### WR-12: Zwakke `isinstance`-only assertie
- **Bestand:** `tests/unit/test_domains_gap50_library.py:59-62`
- **Code:**
  ```python
  def test_audio_features_store_without_cache_method(monkeypatch):
      monkeypatch.setattr(audio_features, "_fetch_reccobeats_chunk", lambda *a, **kw: {})
      res = audio_features.get_audio_features(["3n3Ppam7vgaVa1iaRUc9Lp"], storage=SimpleNamespace())
      assert isinstance(res, dict)
  ```
- **Probleem:** Elke `dict` slaagt (inclusief fout-dicts of onverwachte keys).
- **Fix:** Assert de exacte verwachte payload (bijv. `assert res == {}`).

---

## Info

### IN-01: `scripts/steam-machine-smoke.sh` ontbreekt in ShellCheck CI
- **Bestand:** `.github/workflows/ci.yml:162-169`
- **Fix:** Voeg `scripts/steam-machine-smoke.sh` toe aan de `shellcheck -S warning`-lijst.

### IN-02: Brede `pgrep -f` / `pkill -f` substring-regex
- **Bestanden:** `uninstall.sh:68-78`, `install.sh:172-175`
- **Probleem:** `-f` behandelt `$LIBRESPOT_BIN` als ongeankerde regex op de volledige command line, waardoor regex-metatekens in `$HOME` of ongerelateerde processen (editors, `cat`) geraakt kunnen worden.
- **Fix:** Controleer `/proc/<pid>/exe` of escape en anker de regex (`^<path>( |$)`).

### IN-03: `check_pragmas` slaat `.js`/`.jsx` over en matcht `*.ts*`
- **Bestand:** `scripts/check_test_theater.py:216`
- **Fix:** Filter op `p.suffix in {".ts", ".tsx", ".js", ".jsx"}` net als `_iter_ts_test_files`.

### IN-04: Hardgecodeerde `/home/deck` en `/run/user/1000`
- **Bestand:** `scripts/steam-machine-smoke.sh:43,206`
- **Fix:** Gebruik `/home/${DECK_USER}` als default en bepaal de UID via `$(id -u)`.

### IN-05: Fragiele `pointerEvents: "none"`-check in `DeckifyOverlay.tsx`
- **Bestand:** `scripts/check_decky_compliance.py:275`
- **Probleem:** `"pointerEvents" not in overlay_text or '"none"' not in overlay_text and "'none'" not in overlay_text` slaagt zolang `"none"` ergens anders in het bestand staat.
- **Fix:** Gebruik `re.search(r"""pointerEvents\s*[:=]\s*\{?\s*["']none["']""", overlay_text)`.

### IN-06: Redundante `TimeoutError` in `except`-tuple
- **Bestand:** `py_modules/integrations/mpris/worker_manager.py:184`
- **Fix:** Vereenvoudig `except (TimeoutError, Exception):` naar `except Exception:` (of versmal naar `(TimeoutError, ProcessLookupError, OSError)`).

### IN-07: Contractvelden toegevoegd/herordend in `py_modules/contracts/rpc.py`
- **Bestand:** `py_modules/contracts/rpc.py:96,227-231`
- **Detail:** `RepeatResult.repeat_state` herordend; `LyricsOffsetResult` kreeg `track_id` en `error` (beide optioneel met default `None`). Controleer dat de gegenereerde TS-contracten en `rpc.schema.json` synchroon zijn.

### IN-08: Brede `or`-asserties voor `rate_limited`
- **Bestand:** `tests/unit/test_domains_gap50_library.py:273,305`
- **Probleem:** Accepteert zowel `res["status"]["rate_limited"]` als `res["rate_limited"]`.
- **Fix:** Assert één canoniek veldpad voor `get_new_drops`.

### IN-09: Ontbrekende `.catch()` op `navigator.clipboard.writeText`
- **Bestand:** `site/app.js:341-351`
- **Fix:** Voeg `.catch(function () {})` toe om unhandled promise rejections in non-secure contexts of bij geweigerde clipboard-rechten te voorkomen.

### IN-10: Nieuwe `react-hooks/exhaustive-deps`-onderdrukking in `PlaylistsTab.tsx`
- **Bestand:** `src/features/library/PlaylistsTab.tsx:762-772`
- **Detail:** `onReset` ontbreekt in de dependency-array van `useTabAbortController`. Momenteel ongevaarlijk (stabiele `useState`-setters), maar gevoelig voor stale closures bij toekomstige callers.
- **Fix:** Sla `onReset` op in een `useRef` en verwijder de `eslint-disable`-comment.

---

## Positieve verificaties

- **Python-backend bugfixes bevestigd:** `py_modules/domains/playback/controls.py:686` (`power_gov`-initialisatie), `py_modules/features/cutscene.py:12` (missende `import contextlib`), `py_modules/features/sleep_timer.py:137-139` (release van `_sleep_locked`), en `py_modules/domains/playback/polling.py:526` (`is_active`-behoud).
- **CI-workflows:** `.github/workflows/canary.yml`, `codacy.yml`, `deploy-pages.yml` en `release.yml` zijn schoon (gepinde SHA's, `permissions: contents: read`, `env:`-indirectie, timeouts).
- **Frontend security & config:** Geen nieuwe `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`as any` in productiecode; `vitest.config.ts` heeft drempels verhoogd van 95% naar 100% zonder bestanden uit te sluiten.
- **Nieuwe frontend helpers geverifieerd schoon:** `overlayLyricTimer.ts`, `playlistSmartShuffle.ts`, `DiscoveryNewDropsHeader.tsx`, `OnboardingFooter.tsx`, `DevicesWolHostRow.tsx` en `QamQrLoginPanel.tsx`.
- **AST-scan 43 nieuwe Python-testbestanden:** 0× `except: pass`, 0× `pytest.skip`/`xfail`, 1× `assert True` (WR-10), 3× ambigue `or`-asserties (WR-11, IN-08), 5× `isinstance`-only (WR-12).
