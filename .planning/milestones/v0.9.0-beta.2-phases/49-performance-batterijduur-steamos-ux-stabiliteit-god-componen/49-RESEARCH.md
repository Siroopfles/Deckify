# Phase 49: Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits - Research

**Researched:** 2026-12-20
**Domain:** React 19 / Decky Loader / SteamOS CEF frontend performance & god-component refactoring; Python 3.11+ asyncio / D-Bus MPRIS / PipeWire / Spotify Web API backend hardening
**Confidence:** HIGH (all file paths, line counts, root causes, and test infrastructure verified directly in the live repository)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Eén Fase 49 met strikte prioriteitswaves: eerst alle 13 CRITICAL items (`INT-04..09`, `FE-CORE-05`, `APP-05/06/10`, `FE-FEAT-03/04/05`, `SH-01`), daarna de IPC-/batterij-stormfixes en HIGH-items, vervolgens MEDIUM-items (`CORE`, `RPC`, `INT`, `DOM`, `FEAT`, `FE-CORE`, `APP`, `FE-FEAT`, `SH`), daarna de god-component splits, en als laatste de LOW-items.
- **D-02:** `P46-FU-01` (snapshot-update API in `storage` zodat een mid-batch DELETE-fout in `clean_playlist_tracks` niet-verwijderde items uit de opgeslagen undo-snapshot trimt) wordt meegenomen in de `DOM`/library-wave.
- **D-03:** De ontbrekende `### Phase 49:` detailsectie wordt toegevoegd aan `.planning/ROADMAP.md` zodat alle GSD-tools Fase 49 volledig kunnen parsen en routeren.
- **D-04:** De grote UI-/god-files uit de audit (`src/index.tsx`, `src/components/DeckifyExpandedModal.tsx`, `SettingsTab`/features) worden in Fase 49 opgesplitst in logische domeinmodules met backwards-compatible re-export barrels zodat bestaande imports en tests intact blijven. — **Reversibility:** costly — verplaatst veel componenten en state-grenzen tussen bestanden.
- **D-05:** Nieuwe opgesplitste domeinmodules hanteren een zachte richtlijn van ~400–700 regels per bestand, zonder kunstmatige micro-files.
- **D-10:** Voor de backend-monoliths uit `monolith-decomposition-inventory.md` (`py_modules/cdp_bridge.py`, `main.py`, `py_modules/rpc_library.py`, `py_modules/rpc_playback.py`, `py_modules/mpris.py`): controleer tijdens planning welke bestanden nog >700 regels zijn en splits alleen wat nog echt te groot is (met re-export compatibiliteit).
- **D-06:** Combineer **leaf-component isolatie** én **adaptieve throttle** voor hoogfrequente hooks:
  - `usePlaybackClock`, `useSpectrumBands` en `voiceLevel` worden verplaatst naar leaf-components zodat `root`, `QAM`, `DeckifyExpandedModal` en `SettingsTab` niet meer op elke tick re-renderen.
  - `useSpectrumBands` en `voiceLevel` gebruiken adaptieve throttling (normaal op netstroom/TV, lager op batterij/eco, en 0 Hz zodra visualizer/overlay uit of verborgen is).
  - `usePlaybackClock` gebruikt leaf-isolatie met `1 Hz` tekst-updates en soepele balk-interpolatie.
- **D-07:** Canvas `<video>` wordt gepauzeerd en `backdropFilter: blur` wordt uitgeschakeld bij pauze, `opacity: 0`, verborgen view of eco-mode. De 500ms `SetComposition(1)` IPC-loop stopt zodra de overlay idle of verborgen is (`APP-10`, `APP-23`).
- **D-08:** Strikte no-hijack regel voor `findLocalDeckDevice` (`APP-16`): mag nooit terugvallen op een willekeurig ander actief Spotify Connect-apparaat (TV/telefoon). Als het lokale Steam Deck-apparaat ontbreekt, toont Deckify een duidelijke melding in plaats van playback te kapen.
- **D-09:** Verificatie van Fase 49 combineert geautomatiseerde Vitest/pytest/build-checks met uitbreiding van de modulaire CDP-tests (`scripts/cdp-tests/`) en rate-limit-veilige live verificatie op de Steam Machine (zonder zware Spotify Web API-polls).
- **D-11:** Harde bovengrens voor `pactl`-volume is **100%** (`DOM-20`) — voorkomt clipping en speaker-/gehoorpieken.
- **D-12:** Lyrics karaoke en romanisatie werken **tegelijk** (`APP-20`): karaoke-highlight op de hoofdlijn met romanisatie eronder; karaoke mag romanisatie niet langer onderdrukken.
- **D-13:** Notificatie-deduplicatie (`FE-CORE-19`): elk event gaat via **maximaal één kanaal** (nooit tegelijk toast én silent banner voor hetzelfde event), én het voorkeurskanaal is per meldingstype configureerbaar in Instellingen (met zinnige default).
- **D-14:** Multi-gamepad handling (`SH-01` / `INT-19`): controller-ID wordt per event gevolgd — de laatste actieve controller mag activeren, maar een andere controller reset lopende triggers/states nooit.
- **D-15:** `Add Account` (`APP-05`) hergebruikt de bestaande OAuth QR-modal voor de multi-account auth-flow en gooit `landing_url` niet meer weg.
- **D-16:** Destructieve acties in SafeMode-reset en Storage Voice-model verwijdering (`FE-FEAT-19`) krijgen altijd een bevestigingsmodal met standaardfocus op de veilige knop (`Cancel`).
- **D-17:** LRCLIB krijgt een **eigen circuit breaker** (`INT-30`, `DOM-29`) los van de Spotify Web API breaker zodat een LRCLIB 429 Spotify niet blokkeert (en omgekeerd). EQ-only gameprofielen zonder playlists negeren de dode `"pause"`-optie en gebruiken `keep_playing` (`FEAT-23`).

