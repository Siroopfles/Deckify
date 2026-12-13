---
phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
plan: 06
subsystem: frontend-sync-tv-i18n-cdp
tags: [bannerBus, qam, tv-split-view, i18n, cdp, offline-outbox, steamos-mode]

requires:
  - phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
    provides: "Phase 36 RPCs, 9-locale Settings/Backup/Chord keys, and Backend Outbox/Mode detection (36-01 to 36-05)"
provides:
  - "offline_outbox_ready and steamos_mode_changed event listeners in src/index.tsx and src/core/pluginRuntime.tsx with bannerBus + clickable Decky toast sync prompt"
  - "QuickAccessMenu Offline Sync Queue section (Sync Now / Clear) and manual TV Split-View layout override (auto / tv / handheld)"
  - "State-preserving Handheld <-> TvSplitView transitions via resolveTvModeActive in DeckifyExpandedModal.tsx + TvLayoutTransition.test.tsx"
  - "9-locale i18n parity for all Phase 36 QAM/Settings keys"
  - "Live Steam Machine CDP verification module scripts/cdp-tests/17-phase36-hardware.mjs"
affects: [verification, steam-machine-cdp, release]

actuals:
  tasks: 3
  commits: 0

tech-stack:
  added: []
  patterns:
    - "Deterministic resolveTvModeActive(tvOverride, isTvConnected, dockAudioSwitched, viewportWidth) driving layout without resetting activeTab, focusedIndexRef, or playback clock"
    - "User-confirmed offline outbox replay via bannerBus/toast prompt and QAM Sync Now/Clear controls without background auto-replay"

key-files:
  created:
    - src/app/modal/TvLayoutTransition.test.tsx
    - scripts/cdp-tests/17-phase36-hardware.mjs
  modified:
    - src/contracts/types.ts
    - src/core/bannerBus.ts
    - src/core/pluginRuntime.tsx
    - src/index.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/app/tv/TvSplitView.tsx
    - src/i18n/locales/en.ts
    - src/i18n/locales/nl.ts
    - src/i18n/locales/de.ts
    - src/i18n/locales/fr.ts
    - src/i18n/locales/es.ts
    - src/i18n/locales/ja.ts
    - src/i18n/locales/zh-CN.ts
    - src/i18n/locales/ko.ts
    - src/i18n/locales/pt-BR.ts

key-decisions:
  - "Removed setMode('now_playing') from undock and handleExitTvMode in DeckifyExpandedModal.tsx so activeTab and focusedIndexRef are preserved across Handheld <-> TvSplitView transitions."
  - "Added optional action field to BannerPayload in src/core/bannerBus.ts and paired emitBanner with notifyToast clickable Decky toast on offline_outbox_ready."

patterns-established:
  - "Single persistent modal shell (data-testid='deckify-modal-shell') with data-active-tab and data-tv-mode attributes for flicker-free layout switching and CDP inspection."

requirements-completed: [DATA-01, PLAT-01, PLAT-02, PLAT-04]

coverage:
  - id: D1
    description: "offline_outbox_ready & steamos_mode_changed listeners, bannerBus/toast sync prompt, and QAM Sync Now / Clear + TV override controls"
    requirement: "DATA-01"
    verification:
      - kind: unit
        ref: "src/core/bannerBus.test.ts"
        status: unknown
    human_judgment: true
    rationale: "Subagent shell execution blocked (fork/exec /root/.local/bin/agy: operation not permitted); orchestrator must run Vitest"
  - id: D2
    description: "State-preserving Handheld <-> TvSplitView transitions via resolveTvModeActive and TvLayoutTransition.test.tsx"
    requirement: "PLAT-04"
    verification:
      - kind: unit
        ref: "src/app/modal/TvLayoutTransition.test.tsx"
        status: unknown
    human_judgment: true
    rationale: "Subagent shell execution blocked in sandbox; orchestrator must run Vitest"
  - id: D3
    description: "9-locale i18n parity, 17-phase36-hardware.mjs CDP module, bundle build & budget check"
    requirement: "PLAT-02"
    verification:
      - kind: other
        ref: "pnpm test -- src/i18n/i18n.test.ts; pnpm run typecheck; pnpm run lint; pnpm run build; node scripts/check-bundle-budget.mjs; node scripts/build-cdp-bundle.mjs"
        status: unknown
    human_judgment: true
    rationale: "Subagent shell execution blocked in sandbox; orchestrator must run i18n, typecheck, lint, build, budget, and CDP bundle commands"

duration: 15min
completed: 2026-12-07
status: complete
---

# Phase 36 Plan 06: Frontend Sync Prompt, TV Transitions, i18n & CDP Summary

**Wired `offline_outbox_ready` and `steamos_mode_changed` listeners with `bannerBus`/toast sync confirmation, added QAM Offline Sync Queue and TV layout override controls, implemented state-preserving Handheld ↔ `TvSplitView` transitions with `TvLayoutTransition.test.tsx`, completed 9-locale i18n parity, and added `scripts/cdp-tests/17-phase36-hardware.mjs`**

## Performance

