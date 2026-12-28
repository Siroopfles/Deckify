---
phase: 47-security-root-hardening
plan: 02-GAP
gap_closure: true
subsystem: integrations
tags: [security, oauth, client-id, lan, deck-confirmation]
requirements-completed: [INT-11]
key-files:
  created:
    - .planning/phases/47-security-root-hardening/47-02-GAP-PLAN.md
    - .planning/phases/47-security-root-hardening/47-02-GAP-SUMMARY.md
  modified:
    - py_modules/integrations/spotify/oauth_server.py
    - py_modules/rpc/settings_mixin.py
    - py_modules/core/plugin_state.py
    - py_modules/contracts/rpc.py
    - contracts/rpc.schema.json
    - src/contracts/rpc.ts
    - src/contracts/validators.ts
    - src/core/rpc/settings.ts
    - src/core/pluginRuntime.tsx
    - src/app/qam/QuickAccessMenu.tsx
    - tests/unit/test_multi_account_oauth.py
status: complete
actuals:
  tasks: 2
  commits: 2
plan_head_before: e828a21d01586208df23c586bd75b66e0ef0055e
plan_head_after: c4f3ea8e134756727394281df166cf2af368c893
executed_on_branch: muse/phase-47-verify-47-01
executed_at: 2026-12-17
---

# Phase 47 Plan 02-GAP: client_id eenmalig via mobiel, bevestigen op Deck — Summary

Eerste QR-login met lege `spotify_client_id` werkt weer zonder D-04 te
verzwakken: de mobiele LAN-pagina mag een client_id alleen *aanbieden* als
er nog geen geconfigureerd is en alleen met de single-use session-nonce uit
de QR-URL. Het aanbod leeft uitsluitend in-memory (300s expiry, gelijk aan
de OAuth idle-timeout), wordt nooit via LAN opgeslagen en een bestaande
client_id wordt nooit overschreven. Opslaan gebeurt pas na expliciete
bevestiging op de Deck via Decky RPC, vanuit een banner met gemaskeerd
preview in de QAM login-sectie. Daarna rondt dezelfde nonce de bestaande
read-only `/auth`-redirect af.

## Tasks

1. **Backend pending-state + POST /pending-client-id + Decky RPC's**
   (82aa1888, incl. GAP-PLAN): landing-formulier alleen bij lege client_id
   (wachttekst + Continue als er al een pending is, Continue-only als er een
   client_id staat); `POST /pending-client-id` met begrensde form-body
   (1024 bytes), Content-Type-check en methode-guards (405/411/413/415),
   nonce via `secrets.compare_digest`, strikt 32-hex formaat (bestaande
   settings-validatie `[A-Za-z0-9]{1,64}` is losser en ongewijzigd gebleven
   voor Decky-RPC-invoer), één aanbod per sessie, max 5 ongeldige pogingen
   waarna de nonce vervalt. `get_pending_client_id` geeft alleen een
   gemaskeerd preview (`0123…cdef`) + resterende seconden;
   `confirm_pending_client_id` hercontroleert expiry/formaat én dat
   `spotify_client_id` nog leeg is (race met settings) en is de enige
   persistentie-route (direct `_save_settings`, waarde-vrije logregel,
   `settings_changed` emit, idle-activity ververst voor de telefoon-Continue);
   `reject_pending_client_id` wist pending en invalideert de nonce, net als
   expiry. Pending wordt ook gewist bij start/stop van de OAuth-server en
   bij logout. Nonce-semantiek: één aanbod per nonce, geconsumeerd bij
   `/auth` (47-02-gedrag), geïnvalideerd bij reject/expiry/pogingen-lock.
2. **Contract + frontend RPC + QAM-banner** (c4f3ea8e):
   `PendingClientIdResult` + RPC_SPECS; `src/contracts/rpc.ts`,
   `validators.ts` en `contracts/rpc.schema.json` geregenereerd met
   `scripts/codegen.py`. `rpcClient.get/confirm/rejectPendingClientId`
   (validated) + pluginRuntime-aliassen. QAM-banner in bestaande
   QAM-card-stijl met masker en Confirm/Reject in een
   `Focusable flow-children="horizontal"` rij. De pending-check lift mee op
   de bestaande 3s QAM-refresh en alleen zolang `qrUrl` gezet is (login
   open); geen nieuwe interval, geen zware endpoints. Confirm houdt de
   QR-sessie (telefoon tikt nog Continue), reject/expiry wist de QR zodat
   een verse login kan starten.

## Verification (2026-12-17, Muse trial branch `muse/phase-47-verify-47-01`)

