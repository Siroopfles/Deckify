---
phase: "46"
slug: "stop-de-bloeding-data-loss-shutdown-loops-release-integritei"
status: validated
nyquist_compliant: false
wave_0_complete: true
created: "2026-12-15"
validated_on: "2026-12-21"
---

# Phase 46 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `pytest 8.2.2` (`py -m pytest` on Windows) + `vitest` (`pnpm test`) |
| **Config file** | `pyproject.toml`, `vitest.config.ts` / `package.json` |
| **Quick run command** | `py -m pytest tests/unit tests/contract -x` / `pnpm test -- src/core/rpcClient.test.ts` |
| **Full suite command** | `py -m pytest tests && pnpm test && pnpm typecheck && pnpm lint && pnpm build` |
| **Estimated runtime** | ~45 seconds |

---

## Sampling Rate

- **After every task commit:** Run the targeted test command for that task's domain (`py -m pytest ... -x` or `pnpm test -- <file>`)
- **After every plan wave:** Run `py -m pytest tests/unit tests/contract`, `pnpm test`, `pnpm typecheck`, `pnpm lint`
- **Before `/gsd-verify-work`:** Full suite (`py -m pytest tests`, `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm codegen:check`) must be green
- **Max feedback latency:** 60 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 46-01-01 | 01 | 1 | CORE-02, RPC-01 | T-46-01, T-46-03 | `factory_reset` clears RAM OAuth tokens and stops `librespot`; managers remain singletons | unit | `py -m pytest tests/unit/test_privacy_reset.py tests/unit/test_ecosystem_managers.py -x` | ❌ W0 | ⬜ pending |
| 46-01-02 | 01 | 1 | DOM-05, DOM-06, DOM-07 | T-46-02 | Missing `position` rejected; undo snapshot persisted pre-DELETE; restore leaves retryable on failure & restores ascending; `market=from_token` & `snapshot_id` fetched | unit | `py -m pytest tests/unit/test_playlist_cleaner.py -x` | ✅ | ⬜ pending |
| 46-01-03 | 01 | 1 | FEAT-03 | T-46-03 | `_poll_updated_at` writers share `monotonic_now()` clock domain with `sleep_timer.py` | unit | `py -m pytest tests/unit/test_features.py -x` | ✅ | ⬜ pending |
| 46-02-01 | 02 | 1 | FE-CORE-01, FE-CORE-02, FE-CORE-03, FE-CORE-04, FE-FEAT-07 | T-46-04, T-46-05 | `dryRun` never aliased to `allow_unverified`; `setSleepTimer` aligns `(minutes, shutdownOnFinish, endOfTrack)`; reorder RPC args match Python signatures | unit | `pnpm test -- src/core/rpcClient.test.ts` | ✅ | ⬜ pending |
| 46-02-02 | 02 | 1 | FE-CORE-10 | T-46-06 | `startRadio` tuple labels match Python order; `console.warn` redacts Valibot `.input`; default RPC timeout + `AbortSignal` settled guard | unit | `pnpm test -- src/core/rpcClient.test.ts` | ✅ | ⬜ pending |
| 46-02-03 | 02 | 1 | FE-FEAT-08 | T-46-05 | Power-Off toggle preserves `end_of_track` and never starts a hidden 30m timer when inactive | unit | `pnpm test -- src/features/settings/SettingsTab.test.tsx` | ✅ | ⬜ pending |
| 46-03-01 | 03 | 2 | FE-CORE-06, SH-02 | T-46-09 | Derived store selector memoized; `useTranslation()` `t`/`plural`/return object memoized on `[locale]` | unit | `pnpm test -- src/core/stores/storeFactory.test.ts src/i18n/index.test.ts` | ❌ W0 | ⬜ pending |
| 46-03-02 | 03 | 2 | APP-01, APP-02, APP-04 | T-46-09 | No unconditional unmount `closeModal()`; `loadLikedTracks` uses ref; `QamProfileSwitcher` `onSwitched` memoized | unit | `pnpm test -- src/app/modal/DeckifyExpandedModal.test.tsx src/app/qam/QuickAccessMenu.test.tsx` | ✅ | ⬜ pending |
| 46-04-01 | 04 | 1 | TEST-01 | T-46-12 | `test_codegen_contracts.py` no longer calls `write_all()` on `ROOT` before `--check` | unit | `py -m pytest tests/unit/test_codegen_contracts.py -x` | ✅ | ⬜ pending |
| 46-04-02 | 04 | 1 | OPS-01, OPS-02, OPS-07 | T-46-10, T-46-11, T-46-12 | Release workflow packages/SLSA-attests exact tag; Stryker points to `src/shared/utils/playback.ts`; `settings.json` untracked & ignored; `.gitleaks.toml` removes broad `^tests/` and `^\.planning/` allowlists | config | `py -c "import pathlib, subprocess, sys; subprocess.run([sys.executable, 'scripts/run_mutation_gates.py', '--check-config'], check=True); tracked = subprocess.check_output(['git', 'ls-files', '--', 'settings.json'], text=True).strip(); assert not tracked, f'settings.json still tracked: {tracked}'; assert pathlib.Path('settings.json').exists(), 'local settings.json missing'; gl = pathlib.Path('.gitleaks.toml').read_text(encoding='utf-8'); assert '^tests/' not in gl and r'^\.planning/' not in gl, 'broad gitleaks allowlist remains'; gi = [ln.strip() for ln in pathlib.Path('.gitignore').read_text(encoding='utf-8').splitlines()]; missing = [p for p in ('settings.json', '.env.*', '*.pem', '*.key') if p not in gi]; assert not missing, f'.gitignore missing: {missing}'; rel = pathlib.Path('.github/workflows/release.yml').read_text(encoding='utf-8'); co = rel.find('git checkout -B main origin/main'); pkg = rel.find('Assemble release archives and checksums'); att = rel.find('Attest SLSA build provenance'); assert co == -1 or (pkg != -1 and att != -1 and co > pkg and co > att), 'release.yml checks out main before packaging/attestation'; print('OPS-01/02/07 OK')"` | ✅ | ⬜ pending |
| 46-05-01 | 05 | 1 | APP-07, APP-08, APP-09 | T-46-07 | Pocket Mode dual unlock (touch `pointerId`+capture / gamepad `L1+R1` 2s) + reset on `visibilitychange`/`blur`/delta jump; `pocketModeActive` in `anyHudVisible` | unit | `pnpm test -- src/app/overlay/PocketModeOverlay.test.tsx src/app/overlay/DeckifyOverlayWrapper.test.tsx` | ✅ | ⬜ pending |
| 46-05-02 | 05 | 1 | FE-FEAT-01, FE-FEAT-06 | T-46-08, T-46-13 | `PlaylistCleanerModal` rejects invalid positions and deduplicates; `OnboardingWizardModal` sets initial focus and handles `Escape`/cancel | unit | `pnpm test -- src/features/library/PlaylistCleanerModal.test.tsx src/features/onboarding/OnboardingWizardModal.test.tsx` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] New unit test coverage for `CORE-02` & `RPC-01` (either new `tests/unit/test_privacy_reset.py` / `tests/unit/test_ecosystem_managers.py` or added to existing unit test modules)
- [ ] New unit test coverage for `FE-CORE-06` (`storeFactory.ts` selector memoization) and `SH-02` (`useTranslation()` reference stability)
- [ ] New unit test coverage for `FE-FEAT-01` (`PlaylistCleanerModal.tsx`) and `FE-FEAT-06` (`OnboardingWizardModal.tsx`)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Pocket Mode gamepad `L1+R1` 2s unlock & Gamescope composition over a running game | APP-07, APP-08, APP-09 | Requires real SteamOS Gamescope compositor and physical/Steam Deck controller input | Deploy to Steam Machine via `scripts/steam-machine-test.ps1 -Build`, enable Pocket Mode, hold `L1+R1` for 2s, verify progress bar and unlock; verify `SetComposition(1)` stays active. |
| Onboarding Wizard gamepad focus trap & `B`/`Escape` close | FE-FEAT-06 | Real GamepadUI spatial navigation verification | Open Onboarding Wizard via CDP/controller, verify initial focus lands inside modal and `B` dismisses it cleanly. |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** validated (2026-12-21, Phase 50 Plan 50-18 — smoke PASS + first canary report reviewed)

