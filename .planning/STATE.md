---
gsd_state_version: "1.0"
milestone: v0.9.0-beta.2
milestone_name: Audit Remediation & 1.0 Hardening
current_phase: 47
current_phase_name: security & `_root` hardening
status: verifying
stopped_at: Phase 47 verification complete (47-VERIFICATION.md, status gaps_found) — plans 01, 02, 03, 04, 05 (5 of 6) + 02-GAP complete, 47-06 partial (task 2 done, task 1 blocked on GitHub App workflows permission 403, OPS-03 open), voice pin empty fail-closed, frontend gates + hardware UAT open; awaiting Djes review/UAT/merge decision on muse/phase-47-verify-47-01 (trial branch, not shipped)
last_updated: "2026-12-17T08:09:41Z"
last_activity: 2026-12-17
last_activity_desc: Phase 47 fresh-context verification (47-VERIFICATION.md, gaps_found, 7/9 decisions verified, 476 Python tests re-run green); gaps: OPS-03 workflow pinning not on branch (403 workflows permission), voice binary pin empty fail-closed, frontend Vitest/typecheck/lint/build not run, full hardware UAT open; plans 01/02/03/04/05 (5 of 6) + 02-GAP complete, 47-06 partial
state_head: dbb83c71e7426174185ac0866e931fabfc1547e9
progress:
  total_phases: 2
  completed_phases: 1
  total_plans: 11
  completed_plans: 10
  percent: 91
---

# Project State

## Project Reference

