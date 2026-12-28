# Milestones

## v0.9.0-beta.2 Audit Remediation & 1.0 Hardening (Shipped: 2026-12-29)

**Phases completed:** 8 phases, 59 plans, 37 tasks
**Closeout type:** `override_closeout` — Known verification overrides: 1 newly acknowledged, 50 carried forward from a prior close (see STATE.md Deferred Items)

### Known Gaps

- **`check_file_size.py` regression (`OPS-10`):** `py_modules/domains/audio/lifecycle.py` is 804 lines (> 800 budget) after commit `86782f20`.
- **`APP-05` OAuth QR "Add Account" flow:** `QuickAccessMenu.tsx:358,424` and `modalTabRenderer.tsx:360-372` discard `landing_url` without showing a QR modal.
- **Phase 47 (`47-VERIFICATION.md`):** `human_needed` — 31-item hardware UAT open; `47-VALIDATION.md` still `draft`.
- **Phase 47.5 (`@decky/ui` 5 / `@decky/api` 1.2):** code-complete, missing `VERIFICATION.md`/`VALIDATION.md` and Decky 4.0.0 / 3.3.1 hardware UAT.
- **Phase 48 (`init.manager`):** `verification_status: stale` after `50.1.1` edits to `src/core/rpc/{base,index,settings}.ts` and `src/i18n/index.ts`.
- **Phase 51 (`DEF-01`..`DEF-08`):** 8 deferred `v0.9.0-beta.1` UAT/verification items not yet started.
- **Metadata hygiene:** `REQUIREMENTS.md` had 5/283 checkboxes checked; `package.json` version still `0.8.0-beta.6`.

**Key accomplishments:**
- Aligned all four destructive frontend-to-backend RPC wrappers 1:1 with Python mixins, redacted Valibot `.input` payload logging, added default RPC timeout and `withAbortSignal` settled guards, and fixed the Sleep Timer Power-Off toggle.
- Stabilized store derived selectors, `useTranslation()` handles, modal unmount/pagination lifecycles, and QAM profile-switcher callbacks to stop infinite re-renders, double-close corruption, and clock-tick RPC churn.
- Dual-unlock Pocket Mode (`L1+R1` + `pointerId` touch-hold + keyboard fallback) with suspend-jump resets, persistent Gamescope composition, strict PlaylistCleaner position validation/deduplication, and OnboardingWizardModal focus/Escape handling.
- Unified Python contracts, `SettingsV2` v2-only persistence, pure-stdlib `scripts/codegen.py` SSOT generation (11 artifacts with LF endings), and atomic `SyncedLine.time_ms` rename.
- Fixed `refresh_local_track_metadata`, `enter_pocket_mode`, and `get_track_canvas` backend RPC bugs, brought `RPC_SPECS` into 1:1 parity with all 178 `main.Plugin` public callables, aligned violated `v.strictObject` response contracts under D-13, and added `tests/contract/test_codegen_contracts.py`.
- Geconsolideerde coverage-config (`pyproject.toml` met `branch = true`, `.coveragerc` verwijderd), per-laag Python-ratchet, `jsdom`/`@testing-library/react`-harness met echte React 18.3.1 `SilentBanner`-spike (13/13 groen) en ESLint-cap verlaagd naar 118 (0 errors, 118 warnings; 74/74 Vitest-bestanden, 844/844 tests groen).
- FakeClock fixture ingevoerd en alle 29 non-zero sleeps in rpc/features-tests verwijderd (37.49s → 23.76s), `py_modules/rpc` op 100.00% lines + branches gebracht (ratchet floor → 100.0), en gerichte tests toegevoegd voor `py_modules/features` (78.61% → 79.27%).
- `main.py` op 100,00% lines & branches (ratchet 100.0), alle 6 `50-07`-sleep-bestanden sleep-vrij met geschrompelde allowlists, en `py_modules/integrations` opgetrokken van 78,94% naar ~82,02% combined (ratchet 78.0 → 81.0).
- `contracts` op 100.00% statements en branches (floor 100.0), nul echte sleeps en nul ongemotiveerde pragmas in de gehele Python-codebase (beide allowlists leeg).
- Alle 18 niet-settings feature-testbestanden gemigreerd naar echte React + jsdom + RTL (met MSW in `DiscoveryTab.test.tsx`), echte click-propagatiebug in `QueueTab.tsx` gefixt, ESLint-cap verlaagd van 95 naar 70 (0 errors, 70 warnings) en per-file coverage-baseline voor alle 27 niet-settings `src/features/`-bestanden vastgelegd.
- Hardened `install.sh`, `uninstall.sh`, and `deploy.sh` restgaps under `set -eu` / `set -euo pipefail`, tar link/special-entry rejection with staging re-check, Deckify marker validation with orphaned librespot cleanup, and parametrized `DECK_USER`/`DECK_DIR`, proven with fake-HOME and stubbed-SSH unit tests.
- Alle nieuwe kwaliteits- en veiligheidsgates staan blokkerend in CI, permissions zijn per job gescoped, file-size overschrijdingen zijn gesplitst zonder allowlist te verruimen, en ruleset `28869787` (`main-protection`) op `Siroopfles/Deckify` vereist nu alle 12 checks.
- Live two-layer CDP verification is now active on the Steam Machine (`deck@192.168.178.208:22`), with `playwright@1.66.1` exact-pinned, a blocking feature smoke passing 11/11 with 0 RPC warnings, and Phase 46 promoted out of draft.
- Decomposed all 3 over-budget `py:core` monoliths (`config.py`, `settings_rpc.py`, `resilience.py`) into strictly typed, downward-only core siblings, shrinking `scripts/check_file_size.py` `ALLOWLIST` from 33 to 30 entries while holding 100.00% `core` branch coverage.
- 15s timeout-wrapper op `get_locale`, dode `invokeOk`-export verwijderd met behoud van contract-regressiecheck, en overbodige `as unknown as` boundary-casts opgeschoond.
- Tightened `21-phase41-studio.mjs` waits with a 180s CDP `runBudgetMs`, migrated `search_history` persistence to v2 `playback.search_history`, and made boot startup/process monitoring backend-aware with intentional-stop guards.
- Voltooid (7/7 JS/TS/contract/build/bundle gates groen, gerichte Python-tests groen, `test_py_r7_domains_c.py` Windows `SIGCONT`-guard gefixt, en `48-VALIDATION.md` + `49-VALIDATION.md` gepromoveerd naar `validated` / `nyquist_compliant: true`).

---

## v0.9.0-beta.1 UI/UX Revamp, Settings Overhaul & Next-Gen Features (Shipped: 2026-12-15)

**Phases completed:** 8 phases, 47 plans, 44 tasks