### the agent's Discretion
- Exacte submodule-namen binnen de re-export barrels bij de god-component splits (zolang de ~400–700 regel richtlijn wordt gevolgd).
- Specifieke throttle-frequenties voor batterij/eco binnen `useSpectrumBands` en `voiceLevel` (bijv. 30–60 Hz AC/TV vs. ~15 Hz batterij).

### Deferred Ideas (OUT OF SCOPE)
- Testsuite-herbouw, verwijderen van test-theater, coverage gates en docs/site-sync horen bij **Phase 50**.
- Definitieve afsluiting van `v0.9.0-beta.1` deferred UAT/verificatie en playback-geblokkeerde UAT hoort bij **Phase 51** (of zodra actieve Spotify-playback zonder 429 beschikbaar is).
</user_constraints>

<phase_requirements>
## Phase Requirements

| Domain | IDs | Count | Research Support |
|---|---|---:|---|
| Core backend | `CORE-06`, `CORE-08`, `CORE-10` | 3 | Circuit breaker overflow, `require_conn()` TOCTOU lock, `_uninstall` `TaskSupervisor` shutdown |
| RPC mixins | `RPC-08..10` | 3 | Offload blocking I/O in `SettingsRpcMixin`, validate `sink_key`, prune unused `# noqa: F401` boilerplate |
| Integrations | `INT-04..09`, `INT-12..13`, `INT-19..20`, `INT-23`, `INT-25..28`, `INT-30..41` | 26 | Verified `_CACHE_LOCK` shadow (`client.py:70,426`), MPRIS `dbus_wire.py`/`service.py`, Triton bits, VDF parser, CDP races, LRCLIB own breaker |
| Domains | `DOM-08..09`, `DOM-12`, `DOM-14..15`, `DOM-17..37` | 26 | Suspend/resume, process monitor, `playlists.py`/`discovery.py`/`catalog.py`, `volume.py` 100% clamp (D-11), polling/radio/FSM |
| Features | `FEAT-12`, `FEAT-14..15`, `FEAT-17`, `FEAT-20..30` | 15 | `stats.py`, `sleep_timer.py`, `cutscene.py`, `spectrum.py`, `dock.py`, `eco.py`, `bluetooth_profiles.py`, `local_music/`, `romanize.py`, `soundtrack.py` (D-17) |
| Frontend core | `FE-CORE-05`, `FE-CORE-07..09`, `FE-CORE-11..16`, `FE-CORE-18..22`, `FE-CORE-24`, `FE-CORE-26..28` | 19 | Verified `steamMenu.tsx:174-216` dispose leak, `themeBus`, `parseLrc`, notification dedup (D-13), chords |
| App surfaces | `APP-05..06`, `APP-10..21`, `APP-23..24`, `APP-26..29` | 20 | Verified `AccountsCard.tsx:306,319`, `TvSplitView.tsx:147,889`, `DeckifyOverlayWrapper.tsx:47`, `DeckifyOverlay.tsx:307,517`, `QuickAccessMenu.tsx:2239`, `findLocalDeckDevice` (D-08) |
| Frontend features | `FE-FEAT-03..05`, `FE-FEAT-10..25` | 19 | Verified `ArtistsTab.tsx:116`, `LyricsTab.tsx:593`, `lyricsParsing.ts:41`, `NowPlayingTab.tsx:1019`, `SearchTab.tsx:1529`, `StorageDashboardCard.tsx:298`, `SafeModeRecoveryCard.tsx` |
| Shared hooks/UI | `SH-01`, `SH-06..13`, `SH-15` | 10 | Verified `useTriggerNavigation.ts:126-215` (multi-gamepad & missing `vgp_onbuttonup`), virtual list, polling/canvas/chime |
| Phase 46 follow-up | `P46-FU-01` | 1 | Verified `py_modules/core/storage.py:1313-1380` lacks snapshot update/trim API for `playlists.py:1248` (`clean_playlist_tracks`) |
| **Total** | | **143** | Note: `REQUIREMENTS.md` groups 142 Phase 49 IDs + `P46-FU-01` (line 309) |

