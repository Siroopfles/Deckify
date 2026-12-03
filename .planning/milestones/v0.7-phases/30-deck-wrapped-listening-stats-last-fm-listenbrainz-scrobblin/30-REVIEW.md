---
phase: 30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin
reviewed: 2026-12-02T19:25:00Z
depth: standard
files_reviewed: 28
files_reviewed_list:
  - py_modules/stats.py
  - py_modules/backup.py
  - tests/test_stats.py
  - tests/test_backup.py
  - py_modules/common.py
  - main.py
  - src/components/tabs/StatsTab.tsx
  - src/components/tabs/StatsTab.test.tsx
  - src/types.ts
  - src/components/common/Sidebar.tsx
  - src/components/common/Sidebar.test.tsx
  - src/components/DeckifyExpandedModal.tsx
  - src/components/tabs/BackupManagerCard.tsx
  - scripts/cdp-tests/11-stats-and-backup.mjs
  - src/components/tabs/SettingsTab.tsx
  - src/components/tabs/SettingsTab.test.tsx
  - scripts/cdp-tests/02-tabs-and-dpad.mjs
  - scripts/steam-cdp-verify.mjs
  - scripts/cdp-tests/_bootstrap.mjs
  - scripts/cdp-tests/01-qam.mjs
  - scripts/cdp-tests/03-search-and-options.mjs
  - scripts/cdp-tests/04-settings-and-tv-card.mjs
  - scripts/cdp-tests/05-tv-split-view.mjs
  - scripts/cdp-tests/06-playlists-drilldown.mjs
  - scripts/cdp-tests/07-options-and-queue.mjs
  - scripts/cdp-tests/08-eq-and-overlay.mjs
  - scripts/cdp-tests/09-discovery-and-library.mjs
  - scripts/cdp-tests/10-controller-focus-audit.mjs
findings:
  critical: 2
  warning: 4
  info: 2
  total: 8
  necessity: 0
status: issues_found
---

# Phase 30: Code Review Report

**Reviewed:** 2026-12-02T19:25:00Z
**Depth:** standard
**Files Reviewed:** 28
**Status:** issues_found

## Summary

Reviewed the Phase 30 Deck Wrapped listening analytics (`py_modules/stats.py`, `src/components/tabs/StatsTab.tsx`), Profile Backup & Restore (`py_modules/backup.py`, `src/components/tabs/BackupManagerCard.tsx`), their wiring in `main.py`, `py_modules/common.py`, `src/components/DeckifyExpandedModal.tsx`, `src/components/tabs/SettingsTab.tsx`, `src/components/common/Sidebar.tsx`, `src/types.ts`, unit tests, and Steam Machine CDP verification scripts.

Core monotonic accumulation, seek immunity, play-count threshold gating, secret redaction on backup export, and path-traversal guards in `backup.py` are well-structured. However, two **Critical** integration bugs were found in `main.py` (`stats_tracking_enabled` omitted from `get_status()`, and `restore_profile_backup()` emitting `"settings_updated"` instead of `"settings_changed"`), along with four **Warning** issues in backup merge/restore, setting coercion, and `StatsTab` request ordering.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: `stats_tracking_enabled` omitted from `get_status()` response

**File:** `main.py:775-808, 833-930`
**Issue:** `stats_tracking_enabled` is missing from both `public_keys` (lines 775-808) and the top-level return dictionary (lines 833-930) in `Plugin.get_status()`. Meanwhile, `DeckifyExpandedModal.tsx:2545` passes `statsTrackingEnabled={status?.stats_tracking_enabled !== false}` to `StatsTab`, and `SettingsTab.tsx:2589` reads `localSettings.stats_tracking_enabled ?? status?.settings?.stats_tracking_enabled ?? true`. Because `get_status()` never returns `stats_tracking_enabled`, pausing tracking in Settings (`set_setting("stats_tracking_enabled", false)`) is lost on the next `get_status()` refresh or modal reopen: the Settings toggle reverts to `true` on remount and `StatsTab` never renders the paused-tracking banner.
**Fix:**
```python
# In main.py:get_status()
        public_keys = (
            ...,
            "tv_auto_activate_mode", "tv_visualizer_enabled",
            "tv_visualizer_style", "tv_burnin_guard_enabled",
            "stats_tracking_enabled",
        )
        ...
        return {
            ...,
            "stats_tracking_enabled": bool(self._settings.get("stats_tracking_enabled", True)),
        }
```

### CR-02: `restore_profile_backup()` emits `"settings_updated"` instead of `"settings_changed"`