**Key accomplishments:**
- Decomposed the monolithic `SettingsTab.tsx` into 6 category components driven by a shared search registry, with a lazy Cache & Storage Dashboard and read-only Decky/CEF health row.
- Wired the Steam Menu `Y`-button 1–9 live position picker persisted in `DECKIFY_MENU_POSITION` and added the playlist-only `"Move to Folder"` action and guarded `FolderPickerModal`.
- Implemented the 4-step `OnboardingWizardModal` (`UI-03`) and wired both `OnboardingWizardModal` and `FolderPickerModal` (`UI-05`) into `DeckifyExpandedModal` with `blocked` D-pad focus guards and intact L1/R1 tab cycling.
- Refreshed `QuickAccessMenu.tsx` with unified semantic CSS token styling, resolved the `2026-11-21` Decky Loader todo via read-only Steam Machine SSH diagnostics (`v4.0.0-pre2` active, port `9229` listening), and added the modular `19-phase39-ui-revamp.mjs` CDP test compiled into `scripts/steam-cdp-verify.mjs`.
- Pure-stdlib Spotify Canvas CDP resolver (`ECO-02`) with strict `https://` allowlist and Eco-Mode gating, plus crash-resilient OLED Pocket Mode backlight controller (`ECO-03`) with atomic `0o600` snapshots and symlink guards
- Pure-stdlib Wake-on-LAN UDP magic packet sender/reachability probe (ECO-04) and local Home Assistant HTTP Webhook + MQTT 3.1.1 QoS 0 emitter with RFC1918 SSRF guard, 0o600 secret storage, and dual redaction (ECO-05)
- Pure-stdlib UID 1000 `deck` Spotify Flatpak (`com.spotify.Client`) installer service with `LD_LIBRARY_PATH` stripping, live regex progress parsing, ~4 Hz throttled events, terminate-then-kill cancellation, and automatic post-install re-detection.
- Wired all Phase 44 Wave 1 backend modules into SettingsV2, typed RPC contracts, `main.py` handlers with startup Pocket Mode recovery, `rpcClient.ts`, the unbound `pocket_mode` chord, and all 9 i18n locales.
- Extended DeckifyOverlay with tv-corner 10-foot mini-HUD and opt-in Canvas fallback, built pure-black OLED PocketModeOverlay with 2000ms hold-to-unlock, and wired all ECO-01..ECO-03 controls into TvSplitView, NowPlayingTab, QuickAccessMenu, and AppearanceHudCategory.
- Wake-on-LAN controls in DevicesTab/Settings, Home Assistant Webhook/MQTT configuration with isolated secret RPCs, 1-click Spotify Flatpak installer in Settings and Onboarding Wizard, and bundled read-only CDP verification suite (`24-phase44-eco`)
- Pure-stdlib 5-check read-only Safe Mode diagnostic runner and idempotent `feature_kill_switches` snapshot/restore state machine with 12 offline unit tests
- Wired Safe Mode (`SAFE-01`) and Layout Portability (`SAFE-02`) end-to-end across `DEFAULT_SETTINGS`, `SettingsV2`, `RPC_SPECS`, codegen, `settings_rpc.py`, `main.py` (`@rpc_safe`), `src/core/rpcClient.ts`, and all 9 locales with zero contract drift and 100% i18n parity
- Implemented diagnostic-gated `SafeModeRecoveryCard` inside `SystemStorageCategory`, the subtle quarantine-only warning banner in `QuickAccessMenu`, and the `Layout & Device Profile` mode toggle/preview/confirmation workflow in `BackupManagerCard` with zero `flow-children="row"` attributes and 664/664 Vitest tests passing
- Added the strictly read-only `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs` module, rebuilt `scripts/steam-cdp-verify.mjs` (18/18 suites, `node --check` passed), executed the full CI quality gate matrix with zero relaxed thresholds, and ran read-only Steam Machine preflight + SSH reachability checks.
- Fixed coalescer unhandled rejections (`BUG-04`), added `imagePipeline` memory cache fast-path (`BUG-07`), hardened `install.sh`/`deploy.sh` (`BUG-10`), added `.gitattributes` (`D-11`), localized `LatencyCalibrationModal.tsx` across all 9 locales (`AUDIT-02`), and fixed pytest `decky` shim leakage + `test_ducking_settings_tab_card_ui` (`AUDIT-03`).
- Removed the last 4 legacy `sys.modules.get("main")` fallback lookups from `py_modules/core/` (`app_context.py`, `resilience.py`, `config.py`, `process.py`) and migrated all 6 affected test modules to patch owning core/domain modules directly.

---

## v0.8.0-beta.7 CI Strict Quality Gates & PR #29 Closure (Shipped: 2026-12-13)

**Phases completed:** 1 phase, 7 plans, 18 tasks
**Closeout type:** `verified_closeout` — 5/5 requirements complete (`CI-01`..`CI-05`), 6/6 UAT checks passed (`38-UAT.md`), PR #29 merged into `main` (`f71fc40fe131eb73e94cafb80f5f9921cd457fd2`).

**Key accomplishments:**
- Restored the full `ruff` rule set (`E`, `F`, `I`, `UP`, `B`, `SIM`) with zero temporary ignores, deduplicated 44 duplicate `HANZI_PINYIN` keys in `py_modules/features/cjk_tables.py`, and resolved `pactl` `B607` Bandit sites in `py_modules/domains/playback/volume.py`.
- Replaced the leaking `strict = true` override in `pyproject.toml` with explicit strict `mypy` flags scoped to `py_modules/contracts` and `py_modules/core` (`Success: no issues found in 24 source files`).
- Raised global Vitest coverage from 76.08% to **95.18% statements / 96.55% functions / 96.75% lines** (55/55 files, 578/578 tests) with `vitest.config.ts` untouched at 95%.
- Raised Python backend coverage to **96.24% local / 96.33% CI** across `py_modules/{core,contracts,domains}`, updated `scripts/check_test_parity.py` to the archived v0.8.0-beta.6 baseline, fixed 3 stale post-Phase-37.4 e2e assertions, and resolved 2 CI-only Hypothesis fuzz failures (`normalize_appid(float('inf'))` and `test_lrc_parsers_arbitrary_malformed_lines`).
- Aligned GitHub Ruleset `28869787` (`main-protection`) from legacy `Python Unit Tests` to `Python Verification Pyramid`, confirmed 17/17 non-skipped named checks `SUCCESS` and 24/24 review threads resolved, and merged PR #29 into `main`.

## v0.8.0-beta.6 Industry Standards Modernization & Beta Readiness (Shipped: 2026-12-13)

**Phases completed:** 12 phases, 66 plans, 125 tasks
**Closeout type:** `override_closeout` — Known verification overrides: 6 newly acknowledged, 47 carried forward (all 55/55 requirements verified, 12/12 Nyquist compliant, 6/6 E2E flows wired).