</phase_requirements>

## Summary

Phase 49 remediates **143 items** (142 audit items + `P46-FU-01`) across Deckify's Python backend and React 19 / Decky Loader frontend. Live inspection of the repository reveals a **major correction vs. the older monolith todo inventory**: Phase 31 already decomposed `main.py` (now **312 lines**), `src/index.tsx` (**286 lines**), and `src/features/settings/SettingsTab.tsx` (**346 lines**), and **deleted** the legacy root files `py_modules/cdp_bridge.py`, `py_modules/rpc_library.py`, `py_modules/rpc_playback.py`, and `py_modules/mpris.py` in favor of package directories. However, **16 non-generated `src/` files** and **17 `py_modules/` files** still exceed the **700-line** target from D-05/D-10—most notably `src/app/modal/DeckifyExpandedModal.tsx` (**3,277 lines**), `src/features/settings/settingsCards.tsx` (**2,547 lines**), `src/app/qam/QuickAccessMenu.tsx` (**2,197 lines**), `py_modules/core/storage.py` (**1,514 lines**), `py_modules/domains/library/playlists.py` (**1,428 lines**), and `py_modules/core/settings_rpc.py` (**1,363 lines**).

All **13 CRITICAL items** and every key decision point (`D-06`..`D-17`) were verified directly in source files with exact line numbers. Executing Phase 49 cleanly requires honoring **D-01** strictly: land Wave 0 (ROADMAP `### Phase 49:` section per D-03) and Wave 1 (13 CRITICAL fixes), then Wave 2 (battery/IPC storm fixes + HIGH items), Wave 3 (MEDIUM items + `P46-FU-01`), Wave 4 (remaining >700-line god-component splits with backwards-compatible re-export barrels), and Wave 5 (LOW items + modular CDP test expansion + rate-limit-safe live verification).

**Primary recommendation:** Split only the live files that are actually >700 lines (do not touch already-decomposed `main.py`, `src/index.tsx`, or `SettingsTab.tsx`), keep `py_modules/contracts/` + `scripts/codegen.py --check` green throughout, and gate every wave with `pnpm run typecheck`, `pnpm run lint`, `pnpm test`, `pnpm run build`, `pnpm run codegen:check`, and targeted `py -m pytest`.

## Project Constraints (from GEMINI.md)

- **Steam CEF CSP:** Never render external `https://i.scdn.co/` URLs directly in `<img>`; route cover art through the backend Base64 image proxy.
- **GamepadUI Spatial Navigation:** Horizontal button groups must use `flow-children="horizontal"` (never `"row"`).
- **Process Environment Isolation:** `os.environ.pop("LD_LIBRARY_PATH", None)` before spawning subprocesses.
- **Decky Loader Sandbox:** `main.py` runs with `__name__ == "_"`; never index `sys.modules[__name__]` directly.
- **PipeWire UI Stream Isolation:** Always ignore `steamwebhelper` / `Chromium` sink-inputs during audio inspection or ducking.
- **Spotify Rate Limits (`docs/SPOTIFY_RATE_LIMITS.md`):** Respect `Retry-After`, never loop unbounded over `artists/{id}/albums`, never send `limit > 10` to `GET /search`, only `GET /me/player` may poll periodically, and handle HTTP 401/403 as `retryable: False`.
- **No `bin/py_modules`:** Never create duplicate Python module trees under `bin/`.
- **Live Verification:** Use `scripts/steam-machine-test.ps1` / `.sh` and modular `scripts/cdp-tests/NN-<feature>.mjs` bundled via `node scripts/build-cdp-bundle.mjs`.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|---|---|---|---|
| `usePlaybackClock`, `useSpectrumBands`, `voiceLevel` leaf isolation & throttling | Browser / Client (React leaf components) | — | Prevents root/QAM/Modal/Settings re-render storms (D-06) |
| Canvas `<video>` pause, `backdropFilter: blur` disable, `SetComposition(1)` idle stop | Browser / Client (`DeckifyOverlay`, `DeckifyOverlayWrapper`) | — | Eliminates GPU/IPC drain when idle/hidden/eco (D-07) |
| `findLocalDeckDevice` strict local-only matching | Browser / Client (`qamSnapshotHelpers.ts`, `modalDataHelpers.ts`) | API / Backend | Never hijack TV/phone Spotify Connect playback (D-08) |
| Multi-gamepad controller-ID tracking & `vgp_onbuttonup` | Browser / Client (`useTriggerNavigation.ts`) | — | Prevents controller 1 from resetting controller 0 (D-14, SH-01) |
| `Add Account` OAuth QR reuse (`landing_url`) | Browser / Client (`AccountsCard.tsx`, QAM/Modal QR flow) | API / Backend (`oauth_server.py`) | Reuses existing QR modal instead of discarding URL (D-15, APP-05) |
| `_CACHE_LOCK` split, MPRIS D-Bus unmarshaller/subprocess lifecycle | API / Backend (`py_modules/integrations/`) | — | Isolates lyrics disk I/O from API cache; prevents D-Bus loop crashes/leaks |
| `pactl` 100% cap & `soundtrack` EQ-only `keep_playing` | API / Backend (`domains/playback/volume.py`, `features/soundtrack.py`) | — | Prevents audio clipping (D-11) and dead pause policy (D-17) |
| Separate LRCLIB circuit breaker | API / Backend (`core/circuit_breaker.py`, `integrations/spotify/client.py`) | — | Prevents LRCLIB 429 from blocking Spotify API (D-17) |
| `clean_playlist_tracks` snapshot trim API (`P46-FU-01`) | Database / Storage (`py_modules/core/storage.py`) | API / Backend (`domains/library/playlists.py`) | Keeps SQLite undo snapshots consistent on mid-batch DELETE failure (D-02) |

