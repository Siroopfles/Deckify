# Phase 45: Safe Mode Recovery, Layout Portability & Live Verification - Research

**Researched:** 2026-12-14
**Domain:** Diagnostic-gated recovery state machine, versioned JSON backup envelope extension, Steam CEF CDP verification
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Implement Safe Mode as a **guided diagnostic-gated toggle** (never blind auto-disable on startup): run diagnostics across `FeatureRegistry`, CDP (`9229`), PipeWire, SQLite/settings, and recent error log; flag only provably failing optional modules and disable them only after explicit user confirmation. — **Reversibility:** costly — introduces a diagnostic RPC contract, settings snapshot field, and recovery state machine across backend and UI.
- **D-02:** When diagnostics find **no** broken modules, block automatic/bulk disabling with a clear explanation advising against blindly turning off healthy modules, while providing an optional collapsible advanced manual override section for power users.
- **D-03:** Place the primary **Safe Mode Recovery** card inside `src/features/settings/SystemStorageCategory.tsx` (alongside `PrivacyDiagnosticsCard` and `Modules & Advanced`). Surface a subtle warning banner in `QuickAccessMenu` **only** when a module in `FeatureRegistry` is actually quarantined, linking the user to Safe Mode.
- **D-04:** Persist a **pre-Safe-Mode `feature_kill_switches` snapshot** before disabling modules so exiting Safe Mode offers a **1-click restore** of the previously active modules, while still allowing individual per-module re-enabling in `Modules & Advanced`.
- **D-05:** Extend the existing `py_modules/features/backup.py` v2 and `src/features/settings/BackupManagerCard.tsx` with a dedicated **`Layout & Device Profile`** export/import mode — reusing SHA-256 checksums, `REDACTED_SETTING_KEYS`, and atomic writes instead of building a separate parallel module. — **Reversibility:** costly — extends the versioned backup envelope schema and `BackupManagerCard` UI flows.
- **D-06:** Export **UI/layout + device profile settings** (overlay / TV Mini-HUD, TV Split-View, theme/accent, Steam Menu position, chord bindings, pinned playlists, language). Never blindly overwrite hardware-specific settings (`dock_target_sink`, offline paths, tokens, secrets) on import; keep them protected behind an explicit preview confirmation step before applying.
- **D-07:** Add modular CDP test `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs`, rebuild the bundle via `node scripts/build-cdp-bundle.mjs`, and execute the **full** modular CDP suite (`scripts/steam-cdp-verify.mjs`) plus targeted SSH health checks against the live Steam Machine.
- **D-08:** Hardware- or external-service-dependent checks (microphone, Bluetooth headset, Flatpak installer, destructive playlist cleaner) remain **read-only** on the live Steam Machine and report **`SKIP` with an explicit reason** rather than faking `PASS` or running destructive actions.

### Agent's Discretion
- Exact diagnostic check thresholds (e.g., number of recent log lines scanned, error-pattern heuristics linking errors to `OPTIONAL_FEATURE_IDS`).
- Exact JSON envelope discriminator field name (e.g. `kind: "layout_profile"` or `scope: "layout"`) inside `backup.py` v2 while keeping full backward compatibility with existing full-profile backups.
- Exact visual layout of the Safe Mode diagnostic report rows, collapsible override section, and Layout import preview table.
- Exact `SKIP` reason wording inside `25-phase45-safe-mode-layout.mjs` and any earlier CDP module updates if needed.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| SAFE-01 | Diagnostic-gated Safe Mode Recovery Toggle that checks whether a feature actually caused an issue before disabling it, with clear user guidance. | `FeatureRegistry` (`py_modules/core/feature_registry.py`), `SettingsV2` (`py_modules/contracts/settings.py`), `settings_rpc.py` (`get_decky_health` / `privacy._collect_pactl_info_sync` / `privacy._collect_redacted_logs`), `SystemStorageCategory.tsx`, `QuickAccessMenu.tsx` quarantine banner, and 9-locale i18n keys. |
| SAFE-02 | Per-Device Layout Export/Import (JSON export/import of layout & per-device preferences). | `py_modules/features/backup.py` v2 envelope (`BACKUP_SCHEMA_VERSION = 2`, `_compute_backup_sha256`, `REDACTED_SETTING_KEYS`, `PRESERVED_LOCAL_SETTING_KEYS`, `_write_json_0600`), `BackupManagerCard.tsx`, and `settings_rpc.py` backup RPCs. |
| LIVE-01 | Full end-to-end live Steam Machine CDP/SSH verification across new UI/Settings/audio/ecosystem features and green CI gates (no relaxed thresholds). | `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs`, `scripts/build-cdp-bundle.mjs`, `scripts/steam-cdp-verify.mjs`, `scripts/steam-machine-test.ps1`, plus CI gates (`pytest --cov-fail-under=95`, `vitest run --coverage`, `ruff`, `mypy`, `codegen:check`). |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- Pure-stdlib Python only; no external PyPI dependencies.
- Runs as `deck` user (UID 1000) on SteamOS 3.5+; strip `LD_LIBRARY_PATH` before launching subprocesses.
- Steam CEF CSP blocks external image URLs (`https://i.scdn.co/`); all images use the Base64 proxy.
- Horizontal button/pill containers MUST use `flow-children="horizontal"` (never `"row"`).
- PipeWire/PulseAudio inspection must ignore `steamwebhelper` and `Chromium` UI streams.
- All user-facing strings must be added across all 9 locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) via `useTranslation()`.
- Live Steam Machine checks use read-only SSH/CDP commands (`BatchMode=yes`, no destructive SteamOS commands) via `scripts/steam-machine-test.ps1` and the bundled `scripts/steam-cdp-verify.mjs`.
- Zero relaxed CI thresholds (`ruff`, `mypy strict`, `vitest` 95%, `pytest --cov-fail-under=95`, Bandit HIGH/CRITICAL).