**Key accomplishments:**
- Domain directory skeleton, `AppContext` dependency injection, `FeatureRegistry` with 12 runtime kill-switches + session quarantine, and `SleepTimerManager` tracer wired end-to-end in `main.py`
- Authored `docs/adr/README.md` and 5 full-MADR Architecture Decision Records (`0001`–`0005`) documenting Deckify's Base64 CSP image proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire isolation, Spotify CEF CDP `Platform.Registry` bridge, and Decky `__name__ == "_"` sandbox handling.
- Relocated all 17 standalone backend modules into `py_modules/{features,domains/audio,integrations}/`, decomposed `cdp_bridge.py` (3,314 lines) into 6 focused `cdp/` submodules, and decomposed `mpris.py` (1,545 lines) into `mpris/{dbus_wire,service,worker}.py` with verified 3-level `_PLUGIN_ROOT` resolution
- Decomposed `rpc_playback.py`, `rpc_library.py`, `volume.py`, `lyrics_offsets.py`, and `main.py` into `py_modules/domains/{playback,library}/` and a 799-line `Plugin` composition root wired to all 12 `FeatureRegistry` kill-switches
- Pure-stdlib Python dataclass contracts in `py_modules/contracts/` generating JSON Schemas, TypeScript interfaces, and Valibot `v.strictObject`/`v.looseObject` validators via `scripts/codegen.py`, wired into `src/core/rpcClient.ts` and Husky `codegen:check`.
- Pure-stdlib crash-safe atomic file I/O (`NamedTemporaryFile` + `fsync` + `os.replace` + `.corrupt.<ts>` quarantine) and thread-safe deduplicated `DeprecationRegistry`
- Backend-authoritative `PlaybackStateMachine` (`STATE-01`) with 8 FSM states, monotonic `seq`, per-boot `boot_id`, engine-dependent source priority, 1.8s user-intent protection, and `device_scope` (`local`/`remote`), wired into `resilience.py`, `polling.py`, `controls.py`, `settings_rpc.py`, and `main.py`.
- `SettingsV2` 6-domain dataclass schema (`py_modules/contracts/settings.py`) with generated `SETTINGS_META` (`src/contracts/settingsMeta.ts`), eager `v1 -> v2` migration with `.v1.bak` + `0o600` `tokens.json` extraction, crash-safe `atomic_write_json` persistence, and `DeprecationRegistry` wiring.
- Unified SQLite WAL `StorageService` (`deckify.db`) with startup corruption quarantine, one-time `.migrated.bak` JSON migration, shutdown `wal_checkpoint(TRUNCATE)`, bounded LRU/TTL cache eviction, and domain/feature wiring
- Wired `StorageService`, `PlaybackStateMachine`, `SettingsV2`, and `DeprecationRegistry` into `AppContext`/`main.py`, enforced `seq`/`boot_id` ordering with a non-blocking `PlaybackStatusPill` in QAM/Modal, bound `SettingsTab` controls to `SETTINGS_META`, and bundled `15-phase32-contracts-fsm.mjs`.
- Priority-aware `TokenBucketScheduler` (`RESIL-02`), `spotify_api`/`lrclib` `CircuitBreaker` wiring (`RESIL-01`), open-breaker polling pause + `StatusResponse.device_name`, and `main.py` `TaskSupervisor` + `@rpc_safe` lifecycle hardening (`RESIL-04`, `RESIL-05`).
- Hardened PipeWire hot-plug sink-loss auto-pause, paused reconnect binding, `steamwebhelper`/`Chromium` stream isolation, and `librespot` ReplayGain `"track"` default.
- Trailing 220ms/150ms input coalescing utilities, AbortSignal-aware RPC client, 220ms seek clock alignment, and silent AbortController cancellation across all 7 dynamic tabs
- Circuit-breaker `Reconnecting…` pill, passive `Playing on {deviceName}` Connect handoff with `"Switch to Deck"` CTA, coalesced QAM/modal controls, `SETTINGS_META`-bound audio guardrails, and deduplicated `audio_sink_event` notifications
- Symlink-root-preserving `resolve_safe_cache_path` guard enforced across image proxy, lyrics `.lrc` cache, and profile backup storage
- Implemented pure-stdlib `RedactingFilter` rotating logging, `factory_reset` storage/cache teardown, and `uninstall.sh` default cache removal with TTY-gated `--purge`.
- Implemented anonymized `0o600` Diagnostics Zip export, wired `setup_logging`, `factory_reset`, and `export_diagnostics_zip` into `main.py` and `SettingsTab`, hardened `install.sh` with `SHA256SUMS.txt` verification, and added `scripts/check_decky_compliance.py`.
- Configured Gitleaks, Bandit, and Semgrep SAST rulesets with graceful `.husky/pre-commit` hooks, and implemented deterministic `THIRD_PARTY_LICENSES` / `NOTICE` generation with CI `--check` drift detection.
- Published GitHub community health docs (`CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`), `@Siroopfles` `CODEOWNERS`, SteamOS-aware YAML Issue Forms, 8-Invariant PR checklist, and weekly `dependabot.yml` targeting `Siroopfles/Deckify`.
- Upgraded `.github/workflows/ci.yml` and `.github/workflows/release.yml` with SHA-pinned SAST, secret scanning, dependency audits, Decky Store compliance, license bundling, `git-cliff` (`cliff.toml`), `SHA256SUMS.txt`, SLSA provenance, `docs/branch-protection.md`, and `tests/unit/test_github_env.py` targeting `Siroopfles/Deckify`.
- Replaced hardcoded nested `upload-artifact` copy paths in `.github/workflows/release.yml` with scoped `find` lookups and fail-fast diagnostics, backed by a regression test in `tests/unit/test_github_env.py`.
- Focus-pinned `@tanstack/react-virtual` `VirtualList` (`useFlushSync: false`) wired into `QueueTab` with `_rowKey` `getItemKey` and Grab/Move `scrollToIndex`, plus `DeckifyErrorBoundary` and zero-CLS `SkeletonLoader` primitives.
- Rolled out `VirtualList` (`useFlushSync: false`), `SkeletonList`, `useVirtualListJump` L2/R2 `scrollToIndex` focus transfer, `EmptyStateBox`, touch/mouse parity (`•••` 44px button + `onContextMenu`), and sub-modal focus restoration across `TrackRowItem`, 5 sub-modals, and all 7 remaining long-list tabs.
- Synchronized all 4 documentation files to v0.8.0-beta.3, locked in 1.50 MB bundle budget and docs-sync CI gates, and bundled the Phase 35 CDP verification suite (`16-phase35-frontend-ux.mjs`)
- SQLite v2 `offline_mutation_outbox` with LWW compaction, permanent 403/404/410 isolation, and offline queuing across likes, playlists, and lyrics offsets
- Extended `SettingsV2` via `codegen`, implemented battery-aware N+1/N+2 `PrefetchCoordinator` at `PRIORITY_BACKGROUND`, and added `StorageService` 45s write coalescing and dynamic `cache_quota_mb` eviction
- Upgraded `ProfileBackupManager` to schema v2 with canonical SHA-256 checksums, Steam Deck ↔ Steam Machine hardware-field preservation, `~/Downloads` path-safe IO, pre-import preview diffs, Merge/Overwrite modes with automatic pre-import safety backups, and explicit `allow_unverified` override.
- Implemented pure-stdlib SteamOS mode detection (`gamepadui`/`desktop`/`headless`), symmetric launch/exit hysteresis in `SoundtrackManager`, and `mtime`-invalidated `shortcuts.vdf` reloading with unsigned 32-bit AppID normalization and title/exe fallback.
- Wired Phase 36 backend RPCs, lifecycle coalescing flushes, prefetch triggers, and Desktop Mode chord gating, and implemented chord collision warnings, two-stage backup preview/override UI, cache-quota slider, and offline outbox management across all 9 locales
- Wired `offline_outbox_ready` and `steamos_mode_changed` listeners with `bannerBus`/toast sync confirmation, added QAM Offline Sync Queue and TV layout override controls, implemented state-preserving Handheld ↔ `TvSplitView` transitions with `TvLayoutTransition.test.tsx`, completed 9-locale i18n parity, and added `scripts/cdp-tests/17-phase36-hardware.mjs`
- Unified `pyproject.toml` (ruff, strict mypy, pytest, 95% coverage, mutmut), ESLint 10 AST rules (`deckify/valid-i18n-key`, `flow-children="row"`, raw `<img>`), `<DeckifyImage>` migration across all 4 call sites, and `scripts/dev-watch.mjs` (`pnpm run dev:sync`).
- Decomposed frontend test monoliths (`src/index.test.tsx`, `src/components/DeckifyExpandedModal.test.tsx`) and 47 legacy Python root tests into the modular verification pyramid with 100% assertion parity (`988/988` Python cases, `542/542` Vitest cases) and `>= 95%` core coverage thresholds in `vitest.config.ts`.
- Hypothesis and fast-check property fuzzers, deterministic fault-injection chaos tests, and the 24-hour Steam Machine RSS/FD/TaskSupervisor/cache soak harness implemented and verified.
- Delivered the SteamOS/Decky/CDP compatibility matrix (`COMPAT-01`), automated CDP selector-resilience suite (`18-compat-selectors.mjs`), and snapshot-protected live Steam Machine canary wrappers (`ENG-05`) in Bash and PowerShell.
- Deterministic offline `vcrpy` (`record_mode="none"`) and `msw/node` (`onUnhandledFrame`/`onUnhandledRequest: "error"`) integration suites with automatic OAuth token scrubbing, plus fast `unit` + `contract` pre-commit wiring.
- StorageService now accepts and clamps `cache_quota_mb` on initialization, and the SteamOS soak and canary scripts handle `PluginLoader` PID matching and missing local `playwright` cleanly.
- Fixed modal horizontal overflow, `Fixed Volume` wrapping, and deterministic `tv-play-pause-btn` targeting, and aligned CDP test modules (`02`, `03`, `05`, `_bootstrap`) with Phase 35/36 UI labels and selectors.
- Resolved Phase 37 UAT gap `G-37-2` by implementing `DockAudioSwitcher.on_tv_mode_changed` with fault isolation in `Plugin.set_tv_mode_active`, eliminating horizontal `scrollWidth` overflow and `engineStatus` badge wrapping in `DevicesTab`/`SoundtracksTab`/`DeckifyExpandedModal`, and verifying all 11/11 CDP suites on the live Steam Machine.
- Fixed unreachable `StorageService` re-initialization in `py_modules/core/privacy.py`, aligned all package/docs/planning metadata on `v0.8.0-beta.6`, and installed `msw`/`fast-check` devDependencies.
- Completed end-to-end Valibot RPC contract coverage across all 79 remaining frontend RPCs in `py_modules/contracts/rpc.py` + `src/core/rpcClient.ts` and migrated `pluginRuntime.tsx`, `usePlaybackStatus.ts`, `imagePipeline.ts`, and `useFeatureStatuses.ts` off raw `callable()`.
- Alle 8 ontbrekende Fase 33- en Fase 34-vereisten (`RESIL-03`, `RESIL-04`, `AUDIO-03`, `SEC-02`, `ENG-03`, `GH-01`, `GH-02`, `GH-04`) zijn aangevuld in de `requirements-completed` YAML-frontmatter van de bijbehorende `SUMMARY.md`-bestanden.
- Backfilled all 11 missing `requirements-completed` IDs across Phase 35 (`35-01..35-05`) and Phase 37 (`37-01..37-06`) `SUMMARY.md` files, completing 3-source requirement traceability for `DEBT-01`.
- All 8 automated verification gates passed (`559` Vitest + `788` pytest unit tests, 0 lint/type/codegen/docs/bundle/compliance errors) and `VALIDATION.md` for Phases 31, 32, 36, 37, and 37.1 promoted to `status: validated` and `nyquist_compliant: true`.
- Exposed `Plugin.get_deprecation_warnings` with a 107-method `RPC_SPECS` contract guard, fixed synchronous `dock_sw.start()` watchdog recovery, and closed `factory_reset`, `clearOfflineOutbox`, and `pyproject.toml` audit warnings
- Aligned `rpcClient.toggleLike` (`toggle_like_track`) and `rpcClient.setNativeMix` (`set_native_playlist_mix`) 1:1 with `RPC_SPECS` and `main.Plugin`, enforced by a cross-layer contract test and verified across all 561 Vitest and 840 Python unit/contract tests
- Eliminated all 118 ESLint warnings across `QuickAccessMenu.tsx` (60 -> 0) and `DeckifyExpandedModal.tsx` (58 -> 0) while keeping 53/53 Vitest test files (561/561 tests) green.
- Eliminated all 129 ESLint warnings across all 20 files in `src/features/` (`settings`, `library`, `playback`, `soundtracks`, `stats`) with zero `eslint-disable` comments.
- Removed all 29 frontend transitional re-export shims, consolidated 53 canonical implementations and co-located tests into `src/{app,features,shared}/`, eliminated the Rollup circular dependency warning, rebuilt `dist/index.js` (1.235 MB <= 1.50 MB), and passed the full verification gate.

