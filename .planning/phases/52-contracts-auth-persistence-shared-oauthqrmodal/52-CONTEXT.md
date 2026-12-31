# Phase 52: Contracts, Auth Persistence & Shared OAuthQrModal - Context

**Gathered:** 2026-12-31
**Status:** Ready for planning

<domain>
## Phase Boundary

SSOT RPC-contracten regenereren (`has_acp5x`, `effective_latency_offset_ms` op `StatusResponseSchema`, plus bevestigen van `klyric`/`tlyric` veldnomenclatuur in `lyrics_client.py` voor Phase 55), auth-split-brain bij deploys, herstarts en profielwissels volledig wegnemen (`AUTH-01`..`AUTH-08`), `AUDIO-07` (`has_acp5x` auto-hide van `Deck Speakers` incl. `GameEqModal` + live BT-latency), en één gedeelde `OAuthQrModal` invoeren voor QAM, `OnboardingWizardModal` en `AccountsCard`.

</domain>

<decisions>
## Implementation Decisions

### `scopes_version`, profiel-precedentie & token-lifecycle (`AUTH-01`..`AUTH-05`)
- **D-01:** Het actieve profiel in `ProfileManager` is de bron van waarheid voor `scopes_version`; `SettingsV2` (`py_modules/contracts/settings.py`) spiegelt/fungeert als fallback en wordt gesynchroniseerd bij startup, login en profielwissel. — **Reversibility:** costly — wijzigt de startup- en profielsync-volgorde tussen `SettingsV2`, `oauth_server.py` en `profiles.py`.
- **D-02:** Voeg `scopes_version: int = 0` toe aan `SettingsV2` en voer `backfill_me_metadata()` uit voor legacy-gemigreerde `default`-profielen zodat bestaande ingelogde gebruikers zonder relogin gemigreerd worden en geen duplicaatprofielen ontstaan.
- **D-03:** `spotify_client_id` wordt per profiel opgeslagen en hersteld bij startup en profielwissel; de globale setting dient alleen als fallback voor nieuwe of legacy profielen, en `_ensure_token` geeft voorrang aan het actieve profiel.
- **D-04:** Re-authenticatie met `purpose="login"` werkt altijd `profiles/<active>/tokens.json` bij en emitteert `profiles_changed`, zodat oude profiel-tokens een nieuwe login nooit overschrijven na een herstart.
- **D-05:** Bij logout, `invalid_grant`/`invalid_client` token-wipes en het verwijderen van het laatste profiel wist `clear_tokens()` altijd zowel legacy `tokens.json` als de actieve profiel-tokens (geen zombie-tokens). `factory_reset` reset ook `_token_expires_at` en `_token_retry_at`. Een ontbrekend `_access_token` met geldig `_refresh_token` triggert refresh en start polling.

### Gedeelde `OAuthQrModal` UX & error flow (`AUTH-06`)
- **D-06:** Introduceer één gedeelde `src/shared/components/OAuthQrModal.tsx` gebruikt door QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal` (`onStartLogin`) en `AccountsCard`. Verplaats `isSafeQrLandingUrl` naar een gedeelde helper en behoud een re-export in `src/app/qam/QamQrLoginPanel.tsx` voor bestaande tests/callers.
- **D-07:** Toon de `pending_client_id`-bevestiging als inline stap binnen `OAuthQrModal` (via de bestaande RPC's `get_pending_client_id`, `confirm_pending_client_id`, `reject_pending_client_id`).
- **D-08:** Elke fout bij QR-ophalen of auth-RPC's wordt opgevangen met `.catch()`, zichtbaar gemaakt als foutmelding binnen de modal met een retry-knop én gemeld via een fout-toast (`APP-05`).
- **D-09:** `OAuthQrModal` sluit automatisch bij het `oauth_complete`-event met een korte succes-toast, met veilige fallback-polling voor het geval een event gemist wordt.

### Auth loading state, events & `OnboardingWizardModal` (`AUTH-07`, `AUTH-08`)
- **D-10:** Zolang `authenticated === null` toont de UI een subtiele loading-state/skeleton en nooit een flash van de unauthenticated QR-prompt bij mount of reload.
- **D-11:** De frontend abonneert live op `oauth_complete` en `auth_expired`. Bij `auth_expired` schakelt de UI direct naar unauthenticated met één gededupliceerde toast ("Sessie verlopen — log opnieuw in").
- **D-12:** `OnboardingWizardModal` leest en schrijft strikt de geldige `AccentThemeMode`-enumwaarden (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`), met defensieve mapping voor eventuele oude opgeslagen waarden (`"dynamic"` / `"spotify"`).

