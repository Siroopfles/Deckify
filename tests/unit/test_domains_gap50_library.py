"""Targeted coverage-gap tests for py_modules/domains/library/* (Phase 50)."""

import asyncio
import email.message
import io
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.domains.library import (
    audio_features,
    catalog,
    discovery,
    discovery_mixes,
    discovery_releases,
    jam,
    offline,
    playlists,
    playlists_cleaner,
    playlists_crud,
    podcasts,
)
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_err(code: int, body: str = '{"error":{"message":"err"}}') -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        url="https://api.spotify.com/v1/test",
        code=code,
        msg=f"HTTP {code}",
        hdrs=email.message.Message(),
        fp=io.BytesIO(body.encode("utf-8")),
    )


async def _inline_exec(fn, *args, **kwargs):
    return fn(*args, **kwargs)


def _plugin(**overrides) -> SimpleNamespace:
    base = {
        "_settings": {"audio_backend": "librespot"},
        "_ensure_token": AsyncMock(return_value="tok"),
        "_annotate_tracks_liked": AsyncMock(),
        "_liked_cache": {},
        "_spotify_client_process": None,
        "_process": None,
        "_storage": None,
    }
    base.update(overrides)
    return SimpleNamespace(**base)


# ---------------------------------------------------------------------------
# audio_features.py
# ---------------------------------------------------------------------------


def test_audio_features_store_without_cache_method(monkeypatch):
    monkeypatch.setattr(audio_features, "_fetch_reccobeats_chunk", lambda *a, **kw: {})
    res = audio_features.get_audio_features(["3n3Ppam7vgaVa1iaRUc9Lp"], storage=SimpleNamespace())
    assert isinstance(res, dict)


# ---------------------------------------------------------------------------
# catalog.py
# ---------------------------------------------------------------------------


