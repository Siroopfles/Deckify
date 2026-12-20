# Phase 45: Safe Mode Recovery, Layout Portability & Live Verification - Context

**Gathered:** 2026-12-14
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver Phase 45 inside Deckify (`SAFE-01`, `SAFE-02`, `LIVE-01`):
- **Diagnostic-Gated Safe Mode Recovery (`SAFE-01`):** Pure-stdlib diagnostic runner checking `FeatureRegistry`, CDP (`9229`), PipeWire, SQLite/settings integrity, and recent error log entries; flags only provably failing modules, requires user confirmation before disabling, blocks blind disabling when healthy (with optional advanced override), surfaces in `SystemStorageCategory` + subtle QAM quarantine banner, and saves a pre-Safe-Mode `feature_kill_switches` snapshot for 1-click restore.
- **Per-Device Layout Export/Import (`SAFE-02`):** Extends `py_modules/features/backup.py` v2 and `BackupManagerCard.tsx` with a dedicated `Layout & Device Profile` export/import mode (reusing SHA-256 checksum verification, secret redaction, and atomic writes) covering UI/layout & profile keys while protecting hardware-specific audio sinks, offline paths, tokens, and secrets behind preview confirmation.
- **End-to-End Live Steam Machine Verification (`LIVE-01`):** Adds modular CDP test `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs`, rebuilds `scripts/cdp-bundle.mjs`, runs the full modular CDP suite + targeted SSH health checks against the live Steam Machine using read-only `PASS`/`SKIP` (with explicit reason) for hardware/service-dependent checks, and keeps all CI quality gates green with zero relaxed thresholds.

Out of scope for Phase 45: New audio/ecosystem features beyond verifying previously built phases, destructive live playlist edits or Flatpak reinstalls, and any relaxation of CI thresholds (`ruff`, `mypy strict`, `vitest` 95%, `pytest --cov-fail-under=95`, Bandit HIGH/CRITICAL).

</domain>

<decisions>
## Implementation Decisions

### Safe Mode Trigger & Scope (`SAFE-01`)
- **D-01:** Implement Safe Mode as a **guided diagnostic-gated toggle** (never blind auto-disable on startup): run diagnostics across `FeatureRegistry`, CDP (`9229`), PipeWire, SQLite/settings, and recent error log; flag only provably failing optional modules and disable them only after explicit user confirmation. — **Reversibility:** costly — introduces a diagnostic RPC contract, settings snapshot field, and recovery state machine across backend and UI.
- **D-02:** When diagnostics find **no** broken modules, block automatic/bulk disabling with a clear explanation advising against blindly turning off healthy modules, while providing an optional collapsible advanced manual override section for power users.

### Safe Mode UX & Herstel (`SAFE-01`)
- **D-03:** Place the primary **Safe Mode Recovery** card inside `src/features/settings/SystemStorageCategory.tsx` (alongside `PrivacyDiagnosticsCard` and `Modules & Advanced`). Surface a subtle warning banner in `QuickAccessMenu` **only** when a module in `FeatureRegistry` is actually quarantined, linking the user to Safe Mode.
- **D-04:** Persist a **pre-Safe-Mode `feature_kill_switches` snapshot** before disabling modules so exiting Safe Mode offers a **1-click restore** of the previously active modules, while still allowing individual per-module re-enabling in `Modules & Advanced`.

### Layout Export/Import Scope (`SAFE-02`)
- **D-05:** Extend the existing `py_modules/features/backup.py` v2 and `src/features/settings/BackupManagerCard.tsx` with a dedicated **`Layout & Device Profile`** export/import mode — reusing SHA-256 checksums, `REDACTED_SETTING_KEYS`, and atomic writes instead of building a separate parallel module. — **Reversibility:** costly — extends the versioned backup envelope schema and `BackupManagerCard` UI flows.
- **D-06:** Export **UI/layout + device profile settings** (overlay / TV Mini-HUD, TV Split-View, theme/accent, Steam Menu position, chord bindings, pinned playlists, language). Never blindly overwrite hardware-specific settings (`dock_target_sink`, offline paths, tokens, secrets) on import; keep them protected behind an explicit preview confirmation step before applying.

### Live Verification & CI-matrix (`LIVE-01`)
- **D-07:** Add modular CDP test `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs`, rebuild the bundle via `node scripts/build-cdp-bundle.mjs`, and execute the **full** modular CDP suite (`scripts/steam-cdp-verify.mjs`) plus targeted SSH health checks against the live Steam Machine.
- **D-08:** Hardware- or external-service-dependent checks (microphone, Bluetooth headset, Flatpak installer, destructive playlist cleaner) remain **read-only** on the live Steam Machine and report **`SKIP` with an explicit reason** rather than faking `PASS` or running destructive actions.