**File:** `main.py:1734-1737`
**Issue:** `restore_profile_backup()` emits `await decky.emit("settings_updated", safe_settings)` at line 1737. Every frontend listener (`src/index.tsx:1994, 2151` and `src/components/tabs/SettingsTab.tsx:955`) subscribes to `"settings_changed"` (which `set_setting()` emits at `main.py:1224`). As a result, live listeners in `SettingsTab`, QAM, Overlay, and the gamepad chord handler never receive restored settings events. In addition, `safe_settings` only strips `_INTERNAL_SETTING_KEYS` and does not redact `spotify_client_id` or `spotify_folder_tree` (unlike `self._public_settings_payload()` or `REDACTED_SETTING_KEYS`).
**Fix:**
```python
# In main.py:restore_profile_backup()
        public_settings = self._public_settings_payload()
        await decky.emit("settings_changed", public_settings)
```

## Warnings

### WR-01: Merge restore overwrites valid local `offline_storage_path` when backup's path is missing

**File:** `py_modules/backup.py:335-342, 377-378`
**Issue:** In `ProfileBackupManager.restore_backup()`, if `raw_settings.get("offline_storage_path")` from the backup does not exist on the current device, `warnings` is populated (lines 335-342). In `mode == "merge"`, `next_settings` starts from `copy.deepcopy(cur)` and otherwise keeps `cur["offline_storage_path"]`, but lines 377-378 unconditionally execute `if warnings: next_settings["offline_storage_path"] = sanitized_imported["offline_storage_path"]`, overwriting the user's valid local `offline_storage_path` with `SPOTIFY_CLIENT_CACHE_DIR`.
**Fix:** Only fall back `next_settings["offline_storage_path"]` in `merge` mode if `cur.get("offline_storage_path")` itself is missing or non-existent on disk, or skip adopting/checking the backup's `offline_storage_path` in `merge` mode.

### WR-02: `restore_profile_backup()` does not preserve `scopes_version` or notify runtime managers

**File:** `py_modules/backup.py:36-42`, `main.py:1725-1737`
**Issue:** `PRESERVED_LOCAL_SETTING_KEYS` preserves local OAuth tokens (`access_token`, `refresh_token`, `token_expires_at`, `spotify_client_id`) but omits `scopes_version`. Restoring a backup from an older version or another device with a lower/missing `scopes_version` causes `get_auth_status()` (`main.py:2089-2090`) to falsely report `needs_reauth: True` for valid local tokens. Furthermore, `main.py:restore_profile_backup()` only re-applies EQ (`eq_mgr.apply_preset`) and does not update `_input_watcher.set_enabled(...)`, `_bookmark_manager.set_auto_travel_mode_enabled(...)`, `_dock_switcher`, `_mpris_bridge`, `_power_governor`, or `_spectrum_analyzer`.
**Fix:** Add `"scopes_version"` to `PRESERVED_LOCAL_SETTING_KEYS` in `py_modules/backup.py`, and re-sync active runtime managers in `main.py:restore_profile_backup()`.

### WR-03: `stats_tracking_enabled` not coerced to `bool` in `set_setting()`

**File:** `main.py:999`
**Issue:** `"stats_tracking_enabled"` is missing from the boolean coercion tuple in `Plugin.set_setting()`. If a caller passes a non-boolean value (e.g., `"false"` or `0`), it is stored uncoerced; `bool("false")` in `_poll_playback` (`main.py:2851`) then evaluates to `True`.
**Fix:** Add `"stats_tracking_enabled"` to the boolean `elif key in (...)` tuple at `main.py:999`.

### WR-04: Stale-response race condition when switching time ranges in `StatsTab`

**File:** `src/components/tabs/StatsTab.tsx:256-274`
**Issue:** `loadStats(range)` has no request-ID or cancellation guard. Rapidly cycling `Week` -> `Month` -> `All Time` with the controller can allow an earlier slower RPC response to resolve after a newer one and overwrite `stats` with data for the wrong time range.
**Fix:** Maintain a `requestIdRef = useRef(0)` counter in `StatsTab`, increment it at the start of `loadStats`, and ignore responses where `id !== requestIdRef.current`.

## Info

### IN-01: `topArtists` click handler does not guard against empty `artist.id`

**File:** `src/components/tabs/StatsTab.tsx:563-569`
**Issue:** `py_modules/stats.py:316` falls back to `artist` name as the map key when `artist_id` is empty (`""`). Unlike `topShows` (`if (show.id)` at line 620), `topArtists` calls `onOpenArtist({ id: artist.id, ... })` even when `artist.id` is `""`, triggering failing artist RPCs.
**Fix:** Guard `if (artist.id)` before calling `onOpenArtist`.

### IN-02: Unused `cancelBtnRef` in backup confirmation modals

**File:** `src/components/tabs/BackupManagerCard.tsx:76, 88, 197, 209`
**Issue:** `cancelBtnRef` is created in both `RestoreBackupConfirmModal` and `DeleteBackupConfirmModal` and checked in `useEffect`, but is never attached to any button element, so focus always falls back to `modalRef.current?.querySelector(...)`.
**Fix:** Remove `cancelBtnRef` or attach it to the Cancel button.

---

_Reviewed: 2026-12-02T19:25:00Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: standard_
