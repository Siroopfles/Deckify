# Roadmap: Deckify

## Milestones

- ✅ **v0.4: Stability, Polish & Refactoring** — Phases 1-5 (shipped 2026-11-12) — [Full Archive](.planning/milestones/v0.4-ROADMAP.md)
- ✅ **v0.5: In-Game Flow & Music Discovery** — Phases 6-12 (shipped 2026-11-15) — [Full Archive](.planning/milestones/v0.5-ROADMAP.md)
- ✅ **v0.6: Audio DSP, Docked Flow & System Resilience** — Phases 13-18.1 (shipped 2026-11-18) — [Full Archive](.planning/milestones/v0.6-ROADMAP.md)
- ✅ **v0.7: Studio, Living Room TV, Offline Travel & Ultimate Immersion** — Phases 19-30.1 (shipped 2026-12-03) — [Full Archive](.planning/milestones/v0.7-ROADMAP.md)
- ✅ **v0.8.0-beta.6: Industry Standards Modernization & Beta Readiness** — Phases 31-37.4.1 (shipped 2026-12-13) — [Full Archive](.planning/milestones/v0.8.0-beta.6-ROADMAP.md)
- ✅ **v0.8.0-beta.7: CI Strict Quality Gates & PR #29 Closure** — Phase 38 (shipped 2026-12-13) — [Full Archive](.planning/milestones/v0.8.0-beta.7-ROADMAP.md)
- ✅ **v0.9.0-beta.1: UI/UX Revamp, Settings Overhaul & Next-Gen Features** — Phases 39-45.1 (shipped 2026-12-15) — [Full Archive](.planning/milestones/v0.9.0-beta.1-ROADMAP.md)
- ✅ **v0.9.0-beta.2: Audit Remediation & 1.0 Hardening** — Phases 46-50.1.1 (shipped 2026-12-29, `override_closeout`) — [Full Archive](.planning/milestones/v0.9.0-beta.2-ROADMAP.md)

## Phases

<details>
<summary>✅ v0.4: Deckify Stability, Polish & Refactoring (Phases 1-5) — SHIPPED 2026-11-12</summary>

*Archived in:* [.planning/milestones/v0.4-ROADMAP.md](.planning/milestones/v0.4-ROADMAP.md)

</details>

<details>
<summary>✅ v0.5: In-Game Flow & Music Discovery (Phases 6-12) — SHIPPED 2026-11-15</summary>

*Archived in:* [.planning/milestones/v0.5-ROADMAP.md](.planning/milestones/v0.5-ROADMAP.md)

</details>

<details>
<summary>✅ v0.6: Audio DSP, Docked Flow & System Resilience (Phases 13-18.1) — SHIPPED 2026-11-18</summary>

*Archived in:* [.planning/milestones/v0.6-ROADMAP.md](.planning/milestones/v0.6-ROADMAP.md)

</details>

<details>
<summary>✅ v0.7: Studio, Living Room TV, Offline Travel & Ultimate Immersion (Phases 19-30.1) — SHIPPED 2026-12-03</summary>

*Archived in:* [.planning/milestones/v0.7-ROADMAP.md](.planning/milestones/v0.7-ROADMAP.md)

</details>

<details>
<summary>✅ v0.8.0-beta.6: Industry Standards Modernization & Beta Readiness (Phases 31-37.4.1) — SHIPPED 2026-12-13</summary>

*Archived in:* [.planning/milestones/v0.8.0-beta.6-ROADMAP.md](.planning/milestones/v0.8.0-beta.6-ROADMAP.md)

</details>

<details>
<summary>✅ v0.8.0-beta.7: CI Strict Quality Gates & PR #29 Closure (Phase 38) — SHIPPED 2026-12-13</summary>

*Archived in:* [.planning/milestones/v0.8.0-beta.7-ROADMAP.md](.planning/milestones/v0.8.0-beta.7-ROADMAP.md)

</details>

<details>
<summary>✅ v0.9.0-beta.1: UI/UX Revamp, Settings Overhaul & Next-Gen Features (Phases 39-45.1) — SHIPPED 2026-12-15</summary>

*Archived in:* [.planning/milestones/v0.9.0-beta.1-ROADMAP.md](.planning/milestones/v0.9.0-beta.1-ROADMAP.md)

</details>

