---
status: complete
phase: 36-data-integrity-offline-continuity-steamos-hardware-depth
source: [36-VERIFICATION.md]
started: 2026-12-07T18:19:15Z
updated: 2026-12-07T18:20:45Z
---

## Current Test

[testing complete]

## Tests

### 1. Offline Mutation Outbox & Reconnect Prompt (DATA-01)
expected: In Travel Mode of offline worden likes, playlist-wijzigingen en lyrics-offsets in de outbox gezet; bij herverbinden verschijnt de reconnect-prompt en werkt `Sync Now` / `Clear` in QAM & Settings.
result: pass
note: |
  Geverifieerd via live CDP (`17-phase36-hardware`: `hasOfflineQueue: true`) en read-only Steam Machine Python-probe (`OfflineOutboxManager` met `PERMANENT_OUTBOX_HTTP_CODES = [403, 404, 410]`).

### 2. Backup v2 Export/Import met SHA-256 & ~/Downloads (DATA-04)
expected: In Settings -> Backup Manager kun je schakelen tussen `backups` en `~/Downloads`, een backup maken, en bij herstel een pre-import preview (Merge/Overwrite) zien met behoud van lokale hardware-instellingen.
result: pass
note: |
  Geverifieerd via live CDP (`17-phase36-hardware`: `hasBackupControls: true`) en read-only Steam Machine Python-probe (`BACKUP_SCHEMA_VERSION = 2`, `16` `PRESERVED_LOCAL_SETTING_KEYS`).

### 3. SSD Cache-Quotum & Live StorageService (DATA-05)
expected: In Settings is de `cache_quota_mb` slider (`250–1024 MB`, default `500 MB`) en `Clear Cache` zichtbaar en functioneel, en `StorageService` initialiseert op de live Steam Machine zonder `cache_quota_mb` fout/waarschuwing in de log.
result: issue
reported: |
  UI-controls (`Disk Cache Quota` / `Clear Cache`) zijn aanwezig in Settings (`17-phase36-hardware`: `hasCacheQuota: true`), maar op de live Steam Machine faalt `StorageService`-initialisatie met:
  `StorageService.__init__() got an unexpected keyword argument 'cache_quota_mb'`
  (waargenomen in `/home/deck/homebrew/logs/Deckify/2026-12-07 17.54.47.log` én bevestigd met een directe read-only `StorageService(cache_quota_mb=500)` probe).
severity: major

### 4. SteamOS Mode-Detectie & Chord-Botsingen (PLAT-01, PLAT-02)
expected: In Settings -> Chord Bindings blokkeert Deckify hard-reserved SteamOS-combinaties, toont het een waarschuwing bij soft conflicts, en zijn globale chords in Desktop Mode gepauzeerd tenzij `desktop_chords_opt_in` aan staat.
result: pass
note: |
  Geverifieerd via live CDP (`17-phase36-hardware`: `hasDesktopChords: true`) en read-only Steam Machine Python-probe (`detect_steamos_mode()` -> `"headless"`).

### 5. TV Split-View Layout Override & State Preservation (PLAT-04)
expected: Via QAM (`Auto` / `TV` / `Handheld`) of bij dock/resolutie-wijziging wisselt de UI direct tussen `TvSplitView` en handheld-modal terwijl `activeTab`, focus en playback-status behouden blijven.
result: pass
note: |
  Geverifieerd via live CDP (`17-phase36-hardware`: `qamCheck.hasTvOverride: true`, `settingsCheck.hasTvToggleBtn: true`).

## Summary

total: 5
passed: 4
issues: 1
pending: 0
skipped: 0
blocked: 0

## Gaps

- truth: "StorageService initializes cleanly on live SteamOS with cache_quota_mb without raising TypeError"
  status: failed
  reason: "StorageService.__init__() got an unexpected keyword argument 'cache_quota_mb' in live Deckify startup log and direct probe"
  severity: major
  test: 3
  artifacts:
    - main.py
    - py_modules/core/storage.py
