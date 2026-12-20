---
phase: 41-playlist-studio-discovery-lyrics-podcasts
verified: "2026-12-15T06:51:00Z"
status: human_needed
score: 5/5 requirements verified
covered_files:
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-01-PLAN.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-01-SUMMARY.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-02-PLAN.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-02-SUMMARY.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-03-PLAN.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-03-SUMMARY.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-04-PLAN.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-04-SUMMARY.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-05-PLAN.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-05-SUMMARY.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-06-PLAN.md
  - .planning/phases/41-playlist-studio-discovery-lyrics-podcasts/41-06-SUMMARY.md
  - py_modules/contracts/library.py
  - py_modules/contracts/playback.py
  - py_modules/contracts/rpc.py
  - py_modules/contracts/settings.py
  - py_modules/core/migrations/__init__.py
  - py_modules/core/migrations/v4.py
  - py_modules/core/storage.py
  - py_modules/domains/library/audio_features.py
  - py_modules/domains/library/discovery.py
  - py_modules/domains/library/playlists.py
  - py_modules/domains/playback/polling.py
  - py_modules/integrations/spotify/client.py
  - py_modules/rpc/library_mixin.py
  - py_modules/rpc/playback_mixin.py
  - scripts/cdp-tests/21-phase41-studio.mjs
  - scripts/steam-cdp-verify.mjs
  - src/core/rpc/library.ts
  - src/core/rpcClient.ts
  - src/features/library/AudioFeaturesFilterModal.tsx
  - src/features/library/DiscoveryTab.tsx
  - src/features/library/LikedSongsTab.tsx
  - src/features/library/PlaylistCleanerModal.tsx
  - src/features/library/PlaylistsTab.tsx
  - src/features/library/TrackFilterSortBar.test.ts
  - src/features/playback/LyricsTab.tsx
  - src/features/playback/NowPlayingTab.tsx
  - src/features/settings/AppearanceHudCategory.tsx
  - src/features/settings/settingsRegistry.ts
  - src/i18n/locales/de.ts
  - src/i18n/locales/en.ts
  - src/i18n/locales/es.ts
  - src/i18n/locales/fr.ts
  - src/i18n/locales/ja.ts
  - src/i18n/locales/ko.ts
  - src/i18n/locales/nl.ts
  - src/i18n/locales/pt-BR.ts
  - src/i18n/locales/zh-CN.ts
  - src/shared/components/CollectionActionModal.tsx
  - src/shared/components/TrackFilterSortBar.tsx
  - tests/contract/test_plugin_api.py
  - tests/unit/test_audio_features.py
  - tests/unit/test_chapters_netease_lyrics.py
  - tests/unit/test_playlist_cleaner.py
  - tests/unit/test_smart_shuffle_new_drops.py
  - tests/unit/test_storage_v4.py
covered_digest: "v4:sha256:2725d9c98c0546b80ed76528cd86b7acc1c29050704f4e0b9300db4fd41fd077"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: "6/6 automated checks + live Steam Machine CDP & user visual verification passed"
  gaps_closed:
    - "Frontmatter/body status-inconsistentie opgelost (was status: passed terwijl human_verification niet leeg was)"
    - "covered_files en covered_digest toegevoegd via gsd-tools verification.fingerprint"
    - "Bundle budget (check:bundle) en Ruff E501 in tests/unit/test_playlist_cleaner.py zijn nu groen"
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Deploy en draai de live Steam Machine CDP-suite inclusief 21-phase41-studio.mjs"
    expected: "Geen flow-children='row'-attributen, geen directe i.scdn.co <img>-URL's, geen ongewenste OSK autofocus op zoek-/BPM-velden, en alle Phase 41 data-testid-elementen correct gerenderd (alleen read-only op echte playlists; LIB-01 mutaties uitsluitend op een eigen testplaylist)."
    why_human: "Vereist fysieke toegang tot de Steam Machine / Gamescope CEF CDP-poort 9229 en visuele/controller-controle."
audit_acknowledged:
  milestone: v0.9.0-beta.1
  at: 2026-12-15
  status: human_needed
---

# Fase 41: Playlist Studio, Discovery, Lyrics & Podcasts — Verificatierapport

**Fasedoel:** Lever Playlist Duplicate & Dead-Track Cleaner (`LIB-01`), in-playlist zoek-/sorteer-/filterbalk (`LIB-02`), BPM/Energy/Key-badges & filter (`LIB-03`), Smart Shuffle (24u geen herhaling) & Release Radar / New Drops (`LIB-04`), en podcast-afleveringshoofdstukken + NetEase `klyric`/`tlyric`-weergave (`LIB-05`).
**Geverifieerd:** 2026-12-15T06:51:00Z
**Status:** `human_needed`
**Herverificatie:** Ja — regeneratie met canonieke fingerprint (`v4:sha256`), gecorrigeerde frontmatter-status en actuele codebase-controle na modularisatie.

## Doelbereiking

### Waarneembare Truths / Vereisten

| # | Vereiste | Status | Bewijs in codebase |
| - | -------- | ------ | ------------------ |
| 1 | `LIB-01`: Playlist Duplicate & Dead-Track Cleaner (met bevestigingsmodal en eenmalige undo) | ✓ VERIFIED | SQLite v4-migratie in `py_modules/core/migrations/__init__.py` (`SCHEMA_VERSION = 4`) en `v4.py` (`playlist_cleaner_snapshots`); CRUD + atomaire `mark_cleaner_snapshot_restored` in `py_modules/core/storage.py:1308-1395`; `scan_playlist_issues` (`:1015`), `clean_playlist_tracks` (`:1232`), `undo_playlist_clean` (`:1339`) in `py_modules/domains/library/playlists.py`; `CollectionActionModal.tsx:257` begrenst `canCleanPlaylist = isPlaylist && collection.is_editable === true`; `<PlaylistCleanerModal />` gemonteerd in `PlaylistsTab.tsx:1505`. |
| 2 | `LIB-02`: In-playlist zoek-, sorteer- en filterbalk voor `PlaylistsTab` en `LikedSongsTab` | ✓ VERIFIED | Gedeeld component `src/shared/components/TrackFilterSortBar.tsx` met `getSessionTrackSort` / `setSessionTrackSort` en client-side filtering/sortering. Gemonteerd in `PlaylistsTab.tsx:950` (met sessie-state op `:1326-1327`) en `LikedSongsTab.tsx:287` (met sessie-state op `:167-168`). |
| 3 | `LIB-03`: BPM-, Energy- en Key-badges op `NowPlayingTab` plus tempo/energy-filter in playlists | ✓ VERIFIED | `py_modules/domains/library/audio_features.py` (`RECCOBEATS_CHUNK_SIZE = 40`, `RECCOBEATS_TIMEOUT_S = 5.0`, `format_musical_key`, `get_audio_features` met `audio_features_external_fallback` standaard `False`). `NowPlayingTab.tsx:109-182` en `:1231` roept `rpcClient.getAudioFeatures` aan en toont `audio-badge-bpm`, `audio-badge-energy`, `audio-badge-key`. `AudioFeaturesFilterModal` gemonteerd in `PlaylistsTab.tsx:1513` en `LikedSongsTab.tsx:356`. `AppearanceHudCategory.tsx:140-306` bevat `AudioFeaturesLyricsCard` (`id: "appearance-audio-features-lyrics"`). |
| 4 | `LIB-04`: Smart Shuffle (24u no-repeat) en Release Radar / New Drops voor gevolgde artiesten | ✓ VERIFIED | `smart_shuffle_playlist` met `replayed_count` in `py_modules/domains/library/playlists.py:1415-1491`; `get_new_drops_status`, `get_new_drops`, `refresh_new_drops` en `me/following`-paginering in `py_modules/domains/library/discovery.py:1136-1376`; `polling.py:350-352` registreert `storage.record_track_play`. UI: `smart-shuffle-btn` in `PlaylistsTab.tsx:681` en `LikedSongsTab.tsx:103`; `NewDropsSection` (`discovery-new-drops-section`, `new-drops-refresh-btn`) in `DiscoveryTab.tsx:808-978` gekoppeld via `rpcClient.getNewDrops` / `rpcClient.refreshNewDrops`. |
| 5 | `LIB-05`: Podcast-hoofdstukken op seekbar en NetEase `klyric`/`tlyric` zonder extra netwerkverzoeken | ✓ VERIFIED | `polling.py:419-420` zet `meta["description"]` uitsluitend binnen `if is_spoken:`. `py_modules/integrations/spotify/client.py:445-549` verwerkt `[deckify-klyric:...]` en `[deckify-tlyric:...]` zonder extra HTTP-calls. `NowPlayingTab.tsx:68, 234, 667, 1186, 1243` parst hoofdstukken en rendert `chapter-marker` en `PodcastChaptersSection`. `LyricsTab.tsx:18-31, 208, 222, 279` bevat `parseKlyric`, `parseTlyric`, `lyrics-karaoke-toggle`, `lyrics-translation-toggle` en `tlyric-line`. |

