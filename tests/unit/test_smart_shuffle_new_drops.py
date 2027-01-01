"""Wave 0 unit tests for LIB-04 Smart Shuffle + New Drops pagination/caching."""

from __future__ import annotations

import asyncio
import time
from datetime import date, timedelta
from unittest.mock import AsyncMock, patch

from py_modules.core.storage import StorageService
from py_modules.domains.library.discovery import (
    _is_within_last_n_days,
    get_new_drops,
    get_new_drops_status,
)
from py_modules.domains.library.playlists import smart_shuffle_playlist
from py_modules.integrations.spotify.client import PRIORITY_BACKGROUND, SpotifyRateLimitError


class _FakePlugin:
    def __init__(self, storage: StorageService, token: str = "tok") -> None:
        self._storage = storage
        self._token = token

    async def _ensure_token(self) -> str:
        return self._token


def _run(coro):
    return asyncio.run(coro)


def test_is_within_last_n_days_precisions() -> None:
    today = date(2026, 12, 13)
    # Day precision
    assert _is_within_last_n_days((today - timedelta(days=5)).isoformat(), "day", days=30, today=today) is True
    assert _is_within_last_n_days((today - timedelta(days=30)).isoformat(), "day", days=30, today=today) is True
    assert _is_within_last_n_days((today - timedelta(days=31)).isoformat(), "day", days=30, today=today) is False
    # Month precision
    assert _is_within_last_n_days("2026-12", "month", days=30, today=today) is True
    assert _is_within_last_n_days("2026-11", "month", days=30, today=today) is True
    assert _is_within_last_n_days("2026-10", "month", days=30, today=today) is False
    # Year precision: only treated as recent in January so year-only releases from Jan don't spam Dec
    assert _is_within_last_n_days("2026", "year", days=30, today=today) is False
    assert _is_within_last_n_days("2025", "year", days=30, today=today) is False
    # Malformed / empty
    assert _is_within_last_n_days("", "day", days=30, today=today) is False
    assert _is_within_last_n_days("not-a-date", "day", days=30, today=today) is False


def test_new_drops_paginates_all_followed_artists_no_hard_cap(tmp_path) -> None:
    store = StorageService(str(tmp_path / "drops.db"))
    plugin = _FakePlugin(store)
    recent_date = (date.today() - timedelta(days=3)).isoformat()
    old_date = (date.today() - timedelta(days=45)).isoformat()

    artist_pages = [
        {
            "artists": {
                "items": [{"id": f"artist{i}", "name": f"Artist {i}"} for i in range(50)],
                "cursors": {"after": "cursor50"},
            }
        },
        {
            "artists": {
                "items": [{"id": f"artist{i}", "name": f"Artist {i}"} for i in range(50, 75)],
                "cursors": {},
            }
        },
    ]
    fetched_albums: list[str] = []
    priorities_seen: list[int | None] = []

    def _fake_api(endpoint, token, method="GET", params=None, body=None, priority=None):
        priorities_seen.append(priority)
        if endpoint == "me/following":
            if not (params or {}).get("after"):
                return artist_pages[0]
            return artist_pages[1]
        if endpoint.startswith("artists/") and endpoint.endswith("/albums"):
            aid = endpoint.split("/")[1]
            fetched_albums.append(aid)
            if aid == "artist74":
                return {
                    "items": [
                        {
                            "id": "alb_recent",
                            "name": "Fresh Drop",
                            "artists": [{"name": "Artist 74"}],
                            "release_date": recent_date,
                            "release_date_precision": "day",
                            "album_type": "single",
                            "images": [],
                        },
                        {
                            "id": "alb_old",
                            "name": "Old Drop",
                            "artists": [{"name": "Artist 74"}],
                            "release_date": old_date,
                            "release_date_precision": "day",
                            "album_type": "album",
                            "images": [],
                        },
                    ]
                }
            return {"items": []}
        raise AssertionError(f"Unexpected endpoint: {endpoint}")

    with (
        patch("py_modules.domains.library.discovery._spotify_api_request", side_effect=_fake_api),
        patch("py_modules.domains.library.discovery.is_rate_limit_breaker_open", return_value=False),
    ):
        res = _run(get_new_drops(plugin))

    assert res["ok"] is True
    assert res["status"]["total"] == 75
    # Capped at _NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN (8) per quick task 261220-o01 to prevent 429 bursts
    assert res["status"]["checked"] == 8
    assert res["status"]["rate_limited"] is False
    assert res["status"]["scanning"] is False
    assert len(fetched_albums) == 8
    assert all(p == PRIORITY_BACKGROUND for p in priorities_seen)
    assert [r["id"] for r in res["releases"]] == []

    # Second call should hit 6h SQLite cache and skip all album fetches
    album_calls_second: list[str] = []

    def _fake_api_cached(endpoint, token, method="GET", params=None, body=None, priority=None):
        if endpoint == "me/following":
            return artist_pages[0] if not (params or {}).get("after") else artist_pages[1]
        album_calls_second.append(endpoint)
        return {"items": []}

    with (
        patch("py_modules.domains.library.discovery._spotify_api_request", side_effect=_fake_api_cached),
        patch("py_modules.domains.library.discovery.is_rate_limit_breaker_open", return_value=False),
    ):
        res2 = _run(get_new_drops(plugin))

    assert res2["ok"] is True
    # Second call advances the incremental window (next 8 artists) under the 429-safe batch cap
    assert len(album_calls_second) == 8
    assert res2["status"]["checked"] == 16
    assert get_new_drops_status(store.get_active_profile_id())["total"] == 75