### Agent's Discretion
- Exact diagnostic check thresholds (e.g., number of recent log lines scanned, error-pattern heuristics linking errors to `OPTIONAL_FEATURE_IDS`).
- Exact JSON envelope discriminator field name (e.g. `kind: "layout_profile"` or `scope: "layout"`) inside `backup.py` v2 while keeping full backward compatibility with existing full-profile backups.
- Exact visual layout of the Safe Mode diagnostic report rows, collapsible override section, and Layout import preview table.
- Exact `SKIP` reason wording inside `25-phase45-safe-mode-layout.mjs` and any earlier CDP module updates if needed.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase Requirements & Roadmap
- `.planning/ROADMAP.md` — Phase 45 scope (`SAFE-01`, `SAFE-02`, `LIVE-01`)
- `.planning/REQUIREMENTS.md` — Traceability and definitions for `SAFE-01`, `SAFE-02`, `LIVE-01`

### Project Constraints & Standards
- `GEMINI.md` — Hard platform invariants (pure-stdlib Python, UID 1000 `deck` split, CEF CSP Base64 proxy, `LD_LIBRARY_PATH` stripping, `steamwebhelper` PipeWire isolation, `flow-children="horizontal"`, 9-locale i18n, live Steam Machine CDP verification rules)

### Prior Phase Context
- `.planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-CONTEXT.md` — Latest UI, Settings, CDP verification, and `flow-children="horizontal"` conventions

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/core/feature_registry.py` — Existing `FeatureRegistry` tracking `quarantined`, `last_error`, `running`, `enabled`, `feature_kill_switches`, `set_enabled()`, and `get_statuses()` across all 12 optional subsystems.
- `py_modules/features/backup.py` — Existing v2 SHA-256 checksummed JSON Backup & Restore manager with `REDACTED_SETTING_KEYS`, `PRESERVED_LOCAL_SETTING_KEYS`, and atomic file writes.
- `src/features/settings/SystemStorageCategory.tsx` — Existing Settings category hosting `StorageDashboardCard`, `DeckyHealthRow`, `BackupManagerCard`, `PrivacyDiagnosticsCard`, and `renderModulesAdvancedCard`.
- `src/features/settings/BackupManagerCard.tsx` — Existing UI for profile backup/restore to extend with `Layout & Device Profile` export/import + preview.
- `src/features/settings/PrivacyDiagnosticsCard.tsx` — Existing diagnostics & Diagnostics Zip UI.
- `scripts/cdp-tests/` (`01..24-*.mjs`) & `scripts/build-cdp-bundle.mjs` — Canonical modular Steam CEF CDP verification suite.

### Established Patterns
- Pure-stdlib Python only; no external PyPI dependencies.
- All frontend RPC calls go through `src/core/rpcClient.ts` (1:1 aligned with `RPC_SPECS` and `main.Plugin`).
- All horizontal pill/button groups MUST use `flow-children="horizontal"` (never `"row"`).
- All user-facing strings must be added across all 9 locales via `useTranslation()` / `TranslationKey`.
- No relaxed CI thresholds (`ruff`, `mypy strict`, `vitest` 95%, `pytest --cov-fail-under=95`, Bandit HIGH/CRITICAL).
- Live Steam Machine checks use read-only SSH/CDP commands via `scripts/steam-machine-test.ps1` / `scripts/steam-cdp-verify.mjs`.

### Integration Points
- `py_modules/features/` — Diagnostic-gated Safe Mode helper (cooperating with `FeatureRegistry`) and `backup.py` layout-mode export/import helpers.
- `py_modules/contracts/rpc.py` & `src/core/rpcClient.ts` — Typed RPC methods for Safe Mode diagnostics, activate/restore snapshot, and layout export/import preview/apply.
- `src/features/settings/SystemStorageCategory.tsx`, `src/features/settings/BackupManagerCard.tsx`, and `src/app/qam/QuickAccessMenu.tsx` (subtle quarantine banner).
- `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs` — New Phase 45 read-only CDP test module.

</code_context>

<specifics>
## Specific Ideas

- Never blindly disable healthy modules when Safe Mode diagnostics return clean.
- Always preserve a pre-Safe-Mode `feature_kill_switches` snapshot so users can recover with one click.
- Reuse `backup.py` v2 checksum/redaction/atomic-write infrastructure for Layout Portability rather than duplicating backup logic.
- Always report `SKIP` with an explicit reason for unavailable hardware/services on the live Steam Machine instead of running destructive tests or faking `PASS`.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 45-Safe Mode Recovery, Layout Portability & Live Verification*
*Context gathered: 2026-12-14*
