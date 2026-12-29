---
phase: 51-ci-gate-recovery-preemptive-backend-splits
plan: 01
subsystem: backend-architecture
tags: [refactor, ci-gate, file-size, import-layering, audio-lifecycle, settings-validators, oauth-profiles]

# Dependency graph
requires: []
provides:
  - "py_modules/domains/audio/spotify_client_lifecycle.py (Official Spotify Client prefs, CDP sync, KWin/Flatpak start/stop, stale kwin cleanup)"
  - "py_modules/core/settings_rpc_validators.py (pure SettingsV2 validation tables, regexes, clamping helpers, normalizers)"
  - "py_modules/integrations/spotify/oauth_profiles.py (profile token updates, switching, add_account upsert, Steam user auto-switch)"
  - "Headroom under 800 lines in lifecycle.py (536), settings_rpc_groups.py (340), and oauth_server.py (630) for Phases 52 and 53"
affects: [phase-52-auth-persistence, phase-53-settings-validators]

# Actuals
actuals:
  tokens: 18500
  tasks: 3
  commits: 4

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Unidirectional sibling split with explicit keyword-injected mock-patch forwarding wrappers"
    - "Pure core validator module with zero upward imports (core -> contracts/core only)"

key-files:
  created:
    - py_modules/domains/audio/spotify_client_lifecycle.py
    - py_modules/core/settings_rpc_validators.py
    - py_modules/integrations/spotify/oauth_profiles.py
  modified:
    - py_modules/domains/audio/lifecycle.py
    - py_modules/core/settings_rpc_groups.py
    - py_modules/integrations/spotify/oauth_server.py

key-decisions:
  - "Deduplicated repeated React fiber SettingsAPI registry traversal JS snippet in spotify_client_lifecycle.py to keep the module under 450 lines."
  - "Extracted _parse_bounded_float and merged corner position branches in settings_rpc_validators.py to keep it under 500 lines and <= 120 chars per line."
  - "Extracted complete_add_account_profile into oauth_profiles.py to bring oauth_server.py from 798 to 630 lines (170 lines headroom)."

patterns-established:
  - "Pass module-level patched dependencies (_m, os, decky, asyncio, subprocess, glob, time, resolve_allowed_user_dir, get_active_storage, get_playback_fsm, decky.emit, _get_token_lifecycle_lock) as keyword args from forwarding wrappers to preserve unittest.mock.patch targets."

requirements-completed: [CI-01]

coverage:
  - id: D1
    description: "Unidirectional split of py_modules/domains/audio/lifecycle.py (804 -> 536 lines) into spotify_client_lifecycle.py (444 lines)"
    requirement: CI-01
    verification:
      - kind: unit
        ref: "python3 -m pytest tests/unit/test_py_r7_domains_b.py tests/unit/test_domains_library_audio_cov50.py tests/unit/test_rpc_layer_coverage.py"
        status: pass
      - kind: other
        ref: "python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py"
        status: pass
    human_judgment: false
  - id: D2
    description: "Unidirectional split of py_modules/core/settings_rpc_groups.py (760 -> 340 lines) into pure settings_rpc_validators.py (498 lines)"
    requirement: CI-01
    verification:
      - kind: unit
        ref: "python3 -m pytest tests/unit/test_settings_rpc_groups_coverage.py tests/unit/test_core_storage_settings_cov50.py tests/unit/test_py_r7_core.py tests/unit/test_py_r8_core_int.py"
        status: pass
      - kind: other
        ref: "python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py"
        status: pass
    human_judgment: false
  - id: D3
    description: "Unidirectional split of py_modules/integrations/spotify/oauth_server.py (798 -> 630 lines) into oauth_profiles.py (295 lines)"
    requirement: CI-01
    verification:
      - kind: unit
        ref: "python3 -m pytest tests/unit/test_py_r7_integrations_b.py tests/unit/test_multi_account_oauth.py"
        status: pass
      - kind: other
        ref: "python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py"
        status: pass
    human_judgment: false

duration: 6min
completed: 2026-12-29
status: complete
---

# Phase 51 Plan 01: CI Gate Recovery & Preemptive Backend Splits Summary

**Unidirectional splits of `audio/lifecycle.py` (804 → 536), `core/settings_rpc_groups.py` (760 → 340), and `integrations/spotify/oauth_server.py` (798 → 630) with zero new SCC cycles, passing file-size/layering gates, and 150/150 targeted unit tests passing untouched.**

## Performance

- **Duration:** ~6 min
- **Started:** 2026-12-29T15:53:13Z
- **Completed:** 2026-12-29T15:59:00Z
- **Tasks:** 3
- **Files modified:** 6 (3 created, 3 modified)

## Line Counts

| Source File | Before | After | New Sibling Module | Lines |
|-------------|--------|-------|--------------------|-------|
| `py_modules/domains/audio/lifecycle.py` | 804 | 536 | `py_modules/domains/audio/spotify_client_lifecycle.py` | 444 |
| `py_modules/core/settings_rpc_groups.py` | 760 | 340 | `py_modules/core/settings_rpc_validators.py` | 498 |
| `py_modules/integrations/spotify/oauth_server.py` | 798 | 630 | `py_modules/integrations/spotify/oauth_profiles.py` | 295 |