## Summary

Phase 45 introduces zero new external packages — every capability builds directly on existing pure-stdlib backend modules and React/Decky UI primitives.

1. **`SAFE-01` (Diagnostic-Gated Safe Mode Recovery):** The existing `FeatureRegistry` already tracks `enabled`, `running`, `quarantined`, and `last_error` across all 12 `OPTIONAL_FEATURE_IDS`, and `useFeatureStatuses` in the frontend already subscribes to `feature_quarantined` events. The missing pieces are: (a) a pure-stdlib diagnostic runner (`py_modules/features/safe_mode.py`) that probes `FeatureRegistry`, CDP port `9229`, PipeWire (`pactl info`), SQLite (`StorageService`) / `settings.json` integrity, and recent redacted `deckify.log` lines, mapping provable failures back to `OPTIONAL_FEATURE_IDS`; (b) `safe_mode_active: bool = False` and `safe_mode_snapshot: dict[str, bool] | None = None` in `FeaturesSettings` + `DEFAULT_SETTINGS` (so snapshots survive restarts and enable 1-click restore); (c) RPC methods in `RPC_SPECS`, `main.py`, `settings_rpc.py`, and `src/core/rpcClient.ts`; (d) a `SafeModeRecoveryCard` inside `SystemStorageCategory.tsx`; and (e) a subtle quarantine-only banner in `QuickAccessMenu.tsx`.
2. **`SAFE-02` (Per-Device Layout Export/Import):** `py_modules/features/backup.py` already implements v2 SHA-256 checksummed envelopes (`hmac.compare_digest`), `O_NOFOLLOW` + `S_ISREG` + 10 MB read guards, `0o600` atomic writes, `REDACTED_SETTING_KEYS`, and `PRESERVED_LOCAL_SETTING_KEYS`. Extending it with an optional `scope` discriminator (`"full"` default for backward compatibility, `"layout"` for `Layout & Device Profile`) and an explicit allow-list of layout/UI keys (`LAYOUT_PROFILE_SETTING_KEYS`) keeps all security invariants intact while allowing `BackupManagerCard.tsx` to offer a dedicated `Layout & Device Profile` export/import flow with a preview table highlighting protected local keys.
3. **`LIVE-01` (Live Steam Machine Verification):** Following `23-phase43-voice-search.mjs` and `24-phase44-eco.mjs`, add `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs` (read-only assertions checking `flow-children="row"` count === 0, zero new `pageerror`s, Safe Mode card, Backup/Layout mode toggle, and explicit `SKIP` reasons for unavailable hardware/destructive flows), rebuild with `node scripts/build-cdp-bundle.mjs`, and verify via `scripts/steam-machine-test.ps1` + live SSH checks.

**Note on `ROADMAP.md`:** `C:\Users\djdje\Deckify\.planning\ROADMAP.md` lists Phase 45 in the milestone summary bullet at line 116 (`- [ ] **Phase 45: Safe Mode Recovery, Layout Portability & Live Verification** ...`), **but is missing a `### Phase 45:` detail section** between `### Phase 44:` (ends line 174) and `## Backlog & Future Milestones` (starts line 176) [VERIFIED: .planning/ROADMAP.md:116-176]. Adding that section should be handled during planning or roadmap maintenance so GSD progress/plan tracking sees explicit Phase 45 metadata.

**Primary recommendation:** Create `py_modules/features/safe_mode.py` (pure-stdlib diagnostic runner + snapshot state machine), extend `py_modules/features/backup.py` with `scope: "layout"` and `LAYOUT_PROFILE_SETTING_KEYS`, align `FeaturesSettings` / `DEFAULT_SETTINGS` / `RPC_SPECS` / `codegen` / `rpcClient.ts` / `main.py`, add `SafeModeRecoveryCard` + `Layout & Device Profile` mode in `BackupManagerCard.tsx` + quarantine banner in `QuickAccessMenu.tsx`, and finish with `25-phase45-safe-mode-layout.mjs` + full CI & live read-only verification.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Safe Mode diagnostic runner (`FeatureRegistry`, CDP 9229, PipeWire, SQLite/settings, log scan) | API / Backend (`py_modules/features/safe_mode.py`) | Database / Storage (`settings.json`, `deckify.db`, `deckify.log`) | Needs local filesystem, socket, subprocess (`pactl` as UID 1000), and `FeatureRegistry` access |
| Pre-Safe-Mode snapshot & 1-click restore | API / Backend (`safe_mode.py` + `settings_rpc.py`) | Database / Storage (`settings.json`) | Persisted in `SettingsV2.features` so snapshot survives plugin/Steam restarts |
| Safe Mode UI & collapsible override | Browser / Client (`SystemStorageCategory.tsx`) | — | Controller-navigable Settings card invoking typed RPC methods |
| QAM quarantine warning banner | Browser / Client (`QuickAccessMenu.tsx`) | — | Reactive to `useFeatureStatuses()` (`feature_quarantined` event); renders only when a module is actually quarantined |
| Layout & Device Profile export/import | API / Backend (`py_modules/features/backup.py`) | Browser / Client (`BackupManagerCard.tsx`) | Reuses v2 SHA-256 verification, `REDACTED_SETTING_KEYS`, `PRESERVED_LOCAL_SETTING_KEYS`, and `0o600` atomic writes |
| End-to-end live CDP/SSH verification | Verification harness (`scripts/cdp-tests/25-phase45-safe-mode-layout.mjs`) | Steam Machine runtime | Read-only verification against live SteamOS CEF & `plugin_loader` |

