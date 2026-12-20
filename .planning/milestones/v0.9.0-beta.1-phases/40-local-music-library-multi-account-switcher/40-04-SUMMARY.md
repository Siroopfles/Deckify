---
phase: 40-local-music-library-multi-account-switcher
plan: 04
subsystem: contracts-and-rpc-wiring
tags: [rpc, contracts, codegen, settings-v2, local-music, multi-account, steam-linking, storage-v3]
requires:
  - 40-01
  - 40-02
  - 40-03
provides:
  - Phase 40 RPC_SPECS entries and passthrough result dataclasses (LocalLibraryResult, ProfilesResult, SteamUsersResult)
  - SettingsV2 local_music_dirs field exposed in settings_rpc public_keys with input validation
  - Optional profiles_breakdown in get_storage_usage() for multi-profile StorageDashboardCard (D-21)
  - main.Plugin lifecycle wiring for ProfileManager, LocalMusicScanner, LocalPlayerManager, and suspend bookmarking
  - Typed src/core/rpcClient.ts wrappers matching RPC_SPECS wire names 1:1
  - Full-suite green verification across gitleaks, bandit, codegen:check, eslint, tsc, vitest (607/607), rollup build, and pytest (967 passed)
affects:
  - py_modules/contracts/rpc.py
  - py_modules/contracts/settings.py
  - py_modules/core/settings_rpc.py
  - py_modules/core/storage.py
  - main.py
  - src/core/rpcClient.ts
  - src/contracts/rpc.ts
  - src/contracts/validators.ts
  - src/contracts/settingsMeta.ts
  - contracts/rpc.schema.json
  - contracts/settings.schema.json
  - tests/contract/test_plugin_api.py
  - tests/unit/test_offline_outbox.py
  - tests/unit/test_core_coverage_38.py
  - tests/unit/test_multi_account_oauth.py
key-decisions:
  - "Added local_music_dirs: list[str] to FeaturesSettings so V1_TO_V2_MAP maps 100% of DEFAULT_SETTINGS"
  - "Preserved backward compatibility in both main.Plugin.start_oauth and src/core/rpcClient.ts startOAuth by omitting default purpose='login' when not explicitly passed"
  - "Added _table_exists() guards in StorageService v3 migration so partial v1/v2 schemas migrate cleanly without triggering DB quarantine"
  - "Patched oauth_server._m in test_multi_account_oauth.py so tests remain isolated when main is imported earlier in the full pytest session"
metrics:
  tasks: 1
  files: 15
  completed_date: "2026-12-13"
status: complete
actuals:
  tasks: 1
  commits: 1
requirements_completed:
  - LOCAL-01
  - MULTI-01
---

# Phase 40 Plan 04: RPC Contracts, Codegen & `main.Plugin` Wiring Summary

Registered all Phase 40 RPCs (`LOCAL-01`, `MULTI-01`, and `D-28` Steam user linking) in `RPC_SPECS` and `SettingsV2`, regenerated contracts via `pnpm run codegen`, wired `main.Plugin` lifecycle and `@rpc_safe` handlers, extended `src/core/rpcClient.ts` and `tests/contract/test_plugin_api.py`, and brought the entire pre-commit verification suite (607 Vitest + 967 Pytest + codegen/typecheck/lint/build/security) back to 100% green.

## Commits

- `33ec355` — `feat(40-04): register Phase 40 RPCs, SettingsV2 local_music_dirs, and wire main.Plugin`

## What Was Built

1. **SettingsV2 & `settings_rpc.py`**:
   - Added `local_music_dirs: list[str] = field(default_factory=list)` to `FeaturesSettings` in `py_modules/contracts/settings.py` (automatically mapped in `V1_TO_V2_MAP`).
   - Added `"local_music_dirs"` to `public_keys` and added list/control-char sanitization in `set_setting()`.
   - Extended `get_storage_usage()` with optional `"profiles_breakdown"` from `ProfileManager.get_profile_storage_breakdown()` only when 2+ profiles exist (D-21).