Gereconstrueerde tree, Python 3.12. pytest/ruff/pnpm zijn in deze tree niet
beschikbaar en package-installs zijn verboden (Rule 3), dus de
unittest-suites zijn via `python3 -m unittest` gedraaid (zelfde testcases):

- `test_multi_account_oauth` — **30 passed** (20 bestaand + 10 nieuw:
  leeg+nonce+bevestig=opgeslagen incl. /auth-Continue, bestaande client_id
  geweigerd via LAN én confirm-race, geen/foute/gebruikte nonce geweigerd,
  afgewezen=niet opgeslagen, expired=niet opgeslagen, geen lek in
  settings/logs/RPC/antw.pagina, ongeldig formaat + pogingen-lock,
  landing-staten, POST-route/methode/body-guards, confirm zonder pending)
- 47-01 regressie — **38 passed** (`test_storage_service` 12,
  `test_logging_redaction` 8, `test_settings_v2_migration` 9,
  `test_security_hardening` 9)
- 47-02 suite 2 — **42 passed** (`test_images` 17, `test_vdf_parser` 16,
  `test_cdp_canvas` 9; met `PYTHONPATH=tests/unit` voor hun importstijl)
- `py_compile` op alle gewijzigde Python — schoon; lijnlengte ≤120 op
  nieuwe code (2 pre-existing >120-regels onaangeroerd)
- `python3 scripts/codegen.py --check` — **0 drift**
- Frontend: typecheck/lint/Vitest/build konden niet draaien (geen
  `node_modules`/pnpm in de tree, geen installs toegestaan). Wel gedaan:
  Bun TS/TSX-parse van alle 5 gewijzigde frontend-bestanden (schoon),
  RPC-naamconsistentie backend↔frontend gecontroleerd, QAM-test-mock
  gecontroleerd (`callable` geeft `{ok:true}` voor onbekende RPC's, dus
  bestaande QAM-tests breken niet op de nieuwe poll).
- `gsd-tools` (GSD Core v1.25.0) gebruikt voor `init execute-phase 47` en
  `progress`; die laatste telt alleen de gereconstrueerde tree (plannen
  01/02 + gap) en is dus geen fase-voortgang. Geen letterlijke `/gsd-*`
  slash-command of hook heeft gedraaid: Muse is geen GSD-runtime, de
  executor-rol is door Muse uitgevoerd volgens de GSD-definities.

## Deviations (GSD executor rules)

- [Rule 1] `settings_mixin._send_landing_page` miste de `nonce`-parameter
  die `oauth_server._handle_oauth_connection` meegeeft — de landing-pagina
  crashte daarmee op de echte Plugin (tests gebruikten een fake met de
  juiste signatuur). Gefixt in taak 1; `plugin_state.py` kreeg tevens
  oauth/pending-defaults zodat attributen altijd bestaan.
- [Ontwerp binnen opdracht] Reject/expiry invalideren de nonce maar stoppen
  de server niet async: een stop-task zou kunnen racen met een direct
  daarna gestarte nieuwe sessie. De server idle-stopt of wordt bij de
  volgende `start_oauth` gestopt.
- [Ontwerp binnen opdracht] Bevestigingsoppervlak is de QAM login-sectie
  (waar de QR staat). Start iemand add_account/onboarding elders met lege
  client_id, dan bevestigt hij in de QAM; die flow was met lege client_id
  al onmogelijk, dus geen feature-loss.
- Geen Rule 4, geen package-installs.

## Known issues / hardware-UAT (niet getest op Deck/Machine)

- Volledige flow op hardware: QR scannen met lege client_id, mobiel
  formulier (zelfondertekend cert), banner verschijnt in QAM binnen ~3s,
  controller-focus op Confirm/Reject, bevestigen, Continue op telefoon,
  Spotify-login rondt af.
- Reject- en expiry-pad op hardware: QR verdwijnt in QAM, nieuwe QR werkt;
  telefoon ziet na reject/expiry een 403-pagina.
- Bestaande client_id: landing toont alleen Continue (geen invoerveld).
- Frontend typecheck/lint/Vitest/build alsnog draaien in een volledige
  checkout (CI of Antigravity) vóór merge; vooral QAM-render en
  rpcClient-validatie van `PendingClientIdResult`.
- Gemaskeerd preview (eerste/laatste 4) is bewust geen volledige waarde;
  wie een aangeboden client_id wil verifiëren vergelijkt begin/eind met de
  Spotify-app-pagina.

## Known Stubs

None.

## Self-Check: PASSED
