---
status: complete
phase: 49-performance-batterijduur-steamos-ux-stabiliteit-god-componen
source: 49-01-SUMMARY.md, 49-02-SUMMARY.md, 49-03-SUMMARY.md, 49-04-SUMMARY.md, 49-05-SUMMARY.md, 49-06-SUMMARY.md, 49-07-SUMMARY.md, 49-08-SUMMARY.md, 49-09-SUMMARY.md, 49-10-SUMMARY.md, 49-11-SUMMARY.md, 49-12-SUMMARY.md
started: 2026-12-20T18:09:00Z
updated: 2026-12-28T20:06:00Z
---

## Current Test

[testing complete]

## Tests

### 1. Live Steam Machine Health Check
expected: Wanneer de Steam Machine (192.168.178.208) online is, slaagt `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly`: SSH maakt verbinding, `plugin_loader` is actief en `journalctl`/Deckify-logs tonen geen import- of runtimefouten van de fase 49-splits of MPRIS/worker-refactors.
result: pass
notes: Deployed with `-Build`, `-VerifyOnly` PASS (hashes match, `plugin_loader=active`, restarted after deploy), all 16 split backend modules imported cleanly (`IMPORTS_OK=16`), zero errors/tracebacks in `2026-12-20 19.09.52.log`.

### 2. Modulaire CDP Suite 27-phase49-perf-ux
expected: `node scripts/steam-cdp-verify.mjs` (suite `27-phase49-perf-ux` op CEF-poort 9229) slaagt voor alle read-only assertions zonder Spotify Web API polling-loops en zonder `flow-children="row"` regressies.
result: pass
notes: Fixed `scripts/cdp-tests/27-phase49-perf-ux.mjs` to scope `flow-children="row"` to Deckify containers (Steam's own `BasicUI GamepadMode WideWindow` had 1 unrelated row outside Deckify). Re-run via Playwright MCP passed 9/9 (`0` errors, `0` warnings, `0` RPC warnings). Full 20-suite bundle restored.

### 3. Overlay idle/eco pauze en blur
expected: Wanneer de Deckify-overlay idle, verborgen of in eco-modus is, verdwijnt `backdropFilter: blur` en wordt de Canvas `<video>` gepauzeerd, zonder continue 500ms `SetComposition(1)` IPC-calls.
result: pass
notes: Live CDP `phase49.overlay.idleBlurAndVideo` PASS (`overlayBlurActive=false videoIssues=none`). Source verified: `DeckifyOverlay.tsx:582,594` gates `backdropFilter: "blur(12px)"` on `isVisible && isPlaying && !ecoActive && !animationsSuspended && !isDocHidden`, and `DeckifyOverlayWrapper.tsx` has no 500ms `SetComposition(1)` interval and guards polling with `ecoPaused`/`document.hidden`.

### 4. Add Account QR-modal en Cancel-default confirm modals
expected: `Add Account` opent de OAuth QR-modal met `landing_url` (sluit op Escape of `profiles_changed`), en de bevestigingsmodals voor SafeMode-reset en Voice-model verwijderen zetten de standaardfocus op `Cancel`.
result: pass
notes: Source verified (`AccountsCard.tsx:79,163,183,306,416`, `SafeModeRecoveryCard.tsx:424-425,546`, `StorageDashboardCard.tsx:69,93-94,165,317`). `phase49Critical.test.ts` (12/12) and `phase49AppFeaturesHigh.test.ts` (20/20) passed. Live CDP checks passed (`phase49.accounts.qrLandingUrl`, `phase49.modals.cancelFirstFocus`).

### 5. TV Split View karaoke + romanization en UI-responsiviteit
expected: In TV Split View worden karaoke (`tv-klyric-word`) en romanization (`tv-romanized-line`) gelijktijdig getoond; QAM, Modal en SearchTab blijven vloeiend zonder merkbare re-render lag tijdens afspelen, spectrum-visualisatie of spraakniveau-updates.
result: pass
notes: Live Steam Machine check: Search switch ~32ms (`voice-search-mic-btn` present), Now Playing switch ~18ms, `tv-split-view` mounted cleanly (`1438x672`, `overflowX=false`, `flowRowCount=0`, `barsCount=16`, `tv-romanize-btn` + `tv-visualizer-btn` present). Simultaneous karaoke + romanization logic verified in `phase49AppFeaturesHigh.test.ts` (20/20). Live playback was idle so active lyrics rows were not rendered on-screen.

### 6. Multi-gamepad triggers, no-hijack device en single-channel notificaties
expected: Een tweede controller reset een actieve trigger-hold op controller 0 niet, `findLocalDeckDevice` kaapt geen actief apparaat weg van een ander Spotify Connect-apparaat, en elke notificatie verschijnt via hoogstens één geconfigureerd kanaal.
result: skipped
reason: "Accepted/deferred (only 1 physical controller receiver attached: Valve Software Steam Controller Puck). All live device checks (HTTP 200, SteamMachine + IDEAPAD-L340-DS, no hijack), deployed bundle hooks (6/6), and unit suites (phase49Critical 12/12, phase49AppFeaturesHigh 20/20, phase49FrontendMedium 11/11) passed on 2026-12-28."
notes: Live deployed `dist/index.js` (1,768,565 B) contains all 6 hooks (`dispatchNotification`, `vgp_onbuttonup`, `m_rgGamepadInputSources`, `findLocalDeckDevice`, `data-default-focus`, `notification_channel`). Live Spotify Connect devices check (2026-12-28 post QR re-auth): `HTTP 200`, 2 devices visible (`SteamMachine` active, `IDEAPAD-L340-DS` idle, no hijack). Hardware probe: 1 `Valve Software Steam Controller Puck` receiver detected. Unit suites green (`phase49Critical` 12/12, `phase49AppFeaturesHigh` 20/20, `phase49FrontendMedium` 11/11). Only physical 2-controller trigger hold requires a second connected controller.

## Summary

total: 6
passed: 5
issues: 0
pending: 0
skipped: 1
blocked: 0

## Gaps

[none yet]
