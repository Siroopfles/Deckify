# Phase 52: Contracts, Auth Persistence & Shared OAuthQrModal - Research

**Researched:** 2026-12-31
**Domain:** SSOT Python↔TypeScript RPC-contracten, OAuth 2.0 PKCE / multi-account token-lifecycle, gedeelde `OAuthQrModal`, `has_acp5x` / `effective_latency_offset_ms` propagatie
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Het actieve profiel in `ProfileManager` is de bron van waarheid voor `scopes_version`; `SettingsV2` (`py_modules/contracts/settings.py`) spiegelt/fungeert als fallback en wordt gesynchroniseerd bij startup, login en profielwissel. — **Reversibility:** costly — wijzigt de startup- en profielsync-volgorde tussen `SettingsV2`, `oauth_server.py` en `profiles.py`.
- **D-02:** Voeg `scopes_version: int = 0` toe aan `SettingsV2` en voer `backfill_me_metadata()` uit voor legacy-gemigreerde `default`-profielen zodat bestaande ingelogde gebruikers zonder relogin gemigreerd worden en geen duplicaatprofielen ontstaan.
- **D-03:** `spotify_client_id` wordt per profiel opgeslagen en hersteld bij startup en profielwissel; de globale setting dient alleen als fallback voor nieuwe of legacy profielen, en `_ensure_token` geeft voorrang aan het actieve profiel.
- **D-04:** Re-authenticatie met `purpose="login"` werkt altijd `profiles/<active>/tokens.json` bij en emitteert `profiles_changed`, zodat oude profiel-tokens een nieuwe login nooit overschrijven na een herstart.
- **D-05:** Bij logout, `invalid_grant`/`invalid_client` token-wipes en het verwijderen van het laatste profiel wist `clear_tokens()` altijd zowel legacy `tokens.json` als de actieve profiel-tokens (geen zombie-tokens). `factory_reset` reset ook `_token_expires_at` en `_token_retry_at`. Een ontbrekend `_access_token` met geldig `_refresh_token` triggert refresh en start polling.
- **D-06:** Introduceer één gedeelde `src/shared/components/OAuthQrModal.tsx` gebruikt door QAM (`__add_account__` & `qam-add-account-btn`), `OnboardingWizardModal` (`onStartLogin`) en `AccountsCard`. Verplaats `isSafeQrLandingUrl` naar een gedeelde helper en behoud een re-export in `src/app/qam/QamQrLoginPanel.tsx` voor bestaande tests/callers.
- **D-07:** Toon de `pending_client_id`-bevestiging als inline stap binnen `OAuthQrModal` (via de bestaande RPC's `get_pending_client_id`, `confirm_pending_client_id`, `reject_pending_client_id`).
- **D-08:** Elke fout bij QR-ophalen of auth-RPC's wordt opgevangen met `.catch()`, zichtbaar gemaakt als foutmelding binnen de modal met een retry-knop én gemeld via een fout-toast (`APP-05`).
- **D-09:** `OAuthQrModal` sluit automatisch bij het `oauth_complete`-event met een korte succes-toast, met veilige fallback-polling voor het geval een event gemist wordt.
- **D-10:** Zolang `authenticated === null` toont de UI een subtiele loading-state/skeleton en nooit een flash van de unauthenticated QR-prompt bij mount of reload.
- **D-11:** De frontend abonneert live op `oauth_complete` en `auth_expired`. Bij `auth_expired` schakelt de UI direct naar unauthenticated met één gededupliceerde toast ("Sessie verlopen — log opnieuw in").
- **D-12:** `OnboardingWizardModal` leest en schrijft strikt de geldige `AccentThemeMode`-enumwaarden (`"dynamic_album"` / `"spotify_green"` / `"steamos_blue"`), met defensieve mapping voor eventuele oude opgeslagen waarden (`"dynamic"` / `"spotify"`).
- **D-13:** Voeg in Phase 52 alleen `has_acp5x: bool = True` en `effective_latency_offset_ms: int = 0` toe aan `StatusResponseSchema` via `scripts/codegen.py` (zodat bestaande tests/mocks zonder deze velden blijven werken). `klyric` en `tlyric` zijn in `py_modules/integrations/spotify/lyrics_client.py` bevestigd als exacte dict-keys, maar worden pas in Phase 55 in `LyricsResultSchema` opgenomen. — **Reversibility:** costly — regenereert gedeelde Python/TypeScript-contracten.
- **D-14:** Op Steam Machine (`has_acp5x === false`) wordt de preset `Deck Speakers` verborgen in zowel Settings als `GameEqModal`; als `deck_speakers` toch actief was opgeslagen, valt de backend/UI stil terug naar `flat`.
- **D-15:** `effective_latency_offset_ms` wordt server-side berekend (actieve BT/sink-offset of globale offset) en live via `StatusResponseSchema` gepropageerd zonder `v.strictObject`-validatiefouten.

### Claude's Discretion
- Exacte visuele vormgeving van de subtiele loading-skeleton bij `authenticated === null` en de inline `pending_client_id`-stap binnen `OAuthQrModal` (binnen bestaande design-tokens; de volledige visuele revamp volgt in Phase 56).
- Exacte retry-interval en backoff van de veilige fallback-polling naast `oauth_complete`.
- Exacte plek van de gedeelde `isSafeQrLandingUrl`-helper (bijv. naast `OAuthQrModal.tsx` of in `src/shared/utils/`), zolang `QamQrLoginPanel.tsx` een re-export houdt.

### Deferred Ideas (OUT OF SCOPE)
- Toevoegen van `klyric`/`tlyric` aan `LyricsResultSchema` in codegen → blijft in **Phase 55** (`FEAT-03`).
- Volledige visuele revamp van `OAuthQrModal` en QAM-layout → blijft in **Phase 56** (`UI-02`, `UI-06`).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AUTH-01 | `scopes_version` persisted in `SettingsV2` synchronized with active `ProfileManager` profile | Voeg `scopes_version: int = 0` toe aan `FeaturesSettings` of `PlaybackSettings` in `py_modules/contracts/settings.py`, regenereer via `scripts/codegen.py`, en synchroniseer met `ProfileManager` bij startup/login/profielwissel. |
| AUTH-02 | `purpose="login"` updates `profiles/<active>/tokens.json` and emits `profiles_changed` | `_complete_oauth_callback` in `py_modules/integrations/spotify/oauth_server.py:412-425` mist profiel-update en `profiles_changed`-emit. |
| AUTH-03 | Per-profile `spotify_client_id` stored and restored on startup/switch; `_ensure_token` prefers active profile | `lifecycle_orchestrator.py:132-145` herstelt `spotify_client_id` niet; `oauth_server.py:547` leest alleen `self._settings.get("spotify_client_id", "")`. |
| AUTH-04 | `clear_tokens()` clears legacy `tokens.json` + active profile tokens on logout, `invalid_grant`/`invalid_client`, and removing last profile; `factory_reset` resets `_token_expires_at` and `_token_retry_at` | `_save_settings_impl` wist `tokens.json` nooit bij ontbrekende keys (`config.py:665`); `remove_profile` (`settings_mixin.py:300-303`) wist geen disk-tokens; `factory_reset` (`privacy.py:272-273`) heeft typo `_token_expires`. |
| AUTH-05 | `backfill_me_metadata()` runs for legacy `default` profiles; missing `_access_token` with valid `_refresh_token` triggers refresh and starts polling | `lifecycle_orchestrator.py:106` controleert alleen `if plugin._access_token:`; `oauth_server.py:537` keert vroeg terug bij `if not self._access_token: return None`. |
| AUTH-06 | Single shared `OAuthQrModal` used by QAM (`__add_account__`, `qam-add-account-btn`), `OnboardingWizardModal`, and `AccountsCard` with `isSafeQrLandingUrl`, `pending_client_id`, `.catch()`, and error toasts | `QuickAccessMenu.tsx:357-358,423-424` negeren `startOAuth()` return value; `AccountsCard.tsx:171-190` heeft eigen kale `OAuthQrModal`; `OnboardingWizardModal.tsx:435` opent geen modal. |
| AUTH-07 | Frontend subscribes to `oauth_complete` & `auth_expired`; `authenticated === null` shows loading state without QR flash | Backend emit (`oauth_server.py:423,590`), maar 0 listeners in `src/`. `QuickAccessMenu.tsx:138` initialiseert `useState<boolean>(false)`. |
| AUTH-08 | `OnboardingWizardModal` reads/writes valid `AccentThemeMode` (`dynamic_album` / `spotify_green` / `steamos_blue`) | `OnboardingWizardModal.tsx:429` schrijft `"dynamic"` / `"spotify"`; `modalTabRenderer.tsx:364` vergelijkt `settings?.accent_theme !== "spotify"`. |
| AUDIO-07 | `StatusResponseSchema` includes `has_acp5x` and `effective_latency_offset_ms`; `Deck Speakers` auto-hides on Steam Machine (incl. `GameEqModal`) with fallback to `flat` | `py_modules/contracts/playback.py:88-136` mist beide velden; `settings_rpc.py:254-330` retourneert ze nog niet; `SoundtracksTab.tsx:465` geeft `hasAcp5x` niet door aan `GameEqModal`. |
</phase_requirements>

## Summary

Phase 52 lost drie nauw verweven root causes op in Deckify:

1. **Auth split-brain tussen `SettingsV2`, `tokens.json` en `ProfileManager` (`AUTH-01`..`AUTH-05`).**
   De live code bevat vijf concrete bugs die samen zorgen dat gebruikers na deploy/herstart opnieuw moeten inloggen of zombie-tokens houden:
   - `scopes_version` ontbreekt in `SettingsV2` (`py_modules/contracts/settings.py`), waardoor `_save_settings_impl` hem bij elke opslag stript `[VERIFIED: py_modules/core/config.py:669-672]` en `get_auth_status()` na herstart `0 < CURRENT_SCOPES_VERSION (8)` ziet `[VERIFIED: py_modules/integrations/spotify/oauth_server.py:116-117]`.
   - `_complete_oauth_callback` (`purpose="login"`) werkt alleen `self._settings` bij en niet `profiles/<active>/tokens.json` of `profiles_changed` `[VERIFIED: py_modules/integrations/spotify/oauth_server.py:412-425]`.
   - `_save_settings_impl` voegt alleen niet-`None` token-keys toe aan `tokens.json` en wist ze nooit wanneer keys uit `_settings` worden gepopt `[VERIFIED: py_modules/core/config.py:665-669]`.
   - `factory_reset` reset het niet-bestaande attribuut `_token_expires` in plaats van `_token_expires_at` en `_token_retry_at` `[VERIFIED: py_modules/core/privacy.py:272-273]`.
   - `_ensure_token` keert direct terug bij `if not self._access_token: return None` zonder refresh te proberen met een geldig `_refresh_token`, en negeert het actieve profiel voor `spotify_client_id` `[VERIFIED: py_modules/integrations/spotify/oauth_server.py:536-547]`.

2. **Gefragmenteerde en onveilige OAuth QR UX (`AUTH-06`..`AUTH-08`).**
   `QuickAccessMenu.tsx` roept `rpcClient.startOAuth("qr", "add_account")` fire-and-forget aan (lijnen 357-358 en 423-424). `AccountsCard.tsx` heeft een lokale `OAuthQrModal` zonder `isSafeQrLandingUrl`, `pending_client_id`-bevestiging of foutafhandeling. `oauth_complete` en `auth_expired` hebben **nul** subscribers in `src/`. Daarnaast schrijven `OnboardingWizardModal.tsx:429` en `modalTabRenderer.tsx:364` nog de ongeldige `AccentThemeMode`-waarden `"dynamic"` / `"spotify"`.

3. **Ontbrekende `StatusResponse`-contractvelden (`AUDIO-07`).**
   `StatusResponse` staat in `py_modules/contracts/playback.py:88-136` (niet `status.py`) en mist `has_acp5x` en `effective_latency_offset_ms`. Daardoor is `status?.has_acp5x` in `AudioDspCategory.tsx:56` altijd `undefined`, en `SoundtracksTab.tsx:465` geeft `hasAcp5x` helemaal niet door aan `GameEqModal`.

**Primary recommendation:** Voeg eerst de contractvelden (`scopes_version`, `has_acp5x`, `effective_latency_offset_ms`) toe en run `scripts/codegen.py`; fix daarna de backend token-lifecycle met één centrale `clear_tokens()` helper; bouw tot slot één gedeelde `src/shared/components/OAuthQrModal.tsx` met `isSafeQrLandingUrl`, inline `pending_client_id`, live `oauth_complete`/`auth_expired` events en `authenticated === null` skeleton.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| `scopes_version`, `has_acp5x`, `effective_latency_offset_ms` schema | Backend (`py_modules/contracts/`) | Codegen (`scripts/codegen.py`) | SSOT dataclass-contracten genereren zowel Python defaults als TS/Valibot `v.strictObject`-validators |
| Token persistence, `clear_tokens()`, `backfill_me_metadata()` | Backend (`py_modules/core/` + `integrations/spotify/`) | — | Alleen backend beheert `0o600` tokenbestanden, `TokenLifecycleLock` en Spotify token-refresh |
| `OAuthQrModal` + `isSafeQrLandingUrl` + `pending_client_id` UI | Browser / Client (`src/shared/components/`) | Backend RPC (`oauth_server.py`) | UI toont QR, vangt URL-validatie/fouten af en vraagt expliciete bevestiging op Deck |
| `oauth_complete` / `auth_expired` event handling & `authenticated === null` | Browser / Client (`src/app/qam/`, `src/shared/components/`) | Backend (`decky.emit`) | Voorkomt QR-flash bij mount en synchroniseert UI live zonder extra polling |
| `Deck Speakers` auto-hide & `flat` fallback | Backend (`settings_rpc.py` / `equalizer`) | Browser / Client (`AudioDspCategory`, `GameEqModal`) | Backend levert `has_acp5x` en valt stil terug naar `flat`; UI verbergt de preset-knop |

## Project Constraints (from GEMINI.md)

- **Pure-stdlib Python invariant:** Geen nieuwe runtime Python dependencies toevoegen.
- **Bundle budget:** `dist/index.js <= 1.75 MB` (`pnpm run check:bundle`). Geen nieuwe runtime npm dependencies.
- **File-size cap:** `scripts/check_file_size.py` handhaaft een 800-regellimiet per bestand (zie headroom-tabel hieronder).
- **Steam CEF CSP & URL-safety:** `isSafeQrLandingUrl` mag alleen `https:`, `http://127.0.0.1` en `http://localhost` toestaan (geen userinfo, backslashes, control chars).
- **Decky Loader sandbox:** Gebruik `sys.modules.get(__name__)`, niet `sys.modules[__name__]`.
- **D-pad spatial navigation:** Horizontale knopgroepen moeten `flow-children="horizontal"` gebruiken.
- **Rate-limit discipline:** `backfill_me_metadata()` mag `/v1/me` alleen éénmalig aanroepen wanneer `spotify_user_id` ontbreekt op een gemigreerd `default`-profiel (geen continue polling).

## Standard Stack

Deze phase installeert **geen** nieuwe externe packages. Alle benodigde libraries zijn al aanwezig in de repo:

| Library | Versie / Locatie | Rol in Phase 52 |
|---------|------------------|-----------------|
| Python dataclasses + `scripts/codegen.py` | stdlib | SSOT generatie naar `contracts/*.schema.json`, `src/contracts/rpc.ts`, `validators.ts`, `settingsMeta.ts`, `default_settings_gen.py`, `types.ts` `[VERIFIED: scripts/codegen.py:671-687]` |
| `qrcode.react` | al gebruikt in `QamQrLoginPanel.tsx:5` & `AccountsCard.tsx:12` | `<QRCodeSVG>` rendering binnen gedeelde `OAuthQrModal` |
| `@decky/api` | al aanwezig | `addEventListener` / `removeEventListener` / `toaster` voor `oauth_complete`, `auth_expired`, `profiles_changed` |
| `valibot` | al aanwezig (`scripts/codegen.py:326`) | `v.strictObject` runtime-validatie voor `StatusResponseSchema` |

## Package Legitimacy Audit

Niet van toepassing — Phase 52 installeert **geen** externe packages.

## Codebase Findings (Exact Lines & Verbatim Quotes)

### 1. SSOT-contracten & `scripts/codegen.py`

- **`StatusResponse` staat in `py_modules/contracts/playback.py:88-136`** (er bestaat geen `py_modules/contracts/status.py`).
  Momenteel ontbreken `has_acp5x` en `effective_latency_offset_ms` op `StatusResponse`, terwijl `src/contracts/types.ts:547` al handmatig `has_acp5x?: boolean;` heeft `[VERIFIED: src/contracts/types.ts:547]`.
  Omdat `StatusResponse` `@contract(passthrough=False)` gebruikt `[VERIFIED: py_modules/contracts/playback.py:86]`, genereert `scripts/codegen.py` een `v.strictObject(...)` `[VERIFIED: scripts/codegen.py:329]`:
  ```python
  @contract(passthrough=False)
  @dataclass
  class StatusResponse:
      """Strict full status payload returned by get_status."""
  ```
  Toevoegen met defaults (`has_acp5x: bool = True`, `effective_latency_offset_ms: int = 0`) maakt ze optioneel in TypeScript (`has_acp5x?: boolean;`, `effective_latency_offset_ms?: number;`) en in Valibot (`v.optional(...)`) `[VERIFIED: scripts/codegen.py:315-317,334-335]`.
- **`SettingsV2` staat in `py_modules/contracts/settings.py:424-434`**.
  `scopes_version` ontbreekt in alle 6 domain-dataclasses (`AudioSettings`, `OverlaySettings`, `PlaybackSettings`, `FeaturesSettings`, `ChordsSettings`, `SoundtracksSettings`). `V1_TO_V2_MAP` wordt automatisch opgebouwd uit deze dataclasses `[VERIFIED: py_modules/contracts/settings.py:446-449]`, en `scripts/codegen.py` genereert daaruit `py_modules/core/default_settings_gen.py` en `src/contracts/settingsMeta.ts`.
  Let op: `py_modules/features/backup_sanitize.py` noemt `"scopes_version"` al op regels 83 en 94.
- **Bevestigde `klyric`/`tlyric` keys in `py_modules/integrations/spotify/lyrics_client.py`** (alleen bevestiging; schema-wijziging uitgesteld naar Phase 55):
  - Regels 221-222, 231-232: `"klyric": klyric,`, `"tlyric": tlyric,`
  - Regels 533-534, 540-541: `"klyric": klyric,`, `"tlyric": tlyric,`
  - Regels 728-729: `"klyric": ne_res.get("klyric", ""),`, `"tlyric": ne_res.get("tlyric", ""),`

### 2. Backend Auth Persistence & Token Lifecycle

1. **`scopes_version` sync (`AUTH-01`):**
   - `py_modules/core/config.py:143`: `CURRENT_SCOPES_VERSION = 8`
   - `py_modules/integrations/spotify/oauth_server.py:114-118`:
     ```python
     async def get_auth_status(self) -> dict:
         if self._access_token and self._refresh_token:
             saved_version = self._settings.get("scopes_version", 0)
             needs_reauth = saved_version < CURRENT_SCOPES_VERSION
             return {"authenticated": True, "needs_reauth": needs_reauth}
         return {"authenticated": False, "needs_reauth": False}
     ```
   - `py_modules/core/config.py:669-672`: `_save_settings_impl` zet flat settings om via `flat_to_v2(_sanitize_flat_settings(payload))`, waardoor elke key buiten `SettingsV2` wordt gedropt. Zodra `scopes_version: int = 0` in `SettingsV2` staat (bijv. in `FeaturesSettings` of `PlaybackSettings`), blijft `scopes_version` bewaard.
   - `py_modules/core/lifecycle_orchestrator.py:132-145` synchroniseert bij startup `active_tokens` maar **niet** `scopes_version` of `spotify_client_id` uit het actieve `ProfileManager`-profiel.
   - `py_modules/integrations/spotify/oauth_profiles.py:217-223` herstelt bij `switch_active_profile` wel `profile_client_id`, maar **niet** `scopes_version` (en wist `settings["spotify_client_id"]` niet als het doelprofiel een lege client ID heeft).

2. **`purpose="login"` profiel-update & `profiles_changed` (`AUTH-02`):**
   - `py_modules/integrations/spotify/oauth_server.py:412-425`:
     ```python
     self._access_token = token_data["access_token"]
     self._refresh_token = token_data.get("refresh_token")
     self._token_expires_at = _m("time", time).time() + token_data.get("expires_in", 3600) - 60
     self._token_retry_at = 0
     self._settings["access_token"] = self._access_token
     self._settings["refresh_token"] = self._refresh_token
     self._settings["token_expires_at"] = self._token_expires_at
     self._settings["scopes_version"] = CURRENT_SCOPES_VERSION
     _m("_save_settings", _save_settings)(self._settings)

     await self._send_html(writer, 200, _completion_page_html("Authorization Successful"))
     self._start_api_poll()
     await decky.emit("oauth_complete", {"authenticated": True})
     ```
     Er ontbreekt een aanroep naar `_update_active_profile_tokens(...)` (en het bijwerken van `scopes_version`/`spotify_client_id` op het actieve profiel in `ProfileManager`, of `upsert_profile` als er nog geen profiel is) én `await decky.emit("profiles_changed", ...)`.

3. **Per-profile `spotify_client_id` & `_ensure_token` precedence (`AUTH-03`):**
   - `py_modules/core/config.py:97`: `TOKEN_KEYS = ("access_token", "refresh_token", "token_expires_at")`.
     Let op: `oauth_profiles.py:109-110` zet `"spotify_client_id"` en `"scopes_version"` in `candidate_tokens`, maar `_extract_token_payload()` (`profiles.py:131-134`) filtert strikt op `TOKEN_KEYS` en gooit die twee keys stil weg uit `profiles/<id>/tokens.json`! Ze worden in `profiles.json` wel opgeslagen via `upsert_profile(...)` (`profiles.py:506-509, 528-529`).
     Lees `spotify_client_id` en `scopes_version` daarom uit `pm.get_active_profile()` (de registry-entry in `profiles.json`), niet alleen uit `pm.get_tokens()`.
   - `py_modules/integrations/spotify/oauth_server.py:547`:
     ```python
     client_id = self._settings.get("spotify_client_id", "").strip()
     ```
     Dit negeert het actieve profiel. Gebruik een helper die eerst `pm.get_active_profile().get("spotify_client_id")` leest en pas daarna terugvalt op `self._settings.get("spotify_client_id", "")`.

4. **`clear_tokens()` & `factory_reset` (`AUTH-04`):**
   - `py_modules/core/config.py` heeft nog **geen** `clear_tokens()` functie (alleen `load_tokens` op regel 214 en `save_tokens` op regel 233).
   - `py_modules/core/config.py:665-669`: `_save_settings_impl` wist `tokens.json` nooit als token-keys worden gepopt (`if token_updates:`).
   - `py_modules/integrations/spotify/oauth_server.py:211-225` (`_logout_spotify_locked`) en `577-588` (`invalid_grant`/`invalid_client`) moeten `clear_tokens()` aanroepen voor zowel legacy `tokens.json` als de actieve profiel-tokens.
   - `py_modules/rpc/settings_mixin.py:299-306` (`remove_profile` wanneer `not new_active`, i.e. laatste profiel verwijderd) wist alleen in-memory tokens en moet ook `clear_tokens()` aanroepen (zodat legacy `tokens.json` niet herleeft bij restart).
   - `py_modules/core/privacy.py:272-273` (`factory_reset`):
     ```python
     if hasattr(plugin, "_token_expires"):
         plugin._token_expires = 0
     ```
     Moet `_token_expires_at = 0` en `_token_retry_at = 0` zetten.

5. **`backfill_me_metadata()` & refresh bij ontbrekend `_access_token` (`AUTH-05`):**
   - `ProfileManager.backfill_me_metadata(profile_id, spotify_user_id, display_name="", avatar_url="")` bestaat al (`py_modules/core/profiles.py:592-612`), maar wordt **nergens** in productiecode aangeroepen!
   - `py_modules/core/lifecycle_orchestrator.py:106`:
     ```python
     if plugin._access_token:
         plugin._start_api_poll()
     ```
     Als `_access_token` ontbreekt maar `_refresh_token` wel gezet is, moet polling ook starten (of eerst `_ensure_token()` triggeren).
   - `py_modules/integrations/spotify/oauth_server.py:536-540`:
     ```python
     async def _ensure_token(self) -> str | None:
         if not self._access_token:
             return None
         if _m("time", time).time() < self._token_expires_at:
             return self._access_token
         if not self._refresh_token:
             return None
     ```
     Verander naar: als `self._access_token` én `time.time() < self._token_expires_at`, return `self._access_token`; anders als `not self._refresh_token`, return `None`; anders refresh.

### 3. Frontend: `OAuthQrModal`, Events, Loading State & `OnboardingWizardModal`

- **Gedeelde `OAuthQrModal` (`AUTH-06`):**
  - Verplaats `isSafeQrLandingUrl` uit `src/app/qam/QamQrLoginPanel.tsx:184-201` naar bijv. `src/shared/utils/oauthUrl.ts` of naast `src/shared/components/OAuthQrModal.tsx`, en behoud `export { isSafeQrLandingUrl } from ...;` in `QamQrLoginPanel.tsx` (ook `QuickAccessMenu.tsx:19` re-exporteert het al).
  - Huidige callers van `isSafeQrLandingUrl` (tests die groen moeten blijven):
    - `src/app/qam/qamGap50.test.tsx:105`
    - `src/app/qam/qamR3Gap50.test.tsx:107`
    - `src/app/qam/qamR12Gap50A.test.tsx:129`
    - `src/app/appR7Gap50B.test.tsx:145`
    - `src/phase49FrontendMedium.test.ts:155` (via `QuickAccessMenu`)
  - Bestaande RPC's in `src/core/rpc/settings.ts:76-94`:
    `getPendingClientId()`, `confirmPendingClientId()`, `rejectPendingClientId()`.
  - Huidige broken/duplicate sites:
    - `src/app/qam/QuickAccessMenu.tsx:357-358` (`if (targetId === "__add_account__") { await rpcClient.startOAuth("qr", "add_account"); return; }`)
    - `src/app/qam/QuickAccessMenu.tsx:423-424` (`data-testid="qam-add-account-btn" onClick={() => void rpcClient.startOAuth("qr", "add_account")}`)
    - `src/features/settings/AccountsCard.tsx:171-190` (lokale kale `OAuthQrModal`)
    - `src/features/onboarding/OnboardingWizardModal.tsx:435` (`handleLoginClick`)

- **Events & loading state (`AUTH-07`):**
  - Backend emitteert `"oauth_complete"` (`oauth_server.py:423`) en `"auth_expired"` (`oauth_server.py:590`).
  - Frontend heeft **0** `addEventListener("oauth_complete", ...)` of `addEventListener("auth_expired", ...)` subscriptions.
  - `src/app/qam/QuickAccessMenu.tsx:138`: `const [authenticated, setAuthenticated] = useState<boolean>(false);` → wijzig naar `useState<boolean | null>(null)` zodat `QamAuthAndAlerts` tijdens initieel laden een subtiele skeleton toont in plaats van de QR-prompt.

- **`OnboardingWizardModal` (`AUTH-08`):**
  - `src/features/onboarding/OnboardingWizardModal.tsx:429`:
    ```tsx
    const handleToggleDynamicGlow = () => { const next = !dynamicGlow; setDynamicGlow(next); void rpcClient.setSetting("accent_theme", next ? "dynamic" : "spotify").catch(() => undefined); };
    ```
    Wijzig naar `next ? "dynamic_album" : "spotify_green"`.
  - `src/app/modal/modalTabRenderer.tsx:364`:
    ```tsx
    initialDynamicGlow={settings?.accent_theme !== "spotify"}
    ```
    Defensieve mapping: `settings?.accent_theme === "dynamic_album" || settings?.accent_theme === "dynamic"`.

### 4. `has_acp5x` & `Deck Speakers` Fallback (`AUDIO-07`)

- Backend berekent `has_acp5x` al op twee plekken:
  - `py_modules/features/dock.py:633`: `"has_acp5x": has_internal_acp5x,`
  - `py_modules/domains/playback/volume.py:259`: `"has_acp5x": any("acp5x" in str(s.get("name", "")).lower() for s in sinks if isinstance(s, dict)),`
- Backend berekent `effective_latency_offset_ms` al in:
  - `py_modules/features/bluetooth_profiles.py:307`: `resolve_effective_latency_offset_ms(self, sink_name: str | None = None) -> int`
  - `py_modules/rpc/audio_mixin.py:203`
- `py_modules/core/settings_rpc.py:254-330` (`get_status`) moet beide top-level velden meesturen (`has_acp5x` en `effective_latency_offset_ms`).
- Frontend:
  - `src/features/settings/AudioDspCategory.tsx:56` geeft al `hasAcp5x: status?.has_acp5x` door aan `renderEqualizerSettingsCard` (`settingsAudioCards.tsx:391-394`).
  - `src/features/soundtracks/GameEqModal.tsx:282-284` filtert `deck_speakers` al bij `hasAcp5x === false`, maar **`src/features/soundtracks/SoundtracksTab.tsx:465` geeft `hasAcp5x` niet door**.

## File-Size Headroom (800-line cap)

Gemeten met `wc -l`:

| Bestand | Regels | Headroom tot 800 | Let op |
|---------|--------|------------------|--------|
| `src/features/settings/settingsAudioCards.tsx` | 785 | **15** | Raak indien mogelijk niet aan; filter bestaat al |
| `py_modules/core/settings_rpc.py` | 758 | **42** | Beperk toevoeging in `get_status()` tot enkele regels of helper |
| `src/features/soundtracks/SoundtracksTab.tsx` | 728 | 72 | Alleen `hasAcp5x` prop doorgeven |
| `src/app/modal/modalTabRenderer.tsx` | 726 | 74 | Alleen `initialDynamicGlow` mapping + `onStartLogin` |
| `src/features/soundtracks/GameEqModal.tsx` | 718 | 82 | Filter bestaat al |
| `py_modules/core/profiles.py` | 703 | 97 | `backfill_me_metadata()` bestaat al |
| `py_modules/contracts/rpc.py` | 683 | 117 | Geen grote wijzigingen nodig |
| `src/app/qam/QuickAccessMenu.tsx` | 658 | 142 | Ruimte voor `OAuthQrModal` + `authenticated === null` + events |
| `py_modules/integrations/spotify/oauth_server.py` | 630 | 170 | Ruimte voor `clear_tokens()` & `scopes_version` sync |
| `src/app/qam/QamQrLoginPanel.tsx` | 620 | 180 | Re-export `isSafeQrLandingUrl` + loading state |
| `src/features/settings/AccountsCard.tsx` | 539 | 261 | Vervang lokale `OAuthQrModal` door gedeelde import |
| `src/features/onboarding/OnboardingWizardModal.tsx` | 486 | 314 | Ruimte voor `AccentThemeMode` + `OAuthQrModal` |
| `py_modules/core/privacy.py` | 463 | 337 | 2-regelfix `_token_expires_at` / `_token_retry_at` |
| `py_modules/contracts/settings.py` | 463 | 337 | 1 veld toevoegen (`scopes_version: int = 0`) |
| `py_modules/rpc/settings_mixin.py` | 459 | 341 | `clear_tokens()` bij verwijderen laatste profiel |
| `py_modules/core/lifecycle_orchestrator.py` | 343 | 457 | Ruimte voor client_id/scopes sync & backfill trigger |
| `py_modules/integrations/spotify/oauth_profiles.py` | 295 | 505 | Ruimte voor `scopes_version` / `spotify_client_id` sync |
| `py_modules/contracts/playback.py` | 136 | 664 | 2 velden toevoegen (`has_acp5x`, `effective_latency_offset_ms`) |

## Common Pitfalls

### Pitfall 1: `spotify_client_id` en `scopes_version` stil verloren uit `profiles/<id>/tokens.json`
- **Wat gaat mis:** `oauth_profiles.py:109-110` geeft ze mee in `candidate_tokens`, maar `_extract_token_payload()` in `profiles.py:131-134` filtert strikt op `TOKEN_KEYS = ("access_token", "refresh_token", "token_expires_at")`.
- **Hoe voorkomen:** Lees ze bij startup, profielwissel en `_ensure_token` uit `pm.get_active_profile()` (in `profiles.json`), en schrijf ze via `upsert_profile()` / een gerichte registry-update.

### Pitfall 2: Zombie-tokens bij `logout_spotify` of `invalid_grant`
- **Wat gaat mis:** `_save_settings_impl` (`config.py:665-669`) schrijft alleen niet-`None` keys terug naar `tokens.json`; keys die gepopt zijn uit `_settings` blijven op disk staan.
- **Hoe voorkomen:** Maak een expliciete `clear_tokens(tokens_file=None)` in `py_modules/core/config.py` en roep die aan vanuit `_logout_spotify_locked`, `_ensure_token` (`invalid_grant`/`invalid_client`), en `remove_profile` (wanneer laatste profiel verwijderd wordt).

### Pitfall 3: `v.strictObject` breekt `get_status` validatie
- **Wat gaat mis:** Zodra `get_status()` `has_acp5x` en `effective_latency_offset_ms` retourneert zonder dat `StatusResponse` + `scripts/codegen.py` zijn bijgewerkt, faalt `StatusResponseSchema` in dev/tests.
- **Hoe voorkomen:** Eerst `py_modules/contracts/playback.py` updaten en `pnpm run codegen` draaien, pas daarna `settings_rpc.py` aanpassen.

### Pitfall 4: Breken van bestaande `isSafeQrLandingUrl` tests
- **Wat gaat mis:** 5 testbestanden importeren `isSafeQrLandingUrl` uit `QamQrLoginPanel.tsx` of `QuickAccessMenu.tsx`.
- **Hoe voorkomen:** Verplaats de implementatie naar de gedeelde helper, maar behoud re-exports in `QamQrLoginPanel.tsx` en `QuickAccessMenu.tsx`.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Backend | `pytest` (`python3 -m pytest tests/unit tests/contract`) `[VERIFIED: package.json:20]` |
| Frontend | `vitest` (`vitest run`) `[VERIFIED: package.json:19]` |
| Codegen drift | `pnpm run codegen:check` (`scripts/codegen.py --check`) `[VERIFIED: package.json:13]` |
| File size | `python3 scripts/check_file_size.py` `[VERIFIED: scripts/check_file_size.py]` |
| Typecheck & lint | `pnpm run typecheck && pnpm run lint` `[VERIFIED: package.json:9-11]` |
| Bundle budget | `pnpm run check:bundle` (`<= 1.75 MB`) `[VERIFIED: package.json:15]` |

### Phase Requirements → Test Map
| Req ID | Bestaande testbestanden | Command |
|--------|-------------------------|---------|
| AUTH-01..05 | `tests/unit/test_profiles.py`, `tests/unit/test_multi_account_oauth.py`, `tests/unit/test_privacy_reset.py`, `tests/unit/test_settings_v2_migration.py`, `tests/integration/test_oauth_socket_e2e.py` | `python3 -m pytest tests/unit/test_profiles.py tests/unit/test_multi_account_oauth.py tests/unit/test_privacy_reset.py tests/unit/test_settings_v2_migration.py tests/integration/test_oauth_socket_e2e.py -x` |
| AUTH-06 | `src/features/settings/AccountsCard.test.tsx`, `src/app/qam/qamQrSniperR23.test.tsx`, `src/app/qam/qamR12Gap50A.test.tsx`, `src/phase49FrontendMedium.test.ts` | `pnpm vitest run src/features/settings/AccountsCard.test.tsx src/app/qam/qamQrSniperR23.test.tsx src/app/qam/qamR12Gap50A.test.tsx src/phase49FrontendMedium.test.ts` |
| AUTH-07 | `src/app/qam/QuickAccessMenu.test.tsx` (+ nieuwe tests voor `oauth_complete`, `auth_expired`, `authenticated === null`) | `pnpm vitest run src/app/qam/QuickAccessMenu.test.tsx` |
| AUTH-08 | `src/features/onboarding/OnboardingWizardModal.test.tsx`, `src/features/onboarding/onboardingSniperR23.test.tsx` | `pnpm vitest run src/features/onboarding/OnboardingWizardModal.test.tsx src/features/onboarding/onboardingSniperR23.test.tsx` |
| AUDIO-07 | `tests/contract/test_codegen_contracts.py`, `tests/unit/test_core_settings_rpc_cov.py`, `src/features/settings/SettingsTab.audio.test.tsx`, `src/features/soundtracks/GameEqModal.test.tsx` | `python3 -m pytest tests/contract/test_codegen_contracts.py tests/unit/test_core_settings_rpc_cov.py -x && pnpm vitest run src/features/settings/SettingsTab.audio.test.tsx src/features/soundtracks/GameEqModal.test.tsx` |

### Wave 0 Gaps
- Nieuwe unit-tests voor `OAuthQrModal.tsx` (URL-safety, inline `pending_client_id`, `.catch()` + error/retry + toast, `oauth_complete` auto-close + fallback-polling).
- Nieuwe backend-tests voor `clear_tokens()`, `scopes_version` sync bij startup/login/switch, `backfill_me_metadata()` trigger, en refresh bij ontbrekend `_access_token` + geldig `_refresh_token`.
- Test voor `has_acp5x` & `effective_latency_offset_ms` in `get_status()` + `SoundtracksTab` → `GameEqModal` prop propagatie.

### Sampling Rate
- **Per taakcommit:** gerichte pytest/vitest op gewijzigde bestanden + `pnpm run codegen:check` bij contractwijzigingen.
- **Per wave merge:** `python3 scripts/check_file_size.py && pnpm run typecheck && pnpm run codegen:check`.
- **Phase gate:** volledige pytest + vitest + `pnpm run check:bundle` groen.

## Security Domain

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | PKCE + state-verificatie in `oauth_server.py`; `clear_tokens()` wist disk + memory bij logout / `invalid_grant` / laatste profiel |
| V3 Session Management | yes | `TokenLifecycleLock` voorkomt cross-account token races; `0o600` atomic writes voor `tokens.json` en `profiles.json` |
| V4 Access Control | yes | `pending_client_id` vereist expliciete Deck-bevestiging via RPC (`confirm_pending_client_id`), nooit over LAN HTTP |
| V5 Input Validation | yes | `isSafeQrLandingUrl` blokkeert `javascript:`, `data:`, userinfo, backslashes, control chars en niet-localhost `http://` |
| V6 Cryptography | no | Bestaande PKCE/SSL blijft ongewijzigd |

## Assumptions Log

Geen `[ASSUMED]` claims — alle feiten over bestanden, regels, symbolen en teststructuur zijn direct uit de live codebase geverifieerd.

## Sources

### Primary (HIGH confidence)
- Live codebase files gelezen in deze sessie:
  - `py_modules/contracts/settings.py`, `py_modules/contracts/playback.py`, `py_modules/contracts/rpc.py`, `scripts/codegen.py`
  - `py_modules/core/profiles.py`, `py_modules/core/config.py`, `py_modules/core/lifecycle_orchestrator.py`, `py_modules/core/privacy.py`, `py_modules/core/settings_rpc.py`
  - `py_modules/rpc/settings_mixin.py`
  - `py_modules/integrations/spotify/oauth_server.py`, `py_modules/integrations/spotify/oauth_profiles.py`, `py_modules/integrations/spotify/auth.py`, `py_modules/integrations/spotify/lyrics_client.py`
  - `src/app/qam/QamQrLoginPanel.tsx`, `src/app/qam/QuickAccessMenu.tsx`
  - `src/features/onboarding/OnboardingWizardModal.tsx`, `src/features/settings/AccountsCard.tsx`, `src/features/settings/AudioDspCategory.tsx`, `src/features/settings/settingsAudioCards.tsx`, `src/features/soundtracks/GameEqModal.tsx`, `src/features/soundtracks/SoundtracksTab.tsx`, `src/app/modal/modalTabRenderer.tsx`, `src/core/rpc/settings.ts`, `package.json`

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — zero nieuwe dependencies; codegen en testframework geverifieerd
- Architecture: HIGH — alle split-brain root causes exact gelokaliseerd tot op regelnummer
- Pitfalls: HIGH — directe codebase-observaties (`TOKEN_KEYS`, `_save_settings_impl`, `_token_expires` typo, `settingsAudioCards.tsx` 785L)

**Research date:** 2026-12-31
**Valid until:** 2027-01-30