## Verified Monolith Line Counts & Split Plan (D-04, D-05, D-10)

### Status of Original Inventory Files (`monolith-decomposition-inventory.md`)

| Original Path | Current Status | Current Lines | Action per D-04/D-10 |
|---|---|---:|---|
| `src/index.tsx` | Already decomposed | **286** | **Skip split** (below 700) `[VERIFIED: src/index.tsx]` |
| `main.py` | Already decomposed | **312** | **Skip split** (below 700) `[VERIFIED: main.py]` |
| `src/features/settings/SettingsTab.tsx` | Already decomposed | **346** | **Skip split** (`settingsCards.tsx` holds the bulk) `[VERIFIED: src/features/settings/SettingsTab.tsx]` |
| `py_modules/cdp_bridge.py` | **Deleted / migrated** to `py_modules/integrations/cdp/` | — | Check submodules below |
| `py_modules/rpc_library.py` | **Deleted / migrated** to `py_modules/domains/library/` | — | Check submodules below |
| `py_modules/rpc_playback.py` | **Deleted / migrated** to `py_modules/domains/playback/` | — | Check submodules below |
| `py_modules/mpris.py` | **Deleted / migrated** to `py_modules/integrations/mpris/` | — | Check submodules below |
| `src/components/DeckifyExpandedModal.tsx` | **Moved** to `src/app/modal/DeckifyExpandedModal.tsx` | **3,277** | **SPLIT** (target ~400–700/file + barrel) |

### Live `src/` Files Still >700 Lines (excluding generated & test files)

| Lines | Path | Split Priority |
|---:|---|---|
| 3,277 | `src/app/modal/DeckifyExpandedModal.tsx` | **P1 — Must split** (tab renderers, drilldown loaders, overlays, chord handlers) |
| 2,547 | `src/features/settings/settingsCards.tsx` | **P1 — Must split** (domain card modules + re-export barrel) |
| 2,197 | `src/app/qam/QuickAccessMenu.tsx` | **P1 — Must split** (controls/playback leaf, QR/login, pinned/queue, actions hooks) |
| 1,703 | `src/features/library/SearchTab.tsx` | **P2 — Split** (extract `useVoiceSearch`/Voice leaf + results list) |
| 1,460 | `src/features/library/PlaylistsTab.tsx` | **P2 — Split** (detail view, folder/reorder actions, card grid) |
| 1,402 | `src/features/local/LocalMusicTab.tsx` | **P2 — Split** (scan/settings controls, virtualized track list) |
| 1,230 | `src/features/playback/NowPlayingTab.tsx` | **P2 — Split** (cover/canvas panel, controls/scrub leaf, chapters/metadata) |
| 1,195 | `src/features/soundtracks/SoundtracksTab.tsx` | **P2 — Split** (profile editor, game list, global defaults) |
| 1,012 | `src/features/settings/BackupManagerCard.tsx` | **P3 — Optional split** (preview modal vs card UI) |
| 939 | `src/app/tv/TvSplitView.tsx` | **P2 — Split** (extract `SpectrumVisualizer` leaf + burn-in/lyrics panels) |
| 937 | `src/features/library/DiscoveryTab.tsx` | **P3 — Optional split** |
| 852 | `src/core/pluginRuntime.tsx` | **P3 — Optional split** |
| 792 | `src/features/playback/DevicesTab.tsx` | **P3 — Optional split** |
| 786 | `src/features/stats/StatsTab.tsx` | **P3 — Optional split** |
| 767 | `src/features/library/PlaylistCleanerModal.tsx` | **P3 — Optional split** |
| 733 | `src/features/onboarding/OnboardingWizardModal.tsx` | **P3 — Keep or trim** (barely >700) |
| 714 | `src/features/settings/ChordBindingsCard.tsx` | **P3 — Keep or trim** (barely >700) |

*(Generated files excluded from splits: `src/contracts/settingsMeta.ts` [971 lines], `src/contracts/types.ts` [756 lines].)*

### Live `py_modules/` Files Still >700 Lines

