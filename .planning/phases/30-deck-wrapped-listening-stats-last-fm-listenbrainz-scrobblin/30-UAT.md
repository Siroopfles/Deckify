---
status: complete
phase: 30-deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin
source: [30-01-SUMMARY.md, 30-02-SUMMARY.md, 30-03-SUMMARY.md, 30-04-SUMMARY.md]
started: 2026-12-02T20:03:15+01:00
updated: 2026-12-02T20:23:23.765Z
---

## Current Test

[testing complete]

## Tests

### 1. Open Deck Wrapped & Time-Range Filter
expected: Sidebar shows "Deck Wrapped" under Library; selecting it opens StatsTab with horizontal Week/Month/All Time pills and Hero Summary cards.
result: pass

### 2. Separated Music vs Podcasts & Interactive Game Pairings
expected: Music (Top Tracks & Top Artists) and Podcasts (Top Shows & Episodes) appear in separate sections; Top Game + Soundtrack Pairings includes "SteamOS / No Game" for non-game listening; pressing A on a track plays it, X opens TrackActionModal, and A on an artist opens the Artist detail view; controller focus highlights interactive rows/cards clearly.
result: pass

### 3. Stats Tracking Opt-Out Toggle & Reset Stats Modal
expected: In Settings, toggling "Listening Stats Tracking" (stats_tracking_enabled) off shows a paused banner in Deck Wrapped while preserving existing stats; clicking "Reset Stats" opens a confirmation modal with initial focus on "Cancel" (B/Escape closes without resetting).
result: pass

### 4. Create & List Secret-Redacted Profile Backup
expected: In Settings -> Profile Backup & Restore, clicking "Create Backup" saves a timestamped deckify-backup-YYYYMMDD-HHMMSS.json in the plugin settings backups directory (`0o600`) and lists it with its timestamp and summary; the file does not contain Spotify OAuth tokens or spotify_client_id.
result: pass

### 5. Restore (Replace vs Merge) & Delete Backup Modals
expected: Selecting Restore on a backup opens a confirmation modal (initial focus on "Cancel") offering "Replace" and "Merge" options with full controller D-pad navigation between Cancel/Merge/Replace; selecting Delete opens a Cancel-focused confirmation modal with full D-pad navigation between Cancel and Delete Backup and removes the backup.
result: pass

## Summary

total: 5
passed: 5
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

[none]
