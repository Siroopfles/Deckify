---
phase: 47-security-root-hardening
plan: "02-GAP"
type: execute
wave: 1
depends_on: ["47-02"]
gap_closure: true
files_modified:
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
autonomous: true
requirements:
  - INT-11
estimate:
  tokens: 60000
  tasks: 2
  confidence: medium
must_haves:
  truths:
    - "Mobiele LAN-pagina biedt een client_id alleen aan als spotify_client_id leeg is; een bestaande client_id wordt via LAN nooit overschreven (ook niet bij confirm-race)."
    - "Aanbieden vereist de geldige session-nonce uit de QR-URL; geen/foute/gebruikte nonce wordt geweigerd en per sessie is hooguit één pending-aanbod mogelijk."
    - "Opslaan gebeurt uitsluitend na expliciete bevestiging op de Deck via Decky RPC (confirm_pending_client_id); afwijzen of expiry (300s, gelijk aan OAuth idle-timeout) wist de pending-waarde."
    - "Pending-waarde leeft alleen in-memory: niet in settings/bestand en niet in logs vóór bevestiging; get_pending_client_id geeft alleen een gemaskeerd preview."
    - "Alleen strikt formaat wordt geaccepteerd: 32 hex chars (bestaande settings-validatie [A-Za-z0-9]{1,64} is losser en blijft voor Decky-RPC-invoer ongewijzigd)."
    - "Na bevestiging kan dezelfde nonce de bestaande /auth-redirect afronden (nonce wordt daar single-use geconsumeerd, zoals in 47-02); /auth blijft read-only."
  artifacts:
    - path: "py_modules/integrations/spotify/oauth_server.py"
      provides: "Pending client_id state (in-memory, expiry), POST /pending-client-id, get/confirm/reject RPC-logica, landing-formulier bij lege client_id"
    - path: "src/app/qam/QuickAccessMenu.tsx"
      provides: "Bevestigingsbanner in de QAM login-sectie met gemaskeerd preview + Confirm/Reject, lichtgewicht pending-poll alleen zolang QR-login open is"
  key_links:
    - from: "src/app/qam/QuickAccessMenu.tsx"
      to: "py_modules/rpc/settings_mixin.py"
      via: "rpcClient getPendingClientId/confirmPendingClientId/rejectPendingClientId -> Decky RPC"
    - from: "py_modules/integrations/spotify/oauth_server.py"
      to: "py_modules/core/config.py"
      via: "_save_settings pas in confirm, nooit vanuit LAN-handler"
---

<objective>
Gap-closure op 47-02 (INT-11/D-04): D-04 maakte /auth read-only en verwijderde
het client_id-invoerveld van de mobiele landing-pagina, maar er bestaat geen
frontend-invoer voor spotify_client_id, dus eerste QR-login met lege
client_id is onmogelijk. Djes koos (2026-12-17): mobiel mag een client_id
alleen aanbieden als spotify_client_id nog leeg is, alleen met geldige
single-use nonce, en opslaan pas na expliciete bevestiging op de Deck via
Decky RPC + frontend-UI. Bestaande client_id nooit overschrijven via LAN.
</objective>

<context>
@.planning/phases/47-security-root-hardening/47-CONTEXT.md
@.planning/phases/47-security-root-hardening/47-02-SUMMARY.md
@.planning/STATE.md
</context>

<design>
## Ontwerp (kleinste passende implementatie)

Backend (`oauth_server.py`, pure stdlib):
- In-memory pending-state op de plugin: `_pending_client_id` (str|None),
  `_pending_client_id_expires_at` (monotonic deadline = submit +
  OAUTH_IDLE_TIMEOUT_SECONDS=300), `_pending_client_id_attempts`.
  Defaults in `plugin_state.py`; gewist bij `start_oauth`, `_stop_oauth_server`,
  reject, expiry en na confirm.
- Landing (`GET /?nonce=`): client_id gezet -> bestaande Continue-form.
  Leeg + geen pending -> formulier `POST /pending-client-id` met hidden nonce
  + text input (autocomplete off, maxlength 32). Leeg + pending -> wachttekst
  + Continue-form naar /auth (werkt pas na Deck-bevestiging; /auth consumeert
  de nonce alleen bij succesvolle redirect, bestaand gedrag).