---

## v0.7 Studio, Living Room TV, Offline Travel & Ultimate Immersion (Shipped: 2026-12-03)

**Phases completed:** 13 phases, 98 plans, 171 tasks
**Known verification overrides:** 47 newly acknowledged, 0 carried forward from a prior close (see STATE.md Deferred Items)

**Key accomplishments:**
- 3-layer ephemeral PipeWire EQ manager, 100% local VolumeFader ceiling/ducking engine, sequenced SoundtrackManager lifecycle without cloud volume calls, and SoundtracksTab EQ preset selector
- Boot-time EQ/volume crash recovery, post-debounce ducking coordination, live profile override hot-apply, and validated `preview_eq_bands`/`clear_eq_preview` RPCs wired in `main.py`
- Shared 10-band ISO fader renderer (`EqBandFaders.tsx`), controller-navigable `GameEqModal` with live `pw-cli` preview and restore-on-cancel/save lifecycle, Wave 0 Vitest coverage, and `SettingsTab` Active Game EQ Override badge + global isolation
- Integrated `Edit Game EQ` -> `GameEqModal`, dual Volume/Ducking sliders with live running-game flush, two-step profile deletion, `DeckifyExpandedModal` baseline prop wiring, and QAM `GAME VOL` / `effective_volume` display across Phase 19
- Closed all 4 UAT `G-19-2` root causes with explicit `SoundtracksTab` volume/ducking `ToggleField`s, `width: "auto"` `DialogButton`s, `GameEqModal` native `ModalRoot` surface & `MAINTAIN_X` two-row layout, QAM/VDF `app_name` resolution & self-healing, and a dedicated full-width `SettingsTab` override banner
- Silent 3.5s `SilentBanner` track-change HUD tracer slice via `bannerBus` plus synchronized TypeScript/Python validation and persistence for `silent_banner_enabled` and `gamepad_chord_bindings`.
- Pure 1–4 button `ChordMatcher` with Valve-reserved/duplicate validation and 4s `guideHeld` expiry (`src/chords.ts`), wired across all 8 in-game controller actions in `src/index.tsx` with modal/recording isolation, optimistic Like rollback, Pinned Playlist cycling, and Lyrics HUD persistence.
- Interactive press-to-record `ChordBindingsCard` component (`src/components/tabs/ChordBindingsCard.tsx`) with `Silent HUD Banner` toggle, 5-second controller capture, inline validation, and two-step `Reset All Chords`, mounted via JSX in `SettingsTab.tsx` with optimistic full-8-key persistence and full Phase 20 verification passing.
- Decoupled `silent_banner_position` from `overlay_enabled`/`overlay_position` and replaced the Steam `toaster.toast` sound fallback with a volume-scaled Web Audio chime alongside `SilentBanner`
- Shipped unbound `[]` default chord bindings with STEAM/QAM button rejection, `SteamClient.Input.RegisterForControllerInputMessages` in-game chord capture, and `EUIComposition.Notification` Gamescope compositing for `DeckifyOverlay` and `SilentBanner`.
- Added Steam Controller 2026 D-pad `20..23` mappings in `src/chords.ts` and upgraded `setupChordListener()` / `unregisterHandle()` in `src/index.tsx` for dual `RegisterForControllerInputMessages` signatures, `RegisterForControllerStateChanges` bitmask fallback, lowercase `.unregister()`, `deck_resumed` re-subscription, and 50ms-deduplicated backend `controller_input` events.
- Implemented the `THEME-01` 32x32 `<canvas>` cover-art accent extractor with WCAG `L >= 55%` clamping, cross-root `:root` CSS variable bus, and core Modal/HUD/Banner/InteractiveRow/DeckifyImage token and `animations_suspended` integration.
- Migrated 5 shared common UI components and 5 first-wave Expanded Modal tab components from hardcoded Spotify green literals to `--deckify-accent` / `--deckify-accent-rgb` CSS custom properties with `#1DB954` / `29, 185, 84` fallbacks.
- Migrated the remaining 9 Expanded Modal tab components (`GameEqModal`, `LikedSongsTab`, `LyricsTab`, `NowPlayingTab`, `PlaylistsTab`, `PodcastsTab`, `QueueTab`, `SearchTab`, `SoundtracksTab`) from hardcoded Spotify green literals to `--deckify-accent` / `--deckify-accent-rgb` CSS custom properties with `#1DB954` / `29, 185, 84` fallbacks.
- Implemented Accent Theme and Handheld Battery Eco-Mode cards in SettingsTab.tsx, wired themeBus sync, eco_status_changed events, and QAM Eco-Sleep Active + Wake & Play in src/index.tsx, and verified all 624 Python and 273 Vitest tests.
- Closed UAT gaps G-21-1 and G-21-2 by subscribing QAM `Content` and `SilentBanner` to `useAccentTheme()` and spreading `getThemeCssVars(accent, animationsSuspended)` onto their root DOM elements so accent themes cross Decky Loader's CEF window boundary.
- Enriched Connect device discovery, auto-waking 1-click playback pull, clamped remote device volume RPC, and upgraded DevicesTab UI with device type icons, engine badges, and debounced volume control
- Persistent `crossfade_seconds` (`0–12s`), 3-path Official Spotify Client `prefs`/CDP + `librespot` PipeWire `VolumeFader` boundary transitions, and debounced `SettingsTab` `SliderField`.
- Hardware-aware Connect Hub labels (Steam Deck / Steam Machine / Local Device), case-insensitive local device deduplication, and CEF flex truncation hardening for 40+ character Connect device names
- Removed the jarring `librespot` PipeWire dip-to-silence fallback in `main.py` and scoped `CrossfadeSettingRow` in `SettingsTab.tsx` to `spotify_client` with a disabled explanation for `librespot`
- Excluded `scope == "Device"` wireless peripheral batteries from `read_power_supply_state()` and added `"fremont"` DMI matching in `detect_host_hardware_label()` so Steam Machine hosts report `"Steam Machine"` instead of `"Local Device"`.
- Implemented zero-dependency pure-Python CJK phonetic romanization for Korean Revised Romanization, Japanese Hepburn Romaji, and Chinese Pinyin with song-level script disambiguation and NetEase `romalrc` alignment.
- Integrated NetEase `romalrc` persistence and `romanize.py` enrichment into `spotify.py`, and wired live per-track sync nudges (`trackLyricsOffsetMs`) and optional CJK romanization into `DeckifyOverlay` and `DeckifyOverlayWrapper`.
- LyricsTab cached badge, horizontal sync nudge/romanize toolbar, CJK dual-line rendering, DeckifyExpandedModal X/Y shortcuts & offline fallback guard, and SettingsTab romanization/cache controls
- Aligned the `DeckifyExpandedModal` bottom `controller-hint-bar` in Lyrics mode with `X -0.5s · Y +0.5s` sync nudge shortcuts and removed unreachable `lyrics` dead code from `onAction`
- Backend playback speed state machine (`0.5x`–`2.0x` CDP `PlayerAPI.setSpeed` with `librespot` fallback), `media_type` propagation with music `1.0x` auto-reset, `user-read-playback-position` scope bump, and `get_show_episodes` drill-down RPC.
- Pure podcast/audiobook playback helpers (`src/utils/playback.ts`), Phase 24 TypeScript contracts (`src/types.ts`), and `0.5x`–`2.0x` speed-scaled monotonic clock interpolation with mid-playback re-anchoring (`usePlaybackClock.ts` + `usePlaybackStatus.ts`)
- Spoken-content `-15s`/`+15s` smart-skip transport buttons and `@decky/ui` `0.5x`–`2.0x` speed `Dropdown` in `NowPlayingTab.tsx`, backed by Wave 0 unit tests
- Added `ShowEpisodesView`, horizontal `EpisodeFilterBar` (`All` / `Unplayed` / `In Progress`), and `EpisodeRow` bottom-pinned `4px` green progress bars with `"Played"` / `"{N}m left"` badges in `PodcastsTab.tsx`, backed by 4 passing Wave 0 unit tests.
- Wired L2/R2 15s smart-skip, `set_playback_speed` and `get_show_episodes` RPCs into `DeckifyExpandedModal.tsx`, and added the compact QAM speed cycle pill in `src/index.tsx`
- Fixed QAM `set_playback_speed` `_save_settings` `AttributeError`, removed duplicate `-15s`/`+15s` seek bar row with pointer-drag and D-pad Left/Right scrubbing on `ProgressScrubBar`, and adapted `TrackActionModal` wording for spoken content.
- Moved `ProgressScrubBar` pointer/touch dragging off `@decky/ui` `<Focusable>` onto a native `<div role="slider">` hit-target with `10px` vertical hit padding, `window`-level pointer tracking, and post-drag click deduplication.
- Made `ProgressScrubBar` focusable and selectable with the Steam Deck controller by passing `onActivate`, `onCancelButton`, `onOKActionDescription`, `data-deckify-focused`, and `aria-label="Seek Playback"` onto its `<Focusable>` and returning `true` from `handleGamepadDirection` on `DIR_LEFT`/`DIR_RIGHT`.
- Restored Search 2.0 and 3-tier Radio under Spotify Web API Development Mode by omitting `market="from_token"`, clamping `limit <= 10` with `offset` pagination, surfacing search errors, and adding an `artists/{id}/albums` Tier 3 radio fallback.
- Exposed `search_history` in `get_status()`, wired Recent Searches pill focus tracking and gamepad X/Y deletion with dynamic footer hints, and upgraded `start_radio` Tier 3 to synthesize a multi-artist Radio mix in Spotify Development Mode.
- Centralized `py_modules/cdp_bridge.py` (`Platform.Registry` cache on `window.__deckifyRegistry`, `4.0s` timeout, atomic `discovery_mixes.json` cache, and discovery/radio/browse probes) with all 7 legacy React Fiber walkers delegated from `engine.py` and `rpc_library.py`
- Wired `_try_cdp_station_radio` to `cdp_bridge.py` with 0ms `librespot` fast-fail, added `discovery_mixes.json` `uris[]` playback fallback to `play_tracks` / `quick_play_pinned`, and exposed `Plugin.get_search_browse_categories` in `main.py`.
- Stepwise B-button clear-search navigation with dynamic hint bar in `DeckifyExpandedModal`, optional CDP `Browse Categories` below the 12 static Gaming & Mood tiles in `SearchTab`, and full Phase 26 frontend/backend verification passing (343 Vitest + 697 Python tests)
- Replaced the global "Load More Results" button and shared `searchOffset` in `SearchTab` with per-section offset/`hasMore` state and singular-type `search_spotify` paging (`G-26-2`).
- Guarded MPRIS2 D-Bus, `_poll_playback` session bookmarks, `SessionBookmarkManager.handle_wake_recovery`, and `SoundtrackManager._run_launch` against pausing or hijacking active remote phone playback on Steam Machine boot or wake (gap G-26-3)
- Unwrapped GraphQL PlaylistResponseWrapper nodes and added On Repeat probing in CDP/Web API discovery, forwarded dynamic playlist_name/description (Daylist custom title), and added AI DJ voice interlude detection in `_poll_playback` and `get_status()`
- Applied dynamic `playlist_name`/`playlist_description` in `handleOpenPlaylist` for Daylist and added AI DJ speaking/active indicator and `play_ai_dj` button in `NowPlayingTab`
- Dynamic-titled Daylist classification, non-destructive discovery cache merge, DJ X interlude metadata propagation, and AI DJ button gating in NowPlayingTab.
- Proactive sliding-window rate limiting, SHA-256-keyed short-TTL GET caching, in-flight GET coalescing, 15s–30s poll backoff, Tier 3 radio 429 fast-abort + 300s URI caching, and CDP-first `SearchAPI` routing.
- Updated `py_modules/cdp_bridge.py` and `main.py` for Spotify `1.2.95.453` using `RecentlyPlayedAPI`, `RootlistAPI`, `PlaylistAPI`, and `TokenProvider` Pathfinder queries, added `_strip_html` sanitization, and extracted live DJ X interlude metadata in `_poll_playback`
- Fixed `auto_transfer_and_play` and `play_tracks` to activate inactive devices with `play=False`, target `device_id` explicitly, fall back to CDP `PlayerAPI.play` when `spotify_client` is running, and surface retry errors instead of swallowing them.
- Keyed `_DISCOVERY_CACHE` by `audio_backend`, wired `audioBackend`-reactive `DiscoveryTab` refreshes, and stripped HTML tags/entities from playlist descriptions and mix subtitles across backend and frontend.
- Fixed the `useSearchController` `searchEpochRef` invalidation race on Gaming & Mood tile and history pill clicks (G-26-13) and made `SearchTab` retry empty `get_search_browse_categories` responses on return to idle (G-26-14)
- Fixed `SearchAPI` `searchV2` unwrapping, core-mix completeness fallback in `_fetch_made_for_you_section`, and `Cosmos`/`cardRepresentation` unwrapping + REST `/v1/browse/categories` fallback in `cdp_fetch_browse_categories`
- Broadened CDP `PlayerAPI.getState()` interlude detection and `duration_ms`/`position_ms` extraction, preserved `_ai_dj_active` across tracks with live interlude progress emission in `_poll_playback`, and wired `ai_dj_state` events in `usePlaybackStatus`.
- Hardened Spotify 1.2.95.453 CDP discovery mix & browse category probing, preserved librespot `' · Cached'` subtitles and Daylist `uris[]` playback fallback, and added Web API `/v1/browse/categories` fallback.
- Wired `audioBackend` into `SearchTab` and updated `useBrowseCategories` to reset its fetch guard on backend transitions so live Browse Categories render reliably below the 12 Gaming & Mood tiles.
- Added a `/search` DOM-scrape fallback for `/genre/` cards in `cdp_fetch_browse_categories`, upgraded `get_search_browse_categories` failure logs to warning level with a `retryable` flag, and added a bounded 3-attempt (`5s`/`15s`/`30s`) retry in `SearchTab` `useBrowseCategories`.
- CDP `PlayerAPI` queue mutation helpers, batched `reorder_queue_track` / `remove_queue_track` / `clear_queue` RPCs with paused-state-preserving URI-slice fallback, and a 4.5s `_optimistic_queue_snapshot` in `get_queue`
- Web-API-first + CDP-fallback playlist CRUD, ownership enrichment, track reordering, single-instance removal, and atomic QAM/folder cleanup
- Controller Grab/Move reordering hook (`useGrabMoveOrder`), stable `_rowKey` track identity, inline `⇅`/`✕` row controls, and 2-tap `"Clear Queue"` confirmation in `QueueTab`
- Delivered controller-driven playlist CRUD, Delete/Unfollow confirmation modal, local overview/track filtering, ownership-gated Grab/Move Mode, and searchable editable-only playlist picker with inline playlist creation
- Wired Queue Studio and Controller Playlist Management RPCs, stable `_rowKey` normalization, `vgp_oncancel` Grab/Move cancellation, trigger suppression, and dynamic controller hint bar in `DeckifyExpandedModal.tsx`
- Verified CDP `nextTracks` queue removal, context-aware `clear_queue` URI-slice fallback, 15s optimistic snapshot TTL, `uid` forwarding, and track-scoped Autoplay suppression in `rpc_playback.py`
- Trapped `vgp_oncancel`/`onCancelButton` in `PlaylistDeleteConfirmModal` and added horizontal controller-navigable metadata filter chip bars with description, owner, and album search in `PlaylistsTab`.
- Locked controller row focus and reconciled external queue updates in `useGrabMoveOrder`, added `isGrabbingRef`/`isCrudModalOpenRef`/`prevTracks` guards in `DeckifyExpandedModal`, and added `DeckifyImage` thumbnails with frequency-sorted playlists in `TrackActionModal`.
- Eliminated mid-track `PUT /v1/me/player/play` audio stutters on queue reorder/remove/clear by resolving CDP UIDs and deferring context-track mutations until natural track transition, while forwarding `preGrabTracks` and restoring focus on inline remove.
- Added mouse/trackpad hover highlights to `InteractiveRow` and upgraded `PlaylistsTab` filter/sort chips, `FolderTreeItem` Rename/Delete buttons, and `TrackRowItem` inline Like / Options (Y) controls to controller-focusable `InteractiveRow` components.
- Implemented `os.statvfs` non-root disk guardrail (`3.0 GB` default), atomic `offline_downloads.json` cache, `OfflineAPI` and `SocialConnectAPI` CDP probes, and scoped Flatpak offline storage path configuration.
- Implemented 10s wake-from-suspend grace window (`WAKE_GRACE_WINDOW_S`), sticky manual vs auto Travel Mode state machine in `SessionBookmarkManager`, and `filter_items_for_travel_mode` offline filtering helper
- Extended `src/types.ts` with Phase 28 offline download, Travel Mode, and Spotify Jam contracts, and built `<JamQrCard>` + `<JamQrModal>` with `#FFFFFF` quiet-zone `QRCodeSVG`, `librespot` deep-link fallback, and controller focus restoration
- Wired 9 Phase 28 Decky RPCs, `annotate_offline_metadata` in `rpc_library.py`, `get_status` Travel Mode / Jam / storage fields, and `_poll_playback` low-disk-space download abort in `main.py`.
- Implemented offline download controls, clamped progress/check badges, and Travel Mode filtering/degradation across `CollectionActionModal` and all 7 library/online tabs (`PlaylistsTab`, `AlbumsTab`, `PodcastsTab`, `LikedSongsTab`, `DiscoveryTab`, `SearchTab`, `LyricsTab`).
- Spotify Jam triggers and active session pills in `NowPlayingTab` and `DevicesTab`, plus Travel Mode toggles, disk guardrail/storage path settings, and guarded `BulkDeleteConfirmModal` in `SettingsTab`
- Wired Travel Mode quick-toggle pill, `EngineSwitchDownloadModal`, `<JamQrModal>`, `vgp_oncancel` sub-modal guards, and QAM `Offline / Travel Mode` `ToggleField` across `DeckifyExpandedModal.tsx` and `src/index.tsx`.
- Added CDP Platform.Registry readiness polling on Spotify client launch, expanded AlbumAPI/OfflineAPI download fallbacks, fixed nested/polled Spotify Jam invite URL extraction, and deduplicated `travel_mode_changed` events.
- Eliminated silent track deep-link fallback in JamQrCard on `spotify_client` with an explicit Retry Jam action, surfaced Offline / Travel Mode at top-level in QAM, added `travel_mode_show_when_online` in SettingsTab, and wired DiscoveryTab auto-refresh on Travel Mode transitions.
- Closed UAT gaps G-28-1, G-28-2, and G-28-3 in `DeckifyExpandedModal.tsx` with focus-trapped/wrapped `EngineSwitchDownloadModal`, focus-visible conditional `travel-mode-header-pill`, Travel Mode exit focus restoration, and Jam `onRetryJam` wiring.
- Fixed `cdp_get_offline_status()` cache overwriting and added live `SocialConnectAPI` short-link/session extraction in `py_modules/cdp_bridge.py` with unit tests in `tests/test_offline_downloads.py`.
- Wired `TvSplitView` into `NowPlayingTab`, `SettingsTab`, and `DeckifyExpandedModal`, verified live on the Steam Machine via Playwright CDP & PipeWire SSH, and fixed two real-world stream-selection/playback-sync edge cases discovered during live testing.
- Centralized all `__reactProps` clicking, QAM/modal navigation, search input filling, body-text/image checks, and focus-halo auditing into `scripts/cdp-tests/_bootstrap.mjs` across all 11 CDP verification suites
- Closed all 6 v0.7 milestone audit YAML frontmatter gaps (`ECO-01`, `TV-01`, `TV-02`, `status: validated`) and eliminated all 10 ESLint `no-restricted-syntax` `<DialogButton>` focus warnings in `GameEqModal.tsx` and `SoundtracksTab.tsx`.
- Created `scripts/cdp-tests/07-phase19-22-uat.mjs`, rebuilt the 7-suite `scripts/steam-cdp-verify.mjs` bundle, and verified all local JS/TS/Python checks; live Steam Machine deploy/SSH/CDP verification timed out because `192.168.178.208:22` was unreachable on the LAN.
- Verified live Steam Machine (`192.168.178.208`) via SSH/PipeWire/Playwright MCP CDP, hardened `scripts/steam-machine-test.ps1` against `sudo` hangs, closed Phases 19 (`13/13`) and 22 (`23/23`) as `passed`, and validated `30.1-VALIDATION.md`.

