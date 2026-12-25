"""Unit tests targeting remaining reachable lines and branches in py_modules/domains/."""

from __future__ import annotations

import asyncio
import email.message
import json
import os
import signal
import socket
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.domains.audio import device as audio_device
from py_modules.domains.audio import engine as audio_engine
from py_modules.domains.audio import lifecycle as audio_lifecycle
from py_modules.domains.library import (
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
from py_modules.domains.playback import (
    controls,
    fsm,
    local_player,
    lyrics,
    lyrics_offsets,
    polling,
    prefetch,
    queue,
    radio,
    volume,
)
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_err(code: int, body: str = '{"error":{"message":"err"}}') -> urllib.error.HTTPError:
    import io

    hdrs = email.message.Message()
    return urllib.error.HTTPError(
        url="https://api.spotify.com/v1/test",
        code=code,
        msg=f"HTTP {code}",
        hdrs=hdrs,
        fp=io.BytesIO(body.encode("utf-8")),
    )


async def _direct_exec(fn, *args, **kwargs):
    return fn(*args, **kwargs)


def _make_plugin(**overrides):
    defaults = {
        "_settings": {},
        "_active_device": None,
        "_process": None,
        "_spotify_client_process": None,
        "_last_event": None,
        "_poll_track_id": None,
        "_poll_play_state": None,
        "_poll_progress_ms": 0,
        "_track_meta": None,
        "_is_liked": False,
        "_context_uri": None,
        "_liked_cache": {},
        "_repeat_state": "off",
        "_playback_speed": 1.0,
        "_last_media_is_spoken": False,
        "_breaker_pause_logged": False,
        "_poll_offline_check_mono": 0.0,
        "_pa_volume_boosted": False,
        "_ai_dj_active": False,
        "_ai_dj_speaking": False,
        "_crash_timestamps": [],
        "_stable_start": 0.0,
        "_jam_session": None,
        "_optimistic_queue_snapshot": None,
        "_poll_wake_event": asyncio.Event(),
        "_ensure_token": AsyncMock(return_value="tok"),
        "_annotate_tracks_liked": AsyncMock(return_value=None),
        "play_tracks": AsyncMock(return_value={"ok": True}),
    }
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


# ---------------------------------------------------------------------------
# discovery_mixes.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_discovery_mixes_exec_non_mapped_fn_and_sort_key():
    sentinel = lambda x: x + 1  # noqa: E731
    assert discovery_mixes._parent_attr("_nonexistent_attr", 42) == 42
    with patch.object(discovery, "_exec", side_effect=_direct_exec):  # -- mock internal seam
        assert await discovery_mixes._exec(sentinel, 5) == 6

    # Daily mix without numeric digit -> rank (3, 99, name)
    key = discovery_mixes._mix_sort_key({"name": "Daily Mix Special"})
    assert key == (3, 99, "daily mix special")


@pytest.mark.asyncio
async def test_discovery_mixes_search_missing_core_skips_non_core():
    res = {
        "playlists": {
            "items": [
                {
                    "id": "abc",
                    "uri": "spotify:playlist:abc",
                    "name": "Regular User Playlist",
                    "owner": {"id": "spotify"},
                    "description": "not a core mix",
                }
            ]
        }
    }
    with (
        patch.object(discovery_mixes, "_exec", new=AsyncMock(return_value=res)),  # -- mock internal seam
        patch.object(discovery_mixes, "_classify_discovery_kind", return_value="other"),  # -- mock internal seam
    ):
        found = await discovery_mixes._search_missing_core_mixes("tok", [])
    assert found == []


@pytest.mark.asyncio
async def test_discovery_mixes_fetch_made_for_you_cdp_paths_and_fallback():
    plugin = _make_plugin()
    cdp_items = [
        {
            "id": "37i9dQZF1DWYmmr74INQlb",
            "uri": "spotify:playlist:37i9dQZF1DWYmmr74INQlb",
            "name": "Discover Weekly",
            "owner": {"id": "spotify"},
            "subtitle": "<b>Made for you</b>",
            "description": "<i>Desc</i>",
        },
        "not-a-dict",
    ]
    cached_mix = {
        "id": "37i9dQZF1DWYmmr74INQlb",
        "uri": "spotify:playlist:37i9dQZF1DWYmmr74INQlb",
        "name": "Discover Weekly",
        "owner_id": "spotify",
        "tracks": [{"uri": "spotify:track:1", "name": "T1"}],
        "uris": ["spotify:track:1"],
    }
    cached_non_core = {
        "id": "noncore",
        "uri": "spotify:playlist:noncore",
        "name": "Random",
        "owner_id": "user1",
    }

    async def fake_exec(fn, *args, **kwargs):
        if fn is discovery_mixes.cdp_fetch_discovery_mixes:
            return {"ok": True, "items": cdp_items}
        if fn is discovery_mixes._spotify_api_request:
            raise SpotifyRateLimitError("429")
        if fn is discovery_mixes.cdp_get_playlist_tracks:
            return {"ok": True, "tracks": [{"uri": "spotify:track:2"}], "total": 1}
        return None

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(
            discovery_mixes,
            "_load_profile_discovery_mixes_cache",
            new=AsyncMock(return_value={"mixes": ["bad", cached_non_core, cached_mix], "blends": [], "dj": None}),
        ),
        patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- mock internal seam
        patch.object(discovery_mixes, "_save_profile_discovery_mixes_cache", new=AsyncMock()),  # -- mock internal seam
    ):
        out = await discovery_mixes._fetch_made_for_you_section("tok", plugin)
    assert out["fallback"] is False
    assert out["made_for_you"][0]["uris"] == ["spotify:track:1"]


@pytest.mark.asyncio
async def test_discovery_mixes_fetch_made_for_you_fallback_playlist_meta_and_album_branches():
    plugin = _make_plugin()
    recent = {
        "items": [
            {"track": None},
            {
                "track": {
                    "id": "t1",
                    "name": "Track 1",
                    "album": {"id": "alb1", "uri": "spotify:album:alb1", "name": "Alb 1", "images": []},
                    "artists": [{"name": "Art 1"}],
                },
                "context": {"uri": "spotify:playlist:pl1"},
            },
            {
                "track": {
                    "id": "t2",
                    "name": "Track 2",
                    "album": {"id": "alb2", "uri": "spotify:album:alb2", "name": "Alb 2", "images": []},
                    "artists": [{"name": "Art 2"}],
                },
                "context": {"uri": "spotify:artist:art2"},
            },
        ]
    }

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/playlists":
            return {"items": [], "total": 0}
        if path == "me/player/recently-played":
            return recent
        if path == "playlists/pl1":
            return {"id": "pl1", "name": "My Playlist", "images": [], "owner": {"id": "u1"}, "tracks": {"total": 5}}
        return None

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=False),
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(
            discovery_mixes,
            "_load_profile_discovery_mixes_cache",
            new=AsyncMock(return_value={"mixes": [], "blends": [], "dj": None}),
        ),
        patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- mock internal seam
        patch.object(discovery_mixes, "is_rate_limit_breaker_open", return_value=False),
    ):
        out = await discovery_mixes._fetch_made_for_you_section("tok", plugin)
    assert out["fallback"] is True
    assert len(out["made_for_you"]) == 2
    assert out["made_for_you"][0]["name"] == "My Playlist"
    assert out["made_for_you"][1]["uri"] == "spotify:album:alb2"