<details>
<summary>✅ v0.9.0-beta.2: Audit Remediation & 1.0 Hardening (Phases 46-50.1.1) — SHIPPED 2026-12-29</summary>

- [x] **Phase 46: Stop de Bloeding — Data-Loss, Shutdown, Loops & Release-Integriteit** (5/5 plans) — Fixed destructive RPC contract swaps, data-loss bugs, infinite loops, and lockout traps (completed 2026-12-15)
- [x] **Phase 47: Security & `_root`-Hardening** (7/7 plans, `human_needed` hardware UAT deferred) — Hardened `_root` execution, SSRF/DNS-rebinding, command/path/SQL/CSS injection, symlink protection, OAuth CSRF/XSS, and supply-chain security
- [x] **Phase 47.5: Decky Loader 4 / `@decky/ui` 5-compatibiliteit** (1/1 plan, INSERTED, hardware UAT deferred) — Bumped `@decky/ui ^5.0.4` + `@decky/api ^1.2.0` (code-complete)
- [x] **Phase 48: Contract-, Codegen- & i18n-Unificatie** (5/5 plans) — Single Source of Truth codegen, `SettingsV2` v2-only persistence, `RPC_SPECS` 1:1 parity, `useSyncExternalStore` i18n
- [x] **Phase 49: Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits** (12/12 plans) — Eliminated re-render/IPC storms, fixed backend/frontend races, and split god-components
- [x] **Phase 50: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync** (19/19 plans) — Removed test theater, added FakeClock/RTL/VCR suites, made CI gates blocking, and synced docs/site (completed 2026-12-27)
- [x] **Phase 50.1: Monolith Decomposition & Dead-Code Cleanup** (7/7 plans) — Decomposed backend/frontend monoliths and shrunk file-size allowlist (completed 2026-12-28)
- [x] **Phase 50.1.1: Address v0.9.0-beta.2 tech debt** (3/3 plans) — `get_locale` 15s timeout, `invokeOk` removal, boundary-cast cleanup, CDP watchdog & Nyquist promotion (completed 2026-12-28)

*Archived in:* [.planning/milestones/v0.9.0-beta.2-ROADMAP.md](.planning/milestones/v0.9.0-beta.2-ROADMAP.md)
*Audit:* [.planning/milestones/v0.9.0-beta.2-MILESTONE-AUDIT.md](.planning/milestones/v0.9.0-beta.2-MILESTONE-AUDIT.md)

</details>

## v0.9.0-beta.3 — Auth Persistence, Deep Audit Fixes & Full App UI/UX Revamp

### Phases

- [x] **Phase 51: CI Gate Recovery & Preemptive Backend Splits** - Unblock failing CI gates and split near-cap backend modules cleanly before edits (completed 2026-12-30)
- [x] **Phase 52: Contracts, Auth Persistence & Shared OAuthQrModal** - Regenerate SSOT contracts, eliminate auth split-brain across deploys/reloads, and unify QR login UI (completed 2026-12-31)
- [x] **Phase 53: Backend Silent Breakages & Audio/PipeWire Hardening** - Restore missing settings validators, fix async CutsceneDetector, supervisor process-group reaping, socket permissions, and EQ/BT isolation (completed 2026-12-31)
- [x] **Phase 54: Frontend Core Consolidation, Controller UX & Modal Fixes** - Consolidate polling onto shared stores, fix abort poisoning, systemic `vgp_oncancel`/`inert` modal isolation, and picker/calibration UX (completed 2026-12-31)
- [x] **Phase 55: Playback & Content Features (Context Jump, Lyrics & Podcast Chapters)** - Ship clickable Context Jump, NetEase `klyric`/`tlyric` end-to-end, overlay duration fix, and upgraded Podcast Chapters (completed 2026-12-31)
- [x] **Phase 56: Full-App UI/UX Visual Revamp & Design-System Migration** - Unify design tokens, fix CSS Loader/focus-ring bugs, revamp all app surfaces within `<= 1.75 MB`, and verify overlay passthrough (completed 2027-01-01)
- [x] **Phase 57: Release Hygiene, Version Sync & Live Steam Machine Verification** - Sync `0.9.0-beta.3` manifests/docs and pass live Steam Machine CDP & SSH verification across all changes (completed 2027-01-01)
- [x] **Phase 58: Test Suite Green Recovery & Static Gate Hygiene** - Fix all failing/hanging `tests/unit` tests, logger mock leak, `check_test_theater.py`, and `ruff` compliance (completed 2027-01-01)
- [x] **Phase 59: Bundle Headroom & Build Optimization** - Reclaim headroom below the `1.75 MB` `dist/index.js` cap with zero new runtime dependencies (completed 2027-01-01)
- [x] **Phase 60: Adaptive Translation Font Scaling for 10-Foot TV UI** - Ship persisted `lyrics_translation_scale` (`LYR-FUT-01`) across SSOT codegen, `SettingsTab`, `LyricsTab`, and `TvSplitView` (completed 2027-01-01)
- [x] **Phase 61: Translation Font Size UI Slider & Live CSS Binding** - Expose `lyrics_translation_scale` `SliderField` in `AppearanceHudCategory` and bind `--deckify-tlyric-scale` live in `LyricsTab` and `TvSplitView` (completed 2027-01-01)