---

## v0.6 Audio DSP, Docked Flow & System Resilience (Shipped: 2026-11-18)

**Phases completed:** 7 phases, 14 plans, 26 tasks

**Key accomplishments:**
- Migrated `toggle_like_track` and `check_tracks_liked` from deprecated `/v1/me/tracks` endpoints to `/v1/me/library` and `/v1/me/library/contains` (40-URI batching), with Official Spotify Client CDP `LibraryAPI` 403 fallbacks for `toggle_like_track` and `get_liked_tracks`.
- Centralized PipeWire/PulseAudio sink-input resolution into `resolve_spotify_sink_input_ids()` in `py_modules/engine.py` with strict `steamwebhelper`/`Chromium` deny-list + Spotify/Deckify allowlist filtering, and wired both `_set_pactl_sink_input()` and `VolumeFader.resolve_sink_input_id()` to use it.
- Implemented `"sleep"` priority locking in `VolumeFader` and orchestrated early fade-out, pause, 1.2s PipeWire drain, baseline restoration, and deterministic mid-fade cancellation in `sleep_timer_worker`.
- Persisted, sanitized, and exposed `sleep_timer_fade_enabled` and `sleep_timer_fade_duration` (`5–120s`, default `30s`) in the backend, and added the Gentle Fade Out toggle, duration slider, and live `"Fading out..."` status indicator to `SettingsTab`.
- Real-time 10-band ISO PipeWire `filter-chain` biquad equalizer backend (`EqualizerManager`) with automatic negative preamp headroom, `flat` true bypass, `~75ms` `pw-cli` coalescing, `500ms` settings debounce, and stream-isolated sink routing.
- 7-preset (`Flat`..`Custom`) and always-visible 10-band ISO (`31 Hz`–`16 kHz`, `±12 dB`, `0.5 dB` step) graphic equalizer UI in `SettingsTab.tsx` with GamepadUI `flow-children="horizontal"` pill rows, `Bypass`/`Preamp` headroom indicator, and immediate preset-to-custom auto-fork.
- Backend `DockAudioSwitcher` PipeWire hotplug monitor with 1.8s debounce, USB-DAC > HDMI priority, Bluetooth & manual-override precedence, EQ-isolated routing, and `bit_perfect_clock` restoration
- TypeScript `DockStatusInfo` contracts, global `dock_audio_switched` Decky toast listener in `src/index.tsx`, and `"Docked Audio-Switching"` configuration card in `SettingsTab.tsx` with 5 Vitest unit tests
- Event-driven `librespot --onevent` AF_UNIX socket server with `<5ms` POSIX `sh` emitter, Base16→Base62 ID normalization, 400ms debounced Web API enrichment, adaptive 20s/3s polling, and unified suspend/Wi-Fi session bookmark resilience.
- Instantaneous `librespot --onevent` push state synchronization in `usePlaybackStatus` and `QuickAccessMenu`, conditional QAM held-bookmark restore CTA, and a full "Playback Resilience" configuration card in `SettingsTab.tsx`.
- Pure-Python MPRIS2 D-Bus bridge (`org.mpris.MediaPlayer2.deckify`) with local `file://` cover art resolution, `VolumeFader`-safe property writes, diff-gated `PropertiesChanged` / `Seeked` signals, and UID 1000 `mpris-proxy` supervision
- Bluetooth & Media Controls (MPRIS2) settings card in `SettingsTab.tsx` with live `mpris_status` badge, `mpris_enabled` / conditional `mpris_auto_proxy` toggles, TypeScript interfaces, and Vitest unit tests
- Guarded `DockAudioSwitcher._restore_pre_dock()` to preserve `bit_perfect_clock` on undock when `audio_quality == "lossless"` and `bit_perfect_clock` is enabled, added 4 unit tests, and closed the `SLEEP-01` frontmatter gap in Phase 14 summaries.
- Promoted `14-VALIDATION.md` through `18-VALIDATION.md` from `draft` to `complete` (`nyquist_compliant: true`, `wave_0_complete: true`) backed by observed passes across all 547 Python unit tests, 175 Vitest tests, TypeScript typecheck, and ESLint.