2. **RPC Contracts & Codegen**:
   - Added `@contract(passthrough=True)` dataclasses `LocalLibraryResult`, `ProfilesResult`, and `SteamUsersResult` in `py_modules/contracts/rpc.py`.
   - Registered 15 new `RPC_SPECS` entries for Local Music (`scan_local_music`, `get_local_library`, `play_local_track`, `control_local_playback`, `queue_local_track_next`, `refresh_local_track_metadata`, `add_local_music_folder`, `remove_local_music_folder`) and Multi-Account / Steam Linking (`get_profiles`, `switch_profile`, `remove_profile`, `rename_profile`, `get_steam_users`, `link_profile_to_steam_user`, `notify_active_steam_user`).
   - Extended `start_oauth` spec to `("str", "str | None")`.
   - Ran `pnpm run codegen` to regenerate `contracts/*.schema.json`, `src/contracts/rpc.ts`, `src/contracts/validators.ts`, and `src/contracts/settingsMeta.ts`.
3. **`main.Plugin` Lifecycle & `@rpc_safe` Handlers**:
   - In `_main()`: initialized `ProfileManager`, ran `load_or_migrate()`, called `storage.set_active_profile_id()`, loaded active profile tokens (with legacy fallback), initialized `LocalMusicScanner` and `LocalPlayerManager` (registered in `ctx.services["local_player"]`).
   - In `_unload()`: calls `await self._local_player.save_suspend_bookmark()` cleanly.
   - Added all 15 `@rpc_safe` async handlers with path/ID validation and `_strip_profile_secrets()` so `get_profiles()` never exposes OAuth tokens.
4. **Frontend `src/core/rpcClient.ts` & Contract Tests**:
   - Added typed wrappers for all 15 new RPCs using exact wire names from `RPC_SPECS`, and extended `startOAuth(mode, purpose?)`.
   - Extended `tests/contract/test_plugin_api.py` to verify all 15 Phase 40 RPCs, token stripping in `get_profiles()`, multi-profile `profiles_breakdown` gating, and `local_music_dirs` exposure in `get_status()`.

## Deviations from Plan

### Auto-fixed Issues

1. **[Rule 1 - Bug] Partial v1/v2 SQLite schema migration quarantine in `py_modules/core/storage.py`**:
   - Updating `tests/unit/test_offline_outbox.py` (`SCHEMA_VERSION == 2` → `3`) revealed that migrating a minimal v1 DB without `listening_stats_daily` or `session_bookmarks` raised `OperationalError` and triggered DB quarantine (losing existing `lyrics_offsets`). Added `_table_exists()` guards in the v3 migration block.
2. **[Rule 1 - Bug] Stale `session_bookmarks` column & backward-compat mock expectations**:
   - Updated `tests/unit/test_core_coverage_38.py` line 546 to insert `profile_id='default'` (matching v3 schema from `40-02`).
   - Preserved `start_oauth` call signatures when `purpose` is default (`"login"` / omitted) in both `main.py` and `src/core/rpcClient.ts` so `test_security_hardening.py` and `src/core/rpcClient.test.ts` pass cleanly.
3. **[Rule 1 - Bug] Full-suite test isolation in `tests/unit/test_multi_account_oauth.py`**:
   - Patched `oauth_server._m` alongside `oauth_server._exec` in 4 `add_account` tests so they do not resolve the unmocked `main._exec` when `main` is imported earlier in the pytest session.

## Verification

Full pre-commit hook on `33ec355` exited **0**:
- `gitleaks`: no leaks found
- `bandit`: passed
- `pnpm run codegen:check`: `Contract check passed (0 drifted files).`
- `eslint` (staged TS files): passed
- `tsc --noEmit`: passed
- `vitest run`: **57 passed (57), 607 passed (607)**
- `rollup -c`: `created dist in 12.5s`
- `py -3 -m pytest`: **967 passed, 11 skipped, 0 failed**
- `py -3 -m ruff check py_modules/contracts py_modules/core/settings_rpc.py main.py tests/contract/test_plugin_api.py tests/unit/test_offline_outbox.py`: `All checks passed!`
- `py -3 -m mypy py_modules/core py_modules/contracts`: 0 errors in modified files (4 pre-existing POSIX-only attr errors on Windows in `decky_shim.py`, `supervisor.py`, `resilience.py`).

## Self-Check: PASSED

- Commit `33ec355` verified on branch `gsd/phase-40-local-music-library-multi-account-switcher`.
- `.planning/STATE.md` and `.planning/ROADMAP.md` were NOT modified (left for orchestrator).