### Phase Details

### Phase 51: CI Gate Recovery & Preemptive Backend Splits
**Goal**: All repository CI gates run cleanly, deterministically, and without duplicate work, and oversized backend modules have headroom under the 800-line cap without new import cycles.
**Depends on**: Nothing (first phase of `v0.9.0-beta.3`)
**Requirements**: CI-01, CI-02, CI-03, CI-05
**Success Criteria** (what must be TRUE):
  1. `py_modules/domains/audio/lifecycle.py` (split into `spotify_client_lifecycle.py`), `settings_rpc_groups.py` (`settings_rpc_validators.py`), and `oauth_server.py` (`oauth_profiles.py`) all pass `scripts/check_file_size.py` and `scripts/check_import_layering.py` with zero new Tarjan SCC cycles and re-exports preserving `rpc/` callers.
  2. `scripts/check_test_parity.py` passes against a durable baseline JSON outside `.planning/phases/`, and `ruff` reports 0 errors across the repo.
  3. `.github/workflows/ci.yml` executes the pytest coverage pyramid once (`--all --from-json`) instead of 8x, and `.github/workflows/release.yml` targets Node 22 with full verification gates and gated SSH canary handling.
  4. The 3 stale todos in `.planning/todos/pending/` are cleaned up and the stale `fuzz.test.ts` console-log allowlist entry is removed from `scripts/check_test_theater.py`.
**Plans**: 3/3 plans complete

Plans:
**Wave 1**
- [x] 51-01-PLAN.md — Unidirectional backend splits & forwarding wrappers (`lifecycle.py`, `settings_rpc_groups.py`, `oauth_server.py`)
- [x] 51-02-PLAN.md — Test parity baseline relocation, `resilience_bookmarks.py` E501 fix, stale allowlist & todo archival

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 51-03-PLAN.md — Deduplicate `ci.yml` coverage ratchet (`--all --from-json`) & upgrade `release.yml` to Node 22 with blocking gates

### Phase 52: Contracts, Auth Persistence & Shared OAuthQrModal
**Goal**: Users remain reliably signed in across deploys, restarts, and profile switches through a single authoritative auth flow, shared OAuth QR login experience, and regenerated SSOT RPC contracts.
**Depends on**: Phase 51
**Requirements**: AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05, AUTH-06, AUTH-07, AUTH-08, AUDIO-07
**Success Criteria** (what must be TRUE):
  1. Deploying or restarting `plugin_loader` keeps the user logged in with zero relogin prompt: `scopes_version` persists in `SettingsV2` synchronized with `ProfileManager`, `purpose="login"` updates `profiles/<active>/tokens.json` and emits `profiles_changed`, and per-profile `spotify_client_id` restores cleanly on startup and profile switch.
  2. Logging out, hitting `invalid_grant`/`invalid_client`, or removing the last profile clears both legacy `tokens.json` and active profile tokens via `clear_tokens()` (no zombie tokens); `factory_reset` clears `_token_expires_at` and `_token_retry_at`; legacy `default` profiles backfill metadata without duplicates and refresh valid `_refresh_token` entries when `_access_token` is missing.
  3. QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal`, and `AccountsCard` all launch the single shared `OAuthQrModal` enforcing `isSafeQrLandingUrl`, `pending_client_id` confirmation, `.catch()` handling, and error toasts (`APP-05`).
  4. On mount/reload the UI shows a loading state (`authenticated === null`) rather than flashing the unauthenticated QR prompt, reacts live to `oauth_complete` and `auth_expired` events, and `OnboardingWizardModal` reads/writes valid `AccentThemeMode` enum values (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`).
  5. `StatusResponseSchema` regenerated via `scripts/codegen.py` exposes `has_acp5x` and `effective_latency_offset_ms`, so `Deck Speakers` auto-hides on Steam Machine (including `GameEqModal`) and active Bluetooth latency propagates live without `v.strictObject` failures.
