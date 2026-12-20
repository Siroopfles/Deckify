---
phase: 47-security-root-hardening
plan: "05"
subsystem: frontend
tags: [security, frontend, url-validation, css-injection, qr, image-pipeline]
requirements-completed: [FE-CORE-17, APP-03, APP-22, APP-25, FE-FEAT-02, SH-03, SH-04, SH-05]
key-files:
  created:
    - .planning/phases/47-security-root-hardening/47-05-SUMMARY.md
  modified:
    - src/core/pluginRuntime.tsx
    - src/app/modal/DeckifyExpandedModal.tsx
    - src/app/tv/TvSplitView.tsx
    - src/app/overlay/DeckifyOverlay.tsx
    - src/app/overlay/SilentBanner.tsx
    - src/features/playback/QueueTab.tsx
    - src/shared/components/DeckifyImage.tsx
    - src/shared/components/JamQrModal.tsx
    - src/shared/components/imagePipeline.ts
    - src/core/pluginRuntime.test.tsx
    - src/app/tv/TvSplitView.test.tsx
    - src/app/overlay/DeckifyOverlay.test.tsx
    - src/app/overlay/SilentBanner.test.tsx
    - src/features/playback/QueueTab.test.tsx
    - src/shared/components/DeckifyImage.test.ts
    - src/shared/components/JamQrModal.test.tsx
    - src/shared/components/imagePipeline.test.ts
status: complete
actuals:
  tasks: 2
  commits: 2
plan_head_before: ccc7b3fe62b7d21d7e4da6c407fe1c7626b7cc96
plan_head_after: c3be717c661bcb8d30317bec012555f1ce743882
executed_on_branch: muse/phase-47-verify-47-01
executed_at: 2026-12-17
---

# Phase 47 Plan 05: Frontend URL/image-validatie, modal/TV/overlay, QueueTab, Jam QR, imagePipeline — Summary

Alle frontend URL/MIME-sinks zijn gehard tegen prefix-bypasses
(`127.0.0.1.evil.com`), `data:text/html`/`data:image/svg+xml`, CSS-injectie
in `backgroundImage` en `querySelector`, phishing/crash-payloads in
`<QRCodeSVG>` en willekeurige `https://` canvas-origins. Eén gedeelde
validator-set in `imagePipeline.ts` (plan key_link) wordt gebruikt door
pluginRuntime, modal, TV, overlay, SilentBanner en DeckifyImage; remote
artwork blijft uitsluitend via de backend Base64-proxy lopen (CEF CSP,
geen directe externe image-URLs), inclusief Steam-cover-hosts en
`local-cover://<hex64>` voor lokale muziek (zero feature loss).

## Tasks

1. **pluginRuntime, modal CSS `url()`, TvSplitView canvasUrl, overlay covers**
   (da09e9f3, tracer): `imagePipeline.ts` krijgt de gedeelde validators —
   strikte raster data-URI regex
   `/^data:image\/(png|jpe?g|gif|webp|avif|bmp);base64,…/i`, exacte
   `127.0.0.1`/`localhost` hostname via `new URL()` (nooit prefix),
   exacte remote CDN-host-allowlist die de backend-proxy
   (`ALLOWED_IMAGE_HOSTS`, INT-16) spiegelt incl. Steam-covers,
   `local-cover://<64-hex>`, `isValidCanvasUrl` (https +
   `canvaz.scdn.co`/`*.scdn.co`, geen credentials/backslash) en
   `safeCssBackgroundImage` (gevalideerd + gequote `url("...")`, remote
   artwork alleen via gecachete Base64-proxy-data-URI).
   `pluginRuntime` (FE-CORE-17) weigert prefix-bypass/SVG/HTML zonder te
   proxyen en vangt image-promise-rejections af (`.catch`, geen unhandled
   rejections). Modal ambient glow (APP-03) interpoleert nooit meer rauwe
   `artwork` in CSS. TvSplitView (APP-22) valideert zowel de `canvasUrl`
   prop als de opgehaalde canvas-URL. DeckifyOverlay/SilentBanner
   (APP-25) droppen onveilige covers; overlay behoudt allowlisted CDN-
   artwork voor de DeckifyImage-proxy en valideert ook de canvas-URL,
   SilentBanner blijft direct-only (data/loopback, bestaande CSP-keuze).
