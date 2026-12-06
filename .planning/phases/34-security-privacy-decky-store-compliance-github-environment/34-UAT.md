---
status: testing
phase: 34-security-privacy-decky-store-compliance-github-environment
source: [34-VERIFICATION.md]
started: 2026-12-06T15:12:00Z
updated: 2026-12-06T16:40:00Z
---

## Current Test

number: 2
name: Live GitHub Actions Release Workflow (release.yml na fix G-34-2)
expected: |
  Push een nieuwe release-tag v* naar origin (Siroopfles/Deckify) en bevestig dat Package & Release in release.yml slaagt en CHANGELOG.md ([skip ci]), Deckify.tar.gz, Deckify-${TAG}.zip, SHA256SUMS.txt, THIRD_PARTY_LICENSES/NOTICE en de SLSA provenance-attestatie oplevert.
awaiting: user response

## Tests

### 1. Live Steam Machine Factory Reset & Diagnostics Zip Export
expected: Diagnostics Zip wordt geëxporteerd naar /home/deck/Downloads/deckify-diagnostics-*.zip met 0600-rechten, exact pad + manifestlijst worden getoond en er lekken geen tokens; bevestigingsmodal van Factory Reset werkt in GamepadUI.
result: pass

### 2. Live GitHub Actions Release Workflow (release.yml na fix G-34-2)
expected: Push een nieuwe release-tag v* naar origin (Siroopfles/Deckify) en bevestig dat Package & Release in release.yml slaagt en CHANGELOG.md ([skip ci]), Deckify.tar.gz, Deckify-${TAG}.zip, SHA256SUMS.txt, THIRD_PARTY_LICENSES/NOTICE en de SLSA provenance-attestatie oplevert.
result: [pending]

## Summary

total: 2
passed: 1
issues: 0
pending: 1
skipped: 0
blocked: 0

## Gaps