---

## Live Hardware Smoke Evidence (Phase 50, Plan 50-18 Task 3 — P46-FU-03)

- **Target:** `deck@192.168.178.208:22` (Steam Machine, SteamOS)
- **Script:** `scripts/steam-machine-smoke.sh` (non-destructive, `BatchMode=yes`, `ConnectTimeout=5`)
- **Result:** PASS (exit code `0`)
  - No `bin/py_modules` shadow directory on target
  - SHA-256 match for `dist/index.js` and `main.py`
  - `plugin_loader` active
  - Backend RPC/import smoke passed (`BACKEND_IMPORT_OK`)
  - Latest Deckify log (`deckify.latest.log`, 7,429 bytes): zero `Traceback`
  - PipeWire (`pactl info`, `sink-inputs` ignoring `steamwebhelper`/`Chromium`) and `librespot` status captured
  - `01-qam`: `5/6` (`SKIP` — idle target, UI healthy, 0 RPC warnings)
  - `50-phase50-feature-smoke`: **`11/11` PASS** (0 `pageErrors`, 0 `consoleErrors`, 0 `rpcWarnings`, 0 `flow-children="row"`, `focusMoves=true`, `pointerEvents=none` on overlay, Settings modal rendered cleanly)
- **Artifacts:** `artifacts/canary/smoke-20261221T171204Z/` (`qam-smoke.png` 3,666,457 bytes, `smoke-results.json`, `logs/deckify.latest.log`, `logs/backend-rpc-smoke.log`, `logs/audio-pipewire.log`, `logs/plugin_loader.journal.log`)
- **Bugs caught & fixed by smoke before pass:**
  1. `py_modules/domains/playback/polling.py`: missing `is_active` key on `self._active_device` (failed `SpotifyDeviceSchema` on every `get_status` poll)
  2. `py_modules/contracts/rpc.py`: `LyricsOffsetResult` missing `track_id` and `error` fields (regenerated via `scripts/codegen.py`)

