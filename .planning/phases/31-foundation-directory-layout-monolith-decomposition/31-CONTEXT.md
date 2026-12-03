# Phase 31: Foundation, Directory Layout & Monolith Decomposition - Context

**Gathered:** 2026-12-03
**Status:** Ready for planning

<domain>
## Phase Boundary

Establish the extensible domain directory layout (`py_modules/{contracts,core,domains,integrations,features}/`, `src/{contracts,core,app,features,shared}/`, `contracts/`, `tests/{unit,contract,integration,e2e}/`, `docs/adr/`), `AppContext` dependency injection, and `FeatureRegistry` runtime kill-switches. Decompose all 7 monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`) and relocate existing standalone feature modules into the new domain layout with zero feature loss, conservative dead-code cleanup, and initial ADRs (`GOV-01`).

</domain>

<decisions>
## Implementation Decisions

### Directory Layout & Monolith Boundaries (`ARCH-01`, `ARCH-02`)
- **D-01:** Relocate **both** the 7 decomposed monoliths and the existing smaller standalone backend modules (`eco.py`, `soundtrack.py`, `equalizer.py`, `dock.py`, `stats.py`, `backup.py`, `spectrum.py`, `romanize.py`, `cjk_tables.py`, etc.) into `py_modules/{core,domains,integrations,features}/` in Phase 31 so the target directory layout is complete in one pass — **Reversibility:** `costly` — moving modules back touches imports across the entire backend and test suite.
- **D-02:** Preserve all Decky Loader root entrypoints (`main.py`, `plugin.json`, `dist/index.js`, `bin/librespot`) intact and keep `bin/` strictly free of `py_modules/` shadowing.
- **D-03:** Eliminate `common._MAIN_MODULE` and wildcard imports (`from ... import *`) completely in favor of explicit `AppContext` dependency injection.
- **D-04:** Apply **conservative, verified dead-code removal**: only remove demonstrably unused functions, dead branches, and duplicated helpers verified by static analysis and test coverage; preserve all active fallbacks and zero-feature-loss capabilities.

### Import Compatibility & Test Migration (`ARCH-01`, `ARCH-02`)
- **D-05:** Maintain temporary **thin re-export shims** at legacy import paths (e.g., `py_modules/cdp_bridge.py`, `py_modules/rpc_playback.py`, `src/components/DeckifyExpandedModal.tsx`) during decomposition so all existing `846` Python `unittest` and `475` Vitest tests remain green as a golden-master safety net; clean up shims once verified (either at the end of Phase 31 or in Phase 37 alongside `TEST-01`).
- **D-06:** Create the `tests/{unit,contract,integration,e2e}/` directory structure in Phase 31 and place **new** Phase 31 tests there, while leaving existing coupled test monoliths (`src/index.test.tsx`, `DeckifyExpandedModal.test.tsx`, etc.) intact until Phase 37 (`TEST-01`).

### FeatureRegistry Kill-Switches & Fault Isolation (`ARCH-03`)
- **D-07:** Expose runtime kill-switches for all 12 optional/volatile subsystems (`cdp_bridge`, `spectrum`, `eco`, `soundtrack`, `mpris`, `equalizer`, `dock`, `romanize`, `stats`, `backup`, `input_chords`, `sleep_timer`) **both** in `settings.json` (backend config) and as user-facing toggles under a *Modules / Advanced* section in `SettingsTab`.
- **D-08:** Toggling a kill-switch takes effect **live at runtime** via `start()` / `stop()` lifecycle hooks on `FeatureRegistry` without requiring a Decky plugin reload or restart.
- **D-09:** Use **fail-open + session quarantine** for optional subsystem crashes: wrap each feature's `start()`, `stop()`, and runtime hooks in isolated `try/except` boundaries; on crash, quarantine/disable only that feature for the session, log the error via `decky.logger.error`, expose the fault status in `FeatureRegistry` / `SettingsTab` (with an optional single toast notification), and keep core playback unaffected.

### Architecture Decision Records (`GOV-01`)
- **D-10:** Author initial ADRs in `docs/adr/` using the **full MADR format** (including Status, Date, Context & Problem Statement, Decision Drivers, Considered Options, Decision Outcome, Consequences, and Pros/Cons per option) covering all core platform invariants: Base64 CSP proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire isolation, CDP bridge (`Platform.Registry`), and Decky `__name__ == "_"` sandbox handling.

### the agent's Discretion
- **UI presentation for disabled modules:** Choose the cleanest SteamOS GamepadUI spatial-navigation behavior when an optional feature is disabled via kill-switch (e.g., hiding related tabs/widgets so no dead D-pad focus targets remain, while showing status/toggles in `SettingsTab`).

### Folded Todos
- **Monolith decomposition and dead-code inventory** (`.planning/todos/pending/monolith-decomposition-inventory.md`, `resolves_phase: 31`): Folded into Phase 31 as the starting responsibility/dependency/dead-code inventory for the 7 monoliths (`cdp_bridge.py`, `main.py`, `DeckifyExpandedModal.tsx`, `rpc_library.py`, `src/index.tsx`, `rpc_playback.py`, `mpris.py`).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Milestone & Phase Scope
- `.planning/ROADMAP.md` — Phase 31 goal, requirements (`ARCH-01`, `ARCH-02`, `ARCH-03`, `GOV-01`), and success criteria
- `.planning/REQUIREMENTS.md` — Full `v0.2-beta` 51-pillar + Group J requirements and traceability
- `.planning/notes/industry-standards-modernization.md` — Authoritative 51-pillar specification, Zero-Feature-Loss mandate, 8 Hard Platform Invariants, and measured hotspot line counts
- `.planning/todos/pending/monolith-decomposition-inventory.md` — Folded Phase 31 monolith decomposition & dead-code inventory brief

### Codebase Architecture & Conventions
- `.planning/codebase/ARCHITECTURE.md` — Current system layers, RPC bridge, SteamOS constraints, and error-handling patterns
- `.planning/codebase/STRUCTURE.md` — Current directory layout, module locations, and `bin/` isolation rule
- `.planning/codebase/CONVENTIONS.md` — Python/TypeScript naming, ESLint complexity/length limits, and pre-commit hooks

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/__init__.py`: Existing barrel export file that can support transitional re-export shims during decomposition.
- `src/components/common/` (`DeckifyImage.tsx`, `imagePipeline.ts`, `Sidebar.tsx`, `InteractiveRow.tsx`, `TrackRowItem.tsx`): Already-extracted shared UI primitives ready to move or re-export under `src/shared/`.
- `src/hooks/` & `src/utils/` (`usePlaybackClock.ts`, `usePlaybackStatus.ts`, `useTriggerNavigation.ts`, `themeBus.ts`, `bannerBus.ts`): Partial extractions ready to anchor `src/core/` and `src/shared/`.