def test_catalog_get_followed_artists_empty_page(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(catalog, "_exec", _inline_exec)
    monkeypatch.setattr(catalog, "_spotify_api_request", lambda *a, **kw: {"artists": {"items": []}})
    res = asyncio.run(catalog.get_followed_artists(plugin))
    assert res["ok"] is True
    assert res["artists"] == []


def test_catalog_get_artist_top_tracks_invalid_id():
    plugin = _plugin()
    res = asyncio.run(catalog.get_artist_top_tracks(plugin, ""))
    assert res == {"ok": False, "error": "Invalid artist_id"}


def test_catalog_get_recently_played_rate_limited(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(catalog, "_exec", _inline_exec)
    monkeypatch.setattr(
        catalog,
        "_spotify_api_request",
        MagicMock(side_effect=SpotifyRateLimitError("429")),
    )
    res = asyncio.run(catalog.get_recently_played(plugin))
    assert res["ok"] is False
    assert res["rate_limited"] is True


# ---------------------------------------------------------------------------
# discovery.py
# ---------------------------------------------------------------------------


def test_discovery_profile_key_and_cache_isolation():
    plugin = _plugin(_settings={"active_account_id": "acct_42"})
    assert discovery._get_discovery_profile_key(plugin) == "acct_42"
    assert discovery._read_profile_discovery_cache("not-a-dict", "acct_42") == {}
    assert discovery._read_profile_discovery_cache({"profile_id": "other", "mixes": [1]}, "acct_42") == {}


def test_discovery_search_and_recommendations_rate_limited(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(discovery, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "is_rate_limit_breaker_open", lambda: False)
    monkeypatch.setattr(
        discovery,
        "_spotify_api_request",
        MagicMock(side_effect=SpotifyRateLimitError("rate limited")),
    )
    s_res = asyncio.run(discovery.search_spotify(plugin, "test query"))
    assert s_res["ok"] is False
    assert s_res["rate_limited"] is True

    r_res = asyncio.run(discovery.get_track_recommendations(plugin, "3n3Ppam7vgaVa1iaRUc9Lp"))
    assert r_res["ok"] is False
    assert r_res["rate_limited"] is True


# ---------------------------------------------------------------------------
# discovery_mixes.py
# ---------------------------------------------------------------------------


def test_discovery_mixes_fetch_edge_cases(monkeypatch):
    plugin = _plugin(_settings={"audio_backend": "spotify_client"})
    monkeypatch.setattr(discovery_mixes, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "is_rate_limit_breaker_open", lambda: False)
    monkeypatch.setattr(discovery, "cdp_fetch_discovery_mixes", MagicMock(side_effect=RuntimeError("cdp down")))
    monkeypatch.setattr(
        discovery,
        "_spotify_api_request",
        lambda ep, *a, **kw: {
            "items": [
                {"id": "custom1", "uri": "spotify:playlist:custom1", "name": "My Gym List", "owner": {"id": "user1"}},
                {
                    "id": "dm1",
                    "uri": "spotify:playlist:dm1",
                    "name": "Daily Mix 1",
                    "owner": {"id": "spotify"},
                    "description": "Made for you",
                },
            ]
        },
    )
    cached_mix = {
        "id": "dm1",
        "uri": "spotify:playlist:dm1",
        "name": "Daily Mix 1",
        "owner_id": "spotify",
        "tracks": [{"uri": "spotify:track:1", "id": "1"}],
    }
    monkeypatch.setattr(
        discovery_mixes,
        "_load_profile_discovery_mixes_cache",
        AsyncMock(return_value={"mixes": ["bad-entry", cached_mix], "blends": [], "dj": {"uri": "spotify:dj:1"}}),
    )
    monkeypatch.setattr(
        discovery_mixes,
        "_save_profile_discovery_mixes_cache",
        AsyncMock(),
    )
    monkeypatch.setattr(discovery, "cdp_get_playlist_tracks", MagicMock(side_effect=RuntimeError("prefetch fail")))

    res = asyncio.run(discovery_mixes._fetch_made_for_you_section(plugin, "tok"))
    assert isinstance(res, dict)
    assert any(m.get("id") == "dm1" for m in res.get("made_for_you", []))


def test_discovery_mixes_me_playlists_failure_logs(monkeypatch):
    plugin = _plugin(_settings={"audio_backend": "librespot"})
    monkeypatch.setattr(discovery_mixes, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "is_rate_limit_breaker_open", lambda: False)
    monkeypatch.setattr(discovery, "_spotify_api_request", MagicMock(side_effect=RuntimeError("api down")))
    monkeypatch.setattr(
        discovery_mixes,
        "_load_profile_discovery_mixes_cache",
        AsyncMock(return_value={"mixes": [], "blends": [], "dj": {"uri": "spotify:dj:1", "name": "DJ"}}),
    )
    res = asyncio.run(discovery_mixes._fetch_made_for_you_section(plugin, "tok"))
    assert res.get("dj") is not None


def test_discovery_mixes_fallback_breaker_and_album_limit(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(discovery_mixes, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "is_rate_limit_breaker_open", lambda: True)
    recent_items = [
        {
            "context": None,
            "track": {
                "id": f"t{i}",
                "artists": [{"name": "Art"}],
                "album": {"uri": f"spotify:album:a{i}", "name": f"Album {i}", "images": []},
            },
        }
        for i in range(15)
    ]
    monkeypatch.setattr(discovery, "_spotify_api_request", lambda *a, **kw: {"items": recent_items})
    res = asyncio.run(discovery_mixes._fetch_made_for_you_section("tok", plugin=plugin))
    assert isinstance(res, dict)


def test_discovery_mixes_helpers_delegate(monkeypatch):
    monkeypatch.setattr(discovery, "cdp_fetch_discovery_mixes", lambda: {"ok": True})
    monkeypatch.setattr(discovery, "cdp_search", lambda *a: {"ok": True})
    monkeypatch.setattr(discovery, "cdp_get_playlist_tracks", lambda *a: {"ok": True})
    monkeypatch.setattr(discovery, "_spotify_api_request", lambda *a: {"ok": True})
    assert discovery_mixes.cdp_fetch_discovery_mixes() == {"ok": True}
    assert discovery_mixes.cdp_search("q") == {"ok": True}
    assert discovery_mixes.cdp_get_playlist_tracks("p1") == {"ok": True}
    assert discovery_mixes._spotify_api_request("me") == {"ok": True}
    assert discovery_mixes._get_discovery_profile_key(_plugin(_settings={"active_account_id": "u1"})) == "u1"


# ---------------------------------------------------------------------------
# discovery_releases.py
# ---------------------------------------------------------------------------


def test_discovery_releases_browse_categories_rate_limited(monkeypatch):
    plugin = _plugin(_settings={"audio_backend": "librespot"})
    monkeypatch.setattr(discovery_releases, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "is_rate_limit_breaker_open", lambda: False)
    monkeypatch.setattr(
        discovery,
        "_spotify_api_request",
        MagicMock(side_effect=SpotifyRateLimitError("429")),
    )
    res = asyncio.run(discovery_releases.get_search_browse_categories(plugin))
    assert res["ok"] is True
    assert res["rate_limited"] is True
    assert res["categories"] == []


def test_discovery_releases_helpers_delegate(monkeypatch):
    monkeypatch.setattr(discovery, "cdp_fetch_browse_categories", lambda: [])
    monkeypatch.setattr(discovery, "cdp_fetch_category_playlists", lambda cid: [])
    monkeypatch.setattr(discovery, "_spotify_api_request", lambda *a: {})
    assert discovery_releases.cdp_fetch_browse_categories() == []
    assert discovery_releases.cdp_fetch_category_playlists("pop") == []
    assert discovery_releases._spotify_api_request("me") == {}
    assert discovery_releases._get_discovery_profile_key(_plugin(_settings={"active_account_id": "u2"})) == "u2"


def test_discovery_releases_new_drops_breaker_and_429(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(discovery_releases, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "is_rate_limit_breaker_open", lambda: False)
    monkeypatch.setattr(discovery_releases, "get_active_storage", lambda: None)

    def fake_api(ep, *a, **kw):
        if ep == "me/following":
            raise SpotifyRateLimitError("429 following")
        return {"items": []}

    monkeypatch.setattr(discovery, "_spotify_api_request", fake_api)
    res = asyncio.run(discovery_releases.get_new_drops(plugin, force_refresh=True))
    assert isinstance(res, dict)
    assert res.get("status", {}).get("rate_limited") is True or res.get("rate_limited") is True


def test_discovery_releases_new_drops_dedup_and_429_albums(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(discovery_releases, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "_exec", _inline_exec)
    monkeypatch.setattr(discovery, "is_rate_limit_breaker_open", lambda: False)
    storage = SimpleNamespace(
        get_active_profile_id=lambda: "default",
        get_all_cached_artist_releases=lambda: {
            "a1": {
                "releases": [
                    "not-a-dict",
                    {"id": "", "name": "skip"},
                    {"id": "alb1", "name": "Alb1", "release_date": "2026-12-20"},
                    {"id": "alb1", "name": "Alb1 dup", "release_date": "2026-12-20"},
                ]
            }
        },
        upsert_artist_releases=MagicMock(),
    )
    monkeypatch.setattr(discovery_releases, "get_active_storage", lambda: storage)

    def fake_api(ep, *a, **kw):
        if ep == "me/following":
            return {"artists": {"items": [{"id": "a2", "name": "Artist 2"}], "cursors": {}}}
        raise _http_err(429)

    monkeypatch.setattr(discovery, "_spotify_api_request", fake_api)
    res = asyncio.run(discovery_releases.get_new_drops(plugin, force_refresh=True))
    assert isinstance(res, dict)
    assert res.get("status", {}).get("rate_limited") is True or res.get("rate_limited") is True


# ---------------------------------------------------------------------------
# jam.py
# ---------------------------------------------------------------------------


def test_jam_feature_disabled(monkeypatch):
    monkeypatch.setattr(jam, "is_feature_enabled", lambda ctx, feat: False)
    plugin = _plugin()
    assert asyncio.run(jam.start_spotify_jam(plugin))["ok"] is False
    assert asyncio.run(jam.get_jam_status(plugin))["ok"] is False
    assert asyncio.run(jam.end_spotify_jam(plugin))["ok"] is False


def test_jam_retry_and_invalid_responses(monkeypatch):
    monkeypatch.setattr(jam, "is_feature_enabled", lambda ctx, feat: True)
    monkeypatch.setattr(jam, "_exec", _inline_exec)
    monkeypatch.setattr(jam.cdp_client, "wait_for_cdp_ready", lambda timeout=6.0: True)
    plugin = _plugin(_settings={"audio_backend": "spotify_client"})

    start_calls = iter([{"ok": False, "error": "CDP not ready"}, "bad"])
    monkeypatch.setattr(jam.cdp_player, "cdp_start_spotify_jam", lambda: next(start_calls))
    assert asyncio.run(jam.start_spotify_jam(plugin))["error"] == "Invalid Jam response"

    monkeypatch.setattr(jam.cdp_player, "cdp_get_jam_status", lambda: "bad")
    assert asyncio.run(jam.get_jam_status(plugin))["error"] == "Invalid Jam status response"

    end_calls = iter([{"ok": False, "error": "CDP not ready"}, "bad"])
    monkeypatch.setattr(jam.cdp_player, "cdp_end_spotify_jam", lambda: next(end_calls))
    assert asyncio.run(jam.end_spotify_jam(plugin))["error"] == "Invalid Jam end response"


# ---------------------------------------------------------------------------
# offline.py
# ---------------------------------------------------------------------------


def test_offline_annotate_non_dict_cache(monkeypatch):
    monkeypatch.setattr(offline.cdp_cache, "load_offline_downloads_cache", lambda: "not-a-dict")
    items = [{"uri": "spotify:album:1"}]
    res = offline.annotate_offline_metadata(items)
    assert len(res) == 1


def test_offline_configure_storage_invalid_and_error(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(offline, "_exec", _inline_exec)
    monkeypatch.setattr(offline.engine, "configure_offline_storage_path", lambda p: "bad")
    res = asyncio.run(offline.set_offline_storage_path(plugin, "/home/deck/Music"))
    assert res["ok"] is False

    monkeypatch.setattr(
        offline.engine,
        "configure_offline_storage_path",
        lambda p: {"success": False, "error": "bad path"},
    )
    res2 = asyncio.run(offline.set_offline_storage_path(plugin, "/home/deck/Music"))
    assert res2["ok"] is False
    assert res2["error"] == "bad path"


def test_offline_outbox_invalid_lyrics_offset_id(monkeypatch):
    marked = []
    fake_store = SimpleNamespace(
        compact_outbox_mutations=lambda: None,
        list_outbox_mutations=lambda **kw: [
            {"id": 1, "mutation_type": "lyrics_offset", "payload": {"track_id": "!!!bad!!!", "offset_ms": 100}}
        ],
        get_due_outbox_mutations=lambda limit=50: [
            {"id": 1, "mutation_type": "lyrics_offset", "payload": {"track_id": "!!!bad!!!", "offset_ms": 100}}
        ],
        get_outbox_summary=lambda: {"pending_count": 0, "failed_count": len(marked)},
        mark_outbox_failed=lambda mid, code, msg: marked.append((mid, msg)),
        delete_outbox_mutation=MagicMock(),
    )
    monkeypatch.setattr(offline, "get_active_storage", lambda: fake_store)
    plugin = _plugin()
    res = asyncio.run(offline.replay_offline_mutations(plugin, storage=fake_store))
    assert res["ok"] is True
    assert len(marked) == 1
    assert "Invalid Spotify track ID" in marked[0][1]


# ---------------------------------------------------------------------------
# playlists.py & playlists_cleaner.py & playlists_crud.py
# ---------------------------------------------------------------------------


def test_playlists_non_dict_cache_and_mix_helpers(monkeypatch):
    monkeypatch.setattr(playlists, "load_discovery_mixes_cache", lambda: "bad")
    monkeypatch.setattr(playlists, "save_discovery_mixes_cache", MagicMock())
    playlists._refresh_cached_mix_tracks("p1", [{"uri": "spotify:track:1"}])
    monkeypatch.setattr(
        playlists,
        "load_discovery_mixes_cache",
        lambda: {"profile_id": "default", "mixes": ["not-a-dict"]},
    )
    assert playlists._get_cached_mix_tracks("p1") == []
    assert playlists._get_cached_mix_meta("p1") == ("", "")


def test_playlists_get_tracks_rate_limited(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(playlists, "_exec", _inline_exec)
    monkeypatch.setattr(
        playlists,
        "_spotify_api_request",
        MagicMock(side_effect=SpotifyRateLimitError("429")),
    )
    res = asyncio.run(playlists.get_playlist_tracks(plugin, "pl1234567890"))
    assert res["ok"] is False
    assert res["rate_limited"] is True


def test_playlists_crud_missing_uri_and_normalize(monkeypatch):
    plugin = _plugin()
    assert playlists_crud._normalize_playlist_id("spotify:playlist:abc123") == "abc123"
    assert asyncio.run(playlists_crud.add_track_to_playlist(plugin, "pl1", ""))["ok"] is False
    assert asyncio.run(playlists_crud.remove_track_from_playlist(plugin, "pl1", ""))["ok"] is False
    res = asyncio.run(playlists_crud.remove_track_from_playlist(plugin, "pl1", "t1", position=-1))
    assert res["error"] == "Invalid position"


def test_playlists_cleaner_delegation(monkeypatch):
    monkeypatch.setattr(playlists, "_spotify_api_request", lambda *a: {"ok": True})
    assert playlists_cleaner._spotify_api_request("me") == {"ok": True}
    monkeypatch.setattr(
        playlists,
        "get_playlist_tracks",
        AsyncMock(return_value={"ok": False, "error": "boom"}),
    )
    res = asyncio.run(playlists_cleaner.get_playlist_tracks(_plugin(), "pl1"))
    assert res == {"ok": False, "error": "boom"}


def test_playlists_crud_http_errors_without_cdp(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(playlists_crud, "_exec", _inline_exec)
    monkeypatch.setattr(playlists, "_exec", _inline_exec)
    monkeypatch.setattr(playlists_crud, "is_offline_or_travel_mode", lambda p: False)
    monkeypatch.setattr(playlists_crud.cdp_client, "is_spotify_client_running", lambda p: False)
    monkeypatch.setattr(playlists, "_spotify_api_request", MagicMock(side_effect=_http_err(403)))
    assert asyncio.run(playlists_crud.create_playlist(plugin, "Test"))["ok"] is False
    assert asyncio.run(playlists_crud.update_playlist_details(plugin, "pl1", "Test"))["ok"] is False
    assert asyncio.run(playlists_crud.delete_playlist(plugin, "pl1"))["ok"] is False


# ---------------------------------------------------------------------------
# podcasts.py
# ---------------------------------------------------------------------------


def test_podcasts_rate_limited(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(podcasts, "_exec", _inline_exec)
    monkeypatch.setattr(
        podcasts,
        "_spotify_api_request",
        MagicMock(side_effect=SpotifyRateLimitError("429")),
    )
    ep_res = asyncio.run(podcasts.get_saved_episodes(plugin))
    assert ep_res["ok"] is False
    assert ep_res["rate_limited"] is True

    sh_res = asyncio.run(podcasts.get_saved_shows(plugin))
    assert sh_res["ok"] is False
    assert sh_res["rate_limited"] is True
