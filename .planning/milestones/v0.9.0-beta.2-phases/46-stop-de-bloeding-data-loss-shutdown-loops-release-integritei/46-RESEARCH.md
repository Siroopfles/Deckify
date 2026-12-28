# Phase 46: Stop de Bloeding — Data-Loss, Shutdown, Loops & Release-Integriteit - Research

**Researched:** 2026-12-15
**Domain:** Bug remediation, RPC contract alignment, React lifecycle/state safety, Steam Deck Pocket Mode & gamepad focus UX, CI/release & secret-scanning hygiene
**Confidence:** HIGH (all 27 items verified directly against the live codebase)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** `setSleepTimer` moet exact uitlijnen tussen `src/core/rpc/playback.ts` en `py_modules/rpc/playback_mixin.py` (zodat `endOfTrack` nooit `shutdown_on_finish` raakt). De Power-Off (`shutdown_on_finish`) toggle in de UI past uitsluitend `shutdown_on_finish` aan op de actieve timer (of bewaart de voorkeur als er geen timer loopt), start nooit stiekem een 30m timer, en laat `end_of_track` volledig intact.
- **D-02:** `restoreProfileBackup` mag `dryRun` nooit doorgeven als `allow_unverified`. `allow_unverified` blijft expliciet en default `False`, en elke preview/dry-run actie mag gegarandeerd niets wegschrijven.
- **D-03:** Pocket Mode ondersteunt dual unlock op Steam Deck: **2s touch-hold** (met `pointerId` + `setPointerCapture`) óf **gamepad `L1+R1` 2s vasthouden** (via bestaande chord-listener / `SteamClient.Input`), plus de bestaande keyboard-fallback. Beide tonen een duidelijke voortgangsbalk.
- **D-04:** Pocket Mode gebruikt een monotone klok (`performance.now()`) en reset hold-progress bij suspend, `visibilitychange`, `blur` en `pointercancel`, zodat een wall-clock jump na sleep/wake nooit een instant unlock triggert.
- **D-05:** `pocketModeActive` wordt expliciet opgenomen in `anyHudVisible`, zodat Gamescope `SetComposition(1)` actief blijft wanneer Pocket Mode aanstaat over games.
- **D-06:** Phase 46 pakt `FE-CORE-10` gericht aan: `startRadio`-argumentvolgorde corrigeren, raw RPC payloads redacteren in `console.warn`, de `AbortSignal`-race oplossen, en een default RPC-timeout toevoegen. De brede migratie van de 131 `invokeOk`-bypasses wordt doorgeschoven naar Phase 48/49 om regressierisico in de stabilisatiefase laag te houden.
- **D-07:** Het in repo-root getrackte `settings.json` wordt uit git verwijderd (`git rm --cached settings.json` — lokale kopie blijft behouden) en toegevoegd aan `.gitignore` samen met `.env.*`, `*.pem` en `*.key` (optioneel een gesanitized `settings.example.json` als documentatie). — **Reversibility:** costly — verandert git-tracking voor alle klonen/branches waar `settings.json` nog lokaal getracked is.
- **D-08:** In `.gitleaks.toml` worden de brede directory-allowlists `^tests/` en `^\.planning/` verwijderd. Alleen specifieke nep-testfixtures/paden of strikte regex-patronen die aantoonbaar geen echte secrets zijn mogen op de allowlist blijven.

### Claude's / Agent's Discretion
- **Backup `dry_run` implementatie (`FE-CORE-04`/`FE-FEAT-07`):** De planner/executor kiest de kleinste veilige wijziging (ofwel een echte read-only `dry_run: bool = False` in `restore_profile_backup` naast `allow_unverified`, ofwel `dryRun` verwijderen uit de aanroep en volledig leunen op `previewProfileBackup`), zolang preview gegarandeerd niets schrijft en `allow_unverified` nooit stilzwijgend `True` wordt.
- **Overige onambigue bugfixes (19 items):** `CORE-02`, `RPC-01`, `DOM-05/06/07`, `FEAT-03`, `FE-CORE-01/02/06`, `APP-01/02/04`, `FE-FEAT-01/06`, `SH-02`, `TEST-01`, `OPS-01`, `OPS-02` volgen direct de root-cause fixes uit het auditrapport zonder openstaande productkeuzes.