## Standard Stack

No external packages are installed or required for Phase 45.

### Existing Internal Stack (Reused)
| Component | Path | Purpose |
|-----------|------|---------|
| `FeatureRegistry` | `py_modules/core/feature_registry.py` | Runtime kill-switches, `quarantined`, `last_error`, `set_enabled()`, `get_statuses()` |
| `ProfileBackupManager` | `py_modules/features/backup.py` | v2 SHA-256 JSON backup/restore, redaction, `0o600` atomic writes |
| `SettingsV2` / `FeaturesSettings` | `py_modules/contracts/settings.py` | Versioned settings schema & `V1_TO_V2_MAP` |
| `RPC_SPECS` + `scripts/codegen.py` | `py_modules/contracts/rpc.py`, `scripts/codegen.py` | Typed RPC specs generating `contracts/*.schema.json`, `src/contracts/rpc.ts`, `src/contracts/validators.ts`, `src/contracts/settingsMeta.ts` |
| `privacy.py` helpers | `py_modules/core/privacy.py` | `_collect_pactl_info_sync()`, `_collect_redacted_logs()`, `redact_text` |
| `StorageService` | `py_modules/core/storage.py` | SQLite WAL storage with `initialize()` / `_require_conn()` |
| `useFeatureStatuses` | `src/shared/hooks/useFeatureStatuses.ts` | Live `feature_quarantined` event subscription |
| `useTranslation` | `src/i18n/` | 9-locale i18n with 100% key-parity test (`src/i18n/i18n.test.ts`) |
| CDP Bundle Builder | `scripts/build-cdp-bundle.mjs` | Compiles `scripts/cdp-tests/*.mjs` into `scripts/steam-cdp-verify.mjs` |

## Existing Codebase Facts (Verbatim Citations)

### `py_modules/contracts/features.py` [VERIFIED: py_modules/contracts/features.py:6-19]
```python
OPTIONAL_FEATURE_IDS: tuple[str, ...] = (
    "cdp_bridge",
    "spectrum",
    "eco",
    "soundtrack",
    "mpris",
    "equalizer",
    "dock",
    "romanize",
    "stats",
    "backup",
    "input_chords",
    "sleep_timer",
)
```
Note: `FeatureStatus` fields are `feature_id`, `label`, `enabled`, `running`, `quarantined: bool = False`, `last_error: str | None = None` [VERIFIED: py_modules/contracts/features.py:38-46].

### `py_modules/core/feature_registry.py` [VERIFIED: py_modules/core/feature_registry.py:149-192]
- `FeatureRegistry.set_enabled(self, feature_id: str, enabled: bool) -> dict[str, Any]` mutates `self._ctx.settings["feature_kill_switches"]`, calls `self._ctx.persist_settings()`, starts/stops lifecycle hooks, and returns `{"ok": True, "feature": ..., "statuses": self.get_statuses()}`.
- `FeatureRegistry.get_statuses(self) -> list[dict[str, Any]]` returns ordered status dicts for all 12 registered optional subsystems [VERIFIED: py_modules/core/feature_registry.py:242-244].

### `py_modules/features/backup.py` [VERIFIED: py_modules/features/backup.py:31-66]
```python
BACKUP_SCHEMA_VERSION = 2
BACKUP_FILENAME_RE = re.compile(
    r"^deckify-backup-\d{8}-\d{6}(?:-[A-Za-z0-9_-]+)?\.json$"
)
MAX_BACKUP_BYTES = 10 * 1024 * 1024
REDACTED_SETTING_KEYS = frozenset({
    "access_token",
    "refresh_token",
    "token_expires_at",
    "active_game_override_snapshot",
    "spotify_client_id",
    "spotify_folder_tree",
    "profiles",
    "active_profile_id",
    "ha_webhook_token",
    "ha_mqtt_username",
    "ha_mqtt_password",
})
PRESERVED_LOCAL_SETTING_KEYS = (
    "access_token",
    "refresh_token",
    "token_expires_at",
    "spotify_client_id",
    "scopes_version",
    "active_game_override_snapshot",
    "dock_target_sink",
    "dock_auto_switch_enabled",
    "dock_respect_bluetooth",
    "dock_pause_on_undock",
    "offline_storage_path",
    "device_name",
    "device_name_customized",
    "tv_auto_activate_mode",
    "tv_layout_override",
    "audio_backend",
)
```
Note an important detail for `SAFE-02`: `PRESERVED_LOCAL_SETTING_KEYS` currently includes `"tv_layout_override"` and `"tv_auto_activate_mode"` (lines 63–64). In `layout` mode, D-06 explicitly wants **TV Split-View** preferences exported/imported while keeping hardware-specific settings (`dock_target_sink`, `offline_storage_path`, tokens, secrets) protected behind preview confirmation. Therefore, `layout` mode should have its own explicit `LAYOUT_PROFILE_SETTING_KEYS` allow-list and an explicit `LAYOUT_PROTECTED_LOCAL_KEYS` set (containing `dock_target_sink`, `dock_auto_switch_enabled`, `dock_respect_bluetooth`, `dock_pause_on_undock`, `offline_storage_path`, `audio_backend`, `device_name`, `device_name_customized`, plus all `REDACTED_SETTING_KEYS`), rather than blindly inheriting `"tv_layout_override"` in the protected list. Also keep full-profile `restore_backup()` preserving `PRESERVED_LOCAL_SETTING_KEYS` unchanged for backward compatibility!

