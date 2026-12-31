---
phase: 52-contracts-auth-persistence-shared-oauthqrmodal
plan: 02
subsystem: auth
tags: [oauth, profiles, tokens, persistence, factory-reset, auth-01, auth-02, auth-03, auth-04, auth-05]
requires:
  - phase: 52-01
    provides: SettingsV2 scopes_version field and SSOT contract baseline
provides:
  - clear_tokens() helper removing legacy tokens.json safely without zombie tokens
  - Authoritative ProfileManager sync for scopes_version and spotify_client_id across startup, login, and profile switch
  - purpose="login" callback persistence to ProfileManager + profiles_changed emit
  - Active-profile spotify_client_id precedence and refresh-when-missing-access-token in _ensure_token
  - One-shot backfill_me_metadata() trigger for legacy-migrated default profiles
  - Focused regression tests covering AUTH-01..AUTH-05
affects: [52-04, 52-05, auth-lifecycle, multi-account]
tech-stack:
  added: []
  patterns:
    - Active profile registry (profiles.json) as authoritative source for scopes_version and spotify_client_id
    - Layer-safe DI delegation from core lifecycle_orchestrator -> plugin._backfill_active_profile_metadata -> rpc/settings_mixin -> oauth_profiles
key-files:
  created:
    - tests/unit/test_auth_persistence_p52.py
  modified:
    - py_modules/core/config.py
    - py_modules/core/privacy.py
    - py_modules/core/lifecycle_orchestrator.py
    - py_modules/integrations/spotify/oauth_server.py
    - py_modules/integrations/spotify/oauth_profiles.py
    - py_modules/rpc/settings_mixin.py
    - tests/unit/test_privacy_reset.py
key-decisions:
  - Kept core/lifecycle_orchestrator.py free of upward imports to py_modules.integrations by invoking plugin._backfill_active_profile_metadata() via SettingsRpcMixin -> oauth_server -> oauth_profiles.
  - Used git commit --only for Task 3 to avoid colliding with parallel executor 52-04's staged TypeScript files.
metrics:
  tasks: 3
  completed: 2026-12-31
status: complete
actuals:
  tasks: 3
  commits: 3
---

# Phase 52 Plan 02: Auth Persistence & Token Lifecycle Summary

**ProfileManager is now authoritative for `scopes_version` and `spotify_client_id` across startup, login, and profile switching, with `clear_tokens()` wiping zombie legacy tokens on logout, revocation, and last-profile removal, plus one-shot `backfill_me_metadata()` and missing-access-token refresh.**

## Accomplishments

1. **Task 1 (`6bc570f5`) — `clear_tokens()` & `factory_reset` fix**
   - Added `clear_tokens(tokens_file: str | None = None)` in `py_modules/core/config.py` to safely unlink `tokens.json` (handling `FileNotFoundError` and `OSError`).
   - Fixed the typo in `py_modules/core/privacy.py` (`factory_reset`) to reset both `plugin._token_expires_at = 0` and `plugin._token_retry_at = 0`.
   - Wired `clear_tokens()` into `_logout_spotify_locked`, `_ensure_token` `invalid_grant`/`invalid_client` revocation handling, and `SettingsRpcMixin.remove_profile` when removing the last profile.
   - Updated `tests/unit/test_privacy_reset.py` to assert `_token_expires_at == 0` and `_token_retry_at == 0`.

2. **Task 2 (`99994e63`) — Profile synchronization, `purpose="login"`, refresh, and backfill**
   - Synced `scopes_version` and `spotify_client_id` from the active profile registry entry into `plugin._settings` in `lifecycle_orchestrator._init_profiles_and_local_media` and `oauth_profiles.switch_active_profile`.
   - Started API polling at startup whenever `_access_token` OR `_refresh_token` is present, and scheduled a one-shot non-blocking `backfill_me_metadata()` task for legacy-migrated `default` profiles lacking `spotify_user_id`.
   - Updated `oauth_server._complete_oauth_callback` (`purpose="login"`) to persist tokens, `scopes_version`, and `spotify_client_id` into `ProfileManager` via `upsert_profile(...)` and emit `profiles_changed`.
   - Added `_resolve_active_client_id()` in `oauth_server.py` so `_ensure_token` prefers the active profile's `spotify_client_id` and refreshes when `_access_token` is missing but `_refresh_token` is valid.
   - Added `oauth_profiles.backfill_active_profile_metadata(...)` (forwarded via `oauth_server` and `SettingsRpcMixin._backfill_active_profile_metadata`) to preserve strict Python import layering.

3. **Task 3 (`8f3eb6e3`) — Focused unit tests (`AUTH-01`..`AUTH-05`)**
   - Created `tests/unit/test_auth_persistence_p52.py` with 6 deterministic tests covering all five requirements (`AUTH-01`..`AUTH-05`).

## Verification

- `python3 -m pytest tests/unit/test_auth_persistence_p52.py tests/unit/test_profiles.py tests/unit/test_multi_account_oauth.py tests/unit/test_privacy_reset.py -x`: **65 passed**
- `python3 -m pytest tests/unit/test_profiles.py tests/unit/test_multi_account_oauth.py tests/integration/test_oauth_socket_e2e.py -x`: **56 passed**
- `python3 scripts/check_file_size.py`: **passed**
- `python3 scripts/check_import_layering.py`: **passed**
- `ruff check` on all 7 modified/created Python files: **All checks passed!**

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated `tests/unit/test_privacy_reset.py` assertion for `_token_expires` typo**
- **Found during:** Task 1 verification
- **Issue:** Existing test asserted `plugin._token_expires == 0`, matching the old typo in `privacy.py`.
- **Fix:** Updated the test fixture and assertions to use `_token_expires_at` and `_token_retry_at`.
- **Files modified:** `tests/unit/test_privacy_reset.py`
- **Commit:** `6bc570f5`

**2. [Rule 3 - Layering] Routed `backfill_me_metadata()` through `SettingsRpcMixin` -> `oauth_server` -> `oauth_profiles`**
- **Found during:** Task 2 planning
- **Issue:** `scripts/check_import_layering.py` forbids `core/lifecycle_orchestrator.py` from importing `py_modules.integrations.*`.
- **Fix:** Added `oauth_profiles.backfill_active_profile_metadata`, forwarded it via `oauth_server` and `SettingsRpcMixin._backfill_active_profile_metadata`, and triggered it from `lifecycle_orchestrator._schedule_legacy_profile_backfill`.
- **Files modified:** `py_modules/core/lifecycle_orchestrator.py`, `py_modules/integrations/spotify/oauth_profiles.py`, `py_modules/integrations/spotify/oauth_server.py`, `py_modules/rpc/settings_mixin.py`
- **Commit:** `99994e63`

## Self-Check: PASSED

- All modified and created files exist and are committed.
- Commits `6bc570f5`, `99994e63`, and `8f3eb6e3` are present on the active branch.
- All targeted pytest suites, file-size check, import-layering check, and ruff checks passed.
