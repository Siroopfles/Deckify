---
phase: 41-playlist-studio-discovery-lyrics-podcasts
plan: 02
status: complete
subsystem: library-discovery-lyrics-podcasts-backend
tags: [audio-features, camelot, reccobeats, new-drops, smart-shuffle, play-history, podcast-description, netease, klyric, tlyric]
dependency_graph:
  requires:
    - sqlite-schema-v4
    - smart-shuffle-backend
  provides:
    - audio-features-waterfall
    - musical-key-camelot-formatter
    - new-drops-incremental-scanner
    - polling-play-history-hook
    - polling-podcast-description-forwarding
    - netease-klyric-tlyric-cache
  affects:
    - py_modules/domains/library/audio_features.py
    - py_modules/domains/library/discovery.py
    - py_modules/domains/playback/polling.py
    - py_modules/integrations/spotify/client.py
requirements:
  - LIB-03
  - LIB-04
  - LIB-05
tech_stack:
  added: []
  patterns:
    - sqlite-spotify-reccobeats-waterfall
    - cursor-paginated-background-token-bucket-scanner
    - zero-extra-request-netease-klyric-tlyric-extraction
    - json-validated-lrc-metadata-tags
files_modified:
  - py_modules/domains/library/audio_features.py
  - py_modules/domains/library/discovery.py
  - py_modules/domains/playback/polling.py
  - py_modules/integrations/spotify/client.py
  - tests/unit/test_audio_features.py
  - tests/unit/test_smart_shuffle_new_drops.py
  - tests/unit/test_chapters_netease_lyrics.py
decisions:
  - "Avoid caching negative audio_features entries when Spotify returns HTTP 403 while external fallback is disabled, so enabling ReccoBeats later populates them immediately."
  - "Use polling._m patching in polling unit tests because earlier tests in the full pytest suite import main into sys.modules."
  - "Reused the existing NetEase lv=-1&kv=-1&tv=-1&rv=-1 response with zero extra HTTP requests and persisted klyric/tlyric via JSON-validated [deckify-klyric:...] and [deckify-tlyric:...] .lrc tags."
metrics:
  duration: "~10m"
  completed: "2026-12-13"
commits: 3
plan_head_before: "75a5176a92074ad6bededa146ceb714acf2c9c5e"
plan_head_after: "6e39c882cce273c8a5d0b1c81755815520baeb1d"
actuals:
  tasks: 3
  commits: 3
requirements_completed:
  - LIB-03
  - LIB-04
  - LIB-05
---

# Phase 41 Plan 02: Audio Features, New Drops, Podcast Chapters & NetEase Lyrics Summary

Implemented the pure-stdlib backend services for `LIB-03` (SQLite → Spotify → optional ReccoBeats audio-features waterfall with standard/Camelot key formatting), `LIB-04` (incremental New Drops scanner across all followed artists with 6h SQLite caching + `polling.py` `play_history` recording hook), and `LIB-05` (spoken-content `description` forwarding in `polling.py` + zero-extra-request NetEase `klyric`/`tlyric` extraction and `.lrc` cache persistence), along with all three Wave 0 test suites.

## Tasks Completed

| Task | Description | Commit | Key Files |
|------|-------------|--------|-----------|
| 1 | `audio_features.py` waterfall & Key/Camelot mapper (`LIB-03`) + Wave 0 tests | `5c7b2f7` | `py_modules/domains/library/audio_features.py`, `tests/unit/test_audio_features.py` |
| 2 | Incremental New Drops scanner in `discovery.py` + `play_history` hook in `polling.py` (`LIB-04`) + Wave 0 tests | `f931624` | `py_modules/domains/library/discovery.py`, `py_modules/domains/playback/polling.py`, `tests/unit/test_smart_shuffle_new_drops.py` |
| 3 | Podcast `description` forwarding in `polling.py` + NetEase `klyric`/`tlyric` extraction & `.lrc` cache (`LIB-05`) + Wave 0 tests | `6e39c88` | `py_modules/domains/playback/polling.py`, `py_modules/integrations/spotify/client.py`, `tests/unit/test_chapters_netease_lyrics.py` |

## What Was Built

### Audio Features Waterfall & Key/Camelot Mapping (`py_modules/domains/library/audio_features.py`)
- `format_musical_key(pitch_class, mode, notation="standard")` mapping all 12 pitch classes and both major/minor modes to standard names (e.g. `E maj`) and Camelot notation (e.g. `12B`).
- `get_audio_features(track_ids, allow_external_fallback=None, ...)`:
  - Deduplicates and validates Spotify track IDs against `^[A-Za-z0-9]{15,30}$` (stripping `spotify:track:` prefixes when present).
  - Checks SQLite `audio_features_cache` first, honoring the 24h negative-cache TTL for `found=False`.
  - Queries Spotify `GET /v1/audio-features` in chunks of ≤100 with `PRIORITY_BACKGROUND`; handles HTTP 403 silently without tripping the circuit breaker.
  - Queries constant URL `https://api.reccobeats.com/v1/audio-features` (`# nosec B310`, `timeout=5.0`) in chunks of ≤40 ONLY when `audio_features_external_fallback` is explicitly enabled (default `False`), extracting the Spotify track ID from `content[].href` rather than ReccoBeats' UUID `id`.
  - Returns `{ok: True, features: {}, ...}` gracefully when all sources fail.