### `py_modules/contracts/settings.py` [VERIFIED: py_modules/contracts/settings.py:308-351, 418-436]
- `SettingsV2` is composed of 6 `@contract(passthrough=False)` dataclasses: `AudioSettings`, `OverlaySettings`, `PlaybackSettings`, `FeaturesSettings`, `ChordsSettings`, `SoundtracksSettings`.
- `V1_TO_V2_MAP` is auto-built from `dataclasses.fields(_domain_cls)` and covers 100% of `DEFAULT_SETTINGS`.
- Any new field added to `DEFAULT_SETTINGS` in `py_modules/core/config.py` **must** also be added to `FeaturesSettings` (or the appropriate domain dataclass) in `py_modules/contracts/settings.py`, followed by `pnpm run codegen`.

### `py_modules/core/settings_rpc.py` [VERIFIED: py_modules/core/settings_rpc.py:86-169, 496-522]
- `get_status` returns only keys listed in `public_keys` (lines 86–169). Include `"safe_mode_active"` and `"safe_mode_snapshot"` if exposed via `get_status`, or return them from the dedicated Safe Mode RPCs.
- `get_decky_health` (lines 496–521) already demonstrates the pure-stdlib TCP probe pattern for CDP port `9229` (`socket.create_connection(("127.0.0.1", 9229), timeout=0.3)`).
- `privacy._collect_pactl_info_sync()` [VERIFIED: py_modules/core/privacy.py:331-346] already runs `["pactl", "info"]` with `_build_deck_command`, `shell=False`, `timeout=3`, and `redact_text`.

### `src/app/qam/QuickAccessMenu.tsx` [VERIFIED: src/app/qam/QuickAccessMenu.tsx:2060-2077, 2183]
- `QuickAccessMenu` already calls `const { featureStatuses } = useFeatureStatuses();` at line 2183!
- `renderQamSections` renders `<QamProfileSwitcher />`, `<QamStatusBanner />`, `<QamAuthAndAlerts />`, `<QamOfflineOutboxCard />`. A subtle quarantine banner fits directly after `<QamStatusBanner />` (passing `featureStatuses` into `RenderQamSectionsArgs`) and renders `null` when `featureStatuses.every((f) => !f.quarantined)`.

### `src/features/settings/SystemStorageCategory.tsx` [VERIFIED: src/features/settings/SystemStorageCategory.tsx:613-675]
- Hosts `StorageDashboardCard`, `DeckyHealthRow`, `OfflineTravelSection`, `renderResilienceSettingsCard`, `BackupManagerCard` (guarded by `isFeatureActive(c.effectiveFeatureStatuses, "backup")`), `WolSettingsCard`, `HaEmitterSettingsCard`, `PrivacyDiagnosticsCard`, and `renderModulesAdvancedCard`.
- Per D-03, place `SafeModeRecoveryCard` right alongside `PrivacyDiagnosticsCard` and `renderModulesAdvancedCard`.

### `main.py` & `py_modules/contracts/rpc.py` & `scripts/codegen.py`
- `main.py` decorates RPC methods with `@rpc_safe` and delegates to `settings_rpc.*` (or directly to `self._feature_registry`). [VERIFIED: main.py:1042-1051, 1618-1691]
- `scripts/codegen.py` renders `contracts/{mod}.schema.json`, `src/contracts/rpc.ts`, `src/contracts/validators.ts`, and `src/contracts/settingsMeta.ts` [VERIFIED: scripts/codegen.py:346-359]. `pnpm run codegen:check` verifies 0 drift.
- `src/core/rpcClient.ts` wraps each RPC method manually with `invokeOk(...)` / `invokeValidated(...)` (camelCase method name mapping 1:1 to snake_case `RPC_SPECS` keys) [VERIFIED: src/core/rpcClient.ts:731-788].

### `src/i18n/` [VERIFIED: src/i18n/i18n.test.ts:73-99]
- 9 locales: `en.ts`, `nl.ts`, `de.ts`, `fr.ts`, `es.ts`, `ja.ts`, `zh-CN.ts`, `ko.ts`, `pt-BR.ts`.
- `src/i18n/i18n.test.ts` asserts **100% leaf-key parity** against `en.ts` and non-empty string values for every key across all 9 locales.