---

## First Non-Blocking Canary Report (Phase 50, Plan 50-18 Task 5 — D-12)

- **Route:** **(b)** — `workflow_dispatch` (with `schedule` gated behind `vars.CANARY_RUNNER_ENABLED == 'true'` in `.github/workflows/canary.yml`; non-blocking, never a required status check)
- **Artifacts:** `artifacts/canary/canary-first-20261221/` (`results.json`, `logs/`, `screenshots/`)
- **Outcome (non-blocking):**
  - **11 PASS:** `02-tabs-and-library` (15/15), `03-search-and-options` (39 results), `04-playlists-drilldown` (14 tracks, 47 items), `06-settings-eq-and-backup`, `07-phase19-22-uat`, `15-phase32-contracts-fsm`, `16-phase35-frontend-ux`, `17-phase36-hardware`, `18-compat-selectors`, `19-phase39-ui-revamp`, `20-phase40-local-multi`
  - **2 FAIL (non-blocking findings):** `01-qam` (2/6), `21-phase41-studio` (15.1s)
  - **8 SKIP:** `05-tv-split-view` (idle target), `22-phase42`..`50-phase50` (120s global run budget exceeded)
  - **0 RPC validation warnings** across all executed suites
- **Cleanup:** SSH CDP tunnel closed, remote `settings.json` restored.
