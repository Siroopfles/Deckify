---
status: testing
phase: 34-security-privacy-decky-store-compliance-github-environment
source: [34-VERIFICATION.md]
started: 2026-12-06T15:12:00Z
updated: 2026-12-06T15:12:00Z
---

## Current Test
<!-- OVERWRITE each test - shows where we are -->

number: 1
name: Live Steam Machine Factory Reset & Diagnostics Zip Export
expected: |
  Diagnostics Zip wordt geëxporteerd naar /home/deck/Downloads/deckify-diagnostics-*.zip met 0600-rechten, exact pad + manifestlijst worden getoond en er lekken geen tokens; bevestigingsmodal van Factory Reset werkt in GamepadUI.
awaiting: user response

## Tests

### 1. Live Steam Machine Factory Reset & Diagnostics Zip Export
expected: Diagnostics Zip wordt geëxporteerd naar /home/deck/Downloads/deckify-diagnostics-*.zip met 0600-rechten, exact pad + manifestlijst worden getoond en er lekken geen tokens; bevestigingsmodal van Factory Reset werkt in GamepadUI.
result: [pending]

### 2. Live GitHub Actions CI & Release Workflows
expected: ci.yml slaagt op een PR richting Siroopfles/Deckify (main) voor alle SAST/audit/compliance/licentie-gates; release.yml produceert bij een v*-tag CHANGELOG.md ([skip ci]), SHA256SUMS.txt, gebundelde licenties en SLSA provenance-attestatie.
result: [pending]

## Summary

total: 2
passed: 0
issues: 0
pending: 2
skipped: 0
blocked: 0

## Gaps