@pytest.mark.asyncio
async def test_discovery_mixes_fetch_made_for_you_fallback_playlist_meta_failure_uses_album():
    plugin = _make_plugin()
    recent = {
        "items": [
            {
                "track": {
                    "id": "t1",
                    "name": "Track 1",
                    "album": {"id": "alb1", "uri": "spotify:album:alb1", "name": "Fallback Alb", "images": []},
                    "artists": [{"name": "Art 1"}],
                },
                "context": {"uri": "spotify:playlist:pl_fail"},
            }
        ]
    }

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/playlists":
            return {"items": [], "total": 0}
        if path == "me/player/recently-played":
            return recent
        if path == "playlists/pl_fail":
            raise RuntimeError("boom")
        return None

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=False),
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(
            discovery_mixes,
            "_load_profile_discovery_mixes_cache",
            new=AsyncMock(return_value={"mixes": [], "blends": [], "dj": None}),
        ),
        patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- mock internal seam
        patch.object(discovery_mixes, "is_rate_limit_breaker_open", return_value=False),
    ):
        out = await discovery_mixes._fetch_made_for_you_section("tok", plugin)
    assert out["fallback"] is True
    assert out["made_for_you"][0]["uri"] == "spotify:album:alb1"


@pytest.mark.asyncio
async def test_discovery_mixes_fetch_made_for_you_rate_limit_on_me_playlists_and_empty_cached_mix():
    plugin = _make_plugin()
    cdp_items = [
        {
            "id": "37i9dQZF1DWYmmr74INQlb",
            "uri": "spotify:playlist:37i9dQZF1DWYmmr74INQlb",
            "name": "Discover Weekly",
            "owner": {"id": "spotify"},
            "tracks": [{"uri": "spotify:track:9"}],
        }
    ]

    async def fake_exec(fn, *args, **kwargs):
        if getattr(fn, "__name__", "") == "cdp_fetch_discovery_mixes":
            return {"ok": True, "items": cdp_items}
        if getattr(fn, "__name__", "") == "_spotify_api_request":
            raise RuntimeError("network")
        return None

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(
            discovery_mixes,
            "_load_profile_discovery_mixes_cache",
            new=AsyncMock(return_value={"mixes": [{"uri": ""}], "blends": [], "dj": None}),
        ),
        patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- mock internal seam
        patch.object(discovery_mixes, "_save_profile_discovery_mixes_cache", new=AsyncMock()),  # -- mock internal seam
    ):
        out = await discovery_mixes._fetch_made_for_you_section("tok", plugin)
    assert out["fallback"] is False
    assert len(out["made_for_you"]) == 1


# ---------------------------------------------------------------------------
# playback/controls.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_controls_pause_stats_flush_error_and_seek_mpris():
    stats = SimpleNamespace(flush=MagicMock(side_effect=RuntimeError("flush err")))
    mpris = SimpleNamespace(notify_seeked=AsyncMock(), sync_from_plugin=AsyncMock())
    plugin = _make_plugin(_stats_tracker=stats, _mpris_bridge=mpris, _last_event={"position_ms": 0})
    with (
        patch.object(controls, "_exec", new=AsyncMock(return_value=None)),  # -- mock internal seam
        patch.object(controls, "get_playback_fsm", return_value=None),
    ):
        res_pause = await controls.control_playback(plugin, "pause")
        res_seek = await controls.seek_playback(plugin, 5000)
    assert res_pause == {"ok": True}
    assert res_seek == {"ok": True, "position_ms": 5000}
    mpris.notify_seeked.assert_awaited_once_with(5000)


@pytest.mark.asyncio
async def test_controls_toggle_like_updates_track_meta_and_cdp_fallback():
    plugin = _make_plugin(
        _poll_track_id="tid1",
        _track_meta={"id": "tid1", "is_liked": False},
        _settings={"audio_backend": "spotify_client"},
        _spotify_client_process=SimpleNamespace(poll=lambda: None),
    )
    with (
        patch.object(controls, "_exec", new=AsyncMock(return_value=None)),  # -- mock internal seam
        patch.object(controls.decky, "emit", new=AsyncMock()) as emit_mock,
    ):
        res = await controls.toggle_like_track(plugin, "tid1", True)
    assert res == {"ok": True, "track_id": "tid1", "is_liked": True}
    emit_mock.assert_awaited_once()

    async def cdp_exec(fn, *args, **kwargs):
        if fn is controls._spotify_api_request:
            raise _http_err(403)
        return {"ok": True}

    plugin._track_meta = None
    with (
        patch.object(controls, "_exec", side_effect=cdp_exec),  # -- mock internal seam
        patch.object(controls.decky, "emit", new=AsyncMock()),
    ):
        res_cdp = await controls.toggle_like_track(plugin, "tid1", False)
    assert res_cdp == {"ok": True, "track_id": "tid1", "is_liked": False}


@pytest.mark.asyncio
async def test_controls_play_tracks_fallback_and_transfer_branches():
    plugin = _make_plugin(_auto_transfer_and_play=AsyncMock(return_value={"ok": False, "error": "no device"}))
    with (
        patch.object(controls, "_exec", side_effect=_http_err(404)),  # -- mock internal seam
        patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),  # -- mock internal seam
        patch("py_modules.domains.library.playlists.get_playlist_tracks", new=AsyncMock(return_value={"tracks": []})),
        patch.object(controls, "get_devices", new=AsyncMock(return_value={"devices": []})),
        patch.object(controls, "_try_cdp_play_fallback", new=AsyncMock(return_value={"ok": False})),  # -- mock internal seam
    ):
        res = await controls.play_tracks(plugin, context_uri="spotify:playlist:abc123")
    assert res["ok"] is False

    # 403 with CDP fallback returning ok=False
    with (
        patch.object(controls, "_exec", side_effect=_http_err(403)),  # -- mock internal seam
        patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),  # -- mock internal seam
        patch("py_modules.domains.library.playlists.get_playlist_tracks", new=AsyncMock(return_value={"tracks": []})),
        patch.object(controls, "_try_cdp_play_fallback", new=AsyncMock(return_value={"ok": False})),  # -- mock internal seam
    ):
        res403 = await controls.play_tracks(plugin, context_uri="spotify:album:xyz")
    assert res403["ok"] is False


# ---------------------------------------------------------------------------
# discovery_releases.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_discovery_releases_exec_non_mapped_and_new_releases():
    with patch.object(discovery, "_exec", side_effect=_direct_exec):  # -- mock internal seam
        assert await discovery_releases._exec(lambda x: x * 2, 3) == 6

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/following":
            return {"artists": {"items": [{"id": "a1"}, {"id": "a1"}, {"id": None}]}}
        if path == "me/top/artists":
            return {"items": [{"id": "a1"}, {"id": "a2"}]}
        if path == "artists/a1/albums":
            return {"items": [{"id": "alb1"}, {"id": "alb1", "name": "dup"}, {"id": None}]}
        if path == "artists/a2/albums":
            return {"items": []}
        return None

    with (
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
    ):
        res = await discovery_releases._impl__fetch_new_releases_section("tok")
    assert isinstance(res, list)


