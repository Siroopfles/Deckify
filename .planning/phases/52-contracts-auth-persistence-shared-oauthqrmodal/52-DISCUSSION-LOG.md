# Phase 52: Contracts, Auth Persistence & Shared OAuthQrModal - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-31
**Phase:** 52-Contracts, Auth Persistence & Shared OAuthQrModal
**Areas discussed:** scopes_version & profiel-precedentie, Gedeelde OAuthQrModal UX & error flow, Auth loading state & re-auth gedrag, SSOT contracten & has_acp5x/EQ fallback

---

## scopes_version & profiel-precedentie

| Option | Description | Selected |
|--------|-------------|----------|
| Actief profiel leidend | Actief profiel is leidend, SettingsV2 is spiegel/fallback (sync bij startup, login en profielwissel) | ✓ |
| SettingsV2 leidend | SettingsV2 is altijd leidend en overschrijft het actieve profiel bij opstarten | |
| Hoogste geldige versie | Neem max(SettingsV2, profiel) en schrijf terug naar beide | |

| Option | Description | Selected |
|--------|-------------|----------|
| Direct migreren + backfill | SettingsV2-veld `scopes_version: int = 0` + `backfill_me_metadata()` zonder relogin | ✓ |
| Alleen bij nieuw inloggen | Forceer update pas bij volgende login | |

| Option | Description | Selected |
|--------|-------------|----------|
| Per profiel + globale fallback | Opslaan per profiel en herstellen bij startup/switch; globale setting als fallback | ✓ |
| Altijd globaal | Negeer `spotify_client_id` op het profiel | |

| Option | Description | Selected |
|--------|-------------|----------|
| Altijd actief profiel updaten | `purpose="login"` werkt `profiles/<active>/tokens.json` bij en emitteert `profiles_changed` | ✓ |
| Alleen bij nieuw user-ID | Anders alleen legacy `tokens.json` bijwerken | |

**User's choice:** Alle aanbevolen opties geselecteerd.
**Notes:** In de codebase bestaat `scopes_version` al in `profiles.py`, `oauth_server.py`, `oauth_profiles.py` en `backup_sanitize.py`, maar niet in `SettingsV2`.

---

## Gedeelde OAuthQrModal UX & error flow

| Option | Description | Selected |
|--------|-------------|----------|
| Eén gedeelde OAuthQrModal | Verplaatst `isSafeQrLandingUrl` naar gedeelde helper; `QamQrLoginPanel` behoudt re-export | ✓ |
| Aparte modal-varianten | Alleen gedeelde hook | |

| Option | Description | Selected |
|--------|-------------|----------|
| Inline `pending_client_id`-stap | Binnen `OAuthQrModal` via bestaande RPC's | ✓ |
| Aparte bevestigingsmodal | Bovenop `OAuthQrModal` | |

| Option | Description | Selected |
|--------|-------------|----------|
| Fout in modal + toast + retry | `.catch()` afhandeling, nooit stil falen (`APP-05`) | ✓ |
| Alleen toast + sluiten | Modal direct sluiten bij fout | |

| Option | Description | Selected |
|--------|-------------|----------|
| Auto-sluiten op `oauth_complete` | Korte succes-toast + fallback-polling | ✓ |
| Open laten tot Gereed | Gebruiker sluit handmatig | |

**User's choice:** Alle aanbevolen opties geselecteerd.

---

## Auth loading state & re-auth gedrag

| Option | Description | Selected |
|--------|-------------|----------|
| Subtiele loading-state/skeleton | Zolang `authenticated === null` (geen flash van QR-prompt) | ✓ |
| Lege ruimte | Niets renderen tot response | |

| Option | Description | Selected |
|--------|-------------|----------|
| Unauthenticated + 1 toast | Direct naar unauthenticated met gededupliceerde toast | ✓ |
| Stil schakelen | Geen toast | |

| Option | Description | Selected |
|--------|-------------|----------|
| Beide wissen via `clear_tokens()` | Legacy + actief profiel wissen; `factory_reset` reset expiry/retry | ✓ |
| Alleen legacy wissen | Profiel-tokens bewaren voor retry | |

| Option | Description | Selected |
|--------|-------------|----------|
| Strikt `AccentThemeMode` + mapping | Geldige enumwaarden + defensieve mapping voor oude waarden | ✓ |
| Alleen opschonen | Geen defensieve mapping | |

**User's choice:** Alle aanbevolen opties geselecteerd.

---

## SSOT contracten & has_acp5x/EQ fallback

| Option | Description | Selected |
|--------|-------------|----------|
| Alleen `has_acp5x` + `effective_latency_offset_ms` | `klyric`/`tlyric` gaan in Phase 55 (keys bevestigd in `lyrics_client.py`) | ✓ |
| Ook `klyric`/`tlyric` nu al | Direct op `LyricsResultSchema` | |

| Option | Description | Selected |
|--------|-------------|----------|
| Verbergen + stil terugvallen naar `flat` | In Settings én `GameEqModal` | ✓ |
| Verbergen, waarde bewaren | Opgeslagen `deck_speakers` ongemoeid laten | |

| Option | Description | Selected |
|--------|-------------|----------|
| Server-side berekenen | Via `StatusResponseSchema` zonder `v.strictObject`-fouten | ✓ |
| Client-side BT-offset | Alleen globale offset vanuit backend | |

| Option | Description | Selected |
|--------|-------------|----------|
| Optioneel/defaulted | `has_acp5x: bool = True`, `effective_latency_offset_ms: int = 0` | ✓ |
| Strikt verplicht | Geen default | |

**User's choice:** Alle aanbevolen opties geselecteerd.

---

## the agent's Discretion

- Exacte visuele styling van de subtiele loading-skeleton bij `authenticated === null` en de inline `pending_client_id`-stap binnen `OAuthQrModal`.
- Exacte retry-interval/backoff van de fallback-polling naast `oauth_complete`.
- Exacte bestandslocatie van de gedeelde `isSafeQrLandingUrl`-helper.

## Deferred Ideas

- `klyric`/`tlyric` toevoegen aan `LyricsResultSchema` (blijft in Phase 55 / `FEAT-03`).
- Volledige visuele revamp van `OAuthQrModal` en QAM-layout (blijft in Phase 56 / `UI-02`, `UI-06`).