- `POST /pending-client-id` (form-urlencoded, body begrensd 1024 bytes,
  Content-Type gecontroleerd, methode strikt POST): valideert nonce
  (compare_digest), leeg-check, formaat `^[0-9a-fA-F]{32}$` (genormaliseerd
  naar lowercase, zoals Spotify ze uitgeeft), hooguit één pending per sessie.
  Slaat NIETS op in settings; antwoordpagina echoot de waarde niet en bevat
  de Continue-form. Foute formaat-pogingen: max 5 per sessie, daarna nonce
  geïnvalideerd (prompt-spam rem).
- RPC's (Decky, dus alleen vanaf de Deck-frontend):
  `get_pending_client_id` -> {ok, pending, masked_client_id (eerste 4 + … +
  laatste 4), expires_in_seconds}; lazy expiry-check.
  `confirm_pending_client_id` -> hercontroleert pending aanwezig/niet
  verlopen/formaat én spotify_client_id nog steeds leeg (race met settings),
  dan pas `_save_settings` + `settings_changed` emit; log zonder waarde;
  ververst `_oauth_last_activity` zodat de server niet idle-stopt vóór de
  telefoon Continue tikt.
  `reject_pending_client_id` -> wist pending en invalideert nonce (sessie
  onbruikbaar; nieuwe QR nodig; server idle-stopt of wordt bij nieuwe
  start gestopt — bewust geen async stop-task i.v.m. race met een direct
  daarna gestarte nieuwe sessie).
- Nonce-semantiek: de nonce blijft de single-use sessie-nonce uit 47-02.
  Eén pending-aanbod per nonce (tweede submit = 409), geconsumeerd bij
  /auth-redirect, geïnvalideerd bij reject/expiry/te veel foute pogingen.
  Zo blijft de flow heel: aanbieden -> bevestigen op Deck -> Continue op
  telefoon -> /auth consumeert nonce.

Frontend:
- Contract `PendingClientIdResult` (passthrough) + RPC_SPECS; TS/validators/
  schema via `scripts/codegen.py` regenereren (nooit handmatig).
- `rpcClient`: getPendingClientId (validated), confirm/reject (invokeOk).
  Aliassen in pluginRuntime zoals backendStartOAuth/backendGetAuthStatus.
- QAM login-sectie (`QamAuthAndAlerts`): banner in bestaande QAM_CARD-stijl
  met gemaskeerd preview, vervaltijd-tekst en Confirm/Reject DialogButtons
  in een `Focusable flow-children="horizontal"` rij (controller-navigatie).
- Pollen: alleen meeliften op de bestaande 3s `refreshStatus`-interval en
  alleen als `qrUrl` gezet is (login open); geen nieuwe interval, geen zware
  endpoints. Pending verdwenen zonder confirm (expiry/reject elders) ->
  qrUrl wissen zodat "Show Login QR Code" terugkomt. Confirm houdt qrUrl
  (telefoon moet nog Continue tikken), reject wist qrUrl.
- Bevestigingsoppervlak is de QAM login-sectie (waar de QR staat). Start
  iemand add_account/onboarding elders met lege client_id, dan bevestigt hij
  in de QAM; gedocumenteerde beperking, geen feature-loss (die flow was met
  lege client_id al onmogelijk).

## Plan-check (zelf, kritisch) — verwerkt
- Ambiguïteit nonce-consumptie: als submit de nonce consumeerde, kon de
  telefoon na bevestiging niet meer naar /auth. Opgelost met
  één-aanbod-per-nonce + consumptie bij /auth (zie hierboven); "gebruikte
  nonce" = tweede submit (409), submit na /auth/reject/expiry (403).
- GET met client_id in query zou lekken in browserhistorie/logs -> POST-body.
- Confirm-race: client_id kan intussen via settings gezet zijn -> confirm
  hercontroleert leeg en weigert + wist pending (nooit overschrijven).
- Prompt-fatigue/DoS: één pending, max 5 foute pogingen, reject/expiry
  invalideert de nonce; invalid callback-gedrag (INT-10) ongewijzigd.
- Lekkage: pending niet in settings/logs/get_pending (alleen masker);
  `set_setting` logt waarden, dus confirm gebruikt direct `_save_settings`
  met waarde-vrije logregel. Antwoordpagina echoot niets (XSS).