| Lines | Path | Split Priority |
|---:|---|---|
| 1,514 | `py_modules/core/storage.py` | **P1 — Must split** (schema/migrations, cleaner/offline/cache DAOs) |
| 1,428 | `py_modules/domains/library/playlists.py` | **P1 — Must split** (CRUD/folders, cleaner/undo, track ops) |
| 1,363 | `py_modules/core/settings_rpc.py` | **P1 — Must split** (group by SettingsV2 domain) |
| 1,330 | `py_modules/domains/library/discovery.py` | **P1 — Must split** (new drops/releases, mixes/browse, caching) |
| 1,221 | `py_modules/integrations/cdp/discovery.py` | **P2 — Split** (browse/categories vs mixes/search JS probes) |
| 1,087 | `py_modules/core/resilience.py` | **P2 — Split** (snapshot/resume vs outbox/recovery) |
| 990 | `py_modules/integrations/spotify/client.py` | **P2 — Split** (extract lyrics/LRCLIB client into own module — aligns with D-17 & `INT-04`) |
| 932 | `py_modules/integrations/cdp/player.py` | **P2 — Split** |
| 930 | `py_modules/integrations/mpris/service.py` | **P2 — Split** (session/D-Bus adapter vs subprocess manager) |
| 915 | `py_modules/domains/playback/controls.py` | **P3 — Optional split** |
| 888 | `py_modules/integrations/spotify/oauth_server.py` | **P3 — Optional split** |
| 884 | `py_modules/features/backup.py` | **P3 — Optional split** |
| 817 | `py_modules/features/equalizer.py` | **P3 — Optional split** |
| 744 | `py_modules/core/config.py` | **P3 — Keep or trim** |
| 736 | `py_modules/features/soundtrack.py` | **P3 — Keep or trim** |
| 726 | `py_modules/domains/playback/local_player.py` | **P3 — Keep or trim** |
| 720 | `py_modules/domains/playback/volume.py` | **P3 — Keep or trim** |

## Verified Critical Items & Root Causes (Wave 1)

| ID | Verified File & Lines | Verified Current State / Root Cause | Fix Target |
|---|---|---|---|
| **INT-04** | `py_modules/integrations/spotify/client.py:70,426` | Line 70 defines `_CACHE_LOCK = threading.Lock()` for Spotify API GET cache (`208,261,269,330,379`); line 426 **overwrites/shadows** `_CACHE_LOCK = threading.Lock()`, so lyrics disk I/O (`604,619,660`) and API cache share one lock. | Rename to distinct `_API_CACHE_LOCK` and `_LYRICS_CACHE_LOCK` (or extract LRCLIB/lyrics client module). |
| **INT-05..06** | `py_modules/integrations/mpris/dbus_wire.py:338` (501 lines) | `DbusUnmarshaller` header validation / `read()` can desync stream or raise unhandled `IndexError`/`RecursionError`. | Strict header framing, bounds checks, max recursion depth, clean resync/close on malformed frames. |
| **INT-07..09** | `py_modules/integrations/mpris/service.py:158,531,588,776` (930 lines), `worker.py` (74 lines) | Blocking `Popen.wait()` on event loop, socket/task leaks on failed `register()`/`close()`, worker subprocess leak/restart deadlock. | Async termination with `TaskSupervisor`/executor, guaranteed cleanup in `try/finally`, reset restart state on exit. |
| **FE-CORE-05** | `src/core/steamMenu.tsx:174-216` | `s.dispose` only restores `parent.type === wrapper` and `elements` capped at 32 (`if (elements.size > 32)` deletes oldest), leaving `wrapper`/`innerWrapper` active on stacked patches or evicted fibers. | Unwrap robustly even across stacked patches; mark disposed flag so wrapper passes straight through to `original`/`innerOriginal`. |
| **APP-05** | `src/features/settings/AccountsCard.tsx:306,319` | `await rpcClient.startOAuth("qr", "add_account");` **discards return value** (`landing_url`) in both `handleAddAccount` and `handleReauth`. Compare `QuickAccessMenu.tsx:1845-1848`, which checks `if (res.ok && res.landing_url)` and calls `s.setQrUrl(res.landing_url)`. | Reuse existing OAuth QR modal (D-15), pass `res.landing_url`, handle `!res.ok` errors and rejections with toast. |
| **APP-06** | `src/app/tv/TvSplitView.tsx:147,889` | `useSpectrumBands()` subscribes unconditionally at root of `TvSplitView` and calls `setBands(...)` on every `spectrum_bands` event. | Move into isolated `SpectrumVisualizer` leaf component + adaptive throttle (D-06); unsubscribe when hidden/off. |
| **APP-10** | `src/app/overlay/DeckifyOverlayWrapper.tsx:47,130-150,213-220` | `setInterval(..., 500)` calls `SetComposition(1)` continuously whenever `anyHudVisible` is true; 4s status poll lacks in-flight guard & eco/visibility pause. | Stop 500ms `SetComposition(1)` loop when idle/hidden (D-07); add in-flight guard and eco-aware polling. |
| **FE-FEAT-03** | `src/features/library/ArtistsTab.tsx:116`, `src/features/playback/LyricsTab.tsx:593` | `const controllerRef: { current: AbortController | null } = { current: null };` is a plain object recreated every render — abort never works and no unmount cleanup occurs. | Replace with `useRef<AbortController | null>(null)` + unmount `useEffect` abort (keep Vitest mock compatibility). |
| **FE-FEAT-04** | `src/features/playback/lyricsParsing.ts:41-72` | `parseKlyric` does `start_ms: startMs + Number(wm[1])`, doubling absolute timestamps in NetEase YRC lines and matching words with parentheses. | Detect absolute vs relative word offsets and tighten word regex. |
| **FE-FEAT-05** | `src/features/playback/NowPlayingTab.tsx:1019` | `volume: status?.volume || 50,` treats `0` (muted) as falsy and jumps to `50`. | Change to `volume: status?.volume ?? 50`. |
| **SH-01** | `src/shared/hooks/useTriggerNavigation.ts:126,135,211` | Listens only to `m_rgGamepadInputSources[0]` and `vgp_onbuttondown`; **no `vgp_onbuttonup` listener** exists anywhere in the hook, causing stuck disarmed triggers and multi-gamepad reset thrashing. | Track controller ID per event (D-14) + listen for `vgp_onbuttonup` to re-arm triggers cleanly. |
| **P46-FU-01** | `py_modules/core/storage.py:1313-1380` & `py_modules/domains/library/playlists.py:1248-1345` | `storage.py` has `save_cleaner_snapshot`, `get_cleaner_snapshot`, and `mark_cleaner_snapshot_restored`, but **no update/trim method**. If batch 2+ of `clean_playlist_tracks` fails, the undo snapshot still contains un-deleted items. | Add `update_cleaner_snapshot_items(undo_id, items, snapshot_id=...)` to `storage.py` and call it on partial mid-batch failure in `playlists.py` (D-02). |