### `scripts/build-cdp-bundle.mjs` & `scripts/steam-machine-test.ps1`
- `scripts/build-cdp-bundle.mjs` discovers all `^\d{2}-.*\.mjs$` files in `scripts/cdp-tests/` sorted lexicographically, strips `import`/`export`, wraps each with `suites.push(...)`, and writes `scripts/steam-cdp-verify.mjs`. [VERIFIED: scripts/build-cdp-bundle.mjs:39-81, 176]
- Existing tests go up to `24-phase44-eco.mjs`. Phase 45 adds `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs`.
- `lint-staged` in `package.json` automatically rebuilds and stages `scripts/steam-cdp-verify.mjs` whenever `scripts/cdp-tests/*.mjs` changes [VERIFIED: package.json:68-71].
- Note on `scripts/steam-machine-test.ps1`: `-VerifyOnly` is a local preflight check (does not run SSH), while default invocation snapshots `settings.json`, waits for `plugin_loader` active, opens SSH CDP tunnel `18080 -> 127.0.0.1:8080`, runs `scripts/steam-cdp-verify.mjs`, collects logs/screenshots into `artifacts/canary/<timestamp>/`, and restores `settings.json` in `finally`. [VERIFIED: scripts/steam-machine-test.ps1:49-230]

## Architecture Patterns

### System Architecture Diagram

```text
[SAFE-01: Safe Mode Recovery]
  User opens Settings -> System & Storage -> SafeModeRecoveryCard
    -> rpcClient.runSafeModeDiagnostics()
    -> py_modules/features/safe_mode.py:run_diagnostics(plugin)
       ├── Check 1: FeatureRegistry.get_statuses()  (quarantined / last_error)
       ├── Check 2: CDP TCP probe 127.0.0.1:9229    (maps failure -> "cdp_bridge")
       ├── Check 3: PipeWire `pactl info` (UID 1000) (maps failure -> "equalizer", "spectrum", "dock")
       ├── Check 4: SQLite PRAGMA quick_check + settings.json JSON parse
       └── Check 5: Tail recent deckify.log (redacted) error-pattern scan -> OPTIONAL_FEATURE_IDS
    -> Returns { ok, healthy, checks[], failing_features[], safe_mode_active, has_snapshot }
    -> Decision:
       ├── failing_features.length === 0: UI blocks bulk disable, shows healthy explanation,
       │     offers collapsible Advanced Manual Override for power users.
       └── failing_features.length > 0: User confirms list -> rpcClient.activateSafeMode(featureIds)
             -> Snapshot current feature_kill_switches into settings["safe_mode_snapshot"]
             -> Set settings["safe_mode_active"] = True, persist settings
             -> FeatureRegistry.set_enabled(fid, False) for each confirmed fid
    -> Exit / Restore: rpcClient.restoreSafeModeSnapshot()
         -> Re-apply saved booleans from safe_mode_snapshot, clear snapshot, set safe_mode_active = False

  Subtle QAM Banner (QuickAccessMenu.tsx):
    useFeatureStatuses() -> if any(f.quarantined) -> render compact warning banner linking to Settings -> Safe Mode

[SAFE-02: Per-Device Layout Export/Import]
  BackupManagerCard.tsx mode toggle: [Full Profile Backup] | [Layout & Device Profile]
    -> Export: rpcClient.createProfileBackup(source, "layout") (or dedicated helper delegating to backup.py)
       -> backup.py creates v2 JSON envelope with scope="layout", only LAYOUT_PROFILE_SETTING_KEYS,
          redacting REDACTED_SETTING_KEYS, SHA-256 checksum, 0o600 atomic write
    -> Preview: preview_profile_backup() returns scope, changed layout keys, protected local keys
    -> Apply: restore_backup() verifies SHA-256 & schema_version, creates pre-import safety backup,
       applies ONLY sanitized LAYOUT_PROFILE_SETTING_KEYS, leaves hardware/secret keys untouched
```

### Recommended RPC Contract Additions (`py_modules/contracts/rpc.py`)
1. `run_safe_mode_diagnostics()` → `GenericOkResult` (returns `healthy`, `checks`, `failing_features`, `safe_mode_active`, `has_snapshot`, `snapshot_features`)
2. `activate_safe_mode(feature_ids: list[str], allow_override: bool = False)` → `GenericOkResult` (snapshots `feature_kill_switches` once if not already active, disables only requested valid `OPTIONAL_FEATURE_IDS`; rejects empty/healthy calls unless `allow_override=True`)
3. `restore_safe_mode_snapshot()` → `GenericOkResult` (restores `feature_kill_switches` from `safe_mode_snapshot`, clears snapshot, sets `safe_mode_active=False`)
4. `get_safe_mode_status()` → `GenericOkResult` (lightweight read-only status without re-running diagnostics)
5. Optional parameter `scope: str = "full"` on `create_profile_backup` (or dedicated `export_layout_profile` / `preview_layout_profile` / `import_layout_profile` delegating to `ProfileBackupManager` — adding `scope: "str | None"` keeps existing RPC names intact and avoids duplicating backup logic, though check backward compatibility with existing callers/tests in `tests/unit/test_backup.py`).