## Accomplishments
- Unblocked `scripts/check_file_size.py` by extracting Official Spotify Client lifecycle helpers out of `py_modules/domains/audio/lifecycle.py` into `spotify_client_lifecycle.py`.
- Created pure `py_modules/core/settings_rpc_validators.py` (`core` → `contracts`/`core` only, zero upward imports) with 460 lines of headroom in `settings_rpc_groups.py` for Phase 53.
- Extracted multi-account profile management and `complete_add_account_profile` into `py_modules/integrations/spotify/oauth_profiles.py`, giving `oauth_server.py` 170 lines of headroom for Phase 52.
- Kept all existing `rpc/` callers and `unittest.mock.patch` targets untouched via thin keyword-injecting forwarding wrappers.

## Task Commits

Each task was committed atomically:

1. **Task 1: Split `audio/lifecycle.py` into `spotify_client_lifecycle.py`** - `9bf68267` (refactor)
2. **Task 2: Split `core/settings_rpc_groups.py` into `settings_rpc_validators.py`** - `7cac8b1f` (refactor)
3. **Task 3: Split `integrations/spotify/oauth_server.py` into `oauth_profiles.py`** - `4ceeb373` (refactor)
4. **Style follow-up: Wrap `# nosec` comment in `spotify_client_lifecycle.py` to ≤ 120 chars** - `3901bc63` (style)

## Verification Results

- `python3 scripts/check_file_size.py`: **passed** (exit 0)
- `python3 scripts/check_import_layering.py`: **passed** (exit 0, zero new Tarjan SCC cycles, zero upward imports from `settings_rpc_validators.py`)
- Full targeted pytest suite (`test_py_r7_domains_b.py`, `test_domains_library_audio_cov50.py`, `test_rpc_layer_coverage.py`, `test_settings_rpc_groups_coverage.py`, `test_core_storage_settings_cov50.py`, `test_py_r7_core.py`, `test_py_r8_core_int.py`, `test_py_r7_integrations_b.py`, `test_multi_account_oauth.py`): **150 passed in 13.40s** (exit 0)
- Line-length check (`<= 120` chars) across all 6 touched files: **0 violations** (after `3901bc63`). Note: `ruff` CLI is not installed in this Termux environment, so E501 was checked directly via Python.

## Files Created/Modified
- `py_modules/domains/audio/spotify_client_lifecycle.py` - Created: Official Spotify Client prefs, CDP quality/crossfade sync (deduplicated SettingsAPI lookup JS), KWin/Flatpak start/stop, and stale `kwin_wayland` cleanup.
- `py_modules/domains/audio/lifecycle.py` - Modified: Replaced extracted bodies with thin forwarding wrappers and re-exported `_KWIN_BIN` / `_FLATPAK_BIN`.
- `py_modules/core/settings_rpc_validators.py` - Created: Pure SettingsV2 validation constants, regexes, clamping helpers, `_parse_bounded_float`, and normalizers (`core` → `contracts`/`core` only).
- `py_modules/core/settings_rpc_groups.py` - Modified: Re-exported moved symbols and kept forwarding wrappers passing `resolve_allowed_user_dir` and `_normalize_cache_quota`.
- `py_modules/integrations/spotify/oauth_profiles.py` - Created: `_update_active_profile_tokens`, `_get_profile_switch_lock`, `complete_add_account_profile`, `switch_active_profile`, and `handle_active_steam_user`.
- `py_modules/integrations/spotify/oauth_server.py` - Modified: Delegated profile and `add_account` helpers via forwarding wrappers preserving `get_active_storage`, `get_playback_fsm`, `decky.emit`, `_get_token_lifecycle_lock`, and `_m`/`_exec` mock patches.

## Decisions Made
- Deduplicated the React fiber SettingsAPI registry traversal JS snippet inside `spotify_client_lifecycle.py` to stay under the 450-line acceptance criterion.
- Extracted `_parse_bounded_float` and merged corner position branches inside `settings_rpc_validators.py` to stay under the 500-line acceptance criterion with zero lines over 120 chars.
- Moved the `add_account` upsert logic into `oauth_profiles.complete_add_account_profile` to bring `oauth_server.py` comfortably under 660 lines (630 lines).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Style/CI Safety] Wrapped 121-char `# nosec` comment in `spotify_client_lifecycle.py:282`**
- **Found during:** Post-task line-length audit
- **Issue:** Line 282 was 121 characters, which would trigger `ruff` E501 in CI.
- **Fix:** Shortened trailing comment word `directory` → `dir` (115 chars).
- **Files modified:** `py_modules/domains/audio/spotify_client_lifecycle.py`
- **Verification:** Python line-length check reports 0 lines > 120 chars across all 6 touched files.
- **Committed in:** `3901bc63`

---

**Total deviations:** 1 auto-fixed (style/CI safety)
**Impact on plan:** Minimal; prevents an E501 failure in CI `ruff` check.

## Issues Encountered
- `ruff` binary is not installed in the Termux shell environment; verified line lengths (`<= 120` chars) with a Python script and relied on pre-commit hooks (`gitleaks`, `bandit`, `pytest`) which all passed on every commit.

## User Setup Required
None - no external service configuration required.

## Self-Check: PASSED
- All 6 target files exist and match reported line counts.
- Commits `9bf68267`, `7cac8b1f`, `4ceeb373`, and `3901bc63` exist on `gsd/phase-51-ci-gate-recovery-preemptive-backend-splits`.
- `STATE.md` and `ROADMAP.md` were left untouched per orchestrator instructions.
- No files belonging to parallel Plan `51-02` were modified.

## Next Phase Readiness
- Backend file-size and import-layering gates are green.
- `settings_rpc_groups.py` / `settings_rpc_validators.py` and `oauth_server.py` / `oauth_profiles.py` are ready for Phases 52 and 53.

---
*Phase: 51-ci-gate-recovery-preemptive-backend-splits*
*Completed: 2026-12-29*