## High-Frequency Loops, Battery & IPC Storm Targets (D-06, D-07)

- **`usePlaybackClock` in QAM root:** `src/app/qam/QuickAccessMenu.tsx:2239` calls `usePlaybackClock({...})` directly in the 2,197-line root component, re-rendering the entire QAM every tick. Move to leaf progress/time components with 1 Hz text updates + smooth bar interpolation.
- **`useSpectrumBands` in TV root:** `src/app/tv/TvSplitView.tsx:147,889` — move to leaf + adaptive throttle (AC/TV normal, battery/eco lower, 0 Hz when off/hidden).
- **`voiceLevel` in SearchTab:** `src/features/library/SearchTab.tsx:1529,1591,1751` stores `voiceLevel` state inside `SearchTab` / `useVoiceSearch`, triggering 15–60 Hz re-renders of the entire search tab. Isolate the meter bar in its own leaf component with adaptive throttle.
- **Gamescope `SetComposition(1)` 500ms loop & 4s poll:** `src/app/overlay/DeckifyOverlayWrapper.tsx:47` (interval) and status poller.
- **Overlay `<video>` & `backdropFilter: "blur(12px)"`:** `src/app/overlay/DeckifyOverlay.tsx:307` (`<video>`) and `:517` (`backdropFilter: "blur(12px)"`). Pause `<video>` and drop `backdropFilter` when paused, `opacity: 0`, hidden, or `ecoActive`.
- **`DeckifyExpandedModal` root `currentPositionMs` & `vgp_onok`/`vgp_oncancel`:** `src/app/modal/DeckifyExpandedModal.tsx:1995,2002,2142-2154,2310` — isolate ticking position and clean up `addEventListener("vgp_onok"/"vgp_oncancel")`.

## Hardware, Audio, Lyrics & UX Decision Map (D-08, D-11..D-17)

| Decision | Exact Verified Locations | Required Change |
|---|---|---|
| **D-08** (`APP-16`) | `src/app/qam/qamSnapshotHelpers.ts:119-126` & `src/app/modal/modalDataHelpers.ts:38-47` | Remove the third fallback `\|\| devices.find((d) => !d.is_active)` in **both** copies (dedupe into shared helper if practical). Return `undefined` and show clear UI message when local Deck device is absent. |
| **D-11** (`DOM-20`) | `py_modules/domains/playback/volume.py:337` | Change `clamped_pct = max(0.0, min(150.0, float(percent)))` to **`100.0`** cap (and guard `NaN`/`Inf`). |
| **D-12** (`APP-20`) | `src/app/tv/TvSplitView.tsx:662`, `src/features/playback/LyricsTab.tsx` | Render karaoke word-highlight on the main line **and** romanization line underneath simultaneously; never suppress romanization when karaoke is active. |
| **D-13** (`FE-CORE-19`) | `src/core/pluginRuntime.tsx`, `src/app/overlay/DeckifyOverlayWrapper.tsx` (`bt_audio_profile_switched`), `src/app/overlay/SilentBanner.tsx` | Route each notification event through **at most one channel** (toast OR silent banner, never both) with per-type preference in Settings. |
| **D-14** (`SH-01`, `INT-19`) | `src/shared/hooks/useTriggerNavigation.ts` & Triton controller input handler | Track controller ID per event; allow latest active controller to trigger without letting another controller reset in-progress trigger state. |
| **D-15** (`APP-05`) | `src/features/settings/AccountsCard.tsx:306,319`, `src/app/qam/QuickAccessMenu.tsx:1845-1848` | Reuse existing OAuth QR modal and surface `res.landing_url`. |
| **D-16** (`FE-FEAT-19`) | `src/features/settings/SafeModeRecoveryCard.tsx`, `src/features/settings/StorageDashboardCard.tsx:298` | Add confirmation modals with default focus on **`Cancel`** before SafeMode reset and Voice-model deletion. |
| **D-17** (`INT-30`, `DOM-29`, `FEAT-23`) | `py_modules/core/circuit_breaker.py`, `py_modules/integrations/spotify/client.py`, `py_modules/features/soundtrack.py:551,559` | Give LRCLIB its own named circuit breaker (separate from `spotify_api`); for EQ-only persisted game profiles without playlists, ignore dead `"pause"` option and use `keep_playing`. |