2. **QueueTab CSS.escape, DeckifyImage, JamQrModal, imagePipeline**
   (c3be717c): `escapeCssAttrValue` gebruikt `CSS.escape` waar beschikbaar
   (backslash-fallback voor test-DOMs) voor elke
   `[data-row-key="..."]`-lookup (FE-FEAT-02).
   `fetchWithQueueAndCache` (SH-05) weigert non-https/prefix-bypass/
   non-raster lokaal zonder backend-call, geeft raster data-URIs direct
   terug en cachet alleen raster proxy-responses;
   `ImageRequestQueue.enqueue(task, signal)` annuleert gequeue-de
   requests bij abort (uit FIFO verwijderd, `AbortError`) zodat
   weggescrollde VirtualList-rijen nooit head-of-line blokkeren; gedeelde
   in-flight fetches resolven alleen `null` voor de aborterende caller.
   DeckifyImage (SH-03) rendert direct alleen exact-loopback/raster,
   proxy-t allowlisted CDN/local-cover, dropt de rest, en de getoonde
   state is gesleuteld op `src` zodat stale artwork direct verdwijnt
   terwijl de volgende cover laadt; gequeue-de fetch wordt geaborteerd
   bij src-wissel/unmount. JamQrModal (SH-04): `isValidJamJoinUrl`
   vereist https + exacte host `spotify.link`/`open.spotify.com`, geen
   credentials/backslash/control-chars, lengte ≤ 2048; ongeldige/
   oversized join-URLs renderen geen QR én geen URL-tekst (veilige
   fallback + Retry), en `<QRCodeSVG>` zit in een lokale
   `JamQrErrorBoundary`.

## Verification (2026-12-17, Muse trial branch `muse/phase-47-verify-47-01`)

Gereconstrueerde tree zonder `node_modules`/pnpm; geen package-installs
(Rule 3). Daarom konden Vitest, typecheck, lint en build **niet** draaien —
de 26 nieuwe regressie-tests in de 8 plan-testbestanden zijn geschreven
maar nog niet onder Vitest uitgevoerd; dat blijft een open gate voor de
volledige checkout (zie Known Issues). Wel uitgevoerd:

- Bun TS/TSX-parse van alle 17 gewijzigde frontend-bestanden: ok.
- Validator-logica tegen de echte broncode: 16/16 cases (taak 1:
  SVG/HTML-weigering, prefix-bypass, credentials, CDN-allowlist,
  canvas-allowlist incl. backslash, local-cover, CSS-quoting) en 15/15
  cases (taak 2: Jam-validatie, selector-escaping, pipeline-guard zonder
  backend-call, SVG proxy-response gedropt, queue-cancellation,
  abort-while-queued) — groen.
- `scripts/codegen.py --check`: 0 drift (contracten ongewijzigd).
- Python-regressie als sanity (plan raakt geen backend): 47-01 suites
  38 tests OK, 47-02 oauth 30 tests OK, images/vdf/canvas 42 tests OK
  (`python3 -m unittest`, met `PYTHONPATH=tests/unit:.` voor de laatste).
- Invariant-grep: geen `startsWith("data:")`/`startsWith("http://127…")`/
  `canvasUrl.startsWith("https://")`/rauwe `url(${artwork})`/ongeescapede
  `data-row-key`-selector meer in de plan-bestanden (alleen nog in een
  uitleg-comment); `pointerEvents: "none"` op overlay/banner en
  `flow-children` in Jam-modal ongewijzigd behouden.

## Deviations from Plan