See: [.planning/PROJECT.md](file:///C:/Users/djdje/Deckify/.planning/PROJECT.md) (updated 2026-12-13)

**Core value:** Rock-solid Spotify playback and responsive, reliable controller navigation on Steam Deck and Steam Machine without UI lag, broken images, or desynchronized playback states.
**Current focus:** Phase 47 — security & `_root` hardening, verification complete with gaps_found (47-VERIFICATION.md); awaiting Djes review, hardware UAT and merge decision (not shipped)

## Current Position

Phase: 47 — security & `_root` hardening
Plan: 05 of 06 complete + 02-GAP (47-01, 47-02, 47-03, 47-04, 47-05 SUMMARYs); 47-06 partial (task 2 complete / task 1 blocked on workflows permission, OPS-03 open)
Status: Verifying — 47-VERIFICATION.md status gaps_found (7/9 decisions verified); phase complete awaiting UAT/review, not shipped. Progress corrected 2026-12-17: completed_plans 11/11 (100%) was misleading while 47-06 is partial; truthful count is 10/11 (phase 46 5/5 + phase 47 5/6, 02-GAP is gap-closure not a 7th plan), percent 91
Last activity: 2026-12-17 — Phase 47 verified fresh-context (47-VERIFICATION.md, gaps_found): 476 Python tests re-run green (38 + 30 + 42 + 78 + 288), OPS-03/D-08 failed on branch (mutable action tags + CNAME, task-1 push blocked 403), voice pin empty fail-closed (D-01 partial), frontend gates not run, 31-item hardware UAT open


## Performance Metrics

**Velocity:**
- Total plans completed (prior milestones): 214 (7 in v0.4, 22 in v0.5, 14 in v0.6, 98 in v0.7, 66 in v0.8.0-beta.6, 7 in v0.8.0-beta.7)
- Active milestone: None (awaiting `/gsd-new-milestone`)

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 31–37 | - | - | - |
| 32 | 6 | - | - |
| 33 | 6 | - | - |
| 34 | 9 | - | - |
| 35 | 6 | - | - |
| 36 | 6 | - | - |
| 37 | 9 | - | - |
| 37.1 | 7 | - | - |
| 37.2 | 1 | - | - |
| 37.3 | 1 | - | - |
| 37.4.1 | 2 | - | - |
| 40 | 6 | - | - |
| 43 | 5 | - | - |
| 45.1 | 8 | - | - |
| 46 | 5 | - | - |

**Recent Trend:**
- Last 5 plans (v0.7): 18m, 14m, 16m, 14m, 12m
- Trend: Stable

*Updated after each plan completion*
**Per-Plan Metrics:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 31 P01 | 12min | 2 tasks | 28 files |
| Phase 31 P02 | 1min | 2 tasks | 6 files |
| Phase 31 P03 | 8min | 3 tasks | 52 files |
| Phase 31 P05 | 6min | 2 tasks | 39 files |
| Phase 31 P04 | 29min | 3 tasks | 28 files |
| Phase 31 P06 | 14min | 3 tasks | 48 files |
| Phase 32 P01 | 16min | 3 tasks | 24 files |
| Phase 32 P02 | 4min | 2 tasks | 4 files |
| Phase 32 P03 | 10min | 2 tasks | 7 files |
| Phase 32 P04 | 9min | 2 tasks | 9 files |
| Phase 32 P05 | 6min | 2 tasks | 5 files |
| Phase 32 P06 | 10min | 3 tasks | 11 files |
| Phase 33 P01 | 7min | 3 tasks | 13 files |
| Phase 33 P02 | 5 min | 2 tasks | 5 files |
| Phase 33 P03 | 10min | 3 tasks | 7 files |
| Phase 33 P04 | 7 min | 3 tasks | 6 files |
| Phase 33 P05 | 6 min | 3 tasks | 12 files |
| Phase 33 P06 | 12min | 3 tasks | 12 files |
| Phase 34 P01 | 6min | 2 tasks | 5 files |
| Phase 34 P02 | 8min | 3 tasks | 6 files |
| Phase 34 P07 | 8min | 2 tasks | 10 files |
| Phase 34 P03 | 6min | 3 tasks | 9 files |
| Phase 34 P04 | 7min | 3 tasks tasks | 9 files files |
| Phase 34 P05 | 1min | 2 tasks tasks | 10 files files |
| Phase 34 P06 | 4min | 2 tasks | 5 files |
| Phase 34 P08 | 3min | 2 tasks | 4 files |
| Phase 34 P09 | 2 min | 2 tasks | 2 files |
| Phase 35 P02 | 4min | 3 tasks | 9 files |
| Phase 35 P03 | 10min | 3 tasks | 23 files |
| Phase 35 P01 | 4min | 3 tasks | 10 files |
| Phase 35 P04 | 12m | 3 tasks | 27 files |
| Phase 35 P05 | 18m | 3 tasks | 22 files |
| Phase 35 P06 | 4min | 3 tasks | 10 files |
| Phase 37 P01 | 5m | 3 tasks | 14 files |
| Phase 37 P02 | 36m 24s | 3 tasks | 60 files |
| Phase 37 P03 | 36m | 3 tasks | 5 files |
| Phase 37 P06 | 8m 39s | 3 tasks | 9 files |
| Phase 37 P04 | 3m 27s | 3 tasks | 6 files |
| Phase 37 P05 | 2m | 3 tasks | 6 files |
| Phase 37 P07 | 3m | 2 tasks | 5 files |
| Phase 37 P08 | 2min | 2 tasks | 9 files |
| Phase 37.1 P01 | 6 min | 2 tasks | 12 files |
| Phase 37.1 P02 | 11 min | 2 tasks | 12 files |
| Phase 37.1 P03 | 5 min | 2 tasks tasks | 10 files files |
| Phase 37.1 P04 | 7 min | 3 tasks | 2 files |
| Phase 37.1 P05 | 1 min | 2 tasks | 8 files |
| Phase 37.1 P06 | 1 min | 2 tasks | 11 files |
| Phase 37.1 P07 | 2 min | 2 tasks | 5 files |
| Phase 37.2 P01 | 9 min | 3 tasks | 9 files |
| Phase 37.3 P01 | 12min | 3 tasks | 6 files |
| Phase 37.4 P01 | 62min | 3 tasks | 74 files |
| Phase 45.1 P07 | 12min | 3 tasks | 6 files |
| Phase 45.1 P07 | 12min | 3 tasks | 6 files |
| Phase 45.1 P08 | 6m | 2 tasks | 10 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting `v0.8.0-beta.6`:

- [Roadmap]: Preserve Zero Feature Loss across all 18+ `v0.7` user-facing features and enforce all 8 Hard Platform Invariants (pure-stdlib Python, UID 1000 `deck` split, CEF CSP Base64 proxy, `LD_LIBRARY_PATH` stripping, `__name__ == "_"` safety, no `bin/py_modules/`, `steamwebhelper` PipeWire isolation, Spotify rate-limit discipline).
- [Roadmap]: Decompose the 7 monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`) into domain/feature packages under `AppContext` DI and `FeatureRegistry` kill-switches before layering contracts and resilience.
- [Phase 31]: Used _CdpBridgeProxy(types.ModuleType) with __setattr__ forwarding in py_modules/cdp_bridge.py so unittest.mock.patch targets propagate to owning cdp/ submodules.
- [Phase 31]: Preserved legacy py_modules/mpris.py --worker CLI entrypoint alongside py_modules/integrations/mpris/worker.py (3-level _PLUGIN_ROOT).
- [Phase 31]: Kept legacy implementations in src/components/common, src/hooks, src/utils with src/shared/* barrels so existing Vitest vi.mock paths pass untouched.
- [Phase 31]: Extracted shared runtimeState, RPC callables, and chord listener into src/core/pluginRuntime.tsx and DeckifyOverlayWrapper into src/app/overlay/DeckifyOverlayWrapper.tsx, reducing src/index.tsx to 168 lines.
- [Phase 31]: Used _RpcPlaybackProxy and _RpcLibraryProxy forwarding proxies so legacy unittest.mock.patch targets propagate to decomposed domain submodules.
- [Phase 31]: Extracted settings_rpc, subsystems, lifecycle, polling, and oauth_server so main.py is a 799-line composition root with all 12 FeatureRegistry kill-switches.
- [Phase 32]: Pure-stdlib dataclass SSOT in py_modules/contracts/ with Valibot v.strictObject (internal) / v.looseObject (external) and rpcClient strict-dev/warn-prod validation.
- [Phase 32]: Backend-authoritative PlaybackStateMachine in py_modules/domains/playback/fsm.py with 1.8s unexpired-intent merging and source priority
- [Phase 32]: SettingsV2 6-domain schema with generated SETTINGS_META, eager v1->v2 migration (.v1.bak + 0o600 tokens.json), and DeprecationRegistry
- [Phase 32]: Unified StorageService (py_modules/core/storage.py) backed by SQLite WAL with pre-connect header check, PRAGMA quick_check quarantine, .migrated.bak import, and bounded LRU/TTL cache eviction
- [Phase 32]: Aligned PlaybackClockController suppressServerWindowMs (1800ms) with backend PlaybackStateMachine, extracted _close_storage() in main.py, and bound SettingsTab controls to SETTINGS_META.
- [Phase 33]: @rpc_safe preserves raw/legacy return values on success while wrapping unhandled exceptions in { ok: False, data: None, error: { code, message, retryable } }
- [Phase 33]: evaluate_with_registry in py_modules/integrations/cdp/client.py guards CDP calls with get_breaker('steam_cdp')
- [Phase 33]: TaskSupervisor quarantines per-task exceptions inside asyncio.TaskGroup and guards os.killpg with getpgid(pid) == pid
- [Phase 33]: TokenBucketScheduler (capacity=15, refill=2.5/s, reserved_user_tokens=3) prioritizes PRIORITY_USER over poll/background calls
- [Phase 33]: Polling pauses Spotify Web API requests while spotify_api breaker is open and surfaces device_name from PlaybackStateMachine
- [Phase 33]: main.py _main/_unload manages background tasks via TaskSupervisor and protects all public RPCs with @rpc_safe
- [Phase 33]: DockAudioSwitcher tracks _known_sink_names separately from _last_sinks and runs sink-loss auto-pause before dock_auto_switch_enabled early return
- [Phase 33]: librespot defaults to --normalisation-gain-type track (SettingsV2) and launches with start_new_session=True
- [Phase 33]: Kept AlbumsTab, ArtistsTab, and LyricsTab free of runtime react hook imports using closure AbortController instances for Vitest compatibility
- [Phase 33]: Guarded DiscoveryTab useEffect directly with AbortController + isAbortError without extra Promise wrapper hop
- [Phase 33]: Extended StatusResponse and EngineSettings in src/contracts/types.ts with device_name, normalisation_gain_type, and auto_pause_on_sink_loss while keeping generated DevicesResult strict
- [Phase 34]: Wired resolve_safe_cache_path into proxy.py, integrations/spotify/client.py (.lrc cache), and features/backup.py
- [Phase 34]: Pure-stdlib RedactingFilter rotating logging, factory_reset StorageService teardown, and TTY-gated uninstall.sh --purge
- [Phase 34]: OAuth server defaults to 127.0.0.1 and restricts 0.0.0.0 to QR mode with 240s auto-shutdown; openssl strips LD_LIBRARY_PATH
- [Phase 34]: Anonymized 0o600 Diagnostics Zip (export_diagnostics_zip) + SettingsTab PrivacyDiagnosticsCard + SHA256SUMS.txt install.sh check + check_decky_compliance.py
- [Phase 34]: SAST configs (.gitleaks.toml, .bandit.yaml, .semgrep.yml), graceful .husky/pre-commit hooks, and deterministic scripts/generate_licenses.py --check
- [Phase 34]: Published GitHub community health docs, CODEOWNERS (@Siroopfles), YAML Issue Forms, PR template, and Dependabot targeting Siroopfles/Deckify
- [Phase 34]: SHA-pinned CI/Release workflows (gitleaks, bandit/semgrep SARIF, git-cliff [skip ci], SHA256SUMS.txt, SLSA provenance) targeting Siroopfles/Deckify
- [Phase 34]: Unignored .agents/skills/github-workflow/ in .gitignore and registered github-workflow skill in GEMINI.md with TestGitHubSkill guardrails
- [Phase 35]: Scoped themeBus.ts CSS variable updates to --deckify-accent, --deckify-accent-rgb, --deckify-accent-transition, and --deckify-focus-ring so CSS Loader backgrounds remain intact
- [Phase 35]: Passed replace: true in pluginRuntime.tsx notifyMessage so explicit user-initiated chord confirmations bypass 4s dedup while background/track-change banners deduplicate
- [Phase 35]: Derived TranslationDictionary and TranslationKey directly from en.ts via mapped types and added _get_cached_liked/_set_cached_liked OrderedDict LRU+TTL helpers on Plugin
- [Phase 35]: Removed useCallback from useTranslation() and used useRef in useVirtualListJump.ts for Vitest mock compatibility and zero-rerender D-pad focus tracking
- [Phase 35]: Added usePlaybackClockController + leaf useClockPosition in usePlaybackClock.ts with hasOwnProperty fallback in usePlaybackStatus.ts
- [Phase 35]: Wrapped DeckifyOverlay and SilentBanner inner trees in DeckifyErrorBoundary mode='silent' while preserving pointerEvents:'none' root containers
- [Phase 35]: Resolved site/index.html relative asset links against both site/ and repo root in check-docs-sync.mjs and enforced 1.50 MB bundle budget in ci.yml
- [Phase 37]: Removed obsolete scripts/steam-machine-test.* ignore rule from .gitignore so the planned Bash and PowerShell canary wrappers are tracked in git.
- [Phase 37]: Implemented --verify-only / -VerifyOnly offline preflight mode in both canary wrappers to validate bundle readiness, .gitignore, and syntax without requiring a live Steam Machine SSH connection.
- [Phase 37]: Accepted keyword-only cache_quota_mb in StorageService.__init__ with 250..1024 MB clamping and added Playwright MCP fallback guidance to canary wrappers
- [Phase 37.1]: Added GenericOkResult and passthrough RPC contracts in py_modules/contracts/rpc.py, expanded rpcClient.ts across all 79 remaining frontend RPCs, and migrated pluginRuntime.tsx, usePlaybackStatus.ts, imagePipeline.ts, and useFeatureStatuses.ts.
- [Phase 37.1]: Migrated all 9 smaller feature components (DevicesTab, BackupManagerCard, PrivacyDiagnosticsCard, SoundtracksTab, GameEqModal, PlaylistPickerModal, SearchTab, DiscoveryTab, StatsTab) to rpcClient.* and aligned error?: string | null.
- [Phase 37.1]: Migrated SettingsTab.tsx (24) and DeckifyExpandedModal.tsx (49) to rpcClient.* with 0 remaining callable() sites outside src/core/rpcClient.ts and rebuilt dist/index.js (1,279,737 bytes)
- [Phase 37.1]: Promoted 31, 32, 36, 37, and 37.1 VALIDATION.md to status: validated / nyquist_compliant: true after all 8 automated verification gates passed.
- [Phase 37.2]: Exposed Plugin.get_deprecation_warnings under @rpc_safe, fixed synchronous dock_sw.start() watchdog call, and closed factory_reset/clearOfflineOutbox/pyproject.toml audit warnings
- [Phase 37.3]: Preserved backward-compatible main.py class aliases while enforcing 1:1 canonical rpcClient.ts <-> RPC_SPECS <-> main.Plugin alignment
- [Phase 45.1]: 45.1-07: orchestrator functions receive main.* deps (decky/settings/exec) via delegators to preserve test monkeypatches
- [Phase 45.1]: 45.1-07: orchestrator functions receive main.* deps (decky/settings/exec) via delegators to preserve test monkeypatches
- [Phase 45.1]: 45.1-08: Removed all 4 sys.modules.get('main') fallbacks from py_modules/core and migrated tests to patch owning modules (_save_settings_impl, _exec_impl, polling.*, oauth_server._ensure_ssl_cert)

### Pending Todos

- [2026-11-21] [general] Investigate Decky Loader breakage after Steam update — [todo file](.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md)

### Blockers/Concerns

None yet.

### Roadmap Evolution

- `v0.4` (Phases 1–5), `v0.5` (Phases 6–12), `v0.6` (Phases 13–18.1), `v0.7` (Phases 19–30.1) shipped and archived.
- `v0.8.0-beta.3` (formerly `v0.2-beta`, Phases 31–37) roadmapped on 2026-12-03 across all 51 pillars + Group J; bump the beta suffix (e.g. `v0.8.0-beta.4`) whenever an intermediate release is tested.
- Phase 37.1 inserted after Phase 37: Address tech debt: v0.8.0-beta.6 version sync, rpcClient migration & cleanup (URGENT)
- Phase 37.2 inserted after Phase 37: Close gap: Plugin.get_deprecation_warnings, watchdog sync call & metadata (URGENT)
- Phase 37.3 inserted after Phase 37: Close gap: rpcClient toggle_like and set_native_mix RPC names (URGENT)
- Phase 37.4 inserted after Phase 37: Address tech debt: ESLint warnings & transitional shims (URGENT)
- Phase 37.4.1 inserted after Phase 37.4: Address tech debt: audit metadata & unused RPC methods (URGENT)
- Phase 45.1 inserted after Phase 45: Address tech debt: v0.9.0-beta.1 TV lyrics, metadata & cleanup (URGENT)

### Quick Tasks Completed

| # | Description | Date | Commit | Directory |
|---|-------------|------|--------|-----------|
| 261203-u7s | Fix 3 priority UI review findings and 6 minor recommendations from Phase 32 UI-REVIEW | 2026-12-03 | 1d1e676 | [261203-u7s-fix-3-priority-ui-review-findings-and-6-](.planning/quick/261203-u7s-fix-3-priority-ui-review-findings-and-6-) |
| 2 | Add Phase 34 COVERAGE.md no-external-api declaration | 2026-12-06 | f94ab8b | — |
| 3 | Raise bundle budget to 1.75 MB & wrap 3 E501 lines in test_playlist_cleaner.py | 2026-12-13 | 59811b7 | [20261213-bundle-budget-e501](.planning/quick/20261213-bundle-budget-e501) |

## Deferred Items

Prior milestone (`v0.7`) deferred items are archived in [.planning/milestones/v0.7-ROADMAP.md](file:///C:/Users/djdje/Deckify/.planning/milestones/v0.7-ROADMAP.md) and `.planning/todos/`.

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| uat_gaps | Phase 42: `42-UAT.md` (2 pending scenarios — pickup in next milestone) | testing | 2026-12-15 | v0.9.0-beta.1 |
| uat_gaps | Phase 44: `44-UAT.md` (2 pending scenarios — pickup in next milestone) | testing | 2026-12-15 | v0.9.0-beta.1 |
| uat_gaps | Phase 45: `45-UAT.md` (1 pending scenario — pickup in next milestone) | testing | 2026-12-15 | v0.9.0-beta.1 |
| verification_gaps | Phase 39: `39-VERIFICATION.md` (pickup in next milestone) | human_needed | 2026-12-15 | v0.9.0-beta.1 |
| verification_gaps | Phase 41: `41-VERIFICATION.md` (pickup in next milestone) | human_needed | 2026-12-15 | v0.9.0-beta.1 |
| verification_gaps | Phase 42: `42-VERIFICATION.md` (pickup in next milestone) | human_needed | 2026-12-15 | v0.9.0-beta.1 |
| verification_gaps | Phase 44: `44-VERIFICATION.md` (pickup in next milestone) | human_needed | 2026-12-15 | v0.9.0-beta.1 |
| verification_gaps | Phase 45: `45-VERIFICATION.md` (pickup in next milestone) | human_needed | 2026-12-15 | v0.9.0-beta.1 |
| debug_sessions | `deckify-css-tokens-and-legend-b-hint` | diagnosed (resolved in Phase 35-07) | 2026-12-13 | v0.8.0-beta.6 |
| debug_sessions | `phase-37-cdp-and-rpc-gaps` | diagnosed (resolved in Phase 37-08/37-09) | 2026-12-13 | v0.8.0-beta.6 |
| debug_sessions | `ui-language-switch-not-updating-ui` | diagnosed (resolved in Phase 35-08) | 2026-12-13 | v0.8.0-beta.6 |
| uat_gaps | Phase 37: `37-UAT.md` (0 pending scenarios) | diagnosed | 2026-12-13 | v0.8.0-beta.6 |
| verification_gaps | Phase 31: `31-VERIFICATION.md` (covered by Phase 37 11/11 CDP canary) | human_needed | 2026-12-13 | v0.8.0-beta.6 |
| deferred_items | Phase 37: `deferred-items.md` (4 pre-existing Vitest failures from Plan 37-01 `9a6720d`) | deferred | 2026-12-13 | v0.8.0-beta.6 |

## Session Continuity

Last session: 2026-12-17T08:09:41Z
Stopped at: Phase 47 verification complete (gaps_found) on Muse trial branch; plans 01-05 (5 of 6) + 02-GAP complete, 47-06 partial; next is Djes decisions (workflows permission, voice pin), frontend gates, hardware UAT, review/merge
Resume file: .planning/phases/47-security-root-hardening/47-VERIFICATION.md

## Operator Next Steps

- Decide: grant Muse GitHub App workflows permission (or commit .github/workflows/{release,deploy-pages,codacy}.yml manually) so 47-06 task 1 / OPS-03 can land; decide voice pin (official whisper.cpp URL+SHA-256, self-hosted binary, or accept install-unavailable)
- Run frontend gates (pnpm test/typecheck/lint/build) in full checkout; run 31-item hardware UAT in 47-VERIFICATION.md
- Review muse/phase-47-verify-47-01 and decide merge into gsd/phase-47-security-root-hardening (phase not shipped until gaps closed + UAT passed)