**Plans**: TBD
**UI hint**: yes
**Notes**: Confirm canonical placement of `scopes_version` (`SettingsV2` vs `profiles.py` precedence) and `klyric`/`tlyric` backend field names in `lyrics_client.py` before running `scripts/codegen.py`. Absorbs `999.2` `has_acp5x` auto-hide behavior.

### Phase 53: Backend Silent Breakages & Audio/PipeWire Hardening
**Goal**: Settings persistence, cutscene auto-pause, daemon supervision, UID-1000 socket permissions, PipeWire EQ/BT routing, and backend rate-limit/event-loop hygiene operate reliably without silent failures or orphaned processes.
**Depends on**: Phase 51, Phase 52
**Requirements**: AUDIO-01, AUDIO-02, AUDIO-03, AUDIO-04, AUDIO-05, AUDIO-06, AUDIO-08
**Success Criteria** (what must be TRUE):
  1. All 22 previously missing `DEFAULT_SETTINGS` keys have strict validators in `settings_rpc_validators.py` (enforced by a completeness contract test) and persist cleanly through `set_setting()`.
  2. `CutsceneDetector` runs asynchronously via `asyncio.create_subprocess_exec` (`start_new_session=True`, `os.killpg` teardown), filters multi-stream `Corked: yes` game audio, toggles live mid-game, pauses/resumes via `control_playback("pause"|"play")`, and respects manual pauses (`notify_manual_playback_change`).
  3. `TaskSupervisor._resolve_supervisor()` detects both `_plugin` and `plugin`, and all long-lived child processes (`librespot`, `spotify_client`, `kwin_wayland`, `equalizer`, `cutscene`, `mpris-proxy`) register via `register_supervised_process()` with clean process-group reaping.
  4. `LibrespotEventServer` restores UID-1000 `deck` ownership (`0o600` + `_chown_deck_socket()`) on every startup/watchdog restart; `set_pa_volume_percent()` uses the centralized allowlist + `_build_deck_command`; `VolumeFader` holds a consistent `100%` baseline instead of ~67%.
  5. `EqualizerManager` routes `spotify_client` into `deckify_eq_sink` on start/restart, locks `set_eq_preamp` while preserving active game/BT bands, and restores BT profiles after `clear_preview()`; `BluetoothProfileManager` RPCs read `_active_prefix` and return `{ ok: false, error }` on validation errors; `DockAudioSwitcher` stays active for sink-loss/BT even when `dock_auto_switch_enabled` is false; sync SQLite/disk/DMI work runs off the event loop, `podcasts.py`/`catalog.py` handle `SpotifyRateLimitError`, NetEase uses its own `CircuitBreaker`, and sink-name regexes match across `engine.py` and `equalizer_config.py`.
**Plans**: 5/5 plans complete

Plans:
**Wave 1**
- [x] 53-01-PLAN.md — Strict validators for all 24 missing `DEFAULT_SETTINGS` keys & blocking completeness contract test (`AUDIO-01`)
- [x] 53-02-PLAN.md — `TaskSupervisor` helpers, `LibrespotEventServer` UID-1000 socket ownership & `VolumeFader` 100% baseline (`AUDIO-03`, `AUDIO-04`)
- [x] 53-03-PLAN.md — NetEase `CircuitBreaker`, `SpotifyRateLimitError` handling, DMI caching & unified `_SINK_NAME_RE` (`AUDIO-08`)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 53-04-PLAN.md — Async multi-stream `CutsceneDetector`, live toggle, `controls.py` offloading & `librespot`/`mpris-proxy` registration (`AUDIO-02`, `AUDIO-03`, `AUDIO-08`)
- [x] 53-05-PLAN.md — `EqualizerManager` locked preamp & BT precedence, BT RPC fixes, `DockAudioSwitcher` watchdog & `kwin_wayland`/`spotify_client` registration (`AUDIO-03`, `AUDIO-05`, `AUDIO-06`, `AUDIO-08`)
**Notes**: Absorbs `999.2` preamp `_lock` and active band preservation fixes. Verify multi-stream `Corked: yes/no` fixtures against real Proton/Wwise/FMOD behavior where available.