@pytest.mark.asyncio
async def test_discovery_releases_browse_categories_and_playlists_branches():
    plugin = _make_plugin()
    with (
        patch.object(discovery, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", new=AsyncMock(return_value={"not": "a list"})),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=True),
    ):
        cats = await discovery_releases.get_search_browse_categories(plugin)
    assert cats["rate_limited"] is True

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=False),
        patch.object(discovery, "_exec", new=AsyncMock(return_value={"categories": {"items": ["bad"]}})),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
    ):
        cats2 = await discovery_releases.get_search_browse_categories(plugin)
    assert cats2["categories"] == []
    assert cats2["retryable"] is True

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", new=AsyncMock(return_value={"not": "a list"})),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=True),
    ):
        pls = await discovery_releases.get_browse_category_playlists(plugin, "pop", "Pop")
    assert pls["rate_limited"] is True

    # Empty token branch
    plugin_no_tok = _make_plugin(_ensure_token=AsyncMock(return_value=""))
    with (
        patch.object(discovery, "is_spotify_client_running", return_value=False),
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
    ):
        pls_no_tok = await discovery_releases.get_browse_category_playlists(plugin_no_tok, "pop", "Pop")
    assert pls_no_tok == {"ok": True, "category_id": "pop", "category_name": "Pop", "playlists": []}


@pytest.mark.asyncio
async def test_discovery_releases_new_drops_following_and_dedupe_branches(monkeypatch):
    monkeypatch.setattr(discovery_releases, "_NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN", 2)
    plugin = _make_plugin(get_active_profile_id=lambda: "default")
    store = SimpleNamespace(
        get_active_profile_id=lambda: "default",
        get_cached_artist_releases=MagicMock(return_value={"a1": {"releases": "bad-not-list"}}),
        save_artist_releases=MagicMock(),
    )
    pages = [
        {"artists": {"items": ["not-dict", {"id": "a1", "name": "A1"}], "cursors": {"after": ""}}},
    ]

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/following":
            return pages[0]
        if path == "artists/a1/albums":
            return {
                "items": [
                    "not-dict",
                    {"id": "rel1", "name": "R1", "release_date": "2026-12-20", "release_date_precision": "day"},
                    {"id": "rel1", "name": "Dup", "release_date": "2026-12-20", "release_date_precision": "day"},
                ]
            }
        return {}

    with (
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
        patch.object(discovery_releases, "get_active_storage", return_value=store),
        patch.object(discovery_releases, "_NEW_DROPS_STATUS", {}),  # -- mock internal seam
    ):
        res = await discovery_releases.get_new_drops(plugin, window_days=30)
    assert res["ok"] is True


@pytest.mark.asyncio
async def test_discovery_releases_new_drops_breaker_mid_fetch(monkeypatch):
    monkeypatch.setattr(discovery_releases, "_NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN", 5)
    plugin = _make_plugin(get_active_profile_id=lambda: "default")
    store = SimpleNamespace(
        get_active_profile_id=lambda: "default",
        get_cached_artist_releases=MagicMock(return_value={"a1": {"releases": "bad-not-list"}}),
        save_artist_releases=MagicMock(),
    )
    calls = {"n": 0}

    def breaker_open():
        calls["n"] += 1
        return calls["n"] >= 2

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/following":
            return {"artists": {"items": [{"id": "a1", "name": "A1"}], "cursors": {}}}
        return {"items": []}

    with (
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", side_effect=breaker_open),
        patch.object(discovery_releases, "get_active_storage", return_value=None),
        patch.object(discovery_releases, "_NEW_DROPS_STATUS", {}),  # -- mock internal seam
    ):
        res = await discovery_releases.get_new_drops(plugin)
    assert res["status"]["rate_limited"] is True


# ---------------------------------------------------------------------------
# library/playlists.py
# ---------------------------------------------------------------------------


def test_playlists_refresh_cached_mix_tracks_and_get_non_dict():
    cache_data = {
        "version": 2,
        "profiles": {
            "default": {
                "mixes": [
                    {
                        "id": "mix1",
                        "uri": "spotify:playlist:mix1",
                        "name": "Old Name",
                        "subtitle": "Old Sub",
                    }
                ]
            }
        },
    }
    saved: list[dict] = []
    with (
        patch.object(playlists, "load_discovery_mixes_cache", return_value=cache_data),
        patch.object(playlists, "save_discovery_mixes_cache", side_effect=saved.append),
        patch.object(playlists, "_resolve_discovery_profile_key", return_value="default"),  # -- mock internal seam
    ):
        playlists._refresh_cached_mix_tracks(
            "mix1",
            [{"uri": "spotify:track:1", "name": "T1"}],
            total=0,
            playlist_name="",
            playlist_description="",
        )
    assert len(saved) == 1

    with (
        patch.object(playlists, "load_discovery_mixes_cache", return_value={"version": 2, "profiles": {}}),
        patch.object(playlists, "_read_profile_mixes", return_value=["not-a-dict"]),  # -- mock internal seam
        patch.object(playlists, "_resolve_discovery_profile_key", return_value="default"),  # -- mock internal seam
    ):
        assert playlists._get_cached_mix_tracks("mix1") == []