---

## v0.5 In-Game Flow & Music Discovery (Shipped: 2026-11-15)

**Phases completed:** 8 phases, 22 plans, 51 tasks

**Key accomplishments:**
- Game-specific Soundtracks UI (`SoundtracksTab` + `PlaylistPickerModal`), QAM 1-click music binding, and `RegisterForAppLifetimeNotifications` lifecycle dispatch with full Vitest and Python E2E verification
- Closed all 4 Phase 07 UAT gaps: Steam CDN image proxying with User-Agent + FaGamepad fallback, `showModal()` PlaylistPickerModal with offset=0 and playlist URIs, bubble-phase `vgp_oncancel` for SliderField B-button exit, and `SteamClient.GameSessions` + `Router.MainRunningApp` startup seeding.
- Modal-scoped `TriggerController` (0.75/0.25 Schmidt hysteresis, 300ms debounce, 500ms/300ms hold-to-repeat), `useTriggerNavigation` hook with deduped `FocusNavController` + `vgp_onbuttondown` Y/X/L2/R2 dispatch, and pinned `Back to Steam (B)` Sidebar footer
- 250ms accumulated L2/R2 playback seeking with `[0, duration_ms - 1000]` clamping, seek error toast, floating delta pill, context-aware controller hint bar, and `Controller & Trigger Navigation` settings card
- `computeListJump` (±N items and A–Z anchors), `contentPaneRef` focus-guarded scroll+focus transfer, `onLoadMore` pagination, floating position pill, and list row tagging across all 9 library/list tabs
- Closed all 3 Phase 8 UAT gaps: native `div` `contentPaneRef` wrapper for library list fast-paging, 600ms seek accumulation window across consecutive trigger pulls, `TrackActionModal` focus transfer/restoration, and actionable Spotify 403 Forbidden Like error feedback.
- Virtual GamepadUI focus detection (`[data-deckify-focused="true"]`, `.gpfocus`) and default `tabIndex={0}` on `InteractiveRow` so L2/R2 library fast-paging jumps and focuses rows when `document.activeElement` stays on `document.body`.
- End-to-end QAM pinned playlist persistence (max 4), engine-waking `quick_play_pinned` RPC, horizontal DeckifyImage pill strip with optimistic rollback, reorganized QAM layout, and Bind button focus fix
- Controller-friendly `CollectionActionModal` (`Y` menu) and detail-header `FaThumbtack` Pin/Unpin toggles across `PlaylistsTab`, `AlbumsTab`, and `LikedSongsTab` with row badges and non-evicting 4-item limit feedback
- Flex-hardened `PlaylistsTab` detail header with single-line ellipsis truncation and focus-tracked `PinnedPill` QAM pills using `Focusable noFocusRing` + `focusHalo` inside a `4px 4px` padded scroll strip.
- Discrete `setTimeout` synced lyrics engine in `DeckifyOverlay` with 18px fixed-height cross-fade row, `/deckify` modal suppression, gated `get_lyrics` RPCs, and clamped backend settings
- QAM `Overlay Lyrics` toggle, `SettingsTab` Auto-Hide Duration (3–15s) and Lyrics Latency Offset (-2000..2000ms) sliders, and 5 clickable `LyricsTab` source pills wired to `DeckifyExpandedModal`
- Exposed Phase 10 and Phase 08 public settings in `main.py:get_status()`, added non-destructive settings merging in `DeckifyOverlayWrapper`, and wired optimistic `localSettings` + `settings_changed` synchronization in `SettingsTab` to eliminate QAM snap-back and frozen settings controls.
- Hardened Spotify Web API client with a global thread-safe HTTP 429 exponential-backoff circuit breaker, OAuth scope v7 (`user-top-read`), and section-isolated 1h/4h TTL-cached `get_discovery_feed` RPC with Dev Mode 403/404 and stale-cache fallbacks.
- Implemented the controller-first Discovery hub tab (`DiscoveryTab.tsx`), registered `"discovery"` in `Sidebar.tsx` and `src/types.ts`, wired idle default-tab landing and `A`/`Y` actions in `DeckifyExpandedModal.tsx`, and verified all 403/429/empty states across 143 Vitest tests, 452 Python tests, typecheck, lint, and Rollup build.
- Gated game-exit ducking on `running` to preserve the 3000ms exit debounce, suppressed `L1`/`R1`/`X`/`Y` alongside `L2`/`R2` during `PlaylistPickerModal`, and cleaned Phase 06/07 audit metadata
- Fixed followed playlist `/playlists/{pid}` track parsing, `Enable Mix` ID fallback, `play_tracks` 404 librespot auto-wake with offset support, and `PlaylistsTab` context playback, and archived 3 debug sessions + 9 todos.
- Implemented configurable track-change toast sound & 48x48 base64 cover crop, hardened HUD `autoHide === false` against pause flickers, converted ducking attenuation and fade/hold durations to `SliderField`s, and added base64 local Steam grid cover resolution for Non-Steam games.
- Wired focusable Sidebar Now Playing actions across all tabs, unified Sidebar Back-to-Steam spatial navigation, added NowPlayingTab quick Add to Playlist, hardened PodcastsTab/get_saved_episodes metadata rendering, and added discrete track-change refresh for RecentTab.

