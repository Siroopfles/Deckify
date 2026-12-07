---
status: testing
phase: 37-verification-pyramid-dx-chaos-soak-fuzzing-live-canary
source: [37-VERIFICATION.md]
started: 2026-12-07T15:53:00Z
updated: 2026-12-07T15:53:00Z
---

## Current Test

number: 1
name: 24-hour Steam Machine memory/handle soak test (TEST-02)
expected: |
  Run `scripts/steam-soak-test.sh --duration 24h` on live Steam Machine hardware:
  - RSS growth < 10% after warm-up
  - Open FD delta <= +5
  - 0 uncaught TaskSupervisor crashes
  - SQLite/cache size <= configured quota
awaiting: user response

## Tests

### 1. 24-hour Steam Machine memory/handle soak test (TEST-02)
expected: Run `scripts/steam-soak-test.sh --duration 24h` on live Steam Machine hardware: RSS growth < 10% after warm-up, FD delta <= +5, 0 uncaught TaskSupervisor crashes, SQLite/cache size <= configured quota.
result: [pending]

### 2. Live Steam Machine canary run (ENG-05, COMPAT-01)
expected: Run `scripts/steam-machine-test.sh` (or `scripts/steam-machine-test.ps1`) against live SteamOS + Decky Loader + Steam CEF CDP target: exit code 0, pre-run `settings.json` snapshot restored cleanly in teardown, logs + screenshots captured in `artifacts/canary/<timestamp>/`.
result: [pending]

## Summary

total: 2
passed: 0
issues: 0
pending: 2
skipped: 0
blocked: 0

## Gaps