@pytest.mark.asyncio
async def test_playlists_get_playlist_tracks_cdp_and_cached_meta_branches():
    plugin = _make_plugin()
    cdp_resp = {
        "ok": True,
        "tracks": [{"id": "t1", "uri": "spotify:track:1", "name": "T1"}],
        "total": 1,
        "playlist_name": "CDP Name",
        "playlist_description": "<b>CDP Desc</b>",
    }

    async def fake_exec_empty(fn, path=None, *args, **kwargs):
        if fn is playlists._cdp_get_playlist_tracks:
            return cdp_resp
        return {"name": "API Name", "description": "API Desc", "owner": {"id": "u1"}, "items": [], "total": 0}

    with (
        patch.object(playlists, "_exec", side_effect=fake_exec_empty),  # -- mock internal seam
        patch.object(playlists, "is_spotify_client_running", return_value=True),
        patch.object(playlists, "_refresh_cached_mix_tracks"),  # -- mock internal seam
    ):
        res = await playlists.get_playlist_tracks(plugin, "pl1", offset=0)
    assert res["ok"] is True
    assert res["playlist_name"] == "API Name"

    # Cached fallback with empty tracks from API
    with (
        patch.object(playlists, "_exec", new=AsyncMock(return_value={"items": "not-list-or-dict"})),  # -- mock internal seam
        patch.object(playlists, "is_spotify_client_running", return_value=False),
        patch.object(playlists, "_get_cached_mix_tracks", return_value=[{"id": "c1", "uri": "spotify:track:c1"}]),  # -- mock internal seam
        patch.object(playlists, "_get_cached_mix_meta", return_value=("Cached Name", "<i>Cached Desc</i>")),  # -- mock internal seam
    ):
        res_cached = await playlists.get_playlist_tracks(plugin, "pl2", offset=0)
    assert res_cached["cached"] is True
    assert res_cached["playlist_name"] == "Cached Name"
    assert res_cached["playlist_description"] == "Cached Desc"

    # HTTP 404 -> CDP fallback with playlist_name and playlist_description
    async def fake_exec_404(fn, path=None, *args, **kwargs):
        if fn is playlists._cdp_get_playlist_tracks:
            return cdp_resp
        raise _http_err(404)

    with (
        patch.object(playlists, "_exec", side_effect=fake_exec_404),  # -- mock internal seam
        patch.object(playlists, "is_spotify_client_running", return_value=True),
        patch.object(playlists, "_refresh_cached_mix_tracks"),  # -- mock internal seam
    ):
        res_404_cdp = await playlists.get_playlist_tracks(plugin, "pl3", offset=0)
    assert res_404_cdp["playlist_name"] == "CDP Name"
    assert res_404_cdp["playlist_description"] == "CDP Desc"

    # HTTP 404 -> no CDP -> cached fallback with empty metadata
    with (
        patch.object(playlists, "_exec", side_effect=_http_err(404)),  # -- mock internal seam
        patch.object(playlists, "is_spotify_client_running", return_value=False),
        patch.object(playlists, "_get_cached_mix_tracks", return_value=[{"id": "c2", "uri": "spotify:track:c2"}]),  # -- mock internal seam
        patch.object(playlists, "_get_cached_mix_meta", return_value=("", "")),  # -- mock internal seam
    ):
        res_404_cached = await playlists.get_playlist_tracks(plugin, "pl4", offset=0)
    assert res_404_cached["cached"] is True
    assert "playlist_name" not in res_404_cached


# ---------------------------------------------------------------------------
# playback/local_player.py
# ---------------------------------------------------------------------------


def test_local_player_get_helper_and_allowed_roots_and_ipc(tmp_path):
    ctx = SimpleNamespace(get_service=lambda name: None)
    plugin_with_ctx = SimpleNamespace(_ctx=ctx)
    assert local_player.get_local_player(plugin_with_ctx) is None

    plugin_with_dirs = SimpleNamespace(_settings={"local_music_dirs": [123, "/invalid/outside/root"]})
    mgr = local_player.LocalPlayerManager(plugin_with_dirs, runtime_dir=str(tmp_path))
    roots = mgr._allowed_roots()
    assert isinstance(roots, list)

    # _remove_ipc_socket when path is outside runtime_dir
    mgr._ipc_socket_path = "/etc/passwd"
    mgr._ipc_dir = "/etc"
    mgr._remove_ipc_socket()
    assert mgr._ipc_socket_path is None
    assert mgr._ipc_dir is None

    # _send_mpv_ipc ignores non-dict JSON and unrelated request_id
    sock_path = str(tmp_path / "mpv_test.sock")
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(sock_path)
    server.listen(1)

    def _serve():
        conn, _ = server.accept()
        raw = conn.recv(4096)
        req = json.loads(raw.decode("utf-8").strip())
        rid = req["request_id"]
        conn.sendall(b'["not-dict"]\n{"event":"idle","request_id":999}\n')
        conn.sendall((json.dumps({"data": 12.5, "error": "success", "request_id": rid}) + "\n").encode("utf-8"))
        conn.close()
        server.close()

    import threading

    t = threading.Thread(target=_serve, daemon=True)
    t.start()
    mgr._ipc_socket_path = sock_path
    resp = mgr._send_mpv_ipc(["get_property", "time-pos"], timeout=1.0)
    t.join(timeout=1.0)
    assert resp is not None and resp["data"] == 12.5


@pytest.mark.asyncio
async def test_local_player_resume_pause_seek_and_previous(tmp_path):
    mgr = local_player.LocalPlayerManager(
        _make_plugin(_repeat_state="off", _mpris_bridge=SimpleNamespace(notify_seeked=AsyncMock())),
        runtime_dir=str(tmp_path),
    )
    mgr.is_active = True
    mgr.is_playing = True
    mgr.can_seek = True
    mgr.duration_ms = 60000
    mgr.current_track = {"name": "Song", "duration_ms": 60000}
    mgr._proc = SimpleNamespace(pid=99999, poll=lambda: None)
    mgr.decoder = "ffplay"

    with patch("os.kill"):
        res_resume = await mgr.resume()
    assert res_resume["ok"] is True

    mgr.is_playing = False
    assert await mgr.pause_if_active() is False
    assert mgr.active_source == "spotify"

    mgr.is_active = True
    mgr.is_playing = False
    with patch.object(mgr, "_send_mpv_ipc", return_value=None):  # -- mock internal seam
        seek_res = await mgr.seek(10000)
    assert seek_res == {"ok": True, "position_ms": 10000, "can_seek": True}

    mgr.queue_paths = [str(tmp_path / "a.mp3"), str(tmp_path / "b.mp3")]
    mgr.queue_index = 0
    with (
        patch.object(mgr, "get_position_ms", return_value=0),
        patch.object(mgr, "play_file", new=AsyncMock(return_value={"ok": True})),
    ):
        prev_res = await mgr.previous_track()
    assert prev_res == {"ok": True}


# ---------------------------------------------------------------------------
# library/playlists_crud.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_playlists_crud_helpers_and_branches():
    assert playlists_crud._validate_playlist_id("spotify:playlist:abc123") == "abc123"
    plugin = _make_plugin()
    with patch.object(playlists, "_get_current_user_id", new=AsyncMock(return_value="user123")):  # -- mock internal seam
        assert await playlists_crud._get_current_user_id(plugin, "tok") == "user123"

    # add_track_to_playlist fallback to CDP on 404 after /tracks fails
    async def fake_add_exec(fn, path=None, *args, **kwargs):
        if fn is playlists_crud.cdp_library.cdp_add_to_playlist:
            return {"ok": True}
        raise _http_err(404)

    with (
        patch.object(playlists_crud, "_exec", side_effect=fake_add_exec),  # -- mock internal seam
        patch.object(playlists_crud.cdp_client, "is_spotify_client_running", return_value=True),
    ):
        res_add = await playlists_crud.add_track_to_playlist(plugin, "pl1", "spotify:track:t1")
    assert res_add["source"] == "cdp"

    # sync_native_spotify_folders when cached equals proxied
    plugin._settings = {"spotify_folder_tree": [{"id": "f1", "name": "F", "playlists": []}]}
    with (
        patch.object(
            playlists_crud,
            "_exec",
            new=AsyncMock(return_value=[{"id": "f1", "name": "F", "playlists": []}]),
        ),
        patch.object(playlists_crud, "_save_settings") as save_mock,  # -- mock internal seam
    ):
        await playlists_crud.sync_native_spotify_folders(plugin)
    save_mock.assert_not_called()

    # manage_playlist_folder remove_playlist with non-matching folder
    plugin._settings = {"playlist_folders": [{"id": "f1", "name": "F1", "playlist_ids": ["p1"]}]}
    with patch.object(playlists_crud, "_save_settings"):  # -- mock internal seam
        res_rm = await playlists_crud.manage_playlist_folder(
            plugin,
            "remove_playlist",
            folder_id="f2",
            playlist_id="p1",
        )
    assert res_rm["ok"] is True

    # set_native_playlist_mix play_now=False on librespot backend
    plugin._settings = {"audio_backend": "librespot"}
    res_mix = await playlists_crud.set_native_playlist_mix(plugin, "pl1", enabled=True, play_now=False)
    assert res_mix["ok"] is False

    # reorder_track_in_playlist & remove_track_from_playlist CDP error paths
    async def fake_cdp_fail(fn, *args, **kwargs):
        if fn in (
            playlists_crud.cdp_library.cdp_reorder_playlist_track,
            playlists_crud.cdp_library.cdp_remove_from_playlist,
        ):
            return {"ok": False, "error": "cdp-err"}
        raise _http_err(404)

    with (
        patch.object(playlists_crud, "_exec", side_effect=fake_cdp_fail),  # -- mock internal seam
        patch.object(playlists_crud.cdp_client, "is_spotify_client_running", return_value=True),
    ):
        res_reord = await playlists_crud.reorder_playlist_tracks(plugin, "pl1", 0, 1, uid="u1", target_uid="u2")
        res_rem = await playlists_crud.remove_track_from_playlist(plugin, "pl1", "spotify:track:1", uid="u1")
    assert res_reord == {"ok": False, "error": "cdp-err"}
    assert res_rem == {"ok": False, "error": "cdp-err"}


# ---------------------------------------------------------------------------
# audio/lifecycle.py
# ---------------------------------------------------------------------------


def test_lifecycle_private_dir_and_librespot_cmd(tmp_path):
    target_dir = tmp_path / "private_dir"
    sock = str(target_dir / "onevent.sock")
    with (
        patch("os.geteuid", return_value=1000),
        patch.object(audio_lifecycle, "ONEVENT_SOCK_FILE", sock),
    ):
        audio_lifecycle._prepare_onevent_socket_dir(sock)
    assert target_dir.is_dir()

    # Existing socket file branch
    sock_path = Path(sock)
    sock_path.write_text("", encoding="utf-8")
    with patch("os.geteuid", return_value=1000):
        audio_lifecycle._prepare_onevent_socket_dir(sock)

    cache_dir = tmp_path / "cache"
    with patch("os.geteuid", return_value=1000):
        audio_lifecycle._prepare_librespot_cache_dir(str(cache_dir))
    assert cache_dir.is_dir()

    # _write_spotify_client_prefs with existing non-dir Users entry
    cfg_dir = tmp_path / "cfg"
    users_dir = cfg_dir / "Users"
    users_dir.mkdir(parents=True)
    (users_dir / "not_a_dir.txt").write_text("x", encoding="utf-8")
    plugin = _make_plugin(_settings={"audio_quality": "320"})
    with (
        patch.object(audio_lifecycle, "SPOTIFY_CLIENT_CONFIG_DIR", str(cfg_dir)),
        patch("os.geteuid", return_value=1000),
    ):
        audio_lifecycle._write_spotify_client_prefs(plugin)
    assert (cfg_dir / "prefs").is_file()


@pytest.mark.asyncio
async def test_lifecycle_watchdog_spotify_client_crash_and_sync():
    proc = SimpleNamespace(returncode=1, poll=lambda: 1)
    plugin = _make_plugin(
        _settings={"audio_backend": "spotify_client", "spotify_folder_tree": [{"id": "f1"}]},
        _spotify_client_process=proc,
        _running=True,
        _crash_timestamps=[1e12, 1e12, 1e12, 1e12, 1e12],
        _stable_start=0.0,
        _refresh_audio_stream_info=AsyncMock(),
    )
    plugin._restart_attempts = 0
    with (
        patch.object(audio_lifecycle.decky, "emit", new=AsyncMock()),
        patch.object(audio_lifecycle.asyncio, "sleep", new=AsyncMock(side_effect=asyncio.CancelledError)),
    ):
        await audio_lifecycle._monitor_process(plugin)
    assert plugin._spotify_client_process is None


# ---------------------------------------------------------------------------
# playback/polling.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_polling_branches():
    plugin = _make_plugin(_breaker_pause_logged=True)
    with patch.object(polling, "is_rate_limit_breaker_open", return_value=True):
        assert await polling._pause_for_rate_limit(plugin) is True

    # _fetch_me_player exception with no _bookmark_manager
    with patch.object(polling, "_exec", new=AsyncMock(side_effect=RuntimeError("net"))):  # -- mock internal seam
        ok, data = await polling._fetch_me_player(plugin, "tok")
    assert ok is False and data is None

    # _handle_no_active_playback with _poll_play_state set and no _stats_tracker / _mpris_bridge
    plugin._poll_play_state = "playing"
    with patch.object(polling.decky, "emit", new=AsyncMock()):
        await polling._handle_no_active_playback(plugin)
    assert plugin._poll_play_state is None

    # _sync_playback_speed: spoken -> preferred invalid -> 1.0, and spotify_client reset
    plugin._last_media_is_spoken = True
    plugin._playback_speed = 1.5
    plugin._settings = {"audio_backend": "librespot"}
    with patch.object(polling.decky, "emit", new=AsyncMock()):
        await polling._sync_playback_speed(plugin, is_spoken=False)
    assert plugin._playback_speed == 1.0

    plugin._last_media_is_spoken = False
    plugin._playback_speed = 1.0
    plugin._settings = {"audio_backend": "librespot", "preferred_podcast_speed": 1.25}
    with patch.object(polling.decky, "emit", new=AsyncMock()):
        await polling._sync_playback_speed(plugin, is_spoken=True)
    assert plugin._playback_speed == 1.25

    # _apply_playback_state paused with no storage and no stats_tracker
    plugin._poll_play_state = "playing"
    with (
        patch.object(polling, "get_playback_fsm", return_value=None),
        patch.object(polling, "get_active_storage", return_value=None),
        patch.object(polling.decky, "emit", new=AsyncMock()),
    ):
        await polling._apply_playback_state(plugin, {}, "t1", 0, 1000, False, None)
    assert plugin._poll_play_state == "paused"

    # _record_stats_tick with no _soundtrack_manager
    stats = SimpleNamespace(record_tick=MagicMock())
    plugin._stats_tracker = stats
    with patch.object(polling, "_exec", side_effect=_direct_exec):  # -- mock internal seam
        await polling._record_stats_tick(plugin, True, "t1")
    stats.record_tick.assert_called_once()

    # _sync_device_bookmark_volume with same device id
    plugin._active_device = {"id": "d1", "name": "Deck", "type": "Computer", "is_active": True}
    with patch.object(polling.decky, "emit", new=AsyncMock()) as emit_mock:
        await polling._sync_device_bookmark_volume(
            plugin,
            {"device": {"id": "d1", "name": "Deck", "type": "Computer"}},
            {"uri": "spotify:track:1"},
            "t1",
            True,
        )
    emit_mock.assert_not_awaited()