- Scope: geen wijziging aan bestaande losse settings-validatie, geen nieuwe
  polling-interval, geen i18n-uitbreiding (QAM-authstrings zijn hardcoded EN),
  geen AccountsCard/onboarding-UI.
- Bestaande bug gevonden (Rule 1): `settings_mixin._send_landing_page`
  mist de nonce-parameter die `oauth_server._handle_oauth_connection`
  meegeeft -> landing-pagina crasht op de echte Plugin. Fix in taak 1.
</design>

<threat_model>
| ID | Threat | Mitigatie |
|----|--------|-----------|
| T-47-G1 | LAN-aanvaller overschrijft bestaande client_id (hijack) | Leeg-check bij submit én confirm; bestaande waarde = 409/weigering |
| T-47-G2 | LAN-aanvaller zonder QR biedt client_id aan | Geldige session-nonce verplicht (compare_digest), één aanbod per nonce |
| T-47-G3 | Aanvaller met onderschepte QR verleidt tot bevestigen | Deck-bevestiging met gemaskeerd preview; reject invalideert nonce; expiry 300s |
| T-47-G4 | Pending lekt via settings/logs/RPC | Alleen in-memory; masker in get_pending; waarde-vrije logs; POST i.p.v. GET |
| T-47-G5 | Prompt-spam / sessie-DoS | Eén pending, 5 pogingen max, reject/expiry invalideert nonce |
| T-47-G6 | Malformed/oversized POST-body | Content-Type-check, 1024-byte cap, bestaande header-cap + read-deadline |
| T-47-G7 | XSS via geëchoode client_id op landing/antw.pagina | Strikte hex-validatie, geen echo, html.escape op nonce/redirect_uri |
</threat_model>

<tasks>

<task type="auto">
  <name>Task 1: Backend pending-state + POST /pending-client-id + Decky RPC get/confirm/reject</name>
  <files>
    py_modules/integrations/spotify/oauth_server.py,
    py_modules/rpc/settings_mixin.py,
    py_modules/core/plugin_state.py,
    tests/unit/test_multi_account_oauth.py
  </files>
  <behavior>
    - Leeg + geldige nonce + 32-hex -> pending in-memory, settings ongemoeid;
      confirm slaat op; bestaande client_id -> submit 409 en confirm weigert.
    - Geen/foute/gebruikte nonce, ongeldig formaat, tweede submit -> geweigerd.
    - Reject en expiry wissen pending; daarna niets opgeslagen.
    - Pending niet zichtbaar in settings/logs; get_pending alleen masker.
  </behavior>
  <verify>
    <automated>python3 -m unittest tests.unit.test_multi_account_oauth -v</automated>
  </verify>
  <done>Alle nieuwe pending-tests + bestaande 20 oauth-tests groen; landing-wrapper bug gefixt.</done>
</task>

<task type="auto">
  <name>Task 2: Contract + frontend RPC + QAM bevestigingsbanner</name>
  <files>
    py_modules/contracts/rpc.py,
    contracts/rpc.schema.json,
    src/contracts/rpc.ts,
    src/contracts/validators.ts,
    src/core/rpc/settings.ts,
    src/core/pluginRuntime.tsx,
    src/app/qam/QuickAccessMenu.tsx
  </files>
  <behavior>
    - Codegen regenereert TS/validators/schema zonder drift.
    - QAM pollt get_pending alleen mee in bestaande 3s refresh zolang qrUrl
      gezet is; banner toont masker + Confirm/Reject (horizontal focusable).
    - Confirm houdt QR, reject/expiry wist QR.
  </behavior>
  <verify>
    <automated>python3 scripts/codegen.py --check</automated>
  </verify>
  <done>Codegen-check groen; RPC-namen consistent backend/frontend; geen nieuwe polling-interval.</done>
</task>

</tasks>

<verification>
Overall: nieuwe tests + test_multi_account_oauth (47-02) + 47-01 regressie
(test_storage_service, test_logging_redaction, test_settings_v2_migration,
test_security_hardening) via unittest (pytest/ruff/pnpm niet beschikbaar in
deze tree; geen package-installs per Rule 3) + py_compile op gewijzigde
Python + codegen --check. Frontend typecheck/lint/test/build alleen als
tooling aanwezig is, anders eerlijk noteren.
</verification>