### Phase 54: Frontend Core Consolidation, Controller UX & Modal Fixes
**Goal**: All UI surfaces share one authoritative status/event store, cover-art fetches never poison sibling callers, controller cancel/focus isolation works deterministically across every modal and overlay, and input/slider paths stay responsive.
**Depends on**: Phase 52
**Requirements**: UX-01, UX-02, UX-03, UX-04, UX-05, UX-06
**Success Criteria** (what must be TRUE):
  1. The 3 competing `get_status` poll loops (`DeckifyOverlayWrapper`, `QuickAccessMenu`, `usePlaybackStatus`) consolidate onto `src/core/stores/` via a single ref-counted `statusSync.ts` + Decky event bridge with `mountedRef` guards, proven reactive with real React (RTL) tests.
  2. Imperative `useVgpOnCancel` replaces all 10 broken JSX `vgp_oncancel` props across 8 files, `handleModalCancelEvent`/trigger suppression covers all 4+ top-level overlays (`folderPickerCollection`, `showOnboarding`, `playlistPickerOpen`, `showAddToPlaylistModal`, `jamModalOpen`, `pendingEngineSwitchDownload`), main layout applies React-18-safe `inertProps(blocked)`, `FolderPickerModal` receives and restores focus, and `SteamMenuPositionPickerModal` uses `<ModalRoot>` with 3 explicit `flow-children="horizontal"` rows.
  3. Aborting the first caller of a shared `imgPending` cover-art fetch does not reject sibling callers in `imagePipeline.ts`, and closing the modal preserves `imgMemoryCache`.
  4. `useTriggerNavigation.ts` throttles/pauses rAF polling when idle or `document.hidden`; EQ/preamp sliders coalesce trailing RPCs with a consistent 4-part sync signature; `NowPlayingTab` validates canvas URLs (`isValidCanvasUrl`) and triggers `enterPocketMode` once; `modalDrilldowns.ts` guards stale/unmounted calls and formats errors cleanly (no `"[object Object]"` toasts).
  5. `LatencyCalibrationModal` auto-focuses, navigates by controller, and plays audible calibration clicks (`42-UAT` bug); `VolumeBar` displays a visible focus halo; `EpisodeRow` removes nested focusables; hardcoded English QAM/modal strings are migrated to 9-locale `useTranslation()`.
**Plans**: TBD
**UI hint**: yes

### Phase 55: Playback & Content Features (Context Jump, Lyrics & Podcast Chapters)
**Goal**: Listeners can jump directly from playing tracks to their Artist, Album, or Playlist/Show context, enjoy smooth NetEase karaoke and translated lyrics across modal/TV/overlay surfaces, and navigate Podcast Chapters accurately with controller-first controls.
**Depends on**: Phase 52, Phase 53, Phase 54
**Requirements**: FEAT-01, FEAT-02, FEAT-03, FEAT-04, FEAT-05, FEAT-06
**Success Criteria** (what must be TRUE):
  1. `NowPlayingTab` exposes separate D-pad focusable chips for Artist, Album, and active Playlist/Show context (on-demand fetch, zero hover prefetch, preserving `navigationHistoryRef` backstack), and `Sidebar` mini-player supports focus-safe context jump/navigation while keeping `Y` bound to `TrackActionModal`.
  2. `LyricsResultSchema` (regenerated via `codegen`) accepts `klyric` and `tlyric`, `modalDataHelpers.ts` and `modalTabRenderer.tsx` wire both fields and persisted karaoke/translation toggles into `LyricsTab` and `TvSplitView`.
  3. Active `klyric` words animate smoothly on the source line only (line-level fade for translation/romanization, rAF suspended in Eco/hidden state), and `DeckifyOverlay` displays an optional translation line using discrete `setTimeout` while passing `duration_sec` in seconds (not ms) to `get_lyrics`.
  4. Opt-in NetEase enrichment populates `klyric`/`tlyric` when LRCLIB returns synced lyrics without them, cached in `.lrc` disk cache with duration sanity check, dedicated `CircuitBreaker`, and Travel Mode bypass.
  5. Podcast Chapters parse timestamps strictly without mid-sentence false positives, strip HTML tags/entities from `html_description`, highlight live via `useClockPosition`, show calculated durations, support 3s-smart Prev/Next chapter skip, and render zero-API preview badges in `PodcastsTab`.