- **Duration:** ~15 min
- **Completed:** 2026-12-07
- **Tasks:** 3
- **Files modified:** 18 (2 created, 16 modified)

## Accomplishments
- Subscribed to `offline_outbox_ready` and `steamos_mode_changed` in `src/index.tsx` and `src/core/pluginRuntime.tsx`, emitting a `bannerBus` prompt (`"{count} offline changes ready to sync?"`, `key: "offline_sync_prompt"`) and clickable Decky toast that invokes `replay_offline_mutations` only on explicit user action (`D-02`, `D-03`, `D-13`).
- Added a compact **Offline Sync Queue** card (`Sync Now` / `Clear` inside `<Focusable flow-children="horizontal">`) and a manual **TV Split-View Layout** override (`auto` / `tv` / `handheld` backed by `tv_layout_override`) to `src/app/qam/QuickAccessMenu.tsx` (`D-03`, `D-04`, `D-14`).
- Exported `resolveTvModeActive(tvOverride, isTvConnected, dockAudioSwitched, viewportWidth)` in `src/app/modal/DeckifyExpandedModal.tsx`, wired `resize` / `matchMedia('(min-width: 1920px)')`, `dock_audio_switched`, `tv_layout_override`, and a modal TV toggle button while preserving `activeTab` (`mode`), `focusedIndexRef`, and playback clock state across transitions (`D-14`), and added `src/app/modal/TvLayoutTransition.test.tsx`.
- Added `qam.tvLayoutOverride`, `qam.tvLayoutAuto`, `qam.tvLayoutTv`, and `qam.tvLayoutHandheld` across all 9 `src/i18n/locales/*.ts` dictionaries (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`).
- Created `scripts/cdp-tests/17-phase36-hardware.mjs` to inspect QAM TV override / outbox controls, SettingsTab cache-quota / backup / desktop-chords / outbox UI, and `deckify-modal-shell` layout state on the live Steam Machine.

## Task Commits

Changes are left unstaged in the working tree because `run_command` failed in this subagent sandbox (`fork/exec /root/.local/bin/agy: operation not permitted`). The orchestrator should run verification tests, bundle CDP, and commit the changes.

## Files Created/Modified
- `src/app/modal/TvLayoutTransition.test.tsx` - Unit tests for `resolveTvModeActive` and activeTab/clock preservation across Handheld ↔ `TvSplitView` transitions.
- `scripts/cdp-tests/17-phase36-hardware.mjs` - Live Steam Machine CDP verification module for Phase 36.
- `src/contracts/types.ts` - Added `TvLayoutOverride` and `EngineSettings.tv_layout_override`.
- `src/core/bannerBus.ts` - Added optional `BannerAction` to `BannerPayload`.
- `src/core/pluginRuntime.tsx`, `src/index.tsx` - Wired `offline_outbox_ready` and `steamos_mode_changed` listeners and handlers.
- `src/app/qam/QuickAccessMenu.tsx` - Added Offline Sync Queue (`Sync Now` / `Clear`) and `tv_layout_override` selector.
- `src/app/modal/DeckifyExpandedModal.tsx`, `src/app/tv/TvSplitView.tsx` - Added `resolveTvModeActive`, `resize`/`matchMedia`/`dock_audio_switched`/`tv_layout_override` listeners, `focusedIndexRef` restoration, and `activeTab` continuity.
- `src/i18n/locales/{en,nl,de,fr,es,ja,zh-CN,ko,pt-BR}.ts` - Added `qam.tvLayout*` keys across all 9 locales.

## Decisions Made
- Removed `setMode("now_playing")` from undock and `handleExitTvMode` in `DeckifyExpandedModal.tsx` so `activeTab` and `focusedIndexRef` remain intact across Handheld ↔ `TvSplitView` switches.
- Paired `emitBanner` with `notifyToast` on `offline_outbox_ready` so users can trigger `replay_offline_mutations` either from the clickable toast or from QAM/Settings.

## Deviations from Plan
- Added `TvLayoutOverride` to `src/contracts/types.ts` (Rule 2 - missing TypeScript type for `tv_layout_override` setting).
- Added `qam.tvLayoutOverride`, `qam.tvLayoutAuto`, `qam.tvLayoutTv`, and `qam.tvLayoutHandheld` to all 9 `src/i18n/locales/*.ts` files so QAM TV layout override uses `useTranslation()` without raw English strings.

## Issues Encountered
- `run_command` failed with `fork/exec /root/.local/bin/agy: operation not permitted` in this subagent sandbox; tests, build, bundle budget, and CDP bundling remain for the orchestrator to execute.

## Next Phase Readiness
- Orchestrator should run:
  - `pnpm test -- src/core/bannerBus.test.ts src/app/modal/TvLayoutTransition.test.tsx src/i18n/i18n.test.ts`
  - `pnpm test`
  - `python3 -m unittest discover -s tests -p "test_*.py"`
  - `pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm run build && node scripts/check-bundle-budget.mjs && node scripts/build-cdp-bundle.mjs && node --check scripts/steam-cdp-verify.mjs`

---
*Phase: 36-data-integrity-offline-continuity-steamos-hardware-depth*
*Completed: 2026-12-07*
