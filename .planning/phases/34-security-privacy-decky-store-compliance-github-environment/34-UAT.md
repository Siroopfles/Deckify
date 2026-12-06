---
status: complete
phase: 34-security-privacy-decky-store-compliance-github-environment
source: [34-VERIFICATION.md]
started: 2026-12-06T15:12:00Z
updated: 2026-12-06T16:56:25Z
---

## Current Test

[testing complete]

## Tests

### 1. Live Steam Machine Factory Reset & Diagnostics Zip Export
expected: Diagnostics Zip wordt geëxporteerd naar /home/deck/Downloads/deckify-diagnostics-*.zip met 0600-rechten, exact pad + manifestlijst worden getoond en er lekken geen tokens; bevestigingsmodal van Factory Reset werkt in GamepadUI.
result: pass

### 2. Live GitHub Actions Release Workflow (release.yml na fix G-34-2)
expected: Push een nieuwe release-tag v* naar origin (Siroopfles/Deckify) en bevestig dat Package & Release in release.yml slaagt en CHANGELOG.md ([skip ci]), Deckify.tar.gz, Deckify-${TAG}.zip, SHA256SUMS.txt, THIRD_PARTY_LICENSES/NOTICE en de SLSA provenance-attestatie oplevert.
result: pass
notes: "Geverifieerd met tag v0.8.0-beta.2 (Release run 47669525682 op Siroopfles/Deckify): Build librespot (3m19s), Build frontend (28s) en Package & Release (38s) allemaal groen; Deckify-v0.8.0-beta.2.zip, Deckify.tar.gz, SHA256SUMS.txt en SLSA provenance opgeleverd."

## Summary

total: 2
passed: 2
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps
