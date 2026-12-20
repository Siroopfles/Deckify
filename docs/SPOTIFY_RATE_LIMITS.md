# Spotify Web API Rate Limits & Quotas — Deckify Reference

> **Single source of truth** voor alle AI-sessies en ontwikkelaars in Deckify.
> Controleer dit bestand altijd voordat je Spotify Web API-aanroepen toevoegt, loops schrijft, TTL's verlaagt of polling aanpast.
> Laatst bijgewerkt: **2026-12-20** (inclusief de Spotify **november 2024** en **februari 2026** Development Mode wijzigingen).

---

## 1. Belangrijkste feit: geen vast gepubliceerd getal per endpoint

Spotify publiceert **bewust geen exact maximum requests/seconde of requests/dag per endpoint**. In plaats daarvan gebruikt Spotify twee aparte mechanismen:

| Mechanisme | Hoe het werkt | HTTP-respons |
|---|---|---|
| **Traffic Rate Limit** | Dynamisch berekend over een **rolling 30-secondenvenster** over *alle* calls van de app. Plotselinge bursts (bijv. parallel pagineren of `for artist in artists`) triggeren direct een `429`, zelfs als het gemiddelde over een uur laag is. | `429 Too Many Requests` + `Retry-After` header (seconden) |
| **Development Mode Quota Pool** | Lagere dag-/periodequota voor apps in Development Mode. **Alle Development Mode Client ID's onder één Spotify developer-account (max 25 apps) delen één gezamenlijke quota pool.** | `429 Too Many Requests` + `Retry-After` (kan oplopen tot **>20 uur**, bijv. `73430s`!) + JSON `"reason": "QUOTA_EXCEEDED"` |

### De backoff-valkuil
- Als code `Retry-After` negeert en meteen opnieuw probeert, ziet Spotify dat als herhaalde overtreding en schaalt het `Retry-After`-venster drastisch op (tot uren).
- **Altijd respecteren:** parse `Retry-After` uit elke `429`, open de circuit breaker, en vuur **geen** vervolgcalls af terwijl de breaker open staat.
- **Nooit voortijdig sluiten:** een al lopende (in-flight) `200 OK` mag een actief open circuit breaker niet sluiten (zie Deckify-fix in `py_modules/core/circuit_breaker.py`).

---

## 2. Development Mode vs Extended Quota Mode (status 2026)

| Eigenschap | Development Mode | Extended Quota Mode |
|---|---|---|
| **Spotify Premium vereist?** | **Ja** (verplicht voor app-eigenaar sinds feb 2026) | Ja |
| **Max geautoriseerde users per Client ID** | **5** (verlaagd van 25 in feb 2026) | Onbeperkt |
| **Max Client ID's per developer-account** | **25** (delen **1 gezamenlijke quota pool**) | Goedgekeurd per app |
| **Verificatie-eis** | Geen bedrijf vereist | Geregistreerd bedrijf + **min. 250.000 MAU** |
| **Quota & rate limits** | Laag, strikt gedeeld over het hele account | Hoog (productie) |

---

## 3. Verwijderde / beperkte endpoints in Development Mode

### November 2024 deprecations
Voor Development Mode apps (en nieuwe apps) zijn deze endpoints **geblokkeerd / verwijderd** (`403` / `404`):
- `GET /v1/recommendations`
- `GET /v1/artists/{id}/related-artists`
- `GET /v1/audio-features` en `GET /v1/audio-features/{id}`
- `GET /v1/audio-analysis/{id}`
- `GET /v1/browse/featured-playlists`
- `GET /v1/browse/categories/{id}/playlists`
- Algoritmische & door Spotify beheerde editorial playlists
- `preview_url` (30s previews) uit track-objecten

