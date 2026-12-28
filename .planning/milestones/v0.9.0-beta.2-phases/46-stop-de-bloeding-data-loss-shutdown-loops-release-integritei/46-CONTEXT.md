# Phase 46: Stop de Bloeding — Data-Loss, Shutdown, Loops & Release-Integriteit - Context

**Gathered:** 2026-12-15
**Status:** Ready for planning

<domain>
## Phase Boundary

Stop de meest destructieve audit-bevindingen (27 items uit `Deckify Complete Audit Report.md`):
- Destructieve RPC-contractswaps (`setSleepTimer`, `restoreProfileBackup`, `reorderPlaylistTracks`, `reorderQueueTrack`, `startRadio`)
- Permanent dataverlies & crashes in `factory_reset()`, `_get_soundtrack_manager()`, `clean_playlist_tracks`/`undo_playlist_clean`/`scan_playlist_issues`, en `sleep_timer` clock-domein mismatch
- Oneindige re-render/RPC-loops (`createStoreHook`, `useTranslation`, `onSwitched`, `loadLikedTracks`, `closeModal`)
- Lockout- en UX-traps in Pocket Mode (`APP-07/08/09`) en PlaylistCleaner/Onboarding focus-trap/cancel (`FE-FEAT-06`)
- Release- en CI-integriteit (`release.yml`, `stryker.config.json`, `test_codegen_contracts.py`, `.gitleaks.toml`, getrackt `settings.json`, `.gitignore`)

Nieuwe features en de 131 `invokeOk`-migraties vallen buiten deze fase (worden in Phase 48/49 opgepakt).

</domain>

<decisions>
## Implementation Decisions

### Sleep Timer & Backup Restore contracten (`FE-CORE-03`, `FE-CORE-04`, `FE-FEAT-07`, `FE-FEAT-08`)
- **D-01:** `setSleepTimer` moet exact uitlijnen tussen `src/core/rpc/playback.ts` en `py_modules/rpc/playback_mixin.py` (zodat `endOfTrack` nooit `shutdown_on_finish` raakt). De Power-Off (`shutdown_on_finish`) toggle in de UI past uitsluitend `shutdown_on_finish` aan op de actieve timer (of bewaart de voorkeur als er geen timer loopt), start nooit stiekem een 30m timer, en laat `end_of_track` volledig intact.
- **D-02:** `restoreProfileBackup` mag `dryRun` nooit doorgeven als `allow_unverified`. `allow_unverified` blijft expliciet en default `False`, en elke preview/dry-run actie mag gegarandeerd niets wegschrijven.

### Pocket Mode unlock & Steam Deck gamepad-UX (`APP-07`, `APP-08`, `APP-09`)
- **D-03:** Pocket Mode ondersteunt dual unlock op Steam Deck: **2s touch-hold** (met `pointerId` + `setPointerCapture`) óf **gamepad `L1+R1` 2s vasthouden** (via bestaande chord-listener / `SteamClient.Input`), plus de bestaande keyboard-fallback. Beide tonen een duidelijke voortgangsbalk.
- **D-04:** Pocket Mode gebruikt een monotone klok (`performance.now()`) en reset hold-progress bij suspend, `visibilitychange`, `blur` en `pointercancel`, zodat een wall-clock jump na sleep/wake nooit een instant unlock triggert.
- **D-05:** `pocketModeActive` wordt expliciet opgenomen in `anyHudVisible`, zodat Gamescope `SetComposition(1)` actief blijft wanneer Pocket Mode aanstaat over games.

### `rpcClient` hardening scope (`FE-CORE-10`)
- **D-06:** Phase 46 pakt `FE-CORE-10` gericht aan: `startRadio`-argumentvolgorde corrigeren, raw RPC payloads redacteren in `console.warn`, de `AbortSignal`-race oplossen, en een default RPC-timeout toevoegen. De brede migratie van de 131 `invokeOk`-bypasses wordt doorgeschoven naar Phase 48/49 om regressierisico in de stabilisatiefase laag te houden.

### Repo- & Gitleaks-hygiëne (`OPS-01`, `OPS-07`)
- **D-07:** Het in repo-root getrackte `settings.json` wordt uit git verwijderd (`git rm --cached settings.json` — lokale kopie blijft behouden) en toegevoegd aan `.gitignore` samen met `.env.*`, `*.pem` en `*.key` (optioneel een gesanitized `settings.example.json` als documentatie). — **Reversibility:** costly — verandert git-tracking voor alle klonen/branches waar `settings.json` nog lokaal getracked is.
- **D-08:** In `.gitleaks.toml` worden de brede directory-allowlists `^tests/` en `^\.planning/` verwijderd. Alleen specifieke nep-testfixtures/paden of strikte regex-patronen die aantoonbaar geen echte secrets zijn mogen op de allowlist blijven.