### Established Patterns
- **8 Hard Platform Invariants:** `LD_LIBRARY_PATH` stripping at import time, `sys.modules.get(__name__)` for `__name__ == "_"`, `steamwebhelper`/`Chromium` PipeWire exclusion, Base64 CSP image proxy, `flow-children="horizontal"`, read-only `O_RDONLY | O_NONBLOCK` hidraw/evdev, UID 1000 `deck` user split for MPRIS/PipeWire, and adaptive rate-limit discipline.
- **RPC Envelope:** Backend methods currently return `{ "ok": bool, ... }` dictionaries and never raise unhandled exceptions into the Decky event loop.
- **Pre-commit Gate:** `.husky/pre-commit` enforces ESLint, `tsc --noEmit`, Vitest, Rollup build (`dist/index.js`), and Python `unittest` discovery.

### Integration Points
- `main.py:Plugin` (`_main`, `_unload`, RPC endpoints) is the Decky Loader composition root where `AppContext` and `FeatureRegistry` will initialize and wire subsystems.
- `src/index.tsx:definePlugin` is the Decky frontend composition root registering `/deckify`, QAM panel, `DeckifyOverlayWrapper`, Steam menu patch, and global listeners.
- `src/components/tabs/SettingsTab.tsx` is the integration point for the *Modules / Advanced* kill-switch toggles and quarantine status display.

</code_context>

<specifics>
## Specific Ideas

- Full MADR format explicitly requested for `docs/adr/` (including Decision Drivers and Pros/Cons per considered option).
- Live runtime `start()`/`stop()` toggling in `FeatureRegistry` without requiring a Decky Loader reload.
- Relocate smaller standalone `py_modules/*.py` modules alongside the 7 monoliths in Phase 31 so the domain directory layout is consistent immediately.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 31-foundation-directory-layout-monolith-decomposition*
*Context gathered: 2026-12-03*