**Score:** 5/5 vereisten geverifieerd (`0` behavior-unverified in codebase; live Steam Machine CDP staat open voor menselijke/hardware-controle).

## Vereiste Artifacts & Key Links

- **Plan-artifactcontroles (`gsd-tools verify.artifacts`):** 6/6 plannen `all_passed: true` (`41-01`: 4/4, `41-02`: 7/7, `41-03`: 7/7, `41-04`: 5/5, `41-05`: 5/5, `41-06`: 2/2).
- **Plan key-links (`gsd-tools verify.key-links`):**
  - `41-01`, `41-02`, `41-03`, `41-04`, `41-06`: alle links `verified: true`.
  - `41-05`: 2 snake_case-patroonmatches gaven een false negative omdat de frontend gemodulariseerde camelCase-wrappers in `src/core/rpc/library.ts` (gere-exporteerd via `src/core/rpcClient.ts`) gebruikt:
    - `NowPlayingTab.tsx:124` → `rpcClient.getAudioFeatures([trackId], allowExternalFallback)` → `invokeOk("get_audio_features", ...)` (`src/core/rpc/library.ts:359-363`).
    - `DiscoveryTab.tsx:763, 780` → `rpcClient.refreshNewDrops(30)` / `rpcClient.getNewDrops(...)` → `invokeOk("refresh_new_drops" / "get_new_drops", ...)` (`src/core/rpc/library.ts:373-381`).
- **Backend RPC-pariteit:** Alle 7 Phase 41 RPC's staan in `py_modules/contracts/rpc.py:593-603`, zijn gedelegeerd via `py_modules/rpc/library_mixin.py:500-562` en `py_modules/rpc/playback_mixin.py:303-325`, en zijn 1:1 gewrapt in `src/core/rpc/library.ts:342-381`.
- **`SettingsV2` velden:** `lyrics_karaoke_enabled` (`True`), `lyrics_translation_enabled` (`False`), `audio_features_badges_enabled` (`True`), `audio_features_key_format`, `audio_features_external_fallback` (`False`) aanwezig in `py_modules/contracts/settings.py:189-199`.
- **i18n-dekking:** Alle 7 Phase 41 namespaces (`playlistCleaner`, `playlistFilter`, `audioFeatures`, `smartShuffle`, `newDrops`, `chapters`, `lyrics`) zijn aanwezig in `9/9` locales (`de`, `en`, `es`, `fr`, `ja`, `ko`, `nl`, `pt-BR`, `zh-CN`).
- **CDP-bundel:** `scripts/cdp-tests/21-phase41-studio.mjs` is gebundeld in `scripts/steam-cdp-verify.mjs:1898-2229`.

## Requirements Coverage