---

## v0.4: Stability, Polish & Refactoring

**Shipped:** 2026-11-12  
**Phases:** 1-5 (5 phases, 7 plans)  
**Verification:** 100% verified (5/5 phases passed, 11/11 requirements satisfied)  
**Git Tag:** `v0.4`  

### Key Accomplishments
1. **Architecture & Monolith Decoupling (Phase 1):** Decomposed monolithic `DeckifyExpandedModal.tsx` (~2,959 LOC) into 12 standalone tab components under `src/components/tabs/` and reusable UI components under `src/components/common/`; decoupled monolithic `main.py` (~2,600 LOC) into focused backend modules under `py_modules/`.
2. **Artwork & Image Pipeline Stabilization (Phase 2):** Solved Steam CEF CSP blocking and RPC starvation via multi-host Spotify CDN proxying, a 4-worker concurrent fetch queue, a 200-item LRU cache, and graceful fallback rendering.
3. **Live Playback Ticker & Gamepad Seekbar Scrubbing (Phase 3):** Built `usePlaybackClock` with 250ms monotonic time interpolation and 1200ms drift gating; enabled D-pad gamepad seekbar scrubbing with focus halo, 300ms debounce, and 1500ms post-seek suppression.
4. **Queue Navigation & Live State Synchronization (Phase 4):** Fixed queue song selection to play exact clicked tracks via sliced URI sequences; added dedicated top Now Playing card, 40-item rendering cap, and 600ms delayed background resynchronization.
5. **In-Game HUD Overlay Restoration (Phase 5):** Restored floating overlay in Gamescope with strict `pointerEvents: "none"`, 4-corner positioning, direct QAM controls, 6-second auto-hide, 3.5-second pause grace, and subtle 2px progress bar.

### Detailed Archives
- Roadmap Archive: [.planning/milestones/v0.4-ROADMAP.md](file:///C:/Users/djdje/Deckify/.planning/milestones/v0.4-ROADMAP.md)
- Requirements Archive: [.planning/milestones/v0.4-REQUIREMENTS.md](file:///C:/Users/djdje/Deckify/.planning/milestones/v0.4-REQUIREMENTS.md)
- Audit Report: [.planning/milestones/v0.4-MILESTONE-AUDIT.md](file:///C:/Users/djdje/Deckify/.planning/milestones/v0.4-MILESTONE-AUDIT.md)