### Februari 2026 deprecations & beperkingen (Development Mode)
- `GET /v1/search` — **`limit` max verlaagd van 50 naar 10** (default verlaagd van 20 naar 5)
- `GET /v1/browse/new-releases` — beperkt / `403`
- `GET /v1/artists/{id}/top-tracks` — beperkt / `403`
- Bulk multi-get endpoints (`GET /v1/tracks?ids=...`, `GET /v1/albums?ids=...`, `GET /v1/artists?ids=...`, `GET /v1/shows?ids=...`, `GET /v1/episodes?ids=...`) — beperkt of verwijderd
- `GET /v1/markets` — beperkt / verwijderd
- `GET /v1/users/{id}` — beperkt / verwijderd
- Metadata-velden verwijderd: album record label, artist popularity & follower counts

> **Fallback in Deckify:** waar mogelijk gebruikt Deckify de **Spotify Desktop Client CDP-bridge** (`audio_backend == "spotify_client"`) of lokale SQLite-caches i.p.v. beperkte Web API endpoints.

---

## 4. Volledig overzicht per endpoint (max `limit` / batch + Deckify-gebruik)

Legenda status:
- **OK** — werkt in Development Mode (let op quota pool & rolling 30s window)
- **BEPERKT** — kan `403`/`404` geven in Development Mode; altijd `retryable: False` op `401`/`403`
- **DUUR** — veroorzaakt snel 429/24h quota-exhaustion als het in een loop wordt aangeroepen

### Playback & Connect (polling toegestaan maar zuinig)
| Method & Endpoint | Max `limit` / batch | Status | Deckify-aanroepen & richtlijn |
|---|---|---|---|
| `GET /me/player` | n.v.t. | OK | `polling.py`, `queue.py`, `resilience.py`, `soundtrack.py`. Enige endpoint dat periodiek gepolled mag worden. |
| `GET /me/player/devices` | n.v.t. | OK | `controls.py` — alleen on-demand / bij device-wissel, niet continu pollen. |
| `GET /me/player/queue` | n.v.t. | OK | `queue.py` — alleen bij openen Queue tab of na eigen playback-mutatie. |
| `GET /me/player/recently-played` | `limit` max **50** | OK | `catalog.py`, `discovery.py` (`limit=30`) — alleen on-demand / cached. |
| `PUT /me/player/play` | n.v.t. | OK | `controls.py`, `queue.py` — gebruikersactie. |
| `PUT /me/player/pause` | n.v.t. | OK | `controls.py`, `queue.py` — gebruikersactie. |
| `POST /me/player/next` / `previous` | n.v.t. | OK | `controls.py` — gebruikersactie. |
| `PUT /me/player/seek` | n.v.t. | OK | `controls.py` — debouncen bij scrubben! |
| `PUT /me/player/volume` | n.v.t. (0–100) | OK | `volume.py` — altijd debouncen/coalescen. |
| `PUT /me/player/shuffle` | n.v.t. | OK | `controls.py` — gebruikersactie. |
| `PUT /me/player/repeat` | n.v.t. | OK | `controls.py` — gebruikersactie. |
| `PUT /me/player` (transfer) | 1 device ID | OK | `controls.py` — gebruikersactie / startup. |
| `POST /me/player/queue` | 1 URI per call | OK | `queue.py` — gebruikersactie. |

### Library & Gebruiker (nooit continu pollen!)
| Method & Endpoint | Max `limit` / batch | Status | Deckify-aanroepen & richtlijn |
|---|---|---|---|
| `GET /me` | n.v.t. | OK | `playlists.py`, `oauth_server.py` — 1x per sessie cachen. |
| `GET /me/tracks` | `limit` max **50** | OK | `catalog.py`, `controls.py` — cachen; niet bij elke tabwissel volledig refetchen. |
| `PUT/DELETE /me/tracks` | max **50** IDs (single/batch) | OK | Like/unlike acties. |
| `GET /me/tracks/contains` | max **50** IDs | OK | TTL-cache verplicht in plugin state. |
| `GET /me/albums` | `limit` max **50** | OK | `catalog.py` — on-demand. |
| `GET /me/following?type=artist` | `limit` max **50** | OK | `catalog.py`, `discovery.py` — gepagineerd via `after` cursor; spaarzaam! |
| `GET /me/top/artists` / `tracks` | `limit` max **50** | OK | `discovery.py` — agressief cachen per `time_range`. |
| `GET /me/playlists` | `limit` max **50** | OK | `discovery.py`, `playlists.py` — pagineren met cache. |
| `GET /me/episodes` | `limit` max **50** | OK | `podcasts.py` — on-demand. |
| `GET /me/shows` | `limit` max **50** | OK | `podcasts.py` — on-demand. |

### Catalogus, Artiesten & Albums (grootste quota-gevaar!)
| Method & Endpoint | Max `limit` / batch | Status | Deckify-aanroepen & richtlijn |
|---|---|---|---|
| `GET /artists/{id}` | 1 artist | OK | `catalog.py` — cachen. |
| **`GET /artists/{id}/albums`** | `limit` max **50** | **DUUR** | `catalog.py`, `discovery.py`, `radio.py`. **Live 429 (`Retry-After: 73430s`) waargenomen!** Nooit ongelimiteerd over alle gevolgde artiesten loopen; Deckify begrenst `get_new_drops` tot **max 8 live calls per run** + **24u TTL** (`_NEW_DROPS_DEFAULT_TTL_S = 86400`), en `_fetch_new_releases_section` stopt direct bij `SpotifyRateLimitError`. |
| `GET /artists/{id}/top-tracks` | max 10 tracks | **BEPERKT** | `catalog.py` — kan `403` geven in Dev Mode; heeft fallback nodig. |
| `GET /albums/{id}` | 1 album | OK | `catalog.py` — cachen. |
| `GET /albums/{id}/tracks` | `limit` max **50** | OK | `catalog.py` — on-demand. |
| `GET /shows/{id}` | 1 show | OK | `podcasts.py` — on-demand. |
| `GET /shows/{id}/episodes` | `limit` max **50** | OK | `podcasts.py` — on-demand. |

### Playlists
| Method & Endpoint | Max `limit` / batch | Status | Deckify-aanroepen & richtlijn |
|---|---|---|---|
| `GET /playlists/{id}/items` (tracks) | `limit` max **100** (let op: sommige wrappers gebruiken 50) | OK (eigen/publiek); **BEPERKT** voor editorial | `playlists.py`, `offline.py` — check `snapshot_id` voor incremental sync. |
| `POST /playlists/{id}/items` | max **100** URIs | OK | `playlists.py` — mutatie. |
| `DELETE /playlists/{id}/items` | max **100** URIs | OK | `playlists.py` — mutatie. |
| `PUT /playlists/{id}/items` | reorder | OK | `playlists.py` — mutatie. |
| `POST /users/{id}/playlists` | 1 playlist | OK | `playlists.py` — mutatie. |

### Search & Browse (let op feb 2026 limieten!)
| Method & Endpoint | Max `limit` / batch | Status | Deckify-aanroepen & richtlijn |
|---|---|---|---|
| **`GET /search`** | `limit` max **10** in Dev Mode *(was 50!)*, default **5** *(was 20)* | OK | `discovery.py`, `catalog.py` — **nooit `limit > 10` meesturen in Dev Mode.** |
| `GET /browse/categories` | `limit` max **50** | **BEPERKT** | `discovery.py` — **live `HTTP 403 Forbidden` waargenomen!** Geeft nu direct `retryable: False`. |
| `GET /browse/categories/{id}/playlists` | `limit` max **50** | **BEPERKT** | `discovery.py` — deprecated voor Dev Mode (nov 2024); CDP-fallback gebruiken. |
| `GET /browse/new-releases` | `limit` max **50** | **BEPERKT** | `discovery.py` — beperkt in Dev Mode (feb 2026). |
| `GET /browse/featured-playlists` | — | **BEPERKT** | Verwijderd in Dev Mode (nov 2024). |