### SSOT-contracten & `has_acp5x` / EQ fallback (`AUDIO-07`)
- **D-13:** Voeg in Phase 52 alleen `has_acp5x: bool = True` en `effective_latency_offset_ms: int = 0` toe aan `StatusResponseSchema` via `scripts/codegen.py` (zodat bestaande tests/mocks zonder deze velden blijven werken). `klyric` en `tlyric` zijn in `py_modules/integrations/spotify/lyrics_client.py` bevestigd als exacte dict-keys, maar worden pas in Phase 55 in `LyricsResultSchema` opgenomen. — **Reversibility:** costly — regenereert gedeelde Python/TypeScript-contracten.
- **D-14:** Op Steam Machine (`has_acp5x === false`) wordt de preset `Deck Speakers` verborgen in zowel Settings als `GameEqModal`; als `deck_speakers` toch actief was opgeslagen, valt de backend/UI stil terug naar `flat`.
- **D-15:** `effective_latency_offset_ms` wordt server-side berekend (actieve BT/sink-offset of globale offset) en live via `StatusResponseSchema` gepropageerd zonder `v.strictObject`-validatiefouten.

### the agent's Discretion
- Exacte visuele vormgeving van de subtiele loading-skeleton bij `authenticated === null` en de inline `pending_client_id`-stap binnen `OAuthQrModal` (binnen bestaande design-tokens; de volledige visuele revamp volgt in Phase 56).
- Exacte retry-interval en backoff van de veilige fallback-polling naast `oauth_complete`.
- Exacte plek van de gedeelde `isSafeQrLandingUrl`-helper (bijv. naast `OAuthQrModal.tsx` of in `src/shared/utils/`), zolang `QamQrLoginPanel.tsx` een re-export houdt.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Roadmap & Requirements
- `.planning/ROADMAP.md` — Phase 52 scope, dependencies en success criteria
- `.planning/REQUIREMENTS.md` — `AUTH-01`..`AUTH-08`, `AUDIO-07`

### Backend Auth, Profiles & Contracts
- `py_modules/contracts/settings.py` — `SettingsV2` (voeg `scopes_version` toe)
- `py_modules/core/profiles.py` — `ProfileManager`, `scopes_version`, `spotify_client_id`, `backfill_me_metadata()`
- `py_modules/integrations/spotify/oauth_server.py` — OAuth-server, token-lifecycle, `purpose="login"`, re-exports naar `oauth_profiles.py`
- `py_modules/integrations/spotify/oauth_profiles.py` — Phase 51 split voor profiel-token updates en account toevoegen
- `py_modules/integrations/spotify/lyrics_client.py` — bevestigde keys `klyric` en `tlyric` (lines 221–222, 231–232, 533–534, 540–541, 728–729)
- `scripts/codegen.py` — SSOT contractgenerator voor Python/TypeScript

### Frontend OAuth, Onboarding & Accounts
- `src/app/qam/QamQrLoginPanel.tsx` — huidige `isSafeQrLandingUrl` en QR login panel
- `src/features/onboarding/OnboardingWizardModal.tsx` — `onStartLogin` en `AccentThemeMode` bug
- `src/features/settings/AccountsCard.tsx` — accountbeheer en QR-trigger
- `src/core/rpc/settings.ts` — `get_pending_client_id`, `confirm_pending_client_id`, `reject_pending_client_id`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/integrations/spotify/oauth_profiles.py` — in Phase 51 aangemaakte eenrichtingsmodule voor multi-account updates en switching.
- `src/app/qam/QamQrLoginPanel.tsx` — bevat de geteste `isSafeQrLandingUrl`-validatie (met tests in `qamR12Gap50A.test.tsx`, `appR7Gap50B.test.tsx`, `phase49FrontendMedium.test.ts`).
- `src/core/rpc/settings.ts` — bevat al typed RPC-calls voor `get_pending_client_id`, `confirm_pending_client_id` en `reject_pending_client_id`.

### Established Patterns
- Forwarding re-exports (zoals in Phase 51) houden bestaande tests en imports stabiel wanneer helpers verplaatst worden (bijv. `isSafeQrLandingUrl` vanuit `QamQrLoginPanel.tsx`).
- SSOT-contracten worden gegenereerd via `scripts/codegen.py` vanuit `py_modules/contracts/`.

### Integration Points
- `py_modules/features/backup_sanitize.py` bevat `scopes_version` al op regels 83 en 94.
- `GameEqModal` en Settings EQ-selector lezen `has_acp5x` uit `StatusResponseSchema` om `Deck Speakers` te verbergen op Steam Machine.
- Frontend-surfaces (`QuickAccessMenu`, `OnboardingWizardModal`, `AccountsCard`) krijgen één uniform instappunt naar `OAuthQrModal`.

</code_context>

<specifics>
## Specific Ideas

- Zorg dat `isSafeQrLandingUrl` zijn bestaande URL-veiligheidsgedrag (alleen `https://`, `http://127.0.0.1`, `http://localhost`; weigert userinfo, backslashes, control chars, `javascript:`, `data:`) ongewijzigd behoudt zodat alle bestaande security-tests groen blijven.

</specifics>

<deferred>
## Deferred Ideas

- Toevoegen van `klyric`/`tlyric` aan `LyricsResultSchema` in codegen → blijft in **Phase 55** (`FEAT-03`).
- Volledige visuele revamp van `OAuthQrModal` en QAM-layout → blijft in **Phase 56** (`UI-02`, `UI-06`).

</deferred>

---

*Phase: 52-Contracts, Auth Persistence & Shared OAuthQrModal*
*Context gathered: 2026-12-31*