### Deferred Ideas (OUT OF SCOPE)
- Volledige migratie van de 131 `invokeOk`-bypasses in `src/core/rpcClient.ts` / `src/core/rpc/*` — doorgeschoven naar Phase 48 / Phase 49.
</user_constraints>

<phase_requirements>
## Phase Requirements

All 27 Phase 46 requirements verified directly against the live repository (line numbers confirmed this session).

| ID | Severity | Exact File & Line(s) | Verified Root Cause & Targeted Fix |
|----|----------|----------------------|------------------------------------|
| **CORE-02** | CRITICAL | `py_modules/core/privacy.py:181-188,270` | Calls `getattr(plugin, "_stop_librespot", None)` but real method on `AudioRpcMixin` (`py_modules/rpc/audio_mixin.py:99`) is `stop_librespot` (no leading underscore). Also clears nonexistent `plugin._tokens = {}` (line 270) instead of `plugin._access_token = None`, `plugin._refresh_token = None` (used in `lifecycle_orchestrator.py:137-138`, `oauth_server.py:94-95,275-276,435-437,471-472,566-567`, `settings_mixin.py:324-325`). Fix: call `stop_librespot` and clear `_access_token`/`_refresh_token` (plus `_token_expires` if present). |
| **RPC-01** | CRITICAL | `py_modules/rpc/ecosystem_mixin.py:60-65` | Lines 63–64 (`self._bt_profile_manager = BluetoothProfileManager(self)` and `self._cutscene_detector = CutsceneDetector(self)`) are **outside** the `if not getattr(self, "_soundtrack_manager", None):` guard, overwriting both managers on every call. Fix: guard each manager individually (`if getattr(self, attr, None) is None:`). |
| **DOM-05** | CRITICAL | `py_modules/domains/library/playlists.py:1232-1336` | (1) Lines 1254–1259: missing `position` still appends `{"uri": uri}` without `"positions"`, causing Spotify DELETE to remove **all** copies of that URI. (2) Lines 1317–1324: `storage.save_cleaner_snapshot(...)` runs **after** the entire DELETE batch loop; failure on batch 2+ causes permanent data loss with no undo snapshot. Fix: require valid non-negative integer `position`, deduplicate `(uri, position)`, and persist the undo snapshot **before** executing DELETE batches (recording/returning `undo_id` even on partial failure). |
| **DOM-06** | CRITICAL | `py_modules/domains/library/playlists.py:1339-1405` | (1) Line 1359: `storage.mark_cleaner_snapshot_restored(clean_undo_id)` runs **before** POST API calls — any network/429/500 failure permanently locks the snapshot as restored. (2) Lines 1363–1367: `removed_items` was saved sorted **descending** by position (`playlists.py:1271`), so restoring appends tracks in reverse order. Fix: restore items in **ascending** position order (inserting at original positions when feasible or sorted ascending), and mark restored only **after** POST succeeds (or revert flag on failure). |
| **DOM-07** | CRITICAL | `py_modules/domains/library/playlists.py:1015-1079` | Lines 1050 & 1060 pass only `{"limit": req_limit, "offset": cur_offset}` without `"market": "from_token"`, and never fetch top-level `snapshot_id` via `GET playlists/{pid}?fields=snapshot_id`. Fix: add `"market": "from_token"` and fetch `snapshot_id` from playlist metadata endpoint before/alongside paging. |
| **FEAT-03** | CRITICAL | `py_modules/features/sleep_timer.py:12-19,164-175` + `py_modules/domains/playback/local_player.py:304` + `py_modules/domains/playback/polling.py:234,286` | `sleep_timer.py:171` computes `monotonic_now() - updated_at` (`CLOCK_BOOTTIME`). `resilience.py:363` writes `monotonic_now()`, but `local_player.py:304` and `polling.py:234,286` write `time.time()` (epoch ~1.76e9). Difference is massively negative and clamped to `0.0`, freezing `remaining_s`. Fix: switch all three `_poll_updated_at = time.time()` writers to `monotonic_now()` (or add a dedicated monotonic field `_poll_updated_monotonic` if any reader expects epoch time). |
| **FE-CORE-01** | CRITICAL | `src/core/rpc/library.ts:106-117`, `py_modules/rpc/library_mixin.py:131-146`, `src/app/modal/DeckifyExpandedModal.tsx:1106-1108`, `src/core/rpcClient.test.ts:354` | TS sends 7 positional args `(playlistId, rangeStart, insertBefore, rangeLength, snapshotId, trackUri, direction)` to Python's 5-arg `reorder_playlist_tracks(self, playlist_id, range_start, insert_before, snapshot_id="", track_uri="")`. Fix: align TS signature, call site (`DeckifyExpandedModal.tsx:1106-1108`), and contract test (`rpcClient.test.ts:354`) to the 5-arg contract. |
| **FE-CORE-02** | CRITICAL | `src/core/rpc/playback.ts:97-102`, `py_modules/rpc/playback_mixin.py:125-138`, `src/app/modal/DeckifyExpandedModal.tsx:1237`, `src/core/rpcClient.test.ts:346` | TS sends `(fromIndex, toIndex, tracks)` (array as 3rd arg) to Python's `(self, from_index, to_index, track_uid="", upcoming_tracks=None)`. `tracks[]` lands in `track_uid`. Fix: align TS signature to `(fromIndex, toIndex, trackUid, upcomingTracks)`, update `DeckifyExpandedModal.tsx:1237` and `rpcClient.test.ts:346`. |
| **FE-CORE-03** | CRITICAL | `src/core/rpc/playback.ts:174-179`, `py_modules/rpc/playback_mixin.py:166-177`, `src/core/rpcClient.test.ts:395` | TS names args `(minutes, endOfTrack, fadeOut)` while Python expects `(minutes, shutdown_on_finish, end_of_track)`. Passing `endOfTrack=true` hits `shutdown_on_finish=True` and shuts down the Steam Deck. Fix (D-01): rename/align TS params to `(minutes, shutdownOnFinish, endOfTrack)` matching Python verbatim. |
| **FE-CORE-04** | CRITICAL | `src/core/rpc/settings.ts:170-176`, `py_modules/rpc/settings_mixin.py:202-211`, `py_modules/features/backup.py:900-916`, `src/core/rpcClient.test.ts:386` | TS names 4th arg `dryRun?: boolean`, while Python expects `allow_unverified: bool = False`. Calling with `dryRun=true` silently bypasses checksum verification and overwrites the profile. Fix (D-02): rename 4th param in `settings.ts` to `allowUnverified: boolean = false` (never map `dryRun` -> `allow_unverified`; rely on `previewProfileBackup` for read-only previews). |
| **FE-CORE-06** | CRITICAL | `src/core/stores/storeFactory.ts:78-89` | `useSyncExternalStore` calls `selector(store.getSnapshot())` inline on every snapshot check with no memoization; selectors returning fresh objects/arrays trigger infinite re-render loops. Fix: cache last `(snapshot, selected)` pair inside the hook (via `useRef` + `Object.is` / shallow equality check) so `getSnapshot` returns a referentially stable value when unchanged. |
| **FE-CORE-10** | HIGH | `src/core/rpc/playback.ts:123-126`, `src/core/rpc/base.ts:120-145`, `src/core/coalesce.ts:119-146` | Scoped per D-06 (131 `invokeOk` bypasses deferred to Phase 48/49): (1) `playback.ts:124` labels tuple `[seedType, seedId, seedName, seedArtist, seedUri]` while Python (`playback_mixin.py:214-222`) expects `(seed_type, seed_id, seed_uri, seed_name, artist_name)` (note: `DeckifyExpandedModal.tsx:907` already passes Python order!). (2) `base.ts:134` logs raw `parsed.issues` containing Valibot `.input` (raw RPC payload, potential secrets). Redact to `{ path, kind, message, expected }`. (3) Add `DEFAULT_RPC_TIMEOUT_MS` timeout wrapper with timer cleanup in `base.ts:invokeValidated`. (4) Harden `withAbortSignal` in `coalesce.ts:119-146` with a `settled` guard and ensure timeout/abort both clean up listeners and ignore late settlements. |
| **APP-01** | CRITICAL | `src/app/modal/DeckifyExpandedModal.tsx:2291-2294` | `useEffect(() => () => { closeModalRef.current?.(); }, [])` unconditionally calls `closeModal()` on unmount, causing double-close / modal state corruption. Fix: remove unconditional unmount `closeModal` call (or guard strictly behind explicit `closedByUser` ref so only runtime state cleanup runs on unmount without invoking `ModalRoot`'s close twice). |
| **APP-02** | CRITICAL | `src/app/modal/DeckifyExpandedModal.tsx:818-828,2591` | `loadLikedTracks` depends on `likedTracksLength`, invalidating the callback on every append and risking stale/duplicate fetches or resetting pagination to offset `0`. Fix: read current length from a ref (`likedTracksLengthRef.current`) instead of putting `likedTracksLength` in `useCallback` deps. |
| **APP-04** | CRITICAL | `src/app/qam/QuickAccessMenu.tsx:1965` | Inline arrow `<QamProfileSwitcher onSwitched={() => void refreshStatus()} />` creates a new function identity on every playback-clock tick, triggering repeated `getProfiles`, `notifyActiveSteamUser`, and listener churn. Fix: memoize `handleProfileSwitched` with `useCallback(..., [refreshStatus])`. |
| **APP-07** | CRITICAL | `src/app/overlay/PocketModeOverlay.tsx:83-121` | Only registers `window.addEventListener("keydown"/"keyup")` for keys `y`/`a`/`b`. No Steam Deck gamepad input -> complete lockout trap without keyboard/touchscreen. Fix (D-03): add dual unlock — 2s touch-hold (`pointerId` + `setPointerCapture`) OR 2s gamepad `L1+R1` hold (via existing chord/input hook), keeping keyboard fallback, both driving the progress ring/bar. |
| **APP-08** | CRITICAL | `src/app/overlay/DeckifyOverlayWrapper.tsx:438-443` | `anyHudVisible` is computed at line 438 and passed to `useGamescopeNotificationComposition(anyHudVisible)` at line 440, **before** `pocketModeActive` is declared at line 443. Gamescope `SetComposition(1)` turns off while Pocket Mode is active over games. Fix (D-05): move `pocketModeActive` state above or keep hook order stable and pass `anyHudVisible || pocketModeActive` to `useGamescopeNotificationComposition`. |
| **APP-09** | CRITICAL | `src/app/overlay/PocketModeOverlay.tsx:4,37-66,141-155` (+ `src/core/time.ts:5-9`) | Note: `nowMs()` in `src/core/time.ts` **already** uses `performance.now()` (fallback `Date.now()`). However `PocketModeOverlay.tsx` lacks: (1) `pointerId` tracking + `setPointerCapture`/`releasePointerCapture` on pointer down/up/cancel, (2) reset listeners for `visibilitychange`, `blur`, and suspend/wake delta jumps (e.g. if tick delta > 500ms, call `stopHold()`). Fix (D-04): add all of these so sleep/wake never causes instant unlock. |
| **FE-FEAT-01** | CRITICAL | `src/features/library/PlaylistCleanerModal.tsx:54-88,198-211` | Lines 64 & 81 use `position: Number(entry.position ?? 0)` fallback — missing position silently targets **track #0** for deletion! And `selectedItems` (lines 198–211) does not deduplicate `(uri, position)`. Fix: validate `Number.isInteger(rawPos) && rawPos >= 0` (exclude/mark non-removable items with missing/invalid position) and deduplicate `selectedItems` by `${position}:${uri}`. |
| **FE-FEAT-06** | CRITICAL | `src/features/onboarding/OnboardingWizardModal.tsx:248-277` | `OnboardingWizardModal` renders a bare fixed `<div>` + `<Focusable>` with no focus trap, no initial focus, and no `onCancelButton`/`Escape` handler (complete gamepad trap on Steam Deck). Fix: add initial focus on mount, `Escape` / `vgp_oncancel` cancel/close handler, and focus containment/restoration matching `PlaylistCleanerModal` (`useCleanerFocusRestore` pattern). |
| **FE-FEAT-07** | CRITICAL | `src/features/settings/BackupManagerCard.tsx:595-613` + `src/core/rpc/settings.ts:170-176` | Companion UI item to `FE-CORE-04`. `BackupManagerCard.tsx:613` already passes `opts.allowUnverified`, while `settings.ts:174` names it `dryRun`. Aligning `settings.ts` to `allowUnverified` (default `false`) ensures callers never accidentally bypass checksum verification. |
| **FE-FEAT-08** | CRITICAL | `src/features/settings/settingsCards.tsx:1782-1806` | Companion UI item to `FE-CORE-03`. Line 1793–1794: `const remaining = activeTimer?.active ? Math.ceil((activeTimer.remaining_seconds || 0) / 60) : 30; await rpcClient.setSleepTimer(remaining, !shutdownOnFinish, false);`. Clicking the Power-Off toggle when no timer is active silently starts a 30-minute power-off timer; clicking it during End-of-Track destroys `end_of_track`. Fix (D-01): preserve `end_of_track` when active, and store a local/setting preference instead of starting a 30m timer when inactive. |
| **SH-02** | CRITICAL | `src/i18n/index.ts:315-355` | `t` (line 339), `plural` (line 342), and the returned object (line 348) are recreated on every render, causing infinite RPC/listener loops in consumers like `QamProfileSwitcher` and invalidating `useCallback` deps across the app. Fix: wrap `t`, `plural`, and the returned object in `useCallback`/`useMemo` keyed on `[locale]` (and stable refs/setters). |
| **TEST-01** | CRITICAL | `tests/unit/test_codegen_contracts.py:52-75` | Line 56 calls `codegen.write_all()` on `ROOT` **before** running `scripts/codegen.py --check`, silently overwriting any drift and masking failures. Fix: remove line 56 (`codegen.write_all()` on `ROOT`) so `--check` actually verifies the committed workspace files; keep `codegen.write_all(root=tmp_root)` only inside `tempfile.TemporaryDirectory()`. |
| **OPS-01** | CRITICAL | `.github/workflows/release.yml:169-219` | Line 177 runs `git checkout -B main origin/main` inside `Commit CHANGELOG.md back to main` and never switches back to the release tag before `Assemble release archives and checksums` (lines 189–218) and `Attest SLSA build provenance` (lines 220–226). Releases package and SLSA-attest untested `origin/main` code instead of the tag. Fix: move the CHANGELOG commit step **after** packaging/attestation/release (or commit in a temporary `git worktree`), so the tagged checkout is never mutated before packaging. |
| **OPS-02** | CRITICAL | `stryker.config.json:6` | References nonexistent `"src/utils/playback.ts"` (file was moved to `"src/shared/utils/playback.ts"`, confirmed `Test-Path` = `True` / `False`). Fix: update line 6 to `"src/shared/utils/playback.ts"`. |
| **OPS-07** | HIGH | `.gitleaks.toml:9,11`, `.gitignore:22`, repo-root `settings.json` | (1) `.gitleaks.toml` has broad allowlists `'''^tests/'''` (line 9) and `'''^\.planning/'''` (line 11). (2) `settings.json` is tracked in git (`git ls-files -- settings.json` returned `settings.json`, currently modified). (3) `.gitignore:22` only lists `.env`, missing `.env.*`, `*.pem`, `*.key`, and `settings.json`. Fix (D-07, D-08): `git rm --cached settings.json`, add `settings.json`, `.env.*`, `*.pem`, `*.key` to `.gitignore`, and remove the broad `^tests/` and `^\.planning/` allowlists from `.gitleaks.toml` (replacing only with narrow file/regex allowlists if any real test fixture triggers gitleaks). |
</phase_requirements>

## Summary

Phase 46 ("Stop de Bloeding") addresses 27 high-severity audit findings spanning destructive RPC contract mismatches, permanent playlist data loss, sleep timer clock-domain mismatch, React infinite render/RPC loops, Steam Deck lockout traps, and CI/release integrity failures. Every single finding was independently verified in the live repository this session with exact file paths, line numbers, and signatures.

A notable finding during research: `ROADMAP.md` does not currently have a detailed `### Phase 46:` section (only the milestone summary list exists), and `src/core/time.ts` already implements `nowMs()` using `performance.now()` (with `Date.now()` fallback), meaning `APP-09` specifically needs pointer capture (`pointerId` + `setPointerCapture`/`releasePointerCapture`) and `visibilitychange`/`blur`/suspend-delta resets rather than replacing `nowMs()`. Similarly, for `FE-CORE-10`, `DeckifyExpandedModal.tsx:907` already calls `rpcClient.startRadio` in Python's argument order — only the TypeScript tuple labels in `src/core/rpc/playback.ts:124` are reversed.

**Primary recommendation:** Group implementation into 4 tight, low-blast-radius waves: (1) Backend data-loss, shutdown & clock fixes (`CORE-02`, `RPC-01`, `DOM-05/06/07`, `FEAT-03`), (2) RPC contract alignments & `rpcClient` hardening (`FE-CORE-01/02/03/04/10`, `FE-FEAT-07/08`), (3) React loop & Steam Deck lockout/UX fixes (`FE-CORE-06`, `SH-02`, `APP-01/02/04/07/08/09`, `FE-FEAT-01/06`), and (4) CI/release/test/repo hygiene (`TEST-01`, `OPS-01`, `OPS-02`, `OPS-07`).

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| `factory_reset` engine stop & RAM token wipe (`CORE-02`) | API / Backend (`py_modules/core/privacy.py`) | — | Owns process lifecycle and in-memory auth state |
| Manager singletons (`RPC-01`) | API / Backend (`py_modules/rpc/ecosystem_mixin.py`) | — | Owns plugin-scoped service lifecycle |
| Playlist cleaner scan/clean/undo (`DOM-05/06/07`) | API / Backend (`py_modules/domains/library/playlists.py`) | Browser / Client (`PlaylistCleanerModal.tsx` for `FE-FEAT-01`) | Backend guarantees atomicity/undo safety; UI guards invalid positions |
| Sleep timer monotonic clock & RPC contract (`FEAT-03`, `FE-CORE-03`, `FE-FEAT-08`) | API / Backend (`sleep_timer.py`, `polling.py`, `local_player.py`) | Browser / Client (`playback.ts`, `settingsCards.tsx`) | Backend owns monotonic timer; frontend aligns contract & toggle UX |
| Backup restore contract (`FE-CORE-04`, `FE-FEAT-07`) | Browser / Client (`settings.ts`, `BackupManagerCard.tsx`) | API / Backend (`backup.py`, `settings_mixin.py`) | `allow_unverified` must remain explicit and default `False` |
| Store & i18n memoization (`FE-CORE-06`, `SH-02`, `APP-01/02/04`) | Browser / Client (`storeFactory.ts`, `i18n/index.ts`, modal/QAM) | — | Prevents React render loops and RPC storms |
| Pocket Mode dual unlock & Gamescope composition (`APP-07/08/09`) | Browser / Client (`PocketModeOverlay.tsx`, `DeckifyOverlayWrapper.tsx`) | SteamOS / Gamescope | Must remain unlockable via gamepad/touch and keep composition enabled |
| Onboarding focus trap & cancel (`FE-FEAT-06`) | Browser / Client (`OnboardingWizardModal.tsx`) | — | SteamOS GamepadUI requires initial focus, containment, and cancel |
| Release pipeline, mutation gate, codegen check, gitleaks (`TEST-01`, `OPS-01/02/07`) | CI / Repo Hygiene | — | Ensures tagged releases match tested source and secrets aren't committed/hidden |

## Code-Level Findings & Pitfalls

### Backend Pitfalls
- **`CORE-02` (`py_modules/core/privacy.py:181,270`):** Only `stop_librespot` exists on `AudioRpcMixin` (`py_modules/rpc/audio_mixin.py:99`). Clearing `plugin._tokens` is a dead no-op; real in-memory attributes are `plugin._access_token` and `plugin._refresh_token` (`py_modules/core/lifecycle_orchestrator.py:137-138`, `py_modules/integrations/spotify/oauth_server.py:94-95`).
- **`FEAT-03` (`py_modules/core/resilience.py:363` vs `polling.py:234,286` vs `local_player.py:304`):** Do NOT mix `time.time()` and `CLOCK_BOOTTIME` in `_poll_updated_at`. Before switching `polling.py` / `local_player.py` to `monotonic_now()`, check whether any test or UI consumer expects `_poll_updated_at` to be epoch seconds. If any does, add `_poll_updated_monotonic = monotonic_now()` and update `sleep_timer.py` to read it.
- **`DOM-05/06/07` (`py_modules/domains/library/playlists.py`):** Spotify's DELETE endpoint treats an item object without `"positions"` as "delete ALL occurrences of this URI". And `save_cleaner_snapshot` MUST be persisted before the first DELETE request, while `mark_cleaner_snapshot_restored` MUST NOT permanently lock the snapshot if the POST restore fails.

### Frontend & Contract Pitfalls
- **Updating `src/core/rpcClient.test.ts`:** Lines 346 (`reorder_queue_track`), 354 (`reorder_playlist_tracks`), 386 (`restore_profile_backup`), and 395 (`set_sleep_timer`) currently assert the **broken** signatures! They MUST be updated in the same commit as the RPC wrappers.
- **Updating `DeckifyExpandedModal.tsx` call sites:** Both `handleReorderPlaylistTrack` (`line 1106`) and `handleReorderQueueTrack` (`line 1237`) call the old broken signatures. Update them alongside `src/core/rpc/library.ts` and `src/core/rpc/playback.ts`.
- **Hook slot stability in `DeckifyOverlayWrapper.tsx:442`:** Notice the comment `// Phase 44 hooks placed after existing hooks to preserve slot stability`. When fixing `APP-08` (D-05), pass `anyHudVisible || pocketModeActive` to `useGamescopeNotificationComposition` while keeping React hook call order identical across renders (do not conditionally call hooks!).
- **`PocketModeOverlay.tsx` + `APP-09` (D-04):** `src/core/time.ts:5-9` already uses `performance.now()`. Still add a tick-jump guard (`delta > 500ms` -> `stopHold()`), `document.visibilitychange`, and `window.blur` listeners, plus `pointerId` tracking with `setPointerCapture`/`releasePointerCapture` inside `try/catch` (synthetic events in unit tests may lack `setPointerCapture`).
- **`FE-CORE-10` redaction (`src/core/rpc/base.ts:134`):** Valibot `BaseIssue` objects include `.input` containing the full raw RPC response payload. Never pass raw `parsed.issues` to `console.warn`. Map each issue to safe metadata only (`path`, `kind`, `expected`, `message`).

### CI & Repo Hygiene Pitfalls
- **`OPS-01` (`.github/workflows/release.yml:177`):** `git checkout -B main origin/main` mutates the working tree before `Assemble release archives and checksums`. Moving the changelog commit step **after** `Attest SLSA build provenance` and `softprops/action-gh-release` (or using `git worktree add`) guarantees the packaged artifact and SLSA provenance always match the exact tagged commit.
- **`OPS-07` (`settings.json`):** Running `git rm --cached settings.json` leaves the user's local copy untouched while stopping git tracking. Note `settings.json` currently has local unstaged modifications (`M settings.json`).

## Validation Architecture

### Detected Runtime & Tooling (Verified This Session)
| Tool | Available | Version | Note |
|------|-----------|---------|------|
| `python` | ✗ (Windows Store stub) | — | Use `py` on Windows |
| `py -m pytest` | ✓ | `pytest 8.2.2` | Canonical Python test runner |
| `node` | ✓ | `v25.1.0` | Bundling & CDP scripts |
| `pnpm` | ✓ | `10.28.0` | Package manager & scripts |
| `scripts/run_mutation_gates.py` | ✓ | exists | Mutation gate config checker |

### Test Commands
- **Frontend unit/integration:** `pnpm test` (`vitest run`)
- **Frontend lint:** `pnpm lint` (`eslint src/`)
- **Frontend typecheck:** `pnpm typecheck` (`tsc --noEmit`)
- **Frontend build:** `pnpm build` (`rollup -c`)
- **Codegen drift check:** `pnpm codegen:check`
- **Python unit & contract tests (Windows):** `py -m pytest tests/unit tests/contract`
- **Python full suite (Windows):** `py -m pytest tests`
- **Targeted Python tests:**
  - `py -m pytest tests/unit/test_codegen_contracts.py -x` (`TEST-01`)
  - `py -m pytest tests/unit/test_playlist_cleaner.py -x` (`DOM-05/06/07`)
  - `py -m pytest tests/unit/test_backup.py -x` (`FE-CORE-04`, `FE-FEAT-07`)
  - `py -m pytest tests/unit/test_features.py -x` (`FEAT-03`)
  - `py -m pytest tests/unit/test_logging_redaction.py -x` (`FE-CORE-10` reference pattern)
- **Targeted Frontend tests:**
  - `pnpm test -- src/core/rpcClient.test.ts` (`FE-CORE-01..04`, `FE-CORE-10`)
  - `pnpm test -- src/app/overlay/PocketModeOverlay.test.tsx src/app/overlay/DeckifyOverlayWrapper.test.tsx` (`APP-07/08/09`)
  - `pnpm test -- src/app/modal/DeckifyExpandedModal.test.tsx src/app/qam/QuickAccessMenu.test.tsx` (`APP-01/02/04`)
  - `pnpm test -- src/features/settings/SettingsTab.test.tsx` (`FE-FEAT-07/08`)
- **Mutation gate config check:** `py scripts/run_mutation_gates.py --check-config` (`OPS-02`)
- **Live Steam Machine verification (after deploy if needed):**
  - `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build`
  - `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` for GamepadUI/Pocket Mode/Onboarding UI checks.

### Existing Test Infrastructure Gaps / Required Updates
- Existing tests to **update**: `src/core/rpcClient.test.ts` (lines 346, 354, 386, 395), `tests/unit/test_codegen_contracts.py` (line 56).
- New targeted tests to **add**:
  - `CORE-02`: `factory_reset` calls `stop_librespot` and clears `_access_token` / `_refresh_token`.
  - `RPC-01`: repeated `_get_soundtrack_manager()` calls preserve `_bt_profile_manager` and `_cutscene_detector` identity.
  - `DOM-05/06/07`: missing `position` rejected, snapshot saved pre-DELETE, failed restore leaves snapshot retryable, ascending restore order, `market=from_token` + `snapshot_id` fetched.
  - `FEAT-03`: end-of-track worker advances elapsed time with `polling.py` / `local_player.py` updates (same monotonic clock domain).
  - `FE-CORE-06`: derived object selector in `createStoreHook` returns referentially stable output (no infinite loop).
  - `SH-02`: `useTranslation()` returns stable `t` and `plural` refs across re-renders with unchanged locale.
  - `FE-CORE-10`: `console.warn` does not contain raw RPC payload fields; RPC timeout triggers rejection; `AbortSignal` cleans up cleanly.
  - `FE-FEAT-06`: `OnboardingWizardModal` focuses first control on mount and handles `Escape` / cancel.

## Security Domain (ASVS L3 Considerations)

| Category | Relevant Phase 46 Items | Control / Threat Mitigation |
|----------|------------------------|-----------------------------|
| **V2/V3 Session & Credentials** | `CORE-02`, `OPS-07` (D-07, D-08) | Clear OAuth tokens (`_access_token`, `_refresh_token`) from RAM on `factory_reset`; untrack `settings.json`, ignore `.env.*`/`*.pem`/`*.key`, remove broad gitleaks allowlists so secrets in `tests/` or `.planning/` are scanned. |
| **V5 Integrity & Input Validation** | `FE-CORE-04`, `FE-FEAT-07` (D-02), `DOM-05`, `FE-FEAT-01` | Never alias `dryRun` to `allow_unverified`; keep checksum verification enabled by default; reject missing/invalid track `position` before Spotify DELETE to prevent unintended mass deletion. |
| **V7 Error Handling & Logging** | `FE-CORE-10` (D-06) | Redact Valibot `.input` raw RPC payloads from `console.warn` so tokens, profile settings, or secrets are never emitted to CEF console logs. |
| **V14 Build & Supply Chain** | `OPS-01`, `OPS-02`, `TEST-01` | Ensure release workflow packages and SLSA-attests the **exact** tagged commit (never `origin/main` after `git checkout -B`); ensure codegen drift check does not self-overwrite before checking; keep Stryker mutation path valid. |

## Open Questions (RESOLVED)

1. **External readers of `_poll_updated_at`:** **RESOLVED** — Grep confirmed only `resilience.py:363` (`monotonic_now()`), `local_player.py:304` (`time.time()`), and `polling.py:234,286` (`time.time()`) write `_poll_updated_at`, and only `sleep_timer.py:164` reads it (using `monotonic_now()`). Addressed directly in Plan `46-01` Task 3 (`FEAT-03`).
2. **`ROADMAP.md` missing `### Phase 46:` detail block:** **RESOLVED** — Plans `46-01` through `46-05` derive authoritative scope from `REQUIREMENTS.md:9-38` and `46-CONTEXT.md`.
3. **Existing `settings.json` local changes:** **RESOLVED** — Plan `46-04` Task 2 (`OPS-07`, per D-07) runs `git rm --cached settings.json` so the local copy stays on disk and verifies `pathlib.Path('settings.json').exists()` in `<verify>`.

## Metadata

**Confidence breakdown:**
- Backend items (`CORE-02`, `RPC-01`, `DOM-05/06/07`, `FEAT-03`): HIGH — read exact source lines this session
- Frontend/RPC items (`FE-CORE-01..04/06/10`, `APP-01/02/04/07/08/09`, `FE-FEAT-01/06/07/08`, `SH-02`): HIGH — read exact source lines this session
- CI/Test/Ops items (`TEST-01`, `OPS-01/02/07`): HIGH — verified via file reads, `git ls-files`, and `Test-Path`

**Research date:** 2026-12-15
**Valid until:** 2026-12-22 (fast-moving active remediation phase)
