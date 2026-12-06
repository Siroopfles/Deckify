---
status: complete
phase: 34-security-privacy-decky-store-compliance-github-environment
source: [34-VERIFICATION.md]
started: 2026-12-06T15:12:00Z
updated: 2026-12-06T15:29:59.239Z
---

## Current Test

[testing complete]

## Tests

### 1. Live Steam Machine Factory Reset & Diagnostics Zip Export
expected: Diagnostics Zip wordt geëxporteerd naar /home/deck/Downloads/deckify-diagnostics-*.zip met 0600-rechten, exact pad + manifestlijst worden getoond en er lekken geen tokens; bevestigingsmodal van Factory Reset werkt in GamepadUI.
result: pass

### 2. Live GitHub Actions CI & Release Workflows
expected: ci.yml slaagt op een PR richting Siroopfles/Deckify (main) voor alle SAST/audit/compliance/licentie-gates; release.yml produceert bij een v*-tag CHANGELOG.md ([skip ci]), SHA256SUMS.txt, gebundelde licenties en SLSA provenance-attestatie.
result: issue
reported: "ci.yml slaagde op PR #5, maar release.yml run 47666842069 (v0.8.0-beta.1) faalde in Package & Release stap 13: Assemble release archives and checksums."
severity: major

## Summary

total: 2
passed: 1
issues: 1
pending: 0
skipped: 0
blocked: 0

## Gaps

- gap_id: G-34-2
  truth: "ci.yml slaagt op een PR richting Siroopfles/Deckify (main) voor alle SAST/audit/compliance/licentie-gates; release.yml produceert bij een v*-tag CHANGELOG.md ([skip ci]), SHA256SUMS.txt, gebundelde licenties en SLSA provenance-attestatie."
  status: failed
  reason: "ci.yml slaagde op PR #5, maar release.yml run 47666842069 (v0.8.0-beta.1) faalde in Package & Release stap 13: Assemble release archives and checksums."
  severity: major
  test: 2
  root_cause: "actions/upload-artifact@v4 stript gemeenschappelijke padprefixen bij upload, waardoor download-artifact index.js en librespot niet op artifacts/frontend/dist/index.js en artifacts/librespot/target/release/librespot plaatst."
  artifacts:
    - path: ".github/workflows/release.yml"
      issue: "Hardcoded geneste artifact-paden in 'Assemble release archives and checksums' falen met No such file or directory"
  missing:
    - "Kopieer gedownloade artifacts via exacte platte paden (artifacts/frontend/index.js, artifacts/librespot/librespot) of find-fallback in .github/workflows/release.yml"