## Recommended Wave Architecture (D-01, D-02, D-03)

1. **Wave 0 (Metadata):** Add `### Phase 49:` section to `.planning/ROADMAP.md` (D-03).
2. **Wave 1 (13 CRITICAL):** `INT-04..09`, `FE-CORE-05`, `APP-05`, `APP-06`, `APP-10`, `FE-FEAT-03..05`, `SH-01`.
3. **Wave 2 (Storms + HIGH):** `D-06`/`D-07` leaf isolations & adaptive throttles + all `HIGH` items across `INT`, `DOM`, `FEAT`, `FE-CORE`, `APP`, `FE-FEAT`, `SH` (includes D-08, D-11, D-12, D-14, D-16).
4. **Wave 3 (MEDIUM + `P46-FU-01`):** `CORE-06/08/10`, `INT-30..37`, `DOM-21..30`, `P46-FU-01` (D-02), `FEAT-20..27`, `FE-CORE-14..26` (includes D-13, D-17), `APP-26..28`, `FE-FEAT-23..24`, `SH-15`.
5. **Wave 4 (God-Component Splits, D-04/D-05/D-10):** Split P1/P2 files >700 lines (`DeckifyExpandedModal.tsx`, `settingsCards.tsx`, `QuickAccessMenu.tsx`, `storage.py`, `playlists.py`, `settings_rpc.py`, `discovery.py`, etc.) using backwards-compatible re-export barrels (~400–700 lines/module).
6. **Wave 5 (LOW + Verification):** `RPC-08..10`, `INT-38..41`, `DOM-31..37`, `FEAT-28..30`, `FE-CORE-27..28`, `APP-29`, `FE-FEAT-25`, plus modular CDP test expansion (`scripts/cdp-tests/27-phase49-*.mjs`) and rate-limit-safe live verification.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---|---|---|---|
| OAuth QR modal for Add Account | New modal component | Existing OAuth QR modal used by QAM (`QuickAccessMenu.tsx:1845-1848`) | Required by D-15; already handles polling, pending client ID confirmation, and cleanup |
| Circuit breaker for LRCLIB | Custom retry timestamps/globals | `py_modules/core/circuit_breaker.py` named breaker instance (e.g. `get_breaker("lrclib")`) | Reuses tested 3-state breaker without coupling to `spotify_api` (D-17) |
| RPC validation & errors | Manual `callable()` calls | `src/core/rpcClient.ts` + `invokeValidated` + `@rpc_safe` | Preserves Phase 48 SSOT contracts |
| Virtualized lists | Hand-rolled scroll slicing | `@tanstack/react-virtual` (already in `package.json`) | Already installed (`3.14.32`) and solves 1000+ local track DOM explosion (`FE-FEAT-12`) |

## Common Pitfalls

1. **Splitting already-split files:** Do not waste plans splitting `main.py` (312 lines), `src/index.tsx` (286 lines), or `SettingsTab.tsx` (346 lines). Focus on `DeckifyExpandedModal.tsx` (3,277), `settingsCards.tsx` (2,547), `QuickAccessMenu.tsx` (2,197), and the 17 `py_modules/` files >700 lines.
2. **Breaking Vitest mocks during React hook refactors:** Several existing unit tests mock `react` or call tab components directly without full React fiber trees (see `STATE.md` Phase 33/35 notes). Keep `useRef`/hook usage minimal and verify `pnpm test` after every split.
3. **Triggering Spotify 429 during live verification:** Never run bulk discovery/artist-album tests against the live Steam Machine. Rely on fixture/mock unit tests and rate-limit-safe CDP checks (`docs/SPOTIFY_RATE_LIMITS.md`).
4. **Breaking `scripts/codegen.py --check`:** When editing contracts or splitting `settings_rpc.py`, keep `py_modules/contracts/` as SSOT and run `pnpm run codegen:check`.
5. **Forgetting re-export barrels on split modules:** Existing tests and imports may target `DeckifyExpandedModal`, `settingsCards`, or `storage`. Always preserve backwards-compatible re-exports.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|---|---|---|---|---|
| Python (`py`) | pytest, ruff, mypy, codegen | ✓ | Python 3.14.0 | — |
| Node.js | Rollup, Vitest, ESLint, CDP bundle | ✓ | v25.1.0 | — |
| pnpm | JS scripts & dependencies | ✓ | 10.28.0 | — |
| Steam Machine SSH/CDP | Live hardware verification (Wave 5) | Not probed here | — | Offline tests + `scripts/steam-machine-test.ps1 -VerifyOnly` |

## Validation Architecture

### Test Framework
| Property | Value |
|---|---|
| Frontend test runner | Vitest 5.1.0 (`vitest.config.ts`, `maxWorkers: 1`, `fileParallelism: false`, coverage target 95% on `src/core/**`, `src/contracts/**`) |
| Backend test runner | pytest (`pyproject.toml`, `testpaths = ["tests"]`, `asyncio_mode = "auto"`, markers: `unit`, `contract`, `integration`, `e2e`, `fuzz`, `chaos`) |
| Test directories | `tests/unit`, `tests/contract`, `tests/integration`, `tests/e2e`, `tests/fixtures` |
| Modular CDP suite | `scripts/cdp-tests/` (20 files: `_bootstrap.mjs`, `01-qam.mjs` .. `26-phase48-contracts-i18n.mjs`) bundled into `scripts/steam-cdp-verify.mjs` |

### Exact Verification Commands
| Gate | Command |
|---|---|
| TypeScript check | `pnpm run typecheck` (`tsc --noEmit`) |
| ESLint | `pnpm run lint` (`eslint src/`) |
| Frontend unit tests | `pnpm test` (`vitest run`) |
| Production build | `pnpm run build` (`rollup -c`) |
| Contract codegen drift | `pnpm run codegen:check` |
| Backend unit + contract tests | `py -m pytest tests/unit tests/contract` (Windows; `python3 -m pytest` on Linux/CI) |
| CDP test bundle | `pnpm run cdp:bundle` (`node scripts/build-cdp-bundle.mjs`) |
| Bundle budget | `pnpm run check:bundle` |

### Phase Requirements → Verification Strategy
- **CRITICAL / HIGH / MEDIUM / LOW logic fixes:** Targeted unit tests in `tests/unit/` (pytest) and `src/**/*.test.ts(x)` (Vitest) per wave.
- **God-component splits (D-04/D-05/D-10):** `pnpm run typecheck && pnpm run lint && pnpm test && pnpm run build && pnpm run codegen:check` + confirm split modules stay within ~400–700 lines with intact barrel exports.
- **UI/Battery/IPC/UX on SteamOS (D-09):** Add `scripts/cdp-tests/27-phase49-*.mjs` (e.g. `DeckifyOverlay` blur/video pause when idle, `Add Account` QR modal, `findLocalDeckDevice` no-hijack, karaoke + romanization dual render, `Cancel`-first confirm modals), bundle with `pnpm run cdp:bundle`, and run rate-limit-safe live verification on the Steam Machine.

### Sampling Rate
- **Per task commit:** Relevant targeted Vitest/pytest file + `pnpm run typecheck` (for TS edits).
- **Per wave merge:** `pnpm run typecheck`, `pnpm run lint`, `pnpm test`, `pnpm run build`, `pnpm run codegen:check`, `py -m pytest tests/unit tests/contract`.
- **Phase gate:** Full suite green + `pnpm run cdp:bundle` + rate-limit-safe live Steam Machine check before `/gsd-verify-work`.

## Sources

### Primary (HIGH confidence — verified in live repo)
- `.planning/phases/49-performance-batterijduur-steamos-ux-stabiliteit-god-componen/49-CONTEXT.md` — locked decisions D-01..D-17
- `.planning/REQUIREMENTS.md` (lines 128–320) — all 142 Phase 49 items + `P46-FU-01`
- `.planning/STATE.md` — Phase 31–48 architecture decisions and live history
- `docs/SPOTIFY_RATE_LIMITS.md` — mandatory Spotify Web API limits & incident notes
- `package.json`, `pyproject.toml`, `vitest.config.ts` — exact scripts, test config, markers, coverage scope
- Live file inspection & line counts for `src/`, `py_modules/`, and `scripts/cdp-tests/`

## Metadata

**Confidence breakdown:**
- Monolith line counts & split targets: **HIGH** — measured directly on disk
- CRITICAL items & D-08..D-17 locations: **HIGH** — verified verbatim with line numbers
- Test/validation commands & toolchain: **HIGH** — verified from `package.json`, `pyproject.toml`, `vitest.config.ts`, and live CLI version checks

**Research date:** 2026-12-20
**Valid until:** 2027-01-20 (codebase refactor phase; line numbers shift once Wave 1–4 edits land)