def test_new_drops_429_stops_early_and_preserves_cached_releases(tmp_path) -> None:
    store = StorageService(str(tmp_path / "drops_rl.db"))
    plugin = _FakePlugin(store)
    recent_date = (date.today() - timedelta(days=2)).isoformat()
    store.upsert_artist_releases(
        "artist0",
        "Cached Artist",
        [
            {
                "id": "alb_cached",
                "name": "Cached Release",
                "artist": "Cached Artist",
                "release_date": recent_date,
                "release_date_precision": "day",
            }
        ],
    )

    def _fake_api(endpoint, token, method="GET", params=None, body=None, priority=None):
        if endpoint == "me/following":
            return {
                "artists": {
                    "items": [
                        {"id": "artist0", "name": "Cached Artist"},
                        {"id": "artist1", "name": "Rate Limited Artist"},
                    ],
                    "cursors": {},
                }
            }
        raise SpotifyRateLimitError("429 Too Many Requests", retry_after=10.0)

    with (
        patch("py_modules.domains.library.discovery._spotify_api_request", side_effect=_fake_api),
        patch("py_modules.domains.library.discovery.is_rate_limit_breaker_open", return_value=False),
    ):
        res = _run(get_new_drops(plugin))

    assert res["ok"] is True
    assert res["status"]["rate_limited"] is True
    assert res["status"]["checked"] == 1
    assert res["status"]["total"] == 2
    assert [r["id"] for r in res["releases"]] == ["alb_cached"]


def test_smart_shuffle_24h_exclusion_oldest_first_and_profile_isolation(tmp_path) -> None:
    store = StorageService(str(tmp_path / "shuffle.db"))
    uris = [f"spotify:track:t{i}" for i in range(4)]
    now = time.time()

    # Profile A played t0 (2h ago) and t1 (1h ago)
    store.set_active_profile_id("profile_a")
    store.record_track_play("t0", "spotify:track:t0", played_at=now - 7200)
    store.record_track_play("t1", "spotify:track:t1", played_at=now - 3600)

    # Profile B played t2 (1h ago) — must not affect profile A
    store.set_active_profile_id("profile_b")
    store.record_track_play("t2", "spotify:track:t2", played_at=now - 3600)

    store.set_active_profile_id("profile_a")
    plugin = _FakePlugin(store)
    with patch("py_modules.domains.library.playlists.get_active_storage", return_value=store):
        res = _run(smart_shuffle_playlist(plugin, "pl1", track_uris=uris, window_s=86400, play=False))

    assert res["ok"] is True
    assert res["fresh_count"] == 2
    assert res["replayed_count"] == 2
    assert set(res["uris"][:2]) == {"spotify:track:t2", "spotify:track:t3"}
    # Recent fallback must be oldest-first: t0 (2h ago) before t1 (1h ago)
    assert res["uris"][2:] == ["spotify:track:t0", "spotify:track:t1"]

    # Profile B should see t0, t1, t3 as fresh
    store.set_active_profile_id("profile_b")
    with patch("py_modules.domains.library.playlists.get_active_storage", return_value=store):
        res_b = _run(smart_shuffle_playlist(plugin, "pl1", track_uris=uris, window_s=86400, play=False))

    assert res_b["fresh_count"] == 3
    assert res_b["replayed_count"] == 1
    assert res_b["uris"][-1] == "spotify:track:t2"


def test_polling_records_play_history_on_track_change(tmp_path) -> None:
    from py_modules.domains.playback import polling

    store = StorageService(str(tmp_path / "poll.db"))

    class _PollHost:
        _storage = store
        _poll_track_id = None
        _poll_play_state = None
        _poll_progress_ms = 0
        _poll_duration_ms = 0
        _poll_updated_at = 0.0
        _poll_volume = None
        _context_uri = ""
        _shuffle_state = False
        _repeat_state = "off"
        _active_device = None
        _settings = {"audio_backend": "librespot"}
        _is_liked = False
        _track_meta = None
        _last_event = None
        _last_media_is_spoken = False
        _playback_speed = 1.0
        _ai_dj_active = False
        _ai_dj_speaking = False

        def _is_spotify_client_running(self) -> bool:
            return False

        async def _ensure_token(self) -> str:
            return "tok"

        async def _check_tracks_liked(self, token: str, ids: list[str]) -> dict[str, bool]:
            return {i: False for i in ids}

        async def _maybe_trigger_local_crossfade(self, *args, **kwargs) -> None:
            return None

    host = _PollHost()
    payload = {
        "is_playing": True,
        "progress_ms": 1000,
        "currently_playing_type": "track",
        "item": {
            "id": "trackabc123",
            "uri": "spotify:track:trackabc123",
            "name": "Test Song",
            "type": "track",
            "duration_ms": 200000,
            "artists": [{"id": "art1", "name": "Test Artist"}],
            "album": {"id": "alb1", "name": "Test Album", "images": []},
        },
        "device": {"id": "dev1", "name": "Deckify", "type": "Speaker", "volume_percent": 50},
    }

    async def _fake_exec(fn, *args, **kwargs):
        if "<lambda>" in getattr(fn, "__name__", ""):
            fn(*args, **kwargs)
        return payload

    with (
        patch(
            "py_modules.domains.playback.polling._m",
            side_effect=lambda name, default: _fake_exec if name == "_exec" else default,
        ),
        patch("py_modules.domains.playback.polling.is_rate_limit_breaker_open", return_value=False),
        patch("py_modules.domains.playback.polling.decky.emit", new_callable=AsyncMock),
    ):
        _run(polling._poll_playback(host))

    hist = store.get_recent_play_history(["spotify:track:trackabc123"], window_s=3600)
    assert "spotify:track:trackabc123" in hist