### Legacy / Deprecated (alleen Extended Quota Mode of eigen fallback)
| Method & Endpoint | Status | Deckify-beleid |
|---|---|---|
| `GET /recommendations` | **BEPERKT** (`403`/`404`) | Gebruik alternatieve seeds/search/CDP. |
| `GET /artists/{id}/related-artists` | **BEPERKT** (`403`/`404`) | Niet op vertrouwen in Dev Mode. |
| `GET /audio-features` | **BEPERKT** (`403`/`404`) | `audio_features.py` — cache + graceful opt-out. |
| `GET /audio-analysis/{id}` | **BEPERKT** (`403`/`404`) | Niet gebruiken. |
| Bulk multi-get (`/tracks`, `/albums`, `/artists` met `?ids=`) | **BEPERKT** | Gebruik waar nodig losse endpoints + lokale cache. |

---

## 5. Deckify's eigen beschermingslaag

| Component | Bestand | Huidige instelling |
|---|---|---|
| **Token-bucket pacer** | `py_modules/integrations/spotify/client.py` | Priority-aware (`PRIORITY_USER` vs `PRIORITY_BACKGROUND`, background timeout `2.0s`). |
| **In-flight GET dedup & TTL cache** | `py_modules/integrations/spotify/client.py` | Gelijktijdige identieke `GET` calls delen 1 request; mutaties (`PUT`/`POST`/`DELETE`) invaliden de cache. |
| **Circuit Breaker** | `py_modules/core/circuit_breaker.py` | 3-state (`closed` / `open` / `half_open`). `record_success()` negeert in-flight `200 OK` terwijl `open` cooldown nog loopt (`261220-ny6`). |
| **429 / close logging** | `py_modules/integrations/spotify/client.py` | Logt `WARNING` met `method`, `endpoint`, `retry_after`, `cooldown`, `failures` bij elke echte `429` (`261220-nuw`). Logt `INFO` wanneer breaker weer sluit. |
| **Caller rate-limit afhandeling** | `catalog.py`, `discovery.py`, `playlists.py`, `podcasts.py`, `controls.py`, `queue.py` | Vangen `SpotifyRateLimitError` af en retourneren `{ "ok": False, "error": ..., "rate_limited": True }` zonder 47x `[ERROR]` te spammen (`261220-nhw`). |
| **New Drops / Discovery cap** | `py_modules/domains/library/discovery.py` | `_NEW_DROPS_DEFAULT_TTL_S = 86400` (24u), `_NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN = 8`; `_fetch_new_releases_section` stopt direct bij `SpotifyRateLimitError` (`261220-o01`). |

---

## 6. Live waargenomen incidenten in Deckify (Steam Machine `deck@192.168.178.208`)

- **2026-12-20 (`GET artists/70Br15VVrsqFPeSvvgG5Jg/albums`):**
  `HTTP 429` met **`retry_after=73430.0s` (~20,4 uur)** — veroorzaakt door herhaalde `artists/{id}/albums` calls in Discovery/New Drops binnen de 24-uurs Development Mode quota pool.
- **2026-12-20 (`GET browse/categories`):**
  `HTTP 403 Forbidden` — nu direct afgehandeld met `retryable: False` zodat de frontend niet blijft retryen.

---

## 7. Checklist voor AI-agents bij nieuwe Spotify API-code

1. **Geen loops over gevolgde artiesten, albums of playlists** zonder harde per-run cap én persistente cache (min. 24u TTL voor artiesten/releases).
2. **Stuur nooit `limit > 10` naar `GET /search`** (feb 2026 Dev Mode limiet).
3. **Check `is_rate_limit_breaker_open()`** vóór elke optionele/background call en vóór `_ensure_token()`.
4. **Slik `SpotifyRateLimitError` nooit in met `except Exception: continue`** — direct `break`en of retourneren.
5. **Retourneer `retryable: False` bij HTTP `401` / `403`** op endpoints die in Development Mode geblokkeerd kunnen zijn.
6. **Alleen `GET /me/player` mag periodiek gepolled worden.** Library, playlists, queue en browse zijn strikt on-demand + cached.
7. **Gebruik de CDP-bridge of lokale cache als primaire bron** voor endpoints die in Development Mode beperkt zijn.