### Claude's / Agent's Discretion
- **Backup `dry_run` implementatie (`FE-CORE-04`/`FE-FEAT-07`):** De planner/executor kiest de kleinste veilige wijziging (ofwel een echte read-only `dry_run: bool = False` in `restore_profile_backup` naast `allow_unverified`, ofwel `dryRun` verwijderen uit de aanroep en volledig leunen op `previewProfileBackup`), zolang preview gegarandeerd niets schrijft en `allow_unverified` nooit stilzwijgend `True` wordt.
- **Overige onambigue bugfixes (19 items):** `CORE-02`, `RPC-01`, `DOM-05/06/07`, `FEAT-03`, `FE-CORE-01/02/06`, `APP-01/02/04`, `FE-FEAT-01/06`, `SH-02`, `TEST-01`, `OPS-01`, `OPS-02` volgen direct de root-cause fixes uit het auditrapport zonder openstaande productkeuzes.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Audit & Requirements
- `Deckify Complete Audit Report.md` — Bronrapport met alle 272 bevindingen (Phase 46 dekt 27 items)
- `.planning/REQUIREMENTS.md` — Phase 46 sectie (regels 9–38) met exacte ID's en omschrijvingen
- `.planning/ROADMAP.md` — Milestone `v0.9.0-beta.2` en Phase 46–51 indeling

### Backend & RPC Contracts
- `py_modules/rpc/playback_mixin.py` — `set_sleep_timer` signature en sleep timer RPC's
- `py_modules/rpc/settings_mixin.py` — `restore_profile_backup` signature (`allow_unverified`)
- `py_modules/features/backup.py` — `BackupManager.restore_profile_backup` (rond regel 900)
- `src/core/rpc/playback.ts` — Frontend playback RPC calls (`setSleepTimer`, `startRadio`, etc.)
- `src/core/rpc/settings.ts` — Frontend settings/backup RPC calls (`restoreProfileBackup`)
- `src/core/rpcClient.ts` — Centrale RPC-client met logging, AbortSignal en timeouts

### CI, Security & Repo Hygiene
- `.gitleaks.toml` — Brede `^tests/` en `^\.planning/` allowlists
- `.github/workflows/release.yml` — `git checkout -B main origin/main` bug (`OPS-01`)
- `stryker.config.json` — Verouderd pad `src/utils/playback.ts` (`OPS-02`)
- `settings.json` — Runtime settings file in repo-root (`OPS-07`)
- `.gitignore` — Ontbrekende `.env.*`, `*.pem`, `*.key`, `settings.json`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/core/pluginRuntime.tsx` / bestaande gamepad chord-listener voor `L1+R1` Pocket Mode unlock-hold
- `py_modules/features/backup.py` voor veilige restore/preview-logica
- `src/core/rpcClient.ts` als enige bridge naar `Plugin` RPC-methodes (geen directe `callable()` calls buiten `rpcClient.ts`)

### Established Patterns
- Pure-stdlib Python backend, UID 1000 `deck` split, CEF CSP Base64 proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire-isolatie
- Backend RPC-methodes retourneren gestructureerde dicts en mogen nooit het event loop blokkeren of laten crashen
- Frontend UI gebruikt `@decky/ui` focus/navigation primitives en `flow-children="horizontal"` voor horizontale groepen

### Integration Points
- `py_modules/rpc/playback_mixin.py` <-> `src/core/rpc/playback.ts`
- `py_modules/rpc/settings_mixin.py` <-> `src/core/rpc/settings.ts`
- `.gitleaks.toml` / `.gitignore` / `.github/workflows/release.yml` / `stryker.config.json`

</code_context>

<specifics>
## Specific Ideas

- Houd de wijzigingen in Phase 46 scherp gericht op het stoppen van de bloeding (minimale blast radius). Grote contract-/schema-unificaties en bulk-migraties horen in Phase 48 en 49.

</specifics>

<deferred>
## Deferred Ideas

- Volledige migratie van de 131 `invokeOk`-bypasses in `src/core/rpcClient.ts` / `src/core/rpc/*` — doorgeschoven naar Phase 48 / Phase 49.

</deferred>

---

*Phase: 46-Stop de Bloeding — Data-Loss, Shutdown, Loops & Release-Integriteit*
*Context gathered: 2026-12-15*