**Plans**: TBD
**UI hint**: yes

### Phase 56: Full-App UI/UX Visual Revamp & Design-System Migration
**Goal**: Every Deckify surface—QAM, Sidebar, Now Playing, Library/Settings tabs, Lyrics, TV Split-View, Modals, and In-Game Overlay—shares a sleek, accessible, CSS Loader-compatible visual design system while staying within the `1.75 MB` bundle budget.
**Depends on**: Phase 54, Phase 55
**Requirements**: UI-01, UI-02, UI-03, UI-04, UI-05, UI-06
**Success Criteria** (what must be TRUE):
  1. Unified design tokens in `src/shared/theme/` + cleaned `src/core/styles.ts` resolve the `--deckify-surface-hover`/`--gpSystemLightGrey` collision and both double-wrapped `--deckify-focus-ring` sites, use `tabular-nums`, stay CSS Loader compatible, and enforce WCAG relative luminance (`>= 4.5:1` text / `>= 3.0:1` UI) in `accentTheme.ts`.
  2. QAM (`999.1`) renders a clean 2-row transport layout inside ~300px width, promotes `"Open Deckify"` even during playback, and removes `.blur()` on button clicks; Expanded Modal shell and `Sidebar` present crisp hierarchy, active indicators, high-contrast focus rings, and a refined mini-widget.
  3. `NowPlayingTab`, `LyricsTab`, and `TvSplitView` deliver balanced artwork/context-chip composition, refined karaoke/translation typography, and responsive `1280x800` / `1080p` / `4K` layouts; Library, Search, Discovery, Queue, Local Music, Soundtracks, Devices, Stats, and Settings tabs (including larger-target `EqBandFaders`) align to the shared design system.
  4. `DeckifyOverlay` and all sub-modals reflect the visual refresh with redundant `backdrop-filter: blur(12px)` over opaque `#0E141B` removed, computed `pointer-events: none` verified by automated test, and repeated inline styles migrated to `.deckify-*` classes so `pnpm run check:bundle` passes `dist/index.js <= 1.75 MB`.
**Plans**: TBD
**UI hint**: yes
**Workflow note**: Run `/gsd-ui-phase 56` and/or `/gsd-sketch` before planning/implementing Phase 56! Preemptively split `DeckifyOverlay.tsx` (791L) / `settingsAudioCards.tsx` (785L) if edits would approach the 800-line cap, and run `pnpm run check:bundle` after each revamped surface.

### Phase 57: Release Hygiene, Version Sync & Live Steam Machine Verification
**Goal**: All version manifests and docs align on `0.9.0-beta.3`, every automated CI gate passes, and live Steam Machine hardware/CDP verification proves zero-relogin persistence, socket security, process cleanup, modal navigation, focus rings, and overlay passthrough.
**Depends on**: Phase 51, Phase 52, Phase 53, Phase 54, Phase 55, Phase 56
**Requirements**: CI-04, CI-06
**Success Criteria** (what must be TRUE):
  1. All version manifests and documentation match `0.9.0-beta.3` / `0.9.0b3` (`package.json`, `pyproject.toml`, `README*.md`, `CHANGELOG.md`, `site/`, `SECURITY.md`, `docs/COMPATIBILITY.md`) and `pnpm run check:docs` passes.
  2. Full CI gate sweep passes locally (`check_file_size.py`, `check_import_layering.py`, `check_test_parity.py`, `ruff`, `codegen:check`, `check:bundle`, pytest, Vitest with coverage thresholds).
  3. Live Steam Machine SSH & bundled modular CDP verification (`node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs`) passes covering `v0.9.0-beta.3`: zero-relogin auth persistence across deploy/restart, shared `OAuthQrModal`, `deck:deck 0o600` event socket, zero orphan PIDs, `ModalRoot` + 3x3 picker grid + computed focus rings, `--deckify-surface-hover`, and overlay `pointer-events: none`.