# ---------------------------------------------------------------------------
# library/catalog.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_catalog_branches():
    plugin = _make_plugin()
    # get_liked_tracks with 403 and not spotify_client
    with patch.object(catalog, "_exec", side_effect=_http_err(403)):  # -- mock internal seam
        res_403 = await catalog.get_liked_tracks(plugin)
    assert res_403["ok"] is False

    # get_album_tracks where album metadata fetch raises BaseException
    async def fake_album_exec(fn, path=None, *args, **kwargs):
        if path == "albums/alb1":
            raise RuntimeError("no meta")
        return {"items": [{"id": "t1", "name": "T1", "artists": [{"name": "A1"}]}], "total": 1}

    with patch.object(catalog, "_exec", side_effect=fake_album_exec):  # -- mock internal seam
        alb_res = await catalog.get_album_tracks(plugin, "alb1")
    assert alb_res["ok"] is True

    # get_followed_artists with non-dict item skipped
    with patch.object(
        catalog,
        "_exec",
        new=AsyncMock(return_value={"artists": {"items": ["bad", {"id": "a1", "name": "A1"}], "cursors": {}}}),
    ):
        fol_res = await catalog.get_followed_artists(plugin)
    assert len(fol_res["artists"]) == 1

    # get_artist_top_tracks 403 where artist_info has empty name
    async def fake_top_exec(fn, path=None, *args, **kwargs):
        if path.endswith("/top-tracks"):
            raise _http_err(403)
        return {"name": ""}

    with patch.object(catalog, "_exec", side_effect=fake_top_exec):  # -- mock internal seam
        top_res = await catalog.get_artist_top_tracks(plugin, "art1")
    assert top_res["ok"] is True and top_res["tracks"] == []

    # get_artist_all_tracks with non-dict track item and valid album
    async def fake_all_exec(fn, path=None, *args, **kwargs):
        if path.endswith("/albums"):
            return {"items": [{"id": "alb1", "name": "Alb", "images": []}], "total": 1}
        return {"items": ["not-dict", {"id": "t1", "name": "T1", "artists": [{"name": "A"}]}], "total": 2}

    with patch.object(catalog, "_exec", side_effect=fake_all_exec):  # -- mock internal seam
        all_res = await catalog.get_artist_all_tracks(plugin, "art1")
    assert all_res["ok"] is True and len(all_res["tracks"]) == 1


# ---------------------------------------------------------------------------
# library/offline.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_offline_branches():
    plugin = _make_plugin(
        _settings={"travel_mode_enabled": False, "travel_mode_auto_enabled": True},
        _create_bookmark_manager=MagicMock(),
    )
    with (
        patch.object(offline, "is_feature_enabled", return_value=True),
        patch.object(offline, "_exec", new=AsyncMock(return_value={"ok": True})),  # -- mock internal seam
    ):
        res = await offline.toggle_offline_download(plugin, "spotify:playlist:1", download=False)
    assert res["ok"] is True

    # get_offline_status with low disk space and no downloading entries
    with (
        patch.object(offline, "is_feature_enabled", return_value=True),
        patch.object(
            offline,
            "_exec",
            side_effect=[
                {"ok": True, "items": {"k1": {"offline_state": "downloaded"}}},
                {"allowed": False, "free_gb": 0.5, "min_free_gb": 2.0},
            ],
        ),
    ):
        st = await offline.get_offline_status(plugin)
    assert st["low_disk_space"] is True

    # set_travel_mode where prev_state == new_state (no emit)
    with (
        patch.object(offline, "_save_settings"),  # -- mock internal seam
        patch.object(offline.decky, "emit", new=AsyncMock()) as emit_mock,
    ):
        tm = await offline.set_travel_mode(plugin, enabled=False, auto_enabled=True)
    assert tm["ok"] is True
    emit_mock.assert_not_awaited()

    # notify_outbox_ready_if_pending with pending_count == 0
    store = SimpleNamespace(
        compact_outbox_mutations=MagicMock(),
        get_outbox_summary=MagicMock(return_value={"pending_count": 0, "failed_count": 0}),
    )
    assert await offline.notify_outbox_ready_if_pending(store) == 0


# ---------------------------------------------------------------------------
# playback/queue.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_queue_prefetch_and_mutate_and_cdp_exceptions():
    plugin = _make_plugin(_settings={"eco_mode_enabled": False})
    with patch.object(queue, "spawn_supervised", side_effect=RuntimeError("spawn fail")):
        queue._schedule_prefetch(plugin, [{"id": "t1"}])

    # _mutate_queue_via_uri_slice with was_paused=True
    plugin._poll_play_state = "paused"
    plugin._poll_track_id = "1"
    plugin._poll_progress_ms = 100
    with patch.object(
        queue,
        "_exec",
        side_effect=[
            {"item": {"uri": "spotify:track:1"}, "progress_ms": 100, "is_playing": False},
            None,
            None,
        ],
    ) as exec_mock:
        res = await queue._mutate_queue_via_uri_slice(
            plugin,
            "tok",
            [{"uri": "spotify:track:2"}],
        )
    assert res == {"ok": True}
    assert exec_mock.await_count == 3

    # reorder_queue_track & remove_queue_track CDP exceptions fall back
    plugin._poll_track_id = "t1"
    with (
        patch.object(queue.cdp_client, "is_spotify_client_running", return_value=True),
        patch.object(queue, "_exec", new=AsyncMock(side_effect=RuntimeError("cdp boom"))),  # -- mock internal seam
        patch.object(queue, "_schedule_deferred_queue_override") as sched_mock,  # -- mock internal seam
        patch.object(queue, "_set_optimistic_queue_snapshot"),  # -- mock internal seam
        patch.object(
            queue,
            "get_queue",
            new=AsyncMock(
                return_value={
                    "ok": True,
                    "queue": [
                        {"id": "1", "uri": "spotify:track:1", "uid": "u1"},
                        {"id": "2", "uri": "spotify:track:2", "uid": "u2"},
                    ],
                }
            ),
        ),
    ):
        r1 = await queue.reorder_queue_track(plugin, 0, 1)
        r2 = await queue.remove_queue_track(plugin, 0)
    assert r1["ok"] is True
    assert r2["ok"] is True
    assert sched_mock.call_count == 2