### Suggested `LAYOUT_PROFILE_SETTING_KEYS` (D-06)
- Overlay / TV Mini-HUD: `overlay_enabled`, `overlay_position`, `overlay_autohide`, `overlay_show_progress`, `overlay_lyrics_enabled`, `overlay_lyrics_offset_ms`, `overlay_autohide_duration_s`, `romanize_lyrics_enabled`, `romanize_display_style`, `romanize_overlay_enabled`, `tv_mini_hud_mode`, `tv_mini_hud_always_visible`, `canvas_enabled`, `canvas_overlay_enabled`
- TV Split-View: `tv_auto_activate_mode`, `tv_layout_override`, `tv_visualizer_enabled`, `tv_visualizer_style`, `tv_burnin_guard_enabled`
- Theme / Language / Hints / Notifications: `accent_theme`, `ui_language`, `show_controller_hints`, `toast_enabled`, `toast_sound_enabled`, `toast_position`, `silent_banner_enabled`, `silent_banner_position`
- Chords & Nav: `gamepad_chords_enabled`, `desktop_chords_opt_in`, `gamepad_chord_bindings`, `trigger_nav_enabled`, `trigger_seek_seconds`, `trigger_page_size`
- Pinned Playlists: `pinned_playlists`
- Note on **Steam Menu position** (D-06): Currently stored client-side in `localStorage` [VERIFIED: .planning/REQUIREMENTS.md:14]. Either include an optional `ui_state: {"steam_menu_position": int | None}` field passed from frontend on export and restored on import, or document clearly in the preview UI that Steam Menu position is synced when passed by the client.

### Anti-Patterns to Avoid
- **Blind auto-disable on startup:** Never disable modules automatically when Deckify starts (D-01).
- **Disabling healthy modules without override:** Reject bulk disabling when `failing_features` is empty unless `allow_override=True` is explicitly confirmed by the user (D-02).
- **Overwriting `safe_mode_snapshot` on repeated activation:** Only capture `safe_mode_snapshot` when `safe_mode_snapshot is None` so a second Safe Mode activation doesn't overwrite the user's true pre-Safe-Mode configuration (D-04).
- **Building a separate backup file writer:** Reuse `ProfileBackupManager._write_json_0600`, `_compute_backup_sha256`, `_verify_envelope`, `_read_backup_json`, and `REDACTED_SETTING_KEYS` (D-05).
- **Using `flow-children="row"`:** Always use `flow-children="horizontal"`.
- **Faking `PASS` on live Steam Machine:** Hardware/service checks that cannot run read-only must return `skipped: true` with an explicit `skipReason` string (D-08).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Checksum / integrity verification | Custom hash check | `backup._compute_backup_sha256` + `hmac.compare_digest` | Already timing-safe & canonicalized |
| Safe file read/write | Raw `open(..., "w")` | `backup._read_backup_json` (`O_NOFOLLOW`, `S_ISREG`, 10 MB cap) + `_write_json_0600` | Prevents symlink attacks and partial writes |
| Log redaction | Raw log slicing | `py_modules.core.logging.redact_text` | Prevents leaking tokens/headers in diagnostics |
| PipeWire probe | Raw shell string | `privacy._collect_pactl_info_sync` (`_build_deck_command`, `shell=False`) | Respects UID 1000 `deck` split & `LD_LIBRARY_PATH` stripping |
| Contract sync | Manual TS types | `py_modules/contracts/rpc.py` + `pnpm run codegen` | Enforced by `pnpm run codegen:check` |

## Common Pitfalls

### Pitfall 1: `PRESERVED_LOCAL_SETTING_KEYS` blocking TV layout keys in Layout mode
**What goes wrong:** Reusing `PRESERVED_LOCAL_SETTING_KEYS` verbatim during `layout` import silently discards `tv_layout_override` and `tv_auto_activate_mode`.
**How to avoid:** Keep `PRESERVED_LOCAL_SETTING_KEYS` unchanged for `scope="full"`, and use a dedicated `LAYOUT_PROFILE_SETTING_KEYS` allow-list + `LAYOUT_PROTECTED_LOCAL_KEYS` set for `scope="layout"`.

### Pitfall 2: Forgetting `SettingsV2` or `codegen` when adding `safe_mode_active` / `safe_mode_snapshot`
**What goes wrong:** Contract tests or `pnpm run codegen:check` fail due to drift between `DEFAULT_SETTINGS`, `FeaturesSettings`, and generated artifacts.
**How to avoid:** Update both `py_modules/core/config.py` (`DEFAULT_SETTINGS`) and `py_modules/contracts/settings.py` (`FeaturesSettings`), then run `pnpm run codegen` and `pnpm run codegen:check`.

### Pitfall 3: `mypy strict` on `py_modules/core/*` and `py_modules/contracts/*`
**What goes wrong:** `pyproject.toml` enforces strict typing flags on `py_modules.contracts.*` and `py_modules.core.*` [VERIFIED: pyproject.toml:50-64].
**How to avoid:** Add complete type annotations (including generic parameters like `dict[str, bool] | None`) on every new function/field.

### Pitfall 4: Missing keys in any of the 9 locales
**What goes wrong:** `src/i18n/i18n.test.ts` fails immediately on any key parity mismatch.
**How to avoid:** Add all new `safeMode.*` and `layoutProfile.*` keys simultaneously across all 9 files in `src/i18n/locales/`.

### Pitfall 5: `steam-machine-test.ps1` `scripts/steam-cdp-verify.mjs` drift
**What goes wrong:** Editing `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs` without running `node scripts/build-cdp-bundle.mjs` leaves `scripts/steam-cdp-verify.mjs` stale.
**How to avoid:** Always run `pnpm run cdp:bundle` after adding/editing CDP test modules and include `scripts/steam-cdp-verify.mjs` in the commit.