| Requirement | Bronplan(nen) | Beschrijving | Status | Bewijs |
| ----------- | ------------- | ------------ | ------ | ------ |
| `LIB-01` | `41-01`, `41-03`, `41-04`, `41-06` | Playlist Duplicate & Dead-Track Cleaner met bevestigingsmodal | ✓ SATISFIED | Zie tabel Waarneembare Truths #1 |
| `LIB-02` | `41-03`, `41-04`, `41-06` | In-playlist search, sort & filter voor `PlaylistsTab` en `LikedSongsTab` | ✓ SATISFIED | Zie tabel Waarneembare Truths #2 |
| `LIB-03` | `41-02`, `41-03`, `41-04`, `41-05`, `41-06` | BPM, Energy & Key badges + filter in playlists | ✓ SATISFIED | Zie tabel Waarneembare Truths #3 |
| `LIB-04` | `41-02`, `41-03`, `41-04`, `41-05`, `41-06` | Smart Shuffle (24u) & Release Radar / New Drops | ✓ SATISFIED | Zie tabel Waarneembare Truths #4 |
| `LIB-05` | `41-02`, `41-03`, `41-05`, `41-06` | Podcast chapters + NetEase `klyric`/`tlyric` zonder extra requests | ✓ SATISFIED | Zie tabel Waarneembare Truths #5 |

Geen verweesde vereisten: alle 5 ID's (`LIB-01` t/m `LIB-05`) uit `REQUIREMENTS.md` zijn in de Phase 41 plannen opgenomen en afgedekt.

## Geautomatiseerde Checks & Anti-Patterns

| Check | Commando | Resultaat |
| ----- | -------- | --------- |
| Contract-pariteit | `py -m pytest tests/contract/test_plugin_api.py -q` | **PASS** (`41 passed`) |
| Contract codegen-sync | `pnpm run codegen:check` | **PASS** (`0 drifted files`) |
| Bundle-budget | `pnpm run check:bundle` | **PASS** (`1661712` bytes <= `1835008` bytes / `1.75 MB`) |
| Ruff (`test_playlist_cleaner.py`) | `py -m ruff check tests/unit/test_playlist_cleaner.py` | **PASS** (`All checks passed!`) |
| Volledige Vitest-suite (deze sessie) | `vitest run` (reeds geverifieerd in sessie) | **PASS** (`65/65` bestanden) |
| Volledige Python unittest-suite (deze sessie) | `python -m unittest` (reeds geverifieerd in sessie) | **PASS** (`1232` tests, `0` failures) |
| `flow-children="row"`-scan (10 Phase 41 UI-bestanden) | PowerShell `Select-String` | **PASS** (`0` hits) |
| Debt-markers (`TBD`/`FIXME`/`XXX`) | PowerShell `Select-String` | **PASS** (`0` hits) |
| `autoFocus`-check | PowerShell `Select-String` | **PASS** (1 comment in `AudioFeaturesFilterModal.tsx:148`; 1 bestaand inline-rename veld in `PlaylistsTab.tsx:522`, niet het zoek-/BPM-veld) |

*Opmerking over `src/app/overlay/DeckifyOverlay.tsx`:* Een latere `git diff d4ec4cc..HEAD` toont wijzigingen door latere fases (`42-04`, `44-05`, `45.1-03`), niet door Fase 41.

## Menselijke Verificatie Vereist

### 1. Live Steam Machine CDP-run (`21-phase41-studio.mjs`)
- **Test:** Deploy de build naar de Steam Machine (`scripts/steam-machine-test.ps1 -Build`) en voer de gebundelde CDP-suite (`scripts/steam-cdp-verify.mjs`) uit inclusief `21-phase41-studio.mjs` (strikt read-only op echte playlists; test `LIB-01` mutaties uitsluitend op een eigen testplaylist).
- **Verwacht:** Nul `flow-children="row"`-attributen, nul directe `https://i.scdn.co/` `<img>`-URL's, geen ongewenste OSK autofocus op zoek-/BPM-velden, en alle Phase 41 `data-testid`-elementen correct gerenderd op TV/controller.
- **Waarom menselijk:** Vereist live toegang tot Steam Machine / Gamescope CEF CDP-poort `9229` en visuele/controller-controle.

---

_Verified: 2026-12-15T06:51:00Z_
_Verifier: gsd-verifier_