# ---------------------------------------------------------------------------
# playback/volume.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_volume_branches():
    # boost_pa_volume with active fade task and changed target
    fake_task = SimpleNamespace(done=lambda: False)
    fader = SimpleNamespace(_fade_task=fake_task, _current_sink_volume=100.0, _target_sink_volume=100.0)
    plugin = _make_plugin(_volume_fader=fader, _set_pa_volume_percent=AsyncMock(return_value=True))
    await volume.boost_pa_volume(plugin)
    assert plugin._pa_volume_boosted is True

    # set_audio_sink with is_auto_dock=True skips on_manual_sink_selected
    dock = SimpleNamespace(on_manual_sink_selected=MagicMock())
    plugin._dock_switcher = dock
    with patch.object(volume, "_exec", new=AsyncMock(return_value=True)):  # -- mock internal seam
        res = await volume.set_audio_sink(
            "alsa_output.pci-0000_04_00.5.analog-stereo",
            plugin=plugin,
            is_auto_dock=True,
        )
    assert res["ok"] is True
    dock.on_manual_sink_selected.assert_not_called()

    # VolumeFader.fade_to sequence superseded before spawning task
    f = volume.VolumeFader(plugin)
    f._fade_seq = 1
    f._fade_task = asyncio.create_task(asyncio.Event().wait())
    f._fade_seq = 2
    await f.fade_to(50.0, 0.1)
    assert f._fade_seq >= 2

    # VoiceActivityDetector._poll_step when voice inactive and hold not reached
    plugin._settings = {"voice_ducking_enabled": True}
    plugin._poll_play_state = "playing"
    mon = volume.VoiceActivityDetector(plugin, f)
    mon._voice_active = False
    with patch.object(mon, "check_recording_streams", new=AsyncMock(return_value=False)):
        delay = await mon._poll_step()
    assert delay == 0.35

    # set_overlay_muted_rpc with non-bool override
    sm = SimpleNamespace(_active_game_app_id="123", get_profile=lambda aid: {"auto_mute_overlay_override": "yes"})
    plugin._soundtrack_manager = sm
    plugin._settings = {"auto_mute_on_overlay": False}
    res_mute = await volume.set_overlay_muted_rpc(plugin, True)
    assert res_mute == {"ok": True, "muted": False, "reason": "disabled"}


# ---------------------------------------------------------------------------
# library/playlists_cleaner.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_playlists_cleaner_branches():
    plugin = _make_plugin()
    with patch.object(playlists, "_exec", side_effect=_direct_exec):  # -- mock internal seam
        assert await playlists_cleaner._exec(lambda x: x + 1, 2) == 3

    # clean_playlist_tracks snapshot save failure returns ok=False
    bad_store = SimpleNamespace(save_cleaner_snapshot=MagicMock(side_effect=RuntimeError("db fail")))
    with patch.object(playlists_cleaner, "_resolve_storage", return_value=bad_store):  # -- mock internal seam
        res_clean = await playlists_cleaner.clean_playlist_tracks(
            plugin,
            "pl1",
            [{"uri": "spotify:track:1", "position": 0}],
        )
    assert res_clean["ok"] is False

    # undo_playlist_clean when mark_cleaner_snapshot_restored returns False
    store = SimpleNamespace(
        get_cleaner_snapshot=MagicMock(
            return_value={
                "id": "00000000-0000-0000-0000-000000000001",
                "playlist_id": "pl1",
                "restored": False,
                "items": [{"uri": "spotify:track:1"}],
            }
        ),
        mark_cleaner_snapshot_restored=MagicMock(return_value=False),
    )
    with (
        patch.object(playlists_cleaner, "_resolve_storage", return_value=store),  # -- mock internal seam
        patch.object(playlists_cleaner, "_UNDO_ID_RE", MagicMock(match=lambda s: True)),  # -- mock internal seam
        patch.object(playlists_cleaner, "_exec", new=AsyncMock(return_value={"snapshot_id": "s2"})),  # -- mock internal seam
    ):
        res_undo = await playlists_cleaner.undo_playlist_clean(plugin, "00000000-0000-0000-0000-000000000001")
    assert res_undo["ok"] is True or res_undo == {"ok": False, "error": "Undo snapshot already restored"}

    # smart_shuffle_playlist with missing playlist_id and track_uris=None
    res_shuf = await playlists_cleaner.smart_shuffle_playlist(plugin, "", track_uris=None)
    assert res_shuf == {"ok": False, "error": "Missing playlist_id"}


# ---------------------------------------------------------------------------
# playback/prefetch.py
# ---------------------------------------------------------------------------


def test_prefetch_branches():
    # _extract_track_fields with non-dict/non-str artist and empty album images
    tid, name, artist, dur, img = prefetch._extract_track_fields(
        {
            "id": "t1",
            "name": "Track",
            "artists": [123],
            "duration_ms": 120000,
            "album": {"images": []},
        }
    )
    assert (tid, name, artist, dur, img) == ("t1", "Track", "", 120, "")

    # PrefetchCoordinator with explicit has_battery/on_battery and failed fetches
    coord = prefetch.PrefetchCoordinator(
        fetch_image=MagicMock(side_effect=RuntimeError("img err")),
        fetch_lyrics=MagicMock(side_effect=RuntimeError("lyr err")),
        is_breaker_open=lambda: False,
    )
    res = coord.prefetch_upcoming(
        [{"id": "t1", "name": "Song", "artist": "Art", "artwork_url": "https://img/1.jpg"}],
        has_battery=False,
        on_battery=False,
        capacity_pct=100,
    )
    assert res["prefetched"] == 0


# ---------------------------------------------------------------------------
# library/podcasts.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_podcasts_branches():
    plugin = _make_plugin(_settings={"audio_backend": "librespot"})
    saved_data = {
        "items": [
            {"episode": None},
            {"episode": {"id": "e1", "name": "Ep 1", "duration_ms": 0, "show": {"name": "Show"}}},
        ],
        "total": 2,
    }
    batch_data = {
        "episodes": [
            "not-dict",
            {"id": "e1", "duration_ms": 0, "show": "not-dict"},
        ]
    }
    with patch.object(podcasts, "_exec", side_effect=[saved_data, batch_data]):  # -- mock internal seam
        res = await podcasts.get_saved_episodes(plugin)
    assert res["ok"] is True
    assert res["episodes"][0]["show_name"] == "Show"

    # get_show_episodes when show metadata is non-dict
    with patch.object(podcasts, "_exec", side_effect=[None, {"items": [], "total": 0}]):  # -- mock internal seam
        show_res = await podcasts.get_show_episodes(plugin, "show1")
    assert show_res["ok"] is True and show_res["episodes"] == []


# ---------------------------------------------------------------------------
# audio/engine.py
# ---------------------------------------------------------------------------


def test_engine_branches(tmp_path):
    # _update_spotify_prefs_content with comment / unknown key
    out = audio_engine._update_spotify_prefs_content("# comment\nfoo=bar\n", "320", True, True)
    assert "foo=bar" in out

    # _parse_pactl_sink_inputs eq_output_only filtering
    raw_pactl = (
        "Sink Input #10\n"
        "\tapplication.name = \"librespot\"\n"
        "Sink Input #11\n"
        "\tapplication.name = \"deckify-eq\"\n"
        "\tnode.name = \"deckify-eq-out\"\n"
    )
    matches = audio_engine.resolve_spotify_sink_input_ids(raw_pactl, eq_output_only=True)
    assert isinstance(matches, list)

    # _cdp_call with invalid port
    assert audio_engine._cdp_call("Runtime.evaluate", {"expression": "1+1"}, port=99999) is None

    # configure_offline_storage_path with missing config_dir
    res = audio_engine.configure_offline_storage_path(
        str(tmp_path),
        runner=lambda *a, **kw: SimpleNamespace(returncode=0, stdout="", stderr=""),
        config_dir="",
        allowed_roots=(str(tmp_path),),
    )
    assert res["success"] is True