## Code Examples

### Pure-stdlib CDP & SQLite probe pattern (matches existing codebase)
```python
# Based on py_modules/core/settings_rpc.py:504-510
def _probe_cdp(port: int = 9229, timeout: float = 0.3) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=timeout):
            return True
    except OSError:
        return False

# SQLite quick integrity check against existing StorageService
def _check_sqlite_integrity(storage: Any) -> tuple[bool, str]:
    if storage is None:
        return True, "Storage service not initialized"
    try:
        with storage._lock:
            conn = storage._require_conn()
            row = conn.execute("PRAGMA quick_check(1)").fetchone()
            ok = bool(row and str(row[0]).lower() == "ok")
            return ok, str(row[0]) if row else "empty response"
    except Exception as exc:
        return False, str(exc)
```

### Modular CDP test skeleton (`scripts/cdp-tests/25-phase45-safe-mode-layout.mjs`)
```javascript
export const name = "25-phase45-safe-mode-layout";

export async function run(ctx) {
  const initialErrorCount = Array.isArray(ctx.pageErrors) ? ctx.pageErrors.length : 0;
  // Read-only checks only:
  // - Verify QAM quarantine banner behavior (never triggers disable)
  // - Open Settings -> System & Storage
  // - Verify [data-testid="safe-mode-recovery-card"] and zero [flow-children="row"]
  // - Verify [data-testid="backup-manager-card"] and Layout mode toggle
  // - Report explicit SKIP reasons for hardware/service-dependent checks (mic, BT, Flatpak install, playlist cleaner)
}
```

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `PRAGMA quick_check(1)` is sufficient and fast enough for interactive Safe Mode diagnostics on SteamOS flash storage. | Code Examples | Low — could use `PRAGMA integrity_check` if DB is very small, but `quick_check(1)` avoids heavy I/O. |
| A2 | Scanning the last 200 lines of `deckify.log` for `ERROR`/`Traceback`/`quarantined` patterns matching `OPTIONAL_FEATURE_IDS` is an appropriate default threshold (within Agent's Discretion). | Summary / Architecture | Low — tuneable constant in `safe_mode.py`. |

## Open Questions

1. **`ROADMAP.md` missing `### Phase 45:` detail section:** Confirmed missing between lines 174 and 176. Planning should add it (Goal, Depends on Phase 44, Requirements `SAFE-01, SAFE-02, LIVE-01`, Plans list).
2. **Steam Menu position persistence:** Because `Y`-button Steam Menu position lives in `localStorage` (not `settings.json`), should the frontend pass it as an optional `ui_state` argument during layout export/import, or keep layout export purely backend `settings.json` for v1? Passing optional `ui_state?: { steam_menu_position?: number }` is clean and keeps D-06 100% satisfied.
3. **Existing `create_profile_backup` signature compatibility:** Keep `source: str = "backups"` as the first parameter and add `scope: str = "full"` as a defaulted parameter (plus `ui_state: dict[str, Any] | None = None`) so all existing callers and `test_backup.py` stay green without modification.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Python Framework | `pytest` (`asyncio_mode = "auto"`, `--cov-fail-under=95`) |
| TS Framework | `vitest` (`vitest.config.ts`: 95% lines/functions/statements on `src/core/**`, `src/contracts/**`) |
| Linters / Typecheckers | `ruff`, `mypy` (strict on `py_modules.contracts.*`, `py_modules.core.*`), `eslint src/`, `tsc --noEmit` |
| Contract Drift Gate | `pnpm run codegen:check` |
| CDP Bundle | `pnpm run cdp:bundle` (`node scripts/build-cdp-bundle.mjs`) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| SAFE-01 | Diagnostic runner checks `FeatureRegistry`, CDP 9229, PipeWire, SQLite/settings, log scan; blocks bulk disable when healthy; snapshot + 1-click restore | unit | `python3 -m pytest tests/unit/test_safe_mode.py -x` | ❌ Wave 0 |
| SAFE-01 | Safe Mode RPC contract alignment & `SettingsV2` fields | contract | `python3 -m pytest tests/contract/ -x; pnpm run codegen:check` | ✅ (extend) |
| SAFE-01 | `SafeModeRecoveryCard` + QAM quarantine banner rendering & controller navigation | unit | `pnpm exec vitest run src/features/settings/SettingsTab.test.tsx src/app/qam/QuickAccessMenu.test.tsx` | ✅ (extend) |
| SAFE-02 | `backup.py` `scope="layout"` export/preview/import, SHA-256 verification, redaction, protected local keys, full-backup backward compat | unit | `python3 -m pytest tests/unit/test_backup.py -x` | ✅ (extend) |
| SAFE-02 | `BackupManagerCard` `Layout & Device Profile` mode toggle, preview table, protected keys notice | unit | `pnpm exec vitest run src/features/settings/SettingsTab.test.tsx` | ✅ (extend) |
| SAFE-01/02 | 9-locale i18n key parity | unit | `pnpm exec vitest run src/i18n/i18n.test.ts` | ✅ |
| LIVE-01 | Modular CDP test `25-phase45-safe-mode-layout.mjs` + bundle rebuild | cdp | `node scripts/build-cdp-bundle.mjs && node --check scripts/steam-cdp-verify.mjs` | ❌ Wave 0 |
| LIVE-01 | Full CI gates (coverage 95%, ruff, mypy, vitest, build) | ci | `python3 -m ruff check py_modules main.py tests && python3 -m mypy py_modules main.py && python3 -m coverage run -m pytest tests/unit tests/contract && python3 -m coverage report -m && pnpm run typecheck && pnpm run lint && pnpm run test:coverage && pnpm run build` | ✅ |
| LIVE-01 | Live Steam Machine read-only canary & SSH health check | live | `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly` (+ live run via `scripts/steam-machine-test.ps1` / Playwright MCP `steam-cdp-verify.mjs` when reachable) | ✅ |

### Sampling Rate
- **Per task commit:** Targeted pytest/vitest for touched modules + `ruff` / `tsc --noEmit`
- **Per wave merge:** Full unit/contract suites + `codegen:check`
- **Phase gate:** Full CI pyramid green (95% Python & TS coverage, `ruff`, `mypy`, `eslint`, `build`, `cdp:bundle`) + live Steam Machine read-only verification

### Wave 0 Gaps
- [ ] `tests/unit/test_safe_mode.py` — covers `SAFE-01` diagnostic runner, healthy-block guard, override, snapshot & 1-click restore
- [ ] `scripts/cdp-tests/25-phase45-safe-mode-layout.mjs` — covers `LIVE-01` read-only CDP assertions + explicit `SKIP` reasons

## Security Domain

`security_enforcement` is enabled (`security_asvs_level: 3`, `security_block_on: "low"`).

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | No auth flow changes; tokens remain redacted in backups & diagnostics |
| V3 Session Management | no | No session token changes |
| V4 Access Control | yes | Live SSH checks run read-only under UID 1000 `deck`; `pactl` dropped via `_build_deck_command` |
| V5 Input Validation | yes | Validate `feature_ids` against `OPTIONAL_FEATURE_IDS`; validate backup `filename` via `BACKUP_FILENAME_RE` + `resolve_safe_cache_path` + `O_NOFOLLOW` + `S_ISREG` + 10 MB limit; validate `scope` in `("full", "layout")` |
| V6 Cryptography | yes | Reuse `_compute_backup_sha256` + `hmac.compare_digest` for constant-time checksum verification |

| Threat Pattern | STRIDE | Standard Mitigation |
|----------------|--------|---------------------|
| Secret leakage via Layout Export or Safe Mode diagnostic log | Information Disclosure | Strip `REDACTED_SETTING_KEYS`, run `redact_text()` on log lines, write files `0o600` |
| Path traversal / symlink follow on backup import | Tampering / Info Disclosure | Reuse `BACKUP_FILENAME_RE`, `resolve_safe_cache_path`, `os.O_NOFOLLOW`, `stat.S_ISREG` |
| Command injection in diagnostic PipeWire check | Tampering | Reuse `privacy._collect_pactl_info_sync` (fixed argv, `shell=False`) |
| Destructive live check on Steam Machine | Denial of Service / Tampering | Strictly read-only checks + `SKIP` with reason + `settings.json` snapshot/restore in `finally` |

## Sources

### Primary (HIGH confidence — read directly in session)
- `.planning/phases/45-safe-mode-recovery-layout-portability-live-verification/45-CONTEXT.md`
- `.planning/ROADMAP.md` (lines 100–190)
- `.planning/REQUIREMENTS.md` (lines 1–96)
- `.planning/config.json` (lines 1–79)
- `py_modules/core/feature_registry.py` (lines 1–244)
- `py_modules/contracts/features.py` (lines 1–57)
- `py_modules/features/backup.py` (lines 1–672)
- `py_modules/contracts/settings.py` (lines 1–120, 200–453)
- `py_modules/core/settings_rpc.py` (lines 1–1073)
- `py_modules/core/privacy.py` (lines 1–460)
- `py_modules/core/config.py` (lines 1–160)
- `py_modules/contracts/rpc.py` (lines 1–479)
- `scripts/codegen.py` (lines 1–120, 340–409)
- `src/features/settings/SystemStorageCategory.tsx` (lines 1–686)
- `src/features/settings/BackupManagerCard.tsx` (lines 1–800)
- `src/features/settings/PrivacyDiagnosticsCard.tsx` (lines 1–355)
- `src/app/qam/QuickAccessMenu.tsx` (lines 1–320, 2050–2135)
- `src/shared/hooks/useFeatureStatuses.ts` (lines 1–68)
- `src/i18n/i18n.test.ts` (lines 1–156)
- `scripts/build-cdp-bundle.mjs` (lines 1–182)
- `scripts/cdp-tests/23-phase43-voice-search.mjs` (lines 1–159)
- `scripts/cdp-tests/24-phase44-eco.mjs` (lines 1–173)
- `scripts/steam-machine-test.ps1` (lines 1–230)
- `package.json`, `vitest.config.ts`, `pyproject.toml`

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — zero external packages; all existing internal modules verified directly.
- Architecture: HIGH — every integration point, contract, and UI mount point read in full.
- Pitfalls: HIGH — caught `PRESERVED_LOCAL_SETTING_KEYS` overlap with TV layout keys and missing `ROADMAP.md` `### Phase 45:` section.

**Research date:** 2026-12-14
**Valid until:** 2027-01-13