- **[Rule 3 - Blocking/reordering] Gedeelde validators in taak 1:**
  `imagePipeline.ts` + bijbehorende tests staan in het plan onder taak 2,
  maar de plan-key_link (imagePipeline → modal/DeckifyImage) en de
  tracer-opzet vragen één gedeelde validator vanaf taak 1; duplicatie per
  bestand zou driften. Validators + tests zijn daarom in taak 1 geland,
  cancellation/guard in taak 2. Geen scope-wijziging: alle bestanden staan
  in `files_modified`.
- **[Rule 2 - Missing critical] DeckifyOverlay had geen
  `resolveSafeCoverUrl`:** artwork ging on gevalideerd naar DeckifyImage
  en canvas via `startsWith("https://")`. Helper toegevoegd (allowlisted
  CDN-artwork blijft voor de proxy, bestaande overlay-test verwacht dat)
  en canvas gevalideerd met dezelfde scdn-allowlist als TV.
- **[Rule 2 - Missing critical] Tweede canvas-sink in TvSplitView:** de
  opgehaalde `canvas_url` werd alleen op `https://`-prefix gecheckt; nu
  ook `isValidCanvasUrl`.
- **[Rule 2 - Zero feature loss] Allowlist breder dan "Spotify CDN":**
  exacte Steam-cover-hosts en `local-cover://<hex64>` blijven fetchable,
  spiegelt de backend-proxy (47-02); alleen Spotify-hosts toestaan zou
  game-covers en lokale-muziek-covers breken. Modal ambient glow gebruikt
  voor remote artwork de gecachete Base64-proxy-data-URI in plaats van de
  rauwe externe URL (CEF CSP-invariant); zonder cache wordt de glow
  weggelaten in plaats van extern te laden.
- **[Rule 1 - Test] QueueTab focus-selector-verwachting** accepteert nu
  zowel `q:1:track2` (fallback) als `q\:1\:track2` (`CSS.escape` in
  CEF/jsdom); beide matchen dezelfde rij.

## Known Issues / Open Gates

- **Vitest/typecheck/lint/build niet gedraaid** (geen pnpm/node_modules in
  deze tree, geen installs toegestaan): de 26 nieuwe tests plus de
  bestaande suites moeten in de volledige checkout groen zijn vóór merge.
  Let daarbij op: JamQrModal-test kreeg een `Component`-mock voor de
  error boundary, DeckifyImage-test mocks voor `react-icons/fa` en
  `themeBus`, en de QueueTab-selector-verwachting hierboven.
- **Hardware-UAT (Steam Deck/Machine, GamepadUI):**
  - Modal ambient glow verschijnt nog (via gecachete proxy-cover) en
    controller-focus/spatial navigation in de modal is ongewijzigd.
  - TV-mode Canvas-video speelt nog voor echte `canvaz.scdn.co`-URLs;
    overlay (compact + tv-corner) toont cover/canvas en blijft
    non-interactive (`pointerEvents: "none"`).
  - Jam QR op apparaat: echte `spotify.link` join-URL rendert en scant;
    focus-restore van de Jam-modal ongewijzigd.
  - QueueTab: verwijderen van een rij herstelt focus op de buurrij
    (CSS.escape-selector in CEF), grab/move ongewijzigd.
  - Snel scrollen door lange lijsten: covers laden zonder stale artwork
    van de vorige track en zonder queue-blokkade (cancellation).
  - Lokale-muziek-covers (`local-cover://`) en Steam game-covers laden nog.

## Self-Check: PASSED

Alle 17 plan-bestanden gewijzigd en gepusht in twee atomaire commits
(da09e9f3 taak 1, c3be717c taak 2) op `muse/phase-47-verify-47-01`;
geen PR/merge, geen main/gsd-branch aangeraakt.

## Gate closure (2026-12-17)

Frontend gates now run green in full reconstructed tree (pnpm 9.15.9, frozen lockfile): test 67/67 files 730/730, typecheck pass, lint 0 errors (127 pre-existing warnings), build pass, codegen:check 0 drift. In-scope fixes pushed in `19807566`. The earlier "Vitest not run" open gate is closed.