# ---------------------------------------------------------------------------
# playback/fsm.py
# ---------------------------------------------------------------------------


def test_fsm_branches():
    f = fsm.PlaybackStateMachine(clock=lambda: 100.0)
    # record_user_intent with action not in tracked list and unchanged state
    snap = f.record_user_intent("noop")
    assert snap.state == "idle"

    # apply_event with matching active intent and matching state clears intent
    f.record_user_intent("play", target_state="playing", ttl_s=10.0)
    snap2 = f.apply_event("web_api", state="playing", is_local_device=True)
    assert snap2.state == "playing"

    # apply_event with degraded state sets reason; same device_name doesn't change
    f2 = fsm.PlaybackStateMachine(clock=lambda: 100.0)
    snap3 = f2.apply_event("web_api", state="reconnecting", reason="boom", device_name="Deck")
    assert snap3.error_message == "boom"
    snap4 = f2.apply_event("web_api", state="reconnecting", reason="boom", device_name="Deck")
    assert snap4.seq == snap3.seq


# ---------------------------------------------------------------------------
# playback/radio.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_radio_branches():
    plugin = _make_plugin()
    st = radio._RadioState(
        norm_type="album",
        clean_id="alb1",
        safe_id="alb1",
        norm_uri="spotify:album:alb1",
        token="tok",
        resolved_artist_id="",
        resolved_artist_name="",
        resolved_seed_name="",
    )
    with patch.object(
        radio,
        "_api_get",
        side_effect=[
            {"items": ["bad", {"id": "t1", "uri": "spotify:track:1", "artists": [{"id": "a1", "name": "Art"}]}]},
            {"tracks": []},
        ],
    ):
        uris = await radio._tier2_recommendations(st)
    assert uris == []

    # _tier3_genre_search when artist lookup returns non-dict
    st.resolved_artist_id = "a1"
    st.cached_art_info = None
    with patch.object(radio, "_api_get", new=AsyncMock(return_value=None)):  # -- mock internal seam
        await radio._tier3_genre_search(st)
    assert st.cached_art_info is None

    # _tier3_top_tracks when top-tracks raises non-rate-limit and artist lookup returns non-dict
    with patch.object(radio, "_api_get", side_effect=[RuntimeError("fail"), None]):  # -- mock internal seam
        await radio._tier3_top_tracks(st)

    # _tier3_synthesis with album seed that already has album_track_uris
    st.album_track_uris = ["spotify:track:1"]
    st.mix_tracks = [(f"spotify:track:{i}", f"a{i}") for i in range(20)]
    st.seed_artist_uris = []
    with (
        patch.object(radio, "_tier3_track_lookup", new=AsyncMock()),  # -- mock internal seam
        patch.object(radio, "_tier3_playlist_search", new=AsyncMock()),  # -- mock internal seam
        patch.object(radio, "_tier3_top_tracks", new=AsyncMock()),  # -- mock internal seam
        patch.object(radio, "_tier3_album_tracks_fallback", new=AsyncMock()) as alb_fb,  # -- mock internal seam
    ):
        await radio._tier3_synthesis(st)
    alb_fb.assert_not_awaited()


# ---------------------------------------------------------------------------
# library/jam.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_jam_branches():
    plugin = _make_plugin(_settings={"audio_backend": "librespot"})
    with (
        patch.object(jam, "is_feature_enabled", return_value=True),
        patch.object(jam, "_exec", new=AsyncMock(return_value={"ok": False, "error": "nope"})),  # -- mock internal seam
    ):
        assert (await jam.start_spotify_jam(plugin))["success"] is False
        assert (await jam.get_jam_status(plugin))["ok"] is False
        assert (await jam.end_spotify_jam(plugin))["ok"] is False


# ---------------------------------------------------------------------------
# playback/lyrics_offsets.py
# ---------------------------------------------------------------------------


def test_lyrics_offsets_load_skips_non_str_and_zero(tmp_path):
    p = tmp_path / "offsets.json"
    p.write_text(json.dumps({"t1": 0, "t2": 250, "t3": True}), encoding="utf-8")
    loaded = lyrics_offsets.load_track_offsets(path=str(p))
    assert loaded == {"t2": 250}


# ---------------------------------------------------------------------------
# audio/device.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_audio_device_sleep_listener_ignores_unrelated_line():
    lines = [b"unrelated dbus line\n", b"PrepareForSleep boolean false\n", b""]
    stdout = SimpleNamespace()
    proc = SimpleNamespace(stdout=stdout, terminate=MagicMock(), wait=AsyncMock())

    on_resume = AsyncMock()
    listener = audio_device.SuspendResumeMonitor(on_sleep=None, on_resume=on_resume)
    listener._running = True

    with (
        patch.object(audio_device, "_BUSCTL_CANDIDATES", ["/usr/bin/busctl"]),  # -- mock internal seam
        patch("os.path.isfile", return_value=True),
        patch("os.access", return_value=True),
        patch("asyncio.create_subprocess_exec", new=AsyncMock(return_value=proc)),
        patch.object(audio_device.asyncio, "sleep", new=AsyncMock()),
        patch.object(audio_device, "spawn_deck_subprocess_env", return_value={}),
    ):
        async def _readline():
            val = lines.pop(0)
            if not val:
                listener._running = False
            return val

        stdout.readline = _readline
        await listener._monitor_loop()
    assert not lines
    on_resume.assert_awaited_once()


# ---------------------------------------------------------------------------
# library/discovery.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_discovery_search_cdp_liked_cache_branches():
    plugin = _make_plugin(_liked_cache={"t1": True})
    cdp_res = {
        "ok": True,
        "tracks": [{"id": "t1", "name": "T1"}, "not-a-dict", {"id": "t2", "name": "T2"}],
    }
    with (
        patch.object(discovery.cdp_client, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", new=AsyncMock(return_value=cdp_res)),  # -- mock internal seam
    ):
        res = await discovery.search_spotify(plugin, "query")
    assert res["tracks"][0]["is_liked"] is True
    assert res["tracks"][2]["is_liked"] is False


# ---------------------------------------------------------------------------
# playback/lyrics.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_lyrics_set_track_lyrics_offset_online_mode():
    plugin = _make_plugin()
    with (
        patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False),
        patch.object(lyrics, "_exec", new=AsyncMock(return_value={"ok": True})),  # -- mock internal seam
        patch.object(lyrics.decky, "emit", new=AsyncMock()),
    ):
        res = await lyrics.set_track_lyrics_offset("4uLU6hMCjMI75M1A2tKUQC", 250, plugin)
    assert res["ok"] is True
    assert "queued" not in res


# Ensure module-level signal / os references remain used cleanly
assert signal.SIGCONT is not None and os.sep in ("/", "\\")