**Plans**: TBD

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 51. CI Gate Recovery & Preemptive Backend Splits | 3/3 | Complete    | 2026-12-30 |
| 52. Contracts, Auth Persistence & Shared OAuthQrModal | 5/5 | Complete    | 2026-12-31 |
| 53. Backend Silent Breakages & Audio/PipeWire Hardening | 5/5 | Complete    | 2026-12-31 |
| 54. Frontend Core Consolidation, Controller UX & Modal Fixes | 5/5 | Complete    | 2026-12-31 |
| 55. Playback & Content Features (Context Jump, Lyrics & Podcast Chapters) | 5/5 | Complete    | 2026-12-31 |
| 56. Full-App UI/UX Visual Revamp & Design-System Migration | 5/5 | Complete    | 2027-01-01 |
| 57. Release Hygiene, Version Sync & Live Steam Machine Verification | 2/2 | Complete    | 2027-01-01 |
| 58. Test Suite Green Recovery & Static Gate Hygiene | 1/1 | Complete    | 2027-01-01 |
| 59. Bundle Headroom & Build Optimization | 1/1 | Complete    | 2027-01-01 |
| 60. Adaptive Translation Font Scaling for 10-Foot TV UI | 1/1 | Complete    | 2027-01-01 |
| 61. Translation Font Size UI Slider & Live CSS Binding | 1/1 | Complete    | 2027-01-01 |

## Backlog & Future Milestones

### `v1.0 RC` Carry-Forward (unimpacted by `v0.9.0-beta.3`)

Remaining deferred verification items carried forward to `v1.0 RC` per `REQUIREMENTS.md` (`RC-01`..`RC-04`); the old placeholder Phase 51 section has been superseded by `v0.9.0-beta.3` Phases 51–57 above:

- [ ] **RC-01**: Remaining unimpacted legacy `DEF-01`..`DEF-08` hardware UAT items (`v0.9.0-beta.1` `42-UAT.md`, `44-UAT.md`, `45-UAT.md`, and `39/41/42/44/45-VERIFICATION.md`). *(Items directly fixed in `v0.9.0-beta.3` — e.g. `APP-05` Auth QR, `lifecycle.py` 804L, `LatencyCalibrationModal`, Cutscene, and `has_acp5x` — are resolved in Phases 51–53/54.)*
- [ ] **RC-02**: Execute Phase 47 31-item security/hardware UAT checklist on live hardware.
- [ ] **RC-03**: Confirm Decky `3.3.1` + Steam Stable backward compatibility for `@decky/ui` 5 (Phase 47.5).
- [ ] **RC-04**: Refresh stale Phase 48 verification fingerprint after `v0.9.0-beta.3` contract/i18n updates.

### Phase 999.1: Follow-up — Phase 09 deferred UAT follow-up: Test 2 (BACKLOG)

**Goal:** Resolve the UAT checkpoint deferred during Phase 09 verification
**Source phase:** 09
**Deferred at:** 2026-11-15 during /gsd-verify-work 09 session completion
**Status note:** Absorbed into **Phase 56 (`UI-02`)** for `v0.9.0-beta.3` QAM UX/styling revamp.
**Follow-ups:**
- [ ] Test 2: QAM UX/styling verbeteren en ooit kijken naar hoe Steamcord is gemaakt en hoe zij dit aanpakken (deferred 2026-11-15 → absorbed in Phase 56 / `UI-02`)

### Phase 999.2: Follow-up — Phase 15 deferred UAT follow-up: Test 2 (BACKLOG)

**Goal:** Resolve the UAT checkpoint deferred during Phase 15 verification
**Source phase:** 15
**Deferred at:** 2026-11-16 during /gsd-verify-work 15 session completion
**Status note:** `has_acp5x` auto-hide of `Deck Speakers` is absorbed into **Phase 52 (`AUDIO-07`)**, and preamp `_lock`/active band preservation is absorbed into **Phase 53 (`AUDIO-05`)**. Remaining manual custom preamp UI override / `TV / Soundbar` preset items stay tracked here unless pulled into Phase 56/future work.
**Follow-ups:**
- [ ] Test 2: Preamp handmatig custom kunnen aanpassen in SettingsTab (naast of als override op automatische negatieve preamp) (deferred 2026-11-16; backend `_lock`/band preservation in Phase 53 / `AUDIO-05`)
- [ ] Steam Machine EQ preset: `TV / Soundbar` preset toevoegen en/of `Deck Speakers` automatisch vervangen/verbergen wanneer er geen Steam Deck `acp5x` interne speakers aanwezig zijn (deferred 2026-11-16; `has_acp5x` auto-hide absorbed in Phase 52 / `AUDIO-07`)
