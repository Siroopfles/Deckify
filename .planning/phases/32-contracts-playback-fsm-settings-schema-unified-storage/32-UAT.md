---
status: testing
phase: 32-contracts-playback-fsm-settings-schema-unified-storage
source: [32-VERIFICATION.md]
started: 2026-12-03T20:24:00Z
updated: 2026-12-03T20:24:00Z
---

## Current Test

number: 1
name: Intent-beschermingsvenster & rollback in live GamepadUI
expected: |
  Geen UI-rubberbanding tijdens play/pause/seek-acties binnen het 1.8s intent-venster, stille rollback naar gezaghebbende `seq`-staat bij timeout, en Decky toast uitsluitend bij `{ ok: false }`.
awaiting: user response

## Tests

### 1. Intent-beschermingsvenster & rollback in live GamepadUI
expected: Controleer in SteamOS GamepadUI (of via `15-phase32-contracts-fsm.mjs` op de live Steam Machine) dat `web_api` polls binnen het 1.8s intent-venster de UI niet laten terugspringen (rubberbanding), dat een timeout stil terugrolt naar de gezaghebbende `seq`-staat en dat een Decky toast alleen verschijnt bij een expliciete RPC-fout (`{ ok: false }`).
result: [pending]

### 2. Visuele layout van `PlaybackStatusPill` & controller-navigatie
expected: Controleer visueel in SteamOS GamepadUI QAM en Modal dat `PlaybackStatusPill` bij lange `error`- of `reconnecting`-teksten netjes afkapt op `maxWidth: 160px` met ellipsis (`...`) zonder regelafbraak of verbreding van de QAM PanelSection, en dat D-pad/LB/RB-navigatie over Library, Lyrics en Offline tabs volledig blijft werken.
result: [pending]

## Summary

total: 2
passed: 0
issues: 0
pending: 2
skipped: 0
blocked: 0

## Gaps