### Incremental New Drops Scanner & Play History Hook (`py_modules/domains/library/discovery.py`, `py_modules/domains/playback/polling.py`)
- Added `_is_within_last_n_days` supporting `day`, `month`, and `year` `release_date_precision`, `get_new_drops_status`, `get_new_drops`, and `refresh_new_drops`.
- Paginates all followed artists via `GET me/following?type=artist&limit=50` using `cursors.after` with no hard cap and `PRIORITY_BACKGROUND`.
- Checks 6-hour SQLite `artist_releases_cache` per `(profile_id, artist_id)` and only fetches stale/missing artists.
- Stops cleanly on HTTP 429, `SpotifyRateLimitError`, or open `spotify_api` circuit breaker, preserving cached releases and reporting `{scanning, checked, total, rate_limited, updated_at}`.
- Added defensive `storage.record_track_play(track_id=..., track_uri=...)` hook inside `polling.py` on track changes so Smart Shuffle tracks history across both `librespot` and official Spotify client.

### Podcast Description Forwarding & NetEase `klyric`/`tlyric` (`py_modules/domains/playback/polling.py`, `py_modules/integrations/spotify/client.py`)
- Inside `if is_spoken:` in `polling.py`, extracts `description` (with `html_description` fallback) and includes `meta["description"]` while omitting it on normal music tracks.
- Extended `_fetch_netease_lyrics` to extract `klyric` and `tlyric` directly from the existing `lv=-1&kv=-1&tv=-1&rv=-1` response (**0 extra network requests**).
- Extended `_format_lrc_content`, `_parse_lrc_content`, `_put_cached_lyrics`, and `_fetch_lyrics_sync` to serialize, parse, and validate `[deckify-klyric:<json>]` and `[deckify-tlyric:<json>]` tags with `isinstance(decoded, str)` checks and backwards compatibility for legacy `.lrc` files.

## Verification

- `py -m pytest tests/unit/test_audio_features.py tests/unit/test_smart_shuffle_new_drops.py tests/unit/test_chapters_netease_lyrics.py -x` — **13 passed**
- `py -m ruff check py_modules/domains/library/audio_features.py py_modules/domains/library/discovery.py py_modules/domains/playback/polling.py py_modules/integrations/spotify/client.py tests/unit/test_audio_features.py tests/unit/test_smart_shuffle_new_drops.py tests/unit/test_chapters_netease_lyrics.py` — **All checks passed!**
- Pre-commit hooks (`gitleaks`, `bandit`, full pytest suite) on final commit `6e39c88` — **995 passed, 11 skipped, 0 failed**

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated Smart Shuffle test assertion key from `recent_count` to `replayed_count`**
- **Found during:** Task 2 targeted pytest run
- **Issue:** `smart_shuffle_playlist` (from Plan 41-01) returns `replayed_count` rather than `recent_count`.
- **Fix:** Updated assertions in `tests/unit/test_smart_shuffle_new_drops.py`.
- **Commit:** `f931624`

**2. [Rule 1 - Bug] Patched `polling._m` in `test_polling_records_play_history_on_track_change`**
- **Found during:** Task 2 pre-commit full pytest run (`task-52`)
- **Issue:** When earlier tests imported `main` into `sys.modules`, `polling._m("_spotify_api_request", ...)` resolved `main._spotify_api_request` instead of the patched `polling._spotify_api_request`.
- **Fix:** Patched `polling._m` to intercept `_exec` cleanly regardless of test execution order.
- **Commit:** `f931624`

## Known Stubs

None.

## Self-Check: PASSED

- `py_modules/domains/library/audio_features.py`: exists and committed (`5c7b2f7`)
- `py_modules/domains/library/discovery.py`: updated and committed (`f931624`)
- `py_modules/domains/playback/polling.py`: updated and committed (`f931624`, `6e39c88`)
- `py_modules/integrations/spotify/client.py`: updated and committed (`6e39c88`)
- `tests/unit/test_audio_features.py`: exists and committed (`5c7b2f7`)
- `tests/unit/test_smart_shuffle_new_drops.py`: exists and committed (`f931624`)
- `tests/unit/test_chapters_netease_lyrics.py`: exists and committed (`6e39c88`)
- Unrelated Phase 40 working-tree files left untouched.
