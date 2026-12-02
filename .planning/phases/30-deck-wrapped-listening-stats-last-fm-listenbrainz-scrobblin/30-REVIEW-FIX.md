---
phase: 30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin
fixed_at: 2026-12-02T20:28:40Z
review_path: C:/Users/djdje/Deckify/.planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-REVIEW.md
iteration: 1
findings_in_scope: 8
fixed: 8
skipped: 0
status: all_fixed
---

# Phase 30: Code Review Fix Report

**Fixed at:** 2026-12-02T20:28:40Z
**Source review:** C:/Users/djdje/Deckify/.planning/phases/30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin/30-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 8
- Fixed: 8
- Skipped: 0

**Verification Environment:**
- Ran inside isolated git worktree on branch `gsd-reviewfix/30-27988` (branched from `d92afe3`).
- Python syntax checks (`ast.parse`) and unit tests (`py -m unittest tests/test_stats.py tests/test_backup.py`, 13 tests OK) passed inside the worktree.
- TypeScript/Vitest checks were not run inside the worktree because the isolated worktree intentionally has no `node_modules`.
- During cleanup, `main` had advanced to `23231ee`, so `git merge --ff-only` did not fast-forward `main`; all 8 fix commits are preserved on branch `gsd-reviewfix/30-27988` for merge/rebase onto `main`.

## Fixed Issues

### CR-01: `stats_tracking_enabled` omitted from `get_status()` response

**Files modified:** `main.py`
**Commit:** `2bb85f6`
**Applied fix:** Added `"stats_tracking_enabled"` to `public_keys` and `"stats_tracking_enabled": bool(self._settings.get("stats_tracking_enabled", True))` to the top-level dictionary returned by `Plugin.get_status()`.

### CR-02: `restore_profile_backup()` emits `"settings_updated"` instead of `"settings_changed"`

**Files modified:** `main.py`
**Commit:** `9c1f387`
**Applied fix:** Replaced `safe_settings` + `decky.emit("settings_updated", safe_settings)` in `Plugin.restore_profile_backup()` with `public_settings = self._public_settings_payload()` and `await decky.emit("settings_changed", public_settings)` wrapped in `try/except Exception`.

### WR-01: Merge restore overwrites valid local `offline_storage_path` when backup's path is missing

**Files modified:** `py_modules/backup.py`
**Commit:** `1961324`
**Applied fix:** Moved the backup `offline_storage_path` existence check/fallback into the `mode == "replace"` branch and removed the `if warnings: next_settings["offline_storage_path"] = ...` overwrite from the `mode == "merge"` branch so local `offline_storage_path` is preserved during merge restores.

### WR-02: `restore_profile_backup()` does not preserve `scopes_version` or notify runtime managers

**Files modified:** `py_modules/backup.py`, `main.py`
**Commit:** `e18b0c1`
**Applied fix:** Added `"scopes_version"` to `PRESERVED_LOCAL_SETTING_KEYS` in `py_modules/backup.py`, and re-synced `_input_watcher`, `_bookmark_manager`, `_dock_switcher`, `_mpris_bridge`, `_power_governor`, and `_spectrum_analyzer` in `Plugin.restore_profile_backup()`.

### WR-03: `stats_tracking_enabled` not coerced to `bool` in `set_setting()`

**Files modified:** `main.py`
**Commit:** `8fb6dc9`
**Applied fix:** Added `"stats_tracking_enabled"` to the boolean coercion tuple in `Plugin.set_setting()`.

### WR-04: Stale-response race condition when switching time ranges in `StatsTab`

**Files modified:** `src/components/tabs/StatsTab.tsx`
**Commit:** `381fcbb`
**Applied fix:** Added `requestIdRef = useRef(0)` in `StatsTab`, incremented it on each `loadStats` call, and ignored responses/errors/loading-state updates when `requestId !== requestIdRef.current`.

### IN-01: `topArtists` click handler does not guard against empty `artist.id`

**Files modified:** `src/components/tabs/StatsTab.tsx`
**Commit:** `612a426`
**Applied fix:** Added `if (artist.id)` guard before calling `onOpenArtist(...)` in `StatsTab`.

### IN-02: Unused `cancelBtnRef` in backup confirmation modals

**Files modified:** `src/components/tabs/BackupManagerCard.tsx`
**Commit:** `45ee013`
**Applied fix:** Removed the unused `cancelBtnRef` from `RestoreBackupConfirmModal` and `DeleteBackupConfirmModal`, keeping the `modalRef.current?.querySelector('button, [tabindex="0"]')` focus target.

---

_Fixed: 2026-12-02T20:28:40Z_
_Fixer: the agent (gsd-code-fixer)_
_Iteration: 1_
